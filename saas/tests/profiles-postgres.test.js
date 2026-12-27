import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createProfileRepository} from '../profiles/postgres.js';
import {createProfileService} from '../profiles/service.js';

const url=process.env.SAAS_TEST_DATABASE_URL;
test('real PostgreSQL profile migration, tenant RLS, concurrent revision and consent sample lifecycle',{skip:!url},async()=>{
 const {Pool}=await import('pg'),pool=new Pool({connectionString:url,max:5});
 const schema='profile_test_'+randomUUID().replaceAll('-',''),role=schema+'_app',admin=await pool.connect();let restricted;
 try{
  await admin.query('CREATE SCHEMA '+schema);await admin.query('CREATE ROLE '+role+' NOSUPERUSER NOBYPASSRLS');await admin.query('SET search_path TO '+schema);
  for(const path of ['../migrations/0001-core.sql','../billing/001_billing.sql','../profiles/migrations/0001-profiles.sql'])await admin.query(await readFile(new URL(path,import.meta.url),'utf8'));
  await admin.query("INSERT INTO saas_tenants(id,name) VALUES ('a','A'),('b','B')");
  await admin.query("INSERT INTO saas_users(id,display_name) VALUES ('42','A'),('84','B')");
  await admin.query("INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('a','42','customer'),('b','84','channel_manager')");
  await admin.query('GRANT USAGE ON SCHEMA '+schema+' TO '+role);await admin.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA '+schema+' TO '+role);await admin.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA '+schema+' TO '+role);
  const ts=Date.now(),before=new Date(ts-86400000),until=new Date(ts+86400000),caps={channels:1,posts:3,postTypes:['text','image'],ai:{maxChars:500}};
  await admin.query("INSERT INTO billing_plans(id,name,active) VALUES ('p','test',true)");
  await admin.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES ('pv','p','test',10,'XTR',30,$1)",[JSON.stringify(caps)]);
  for(const [t,u,ch] of [['a','42','-10012345'],['b','84','-10067890']]){
   const order=randomUUID();
   await admin.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'p','pv','test',$4,10,'XTR',30,'paid',$5,$6)",[order,t,u,JSON.stringify(caps),before,until]);
   await admin.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,10,'XTR',$5)",[randomUUID(),order,t,u,before]);
   await admin.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'p','pv',$4,$5,$6)",[randomUUID(),order,t,JSON.stringify(caps),before,until]);
   await admin.query('BEGIN');await admin.query("SELECT set_config('app.tenant_id',$1,true)",[t]);await admin.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,publication_mode) VALUES($1,$2,$1,true,true,'draft')",[t,ch]);await admin.query('COMMIT');
  }
  restricted=new Pool({connectionString:url,options:'-c search_path='+schema+' -c role='+role,max:4});
  const config=createProfileService(createProfileRepository(restricted),{clock:()=>ts}),scope={tenantId:'a',actorId:'42',channelId:'-10012345'};
  const p={language:'kmr',topic:'culture',style:'friendly',minChars:20,maxChars:400,emojiPolicy:'minimal',emojis:['🌿'],hashtags:['#کوردی'],signature:'Original',types:['text']};
  assert.equal((await config.list({tenantId:'a',actorId:'42'})).length,1);assert.equal(await config.get({...scope,channelId:'-10067890'}),null);
  const results=await Promise.all([config.update({...scope,expectedRevision:0,profile:p}),config.update({...scope,expectedRevision:0,profile:{...p,style:'formal'}})]);
  assert.equal(results.filter(x=>x.ok).length,1);assert.equal(results.find(x=>!x.ok).code,'profile_conflict');
  const current=await config.get(scope);assert.equal(current.revision,1);assert.equal(current.profile.language,'kmr');
  assert.equal((await config.update({...scope,expectedRevision:1,profile:{...p,maxChars:501}})).code,'invalid_profile');
  assert.equal((await config.update({...scope,expectedRevision:1,profile:{...p,types:['video']}})).code,'invalid_profile');
  const sample={...scope,text:'A private original example for style analysis.',consent:true,rights:'owner_provided',evidence:'I allow this sample',expiresAt:until.toISOString()};
  const added=await config.addSample(sample);assert.equal(added.ok,true);assert.equal((await config.addSample(sample)).duplicate,true);
  assert.equal((await config.listSamples(scope)).length,1);
  assert.equal(await config.listSamples({...scope,tenantId:'b',actorId:'84'}),null);
  assert.equal((await restricted.query('SELECT * FROM saas_profile_samples')).rowCount,0);
  await admin.query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id='a'");
  assert.equal((await config.update({...scope,expectedRevision:1,profile:p})).ok,false);
  assert.equal(await config.revokeSample({...scope,sampleId:added.sampleId}),true);
  assert.deepEqual(await config.listSamples(scope),[]);
  // Profile updates never unpause or switch publication mode.
  await admin.query('BEGIN');await admin.query("SELECT set_config('app.tenant_id','a',true)");
  const ch=(await admin.query("SELECT paused,publication_mode FROM saas_channels WHERE id='-10012345'")).rows[0];await admin.query('COMMIT');
  assert.deepEqual(ch,{paused:true,publication_mode:'draft'});
 }finally{
  await restricted?.end();await admin.query('RESET search_path').catch(()=>{});await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE').catch(()=>{});await admin.query('DROP ROLE IF EXISTS '+role).catch(()=>{});admin.release();await pool.end();
 }
});
