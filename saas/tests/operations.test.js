import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createOperations} from '../admin/operations.js';
import {createAdminAuth} from '../admin/auth.js';

test('customer maintenance, one-way publishing stop, editable unpriced templates, revision checks and owner roles',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 for(const dir of ['migrations/0001-core','admin/migrations/0001-admin','billing/001_billing','admin/migrations/0004-operations'])
  await db.exec(await readFile(new URL('../'+dir+'.sql',import.meta.url),'utf8'));
 const query=(sql,p=[])=>db.query(sql,p),pool={query,connect:async()=>({query,release(){}})};
 const issue=async role=>{
  const id=randomUUID();await query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,$2,$2,'x','x',true)",[id,role]);
  const auth=createAdminAuth({transaction:f=>f({getSession:async()=>({admin_id:id,username:role,role})})},{masterKey:randomBytes(32)});
  return auth.authenticate('x'.repeat(43));
 };
 const owner=await issue('super_admin'),finance=await issue('finance_manager'),ops=createOperations(pool);
 const run=(action,p=owner)=>ops.handle(p,'operations','POST',{action,confirm:true});
 assert.equal((await run('maintenance_on',finance)).status,403);
 assert.equal((await run('maintenance_on',{...owner})).status,403);
 assert.equal(await ops.maintenance(),false);
 assert.equal((await run('maintenance_on')).status,200);assert.equal(await ops.maintenance(),true);
 await query("UPDATE saas_feature_flags SET enabled=true WHERE name='customer_publish'");
 assert.equal((await run('stop_publication')).status,200);assert.equal((await run('start_publication')).status,400);
 assert.equal((await run('maintenance_off')).status,200);assert.equal(await ops.maintenance(),false);
 assert.equal((await query('SELECT * FROM saas_feature_flags WHERE enabled')).rows.length,0);
 const list=()=>ops.handle(finance,'plan-templates','GET');
 const templates=(await list()).body.items;assert.equal(templates.length,4);
 assert.equal(templates.at(-1).channels,null);
 const save=template=>ops.handle(owner,'plan-templates','POST',{template,confirm:true});
 assert.equal((await save({...templates[0],posts:-2})).status,400);
 assert.equal((await save({...templates[0],amount:1})).status,400);
 assert.equal((await save({...templates[0],posts:31})).status,200);
 assert.equal((await save(templates[0])).status,409);
 assert.equal((await list()).body.items[0].posts,31);
 assert.equal((await query('SELECT * FROM billing_plans')).rows.length,0);
 assert.equal((await query('SELECT * FROM saas_audit')).rows.length,4);
 assert.equal((await ops.handle(owner,'operations','GET')).body.backup.state,'pending');
 assert.equal((await run('backup',finance)).status,403);
 assert.equal((await ops.handle(owner,'operations','POST',{action:'backup',confirm:true,path:'no'})).status,400);
 assert.equal((await run('backup')).status,200);
 assert.equal((await run('backup')).status,409);
 assert.ok((await ops.handle(owner,'operations','GET')).body.backup.requested_at);
 await query("UPDATE saas_admins SET active=false");
 assert.equal((await run('maintenance_on')).status,403);
});
