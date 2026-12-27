import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHandler} from '../core/http.js';
import {createSession} from '../core/auth.js';
const secret='a'.repeat(48);
const user={id:'42',displayName:'Test',role:'customer',tenantId:'tenant-a',tenantName:'Test'};
async function run(fn){
 const calls=[];
 const store={getCustomer:async()=>user,tenantQuery:async(...a)=>{calls.push(a);return {rows:[]}},listChannels:async()=>[]};
 const redis={incr:async()=>1,expire:async()=>true};
 const server=createServer(createHandler({store,redis,ready:async()=>{},sessionKey:secret,origin:'https://example.test'}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{await fn('http://127.0.0.1:'+server.address().port,calls)}finally{await new Promise(r=>server.close(r))}
}
test('unauthenticated requests cannot read customer or admin data',()=>run(async(base,calls)=>{for(const path of ['channels','admin/users'])assert.equal((await fetch(base+'/subscription/api/'+path)).status,401);assert.equal(calls.length,0)}));
test('tenant identity is sourced from session and DB not query parameter',()=>run(async(base,calls)=>{const cookie='sp_session='+createSession('42',secret);const r=await fetch(base+'/subscription/api/channels?tenantId=tenant-b',{headers:{cookie}});assert.equal(r.status,200);assert.equal(calls[0][0],'tenant-a');assert.deepEqual(calls[0][2],['tenant-a']);assert.equal((await fetch(base+'/subscription/api/admin/users',{headers:{cookie}})).status,403)}));
test('live webhook is unavailable without separate secret/token, health remains ready',()=>run(async(base)=>{assert.equal((await fetch(base+'/subscription/telegram',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,503);assert.equal((await fetch(base+'/healthz')).status,200)}));
test('admin enrollment requires exact HTTPS origin and only forwards body to enrollment adapter',async()=>{
 const seen=[];const server=createServer(createHandler({store:{},redis:{},ready:async()=>{},sessionKey:'s'.repeat(48),origin:'https://example.test',adminEnrollment:{enroll:async input=>{seen.push(input);return {adminId:'fixture'}}}}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/subscription/api/auth/enroll';const payload={token:'synthetic',username:'fixture',password:'synthetic',seed:'synthetic',otp:'123456'};
 try{
  const blocked=await fetch(url,{method:'POST',headers:{origin:'https://other.test','content-type':'application/json'},body:JSON.stringify(payload)});assert.equal(blocked.status,403);assert.equal(seen.length,0);
  const ok=await fetch(url,{method:'POST',headers:{origin:'https://example.test','content-type':'application/json'},body:JSON.stringify(payload)});
  assert.equal(ok.status,200);assert.deepEqual(await ok.json(),{ok:true});assert.equal(seen.length,1);assert.equal(seen[0].username,'fixture');assert.ok(seen[0].clientKey);assert.equal(ok.headers.get('set-cookie'),null);
 }finally{await new Promise(r=>server.close(r))}
});
test('support and disabled draft routes require session, CSRF, trusted tenant and explicit request',async()=>{
 const {readSession}=await import('../core/auth.js');const seen=[];
 const supportService={messages:async x=>{seen.push(x);return {ok:true,items:[]}},tickets:async x=>{seen.push(x);return {ok:true,items:[]}}};
 const draftSubsystem={customer:{prepare:async(u,input)=>{seen.push({tenantId:u.tenantId,id:u.id,input});return {ok:false,code:'ai_disabled'}},status:async(u,x)=>{seen.push({tenantId:u.tenantId,id:u.id,...x});return {ok:false,code:'not_found'}}}};
 const store={getCustomer:async()=>user};const redis={incr:async()=>1,expire:async()=>true};
 const server=createServer(createHandler({store,redis,ready:async()=>{},sessionKey:secret,origin:'https://example.test',supportService,draftSubsystem}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/subscription/api/';
 const token=createSession('42',secret),cookie='sp_session='+token,csrf=readSession(token,secret).csrf;
 try{
  assert.equal((await fetch(base+'support-messages?ticketId=t1&tenantId=foreign')).status,401);
  assert.equal((await fetch(base+'support-messages?ticketId=t1&tenantId=foreign',{headers:{cookie}})).status,200);
  assert.deepEqual(seen[0],{tenantId:'tenant-a',actorId:'42',ticketId:'t1'});
  assert.equal((await fetch(base+'support-messages?ticketId=bad/path',{headers:{cookie}})).status,400);
  const post={method:'POST',headers:{cookie,origin:'https://example.test','content-type':'application/json'},body:JSON.stringify({channelId:'-1001',requestId:'fixture'})};
  assert.equal((await fetch(base+'draft-generate',post)).status,400);
  assert.equal(seen.length,1);
  const disabled=await fetch(base+'draft-generate',{...post,headers:{...post.headers,'x-csrf-token':csrf}});
  assert.equal(disabled.status,409);assert.equal((await disabled.json()).code,'ai_disabled');
  assert.equal(seen[1].tenantId,'tenant-a');
  const capabilities=await (await fetch(base+'draft-generation',{headers:{cookie}})).json();assert.deepEqual(capabilities,{enabled:false,items:[],code:'ai_disabled'});
 }finally{await new Promise(r=>server.close(r))}
});
test('source quality/supplied text routes are authenticated, scoped and CSRF guarded; no upload routes',async()=>{
 const {readSession}=await import('../core/auth.js');const seen=[];
 const sourceRefresh={customer:{quality:async(u,x)=>{seen.push({tenantId:u.tenantId,...x});return {ok:true,sources:[]}},ingestSupplied:async(u,x)=>{seen.push({tenantId:u.tenantId,input:x});return {ok:false,code:'source_not_approved'}}}};
 const server=createServer(createHandler({store:{getCustomer:async()=>user},redis:{incr:async()=>1,expire:async()=>true},ready:async()=>{},sessionKey:secret,origin:'https://example.test',sourceRefresh}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/subscription/api/',token=createSession('42',secret),cookie='sp_session='+token;
 try{
  assert.equal((await fetch(base+'source-quality?channelId=-100123')).status,401);
  assert.equal((await fetch(base+'source-quality?channelId=-100123&tenantId=foreign',{headers:{cookie}})).status,200);
  assert.deepEqual(seen[0],{tenantId:'tenant-a',channelId:'-100123'});
  const opts={method:'POST',headers:{cookie,origin:'https://example.test','content-type':'application/json'},body:JSON.stringify({channelId:'-100123',sourceId:'src',revision:1,consent:true,text:'Fixture',attribution:'Fixture',publishedAt:new Date().toISOString()})};
  assert.equal((await fetch(base+'source-supplied',opts)).status,400);
  const r=await fetch(base+'source-supplied',{...opts,headers:{...opts.headers,'x-csrf-token':readSession(token,secret).csrf}});assert.equal(r.status,409);assert.equal(seen[1].tenantId,'tenant-a');
  assert.deepEqual(await(await fetch(base+'media',{headers:{cookie}})).json(),{enabled:false,items:[],code:'media_storage_unavailable'});
 }finally{await new Promise(r=>server.close(r))}
});
test('analytics, finance CSV and calendar routes preserve scoped identities and fail closed',async()=>{
 const {readSession}=await import('../core/auth.js');const seen=[];
 const analytics={report:async(u,x)=>{seen.push({tenantId:u.tenantId,...x});return {ok:true,engagementAvailable:false}}};
 const financeReporting={customerCsv:async x=>{seen.push(x);return {csv:'actual,event\r\n',filename:'sendpost-xtr-ledger-2026-12-01-2026-12-27.csv',contentType:'text/csv; charset=utf-8'}},customerReport:async x=>{seen.push(x);return {scope:{tenantId:x.tenantId}}}};
 const scheduleSubsystem={customer:{preview:async(u,x)=>{seen.push({tenantId:u.tenantId,...x});return {ok:true,slots:[]}},listConfig:async()=>({ok:true,items:[]}),configure:async(u,x)=>{seen.push({tenantId:u.tenantId,input:x});return {ok:true}}}};
 const server=createServer(createHandler({store:{getCustomer:async()=>user},redis:{incr:async()=>1,expire:async()=>true},ready:async()=>{},sessionKey:secret,origin:'https://example.test',analytics,financeReporting,scheduleSubsystem}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/subscription/api/',token=createSession('42',secret),cookie='sp_session='+token;
 try{
  assert.equal((await fetch(base+'finance-report-csv')).status,401);
  assert.equal((await fetch(base+'finance-report?tenantId=foreign',{headers:{cookie}})).status,400);
  assert.equal((await fetch(base+'analytics?timezone=UTC&timezone=Asia/Tehran',{headers:{cookie}})).status,400);
  const a=await fetch(base+'analytics?timezone=UTC',{headers:{cookie}});assert.equal(a.status,200);assert.deepEqual(seen[0],{tenantId:'tenant-a',timezone:'UTC'});
  const exportResult=await fetch(base+'finance-report-csv',{headers:{cookie}});assert.equal(exportResult.status,200);assert.match(exportResult.headers.get('content-disposition'),/^attachment; filename=/);assert.equal(exportResult.headers.get('cache-control'),'no-store');assert.equal(await exportResult.text(),'actual,event\r\n');assert.deepEqual(seen[1],{tenantId:'tenant-a',userId:'42'});
  assert.equal((await fetch(base+'schedule-preview',{headers:{cookie}})).status,400);
  assert.equal((await fetch(base+'schedule-preview?day=2026-12-27',{headers:{cookie}})).status,200);assert.equal(seen[2].tenantId,'tenant-a');
  const opts={method:'POST',headers:{cookie,origin:'https://example.test','content-type':'application/json'},body:JSON.stringify({channelId:'-100123',cadence:2,jitterMinutes:0,enabled:true,expectedRevision:0,quotaTimezone:'UTC'})};
  assert.equal((await fetch(base+'schedule-config',opts)).status,400);
  assert.equal((await fetch(base+'schedule-config',{...opts,headers:{...opts.headers,'x-csrf-token':readSession(token,secret).csrf}})).status,200);
 }finally{await new Promise(r=>server.close(r))}
});
test('notification routes derive identity and never fall back to unscoped support notices',async()=>{
 const {readSession}=await import('../core/auth.js');const seen=[];
 const notificationService={preferences:async x=>{seen.push(x);return {subscriptionExpiry:true,support:true,externalDelivery:false}},list:async x=>{seen.push(x);return {items:[],unreadCount:'0',truncated:false}},updatePreferences:async x=>{seen.push(x);return {quotaUsage:false}},acknowledge:async x=>{seen.push(x);return {ok:true}}};
 const supportService={notifications:async()=>{throw Error('legacy route must not be used')}};
 const server=createServer(createHandler({store:{getCustomer:async()=>user},redis:{incr:async()=>1,expire:async()=>true},ready:async()=>{},sessionKey:secret,origin:'https://example.test',notificationService,supportService}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/subscription/api/',token=createSession('42',secret),cookie='sp_session='+token;
 const scope={tenantId:'tenant-a',actorId:'42'},headers={cookie,origin:'https://example.test','content-type':'application/json','x-csrf-token':readSession(token,secret).csrf};
 try{
  assert.equal((await fetch(base+'notifications')).status,401);
  assert.equal((await fetch(base+'notifications?tenantId=foreign',{headers})).status,400);
  const pref=await (await fetch(base+'notification-preferences',{headers})).json();assert.equal(pref.support,true);assert.equal(pref.externalDelivery,false);assert.deepEqual(seen[0],scope);
  assert.equal((await fetch(base+'notifications',{headers})).status,200);assert.deepEqual(seen[1],scope);
  assert.equal((await fetch(base+'notification-preferences',{method:'POST',headers:{...headers,'x-csrf-token':'bad'},body:JSON.stringify({preferences:{quotaUsage:false}})})).status,400);
  assert.equal((await fetch(base+'notification-preferences',{method:'POST',headers,body:JSON.stringify({tenantId:'foreign',preferences:{quotaUsage:false}})})).status,400);
  assert.equal((await fetch(base+'notification-preferences',{method:'POST',headers,body:JSON.stringify({preferences:{quotaUsage:false}})})).status,200);assert.deepEqual(seen[2],{...scope,preferences:{quotaUsage:false}});
  assert.equal((await fetch(base+'notification-read',{method:'POST',headers,body:JSON.stringify({notificationId:'n1'})})).status,200);assert.deepEqual(seen[3],{...scope,notificationId:'n1'});
 }finally{await new Promise(r=>server.close(r))}
});
