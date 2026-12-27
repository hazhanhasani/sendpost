import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHandler} from '../core/http.js';
import {createSession} from '../core/auth.js';
const origin='https://example.test',secret='s'.repeat(48);
test('AI runtime owner endpoint requires MFA super-admin, same origin and CSRF; customer availability is scoped',async()=>{
 let role='super_admin';const seen=[];
 const adminAuth={authenticate:async x=>x==='admin-token'?{id:'owner',role}:null,validCsrf:(_,x)=>x==='admin-csrf'};
 const redis={incr:async()=>1,expire:async()=>{}};
 const store={getCustomer:async()=>({id:'42',tenantId:'tenant-fixture',role:'customer'})};
 const aiAdmission={status:async p=>{seen.push(['status',p.role]);return {enabled:false}},mutate:async(p,b)=>{seen.push(['mutate',p.role,b]);return {enabled:true}}};
 const draftSubsystem={customer:{availability:async u=>{seen.push(['availability',u.tenantId]);return {enabled:true}}}};
 const server=createServer(createHandler({store,redis,ready:async()=>{},sessionKey:secret,origin,adminAuth,adminApi:()=>{throw Error('wrong route')},aiAdmission,draftSubsystem}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/subscription/api/',admin='__Host-sp_admin=admin-token',customer='sp_session='+createSession('42',secret);
 const req=(cookie,body,csrf,from=origin)=>fetch(base+'admin/ai-runtime',{method:body?'POST':'GET',headers:{cookie,origin:from,'content-type':'application/json','x-csrf-token':csrf??''},body:body?JSON.stringify(body):undefined});
 try{
  assert.equal((await req(customer)).status,403);role='administrator';assert.equal((await req(admin)).status,403);role='super_admin';
  assert.equal((await req(admin,{action:'activate'},'wrong')).status,403);assert.equal((await req(admin,{action:'activate'},'admin-csrf','https://foreign.test')).status,403);assert.equal(seen.length,0);
  assert.equal((await req(admin)).status,200);assert.equal((await req(admin,{action:'activate'},'admin-csrf')).status,200);
  assert.deepEqual(await (await fetch(base+'draft-generation',{headers:{cookie:customer}})).json(),{enabled:true,items:[]});
  assert.deepEqual(seen,[['status','super_admin'],['mutate','super_admin',{action:'activate'}],['availability','tenant-fixture']]);
 }finally{await new Promise(r=>server.close(r))}
});
