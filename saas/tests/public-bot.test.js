import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {createHmac,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createConnection,telegramClient} from '../bot/connection.js';
import {createPublicBot} from '../bot/public.js';
import {createAccountWeb} from '../core/account-web.js';
import {createStore} from '../core/store.js';
import {createQueueRepository} from '../queue/postgres.js';
import {createCustomerMenu} from '../bot/customer.js';
import {createSourceRepository} from '../sources/postgres.js';
import {createDraftService} from '../ai/drafts.js';
import {readAIRuntime} from '../ai/runtime-admission.js';
import {createSupportRepository} from '../support/postgres.js';
import {createHandler} from '../core/http.js';
import {createBotConfiguration,createBotConfigurationRepository} from '../bot/configuration.js';
import {createBotLifecycle,createBotLifecycleRepository} from '../bot/lifecycle.js';
import {botHealthActions,normalizeBotHealth,mutationPayload} from '../web/dashboard.js';

const origin='https://example.com',botId='123456789',token=botId+':'+'A'.repeat(35),webhookSecret='synthetic_private_abcdef0123456789_XYZ';
const user=id=>({id,is_bot:false}),chat=id=>({id,type:'private'});
test('transport suppresses token-bearing errors and does not permit publication or webhook deletion',async()=>{
 const call=telegramClient(token,async url=>{throw Error(url)});
 for(const method of ['sendMessage','sendPhoto','deleteWebhook','sendInvoice'])await assert.rejects(call(method),e=>!String(e).includes(token));
});
test('public controls bind confirmation to both revisions and allow emergency suspension',()=>{
 const row={publicAvailable:true,configured:true,configRevision:1,lifecycleRevision:2,secretConfigured:true,username:'post_airbot',botId,state:'public_active',admissionEnabled:true};
 const normalized=normalizeBotHealth({items:[row]}).items[0];
 assert.deepEqual(botHealthActions(normalized),['verify','suspend']);
 assert.deepEqual(botHealthActions({...normalized,state:'suspended',admissionEnabled:false}),['enable']);
 assert.throws(()=>mutationPayload('admin-bot-health',{action:'enable',confirm:true}));
 assert.equal(mutationPayload('admin-bot-health',{action:'enable',lifecycleRevision:2,configRevision:1,confirm:true}).action,'enable');
});
test('HTTP webhook through PostgreSQL to Telegram, public signup, ownership, tenant isolation, restart and Mini App',async t=>{
 const db=new PGlite(),owner=randomUUID(),masterKey=Buffer.alloc(32,42),legacyBotId='998877665';
 t.after(()=>db.close());
 for(const path of ['migrations/0001-core.sql','migrations/0002-member-observations.sql','migrations/0003-member-sampling.sql','admin/migrations/0001-admin.sql','billing/001_billing.sql','ai/migrations/0001-ai.sql','ai/draft-migrations/0001-drafts.sql','billing/bluepal-migrations/0002-web-plan-amounts.sql','bot/migrations/0001-bot-config.sql','bot/migrations/0002-bot-lifecycle.sql','bot/migrations/0003-public-bot.sql','support/migrations/0001-support.sql','queue/migrations/0001-queue.sql','sources/migrations/0001-sources.sql','profiles/migrations/0001-profiles.sql','prompts/migrations/0001-prompts.sql','ai/credential-migrations/0001-commercial-provider.sql','ai/credential-migrations/0002-runtime-admission.sql'])
  await db.exec(await readFile(new URL('../'+path,import.meta.url),'utf8'));
 const query=async(sql,params=[])=>{const r=await db.query(sql,params);return {...r,rowCount:r.rows.length||r.affectedRows||0}};
 const pool={query,connect:async()=>({query,release(){}})},redis={eval:async()=>1,incr:async()=>1,expire:async()=>1};
 await query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','unused','unused',true)",[owner]);
 let url='',posted=[],calls=[],failOnce=false,canPost=true,healthFaults={};
 const fetcher=async(path,options)=>{
  const op=path.split('/').pop(),body=JSON.parse(options.body);calls.push(op);
  assert.equal(options.redirect,'error');
  const fault=healthFaults[op]?.shift();
  if(fault==='transport')throw Error('fixture transient disconnect');
  if(fault==='server')return Response.json({ok:false,error_code:503},{status:503});
  if(fault==='rate')return Response.json({ok:false,error_code:429,parameters:{retry_after:240}},{status:429});
  if(fault==='auth')return Response.json({ok:false,error_code:401},{status:401});
  if(fault==='bad429')return new Response('<html>rate limited</html>',{status:429});
  let result=true;
  if(op==='getMe')result={id:Number(botId),username:'post_airbot',is_bot:true};
  if(op==='getWebhookInfo')result={url,has_custom_certificate:false,pending_update_count:0};
  if(op==='setWebhook'){assert.equal(body.drop_pending_updates,false);assert.equal(body.secret_token,webhookSecret);url=body.url}
  if(op==='getChat')result={id:['@second_channel',-100987124].includes(body.chat_id)?-100987124:-100987123,title:'Channel',type:'channel'};
  if(op==='getChatMember')result={status:'administrator',can_post_messages:canPost,user:{id:body.user_id}};
  if(['sendMessage','editMessageText'].includes(op)){
   if(failOnce){failOnce=false;return Response.json({ok:false,error_code:429,parameters:{retry_after:1}},{status:429})}
   posted.push(body);result={message_id:92};
  }
  return Response.json({ok:true,result});
 };
 const configuration=createBotConfiguration(createBotConfigurationRepository(pool),{masterKey,legacyBotId,fetcher});
 await configuration.configure({token,principalId:owner});
 const lifecycle=createBotLifecycle(createBotLifecycleRepository(pool),{configuration,legacyBotId,masterKey,publicOrigin:origin,webhookSecret,fetcher,authorizeMfa:()=>true});
 const principal={id:owner,role:'super_admin'};
 await lifecycle.suspend({principal,confirm:true});
 const connection=createConnection({pool,configuration,legacyBotId,masterKey,origin,webhookSecret,fetcher});
 const launch=()=>connection.sync({activate:true,expectedRevision:1,expectedLifecycle:1});
 assert.equal(await connection.sync(),false);assert.equal(url,'');
 url='https://different.test/';await assert.rejects(launch());assert.ok(!calls.includes('setWebhook'));
 url='';await launch();assert.equal(url,origin+'/subscription/telegram');
 await assert.rejects(launch());assert.equal((await connection.active()).botId,botId);
 // Actual release recovery against a synthetic Telegram transport failure:
 // read-only probes may retry once; no write, no new activation epoch.
 const epoch=(await connection.active()).releaseEpoch;
 let n=calls.length;healthFaults={getMe:['transport']};
 assert.equal(await connection.sync(),true);
 assert.deepEqual(calls.slice(n),['getMe','getMe','getWebhookInfo']);
 assert.equal((await connection.active()).releaseEpoch,epoch);
 assert.equal(connection.nextSyncDelay(),180000);
 n=calls.length;healthFaults={getWebhookInfo:['server']};
 assert.equal(await connection.sync(),true);assert.deepEqual(calls.slice(n),['getMe','getWebhookInfo','getWebhookInfo']);
 n=calls.length;healthFaults={getWebhookInfo:['transport','transport']};
 assert.equal(await connection.sync(),false);assert.deepEqual(calls.slice(n),['getMe','getWebhookInfo','getWebhookInfo']);
 assert.equal(await connection.active(),null);assert.equal((await connection.current(pool,true)).observation,'unavailable');
 assert.equal(connection.nextSyncDelay(),30000);
 assert.equal(await connection.sync(),true);assert.equal(connection.nextSyncDelay(),180000);
 n=calls.length;healthFaults={getMe:['rate']};
 assert.equal(await connection.sync(),false);assert.deepEqual(calls.slice(n),['getMe']);assert.equal(connection.nextSyncDelay(),240000);
 assert.equal(await connection.active(),null);assert.equal(await connection.sync(),true);
 n=calls.length;healthFaults={getMe:['auth']};
 assert.equal(await connection.sync(),false);assert.deepEqual(calls.slice(n),['getMe']);assert.equal(connection.nextSyncDelay(),180000);
 assert.equal(await connection.active(),null);assert.equal(await connection.sync(),true);
 n=calls.length;healthFaults={getMe:['bad429']};
 assert.equal(await connection.sync(),false);assert.deepEqual(calls.slice(n),['getMe']);assert.equal(connection.nextSyncDelay(),180000);
 assert.equal(await connection.sync(),true);
 n=calls.length;url='https://different.test/';
 assert.equal(await connection.sync(),false);assert.deepEqual(calls.slice(n),['getMe','getWebhookInfo']);
 assert.equal((await connection.current(pool,true)).observation,'conflict');assert.equal(await connection.active(),null);
 url=origin+'/subscription/telegram';assert.equal(await connection.sync(),true);
 n=calls.length;url='';healthFaults={setWebhook:['transport']};
 assert.equal(await connection.sync(),false);assert.deepEqual(calls.slice(n),['getMe','getWebhookInfo','setWebhook']);assert.equal(await connection.active(),null);
 assert.equal(await connection.sync(),true);assert.equal(url,origin+'/subscription/telegram');
 assert.equal((await connection.active()).releaseEpoch,epoch);

 const codes=new Map();
 Object.assign(redis,{set:async(k,v)=>codes.set(k,v),get:async k=>codes.get(k),getDel:async k=>{const v=codes.get(k);codes.delete(k);return v},del:async k=>codes.delete(k)});
 const accountWeb=createAccountWeb({store:createStore(pool),redis,key:masterKey});
 const make=()=>createPublicBot({pool,redis,connection,webhookSecret,accountWeb,aiDraftEnabled:true}),bot=make();
 const server=createServer(createHandler({bot,accountWeb,store:createStore(pool),origin,redis,webhookSecret,sessionKey:'s'.repeat(42),botToken:bot.token,ready:async()=>{}}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const root='http://127.0.0.1:'+server.address().port+'/subscription/';
 const request=(path,body,h={})=>fetch(root+path,{method:'POST',headers:{origin,'content-type':'application/json',...h},body:JSON.stringify(body)});
 let id=700,sequence=0;
 const message=text=>({update_id:++sequence,message:{text,from:user(id),chat:chat(id)}});
 const post=(u,secret=webhookSecret)=>request('telegram',u,{'x-telegram-bot-api-secret-token':secret});
 async function send(u){
  const res=await post(u);assert.equal(res.status,200,await res.text());
  await bot.drain();return posted.at(-1);
 }
 const click=action=>{
  const button=posted.at(-1).reply_markup.inline_keyboard.flat().find(x=>x.callback_data?.endsWith(':'+action));
  assert.ok(button,action);return send({update_id:++sequence,callback_query:{id:'query'+sequence,from:user(id),message:{message_id:92,chat:chat(id),from:{id:Number(botId),is_bot:true}},data:button.callback_data}});
 };
 const first=message('/start');
 assert.equal((await post(first,'bad')).status,401);
 assert.equal((await post(first)).status,200);
 await make().drain();assert.equal(posted.length,1);
 await send(first);assert.equal(posted.length,1);
 await click('locale:fa');await click('register');
 assert.equal(posted.at(-1).reply_markup.inline_keyboard.flat().at(-1).web_app.url,origin+'/subscription/miniapp/');
 await click('account');assert.match(posted.at(-1).text,/700/);
 await click('back');await click('subscription');await click('section:catalog');assert.match(posted.at(-1).text,/استارز/);
 await click('back');await click('section:referrals');
 const ref=posted.at(-1).text.match(/start=(r_[a-f0-9]+)/)[1];
 await click('back');await click('back');await click('support');await click('contact');await send(message('test support issue'));
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_support_tickets')).rows[0].n,1);
 // A synthetic staff reply is appended through the actual scoped support repository.
 const ticket=(await query('SELECT id,tenant_id FROM saas_support_tickets')).rows[0],supportRepo=createSupportRepository(pool);
 const staff=async(text,close=false)=>supportRepo.admin({tenantId:ticket.tenant_id,principalId:owner,role:'super_admin',action:'reply',ticketId:ticket.id,text,close});
 assert.equal((await staff('fixture staff response')).ok,true);
 await click('support-refresh');await click('support-ticket:0');assert.match(posted.at(-1).text,/fixture staff response/);
 await click('support-prev');assert.match(posted.at(-1).text,/test support issue/);await click('support-next');assert.match(posted.at(-1).text,/fixture staff response/);
 await click('support-reply');await send(message('customer follow-up from Telegram'));
 assert.match(posted.at(-1).text,/customer follow-up from Telegram/);
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_support_messages')).rows[0].n,2);
 // A failed outer webhook transaction must roll back a support reply and its audit.
 await db.exec('BEGIN');try{const menu=createCustomerMenu({query});assert.equal((await menu.replyTicket('700',ticket.id,'rollback fixture')).ok,true);}finally{await db.exec('ROLLBACK');}
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_support_messages')).rows[0].n,2);
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_audit WHERE action='support.customer.reply' AND target_id=$1",[ticket.id])).rows[0].n,1);
 const replyButton=posted.at(-1).reply_markup.inline_keyboard.flat().find(x=>x.callback_data?.endsWith(':support-confirm'));
 assert.ok(replyButton);const replyUpdate={update_id:++sequence,callback_query:{id:'reply'+sequence,from:user(id),message:{message_id:92,chat:chat(id),from:{id:Number(botId),is_bot:true}},data:replyButton.callback_data}};
 await send(replyUpdate);await send(replyUpdate);assert.match(posted.at(-1).text,/پاسخ شما ثبت شد/);
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_support_messages')).rows[0].n,3);
 assert.equal((await query("SELECT body FROM saas_support_messages WHERE author_kind='customer' ORDER BY created_at DESC LIMIT 1")).rows[0].body,'customer follow-up from Telegram');
 await click('support-reply');await send(message('not after ticket closure'));
 assert.equal((await staff('fixture closing response',true)).state,'closed');await click('support-confirm');
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_support_messages')).rows[0].n,4);
 assert.match(posted.at(-1).text,/fixture closing response/);assert.ok(!posted.at(-1).reply_markup.inline_keyboard.flat().some(x=>x.callback_data?.endsWith(':support-reply')));
 await click('back');
 await click('back');await click('add');await click('topic:ai');await send(message('@example_channel'));await click('verify');await click('lang:ckb');await click('style:formal');await click('nosources');await click('types:text');
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_channel_requests')).rows[0].n,1);
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_channels')).rows[0].n,0);

 // Paid entries below are local fixtures only. No invoice or request to a provider.
 await click('back');await click('channels');
 const tenant=(await query("SELECT tenant_id FROM saas_members WHERE user_id='700'")).rows[0].tenant_id;
 await click('review:0');assert.match(posted.at(-1).text,/Channel/);
 await click('connect');assert.match(posted.at(-1).text,/اشتراک/);
 const budget={dailyTokens:100000,monthlyTokens:200000,dailyMicrousd:10000,monthlyMicrousd:100000,concurrency:1};
 const caps={channels:1,postTypes:['text'],posts:3,ai:{allowedModelIds:['writer','editor'],tenant:budget,channel:budget,model:budget,maxOutputTokens:128,maxChars:400,maxAttempts:2,requiresSources:false}};
 const order=randomUUID();
 await query("INSERT INTO billing_plans(id,name) VALUES('sub','Sub')");
 await query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('v','sub','Sub',50,'XTR',30,$1)",[caps]);
 await query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,'700','sub','v','Sub',$3,50,'XTR',30,'paid',now(),now()+interval '1 hour')",[order,tenant,caps]);
 await query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES('test',$1,$2,'700',50,'XTR',now())",[order,tenant]);
 await query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'sub','v',$4,now()-interval '1 minute',now()+interval '30 days')",[randomUUID(),order,tenant,caps]);
 canPost=false;await click('connect');
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_channels')).rows[0].n,0);
 canPost=true;await click('connect');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_channels WHERE verified AND paused AND publication_mode='draft'")).rows[0].n,1);
 await click('add');await click('topic:ai');await send(message('@second_channel'));await click('verify');await click('lang:en');await click('style:formal');await click('nosources');await click('types:text');
 await click('back');await click('channels');await click('review:0');await click('connect');
 assert.match(posted.at(-1).text,/سقف اشتراک/);
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_channels")).rows[0].n,1);
 await click('back');await click('back');await click('content');await click('section:manage');
 await click('compose:0');await send(message('first authorized manual draft'));
 assert.match(posted.at(-1).text,/first authorized manual draft/);
 await click('keep');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_posts WHERE state='draft'")).rows[0].n,1);
 await click('compose:0');await send(message('first authorized manual draft'));await click('keep');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_posts")).rows[0].n,1);
 await click('back');await send(message('not after revocation'));
 canPost=false;await click('keep');canPost=true;
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_posts")).rows[0].n,1);
 await query("UPDATE billing_subscriptions SET revoked_at=now()");
 await click('keep');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_posts")).rows[0].n,1);
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_jobs")).rows[0].n,0);
 // Queue an entirely synthetic text locally, then revoke the plan. Stopping an
 // unsent post must work in the real bot even without a current entitlement.
 await query("UPDATE billing_subscriptions SET revoked_at=NULL WHERE tenant_id=$1",[tenant]);
 await query("UPDATE saas_channels SET publication_mode='approval',paused=false,quiet_start='00:00',quiet_end='00:00' WHERE tenant_id=$1",[tenant]);
 const localDraft=(await query("SELECT id,channel_id FROM saas_posts WHERE tenant_id=$1",[tenant])).rows[0];
 const now=Date.now(),queue=createQueueRepository(pool),scheduled=await queue.enqueue({tenantId:tenant,actorId:'700',channelId:localDraft.channel_id,postId:localDraft.id,mode:'manual',scheduledAt:new Date(now+3600000).toISOString(),expiresAt:new Date(now+7200000).toISOString()});assert.ok(scheduled.ok);
 await query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id=$1",[tenant]);
 // In production the bot's outer transaction owns its journal, state and reply.
 // Prove cancellation does not commit independently if that transaction rolls back.
 await db.exec('BEGIN');try{
  const scopedMenu=createCustomerMenu({query});
  const stopped=await scopedMenu.cancelSchedule('700',{jobId:scheduled.jobId,postId:localDraft.id,channelId:localDraft.channel_id});assert.equal(stopped.state,'cancelled');
 }finally{await db.exec('ROLLBACK');}
 assert.equal((await query("SELECT state FROM saas_jobs WHERE id=$1",[scheduled.jobId])).rows[0].state,'queued');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_audit WHERE action='customer.schedule.cancel'")).rows[0].n,0);
 await click('back');await click('back');await click('back');await click('section:schedule');
 assert.match(posted.at(-1).text,/در صف/);assert.ok(posted.at(-1).reply_markup.inline_keyboard.flat().some(x=>x.callback_data?.endsWith(':calendar-review:0')));
 await click('calendar-review:0');assert.match(posted.at(-1).text,/first authorized manual draft/);
 const stale=posted.at(-1).reply_markup.inline_keyboard.flat().find(x=>x.callback_data?.endsWith(':calendar-confirm')).callback_data;
 assert.equal((await query("SELECT state FROM saas_jobs WHERE id=$1",[scheduled.jobId])).rows[0].state,'queued');
 await click('back');await send({update_id:++sequence,callback_query:{id:'stale'+sequence,from:user(id),message:{message_id:92,chat:chat(id),from:{id:Number(botId),is_bot:true}},data:stale}});
 assert.equal((await query("SELECT state FROM saas_jobs WHERE id=$1",[scheduled.jobId])).rows[0].state,'queued');
 await click('calendar-review:0');const confirm=posted.at(-1).reply_markup.inline_keyboard.flat().find(x=>x.callback_data?.endsWith(':calendar-confirm')).callback_data;
 const confirmation={update_id:++sequence,callback_query:{id:'valid'+sequence,from:user(id),message:{message_id:92,chat:chat(id),from:{id:Number(botId),is_bot:true}},data:confirm}};
 await send(confirmation);assert.match(posted.at(-1).text,/لغو شد/);await send(confirmation);
 const job=(await query("SELECT state,last_error_code FROM saas_jobs WHERE id=$1",[scheduled.jobId])).rows[0];
 assert.deepEqual(job,{state:'cancelled',last_error_code:'customer_cancelled'});
 const preserved=(await query("SELECT state,body FROM saas_posts WHERE id=$1",[localDraft.id])).rows[0];assert.deepEqual(preserved,{state:'cancelled',body:'first authorized manual draft'});
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_audit WHERE action='customer.schedule.cancel' AND target_id=$1",[scheduled.jobId])).rows[0].n,1);
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_queue_attempts")).rows[0].n,0);
 // Manage a manual draft entirely in the Telegram customer bot. A reviewed
 // or sourced draft must never be selectable in this editor.
 const longBody='original '+('🌿'.repeat(1400))+' end-of-draft';
 const editId=randomUUID(),protectedId=randomUUID();
 await query("UPDATE billing_subscriptions SET revoked_at=NULL WHERE tenant_id=$1",[tenant]);
 await query("INSERT INTO saas_posts(tenant_id,channel_id,id,body,fingerprint) VALUES($1,$2,$3,$4,$3)",[tenant,localDraft.channel_id,editId,longBody]);
 await query("INSERT INTO saas_posts(tenant_id,channel_id,id,body,fingerprint,source_metadata) VALUES($1,$2,$3,'protected-source-draft',$3,'[{}]'::jsonb)",[tenant,localDraft.channel_id,protectedId]);
 await click('back');await click('section:drafts');await click('manual-open');
 const choices=()=>posted.at(-1).reply_markup.inline_keyboard.flat().filter(x=>x.callback_data?.includes(':manual-review:'));
 assert.equal(choices().length,1);await click('manual-review:0');assert.match(posted.at(-1).text,/original/);
 await click('manual-next-text');assert.match(posted.at(-1).text,/end-of-draft/);
 await click('manual-edit');await send(message('edited manual text directly in Telegram'));
 assert.match(posted.at(-1).text,/edited manual text/);
 assert.equal((await query('SELECT body FROM saas_posts WHERE id=$1',[editId])).rows[0].body,longBody);
 // A changed draft must not be overwritten by an old preview.
 await query("UPDATE saas_posts SET body='changed by web' WHERE id=$1",[editId]);
 await click('manual-confirm-edit');
 assert.equal((await query('SELECT body FROM saas_posts WHERE id=$1',[editId])).rows[0].body,'changed by web');
 await click('manual-review:0');await click('manual-edit');await send(message('edited manual text directly in Telegram'));
 // Prove the existing web mutation and bot outbox share the outer transaction.
 await db.exec('BEGIN');try{
  const scopedMenu=createCustomerMenu({query});
  const r=await scopedMenu.mutateManualDraft('700',{action:'edit',channelId:localDraft.channel_id,postId:editId,expectedBody:'changed by web',body:'rollback edit'});assert.equal(r.ok,true);
 }finally{await db.exec('ROLLBACK');}
 assert.equal((await query('SELECT body FROM saas_posts WHERE id=$1',[editId])).rows[0].body,'changed by web');
 canPost=false;await click('manual-confirm-edit');canPost=true;
 assert.equal((await query('SELECT body FROM saas_posts WHERE id=$1',[editId])).rows[0].body,'changed by web');
 await click('manual-confirm-edit');assert.equal((await query('SELECT body FROM saas_posts WHERE id=$1',[editId])).rows[0].body,'edited manual text directly in Telegram');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_audit WHERE action='customer.draft.edit' AND target_id=$1",[editId])).rows[0].n,1);
 await click('manual-review:0');await click('manual-discard');
 assert.equal((await query('SELECT state FROM saas_posts WHERE id=$1',[editId])).rows[0].state,'draft');
 await query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id=$1",[tenant]);
 await click('manual-confirm-discard');
 assert.deepEqual((await query('SELECT state,body FROM saas_posts WHERE id=$1',[editId])).rows[0],{state:'cancelled',body:'edited manual text directly in Telegram'});
 assert.equal((await query('SELECT body FROM saas_posts WHERE id=$1',[protectedId])).rows[0].body,'protected-source-draft');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_audit WHERE action='customer.draft.discard' AND target_id=$1",[editId])).rows[0].n,1);
 assert.equal(choices().length,0);
 // Source references can be registered disabled, reviewed privately and stopped
 // without enabling collection or publishing. The same tenant transaction owns the writes.
 await click('back');await click('back');await click('section:sources');
 await query("UPDATE billing_subscriptions SET revoked_at=NULL WHERE tenant_id=$1",[tenant]);
 await click('src-add');await click('src-channel:0');await click('src-kind:website');
 await send(message('https://news.example.org/?token=private'));
 assert.ok(!posted.at(-1).text.includes('token=private'));
 await send(message('https://news.example.org/articles'));
 assert.match(posted.at(-1).text,/https:\/\/news.example.org\/articles/);
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_sources')).rows[0].n,0);
 canPost=false;await click('src-save');canPost=true;
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_sources')).rows[0].n,0);
 await click('src-save');
 const source=(await query('SELECT id,kind,uri,permission,enabled FROM saas_sources WHERE tenant_id=$1',[tenant])).rows[0];
 assert.deepEqual({...source,id:'source'},{id:'source',kind:'website',uri:'https://news.example.org/articles',permission:'pending',enabled:false});
 await click('src-add');await click('src-channel:0');await click('src-kind:website');await send(message(source.uri));await click('src-save');
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_sources')).rows[0].n,1);
 await click('src-item:0');assert.match(posted.at(-1).text,/news.example.org/);
 await click('src-consent-start');await click('src-rights:permission_granted');
 await send(message('api_key=fixture_secret_long'));
 assert.ok(!posted.at(-1).text.includes('fixture_secret_long'));
 await send(message('Publisher granted permission for this source'));
 await click('src-days:30');await click('src-age:72');
 assert.match(posted.at(-1).text,/Publisher granted permission/);
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_source_permissions")).rows[0].n,0);
 canPost=false;await click('src-confirm-consent');canPost=true;
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_source_permissions")).rows[0].n,0);
 await query("UPDATE saas_sources SET uri='https://news.example.org/changed' WHERE id=$1",[source.id]);
 await click('src-confirm-consent');assert.equal((await query("SELECT count(*)::int AS n FROM saas_source_permissions")).rows[0].n,0);
 await click('src-item:0');await click('src-consent-start');await click('src-rights:license_verified');await send(message('License fixture permits reuse'));await click('src-days:7');await click('src-age:24');
 await query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id=$1",[tenant]);await click('src-confirm-consent');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_source_permissions")).rows[0].n,0);
 await query("UPDATE billing_subscriptions SET revoked_at=NULL WHERE tenant_id=$1",[tenant]);
 await click('src-item:0');await click('src-consent-start');await click('src-rights:license_verified');await send(message('License fixture permits reuse'));await click('src-days:7');await click('src-age:24');
 const consentState=(await query("SELECT state FROM saas_bot_sessions WHERE user_id='700'")).rows[0].state;
 await db.exec('BEGIN');try{
  const result=await createCustomerMenu({query}).consentSource('700',consentState.sourceSelected,consentState.sourceConsent);assert.equal(result.ok,true);
 }finally{await db.exec('ROLLBACK');}
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_source_permissions")).rows[0].n,0);
 const consentButton=posted.at(-1).reply_markup.inline_keyboard.flat().find(x=>x.callback_data?.endsWith(':src-confirm-consent')).callback_data;
 const consentUpdate={update_id:++sequence,callback_query:{id:'consent'+sequence,from:user(id),message:{message_id:92,chat:chat(id),from:{id:Number(botId),is_bot:true}},data:consentButton}};
 await send(consentUpdate);await send(consentUpdate);
 assert.match(posted.at(-1).text,/در انتظار تأیید/);
 const consentRow=(await query("SELECT rights,consent_evidence,max_age_hours,revision,review_state FROM saas_source_permissions WHERE source_id=$1",[source.id])).rows[0];
 assert.deepEqual(consentRow,{rights:'license_verified',consent_evidence:'License fixture permits reuse',max_age_hours:24,revision:1,review_state:'pending'});
 assert.deepEqual((await query("SELECT permission,enabled FROM saas_sources WHERE id=$1",[source.id])).rows[0],{permission:'consented',enabled:false});
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_audit WHERE action='source.consent' AND target_id=$1",[source.id])).rows[0].n,1);
 // The owner review is a separate action; a stale re-consent cannot erase it.
 await click('src-consent-start');await click('src-rights:license_verified');await send(message('Replacement license fixture'));await click('src-days:30');await click('src-age:72');
 const repo=createSourceRepository(pool);
 const reviewSource=()=>repo.review({tenantId:tenant,sourceId:source.id,principalId:owner,decision:'approve',permissionNote:'Independent synthetic review',time:Date.now()});
 const granted=await reviewSource();assert.equal(granted.enabled,true);
 await query("INSERT INTO saas_source_samples(tenant_id,channel_id,source_id,permission_revision,fingerprint,title,summary,rights,published_at,observed_at,freshness) VALUES($1,$2,$3,1,$4,'Fixture','Synthetic licensed sample','license_verified',now(),now(),'fresh')",[tenant,localDraft.channel_id,source.id,'a'.repeat(64)]);
 await click('src-confirm-consent');
 assert.deepEqual((await query("SELECT permission,enabled FROM saas_sources WHERE id=$1",[source.id])).rows[0],{permission:'approved',enabled:true});
 assert.equal((await query("SELECT revision FROM saas_source_permissions WHERE source_id=$1",[source.id])).rows[0].revision,1);
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_source_samples")).rows[0].n,1);
 await click('src-item:0');await click('src-consent-start');await click('src-rights:license_verified');await send(message('Updated license permits reuse'));await click('src-days:30');await click('src-age:72');
 assert.match(posted.at(-1).text,/مجوز قبلی را باطل/);
 await click('src-confirm-consent');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_source_samples")).rows[0].n,0);
 assert.equal((await query("SELECT revision FROM saas_source_permissions WHERE source_id=$1",[source.id])).rows[0].revision,2);
 assert.deepEqual((await query("SELECT permission,enabled FROM saas_sources WHERE id=$1",[source.id])).rows[0],{permission:'consented',enabled:false});
 assert.equal((await reviewSource()).enabled,true);await click('back');await click('src-item:0');
 await click('src-revoke');
 assert.equal((await query('SELECT permission FROM saas_sources WHERE id=$1',[source.id])).rows[0].permission,'approved');
 await query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id=$1",[tenant]);
 await db.exec('BEGIN');try{
  const result=await createCustomerMenu({query}).revokeSource('700',{channelId:localDraft.channel_id,sourceId:source.id});assert.equal(result.ok,true);
 }finally{await db.exec('ROLLBACK');}
 assert.equal((await query('SELECT permission FROM saas_sources WHERE id=$1',[source.id])).rows[0].permission,'approved');
 await click('src-confirm-revoke');
 assert.deepEqual((await query('SELECT permission,enabled FROM saas_sources WHERE id=$1',[source.id])).rows[0],{permission:'revoked',enabled:false});
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_audit WHERE action='source.revoke' AND target_id=$1",[source.id])).rows[0].n,1);
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_source_samples')).rows[0].n,0);
 // Supply an authorized text sample via the bot without fetching or publishing.
 await query("UPDATE billing_subscriptions SET revoked_at=NULL WHERE tenant_id=$1",[tenant]);
 await click('src-add');await click('src-channel:0');await click('src-kind:telegram');await send(message('@authorized_fixture'));await click('src-save');
 const direct=(await query("SELECT id FROM saas_sources WHERE tenant_id=$1 AND kind='telegram'",[tenant])).rows[0];
 await click('src-item:0');assert.ok(!posted.at(-1).reply_markup.inline_keyboard.flat().some(x=>x.callback_data?.endsWith(':src-sample-start')));
 await click('src-consent-start');await click('src-rights:owner_provided');await send(message('I own this fictional source'));await click('src-days:30');await click('src-age:72');
 await click('src-confirm-consent');
 assert.ok(!posted.at(-1).reply_markup.inline_keyboard.flat().some(x=>x.callback_data?.endsWith(':src-sample-start')));
 assert.equal((await repo.review({tenantId:tenant,sourceId:direct.id,principalId:owner,decision:'approve',permissionNote:'Independent synthetic review',time:Date.now()})).enabled,true);
 await click('back');await click('src-item:0');
 const date=new Date(Date.now()-60000).toISOString().slice(0,16).replace('T',' ');
 const prepareSample=async(body='Authorized synthetic excerpt 🌿')=>{await click('src-sample-start');
  await send(message(body));await send(message('2026-02-30 10:00'));assert.match(posted.at(-1).text,/UTC/);
  await send(message(date));await send(message('Synthetic author'));assert.ok(posted.at(-1).text.includes(body));};
 await prepareSample();
 const beforeSample=async()=> (await query('SELECT count(*)::int AS n FROM saas_source_samples WHERE source_id=$1',[direct.id])).rows[0].n;
 assert.equal(await beforeSample(),0);
 canPost=false;await click('src-sample-confirm');canPost=true;assert.equal(await beforeSample(),0);
 const draftState=(await query("SELECT state FROM saas_bot_sessions WHERE user_id='700'")).rows[0].state;
 await db.exec('BEGIN');try{
  const result=await createCustomerMenu({query}).ingestSourceSample('700',draftState.sourceSelected,draftState.sourceSample);assert.equal(result.ok,true);
 }finally{await db.exec('ROLLBACK');}
 assert.equal(await beforeSample(),0);
 await query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id=$1",[tenant]);await click('src-sample-confirm');assert.equal(await beforeSample(),0);
 await query("UPDATE billing_subscriptions SET revoked_at=NULL WHERE tenant_id=$1",[tenant]);
 await click('src-item:0');await prepareSample();
 const sampleButton=posted.at(-1).reply_markup.inline_keyboard.flat().find(x=>x.callback_data?.endsWith(':src-sample-confirm')).callback_data;
 const sampleUpdate={update_id:++sequence,callback_query:{id:'sample'+sequence,from:user(id),message:{message_id:92,chat:chat(id),from:{id:Number(botId),is_bot:true}},data:sampleButton}};
 await send(sampleUpdate);await send(sampleUpdate);
 assert.equal(await beforeSample(),1);
 const storedSample=(await query('SELECT summary,attribution,rights,freshness,published_at FROM saas_source_samples WHERE source_id=$1',[direct.id])).rows[0];
 assert.equal(storedSample.summary,'Authorized synthetic excerpt 🌿');assert.equal(storedSample.attribution,'Synthetic author');assert.equal(storedSample.rights,'owner_provided');assert.equal(storedSample.freshness,'fresh');assert.equal(new Date(storedSample.published_at).toISOString(),date.replace(' ','T')+':00.000Z');
 await prepareSample();await click('src-sample-confirm');assert.equal(await beforeSample(),1);
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_audit WHERE action='source.sample.supplied' AND target_id=$1",[direct.id])).rows[0].n,1);
 await prepareSample('Different licensed synthetic text');await query('UPDATE saas_source_permissions SET revision=revision+1 WHERE source_id=$1',[direct.id]);await click('src-sample-confirm');assert.equal(await beforeSample(),1);
 await click('src-item:0');await prepareSample('Yet another authorized text');
 const foreignSampleState=(await query("SELECT state FROM saas_bot_sessions WHERE user_id='700'")).rows[0].state;
 assert.equal(await repo.revoke({tenantId:tenant,channelId:localDraft.channel_id,sourceId:direct.id,actorId:'700',time:Date.now()}),true);
 await click('src-sample-confirm');assert.equal(await beforeSample(),0);
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_audit WHERE action='source.sample.supplied' AND target_id=$1",[direct.id])).rows[0].n,1);
 // Return to list so the normal navigation below is unchanged.
 await query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id=$1",[tenant]);
 // Real channel settings through the Telegram webhook: edits preserve the
 // publication mode and pause state; a stop remains available after expiry.
 await click('back');await click('back');await click('settings');await click('section:channelSettings');
 await click('ch-item:0');assert.match(posted.at(-1).text,/Asia\/Tehran/);
 await click('ch-quiet');await send(message('۲۳:۰۰ ۰۸:۰۰'));
 assert.match(posted.at(-1).text,/23:00.*08:00/s);
 const channelSettings=async()=> (await query('SELECT paused,publication_mode,time_zone,quiet_start,quiet_end FROM saas_channels WHERE tenant_id=$1',[tenant])).rows[0];
 assert.equal((await channelSettings()).quiet_end,'00:00');
 await click('ch-save');assert.equal((await channelSettings()).quiet_end,'00:00'); // expired
 await query("UPDATE billing_subscriptions SET revoked_at=NULL WHERE tenant_id=$1",[tenant]);
 await click('ch-quiet');await send(message('23:00 08:00'));
 canPost=false;await click('ch-save');canPost=true;
 assert.equal((await channelSettings()).quiet_end,'00:00');
 await query("UPDATE saas_channels SET quiet_end='01:00' WHERE tenant_id=$1",[tenant]); // concurrent web edit
 await click('ch-save');assert.equal((await channelSettings()).quiet_end,'01:00');
 await click('ch-quiet');await send(message('23:00 08:00'));await click('ch-save');
 assert.deepEqual(await channelSettings(),{paused:false,publication_mode:'approval',time_zone:'Asia/Tehran',quiet_start:'23:00',quiet_end:'08:00'});
 await click('ch-zone');await send(message('UTC'));await click('ch-save');
 assert.equal((await channelSettings()).time_zone,'UTC');
 await click('ch-pause');assert.equal((await channelSettings()).paused,false);
 await query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id=$1",[tenant]);
 await db.exec('BEGIN');try{
  const result=await createCustomerMenu({query}).pauseChannel('700',localDraft.channel_id);assert.equal(result.ok,true);
 }finally{await db.exec('ROLLBACK');}
 assert.equal((await channelSettings()).paused,false);
 await click('ch-confirm-pause');
 assert.deepEqual(await channelSettings(),{paused:true,publication_mode:'approval',time_zone:'UTC',quiet_start:'23:00',quiet_end:'08:00'});
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_audit WHERE action='customer.channel.pause'")).rows[0].n,1);
 // Direct AI draft requests share the same gated orchestration, not a provider call.
 await click('back');await click('back');await click('back');await click('content');await click('section:ai');
 assert.match(posted.at(-1).text,/تولید هوشمند در دسترس نیست/);
 assert.ok(!posted.at(-1).reply_markup.inline_keyboard.flat().some(x=>x.callback_data?.endsWith(':ai-new')));
 await query("UPDATE billing_subscriptions SET revoked_at=NULL WHERE tenant_id=$1",[tenant]);
 await query("UPDATE saas_channels SET paused=false WHERE tenant_id=$1",[tenant]);
 // Synthetic catalog and permission fixtures in disposable PGlite; zero provider calls.
 await query("INSERT INTO saas_commercial_ai_credentials(provider_id,revision,state,encrypted_key,configured_by,created_at,updated_at) VALUES('freemodel',1,'configured','fixture',$1,now(),now())",[owner]);
 await query("INSERT INTO saas_commercial_ai_catalog(provider_id,credential_revision,observed_at,models) VALUES('freemodel',1,now(),$1)",[JSON.stringify(['writer','editor'].map(id=>({id,type:'chat',contextWindow:20000,inputMicrousdPerMillionTokens:1000,outputMicrousdPerMillionTokens:1000})))]);
 await query("INSERT INTO saas_ai_models(id,provider_id,enabled,roles,priority,input_microusd_per_million_tokens,output_microusd_per_million_tokens,timeout_ms) VALUES('writer','freemodel',true,ARRAY['writer'],1,1000,1000,1000),('editor','freemodel',true,ARRAY['editor'],2,1000,1000,1000)");
 await query("UPDATE saas_commercial_ai_admission SET active=true,revision=1,credential_revision=1,permission_reference='fixture permission',permission_expires_on=CURRENT_DATE+30,daily_microusd=100000,monthly_microusd=1000000,approved_by=$1",[owner]);
 await query("UPDATE saas_feature_flags SET enabled=true WHERE name='ai_inference'");
 await click('ai-refresh');await click('ai-new');await click('ai-channel:0');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_ai_draft_requests")).rows[0].n,0);
 canPost=false;await click('ai-confirm');canPost=true;
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_ai_draft_requests")).rows[0].n,0);
 await query("UPDATE saas_channels SET profile_revision=profile_revision+1 WHERE tenant_id=$1",[tenant]);
 await click('ai-confirm');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_ai_draft_requests")).rows[0].n,0);
 await click('ai-new');await click('ai-channel:0');
 await query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id=$1",[tenant]);await click('ai-confirm');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_ai_draft_requests")).rows[0].n,0);
 await query("UPDATE billing_subscriptions SET revoked_at=NULL WHERE tenant_id=$1",[tenant]);await click('ai-refresh');await click('ai-new');await click('ai-channel:0');
 await query("UPDATE saas_commercial_ai_admission SET active=false WHERE provider_id='freemodel'");await click('ai-confirm');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_ai_draft_requests")).rows[0].n,0);
 await query("UPDATE saas_commercial_ai_admission SET active=true WHERE provider_id='freemodel'");await click('ai-refresh');await click('ai-new');await click('ai-channel:0');
 const beforeAI=(await query("SELECT state FROM saas_bot_sessions WHERE user_id='700'")).rows[0].state;
 await db.exec('BEGIN');try{
  const result=await createCustomerMenu({query},{aiDraftEnabled:true}).prepareAIDraft('700',beforeAI.aiSelected,beforeAI.aiRequestId);
  assert.equal(result.ok,true);
 }finally{await db.exec('ROLLBACK');}
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_ai_draft_requests")).rows[0].n,0);
 const draftCallback=posted.at(-1).reply_markup.inline_keyboard.flat().find(x=>x.callback_data?.endsWith(':ai-confirm')).callback_data;
 const draftUpdate={update_id:++sequence,callback_query:{id:'ai'+sequence,from:user(id),message:{message_id:92,chat:chat(id),from:{id:Number(botId),is_bot:true}},data:draftCallback}};
 await send(draftUpdate);await send(draftUpdate);
 assert.match(posted.at(-1).text,/در صف تولید/);
 const aiRequest=(await query("SELECT id,actor_id,channel_id,status,runtime_revision FROM saas_ai_draft_requests")).rows[0];
 assert.equal(aiRequest.actor_id,'700');assert.equal(aiRequest.channel_id,localDraft.channel_id);assert.equal(aiRequest.status,'pending');assert.equal(aiRequest.runtime_revision,1);
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_ai_reservations")).rows[0].n,0);
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_audit WHERE action='customer.ai.draft.request'")).rows[0].n,1);
 await click('ai-result-refresh');assert.match(posted.at(-1).text,/در صف تولید/);
 // Entirely synthetic writer/editor, existing real draft worker, no external inference.
 const reviewed='ژینگەیەکی ئارام و هیوایەکی نوێ دەبنە هۆی گەشەی کۆمەڵگا.';
 let syntheticCalls=0;
 const service=createDraftService(pool,{enabled:true,requireCanonical:true,admission:c=>readAIRuntime(c),transport:{async complete(){syntheticCalls++;return {status:'success',text:JSON.stringify({text:reviewed,sourceIds:[]}),usage:{inputTokens:40,outputTokens:20}}}}});
 const produced=await service.run(tenant,aiRequest.id);assert.equal(produced.state,'completed',JSON.stringify(produced));assert.equal(syntheticCalls,2);
 await query("UPDATE saas_commercial_ai_admission SET active=false WHERE provider_id='freemodel'");
 await query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id=$1",[tenant]);
 await click('ai-result-refresh');assert.match(posted.at(-1).text,/تولید و بازبینی کامل شد/);assert.ok(posted.at(-1).text.includes(reviewed));
 await click('back');await click('ai-history');await click('ai-item:0');assert.ok(posted.at(-1).text.includes(reviewed));
 assert.equal((await query("SELECT state FROM saas_posts WHERE id=$1",[produced.postId])).rows[0].state,'draft');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_jobs WHERE post_id=$1",[produced.postId])).rows[0].n,0);
 // Recorded aggregate analytics remain readable after subscription expiry,
 // but must not fabricate engagement or cross tenant boundaries.
 await query("INSERT INTO saas_channel_member_observations(tenant_id,channel_id,day,observed_at,member_count) VALUES($1,$2,(now() AT TIME ZONE 'UTC')::date-2,((now() AT TIME ZONE 'UTC')::date-2)::timestamp AT TIME ZONE 'UTC',120),($1,$2,(now() AT TIME ZONE 'UTC')::date,now(),123)",[tenant,localDraft.channel_id]);
 await query("INSERT INTO saas_queue_attempts(tenant_id,job_id,lease_token,quota_day,claimed_at,lease_until,outcome,message_id,settled_at,verified_actor_id) VALUES($1,$2,$3,(now() AT TIME ZONE 'UTC')::date,now()-interval '2 minutes',now()+interval '1 minute','sent','777',now()-interval '1 minute','700')",[tenant,scheduled.jobId,randomUUID()]);
 await click('back');await click('back');await click('back');await click('analytics');await click('section:reports');
 await click('report-item:0');assert.match(posted.at(-1).text,/۱۲۳/);assert.match(posted.at(-1).text,/\+۳/);assert.match(posted.at(-1).text,/انتشار موفق: ۱/);assert.match(posted.at(-1).text,/بازدید و واکنش/);
 await click('report-30');assert.match(posted.at(-1).text,/۳۰ روز/);
 canPost=false;await click('report-refresh');assert.ok(!posted.at(-1).text.includes('۱۲۳'));canPost=true;
 await click('report-item:0');assert.match(posted.at(-1).text,/۱۲۳/);
 canPost=false;await send(message('/start'));assert.ok(!posted.at(-1).text.includes('۱۲۳'));canPost=true;
 await click('report-item:0');assert.match(posted.at(-1).text,/۱۲۳/);
 await click('back');await click('report-daily:0');
 assert.match(posted.at(-1).text,/غیرفعال/);assert.ok(!posted.at(-1).reply_markup.inline_keyboard.flat().some(x=>x.callback_data?.endsWith(':report-daily-enable')));
 await query("UPDATE billing_subscriptions SET revoked_at=NULL WHERE tenant_id=$1",[tenant]);
 await click('report-daily-refresh');await click('report-daily-enable');
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_channel_member_sampling")).rows[0].n,0);
 canPost=false;await click('report-daily-confirm');assert.equal((await query("SELECT count(*)::int AS n FROM saas_channel_member_sampling")).rows[0].n,0);canPost=true;
 await click('report-daily-confirm');assert.equal((await query("SELECT enabled FROM saas_channel_member_sampling")).rows[0].enabled,true);
 await query("UPDATE billing_subscriptions SET revoked_at=now() WHERE tenant_id=$1",[tenant]);
 canPost=false;await click('report-daily-disable');await click('report-daily-confirm');canPost=true;
 assert.equal((await query("SELECT enabled FROM saas_channel_member_sampling")).rows[0].enabled,false);
 assert.equal(await createCustomerMenu({query}).dailySamplingSettings('700','-100999999'),null);
 assert.equal(await createCustomerMenu({query}).reportChannel('700','-100999999',7),null);
 assert.ok(!calls.includes('getChatMemberCount'));
 assert.ok(posted.every(x=>x.chat_id===700));
 id=800;await send(message('/start '+ref));await click('locale:ckb');await click('register');
 assert.equal(await createCustomerMenu({query}).aiDraftReview('800',aiRequest.id),null);
 assert.equal(await createCustomerMenu({query}).sourceReview('800',foreignSampleState.sourceSelected),null);
 assert.equal((await createCustomerMenu({query}).ingestSourceSample('800',foreignSampleState.sourceSelected,foreignSampleState.sourceSample)).ok,false);
 assert.equal(await beforeSample(),0);
 await click('support');assert.ok(!posted.at(-1).text.includes('test support issue'));assert.ok(!posted.at(-1).reply_markup.inline_keyboard.flat().some(x=>x.callback_data?.includes('support-ticket:')));await click('back');
 await click('channels');assert.ok(!posted.at(-1).text.includes('Channel'));
 await click('back');await click('content');await click('section:schedule');assert.ok(!posted.at(-1).text.includes('first authorized manual draft'));
 assert.ok(!posted.at(-1).reply_markup.inline_keyboard.flat().some(x=>x.callback_data?.includes('calendar-review:')));
 await click('back');await click('section:drafts');await click('manual-open');
 assert.equal(choices().length,0);assert.ok(!posted.at(-1).text.includes('protected-source-draft'));
 await click('back');await click('back');await click('section:sources');assert.equal(await createCustomerMenu({query}).sourceReview('800',{sourceId:source.id,channelId:localDraft.channel_id}),null);assert.ok(!posted.at(-1).text.includes('news.example.org'));assert.ok(!posted.at(-1).reply_markup.inline_keyboard.flat().some(x=>x.callback_data?.includes(':src-item:')));
 await click('back');await click('back');await click('settings');await click('section:channelSettings');assert.ok(!posted.at(-1).reply_markup.inline_keyboard.flat().some(x=>x.callback_data?.includes(':ch-item:')));
 await click('back');await click('back');
 await click('analytics');await click('section:reports');assert.ok(!posted.at(-1).reply_markup.inline_keyboard.flat().some(x=>x.callback_data?.includes(':report-item:')));assert.equal(await createCustomerMenu({query}).reportChannel('800',localDraft.channel_id,7),null);assert.equal(await createCustomerMenu({query}).dailySamplingSettings('800',localDraft.channel_id),null);await click('back');await click('back');
 assert.equal((await query('SELECT count(DISTINCT tenant_id)::int AS n FROM saas_members')).rows[0].n,2);
 assert.equal((await query("SELECT referred_by FROM saas_bot_invites WHERE user_id='800'")).rows[0].referred_by,'700');
 failOnce=true;await send(message('/start'));
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_bot_replies WHERE state='queued'")).rows[0].n,1);
 await query("UPDATE saas_bot_replies SET due_at=now() WHERE state='queued'");await make().drain();
 assert.equal((await query("SELECT count(*)::int AS n FROM saas_bot_replies WHERE body IS NOT NULL")).rows[0].n,0);
 const proof=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify(user(800))});
 const key=createHmac('sha256','WebAppData').update(token).digest();
 proof.set('hash',createHmac('sha256',key).update([...proof].map(x=>x.join('=')).join('\n')).digest('hex'));
 const login=()=>request('api/auth/telegram',{initData:proof.toString()});
 const res=await login();assert.equal(res.status,200);assert.equal((await login()).status,409);
 const identity=await fetch(root+'api/session',{headers:{cookie:res.headers.get('set-cookie').split(';')[0]}});
 assert.equal((await identity.json()).user.locale,'ckb');
 await send(message('/login'));
 const access=posted.at(-1),code=access.text.match(/<code>(.+)<\/code>/)[1];
 assert.equal(access.protect_content,true);
 assert.ok(!JSON.stringify([...codes]).includes(code));
 const consume=()=>request('api/auth/account',{code});
 const exchange=await consume();assert.equal(exchange.status,200);assert.equal((await consume()).status,401);
 const cookie=exchange.headers.get('set-cookie').split(';')[0];
 const webSession=await (await fetch(root+'api/session',{headers:{cookie}})).json();
 assert.equal(webSession.authMode,'web');assert.equal(webSession.linkedAccount,true);
 for(const path of ['channel-requests','plans','payments','wallet','ai','drafts']){
  const read=await fetch(root+'api/'+path,{headers:{cookie}});
  assert.equal(read.status,200,path);
  const dataset=await read.json();assert.ok(dataset.columns.length);
  assert.deepEqual(dataset.items,[]);
 }
 assert.equal((await fetch(root+'api/admin/economics',{headers:{cookie}})).status,403);
 assert.equal((await request('api/auth/logout',{}, {cookie,'x-csrf-token':webSession.csrfToken})).status,200);
 assert.equal((await fetch(root+'api/session',{headers:{cookie}})).status,401);
 await query("UPDATE saas_users SET disabled=true WHERE id='800'");
 const before=posted.length;await send(message('/start'));assert.equal(posted.length,before);
 url='';await connection.sync();assert.equal(url,origin+'/subscription/telegram');
 await lifecycle.suspend({principal,confirm:true});url='';assert.equal(await connection.sync(),false);assert.equal(url,'');
 assert.equal((await post(message('/start'))).status,503);
 assert.ok(!calls.includes('sendInvoice'));
});

test('adaptive bot health loop recovers on requested interval and stops cleanly',async()=>{
 let runs=0,resolveSecond,deadline;const second=new Promise(r=>{resolveSecond=r});
 const bot=createPublicBot({pool:{query:async()=>({rows:[]})},redis:{},connection:{sync:async()=>{runs++;if(runs===2)resolveSecond();},active:async()=>null,nextSyncDelay:()=>10},webhookSecret:'fixture'});
 const stop=bot.start();
 try{
  await Promise.race([second,new Promise((_,reject)=>deadline=setTimeout(()=>reject(Error('adaptive health loop did not run')),1000))]);
  assert.equal(runs,2);
 }finally{clearTimeout(deadline);await stop();}
 await new Promise(r=>setTimeout(r,30));assert.equal(runs,2);
});
test('shutdown waits for a running read check but does not start receipt recovery afterward',async()=>{
 let enter,release,activeCalls=0,stopped=false;
 const entered=new Promise(r=>{enter=r}),gate=new Promise(r=>{release=r});
 const bot=createPublicBot({pool:{query:async()=>({rows:[]})},redis:{},connection:{sync:async()=>{enter();await gate;return true},active:async()=>{activeCalls++;return null},nextSyncDelay:()=>10},webhookSecret:'fixture'});
 const stop=bot.start();await entered;
 const done=stop().then(()=>{stopped=true});await Promise.resolve();assert.equal(stopped,false);
 release();await done;assert.equal(stopped,true);assert.equal(activeCalls,0);
});
