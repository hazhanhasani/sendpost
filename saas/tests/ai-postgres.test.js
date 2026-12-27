import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createPgGatewayStores,verifiedAILimits} from '../ai/postgres.js';
const modulePath=process.env.AI_TEST_PGLITE_MODULE;
test('AI quota adapter PostgreSQL schema, scope, reserves and conservative settlement',{skip:!modulePath},async()=>{
 const {PGlite}=await import(modulePath);const db=new PGlite();
 const runtime={async connect(){return {async query(sql,params=[]){const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}},release(){}}}};
 const scopes={dailyTokens:1000,monthlyTokens:2000,dailyMicrousd:100,monthlyMicrousd:200,concurrency:1};
 const limits={channels:1,posts:3,postTypes:['text'],ai:{allowedModelIds:['writer'],tenant:scopes,channel:scopes,model:scopes}};
 const start='2026-12-01T00:00:00Z',end='2027-01-01T00:00:00Z';
 try{
  for(const p of ['../migrations/0001-core.sql','../billing/001_billing.sql','../ai/migrations/0001-ai.sql'])
   await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
  await db.exec("INSERT INTO saas_tenants(id,name) VALUES ('tenant-a','A'),('tenant-b','B')");
  await db.exec("INSERT INTO billing_plans(id,name,active) VALUES ('test','Test',true)");
  await db.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES ('test-v','test','Test',1,'XTR',30,$1)",[JSON.stringify(limits)]);
  for(const [i,t,c] of [[1,'tenant-a','channel-a'],[2,'tenant-b','channel-b']]){
   const order='00000000-0000-4000-8000-00000000000'+i,sub='00000000-0000-4000-9000-00000000000'+i;
   await db.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused) VALUES($1,$2,'test',true,false)",[t,c]);
   await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,'1','test','test-v','Test',$3,1,'XTR',30,'paid',$4,$5)",[order,t,JSON.stringify(limits),start,end]);
   await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,'1',1,'XTR',$4)",['charge-'+i,order,t,start]);
   await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'test','test-v',$4,$5,$6)",[sub,order,t,JSON.stringify(limits),start,end]);
  }
  await db.exec("UPDATE saas_feature_flags SET enabled=true WHERE name='ai_inference'; INSERT INTO saas_ai_models(id,provider_id,enabled,roles,priority,input_microusd_per_million_tokens,output_microusd_per_million_tokens,timeout_ms) VALUES('writer','freemodel',true,ARRAY['writer'],1,1000,1000,1000),('editor','freemodel',true,ARRAY['editor'],2,1000,1000,1000)");
  await db.exec("CREATE ROLE ai_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO ai_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ai_runtime; SET ROLE ai_runtime");
  let time=Date.parse('2026-12-26T23:59:00Z');
  const a=createPgGatewayStores(runtime,'tenant-a',{now:()=>time}),b=createPgGatewayStores(runtime,'tenant-b',{now:()=>time});
  const ctx={tenantId:'tenant-a',channelId:'channel-a',jobId:'job-1'};
  assert.deepEqual((await a.catalog.list(ctx)).map(x=>x.id),['writer']);
  assert.deepEqual(await a.catalog.list({...ctx,tenantId:'tenant-b'}),[]);
  assert.equal(await a.state.claimJob({...ctx,channelId:'channel-b'}),false);
  assert.equal(await a.state.claimJob(ctx),true);assert.equal(await a.state.claimJob(ctx),false);
  const request={...ctx,attemptId:'attempt-1',modelId:'writer',providerId:'freemodel',maxTokens:800,maxMicrousd:80};
  const r=await a.budget.reserve(request);assert.equal(r.granted,true);
  assert.equal((await a.budget.reserve({...request,attemptId:'attempt-2'})).granted,false);
  assert.equal((await a.budget.reserve({...request,tenantId:'tenant-b'})).granted,false);
  await assert.rejects(b.budget.settle({reservationId:r.reservationId,state:'released'}),/reservation_not_found/);
  await a.budget.settle({reservationId:r.reservationId,state:'uncertain',usage:null});
  await a.budget.settle({reservationId:r.reservationId,state:'uncertain',usage:null});
  await assert.rejects(a.budget.settle({reservationId:r.reservationId,state:'released'}),/already_settled/);
  assert.equal((await a.budget.reserve({...request,attemptId:'attempt-3',maxTokens:201,maxMicrousd:1})).granted,false);
  const r2=await a.budget.reserve({...request,attemptId:'attempt-4',maxTokens:100,maxMicrousd:10});assert.equal(r2.granted,true);
  await a.budget.settle({reservationId:r2.reservationId,state:'charged',usage:{inputTokens:40,outputTokens:20},actualMicrousd:5});
  const bctx={tenantId:'tenant-b',channelId:'channel-b',jobId:'job-1'};assert.equal(await b.state.claimJob(bctx),true);
  assert.equal((await b.budget.reserve({...request,...bctx})).granted,true); // same attempt ID in distinct tenant
  await a.state.record({tenantId:'tenant-a',modelId:'writer',providerId:'freemodel',status:'uncertain',cooldownUntil:time+1000,latencyMs:1});
  assert.equal((await a.state.load({tenantId:'tenant-a',modelId:'writer',providerId:'freemodel'})).attempts,1);
  assert.equal(await b.state.load({tenantId:'tenant-b',modelId:'writer',providerId:'freemodel'}),null);
  time+=120000; // next UTC day; month usage still applies
  const next=await a.budget.reserve({...request,attemptId:'attempt-5',maxTokens:1000,maxMicrousd:100});assert.equal(next.granted,true);
  await a.budget.settle({reservationId:next.reservationId,state:'released'});
  // Keep the paid term active across UTC month boundaries. Earlier uncertain charges still count.
  await db.query("UPDATE billing_subscriptions SET ends_at='2027-01-03T00:00:00Z' WHERE tenant_id='tenant-a'");
  time=Date.parse('2027-01-01T00:00:00Z');
  assert.equal((await a.budget.reserve({...request,attemptId:'new-month-1',maxTokens:900,maxMicrousd:90})).granted,true);
  await a.budget.settle({reservationId:'new-month-1',state:'uncertain',usage:null});
  time=Date.parse('2027-01-02T00:00:00Z');
  assert.equal((await a.budget.reserve({...request,attemptId:'new-month-2',maxTokens:300,maxMicrousd:10})).granted,false);
  assert.equal((await a.budget.reserve({...request,attemptId:'new-month-3',maxTokens:100,maxMicrousd:30})).granted,false);
  time=Date.parse('2027-01-03T00:00:00Z');assert.deepEqual(await a.catalog.list(ctx),[]);assert.equal((await a.budget.reserve({...request,attemptId:'expired'})).granted,false);
  // RLS denies unscoped reads even with runtime table privileges.
  assert.equal((await db.query('SELECT * FROM saas_ai_reservations')).rows.length,0);
 }finally{await db.close()}
});
test('immutable snapshot must explicitly declare every positive AI limit',()=>{
 const cap={dailyTokens:10,monthlyTokens:100,dailyMicrousd:10,monthlyMicrousd:100,concurrency:1};
 const limits={ai:{allowedModelIds:['writer'],tenant:cap,channel:cap,model:cap}};
 assert.ok(verifiedAILimits(limits));
 assert.equal(verifiedAILimits({}),null);
 assert.equal(verifiedAILimits({ai:{...limits.ai,model:{...cap,dailyTokens:0}}}),null);
 assert.equal(verifiedAILimits({ai:{...limits.ai,channel:{...cap,monthlyMicrousd:undefined}}}),null);
});
