import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createAdminAuth,hashPassword,encryptTotpSeed,generateTotp} from '../admin/auth.js';
import {createAdminRepository} from '../admin/postgres.js';
import {createBotConfiguration,createBotConfigurationRepository} from '../bot/configuration.js';
import {createBotLifecycle,createBotLifecycleRepository} from '../bot/lifecycle.js';

const url=process.env.SAAS_TEST_DATABASE_URL;
test('real PostgreSQL bot lifecycle uses authenticated MFA principal, encrypted token and atomic revision-bound verification',{skip:!url},async()=>{
 const {Pool}=await import('pg'),pool=new Pool({connectionString:url,max:5});
 const schema='botlife_test_'+randomUUID().replaceAll('-',''),role=schema+'_app',c=await pool.connect();let restricted;
 try{
  await c.query('CREATE SCHEMA '+schema);await c.query('CREATE ROLE '+role+' NOSUPERUSER NOBYPASSRLS');await c.query('SET search_path TO '+schema);
  for(const path of ['../migrations/0001-core.sql','../admin/migrations/0001-admin.sql','../bot/migrations/0001-bot-config.sql','../bot/migrations/0002-bot-lifecycle.sql'])await c.query(await readFile(new URL(path,import.meta.url),'utf8'));
  const id=randomUUID(),masterKey=Buffer.alloc(32,7),seed=Buffer.from('12345678901234567890'),password='synthetic admin passphrase only';
  const now=Date.now();
  await c.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin',$2,$3,true)",[id,await hashPassword(password),encryptTotpSeed(seed,masterKey,id)]);
  await c.query('GRANT USAGE ON SCHEMA '+schema+' TO '+role);await c.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA '+schema+' TO '+role);await c.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA '+schema+' TO '+role);
  restricted=new Pool({connectionString:url,options:'-c search_path='+schema+' -c role='+role,max:4});
  const auth=createAdminAuth(createAdminRepository(restricted),{masterKey,clock:()=>new Date(now)});
  const login=await auth.login({username:'owner',password,otp:generateTotp(seed,now),clientKey:'synthetic-fixture'});assert.ok(login?.principal);
  const principal=login.principal,botId='123456789',token=botId+':'+ 'A'.repeat(35),token2=botId+':'+ 'B'.repeat(35),secret='Synthetic_private_webhook_A1b2C3d4E5f6G7h8',origin='https://obs.bluepanel.sbs',expected=origin+'/subscription/telegram';
  const me=()=>Response.json({ok:true,result:{is_bot:true,id:Number(botId),username:'IndependentFixtureBot'}});
  const configuration=createBotConfiguration(createBotConfigurationRepository(restricted),{masterKey,legacyBotId:'9088653821',fetcher:async()=>me(),clock:()=>new Date(now)});
  const lifecycle=createBotLifecycle(createBotLifecycleRepository(restricted),{configuration,masterKey,legacyBotId:'9088653821',publicOrigin:origin,webhookSecret:secret,clock:()=>new Date(now),fetcher:async(path)=>path.endsWith('/getMe')?me():Response.json({ok:true,result:{url:expected,has_custom_certificate:false,pending_update_count:0}})});
  await assert.rejects(lifecycle.verify({principal:{id,role:'super_admin'},confirm:true}),{message:'permission_denied'});
  await configuration.configure({token,principalId:id});
  const ready=await lifecycle.verify({principal,confirm:true});assert.equal(ready.state,'ready_for_certification');assert.equal(ready.admissionEnabled,false);
  const rows=(await restricted.query('SELECT state,config_revision,revision,secret_digest FROM saas_customer_bot_lifecycle')).rows;assert.equal(rows.length,1);assert.equal(rows[0].config_revision,1);assert.equal(rows[0].revision,2);assert.ok(!JSON.stringify(rows).includes(secret));assert.ok(!JSON.stringify(rows).includes(token));
  assert.equal((await restricted.query('SELECT count(*)::int AS n FROM saas_customer_bot_lifecycle_audit')).rows[0].n,2);
  await configuration.configure({token:token2,principalId:id});assert.equal((await lifecycle.status({principal})).state,'configured_unverified');
  const stop=await lifecycle.suspend({principal,confirm:true});assert.equal(stop.state,'suspended');
  await assert.rejects(lifecycle.verify({principal,confirm:true}),{message:'bot_lifecycle_suspended'});
  assert.equal(lifecycle.authorizeIngress(secret),false);assert.equal((await restricted.query('SELECT count(*)::int AS n FROM saas_customer_bot_lifecycle_audit')).rows[0].n,3);
  assert.ok(!JSON.stringify(await lifecycle.status({principal})).includes(token2));
 }finally{
  await restricted?.end();await c.query('RESET search_path').catch(()=>{});await c.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE').catch(()=>{});await c.query('DROP ROLE IF EXISTS '+role).catch(()=>{});c.release();await pool.end();
 }
});
