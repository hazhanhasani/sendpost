const {Miniflare,convertV4MiniflareOptions}=require('miniflare'),fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
process.chdir(__dirname+'/..');
const token='fake_abcdefghijklmnopqrstuvwxyz0123456789';
const bindings={TELEGRAM_BOT_TOKEN:'123456:fake_test_token_0000000000000000',TELEGRAM_OWNER_ID:'42',TELEGRAM_CHANNEL_ID:'-1001234567890',TELEGRAM_WEBHOOK_SECRET:token,FREEMODEL_API_KEY:'fake',PANEL_TOKEN_SHA256:crypto.createHash('sha256').update(token).digest('hex')};
const calls=[];
const mf=new Miniflare(convertV4MiniflareOptions({modules:['worker.js',...fs.readdirSync('src').filter(p=>p.endsWith('.js')&&p!=='worker.js')].map(p=>({type:'ESModule',path:'src/'+p})),compatibilityDate:'2026-12-17',durableObjects:{SCHEDULER:{className:'EditorialAlarm',useSQLite:true}},d1Databases:['DB'],bindings,
 outboundService:async req=>{
 const body=req.method==='GET'?{}:await req.json();
 const path=new URL(req.url).pathname.split('/').pop();calls.push([path,body?.text||body?.model]);
 if(path==='models')return Response.json({data:[{id:'gpt-6-luna',type:'chat'},{id:'claude-haiku-5.5',type:'chat'}]});
 if(path==='completions'){await new Promise(r=>setTimeout(r,200));return Response.json({choices:[{message:{content:'لە نێوان باران و خەوندا، دڵ هێواشتر دەبێت.\nهەر ڕۆژێک دەرفەتێکی نوێیە.'}}]})}
 if(path==='sendMessage'&&body.chat_id==='42')return Response.json({ok:true,result:{message_id:123}});
 throw new Error('unplanned API call '+path);
 }}));
async function send(id,text){
 const r=await mf.dispatchFetch('http://local/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':token},body:JSON.stringify({update_id:id,message:{text,date:Math.floor(Date.now()/1000),from:{id:42},chat:{id:42,type:'private'}}})});assert.equal(r.status,200);
}
async function panel(path,data){
 const r=await mf.dispatchFetch('http://local/panel-api/'+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+token},body:data?JSON.stringify(data):undefined});
 assert.equal(r.status,200);return r.json();
}
(async()=>{
 try{
 const db=await mf.getD1Database('DB');
 for(const f of fs.readdirSync('migrations').sort()){
  for(const q of fs.readFileSync('migrations/'+f,'utf-8').split(';'))if(q.trim())await db.prepare(q).run();
 }
 await send(1,'/status');assert.match(calls.at(-1)[1],/تاران/);
 const firstAlarm=await panel('scheduler/ensure',{});
 const overview=await panel('status');
 assert.ok(firstAlarm.alarm>Date.now());
 assert.equal((await panel('scheduler/ensure',{})).alarm,firstAlarm.alarm);
 assert.ok(overview.next_slot>=firstAlarm.alarm);
 assert.ok(overview.tomorrow[0].at>overview.schedule.at(-1).at);
 assert.deepEqual(overview.weekly,[]);
 assert.equal(overview.music_queued,0);
 await send(2,'/draft nature');await send(2,'/draft nature');
 console.log('Webhook returned, calls',calls.map(x=>x[0]));
 for(let i=0;i<80&&calls.length<6;i++)await new Promise(r=>setTimeout(r,100));
 console.log('After alarm',calls.map(x=>x[0]));
 assert.equal(calls.filter(x=>x[0]==='completions').length,2);
 assert.equal((await panel('status')).counts.draft,1);
 await send(3,'/edit 1 هیوای نوێ لە گەڵ بەهار دێت.');
 assert.equal((await panel('status')).counts.rejected,1);
 const t=Date.now()-25*3600000;
 const rows=Array.from({length:60},(_,i)=>({message_id:i+1,posted_at:t,views:i+1,reactions:null,forwards:0}));
 await db.batch(rows.map(r=>db.prepare("insert into posts(body,fingerprint,category,state,created,updated,message_id) values('text',?,'nature','sent',?,?,?)").bind('old'+r.message_id,t,t,r.message_id)));
 assert.equal((await panel('analytics/ingest',{rows})).accepted,60);
 assert.equal((await panel('status')).analytics.comparable,60);
 console.log('Workerd, D1, private drafting, atomic editing, public alarm isolation and 60-post batch OK.');
 } finally {await mf.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1});
