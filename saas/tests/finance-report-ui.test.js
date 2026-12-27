
import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,api,financeEndpoint,financeNumber,normalizeFinanceReport,fetchFinanceCsv} from '../web/dashboard.js';
const from=new Date(Date.now()-86400000).toISOString(),to=new Date(Date.now()-1000).toISOString();
const auth=role=>({user:{role}});
const fixture={window:{from,to,asOf:to},scope:{tenantId:'tenant-fixture'},receipts:{currency:'XTR',confirmedReceiptCount:'1',confirmedReceivedXtr:'9007199254740993',confirmedRefundCount:'1',confirmedRefundedXtr:'9007199254740994',netConfirmedXtr:'-1'},subscriptions:{active:'0'},ai:{unit:'microUSD',cohort:'reservation_created_at',chargedMicrousd:'12',uncertainMicrousd:'7',reservedMicrousd:'3'},ledger:{items:[{eventType:'refund',eventAt:from,tenantId:'tenant-fixture',orderId:'order-id',planId:'basic',planVersionId:'version-id',planName:'Fixture',amountXtr:'-9007199254740994',secret:'never-show'}],truncated:false}};
test('finance report only billing admins and account owner, not channel manager',()=>{
 for(const r of ['super_admin','administrator','finance_manager'])assert.equal(getView(r,'admin-finance-report').endpoint,'/subscription/api/admin/finance-report');
 for(const r of ['support_agent','content_moderator','channel_manager','customer'])assert.equal(getView(r,'admin-finance-report'),undefined);
 assert.ok(getView('customer','finance-report'));assert.equal(getView('channel_manager','finance-report'),undefined);
});
test('financial report preserves exact decimal strings and refuses unknown units, no fake metrics',()=>{
 const d=normalizeFinanceReport({...fixture,profit:99,mrr:5});
 assert.equal(d.confirmed,true);assert.equal(d.receipts.netConfirmedXtr,'-1');assert.equal(d.receipts.confirmedReceivedXtr,'9007199254740993');assert.equal(financeNumber(d.receipts.confirmedReceivedXtr),'9,007,199,254,740,993');
 assert.equal(d.ai.chargedMicrousd,'12');assert.equal(d.ai.uncertainMicrousd,'7');assert.equal(d.ai.reservedMicrousd,'3');assert.equal(d.subscriptions.active,'0');assert.equal(d.subscriptions.expired,null);assert.equal(Object.hasOwn(d,'profit'),false);assert.equal(JSON.stringify(d).includes('never-show'),false);assert.equal(d.ledger.items[0].amountXtr,'-9007199254740994');
 const missing=normalizeFinanceReport({...fixture,receipts:{confirmedReceivedXtr:'1'},ai:{chargedMicrousd:'1'}});assert.equal(missing.receipts.confirmedReceivedXtr,null);assert.equal(missing.ai.chargedMicrousd,null);
});
test('finance filter exact allowed parameters, 366-day limit, admin tenant optional only',async()=>{
 const endpoint=financeEndpoint({from,to,limit:100,tenantId:'tenant-fixture'},true);
 assert.match(endpoint,/^\/subscription\/api\/admin\/finance-report\?/);await api(endpoint,{},async(url,opts)=>{assert.equal(url,endpoint);assert.equal(opts.method,'GET');return new Response('{}');});
 await assert.rejects(api(endpoint+'&other=yes',{},()=>{throw Error('must not fetch')}));
 await assert.rejects(api(endpoint,{method:'POST'},()=>{throw Error('must not fetch')}));
 for(const patch of [{limit:101},{tenantId:'../wrong'},{from:new Date(Date.now()-367*86400000).toISOString()},{to:from},{to:new Date(Date.now()+360000).toISOString()}])assert.throws(()=>financeEndpoint({from,to,...patch},true));
 assert.throws(()=>financeEndpoint({from,to,tenantId:'tenant-fixture'},false));
});
test('CSV only exact same-origin scope, validated attachment, no partial arbitrary content',async()=>{
 const result=await fetchFinanceCsv({from,to,limit:100,tenantId:'tenant-fixture'},auth('finance_manager'),true,async(url,opts)=>{assert.match(url,/^\/subscription\/api\/admin\/finance-report-csv\?/);assert.equal(url.includes('limit='),false);assert.equal(opts.credentials,'same-origin');assert.equal(opts.headers.Accept,'text/csv');return new Response('event,amount\nreceipt,1',{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="fixture.csv"'}});});
 assert.equal(result.filename,'sendpost-finance-report.csv');assert.equal(result.blob.type,'text/csv;charset=utf-8');
 await assert.rejects(fetchFinanceCsv({from,to},auth('channel_manager'),false,()=>{throw Error('must not fetch')}));
 await assert.rejects(fetchFinanceCsv({from,to},auth('customer'),false,async()=>new Response('<html>',{headers:{'Content-Type':'text/html'}})));
});