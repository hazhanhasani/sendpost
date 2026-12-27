import test from 'node:test';
import assert from 'node:assert/strict';
import {mutationPayload,submitMutation,canMutate} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const cap={dailyTokens:10,monthlyTokens:20,dailyMicrousd:30,monthlyMicrousd:40,concurrency:1};
const ai={allowedModelIds:['writer-model','editor-model'],tenant:{...cap},channel:{...cap},model:{...cap},maxOutputTokens:16,maxAttempts:2,maxChars:10,requiresSources:true};
const plan={planId:'basic',name:'Plan',amount:3,durationDays:1,limits:{channels:1,posts:1,postTypes:['text'],ai},active:false};
const model={id:'writer-model',providerId:'freemodel',roles:['writer'],priority:0,inputMicrousdPerMillionTokens:0,outputMicrousdPerMillionTokens:123,timeoutMs:1000,enabled:false};
const consent={channelId:'-100123',sourceId:'src-123',consent:true,rights:'license_verified',evidence:'Verified license',expiresAt:new Date(Date.now()+3600000).toISOString(),maxAgeHours:24};
test('AI caps are explicit, bounded, text-only and monthly caps cover daily caps',()=>{
 assert.deepEqual(mutationPayload('admin-plans',plan),plan);
 const invalid=[{allowedModelIds:[]},{allowedModelIds:['bad url']},{allowedModelIds:['same','same']},{tenant:{...cap,monthlyTokens:9}},{channel:{...cap,concurrency:0}},{model:{...cap,monthlyMicrousd:29}},{maxOutputTokens:4097},{maxAttempts:1},{maxChars:3001},{requiresSources:'true'},{providerKey:'secret'}];
 for(const patch of invalid)assert.throws(()=>mutationPayload('admin-plans',{...plan,limits:{...plan.limits,ai:{...ai,...patch}}}));
 assert.throws(()=>mutationPayload('admin-plans',{...plan,limits:{...plan.limits,postTypes:['video']}}));
 const nonAI={...plan,limits:{...plan.limits}};delete nonAI.limits.ai;assert.deepEqual(mutationPayload('admin-plans',nonAI),nonAI);
});
test('provider edit only super admin; exact integer prices/currency units and no API key or inference',async()=>{
 assert.equal(canMutate('admin-providers',auth('super_admin')),true);
 for(const role of ['admin','finance_manager','content_moderator','customer'])assert.equal(canMutate('admin-providers',auth(role)),false);
 assert.deepEqual(mutationPayload('admin-providers',model),model);
 for(const bad of [{providerId:'other'},{roles:['unknown']},{roles:['writer','writer']},{priority:100001},{inputMicrousdPerMillionTokens:1.5},{outputMicrousdPerMillionTokens:1e12+1},{timeoutMs:99},{enabled:'true'},{apiKey:'secret'}])assert.throws(()=>mutationPayload('admin-providers',{...model,...bad}));
 await submitMutation('admin-providers',model,auth('super_admin'),async(url,opts)=>{assert.equal(url,'/subscription/api/admin/providers');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),model);return new Response('{"ok":true}',{status:200})});
});
test('model selector only uses safe ID catalog rows with confirmed FreeModel provider',async()=>{
 const {modelChoices}=await import('../web/dashboard.js');
 const rows=[{id:'m1',provider_id:'freemodel',roles:'writer,editor',enabled:true},{id:'m1',provider_id:'freemodel',roles:'writer',enabled:false},{id:'not valid',provider_id:'freemodel'},{id:'m2',provider_id:'unknown'},{id:'m3',provider_id:'freemodel',roles:'editor',enabled:false}];
 assert.deepEqual(modelChoices({items:rows}).map(x=>x.id),['m1','m3']);
});
test('source consent and revocation are customer-scoped; explicit rights, expiry and evidence required',async()=>{
 assert.equal(canMutate('source-consent',auth('customer')),true);assert.equal(canMutate('source-revoke',auth('channel_manager')),true);assert.equal(canMutate('source-consent',auth('super_admin')),false);
 assert.deepEqual(mutationPayload('source-consent',consent),consent);
 for(const bad of [{consent:false},{rights:'reuse'},{evidence:''},{evidence:'x'.repeat(401)},{expiresAt:new Date(Date.now()-1000).toISOString()},{expiresAt:new Date(Date.now()+91*86400000).toISOString()},{maxAgeHours:721},{maxAgeHours:0},{enabled:true}])assert.throws(()=>mutationPayload('source-consent',{...consent,...bad}));
 const revoke={channelId:consent.channelId,sourceId:consent.sourceId};assert.deepEqual(mutationPayload('source-revoke',revoke),revoke);
 assert.throws(()=>mutationPayload('source-revoke',{...revoke,decision:'approve'}));
 for(const [section,value] of [['source-consent',consent],['source-revoke',revoke]])await submitMutation(section,value,auth('customer'),async(url,opts)=>{assert.equal(url,'/subscription/api/'+section);assert.deepEqual(JSON.parse(opts.body),value);assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');return new Response('{"ok":true}',{status:200})});
});
