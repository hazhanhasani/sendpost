import {randomUUID,createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {canAdmin} from '../admin/auth.js';
export class SubscriptionAdminError extends Error{constructor(code){super(code);this.code=code;this.name='SubscriptionAdminError';}}
const fail=code=>{throw new SubscriptionAdminError(code);};
const readRoles=new Set(['super_admin','administrator','finance_manager']),writeRoles=new Set(['super_admin','finance_manager']),ownerRoles=new Set(['super_admin']);
const reasons=new Set(['customer_support','service_compensation','trial_access','admin_grant','policy_violation','other']);
const kinds=new Set(['extension','trial','grant','revoke']);
const DAY=86400000;
const id=x=>typeof x==='string'&&x.length>0&&x.length<=128?x:fail('INVALID_ID');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)?x:fail('INVALID_ID');
const bounded=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max?x:fail('INVALID_VALUE');
const money=x=>{const n=typeof x==='string'&&/^\d+$/.test(x)?Number(x):x;return Number.isSafeInteger(n)&&n>=1&&n<=2147483647?n:null;};
const iso=x=>x==null?null:new Date(x).toISOString();
const time=x=>x==null?0:new Date(x).getTime();
const readAuth=p=>{if(!canAdmin(p,'billing.read')||!readRoles.has(p.role))fail('ACCESS_DENIED');};
const writeAuth=p=>{if(!canAdmin(p,'billing.write')||!writeRoles.has(p.role))fail('ACCESS_DENIED');};
const ownerAuth=p=>{if(!canAdmin(p,'billing.write')||!ownerRoles.has(p.role))fail('ACCESS_DENIED');};
async function actorCheck(tx,p,roles){const a=await tx.getAdmin(p.id);if(!a?.active||!roles.has(a.role))fail('ACCESS_DENIED');return a.id;}
function state(s,now){if(!money(s.paid_amount)||money(s.paid_amount)!==money(s.order_amount)||!['XTR','IRR'].includes(s.paid_currency)||(s.order_currency!==undefined&&s.paid_currency!==s.order_currency)||s.refunded_at&&!s.revoked_at)return 'inconsistent';if(s.refunded_at)return 'refunded';if(s.revoked_at)return 'revoked';if(time(s.starts_at)>time(now))return 'scheduled';if(time(s.ends_at)<=time(now))return 'expired';return 'active';}
function subscriptionRow(s,now){return {subscriptionId:s.id,tenantId:s.tenant_id,orderId:s.order_id,planId:s.plan_id,planVersionId:s.plan_version_id,name:s.name,limits:structuredClone(s.limits),durationDays:s.duration_days,startsAt:iso(s.starts_at),endsAt:iso(s.ends_at),paidAmount:money(s.paid_amount),currency:s.paid_currency,paidAt:iso(s.paid_at),revokedAt:iso(s.revoked_at),refundedAt:iso(s.refunded_at),status:state(s,now)};}
function planRow(v){return {versionId:v.id,planId:v.plan_id,name:v.name,amount:money(v.amount),currency:v.currency,starsEnabled:v.stars_enabled===true,durationDays:v.duration_days,limits:structuredClone(v.limits),createdAt:iso(v.created_at),active:!!v.active&&!!v.current,current:!!v.current};}
function proposalRow(p){return {proposalId:p.id,requestId:p.request_id,tenantId:p.tenant_id,kind:p.kind,targetSubscriptionId:p.target_subscription_id??null,reason:p.reason,state:p.state,terms:structuredClone(p.terms),createdAt:iso(p.created_at),reviewedAt:iso(p.reviewed_at),createdBy:p.created_by,reviewedBy:p.reviewed_by??null,executionEnabled:false};}
function validPaid(s,now){return !!s&&!['inconsistent','refunded','revoked'].includes(state(s,now));}
function validPlan(p){return !!p&&p.active&&p.current&&p.currency==='XTR'&&money(p.amount)!==null&&p.limits&&typeof p.limits==='object'&&!Array.isArray(p.limits);}
function requestData(input){const {requestId,kind,tenantId,targetSubscriptionId,planId,planVersionId,durationDays,reason}=input;uuid(requestId);id(tenantId);if(!kinds.has(kind)||!reasons.has(reason))fail('INVALID_PROPOSAL');
 const target=kind==='extension'||kind==='revoke';if(target){uuid(targetSubscriptionId);if(planId!=null||planVersionId!=null)fail('INVALID_PROPOSAL');}else{if(targetSubscriptionId!=null)fail('INVALID_PROPOSAL');id(planId);id(planVersionId);}
 if(kind==='revoke'){if(durationDays!=null)fail('INVALID_PROPOSAL');}else bounded(durationDays,1,3660);
 const normalized={requestId,kind,tenantId,targetSubscriptionId:targetSubscriptionId??null,planId:planId??null,planVersionId:planVersionId??null,durationDays:durationDays??null,reason};return {...normalized,requestHash:createHash('sha256').update(JSON.stringify(normalized)).digest('hex')};
}
function termSnapshot(s,durationDays,start){return {planId:s.plan_id,planVersionId:s.plan_version_id,name:s.name,limits:structuredClone(s.limits),originalDurationDays:s.duration_days,paidAmount:money(s.paid_amount),paidCurrency:s.paid_currency,originalStartsAt:iso(s.starts_at),originalEndsAt:iso(s.ends_at),proposedDurationDays:durationDays,proposedStartAt:start==null?null:new Date(start).toISOString(),proposedEndAt:start==null?null:new Date(start+durationDays*DAY).toISOString()};}
function planSnapshot(p,durationDays,start){return {planId:p.plan_id,planVersionId:p.id,name:p.name,limits:structuredClone(p.limits),originalDurationDays:p.duration_days,paidAmount:null,paidCurrency:null,originalStartsAt:null,originalEndsAt:null,proposedDurationDays:durationDays,proposedStartAt:new Date(start).toISOString(),proposedEndAt:new Date(start+durationDays*DAY).toISOString()};}
function samePaid(s,t){return s.plan_id===t.planId&&s.plan_version_id===t.planVersionId&&s.name===t.name&&s.duration_days===t.originalDurationDays&&money(s.paid_amount)===t.paidAmount&&s.paid_currency===t.paidCurrency&&iso(s.starts_at)===t.originalStartsAt&&iso(s.ends_at)===t.originalEndsAt&&isDeepStrictEqual(s.limits,t.limits);}
function samePlan(p,t){return p.plan_id===t.planId&&p.id===t.planVersionId&&p.name===t.name&&p.duration_days===t.originalDurationDays&&isDeepStrictEqual(p.limits,t.limits);}
/** Staging only. No method writes paid terms, entitlement rows, payments, wallets, or provider data. */
export function createSubscriptionAdminService(repo,{clock=()=>new Date(),lifecycleExecutionEnabled=false}={}){
 if(!repo||typeof repo.transaction!=='function')throw Error('INVALID_LIFECYCLE_CONFIG');if(lifecycleExecutionEnabled!==false)throw Error('LIFECYCLE_EXECUTION_NOT_CERTIFIED');
 const audit=(tx,p,event,actor,at)=>tx.audit({proposal_id:p.id,event,admin_id:actor,at});
 return {
  async listSubscriptions({principal,tenantId=null,limit=50}={}){readAuth(principal);if(tenantId!==null)id(tenantId);bounded(limit,1,100);return repo.transaction(async tx=>{await actorCheck(tx,principal,readRoles);const now=clock();return (await tx.listSubscriptions(tenantId,limit)).map(s=>subscriptionRow(s,now));});},
  async listPlanVersions({principal,planId=null,limit=50}={}){readAuth(principal);if(planId!==null)id(planId);bounded(limit,1,100);return repo.transaction(async tx=>{await actorCheck(tx,principal,readRoles);return (await tx.listPlanVersions(planId,limit)).map(planRow);});},
  async listProposals({principal,tenantId=null,limit=50}={}){readAuth(principal);if(tenantId!==null)id(tenantId);bounded(limit,1,100);return repo.transaction(async tx=>{await actorCheck(tx,principal,readRoles);return (await tx.listProposals(tenantId,limit)).map(proposalRow);});},
  async createProposal({principal,...input}={}){
   writeAuth(principal);const a=requestData(input);return repo.transaction(async tx=>{
    const actor=await actorCheck(tx,principal,writeRoles),tenant=await tx.lockTenant(a.tenantId),now=clock();if(!tenant)fail('TENANT_NOT_FOUND');
    const prev=await tx.findRequest(a.requestId);if(prev){if(prev.request_hash!==a.requestHash||prev.created_by!==actor)fail('IDEMPOTENCY_CONFLICT');return proposalRow(prev);}
    if(tenant.disabled&&a.kind!=='revoke')fail('TENANT_DISABLED');let terms;
    if(a.targetSubscriptionId){
     const s=await tx.getSubscription(a.tenantId,a.targetSubscriptionId);if(!validPaid(s,now))fail('SUBSCRIPTION_UNAVAILABLE');if(await tx.hasTargetProposal(a.tenantId,a.targetSubscriptionId,a.kind))fail('PROPOSAL_ALREADY_OPEN');
     const start=a.kind==='extension'?Math.max(time(now),time(s.ends_at),time(await tx.latestEnd(a.tenantId))):null;terms=termSnapshot(s,a.durationDays,start);
    }else{
     if(a.kind==='trial'&&(await tx.hasPayment(a.tenantId)||await tx.hasTrialProposal(a.tenantId)))fail('TRIAL_INELIGIBLE');
     const p=await tx.getPlanVersion(a.planId,a.planVersionId);if(!validPlan(p))fail('PLAN_UNAVAILABLE');const start=Math.max(time(now),time(await tx.latestEnd(a.tenantId)));terms=planSnapshot(p,a.durationDays,start);
    }
    const row={id:randomUUID(),request_id:a.requestId,request_hash:a.requestHash,tenant_id:a.tenantId,kind:a.kind,target_subscription_id:a.targetSubscriptionId,plan_id:terms.planId,plan_version_id:terms.planVersionId,terms,reason:a.reason,state:'proposed',created_by:actor,created_at:now};
    const saved=await tx.insertProposal(row);if(!saved)fail('IDEMPOTENCY_CONFLICT');await audit(tx,row,'proposed',actor,now);return proposalRow(saved);
   });
  },
  async reviewProposal({principal,proposalId,decision}={}){
   ownerAuth(principal);uuid(proposalId);if(!['approve','reject'].includes(decision))fail('INVALID_REVIEW');return repo.transaction(async tx=>{
    const actor=await actorCheck(tx,principal,ownerRoles),initial=await tx.findProposal(proposalId);if(!initial)fail('PROPOSAL_NOT_FOUND');const tenant=await tx.lockTenant(initial.tenant_id),p=await tx.lockProposal(proposalId),now=clock();if(!tenant||!p||p.tenant_id!==initial.tenant_id)fail('PROPOSAL_NOT_FOUND');
    const next=decision==='approve'?'approved_staged':'rejected';if(p.state===next)return proposalRow(p);if(p.state!=='proposed')fail('PROPOSAL_ALREADY_REVIEWED');
    if(decision==='approve'){
     if(tenant.disabled&&p.kind!=='revoke')fail('PROPOSAL_STALE');
     if(p.target_subscription_id){const s=await tx.getSubscription(p.tenant_id,p.target_subscription_id);if(!validPaid(s,now)||!samePaid(s,p.terms))fail('PROPOSAL_STALE');}
     else {const v=await tx.getPlanVersion(p.plan_id,p.plan_version_id);if(!validPlan(v)||!samePlan(v,p.terms)||p.kind==='trial'&&await tx.hasPayment(p.tenant_id))fail('PROPOSAL_STALE');}
     if(p.kind!=='revoke'&&time(await tx.latestEnd(p.tenant_id))>time(p.terms.proposedStartAt))fail('PROPOSAL_STALE');
    }
    const reviewed=await tx.reviewProposal(p.id,next,actor,now);if(!reviewed)fail('PROPOSAL_ALREADY_REVIEWED');await audit(tx,p,next,actor,now);return proposalRow(reviewed);
   });
  },
  async applyProposal(){fail('LIFECYCLE_EXECUTION_DISABLED');}
 };
}
const subscriptionSql=`SELECT s.id,s.tenant_id,s.order_id,s.plan_id,s.plan_version_id,s.limits,s.starts_at,s.ends_at,s.revoked_at,o.name,o.duration_days,o.amount AS order_amount,o.currency AS order_currency,p.amount AS paid_amount,p.currency AS paid_currency,p.paid_at,p.refunded_at FROM billing_subscriptions s JOIN billing_orders o ON o.id=s.order_id AND o.tenant_id=s.tenant_id JOIN billing_payments p ON p.order_id=s.order_id AND p.tenant_id=s.tenant_id`;
const planSql=`SELECT v.id,v.plan_id,v.name,v.amount,v.currency,v.stars_enabled,v.duration_days,v.limits,v.created_at,p.active,(p.current_version_id=v.id) AS current FROM billing_plan_versions v JOIN billing_plans p ON p.id=v.plan_id`;
export function createSubscriptionAdminRepository(pool){return {async transaction(fn){const db=await pool.connect();const q=(sql,p=[])=>db.query(sql,p),one=async(...args)=>(await q(...args)).rows[0]??null;try{
 await q('BEGIN');const tx={
  getAdmin:id=>one('SELECT id,role,active FROM saas_admins WHERE id=$1 FOR SHARE',[id]),
  lockTenant:id=>one('SELECT id,disabled FROM saas_tenants WHERE id=$1 FOR UPDATE',[id]),
  listSubscriptions:async(t,limit)=>(await q(subscriptionSql+' WHERE ($1::text IS NULL OR s.tenant_id=$1) ORDER BY s.starts_at DESC,s.id DESC LIMIT $2',[t,limit])).rows,
  listPlanVersions:async(p,limit)=>(await q(planSql+' WHERE ($1::text IS NULL OR v.plan_id=$1) ORDER BY v.created_at DESC,v.id DESC LIMIT $2',[p,limit])).rows,
  getSubscription:(t,id)=>one(subscriptionSql+' WHERE s.tenant_id=$1 AND s.id=$2 FOR SHARE OF s,o,p',[t,id]),
  getPlanVersion:(p,v)=>one(planSql+' WHERE v.plan_id=$1 AND v.id=$2 FOR SHARE OF p,v',[p,v]),
  latestEnd:async t=>(await one('SELECT max(s.ends_at) AS ends_at FROM billing_subscriptions s JOIN billing_payments p ON p.order_id=s.order_id WHERE s.tenant_id=$1 AND s.revoked_at IS NULL AND p.refunded_at IS NULL',[t]))?.ends_at??null,
  hasPayment:async t=>!!await one('SELECT 1 FROM billing_payments WHERE tenant_id=$1 LIMIT 1',[t]),
  findRequest:id=>one('SELECT * FROM billing_subscription_proposals WHERE request_id=$1',[id]),
  hasTrialProposal:async t=>!!await one("SELECT 1 FROM billing_subscription_proposals WHERE tenant_id=$1 AND kind='trial' AND state IN ('proposed','approved_staged') LIMIT 1",[t]),
  hasTargetProposal:async(t,id,kind)=>!!await one("SELECT 1 FROM billing_subscription_proposals WHERE tenant_id=$1 AND target_subscription_id=$2 AND kind=$3 AND state IN ('proposed','approved_staged') LIMIT 1",[t,id,kind]),
  insertProposal:p=>one('INSERT INTO billing_subscription_proposals(id,request_id,request_hash,tenant_id,kind,target_subscription_id,plan_id,plan_version_id,terms,reason,state,created_by,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13) ON CONFLICT(request_id) DO NOTHING RETURNING *',[p.id,p.request_id,p.request_hash,p.tenant_id,p.kind,p.target_subscription_id,p.plan_id,p.plan_version_id,JSON.stringify(p.terms),p.reason,p.state,p.created_by,p.created_at]),
  listProposals:async(t,limit)=>(await q('SELECT * FROM billing_subscription_proposals WHERE ($1::text IS NULL OR tenant_id=$1) ORDER BY created_at DESC,id DESC LIMIT $2',[t,limit])).rows,
  findProposal:id=>one('SELECT id,tenant_id FROM billing_subscription_proposals WHERE id=$1',[id]),
  lockProposal:id=>one('SELECT * FROM billing_subscription_proposals WHERE id=$1 FOR UPDATE',[id]),
  reviewProposal:(id,state,actor,at)=>one("UPDATE billing_subscription_proposals SET state=$2,reviewed_by=$3,reviewed_at=$4 WHERE id=$1 AND state='proposed' RETURNING *",[id,state,actor,at]),
  audit:a=>q('INSERT INTO billing_subscription_admin_audit(proposal_id,event,admin_id,at) VALUES($1,$2,$3,$4)',[a.proposal_id,a.event,a.admin_id,a.at]),
 };const result=await fn(tx);await q('COMMIT');return result;}catch(e){try{await q('ROLLBACK');}catch{}throw e;}finally{db.release();}}};}
