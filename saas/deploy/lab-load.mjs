// Bounded loopback-only load probe. Never accepts an arbitrary URL or token.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
const base='http://127.0.0.1:8080';
const routes=[
 {path:'/healthz',status:200,health:true},
 {path:'/subscription/',status:200,html:true},
 {path:'/subscription/api/session',status:401},
 {path:'/subscription/api/admin/dashboard',status:401},
 {path:'/subscription/api/settings',status:403,method:'POST'},
 {path:'/subscription/telegram',status:503,method:'POST'}
];
export function loadBounds(count=48, concurrency=4){
 if(!Number.isSafeInteger(count)||count<6||count>120||!Number.isSafeInteger(concurrency)||concurrency<1||concurrency>8||concurrency>count)throw Error('Invalid bounded load');
 return {count,concurrency};
}
export async function runLoad({count=48,concurrency=4,request=fetch}={}){
 loadBounds(count,concurrency);
 const timings=[];let cursor=0,passed=0,failed=0;
 const start=performance.now();
 async function worker(){
  for(;;){
   const i=cursor++;if(i>=count)return;
   const route=routes[i%routes.length],started=performance.now();
   try{
    const options={signal:AbortSignal.timeout(4000),redirect:'manual',...(route.method?{method:route.method,headers:{'Content-Type':'application/json','Origin':'https://example.invalid'},body:'{}'}:{})};
    const res=await request(base+route.path,options);
    const body=await res.text();
    assert.equal(res.status,route.status);
    assert.equal(res.headers.get('x-content-type-options'),'nosniff');
    assert.match(res.headers.get('cache-control')||'',/no-store/);
    if(route.health){
     const data=JSON.parse(body);
     assert.equal(data.status,'ready');assert.equal(data.customerBot,false);assert.equal(data.livePublish,false);
    }
    if(route.html)assert.match(res.headers.get('content-security-policy')||'',/default-src 'self'/);
    passed++;
   }catch{failed++}
   finally{timings.push(performance.now()-started)}
  }
 }
 await Promise.all(Array.from({length:concurrency},worker));
 timings.sort((a,b)=>a-b);
 const percentile=p=>Math.round(timings[Math.min(timings.length-1,Math.ceil(p*timings.length)-1)]);
 return {requests:count,concurrency,passed,failed,durationMs:Math.round(performance.now()-start),
  p50Ms:percentile(.5),p95Ms:percentile(.95),maxMs:percentile(1)};
}
export async function verifyUnready(request=fetch){
 for(let attempt=0;attempt<5;attempt++){
  try{const res=await request(base+'/healthz',{signal:AbortSignal.timeout(2000)});await res.text();if(res.status===503)return true}
  catch{return true} // bounded timeout/refusal is not a ready service
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 return false;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(!/^[a-f0-9]{12}$/.test(process.env.SAAS_LAB_ID||'')||process.env.SAAS_PUBLISH_ENABLED!=='false'||
    process.env.SAAS_BILLING_ENABLED!=='false'||process.env.SAAS_PUBLIC_ORIGIN||process.env.SAAS_LEGACY_BOT_ID){
  console.error('Lab-only execution refused');process.exitCode=1;
 }else{
  try{
   if(process.argv[2]==='unready'){assert.equal(await verifyUnready(),true);console.log('Dependency outage: API not ready')}
   else{const result=await runLoad({count:Number(process.argv[2]||48),concurrency:Number(process.argv[3]||4)});console.log(JSON.stringify(result));if(result.failed)process.exitCode=1;}
  }catch{console.error('Lab probe failed');process.exitCode=1}
 }
}
