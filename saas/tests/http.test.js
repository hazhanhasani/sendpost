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
