import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createMediaRepository} from '../media/postgres.js';
import {createMediaService,createPrivateMediaStorage} from '../media/index.js';
import {fixtureQuarantine} from './fixtures/media-validation.js';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const url=process.env.SAAS_TEST_DATABASE_URL;
test('real PostgreSQL media migration, tenant RLS, quota race and consent lifecycle',{skip:!url},async()=>{
 const {Pool}=await import('pg'),pool=new Pool({connectionString:url,max:5});
 const schema='media_test_'+randomUUID().replaceAll('-',''),role=schema+'_app',admin=await pool.connect();let restricted;const root=await mkdtemp(join(tmpdir(),'sendpost-media-pg-'));
 try{
  await admin.query('CREATE SCHEMA '+schema);await admin.query('CREATE ROLE '+role+' NOSUPERUSER NOBYPASSRLS');await admin.query('SET search_path TO '+schema);
  for(const path of ['../migrations/0001-core.sql','../billing/001_billing.sql','../media/migrations/0001-media.sql','../media/migrations/0002-media-validation.sql'])await admin.query(await readFile(new URL(path,import.meta.url),'utf8'));
  await admin.query("INSERT INTO saas_tenants(id,name) VALUES ('a','A'),('b','B')");
  await admin.query("INSERT INTO saas_users(id,display_name) VALUES ('42','A'),('84','B')");
  await admin.query("INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('a','42','customer'),('b','84','channel_manager')");
  await admin.query('GRANT USAGE ON SCHEMA '+schema+' TO '+role);await admin.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA '+schema+' TO '+role);await admin.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA '+schema+' TO '+role);
  const ts=Date.now(),before=new Date(ts-86400000),until=new Date(ts+86400000),caps={channels:1,posts:3,postTypes:['text','image'],ai:{maxChars:500},media:{maxFileBytes:100,maxTenantBytes:200,maxTenantAssets:1}};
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
  const storage=await createPrivateMediaStorage({root,masterKey:Buffer.alloc(32,7),maxDiskBytes:4096,minFreeBytes:0});
  const media=createMediaService(createMediaRepository(restricted),{storage,quarantine:fixtureQuarantine(),limits:{maxFileBytes:100,maxTenantBytes:200,maxTenantAssets:2}});
  const scope={tenantId:'a',actorId:'42',channelId:'-10012345'},input={...scope,bytes:Buffer.from('allowed note'),mime:'text/plain',filename:'a.txt',consent:true,rights:'owner_provided',evidence:'I created this'};
  const race=await Promise.all([media.upload(input),media.upload({...input,bytes:Buffer.from('another allowed note')})]);
  assert.equal(race.filter(x=>x.ok).length,1);assert.equal(race.find(x=>!x.ok).code,'media_limit');
  const a=race.find(x=>x.ok).asset;assert.equal((await media.list(scope)).length,1);
  await admin.query('BEGIN');await admin.query("SELECT set_config('app.tenant_id','a',true)");const proof=(await admin.query('SELECT validation FROM saas_media_assets WHERE id=$1',[a.id])).rows[0].validation;await admin.query('COMMIT');assert.equal(proof.scanner,'fixture-scanner');assert.equal(proof.decoder,'fixture-decoder');assert.equal(proof.digest,undefined);
  assert.equal(await media.read({...scope,tenantId:'b',actorId:'84',channelId:'-10067890',assetId:a.id}),null);
  assert.equal((await restricted.query('SELECT * FROM saas_media_assets')).rowCount,0);
  await admin.query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id='a'");
  assert.equal((await media.upload(input)).ok,false);
  assert.ok(await media.remove({...scope,assetId:a.id}));assert.deepEqual(await media.list(scope),[]);
 }finally{
  await restricted?.end();await admin.query('RESET search_path').catch(()=>{});await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE').catch(()=>{});await admin.query('DROP ROLE IF EXISTS '+role).catch(()=>{});admin.release();await pool.end();await rm(root,{recursive:true,force:true});
 }
});
