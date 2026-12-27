import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdminAuth} from '../admin/auth.js';
import {createRefundService} from '../billing/refunds.js';
const secret='test_only_fake_webhook_secret',orderId='12345678-1000-4000-8000-000000000001',otherId='12345678-1000-4000-8000-000000000002',now=new Date('2026-01-03T00:00:00Z');
const admin={id:'finance',role:'finance_manager',active:true};
const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:'finance',username:'finance',role:'finance_manager'})})},{masterKey:Buffer.alloc(32,7)});
const principal=await auth.authenticate('a'.repeat(43));
function fixture(opts={}){
 const payments=[{charge_id:'charge1',order_id:orderId,tenant_id:'tenant1',payer_id:'1000',amount:100,currency:'XTR',refunded_at:null},{charge_id:'charge2',order_id:otherId,tenant_id:'tenant1',payer_id:'1000',amount:100,currency:'XTR',refunded_at:null}];
 const subscriptions=payments.map(p=>({order_id:p.order_id,tenant_id:p.tenant_id,revoked_at:null})),refunds=[],audit=[];let queue=Promise.resolve();const actor={...admin};
 const repo={transaction(fn){const run=queue.then(()=>fn({
  getAdmin:async id=>id===actor.id?actor:null,
  findPayment:async charge=>payments.find(p=>p.charge_id===charge),
  lockPayer:async()=>{},
  lockPromoQuote:async()=>null,
  lockPayment:async charge=>payments.find(p=>p.charge_id===charge),
  getRefund:async charge=>refunds.find(r=>r.charge_id===charge),
  insertRefund:async r=>{refunds.push({...r});return r;},
  lockTenant:async()=>{},
  confirmRefund:async (charge,when,updateId)=>{const r=refunds.find(r=>r.charge_id===charge);Object.assign(r,{state:'confirmed',confirmed_at:when,provider_update_id:updateId});return r;},
  markRefunded:async (charge,when)=>{const p=payments.find(p=>p.charge_id===charge);if(p.refunded_at)return false;p.refunded_at=when;return true;},
  revokeSubscription:async(order,tenant,when)=>{const s=subscriptions.find(s=>s.order_id===order&&s.tenant_id===tenant);if(!s)return false;s.revoked_at??=when;return true;},
  audit:async r=>audit.push(r)
 }));queue=run.catch(()=>{});return run;}};
 return {service:createRefundService(repo,{enabled:true,webhookSecret:secret,clock:()=>now,...opts}),payments,subscriptions,refunds,audit,actor};
}
const request=(changes={})=>({principal,chargeId:'charge1',reason:'customer_support',...changes});
const receipt=(changes={},providedSecret=secret)=>({secret:providedSecret,update:{update_id:111,message:{refunded_payment:{currency:'XTR',total_amount:100,invoice_payload:'sp:'+orderId,telegram_payment_charge_id:'charge1',...changes}}}});
test('refund request disabled unless explicitly enabled',async()=>{const {service,refunds}=fixture({enabled:false});await assert.rejects(service.requestRefund(request()),{code:'REFUNDS_DISABLED'});assert.equal(refunds.length,0);});
test('unverified principal and inactive or demoted administrator denied',async()=>{const {service,actor,refunds}=fixture();await assert.rejects(service.requestRefund(request({principal:{id:'finance',role:'finance_manager'}})),{code:'ACCESS_DENIED'});actor.active=false;await assert.rejects(service.requestRefund(request()),{code:'ACCESS_DENIED'});actor.active=true;actor.role='support_agent';await assert.rejects(service.requestRefund(request()),{code:'ACCESS_DENIED'});assert.equal(refunds.length,0);});
test('duplicate pending requests do not revoke or refund',async()=>{const {service,refunds,payments,subscriptions,audit}=fixture();const first=await service.requestRefund(request());const second=await service.requestRefund(request());assert.equal(first.state,'pending');assert.equal(second.id,first.id);assert.equal(refunds.length,1);assert.equal(payments[0].refunded_at,null);assert.equal(subscriptions[0].revoked_at,null);assert.equal(audit.length,1);});
test('wrong secret/currency/amount/order/charge never revoke payment',async()=>{const {service,payments,refunds}=fixture();for(const x of [receipt({},'wrong'),receipt({currency:'IRR'}),receipt({total_amount:99}),receipt({invoice_payload:'sp:'+otherId}),receipt({telegram_payment_charge_id:'missing'})])await assert.rejects(service.confirmTelegramRefund(x));assert.equal(refunds.length,0);assert.equal(payments[0].refunded_at,null);});
test('verified provider receipt confirms pending request once; only exact entitlement revoked',async()=>{const {service,refunds,payments,subscriptions,audit}=fixture();const pending=await service.requestRefund(request());const first=await service.confirmTelegramRefund(receipt());const repeat=await service.confirmTelegramRefund(receipt());assert.equal(first.duplicate,false);assert.equal(repeat.duplicate,true);assert.equal(refunds.length,1);assert.equal(refunds[0].id,pending.id);assert.equal(refunds[0].state,'confirmed');assert.equal(payments[0].refunded_at,now);assert.equal(subscriptions[0].revoked_at,now);assert.equal(subscriptions[1].revoked_at,null);assert.equal(payments[1].refunded_at,null);assert.equal(audit.length,2);});
test('unsolicited authenticated Telegram refund reconciles even with processing disabled',async()=>{const {service,refunds,subscriptions}=fixture({enabled:false});assert.equal((await service.confirmTelegramRefund(receipt())).duplicate,false);assert.equal(refunds[0].state,'confirmed');assert.equal(refunds[0].requested_by,null);assert.equal(subscriptions[0].revoked_at,now);});
test('concurrent pending and verified receipt yields one record; no duplicate revocation',async()=>{const {service,refunds,audit}=fixture();await Promise.all([service.requestRefund(request()),service.confirmTelegramRefund(receipt())]);assert.equal(refunds.length,1);assert.equal(refunds[0].state,'confirmed');assert.equal(audit.length,2);});

