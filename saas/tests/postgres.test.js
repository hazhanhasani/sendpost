import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createBillingRepository} from '../billing/postgres.js';
import {createBillingService} from '../billing/service.js';
import {createAdminEnrollment,createEnrollmentRepository} from '../admin/enrollment.js';
import {generateTotp,createAdminAuth} from '../admin/auth.js';
import {createAdminRepository} from '../admin/postgres.js';
import {createBotConfiguration,createBotConfigurationRepository} from '../bot/configuration.js';
const url=process.env.SAAS_TEST_DATABASE_URL;
test('real PostgreSQL schema, RLS and idempotent concurrent payment', {skip:!url}, async()=>{
 const {Pool}=await import('pg');
 const pool=new Pool({connectionString:url,max:5});
 const schema='saas_test_'+randomUUID().replaceAll('-',''),role=schema+'_app';
 const admin=await pool.connect();let scoped,restricted;
 try{
  await admin.query('CREATE SCHEMA '+schema);await admin.query('CREATE ROLE '+role+' NOSUPERUSER NOBYPASSRLS');
  await admin.query('SET search_path TO '+schema);
  for(const path of ['../migrations/0001-core.sql','../billing/001_billing.sql','../admin/migrations/0001-admin.sql','../admin/migrations/0002-enrollment.sql','../bot/migrations/0001-bot-config.sql'])await admin.query(await readFile(new URL(path,import.meta.url),'utf8'));
  await admin.query("INSERT INTO saas_tenants(id,name) VALUES ('a','A'),('b','B')");
  await admin.query('GRANT USAGE ON SCHEMA '+schema+' TO '+role);
  await admin.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA '+schema+' TO '+role);
  await admin.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA '+schema+' TO '+role);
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
  // Exercise enrollment and replay protection as the non-superuser runtime role.
  restricted=new Pool({connectionString:url,options:'-c search_path='+schema+' -c role='+role,max:4});
  const roleRow=(await restricted.query('SELECT current_user AS role')).rows[0];assert.equal(roleRow.role,role);
  const key=Buffer.alloc(32,7),raw=Buffer.from('12345678901234567890'),seed='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  let now=Date.parse('2026-01-01T00:00:00Z');const enrollment=createAdminEnrollment(createEnrollmentRepository(restricted),{masterKey:key,clock:()=>new Date(now)});
  const invite=await enrollment.issueToken();
  const attempt={token:invite.token,username:'testowner',password:'unique test fixture password',seed,otp:generateTotp(raw,now),clientKey:'fixture'};
  const setup=await Promise.all([enrollment.enroll(attempt),enrollment.enroll({...attempt,username:'testother'})]);assert.equal(setup.filter(Boolean).length,1);
  assert.equal(await enrollment.issueToken(),null);
  const auth=createAdminAuth(createAdminRepository(restricted),{masterKey:key,clock:()=>new Date(now)});
  const username=setup[0]?'testowner':'testother';
  assert.equal(await auth.login({username,password:attempt.password,otp:attempt.otp,clientKey:'fixture'}),null);
  now+=31000;const login=await auth.login({username,password:attempt.password,otp:generateTotp(raw,now),clientKey:'fixture'});assert.ok(login?.principal);const configuration=createBotConfiguration(createBotConfigurationRepository(restricted),{masterKey:key,legacyBotId:'9088653821',fetcher:async()=>Response.json({ok:true,result:{is_bot:true,id:123456789,username:'SyntheticFixtureBot'}})});
  const fixtureToken='123456789:'+('a'.repeat(35));
  const provision=await configuration.configure({token:fixtureToken,principalId:login.principal.id});assert.equal(provision.username,'SyntheticFixtureBot');assert.ok(!JSON.stringify(provision).includes(fixtureToken));
  const persisted=await configuration.resolve();assert.equal(persisted.token,fixtureToken);assert.ok(!JSON.stringify(await configuration.status({principalId:login.principal.id})).includes(fixtureToken));
  await auth.logout(login.token);assert.equal(await auth.authenticate(login.token),null);

 }finally{if(restricted)await restricted.end();if(scoped)await scoped.end();await admin.query('ROLLBACK').catch(()=>{});await admin.query('RESET ROLE');await admin.query('RESET search_path');await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await admin.query('DROP ROLE IF EXISTS '+role);admin.release();await pool.end()}
})
