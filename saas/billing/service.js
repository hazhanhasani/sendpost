import {randomUUID} from 'node:crypto';

export class BillingError extends Error {
  constructor(code) { super(code); this.name='BillingError'; this.code=code; }
}
const fail=code=>{throw new BillingError(code);};
const DAY=86400000;
const id=value=>typeof value==='string'&&value.length>0&&value.length<=128?value:fail('INVALID_ID');
const payer=value=>{
  if ((typeof value!=='string'&&typeof value!=='number')||(typeof value==='number'&&!Number.isSafeInteger(value))) fail('INVALID_PAYER');
  const s=String(value);if(!/^[1-9]\d{0,15}$/.test(s)||BigInt(s)>4503599627370495n)fail('INVALID_PAYER');return s;
};
const amount=value=>{const n=typeof value==='string'&&/^\d+$/.test(value)?Number(value):value;if(!Number.isSafeInteger(n)||n<1||n>2147483647)fail('INVALID_AMOUNT');return n;};
const payload=value=>typeof value==='string'&&/^sp:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)?value.slice(3):fail('INVALID_PAYLOAD');
const numDays=value=>{if(!Number.isSafeInteger(value)||value<1||value>3660)fail('INVALID_DURATION');return value;};
const checked=(o,receipt,from)=>{if(!o||o.payer_id!==payer(from)||receipt.currency!=='XTR'||receipt.currency!==o.currency||amount(receipt.total_amount)!==amount(o.amount))fail('PAYMENT_MISMATCH');};

/** No outbound API calls. The caller must authenticate tenant membership and Telegram webhook
 * secret before invoking this service; do not expose successfulPayment as a client API. */
export function createBillingService(repo,{enabled=false,clock=()=>new Date(),invoiceTtlMs=900000}={}) {
  return {
    async createOrder({tenantId,payerId,planId}) {
      if(!enabled)fail('BILLING_DISABLED');
      const tid=id(tenantId),pid=payer(payerId),plan=id(planId);
      return repo.transaction(async tx=>{
        const p=await tx.getPlan(plan);
        if(!p||!p.active||p.currency!=='XTR')fail('PLAN_UNAVAILABLE');
        const n=amount(p.amount),days=numDays(p.duration_days);
        if(typeof p.name!=='string'||!p.name.trim())fail('INVALID_PLAN');
        if(!p.limits||typeof p.limits!=='object'||Array.isArray(p.limits))fail('INVALID_PLAN');
        const created=clock();const order={id:randomUUID(),tenant_id:tid,payer_id:pid,plan_id:plan,plan_version_id:id(p.version_id),name:p.name,limits:structuredClone(p.limits),amount:n,currency:'XTR',duration_days:days,state:'pending',created_at:created,expires_at:new Date(created.getTime()+invoiceTtlMs)};
        await tx.insertOrder(order);
        const title=Array.from(p.name).slice(0,32).join('');
        return {orderId:order.id,invoice:{title,description:`SendPost Subscription (${days} days)`,payload:`sp:${order.id}`,currency:'XTR',prices:[{label:Array.from(p.name).slice(0,64).join(''),amount:n}],start_parameter:`order_${order.id}`}};
      });
    },
    async preCheckout(q) {
      if(!enabled)return {ok:false,error:'BILLING_DISABLED'};
      try{return await repo.transaction(async tx=>{
        const order=await tx.lockOrder(payload(q?.invoice_payload));
        checked(order,q,q?.from?.id);
        const checkout=id(q.id);
        if (order.state==='checkout'&&order.checkout_id===checkout) return {ok:true};
        if(order.state!=='pending'||new Date(order.expires_at)<=clock())fail('ORDER_UNAVAILABLE');
        await tx.claimCheckout(order.id,checkout);return {ok:true};
      });}catch(e){if(e instanceof BillingError)return {ok:false,error:e.code};throw e;}
    },
    async successfulPayment(message) {
      const r=message?.successful_payment;if(!r||r.is_recurring||r.is_first_recurring)fail('INVALID_PAYMENT');
      const charge=id(r.telegram_payment_charge_id);
      return repo.transaction(async tx=>{
        const order=await tx.lockOrder(payload(r.invoice_payload));checked(order,r,message?.from?.id);
        const previous=await tx.getPayment(charge);
        if(previous){if(previous.order_id!==order.id||previous.payer_id!==order.payer_id||amount(previous.amount)!==amount(order.amount))fail('PAYMENT_MISMATCH');return {duplicate:true,orderId:order.id};}
        if(order.state==='paid')fail('ORDER_ALREADY_PAID');
        if(order.state!=='checkout')fail('ORDER_NOT_CHECKED_OUT');
        // Serialize cross-order purchases for this tenant. Never replace an already bought term.
        await tx.lockTenant(order.tenant_id);
        const now=clock(), latest=await tx.latestSubscription(order.tenant_id);
        const starts=new Date(Math.max(now.getTime(),latest?new Date(latest.ends_at).getTime():0));
        const ends=new Date(starts.getTime()+numDays(order.duration_days)*DAY);
        const payment={charge_id:charge,order_id:order.id,tenant_id:order.tenant_id,payer_id:order.payer_id,amount:amount(order.amount),currency:'XTR',paid_at:now};
        const sub={id:randomUUID(),order_id:order.id,tenant_id:order.tenant_id,plan_id:order.plan_id,plan_version_id:order.plan_version_id,limits:structuredClone(order.limits),starts_at:starts,ends_at:ends};
        await tx.insertPayment(payment);await tx.insertSubscription(sub);await tx.markPaid(order.id);
        return {duplicate:false,orderId:order.id,subscription:sub};
      });
    },
    async entitlement(tenantId) {
      const row=await repo.transaction(tx=>tx.entitlement(id(tenantId),clock()));return row??null;
    }
  };
}
