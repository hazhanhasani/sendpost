import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,api,canMutate,mutationPayload,submitMutation,fetchProfileSamples,normalizeSamples} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const sample={channelId:'-100111',text:'Original fixture text',consent:true,rights:'owner_provided',evidence:'I own this fixture',expiresAt:new Date(Date.now()+3600000).toISOString()};
test('only customer roles can view, list and mutate style samples',async()=>{
 for(const r of ['super_admin','administrator','content_moderator','finance_manager']){assert.equal(canMutate('profile-samples',auth(r)),false);assert.equal(getView(r,'profile-samples'),undefined);await assert.rejects(fetchProfileSamples('-100111',auth(r),()=>{throw Error('must not fetch')}));}
 for(const r of ['customer','channel_manager'])assert.equal(canMutate('profile-samples',auth(r)),true);
 assert.equal(getView('customer','profile-samples').endpoint,'/subscription/api/profiles');
 const fetcher=async(url,opts)=>{assert.equal(url,'/subscription/api/profile-samples?channelId=-100111');assert.equal(opts.method,'GET');assert.equal(opts.credentials,'same-origin');return new Response('{"items":[]}');};
 assert.deepEqual(await fetchProfileSamples('-100111',auth('customer'),fetcher),[]);
 await assert.rejects(fetchProfileSamples('-100111&tenantId=other',auth('customer'),fetcher));
 await assert.rejects(api('/subscription/api/profile-samples?channelId=-100111&tenantId=other',{},fetcher));
 await assert.rejects(api('/subscription/api/profile-samples?channelId=-100111',{method:'POST'},fetcher));
});
test('sample consent, rights, expiry and strict text bounds are required',()=>{
 assert.deepEqual(mutationPayload('profile-samples',sample),sample);
 for(const patch of [{channelId:'-100111&x'},{consent:false},{rights:'public_reference'},{text:'x'.repeat(2001)},{text:'bad\u0000'},{evidence:'x'.repeat(401)},{attribution:'x'.repeat(201)},{expiresAt:new Date(Date.now()+91*86400000).toISOString()},{tenantId:'other'},{evidence:'bad\nline'}])assert.throws(()=>mutationPayload('profile-samples',{...sample,...patch}));
 assert.deepEqual(mutationPayload('profile-sample-revoke',{channelId:sample.channelId,sampleId:'sample-fixture'}),{channelId:sample.channelId,sampleId:'sample-fixture'});
 assert.throws(()=>mutationPayload('profile-sample-revoke',{channelId:sample.channelId,sampleId:'../wrong'}));
});
test('only safe metadata appears; expired and invalid rights samples excluded',()=>{
 const row={id:'fixture',text:'<b>literal</b>',rights:'owner_provided',expiresAt:sample.expiresAt,createdAt:new Date().toISOString(),attribution:'Fixture author',evidence:'private evidence'};
 const rows=normalizeSamples({items:[row,{...row,id:'expired',expiresAt:new Date(0).toISOString()},{...row,id:'invalid',rights:'public_reference'},row]});
 assert.equal(rows.length,1);assert.equal(rows[0].text,row.text);assert.equal(Object.hasOwn(rows[0],'evidence'),false);
});
test('sample mutations send same-origin CSRF and only report confirmed success',async()=>{
 const fetcher=async(url,opts)=>{assert.equal(url,'/subscription/api/profile-samples');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),sample);return new Response('{"ok":true,"text":"not returned"}');};
 assert.deepEqual(await submitMutation('profile-samples',sample,auth('customer'),fetcher),{ok:true});
 await assert.rejects(submitMutation('profile-samples',sample,auth('super_admin'),()=>{throw Error('must not fetch')}));
 await assert.rejects(submitMutation('profile-samples',sample,auth('customer'),async()=>new Response('{"ok":false}')));
});
