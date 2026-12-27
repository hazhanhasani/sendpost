
import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,canMutate,mutationPayload,submitMutation,normalizeProviderCatalog,inspectProviderCatalog} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const input={providerId:'freemodel',expectedRevision:4,confirm:true};
const payload={ok:true,providerId:'freemodel',revision:4,observedAt:'2026-12-27T10:00:00.000Z',catalogVerified:true,inferenceVerified:false,models:[{id:'fixture-model',type:'chat',contextWindow:32000,inputMicrousdPerMillionTokens:0,outputMicrousdPerMillionTokens:null,capabilities:['tools','streaming'],token:'never-show'}]};
test('owner-only inspection view reads actual credential metadata, no auto-call on navigation',()=>{
 assert.equal(getView('super_admin','admin-provider-catalog').endpoint,'/subscription/api/admin/provider-credential');
 for(const r of ['administrator','finance_manager','content_moderator','support_agent','customer']){assert.equal(getView(r,'admin-provider-catalog'),undefined);assert.equal(canMutate('admin-provider-catalog',auth(r)),false);}
});
test('inspection strict current revision, explicit confirmation and no inference/activation fields',async()=>{
 assert.deepEqual(mutationPayload('admin-provider-catalog',input),input);
 for(const patch of [{expectedRevision:0},{confirm:false},{providerId:'other'},{runInference:true},{enable:true},{token:'secret'}])assert.throws(()=>mutationPayload('admin-provider-catalog',{...input,...patch}));
 await assert.rejects(submitMutation('admin-provider-catalog',input,auth('super_admin'),()=>{throw Error('must not fetch')}));
 await assert.rejects(inspectProviderCatalog(input,auth('administrator'),()=>{throw Error('must not fetch')}));
 const result=await inspectProviderCatalog(input,auth('super_admin'),async(url,opts)=>{assert.equal(url,'/subscription/api/admin/provider-catalog');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),input);return new Response(JSON.stringify(payload));});assert.equal(result.inferenceVerified,false);assert.equal(result.models[0].inputMicrousdPerMillionTokens,0);assert.equal(result.models[0].outputMicrousdPerMillionTokens,null);
});
test('catalog only exact verified observed state, missing rates unavailable and safe metadata',()=>{
 const result=normalizeProviderCatalog({...payload,models:[payload.models[0],{id:'other',type:'not-valid',contextWindow:-1,inputMicrousdPerMillionTokens:'99',outputMicrousdPerMillionTokens:-1,capabilities:['web_search','never-show']}]},4);
 assert.equal(JSON.stringify(result).includes('never-show'),false);assert.equal(result.models[1].type,null);assert.equal(result.models[1].inputMicrousdPerMillionTokens,null);assert.equal(result.models[1].outputMicrousdPerMillionTokens,null);assert.deepEqual(result.models[1].capabilities,['web_search']);
 for(const patch of [{revision:3},{inferenceVerified:true},{catalogVerified:false},{observedAt:'invalid'}])assert.throws(()=>normalizeProviderCatalog({...payload,...patch},4));
});
