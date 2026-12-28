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
test('staged media bridge rejects unauthenticated or cross-scope data, serializes bounded request bytes, private downloads only',async()=>{
 const {readSession}=await import('../core/auth.js'),{createMediaHttpBridge}=await import('../core/media-http.js');const seen=[];
 const fixture={id:'11111111-1111-4111-8111-111111111111',filename:'note.txt',mime:'text/plain',kind:'document',size:3,rights:'owner_provided',createdAt:'2026-12-27T00:00:00.000Z'};
 let release;let gate=null;
 const service={customer:{upload:async(u,x)=>{seen.push({u,x});if(gate)await gate;return {ok:true,state:'completed',duplicate:false,requestId:x.requestId,asset:fixture,secret:'never-show'}},status:async(u,x)=>({ok:true,state:'reserved',requestId:x.requestId,duplicate:true}),cancel:async(u,x)=>({ok:true,state:'cancelled',requestId:x.requestId}),download:async(u,x)=>({ok:true,bytes:Buffer.from('abc'),headers:{'content-type':'application/octet-stream','content-disposition':"attachment; filename*=UTF-8''note.txt",'content-length':'3','cache-control':'private, no-store','x-content-type-options':'nosniff'}})}};
 const mediaBridge=createMediaHttpBridge({service,enabled:true,maxFileBytes:16});const server=createServer(createHandler({store:{getCustomer:async()=>user},redis:{incr:async()=>1,expire:async()=>true},ready:async()=>{},sessionKey:secret,origin:'https://example.test',mediaBridge}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/subscription/api/',token=createSession('42',secret),cookie='sp_session='+token;
 const headers={cookie,origin:'https://example.test','content-type':'application/json','x-csrf-token':readSession(token,secret).csrf};
 const upload={requestId:'upload-1',channelId:'-10012345',filename:'note.txt',mime:'text/plain',consent:true,rights:'owner_provided',evidence:'fixture',base64:'YWJj'};
 const post=(path,b,h=headers)=>fetch(base+path,{method:'POST',headers:h,body:JSON.stringify(b)});
 try{
  assert.equal((await post('media-upload',upload,{'content-type':'application/json',origin:'https://example.test'})).status,401);
  assert.equal((await post('media-upload',upload,{...headers,'x-csrf-token':'bad'})).status,400);
  assert.equal((await post('media-upload',upload,{...headers,origin:'https://other.test'})).status,403);
  for(const x of [{...upload,tenantId:'foreign'},{...upload,base64:'YW Jj'},{...upload,base64:Buffer.alloc(17).toString('base64')},{...upload,mime:'audio/mpeg'},{...upload,consent:false}])assert.equal((await post('media-upload',x)).status,400);
  assert.equal(seen.length,0);
  gate=new Promise(r=>release=r);const pending=post('media-upload',upload);for(let n=0;n<100&&seen.length===0;n++)await new Promise(r=>setTimeout(r,5));assert.equal(seen.length,1);assert.equal(seen[0].u.tenantId,'tenant-a');assert.ok(seen[0].x.bytes.equals(Buffer.from('abc')));
  assert.equal((await post('media-upload',{...upload,requestId:'upload-2'})).status,429);release();gate=null;
  const r=await pending;assert.equal(r.status,200);const json=await r.json();assert.equal(json.state,'completed');assert.equal(json.asset.id,fixture.id);assert.equal(JSON.stringify(json).includes('never-show'),false);assert.equal(JSON.stringify(json).includes('YWJj'),false);
  assert.equal((await fetch(base+'media-request?requestId=upload-1&tenantId=foreign',{headers})).status,400);
  assert.equal((await fetch(base+'media-request?requestId=upload-1',{headers})).status,200);
  assert.equal((await post('media-cancel',{requestId:'upload-1'})).status,200);
  const d=await fetch(base+'media-download?channelId=-10012345&assetId='+fixture.id,{headers});assert.equal(d.status,200);assert.equal(d.headers.get('cache-control'),'private, no-store');assert.equal(d.headers.get('content-type'),'application/octet-stream');assert.equal(await d.text(),'abc');
 }finally{release?.();await new Promise(r=>server.close(r))}
});
test('media bridge absent by default and never reads a body or creates real ingress',async()=>{
 const {readSession}=await import('../core/auth.js');const server=createServer(createHandler({store:{getCustomer:async()=>user},redis:{incr:async()=>1,expire:async()=>true},ready:async()=>{},sessionKey:secret,origin:'https://example.test'}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/subscription/api/',token=createSession('42',secret);
 try{const r=await fetch(base+'media-upload',{method:'POST',headers:{cookie:'sp_session='+token,origin:'https://example.test','x-csrf-token':readSession(token,secret).csrf,'content-type':'application/json'},body:'{}'});assert.equal(r.status,503)}finally{await new Promise(r=>server.close(r))}
});
test('staged Telegram receipt ingress requires verification and refuses unconfirmed acknowledgement',async()=>{
 const webSecret='fixture-dedicated-webhook-secret',seen=[];let outcome={status:'retry'},refund={status:'retry'};
 const bot={handleUpdate:async(u,ctx)=>{seen.push({kind:'receipt',updateId:u.update_id,verified:ctx.webhookSecret===webSecret});return outcome}};
 const receiptRecovery={acceptRefund:async({update,secret})=>{seen.push({kind:'refund',updateId:update.update_id,verified:secret===webSecret});return refund}};
 const server=createServer(createHandler({store:{},redis:{},ready:async()=>{},sessionKey:secret,origin:'https://example.test',bot,webhookSecret:webSecret,receiptRecovery}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/subscription/telegram';
 const post=(body,key=webSecret)=>fetch(url,{method:'POST',headers:{'content-type':'application/json','x-telegram-bot-api-secret-token':key},body:JSON.stringify(body)});
 const paid={update_id:111,message:{successful_payment:{fixture:true}}},refunded={update_id:112,message:{refunded_payment:{fixture:true}}};
 try{
  assert.equal((await post(paid,'invalid-secret')).status,401);assert.equal(seen.length,0);
  assert.equal((await post(paid)).status,503);assert.equal(seen[0].verified,true);
  outcome={status:'ignored'};assert.equal((await post(paid)).status,503);
  outcome={status:'payment_recorded'};assert.equal((await post(paid)).status,200);
  outcome={status:'duplicate'};assert.equal((await post(paid)).status,200);
  assert.equal((await post(refunded)).status,503);refund={status:'applied'};assert.equal((await post(refunded)).status,200);
  refund={status:'duplicate'};assert.equal((await post(refunded)).status,200);
  assert.ok(seen.every(x=>x.verified));
 }finally{await new Promise(r=>server.close(r))}
});
test('successful receipt cannot reach future bot without durable recovery configured',async()=>{
 let called=false;const server=createServer(createHandler({store:{},redis:{},ready:async()=>{},sessionKey:secret,origin:'https://example.test',bot:{handleUpdate:async()=>{called=true;return {status:'payment_recorded'}}},webhookSecret:'fixture-secret'}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));try{const r=await fetch('http://127.0.0.1:'+server.address().port+'/subscription/telegram',{method:'POST',headers:{'content-type':'application/json','x-telegram-bot-api-secret-token':'fixture-secret'},body:JSON.stringify({update_id:1,message:{successful_payment:{fixture:true}}})});assert.equal(r.status,503);assert.equal(called,false)}finally{await new Promise(r=>server.close(r))}
});

test('draft management route requires authenticated CSRF and uses authenticated tenant only',async()=>{
 const {readSession}=await import('../core/auth.js');const seen=[];
 const server=createServer(createHandler({store:{getCustomer:async()=>user},redis:{incr:async()=>1,expire:async()=>true},ready:async()=>{},sessionKey:secret,origin:'https://example.test',customerActions:async(u,section,input)=>{seen.push({tenant:u.tenantId,actor:u.id,section,input});return {ok:true}}}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/subscription/api/draft-manage',token=createSession('42',secret),cookie='sp_session='+token;
 const input={action:'edit',channelId:'-100123',postId:'d1',expectedBody:'Old',body:'New'},opts={method:'POST',headers:{cookie,origin:'https://example.test','content-type':'application/json'},body:JSON.stringify(input)};
 try{
  assert.equal((await fetch(url,{...opts,headers:{origin:'https://example.test','content-type':'application/json'}})).status,401);
  assert.equal((await fetch(url,opts)).status,400);assert.equal(seen.length,0);
  assert.equal((await fetch(url,{...opts,headers:{...opts.headers,'x-csrf-token':readSession(token,secret).csrf}})).status,200);
  assert.deepEqual(seen,[{tenant:'tenant-a',actor:'42',section:'draft-manage',input}]);
 }finally{await new Promise(r=>server.close(r))}
});
test('calendar cancellation requires a real session, CSRF, same-tenant binding and exact request even in maintenance',async()=>{
 const {readSession}=await import('../core/auth.js'),{createCustomerActions}=await import('../core/customer-actions.js');
 const seen=[],queue={cancel:async x=>{seen.push(x);return {ok:true,jobId:x.jobId,state:'cancelled',duplicate:false}}};
 const store={getCustomer:async()=>user,tenantQuery:async(tenant,sql,params)=>{assert.equal(tenant,user.tenantId);assert.deepEqual(params,[user.tenantId]);assert.match(sql,/saas_queue_jobs/);return {rows:[]}}};
 const server=createServer(createHandler({store,redis:{incr:async()=>1,expire:async()=>true},ready:async()=>{},sessionKey:secret,origin:'https://example.test',operations:{maintenance:async()=>true},customerActions:createCustomerActions(null,queue)}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/subscription/api/',token=createSession('42',secret),cookie='sp_session='+token;
 const x={jobId:'a'.repeat(64),postId:'p1',channelId:'-100123',confirm:true};
 const opts={method:'POST',headers:{cookie,origin:'https://example.test','content-type':'application/json','x-csrf-token':readSession(token,secret).csrf},body:JSON.stringify(x)};
 try{
  assert.equal((await fetch(base+'schedule-cancel',{...opts,headers:{origin:'https://example.test','content-type':'application/json'}})).status,401);
  assert.equal((await fetch(base+'schedule-cancel',{...opts,headers:{cookie,origin:'https://example.test','content-type':'application/json'}})).status,400);
  assert.equal((await fetch(base+'schedule-cancel',{...opts,body:JSON.stringify({...x,tenantId:'foreign'})})).status,400);
  assert.equal((await fetch(base+'schedule-cancel?tenantId=foreign',opts)).status,400);
  assert.equal((await fetch(base+'schedule?tenantId=foreign',{headers:{cookie}})).status,400);
  const list=await fetch(base+'schedule',{headers:{cookie}});assert.equal(list.status,200);
  assert.equal((await fetch(base+'schedule',{...opts})).status,503); // new queue still disabled in maintenance
  const result=await fetch(base+'schedule-cancel',opts);assert.equal(result.status,200);assert.equal((await result.json()).state,'cancelled');
  assert.deepEqual(seen,[{...x,tenantId:user.tenantId,actorId:user.id}]);
 }finally{await new Promise(r=>server.close(r))}
});
test('live member count requires authenticated exact CSRF POST and keeps private workspace restricted',async()=>{
 const {readSession}=await import('../core/auth.js');let seen=[];
 const memberAnalytics={observe:async(u,x)=>{seen.push({u,x});return {ok:true,scope:'telegram_member_count',channelId:x.channelId,count:0,observedAt:'2026-12-28T09:00:00.000Z'}}};
 const token=createSession('42',secret),cookie='sp_session='+token;
 const server=createServer(createHandler({store:{getCustomer:async()=>user},redis:{incr:async()=>1,expire:async()=>true},ready:async()=>{},sessionKey:secret,origin:'https://example.test',memberAnalytics,privateWeb:{session:async()=>({userId:'42',tenantId:'tenant-a',csrf:readSession(token,secret).csrf})}}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/subscription/api/channel-members';
 const headers={cookie,origin:'https://example.test','content-type':'application/json','x-csrf-token':readSession(token,secret).csrf},opts={method:'POST',headers,body:JSON.stringify({channelId:'-100123'})};
 try{
  assert.equal((await fetch(url,{...opts,headers:{...headers,cookie:''}})).status,401);
  assert.equal((await fetch(url,{headers:{cookie}})).status,405);
  assert.equal((await fetch(url,{...opts,headers:{...headers,'x-csrf-token':'bad'}})).status,400);
  assert.equal((await fetch(url+'?tenantId=foreign',opts)).status,400);
  assert.equal((await fetch(url,{...opts,headers:{...headers,cookie:'__Host-sp_web=fixture'}})).status,403);
  assert.equal(seen.length,0);
  const response=await fetch(url,opts);assert.equal(response.status,200);assert.equal((await response.json()).count,0);assert.deepEqual(seen,[{u:user,x:{channelId:'-100123'}}]);assert.equal(response.headers.get('cache-control'),'no-store');
 }finally{await new Promise(r=>server.close(r))}
});
