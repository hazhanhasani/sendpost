import test from 'node:test';
import assert from 'node:assert/strict';
import {createCustomerPilot, selectPilotTester} from '../bot/pilot.js';
const tester='123456789';
const start=(id=Number(tester),n=1)=>({update_id:n,message:{text:'/start',date:100,from:{id,is_bot:false},chat:{id,type:'private'}}});
const binding={botId:'567890123',username:'FixtureBot',revision:1,token:'567890123:'+ 'A'.repeat(35)};
const secret='FixtureSecret_123456789_abcdefghijkl';
function fixture({grant=true,config=binding,enabled=true}={}){
 const calls=[],sessions=new Map(),claimed=new Set();
 const store={claimUpdate:async x=>!claimed.has(x)&&(claimed.add(x),true),getSession:async x=>sessions.get(x)??null,
 saveSession:async(x,s,rev)=>{if((sessions.get(x)?.revision??0)!==rev)return false;sessions.set(x,structuredClone(s));return true},
 upsertCustomer:async()=>({}),getAccount:async()=>null,listChannels:async()=>[]};
 const pilot=createCustomerPilot({store,lookup:async()=>grant&&enabled?{testerId:tester,botId:binding.botId,username:binding.username,configRevision:1}:null,
 resolve:async()=>config,legacyBotId:'9088653821',webhookSecret:secret,fetcher:async(url,opt)=>{calls.push({method:url.split('/').at(-1),payload:JSON.parse(opt.body)});return Response.json({ok:true,result:{message_id:4}})}});
 return {pilot,calls,sessions};
}
test('owner can use the actual onboarding wizard; /start replies in private and replay is deduplicated',async()=>{
 const {pilot,calls,sessions}=fixture();
 assert.equal((await pilot.handleUpdate(start(),{webhookSecret:secret})).status,'handled');
 assert.equal(calls[0].method,'sendMessage');assert.equal(calls[0].payload.chat_id,Number(tester));
 assert.match(calls[0].payload.text,/TEST MODE/);assert.ok(calls[0].payload.reply_markup.inline_keyboard.length);
 assert.equal(sessions.get(tester).stage,'locale');
 await pilot.handleUpdate(start(),{webhookSecret:secret});assert.equal(calls.length,1);
});
test('pilot fails closed when suspended, secret invalid or token rotated; others and payments never send',async()=>{
 for(const args of [{grant:false},{config:{...binding,revision:2}},{config:{...binding,botId:'9088653821'}}]){
 const {pilot,calls}=fixture(args);await pilot.handleUpdate(start(),{webhookSecret:secret});assert.equal(calls.length,0);
 }
 const {pilot,calls}=fixture();
 for(const u of [start(123456780),{...start(),message:{...start().message,successful_payment:{}}},{pre_checkout_query:{from:{id:Number(tester)}}},{...start(),message:{...start().message,chat:{id:Number(tester),type:'group'}}}])await pilot.handleUpdate(u,{webhookSecret:secret});
 await pilot.handleUpdate(start(),{webhookSecret:'invalid'});assert.equal(calls.length,0);
});
test('matching all three private start timestamps selects one tester, never guesses another',()=>{
 const mins=['2025-08-03T12:15','2025-08-03T12:15','2025-08-03T12:40'];const items=mins.map((x,i)=>{const u=start(Number(tester),i);u.message.date=Date.parse(x+'Z')/1000;return u});
 assert.equal(selectPilotTester(items,mins),tester);
 assert.equal(selectPilotTester([items[0],items[1]],mins),null);
 assert.equal(selectPilotTester([...items,...items.map(x=>({...x,update_id:x.update_id+100,message:{...x.message,from:{id:123456780,is_bot:false},chat:{id:123456780,type:'private'}}}))],mins),null);
});
test('webhook registration rejects conflicting destination and preserves pending updates',async()=>{
 const {registerPilotWebhook}=await import('../bot/pilot.js');
 const methods=[];const expected='https://obs.bluepanel.sbs/subscription/telegram';
 const call=async(method,body)=>{methods.push([method,body]);if(method==='getWebhookInfo')return {url:methods.length===1?'':expected,has_custom_certificate:false,pending_update_count:3};return true};
 assert.equal(await registerPilotWebhook({call,expected,secret}),true);
 assert.deepEqual(methods[1],['setWebhook',{url:expected,secret_token:secret,drop_pending_updates:false,max_connections:1,allowed_updates:['message','callback_query']}]);
 const bad=[];assert.equal(await registerPilotWebhook({call:async(m)=>{bad.push(m);return {url:'https://other.invalid/',has_custom_certificate:false}},expected,secret}),false);assert.deepEqual(bad,['getWebhookInfo']);
});
test('real PostgreSQL schema gates pilot to current credential, suspension, owner and expiry',async()=>{
 const {PGlite}=await import('@electric-sql/pglite');const {readFile}=await import('node:fs/promises');const {lookupPilot,pilotDigest}=await import('../bot/pilot.js');
 const db=new PGlite();
 try{
  for(const path of ['../migrations/0001-core.sql','../admin/migrations/0001-admin.sql','../bot/migrations/0001-bot-config.sql','../bot/migrations/0002-bot-lifecycle.sql','../bot/migrations/0003-customer-pilot.sql']) await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
  const admin='11111111-2222-4333-8444-555555555555',digest=pilotDigest(Buffer.alloc(32,7),secret);
  await db.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','synthetic','synthetic',true)",[admin]);
  await db.query("INSERT INTO saas_customer_bot_config(singleton,bot_id,username,revision,verified_at,updated_at,configured_by,token_ciphertext) VALUES(1,$1,$2,1,now(),now(),$3,$4)",[binding.botId,binding.username,admin,'v1.'+'a'.repeat(16)+'.'+'b'.repeat(64)+'.'+'c'.repeat(22)]);
  await db.query("INSERT INTO saas_customer_bot_lifecycle(singleton,bot_id,username,config_revision,revision,expected_webhook,state,attempted_at,observed_webhook,checked_by) VALUES(1,$1,$2,1,1,'https://obs.bluepanel.sbs/subscription/telegram','suspended',now(),'unknown',$3)",[binding.botId,binding.username,admin]);
  await db.query("INSERT INTO saas_customer_bot_pilot(singleton,bot_id,username,config_revision,suspended_revision,tester_id,secret_digest,authorized_by,authorized_at,expires_at,enabled) VALUES(1,$1,$2,1,1,$3,$4,$5,now(),now()+interval '1 hour',true)",[binding.botId,binding.username,tester,digest,admin]);
  assert.equal((await lookupPilot(db,digest)()).testerId,tester);
  assert.equal(await lookupPilot(db,'0'.repeat(64))(),null);
  await db.exec("UPDATE saas_customer_bot_config SET revision=2");
  assert.equal(await lookupPilot(db,digest)(),null);
  await db.exec("UPDATE saas_customer_bot_config SET revision=1;UPDATE saas_customer_bot_pilot SET enabled=false,revoked_at=now()");
  assert.equal(await lookupPilot(db,digest)(),null);
 }finally{await db.close()}
});
test('HTTP ingress requires secret and does not admit Mini App or receipts in pilot',async()=>{
 const {Readable}=await import('node:stream');const {createHandler}=await import('../core/http.js');const {pilot,calls}=fixture();
 const handle=createHandler({pilotBot:pilot,webhookSecret:secret,origin:'https://obs.bluepanel.sbs',botToken:null});
 const request=async(path,body,header)=>{const req=Readable.from([Buffer.from(JSON.stringify(body))]);Object.assign(req,{url:path,method:'POST',headers:{'content-type':'application/json',origin:'https://obs.bluepanel.sbs',...(header?{'x-telegram-bot-api-secret-token':header}:{})}});let code,json;await handle(req,{writeHead(s){code=s},end(s){json=JSON.parse(s)}});return {code,json}};
 assert.equal((await request('/subscription/telegram',start(),'bad')).code,401);assert.equal(calls.length,0);
 assert.equal((await request('/subscription/api/auth/telegram',{},secret)).code,503);
 assert.equal((await request('/subscription/telegram',{...start(),message:{...start().message,successful_payment:{}}},secret)).code,503);assert.equal(calls.length,0);
 assert.equal((await request('/subscription/telegram',start(),secret)).code,200);assert.equal(calls.length,1);
});
