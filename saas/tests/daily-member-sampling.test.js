import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {tenantTransaction} from '../core/store.js';
import {createMemberAnalyticsRepository} from '../analytics/index.js';
import {createDailyMemberSampling,createDailyMemberWorker} from '../analytics/daily-members.js';
const owner={id:'42',tenantId:'tenant-a',role:'customer'},other={id:'43',tenantId:'tenant-b',role:'customer'},channelId='-100123';
async function seed(query){
 await query("INSERT INTO saas_tenants(id,name) VALUES('tenant-a','A'),('tenant-b','B')");
 await query("INSERT INTO saas_users(id,display_name) VALUES('42','A'),('43','B')");
 await query("INSERT INTO saas_members(tenant_id,user_id,role) VALUES('tenant-a','42','customer'),('tenant-b','43','customer')");
 await query("INSERT INTO saas_channels(tenant_id,id,title,verified) VALUES('tenant-a','-100123','a',true),('tenant-a','-100125','unverified',false),('tenant-b','-100124','b',true)");
 const limit={channels:1,posts:3,postTypes:['text']};
 await query("INSERT INTO billing_plans(id,name,active) VALUES('basic','Basic',false)");
 await query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('v','basic','Basic',1,'XTR',30,$1)",[limit]);
 const order=randomUUID();
 await query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,'tenant-a','42','basic','v','Basic',$2,1,'XTR',30,'paid',now(),now()+interval '1 hour')",[order,limit]);
 await query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES('fixture',$1,'tenant-a','42',1,'XTR',now())",[order]);
 await query("INSERT INTO billing_subscriptions(id,tenant_id,order_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,'tenant-a',$2,'basic','v',$3,now()-interval '1 hour',now()+interval '1 day')",[randomUUID(),order,limit]);
}
async function fixture(t){
 const db=new PGlite();t.after(()=>db.close());
 for(const path of ['migrations/0001-core.sql','migrations/0002-member-observations.sql','migrations/0003-member-sampling.sql','billing/001_billing.sql'])
  await db.exec(await readFile(new URL('../'+path,import.meta.url),'utf8'));
 const query=async(sql,params=[])=>{const r=await db.query(sql,params);return {...r,rowCount:r.rows.length||r.affectedRows||0}};
 const pool={query,connect:async()=>({query,release(){}})};
 await seed(query);
 await db.exec("CREATE ROLE daily_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO daily_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO daily_runtime; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO daily_runtime; SET ROLE daily_runtime");
 const repo=createDailyMemberSampling(pool);
 const calls=[],redisLog=[];let beforeCount=()=>{},count=60,botAllowed=true,rateLimited=false;
 const binding={bot_id:'12345',config_revision:1,release_epoch:'1'};
 const connection={current:async()=>binding,active:async()=>({botId:binding.bot_id,revision:1,releaseEpoch:'1',call:async(method,p)=>{
  calls.push(method);
  if(method==='getChat'){if(rateLimited)throw Object.assign(Error('telegram_rejected'),{status:429,confirmedRetryAfter:420});return {id:Number(channelId),type:'channel'};}
  if(method==='getChatMember')return p.user_id===12345?{status:'administrator',user:{id:12345,is_bot:true},can_post_messages:botAllowed}:{status:'creator',user:{id:42,is_bot:false}};
  if(method==='getChatMemberCount'){await beforeCount();return count;}
  throw Error('unexpected');
 }})};
 const redis={set:async(key,value,options)=>{redisLog.push({key,value,options});return 'OK';}};
 const worker=createDailyMemberWorker({pool,repo,connection,redis,tenantPage:async(after)=>after?[]:['tenant-a','tenant-b']});
 const history=async()=>{await query("SELECT set_config('app.tenant_id','tenant-a',false)");return (await query('SELECT member_count::int AS count FROM saas_channel_member_observations')).rows};
 return {repo,worker,query,db,calls,history,redisLog,setRateLimited:()=>{rateLimited=true;},setCount:n=>count=n,setBefore:fn=>beforeCount=fn,setBotAllowed:allowed=>botAllowed=allowed};
}
test('daily member sampling is opt-in, scoped, one attempt per UTC day, and survives a worker restart',async t=>{
 const f=await fixture(t);
 assert.equal((await f.repo.settings(owner,channelId)).enabled,false);
 await f.worker.tick();assert.deepEqual(f.calls,[]);
 assert.equal((await f.repo.set(other,{channelId,enabled:true,revision:0})).ok,false);
 assert.equal((await f.repo.set(owner,{channelId:'-100125',enabled:true,revision:0})).ok,false);
 assert.equal((await f.repo.set(owner,{channelId,enabled:true,revision:0})).ok,true);
 assert.equal((await f.repo.set(owner,{channelId,enabled:false,revision:0})).ok,false);
 await f.worker.tick();await f.worker.tick();
 assert.deepEqual(f.calls,['getChat','getChatMember','getChatMember','getChatMemberCount']);
 assert.deepEqual(await f.history(),[{count:60}]);assert.equal((await f.repo.settings(owner,channelId)).lastResult,'observed');
 assert.equal(await f.repo.claim('tenant-a'),null);assert.equal(await f.repo.claim('tenant-b'),null);
 const s=await f.repo.settings(owner,channelId);
 assert.equal((await f.repo.set(owner,{channelId,enabled:false,revision:s.revision})).ok,true);
 const next=await f.repo.settings(owner,channelId);assert.equal(next.enabled,false);
 assert.equal((await f.repo.set(owner,{channelId,enabled:true,revision:next.revision})).ok,true);
 assert.equal(await f.repo.claim('tenant-a'),null);
 await f.query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id='tenant-a'");
 const latest=await f.repo.settings(owner,channelId);
 assert.equal((await f.repo.set(owner,{channelId,enabled:false,revision:latest.revision})).ok,true);
 assert.equal((await f.repo.set(owner,{channelId,enabled:true,revision:latest.revision+1})).ok,false);
});
test('revocation while a count is in flight prevents recording; remote denial never invents a count',async t=>{
 const f=await fixture(t);
 await f.repo.set(owner,{channelId,enabled:true,revision:0});
 f.setBefore(async()=>{const s=await f.repo.settings(owner,channelId);await f.repo.set(owner,{channelId,enabled:false,revision:s.revision});});
 await f.worker.tick();assert.deepEqual(await f.history(),[]);assert.equal((await f.repo.settings(owner,channelId)).enabled,false);
 // Simulate the following UTC day without waiting or importing fake observations.
 await f.query("UPDATE saas_channel_member_sampling SET last_attempt_day=(now() AT TIME ZONE 'UTC')::date-1 WHERE tenant_id='tenant-a'");
 let s=await f.repo.settings(owner,channelId);await f.repo.set(owner,{channelId,enabled:true,revision:s.revision});
 f.setBefore(()=>{});f.setBotAllowed(false);await f.worker.tick();await f.worker.tick();
 assert.deepEqual(await f.history(),[]);s=await f.repo.settings(owner,channelId);assert.equal(s.lastResult,'unavailable');
 assert.equal(f.calls.filter(x=>x==='getChatMemberCount').length,1);
});

test('confirmed Telegram 429 establishes a shared automatic sampling cooldown',async t=>{
 const f=await fixture(t);await f.repo.set(owner,{channelId,enabled:true,revision:0});f.setRateLimited();
 await f.worker.tick();assert.deepEqual(f.calls,['getChat']);assert.deepEqual(await f.history(),[]);
 assert.equal((await f.repo.settings(owner,channelId)).lastResult,'unavailable');
 assert.ok(f.redisLog.some(x=>x.key==='saas:member-sampling:global'&&x.options.EX===420&&!x.options.NX));
});
const url=process.env.SAAS_TEST_DATABASE_URL;
test('real PostgreSQL: concurrent daily claims have one winner, stop fences an in-flight observation',{skip:!url},async()=>{
 const {Pool}=await import('pg'),bootstrap=new Pool({connectionString:url,max:2});
 const schema='saas_daily_'+randomUUID().replaceAll('-',''),role=schema+'_app',admin=await bootstrap.connect();let restricted;
 try{
  await admin.query('CREATE SCHEMA '+schema);await admin.query('CREATE ROLE '+role+' NOSUPERUSER NOBYPASSRLS');await admin.query('SET search_path TO '+schema);
  for(const path of ['migrations/0001-core.sql','migrations/0002-member-observations.sql','migrations/0003-member-sampling.sql','billing/001_billing.sql'])
   await admin.query(await readFile(new URL('../'+path,import.meta.url),'utf8'));
  await seed(admin.query.bind(admin));
  await admin.query('GRANT USAGE ON SCHEMA '+schema+' TO '+role);await admin.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA '+schema+' TO '+role);await admin.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA '+schema+' TO '+role);
  restricted=new Pool({connectionString:url,options:'-c search_path='+schema+' -c role='+role,max:4});
  const repo=createDailyMemberSampling(restricted);
  assert.equal((await repo.set(owner,{channelId,enabled:true,revision:0})).ok,true);
  const claims=await Promise.all([repo.claim(owner.tenantId),repo.claim(owner.tenantId)]);
  assert.equal(claims.filter(Boolean).length,1);const c=claims.find(Boolean);
  const observations=createMemberAnalyticsRepository(restricted,{guard:(db,_s,lock,value)=>repo.guard(db,c,lock,value)});
  const scope={tenantId:owner.tenantId,actorId:owner.id,channelId},value={count:11,observedAt:new Date().toISOString()};
  assert.equal(await observations.authorized(scope),true);
  let pending;
  await tenantTransaction(restricted,owner.tenantId,async db=>{
   const scoped=createDailyMemberSampling({scoped:db});
   assert.equal((await scoped.set(owner,{channelId,enabled:false,revision:c.revision})).ok,true);
   pending=observations.record(scope,value);
   const marker=await Promise.race([pending.then(()=> 'finished'),new Promise(r=>setTimeout(()=>r('waiting'),80))]);
   assert.equal(marker,'waiting');
  });
  assert.equal(await pending,null);assert.deepEqual(await observations.history(scope),[]);
  assert.equal((await repo.settings(owner,channelId)).enabled,false);
  assert.equal(await repo.settings(other,channelId),null);
  assert.equal((await restricted.query('SELECT count(*)::int AS n FROM saas_channel_member_sampling')).rows[0].n,0);
 }finally{
  await restricted?.end();await admin.query('RESET search_path').catch(()=>{});await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE').catch(()=>{});await admin.query('DROP ROLE IF EXISTS '+role).catch(()=>{});admin.release();await bootstrap.end();
 }
});
