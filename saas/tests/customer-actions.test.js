import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateAction} from '../core/customer-actions.js';
test('channel settings prohibit auto-live and invalid timezones',()=>{assert.equal(validateAction('channels',{channelId:'-100123',paused:false,timezone:'Asia/Tehran',quietStart:'00:00',quietEnd:'09:00',publicationMode:'draft'}).channelId,'-100123');assert.throws(()=>validateAction('channels',{channelId:'-100123',paused:false,timezone:'invalid',quietStart:'00:00',quietEnd:'09:00',publicationMode:'automatic'}));});
test('source references remain unapproved and unsafe URL forms rejected',()=>{assert.equal(validateAction('sources',{channelId:'-100123',kind:'rss',uri:'https://example.com/rss',permission:'pending'}).permission,'pending');for(const uri of ['file:///etc/passwd','http://example.test','https://user:pass@example.test','https://127.0.0.1/x','https://localhost'])assert.throws(()=>validateAction('sources',{channelId:'-100123',kind:'rss',uri,permission:'pending'}));assert.throws(()=>validateAction('sources',{channelId:'-100123',kind:'rss',uri:'https://example.test',permission:'authorized'}))});
test('draft and support payloads enforce bounds and no arbitrary tenant',()=>{assert.deepEqual(validateAction('drafts',{channelId:'-100123',body:' original draft ',tenantId:'evil'}),{channelId:'-100123',body:'original draft'});assert.throws(()=>validateAction('drafts',{channelId:'-100123',body:'x'.repeat(5000)}));assert.throws(()=>validateAction('support',{subject:''}));assert.throws(()=>validateAction('settings',{locale:'other'}))});
test('customer schedule accepts only explicit text draft approval fields and future ISO instants',()=>{
 const input={postId:'post-1',channelId:'-100123',scheduledAt:'2026-12-27T15:00:00Z',expiresAt:'2026-12-27T16:00:00Z'};
 assert.deepEqual(validateAction('schedule',input),input);
 assert.throws(()=>validateAction('schedule',{...input,mode:'automatic'}));
 assert.throws(()=>validateAction('schedule',{...input,expiresAt:input.scheduledAt}));
});
test('source consent and revocation bind authenticated tenant and actor and never fetch',async()=>{
 const {createCustomerActions}=await import('../core/customer-actions.js');
 const u={tenantId:'tenant-safe',id:'1234'},input={channelId:'-100123',sourceId:'src-1',consent:true,rights:'license_verified',evidence:'Written permission',expiresAt:'2026-12-29T12:00:00Z',maxAgeHours:24};
 const source={approve:async x=>{assert.deepEqual(x,{...input,tenantId:u.tenantId,actorId:u.id});return {sourceId:x.sourceId}},revoke:async x=>{assert.deepEqual(x,{channelId:input.channelId,sourceId:input.sourceId,tenantId:u.tenantId,actorId:u.id});return true}};
 const action=createCustomerActions(null,null,source);
 assert.deepEqual(await action(u,'source-consent',input),{ok:true});
 await assert.rejects(action(u,'source-consent',{...input,tenantId:'evil'}));
 assert.deepEqual(await action(u,'source-revoke',{channelId:input.channelId,sourceId:input.sourceId}),{ok:true});
});
test('profile updates bind session scope and sample controls reject injected tenant',async()=>{
 const {createCustomerActions}=await import('../core/customer-actions.js');
 const u={tenantId:'tenant-safe',id:'1234'};
 const body={channelId:'-100123',expectedRevision:0,profile:{language:'ckb',topic:'culture',style:'friendly',minChars:20,maxChars:100,emojiPolicy:'none',emojis:[],hashtags:[],signature:'',types:['text']}};
 const svc={update:async x=>{assert.equal(x.tenantId,u.tenantId);assert.equal(x.actorId,u.id);assert.equal(x.expectedRevision,0);return {ok:true,revision:1}}};
 const act=createCustomerActions(null,null,null,svc);
 assert.equal((await act(u,'profiles',body)).revision,1);
 await assert.rejects(act(u,'profiles',{...body,tenantId:'other'}));
});
test('source references containing credential material are rejected before storage',()=>{
 for(const uri of ['https://example.com/feed?token=abc','https://example.com/bot123:aBc','https://example.com/feed#secret','https://example.com/feed?api_key=x'])
 assert.throws(()=>validateAction('sources',{channelId:'-100123',kind:'rss',uri,permission:'pending'}));
 assert.throws(()=>validateAction('sources',{channelId:'-100123',kind:'telegram',uri:'https://t.me/+PrivateInvite',permission:'pending'}));
});
test('support actions bind verified session scope and reject unknown fields',async()=>{
 const {createCustomerActions}=await import('../core/customer-actions.js');
 const u={tenantId:'tenant-safe',id:'1234'};
 const svc={open:async x=>{assert.deepEqual(x,{tenantId:'tenant-safe',actorId:'1234',subject:'Help',text:'Question'});return {ok:true,ticketId:'t1'}},reply:async x=>{assert.equal(x.tenantId,u.tenantId);return {ok:true}},acknowledge:async x=>{assert.equal(x.actorId,u.id);return {ok:true}}};
 const action=createCustomerActions(null,null,null,null,svc);
 assert.equal((await action(u,'support',{subject:'Help',text:'Question'})).ticketId,'t1');
 await assert.rejects(action(u,'support',{subject:'Help',text:'Question',tenantId:'evil'}));
 assert.equal((await action(u,'support-reply',{ticketId:'t1',text:'Reply'})).ok,true);
 assert.equal((await action(u,'notification-read',{notificationId:'n1'})).ok,true);
});

test('draft edit and discard require exact expected content and reject injected scope',()=>{
 const edit={action:'edit',channelId:'-100123',postId:'draft-1',expectedBody:'Original',body:' Revised '};
 assert.deepEqual(validateAction('draft-manage',edit),{...edit,body:'Revised'});
 for(const patch of [{tenantId:'foreign'},{postId:'bad id'},{expectedBody:''},{body:' '},{action:'publish'}])assert.throws(()=>validateAction('draft-manage',{...edit,...patch}));
 const discard={action:'discard',channelId:'-100123',postId:'draft-1',expectedBody:'Original',confirm:true};
 assert.deepEqual(validateAction('draft-manage',discard),discard);assert.throws(()=>validateAction('draft-manage',{...discard,confirm:false}));
});
test('cancel queued publication binds session tenant and actor and requires exact confirmation',async()=>{
 const {createCustomerActions}=await import('../core/customer-actions.js');
 const u={tenantId:'tenant-safe',id:'1234'},input={jobId:'a'.repeat(64),postId:'p1',channelId:'-100123',confirm:true};
 let calls=0;const queue={cancel:async value=>{calls++;assert.deepEqual(value,{...input,tenantId:u.tenantId,actorId:u.id});return {ok:true,jobId:input.jobId,state:'cancelled',duplicate:false}}};
 const action=createCustomerActions(null,queue);
 assert.deepEqual(validateAction('schedule-cancel',input),input);
 for(const patch of [{tenantId:'other'},{jobId:'wrong'},{postId:'bad id'},{confirm:false}])await assert.rejects(action(u,'schedule-cancel',{...input,...patch}));
 assert.equal(calls,0);
 assert.equal((await action(u,'schedule-cancel',input)).state,'cancelled');assert.equal(calls,1);
});
