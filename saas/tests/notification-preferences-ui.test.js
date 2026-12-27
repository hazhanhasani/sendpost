
import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,canMutate,normalizeNotificationPreferences,normalizeNotifications,mutationPayload,submitMutation} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const prefs={subscriptionExpiry:true,quotaUsage:true,paymentEvents:true,support:true,externalDelivery:false,editable:{subscriptionExpiry:true,quotaUsage:true,paymentEvents:true}};
test('preference settings only authenticated customer roles; manager only quota',()=>{
 for(const r of ['customer','channel_manager'])assert.equal(canMutate('notification-preferences',auth(r)),true);
 for(const r of ['administrator','super_admin','finance_manager'])assert.equal(getView(r,'notification-preferences'),undefined);
 const owner=normalizeNotificationPreferences(prefs,'customer');assert.equal(owner.confirmed,true);assert.equal(owner.preferences.paymentEvents,true);assert.equal(owner.externalDelivery,false);
 const manager=normalizeNotificationPreferences(prefs,'channel_manager');assert.equal(manager.editable.quotaUsage,true);assert.equal(manager.editable.paymentEvents,false);assert.equal(manager.preferences.paymentEvents,null);
 assert.equal(normalizeNotificationPreferences({...prefs,externalDelivery:true},'customer').confirmed,false);
});
test('preferences exact boolean partial patch, no change support/external or actor/tenant',async()=>{
 const payload={preferences:{quotaUsage:false}};assert.deepEqual(mutationPayload('notification-preferences',payload),payload);
 for(const invalid of [{preferences:{}},{preferences:{quotaUsage:'false'}},{preferences:{support:false}},{preferences:{externalDelivery:true}},{preferences:{paymentEvents:true},tenantId:'other'}])assert.throws(()=>mutationPayload('notification-preferences',invalid));
 await assert.rejects(submitMutation('notification-preferences',{preferences:{paymentEvents:false}},auth('channel_manager'),()=>{throw Error('must not fetch')}));
 await submitMutation('notification-preferences',payload,auth('channel_manager'),async(url,opts)=>{assert.equal(url,'/subscription/api/notification-preferences');assert.deepEqual(JSON.parse(opts.body),payload);assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');return new Response('{"ok":true}');});
});
test('unified notices enforce manager finance privacy, preserve legacy support, exact quota details and server unread count',()=>{
 const date='2026-12-27T10:00:00.000Z',rows=[{id:'legacy',kind:'support_reply',target_id:'ticket',created_at:date,read_at:null},{id:'quota',kind:'quota_exhausted',targetId:'2026-12-27',createdAt:date,readAt:null,details:{quotaDay:'2026-12-27',cap:'3',published:'1',uncertain:'1',pending:'1',used:'3',secret:'never-show'}},{id:'pay',kind:'payment_confirmed',targetId:'order',createdAt:date,readAt:null,details:{currency:'XTR',amountXtr:'1',eventAt:date}}];
 const owner=normalizeNotifications({items:rows,unreadCount:'3',truncated:false},'customer');assert.equal(owner.items.length,3);assert.equal(owner.unreadCount,'3');assert.equal(owner.items[1].published,'1');assert.equal(owner.items[1].used,'3');assert.equal(JSON.stringify(owner).includes('never-show'),false);assert.equal(owner.items[2].amountXtr,'1');
 const manager=normalizeNotifications({items:rows,unreadCount:'2',truncated:false},'channel_manager');assert.equal(manager.items.length,2);assert.equal(manager.unreadCount,'2');assert.equal(manager.items[0].read_at,null);assert.ok(manager.items.every(r=>r.kind!=='payment_confirmed'));
});
