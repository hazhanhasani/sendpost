import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createWorker} from '../src/index.js';
const sql=readFileSync(new URL('../migrations/0001.sql',import.meta.url),'utf8');
const allowed=['gpt-6.2-astra','gpt-6-luna','gpt-6.2-sol','gpt-6.1-terra','gpt-5.6-terra','claude-opus-5-5','claude-sonnet-5-5','claude-sonnet-5','claude-haiku-5.5'];
const catalog=allowed.map(id=>({id,type:'chat'}));
const now=Date.UTC(2026,11,25,14);
const body='لە نێوان باران و خەوندا، دڵ هێواشتر دەبێت.\nهەر ڕۆژێک دەرفەتێکی نوێیە.';
function fixture(opts={}) {
 const db=new DatabaseSync(':memory:'); db.exec(sql);
 const DB={prepare(query){let args=[]; return {bind(...a){args=a;return this;},async run(){return {meta:{changes:Number(db.prepare(query).run(...args).changes)}}},async first(){return db.prepare(query).get(...args)??null},async all(){return {results:db.prepare(query).all(...args)}}};}};
 const env={DB,TELEGRAM_BOT_TOKEN:'123456:fake_test_token_0000000000000000',TELEGRAM_OWNER_ID:'42',TELEGRAM_CHANNEL_ID:'-1001234567890',TELEGRAM_WEBHOOK_SECRET:'local_fake_secret_12345678901234567890',FREEMODEL_API_KEY:'fake'};
 const calls=[]; let index=1;
 const worker=createWorker({now:()=>now,fetcher:async(url,req)=>{
 const payload=req.body?JSON.parse(req.body):null; calls.push({url,payload});
 if(url.endsWith('/v1/models')) return Response.json({data:opts.catalog??catalog});
 if(url.endsWith('/v1/chat/completions')) {
   if(opts.modelResponse)return opts.modelResponse(payload, calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length);
   return Response.json({choices:[{message:{content:opts.body??body}}]});
 }
 if(url.endsWith('/getChat')) return Response.json({ok:true,result:{id:-1001234567890,type:'channel'}});
 if(payload.chat_id===env.TELEGRAM_CHANNEL_ID&&opts.fail) throw Error('secret should never leak');
 return Response.json({ok:true,result:{message_id:123}});
 }});
 const send=(text,{id=index++,owner=42,chat=42,type='private',secret=env.TELEGRAM_WEBHOOK_SECRET,date=now/1000}={})=>worker.fetch(new Request('https://worker.test/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify({update_id:id,message:{text,date,from:{id:owner},chat:{id:chat,type}}})}),env);
 return {db,env,calls,worker,send,publicCalls:()=>calls.filter(c=>c.payload?.chat_id===env.TELEGRAM_CHANNEL_ID&&c.url.endsWith('/sendMessage'))};
}
test('unauthorized, secret mismatch, stale and nonprivate requests do nothing',async()=>{
 const f=fixture(); assert.equal((await f.send('/draft',{secret:'no'})).status,403);
 await f.send('/draft',{owner:99}); await f.send('/draft',{type:'group'}); await f.send('/draft',{date:0}); assert.equal(f.calls.length,0);
});
test('draft and cron are private only, duplicates consumed, approve exactly once',async()=>{
 const f=fixture(); await f.send('/draft nature',{id:1}); await f.send('/draft nature',{id:1});
 await f.worker.scheduled({scheduledTime:now},f.env); await f.worker.scheduled({scheduledTime:now},f.env);
 assert.equal(f.publicCalls().length,0); assert.equal(f.db.prepare('select count(*) n from posts').get().n,1);
 await Promise.all([f.send('/approve 1',{id:3}),f.send('/approve 1',{id:4})]); assert.equal(f.publicCalls().length,1);
 assert.equal(f.db.prepare('select state from posts').get().state,'sent'); assert.equal(f.publicCalls()[0].payload.parse_mode,undefined);
});
test('unknown delivery is permanently uncertain, cannot retry public send',async()=>{
 const f=fixture({fail:true}); await f.send('/draft'); await f.send('/approve 1'); await f.send('/approve 1');
 assert.equal(f.publicCalls().length,1); assert.equal(f.db.prepare('select state from posts').get().state,'uncertain');
});
test('pause prevents generation and approval, resume allows rejection',async()=>{
 const f=fixture(); await f.send('/draft'); await f.send('/pause'); await f.worker.scheduled({scheduledTime:now},f.env);
 await f.send('/approve 1'); assert.equal(f.publicCalls().length,0);
 await f.send('/resume'); await f.send('/reject 1'); assert.equal(f.db.prepare('select state from posts').get().state,'rejected');
});
test('unsafe model output rejected',async()=>{
 const f=fixture({body:'<b>کوردی</b> https://example.org'}); await f.send('/draft'); assert.equal(f.db.prepare('select count(*) n from posts').get().n,0);
});
test('daily generation limit and missing configuration fail closed',async()=>{
 const f=fixture(); await Promise.all(Array.from({length:12},(_,i)=>f.send('/draft',{id:i+100})));
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,8);
 delete f.env.TELEGRAM_CHANNEL_ID; const before=f.calls.length;
 assert.equal((await f.send('/approve 1')).status,503);
 await f.worker.scheduled({scheduledTime:now},f.env); assert.equal(f.calls.length,before);
});
test('interrupted sending state cannot send again and scheduled recovery marks uncertain',async()=>{
 const f=fixture(); await f.send('/draft'); f.db.prepare("UPDATE posts SET state='sending',updated=?").run(now-601000);
 await f.worker.scheduled({scheduledTime:now},f.env); await f.send('/approve 1');
 assert.equal(f.db.prepare('SELECT state FROM posts WHERE id=1').get().state,'uncertain');
 assert.equal(f.publicCalls().length,0);
});

test('uses only live catalog GPT and Claude models; does not need a model secret',async()=>{
 const f=fixture({catalog:[{id:'deepseek-v4.1-flash-1017',type:'chat'},{id:'grok-4.7',type:'chat'},{id:'claude-haiku-5.5',type:'chat'},{id:'gpt-6-luna',type:'chat'},{id:'gpt-impostor',type:'chat'}]});
 for(let i=1;i<=4;i++)await f.send('/draft',{id:i});
 const models=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).map(c=>c.payload.model);
 assert.equal(models.length,4);assert.deepEqual(new Set(models),new Set(['claude-haiku-5.5','gpt-6-luna']));
 assert.equal(f.publicCalls().length,0);
});
test('all nine currently documented GPT and Claude model IDs participate in rotation',async()=>{
 const chosen=new Set();
 for(let id=0;id<9;id++){const f=fixture();await f.send('/draft',{id});chosen.add(f.calls.find(c=>c.url.endsWith('/v1/chat/completions'))?.payload.model);}
 assert.deepEqual(chosen,new Set(allowed));
});
test('only model-specific refusal triggers one bounded fallback',async()=>{
 const f=fixture({modelResponse:(payload,n)=>n===1?Response.json({error:{code:'model_under_maintenance'}},{status:503}):Response.json({choices:[{message:{content:body}}]})});
 await f.send('/draft',{id:1});
 const models=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).map(c=>c.payload.model);
 assert.equal(models.length,2);assert.notEqual(models[0],models[1]);assert.equal(f.db.prepare('select count(*) n from posts').get().n,1);
});
test('quota, authorization, account rate-limit and ambiguous failures do not retry',async()=>{
 for(const [status,code] of [[402,'tokens_exhausted'],[401,'invalid_api_key'],[403,'insufficient_scope'],[429,'account_rate_limit_exceeded'],[503,'service_under_maintenance']]){
  const f=fixture({modelResponse:()=>Response.json({error:{code}},{status})});await f.send('/draft');
  assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,1);assert.equal(f.publicCalls().length,0);
 }
 const f=fixture({modelResponse:()=>{throw Error('network timeout')}});await f.send('/draft');assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,1);
});
test('fallback attempts count toward global daily model-call cap',async()=>{
 const f=fixture({modelResponse:()=>Response.json({error:{code:'model_under_maintenance'}},{status:503})});
 for(let i=1;i<=10;i++)await f.send('/draft',{id:i});assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,8);assert.equal(f.publicCalls().length,0);
});
test('no permitted catalog model means no inference call and no public post',async()=>{
 const f=fixture({catalog:[{id:'grok-4.7',type:'chat'}]});await f.send('/draft');
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,0);assert.equal(f.publicCalls().length,0);
});
test('if the existing paid plan lapses, fallback is only an eligible free GPT or Claude model',async()=>{
 const f=fixture({catalog:[{id:'gpt-6.2-sol',type:'chat'},{id:'claude-haiku-5.5',type:'chat'},{id:'deepseek-v4.1-flash-1017',type:'chat'}],modelResponse:(p,n)=>n===1?Response.json({error:{code:'upgrade_required'}},{status:403}):Response.json({model:p.model,choices:[{message:{content:body}}]})});
 await f.send('/draft',{id:0});const models=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).map(c=>c.payload.model);
 assert.deepEqual(models,['gpt-6.2-sol','claude-haiku-5.5']);
});
test('a provider response reporting a different model cannot create a draft',async()=>{
 const f=fixture({modelResponse:()=>Response.json({model:'grok-4.7',choices:[{message:{content:body}}]})});
 await f.send('/draft');assert.equal(f.db.prepare('select count(*) n from posts').get().n,0);assert.equal(f.publicCalls().length,0);
});
