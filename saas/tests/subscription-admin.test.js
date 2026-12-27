import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdminAuth} from '../admin/auth.js';
import {createSubscriptionAdminService} from '../billing/subscription-admin.js';
const now=new Date('2026-01-03T00:00:00Z'),subId='12345678-1000-4000-8000-000000000001',req='12345678-1000-4000-8000-000000000002',req2='12345678-1000-4000-8000-000000000003';
const makePrincipal=async(id,role)=>createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:id,username:id,role})})},{masterKey:Buffer.alloc(32,7)}).authenticate('a'.repeat(43));
const finance=await makePrincipal('finance','finance_manager'),owner=await makePrincipal('owner','super_admin'),administrator=await makePrincipal('administrator','administrator');
function fixture(){
 const admins=[{id:'finance',role:'finance_manager',active:true},{id:'owner',role:'super_admin',active:true},{id:'administrator',role:'administrator',active:true}],tenants=[{id:'t1',disabled:false},{id:'t2',disabled:false}];
 const sub={id:subId,tenant_id:'t1',order_id:'order1',plan_id:'p1',plan_version_id:'v1',name:'Basic purchased',limits:{channels:1,posts:3},duration_days:30,starts_at:new Date('2026-01-01T00:00:00Z'),ends_at:new Date('2026-01-31T00:00:00Z'),revoked_at:null,refunded_at:null,paid_at:new Date('2026-01-01T00:00:00Z'),paid_amount:80,paid_currency:'XTR',order_amount:80};
 const plans=[{id:'v1',plan_id:'p1',name:'Basic purchased',amount:100,currency:'XTR',duration_days:30,limits:{channels:1,posts:3},created_at:new Date('2025-12-01T00:00:00Z'),active:false,current:false},{id:'v2',plan_id:'p1',name:'Current',amount:120,currency:'XTR',duration_days:30,limits:{channels:2,posts:6},created_at:new Date('2026-01-02T00:00:00Z'),active:true,current:true}];
 const proposals=[],audits=[];let queue=Promise.resolve();
 const repo={transaction(fn){const run=queue.then(()=>fn({
  getAdmin:async id=>admins.find(a=>a.id===id),
  lockTenant:async id=>tenants.find(t=>t.id===id),
  listSubscriptions:async (t,l)=>[sub].filter(s=>!t||s.tenant_id===t).slice(0,l),
  listPlanVersions:async(p,l)=>plans.filter(x=>!p||x.plan_id===p).slice(0,l),
  getSubscription:async(t,id)=>t===sub.tenant_id&&id===sub.id?sub:null,
  getPlanVersion:async(p,v)=>plans.find(x=>x.plan_id===p&&x.id===v),
  latestEnd:async t=>t===sub.tenant_id&&!sub.revoked_at&&!sub.refunded_at?sub.ends_at:null,
  hasPayment:async t=>t===sub.tenant_id,
  findRequest:async id=>proposals.find(p=>p.request_id===id),
  hasTrialProposal:async t=>proposals.some(p=>p.tenant_id===t&&p.kind==='trial'&&['proposed','approved_staged'].includes(p.state)),
  hasTargetProposal:async(t,id,kind)=>proposals.some(p=>p.tenant_id===t&&p.target_subscription_id===id&&p.kind===kind&&['proposed','approved_staged'].includes(p.state)),
  insertProposal:async p=>{if(proposals.some(x=>x.request_id===p.request_id))return null;proposals.push({...p});return p;},
  listProposals:async(t,l)=>proposals.filter(p=>!t||p.tenant_id===t).slice(0,l),
  findProposal:async id=>proposals.find(p=>p.id===id),
  lockProposal:async id=>proposals.find(p=>p.id===id),
  reviewProposal:async(id,state,actor,at)=>{const p=proposals.find(x=>x.id===id);Object.assign(p,{state,reviewed_by:actor,reviewed_at:at});return p;},
  audit:async a=>audits.push(a)
 }));queue=run.catch(()=>{});return run;}};
 return {service:createSubscriptionAdminService(repo,{clock:()=>now}),admins,tenants,sub,plans,proposals,audits};
}
const extension={principal:finance,requestId:req,kind:'extension',tenantId:'t1',targetSubscriptionId:subId,durationDays:7,reason:'customer_support'};
test('read actual paid amount/immutable plan snapshot, history and status only',async()=>{const {service,sub}=fixture();const s=(await service.listSubscriptions({principal:administrator}))[0];assert.equal(s.paidAmount,80);assert.equal(s.planVersionId,'v1');assert.equal(s.status,'active');assert.deepEqual(s.limits,{channels:1,posts:3});const versions=await service.listPlanVersions({principal:finance});assert.equal(versions.find(v=>v.versionId==='v2').current,true);sub.refunded_at=now;assert.equal((await service.listSubscriptions({principal:finance}))[0].status,'inconsistent');});
test('unverified or demoted finance cannot stage operations; read-only administrator cannot propose',async()=>{const {service,admins}=fixture();await assert.rejects(service.createProposal({...extension,principal:{id:'finance',role:'finance_manager'}}),{code:'ACCESS_DENIED'});await assert.rejects(service.createProposal({...extension,principal:administrator}),{code:'ACCESS_DENIED'});admins[0].active=false;await assert.rejects(service.createProposal(extension),{code:'ACCESS_DENIED'});});
test('extension proposes separate interval with purchased limits; never modifies actual term; replay idempotent',async()=>{const {service,proposals,audits,sub,plans}=fixture();const a=await service.createProposal(extension);plans[0].limits.channels=99;assert.equal(a.kind,'extension');assert.equal(a.state,'proposed');assert.equal(a.terms.planVersionId,'v1');assert.equal(a.terms.proposedStartAt,sub.ends_at.toISOString());assert.equal(a.terms.proposedEndAt,'2026-02-07T00:00:00.000Z');assert.deepEqual(a.terms.limits,{channels:1,posts:3});assert.equal(sub.ends_at.toISOString(),'2026-01-31T00:00:00.000Z');assert.equal((await service.createProposal(extension)).proposalId,a.proposalId);assert.equal(proposals.length,1);assert.equal(audits.length,1);await assert.rejects(service.createProposal({...extension,durationDays:8}),{code:'IDEMPOTENCY_CONFLICT'});});
test('trial for first unpaid tenant only, quote current explicit version; no duplicate trial',async()=>{const {service}=fixture();const args={principal:finance,requestId:req,kind:'trial',tenantId:'t2',planId:'p1',planVersionId:'v2',durationDays:3,reason:'trial_access'};await assert.rejects(service.createProposal({...args,tenantId:'t1'}),{code:'TRIAL_INELIGIBLE'});await assert.rejects(service.createProposal({...args,planVersionId:'v1'}),{code:'PLAN_UNAVAILABLE'});const p=await service.createProposal(args);assert.equal(p.terms.proposedDurationDays,3);assert.equal(p.terms.paidAmount,null);await assert.rejects(service.createProposal({...args,requestId:req2}),{code:'TRIAL_INELIGIBLE'});});
test('staged review is owner-only and never grants/extends/revokes actual entitlement',async()=>{const {service,sub,audits}=fixture();const p=await service.createProposal({...extension,kind:'revoke',durationDays:undefined,reason:'policy_violation'});await assert.rejects(service.reviewProposal({principal:finance,proposalId:p.proposalId,decision:'approve'}),{code:'ACCESS_DENIED'});const approved=await service.reviewProposal({principal:owner,proposalId:p.proposalId,decision:'approve'});assert.equal(approved.state,'approved_staged');assert.equal(sub.revoked_at,null);assert.equal((await service.reviewProposal({principal:owner,proposalId:p.proposalId,decision:'approve'})).state,'approved_staged');assert.equal(audits.length,2);await assert.rejects(service.applyProposal({principal:owner,proposalId:p.proposalId}),{code:'LIFECYCLE_EXECUTION_DISABLED'});});
test('stale target changes reject approval, plan change rejects proposed grant approval',async()=>{const {service,sub,plans}=fixture();const p=await service.createProposal(extension);sub.revoked_at=now;await assert.rejects(service.reviewProposal({principal:owner,proposalId:p.proposalId,decision:'approve'}),{code:'PROPOSAL_STALE'});const g=await service.createProposal({principal:finance,requestId:req2,kind:'grant',tenantId:'t2',planId:'p1',planVersionId:'v2',durationDays:7,reason:'admin_grant'});plans[1].current=false;await assert.rejects(service.reviewProposal({principal:owner,proposalId:g.proposalId,decision:'approve'}),{code:'PROPOSAL_STALE'});});

test('uncertified operational lifecycle cannot be enabled',()=>assert.throws(()=>createSubscriptionAdminService({transaction:()=>{}},{lifecycleExecutionEnabled:true}),/LIFECYCLE_EXECUTION_NOT_CERTIFIED/));
