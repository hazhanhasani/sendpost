import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createNotificationService,createNotificationRepository} from '../notifications/service.js';
const modulePath=process.env.NOTIFICATION_TEST_PGLITE_MODULE||process.env.BILLING_TEST_PGLITE_MODULE||process.env.AI_TEST_PGLITE_MODULE;
test('notifications PostgreSQL RLS, legacy support, fair cursors, real events and role isolation',{skip:!modulePath},async()=>{
 const {PGlite}=await import(modulePath),db=new PGlite(),now=new Date('2026-01-03T00:00:00Z');
 const owner={tenantId:'t1',actorId:'1000'},manager={tenantId:'t1',actorId:'1001'},other={tenantId:'t2',actorId:'2000'},expired={tenantId:'t3',actorId:'3000'};
 const supportId='30000000-0000-4000-8000-000000000001';
 try{
  for(const path of ['../migrations/0001-core.sql','../billing/001_billing.sql','../queue/migrations/0001-queue.sql','../support/migrations/0001-support.sql','../billing/bluepal-migrations/0001-bluepal.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
  await db.exec("INSERT INTO saas_users(id,display_name) VALUES('1000','A'),('1001','Manager'),('2000','B'),('3000','C'); INSERT INTO saas_tenants(id,name) VALUES('t1','A'),('t2','B'),('t3','C'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES('t1','1000','customer'),('t1','1001','channel_manager'),('t2','2000','customer'),('t3','3000','customer');");
  await db.query("INSERT INTO saas_customer_notifications(tenant_id,recipient_id,id,kind,target_id,created_at) VALUES('t1','1001',$1,'support_reply','ticket1','2026-01-02')",[supportId]);
  await db.exec(await readFile(new URL('../notifications/migrations/0001-notification-lifecycle.sql',import.meta.url),'utf8'));
  await db.exec("INSERT INTO billing_plans(id,name,active) VALUES('p','Basic',true); INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('v','p','Basic',100,'XTR',30,'{\"posts\":10,\"postTypes\":[\"text\"]}'); UPDATE billing_plans SET current_version_id='v' WHERE id='p';");
  const terms=[['t1','1000','2026-01-02','2026-01-01','2026-01-05'],['t2','2000','2025-11-01','2025-12-01','2026-01-05'],['t2','2000','2025-11-02','2026-01-05','2026-02-04'],['t3','3000','2025-11-01','2025-12-01','2026-01-02']];let t1Order,t1Sub;
  for(let i=0;i<terms.length;i++){
   const [tenant,payer,paid,start,end]=terms[i],order='20000000-0000-4000-8000-00000000000'+(i+1),sub='40000000-0000-4000-8000-00000000000'+(i+1);if(i===0){t1Order=order;t1Sub=sub;}
   await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'p','v','Basic','{}',100,'XTR',30,'paid',$4,$4::timestamptz+interval '1 day')",[order,tenant,payer,paid]);
   await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,100,'XTR',$5)",['charge-'+i,order,tenant,payer,paid]);
   await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'p','v','{\"posts\":10,\"postTypes\":[\"text\"]}',$4,$5)",[sub,order,tenant,start,end]);
  }
  await db.exec("INSERT INTO saas_queue_tenants(tenant_id,quota_timezone,created_at) VALUES('t1','UTC','2026-01-01'); INSERT INTO saas_usage(tenant_id,day,published,pending,uncertain) VALUES('t1','2026-01-03',3,1,2),('t1','2026-01-02',8,2,1);");
  await db.exec('CREATE ROLE notify_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO notify_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO notify_runtime; SET ROLE notify_runtime');
  const pool={connect:async()=>({query:db.query.bind(db),release(){}})},service=createNotificationService(createNotificationRepository(pool),{sweepEnabled:true,clock:()=>now,tenantBatch:1,recipientBatch:1});
  assert.equal((await service.tick()).created,3);assert.equal((await service.tick()).created,0);assert.equal((await service.tick()).created,1);assert.equal((await service.tick()).created,1);assert.equal((await service.tick()).created,0);assert.equal((await service.tick()).created,0);assert.equal((await service.tick()).created,0);
  const a=await service.list(owner),m=await service.list(manager);assert.deepEqual(a.items.map(x=>x.kind).sort(),['payment_confirmed','quota_near','subscription_expiring']);assert.deepEqual(m.items.map(x=>x.kind).sort(),['quota_near','support_reply']);assert.deepEqual(a.items.find(x=>x.kind==='quota_near').details,{quotaDay:'2026-01-03',cap:'10',published:'3',uncertain:'2',pending:'3',used:'8'});assert.equal((await service.list(other)).items.length,0);assert.deepEqual((await service.list(expired)).items.map(x=>x.kind),['subscription_expired']);assert.equal(m.items.find(x=>x.kind==='support_reply').id,supportId);
  const paid=a.items.find(x=>x.kind==='payment_confirmed');await assert.rejects(service.acknowledge({...manager,notificationId:paid.id}),{code:'NOTIFICATION_NOT_FOUND'});await service.acknowledge({...owner,notificationId:paid.id});assert.equal((await service.list(owner)).unreadCount,'2');await service.updatePreferences({...owner,preferences:{paymentEvents:false}});
  await db.query('UPDATE billing_payments SET refunded_at=$1 WHERE order_id=$2',[now,t1Order]);await db.query('UPDATE billing_subscriptions SET revoked_at=$1 WHERE id=$2',[now,t1Sub]);for(let i=0;i<6;i++)await service.tick();assert.ok(!(await service.list(owner)).items.some(x=>x.kind==='payment_refunded'));await service.updatePreferences({...owner,preferences:{paymentEvents:true}});for(let i=0;i<6;i++)await service.tick();assert.equal((await service.list(owner)).items.filter(x=>x.kind==='payment_refunded').length,1);
  // A verified BluePal receipt is notified in integer toman, never as Stars.
  const bpOrder='20000000-0000-4000-8000-000000000099';
  await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,'t2','2000','p','v','Basic','{}',1190000,'IRR',30,'paid',$2,$2::timestamptz+interval '1 day')",[bpOrder,now]);
  await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES('bluepal:fixture',$1,'t2','2000',1190000,'IRR',$2)",[bpOrder,now]);
  for(let i=0;i<6;i++)await service.tick();const bp=(await service.list(other)).items.find(x=>x.targetId===bpOrder);assert.deepEqual(bp.details,{amountToman:'119000',currency:'IRR',eventAt:now.toISOString()});assert.ok(!(await service.list(owner)).items.some(x=>x.targetId===bpOrder));
  await db.exec("UPDATE saas_members SET role='channel_manager' WHERE tenant_id='t1' AND user_id='1000'");assert.ok(!(await service.list(owner)).items.some(x=>x.kind.startsWith('payment_')||x.kind.startsWith('subscription_')));assert.equal((await db.query('SELECT count(*)::int AS n FROM saas_customer_notifications')).rows[0].n,0);
 }finally{await db.close();}
});
