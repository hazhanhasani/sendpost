import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,canMutate,mutationPayload,submitMutation,normalizeSubscriptionAdmin} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const base={action:'grant',requestId:'10000000-0000-4000-8000-000000000003',tenantId:'tenant-fixture',customerId:'1234',planId:'basic',planVersionId:'basic-v1',durationDays:30,reason:'admin_grant',confirm:true};
test('manual subscriptions have an owner-only real action, strict payload and no financial fields',async()=>{
 assert.ok(getView('super_admin','admin-subscriptions'));
 assert.equal(canMutate('admin-subscriptions',auth('super_admin')),true);
 for(const role of ['administrator','finance_manager','customer','support_agent','content_moderator'])assert.equal(canMutate('admin-subscriptions',auth(role)),false);
 assert.deepEqual(mutationPayload('admin-subscriptions',base),base);
 for(const patch of [{requestId:'bad'},{customerId:'wrong'},{tenantId:'../wrong'},{confirm:false},{durationDays:0},{paidAmount:123},{amount:5},{reason:'sensitive freeform text'}])assert.throws(()=>mutationPayload('admin-subscriptions',{...base,...patch}));
 await submitMutation('admin-subscriptions',base,auth('super_admin'),async(url,opts)=>{assert.equal(url,'/subscription/api/admin/subscriptions');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),base);return new Response('{"ok":true}');});
 const grant={subscriptionId:base.requestId,tenantId:base.tenantId,planId:base.planId,planVersionId:base.planVersionId,durationDays:base.durationDays,source:'manual',status:'active',reason:'admin_grant',customerId:'1234',paidAmount:null,currency:null};
 const row=normalizeSubscriptionAdmin({items:[grant]},'admin-subscriptions').items[0];assert.equal(row.source,'manual');assert.equal(row.paidAmount,null);assert.equal(row.reason,'admin_grant');
});
