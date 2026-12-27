import test from 'node:test';
import assert from 'node:assert/strict';
import { createBillingService, BillingError } from '../billing/service.js';

// Contract fake; PostgreSQL transactional concurrency requires integration tests.
function fixture(opts={}) {
  const state={plans:[{id:'p1', version_id:'v1', name:'Basic', active:true, amount:100, currency:'XTR', duration_days:30, limits:{channels:1,posts:3}}],orders:[], payments:[], subscriptions:[]};
  const repo={transaction:async fn=>fn({
    getMember:async(t,p)=>t==='tenant-A'&&p==='1000'&&!state.disabled,
    getPlan:async id=>state.plans.find(x=>x.id===id&&x.active),
    insertOrder:async row=>{state.orders.push(row);return row;},
    findOrder:async id=>state.orders.find(x=>x.id===id),
    lockPayer:async()=>{},
    lockQuoteByOrder:async()=>null,
    hasFirstPurchaseCheckout:async()=>false,
    lockOrder:async id=>state.orders.find(x=>x.id===id),
    claimCheckout:async (id,checkoutId,when)=>Object.assign(state.orders.find(x=>x.id===id),{checkout_id:checkoutId,checkout_at:when,state:'checkout'}),
    getPayment:async chargeId=>state.payments.find(x=>x.charge_id===chargeId),
    lockTenant:async()=>{},
    latestSubscription:async tid=>state.subscriptions.filter(x=>x.tenant_id===tid).at(-1),
    insertPayment:async row=>{state.payments.push(row);return row;},
    insertSubscription:async row=>{state.subscriptions.push(row);return row;},
    markPaid:async id=>Object.assign(state.orders.find(x=>x.id===id),{state:'paid'}),
    entitlement:async(tid,at)=>state.subscriptions.find(x=>x.tenant_id===tid&&x.starts_at<=at&&x.ends_at>at&&!x.revoked_at),
  })};
  let now=Date.parse('2026-01-01T00:00:00Z');
  const service=createBillingService(repo,{enabled:true,clock:()=>new Date(now),...opts});
  return {service,state,setTime:date=>{now=Date.parse(date);}};
}
const orderArgs={tenantId:'tenant-A',payerId:'1000',planId:'p1'};
const create=async s=>s.createOrder(orderArgs);
const query=(o,changes={})=>({id:'checkout1',from:{id:1000},currency:'XTR',total_amount:100,invoice_payload:o.invoice.payload,...changes});
const message=(o,charge='charge1',changes={})=>({from:{id:1000},successful_payment:{currency:'XTR',total_amount:100,invoice_payload:o.invoice.payload,telegram_payment_charge_id:charge,...changes}});

test('billing disabled by default; no order',async()=>{const {service,state}=fixture({enabled:false});await assert.rejects(create(service),{code:'BILLING_DISABLED'});assert.equal(state.orders.length,0);});
test('invoice is Stars only, snapshots dynamic price and limits, no provider token',async()=>{const {service,state}=fixture();const o=await create(service);assert.equal(o.invoice.currency,'XTR');assert.deepEqual(o.invoice.prices,[{label:'Basic',amount:100}]);assert.ok(!('provider_token' in o.invoice));state.plans[0].limits.channels=9;assert.deepEqual(state.orders[0].limits,{channels:1,posts:3});});
test('reject mismatched payer, currency, amount and forged payload',async()=>{const {service,state}=fixture();const o=await create(service);for(const q of [query(o,{from:{id:222}}),query(o,{currency:'IRR'}),query(o,{total_amount:1}),query(o,{invoice_payload:'other'})])assert.equal((await service.preCheckout(q)).ok,false);assert.equal(state.orders[0].state,'pending');});
test('precheckout never grants access; duplicate same query permitted, competing query rejected',async()=>{const {service,state}=fixture();const o=await create(service);assert.equal((await service.preCheckout(query(o))).ok,true);assert.equal((await service.preCheckout(query(o))).ok,true);assert.equal((await service.preCheckout(query(o,{id:'checkout2'}))).ok,false);assert.equal(state.subscriptions.length,0);assert.equal(await service.entitlement('tenant-A'),null);});
test('expired unpaid order fails checkout',async()=>{const {service,setTime}=fixture();const o=await create(service);setTime('2026-01-02T00:00:00Z');assert.equal((await service.preCheckout(query(o))).ok,false);});
test('successful payment activates exactly once, rejects different charge replay',async()=>{const {service,state}=fixture();const o=await create(service);await service.preCheckout(query(o));const first=await service.successfulPayment(message(o));const again=await service.successfulPayment(message(o));assert.equal(first.duplicate,false);assert.equal(again.duplicate,true);assert.equal(state.payments.length,1);assert.equal(state.subscriptions.length,1);assert.deepEqual((await service.entitlement('tenant-A')).limits,{channels:1,posts:3});assert.equal(await service.entitlement('tenant-B'),null);await assert.rejects(service.successfulPayment(message(o,'charge2')),{code:'ORDER_ALREADY_PAID'});});
test('no successful receipt before precheckout, no mismatched receipt',async()=>{const {service,state}=fixture();const o=await create(service);await assert.rejects(service.successfulPayment(message(o)),{code:'ORDER_NOT_CHECKED_OUT'});await service.preCheckout(query(o));await assert.rejects(service.successfulPayment(message(o,'charge1',{total_amount:99})),{code:'PAYMENT_MISMATCH'});assert.equal(state.payments.length,0);});
test('same tenant renewal queues behind paid term and plan snapshot unchanged',async()=>{const {service,state,setTime}=fixture();const first=await create(service);await service.preCheckout(query(first));await service.successfulPayment(message(first));state.plans[0].limits={channels:5};const second=await create(service);await service.preCheckout(query(second,{id:'checkout2'}));await service.successfulPayment(message(second,'charge2'));assert.equal(state.subscriptions[1].starts_at.toISOString(),'2026-01-31T00:00:00.000Z');assert.deepEqual((await service.entitlement('tenant-A')).limits,{channels:1,posts:3});setTime('2026-01-31T00:00:00Z');assert.deepEqual((await service.entitlement('tenant-A')).limits,{channels:5});setTime('2026-03-02T00:00:00Z');assert.equal(await service.entitlement('tenant-A'),null);});
test('checked out receipt activates despite elapsed invoice TTL, earlier paid terms preserved',async()=>{const {service,setTime}=fixture();const o=await create(service);await service.preCheckout(query(o));setTime('2026-01-02T00:00:00Z');assert.equal((await service.successfulPayment(message(o))).duplicate,false);});


test('regular checkout refuses a different tenant, and membership is rechecked before capture',async()=>{
 const {service,state}=fixture();
 await assert.rejects(service.createOrder({...orderArgs,tenantId:'tenant-B'}),{code:'ACCESS_DENIED'});
 const o=await create(service);state.disabled=true;
 assert.equal((await service.preCheckout(query(o))).ok,false);
 assert.equal(state.orders[0].state,'pending');
 state.disabled=false;assert.equal((await service.preCheckout(query(o))).ok,true);
 state.disabled=true;assert.equal((await service.preCheckout(query(o))).ok,false);
 // Money already received must still be reconciled, even after an account is blocked.
 assert.equal((await service.successfulPayment(message(o))).duplicate,false);
});
