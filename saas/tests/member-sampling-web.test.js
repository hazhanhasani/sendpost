import test from 'node:test';
import assert from 'node:assert/strict';
import * as web from '../web/dashboard.js';
const identity={user:{role:'customer'},csrfToken:'fixture-csrf'},channelId='-100123';
const payload={ok:true,scope:'recorded_member_sampling',channelId,verified:true,eligible:true,enabled:false,revision:0,lastAttemptDay:null,lastResult:null,history:[{day:'2026-12-24',count:0,observedAt:'2026-12-24T11:00:00.000Z'},{day:'2026-12-28',count:8,observedAt:'2026-12-28T09:00:00.000Z'}],actorId:'private',token:'never-display'};
test('web member sampling reads exact scoped stored history without live lookup or writes',async()=>{
 const seen=[];assert.equal(typeof web.fetchMemberSampling,'function');
 const r=await web.fetchMemberSampling(channelId,identity,async(url,o)=>{seen.push({url,method:o.method});return new Response(JSON.stringify(payload));});
 assert.deepEqual(seen,[{url:'/subscription/api/member-sampling?channelId=-100123',method:'GET'}]);
 assert.equal(r.growth,8);assert.equal(r.history[0].count,0);assert.ok(!Object.hasOwn(r,'actorId'));assert.ok(!Object.hasOwn(r,'token'));
 await assert.rejects(web.fetchMemberSampling('-100123&tenantId=x',identity,()=>{throw Error('must not fetch')}));
 await assert.rejects(web.fetchMemberSampling(channelId,identity,async()=>new Response(JSON.stringify({...payload,channelId:'-100124'}))));
 await assert.rejects(web.fetchMemberSampling(channelId,identity,async()=>new Response(JSON.stringify({...payload,history:[payload.history[1],payload.history[0]]}))));
 await assert.rejects(web.api('/subscription/api/member-sampling?channelId=-100123',{method:'POST'},()=>{throw Error('must not fetch')}));
});
test('web toggle requires exact scope, a current revision, explicit confirmation and CSRF',async()=>{
 const seen=[],input={channelId,enabled:true,revision:0,confirm:true};
 assert.equal(typeof web.setMemberSampling,'function');
 const r=await web.setMemberSampling(input,identity,async(url,o)=>{seen.push({url,method:o.method,body:JSON.parse(o.body),csrf:o.headers['X-CSRF-Token']});return new Response(JSON.stringify({...payload,enabled:true,revision:1}));});
 assert.equal(r.enabled,true);assert.equal(r.revision,1);assert.deepEqual(seen,[{url:'/subscription/api/member-sampling',method:'POST',body:input,csrf:'fixture-csrf'}]);
 for(const x of [{...input,confirm:false},{...input,revision:-1},{...input,tenantId:'other'}])await assert.rejects(web.setMemberSampling(x,identity,()=>{throw Error('must not fetch')}));
 await assert.rejects(web.setMemberSampling(input,{user:{role:'administrator'},csrfToken:'fixture'},()=>{throw Error('must not fetch')}));
 await assert.rejects(web.setMemberSampling(input,identity,async()=>new Response(JSON.stringify(payload))));
});

test('web channel choices come from the scoped sampling endpoint and keep unverified active settings stoppable',async()=>{
 const seen=[],items=[{channelId,verified:true,enabled:false,title:'A'},{channelId:'-100124',verified:false,enabled:true,title:'B',actorId:'private'}];
 const r=await web.fetchMemberSamplingChannels(identity,async(url,o)=>{seen.push({url,method:o.method});return new Response(JSON.stringify({ok:true,scope:'recorded_member_sampling_channels',items}));});
 assert.deepEqual(seen,[{url:'/subscription/api/member-sampling',method:'GET'}]);
 assert.deepEqual(r,[{id:channelId,title:'A',verified:true,enabled:false},{id:'-100124',title:'B',verified:false,enabled:true}]);
 await assert.rejects(web.fetchMemberSamplingChannels(identity,async()=>new Response(JSON.stringify({ok:true,scope:'recorded_member_sampling_channels',items:[{...items[1],enabled:false}]}))));
});
