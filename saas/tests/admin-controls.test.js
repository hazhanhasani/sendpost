import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdminControlService,validateAdminControl} from '../admin/controls.js';
test('admin controls require exact explicit confirmation, safe identifiers and no live modes',()=>{
 const user={action:'set_disabled',tenantId:'tenant-a',userId:'1234',disabled:true,confirm:true};
 assert.deepEqual(validateAdminControl('users',user),user);
 for(const x of [{...user,confirm:false},{...user,userId:'fake'},{...user,actorId:'forged'},{...user,disabled:'true'}])assert.throws(()=>validateAdminControl('users',x));
 const channel={action:'set_channel',tenantId:'tenant-a',channelId:'-100123',paused:false,timezone:'Asia/Tehran',quietStart:'00:00',quietEnd:'09:00',publicationMode:'approval',confirm:true};
 assert.deepEqual(validateAdminControl('channels',channel),channel);
 for(const x of [{...channel,publicationMode:'automatic'},{...channel,timezone:'invalid'},{...channel,quietStart:'25:00'},{...channel,channelId:'123'}])assert.throws(()=>validateAdminControl('channels',x));
});
test('fabricated MFA admin cannot mutate customer or channel',async()=>{
 const service=createAdminControlService({mutate:async()=>{throw Error('must not call')}});
 await assert.rejects(service.mutate({principal:{role:'super_admin',id:'fake'},section:'users',input:{action:'set_disabled',tenantId:'a',userId:'12',disabled:true,confirm:true}}),/permission_denied/);
});
test('real PostgreSQL restricted role: customer disable preserves paid records, channel isolation, inactive subscription denied',{skip:!process.env.AI_TEST_PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.AI_TEST_PGLITE_MODULE);const {readFile}=await import('node:fs/promises');
 const {createAdminAuth}=await import('../admin/auth.js');const {createAdminControlRepository}=await import('../admin/controls.js');
 const db=new PGlite(),pool={async connect(){return {async query(sql,params=[]){const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}},release(){}}}};
 try{
  for(const path of ['../migrations/0001-core.sql','../billing/001_billing.sql','../admin/migrations/0001-admin.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
  const principalId='11111111-1111-4111-8111-111111111111';
  await db.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','fixture','fixture',true)",[principalId]);
  await db.exec("INSERT INTO saas_tenants(id,name) VALUES('a','A'),('b','B'); INSERT INTO saas_users(id,display_name) VALUES('42','A'),('43','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES('a','42','customer'),('b','43','customer'); INSERT INTO saas_channels(tenant_id,id,title,verified,paused) VALUES('a','-100123','a',true,true),('b','-100124','b',true,true); INSERT INTO billing_plans(id,name,active) VALUES('test','test',true)");
  const limits=JSON.stringify({channels:1,posts:3,postTypes:['text']});
  await db.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('version','test','Test',1,'XTR',30,$1)",[limits]);
  const order='00000000-0000-4000-8000-000000000001',sub='00000000-0000-4000-9000-000000000001';
  await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,'a','42','test','version','Test',$2,1,'XTR',30,'paid',now()-interval '1 day',now()+interval '1 day')",[order,limits]);
  await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES('fixture',$1,'a','42',1,'XTR',now()-interval '1 day')",[order]);
  await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,'a','test','version',$3,now()-interval '1 day',now()+interval '29 days')",[sub,order,limits]);
  await db.exec("CREATE ROLE control_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO control_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO control_runtime; GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO control_runtime; SET ROLE control_runtime");
  const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:principalId,username:'owner',role:'super_admin'})})},{masterKey:Buffer.alloc(32,7)});
  const principal=await auth.authenticate('a'.repeat(43)),service=createAdminControlService(createAdminControlRepository(pool));
  const user={action:'set_disabled',tenantId:'a',userId:'42',disabled:true,confirm:true};
  assert.equal((await service.mutate({principal,section:'users',input:{...user,tenantId:'b'}})).ok,false);
  assert.equal((await service.mutate({principal,section:'users',input:user})).disabled,true);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM billing_subscriptions WHERE tenant_id='a' AND revoked_at IS NULL")).rows[0].n,1);
  assert.equal((await service.mutate({principal,section:'users',input:{...user,disabled:false}})).disabled,false);
  const channel={action:'set_channel',tenantId:'a',channelId:'-100123',paused:false,timezone:'Asia/Tehran',quietStart:'00:00',quietEnd:'09:00',publicationMode:'approval',confirm:true};
  assert.equal((await service.mutate({principal,section:'channels',input:{...channel,tenantId:'b'}})).ok,false);
  assert.equal((await service.mutate({principal,section:'channels',input:{...channel,tenantId:'b',channelId:'-100124'}})).code,'subscription_required');
  assert.equal((await service.mutate({principal,section:'channels',input:channel})).ok,true);
  assert.equal((await db.query("SELECT * FROM saas_channels")).rows.length,0);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM saas_audit WHERE action LIKE 'admin.%'")).rows[0].n,3);
  await db.query("UPDATE saas_admins SET active=false WHERE id=$1",[principalId]);
  assert.equal((await service.mutate({principal,section:'users',input:user})).ok,false)
 }finally{await db.close()}
});
