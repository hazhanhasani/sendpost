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
test('support page and exact thread read use bounded tenant scope, never caller tenant overrides',async()=>{
 const calls=[],svc=createSupportService({customer:async x=>{calls.push(x);return {ok:true}},admin:async()=>{throw Error('must not call')}});
 const scope={tenantId:'tenant-a',actorId:'123'};
 assert.equal((await svc.page({...scope,offset:192})).ok,true);
 assert.deepEqual(calls.at(-1),{...scope,action:'page',offset:192});
 for(const offset of [-1,7,200,'8',8.5])await assert.rejects(svc.page({...scope,offset}));
 assert.equal((await svc.thread({...scope,ticketId:'ticket1'})).ok,true);
 assert.deepEqual(calls.at(-1),{...scope,action:'thread',ticketId:'ticket1'});
 await assert.rejects(svc.thread({...scope,ticketId:'bad/path'}));assert.equal(calls.length,2);
});
