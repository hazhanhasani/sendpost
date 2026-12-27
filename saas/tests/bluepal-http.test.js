import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHandler} from '../core/http.js';
import {createSession} from '../core/auth.js';
const origin='https://example.test',secret='s'.repeat(48);
const webUser={id:'w_123',tenantId:'tenant-a',role:'customer',displayName:'Fixture',locale:'fa',tenantName:'Fixture'};
const webSession={userId:webUser.id,tenantId:webUser.tenantId,csrf:'web-csrf',webUntil:'2026-12-29T00:00:00.000Z'};
test('BluePal routes are explicitly standalone web only, CSRF protected and owner-only for settings',async()=>{
 const seen=[];let role='super_admin';const owner={id:'owner',username:'Fixture',role:'super_admin'};
 const adminAuth={authenticate:async x=>x==='admin-token'?{...owner,role}:null,validCsrf:(_,x)=>x==='admin-csrf',csrfForToken:()=> 'admin-csrf'};
 const privateWeb={session:async x=>x==='web-token'?webSession:null};
 const store={getCustomer:async id=>id===webUser.id?webUser:id==='123'?{...webUser,id:'123'}:null};
 const redis={incr:async()=>1,expire:async()=>true};
 const bluepalService={admin:async(p,b)=>{seen.push({kind:'admin',role:p.role,action:b?.action});return {configured:false,enabled:false}},customer:async(s,b)=>{seen.push({kind:'customer',s,action:b?.action});if(b?.action==='verify')throw Object.assign(Error('raw-secret-never-return'),{code:'payment_pending'});return {enabled:false,catalog:[],orders:[]}}};
 const server=createServer(createHandler({store,redis,ready:async()=>{},sessionKey:secret,origin,privateWeb,adminAuth,adminApi:()=>{throw Error('wrong route')},bluepalService}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/subscription/api/';
 const web='__Host-sp_web=web-token',telegram='sp_session='+createSession('123',secret),admin='__Host-sp_admin=admin-token';
 const req=(path,cookie,b,csrf,from=origin)=>fetch(base+path,{method:b?'POST':'GET',headers:{cookie,origin:from,'content-type':'application/json','x-csrf-token':csrf??''},body:b?JSON.stringify(b):undefined});
 try{
  assert.equal((await req('bluepal','')).status,401);
  assert.equal((await req('bluepal',telegram)).status,403);
  const ts=await (await req('session',telegram)).json();assert.equal(ts.authMode,'telegram');
  const ws=await (await req('session',web)).json();assert.equal(ws.authMode,'web');assert.equal(ws.webUntil,webSession.webUntil);
  assert.equal((await req('bluepal?tenantId=foreign',web)).status,400);
  assert.equal((await req('bluepal',web,{action:'start'})).status,400);
  assert.equal((await req('bluepal',web,{action:'start'},'web-csrf','https://foreign.test')).status,403);
  assert.equal(seen.length,0);
  assert.equal((await req('bluepal',web)).status,200);assert.deepEqual(seen[0],{kind:'customer',s:{userId:webUser.id,tenantId:'tenant-a',authMode:'web'},action:undefined});
  const refused=await req('bluepal',web,{action:'verify',orderId:'x'},'web-csrf');assert.equal(refused.status,409);assert.deepEqual(await refused.json(),{error:'payment_pending'});
  assert.equal((await req('admin/bluepal',web)).status,403);
  role='finance_manager';assert.equal((await req('admin/bluepal',admin)).status,403);
  role='super_admin';assert.equal((await req('admin/bluepal',admin,{action:'configure'},'bad-csrf')).status,403);
  assert.equal((await req('admin/bluepal',admin)).status,200);
  assert.equal((await req('admin/bluepal',admin,{action:'set-price'},'admin-csrf')).status,200);
  assert.deepEqual(seen.slice(-2),[{kind:'admin',role:'super_admin',action:undefined},{kind:'admin',role:'super_admin',action:'set-price'}]);
 }finally{await new Promise(r=>server.close(r))}
});
test('unsigned provider webhook is a bounded hint and has no customer/admin session requirement',async()=>{
 const seen=[];let calls=0;
 const redis={eval:async()=>++calls};
 const bluepalService={webhook:async payload=>{seen.push(payload.invoice_id);return payload.event==='payment.completed'?{received:true}:null}};
 const server=createServer(createHandler({redis,bluepalService}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/subscription/bluepal/webhook';
 const post=(body,query='')=>fetch(url+query,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 try{
  const result=await post({event:'payment.completed',invoice_id:22});assert.equal(result.status,200);assert.deepEqual(await result.json(),{received:true});
  assert.equal((await post({event:'fake',invoice_id:22})).status,400);
  assert.equal((await post({event:'payment.completed',invoice_id:22,payer_name:'a'.repeat(9000)})).status,400);
  assert.equal((await post({event:'payment.completed',invoice_id:22},'?anything=1')).status,503);
  calls=120;assert.equal((await post({event:'payment.completed',invoice_id:22})).status,429);
  assert.deepEqual(seen,[22,22]);
 }finally{await new Promise(r=>server.close(r))}
});
