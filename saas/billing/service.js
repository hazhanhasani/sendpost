import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

export class BillingError extends Error {constructor(code) { super(code); this.name='BillingError'; this.code=code; }}
const fail=code=>{throw new BillingError(code);};
const DAY=86400000;
const id=value=>typeof value==='string'&&value.length>0&&value.length<=128?value:fail('INVALID_ID');
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)?value:fail('INVALID_ID');
const payer=value=>{if ((typeof value!=='string'&&typeof value!=='number')||(typeof value==='number'&&!Number.isSafeInteger(value))) fail('INVALID_PAYER');const s=String(value);if(!/^[1-9]\d{0,15}$/.test(s)||BigInt(s)>4503599627370495n)fail('INVALID_PAYER');return s;};
const amount=value=>{const n=typeof value==='string'&&/^\d+$/.test(value)?Number(value):value;if(!Number.isSafeInteger(n)||n<1||n>2147483647)fail('INVALID_AMOUNT');return n;};
const payload=value=>typeof value==='string'&&/^sp:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)?value.slice(3):fail('INVALID_PAYLOAD');
const numDays=value=>{if(!Number.isSafeInteger(value)||value<1||value>3660)fail('INVALID_DURATION');return value;};
const checked=(o,receipt,from)=>{if(!o||o.payer_id!==payer(from)||receipt.currency!=='XTR'||receipt.currency!==o.currency||amount(receipt.total_amount)!==amount(o.amount))fail('PAYMENT_MISMATCH');};
function invoiceFor(o){if(o.currency!=='XTR')fail('PLAN_UNAVAILABLE');const n=amount(o.amount),days=numDays(o.duration_days);return {orderId:o.id,invoice:{title:Array.from(o.name).slice(0,32).join(''),description:`SendPost Subscription (${days} days)`,payload:`sp:${o.id}`,currency:'XTR',prices:[{label:Array.from(o.name).slice(0,64).join(''),amount:n}],start_parameter:`order_${o.id}`}};}
const time=x=>new Date(x).getTime();
function quoteMatches(o,q){return !!q&&q.id===o.promo_quote_id&&q.order_id===o.id&&q.tenant_id===o.tenant_id&&q.payer_id===o.payer_id&&q.plan_id===o.plan_id&&q.plan_version_id===o.plan_version_id&&q.name===o.name&&q.currency==='XTR'&&o.currency==='XTR'&&amount(q.payable_amount)===amount(o.amount)&&amount(q.list_amount)-amount(q.discount_amount)===amount(q.payable_amount)&&q.duration_days===o.duration_days&&isDeepStrictEqual(q.limits,o.limits)&&time(o.created_at)>=time(q.created_at)&&time(o.created_at)<time(q.expires_at)&&time(o.expires_at)>time(o.created_at)&&time(o.expires_at)<=time(q.expires_at);}
// Global billing order: tenant -> payer -> order -> quote -> payment. Quote creation uses tenant+payer then quote; no existing order is locked except its own pending retry.
async function lockIdentity(tx,tenantId,payerId){await tx.lockTenant(tenantId);await tx.lockPayer(payerId);}
async function lockExistingOrder(tx,orderId){const initial=await tx.findOrder(orderId);if(!initial)fail('PAYMENT_MISMATCH');await lockIdentity(tx,initial.tenant_id,initial.payer_id);const o=await tx.lockOrder(orderId);if(!o||o.tenant_id!==initial.tenant_id||o.payer_id!==initial.payer_id)fail('PAYMENT_MISMATCH');return o;}
async function linkedQuote(tx,order){const q=await tx.lockQuoteByOrder(order.id);if(!order.promo_quote_id){if(q)fail('PROMOTION_STATE_MISMATCH');return null;}if(!quoteMatches(order,q))fail('PROMOTION_STATE_MISMATCH');return q;}
function checkoutVerified(order,q){return !!order.checkout_at&&!!q.bound_at&&time(order.checkout_at)>=time(q.bound_at)&&time(order.checkout_at)<time(order.expires_at)&&time(order.checkout_at)<time(q.expires_at);}

/** No outbound API calls. Caller must authenticate tenant membership and verified Telegram webhook.
 * Discounted orders require separate explicit feature flag; already-paid verified receipts reconcile even if disabled. */
export function createBillingService(repo,{enabled=false,discountedOrdersEnabled=false,clock=()=>new Date(),invoiceTtlMs=900000}={}) {
  async function fullPrice(tx,p,tid,pid){
    if(!p||!p.active||p.currency!=='XTR')fail('PLAN_UNAVAILABLE');
    const n=amount(p.amount),days=numDays(p.duration_days);
    if(typeof p.name!=='string'||!p.name.trim()||!p.limits||typeof p.limits!=='object'||Array.isArray(p.limits))fail('INVALID_PLAN');
    const created=clock(),order={id:randomUUID(),tenant_id:tid,payer_id:pid,plan_id:id(p.id),plan_version_id:id(p.version_id),name:p.name,limits:structuredClone(p.limits),amount:n,currency:'XTR',duration_days:days,state:'pending',created_at:created,expires_at:new Date(created.getTime()+invoiceTtlMs)};
    await tx.insertOrder(order);return invoiceFor(order);
  }
  return {
    async createOrder({tenantId,payerId,planId,quoteId}) {
      if(!enabled)fail('BILLING_DISABLED');
      const tid=id(tenantId),pid=payer(payerId),plan=id(planId);
      if(quoteId!==undefined&&quoteId!==null){
        if(!discountedOrdersEnabled)fail('DISCOUNTED_ORDERS_DISABLED');uuid(quoteId);
        return repo.transaction(async tx=>{
          await lockIdentity(tx,tid,pid);if(!await tx.getMember(tid,pid))fail('ACCESS_DENIED');
          const q=await tx.lockQuote(quoteId),now=clock();if(!q||q.tenant_id!==tid||q.payer_id!==pid||q.plan_id!==plan)fail('QUOTE_NOT_FOUND');
          if(q.state==='bound'&&q.order_id){const o=await tx.lockOrder(q.order_id);if(!o||o.state!=='pending'||!quoteMatches(o,q)||time(o.expires_at)<=time(now))fail('QUOTE_UNAVAILABLE');return invoiceFor(o);}
          if(q.state!=='reserved'||time(q.expires_at)<=time(now))fail('QUOTE_UNAVAILABLE');
          if(q.currency!=='XTR'||amount(q.list_amount)-amount(q.discount_amount)!==amount(q.payable_amount)||typeof q.name!=='string'||!q.name.trim()||!q.limits||typeof q.limits!=='object'||Array.isArray(q.limits))fail('INVALID_QUOTE');
          if(q.first_purchase_only&&await tx.hasPaid(tid,pid))fail('PROMOTION_INELIGIBLE');
          const order={id:randomUUID(),tenant_id:tid,payer_id:pid,plan_id:plan,plan_version_id:id(q.plan_version_id),name:q.name,limits:structuredClone(q.limits),amount:amount(q.payable_amount),currency:'XTR',duration_days:numDays(q.duration_days),state:'pending',created_at:now,expires_at:new Date(Math.min(time(q.expires_at),now.getTime()+invoiceTtlMs)),promo_quote_id:q.id};
          await tx.insertOrder(order);const bound=await tx.bindPromoQuote(q.id,order.id,now);if(!bound||!quoteMatches(order,bound))fail('PROMOTION_STATE_MISMATCH');
          await tx.promoAudit({promotion_id:q.promotion_id,quote_id:q.id,event:'bound',at:now,admin_id:null});return invoiceFor(order);
        });
      }
      return repo.transaction(async tx=>{
        await lockIdentity(tx,tid,pid);if(!await tx.getMember(tid,pid))fail('ACCESS_DENIED');
        return fullPrice(tx,await tx.getPlan(plan),tid,pid);
      });
    },
    async createTelegramInvoice({tenantId,payerId,planVersionId,channelId,requestId}){
      if(!enabled)fail('BILLING_DISABLED');
      const tid=id(tenantId),pid=payer(payerId),version=id(planVersionId);
      if(typeof requestId!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(requestId)||!Number.isSafeInteger(Number(requestId))
        ||typeof channelId!=='string'||!/^-100[0-9]{1,13}$/.test(channelId)||!Number.isSafeInteger(Number(channelId)))fail('INVALID_ID');
      return repo.transaction(async tx=>{
        await lockIdentity(tx,tid,pid);
        if(!await tx.getMember(tid,pid))fail('ACCESS_DENIED');
        const prior=await tx.lookupIntent(tid,pid,requestId);
        if(prior){
          if(prior.plan_version_id!==version||prior.channel_id!==channelId)fail('REQUEST_CONFLICT');
          if(prior.state!=='pending'||time(prior.expires_at)<=time(clock()))fail('ORDER_UNAVAILABLE');
          return invoiceFor(prior);
        }
        const plan=await tx.currentVersion(version);
        if(!plan||plan.version_id!==version)fail('PLAN_UNAVAILABLE');
        const invoice=await fullPrice(tx,plan,tid,pid);
        await tx.saveIntent(tid,pid,requestId,channelId,invoice.orderId);
        return invoice;
      });
    },
    async preCheckout(q) {
      if(!enabled)return {ok:false,error:'BILLING_DISABLED'};
      try{return await repo.transaction(async tx=>{
        const order=await lockExistingOrder(tx,payload(q?.invoice_payload));checked(order,q,q?.from?.id);const checkout=id(q.id),quote=await linkedQuote(tx,order),now=clock();
        if(!await tx.getMember(order.tenant_id,order.payer_id))fail('ACCESS_DENIED');
        if(quote&&!discountedOrdersEnabled)fail('DISCOUNTED_ORDERS_DISABLED');
        if(order.state==='checkout'&&order.checkout_id===checkout){if(quote&&(quote.state!=='bound'||!checkoutVerified(order,quote)))fail('PROMOTION_STATE_MISMATCH');return {ok:true};}
        if(order.state!=='pending'||time(order.expires_at)<=time(now))fail('ORDER_UNAVAILABLE');
        if(await tx.hasFirstPurchaseCheckout(order.tenant_id,order.payer_id,order.id))fail('FIRST_PURCHASE_CHECKOUT_OPEN');
        if(quote){if(quote.state!=='bound'||time(quote.expires_at)<=time(now))fail('QUOTE_UNAVAILABLE');if(quote.first_purchase_only&&(await tx.hasPaid(order.tenant_id,order.payer_id)||await tx.hasOtherCheckout(order.tenant_id,order.payer_id,order.id)))fail('PROMOTION_INELIGIBLE');}
        const claimed=await tx.claimCheckout(order.id,checkout,now);if(!claimed)fail('ORDER_UNAVAILABLE');return {ok:true};
      });}catch(e){if(e instanceof BillingError)return {ok:false,error:e.code};throw e;}
    },
    async successfulPayment(message) {
      const r=message?.successful_payment;if(!r||r.is_recurring||r.is_first_recurring||r.subscription_expiration_date!=null)fail('INVALID_PAYMENT');const charge=id(r.telegram_payment_charge_id);
      return repo.transaction(async tx=>{
        const order=await lockExistingOrder(tx,payload(r.invoice_payload));checked(order,r,message?.from?.id);const quote=await linkedQuote(tx,order);
        const previous=await tx.getPayment(charge);
        if(previous){if(previous.order_id!==order.id||previous.payer_id!==order.payer_id||previous.tenant_id!==order.tenant_id||previous.currency!=='XTR'||amount(previous.amount)!==amount(order.amount)||quote&&(quote.state!=='settled'||quote.charge_id!==charge))fail('PAYMENT_MISMATCH');return {duplicate:true,orderId:order.id};}
        if(order.state==='paid')fail('ORDER_ALREADY_PAID');if(order.state!=='checkout')fail('ORDER_NOT_CHECKED_OUT');
        if(quote&&(quote.state!=='bound'||!checkoutVerified(order,quote)))fail('PROMOTION_STATE_MISMATCH');
        const now=clock(),latest=await tx.latestSubscription(order.tenant_id),starts=new Date(Math.max(now.getTime(),latest?new Date(latest.ends_at).getTime():0)),ends=new Date(starts.getTime()+numDays(order.duration_days)*DAY);
        const payment={charge_id:charge,order_id:order.id,tenant_id:order.tenant_id,payer_id:order.payer_id,amount:amount(order.amount),currency:'XTR',paid_at:now};
        const sub={id:randomUUID(),order_id:order.id,tenant_id:order.tenant_id,plan_id:order.plan_id,plan_version_id:order.plan_version_id,limits:structuredClone(order.limits),starts_at:starts,ends_at:ends};
        await tx.insertPayment(payment);await tx.insertSubscription(sub);await tx.markPaid(order.id);
        if(quote){const settled=await tx.settlePromoQuote(quote.id,charge,now);if(!settled||settled.state!=='settled'||settled.charge_id!==charge)fail('PROMOTION_STATE_MISMATCH');await tx.promoAudit({promotion_id:quote.promotion_id,quote_id:quote.id,event:'settled',at:now,admin_id:null});}
        return {duplicate:false,orderId:order.id,subscription:sub};
      });
    },
    async entitlement(tenantId) {const row=await repo.transaction(tx=>tx.entitlement(id(tenantId),clock()));return row??null;}
  };
}
