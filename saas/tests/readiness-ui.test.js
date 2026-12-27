import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,api,canMutate,mutationPayload,submitMutation,normalizeBotHealth,botHealthActions,normalizeDraftGeneration,fetchGenerationStatus,generateDraft} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const healthy={configured:true,botId:'123456789',username:'fixture_bot',configRevision:1,state:'configured_unverified',secretConfigured:true,expectedWebhook:'https://example.com/subscription/telegram',observedWebhook:'unknown',admissionEnabled:false,webhookRegistrationEnabled:false,certified:false};
test('bot readiness owner-only and observed safe state constrains explicit controls',()=>{
 for(const r of ['customer','administrator','content_moderator','finance_manager','support_agent']){assert.equal(canMutate('admin-bot-health',auth(r)),false);assert.equal(getView(r,'admin-bot-health'),undefined);}
 assert.equal(canMutate('admin-bot-health',auth('super_admin')),true);
 const row=normalizeBotHealth({items:[{...healthy,token:'never_render',providerError:'never_render'}],columns:[{key:'token'}]}).items[0];
 assert.equal(JSON.stringify(row).includes('never_render'),false);
 assert.deepEqual(botHealthActions(row),['verify','suspend']);
 assert.deepEqual(botHealthActions({...row,secretConfigured:false,state:'secret_missing'}),['suspend']);
 assert.deepEqual(botHealthActions({...row,state:'checking'}),['suspend']);
 assert.deepEqual(botHealthActions({...row,state:'suspended'}),[]);
 assert.deepEqual(botHealthActions({...row,admissionEnabled:true}),[]);
 assert.deepEqual(botHealthActions({...row,configured:false}),[]);
});
test('bot readiness only exact confirmed observational or sticky suspend actions',async()=>{
 for(const action of ['verify','suspend']){
  assert.deepEqual(mutationPayload('admin-bot-health',{action,confirm:true}),{action,confirm:true});
  await submitMutation('admin-bot-health',{action,confirm:true},auth('super_admin'),async(url,opts)=>{assert.equal(url,'/subscription/api/admin/bot-health');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),{action,confirm:true});return new Response('{"ok":true}');});
 }
 for(const body of [{action:'verify',confirm:false},{action:'setWebhook',confirm:true},{action:'verify',confirm:true,secret:'fixture'}])assert.throws(()=>mutationPayload('admin-bot-health',body));
});
test('generation disabled by default; even helper cannot submit if capability missing',async()=>{
 const input={channelId:'-100111',requestId:'fixture-request'};
 for(const value of [false,undefined,null,'true'])await assert.rejects(generateDraft(input,auth('customer'),value,()=>{throw Error('must not fetch')}));
 await assert.rejects(submitMutation('draft-generate',input,auth('customer'),()=>{throw Error('must not fetch')}));
 assert.equal(normalizeDraftGeneration({}).enabled,false);
 assert.equal(normalizeDraftGeneration({enabled:'true'}).enabled,false);
 const row={...input,enabled:false,state:'completed',postId:'fixture-post',rawBody:'never_render',preview:'never_render',duplicate:true};
 const out=normalizeDraftGeneration(row);assert.equal(out.items[0].postId,'fixture-post');assert.equal(out.items[0].duplicate,true);assert.equal(JSON.stringify(out).includes('never_render'),false);
});
test('scoped request status may be read disabled; only exact confirmed generation accepted',async()=>{
 const input={channelId:'-100111',requestId:'fixture-request'},expected={requestId:input.requestId,enabled:false,state:'completed',postId:'fixture-post'};
 const row=await fetchGenerationStatus(input.requestId,auth('customer'),async(url,opts)=>{assert.equal(url,'/subscription/api/draft-generation?requestId=fixture-request');assert.equal(opts.method,'GET');return new Response(JSON.stringify(expected));});
 assert.equal(row.items[0].requestId,input.requestId);assert.equal(row.items[0].postId,'fixture-post');
 await assert.rejects(fetchGenerationStatus('fixture-request&tenant=other',auth('customer'),()=>{throw Error('must not fetch')}));
 await assert.rejects(api('/subscription/api/draft-generation?requestId=fixture-request',{method:'POST'},()=>{throw Error('must not fetch')}));
 const result=await generateDraft(input,auth('customer'),true,async(url,opts)=>{assert.equal(url,'/subscription/api/draft-generate');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),input);return new Response(JSON.stringify({ok:true,...expected}));});
 assert.equal(result.items[0].postId,'fixture-post');
 await assert.rejects(generateDraft(input,auth('customer'),true,async()=>new Response('{"ok":true,"requestId":"other"}')));
});
