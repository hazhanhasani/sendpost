import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createWorker} from '../src/index.js';
const sql=readFileSync(new URL('../migrations/0001.sql',import.meta.url),'utf8');
const now=Date.UTC(2026,11,25,14);
const body='لە نێوان باران و خەوندا، دڵ هێواشتر دەبێت.\nهەر ڕۆژێک دەرفەتێکی نوێیە.';
function fixture(opts={}) {
 const db=new DatabaseSync(':memory:'); db.exec(sql);
 const DB={prepare(query){let args=[]; return {bind(...a){args=a;return this;},async run(){return {meta:{changes:Number(db.prepare(query).run(...args).changes)}}},async first(){return db.prepare(query).get(...args)??null},async all(){return {results:db.prepare(query).all(...args)}}};}};
 const env={DB,TELEGRAM_BOT_TOKEN:'123456:fake_test_token_0000000000000000',TELEGRAM_OWNER_ID:'42',TELEGRAM_CHANNEL_ID:'-1001234567890',TELEGRAM_WEBHOOK_SECRET:'local_fake_secret_12345678901234567890',FREEMODEL_API_KEY:'fake',FREEMODEL_MODEL:'fake-model'};
 const calls=[]; let index=1;
 const worker=createWorker({now:()=>now,fetcher:async(url,req)=>{
 const payload=JSON.parse(req.body); calls.push({url,payload});
 if(url.includes('freemodel.in')) return Response.json({choices:[{message:{content:opts.body??body}}]});
 if(url.endsWith('/getChat')) return Response.json({ok:true,result:{id:-1001234567890,type:'channel'}});
 if(payload.chat_id===env.TELEGRAM_CHANNEL_ID&&opts.fail) throw Error('secret should never leak');
 return Response.json({ok:true,result:{message_id:123}});
 }});
 const send=(text,{id=index++,owner=42,chat=42,type='private',secret=env.TELEGRAM_WEBHOOK_SECRET,date=now/1000}={})=>worker.fetch(new Request('https://worker.test/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify({update_id:id,message:{text,date,from:{id:owner},chat:{id:chat,type}}})}),env);
 return {db,env,calls,worker,send,publicCalls:()=>calls.filter(c=>c.payload.chat_id===env.TELEGRAM_CHANNEL_ID&&c.url.endsWith('/sendMessage'))};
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
 assert.equal(f.calls.filter(c=>c.url.includes('freemodel.in')).length,8);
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
