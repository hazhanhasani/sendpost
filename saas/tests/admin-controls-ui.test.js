import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,canMutate,mutationPayload,submitMutation,normalizeAdminUsers,normalizeAdminChannels} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const customer={action:'set_disabled',userId:'123456789',tenantId:'tenant-fixture',disabled:true,confirm:true};
const channel={action:'set_channel',tenantId:'tenant-fixture',channelId:'-100111',paused:true,timezone:'Asia/Tehran',quietStart:'00:00',quietEnd:'09:00',publicationMode:'approval',confirm:true};
test('admin access and channel mutations require administrator role, not read-only support/moderator',()=>{
 for(const r of ['super_admin','administrator','admin'])for(const section of ['admin-users','admin-channels'])assert.equal(canMutate(section,auth(r)),true);
 for(const r of ['support_agent','content_moderator','finance_manager','customer','channel_manager'])for(const section of ['admin-users','admin-channels'])assert.equal(canMutate(section,auth(r)),false);
 assert.ok(getView('support_agent','admin-users'));assert.ok(getView('content_moderator','admin-channels'));
});
test('admin access mutation exact identity and confirmation, no delete/plan actions',async()=>{
 assert.deepEqual(mutationPayload('admin-users',customer),customer);
 for(const patch of [{confirm:false},{action:'delete'},{userId:'admin'},{userId:'000123'},{tenantId:'../wrong'},{disabled:'true'},{planId:'free'}])assert.throws(()=>mutationPayload('admin-users',{...customer,...patch}));
 await submitMutation('admin-users',customer,auth('administrator'),async(url,opts)=>{assert.equal(url,'/subscription/api/admin/users');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),customer);return new Response('{"ok":true}');});
});
test('admin channel mutation restricts mode, timezone, quiet hours and selected IDs',async()=>{
 assert.deepEqual(mutationPayload('admin-channels',channel),channel);
 for(const patch of [{confirm:false},{paused:'false'},{publicationMode:'auto'},{publicationMode:'live'},{timezone:'invalid-zone'},{quietStart:'24:00'},{quietEnd:'9:00'},{channelId:'-123'},{tenantId:'bad&other'}])assert.throws(()=>mutationPayload('admin-channels',{...channel,...patch}));
 await submitMutation('admin-channels',channel,auth('super_admin'),async(url,opts)=>{assert.equal(url,'/subscription/api/admin/channels');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),channel);return new Response('{"ok":true}');});
});
test('central lists permit only declared metadata and preserve confirmed zero/false',()=>{
 const users=normalizeAdminUsers({items:[{id:'123456789',tenant_id:'tenant-fixture',display_name:'<img src=x>',role:'customer',locale:'fa',disabled:false,secret:'never-show'}]});
 assert.equal(users.items[0].disabled,false);assert.equal(users.items[0].display_name,'<img src=x>');assert.equal(JSON.stringify(users).includes('never-show'),false);
 const channels=normalizeAdminChannels({items:[{id:'-100111',tenant_id:'tenant-fixture',title:'Fixture',verified:true,paused:false,publication_mode:'approval',time_zone:'UTC',quiet_start:'00:00',quiet_end:'09:00',secret:'never-show'}]});
 assert.equal(channels.items[0].paused,false);assert.equal(JSON.stringify(channels).includes('never-show'),false);
});
