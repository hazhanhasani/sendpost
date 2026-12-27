import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,api,canMutate,mutationPayload,submitMutation,fetchSupportMessages,normalizeSupport,normalizeNotifications,normalizeSupportMessages} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
test('support and notifications restrict read/write to proper roles',()=>{
 for(const r of ['super_admin','administrator','support_agent'])assert.equal(canMutate('admin-support',auth(r)),true);
 for(const r of ['customer','channel_manager','finance_manager','content_moderator'])assert.equal(canMutate('admin-support',auth(r)),false);
 for(const r of ['customer','channel_manager'])for(const section of ['support','support-reply','notification-read'])assert.equal(canMutate(section,auth(r)),true);
 for(const r of ['super_admin','administrator','support_agent','finance_manager'])assert.equal(getView(r,'notifications'),undefined);
});
test('support threads use fixed scope and strict IDs',async()=>{
 const ticket='fixture-ticket',tenant='fixture-tenant',message={id:'fixture-message',body:'Literal text',author_kind:'customer',created_at:new Date().toISOString()};
 const customer=async(url,opts)=>{assert.equal(url,'/subscription/api/support-messages?ticketId='+ticket);assert.equal(opts.method,'GET');return new Response(JSON.stringify({items:[message]}));};
 assert.deepEqual(await fetchSupportMessages(ticket,auth('customer'),null,customer),[message]);
 await assert.rejects(fetchSupportMessages(ticket+'&tenant=other',auth('customer'),null,customer));
 await assert.rejects(api('/subscription/api/support-messages?ticketId='+ticket+'&extra=yes',{},customer));
 await assert.rejects(fetchSupportMessages(ticket,auth('customer'),tenant,customer));
 const admin=async(url,opts)=>{assert.equal(url,'/subscription/api/admin/support');assert.equal(opts.method,'POST');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),{action:'messages',tenantId:tenant,ticketId:ticket});return new Response(JSON.stringify({ok:true,items:[message]}));};
 assert.deepEqual(await fetchSupportMessages(ticket,auth('support_agent'),tenant,admin),[message]);
});
test('support actions require exact payloads, bounded text and explicit closure',async()=>{
 const support={subject:'Question',text:'A useful question'};assert.deepEqual(mutationPayload('support',support),support);
 for(const patch of [{subject:'x'.repeat(161)},{subject:'two\nlines'},{text:'x'.repeat(2001)},{text:'bad\u0000'},{tenantId:'not allowed'}])assert.throws(()=>mutationPayload('support',{...support,...patch}));
 const reply={action:'reply',tenantId:'fixture-tenant',ticketId:'ticket-fixture',text:'Resolution',close:false};
 assert.deepEqual(mutationPayload('admin-support',reply),reply);assert.throws(()=>mutationPayload('admin-support',{...reply,close:undefined}));
 assert.throws(()=>mutationPayload('admin-support',{...reply,action:'messages'}));
 const notification={notificationId:'fixture-notification'};
 assert.deepEqual(mutationPayload('notifications',notification),notification);
 await submitMutation('notifications',notification,auth('customer'),async(url,opts)=>{assert.equal(url,'/subscription/api/notification-read');assert.deepEqual(JSON.parse(opts.body),notification);return new Response('{"ok":true}');});
});
test('support and notification rows allowlist fields and preserve unread state',()=>{
 const data={items:[{id:'ticket-fixture',subject:'Literal',state:'open',tenant_id:'fixture-tenant',secret:'private metadata',closed_at:null}]};
 assert.equal(JSON.stringify(normalizeSupport(data)).includes('fixture-tenant'),false);
 assert.equal(JSON.stringify(normalizeSupport(data,true)).includes('private metadata'),false);
 const n=normalizeNotifications({items:[{id:'notification-fixture',target_id:'ticket-fixture',kind:'support_reply',read_at:null,secret:'private metadata'}]});
 assert.equal(n.items[0].read_at,null);assert.equal(JSON.stringify(n).includes('private metadata'),false);
 assert.deepEqual(normalizeSupportMessages({items:[{id:'invalid',author_kind:'unknown',body:'text'}]}),[]);
});
