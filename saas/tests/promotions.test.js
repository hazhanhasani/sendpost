import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdminAuth} from '../admin/auth.js';
import {createPromotionService} from '../billing/promotions.js';
const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:'finance',username:'finance',role:'finance_manager'})})},{masterKey:Buffer.alloc(32,7)});
const principal=await auth.authenticate('a'.repeat(43));
const now=Date.parse('2026-01-03T00:00:00Z'),orderId='12345678-1000-4000-8000-000000000001';
const rule={principal,code:'WELCOME-TEST',kind:'coupon',discountType:'basis_points',discountValue:2000,planId:'p1',startsAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+3600000).toISOString(),maxRedemptions:2};
const request={tenantId:'tenant1',payerId:'1000',planId:'p1',code:'WELCOME-TEST'};
function fixture(opts={}){
 const rules=[],quotes=[],audit=[],orders=[],payments=[],actor={id:'finance',role:'finance_manager',active:true};
 const members=[{tenant:'tenant1',payer:'1000'},{tenant:'tenant2',payer:'2000'},{tenant:'tenant3',payer:'3000'}],plan={id:'p1',version_id:'v1',name:'Basic',currency:'XTR',amount:100,duration_days:30,limits:{channels:1,posts:3}};let at=now,queue=Promise.resolve();
 const repo={transaction(fn){const run=queue.then(()=>fn({
  getAdmin:async id=>id===actor.id?actor:null,
  getMember:async(t,p)=>members.some(m=>m.tenant===t&&m.payer===p),
  lockTenant:async()=>{},lockPayer:async()=>{},
  tenantExists:async t=>members.some(m=>m.tenant===t),
  hasPaid:async(t,p)=>payments.some(r=>r.tenant_id===t||r.payer_id===p),
  getPlan:async id=>id===plan.id?plan:null,
  insertPromotion:async p=>{if(rules.some(x=>x.code_hash===p.code_hash))return null;rules.push({...p});return p;},
  lockPromotionByCode:async h=>rules.find(p=>p.code_hash===h),
  lockPromotion:async id=>rules.find(p=>p.id===id),
  listPromotions:async limit=>rules.slice(0,limit),
  disablePromotion:async id=>{rules.find(r=>r.id===id).active=false;},
  expireQuotes:async (pid,when)=>{for(const q of quotes)if(q.promotion_id===pid&&q.state==='reserved'&&q.expires_at<=when)q.state='expired';},
  expireFirstPurchaseQuotes:async(t,p,when)=>{for(const q of quotes)if(q.first_purchase_only&&(q.tenant_id===t||q.payer_id===p)&&q.state==='reserved'&&q.expires_at<=when)q.state='expired';},
  findFirstPurchaseQuote:async(t,p)=>quotes.find(q=>q.first_purchase_only&&(q.tenant_id===t||q.payer_id===p)&&['reserved','bound','settled'].includes(q.state)),
  findPrevious:async (pid,t,p)=>quotes.find(q=>q.promotion_id===pid&&['reserved','bound','settled'].includes(q.state)&&(q.tenant_id===t||q.payer_id===p)),
  countRedemptions:async pid=>quotes.filter(q=>q.promotion_id===pid&&['reserved','bound','settled'].includes(q.state)).length,
  insertQuote:async q=>{quotes.push({...q});return q;},
  lockQuote:async id=>quotes.find(q=>q.id===id),
  getOrder:async id=>orders.find(o=>o.id===id),
  getPayment:async charge=>payments.find(p=>p.charge_id===charge),
  bindQuote:async(id,orderId,when)=>{const q=quotes.find(q=>q.id===id);Object.assign(q,{order_id:orderId,bound_at:when,state:'bound'});return q;},
  settleQuote:async(id,charge,when)=>{const q=quotes.find(q=>q.id===id);Object.assign(q,{charge_id:charge,settled_at:when,state:'settled'});return q;},
  audit:async a=>audit.push(a)
 }));queue=run.catch(()=>{});return run;}};
 return {service:createPromotionService(repo,{enabled:true,settlementEnabled:true,clock:()=>new Date(at),...opts}),rules,quotes,audit,members,plan,orders,payments,actor,setTime:t=>at=t};
}
test('default gate prevents any coupon reservation, invalid role cannot configure',async()=>{const {service,actor}=fixture({enabled:false});await service.createPromotion(rule);await assert.rejects(service.reserveQuote(request),{code:'PROMOTIONS_DISABLED'});actor.active=false;await assert.rejects(service.createPromotion(rule),{code:'ACCESS_DENIED'});});
test('immutable quote snapshots plan version and exact integer price; duplicate reserved quote idempotent',async()=>{const {service,quotes,plan,rules,audit}=fixture();const p=await service.createPromotion(rule);const q=await service.reserveQuote(request);assert.equal(q.listAmount,100);assert.equal(q.discountAmount,20);assert.equal(q.payableAmount,80);assert.equal(q.currency,'XTR');assert.equal(q.planVersionId,'v1');assert.equal(q.promotionId,p.promotionId);plan.amount=999;plan.limits.channels=77;assert.equal((await service.reserveQuote(request)).quoteId,q.quoteId);assert.deepEqual(quotes[0].limits,{channels:1,posts:3});assert.equal(quotes.length,1);assert.ok(!JSON.stringify({rules,audit}).includes('WELCOME-TEST'));});
test('tenant/payer mismatch and referral self-redemption denied',async()=>{const {service}=fixture();await service.createPromotion({...rule,kind:'referral',referrerTenantId:'tenant1'});await assert.rejects(service.reserveQuote({...request,payerId:'2000'}),{code:'ACCESS_DENIED'});await assert.rejects(service.reserveQuote(request),{code:'SELF_REFERRAL'});const q=await service.reserveQuote({...request,tenantId:'tenant2',payerId:'2000'});assert.equal(q.referrerTenantId,'tenant1');});
test('cap enforced concurrently and expired unbound reservations release cap',async()=>{const {service,setTime}=fixture({quoteTtlMs:60000});await service.createPromotion({...rule,maxRedemptions:1});const result=await Promise.allSettled([service.reserveQuote(request),service.reserveQuote({...request,tenantId:'tenant2',payerId:'2000'})]);assert.equal(result.filter(x=>x.status==='fulfilled').length,1);setTime(now+61000);assert.equal((await service.reserveQuote({...request,tenantId:'tenant3',payerId:'3000'})).payableAmount,80);});
test('wrong plan/date/discount no free or invalid Stars order',async()=>{const {service}=fixture();await service.createPromotion({...rule,discountType:'fixed_xtr',discountValue:100});await assert.rejects(service.reserveQuote(request),{code:'DISCOUNT_NOT_PAYABLE'});await assert.rejects(service.reserveQuote({...request,planId:'missing'}),{code:'PROMOTION_INELIGIBLE'});});
test('bind and settle require exact immutable discounted order and actual matching payment; repeat receipt idempotent',async()=>{const {service,orders,payments,quotes}=fixture();await service.createPromotion(rule);const q=await service.reserveQuote(request);orders.push({id:orderId,tenant_id:'tenant1',payer_id:'1000',plan_id:'p1',plan_version_id:'v1',name:'Basic',currency:'XTR',amount:100,duration_days:30,limits:{channels:1,posts:3},created_at:new Date(now),expires_at:new Date(now+60000),state:'pending'});const bind=()=>service.bindOrder({quoteId:q.quoteId,tenantId:'tenant1',payerId:'1000',orderId});await assert.rejects(bind(),{code:'ORDER_MISMATCH'});orders[0].amount=80;orders[0].expires_at=new Date(now+3600000);await assert.rejects(bind(),{code:'ORDER_MISMATCH'});orders[0].expires_at=new Date(now+60000);assert.equal((await bind()).state,'bound');await assert.rejects(service.settleQuote({quoteId:q.quoteId,chargeId:'missing'}),{code:'PAYMENT_MISMATCH'});orders[0].state='paid';payments.push({charge_id:'charge1',order_id:orderId,tenant_id:'tenant1',payer_id:'1000',amount:80,currency:'XTR',paid_at:new Date(now),refunded_at:null});assert.equal((await service.settleQuote({quoteId:q.quoteId,chargeId:'charge1'})).state,'settled');assert.equal((await service.settleQuote({quoteId:q.quoteId,chargeId:'charge1'})).state,'settled');assert.equal(quotes.length,1);await assert.rejects(service.reserveQuote(request),{code:'PROMOTION_ALREADY_USED'});});
test('settlement gate independent, disabled promotion blocks new reservations',async()=>{const {service}=fixture({settlementEnabled:false});const p=await service.createPromotion(rule);const q=await service.reserveQuote(request);await assert.rejects(service.settleQuote({quoteId:q.quoteId,chargeId:'fake'}),{code:'SETTLEMENT_DISABLED'});await service.disablePromotion({principal,promotionId:p.promotionId});await assert.rejects(service.reserveQuote({...request,tenantId:'tenant3',payerId:'3000'}),{code:'PROMOTION_INELIGIBLE'});});

test('first purchase referral cannot be reserved twice using different codes',async()=>{const {service}=fixture();await service.createPromotion({...rule,kind:'referral',referrerTenantId:'tenant1'});await service.createPromotion({...rule,code:'REFERRAL-SECOND',kind:'referral',referrerTenantId:'tenant3'});await service.reserveQuote({...request,tenantId:'tenant2',payerId:'2000'});await assert.rejects(service.reserveQuote({...request,tenantId:'tenant2',payerId:'2000',code:'REFERRAL-SECOND'}),{code:'PROMOTION_INELIGIBLE'});assert.equal((await service.listPromotions({principal})).length,2);});

