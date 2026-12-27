import test from 'node:test';
import assert from 'node:assert/strict';
import {loadBounds,runLoad,verifyUnready} from './lab-load.mjs';
test('bounded concurrency and total requests refuse arbitrary load',()=>{
 for(const args of [[121,4],[12,9],[5,1],[6,0],[6,7]])assert.throws(()=>loadBounds(...args));
 assert.deepEqual(loadBounds(),{count:48,concurrency:4});
});
test('probes fixed loopback routes, security statuses and concurrency',async()=>{
 let active=0,peak=0,calls=0;
 const request=async(url,options)=>{
  assert.ok(url.startsWith('http://127.0.0.1:8080/'));calls++;active++;peak=Math.max(active,peak);
  await new Promise(r=>setTimeout(r,1));active--;
  const path=new URL(url).pathname;
  const status=path==='/healthz'||path==='/subscription/'?200:path.endsWith('/settings')?403:path.endsWith('/telegram')?503:401;
  const data=path==='/healthz'?JSON.stringify({status:'ready',customerBot:false,livePublish:false}):'{}';
  return new Response(data,{status,headers:{'x-content-type-options':'nosniff','cache-control':'no-store','content-security-policy':"default-src 'self'"}});
 };
 const r=await runLoad({count:24,concurrency:3,request});
 assert.equal(r.passed,24);assert.equal(r.failed,0);assert.equal(calls,24);assert.ok(peak<=3);
});
test('wrong auth or security response is a failure, outage detected',async()=>{
 const r=await runLoad({count:6,concurrency:1,request:async()=>new Response('{}',{status:200})});
 assert.equal(r.failed,6);
 assert.equal(await verifyUnready(async()=>new Response('{}',{status:503})),true);
});
