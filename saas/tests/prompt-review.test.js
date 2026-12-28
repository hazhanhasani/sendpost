import test from 'node:test';
import assert from 'node:assert/strict';
import {canMutate,getView,mutationPayload,submitMutation} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const create={action:'create_version',language:'ckb',topic:'poetry',scope:'global',content:'Write concise original poetry.'};
const activate={action:'activate_version',promptId:'prompt-123',versionId:'version-456'};
const review={sourceId:'src-123',tenantId:'tenant-456',decision:'approve',permissionNote:'Owner confirmed permission.'};
test('admin studio and source review enforce roles and CSRF',()=>{
 for(const role of ['super_admin','admin','content_moderator'])assert.equal(canMutate('admin-prompts',auth(role)),true);
 assert.equal(canMutate('admin-sources',auth('super_admin')),true);assert.equal(canMutate('admin-sources',auth('admin')),false);assert.equal(canMutate('admin-sources',auth('content_moderator')),false);
 for(const role of ['customer','channel_manager','finance_manager','support_agent']){
  assert.equal(canMutate('admin-prompts',auth(role)),false);assert.equal(canMutate('admin-sources',auth(role)),false);
 }
 assert.equal(canMutate('admin-sources',{user:{role:'super_admin'}}),false);
 assert.equal(getView('customer','admin-sources'),undefined);
 assert.equal(getView('super_admin','admin-sources').endpoint,'/subscription/api/admin/sources');
});
test('prompt create and version activation carry exact fields and reject malformed input',()=>{
 assert.deepEqual(mutationPayload('admin-prompts',create),create);
 assert.deepEqual(mutationPayload('admin-prompts',activate),activate);
 for(const bad of [{action:'run_ai'},{content:' '},{language:'invalid language!'},{topic:'../wrong'},{scope:'other'},{credential:'x'},{versionId:'extra'}])assert.throws(()=>mutationPayload('admin-prompts',{...create,...bad}));
 assert.throws(()=>mutationPayload('admin-prompts',{...activate,content:'changed'}));
 assert.throws(()=>mutationPayload('admin-prompts',{...activate,promptId:''}));
});
test('source owner review validates permission note, tenant/source identity and approved decisions',()=>{
 assert.deepEqual(mutationPayload('admin-sources',review),review);
 assert.deepEqual(mutationPayload('admin-sources',{...review,decision:'reject'}),{...review,decision:'reject'});
 for(const bad of [{decision:'enable'},{permissionNote:' '},{sourceId:''},{tenantId:''},{fetch:true}])assert.throws(()=>mutationPayload('admin-sources',{...review,...bad}));
});
test('studio and source POST use fixed paths and CSRF; no generation or scraping calls',async()=>{
 let calls=0;
 for(const [section,value] of [['admin-prompts',create],['admin-prompts',activate],['admin-sources',review]]){
  await submitMutation(section,value,auth('super_admin'),async(url,opts)=>{calls++;assert.equal(url,'/subscription/api/admin/'+section.slice(6));assert.equal(opts.credentials,'same-origin');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),value);return new Response('{"ok":true}',{status:200})});
 }
 await assert.rejects(submitMutation('admin-sources',review,auth('customer'),()=>{throw Error('must not fetch')}));
 assert.equal(calls,3);
});
test('customer scheduling only queues validated future text draft identifiers and a limited time window',async()=>{
 const {scheduleWindow}=await import('../web/dashboard.js');
 const scheduledAt=new Date(Date.now()+3600_000).toISOString(),expiresAt=new Date(Date.now()+7200_000).toISOString();
 const payload={postId:'draft-123',channelId:'-100123',scheduledAt,expiresAt};
 assert.deepEqual(mutationPayload('schedule',payload),payload);
 assert.throws(()=>mutationPayload('schedule',{...payload,expiresAt:scheduledAt}));
 assert.throws(()=>mutationPayload('schedule',{...payload,channelId:'invalid'}));
 assert.throws(()=>mutationPayload('schedule',{...payload,immediate:true}));
 assert.throws(()=>scheduleWindow('bad','bad'));
 assert.equal(canMutate('schedule',auth('customer')),true);
 assert.equal(canMutate('schedule',auth('super_admin')),false);
});
test('calendar cancellation submits only explicit selected job and confirmation for a customer',async()=>{
 const {mutationPayload,submitMutation,canMutate}=await import('../web/dashboard.js');
 const input={jobId:'a'.repeat(64),postId:'post-1',channelId:'-100123',confirm:true};
 const identity={user:{role:'customer'},csrfToken:'fixture-csrf'};
 assert.deepEqual(mutationPayload('schedule-cancel',input),input);assert.equal(canMutate('schedule-cancel',{user:{role:'super_admin'},csrfToken:'x'}),false);
 for(const patch of [{tenantId:'x'},{jobId:'wrong'},{confirm:false}])assert.throws(()=>mutationPayload('schedule-cancel',{...input,...patch}));
 const fetcher=async(url,opts)=>{assert.equal(url,'/subscription/api/schedule-cancel');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),input);return new Response(JSON.stringify({ok:true,state:'cancelled',jobId:input.jobId,duplicate:false}))};
 assert.equal((await submitMutation('schedule-cancel',input,identity,fetcher)).state,'cancelled');
 await assert.rejects(submitMutation('schedule-cancel',input,identity,async()=>new Response('{"ok":true}')));
});
test('a stale queue request cannot be displayed as successful after cancellation',async()=>{
 const {submitMutation}=await import('../web/dashboard.js');
 const request={postId:'p1',channelId:'-100123',scheduledAt:new Date(Date.now()+3600000).toISOString(),expiresAt:new Date(Date.now()+7200000).toISOString(),publicationConsent:true,publicationRevision:1,approvedBody:'Text'};
 const identity={user:{role:'customer'},csrfToken:'fixture'};
 for(const state of ['cancelled','sending','sent','uncertain','failed'])await assert.rejects(submitMutation('schedule',request,identity,async()=>Response.json({ok:true,jobId:'a'.repeat(64),state,duplicate:true})));
 assert.equal((await submitMutation('schedule',request,identity,async()=>Response.json({ok:true,jobId:'a'.repeat(64),state:'queued',duplicate:true}))).state,'queued');
});
