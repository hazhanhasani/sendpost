
import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,api,canMutate,mutationPayload,submitMutation,normalizeSourceQuality,fetchSourceQuality} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const body={channelId:'-100111',sourceId:'src-fixture',revision:1,consent:true,text:'Authorized fixture',publishedAt:new Date(Date.now()-1000).toISOString(),attribution:'Fixture author'};
test('source yield reads own scoped channel, customer roles only',async()=>{
 for(const r of ['super_admin','administrator','content_moderator','finance_manager']){assert.equal(getView(r,'source-quality'),undefined);assert.equal(canMutate('source-supplied',auth(r)),false);}
 const rows=await fetchSourceQuality('-100111',auth('channel_manager'),async(url,opts)=>{assert.equal(url,'/subscription/api/source-quality?channelId=-100111');assert.equal(opts.method,'GET');return new Response('{"ok":true,"sources":[]}');});
 assert.deepEqual(rows,[]);
 await assert.rejects(fetchSourceQuality('-100111&tenant=other',auth('customer'),()=>{throw Error('must not fetch')}));
 await assert.rejects(api('/subscription/api/source-quality?channelId=-100111',{method:'POST'},()=>{throw Error('must not fetch')}));
});
test('source yield allowlists real metadata, no invented truth score/body/URI',()=>{
 const rows=normalizeSourceQuality({ok:true,sources:[{sourceId:'src',kind:'telegram',rights:'owner_provided',revision:2,freshCount:0,latestPublishedAt:null,lastAttemptAt:null,truthScore:100,body:'never-show',uri:'never-show'}]});
 assert.equal(rows[0].freshCount,0);assert.equal(rows[0].latestPublishedAt,null);assert.equal(JSON.stringify(rows).includes('never-show'),false);assert.equal(Object.hasOwn(rows[0],'truthScore'),false);
 assert.throws(()=>normalizeSourceQuality({ok:false,sources:[]}));
});
test('supplied source sample requires exact current revision, consent, attribution, bounded UTF-8 bytes and time',async()=>{
 assert.deepEqual(mutationPayload('source-supplied',body),body);
 for(const patch of [{revision:0},{consent:false},{sourceId:'../wrong'},{text:'é'.repeat(32769)},{attribution:'x'.repeat(201)},{publishedAt:new Date(Date.now()+360000).toISOString()},{tenantId:'other'}])assert.throws(()=>mutationPayload('source-supplied',{...body,...patch}));
 const result=await submitMutation('source-supplied',body,auth('customer'),async(url,opts)=>{assert.equal(url,'/subscription/api/source-supplied');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),body);return new Response('{"ok":true,"inserted":1,"duplicates":0,"body":"never"}');});
 assert.deepEqual(result,{ok:true,inserted:1,duplicates:0,skipped:null});
});