import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createAdminAuth} from '../admin/auth.js';
import {createFinanceReportingService,createFinanceReportingRepository} from '../billing/finance-reporting.js';
const modulePath=process.env.BILLING_TEST_PGLITE_MODULE||process.env.AI_TEST_PGLITE_MODULE;
test('finance PostgreSQL real-ledger sums, non-BYPASSRLS tenant aggregation and customer-safe export',{skip:!modulePath},async()=>{
 const {PGlite}=await import(modulePath),db=new PGlite(),adminId='10000000-0000-4000-8000-000000000001';const now=new Date('2026-01-03T00:00:00Z'),from='2025-12-01',to='2026-01-03';
 try{
  for(const path of ['../migrations/0001-core.sql','../admin/migrations/0001-admin.sql','../billing/001_billing.sql','../ai/migrations/0001-ai.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
  await db.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'finance','finance_manager','synthetic','synthetic',true)",[adminId]);
  await db.exec("INSERT INTO saas_users(id,display_name) VALUES('1000','A'),('2000','B'),('3000','Manager'); INSERT INTO saas_tenants(id,name) VALUES('t1','A'),('t2','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES('t1','1000','customer'),('t2','2000','customer'),('t1','3000','channel_manager'); INSERT INTO billing_plans(id,name,active) VALUES('p','Current',true); INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('v1','p','Original',100,'XTR',30,'{}'),('v2','p','Current',200,'XTR',30,'{}'); UPDATE billing_plans SET current_version_id='v2' WHERE id='p';");
  const order1='20000000-0000-4000-8000-000000000001',order2='20000000-0000-4000-8000-000000000002',sub1='30000000-0000-4000-8000-000000000001',sub2='30000000-0000-4000-8000-000000000002';
  for(const [order,tenant,payer,version,name,amount,paid,expires,sub,end,refund] of [
   [order1,'t1','1000','v1','=2+2',100,'2026-01-01','2026-01-02',sub1,'2026-01-31',null],
   [order2,'t2','2000','v2','old refunded',200,'2025-11-01','2025-11-02',sub2,'2025-12-01','2026-01-02']]){
   await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'p',$4,$5,'{}',$6,'XTR',30,'paid',$7,$8)",[order,tenant,payer,version,name,amount,paid,expires]);
   await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at,refunded_at) VALUES($1,$2,$3,$4,$5,'XTR',$6,$7)",['charge-'+tenant,order,tenant,payer,amount,paid,refund]);
   await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at,revoked_at) VALUES($1,$2,$3,'p',$4,'{}',$5,$6,$7)",[sub,order,tenant,version,paid,end,refund]);
  }
  await db.exec("INSERT INTO saas_channels(tenant_id,id,title) VALUES('t1','c1','A'),('t2','c2','B'); INSERT INTO saas_ai_models(id,provider_id,roles,priority,input_microusd_per_million_tokens,output_microusd_per_million_tokens,timeout_ms) VALUES('writer','test',ARRAY['writer'],1,1,1,1000);");
  for(const [tenant,channel,res,state,max,charged] of [['t1','c1','r1','charged',100,10],['t1','c1','r2','uncertain',20,20],['t1','c1','r3','reserved',30,0],['t2','c2','r4','charged',100,7],['t2','c2','r5','released',40,0]]){
   await db.query("INSERT INTO saas_ai_claims(tenant_id,channel_id,job_id,created_at) VALUES($1,$2,$3,'2026-01-01')",[tenant,channel,res]);
   await db.query("INSERT INTO saas_ai_reservations(tenant_id,id,channel_id,job_id,model_id,provider_id,created_at,settled_at,max_tokens,max_microusd,charged_tokens,charged_microusd,state) VALUES($1,$2,$3,$2,'writer','test','2026-01-01',$4,$5,$5,$6,$6,$7)",[tenant,res,channel,state==='reserved'?null:'2026-01-01',max,charged,state]);
  }
  await db.exec('CREATE ROLE finance_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO finance_runtime; GRANT SELECT, UPDATE ON ALL TABLES IN SCHEMA public TO finance_runtime; SET ROLE finance_runtime');
  const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:adminId,username:'finance',role:'finance_manager'})})},{masterKey:Buffer.alloc(32,7)});const principal=await auth.authenticate('a'.repeat(43));const pool={connect:async()=>({query:db.query.bind(db),release(){}})},service=createFinanceReportingService(createFinanceReportingRepository(pool),{clock:()=>now});
  const all=await service.adminReport({principal,from,to});assert.equal(all.receipts.confirmedReceivedXtr,'100');assert.equal(all.receipts.confirmedRefundedXtr,'200');assert.equal(all.receipts.netConfirmedXtr,'-100');assert.equal(all.subscriptions.active,'1');assert.equal(all.subscriptions.refunded,'1');assert.equal(all.ai.chargedMicrousd,'17');assert.equal(all.ai.uncertainMicrousd,'20');assert.equal(all.ai.reservedMicrousd,'30');assert.equal(all.ai.releasedCount,'1');assert.equal(all.ai.tenantCount,'2');assert.equal(all.ledger.items.find(x=>x.eventType==='receipt').planVersionId,'v1');
  const own=await service.customerReport({tenantId:'t1',userId:'1000',from,to});assert.equal(own.ai.chargedMicrousd,'10');assert.equal(own.receipts.confirmedRefundedXtr,'0');assert.ok(own.ledger.items.every(x=>x.tenantId==='t1'));await assert.rejects(service.customerReport({tenantId:'t2',userId:'1000',from,to}),{code:'ACCESS_DENIED'});await assert.rejects(service.customerReport({tenantId:'t1',userId:'3000',from,to}),{code:'ACCESS_DENIED'});
  const csv=await service.customerCsv({tenantId:'t1',userId:'1000',from,to});assert.equal(csv.rowCount,1);assert.ok(csv.csv.includes(`"'=2+2"`));assert.ok(!csv.csv.includes(order2));assert.equal((await db.query('SELECT count(*)::int AS n FROM saas_ai_reservations')).rows[0].n,0);
 }finally{await db.close();}
});
