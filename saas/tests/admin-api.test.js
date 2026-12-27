import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAdminApi} from '../core/admin-api.js';
test('unverified fabricated admin object cannot read or change commercial plans',async()=>{
 const store={query:async()=>{throw Error('must not query')}},repo={transaction:async()=>{throw Error('must not mutate')}};
 const api=createAdminApi(store,repo),principal={role:'super_admin',id:'fake'};
 assert.equal((await api({principal,section:'dashboard',method:'GET'})).status,403);
 assert.equal((await api({principal,section:'plans',method:'POST',body:{}})).status,403);
});
test('plan mutation schema validates allowed finite values',async()=>{
 const {validatePlan}=await import('../core/admin-api.js');
 const p={planId:'basic',name:'Basic',amount:3,durationDays:30,active:false,limits:{channels:1,posts:3,postTypes:['text','image']}};
 assert.deepEqual(validatePlan(p),p);
 assert.equal(validatePlan({...p,amount:0}),null);
 assert.equal(validatePlan({...p,limits:{...p.limits,postTypes:['unknown']}}),null);
 assert.equal(validatePlan({...p,planId:'a/b'}),null);
 assert.equal(validatePlan({...p,limits:{...p.limits,ai:{unbounded:true}}}),null);
});
test('AI plan caps and explicit provider configuration reject unbounded or fabricated values',async()=>{
 const {validatePlan,validateModel}=await import('../core/admin-api.js');
 const caps={dailyTokens:100,monthlyTokens:1000,dailyMicrousd:100,monthlyMicrousd:500,concurrency:1};
 const ai={allowedModelIds:['writer-x'],tenant:caps,channel:caps,model:caps,maxOutputTokens:64,maxAttempts:2,maxChars:200,requiresSources:true};
 const p={planId:'test',name:'Test',amount:3,durationDays:30,active:false,limits:{channels:1,posts:3,postTypes:['text'],ai}};
 assert.deepEqual(validatePlan(p),p);
 assert.equal(validatePlan({...p,limits:{...p.limits,ai:{...ai,allowedModelIds:['writer-x','writer-x']}}}),null);
 assert.equal(validatePlan({...p,limits:{...p.limits,ai:{...ai,model:{...caps,dailyTokens:0}}}}),null);
 const m={id:'writer-x',providerId:'freemodel',roles:['writer'],priority:3,inputMicrousdPerMillionTokens:100,outputMicrousdPerMillionTokens:120,timeoutMs:1000,enabled:false};
 assert.deepEqual(validateModel(m),m);
 assert.equal(validateModel({...m,providerId:'arbitrary'}),null);
 assert.equal(validateModel({...m,inputMicrousdPerMillionTokens:-1}),null);
 assert.equal(validateModel({...m,apiKey:'secret'}),null);
});
test('privileged commercial credential and promotion routes reject fabricated principal and secret never returned',async()=>{
 const api=createAdminApi({}, {}, null, null, null,{status:async()=>{throw Error('must not query')}},{listPromotions:async()=>{throw Error('must not query')}});
 const fake={role:'super_admin',id:'fake'};
 assert.equal((await api({principal:fake,section:'provider-credential',method:'GET'})).status,403);
 assert.equal((await api({principal:fake,section:'promotions',method:'GET'})).status,403);
});
test('lifecycle and support admin routes fail closed for fabricated principals',async()=>{
 const api=createAdminApi({}, {}, null,null,null,null,null,{status:async()=>{throw Error('must not call')}},{adminTickets:async()=>{throw Error('must not call')}});
 const fake={role:'super_admin',id:'fake'};
 assert.equal((await api({principal:fake,section:'bot-health',method:'GET'})).status,403);
 assert.equal((await api({principal:fake,section:'support',method:'POST',body:{action:'messages',tenantId:'t',ticketId:'a'}})).status,403);
});
test('new admin control, monitoring and staged subscription endpoints reject fabricated principals',async()=>{
 const api=createAdminApi({}, {}, null,null,null,null,null,null,null,{mutate:async()=>{throw Error('must not call')}},{sample:async()=>{throw Error('must not call')}},{listSubscriptions:async()=>{throw Error('must not call')}});
 const fake={role:'super_admin',id:'fake'};
 assert.equal((await api({principal:fake,section:'users',method:'POST',body:{}})).status,403);
 assert.equal((await api({principal:fake,section:'monitoring',method:'GET'})).status,403);
 assert.equal((await api({principal:fake,section:'subscriptions',method:'GET'})).status,403);
 assert.equal((await api({principal:fake,section:'subscription-proposals',method:'POST',body:{}})).status,403);
});
test('optional plan media caps are explicit and security bounded, never inferred',async()=>{
 const {validatePlan}=await import('../core/admin-api.js');
 const p={planId:'test',name:'Test',amount:3,durationDays:30,active:false,limits:{channels:1,posts:3,postTypes:['text','image'],media:{maxFileBytes:1024,maxTenantBytes:4096,maxTenantAssets:4}}};
 assert.deepEqual(validatePlan(p),p);
 assert.equal(validatePlan({...p,limits:{...p.limits,media:{...p.limits.media,maxFileBytes:33*1024*1024}}}),null);
 assert.equal(validatePlan({...p,limits:{...p.limits,media:{...p.limits.media,maxTenantBytes:1}}}),null);
});
test('readiness, financial reporting and schedule control reject fabricated principals',async()=>{
 const api=createAdminApi({}, {}, null,null,null,null,null,null,null,null,null,null,{status:async()=>{throw Error('must not call')}},{adminReport:async()=>{throw Error('must not call')}},{admin:{preview:async()=>{throw Error('must not call')}}});
 const fake={role:'super_admin',id:'fake'};
 for(const section of ['readiness','finance-report','finance-report-csv','schedule-config','schedule-preview'])assert.equal((await api({principal:fake,section,method:'GET'})).status,403);
});
