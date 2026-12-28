import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createQueueRepository} from '../queue/postgres.js';
import {createPublisher} from '../core/publisher.js';
import {createOperations} from '../admin/operations.js';
import {createAdminAuth} from '../admin/auth.js';
import {telegramClient} from '../bot/connection.js';

const botId='123456789',legacy='987654321',actor='42',channel='-10012345',tenant='tenant-a';
const owner={id:'11111111-1111-4111-8111-111111111111',role:'super_admin'};
const epoch='1798380000.123456',botRevision=1;

// Actual injectable transport, never an outbound request or a production credential.
function telegramFixture(){
 let calls=[],epochCurrent=epoch,cfgRevision=botRevision,status='administrator',reply='sent';
 const call=async(method,body)=>{
  calls.push({method,body});
  if(method==='getChat')return {id:Number(channel),type:'channel'};
  if(method==='getChatMember')return {status:body.user_id===Number(actor)?status:'administrator',can_post_messages:true,user:{id:body.user_id,is_bot:body.user_id===Number(botId)}};
  if(method==='sendMessage'){
   if(reply==='ambiguous')throw Object.assign(Error('upstream'),{status:429,retryAfter:30});
   if(reply==='rejected')throw Object.assign(Error('upstream'),{status:429,retryAfter:30,confirmedRejection:true,confirmedRetryAfter:30});
   if(reply==='wrong_channel')return {message_id:91,chat:{id:-100999,type:'channel'}};
   return {message_id:91,chat:{id:Number(channel),type:'channel'}};
  }
  throw Error('unapproved_method');
 };
 return {calls,changeEpoch:x=>epochCurrent=x,setReply:x=>reply=x,setStatus:x=>status=x,rotate:()=>cfgRevision++,connection:{current:async()=>({bot_id:botId,config_revision:cfgRevision,release_epoch:epochCurrent,checked_at:new Date()}),active:async()=>({botId,revision:cfgRevision,releaseEpoch:epochCurrent,call})}};
}

test('publication transport accepts only verified channel/actor/customer bot and authentic provider rejection',async()=>{
 const {createPublicationTelegram}=await import('../queue/telegram-publication.js');
 const f=telegramFixture(),admission={current:async()=>({revision:1,botId,botRevision,botEpoch:epoch})};
 const client=createPublicationTelegram({connection:f.connection,admission,legacyBotId:legacy});
 assert.equal(await client.verify(channel,actor,9,'Draft'),null);assert.equal(f.calls.length,0);
 f.setStatus('member');assert.equal(await client.verify(channel,actor,1,'Draft'),null);assert.ok(f.calls.every(x=>x.method!=='sendMessage'));
 f.setStatus('administrator');let permit=await client.verify(channel,actor,1,'Draft');assert.ok(permit);
 assert.equal(await client.send('-100999','Draft',permit).then(x=>x.state),'failed');assert.ok(f.calls.every(x=>x.method!=='sendMessage'));
 permit=await client.verify(channel,actor,1,'Draft');assert.equal((await client.send(channel,'Different draft',permit)).state,'failed');
 permit=await client.verify(channel,actor,1,'Draft');f.setReply('ambiguous');assert.equal((await client.send(channel,'Draft',permit)).state,'uncertain');
 permit=await client.verify(channel,actor,1,'Draft');f.setReply('rejected');assert.deepEqual(await client.send(channel,'Draft',permit),{state:'rate_limit',rejected:true,retryAfterSeconds:30});
 permit=await client.verify(channel,actor,1,'Draft');f.setReply('wrong_channel');assert.equal((await client.send(channel,'Draft',permit)).state,'uncertain');
 permit=await client.verify(channel,actor,1,'Draft');f.setReply('sent');assert.deepEqual(await client.send(channel,'Draft',permit),{state:'sent',messageId:91});
 assert.equal((await client.send(channel,'Draft',permit)).state,'failed');
 const send=f.calls.filter(x=>x.method==='sendMessage').at(-1);assert.deepEqual(send.body,{chat_id:Number(channel),text:'Draft',link_preview_options:{is_disabled:true}});
 permit=await client.verify(channel,actor,1,'Draft');f.changeEpoch('1798389999.1');assert.equal((await client.send(channel,'Draft',permit)).state,'failed');
});

test('Telegram error envelope classification never retries ambiguous HTTP/invalid envelope',async()=>{
 const token=botId+':'+'A'.repeat(35);
 for(const [status,payload,confirmed] of [[429,{ok:false,error_code:429,parameters:{retry_after:30}},true],[429,{error_code:429,parameters:{retry_after:30}},false],[500,{ok:false,error_code:429,parameters:{retry_after:30}},false]]){
  const client=telegramClient(token,async()=>Response.json(payload,{status}));
  await assert.rejects(client('sendMessage',{}),e=>e.confirmedRejection===confirmed&&(!confirmed||e.confirmedRetryAfter===30)&&!String(e).includes(token));
 }
});

test('owner-only publication generation and explicit body consent guard actual durable tenant queue',async t=>{
 const {createManualPublicationAdmission}=await import('../queue/publication-admission.js');
 const {createPublicationTelegram}=await import('../queue/telegram-publication.js');
 const db=new PGlite();t.after(()=>db.close());
 await db.exec("CREATE ROLE sendpost_app NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO sendpost_app; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sendpost_app; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO sendpost_app");
 for(const name of ['migrations/0001-core.sql','billing/001_billing.sql','admin/migrations/0001-admin.sql','queue/migrations/0001-queue.sql','queue/migrations/0002-manual-publication.sql'])await db.exec(await readFile(new URL('../'+name,import.meta.url),'utf8'));
 const query=async(sql,params=[])=>{const r=await db.query(sql,params);return {...r,rowCount:r.rows.length||r.affectedRows||0}};
 const pool={query,connect:async()=>({query,release(){}})};
 await query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','unused','unused',true)",[owner.id]);
 await db.exec("INSERT INTO saas_tenants(id,name) VALUES ('tenant-a','A'),('tenant-b','B'); INSERT INTO saas_users(id,display_name) VALUES ('42','A'),('43','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('tenant-a','42','customer'),('tenant-b','43','customer'); INSERT INTO billing_plans(id,name,active) VALUES ('plan','Test',true)");
 const limits={channels:1,posts:3,postTypes:['text']},start='2026-12-01T00:00:00Z',end='2027-01-30T00:00:00Z';
 await query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('v','plan','Test',1,'XTR',30,$1)",[limits]);
 await query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES('11111111-1111-4111-8111-111111111112','tenant-a','42','plan','v','Test',$1,1,'XTR',30,'paid',$2,$3)",[limits,start,end]);
 await query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES('fixture-charge','11111111-1111-4111-8111-111111111112','tenant-a','42',1,'XTR',$1)",[start]);
 await query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES('11111111-1111-4111-8111-111111111113','11111111-1111-4111-8111-111111111112','tenant-a','plan','v',$1,$2,$3)",[limits,start,end]);
 await query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,publication_mode,time_zone) VALUES($1,$2,'A',true,false,'approval','UTC')",[tenant,channel]);
 for(const id of ['old','new','stopped','newer','cancelled'])await query("INSERT INTO saas_posts(tenant_id,channel_id,id,body,state,fingerprint) VALUES($1,$2,$3,$4,'draft',$3)",[tenant,channel,id,'Draft '+id]);
 await db.exec('SET ROLE sendpost_app');
 let clock=Date.parse('2026-12-27T14:00:00Z');const opts={now:()=>clock};
 const request=id=>({tenantId:tenant,channelId:channel,postId:id,actorId:actor,mode:'manual',scheduledAt:new Date(clock).toISOString(),expiresAt:end});
 const traditional=createQueueRepository(pool,opts),staged=await traditional.enqueue(request('old'));assert.ok(staged.ok);
 const fixture=telegramFixture(),gate=createManualPublicationAdmission({pool,connection:fixture.connection}),operations=createOperations(pool,{publicationAdmission:gate});
 const q=createQueueRepository(pool,{...opts,manualPublication:gate});
 const status=await gate.status();assert.equal(status.active,false);assert.equal(status.revision,0);
 const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({...owner,username:'owner'})})},{masterKey:Buffer.alloc(32,23)});
 const signedOwner=await auth.authenticate('s'.repeat(43));assert.ok(signedOwner);
 await assert.rejects(query('INSERT INTO saas_manual_publication_admission(singleton,revision,enabled) VALUES(1,0,false)'),e=>e.code==='42501');
 const activate=(rev=0,principal=signedOwner)=>operations.handle(principal,'operations','POST',{action:'enable_text_publication',expectedRevision:rev,botRevision,botEpoch:epoch,confirm:true});
 assert.equal((await activate(0,{id:owner.id,role:'administrator'})).status,403);
 await query("UPDATE saas_feature_flags SET enabled=true WHERE name='customer_publish'");
 assert.equal((await q.enqueue({...request('new'),publicationConsent:true,publicationRevision:1,approvedBody:'Draft new'})).ok,false,'legacy flag alone must not admit');
 await query("UPDATE saas_feature_flags SET enabled=false WHERE name='customer_publish'");
 assert.equal((await activate()).status,200);
 assert.equal((await activate()).status,409);
 assert.equal((await gate.status()).active,true);
 assert.equal(await q.claim(tenant,staged.jobId),null,'legacy staged jobs must never publish');
 assert.equal((await q.enqueue(request('new'))).ok,false,'old API body is not explicit publish consent');
 assert.equal((await q.enqueue({...request('new'),publicationConsent:true,publicationRevision:1,approvedBody:'Changed'})).ok,false);
 assert.equal((await q.enqueue({...request('new'),publicationConsent:true,publicationRevision:0,approvedBody:'Draft new'})).ok,false);
 const valid=await q.enqueue({...request('new'),publicationConsent:true,publicationRevision:1,approvedBody:'Draft new'});assert.ok(valid.ok);assert.equal(await q.claim('tenant-b',valid.jobId),null,'RLS and tenant identity deny foreign claim');
 const adapter=createPublicationTelegram({connection:fixture.connection,admission:gate,legacyBotId:legacy}),publisher=createPublisher({enabled:true,repo:q,telegram:adapter});
 assert.equal(await publisher.run(tenant,valid.jobId),true);assert.equal(await publisher.run(tenant,valid.jobId),false);
 assert.equal(fixture.calls.filter(x=>x.method==='sendMessage').length,1);
 const pending=await q.enqueue({...request('stopped'),publicationConsent:true,publicationRevision:1,approvedBody:'Draft stopped'});assert.ok(pending.ok);
 const cancel=await q.enqueue({...request('cancelled'),publicationConsent:true,publicationRevision:1,approvedBody:'Draft cancelled'});assert.ok(cancel.ok);
 assert.equal((await operations.handle(signedOwner,'operations','POST',{action:'stop_publication',confirm:true})).status,200);
 assert.equal(await publisher.run(tenant,pending.jobId),false);
 assert.equal((await gate.status()).active,false);
 assert.equal((await q.cancel({tenantId:tenant,actorId:actor,channelId:channel,postId:'cancelled',jobId:cancel.jobId,confirm:true})).state,'cancelled');
 assert.equal((await activate(2)).status,200);
 assert.equal(await publisher.run(tenant,cancel.jobId),false,'cancelled job does not resume when admission is enabled');
 assert.equal(await publisher.run(tenant,pending.jobId),false,'old admission must never publish after re-enable');
 const next=await q.enqueue({...request('newer'),publicationConsent:true,publicationRevision:3,approvedBody:'Draft newer'});assert.ok(next.ok);
 const claim=await q.claim(tenant,next.jobId);assert.ok(claim?.leaseToken);
 fixture.changeEpoch('1798390000.0');assert.equal(await q.authorizeSend(tenant,next.jobId,claim.leaseToken),false);
 assert.equal(fixture.calls.filter(x=>x.method==='sendMessage').length,1);
});

test('customer consent preserves the exact reviewed text in UI and API payloads',async()=>{
 const {mutationPayload}=await import('../web/dashboard.js'),{validateAction}=await import('../core/customer-actions.js');
 const value={postId:'fixture-draft',channelId:channel,scheduledAt:new Date(Date.now()+3600000).toISOString(),expiresAt:new Date(Date.now()+7200000).toISOString(),publicationConsent:true,publicationRevision:4,approvedBody:'  وێنەی ژیان\nText.  '};
 assert.deepEqual(mutationPayload('schedule',value),value);assert.deepEqual(validateAction('schedule',value),value);
 for(const field of [{publicationConsent:false},{publicationRevision:0},{approvedBody:''},{approvedBody:'a'.repeat(4097)}]){
  assert.throws(()=>mutationPayload('schedule',{...value,...field}));assert.throws(()=>validateAction('schedule',{...value,...field}));
 }
});

test('publication status HTTP endpoint requires the signed customer session and exposes only capability generation',async()=>{
 const {createHandler}=await import('../core/http.js'),{createSession}=await import('../core/auth.js'),{createServer}=await import('node:http');
 const secret='s'.repeat(48);const u={id:actor,role:'customer',tenantId:tenant,displayName:'Fixture',locale:'fa',tenantName:'A'};
 const publicationAdmission={status:async()=>({active:true,revision:7,botId,botRevision,botEpoch:epoch})};
 const app=createServer(createHandler({publicationAdmission,store:{getCustomer:async()=>u},redis:{incr:async()=>1,expire:async()=>1},sessionKey:secret,origin:'https://example.test',ready:async()=>{}}));
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
 try{
  const url='http://127.0.0.1:'+app.address().port+'/subscription/api/publication-status';
  assert.equal((await fetch(url)).status,401);
  const response=await fetch(url,{headers:{cookie:'sp_session='+createSession(actor,secret)}});
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{enabled:true,revision:7});
 }finally{await new Promise(resolve=>app.close(resolve))}
});
