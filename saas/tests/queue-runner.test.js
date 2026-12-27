import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createQueueRunner} from '../queue/runner.js';
const fixtures=()=>{const seen=[],repo={reapExpired:async t=>seen.push(['reap',t]),duePage:async(t,{after})=>{seen.push(['due',t,after?.id]);return after?[]:[{id:'one',scheduledAt:'2026-01-01T00:00:00Z'},{id:'two',scheduledAt:'2026-01-01T00:00:01Z'}]}},publisher={run:async(t,id)=>seen.push(['send',t,id])},tenantPage=async after=>after==='b'?[]:after==='a'?['b']:['a'];return {seen,repo,publisher,tenantPage}};
test('queue worker disabled mode reaps pending leases only',async()=>{const f=fixtures(),r=createQueueRunner({...f,enabled:false,tenantBatch:1,jobBatch:2});await r.tick();assert.deepEqual(f.seen,[['reap','a']]);await r.tick();assert.deepEqual(f.seen,[['reap','a'],['reap','b']])});
test('tenant and due job cursors rotate beyond blocked earliest jobs',async()=>{const f=fixtures(),r=createQueueRunner({...f,enabled:true,tenantBatch:1,jobBatch:2});for(let i=0;i<5;i++)await r.tick();assert.ok(f.seen.some(x=>x[0]==='due'&&x[1]==='a'&&x[2]==='two'));assert.ok(f.seen.some(x=>x[0]==='send'&&x[1]==='b'));});
