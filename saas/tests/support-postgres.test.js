import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createSupportService} from '../support/service.js';
import {createSupportRepository} from '../support/postgres.js';
import {createAdminAuth} from '../admin/auth.js';
const engine=process.env.SUPPORT_TEST_PGLITE_MODULE;
test('support messages, tenant isolation, admin role, notifications and closure', {skip:!engine},async()=>{
 const {PGlite}=await import(engine);const db=new PGlite();
 const pool={async connect(){return {async query(sql,params=[]){const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}},release(){}}}};
 try{
  for(const path of ['../migrations/0001-core.sql','../admin/migrations/0001-admin.sql','../support/migrations/0001-support.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
  const principalId='11111111-1111-4111-8111-111111111111';
  await db.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','fixture','fixture',true)",[principalId]);
  await db.exec("INSERT INTO saas_tenants(id,name) VALUES('a','A'),('b','B'); INSERT INTO saas_users(id,display_name) VALUES('42','A'),('43','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES('a','42','customer'),('b','43','customer'); CREATE ROLE support_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO support_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO support_runtime; GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO support_runtime; SET ROLE support_runtime");
  const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:principalId,username:'owner',role:'super_admin'})})},{masterKey:Buffer.alloc(32,7)});
  const principal=await auth.authenticate('a'.repeat(43));
  const service=createSupportService(createSupportRepository(pool));
  const a={tenantId:'a',actorId:'42'},b={tenantId:'b',actorId:'43'};
  const started=await service.open({...a,subject:'Setup help',text:'Question'});assert.equal(started.ok,true);
  const scope={...a,ticketId:started.ticketId};
  assert.equal((await service.messages({...b,ticketId:started.ticketId})).ok,false);
  assert.equal((await service.reply({...b,ticketId:started.ticketId,text:'forged cross tenant reply'})).ok,false);
  assert.equal((await service.reply({...scope,text:'Followup'})).ok,true);
  assert.equal((await service.adminReply({principal,tenantId:'a',ticketId:started.ticketId,text:'Resolved',close:true})).state,'closed');
  assert.equal((await service.messages(scope)).items.length,3);
  assert.equal((await service.reply({...scope,text:'closed'})).ok,false);
  const alerts=(await service.notifications(a)).items;assert.equal(alerts.length,1);assert.equal(alerts[0].kind,'support_closed');
  assert.equal((await service.notifications(b)).items.length,0);
  assert.equal((await service.acknowledge({...b,notificationId:alerts[0].id})).ok,false);
  assert.equal((await service.acknowledge({...a,notificationId:alerts[0].id})).ok,true);
  assert.ok((await service.notifications(a)).items[0].read_at);
  assert.equal((await db.query('SELECT * FROM saas_support_messages')).rows.length,0);
  assert.equal((await db.query('SELECT * FROM saas_customer_notifications')).rows.length,0);
 }finally{await db.close()}
});
