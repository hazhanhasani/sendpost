import test from 'node:test';
import assert from 'node:assert/strict';
import {estimatePlan,validateCosts,createEconomics} from '../billing/economics.js';
const inputs={revision:1,hourly_toman:1000,server_percent:100,usd_toman:300000,reserve_percent:4,support_toman:0,minimum_ai_cents:149};
const row={name:'Example',amount_toman:100000,duration_days:30,micro:100000};
test('charge hourly VPS once, respect shared package floor and round break-even upward',()=>{
 assert.deepEqual(estimatePlan(row,inputs),{name:'Example',days:30,price:100000,server:'720000',ai:'30000',reserve:'4000',contribution:'66000',minimumCustomers:'13'});
 assert.equal(estimatePlan(row,{...inputs,minimum_ai_cents:0}).minimumCustomers,'11');
 assert.equal(estimatePlan(row,{...inputs,reserve_percent:100}).minimumCustomers,null);
 assert.equal(estimatePlan(row,{...inputs,server_percent:25}).server,'180000');
 assert.equal(estimatePlan({...row,micro:null},inputs),null);
 assert.equal(validateCosts({...inputs,usd_toman:0}),false);
 assert.equal(validateCosts({...inputs,server_percent:101}),false);
 assert.equal(validateCosts({...inputs,extra:1}),false);
});
test('cost editor rejects an unverified owner object before opening the database',async()=>{
 const r=await createEconomics(null)({role:'super_admin'},inputs);assert.equal(r.status,403);
});
