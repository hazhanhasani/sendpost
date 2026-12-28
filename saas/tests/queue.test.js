import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createQueueRepository,publicationLimit,classifyDelivery} from '../queue/postgres.js';

test('strict immutable entitlement snapshot and conservative delivery classification',()=>{
 assert.equal(publicationLimit({posts:2}),2);
 for(const x of [null,{}, {posts:'2'}, {posts:0},{posts:-1},{posts:1.5}])assert.equal(publicationLimit(x),null);
 assert.deepEqual(classifyDelivery({state:'rate_limit',rejected:true,retryAfterSeconds:30}),{state:'rate_limit',retryAfterSeconds:30});
 for(const x of [{state:'rate_limit',retryAfterSeconds:30},{state:'rate_limit',rejected:true,retryAfterSeconds:0},{state:'sent'},{state:'failed'},{state:'unknown'}])assert.equal(classifyDelivery(x).state,'uncertain');
 assert.equal(classifyDelivery({state:'failed',errorCode:'channel_permission'}).state,'failed');
 assert.equal(classifyDelivery({state:'sent',messageId:10}).state,'sent');
});
const engine=process.env.QUEUE_TEST_PGLITE_MODULE;
test('real PostgreSQL queue schema, RLS, local-day caps, stale lease and rejected versus ambiguous retries',{skip:!engine},async()=>{
 const {PGlite}=await import(engine);const db=new PGlite();
 const pool={async connect(){return {async query(sql,params=[]){const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}},release(){}}}};
 const start='2026-12-01T00:00:00Z',end='2027-01-01T00:00:00Z',expires='2026-12-30T00:00:00Z';
 let now=Date.parse('2026-12-26T14:00:00Z');
 const scope=async(tenant,fn)=>{await db.exec('BEGIN');try{await db.query("SELECT set_config('app.tenant_id',$1,true)",[tenant]);const r=await fn();await db.exec('COMMIT');return r}catch(e){await db.exec('ROLLBACK');throw e}};
 const addPost=(tenant,channel,id,body='A fresh draft '+id,state='draft')=>scope(tenant,()=>db.query('INSERT INTO saas_posts(tenant_id,channel_id,id,body,state,fingerprint) VALUES($1,$2,$3,$4,$5,$6)',[tenant,channel,id,body,state,'fingerprint-'+id]));
 const rows=(tenant,sql,params=[])=>scope(tenant,async()=> (await db.query(sql,params)).rows);
 try{
  for(const p of ['../migrations/0001-core.sql','../billing/001_billing.sql','../queue/migrations/0001-queue.sql'])
   await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
  await db.exec("INSERT INTO saas_tenants(id,name) VALUES ('tenant-a','A'),('tenant-b','B'); INSERT INTO saas_users(id,display_name) VALUES ('1','A'),('2','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('tenant-a','1','customer'),('tenant-b','2','customer'); INSERT INTO billing_plans(id,name,active) VALUES ('plan','Test',true)");
  const limit=JSON.stringify({posts:1,postTypes:['text']});
  await db.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES ('version','plan','Test',1,'XTR',30,$1)",[limit]);
  for(const [i,t,c] of [[1,'tenant-a','-1001'],[2,'tenant-b','-1002']]){
   const order='00000000-0000-4000-8000-00000000000'+i,sub='00000000-0000-4000-9000-00000000000'+i;
   await db.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,publication_mode,time_zone) VALUES($1,$2,'test',true,false,'approval','Asia/Tehran')",[t,c]);
   await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'plan','version','Test',$4,1,'XTR',30,'paid',$5,$6)",[order,t,String(i),limit,start,end]);
   await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,1,'XTR',$5)",['charge-'+i,order,t,String(i),start]);
   await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'plan','version',$4,$5,$6)",[sub,order,t,limit,start,end]);
  }
  await db.exec("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,publication_mode,time_zone) VALUES('tenant-a','-1003','second',true,false,'approval','UTC'); CREATE ROLE queue_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO queue_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO queue_runtime; GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO queue_runtime; SET ROLE queue_runtime");
  const q=createQueueRepository(pool,{now:()=>now,leaseMs:1000,maxAttempts:3});
  await addPost('tenant-a','-1001','p1');
  await addPost('tenant-a','-1003','p2');
  await addPost('tenant-b','-1002','p3');
  const req={tenantId:'tenant-a',channelId:'-1001',postId:'p1',mode:'manual',actorId:'1',scheduledAt:new Date(now).toISOString(),expiresAt:expires};
  assert.equal((await q.enqueue({...req,actorId:'2'})).ok,false);
  assert.equal((await q.enqueue({...req,mode:'automatic'})).ok,false);
  const a=await q.enqueue(req);assert.equal(a.ok,true);
  assert.equal((await q.enqueue(req)).jobId,a.jobId);
  assert.equal((await q.enqueue({...req,scheduledAt:new Date(now+10000).toISOString()})).ok,false);
  assert.equal(await q.claim('tenant-b',a.jobId),null);
  assert.equal(await q.claim('tenant-a',a.jobId),null); // default flag off
  await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='customer_publish'");
  assert.deepEqual(await q.due('tenant-a'),[a.jobId]);
  const claim=await q.claim('tenant-a',a.jobId);assert.ok(claim?.leaseToken);assert.equal(claim.channelId,'-1001');
  assert.equal(await q.claim('tenant-a',a.jobId),null);
  const cancelInput={tenantId:'tenant-a',actorId:'1',jobId:a.jobId,postId:'p1',channelId:'-1001',confirm:true};
  assert.equal((await q.cancel(cancelInput)).ok,false); // claimed, cannot promise cancellation
  assert.equal(await q.authorizeSend('tenant-a',a.jobId,claim.leaseToken),true);
  assert.equal(await q.authorizeSend('tenant-a',a.jobId,claim.leaseToken),false);
  const b=await q.enqueue({...req,postId:'p2',channelId:'-1003'});assert.equal(b.ok,true);
  assert.equal(await q.claim('tenant-a',b.jobId),null);
  assert.equal(await q.finish('tenant-b',a.jobId,{state:'sent',messageId:1,leaseToken:claim.leaseToken}),false);
  now+=2000;assert.equal(await q.reapExpired('tenant-a'),1);assert.equal(await q.finish('tenant-a',a.jobId,{state:'sent',messageId:1,leaseToken:claim.leaseToken}),false);
  assert.equal(await q.claim('tenant-a',a.jobId),null);
  assert.equal(await q.claim('tenant-a',b.jobId),null); // uncertain consumes local-day cap
  assert.equal((await q.cancel(cancelInput)).ok,false); // uncertain, do not erase outcome
  const used=await rows('tenant-a','SELECT published,pending,uncertain FROM saas_usage');assert.deepEqual(used,[{published:0,pending:0,uncertain:1}]);
  now=Date.parse('2026-12-27T00:00:00Z');assert.equal(await q.claim('tenant-a',b.jobId),null); // UTC channel quiet, even though quota day rolled
  now=Date.parse('2026-12-27T14:00:00Z');
  const cb=await q.claim('tenant-a',b.jobId);assert.ok(cb?.leaseToken);assert.equal(await q.authorizeSend('tenant-a',b.jobId,cb.leaseToken),true);
  assert.equal(await q.finish('tenant-a',b.jobId,{leaseToken:cb.leaseToken,state:'rate_limit',rejected:true,retryAfterSeconds:30}),true);
  assert.equal(await q.claim('tenant-a',b.jobId),null);
  now+=31000;const cb2=await q.claim('tenant-a',b.jobId);assert.ok(cb2);assert.notEqual(cb2.leaseToken,cb.leaseToken);assert.equal(await q.authorizeSend('tenant-a',b.jobId,cb2.leaseToken),true);
  assert.equal(await q.finish('tenant-a',b.jobId,{leaseToken:cb.leaseToken,state:'sent',messageId:123}),false);
  assert.equal(await q.finish('tenant-a',b.jobId,{leaseToken:cb2.leaseToken,state:'rate_limit',retryAfterSeconds:30}),true);
  assert.equal(await q.claim('tenant-a',b.jobId),null); // ambiguous retry permanently uncertain
  assert.deepEqual(await rows('tenant-a','SELECT state FROM saas_jobs WHERE id=$1',[b.jobId]),[{state:'uncertain'}]);
  const p3=await q.enqueue({...req,tenantId:'tenant-b',channelId:'-1002',postId:'p3',actorId:'2',scheduledAt:new Date(now).toISOString()});assert.equal(p3.ok,true);
  const cc=await q.claim('tenant-b',p3.jobId);assert.ok(cc);assert.equal(await q.finish('tenant-b',p3.jobId,{leaseToken:cc.leaseToken,state:'sent',messageId:123}),false);
  await db.query("UPDATE saas_feature_flags SET enabled=false WHERE name='customer_publish'");assert.equal(await q.authorizeSend('tenant-b',p3.jobId,cc.leaseToken),false);
  await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='customer_publish'");assert.equal(await q.authorizeSend('tenant-b',p3.jobId,cc.leaseToken),true);
  assert.equal(await q.finish('tenant-b',p3.jobId,{leaseToken:cc.leaseToken,state:'sent',messageId:123}),true);
  assert.equal(await q.finish('tenant-b',p3.jobId,{leaseToken:cc.leaseToken,state:'sent',messageId:123}),true); // idempotent same receipt
  assert.equal(await q.finish('tenant-b',p3.jobId,{leaseToken:cc.leaseToken,state:'sent',messageId:124}),false);
  assert.equal(await q.claim('tenant-b',p3.jobId),null);
  await addPost('tenant-a','-1001','p4');
  const d=await q.enqueue({...req,postId:'p4',scheduledAt:new Date(now).toISOString(),expiresAt:new Date(now+2000).toISOString()});assert.ok(d.ok);
  now+=3000;assert.equal(await q.claim('tenant-a',d.jobId),null);assert.deepEqual(await rows('tenant-a','SELECT state FROM saas_jobs WHERE id=$1',[d.jobId]),[{state:'cancelled'}]);
  await addPost('tenant-a','-1001','p5');
  const e=await q.enqueue({...req,postId:'p5',scheduledAt:new Date(now).toISOString(),expiresAt:'2027-01-02T00:00:00Z'});assert.ok(e.ok);
  now=Date.parse('2027-01-01T00:00:00Z');assert.equal(await q.claim('tenant-a',e.jobId),null);assert.deepEqual(await rows('tenant-a','SELECT state FROM saas_jobs WHERE id=$1',[e.jobId]),[{state:'queued'}]);
  // Pending sends carried over midnight reserve capacity in both days until reconciled.
  now=Date.parse('2026-12-28T20:29:59Z');
  await scope('tenant-b',()=>db.query("UPDATE saas_channels SET quiet_start='00:00',quiet_end='00:00' WHERE tenant_id='tenant-b'"));
  await addPost('tenant-b','-1002','p6');await addPost('tenant-b','-1002','p7');
  const midnight={...req,tenantId:'tenant-b',channelId:'-1002',actorId:'2',scheduledAt:new Date(now).toISOString()};
  const before=await q.enqueue({...midnight,postId:'p6'}),after=await q.enqueue({...midnight,postId:'p7'});assert.ok(before.ok&&after.ok);
  assert.ok(await q.claim('tenant-b',before.jobId));now+=1500;
  assert.equal(await q.claim('tenant-b',after.jobId),null);
  assert.equal(await q.reapExpired('tenant-b'),1);
  assert.equal(await q.claim('tenant-b',after.jobId),null);
  now=Date.parse('2026-12-30T00:00:00Z');
  assert.equal(await q.claim('tenant-b',after.jobId),null); // expired
  assert.equal((await db.query('SELECT * FROM saas_queue_jobs')).rows.length,0); // RLS unscoped
  // Cancellation works without a current subscription, including while publication is disabled.
  now=Date.parse('2027-01-01T01:00:00Z');
  const cancelExpired={tenantId:'tenant-a',actorId:'1',jobId:e.jobId,postId:'p5',channelId:'-1001',confirm:true};
  const quota=await rows('tenant-a','SELECT day,published,pending,uncertain FROM saas_usage ORDER BY day');
  const {scheduleListSql}=await import('../core/http.js');
  const beforeCancel=await rows('tenant-a',scheduleListSql,['tenant-a']);
  assert.equal(beforeCancel.find(r=>r.id===e.jobId)?.cancellable,true);
  assert.ok(beforeCancel.every(r=>r.channel_id!=='-1002'));
  assert.equal(beforeCancel.find(r=>r.id===a.jobId)?.cancellable,false);
  await db.query("UPDATE saas_feature_flags SET enabled=false WHERE name='customer_publish'");
  for(const patch of [{actorId:'2'},{tenantId:'tenant-b',actorId:'2'},{postId:'p4'},{channelId:'-1003'},{confirm:false}])assert.equal((await q.cancel({...cancelExpired,...patch})).ok,false);
  assert.deepEqual(await q.cancel(cancelExpired),{ok:true,jobId:e.jobId,state:'cancelled',duplicate:false});
  assert.deepEqual(await q.cancel(cancelExpired),{ok:true,jobId:e.jobId,state:'cancelled',duplicate:true});
  assert.deepEqual(await rows('tenant-a','SELECT state,last_error_code FROM saas_jobs WHERE id=$1',[e.jobId]),[{state:'cancelled',last_error_code:'customer_cancelled'}]);
  assert.deepEqual(await rows('tenant-a','SELECT state,body FROM saas_posts WHERE id=$1',['p5']),[{state:'cancelled',body:'A fresh draft p5'}]);
  assert.deepEqual(await rows('tenant-a','SELECT day,published,pending,uncertain FROM saas_usage ORDER BY day'),quota);
  assert.equal(await q.claim('tenant-a',e.jobId),null);
  assert.equal((await rows('tenant-a',scheduleListSql,['tenant-a'])).find(r=>r.id===e.jobId)?.cancellable,false);
  assert.equal((await rows('tenant-a',"SELECT count(*)::int AS n FROM saas_audit WHERE action='customer.schedule.cancel' AND target_id=$1",[e.jobId]))[0].n,1);
  // A definite Telegram rate rejection leaves a retry queued; it may be cancelled without altering the settled attempt.
  now=Date.parse('2026-12-29T14:00:00Z');
  await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='customer_publish'");
  await addPost('tenant-a','-1001','p8');
  const retry=await q.enqueue({...req,postId:'p8',scheduledAt:new Date(now).toISOString()});assert.ok(retry.ok);
  const leased=await q.claim('tenant-a',retry.jobId);assert.ok(leased);assert.equal(await q.authorizeSend('tenant-a',retry.jobId,leased.leaseToken),true);
  assert.equal(await q.finish('tenant-a',retry.jobId,{leaseToken:leased.leaseToken,state:'rate_limit',rejected:true,retryAfterSeconds:30}),true);
  const retryQuota=await rows('tenant-a','SELECT day,published,pending,uncertain FROM saas_usage ORDER BY day');
  assert.equal((await q.cancel({...cancelExpired,jobId:retry.jobId,postId:'p8'})).ok,true);
  now+=31000;assert.equal(await q.claim('tenant-a',retry.jobId),null);
  assert.deepEqual(await rows('tenant-a','SELECT outcome,retry_after_seconds FROM saas_queue_attempts WHERE job_id=$1',[retry.jobId]),[{outcome:'rate_limit',retry_after_seconds:30}]);
  assert.deepEqual(await rows('tenant-a','SELECT day,published,pending,uncertain FROM saas_usage ORDER BY day'),retryQuota);
  // Automatic queued jobs are also cancellable, but may never be re-enabled by a cancellation.
  await scope('tenant-a',()=>db.query("UPDATE saas_channels SET publication_mode='automatic' WHERE tenant_id='tenant-a' AND id='-1001'"));
  await addPost('tenant-a','-1001','p9','Approved automatic draft','approved');
  const auto=await q.enqueue({...req,postId:'p9',mode:'automatic',actorId:null,scheduledAt:new Date(now).toISOString()});assert.ok(auto.ok);
  assert.equal((await q.cancel({...cancelExpired,jobId:auto.jobId,postId:'p9'})).ok,true);
  assert.equal(await q.claim('tenant-a',auto.jobId),null);
  assert.equal((await q.cancel({...cancelExpired,jobId:p3.jobId,tenantId:'tenant-b',actorId:'2',postId:'p3',channelId:'-1002'})).ok,false); // sent unchanged
 }finally{await db.close()}
});
