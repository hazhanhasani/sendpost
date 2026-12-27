import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {request} from 'node:http';
import {openData} from '../vps/data.js';
import {start} from '../vps/server.js';
import {dailySlots} from '../src/schedule.js';
const secret='test_only_abcdefghijklmnopqrstuvwxyz0123456789';
const credentials={TELEGRAM_BOT_TOKEN:'123456:example_only_01234567890',TELEGRAM_OWNER_ID:'42',TELEGRAM_CHANNEL_ID:'-1001234567890',TELEGRAM_WEBHOOK_SECRET:secret,FREEMODEL_API_KEY:'fake-only-testing'};
const digest=createHash('sha256').update(secret).digest('hex');
function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'sendpost-test-'));
 const file=join(dir,'editorial.sqlite3'),socket=join(dir,'test.sock');
 const db=new DatabaseSync(file);
 for(const name of readdirSync('migrations').sort())db.exec(readFileSync('migrations/'+name,'utf8'));
 db.close(); t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const call=(path,body,ok=true)=>new Promise((resolve,reject)=>{
  const req=request({socketPath:socket,method:body?'POST':'GET',path,headers:ok?{authorization:'Bearer '+secret}:{}},r=>{
   let text='';r.on('data',c=>text+=c);r.on('end',()=>resolve({code:r.statusCode,value:JSON.parse(text)}));
  });req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
 });
 writeFileSync(join(dir,'panel.sha256'),digest);
 return {dir,file,socket,call,opts:{config:dir,data:dir,socket,host:'127.0.0.1',port:0}};
}
test('VPS requires a preexisting snapshot, handles D1 results and rolls back a failed batch',async t=>{
 const {dir,file}=setup(t);assert.throws(()=>openData(join(dir,'empty')));
 const d=openData(file);try{
 const row=d.prepare('INSERT INTO updates VALUES(?,?) RETURNING id').bind(7,8);
 await assert.rejects(d.batch([row,row]));
 assert.equal(await d.prepare('SELECT * FROM updates').first(),null);
 assert.equal((await d.batch([row]))[0].results[0].id,7);
 assert.equal((await d.prepare('INSERT OR IGNORE INTO updates VALUES(7,8)').run()).meta.changes,0);
 }finally{d.close()}
});
test('VPS preview denies mutation, cannot publish and never exposes the panel over TCP',async t=>{
 const {opts,call}=setup(t);const calls=[];
 const app=await start({...opts,transport:async u=>calls.push(u)});
 try{
  assert.equal((await call('/panel-api/status',null,false)).code,403);
  const status=await call('/panel-api/status');assert.equal(status.code,200);assert.equal(status.value.counts.sent,0);
  assert.equal((await call('/panel-api/action',{action:'auto_on'})).code,503);
  assert.equal(Object.keys((await call('/panel-api/db-snapshot')).value.tables).length,16);
  assert.equal((await fetch(app.url+'/panel-api/status')).status,404);
  assert.equal((await fetch(app.url+'/telegram',{method:'POST'})).status,503);
  assert.deepEqual(calls,[]);
 }finally{await app.stop()}
});
test('VPS single publisher, auth, update deduplication, pause switch, restart and manual queue',async t=>{
 const {opts,dir,call}=setup(t);const sent=[];
 writeFileSync(join(dir,'runtime.json'),JSON.stringify(credentials));
 const enable=join(dir,'enabled');writeFileSync(enable,'live');
 const transport=async (u,o)=>{
  const method=u.split('/').pop();sent.push(method);
  if(method==='models')return Response.json({data:[{id:'gpt-6-luna',type:'chat'},{id:'claude-haiku-5.5',type:'chat'}]});
  if(method==='completions')return Response.json({choices:[{message:{content:'لە نێوان باران و خەوندا، دڵ هێواشتر دەبێت.\nهەر ڕۆژێک دەرفەتێکی نوێیە.'}}]});
  if(method==='sendMessage'&&JSON.parse(o.body).chat_id==='42')return Response.json({ok:true,result:{message_id:7}});
  throw Error('unplanned request');
 };
 let engine=await start({...opts,transport});
 const send=async(id,text,auth=secret)=>fetch(engine.url+'/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':auth},body:JSON.stringify({update_id:id,message:{date:Math.floor(Date.now()/1000),from:{id:42},chat:{id:42,type:'private'},text}})});
 try{
  await assert.rejects(start({...opts,transport}),/locked|busy/i);
  assert.equal((await send(1,'/status','bad')).status,403);assert.equal(sent.length,0);
  assert.equal((await send(1,'/status')).status,200);
  assert.equal((await send(1,'/status')).status,200);
  assert.equal(sent.filter(m=>m==='sendMessage').length,1);
  assert.equal((await call('/panel-api/action',{action:'pause'})).code,200);
  assert.equal((await call('/panel-api/status')).value.settings.paused,1);
  await call('/panel-api/action',{action:'resume'});
  await send(2,'/draft nature');await send(2,'/draft nature');
  await engine.stop();engine=await start({...opts,transport});
  for(let i=0;i<60&&sent.filter(m=>m==='completions').length<2;i++)await new Promise(r=>setTimeout(r,100));
  assert.equal(sent.filter(m=>m==='completions').length,2);
  assert.equal((await call('/panel-api/status')).value.counts.draft,1);
  await send(1,'/status');assert.equal(sent.filter(m=>m==='sendMessage').length,3);
  unlinkSync(enable);assert.equal((await send(3,'/status')).status,503);
 }finally{await engine.stop()}
});
test('VPS scheduler claims each due time once even on restart and skips missed slots',async t=>{
 const {opts,dir}=setup(t);
 const slot=dailySlots(Date.now())[0];let now=slot-1000;let count=0;
 writeFileSync(join(dir,'runtime.json'),JSON.stringify(credentials));writeFileSync(join(dir,'enabled'),'live');
 const conf={...opts,now:()=>now,scheduled:async ({scheduledTime})=>{assert.equal(scheduledTime,slot);count++}};
 let app=await start(conf);try{
  now=slot;await Promise.all([app.tick(),app.tick()]);assert.equal(count,1);
  await app.stop();app=await start(conf);await app.tick();assert.equal(count,1);
  now=dailySlots(now)[1]+31*60000;await app.tick();assert.equal(count,1);
 }finally{await app.stop()}
});
