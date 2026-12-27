import test from 'node:test';
import assert from 'node:assert/strict';
import {createBillingService} from '../billing/service.js';
const qid='11111111-2222-4333-8444-555555555555',promo='11111111-2222-4333-8444-666666666666',now=Date.parse('2026-01-03T00:00:00Z');
const args={tenantId:'tenant1',payerId:'1000',planId:'p1',quoteId:qid};
function fixture(opts={}){
 const q={id:qid,promotion_id:promo,tenant_id:'tenant1',payer_id:'1000',plan_id:'p1',plan_version_id:'v1',name:'Basic',limits:{channels:1,posts:3},duration_days:30,list_amount:100,discount_amount:20,payable_amount:80,currency:'XTR',first_purchase_only:true,state:'reserved',created_at:new Date(now-1000),expires_at:new Date(now+60000)};
 const orders=[],payments=[],subscriptions=[],audit=[];let at=now,queue=Promise.resolve(),member=true;
 const repo={transaction(fn){const run=queue.then(()=>fn({
  getPlan:async()=>({id:'p1',active:true,version_id:'v2',name:'Basic new',amount:120,currency:'XTR',duration_days:30,limits:{channels:9}}),
  getMember:async(t,p)=>member&&t==='tenant1'&&p==='1000',
  lockTenant:async()=>{},lockPayer:async()=>{},findOrder:async id=>orders.find(o=>o.id===id),lockOrder:async id=>orders.find(o=>o.id===id),
  lockQuote:async id=>id===qid?q:null,lockQuoteByOrder:async id=>q.order_id===id?q:null,
  insertOrder:async o=>{orders.push({...o});return o;},
  bindPromoQuote:async (id,orderId,when)=>{Object.assign(q,{order_id:orderId,bound_at:when,state:'bound'});return q;},
  promoAudit:async a=>audit.push(a),
  hasPaid:async (t,p)=>payments.some(r=>r.tenant_id===t||r.payer_id===p),
  hasOtherCheckout:async(t,p,id)=>orders.some(o=>o.id!==id&&o.state==='checkout'&&(o.tenant_id===t||o.payer_id===p)),
  hasFirstPurchaseCheckout:async(t,p,id)=>q.first_purchase_only&&orders.some(o=>o.id!==id&&o.id===q.order_id&&o.state==='checkout'&&(o.tenant_id===t||o.payer_id===p)),
  claimCheckout:async(id,checkout,when)=>{const o=orders.find(o=>o.id===id);Object.assign(o,{checkout_id:checkout,checkout_at:when,state:'checkout'});return o;},
  getPayment:async charge=>payments.find(p=>p.charge_id===charge),
  latestSubscription:async()=>subscriptions.at(-1),
  insertPayment:async p=>{payments.push(p);return p;},insertSubscription:async s=>{subscriptions.push(s);return s;},
  markPaid:async id=>Object.assign(orders.find(o=>o.id===id),{state:'paid'}),
  settlePromoQuote:async(id,charge,when)=>Object.assign(q,{state:'settled',charge_id:charge,settled_at:when}),
  entitlement:async()=>subscriptions[0]
 }));queue=run.catch(()=>{});return run;}};
 return {service:createBillingService(repo,{enabled:true,discountedOrdersEnabled:true,clock:()=>new Date(at),...opts}),q,orders,payments,subscriptions,audit,setTime:t=>at=t,setMember:m=>member=m};
}
const checkout=(o,changes={})=>({id:'checkout1',from:{id:1000},currency:'XTR',total_amount:80,invoice_payload:o.invoice.payload,...changes});
const receipt=(o,charge='charge1',changes={})=>({from:{id:1000},successful_payment:{currency:'XTR',total_amount:80,invoice_payload:o.invoice.payload,telegram_payment_charge_id:charge,...changes}});
test('discounted gate off does not create full-price fallback silently',async()=>{const {service,orders}=fixture({discountedOrdersEnabled:false});await assert.rejects(service.createOrder(args),{code:'DISCOUNTED_ORDERS_DISABLED'});assert.equal(orders.length,0);});
test('exact quote creates one discounted order + binding; duplicate returns identical invoice; current list price ignored',async()=>{const {service,orders,q,audit}=fixture();const [a,b]=await Promise.all([service.createOrder(args),service.createOrder(args)]);assert.equal(a.orderId,b.orderId);assert.equal(a.invoice.prices[0].amount,80);assert.equal(orders.length,1);assert.equal(orders[0].plan_version_id,'v1');assert.deepEqual(orders[0].limits,{channels:1,posts:3});assert.equal(q.state,'bound');assert.equal(q.order_id,a.orderId);assert.equal(audit.length,1);});
test('membership, plan, payer and expired quote are fail-closed',async()=>{const {service,orders,setTime,setMember}=fixture();for(const change of [{tenantId:'other'},{payerId:'2000'},{planId:'other'}])await assert.rejects(service.createOrder({...args,...change}));setMember(false);await assert.rejects(service.createOrder(args),{code:'ACCESS_DENIED'});setMember(true);setTime(now+61000);await assert.rejects(service.createOrder(args),{code:'QUOTE_UNAVAILABLE'});assert.equal(orders.length,0);});
test('precheckout prevents invalid amount and revoked membership',async()=>{const {service,setMember}=fixture();const a=await service.createOrder(args);assert.equal((await service.preCheckout(checkout(a,{total_amount:100}))).ok,false);setMember(false);assert.equal((await service.preCheckout(checkout(a))).ok,false);});
test('accepted checkout before expiry permits late valid receipt and atomically settles one quote and entitlement',async()=>{const {service,q,payments,subscriptions,audit,setTime}=fixture();const a=await service.createOrder(args);assert.equal((await service.preCheckout(checkout(a))).ok,true);setTime(now+120000);const first=await service.successfulPayment(receipt(a));assert.equal(first.duplicate,false);assert.equal(q.state,'settled');assert.equal(q.charge_id,'charge1');assert.equal(payments.length,1);assert.equal(subscriptions.length,1);assert.equal((await service.successfulPayment(receipt(a))).duplicate,true);assert.equal(audit.length,2);await assert.rejects(service.successfulPayment(receipt(a,'charge2')),{code:'ORDER_ALREADY_PAID'});});
test('first purchase cannot checkout with another open order, and blocks competing full-price checkout',async()=>{const {service}=fixture();const a=await service.createOrder(args);const b=await service.createOrder({tenantId:'tenant1',payerId:'1000',planId:'p1'});assert.equal((await service.preCheckout(checkout(a))).ok,true);assert.equal((await service.preCheckout(checkout(b,{id:'checkout2',total_amount:120}))).ok,false);});
test('checkout after quote expiry denied; no receipt without verified checkout',async()=>{const {service,setTime,q}=fixture();const a=await service.createOrder(args);setTime(now+61000);assert.equal((await service.preCheckout(checkout(a))).ok,false);await assert.rejects(service.successfulPayment(receipt(a)),{code:'ORDER_NOT_CHECKED_OUT'});assert.equal(q.state,'bound');});
