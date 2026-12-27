import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdminAuth} from '../admin/auth.js';
import {createFinanceReportingService} from '../billing/finance-reporting.js';
const now=new Date('2026-01-03T00:00:00Z'),from='2025-12-01',to='2026-01-03';
const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:'finance',username:'finance',role:'finance_manager'})})},{masterKey:Buffer.alloc(32,7)});const principal=await auth.authenticate('a'.repeat(43));
const ledger=[{event_type:'receipt',event_at:new Date('2026-01-01'),tenant_id:'t1',order_id:'o1',plan_id:'p1',plan_version_id:'v1',plan_name:'=2+2',amount_xtr:'100'},{event_type:'refund',event_at:new Date('2026-01-02'),tenant_id:'t2',order_id:'o2',plan_id:'p2',plan_version_id:'v2',plan_name:' \t@evil',amount_xtr:'-200'}];
function fixture(opts={}){
 const admin={id:'finance',role:'finance_manager',active:true},tenants=['t1','t2'],scopes=[],items=structuredClone(ledger);
 const repo={transaction:async fn=>fn({
  getAdmin:async id=>id===admin.id?admin:null,
  getMember:async(t,u)=>t==='t1'&&u==='1000',
  getTenants:async(t,limit)=>tenants.filter(x=>!t||x===t).slice(0,limit),
  receiptTotals:async t=>t==='t1'?{receipt_count:'1',received_xtr:'100',refund_count:'0',refunded_xtr:'0'}:t==='t2'?{receipt_count:'0',received_xtr:'0',refund_count:'1',refunded_xtr:'200'}:{receipt_count:'1',received_xtr:'100',refund_count:'1',refunded_xtr:'200'},
  subscriptionCounts:async t=>({active:t==='t2'?'0':'1',expired:t==='t1'?'0':'1',scheduled:'0',revoked:'0',refunded:'0',inconsistent:'0'}),
  aiTotals:async t=>{scopes.push(t);return t==='t1'?{charged_microusd:'9007199254740993',uncertain_microusd:'10',reserved_microusd:'20',charged_tokens:'100',uncertain_tokens:'200',reserved_tokens:'300',charged_count:'1',uncertain_count:'1',reserved_count:'1',released_count:'0'}:{charged_microusd:'7',uncertain_microusd:'1',reserved_microusd:'2',charged_tokens:'3',uncertain_tokens:'4',reserved_tokens:'5',charged_count:'1',uncertain_count:'1',reserved_count:'1',released_count:'1'};},
  ledgerRows:async(t,f,to,limit)=>items.filter(x=>!t||x.tenant_id===t).slice(0,limit)
 })};
 return {service:createFinanceReportingService(repo,{clock:()=>now,...opts}),admin,tenants,scopes,items};
}
test('real receipts and refunds retain separate XTR units; net may be negative; AI microUSD exact and separate',async()=>{const {service,scopes}=fixture();const r=await service.adminReport({principal,from,to});assert.equal(r.receipts.confirmedReceivedXtr,'100');assert.equal(r.receipts.confirmedRefundedXtr,'200');assert.equal(r.receipts.netConfirmedXtr,'-100');assert.equal(r.ai.chargedMicrousd,'9007199254741000');assert.equal(r.ai.uncertainMicrousd,'11');assert.equal(r.ai.reservedMicrousd,'22');assert.deepEqual(scopes,['t1','t2']);assert.ok(!('mrr' in r)&&!('profit' in r));assert.equal(r.ledger.items[1].amountXtr,'-200');});
test('customer sees only current authorized tenant and rows; forged tenant denied',async()=>{const {service,scopes}=fixture();const r=await service.customerReport({tenantId:'t1',userId:'1000',from,to});assert.deepEqual(scopes,['t1']);assert.equal(r.receipts.confirmedReceivedXtr,'100');assert.equal(r.ledger.items.length,1);await assert.rejects(service.customerReport({tenantId:'t2',userId:'1000',from,to}),{code:'ACCESS_DENIED'});});
test('admin requires authenticated role and current active database role',async()=>{const {service,admin}=fixture();await assert.rejects(service.adminReport({principal:{id:'finance',role:'finance_manager'},from,to}),{code:'ACCESS_DENIED'});admin.active=false;await assert.rejects(service.adminReport({principal,from,to}),{code:'ACCESS_DENIED'});});
test('bounded UTC report windows and preview truncation; no partial global AI aggregate',async()=>{const {service}=fixture({maxTenants:1});await assert.rejects(service.adminReport({principal,from,to}),{code:'TENANT_SCOPE_TOO_LARGE'});await assert.rejects(service.adminReport({principal,tenantId:'t1',from:'2020-01-01',to}),{code:'INVALID_WINDOW'});await assert.rejects(service.adminReport({principal,tenantId:'t1',from:'2026-01-04',to:'2026-01-05'}),{code:'INVALID_WINDOW'});const r=await fixture().service.adminReport({principal,from,to,limit:1});assert.equal(r.ledger.truncated,true);assert.equal(r.ledger.items.length,1);});
test('CSV formula injection neutralization; actual signed numerics safe, bounded export refuses omission',async()=>{const {service}=fixture();const out=await service.adminCsv({principal,from,to});assert.equal(out.rowCount,2);assert.ok(out.csv.includes(`"'=2+2"`));assert.ok(out.csv.includes(`"' \t@evil"`));assert.ok(out.csv.includes(',-200'));assert.ok(!out.csv.includes('payer_id'));await assert.rejects(service.adminCsv({principal,from,to,limit:1}),{code:'EXPORT_ROW_LIMIT'});});
