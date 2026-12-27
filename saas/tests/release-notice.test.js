import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHandler} from '../core/http.js';
test('document release and uncached public version endpoint identify the same build without authentication',async()=>{
 const server=createServer(createHandler({store:{},ready:async()=>{},redis:{}}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const base='http://127.0.0.1:'+server.address().port;
  const response=await fetch(base+'/subscription/version.json');
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  const {revision}=await response.json();assert.match(revision,/^[a-f0-9]{64}$/);
  for(const path of ['/subscription/','/subscription/miniapp/']){
   const html=await(await fetch(base+path)).text();assert.ok(html.includes('name="sendpost-release" content="'+revision+'"'));
  }
  assert.equal((await fetch(base+'/subscription/api/session')).status,401);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test('release monitor ignores transient or identical versions and waits for safe idle time',async()=>{
 const {releaseWatcher}=await import('../web/dashboard.js');
 const old='a'.repeat(64),next='b'.repeat(64);
 let now=0,busy=false,reloads=0,notices=[],reply=old;
 const w=releaseWatcher({current:old,read:async()=>reply,now:()=>now,busy:()=>busy,notice:state=>notices.push(state),reload:()=>reloads++});
 await w.check();assert.equal(reloads,0);assert.deepEqual(notices,[]);
 reply='bad';await w.check();assert.deepEqual(notices,[]);
 busy=true;reply=next;await w.check();assert.equal(notices.at(-1),'waiting');
 now=10000;w.tick();assert.equal(reloads,0);
 busy=false;w.tick();assert.equal(notices.at(-1),'ready');
 now+=2999;w.tick();assert.equal(reloads,0);
 now+=1;w.tick();w.tick();assert.equal(reloads,1);
});
test('version endpoint contains only the installed version and localized latest changes',async()=>{
 const server=createServer(createHandler({store:{},ready:async()=>{},redis:{}}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const result=await (await fetch('http://127.0.0.1:'+server.address().port+'/subscription/version.json')).json();
  const {readFile}=await import('node:fs/promises');
  const pkg=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
  assert.equal(result.version,pkg.version);
  assert.deepEqual(Object.keys(result).sort(),['changes','revision','version']);
  for(const lang of ['fa','ckb','en']){assert.ok(Array.isArray(result.changes[lang]));assert.ok(result.changes[lang].length>0);}
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test('release notes render only when revision matches the loaded document and is not dismissed',async()=>{
 const {releaseNotesFor}=await import('../web/dashboard.js');
 const revision='a'.repeat(64),data={revision,version:'0.1.9',changes:{fa:['تغییر جدید'],en:['New change'],ckb:['گۆڕانکاریی نوێ']}};
 assert.deepEqual(releaseNotesFor(data,revision,'fa',null),{version:'0.1.9',items:['تغییر جدید']});
 assert.equal(releaseNotesFor(data,revision,'fa',revision),null);
 assert.equal(releaseNotesFor({...data,revision:'b'.repeat(64)},revision,'fa',null),null);
 assert.equal(releaseNotesFor({...data,changes:{fa:['one',42]}},revision,'fa',null),null);
 assert.equal(releaseNotesFor({...data,version:'<script>'},revision,'fa',null),null);
});
