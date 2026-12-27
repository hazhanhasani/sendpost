import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {canAdmin} from '../admin/auth.js';
export class PromotionError extends Error{constructor(code){super(code);this.code=code;this.name='PromotionError';}}
const fail=code=>{throw new PromotionError(code);};
const roles=new Set(['super_admin','finance_manager']);
const stringId=x=>typeof x==='string'&&x.length>0&&x.length<=128?x:fail('INVALID_ID');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)?x:fail('INVALID_ID');
const payer=x=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x)&&BigInt(x)<=4503599627370495n?x:fail('INVALID_PAYER');
const codeDigest=x=>{if(typeof x!=='string'||!/^[A-Za-z0-9_-]{6,32}$/.test(x))fail('INVALID_PROMOTION_CODE');return createHash('sha256').update(x.toUpperCase()).digest('hex');};
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max?x:fail('INVALID_AMOUNT');
const amount=x=>int(typeof x==='string'&&/^\d+$/.test(x)?Number(x):x,1,2147483647);
const date=x=>{if(typeof x!=='string'&&!(x instanceof Date))fail('INVALID_DATE');const d=new Date(x);if(!Number.isFinite(d.getTime()))fail('INVALID_DATE');return d;};
function adminCheck(p){if(!canAdmin(p,'billing.write')||!roles.has(p.role))fail('ACCESS_DENIED');}
async function actorCheck(tx,p){const a=await tx.getAdmin(p.id);if(!a?.active||!roles.has(a.role))fail('ACCESS_DENIED');return a.id;}
const result=q=>({quoteId:q.id,promotionId:q.promotion_id,tenantId:q.tenant_id,payerId:q.payer_id,planId:q.plan_id,planVersionId:q.plan_version_id,name:q.name,limits:structuredClone(q.limits),durationDays:q.duration_days,listAmount:q.list_amount,discountAmount:q.discount_amount,payableAmount:q.payable_amount,currency:q.currency,referrerTenantId:q.referrer_tenant_id??null,state:q.state,expiresAt:new Date(q.expires_at).toISOString(),orderId:q.order_id??null});
function orderMatches(q,o){return !!o&&o.tenant_id===q.tenant_id&&o.payer_id===q.payer_id&&o.plan_id===q.plan_id&&o.plan_version_id===q.plan_version_id&&o.name===q.name&&o.currency==='XTR'&&amount(o.amount)===amount(q.payable_amount)&&o.duration_days===q.duration_days&&isDeepStrictEqual(q.limits,o.limits)&&new Date(o.created_at)>=new Date(q.created_at)&&new Date(o.created_at)<new Date(q.expires_at)&&new Date(o.expires_at)>new Date(o.created_at)&&new Date(o.expires_at)<=new Date(q.expires_at);}
/** Staging only. No invoice or provider request; both customer reservation and settlement gates default false. */
export function createPromotionService(repo,{enabled=false,settlementEnabled=false,quoteTtlMs=900000,clock=()=>new Date()}={}){
 if(!repo||typeof repo.transaction!=='function'||typeof enabled!=='boolean'||typeof settlementEnabled!=='boolean'||!Number.isSafeInteger(quoteTtlMs)||quoteTtlMs<60000||quoteTtlMs>1800000)throw Error('INVALID_PROMOTION_CONFIG');
 const audit=(tx,promo,quote,event,at,adminId=null)=>tx.audit({promotion_id:promo,quote_id:quote,event,at,admin_id:adminId});
 return {
  async createPromotion({principal,code,kind,discountType,discountValue,planId,startsAt,expiresAt,maxRedemptions,referrerTenantId=null,eligibleTenantId=null,eligiblePayerId=null,firstPurchaseOnly=kind==='referral'}={}){
   adminCheck(principal);const hash=codeDigest(code),start=date(startsAt),end=date(expiresAt),now=clock();if(!['coupon','referral'].includes(kind)||!['basis_points','fixed_xtr'].includes(discountType)||typeof firstPurchaseOnly!=='boolean'||end<=start||end<=now||end-start>366*86400000)fail('INVALID_PROMOTION');
   if(kind==='referral'&&(!referrerTenantId||!firstPurchaseOnly)||kind==='coupon'&&referrerTenantId!==null)fail('INVALID_PROMOTION');
   const value=int(discountValue,1,discountType==='basis_points'?9999:2147483647),cap=int(maxRedemptions,1,100000),plan=stringId(planId);
   if(referrerTenantId!==null)stringId(referrerTenantId);if(eligibleTenantId!==null)stringId(eligibleTenantId);if(eligiblePayerId!==null)payer(eligiblePayerId);
   return repo.transaction(async tx=>{
    const actor=await actorCheck(tx,principal);if(!await tx.getPlan(plan))fail('PLAN_UNAVAILABLE');
    if(referrerTenantId!==null&&!await tx.tenantExists(referrerTenantId)||eligibleTenantId!==null&&!await tx.tenantExists(eligibleTenantId)||eligibleTenantId!==null&&eligiblePayerId!==null&&!await tx.getMember(eligibleTenantId,eligiblePayerId))fail('INVALID_PROMOTION_TARGET');
    const row={id:randomUUID(),code_hash:hash,kind,discount_type:discountType,discount_value:value,plan_id:plan,starts_at:start,expires_at:end,max_redemptions:cap,referrer_tenant_id:referrerTenantId,eligible_tenant_id:eligibleTenantId,eligible_payer_id:eligiblePayerId,first_purchase_only:firstPurchaseOnly,active:true,created_at:now,created_by:actor};
    if(!await tx.insertPromotion(row))fail('PROMOTION_CODE_EXISTS');await audit(tx,row.id,null,'created',now,actor);return {promotionId:row.id,kind,active:true};
   });
  },
  async listPromotions({principal,limit=50}={}){adminCheck(principal);int(limit,1,100);return repo.transaction(async tx=>{await actorCheck(tx,principal);return (await tx.listPromotions(limit)).map(p=>({promotionId:p.id,kind:p.kind,planId:p.plan_id,discountType:p.discount_type,discountValue:p.discount_value,maxRedemptions:p.max_redemptions,startsAt:new Date(p.starts_at).toISOString(),expiresAt:new Date(p.expires_at).toISOString(),active:p.active,firstPurchaseOnly:p.first_purchase_only}));});},
  async disablePromotion({principal,promotionId}={}){adminCheck(principal);uuid(promotionId);return repo.transaction(async tx=>{const actor=await actorCheck(tx,principal),p=await tx.lockPromotion(promotionId);if(!p)fail('PROMOTION_NOT_FOUND');if(p.active){await tx.disablePromotion(p.id);await audit(tx,p.id,null,'disabled',clock(),actor);}return {promotionId:p.id,active:false};});},
  // Caller derives tenant and payer from verified session; never accepts customer-provided identity as authorization.
  async reserveQuote({tenantId,payerId,planId,code}={}){
   if(!enabled)fail('PROMOTIONS_DISABLED');const tid=stringId(tenantId),pid=payer(payerId),plan=stringId(planId),hash=codeDigest(code);
   return repo.transaction(async tx=>{
    if(!await tx.getMember(tid,pid))fail('ACCESS_DENIED');await tx.lockTenant(tid);await tx.lockPayer(pid);const p=await tx.lockPromotionByCode(hash),now=clock();
    if(!p||!p.active||p.plan_id!==plan||new Date(p.starts_at)>now||new Date(p.expires_at)<=now||p.eligible_tenant_id&&p.eligible_tenant_id!==tid||p.eligible_payer_id&&p.eligible_payer_id!==pid)fail('PROMOTION_INELIGIBLE');
    if(p.referrer_tenant_id&&(p.referrer_tenant_id===tid||await tx.getMember(p.referrer_tenant_id,pid)))fail('SELF_REFERRAL');
    await tx.expireQuotes(p.id,now);const previous=await tx.findPrevious(p.id,tid,pid);if(previous){if(previous.state==='reserved'&&previous.tenant_id===tid&&previous.payer_id===pid&&previous.plan_id===plan)return result(previous);fail('PROMOTION_ALREADY_USED');}
    if(p.first_purchase_only){await tx.expireFirstPurchaseQuotes(tid,pid,now);if(await tx.hasPaid(tid,pid)||await tx.findFirstPurchaseQuote(tid,pid))fail('PROMOTION_INELIGIBLE');}
    if(await tx.countRedemptions(p.id)>=p.max_redemptions)fail('PROMOTION_CAP_REACHED');
    const version=await tx.getPlan(plan);if(!version||version.currency!=='XTR')fail('PLAN_UNAVAILABLE');const base=amount(version.amount),discount=p.discount_type==='basis_points'?Number(BigInt(base)*BigInt(p.discount_value)/10000n):amount(p.discount_value);
    if(discount<1||discount>=base)fail('DISCOUNT_NOT_PAYABLE');
    const q={id:randomUUID(),promotion_id:p.id,tenant_id:tid,payer_id:pid,plan_id:plan,plan_version_id:version.version_id,name:version.name,limits:structuredClone(version.limits),duration_days:version.duration_days,list_amount:base,discount_amount:discount,payable_amount:base-discount,currency:'XTR',referrer_tenant_id:p.referrer_tenant_id??null,first_purchase_only:p.first_purchase_only,state:'reserved',created_at:now,expires_at:new Date(Math.min(new Date(p.expires_at).getTime(),now.getTime()+quoteTtlMs))};
    await tx.insertQuote(q);await audit(tx,p.id,q.id,'reserved',now);return result(q);
   });
  },
  // Staging bind: does NOT create orders. The existing billing checkout has no discounted-order creator.
  async bindOrder({quoteId,tenantId,payerId,orderId}={}){
   if(!enabled)fail('PROMOTIONS_DISABLED');uuid(quoteId);uuid(orderId);const tid=stringId(tenantId),pid=payer(payerId);
   return repo.transaction(async tx=>{
    if(!await tx.getMember(tid,pid))fail('ACCESS_DENIED');const q=await tx.lockQuote(quoteId),now=clock();if(!q||q.tenant_id!==tid||q.payer_id!==pid)fail('QUOTE_NOT_FOUND');
    if(q.state==='bound'&&q.order_id===orderId)return result(q);
    if(q.state!=='reserved'||new Date(q.expires_at)<=now)fail('QUOTE_UNAVAILABLE');
    if(q.first_purchase_only&&await tx.hasPaid(tid,pid))fail('PROMOTION_INELIGIBLE');
    const order=await tx.getOrder(orderId);if(!orderMatches(q,order)||order.state!=='pending')fail('ORDER_MISMATCH');
    const bound=await tx.bindQuote(q.id,orderId,now);if(!bound)fail('QUOTE_UNAVAILABLE');await audit(tx,q.promotion_id,q.id,'bound',now);return result(bound);
   });
  },
  // Internal reconciliation only after corresponding verified payment already exists in billing_payments.
  async settleQuote({quoteId,chargeId}={}){
   if(!settlementEnabled)fail('SETTLEMENT_DISABLED');uuid(quoteId);stringId(chargeId);
   return repo.transaction(async tx=>{
    const q=await tx.lockQuote(quoteId);if(!q)fail('QUOTE_NOT_FOUND');if(q.state==='settled'&&q.charge_id===chargeId)return result(q);if(q.state!=='bound')fail('QUOTE_UNAVAILABLE');
    const payment=await tx.getPayment(chargeId),order=await tx.getOrder(q.order_id);
    if(order?.promo_quote_id)fail('INTEGRATED_BILLING_REQUIRED');
    if(!payment||!orderMatches(q,order)||order.state!=='paid'||payment.order_id!==q.order_id||payment.tenant_id!==q.tenant_id||payment.payer_id!==q.payer_id||payment.currency!=='XTR'||amount(payment.amount)!==q.payable_amount||payment.refunded_at||new Date(payment.paid_at)<new Date(q.bound_at)||new Date(payment.paid_at)>new Date(q.expires_at))fail('PAYMENT_MISMATCH');
    const now=clock(),settled=await tx.settleQuote(q.id,chargeId,now);if(!settled)fail('QUOTE_UNAVAILABLE');await audit(tx,q.promotion_id,q.id,'settled',now);return result(settled);
   });
  }
 };
}
export function createPromotionRepository(pool){return {async transaction(fn){const db=await pool.connect();const q=(sql,p=[])=>db.query(sql,p),one=async(...args)=>(await q(...args)).rows[0]??null;try{
 await q('BEGIN');const tx={
  getAdmin:id=>one('SELECT id,role,active FROM saas_admins WHERE id=$1 FOR SHARE',[id]),
  getMember:async(t,p)=>!!await one("SELECT 1 FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.role IN ('customer','channel_manager') AND NOT u.disabled AND NOT t.disabled",[t,p]),
  lockTenant:id=>one('SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[id]),
  lockPayer:id=>one('SELECT id FROM saas_users WHERE id=$1 FOR UPDATE',[id]),
  tenantExists:async t=>!!await one('SELECT 1 FROM saas_tenants WHERE id=$1 AND NOT disabled',[t]),
  hasPaid:async(t,p)=>!!await one('SELECT 1 FROM billing_payments WHERE tenant_id=$1 OR payer_id=$2 LIMIT 1',[t,p]),
  getPlan:id=>one('SELECT p.id,v.id AS version_id,v.name,v.amount,v.currency,v.duration_days,v.limits FROM billing_plans p JOIN billing_plan_versions v ON v.id=p.current_version_id AND v.plan_id=p.id WHERE p.id=$1 AND p.active AND v.currency=\'XTR\' AND v.amount>0',[id]),
  insertPromotion:p=>one('INSERT INTO billing_promotions(id,code_hash,kind,discount_type,discount_value,plan_id,starts_at,expires_at,max_redemptions,referrer_tenant_id,eligible_tenant_id,eligible_payer_id,first_purchase_only,active,created_at,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT(code_hash) DO NOTHING RETURNING *',[p.id,p.code_hash,p.kind,p.discount_type,p.discount_value,p.plan_id,p.starts_at,p.expires_at,p.max_redemptions,p.referrer_tenant_id,p.eligible_tenant_id,p.eligible_payer_id,p.first_purchase_only,p.active,p.created_at,p.created_by]),
  lockPromotionByCode:hash=>one('SELECT * FROM billing_promotions WHERE code_hash=$1 FOR UPDATE',[hash]),
  lockPromotion:id=>one('SELECT * FROM billing_promotions WHERE id=$1 FOR UPDATE',[id]),
  listPromotions:async limit=>(await q('SELECT id,kind,plan_id,discount_type,discount_value,max_redemptions,starts_at,expires_at,active,first_purchase_only FROM billing_promotions ORDER BY created_at DESC,id DESC LIMIT $1',[limit])).rows,
  disablePromotion:id=>q('UPDATE billing_promotions SET active=false WHERE id=$1',[id]),
  expireQuotes:(id,now)=>q("UPDATE billing_promo_quotes SET state='expired' WHERE promotion_id=$1 AND state='reserved' AND expires_at<=$2",[id,now]),
  expireFirstPurchaseQuotes:(t,p,now)=>q("UPDATE billing_promo_quotes SET state='expired' WHERE first_purchase_only AND (tenant_id=$1 OR payer_id=$2) AND state='reserved' AND expires_at<=$3",[t,p,now]),
  findFirstPurchaseQuote:(t,p)=>one("SELECT id FROM billing_promo_quotes WHERE first_purchase_only AND (tenant_id=$1 OR payer_id=$2) AND state IN ('reserved','bound','settled') LIMIT 1",[t,p]),
  findPrevious:(id,t,p)=>one("SELECT * FROM billing_promo_quotes WHERE promotion_id=$1 AND (tenant_id=$2 OR payer_id=$3) AND state IN ('reserved','bound','settled') LIMIT 1",[id,t,p]),
  countRedemptions:async id=>(await one("SELECT count(*)::int AS n FROM billing_promo_quotes WHERE promotion_id=$1 AND state IN ('reserved','bound','settled')",[id])).n,
  insertQuote:v=>one('INSERT INTO billing_promo_quotes(id,promotion_id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,duration_days,list_amount,discount_amount,payable_amount,currency,referrer_tenant_id,first_purchase_only,state,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *',[v.id,v.promotion_id,v.tenant_id,v.payer_id,v.plan_id,v.plan_version_id,v.name,JSON.stringify(v.limits),v.duration_days,v.list_amount,v.discount_amount,v.payable_amount,v.currency,v.referrer_tenant_id,v.first_purchase_only,v.state,v.created_at,v.expires_at]),
  lockQuote:id=>one('SELECT * FROM billing_promo_quotes WHERE id=$1 FOR UPDATE',[id]),
  getOrder:id=>one('SELECT * FROM billing_orders WHERE id=$1 FOR UPDATE',[id]),
  getPayment:id=>one('SELECT * FROM billing_payments WHERE charge_id=$1 FOR UPDATE',[id]),
  bindQuote:(id,order,now)=>one("UPDATE billing_promo_quotes SET order_id=$2,bound_at=$3,state='bound' WHERE id=$1 AND state='reserved' RETURNING *",[id,order,now]),
  settleQuote:(id,charge,now)=>one("UPDATE billing_promo_quotes SET charge_id=$2,settled_at=$3,state='settled' WHERE id=$1 AND state='bound' RETURNING *",[id,charge,now]),
  audit:a=>q('INSERT INTO billing_promo_audit(promotion_id,quote_id,event,at,admin_id) VALUES($1,$2,$3,$4,$5)',[a.promotion_id,a.quote_id,a.event,a.at,a.admin_id]),
 };const result=await fn(tx);await q('COMMIT');return result;}catch(e){try{await q('ROLLBACK');}catch{}throw e;}finally{db.release();}}};}

