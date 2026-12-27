import test from 'node:test';
import assert from 'node:assert/strict';
import {canMutate, getView, mutationPayload, submitMutation, normalizePayload} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const plan={planId:'basic',name:'Name',amount:123,durationDays:30,limits:{channels:1,posts:3,postTypes:['text']},active:false};
test('only super admins and financial managers may write plans; bot only super admin',()=>{
 for(const r of ['super_admin','finance_manager'])assert.equal(canMutate('admin-plans',auth(r)),true);
 for(const r of ['admin','customer','support_agent','content_moderator'])assert.equal(canMutate('admin-plans',auth(r)),false);
 assert.equal(canMutate('admin-bot',auth('super_admin')),true);
 for(const r of ['admin','finance_manager','customer']){assert.equal(canMutate('admin-bot',auth(r)),false);assert.equal(getView(r,'admin-bot'),undefined);}
 assert.equal(getView('super_admin','admin-bot').endpoint,'/subscription/api/admin/bot');
 assert.equal(canMutate('admin-bot',{user:{role:'super_admin'}}),false);
});
test('plan mutation validates explicit integer Stars and limits without default prices',()=>{
 assert.deepEqual(mutationPayload('admin-plans',plan),plan);
 for(const bad of [{amount:1.5},{amount:'123'},{amount:0},{durationDays:0},{active:undefined},{limits:{channels:0,posts:1,postTypes:['text']}},{limits:{channels:1,posts:1,postTypes:['unknown']}},{limits:{channels:1,posts:1,postTypes:['text'],private:true}},{planId:'../wrong'},{currency:'USD'}])assert.throws(()=>mutationPayload('admin-plans',{...plan,...bad}));
});
test('both admin mutation endpoints send same-origin CSRF and require confirmed response',async()=>{
 let calls=0;
 const token='123456:fixture_only_do_not_use';
 for(const [section,value,role] of [['admin-plans',plan,'finance_manager'],['admin-bot',{token},'super_admin']]){
  const fetcher=async(url,opts)=>{calls++;assert.equal(url,'/subscription/api/admin/'+section.slice(6));assert.equal(opts.credentials,'same-origin');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),value);return new Response('{"ok":true}',{status:200})};
  await submitMutation(section,value,auth(role),fetcher);
 }
 await assert.rejects(submitMutation('admin-bot',{token},auth('finance_manager'),()=>{throw Error('must not fetch')}));
 await assert.rejects(submitMutation('admin-plans',plan,auth('super_admin'),async()=>new Response('{"ok":false}',{status:200})));
 assert.equal(calls,2);
});
test('bot token accepts only Telegram shape, excludes extras and never renders secret metadata',async()=>{
 const token='123456:fixture_only_do_not_use';
 assert.deepEqual(mutationPayload('admin-bot',{token}),{token});
 assert.throws(()=>mutationPayload('admin-bot',{token:'bad'}));
 assert.throws(()=>mutationPayload('admin-bot',{token,activate:true}));
 const {normalizeBotPayload}=await import('../web/dashboard.js');
 const result=normalizeBotPayload({items:[{username:'example_bot',botId:'123',configuredAt:'today',status:'pending',token}],columns:[{key:'token'}]});
 assert.deepEqual(result.columns.map(c=>c.key),['username','botId','configuredAt','status']);
 assert.equal(Object.hasOwn(result.items[0],'token'),false);
});
