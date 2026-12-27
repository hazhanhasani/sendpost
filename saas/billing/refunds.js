import {randomUUID,createHash,timingSafeEqual} from 'node:crypto';
import {canAdmin} from '../admin/auth.js';
export class RefundError extends Error{constructor(code){super(code);this.code=code;this.name='RefundError';}}
const fail=code=>{throw new RefundError(code);};
const roles=new Set(['super_admin','finance_manager']);
const reasons=new Set(['customer_support','duplicate_purchase','service_issue','other']);
const digest=s=>createHash('sha256').update(s).digest();
const validSecret=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{16,256}$/.test(s);
const chargeId=x=>typeof x==='string'&&x.length>0&&x.length<=128?x:fail('INVALID_CHARGE');
const amount=x=>{const n=typeof x==='string'&&/^\d+$/.test(x)?Number(x):x;if(!Number.isSafeInteger(n)||n<1||n>2147483647)fail('INVALID_AMOUNT');return n;};
const validOrder=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
/** Pending requests are disabled by default; no outbound refund API is implemented. Receipt reconciliation has its own verified secret. */
export function createRefundService(repo,{enabled=false,webhookSecret,clock=()=>new Date()}={}){
 if(!repo||typeof repo.transaction!=='function'||typeof enabled!=='boolean')throw Error('INVALID_REFUND_CONFIG');
 const webhookDigest=validSecret(webhookSecret)?digest(webhookSecret):null;
 const audit=(tx,refund,event,at,adminId=null)=>tx.audit({refund_id:refund.id,event,at,admin_id:adminId});
 return {
  async requestRefund({principal,chargeId:charge,reason='other'}={}){
   if(!enabled)fail('REFUNDS_DISABLED');
   if(!canAdmin(principal,'billing.write')||!roles.has(principal.role))fail('ACCESS_DENIED');
   chargeId(charge);if(!reasons.has(reason))fail('INVALID_REASON');
   return repo.transaction(async tx=>{
    const actor=await tx.getAdmin(principal.id);
    if(!actor?.active||!roles.has(actor.role))fail('ACCESS_DENIED');
    const payment=await tx.lockPayment(charge);if(!payment||payment.currency!=='XTR')fail('PAYMENT_NOT_FOUND');
    const existing=await tx.getRefund(charge);if(existing)return existing;
    if(payment.refunded_at)fail('ALREADY_REFUNDED');
    const now=clock(),row={id:randomUUID(),charge_id:charge,order_id:payment.order_id,tenant_id:payment.tenant_id,amount:amount(payment.amount),currency:'XTR',reason,state:'pending',requested_by:actor.id,requested_at:now};
    const result=await tx.insertRefund(row);await audit(tx,row,'requested',now,actor.id);return result;
   });
  },
  // Only from the bot's server webhook. Never accept a client JSON boolean as verification.
  async confirmTelegramRefund({update,secret}={}){
   if(!webhookDigest||!validSecret(secret)||!timingSafeEqual(webhookDigest,digest(secret)))fail('UNVERIFIED_RECEIPT');
   const r=update?.message?.refunded_payment,id=update?.update_id;if(!r||!Number.isSafeInteger(id)||id<0||r.currency!=='XTR'||!Number.isSafeInteger(r.total_amount)||r.total_amount<1||typeof r.invoice_payload!=='string'||!r.invoice_payload.startsWith('sp:')||!validOrder(r.invoice_payload.slice(3)))fail('INVALID_RECEIPT');
   const charge=chargeId(r.telegram_payment_charge_id),order=r.invoice_payload.slice(3);
   return repo.transaction(async tx=>{
    const initial=await tx.findPayment(charge);if(!initial)fail('RECEIPT_MISMATCH');await tx.lockTenant(initial.tenant_id);await tx.lockPayer(initial.payer_id);
    const payment=await tx.lockPayment(charge);
    if(!payment||payment.tenant_id!==initial.tenant_id||payment.payer_id!==initial.payer_id||payment.currency!=='XTR'||payment.order_id!==order||amount(payment.amount)!==r.total_amount)fail('RECEIPT_MISMATCH');
    let refund=await tx.getRefund(charge);
    if(refund&&(refund.order_id!==order||refund.tenant_id!==payment.tenant_id||amount(refund.amount)!==amount(payment.amount)||refund.currency!=='XTR'))fail('REFUND_STATE_MISMATCH');
    if(refund?.state==='confirmed'){if(!payment.refunded_at)fail('REFUND_STATE_MISMATCH');return {duplicate:true,refundId:refund.id};}
    if(payment.refunded_at)fail('REFUND_STATE_MISMATCH');
    const now=clock();
    if(!refund){refund={id:randomUUID(),charge_id:charge,order_id:order,tenant_id:payment.tenant_id,amount:amount(payment.amount),currency:'XTR',reason:'provider_receipt',state:'pending',requested_by:null,requested_at:now};await tx.insertRefund(refund);}
    if(!await tx.markRefunded(charge,now)||!await tx.revokeSubscription(order,payment.tenant_id,now))fail('REFUND_STATE_MISMATCH');
    const final=await tx.confirmRefund(charge,now,id);if(!final)fail('REFUND_STATE_MISMATCH');
    const quote=await tx.lockPromoQuote(order);if(quote){if(quote.state!=='settled'||quote.charge_id!==charge||quote.tenant_id!==payment.tenant_id||quote.payer_id!==payment.payer_id||amount(quote.payable_amount)!==amount(payment.amount)||!await tx.refundPromoQuote(quote.id,now))fail('REFUND_STATE_MISMATCH');await tx.promoRefundAudit(quote,now);}
    await audit(tx,refund,'provider_confirmed',now);return {duplicate:false,refundId:refund.id};
   });
  }
 };
}
export function createRefundRepository(pool){return {async transaction(fn){const db=await pool.connect();const q=(sql,p=[])=>db.query(sql,p),one=async(...args)=>(await q(...args)).rows[0]??null;try{
 await q('BEGIN');const tx={
  getAdmin:id=>one('SELECT id,role,active FROM saas_admins WHERE id=$1 FOR SHARE',[id]),
  findPayment:charge=>one('SELECT tenant_id,payer_id FROM billing_payments WHERE charge_id=$1',[charge]),
  lockPayment:charge=>one('SELECT charge_id,order_id,tenant_id,payer_id,amount,currency,refunded_at FROM billing_payments WHERE charge_id=$1 FOR UPDATE',[charge]),
  getRefund:charge=>one('SELECT * FROM billing_refunds WHERE charge_id=$1',[charge]),
  insertRefund:r=>one('INSERT INTO billing_refunds(id,charge_id,order_id,tenant_id,amount,currency,reason,state,requested_by,requested_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',[r.id,r.charge_id,r.order_id,r.tenant_id,r.amount,r.currency,r.reason,r.state,r.requested_by,r.requested_at]),
  lockTenant:id=>one('SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[id]),
  lockPayer:id=>one('SELECT id FROM saas_users WHERE id=$1 FOR UPDATE',[id]),
  lockPromoQuote:order=>one('SELECT * FROM billing_promo_quotes WHERE order_id=$1 FOR UPDATE',[order]),
  refundPromoQuote:async(id,now)=>!!await one("UPDATE billing_promo_quotes SET refunded_at=$2 WHERE id=$1 AND state='settled' AND refunded_at IS NULL RETURNING id",[id,now]),
  promoRefundAudit:(quote,now)=>q("INSERT INTO billing_promo_audit(promotion_id,quote_id,event,at,admin_id) VALUES($1,$2,'refunded',$3,NULL)",[quote.promotion_id,quote.id,now]),
  markRefunded:async(charge,now)=>!!await one('UPDATE billing_payments SET refunded_at=$2 WHERE charge_id=$1 AND refunded_at IS NULL RETURNING charge_id',[charge,now]),
  revokeSubscription:async(order,tenant,now)=>!!await one('UPDATE billing_subscriptions SET revoked_at=COALESCE(revoked_at,$3) WHERE order_id=$1 AND tenant_id=$2 RETURNING id',[order,tenant,now]),
  confirmRefund:(charge,now,updateId)=>one("UPDATE billing_refunds SET state='confirmed',confirmed_at=$2,provider_update_id=$3 WHERE charge_id=$1 AND state='pending' RETURNING *",[charge,now,updateId]),
  audit:a=>q('INSERT INTO billing_refund_audit(refund_id,event,at,admin_id) VALUES($1,$2,$3,$4)',[a.refund_id,a.event,a.at,a.admin_id]),
 };const result=await fn(tx);await q('COMMIT');return result;}catch(e){try{await q('ROLLBACK');}catch{}throw e;}finally{db.release();}}};}

