import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHandler} from '../core/http.js';
import {createAdminAuth} from '../admin/auth.js';
import {createSession,readSession} from '../core/auth.js';
const origin='https://example.test',key='fixture-session-key-1234567890123456',adminToken='a'.repeat(43),user={id:'1234',tenantId:'tenant-fixture',role:'customer'};
test('owner media setup uses MFA session, exact CSRF and same-origin; customer status scoped',async t=>{
 const secret=Buffer.alloc(32,7),auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:'11111111-1111-4111-8111-111111111111',username:'owner',role:'super_admin'})})},{masterKey:secret});
 const seen=[],runtime={admin:async(p,method,input)=>{seen.push({role:p.role,method,input});return {status:200,body:{ok:true,state:'disabled'}}},customerStatus:async u=>{seen.push({tenantId:u.tenantId,id:u.id});return {enabled:false,items:[],code:'media_storage_unavailable'}}};
 const server=createServer(createHandler({mediaRuntime:runtime,store:{getCustomer:async()=>user},redis:{incr:async()=>1,expire:async()=>true},ready:async()=>{},sessionKey:key,origin,adminAuth:auth,adminApi:()=>{throw Error('wrong route')}}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const base='http://127.0.0.1:'+server.address().port+'/subscription/api/',adminCookie='__Host-sp_admin='+adminToken,csrf=auth.csrfForToken(adminToken);
 assert.equal((await fetch(base+'admin/media-storage')).status,401);assert.equal((await fetch(base+'admin/media-storage',{headers:{cookie:adminCookie}})).status,200);
 const post=(headers,input)=>fetch(base+'admin/media-storage',{method:'POST',headers:{cookie:adminCookie,origin,'content-type':'application/json',...headers},body:JSON.stringify(input)});
 assert.equal((await post({'x-csrf-token':'invalid'},{action:'enable',confirm:true})).status,403);assert.equal((await post({origin:'https://evil.test','x-csrf-token':csrf},{action:'enable',confirm:true})).status,403);assert.equal((await post({'x-csrf-token':csrf,'X-Sendpost-Workspace':'telegram'},{action:'enable',confirm:true})).status,403);
 assert.equal((await post({'x-csrf-token':csrf},{action:'verify',confirm:true})).status,200);assert.deepEqual(seen.at(-1),{role:'super_admin',method:'POST',input:{action:'verify',confirm:true}});
 const token=createSession(user.id,key),cookie='sp_session='+token;assert.equal((await fetch(base+'admin/media-storage',{headers:{cookie}})).status,403);const status=await fetch(base+'media',{headers:{cookie}});assert.equal(status.status,200);assert.deepEqual(seen.at(-1),{tenantId:user.tenantId,id:user.id});assert.deepEqual(await status.json(),{enabled:false,items:[],code:'media_storage_unavailable'});
});
