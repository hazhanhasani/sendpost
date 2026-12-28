import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createQueueRepository} from '../queue/postgres.js';
import {tenantTransaction,transaction} from '../core/store.js';
import {lockBotDraftTenant} from '../bot/ai-draft-requests.js';
import {createChannelSettings} from '../core/channel-settings.js';

const url=process.env.SAAS_TEST_DATABASE_URL;
test('real PostgreSQL cancellation races against claims with exactly one winner and no lost quota',{skip:!url},async()=>{
 const {Pool}=await import('pg'),pool=new Pool({connectionString:url,max:2});
 const schema='saas_cancel_'+randomUUID().replaceAll('-',''),role=schema+'_app',admin=await pool.connect();let restricted;
 try{
  await admin.query('CREATE SCHEMA '+schema);await admin.query('CREATE ROLE '+role+' NOSUPERUSER NOBYPASSRLS');await admin.query('SET search_path TO '+schema);
  for(const path of ['../migrations/0001-core.sql','../billing/001_billing.sql','../queue/migrations/0001-queue.sql'])await admin.query(await readFile(new URL(path,import.meta.url),'utf8'));
  const tenant='race',actor='42',channel='-100123',start='2026-12-01T00:00:00Z',end='2027-01-30T00:00:00Z',now=Date.parse('2026-12-28T14:00:00Z');
  await admin.query("INSERT INTO saas_tenants(id,name) VALUES ('race','Race'),('other','Other'); INSERT INTO saas_users(id,display_name) VALUES ('42','Fixture'),('43','Other'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('race','42','customer'),('other','43','customer'); INSERT INTO billing_plans(id,name,active) VALUES ('plan','Test',true)");
  const limits={channels:1,posts:3,postTypes:['text']},order=randomUUID(),sub=randomUUID();
  await admin.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('v','plan','Fixture',1,'XTR',30,$1)",[limits]);
  await admin.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,'race','42','plan','v','Fixture',$2,1,'XTR',30,'paid',$3,$4)",[order,limits,start,end]);
  await admin.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES('synthetic-charge',$1,'race','42',1,'XTR',$2)",[order,start]);
  await admin.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,'race','plan','v',$3,$4,$5)",[sub,order,limits,start,end]);
  await admin.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,publication_mode,time_zone,quiet_start,quiet_end) VALUES('race','-100123','Fixture',true,false,'approval','UTC','00:00','00:00')");
  await admin.query('GRANT USAGE ON SCHEMA '+schema+' TO '+role);await admin.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA '+schema+' TO '+role);await admin.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA '+schema+' TO '+role);
  restricted=new Pool({connectionString:url,options:'-c search_path='+schema+' -c role='+role,max:4});
  assert.equal((await restricted.query('SELECT current_user AS role')).rows[0].role,role);
  await restricted.query("UPDATE saas_feature_flags SET enabled=true WHERE name='customer_publish'");
  // Two real concurrent managers confirming AI requests in the same tenant.
  // Both take the tenant lock before shared membership locks, as the webhook does.
  await admin.query("INSERT INTO saas_users(id,display_name) VALUES('44','Manager'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES('race','44','channel_manager')");
  let second;
  const confirmLock=async(c,actor)=>{await lockBotDraftTenant(c,actor);await c.query("SELECT t.id FROM saas_users u JOIN saas_members m ON m.user_id=u.id JOIN saas_tenants t ON t.id=m.tenant_id WHERE u.id=$1 FOR SHARE OF u,t,m",[actor]);await c.query("SELECT id FROM saas_tenants WHERE id='race' FOR UPDATE");return true;};
  await transaction(restricted,async c=>{
   assert.equal(await confirmLock(c,'42'),true);
   second=transaction(restricted,x=>confirmLock(x,'44'));
   assert.equal(await Promise.race([second.then(()=> 'acquired'),new Promise(r=>setTimeout(()=>r('waiting'),50))]),'waiting');
   // Independent tenant is not serialized by the first tenant's lock.
   await transaction(restricted,x=>lockBotDraftTenant(x,'43'));
  });
  assert.equal(await second,true);
  const queue=createQueueRepository(restricted,{now:()=>now});let cancelled=0;
  for(let i=0;i<6;i++){
   const postId='race-'+i;
   await tenantTransaction(restricted,tenant,c=>c.query("INSERT INTO saas_posts(tenant_id,channel_id,id,body,fingerprint) VALUES($1,$2,$3,$4,$3)",[tenant,channel,postId,'Synthetic '+i]));
   const item=await queue.enqueue({tenantId:tenant,actorId:actor,channelId:channel,postId,mode:'manual',scheduledAt:new Date(now).toISOString(),expiresAt:end});assert.ok(item.ok);
   const request={tenantId:tenant,actorId:actor,channelId:channel,postId,jobId:item.jobId,confirm:true};
   assert.equal((await queue.cancel({...request,tenantId:'other',actorId:'43'})).ok,false);
   const claim=()=>queue.claim(tenant,item.jobId),cancel=()=>queue.cancel(request);
   const [claimed,stopped]=i%2===0?await Promise.all([claim(),cancel()]):await Promise.all([cancel(),claim()]).then(([a,b])=>[b,a]);
   assert.notEqual(Boolean(claimed),stopped.ok,'claim and cancellation must not both succeed or both fail');
   if(stopped.ok){cancelled++;assert.equal(stopped.state,'cancelled');assert.equal(await queue.claim(tenant,item.jobId),null);assert.equal((await queue.cancel(request)).duplicate,true);}
   else{assert.ok(claimed.leaseToken);assert.equal((await queue.cancel(request)).ok,false);assert.equal(await queue.finish(tenant,item.jobId,{leaseToken:claimed.leaseToken,state:'failed',errorCode:'channel_permission'}),true);}
   const states=await tenantTransaction(restricted,tenant,c=>c.query('SELECT j.state,p.state AS post_state,p.body FROM saas_jobs j JOIN saas_posts p ON p.tenant_id=j.tenant_id AND p.id=j.post_id WHERE j.tenant_id=$1 AND j.id=$2',[tenant,item.jobId]));
   const state=stopped.ok?'cancelled':'failed';assert.deepEqual(states.rows,[{state,post_state:state,body:'Synthetic '+i}]);
  }
  // The actual publication authorization must recheck the channel row after a stop.
  const settings=createChannelSettings(restricted),u={id:actor,tenantId:tenant};
  await tenantTransaction(restricted,tenant,c=>c.query("INSERT INTO saas_posts(tenant_id,channel_id,id,body,fingerprint) VALUES($1,$2,'stop-before-send','Synthetic stop','stop-before-send')",[tenant,channel]));
  const item=await queue.enqueue({tenantId:tenant,actorId:actor,channelId:channel,postId:'stop-before-send',mode:'manual',scheduledAt:new Date(now).toISOString(),expiresAt:end});assert.ok(item.ok);
  const claimed=await queue.claim(tenant,item.jobId);assert.ok(claimed?.leaseToken);
  assert.equal((await settings.pause({id:'43',tenantId:'other'},channel)).ok,false);
  // Hold the real pause transaction's row lock while another connection reaches
  // authorizeSend. It cannot authorize using the old unpaused state.
  let pending;
  await tenantTransaction(restricted,tenant,async c=>{
   assert.equal((await createChannelSettings({scoped:c}).pause(u,channel)).ok,true);
   pending=queue.authorizeSend(tenant,item.jobId,claimed.leaseToken);
   const marker=await Promise.race([pending.then(()=> 'authorized-before-commit'),new Promise(r=>setTimeout(()=>r('waiting'),50))]);
   assert.equal(marker,'waiting');
  });
  assert.equal(await pending,false);
  assert.equal((await settings.pause(u,channel)).unchanged,true);
  assert.equal(await queue.finish(tenant,item.jobId,{leaseToken:claimed.leaseToken,state:'failed',errorCode:'channel_permission'}),true);
  assert.equal((await tenantTransaction(restricted,tenant,c=>c.query("SELECT count(*)::int AS n FROM saas_audit WHERE action='customer.channel.pause'"))).rows[0].n,1);
  const totals=await tenantTransaction(restricted,tenant,c=>c.query('SELECT COALESCE(SUM(pending),0)::int AS pending,COALESCE(SUM(published),0)::int AS published,COALESCE(SUM(uncertain),0)::int AS uncertain FROM saas_usage WHERE tenant_id=$1',[tenant]));
  assert.deepEqual(totals.rows,[{pending:0,published:0,uncertain:0}]);
  const audit=await tenantTransaction(restricted,tenant,c=>c.query("SELECT count(*)::int AS n FROM saas_audit WHERE tenant_id=$1 AND action='customer.schedule.cancel'",[tenant]));
  assert.equal(audit.rows[0].n,cancelled);
  assert.equal((await restricted.query('SELECT * FROM saas_queue_jobs')).rowCount,0);
 }finally{
  await restricted?.end();await admin.query('RESET search_path').catch(()=>{});await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE').catch(()=>{});await admin.query('DROP ROLE IF EXISTS '+role).catch(()=>{});admin.release();await pool.end();
 }
});
