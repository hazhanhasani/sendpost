import test from 'node:test';
import assert from 'node:assert/strict';
import {provisionOperator,revokeOperator,OPERATOR_NAME} from '../admin/operator.js';
import {verifyPassword,decryptTotpSeed} from '../admin/auth.js';
const key=Buffer.alloc(32,7),credentials={password:'fixture-only-long-random-password',seedHex:'16'.repeat(20)};
function fixture({owner=true,existing=null,failAudit=false}={}){
 let account=existing,revokedSessions=0,committed=false,rolledBack=false;
 const audits=[];
 const client={async query(sql,p=[]){
  if(sql==='BEGIN')return {};
  if(sql==='COMMIT'){committed=true;return {}}
  if(sql==='ROLLBACK'){rolledBack=true;return {}}
  if(sql.startsWith('LOCK TABLE'))return {};
  if(sql.startsWith('SELECT id FROM saas_admins WHERE role='))return {rows:owner?[{id:'owner'}]:[]};
  if(sql.startsWith('SELECT id,role,active FROM saas_admins'))return {rows:account?[account]:[]};
  if(sql.startsWith('INSERT INTO saas_admins')){account={id:p[0],username:p[1],role:'administrator',password_hash:p[2],totp_ciphertext:p[3],active:true};return {rowCount:1}}
  if(sql.startsWith('UPDATE saas_admins')){account.active=false;return {rowCount:1}}
  if(sql.startsWith('DELETE FROM saas_admin_sessions')){revokedSessions++;return {rowCount:1}}
  if(sql.startsWith('INSERT INTO saas_audit')){if(failAudit)throw Error('fixture');audits.push(p);return {rowCount:1}}
  throw Error('unexpected query '+sql)
 },release(){}};
 return {pool:{connect:async()=>client},get account(){return account},get committed(){return committed},get rolledBack(){return rolledBack},get revokedSessions(){return revokedSessions},audits};
}
test('operator provisions only a separate administrator with encrypted MFA and auditable action',async()=>{
 const f=fixture();assert.equal(await provisionOperator(f.pool,key,credentials),'created');
 assert.equal(f.account.username,OPERATOR_NAME);assert.equal(f.account.role,'administrator');assert.equal(f.account.active,true);
 assert.equal(await verifyPassword(credentials.password,f.account.password_hash),true);
 assert.equal(decryptTotpSeed(f.account.totp_ciphertext,key,f.account.id).toString('hex'),credentials.seedHex);
 assert.ok(f.committed);assert.equal(f.audits.length,1);assert.ok(!JSON.stringify(f.audits).includes(credentials.password));
});
test('existing identities never overwritten or elevated, and an active owner must already exist',async()=>{
 const existing={id:'reserved',role:'super_admin',active:true};
 let f=fixture({existing});await assert.rejects(provisionOperator(f.pool,key,credentials));assert.equal(f.account.role,'super_admin');assert.ok(f.rolledBack);
 f=fixture({owner:false});await assert.rejects(provisionOperator(f.pool,key,credentials));assert.equal(f.account,null);
 f=fixture({existing:{id:'operator',role:'administrator',active:true}});assert.equal(await provisionOperator(f.pool,key,credentials),'already_exists');assert.equal(f.audits.length,0);
});
test('operator revocation disables only the dedicated administrator and deletes all its sessions',async()=>{
 const f=fixture({existing:{id:'operator',role:'administrator',active:true}});
 assert.equal(await revokeOperator(f.pool),'revoked');assert.equal(f.account.active,false);assert.equal(f.revokedSessions,1);assert.ok(f.committed);
 const g=fixture({existing:{id:'owner',role:'super_admin',active:true}});await assert.rejects(revokeOperator(g.pool));assert.equal(g.account.active,true);
});
test('real PostgreSQL operator MFA is scoped to administrator and revocation invalidates actual session',{skip:!process.env.SAAS_TEST_DATABASE_URL},async()=>{
 const {Pool}=await import('pg'),{randomUUID}=await import('node:crypto'),{readFile}=await import('node:fs/promises');
 const {createAdminAuth,generateTotp,canAdmin}=await import('../admin/auth.js'),{createAdminRepository}=await import('../admin/postgres.js');
 const schema='operator_test_'+randomUUID().replaceAll('-','');
 const base=new Pool({connectionString:process.env.SAAS_TEST_DATABASE_URL,max:1});let scoped;
 try{
  await base.query('CREATE SCHEMA '+schema);scoped=new Pool({connectionString:process.env.SAAS_TEST_DATABASE_URL,options:'-c search_path='+schema,max:2});
  await scoped.query(await readFile(new URL('../admin/migrations/0001-admin.sql',import.meta.url),'utf8'));
  await scoped.query("CREATE TABLE saas_audit (actor_id text NOT NULL,action text NOT NULL,target_id text); INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES('00000000-0000-4000-8000-000000000001','fixture-owner','super_admin','unused','unused',true)");
  assert.equal(await provisionOperator(scoped,key,credentials),'created');
  const auth=createAdminAuth(createAdminRepository(scoped),{masterKey:key});
  const result=await auth.login({username:OPERATOR_NAME,password:credentials.password,otp:generateTotp(Buffer.from(credentials.seedHex,'hex'),Date.now()),clientKey:'fixture-operator'});
  assert.equal(result.principal.role,'administrator');assert.equal(canAdmin(result.principal,'channels.write'),true);for(const perm of ['billing.write','system.write','admins.write'])assert.equal(canAdmin(result.principal,perm),false);
  assert.equal(await revokeOperator(scoped),'revoked');assert.equal(await auth.authenticate(result.token),null);
  assert.equal((await scoped.query("SELECT count(*)::int AS n FROM saas_admins WHERE role='super_admin' AND active")).rows[0].n,1);
 }finally{if(scoped)await scoped.end();await base.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await base.end();}
});
