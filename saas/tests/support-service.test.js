import test from 'node:test';
import assert from 'node:assert/strict';
import {createSupportService} from '../support/service.js';
test('customer support derives tenant/actor from caller scope, validates ticket message and id',async()=>{
 const calls=[];const repo={customer:async(x)=>{calls.push(x);return {ok:true}},admin:async()=>{throw Error('must not call')}};
 const service=createSupportService(repo);const scope={tenantId:'tenant-a',actorId:'123'};
 assert.equal((await service.open({...scope,subject:'Help with setup',text:'Please review configuration'})).ok,true);
 assert.equal(calls[0].action,'open');assert.equal(calls[0].tenantId,'tenant-a');
 await assert.rejects(service.open({...scope,subject:'x',text:'x'.repeat(2001)}));
 await assert.rejects(service.reply({...scope,ticketId:'bad/path',text:'reply'}));
 await assert.rejects(service.open({...scope,actorId:'not-telegram',subject:'x',text:'y'}));
});
test('support admin cannot be forged even if caller claims super admin',async()=>{
 const service=createSupportService({customer:async()=>null,admin:async()=>{throw Error('must not call')}});
 await assert.rejects(service.adminReply({principal:{role:'super_admin',id:'fake'},tenantId:'tenant-a',ticketId:'ticket1',text:'reply',close:false}),/permission_denied/);
});
