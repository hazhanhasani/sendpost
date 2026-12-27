
import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,canMutate,mutationPayload,submitMutation,normalizeSubscriptionAdmin} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const requestId='10000000-0000-4000-8000-000000000003',targetSubscriptionId='10000000-0000-4000-8000-000000000002',proposalId='10000000-0000-4000-8000-000000000001';
const base={action:'create',requestId,kind:'extension',tenantId:'tenant-fixture',targetSubscriptionId,durationDays:10,reason:'customer_support'};
test('subscription reads billing roles, create finance/owner only, review owner only',async()=>{
 for(const r of ['super_admin','administrator','finance_manager'])for(const section of ['admin-subscriptions','admin-plan-versions','admin-subscription-proposals'])assert.ok(getView(r,section));
 for(const r of ['customer','support_agent','content_moderator'])assert.equal(getView(r,'admin-subscriptions'),undefined);
 for(const r of ['super_admin','finance_manager'])assert.equal(canMutate('admin-subscription-proposals',auth(r)),true);
 assert.equal(canMutate('admin-subscription-proposals',auth('administrator')),false);
 await assert.rejects(submitMutation('admin-subscription-proposals',{action:'review',proposalId,decision:'approve'},auth('finance_manager'),()=>{throw Error('must not fetch')}));
});
test('staged create accepts exact kind-dependent bounded fields, rejects apply/execute',()=>{
 assert.deepEqual(mutationPayload('admin-subscription-proposals',base),base);
 for(const patch of [{requestId:'bad'},{tenantId:'../wrong'},{targetSubscriptionId:'bad'},{durationDays:3661},{kind:'grant'},{reason:'sensitive freeform note'},{executionEnabled:true},{action:'execute'}])assert.throws(()=>mutationPayload('admin-subscription-proposals',{...base,...patch}));
 const revoke={action:'create',requestId,kind:'revoke',tenantId:'tenant-fixture',targetSubscriptionId,reason:'policy_violation'};
 assert.deepEqual(mutationPayload('admin-subscription-proposals',revoke),revoke);
 assert.throws(()=>mutationPayload('admin-subscription-proposals',{...revoke,durationDays:1}));
 const trial={action:'create',requestId,kind:'trial',tenantId:'tenant-fixture',planId:'basic',planVersionId:'basic-v1',durationDays:7,reason:'trial_access'};
 assert.deepEqual(mutationPayload('admin-subscription-proposals',trial),trial);
});
test('proposals show real staged state and immutable terms but never secrets or synthetic payment',()=>{
 const p={proposalId,requestId,tenantId:'tenant-fixture',kind:'trial',reason:'trial_access',state:'approved_staged',executionEnabled:false,terms:{planId:'basic',planVersionId:'basic-v1',name:'Fixture',paidAmount:null,paidCurrency:null,proposedDurationDays:7,limits:{channels:1,posts:3,postTypes:['text'],secret:'never-show'}}};
 const rows=normalizeSubscriptionAdmin({items:[p,{...p,state:'active'}]},'admin-subscription-proposals').items;
 assert.equal(rows.length,1);assert.equal(rows[0].state,'approved_staged');assert.equal(rows[0].executionEnabled,false);assert.equal(rows[0].terms.paidAmount,null);assert.equal(JSON.stringify(rows).includes('never-show'),false);
});
test('confirmed staged API results only use fixed POST path and exact payloads',async()=>{
 await submitMutation('admin-subscription-proposals',base,auth('finance_manager'),async(url,opts)=>{assert.equal(url,'/subscription/api/admin/subscription-proposals');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),base);return new Response('{"ok":true}');});
 const review={action:'review',proposalId,decision:'reject'};
 assert.deepEqual(mutationPayload('admin-subscription-proposals',review),review);
 await submitMutation('admin-subscription-proposals',review,auth('super_admin'),async(url,opts)=>{assert.equal(url,'/subscription/api/admin/subscription-proposals');assert.deepEqual(JSON.parse(opts.body),review);return new Response('{"ok":true}');});
});