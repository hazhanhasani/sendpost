import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createHandler} from '../core/http.js';
import {createNotificationService,createNotificationRepository} from '../notifications/service.js';
import {createPrivateWeb} from '../core/private-web.js';
import {createAdminAuth} from '../admin/auth.js';
import {createSession} from '../core/auth.js';
import {createStore} from '../core/store.js';
import {createSupportService} from '../support/service.js';
import {createSupportRepository} from '../support/postgres.js';
import {createCustomerActions} from '../core/customer-actions.js';

test('private web workspace over HTTP with isolated database, verified admin, sessions and tenant checks',async t=>{
 const db=new PGlite(),id=randomUUID(),masterKey=randomBytes(32);
 t.after(()=>db.close());
 for(const dir of ['migrations/0001-core','admin/migrations/0001-admin','admin/migrations/0003-private-web','support/migrations/0001-support',
    'billing/001_billing','notifications/migrations/0001-notification-lifecycle'])
  await db.exec(await readFile(new URL('../'+dir+'.sql',import.meta.url),'utf8'));
 const query=async(sql,p=[])=>{const r=await db.query(sql,p);return {...r,rowCount:r.affectedRows||r.rows.length}};
 const pool={query,connect:async()=>({query,release(){}})},store=createStore(pool);
 await query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','unused','unused',true)",[id]);
 const issuer=createAdminAuth({transaction:f=>f({getSession:async()=>({admin_id:id,username:'owner',role:'super_admin'})})},{masterKey});
 const owner=await issuer.authenticate('a'.repeat(43));
 const web=createPrivateWeb(pool,masterKey);
 assert.equal((await web.admin({...owner},'GET')).status,403);
 assert.equal((await web.admin(owner,'POST',{action:'issue',label:'Beta',days:1,confirm:false})).status,400);
 const supportService=createSupportService(createSupportRepository(pool));
 const origin='https://invite.example',adminCookie='__Host-sp_admin='+'x'.repeat(43);
 const adminAuth={authenticate:async x=>x==='x'.repeat(43)?owner:null,validCsrf:(_,token)=>token==='admin-csrf'};
 let limit=false;
 const redis={eval:async()=>limit?61:1,incr:async()=>2};
 const server=createServer(createHandler({privateWeb:web,adminAuth,adminApi:()=>{},origin,redis,store,sessionKey:'s'.repeat(48),supportService,
  notificationService:createNotificationService(createNotificationRepository(pool)),
  customerActions:createCustomerActions(pool,null,null,null,supportService)}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 async function call(path,body,cookie='',csrf='',from=origin) {
  const r=await fetch('http://127.0.0.1:'+server.address().port+'/subscription/api/'+path,{
   method:body?'POST':'GET',headers:{origin:from,cookie,'content-type':'application/json','x-csrf-token':csrf},body:body?JSON.stringify(body):undefined});
  return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')};
 }
 const issue={action:'issue',label:'Beta',days:5,confirm:true};
 const admin=b=>call('admin/web-invites',b,adminCookie,'admin-csrf');
 assert.equal((await call('admin/web-invites',issue)).status,401);
 assert.equal((await call('admin/web-invites',issue,adminCookie)).status,403);
 const invitation=await admin(issue);
 assert.equal(invitation.status,200);
 const creds={username:'reader.one',password:randomBytes(24).toString('hex')};
 const claim={...creds,token:invitation.body.token,locale:'fa'};
 assert.equal((await call('auth/web-claim',claim,'','','https://wrong.example')).status,403);
 assert.equal((await call('auth/web-claim',{...claim,tenantId:'forged'})).status,401);
 limit=true;assert.equal((await call('auth/web-claim',claim)).status,429);limit=false;
 const first=await call('auth/web-claim',claim);assert.equal(first.status,200);
 assert.match(first.cookie,/^__Host-sp_web=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=43200$/);
 const cookie=first.cookie.split(';')[0];
 assert.equal((await call('auth/web-claim',claim)).status,401);
 const login=await call('session',null,cookie);assert.equal(login.body.user.role,'customer');assert.ok(login.body.webUntil);
 const csrf=login.body.csrfToken;
 for(const path of ['admin/web-invites','channels','finance-report','media','draft-generate','schedule-config','auth/telegram-test'])
  assert.equal((await call(path,null,cookie)).status,403);
 const fields={topic:'سلام',language:'ckb',style:'ادبی',signature:'',restrictions:'',references:'',sample:'',draft:'First unpublished private draft'};
 const save={revision:0,fields};
 assert.equal((await call('web-brief',save,cookie)).status,400);
 assert.equal((await call('web-brief',{...save,tenantId:'t'},cookie,csrf)).status,400);
 assert.equal((await call('web-brief',save,cookie,csrf)).body.revision,1);
 assert.equal((await call('web-brief',save,cookie,csrf)).status,409);
 assert.deepEqual((await call('web-brief',null,cookie)).body.fields,fields);
 assert.equal((await call('web-brief',{revision:1,fields},cookie,csrf)).body.revision,2);
 const ticket=await call('support',{subject:'Test',text:'Question'},cookie,csrf);
 assert.equal(ticket.status,200);
 const other=await admin(issue);
 const second=await call('auth/web-claim',{...claim,username:'other',token:other.body.token});
 const otherCookie=second.cookie.split(';')[0];
 assert.equal((await call('web-brief',null,otherCookie)).body.revision,0);
 assert.equal((await call('support-messages?ticketId='+ticket.body.ticketId,null,otherCookie)).status,403);
 const list=await admin();assert.equal(list.body.items.length,2);
 const rows=(await query('SELECT * FROM saas_web_invites')).rows;
 for(const secret of [creds.password,claim.token,cookie.split('=')[1],fields.draft]){
  for(const payload of [list.body,rows,(await query('SELECT * FROM saas_audit')).rows,(await query('SELECT * FROM saas_channel_briefs')).rows])
   assert.ok(!JSON.stringify(payload).includes(secret));
 }
 const {user_id:uid,tenant_id:tenantId}=rows.find(x=>x.id===invitation.body.id);
 assert.equal((await supportService.adminReply({principal:owner,tenantId,ticketId:ticket.body.ticketId,text:'Response',close:false})).ok,true);
 const inbox=await call('notifications',null,cookie);
 assert.equal(inbox.status,200);assert.equal(inbox.body.unreadCount,'1');
 assert.equal((await call('notifications',null,otherCookie)).body.items.length,0);
 const notice={notificationId:inbox.body.items[0].id};
 const otherSession=(await call('session',null,otherCookie)).body;
 assert.equal((await call('notification-read',notice,otherCookie,otherSession.csrfToken)).status,400);
 assert.equal((await call('notification-read',notice,cookie,csrf)).status,200);
 assert.equal((await call('notifications',null,cookie)).body.unreadCount,'0');
 assert.equal((await call('notification-preferences',{preferences:{quotaUsage:false}},cookie,csrf)).status,200);
 assert.equal((await call('notification-preferences',null,cookie)).body.quotaUsage,false);
 assert.equal((await call('notification-preferences',null,otherCookie)).body.quotaUsage,true);
 assert.throws(()=>createSession(uid,'x'.repeat(48)));
 await assert.rejects(store.upsertCustomer({userId:uid}));
 assert.equal((await call('auth/web-login',{...creds,password:'incorrect-long-password'})).status,401);
 const logged=await call('auth/web-login',creds);
 assert.equal((await call('session',null,cookie)).status,401);
 const next=logged.cookie.split(';')[0],s=await call('session',null,next);
 assert.equal((await call('auth/logout',{},next,s.body.csrfToken)).status,200);
 assert.equal((await call('session',null,next)).status,401);
 const renewed=(await call('auth/web-login',creds)).cookie.split(';')[0];
 assert.equal((await admin({action:'revoke',id:invitation.body.id,confirm:true})).status,200);
 assert.equal((await call('session',null,renewed)).status,401);
 assert.equal((await call('auth/web-login',creds)).status,401);
 await query("UPDATE saas_web_invites SET issued_at=now()-interval '2 days',claim_until=now()-interval '1 day',valid_until=now()-interval '1 hour',session_until=now()-interval '1 hour' WHERE id=$1",[other.body.id]);
 assert.equal((await call('session',null,otherCookie)).status,401);
 await query('UPDATE saas_admins SET active=false WHERE id=$1',[id]);
 assert.equal((await admin(issue)).status,403);
 assert.equal((await query('SELECT * FROM saas_channels')).rows.length,0);
 assert.equal((await query('SELECT * FROM saas_jobs')).rows.length,0);
});
test('private web navigation exposes only available sections and the owner alone manages invitations',async()=>{
 const {workspaceViews,getView}=await import('../web/dashboard.js');
 assert.deepEqual(workspaceViews({user:{role:'customer'},webUntil:'future'}).map(x=>x.id),['web-brief','support','notifications','notification-preferences','settings']);
 for(const role of ['administrator','customer','support_agent','finance_manager','channel_manager','content_moderator'])assert.equal(getView(role,'admin-web-invites'),undefined);
 assert.ok(getView('super_admin','admin-web-invites'));
 assert.equal(getView('customer','web-brief'),undefined);
});
