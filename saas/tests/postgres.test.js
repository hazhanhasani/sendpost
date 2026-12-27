import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createBillingRepository} from '../billing/postgres.js';
import {createBillingService} from '../billing/service.js';
const url=process.env.SAAS_TEST_DATABASE_URL;
test('real PostgreSQL schema, RLS and idempotent concurrent payment', {skip:!url}, async()=>{
 const {Pool}=await import('pg');
 const pool=new Pool({connectionString:url,max:5});
 const schema='saas_test_'+randomUUID().replaceAll('-',''),role=schema+'_app';
 const admin=await pool.connect();let scoped;
 try{
  await admin.query('CREATE SCHEMA '+schema);await admin.query('CREATE ROLE '+role+' NOSUPERUSER NOBYPASSRLS');
  await admin.query('SET search_path TO '+schema);
  for(const path of ['../migrations/0001-core.sql','../billing/001_billing.sql'])await admin.query(await readFile(new URL(path,import.meta.url),'utf8'));
  await admin.query("INSERT INTO saas_tenants(id,name) VALUES ('a','A'),('b','B')");
  await admin.query('GRANT USAGE ON SCHEMA '+schema+' TO '+role);
  await admin.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA '+schema+' TO '+role);
  await admin.query('SET ROLE '+role);
  for(const [t,id] of [['a','-1001'],['b','-1002']]){
   await admin.query('BEGIN');await admin.query("SELECT set_config('app.tenant_id',$1,true)",[t]);await admin.query('INSERT INTO saas_channels(tenant_id,id,title) VALUES($1,$2,$1)',[t,id]);await admin.query('COMMIT')
  }
  await admin.query('BEGIN');await admin.query("SELECT set_config('app.tenant_id','a',true)");
  assert.deepEqual((await admin.query('SELECT tenant_id FROM saas_channels')).rows,[{tenant_id:'a'}]);await admin.query('COMMIT');
  assert.equal((await admin.query('SELECT * FROM saas_channels')).rowCount,0);
  await admin.query('RESET ROLE');
  scoped=new Pool({connectionString:url,options:'-c search_path='+schema,max:4});
  const repo=createBillingRepository(scoped),billing=createBillingService(repo,{enabled:true});
  await repo.transaction(tx=>tx.publishPlanVersion({planId:'basic',name:'Test fixture',amount:10,durationDays:30,limits:{channels:1,posts:3},active:true}));
  const order=await billing.createOrder({tenantId:'a',payerId:'42',planId:'basic'});
  const invoice=order.invoice;
  assert.equal((await billing.preCheckout({id:'checkout',from:{id:42},invoice_payload:invoice.payload,currency:'XTR',total_amount:10})).ok,true);
  const event={from:{id:42},successful_payment:{invoice_payload:invoice.payload,currency:'XTR',total_amount:10,telegram_payment_charge_id:'test-charge-'+schema}};
  const results=await Promise.all([billing.successfulPayment(event),billing.successfulPayment(event)]);
  assert.equal(results.filter(x=>x.duplicate).length,1);assert.equal((await billing.entitlement('a')).limits.posts,3);assert.equal(await billing.entitlement('b'),null);
 }finally{if(scoped)await scoped.end();await admin.query('ROLLBACK').catch(()=>{});await admin.query('RESET ROLE');await admin.query('RESET search_path');await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await admin.query('DROP ROLE IF EXISTS '+role);admin.release();await pool.end()}
})
