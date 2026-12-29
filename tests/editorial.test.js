import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createWorker,scheduledTopic} from '../src/index.js';
import {dailySlots,slotKind} from '../src/schedule.js';
const sql=readFileSync(new URL('../migrations/0001.sql',import.meta.url),'utf8');
const allowed=['gpt-6.2-astra','gpt-6-luna','gpt-6.2-sol','gpt-6.1-terra','gpt-5.6-terra','claude-opus-5-5','claude-sonnet-5-5','claude-sonnet-5','claude-haiku-5.5'];
const catalog=allowed.map(id=>({id,type:'chat'}));
const signed=body=>body+'\n\n🌿 ئاوێنەی ژیان | @AweneyJiyan';
const now=dailySlots(Date.UTC(2026,11,25,14))[2];
const body='لە نێوان باران و خەوندا، دڵ هێواشتر دەبێت.\nهەر ڕۆژێک دەرفەتێکی نوێیە.';
function fixture(opts={}) {
 const at=opts.now??now;
 const db=new DatabaseSync(':memory:'); db.exec(sql); db.exec(readFileSync(new URL('../migrations/0002.sql',import.meta.url),'utf8')); db.exec(readFileSync(new URL('../migrations/0003.sql',import.meta.url),'utf8')); db.exec(readFileSync(new URL('../migrations/0004.sql',import.meta.url),'utf8')); db.exec(readFileSync(new URL('../migrations/0005.sql',import.meta.url),'utf8')); db.exec(readFileSync(new URL('../migrations/0006.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0007.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0008.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0009.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0010.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0011.sql',import.meta.url),'utf8'));db.prepare('INSERT INTO learning_target(id,handle) VALUES(1,?)').run('example_group');
 const DB={async batch(statements){db.exec('BEGIN');try{const result=[];for(const statement of statements)result.push(await statement.all());db.exec('COMMIT');return result;}catch(err){db.exec('ROLLBACK');throw err;}},prepare(query){let args=[]; return {bind(...a){args=a;return this;},async run(){return {meta:{changes:Number(db.prepare(query).run(...args).changes)}}},async first(){return db.prepare(query).get(...args)??null},async all(){return {results:db.prepare(query).all(...args)}}};}};
 const env={DB,TELEGRAM_BOT_TOKEN:'123456:fake_test_token_0000000000000000',TELEGRAM_OWNER_ID:'42',TELEGRAM_CHANNEL_ID:'-1001234567890',TELEGRAM_WEBHOOK_SECRET:'local_fake_secret_12345678901234567890',FREEMODEL_API_KEY:'fake',EDITORIAL_REVIEW_ENABLED:opts.review?'1':'0',PANEL_TOKEN_SHA256:'a'.repeat(64)};
 const calls=[]; let index=1;
 const worker=createWorker({now:()=>opts.clock?.()??at,fetcher:async(url,req)=>{
 const payload=req.body instanceof FormData?Object.fromEntries(req.body):req.body instanceof Uint8Array?{bytes:req.body.length}:req.body?JSON.parse(req.body):null; if(url.endsWith('/sendPhoto')&&typeof payload?.caption_entities==='string')payload.caption_entities=JSON.parse(payload.caption_entities); calls.push({url,payload});
 if(url.includes('/internal/brand'))return req.body.length===0?Response.json({ok:true}):opts.brandFail?new Response('',{status:503}):new Response(Uint8Array.of(255,216,0,255,217),{headers:{'Content-Type':'image/jpeg'}});
 if(url.startsWith('https://freemodel.in/images/test'))return new Response(Uint8Array.of(255,216,url.includes('edit')&&!opts.sameEdit?1:0,255,217));
 if(url.startsWith('https://books.vejin.net/ck/text/'))return opts.vejin?new Response('<meta name="description" content="دیوانی نالی - نالی"><div class="text-header"><h1 class="title">ناونیشان</h1><div class="title">زمان:</div><div class="data">کوردیی ناوەندی</div><div class="title">قاڵب:</div><div class="data">غەزەل</div></div><div class="text-container"><div id="textbody"><div class="H R">نموونەی نهێنی</div><div class="H L">نموونەی نهێنی</div><div class="H R">نموونەی نهێنی</div><div class="H L">نموونەی نهێنی</div></div></div><div class="text-footer"></div>',{headers:{'Content-Type':'text/html'}}):new Response('',{status:503});
 if(url.endsWith('/v1/images/models')) return Response.json({data:[{id:'sunburst-2.5',type:'image',price_usd_per_image:{'1k':opts.imagePrice??0.0018},sizes:['1024x1024','1024x1536'],edit:opts.noEdit!==true,endpoints:['/v1/images/generations','/v1/images/edits']}]});
 if(url.endsWith('/v1/images/generations')) {
   if(opts.imageFail||(opts.secondImageFail&&calls.filter(c=>c.url.endsWith('/images/generations')).length===2))return Response.json({error:{code:'IMG_NO_BALANCE'}},{status:402});
   return Response.json({model:'sunburst-2.5',data:[{url:'https://freemodel.in/images/test?sig='+calls.filter(c=>c.url.endsWith('/images/generations')).length}],usage:{images:1,requested:1,cost_usd:0.0018}});
 }
 if(url.endsWith('/v1/images/edits')){
   if(opts.secondImageFail)return Response.json({error:{code:'IMG_NO_BALANCE'}},{status:402});
   return Response.json({model:'sunburst-2.5',data:[{url:'https://freemodel.in/images/test?sig=edit'}],usage:{images:1,requested:1,cost_usd:0.0018}});
 }
 if(url.endsWith('/v1/models')) return Response.json({data:opts.catalog??catalog});
 if(url.endsWith('/v1/chat/completions')) {
   if(opts.modelResponse)return opts.modelResponse(payload, calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length);
   return Response.json({choices:[{message:{content:opts.body??body}}]});
 }
 if(url.endsWith('/getFile')) return Response.json({ok:true,result:{file_path:payload.file_id.startsWith('fake_photo')?'photos/test.jpg':'music/test.mp3',file_size:5}});
 if(url.includes('/file/bot'))return new Response(Uint8Array.of(73,68,51,0,0));
 if(url.endsWith('/getChatMember'))return Response.json({ok:true,result:{status:opts.groupAdmin===false?'member':'administrator',user:{id:payload.user_id}}});
 if(url.endsWith('/getChat')&&opts.badDestination)return Response.json({ok:true,result:{type:'group',id:123}});
 if(url.endsWith('/getChat')) return Response.json({ok:true,result:{id:-1001234567890,type:'channel'}});
 if(url.endsWith('/createChatInviteLink'))return Response.json({ok:true,result:{invite_link:opts.invalidInvite?'https://example.com/unsafe':'https://t.me/+PrivateInvite_Test123',is_primary:false,is_revoked:false,creates_join_request:false}});
 if(payload.chat_id===env.TELEGRAM_CHANNEL_ID&&opts.fail) throw Error('secret should never leak');
 if(url.endsWith('/sendPhoto'))return Response.json({ok:true,result:{message_id:123,photo:[{file_id:'branded_photo_test_123456'}]}});
 if(url.endsWith('/sendMediaGroup'))return Response.json({ok:true,result:opts.badAlbum?[{message_id:123,media_group_id:'album'}]:[{message_id:123,media_group_id:'album'},{message_id:124,media_group_id:'album'}]});
 return Response.json({ok:true,result:{message_id:123}});
 }});
 const send=(text,{id=index++,owner=42,chat=42,username=undefined,type='private',secret=env.TELEGRAM_WEBHOOK_SECRET,date=at/1000,extra={}}={})=>worker.fetch(new Request('https://worker.test/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify({update_id:id,message:{text,date,from:{id:owner,username},chat:{id:chat,type,username:type==='supergroup'?'example_group':undefined},...extra}})}),env);
 return {db,env,calls,worker,send,publicCalls:()=>calls.filter(c=>c.payload?.chat_id===env.TELEGRAM_CHANNEL_ID&&(c.url.endsWith('/sendMessage')||c.url.endsWith('/sendPhoto')||c.url.endsWith('/sendAudio')||c.url.endsWith('/sendMediaGroup')))};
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
 assert.equal(f.db.prepare('select state from posts').get().state,'sent'); assert.equal(f.publicCalls()[0].payload.parse_mode,undefined); assert.deepEqual(f.publicCalls()[0].payload.entities.slice(0,-1),[{type:'blockquote',offset:0,length:body.length},{type:'bold',offset:0,length:body.length}]);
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
test('manual generation has no daily cap and missing configuration fails closed',async()=>{
 const f=fixture(); await Promise.all(Array.from({length:12},(_,i)=>f.send('/draft',{id:i+100})));
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,12);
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

test('all active chat families in live catalogue participate, non-chat and maintenance do not',async()=>{
 const f=fixture({catalog:[{id:'deepseek-v4.1-flash-1017',type:'chat'},{id:'grok-4.7',type:'chat'},{id:'claude-haiku-5.5',type:'chat'},{id:'gpt-6-luna',type:'chat'},{id:'gemini-4-carbon',type:'chat'},{id:'qwen4-max',type:'chat'},{id:'sunburst-2.5',type:'image'},{id:'veo-3.1',type:'video'},{id:'text-embedding-3-small',type:'embedding'},{id:'glm-5.4',type:'chat',status:'maintenance'},{id:'../bad',type:'chat'}]});
 for(let i=1;i<=6;i++)await f.send('/draft',{id:i});
 const models=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).map(c=>c.payload.model);
 assert.equal(models.length,6);assert.deepEqual(new Set(models),new Set(['deepseek-v4.1-flash-1017','grok-4.7','claude-haiku-5.5','gpt-6-luna','gemini-4-carbon','qwen4-max']));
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
test('known maintenance is cooled down rather than repeatedly billed',async()=>{
 const f=fixture({modelResponse:()=>Response.json({error:{code:'model_under_maintenance'}},{status:503})});
 for(let i=1;i<=10;i++)await f.send('/draft',{id:i});assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,9);assert.equal(f.publicCalls().length,0);
});
test('no permitted catalog model means no inference call and no public post',async()=>{
 const f=fixture({catalog:[{id:'veo-3.1',type:'video'}]});await f.send('/draft');
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,0);assert.equal(f.publicCalls().length,0);
});
test('if the existing paid plan lapses, fallback also accepts documented free non-GPT models',async()=>{
 const f=fixture({catalog:[{id:'gpt-6.2-sol',type:'chat'},{id:'deepseek-v4.1-flash-1017',type:'chat'},{id:'qwen4-max',type:'chat'}],modelResponse:(p,n)=>n===1?Response.json({error:{code:'upgrade_required'}},{status:403}):Response.json({model:p.model,choices:[{message:{content:body}}]})});
 await f.send('/draft',{id:0});const models=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).map(c=>c.payload.model);
 assert.deepEqual(models,['gpt-6.2-sol','deepseek-v4.1-flash-1017']);
});
test('a provider response reporting a different model cannot create a draft',async()=>{
 const f=fixture({modelResponse:()=>Response.json({model:'grok-4.7',choices:[{message:{content:body}}]})});
 await f.send('/draft');assert.equal(f.db.prepare('select count(*) n from posts').get().n,0);assert.equal(f.publicCalls().length,0);
});

test('private draft preview bolds exactly the Kurdish body',async()=>{
 const f=fixture();await f.send('/draft nature');const p=f.calls.find(c=>c.url.endsWith('/sendMessage')&&c.payload?.text?.startsWith('📝')).payload;
 const [quote,bold]=p.entities??[];assert.equal(quote?.type,'blockquote');assert.equal(p.text.slice(quote.offset,quote.offset+quote.length),body);assert.equal(bold?.type,'bold');assert.equal(p.text.slice(bold.offset,bold.offset+bold.length),body);
});
test('UTF-16 entity length includes surrogate pairs correctly',async()=>{
 const sample=body+' 🌿';const f=fixture({body:sample});await f.send('/draft');await f.send('/approve 1');assert.deepEqual(f.publicCalls()[0].payload.entities.slice(0,-1),[{type:'blockquote',offset:0,length:sample.length},{type:'bold',offset:0,length:sample.length}]);
});

test('owner can register a public source without fetching its history',async()=>{
 const f=fixture();await f.send('https://t.me/friendchannel');await f.send('@friendchannel');assert.equal(f.db.prepare('select count(*) n from sources').get().n,1);assert.equal(f.calls.filter(c=>c.url.includes('freemodel.in')).length,0);
 await f.send('https://evil.example/friendchannel');assert.equal(f.db.prepare('select count(*) n from sources').get().n,1);
});
test('forwarded public example stored once and only numeric style summary reaches FreeModel',async()=>{
 const f=fixture();const supplied='ئەمە نموونەیەکی تایبەتی کوردییە؛ وشەی تایبەت.';
 const extra={forward_origin:{type:'channel',chat:{type:'channel',username:'friendchannel'},message_id:17}};
 await f.send(supplied,{extra});await f.send(supplied,{extra});
 assert.equal(f.db.prepare('select count(*) n from source_examples').get().n,1);
 await f.send('/draft');let prompt=f.calls.find(c=>c.url.endsWith('/chat/completions')).payload.messages[1].content;
 assert.ok(prompt.includes('Reference style statistics'));assert.ok(!prompt.includes(supplied));assert.ok(!prompt.includes('friendchannel'));
});
test('authorized reuse of photo is a separate draft; public caption is bold, no forwarding attribution',async()=>{
 const f=fixture();const extra={forward_origin:{type:'channel',chat:{type:'channel',username:'friendchannel'},message_id:18},photo:[{file_id:'fake_photo_1234567890'}],caption:body};
 await f.send('',{extra});assert.equal(f.db.prepare('select count(*) n from source_examples').get().n,1);
 await f.send('/reuse 1');assert.equal(f.publicCalls().length,0);
 await f.send('/approve 1');const calls=f.publicCalls();assert.equal(calls.length,1);assert.ok(calls[0].url.endsWith('/sendPhoto'));assert.equal(calls[0].payload.caption,signed(body));assert.deepEqual(calls[0].payload.caption_entities.slice(0,-1),[{type:'blockquote',offset:0,length:body.length},{type:'bold',offset:0,length:body.length}]);assert.ok(calls[0].payload.photo instanceof Blob);
});
test('unauthorized source submissions and restricted nonpublic forwards are not stored',async()=>{
 const f=fixture();await f.send('@friendchannel',{owner:99});
 await f.send(body,{extra:{forward_origin:{type:'channel',chat:{type:'channel'},message_id:2}}});
 assert.equal(f.db.prepare('select count(*) n from sources').get().n,0);
});
test('auto-enabled scheduled new post is sent exactly once without owner approval',async()=>{
 const f=fixture();f.db.prepare('UPDATE settings SET auto_publish=1').run();
 await Promise.all([f.worker.scheduled({scheduledTime:now},f.env),f.worker.scheduled({scheduledTime:now},f.env)]);
 assert.equal(f.publicCalls().length,1);assert.equal(f.db.prepare('select state from posts').get().state,'sent');
});
test('manual drafts remain approval-first even if autopublish is on',async()=>{
 const f=fixture();f.db.prepare('UPDATE settings SET auto_publish=1').run();
 await f.send('/draft');assert.equal(f.publicCalls().length,0);assert.equal(f.db.prepare('select state from posts').get().state,'draft');
});
test('automatic daily model-call cap does not block explicit manual drafts',async()=>{
 const f=fixture({modelResponse:()=>Response.json({error:{code:'model_under_maintenance'}},{status:503})});f.db.prepare('UPDATE settings SET auto_publish=1').run();
 for(let i=0;i<48;i++)f.db.prepare('INSERT INTO generation(slot,day,created) VALUES(?,?,?)').run('fallback:cron:old'+i,new Date(now).toISOString().slice(0,10),now);
 await f.worker.scheduled({scheduledTime:now},f.env);assert.equal(f.calls.filter(c=>c.url.endsWith('/chat/completions')).length,0);
 await f.send('/draft',{id:500});assert.equal(f.calls.filter(c=>c.url.endsWith('/chat/completions')).length,2);
});
test('paused auto mode generates and publishes nothing; existing authorized reuse remains draft',async()=>{
 const f=fixture();f.db.prepare('UPDATE settings SET auto_publish=1').run();
 const extra={forward_origin:{type:'channel',chat:{type:'channel',username:'friendchannel'},message_id:19}};
 await f.send(body,{extra});await f.send('/reuse 1');await f.send('/pause');
 await f.worker.scheduled({scheduledTime:now},f.env);assert.equal(f.publicCalls().length,0);
 assert.equal(f.db.prepare("SELECT state FROM posts WHERE category='reuse'").get().state,'draft');
});

test('long verses use native quote and alternate bold lines without changing words or UTF-16 offsets',async()=>{
 const lines=['بەهار دێت 🌿','دڵ ئارام دەگرێت','هیوا لە ناخماندا','پشکنینی ئەم دەقەی کوردی','🌸'];
 const sample=lines.join('\n');const f=fixture({body:sample});
 await f.send('/draft'); await f.send('/approve 1');
 const {text,entities}=f.publicCalls()[0].payload;
 assert.equal(text,signed(sample));
 assert.deepEqual(entities.slice(0,-1),[{type:'blockquote',offset:0,length:lines.slice(0,4).join('\n').length},
 {type:'bold',offset:lines[0].length+1,length:lines[1].length},
 {type:'bold',offset:lines.slice(0,3).join('\n').length+1,length:lines[3].length}]);
});

test('owner starts with complete Sorani keyboard and can create and publish by pressing buttons',async()=>{
 const f=fixture(); await f.send('/start');
 const menu=f.calls.at(-1).payload;
 assert.ok(menu.reply_markup.keyboard.flat().some(b=>b.text==='✍️ پۆستەکان'));
 await f.send('✍️ پۆستەکان');assert.ok(f.calls.at(-1).payload.reply_markup.keyboard.flat().some(b=>b.text==='✍️ پۆستی نوێ'));
 assert.ok(!menu.text.includes('/draft'));
 await f.send('✍️ پۆستی نوێ');
 const draft=f.calls.at(-1).payload;
 assert.ok(draft.reply_markup.keyboard.flat().some(b=>b.text==='✅ بڵاوکردنەوە #1'));
 assert.ok(!draft.text.includes('/approve'));
 assert.equal(f.publicCalls().length,0);
 await f.send('✅ بڵاوکردنەوە #1');
 assert.equal(f.publicCalls().length,1);
 assert.equal(f.db.prepare('SELECT state FROM posts').get().state,'sent');
});
test('Sorani keyboard offers source examples, auto control, and status',async()=>{
 const f=fixture(); await f.send('⏯ بڵاوکردنەوەی خۆکار');
 const controls=f.calls.at(-1).payload.reply_markup.keyboard.flat().map(b=>b.text);
 assert.ok(controls.includes('🟢 چالاککردن'));assert.ok(controls.includes('⚪ ناچالاککردن'));
 await f.send('🟢 چالاککردن');assert.equal(f.db.prepare('SELECT auto_publish FROM settings').get().auto_publish,1);
 await f.send('📊 دۆخ');assert.ok(f.calls.at(-1).payload.text.includes('خۆکار'));assert.ok(!f.calls.at(-1).payload.text.includes('Auto:'));
 await f.send('📚 سەرچاوەکان');assert.ok(f.calls.at(-1).payload.reply_markup.keyboard.flat().some(b=>b.text==='➕ زیادکردنی سەرچاوە'));
});

test('direct user-supplied music stays private until approval, then uploads original bytes with channel thumbnail and retains artist',async()=>{
 const f=fixture();const audio={file_id:'AudioTest_12345678',file_unique_id:'unique_audio_test',file_size:5,mime_type:'audio/mpeg',title:'Original title',performer:'Real artist',duration:20};
 await f.send('',{extra:{audio}});
 assert.equal(f.publicCalls().length,0);
 const draft=f.calls.at(-1).payload;assert.ok(draft.reply_markup.keyboard.flat().some(b=>b.text==='✅ بڵاوکردنەوە #1'));
 await f.send('✅ بڵاوکردنەوە #1');const [call]=f.publicCalls();
 assert.ok(call.url.endsWith('/sendAudio'));assert.equal(call.payload.performer,'Real artist');assert.ok(call.payload.title.includes('Original title'));assert.ok(call.payload.title.includes('ئاوێنەی ژیان'));
 assert.deepEqual(new Uint8Array(await call.payload.audio.arrayBuffer()),Uint8Array.of(73,68,51,0,0));
 assert.equal(call.payload.thumbnail.type,'image/jpeg');assert.ok(call.payload.thumbnail.size<200000);
 assert.equal(f.db.prepare('SELECT state FROM posts').get().state,'sent');
});
test('large audio preview discloses existing cover and preserves music using file ID, unauthorized music does not enter queue',async()=>{
 const f=fixture();const audio={file_id:'AudioTest_12345678',file_unique_id:'unique_audio_test',file_size:12000000,mime_type:'audio/mpeg',title:'Original title',performer:'Real artist'};
 await f.send('',{owner:99,extra:{audio}});assert.equal(f.publicCalls().length,0);
 await f.send('',{extra:{audio}});assert.ok(f.calls.at(-1).payload.text.includes('بێ گۆڕینی'));
 await f.send('✅ بڵاوکردنەوە #1');const [call]=f.publicCalls();assert.equal(call.payload.audio,audio.file_id);assert.equal(call.payload.performer,'Real artist');
 assert.equal(f.calls.filter(c=>c.url.endsWith('/getFile')).length,0);
});
test('scheduled auto mode never sends user-provided music and duplicate updates do not enqueue it twice',async()=>{
 const f=fixture();f.db.prepare('UPDATE settings SET auto_publish=1').run();
 const audio={file_id:'AudioTest_12345678',file_unique_id:'unique_audio_test',file_size:5,mime_type:'audio/mpeg',title:'Original title'};
 await f.send('',{extra:{audio},id:12});await f.send('',{extra:{audio},id:13});
 assert.equal(f.db.prepare("SELECT count(*) n FROM posts WHERE category='audio'").get().n,1);
 await f.worker.scheduled({scheduledTime:now},f.env);
 assert.ok(f.publicCalls().every(c=>!c.url.endsWith('/sendAudio')));
 assert.equal(f.db.prepare("SELECT state FROM posts WHERE category='audio'").get().state,'draft');
});

const photoTime=dailySlots(Date.UTC(2026,11,26,16)).filter(t=>slotKind(t)==='photo')[1];
const textTime=dailySlots(photoTime).find(t=>slotKind(t)==='text');
const musicTime=dailySlots(photoTime).find(t=>slotKind(t)==='music');
test('single natural image publishes with original signed caption and no album',async()=>{
 const f=fixture({now:photoTime});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 await Promise.all([f.worker.scheduled({scheduledTime:photoTime},f.env),f.worker.scheduled({scheduledTime:photoTime},f.env)]);
 const images=f.calls.filter(c=>c.url.endsWith('/images/generations'));assert.equal(images.length,1);assert.ok(images[0].payload.prompt.includes('Photorealistic candid'));
 const post=f.publicCalls()[0];assert.equal(f.publicCalls().length,1);assert.ok(post.url.endsWith('/sendPhoto'));assert.equal(post.payload.caption,signed(body));
});
test('Cloudflare internal branding service receives the same signed bounded requests without reaching the VPS',async()=>{
 const f=fixture({now:photoTime});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 const seen=[];f.env.BRAND_SERVICE={async fetch(req){
  assert.equal(new URL(req.url).pathname,'/internal/brand');assert.equal(req.method,'POST');
  const bytes=new Uint8Array(await req.arrayBuffer()),stamp=req.headers.get('X-Brand-Time'),digest=req.headers.get('X-Brand-Digest');
  assert.equal(stamp,String(photoTime));
  assert.equal(digest,Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex'));
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(f.env.PANEL_TOKEN_SHA256),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  assert.ok(await crypto.subtle.verify('HMAC',k,Buffer.from(req.headers.get('X-Brand-Signature'),'hex'),new TextEncoder().encode('sendpost-brand-v1:'+stamp+':'+digest)));
  seen.push(bytes.length);
  return bytes.length?new Response(Uint8Array.of(255,216,9,255,217),{headers:{'Content-Type':'image/jpeg'}}):Response.json({ok:true});
 }};
 await f.worker.scheduled({scheduledTime:photoTime},f.env);
 assert.deepEqual(seen,[0,5]);assert.equal(f.calls.filter(c=>c.url.includes('/internal/brand')).length,0);
 assert.ok(f.publicCalls()[0].url.endsWith('/sendPhoto'));
 const bad=fixture({now:photoTime});bad.env.BRAND_SERVICE={fetch:async()=>new Response('',{status:503})};bad.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 await bad.worker.scheduled({scheduledTime:photoTime},bad.env);
 assert.equal(bad.calls.filter(c=>c.url.includes('/internal/brand')||c.url.endsWith('/images/generations')).length,0);
 assert.ok(bad.publicCalls()[0].url.endsWith('/sendMessage'));
});
test('text slots, disabled images and price increases do not spend image credit',async()=>{
 for(const mode of ['off','other','price']){
  const when=mode==='other'?textTime:photoTime,f=fixture({now:when,imagePrice:mode==='price'?0.002:0.0018});
  f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=?').run(mode==='off'?0:1);await f.worker.scheduled({scheduledTime:when},f.env);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/images/generations')).length,0);assert.ok(f.publicCalls()[0].url.endsWith('/sendMessage'));
 }
});
test('four prior image attempts cap image spend and text still publishes',async()=>{
 const f=fixture({now:photoTime});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 for(let i=0;i<4;i++)f.db.prepare("INSERT INTO image_generation(slot,local_day,post_id,state,created) VALUES(?,?,?,'sent',?)").run('old-'+i,'2026-12-26',100+i,photoTime-10000);
 await f.worker.scheduled({scheduledTime:photoTime},f.env);assert.equal(f.calls.filter(c=>c.url.endsWith('/images/generations')).length,0);assert.ok(f.publicCalls()[0].url.endsWith('/sendMessage'));
});
test('only approved user-provided music is automatically posted once in a music slot',async()=>{
 const f=fixture({now:musicTime}),audio={file_id:'AudioTest_12345678',file_unique_id:'unique_audio_test',file_size:5,mime_type:'audio/mpeg',title:'Original title',performer:'Real artist'};
 f.db.prepare('UPDATE settings SET auto_publish=1').run();await f.send('',{extra:{audio}});
 await f.worker.scheduled({scheduledTime:musicTime},f.env);assert.equal(f.publicCalls().length,0);
 await f.send('🎵 نۆرەی خۆکار #1');assert.equal(f.db.prepare('SELECT audio_scheduled FROM posts').get().audio_scheduled,1);
 await Promise.all([f.worker.scheduled({scheduledTime:musicTime},f.env),f.worker.scheduled({scheduledTime:musicTime},f.env)]);
 assert.equal(f.publicCalls().length,1);assert.ok(f.publicCalls()[0].url.endsWith('/sendAudio'));assert.ok(f.publicCalls()[0].payload.caption.includes('@AweneyJiyan'));assert.equal(f.calls.filter(c=>c.url.endsWith('/chat/completions')).length,0);
});
test('registered public source opens immediately using official Telegram web preview and native link',async()=>{
 const f=fixture();await f.send('https://t.me/friendchannel');
 const p=f.calls.at(-1).payload;
 assert.deepEqual(p.reply_markup.inline_keyboard[0].map(b=>b.url),['https://t.me/s/friendchannel','https://t.me/friendchannel']);
 assert.equal(f.calls.filter(c=>c.url.includes('freemodel.in')).length,0);
 await f.send('📚 سەرچاوەکان');
 assert.ok(f.calls.at(-1).payload.reply_markup.keyboard.flat().some(b=>b.text==='🌐 بینینی کەناڵەکان'));
 await f.send('🌐 بینینی کەناڵەکان');
 assert.equal(f.calls.at(-1).payload.reply_markup.inline_keyboard[0][0].url,'https://t.me/s/friendchannel');
 assert.equal(f.publicCalls().length,0);
});

test('designated second manager must send a private message and owner approves stable Telegram ID before access',async()=>{
 const f=fixture();
 // Table created by migration in the green implementation.
 if(f.db.prepare("SELECT name FROM sqlite_master WHERE name='editor_access'").get())f.db.prepare("INSERT INTO editor_access(id,handle) VALUES(1,'testeditor')").run();
 await f.send('سەرەکی',{owner:77,chat:77,username:'TESTEDITOR'});
 assert.equal(f.publicCalls().length,0);
 assert.ok(f.calls.some(c=>c.payload?.chat_id==='42'&&c.payload.reply_markup?.keyboard?.flat().some(b=>b.text==='✅ بەڕێوەبەر #77')));
 await f.send('✍️ پۆستی نوێ',{owner:77,chat:77,username:'testeditor'});
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM posts').get().n,0);
 await f.send('✅ بەڕێوەبەر #77');
 await f.send('✍️ پۆستی نوێ',{owner:77,chat:77,username:'changedusername'});
 const draft=f.calls.at(-1).payload;assert.equal(draft.chat_id,'77');assert.ok(draft.text.startsWith('📝'));
 await f.send('✅ بڵاوکردنەوە #1',{owner:77,chat:77,username:'changedusername'});
 assert.equal(f.publicCalls().length,1);
 await f.send('🟢 وێنە چالاک',{owner:77,chat:77,username:'changedusername'});
 assert.equal(f.db.prepare('SELECT auto_image FROM settings').get().auto_image,0);
 await f.send('❌ لابردنی بەڕێوەبەر');
 const before=f.calls.length;await f.send('/status',{owner:77,chat:77,username:'changedusername'});assert.equal(f.calls.length,before);
});
test('non-Sorani copied text refused at publish even if previously saved',async()=>{
 const f=fixture();const extra={forward_origin:{type:'channel',chat:{type:'channel',username:'friendchannel'},message_id:99}};
 await f.send('This is an English caption.',{extra}); await f.send('/reuse 1');await f.send('/approve 1');
 assert.equal(f.publicCalls().length,0);
});
test('ornamental Tatweel in legitimate Sorani caption is accepted, with photo in private preview and published intact',async()=>{
 const f=fixture();const text='بـەهــار دێــت، هێـوا دەژیـت.\n\nسروشت جوانە.';
 const extra={forward_origin:{type:'channel',chat:{type:'channel',username:'friendchannel'},message_id:113},photo:[{file_id:'fake_photo_1234567890'}],caption:text};
 await f.send('',{extra});await f.send('/reuse 1');
 const privatePreview=f.calls.at(-1);assert.ok(privatePreview.url.endsWith('/sendPhoto'));assert.equal(privatePreview.payload.photo,'fake_photo_1234567890');assert.ok(privatePreview.payload.caption.includes(text));assert.equal(f.publicCalls().length,0);
 await f.send('📋 ڕەشنووسەکان');assert.ok(f.calls.at(-1).payload.reply_markup.keyboard.flat().some(b=>b.text==='👁 پیشاندانی #1'));
 await f.send('👁 پیشاندانی #1');assert.ok(f.calls.at(-1).url.endsWith('/sendPhoto'));
 await f.send('/approve 1');assert.equal(f.publicCalls().length,1);assert.ok(f.publicCalls()[0].url.endsWith('/sendPhoto'));assert.equal(f.publicCalls()[0].payload.caption,signed(text));
});
test('direct owner photo and Kurdish caption become private approval-first draft without forwarding requirement',async()=>{
 const f=fixture();const caption='هیوای نوێ لە گەڵ بەهار دێت.';
 await f.send('',{extra:{photo:[{file_id:'fake_photo_1234567890'}],caption}});
 assert.equal(f.publicCalls().length,0);assert.ok(f.calls.at(-1).url.endsWith('/sendPhoto'));
 await f.send('✅ بڵاوکردنەوە #1');assert.equal(f.publicCalls().length,1);assert.equal(f.publicCalls()[0].payload.caption,signed(caption));
});
test('forwarded audio rebrands source-only performer and keeps original Sorani caption/title',async()=>{
 const f=fixture(),caption='ئەمە دەقێکی کوردییە، لە دڵەوە.';
 const audio={file_id:'AudioTest_12345678',file_unique_id:'unique_audio_test',file_size:5,mime_type:'audio/mpeg',title:'Real singer | گۆرانی',performer:'𝗝𝗶𝘆𝗮𝗻î 𝘀𝗲𝘄𝘇'};
 const extra={audio,caption,forward_origin:{type:'channel',chat:{type:'channel',username:'jiyanisewz',title:'Jiyanî sewz🌱'},message_id:22}};
 await f.send('',{extra});await f.send('/approve 1');const [call]=f.publicCalls();
 assert.equal(call.payload.performer,'ئاوێنەی ژیان');assert.equal(call.payload.title,audio.title);assert.equal(call.payload.caption,signed(caption));
 assert.deepEqual(new Uint8Array(await call.payload.audio.arrayBuffer()),Uint8Array.of(73,68,51,0,0));
});
test('resending an already published forwarded music offers a single edit and preserves its message ID',async()=>{
 const f=fixture(),audio={file_id:'AudioTest_12345678',file_unique_id:'unique_audio_test',file_size:5,mime_type:'audio/mpeg',title:'Real singer | گۆرانی',performer:'Jiyani sewz'};
 await f.send('',{extra:{audio}});await f.send('/approve 1');
 const caption='دەقی کوردیی ڕەسەن.',extra={audio,caption,forward_origin:{type:'channel',chat:{type:'channel',title:'Jiyani sewz🌱'},message_id:22}};
 await f.send('',{extra});
 assert.ok(f.calls.at(-1).payload.reply_markup.keyboard.flat().some(b=>b.text==='🎵 نوێکردنەوە #1'));
 await f.send('🎵 نوێکردنەوە #1');
 const edits=f.calls.filter(c=>c.url.endsWith('/editMessageMedia'));assert.equal(edits.length,1);
 const media=JSON.parse(edits[0].payload.media);assert.equal(media.performer,'ئاوێنەی ژیان');assert.equal(media.caption,signed(caption));assert.equal(media.title,audio.title);assert.equal(edits[0].payload.message_id,'123');
 assert.equal(f.publicCalls().length,1);
});
test('panel bearer hash protects aggregate status and controls without bot-token disclosure',async()=>{
 const f=fixture(),token='test_panel_token_123456789012345678901234567890';
 f.env.PANEL_TOKEN_SHA256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))].map(x=>x.toString(16).padStart(2,'0')).join('');
 const url='https://worker.test/panel-api/status';
 assert.equal((await f.worker.fetch(new Request(url),f.env)).status,403);
 const req=(path,body)=>new Request('https://worker.test/panel-api/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const res=await f.worker.fetch(req('status'),f.env);assert.equal(res.status,200);const j=await res.json();assert.equal(j.ok,true);assert.equal(j.counts.sent,0);assert.equal(j.images.today_sent,0);assert.ok(!JSON.stringify(j).includes(f.env.TELEGRAM_BOT_TOKEN));
 const action=await f.worker.fetch(req('action',{action:'image_on'}),f.env);assert.equal(action.status,200);assert.equal(f.db.prepare('SELECT auto_image FROM settings').get().auto_image,1);
 assert.equal((await f.worker.fetch(req('action',{action:'delete_all'}),f.env)).status,400);
});

test('channel signature is clickable, outside the original quote, and never stored in draft text',async()=>{
 const f=fixture();await f.send('/draft');await f.send('/approve 1');
 const p=f.publicCalls()[0].payload;
 const footer='\n\n🌿 ئاوێنەی ژیان | @AweneyJiyan';
 assert.equal(p.text,body+footer);
 assert.equal(p.entities[0].length,body.length);
 const link=p.entities.at(-1);
 assert.equal(link.type,'text_link');
 assert.equal(link.url,'https://t.me/AweneyJiyan');
 assert.equal(p.text.slice(link.offset,link.offset+link.length),'@AweneyJiyan');
 assert.equal(f.db.prepare('SELECT body FROM posts').get().body,body);
});
test('ten previous scheduled reservations prevent any more auto-generation today, including pre-upgrade reservations',async()=>{
 const f=fixture();f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 for(let i=0;i<10;i++){
  const slot='cron:'+new Date(Date.UTC(2026,11,25,6,i*5)).toISOString().slice(0,16);
  f.db.prepare('INSERT INTO generation(slot,day,created) VALUES(?,?,?)').run(slot,'2026-12-25',now-1000);
 }
 await f.worker.scheduled({scheduledTime:now},f.env);
 assert.equal(f.calls.length,0);assert.equal(f.publicCalls().length,0);
});

test('new topics are visible in Sorani and selecting love produces a love draft',async()=>{
 const f=fixture();await f.send('🎨 بابەتەکان');
 const buttons=f.calls.at(-1).payload.reply_markup.keyboard.flat().map(x=>x.text);
 assert.ok(buttons.includes('❤️ خۆشەویستی'));assert.ok(buttons.includes('🫂 دۆستایەتی'));assert.equal(buttons.length,13);
 await f.send('❤️ خۆشەویستی');
 assert.equal(f.db.prepare('SELECT category FROM posts').get().category,'love');
 assert.ok(f.calls.find(c=>c.url.endsWith('/chat/completions')).payload.messages[1].content.includes('خۆشەویستی'));
});
test('scheduled topic rotation covers every category in twelve consecutive slots',async()=>{
 const {scheduledTopic}=await import('../src/index.js');
 const slots=Array.from({length:3},(_,i)=>dailySlots(now+(i+1)*86400000)).flat().filter(t=>slotKind(t)!=='music');
 assert.equal(new Set(slots.slice(0,12).map(scheduledTopic)).size,12);
});

test('Vejin source reader displays links and private metadata without reposting text',async()=>{
 const f=fixture({vejin:true});
 await f.send('📚 ڤەژینبوکس');
 assert.ok(f.calls.at(-1).payload.reply_markup.inline_keyboard.flat().some(b=>b.url==='https://books.vejin.net/'));
 await f.send('https://books.vejin.net/ck/text/690');
 assert.ok(f.calls.at(-1).payload.text.includes('نالی'));
 assert.ok(f.calls.at(-1).payload.text.includes('غەزەل'));
 assert.ok(!f.calls.at(-1).payload.text.includes('نموونەی نهێنی'));
 assert.equal(f.publicCalls().length,0);
});
test('poetry generation uses numerical Vejin reading hints, never its original words',async()=>{
 const f=fixture({vejin:true});await f.send('/draft poetry');
 const calls=f.calls.filter(c=>c.url.endsWith('/chat/completions'));assert.equal(calls.length,1);
 const prompt=calls[0].payload.messages[1].content;
 assert.ok(prompt.includes('Classical structure'));
 assert.ok(!prompt.includes('نموونەی نهێنی'));assert.ok(!prompt.includes('نالی'));
});


test('group learning requires owner admin and explicit contributor consent; group content never sent to AI',async()=>{
 const f=fixture();
 const group=-1002222222222;
 let nextMessage=100;
 const send=(text,owner=42,extra={})=>f.send(text,{owner,chat:group,type:'supergroup',extra:{message_id:nextMessage++,...extra}});
 await send('/sample_group@AweneyJiyanBot',99); 
 assert.equal(f.db.prepare('SELECT count(*) n FROM learning_group').get().n,0);
 await send('/sample_group@AweneyJiyanBot');
 assert.equal(f.db.prepare('SELECT count(*) n FROM learning_group').get().n,1);
 const sample='ئەمە نموونەی نهێنیی تایبەتە.\nدڵم بەهێمنی دەژی 🌿';
 await send(sample,77);
 await send('✅ ڕەزامەندم بە نموونەگیری',77);
 assert.equal(f.db.prepare('SELECT count(*) n FROM learning_sample').get().n,0);
 await send('/sample_consent@AweneyJiyanBot',77);
 await send('✅ ڕەزامەندم بە نموونەگیری',77);
 const before=f.calls.length;
 await send(sample,77,{message_id:999});
 await send(sample,77,{message_id:999});
 await send(sample,77,{forward_origin:{type:'channel'},message_id:1000});
 await send(sample,77,{sender_chat:{id:group},message_id:1001});
 await send(sample,77,{reply_to_message:{message_id:12},message_id:1002});
 await send(sample,78,{message_id:1003});
 assert.equal(f.calls.length,before);
 const entries=f.db.prepare('SELECT * FROM learning_sample').all();
 assert.equal(entries.length,1);
 assert.equal(entries[0].lines,2);
 assert.equal(entries[0].photo,0);
 assert.ok(!JSON.stringify(entries).includes('نهێنی'));
 await f.send('/draft');
 const prompt=f.calls.find(c=>c.url.endsWith('/chat/completions')).payload.messages[1].content;
 assert.ok(prompt.includes('Consenting group structure'));
 assert.ok(!prompt.includes(sample));
 assert.ok(!prompt.includes(String(group)));
 await send('/sample_revoke@AweneyJiyanBot',77);
 assert.equal(f.db.prepare('SELECT count(*) n FROM learning_sample').get().n,0);
 await send(sample,77,{message_id:9999});
 assert.equal(f.db.prepare('SELECT count(*) n FROM learning_sample').get().n,0);
});

test('learning is confined to configured group, verified owner administrator and current consent',async()=>{
 const group=-1002222222222;
 const unauthorized=fixture({groupAdmin:false});
 await unauthorized.send('/sample_group@AweneyJiyanBot',{chat:group,type:'supergroup',extra:{message_id:1}});
 assert.equal(unauthorized.db.prepare('SELECT count(*) n FROM learning_group').get().n,0);
 const f=fixture();
 const send=(text,id,owner=42,extra={},chat=group)=>f.send(text,{id,owner,chat,type:'supergroup',extra:{message_id:id,...extra}});
 await send('/sample_group@AweneyJiyanBot',100,42,{chat:{id:group,type:'supergroup',username:'other_group'}});
 assert.equal(f.db.prepare('SELECT count(*) n FROM learning_group').get().n,0);
 await send('/sample_group@AweneyJiyanBot',101);
 await send('/sample_consent@AweneyJiyanBot',102,77);
 await send('✅ ڕەزامەندم بە نموونەگیری',103,77);
 await send(body,104,77,{message_id:99}); // pre-consent replay
 await send(body,105,77,{},-1002222222223);
 await send('',106,77,{photo:[{file_id:'should_not_be_saved'}],caption:body});
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM learning_sample').get().n,1);
 assert.equal(f.db.prepare('SELECT photo FROM learning_sample').get().photo,1);
 assert.ok(!JSON.stringify(f.db.prepare('SELECT * FROM learning_sample').all()).includes('should_not_be_saved'));
 await f.send('/sample_revoke',{id:107,owner:77,chat:77});
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM learning_sample').get().n,0);
 // Redelivered old consent messages cannot re-enable consent.
 await send('/sample_consent@AweneyJiyanBot',102,77);
 await send('✅ ڕەزامەندم بە نموونەگیری',103,77);
 await send(body,108,77);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM learning_sample').get().n,0);
 await send('/sample_disable@AweneyJiyanBot',109);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM learning_group').get().n,0);
});

test('performance analytics accepts authenticated known post metrics only and compares equal-age snapshots',async()=>{
 const f=fixture();
 const token='analytics-test-token_abcdefghijklmnopqrstuvwxyz';f.env.PANEL_TOKEN_SHA256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),n=>n.toString(16).padStart(2,'0')).join('');
 const api=(path,body,auth=token)=>f.worker.fetch(new Request('https://worker.test/panel-api/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env);
 const published=now-25*3600000;
 f.db.prepare("INSERT INTO posts(body,fingerprint,category,state,created,updated,message_id) VALUES(?,?,?,?,?,?,?)").run(body,'one','nature','sent',published,published,99);
 f.db.prepare("INSERT INTO posts(body,fingerprint,category,state,created,updated,message_id) VALUES(?,?,?,?,?,?,?)").run(body,'two','love','sent',now-3600000,now-3600000,100);
 assert.equal((await api('analytics/targets',null,'wrong')).status,403);
 const targets=await (await api('analytics/targets')).json();
 assert.equal(targets.channel_id,f.env.TELEGRAM_CHANNEL_ID);
 assert.deepEqual(targets.targets.map(x=>x.message_id).sort((a,b)=>a-b),[99,100]);
 assert.ok(!JSON.stringify(targets).includes(body));
 const rows=[{message_id:99,posted_at:published,views:120,reactions:10,forwards:2},{message_id:100,posted_at:now-3600000,views:300,reactions:15,forwards:3},{message_id:101,posted_at:published,views:999,reactions:999,forwards:999}];
 assert.equal((await api('analytics/ingest',{rows})).status,200);
 const summary=(await (await api('status')).json()).analytics;
 assert.equal(summary.comparable,1);
 assert.equal(summary.topics[0].key,'nature');
 assert.equal(summary.topics[0].views,120);
 assert.equal(summary.latest.length,2);
 assert.equal(summary.latest[0].views,300);
 await api('analytics/ingest',{rows:[{...rows[0],views:999}]});
 assert.equal((await (await api('status')).json()).analytics.topics[0].views,120);
 assert.equal((await api('analytics/ingest',{rows:[{...rows[0],views:-1}]})).status,400);
});

test('one eligible scheduled topic adapts only with comparable performance, without extra publications',async()=>{
 const slot=dailySlots(Date.UTC(2026,11,26,14)).filter(x=>slotKind(x)!=='music')[4], kind=slotKind(slot)==='photo'?'photo':'text';
 const baseline=scheduledTopic(slot), best=baseline==='nature'?'love':'nature', other=best==='love'?'nature':'love';
 const f=fixture({now:slot});
 const posted=slot-25*3600000;
 for(let i=0;i<15;i++){
  const category=i<8?best:other;
  const result=f.db.prepare("INSERT INTO posts(body,fingerprint,category,state,created,updated,message_id) VALUES(?,?,?,?,?,?,?)").run(body,'history'+i,category,'sent',posted,posted,1000+i);
  f.db.prepare("INSERT INTO post_metrics VALUES(?,?,?,?,?,?,?,?)").run(Number(result.lastInsertRowid),'24h',posted,slot-3600000,i<8?200:50,2,0,kind);
 }
 await f.worker.scheduled({scheduledTime:slot},f.env);
 assert.equal(f.db.prepare("SELECT category FROM posts WHERE state='draft'").get().category,best);
 const prompt=f.calls.find(c=>c.url.endsWith('/chat/completions')).payload.messages[1].content;
 assert.ok(prompt.includes('Own-channel analytics: 8 comparable'));
 assert.equal(f.publicCalls().length,0);
 assert.equal(f.calls.filter(c=>c.url.endsWith('/chat/completions')).length,1);
});

test('owner creates a manual photo draft and only approval publishes the branded preview file',async()=>{
 const f=fixture({now:photoTime});
 await f.send('🖼 پۆستی وێنەدار');
 assert.ok(f.calls.at(-1).payload.reply_markup.keyboard.flat().some(x=>x.text.includes('🖼 🌿')));
 await f.send('🖼 🌿 سروشت');
 assert.equal(f.calls.filter(c=>c.url.endsWith('/images/generations')).length,1);
 assert.equal(f.publicCalls().length,0);
 const p=f.db.prepare("SELECT id,state,photo_file_id,manual_image,photo_branded FROM posts").get();
 assert.equal(p.manual_image,1);assert.equal(p.photo_branded,1);assert.equal(p.state,'draft');
 assert.equal(p.photo_file_id,'branded_photo_test_123456');
 await f.send('/approve '+p.id);
 assert.equal(f.publicCalls().length,1);
 assert.equal(f.publicCalls()[0].payload.photo,p.photo_file_id);
 assert.equal(f.db.prepare('SELECT state FROM image_generation WHERE post_id=?').get(p.id).state,'sent');
});
test('manual photo is independent of automatic quota and failed image never leaks a plain text post',async()=>{
 const capped=fixture({now:photoTime});
 for(let i=0;i<4;i++)capped.db.prepare("INSERT INTO image_generation(slot,local_day,post_id,state,created) VALUES(?,?,?,'sent',?)").run('old-'+i,'2026-12-26',100+i,photoTime-10000);
 await capped.send('🖼 🌿 سروشت');
 assert.equal(capped.calls.filter(c=>c.url.endsWith('/images/generations')).length,1);
 assert.equal(capped.calls.filter(c=>c.url.endsWith('/chat/completions')).length,1);
 const f=fixture({now:photoTime,imageFail:true});await f.send('🖼 🌿 سروشت');await f.send('/approve 1');
 assert.equal(f.publicCalls().length,0);
 assert.equal(f.db.prepare('SELECT state FROM posts WHERE id=1').get().state,'rejected');
});

test('branding failure does not send any unbranded photo; automatic slot can publish original text',async()=>{
 const f=fixture({now:photoTime,brandFail:true});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 await f.worker.scheduled({scheduledTime:photoTime},f.env);
 assert.equal(f.publicCalls().length,1);
 assert.ok(f.publicCalls()[0].url.endsWith('/sendMessage'));
 assert.equal(f.db.prepare('SELECT state FROM image_generation').get().state,'unused');
 const m=fixture({brandFail:true});await m.send('',{extra:{photo:[{file_id:'fake_photo_1234567890'}],caption:body}});await m.send('/approve 1');
 assert.equal(m.publicCalls().length,0);
 assert.equal(m.db.prepare('SELECT state FROM posts WHERE id=1').get().state,'draft');
});

test('automatic image opportunities exclude manual image attempts',async()=>{
 const f=fixture({now:photoTime});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 for(let i=0;i<8;i++)f.db.prepare("INSERT INTO image_generation(slot,local_day,post_id,state,created) VALUES(?,?,?,'sent',?)").run('manual:'+i,'2026-12-26',100+i,photoTime-10000);
 await f.worker.scheduled({scheduledTime:photoTime},f.env);
 assert.equal(f.calls.filter(c=>c.url.endsWith('/images/generations')).length,1);
 assert.ok(f.publicCalls()[0].url.endsWith('/sendPhoto'));
});

test('reasoning model budget and actual attributed model after invalid final fallback',async()=>{
 const f=fixture({catalog:[{id:'deepseek-v4-pro',type:'chat',capabilities:['reasoning']},{id:'gemini-3.8-flash',type:'chat',capabilities:[]}],
  modelResponse:(payload,n)=>n===1?Response.json({model:payload.model,choices:[{message:{reasoning_content:'do not output',content:''}}]}):Response.json({model:payload.model,choices:[{message:{content:body}}]})});
 await f.send('/draft',{id:0});
 const calls=f.calls.filter(c=>c.url.endsWith('/chat/completions'));
 assert.equal(calls.length,2);assert.equal(calls[0].payload.max_tokens,2048);assert.equal(calls[1].payload.max_tokens,300);
 const p=f.db.prepare('SELECT model_id,body FROM posts').get();assert.equal(p.model_id,'gemini-3.8-flash');assert.equal(p.body,body);
 const stats=f.db.prepare('SELECT model_id,attempts,valid FROM model_stats ORDER BY model_id').all();
 assert.deepEqual(stats.map(x=>[x.model_id,x.attempts,x.valid]),[['deepseek-v4-pro',1,0],['gemini-3.8-flash',1,1]]);
});

test('authenticated D1 migration snapshot preserves all tables and sequence in a consistent batch without secrets',async()=>{
 const f=fixture();const token='snapshot-secret-token_abcdefghijklmnopqrstuvwxyz';
 f.env.PANEL_TOKEN_SHA256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),n=>n.toString(16).padStart(2,'0')).join('');
 await f.send('/draft');await f.send('/approve 1');
 const req=(auth)=>new Request('https://worker.test/panel-api/db-snapshot',{headers:{Authorization:'Bearer '+auth}});
 assert.equal((await f.worker.fetch(req('no'),f.env)).status,403);
 const result=await f.worker.fetch(req(token),f.env);assert.equal(result.status,200);
 const raw=await result.text(),v=JSON.parse(raw);
 assert.equal(v.schema_rev,'0011');
 assert.equal(Object.keys(v.tables).length,16);
 assert.equal(v.tables.posts.rows[0].state,'sent');
 assert.equal(v.tables.posts.rows[0].message_id,123);
 assert.ok(v.sequences.some(x=>x.name==='posts'&&x.seq>=1));
 assert.ok(v.tables.updates.rows.length>=2);
 assert.ok(!raw.includes(f.env.TELEGRAM_BOT_TOKEN));
 assert.ok(!raw.includes(f.env.FREEMODEL_API_KEY+'secret'));
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),n=>n.toString(16).padStart(2,'0')).join('');
 assert.equal(result.headers.get('X-SendPost-Snapshot-SHA256'),digest);
 f.db.exec('CREATE TABLE future_table (id INTEGER PRIMARY KEY)');
 assert.equal((await f.worker.fetch(req(token),f.env)).status,503);
});

test('all chat models receive Sorani proofreading rules without additional model calls',async()=>{
 const f=fixture();await f.send('/draft');
 const calls=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions'));
 assert.equal(calls.length,1);
 const system=calls[0].payload.messages[0].content;
 assert.match(system,/proofread/i);
 assert.match(system,/ئیزافە/);
 assert.match(system,/Persian word order/i);
 assert.match(system,/کوردیی سۆرانی/);
 assert.equal(f.db.prepare('SELECT count(*) n FROM posts').get().n,1);
});

test('generated Arabic glyph variants and punctuation normalize before fingerprint and publication',async()=>{
 const clean='لە نزیک ماڵەکەمان، بۆنی خاکی تەڕ دێت.\nدڵم ئارام دەبێتەوە.';
 const raw=clean.replaceAll('ک','ك').replaceAll('ی','ي').replace('،',',');
 const f=fixture({body:raw});await f.send('/draft');await f.send('/approve 1');
 assert.equal(f.db.prepare('SELECT body FROM posts').get().body,clean);
 assert.equal(f.publicCalls()[0].payload.text,signed(clean));
});

test('obvious Persian mixed output cannot publish and uses only existing bounded fallback',async()=>{
 const mixed='ئەم ڕۆژە خیلی زیبا است.\nمی‌خواهم کنار تو بمانم.';
 const f=fixture({modelResponse:(p,n)=>Response.json({choices:[{message:{content:n===1?mixed:body}}]})});
 await f.send('/draft');await f.send('/approve 1');
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,2);
 assert.equal(f.publicCalls()[0].payload.text,signed(body));
});

test('model-generated title and analysis labels or repeated lines fail closed',async()=>{
 for(const invalid of ['دەق: '+body,body+'\n'+body.split('\n')[1]]){
  const f=fixture({body:invalid});await f.send('/draft');
  assert.equal(f.db.prepare('SELECT count(*) n FROM posts').get().n,0);
  assert.equal(f.publicCalls().length,0);
 }
});

test('Sorani editorial writer receives concrete morphology and syntax guidance from grammar review',async()=>{
 const f=fixture();await f.send('/draft');
 const calls=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions'));
 assert.equal(calls.length,1);
 const system=calls[0].payload.messages[0].content;
 for(const fragment of ['ـەکە','ـێک','ـەکان','ـان','ـی','دەنووسم','بنووسم','ـمان','ـتان','ـیان','لەگەڵ','بۆچی'])assert.ok(system.includes(fragment),fragment);
 assert.equal(f.db.prepare('SELECT count(*) n FROM posts').get().n,1);
});

test('manual requests immediately acknowledge before inference and report provider failure accurately',async()=>{
 const f=fixture({modelResponse:()=>Response.json({error:{code:'provider_internal_error'}},{status:502})});
 await f.send('✍️ پۆستی نوێ');
 const ai=f.calls.findIndex(c=>c.url.endsWith('/v1/chat/completions'));
 const ack=f.calls.findIndex(c=>c.url.endsWith('/sendMessage')&&c.payload.text.startsWith('⏳'));
 assert.ok(ack>=0&&ack<ai);
 assert.match(f.calls.at(-1).payload.text,/سێرڤەری مۆدێل/);
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,1);
 assert.equal(f.publicCalls().length,0);
});

test('transport timeout gets a distinct message and no duplicate inference',async()=>{
 const f=fixture({modelResponse:()=>{throw Error('network timeout');}});
 await f.send('/draft');assert.match(f.calls.at(-1).payload.text,/وەڵامی مۆدێل/);
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,1);
 assert.equal(f.publicCalls().length,0);
});

test('optional independent Sorani editor rewrites candidate using existing second call budget',async()=>{
 const corrected='ئەو ڕۆژە حەزم لە قسەکردن نەبوو.\nتۆ لە تەنیشتم مایتەوە و دڵم ئارام بووەوە.';
 const f=fixture({review:true,catalog:[{id:'gpt-6-luna',type:'chat'},{id:'claude-haiku-5.5',type:'chat'}],
 modelResponse:(p,n)=>Response.json({model:p.model,choices:[{message:{content:n===1?body:corrected}}]})});
 await f.send('/draft',{id:0});const calls=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions'));
 assert.equal(calls.length,2);
 assert.notEqual(calls[0].payload.model,calls[1].payload.model);
 assert.match(calls[1].payload.messages[0].content,/independent Sorani editor/i);
 assert.ok(calls[1].payload.messages[1].content.includes(body.replace('\n','\\n')));
 assert.equal(f.db.prepare('SELECT body,model_id FROM posts').get().body,corrected);
 assert.equal(f.db.prepare('SELECT model_id FROM posts').get().model_id,'claude-haiku-5.5');
 await f.send('/approve 1');assert.equal(f.publicCalls()[0].payload.text,signed(corrected));
});

test('when independent editorial review fails, no automatic post or image is published',async()=>{
 const at=dailySlots(now).find(t=>slotKind(t)==='text');
 const f=fixture({now:at,review:true,catalog:[{id:'gpt-6-luna',type:'chat'},{id:'claude-haiku-5.5',type:'chat'}],
 modelResponse:(p,n)=>Response.json({model:p.model,choices:[{message:{content:n===1?body:'not Sorani'}}]})});
 f.db.prepare('UPDATE settings SET auto_publish=1').run();
 await f.worker.scheduled({scheduledTime:at},f.env);
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,2);
 assert.equal(f.publicCalls().length,0);
 assert.equal(f.db.prepare('SELECT count(*) n FROM posts').get().n,0);
});

test('default production review is enabled; fallback cannot trigger a third inference',async()=>{
 const f=fixture({catalog:[{id:'gpt-6-luna',type:'chat'},{id:'claude-haiku-5.5',type:'chat'},{id:'grok-4.7',type:'chat'}],
 modelResponse:(p,n)=>n===1?Response.json({error:{code:'model_under_maintenance'}},{status:503}):Response.json({model:p.model,choices:[{message:{content:body}}]})});
 delete f.env.EDITORIAL_REVIEW_ENABLED;
 await f.send('/draft',{id:0});
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,2);
 assert.match(f.calls.at(-1).payload.text,/پێویستی بە پێداچوونەوە هەیە/);
 assert.equal(f.publicCalls().length,0);
});

test('manual writer prefers a proven fast route with an independent proven editor over untested models',async()=>{
 const f=fixture({review:true,catalog:[{id:'deepseek-v4-flash',type:'chat'},{id:'gpt-6-luna',type:'chat'},{id:'gemini-4-hydrogen',type:'chat'},{id:'claude-haiku-5.5',type:'chat'}]});
 const add=f.db.prepare("INSERT INTO model_stats(model_id,attempts,valid,last_attempt,last_latency_ms,last_state) VALUES(?,?,?,?,?,'valid')");
 add.run('gpt-6-luna',1,1,now-60000,8794);add.run('gemini-4-hydrogen',1,1,now-60000,13004);
 await f.send('/draft',{id:0});
 const calls=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).map(c=>c.payload.model);
 assert.deepEqual(calls,['gemini-4-hydrogen','gpt-6-luna']);
 assert.equal(f.db.prepare('SELECT count(*) n FROM posts').get().n,1);
});

test('documented model provider overload allows one different model fallback, account quota never retries',async()=>{
 const f=fixture({modelResponse:(p,n)=>n===1?Response.json({error:{code:'upstream_node_overloaded'}},{status:503}):Response.json({choices:[{message:{content:body}}]})});
 await f.send('/draft',{id:0});
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,2);
 assert.equal(f.db.prepare('SELECT count(*) n FROM posts').get().n,1);
 const q=fixture({modelResponse:()=>Response.json({error:{code:'tokens_exhausted'}},{status:402})});
 await q.send('/draft',{id:0});
 assert.equal(q.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,1);
 assert.match(q.calls.at(-1).payload.text,/سنووری/);
 assert.equal(q.db.prepare('SELECT last_state FROM model_stats').get().last_state,'quota:tokens_exhausted');
});

test('generic provider error records only HTTP status and no raw error text',async()=>{
 const f=fixture({modelResponse:()=>Response.json({error:{code:'secret_untrusted_123',message:'sensitive provider details'}},{status:502})});
 await f.send('/draft',{id:0});
 assert.equal(f.db.prepare('SELECT last_state FROM model_stats').get().last_state,'http_502');
 assert.ok(!f.calls.at(-1).payload.text.includes('sensitive provider details'));
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,1);
});

test('scheduled exploration retains cold models in rotation while healthy writers handle ordinary slots',async()=>{
 const at=dailySlots(now).filter(t=>slotKind(t)!=='music')[4];
 const f=fixture({review:true,now:at,catalog:[{id:'deepseek-v4-flash',type:'chat'},{id:'gpt-6-luna',type:'chat'},{id:'gemini-4-hydrogen',type:'chat'}]});
 const add=f.db.prepare("INSERT INTO model_stats(model_id,attempts,valid,last_attempt,last_latency_ms,last_state) VALUES(?,?,?,?,?,'valid')");
 add.run('gpt-6-luna',1,1,at-60000,8794);add.run('gemini-4-hydrogen',1,1,at-60000,13004);
 await f.worker.scheduled({scheduledTime:at},f.env);
 assert.deepEqual(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).map(c=>c.payload.model),['deepseek-v4-flash','gpt-6-luna']);
});

test('editor receives native-language contrast examples derived from actual channel style feedback',async()=>{
 const f=fixture({review:true,catalog:[{id:'gpt-6-luna',type:'chat'},{id:'claude-haiku-5.5',type:'chat'}]});
 await f.send('/draft',{id:0});
 const c=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions'));
 assert.equal(c.length,2);
 for(const request of c){
  const system=request.payload.messages[0].content;
  assert.match(system,/ڕستەی کورت و ڕوون/);
  assert.match(system,/هەر کاتێک با هەڵدەکات/);
  assert.match(system,/خۆزگە زوو بگەڕێیتەوە/);
 }
 assert.match(c[1].payload.messages[0].content,/rewrite from meaning/i);
});

test('an independently reviewed post with previously rejected translation-like phrasing is blocked from auto publication',async()=>{
 const at=dailySlots(now).find(t=>slotKind(t)==='text');
 const awkward='هەر بایەک هەڵدەکات، دڵم دەشکێت.\nخۆزگە زوو بگەڕێیتەوە.';
 const f=fixture({now:at,review:true,catalog:[{id:'gpt-6-luna',type:'chat'},{id:'claude-haiku-5.5',type:'chat'}],
 modelResponse:(p,n)=>Response.json({model:p.model,choices:[{message:{content:n===1?body:awkward}}]})});
 f.db.prepare('UPDATE settings SET auto_publish=1').run();
 await f.worker.scheduled({scheduledTime:at},f.env);
 assert.equal(f.publicCalls().length,0);
 assert.equal(f.db.prepare('SELECT count(*) n FROM posts').get().n,0);
});

test('first daily photo slot publishes one Kurdish morning calendar with exact three dates and no language-model call',async()=>{
 const morning=dailySlots(Date.UTC(2026,11,26,6))[0];
 const f=fixture({now:morning});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 await Promise.all([f.worker.scheduled({scheduledTime:morning},f.env),f.worker.scheduled({scheduledTime:morning},f.env)]);
 const posts=f.publicCalls();assert.equal(posts.length,1);assert.ok(posts[0].url.endsWith('/sendPhoto'));
 const caption=posts[0].payload.caption;
 for(const t of ['بەیانی باش','شەممە','٥ی بەفرانبار ٢٧٢٦','١٤٠٥/١٠/٠٥','٢٠٢٦/١٢/٢٦','@AweneyJiyan'])assert.ok(caption.includes(t),t);
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,0);
 const images=f.calls.filter(c=>c.url.endsWith('/images/generations'));assert.equal(images.length,1);assert.match(images[0].payload.prompt,/morning/i);
 assert.ok(!images[0].payload.prompt.includes('٢٧٢٦'));
 assert.equal(f.db.prepare('SELECT category,model_id,state FROM posts').get().category,'morning');
 assert.equal(f.db.prepare('SELECT model_id FROM posts').get().model_id,null);
 assert.equal(f.db.prepare('SELECT state FROM image_generation').get().state,'sent');
});

test('morning dates use Tehran midnight and solar new year, not model text',async()=>{
 const mod=await import('../src/index.js');
 assert.equal(typeof mod.morningCalendar,'function');
 const before=mod.morningCalendar(Date.UTC(2026,11,25,20,29)),after=mod.morningCalendar(Date.UTC(2026,11,25,20,30));
 assert.match(before,/٢٠٢٦\/١٢\/٢٥/);assert.match(after,/٢٠٢٦\/١٢\/٢٦/);
 assert.match(mod.morningCalendar(Date.UTC(2027,2,20,12)),/٢٩ی ڕەشەمە ٢٧٢٦/);
 assert.match(mod.morningCalendar(Date.UTC(2027,2,21,12)),/١ی خاکەلێوە ٢٧٢٧/);
 assert.match(mod.morningCalendar(Date.UTC(2025,2,20,12)),/٣٠ی ڕەشەمە ٢٧٢٤/);
});

test('morning photo failure retains accurate calendar text and never spends on a retry',async()=>{
 const morning=dailySlots(Date.UTC(2026,11,26,6))[0];
 const f=fixture({now:morning,imageFail:true});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 await f.worker.scheduled({scheduledTime:morning},f.env);
 assert.equal(f.publicCalls().length,1);assert.ok(f.publicCalls()[0].url.endsWith('/sendMessage'));
 assert.match(f.publicCalls()[0].payload.text,/بەفرانبار/);assert.equal(f.publicCalls()[0].payload.parse_mode,'HTML');assert.equal(f.publicCalls()[0].payload.entities,undefined);
 assert.equal(f.calls.filter(c=>c.url.endsWith('/images/generations')).length,1);
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,0);
});

test('formal calendar includes a distinct two-line original verse and native Telegram formatting',async()=>{
 const morning=dailySlots(Date.UTC(2026,11,26,6))[0];
 const f=fixture({now:morning});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 await f.worker.scheduled({scheduledTime:morning},f.env);
 const p=f.publicCalls()[0].payload,caption=p.caption;
 assert.equal(p.parse_mode,'HTML');assert.equal(p.caption_entities,undefined);
 assert.ok(caption.includes('<b>☀️ بەیانی باش و ڕۆژتان خۆش</b>'));
 assert.match(caption,/ساڵنامەی کوردی/);assert.match(caption,/ساڵنامەی هەتاوی/);assert.match(caption,/ساڵنامەی زایینی/);
 const verse=caption.match(/<b>✒️ بەیتێکی شیعر<\/b>\n<blockquote><b>([^<]+)<\/b><\/blockquote>/u)?.[1];assert.ok(verse);assert.equal(verse.split('\n').length,2);
 assert.ok(caption.endsWith('🌿 ئاوێنەی ژیان | <a href="https://t.me/AweneyJiyan">@AweneyJiyan</a>'));
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,0);
 const mod=await import('../src/index.js');
 const readVerse=t=>mod.morningCalendar(t).split('✒️ بەیتێکی شیعر\n')[1];
 const distinct=new Set(Array.from({length:24},(_,i)=>readVerse(morning+i*86400000)));
 assert.equal(distinct.size,24);
});

test('pasted Persian prose beyond command length becomes reviewed private Sorani draft with exact supplied credit',async()=>{
 const source='#نمونه_متن🌱\nخدایا، در هیچ لحظه مرا تنها نگذار. وقتی دلم گرفته است، به تو پناه می‌آورم و امیدوارم که روزهای روشن دوباره از راه برسند.\n✍🏽 نویسندهٔ نمونه\n📕 کتاب نمونه\n@somechannel | نشان';
 const f=fixture({review:true,catalog:[{id:'gpt-6-luna',type:'chat'},{id:'claude-haiku-5.5',type:'chat'}]});
 await f.send(source,{id:5});
 const calls=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions'));assert.equal(calls.length,2);
 for(const call of calls){
  const messages=JSON.stringify(call.payload.messages);
  assert.match(messages,/خدایا/);
  assert.ok(!messages.includes('@somechannel'));assert.ok(!messages.includes('نویسندهٔ نمونه'));assert.ok(!messages.includes('کتاب نمونه'));
 }
 const p=f.db.prepare('SELECT category,body,state FROM posts').get();
 assert.equal(p.category,'rewrite');assert.equal(p.state,'draft');
 assert.ok(p.body.startsWith(body));assert.match(p.body,/سەرچاوە: نویسندهٔ نمونه/);assert.match(p.body,/کتاب نمونه/);
 assert.equal(f.publicCalls().length,0);
 assert.ok(f.calls.at(-1).payload.reply_markup.keyboard.flat().some(b=>b.text==='✅ بڵاوکردنەوە #1'));
 await f.send('/approve 1');
 assert.equal(f.publicCalls().length,1);assert.match(f.publicCalls()[0].payload.text,/سەرچاوە: نویسندهٔ نمونه/);
 assert.ok(f.publicCalls()[0].payload.text.endsWith('@AweneyJiyan'));
});

test('forwarded Persian text uses rewrite, unauthorized text cannot consume tokens, normal Kurdish menu remains functional',async()=>{
 const source='این روزها به یاد خاطره‌های کودکی هستم، می‌خواهم با دوستی قدیمی دیدار کنم.';
 const f=fixture({catalog:[{id:'gpt-6-luna',type:'chat'}]});
 await f.send(source,{owner:99,chat:99});assert.equal(f.calls.length,0);
 await f.send('🎨 بابەتەکان');assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,0);
 await f.send(source,{extra:{forward_origin:{type:'channel',chat:{type:'channel',username:'friendchannel'},message_id:123}}});
 assert.equal(f.db.prepare("SELECT count(*) n FROM posts WHERE category='rewrite'").get().n,1);
 assert.equal(f.db.prepare("SELECT count(*) n FROM source_examples").get().n,0);
 assert.equal(f.publicCalls().length,0);
});

test('rewriting refuses a Persian model reply and never auto-publishes a failed draft',async()=>{
 const f=fixture({body:'این متن فارسی است و کوردی نیست.\nلە این جمله می‌خواهم چیزی بگویم.'});
 await f.send('گاهی دلم می‌خواهد چند دقیقه از تمام شلوغی‌ها دور شوم و آرام بگیرم.');
 assert.ok(f.calls.some(c=>c.url.endsWith('/v1/chat/completions')));
 assert.equal(f.db.prepare('SELECT count(*) n FROM posts').get().n,0);
 assert.equal(f.publicCalls().length,0);
});

test('short Persian greeting translates without artificial padding; rewrite never enters automatic publish queue',async()=>{
 const f=fixture({body:'بەیانی باش',catalog:[{id:'gpt-6-luna',type:'chat'}]});
 f.db.prepare('UPDATE settings SET auto_publish=1').run();
 await f.send('صبح بخیر',{id:20});
 assert.equal(f.db.prepare("SELECT body FROM posts WHERE category='rewrite'").get()?.body,'بەیانی باش');
 assert.equal(f.publicCalls().length,0);
 await f.worker.scheduled({scheduledTime:now},f.env);
 assert.equal(f.db.prepare("SELECT state FROM posts WHERE category='rewrite'").get().state,'draft');
});

test('two-photo scheduled album uses original overview as edit reference, then sends one grouped caption',async()=>{
 const slot=dailySlots(Date.UTC(2026,11,26,6))[4];
 const f=fixture({now:slot});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 await Promise.all([f.worker.scheduled({scheduledTime:slot},f.env),f.worker.scheduled({scheduledTime:slot},f.env)]);
 const initial=f.calls.filter(c=>c.url.endsWith('/images/generations'));
 const edits=f.calls.filter(c=>c.url.endsWith('/images/edits'));
 assert.equal(initial.length,1);assert.equal(edits.length,1);
 assert.ok(edits[0].payload.image instanceof Blob);
 assert.deepEqual([...new Uint8Array(await edits[0].payload.image.arrayBuffer())],[255,216,0,255,217]);
 assert.match(edits[0].payload.prompt,/same/i);assert.match(edits[0].payload.prompt,/detail/i);
 assert.equal(f.calls.filter(c=>c.url.includes('/internal/brand')&&c.payload.bytes>0).length,2);
 const publicCalls=f.publicCalls();assert.equal(publicCalls.length,1);assert.ok(publicCalls[0].url.endsWith('/sendMediaGroup'));
 const media=JSON.parse(publicCalls[0].payload.media);assert.equal(media.length,2);
 assert.equal(media[0].caption,signed(body));assert.equal(media[1].caption,undefined);
 assert.ok(publicCalls[0].payload.detail instanceof Blob);assert.ok(publicCalls[0].payload.overview instanceof Blob);
 const rows=f.db.prepare('SELECT slot,state,cost_microusd,post_id FROM image_generation ORDER BY slot').all();
 assert.equal(rows.length,1);assert.ok(rows[0].slot.startsWith('album:'));assert.equal(rows[0].state,'sent');assert.equal(rows[0].cost_microusd,3600);assert.equal(rows[0].post_id,1);
 assert.equal(f.db.prepare('SELECT message_id FROM posts').get().message_id,123);
});

test('album atomically requires two remaining image attempts and respects four-image budget',async()=>{
 const slot=dailySlots(Date.UTC(2026,11,26,6))[4];
 const f=fixture({now:slot});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 for(let i=0;i<3;i++)f.db.prepare("INSERT INTO image_generation(slot,local_day,post_id,state,created) VALUES(?,?,?,'sent',?)").run('old-'+i,'2026-12-26',100+i,slot-10000);
 await f.worker.scheduled({scheduledTime:slot},f.env);
 assert.equal(f.calls.filter(c=>c.url.endsWith('/images/generations')||c.url.endsWith('/images/edits')).length,0);
 assert.equal(f.db.prepare('SELECT count(*) n FROM image_generation').get().n,3);
 assert.ok(f.publicCalls()[0].url.endsWith('/sendMessage'));
});

test('failed or identical second album view degrades to one branded overview without retry',async()=>{
 const slot=dailySlots(Date.UTC(2026,11,26,6))[4];
 for(const opts of [{secondImageFail:true},{sameEdit:true}]){
  const f=fixture({now:slot,...opts});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
  await f.worker.scheduled({scheduledTime:slot},f.env);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/images/edits')).length,1);
  assert.equal(f.publicCalls().length,1);assert.ok(f.publicCalls()[0].url.endsWith('/sendPhoto'));
  const rows=f.db.prepare('SELECT slot,state,cost_microusd FROM image_generation ORDER BY slot').all();
  assert.equal(rows.length,1);assert.ok(rows[0].slot.startsWith('album-fallback:'));assert.equal(rows[0].state,'sent');assert.equal(rows[0].cost_microusd,opts.sameEdit?3600:1800);
 }
});

test('ambiguous album acknowledgement marks group reservation uncertain without re-sending',async()=>{
 const slot=dailySlots(Date.UTC(2026,11,26,6))[4];
 const f=fixture({now:slot,badAlbum:true});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 await f.worker.scheduled({scheduledTime:slot},f.env);await f.worker.scheduled({scheduledTime:slot},f.env);
 assert.equal(f.publicCalls().length,1);assert.equal(f.db.prepare('SELECT state FROM posts').get().state,'uncertain');
 assert.equal(f.db.prepare("SELECT count(*) n FROM image_generation WHERE state='uncertain' AND slot LIKE 'album:%'").get().n,1);
});

test('partial album counts two reserved units but only one delivered photo in panel statistics',async()=>{
 const slot=dailySlots(Date.UTC(2026,11,26,6))[4];
 const f=fixture({now:slot,secondImageFail:true});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 await f.worker.scheduled({scheduledTime:slot},f.env);
 const token='test_panel_token_123456789012345678901234567890';
 f.env.PANEL_TOKEN_SHA256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))].map(x=>x.toString(16).padStart(2,'0')).join('');
 const r=await f.worker.fetch(new Request('https://worker.test/panel-api/status',{headers:{Authorization:'Bearer '+token}}),f.env);
 const j=await r.json();assert.equal(j.images.today_auto_attempts,2);assert.equal(j.images.today_sent,1);assert.equal(j.images.today_cost_microusd,1800);
});

test('missing edit capability or a rejected caption never pays for a mismatched album',async()=>{
 const slot=dailySlots(Date.UTC(2026,11,26,6))[4];
 for(const opts of [{noEdit:true},{body:'invalid output'}]){
  const f=fixture({now:slot,...opts});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
  await f.worker.scheduled({scheduledTime:slot},f.env);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/images/generations')||c.url.endsWith('/images/edits')).length,0);
  assert.ok(f.publicCalls().every(c=>!c.url.endsWith('/sendMediaGroup')));
 }
});

test('foreign channel promos in audio metadata disappear from preview and approved upload while title and prose survive',async()=>{
 const f=fixture(),caption='ئەمە دەقێکی کوردییە، لە دڵەوە.';
 const audio={file_id:'AudioTest_12345678',file_unique_id:'unique_audio_test',file_size:5,mime_type:'audio/mpeg',title:'Real singer | گۆرانی',performer:'@example_channel شارەکەم'};
 await f.send('',{extra:{audio,caption:caption+'\n@another_channel\nExample Source',forward_origin:{type:'channel',chat:{type:'channel',title:'Example Source',username:'example_source'},message_id:22}}});
 const preview=f.calls.at(-1).payload.text;
 assert.doesNotMatch(preview,/example_channel|another_channel|Example Source/iu);
 assert.match(preview,/Real singer \| گۆرانی/);
 assert.match(preview,/ئەمە دەقێکی کوردییە/);
 await f.send('/approve 1');
 const [call]=f.publicCalls();assert.equal(call.payload.performer,'ئاوێنەی ژیان');
 assert.equal(call.payload.title,audio.title);assert.equal(call.payload.caption,signed(caption));
});
test('previously stored audio drafts with Telegram promotional links are sanitized at preview and publication',async()=>{
 const f=fixture(),audio={file_id:'AudioTest_12345678',file_unique_id:'unique_audio_test',file_size:5,mime_type:'audio/mpeg',title:'Real singer | گۆرانی',performer:'Real artist'};
 await f.send('',{extra:{audio}});
 const row=f.db.prepare('SELECT audio_json FROM posts').get();
 f.db.prepare('UPDATE posts SET audio_json=?,body=? WHERE id=1').run(JSON.stringify({...JSON.parse(row.audio_json),performer:'t.me/promoter - کەناڵ',title:'Real singer | گۆرانی | @promoter'}),'ئەمە دەقێکی کوردییە.\n@promoter');
 await f.send('/preview 1');assert.doesNotMatch(f.calls.at(-1).payload.text,/promoter/iu);assert.match(f.calls.at(-1).payload.text,/Real singer \| گۆرانی/);
 await f.send('/approve 1');const [call]=f.publicCalls();assert.equal(call.payload.performer,'ئاوێنەی ژیان');assert.equal(call.payload.title,'Real singer | گۆرانی');assert.equal(call.payload.caption,signed('ئەمە دەقێکی کوردییە.'));
});
test('clean distinct artist credit is retained while an unverified large forwarded cover cannot be published',async()=>{
 const f=fixture(),audio={file_id:'AudioTest_12345678',file_unique_id:'unique_audio_test',file_size:5,mime_type:'audio/mpeg',title:'Real song',performer:'Real artist | @promoter'};
 await f.send('',{extra:{audio}});await f.send('/approve 1');
 assert.equal(f.publicCalls()[0].payload.performer,'Real artist');
 const big={...audio,file_unique_id:'unique_large_audio',file_size:12000000};
 await f.send('',{extra:{audio:big,forward_origin:{type:'channel',chat:{type:'channel',title:'Example Source'},message_id:22}}});
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM posts').get().n,1);
 assert.match(f.calls.at(-1).payload.text,/٨ مێگابایت/);
});
test('non-manager start and ad menu stay silent, pending manager only notifies owner',async()=>{
 const f=fixture();f.db.prepare("INSERT INTO editor_access(id,handle) VALUES(1,'pendingeditor')").run();
 await f.send('/start',{owner:99,chat:99});await f.send('📣 ڕیکلام',{owner:99,chat:99});
 assert.equal(f.calls.length,0);
 await f.send('/start',{owner:77,chat:77,username:'pendingeditor'});
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].payload.chat_id,'42');
 await f.send('/start',{owner:77,chat:77,username:'pendingeditor'});assert.equal(f.calls.length,1);
});
test('ad button creates a private invitation and a forwardable branded card only in admin chat',async()=>{
 const f=fixture();await f.send('/start');
 assert.ok(f.calls.at(-1).payload.reply_markup.keyboard.flat().some(b=>b.text==='📣 ڕیکلام'));
 await f.send('📣 ڕیکلام');
 const creation=f.calls.find(c=>c.url.endsWith('/createChatInviteLink'));assert.equal(creation.payload.chat_id,f.env.TELEGRAM_CHANNEL_ID);
 assert.equal(creation.payload.expire_date,Math.floor(now/1000)+30*86400);
 const card=f.calls.at(-1);assert.ok(card.url.endsWith('/sendPhoto'));assert.equal(card.payload.chat_id,'42');assert.match(card.payload.caption,/ئاوێنەی ژیان/);
 const buttons=JSON.parse(card.payload.reply_markup).inline_keyboard.flat();
 assert.ok(buttons.length>=4);assert.ok(buttons.every(b=>b.url==='https://t.me/+PrivateInvite_Test123'));assert.ok(buttons.some(b=>b.style==='primary'));
 assert.equal(f.publicCalls().length,0);assert.equal(f.calls.filter(c=>c.url.includes('freemodel.in')).length,0);
});
test('approved second manager can request ad; invalid invite never yields a card',async()=>{
 const f=fixture({invalidInvite:true});f.db.prepare("INSERT INTO editor_access(id,handle,active_id) VALUES(1,'editor','77')").run();
 await f.send('📣 ڕیکلام',{owner:77,chat:77,username:'editor'});
 assert.ok(f.calls.some(c=>c.url.endsWith('/createChatInviteLink')));
 assert.equal(f.calls.at(-1).payload.chat_id,'77');assert.equal(f.calls.some(c=>c.url.endsWith('/sendPhoto')),false);
 assert.equal(f.publicCalls().length,0);
});
test('home is compact, all owner functions remain reachable and submenu returns home',async()=>{
 const f=fixture();await f.send('/start');
 const labels=()=>f.calls.at(-1).payload.reply_markup.keyboard.flat().map(b=>b.text);
 assert.equal(labels().length,6);
 assert.ok(labels().includes('✍️ پۆستەکان'));assert.ok(labels().includes('📣 ڕیکلام'));
 await f.send('✍️ پۆستەکان');assert.ok(labels().includes('✍️ پۆستی نوێ'));assert.ok(labels().includes('📋 ڕەشنووسەکان'));
 await f.send('🏠 سەرەکی');assert.equal(labels().length,6);
 await f.send('🖼 میدیا');assert.ok(labels().includes('🖼 وێنە'));assert.ok(labels().includes('🎵 مۆسیقا'));
 await f.send('📊 ئامار');assert.ok(labels().includes('📈 ئاماری پۆستەکان'));assert.ok(labels().includes('🤖 مۆدێلەکان'));
 await f.send('⚙️ ڕێکخستنەکان');assert.ok(labels().includes('👤 بەڕێوەبەر'));assert.ok(labels().includes('⏯ بڵاوکردنەوەی خۆکار'));
 await f.send('📚 سەرچاوەکان');assert.ok(labels().includes('📚 نموونەگیریی گرووپ'));
});
test('second administrator compact menu does not expose owner-only controls',async()=>{
 const f=fixture();f.db.prepare("INSERT INTO editor_access(id,handle,active_id) VALUES(1,'editor','77')").run();
 const send=text=>f.send(text,{owner:77,chat:77,username:'editor'});const labels=()=>f.calls.at(-1).payload.reply_markup.keyboard.flat().map(b=>b.text);
 await send('/start');assert.equal(labels().length,6);assert.ok(!labels().includes('⚙️ ڕێکخستنەکان'));
 await send('🖼 میدیا');assert.ok(labels().includes('🎵 مۆسیقا'));assert.ok(!labels().includes('🖼 وێنە'));
 await send('📊 ئامار');assert.ok(labels().includes('📊 دۆخ'));assert.ok(!labels().includes('🤖 مۆدێلەکان'));
 await send('📚 سەرچاوەکان');assert.ok(!labels().includes('📚 نموونەگیریی گرووپ'));
});
test('live scheduled publication never selects a cold model over a proven writer-editor pair in exploration slots',async()=>{
 const at=dailySlots(now).filter(t=>slotKind(t)!=='music')[4];
 const f=fixture({review:true,now:at,catalog:[{id:'deepseek-v4-flash',type:'chat'},{id:'gpt-6-luna',type:'chat'},{id:'gemini-4-hydrogen',type:'chat'}]});
 const add=f.db.prepare("INSERT INTO model_stats(model_id,attempts,valid,last_attempt,last_latency_ms,last_state) VALUES(?,?,?,?,?,'valid')");
 add.run('gpt-6-luna',9,9,at-60000,8794);add.run('gemini-4-hydrogen',9,9,at-60000,23004);
 f.db.prepare('UPDATE settings SET auto_publish=1').run();
 await f.worker.scheduled({scheduledTime:at},f.env);
 assert.deepEqual(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).map(c=>c.payload.model),['gemini-4-hydrogen','gpt-6-luna']);
 assert.equal(f.publicCalls().length,1);
});
test('historically reliable writer recovers after single transport timeout, without choosing an unproven editor',async()=>{
 const at=dailySlots(now).find(t=>slotKind(t)==='text');
 const f=fixture({now:at,review:true,catalog:[{id:'deepseek-v4-flash',type:'chat'},{id:'gpt-6-luna',type:'chat'},{id:'gemini-4-hydrogen',type:'chat'},{id:'claude-haiku-5.5',type:'chat'}]});
 const add=f.db.prepare("INSERT INTO model_stats(model_id,attempts,valid,failed,last_attempt,last_latency_ms,last_state,cooldown_until) VALUES(?,?,?,?,?,?,?,?)");
 add.run('gpt-6-luna',9,9,0,at-3600000,8987,'valid',0);
 add.run('gemini-4-hydrogen',10,9,1,at-3600000,30040,'uncertain',at-3000000);
 f.db.prepare('UPDATE settings SET auto_publish=1').run();
 await f.worker.scheduled({scheduledTime:at},f.env);
 assert.deepEqual(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).map(c=>c.payload.model),['gemini-4-hydrogen','gpt-6-luna']);
 assert.equal(f.publicCalls().length,1);
});

async function panelApi(f,path,data){
 const token='panel_test_012345678901234567890123456789';
 f.env.PANEL_TOKEN_SHA256=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
 return f.worker.fetch(new Request('https://worker.test/panel-api/'+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+token},body:data?JSON.stringify(data):undefined}),f.env);
}
test('one ingestion query for 60 known posts, one immutable snapshot, nullable signals and strict duplicate handling',async()=>{
 const f=fixture(),stamp=now-25*3600000;
 const rows=Array.from({length:60},(_,i)=>({message_id:10+i,posted_at:stamp,views:10+i,reactions:null,forwards:0}));
 for(const r of rows)f.db.prepare("INSERT INTO posts(body,fingerprint,category,state,created,updated,message_id) VALUES(?,?,'life','sent',?,?,?)").run(body,'f'+r.message_id,stamp,stamp,r.message_id);
 const prepare=f.env.DB.prepare;let n=0;f.env.DB.prepare=q=>{n++;return prepare(q);};
 const res=await panelApi(f,'analytics/ingest',{rows});assert.equal(res.status,200);
 assert.equal((await res.json()).accepted,60);assert.equal(n,1);
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM post_metrics WHERE reactions IS NULL").get().n,120);
 assert.equal((await panelApi(f,'analytics/ingest',{rows:[rows[0],rows[0]]})).status,400);
 assert.equal((await panelApi(f,'analytics/ingest',{rows:[{...rows[0],posted_at:now-12345}]})).status,200);
 assert.equal(f.db.prepare("SELECT posted_at FROM post_metrics WHERE horizon='latest' AND post_id=1").get().posted_at,stamp);
});
test('unmeasured 24 hour posts have priority over new messages in collection',async()=>{
 const f=fixture();
 for(let i=0;i<=60;i++){
  const t=i?now-i*60000:now-25*3600000;
  f.db.prepare("INSERT INTO posts(body,fingerprint,category,state,created,updated,message_id) VALUES(?,?,'life','sent',?,?,?)").run(body,'p'+i,t,t,100+i);
 }
 const {targets}=await (await panelApi(f,'analytics/targets')).json();
 assert.equal(targets.length,60);assert.equal(targets[0].message_id,100);
});
test('earlier posts stay local, a punctuation or one-word variation cannot be published again',async()=>{
 const f=fixture({body:body.replace('خەوندا','هەوردا')});
 f.db.prepare("INSERT INTO posts(body,fingerprint,category,state,created,updated,model_id) VALUES(?,?,'nature','sent',?,?,'gpt-6-luna')").run(body,'old',now,now);
 f.db.exec('UPDATE settings SET auto_publish=1');await f.worker.scheduled({scheduledTime:now},f.env);
 assert.ok(!JSON.stringify(f.calls).includes('خەوندا'));assert.equal(f.publicCalls().length,0);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM posts').get().n,1);
});
test('a review can fix a near copy before the final duplicate check',async()=>{
 const revised='کە شەو دادەهات، کلیلەکەی لەسەر مێز دادەنا.\nچاوەڕێی دەنگی دەرگاکە بووم.';
 const f=fixture({review:true,modelResponse:(_,i)=>Response.json({choices:[{message:{content:i===1?body:revised}}]})});
 f.db.prepare("INSERT INTO posts(body,fingerprint,category,state,created,updated,model_id) VALUES(?,?,'life','sent',?,?,'gpt-6-luna')").run(body,'old',now,now);
 await f.send('/draft life');
 const ai=f.calls.filter(c=>c.url.endsWith('/chat/completions'));assert.equal(ai.length,2);
 assert.match(ai[1].payload.messages[0].content,/near duplicate/i);
 assert.equal(f.db.prepare("SELECT body FROM posts WHERE state='draft'").get().body,revised);
});
test('human edit supersedes a draft atomically, old approvals fail and preview remains private',async()=>{
 const f=fixture();await f.send('/draft');
 assert.ok(f.calls.at(-1).payload.reply_markup.keyboard.flat().some(b=>b.text==='✏️ دەستکاری #1'));
 const edited='بەیانییەکی جوانە،\nدەرگاکە بۆت کراوەیە.';
 await f.send('/edit 1 '+edited,{owner:88,chat:88});await f.send('/edit 1 '+edited+' @fakechannel');
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM posts").get().n,1);
 await Promise.all([f.send('/edit 1 '+edited),f.send('/edit 1 '+edited+' 🌿')]);
 assert.deepEqual(f.db.prepare("SELECT state FROM posts ORDER BY id").all().map(x=>x.state),['rejected','draft']);
 await f.send('/approve 1');assert.equal(f.publicCalls().length,0);
 await f.send('/approve 2');assert.equal(f.publicCalls().length,1);
 assert.ok(f.publicCalls()[0].payload.text.includes(edited));
 assert.equal(f.calls.filter(c=>c.url.endsWith('/chat/completions')).length,1);
});
test('edit a branded draft by reply, no additional generation or image charge',async()=>{
 const f=fixture({now:photoTime});await f.send('/photo nature');
 await f.send('✏️ دەستکاری #1');const prompt=f.calls.at(-1).payload;
 assert.ok(prompt.reply_markup.force_reply);
 const edited='گوڵێکی سپی لەناو سەوزاییەکەدا دەبینم.';
 await f.send(edited,{extra:{reply_to_message:{from:{id:123456,is_bot:true},text:prompt.text}}});
 await f.send('/approve 2');assert.equal(f.publicCalls().length,1);
 assert.equal(f.publicCalls()[0].payload.caption,signed(edited));
 assert.equal(f.db.prepare('SELECT post_id,state FROM image_generation').get().post_id,2);
 assert.equal(f.db.prepare('SELECT state FROM image_generation').get().state,'sent');
 assert.equal(f.calls.filter(c=>c.url.endsWith('/images/generations')).length,1);
});
test('draft queue pages fit Telegram, expose older items and Tehran schedule without automatic actions',async()=>{
 const f=fixture({now:photoTime});
 for(let i=0;i<12;i++)f.db.prepare("INSERT INTO posts(body,fingerprint,category,state,created,updated) VALUES(?,?,'rewrite','draft',?,?)").run('کوردیی سۆرانی '.repeat(53),'f'+i,now,now);
 await f.send('/queue');assert.ok(f.calls.at(-1).payload.text.length<4096);
 await f.send('/queue 3');assert.match(f.calls.at(-1).payload.text,/#1\b/);
 await f.send('/today');assert.match(f.calls.at(-1).payload.text,/تاران/);
 const s=await (await panelApi(f,'status')).json();assert.equal(s.schedule.length,13);assert.equal(s.schedule[0].kind,'morning');
 assert.equal(f.publicCalls().length,0);
});
test('interrupted model leases expire without destroying a newer pending attempt',async()=>{
 const f=fixture();f.db.exec('UPDATE settings SET paused=1');
 for(const [id,t] of [['old',now-301000],['fresh',now-30000]])f.db.prepare("INSERT INTO model_stats(model_id,attempts,last_attempt,last_state) VALUES(?,1,?,'pending')").run(id,t);
 await f.worker.scheduled({scheduledTime:now},f.env);await f.worker.scheduled({scheduledTime:now},f.env);
 assert.deepEqual(f.db.prepare('SELECT last_state,failed FROM model_stats ORDER BY model_id').all().map(r=>[r.last_state,r.failed]),[['pending',0],['uncertain',1]]);
});

test('non-channel destination warns the owner, never a public send or blind retry',async()=>{
 const f=fixture({badDestination:true});f.db.exec('UPDATE settings SET auto_publish=1');
 await f.worker.scheduled({scheduledTime:now},f.env);
 assert.equal(f.publicCalls().length,0);
 assert.equal(f.calls.at(-1).payload.chat_id,'42');assert.match(f.calls.at(-1).payload.text,/ناسنامە/);
 assert.equal(f.db.prepare('SELECT state FROM posts').get().state,'draft');
});
test('draft job is separate from publisher and rechecks privileges; private prose stays out of job storage',async()=>{
 const f=fixture();const jobs=[];
 f.env.SCHEDULER={getByName:name=>({enqueue:async j=>jobs.push({name,j})})};
 await f.send('/draft life',{id:120});await f.send('/draft life',{id:120});
 assert.equal(jobs.length,1);assert.equal(jobs[0].name,'draft:120');assert.equal(f.calls.length,1);
 assert.equal(f.calls[0].payload.text.slice(0,1),'⏳');
 f.db.exec('UPDATE settings SET auto_publish=1');
 await f.worker.manual(jobs[0].j,f.env);await f.worker.manual(jobs[0].j,f.env);
 assert.equal(f.calls.filter(c=>c.url.endsWith('/chat/completions')).length,1);assert.equal(f.publicCalls().length,0);
 f.db.exec("INSERT INTO editor_access(id,active_id) VALUES(1,'77')");
 await f.send('/draft life',{owner:77,chat:77,id:121});f.db.exec("DELETE FROM editor_access");
 const n=f.calls.length;await f.worker.manual(jobs[1].j,f.env);assert.equal(f.calls.length,n);
 await f.send('دلم برایت تنگ شده');assert.equal(jobs.length,2);
});
test('only aggregate counts from six published edits can create a narrow style patch',async()=>{
 const f=fixture(),insert=f.db.prepare("INSERT INTO posts(body,fingerprint,category,state,created,updated) VALUES(?,?,'edited',?,?,?)");
 const edited='دەرگاکە کراوەیە، تۆ لە کوێیت؟\nئەم شەوەش هەر چاوەڕێم.';
 for(let i=0;i<7;i++)insert.run(edited,'e'+i,i<5?'sent':'rejected',now,now);
 assert.equal((await (await panelApi(f,'style-patch')).json()).patch,null);
 insert.run(edited,'enough','sent',now,now);
 const {patch}=await (await panelApi(f,'style-patch')).json();
 assert.match(patch,/\+export const houseStyle = \{"lines":2,"chars":\d+\};/);
 assert.equal(patch.split('\n').filter(x=>x.startsWith('+')).length,2);assert.doesNotMatch(patch,/دەرگاکە/);
 await f.send('/draft');const prompt=f.calls.find(c=>c.url.endsWith('/chat/completions')).payload.messages[1].content;
 assert.match(prompt,/Local house style/);assert.doesNotMatch(prompt,/دەرگاکە/);
});
test('human punctuation edits keep the credit, duplicate edits leave other drafts unchanged',async()=>{
 const f=fixture();await f.send('/draft');await f.send('/edit 1 '+body+'!');
 assert.equal(f.db.prepare("SELECT body FROM posts WHERE state='draft'").get().body,body+'!');
 const credit='\n\n✍️ سەرچاوە: نادر ابراهیمی';
 f.db.prepare("INSERT INTO posts(body,fingerprint,category,state,created,updated) VALUES(?,?,'rewrite','draft',?,?)").run('بەیانی باش'+credit,'f3',now,now);
 await f.send('/edit 3 '+body);assert.equal(f.db.prepare("SELECT state FROM posts WHERE id=3").get().state,'draft');
 await f.send('/edit 3 ئەوڕۆ ڕۆژێکی جوانە');await f.send('/approve 4');
 assert.match(f.publicCalls()[0].payload.text,/نادر ابراهیمی/);
});
test('channel IDs and isolated promotional lines never reach a reused caption',async()=>{
 const f=fixture();
 await f.send(body+'\n@foreignchannel\nhttps://t.me/foreignchannel\nکەناڵی خۆزگە',{extra:{forward_origin:{type:'channel',chat:{type:'channel',title:'کەناڵی خۆزگە',username:'foreignchannel'},message_id:80}}});
 await f.send('/reuse 1');await f.send('/approve 1');
 assert.equal(f.publicCalls()[0].payload.text,signed(body));
});
test('out-of-order model completions count both calls without overwriting the newest decision',async()=>{
 let release,started;const ready=new Promise(r=>started=r);
 const f=fixture({catalog:[{id:'gpt-6-luna',type:'chat'}],modelResponse:async(p,i)=>{
  if(i===1){started();await new Promise(r=>release=r);return Response.json({choices:[{message:{content:body}}]});}
  return Response.json({}, {status:429});
 }});
 const older=f.send('/draft life',{id:51});await ready;
 // A second in-flight selection can occur before the first reservation is visible.
 f.db.exec("UPDATE model_stats SET last_attempt=last_attempt-130000");
 await f.send('/draft nature',{id:52});release();await older;
 const stats=f.db.prepare('SELECT * FROM model_stats').get();
 assert.equal(stats.last_state,'rate_limited');assert.equal(stats.failed,1);assert.equal(stats.valid,1);
 assert.ok(stats.cooldown_until>now);
});

const launchSlots=dailySlots(Date.UTC(2026,11,27,6));
const audioForQueue={file_id:'AudioTest_12345678',file_unique_id:'unique_audio_test',file_size:5,mime_type:'audio/mpeg',title:'Original title',performer:'Real artist'};
test('the 15-slot day completes with an empty music queue, a real second pass, two photos and one two-frame album',async()=>{
 let at=launchSlots[0];
 const words='باران هەتاو هەور هەناسە دارستان شاخ چیا بەهار خەون شەو ماڵ ژیان ڕۆژ گوڵ'.split(' ');
 const f=fixture({clock:()=>at,review:true,modelResponse:(_,n)=>{
  const word=words[Math.floor((n-1)/2)];
  return Response.json({choices:[{message:{content:word+' لە دڵمدا دەمێنێتەوە.\n'+word+' یادەوەرییەکی جوانە.'}}]});
 }});
 f.db.exec('UPDATE settings SET auto_publish=1,auto_image=1');
 for(const stamp of launchSlots){
  at=stamp;
  await f.worker.scheduled({scheduledTime:at},f.env);
  await f.worker.scheduled({scheduledTime:at},f.env);
 }
 assert.equal(f.publicCalls().length,15,JSON.stringify(f.calls.filter(c=>c.payload?.chat_id==='42').map(c=>c.payload.text)));
 assert.equal(f.publicCalls().filter(x=>x.url.endsWith('/sendPhoto')).length,2);
 assert.equal(f.publicCalls().filter(x=>x.url.endsWith('/sendMediaGroup')).length,1);
 assert.equal(f.calls.filter(x=>x.url.endsWith('/chat/completions')).length,28);
 const s=await (await panelApi(f,'status')).json();
 assert.equal(s.images.today_auto_attempts,4);assert.equal(s.weekly.at(-1).n,15);
 assert.equal(s.next_slot,s.tomorrow[0].at);assert.equal(s.music_queued,0);
 assert.equal(f.db.prepare('select category from posts order by id desc').get().category,'night');
});
test('a concurrent empty music window cannot use unapproved audio or later replay approved audio',async()=>{
 const at=launchSlots[2],f=fixture({now:at,review:true});
 f.db.exec('UPDATE settings SET auto_publish=1');
 await f.send('',{extra:{audio:audioForQueue}});
 const fire=()=>f.worker.scheduled({scheduledTime:at},f.env);
 await Promise.all([fire(),fire()]);
 await f.send('/queue_audio 1');
 await fire();
 assert.equal(f.publicCalls().length,1);assert.ok(f.publicCalls()[0].url.endsWith('/sendMessage'));
 assert.equal((await (await panelApi(f,'status')).json()).music_queued,1);
});
test('authorized music takes precedence even if delivery is uncertain; pause and draft mode suppress fillers',async()=>{
 for(const fail of [true,false]){
  const at=launchSlots[2],f=fixture({now:at,fail});
  f.db.exec('UPDATE settings SET auto_publish=1');
  await f.send('',{extra:{audio:audioForQueue}});await f.send('/queue_audio 1');
  for(let i=0;i<2;i++)await f.worker.scheduled({scheduledTime:at},f.env);
  assert.equal(f.publicCalls().length,1);assert.ok(f.publicCalls()[0].url.endsWith('/sendAudio'));
  assert.ok(!f.calls.some(c=>c.url.includes('freemodel.in')));
 }
 for(const settings of ['auto_publish=0','paused=1,auto_publish=1']){
  const at=launchSlots[7],f=fixture({now:at});
  f.db.exec('UPDATE settings SET '+settings);
  await f.worker.scheduled({scheduledTime:at},f.env);
  assert.equal(f.calls.length,0);
 }
});
test('bot, panel and alarms agree on tomorrow and omit inactive windows after launch',async()=>{
 const f=fixture({now:launchSlots[0]-86400000});
 await f.send('/tomorrow');assert.match(f.calls.at(-1).payload.text,/١٥ نۆرە/);
 const status=await (await panelApi(f,'status')).json();
 assert.deepEqual(status.tomorrow.map(x=>x.at),launchSlots);
 const after=launchSlots[0]+30*86400000,at=dailySlots(after)[1],g=fixture({now:at});
 g.db.exec('UPDATE settings SET auto_publish=1');
 const s=await (await panelApi(g,'status')).json();
 assert.equal(s.schedule.length,13);
 assert.equal(s.next_slot,dailySlots(after)[2]);
 await g.worker.scheduled({scheduledTime:at},g.env);assert.equal(g.calls.length,0);
});

test('unknown HTTP 503 cools the failed model without retrying or publishing',async()=>{
 const f=fixture({catalog:[{id:'gemini-4-hydrogen',type:'chat'}],modelResponse:()=>Response.json({error:{code:'unknown_internal_provider_response',message:'do not expose'}},{status:503})});
 await f.send('/draft',{id:41});const stats=f.db.prepare('select * from model_stats').get();
 assert.equal(stats.last_state,'http_503');
 assert.ok(stats.cooldown_until>=now+1800000);
 assert.match(f.calls.at(-1).payload.text,/HTTP 503/);
 assert.ok(!f.calls.at(-1).payload.text.includes('do not expose'));
 await f.send('/draft',{id:42});
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,1);
 assert.equal(f.db.prepare('select count(*) n from posts').get().n,0);
 assert.equal(f.publicCalls().length,0);
});
test('existing unknown 5xx history with missing cooldown is temporarily suppressed after upgrade',async()=>{
 const f=fixture({catalog:[{id:'gemini-4-hydrogen',type:'chat'}]});
 f.db.prepare("insert into model_stats(model_id,attempts,valid,failed,last_attempt,last_state,cooldown_until) values(?,?,?,?,?,?,?)")
  .run('gemini-4-hydrogen',10,9,1,now-30000,'http_503',0);
 await f.send('/draft',{id:45});
 assert.equal(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length,0);
 assert.equal(f.publicCalls().length,0);
});
test('established writer recovers after isolated unknown 503 cooldown without bypassing independent review',async()=>{
 const at=dailySlots(now).find(t=>slotKind(t)==='text');
 const f=fixture({now:at,review:true,catalog:[{id:'deepseek-v4-flash',type:'chat'},{id:'gpt-6-luna',type:'chat'},{id:'gemini-4-hydrogen',type:'chat'},{id:'claude-haiku-5.5',type:'chat'}]});
 const add=f.db.prepare("insert into model_stats(model_id,attempts,valid,failed,last_attempt,last_latency_ms,last_state,cooldown_until) values(?,?,?,?,?,?,?,?)");
 add.run('gpt-6-luna',9,9,0,at-3600000,8987,'valid',0);
 add.run('gemini-4-hydrogen',10,9,1,at-3600000,9231,'http_503',at-1800000);
 f.db.prepare('update settings set auto_publish=1').run();
 await f.worker.scheduled({scheduledTime:at},f.env);
 assert.deepEqual(f.calls.filter(c=>c.url.endsWith('/v1/chat/completions')).map(c=>c.payload.model),['gemini-4-hydrogen','gpt-6-luna']);
 assert.equal(f.publicCalls().length,1);
});
test('unknown reviewer HTTP 5xx honors retry-after but never performs a third call or publication',async()=>{
 const at=dailySlots(now).find(t=>slotKind(t)==='text');
 const f=fixture({now:at,review:true,catalog:[{id:'gpt-6-luna',type:'chat'},{id:'claude-haiku-5.5',type:'chat'}],
  modelResponse:(p,n)=>n===1?Response.json({model:p.model,choices:[{message:{content:body}}]}):Response.json({error:{code:'unknown'}},{status:503,headers:{'Retry-After':'7200'}})});
 f.db.prepare('update settings set auto_publish=1').run();
 await f.worker.scheduled({scheduledTime:at},f.env);
 const calls=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions'));
 assert.equal(calls.length,2);
 const review=f.db.prepare('select last_state,cooldown_until from model_stats where model_id=?').get(calls[1].payload.model);
 assert.equal(review.last_state,'http_503');
 assert.ok(review.cooldown_until>=at+7200000);
 assert.equal(f.db.prepare('select count(*) n from posts').get().n,0);
 assert.match(f.calls.at(-1).payload.text,/HTTP 503/);
 assert.equal(f.publicCalls().length,0);
});

test('December 28 morning copy and HTML preserve the full title, two lines and exact signature without offset calculations',async()=>{
 const mod=await import('../src/index.js'),body=mod.morningCalendar(Date.UTC(2026,11,28,6));
 assert.match(body,/بۆ هەمووتان ڕۆژێکی خۆش، تەندروستی و سەرکەوتن دەخوازین/u);
 assert.match(body,/بە هیواوە دەست بە ڕۆژێکی نوێ دەکەین،\nخۆشییە بچووکەکانی ژیان لەبیر ناکەین\./u);
 const html=mod.morningHTML(body);
 assert.ok(html.includes('<b>✒️ بەیتێکی شیعر</b>\n<blockquote><b>بە هیواوە دەست بە ڕۆژێکی نوێ دەکەین،\nخۆشییە بچووکەکانی ژیان لەبیر ناکەین.</b></blockquote>'));
 assert.ok(html.endsWith('🌿 ئاوێنەی ژیان | <a href="https://t.me/AweneyJiyan">@AweneyJiyan</a>'));
 assert.ok(!mod.morningHTML('<b>unsafe & text</b>').includes('<b>unsafe'));
});

test('reliable GPT returns after isolated invalid output and avoids an intermittently unavailable writer',async()=>{
 const at=dailySlots(now).find(t=>slotKind(t)==='text');
 const f=fixture({now:at,review:true,catalog:[{id:'gpt-6-luna',type:'chat'},{id:'gemini-4-hydrogen',type:'chat'},{id:'claude-haiku-5.5',type:'chat'},{id:'deepseek-v4-flash',type:'chat'}]});
 const add=f.db.prepare("INSERT INTO model_stats(model_id,attempts,valid,failed,last_attempt,last_latency_ms,last_state,cooldown_until) VALUES(?,?,?,?,?,?,?,?)");
 add.run('gpt-6-luna',10,9,1,at-86400000,2000,'invalid',at-85800000);
 add.run('gemini-4-hydrogen',10,8,2,at-3600000,10000,'http_503',at-1800000);
 add.run('claude-haiku-5.5',10,10,0,at-3600000,8000,'valid',0);
 f.db.prepare('UPDATE settings SET auto_publish=1').run();
 await f.worker.scheduled({scheduledTime:at},f.env);
 const calls=f.calls.filter(c=>c.url.endsWith('/v1/chat/completions'));
 assert.deepEqual(calls.map(c=>c.payload.model),['claude-haiku-5.5','gpt-6-luna']);
 assert.match(calls[1].payload.messages[0].content,/independent Sorani editor/i);
 assert.equal(f.publicCalls().length,1);
});
