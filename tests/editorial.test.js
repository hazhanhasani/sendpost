import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createWorker} from '../src/index.js';
import {dailySlots} from '../src/schedule.js';
const sql=readFileSync(new URL('../migrations/0001.sql',import.meta.url),'utf8');
const allowed=['gpt-6.2-astra','gpt-6-luna','gpt-6.2-sol','gpt-6.1-terra','gpt-5.6-terra','claude-opus-5-5','claude-sonnet-5-5','claude-sonnet-5','claude-haiku-5.5'];
const catalog=allowed.map(id=>({id,type:'chat'}));
const signed=body=>body+'\n\n🌿 ئاوێنەی ژیان | @AweneyJiyan';
const now=dailySlots(Date.UTC(2026,11,25,14))[2];
const body='لە نێوان باران و خەوندا، دڵ هێواشتر دەبێت.\nهەر ڕۆژێک دەرفەتێکی نوێیە.';
function fixture(opts={}) {
 const at=opts.now??now;
 const db=new DatabaseSync(':memory:'); db.exec(sql); db.exec(readFileSync(new URL('../migrations/0002.sql',import.meta.url),'utf8')); db.exec(readFileSync(new URL('../migrations/0003.sql',import.meta.url),'utf8')); db.exec(readFileSync(new URL('../migrations/0004.sql',import.meta.url),'utf8')); db.exec(readFileSync(new URL('../migrations/0005.sql',import.meta.url),'utf8')); db.exec(readFileSync(new URL('../migrations/0006.sql',import.meta.url),'utf8'));
 const DB={prepare(query){let args=[]; return {bind(...a){args=a;return this;},async run(){return {meta:{changes:Number(db.prepare(query).run(...args).changes)}}},async first(){return db.prepare(query).get(...args)??null},async all(){return {results:db.prepare(query).all(...args)}}};}};
 const env={DB,TELEGRAM_BOT_TOKEN:'123456:fake_test_token_0000000000000000',TELEGRAM_OWNER_ID:'42',TELEGRAM_CHANNEL_ID:'-1001234567890',TELEGRAM_WEBHOOK_SECRET:'local_fake_secret_12345678901234567890',FREEMODEL_API_KEY:'fake'};
 const calls=[]; let index=1;
 const worker=createWorker({now:()=>at,fetcher:async(url,req)=>{
 const payload=req.body instanceof FormData?Object.fromEntries(req.body):req.body?JSON.parse(req.body):null; calls.push({url,payload});
 if(url.startsWith('https://books.vejin.net/ck/text/'))return opts.vejin?new Response('<meta name="description" content="دیوانی نالی - نالی"><div class="text-header"><h1 class="title">ناونیشان</h1><div class="title">زمان:</div><div class="data">کوردیی ناوەندی</div><div class="title">قاڵب:</div><div class="data">غەزەل</div></div><div class="text-container"><div id="textbody"><div class="H R">نموونەی نهێنی</div><div class="H L">نموونەی نهێنی</div><div class="H R">نموونەی نهێنی</div><div class="H L">نموونەی نهێنی</div></div></div><div class="text-footer"></div>',{headers:{'Content-Type':'text/html'}}):new Response('',{status:503});
 if(url.endsWith('/v1/images/models')) return Response.json({data:[{id:'sunburst-2.5',type:'image',price_usd_per_image:{'1k':opts.imagePrice??0.0018},sizes:['1024x1024']}]});
 if(url.endsWith('/v1/images/generations')) {
   if(opts.imageFail||(opts.secondImageFail&&calls.filter(c=>c.url.endsWith('/images/generations')).length===2))return Response.json({error:{code:'IMG_NO_BALANCE'}},{status:402});
   return Response.json({model:'sunburst-2.5',data:[{url:'https://freemodel.in/images/test?sig='+calls.filter(c=>c.url.endsWith('/images/generations')).length}],usage:{images:1,requested:1,cost_usd:0.0018}});
 }
 if(url.endsWith('/v1/models')) return Response.json({data:opts.catalog??catalog});
 if(url.endsWith('/v1/chat/completions')) {
   if(opts.modelResponse)return opts.modelResponse(payload, calls.filter(c=>c.url.endsWith('/v1/chat/completions')).length);
   return Response.json({choices:[{message:{content:opts.body??body}}]});
 }
 if(url.endsWith('/getFile')) return Response.json({ok:true,result:{file_path:'music/test.mp3',file_size:5}});
 if(url.includes('/file/bot'))return new Response(Uint8Array.of(73,68,51,0,0));
 if(url.endsWith('/getChat')) return Response.json({ok:true,result:{id:-1001234567890,type:'channel'}});
 if(payload.chat_id===env.TELEGRAM_CHANNEL_ID&&opts.fail) throw Error('secret should never leak');
 if(url.endsWith('/sendMediaGroup'))return Response.json({ok:true,result:[{message_id:123,media_group_id:'album'},{message_id:124,media_group_id:'album'}]});
 return Response.json({ok:true,result:{message_id:123}});
 }});
 const send=(text,{id=index++,owner=42,chat=42,username=undefined,type='private',secret=env.TELEGRAM_WEBHOOK_SECRET,date=at/1000,extra={}}={})=>worker.fetch(new Request('https://worker.test/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify({update_id:id,message:{text,date,from:{id:owner,username},chat:{id:chat,type},...extra}})}),env);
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
 await f.send('/approve 1');const calls=f.publicCalls();assert.equal(calls.length,1);assert.ok(calls[0].url.endsWith('/sendPhoto'));assert.equal(calls[0].payload.caption,signed(body));assert.deepEqual(calls[0].payload.caption_entities.slice(0,-1),[{type:'blockquote',offset:0,length:body.length},{type:'bold',offset:0,length:body.length}]);assert.equal(calls[0].payload.photo,'fake_photo_1234567890');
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
test('auto-enabled daily call cap is 48 including fallback',async()=>{
 const f=fixture({modelResponse:()=>Response.json({error:{code:'model_under_maintenance'}},{status:503})});f.db.prepare('UPDATE settings SET auto_publish=1').run();
 for(let i=1;i<=55;i++)await f.send('/draft',{id:i});assert.equal(f.calls.filter(c=>c.url.endsWith('/chat/completions')).length,48);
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
 assert.ok(menu.reply_markup.keyboard.flat().some(b=>b.text==='✍️ پۆستی نوێ'));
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

const albumTime=dailySlots(Date.UTC(2026,11,26,16))[2];
test('two matching profile images are sent as exactly one album with one signed caption',async()=>{
 const t=albumTime,f=fixture({now:t});
 f.db.prepare('UPDATE settings SET auto_publish=1').run();await f.send('🟢 وێنە چالاک');
 await Promise.all([f.worker.scheduled({scheduledTime:t},f.env),f.worker.scheduled({scheduledTime:t},f.env)]);
 const images=f.calls.filter(c=>c.url.endsWith('/images/generations'));assert.equal(images.length,2);
 assert.ok(images[0].payload.prompt.includes('adult woman'));assert.ok(images[1].payload.prompt.includes('adult man'));
 assert.equal(f.publicCalls().length,1);const post=f.publicCalls()[0];assert.ok(post.url.endsWith('/sendMediaGroup'));
 assert.equal(post.payload.media.length,2);assert.equal(post.payload.media[0].caption,signed(body));assert.equal(post.payload.media[0].caption_entities[0].type,'blockquote');assert.equal(post.payload.media[1].caption,undefined);
 assert.notEqual(post.payload.media[0].media,post.payload.media[1].media);
 const r=f.db.prepare('SELECT state,cost_microusd FROM image_generation').get();assert.equal(r.state,'sent');assert.equal(r.cost_microusd,3600);
});
test('image off, manual publishing, other daylight slots and price increases never consume image balance',async()=>{
 for(const mode of ['off','manual','other','price']){
  const when=mode==='other'?dailySlots(albumTime)[0]:albumTime,f=fixture({now:when,imagePrice:mode==='price'?0.002:0.0018});f.db.prepare('UPDATE settings SET auto_publish=1').run();
  if(mode!=='off')await f.send('🟢 وێنە چالاک');
  if(mode==='manual'){await f.send('/draft');await f.send('/approve 1');}else await f.worker.scheduled({scheduledTime:when},f.env);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/images/generations')).length,0,mode);assert.equal(f.publicCalls().length,1);assert.ok(f.publicCalls()[0].url.endsWith('/sendMessage'));
 }
});
test('first or second image failure never publishes a half album or retries',async()=>{
 for(const opts of [{imageFail:true},{secondImageFail:true}]){
  const f=fixture({now:albumTime,...opts});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();await f.worker.scheduled({scheduledTime:albumTime},f.env);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/images/generations')).length,opts.imageFail?1:2);assert.equal(f.publicCalls().length,1);assert.ok(f.publicCalls()[0].url.endsWith('/sendMessage'));
  assert.equal(f.db.prepare('SELECT cost_microusd FROM image_generation').get().cost_microusd,opts.imageFail?0:1800);
 }
});
test('an earlier image reservation blocks the whole daily album; one-time sample may follow one old image',async()=>{
 for(const sample of [false,true]){
  const at=sample?Date.UTC(2026,11,25,19):albumTime,f=fixture({now:at});f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
  f.db.prepare("INSERT INTO image_generation(slot,local_day,post_id,state,created) VALUES(?,?,?,'sent',?)").run('old-image',sample?'2026-12-25':'2026-12-26',100,at-10000);
  await f.worker.scheduled({scheduledTime:at},f.env);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/images/generations')).length,sample?2:0);assert.equal(f.publicCalls().length,1);assert.ok(f.publicCalls()[0].url.endsWith(sample?'/sendMediaGroup':'/sendMessage'));
 }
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
test('five previous scheduled reservations prevent any more auto-generation today, including pre-upgrade reservations',async()=>{
 const f=fixture();f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 for(let i=0;i<5;i++){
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
 const slots=Array.from({length:3},(_,i)=>dailySlots(now+i*86400000)).flat();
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

test('authenticated sample action moves tonight’s slot forward once without repeating it',async()=>{
 const f=fixture({now:Date.UTC(2026,11,25,17,6)}),token='test_panel_token_12345678901234567890';
 f.env.PANEL_TOKEN_SHA256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))].map(x=>x.toString(16).padStart(2,'0')).join('');
 f.db.prepare('UPDATE settings SET auto_publish=1,auto_image=1').run();
 f.db.prepare("INSERT INTO image_generation(slot,local_day,post_id,state,created) VALUES('old-image','2026-12-25',99,'sent',?)").run(Date.UTC(2026,11,25,16));
 f.db.prepare('INSERT INTO generation(slot,day,created) VALUES(?,?,?)').run('cron:2026-12-25T19:00','2026-12-25',Date.UTC(2026,11,25,17,5));
 const req=()=>new Request('https://worker.test/panel-api/action',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action:'sample_album'})});
 assert.equal((await (await f.worker.fetch(req(),f.env)).json()).ok,true);
 assert.equal((await (await f.worker.fetch(req(),f.env)).json()).ok,false);
 assert.equal(f.publicCalls().length,1);assert.ok(f.publicCalls()[0].url.endsWith('/sendMediaGroup'));
 assert.equal(f.calls.filter(c=>c.url.endsWith('/chat/completions')).length,0);
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM generation WHERE slot='cron:2026-12-25T19:00'").get().n,1);
 const stats=await f.worker.fetch(new Request('https://worker.test/panel-api/status',{headers:{Authorization:'Bearer '+token}}),f.env);
 const data=await stats.json();assert.equal(data.images.today_sent,3);assert.equal(data.images.today_attempts,3);
});
