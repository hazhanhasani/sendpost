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
 for(const section of ['readiness','finance-report','finance-report-csv','schedule-config','schedule-preview','schedule-runtime'])assert.equal((await api({principal:fake,section,method:'GET'})).status,403);
});
test('provider catalog is owner-only explicitly confirmed POST with current revision; secret errors are sanitized',async()=>{
 const seen=[];let reads=0;const service={readCatalog:async x=>{reads++;assert.equal(x.providerId,'freemodel');return {providerId:'freemodel',revision:2,catalogVerified:true,inferenceVerified:false,models:[]}},inspectCatalog:async x=>{seen.push(x);return {providerId:x.providerId,revision:x.expectedRevision,catalogVerified:true,inferenceVerified:false,models:[]}}};
 const api=createAdminApi({}, {}, null,null,null,service);
 const {createAdminAuth}=await import('../admin/auth.js');
 const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:'fixture',username:'owner',role:'super_admin'})})},{masterKey:Buffer.alloc(32,7)});
 const principal=await auth.authenticate('a'.repeat(43));
 const req={principal,section:'provider-catalog',method:'POST',body:{providerId:'freemodel',expectedRevision:2,confirm:true}};
 assert.equal((await api({...req,principal:{role:'administrator',id:'fixture'}})).status,403);
 assert.equal((await api({...req,method:'GET',principal:{role:'administrator',id:'fixture'}})).status,403);assert.equal(reads,0);
 const cached=await api({...req,method:'GET',body:undefined});assert.equal(cached.status,200);assert.equal(cached.body.catalogVerified,true);assert.equal(reads,1);
 assert.equal((await api({...req,body:{...req.body,confirm:false}})).status,400);
 assert.equal((await api({...req,body:{...req.body,secret:'never'}})).status,400);assert.equal(seen.length,0);
 const result=await api(req);assert.equal(result.status,200);assert.equal(result.body.inferenceVerified,false);assert.deepEqual(seen[0],{principal:req.principal,...req.body});
 const bad=createAdminApi({}, {},null,null,null,{inspectCatalog:async()=>{throw Error('secret-never-echo')}});
 assert.deepEqual(await bad(req),{status:409,body:{error:'catalog_unavailable'}});
});
test('receipt recovery dashboard shows only exact aggregate states to billing roles',async()=>{
 const {createAdminAuth}=await import('../admin/auth.js');let queried=false;
 const auth=role=>createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:'fixture',username:'owner',role})})},{masterKey:Buffer.alloc(32,7)}).authenticate('a'.repeat(43));
 const store={query:async sql=>{
  if(sql.includes('billing_receipt_inbox')){queried=true;assert.ok(!/payer_id|charge_id|invoice_payload|receipt_hash/.test(sql));return {rows:[{pending:'2',processing:'0',applied:'1',review:'1'}]}}
  if(sql.includes('billing_subscriptions'))return {rows:[{active:0,expired:0}]};
  if(sql.includes('billing_payments'))return {rows:[{today:'0',month:'0'}]};
  if(sql.includes('saas_users'))return {rows:[{users:0,active:0}]};
  if(sql.includes('saas_tenants'))return {rows:[]};
  throw Error('unexpected query')
 }};
 const api=createAdminApi(store,{});const finance=await auth('finance_manager');
 const r=await api({principal:finance,section:'dashboard',method:'GET'});assert.equal(r.status,200);assert.equal(queried,true);assert.equal(r.body.metrics.find(x=>x.key==='receipt_pending').value,'2');assert.equal(r.body.metrics.find(x=>x.key==='receipt_review').value,'1');assert.equal(JSON.stringify(r.body).includes('charge_id'),false);
 queried=false;const support=await auth('support_agent');const denied=await api({principal:support,section:'dashboard',method:'GET'});assert.ok([200,403].includes(denied.status));assert.equal(queried,false);assert.ok(!denied.body?.metrics?.some(x=>x.key.startsWith('receipt_')));
});
