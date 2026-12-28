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

test('mixed 30-day scenario uses one allocated VPS and one shared AI minimum, not a fictional actual fee',async()=>{
 const {estimateMix}=await import('../web/economics.js');
 const plans=[
  estimatePlan(row,inputs),
  estimatePlan({...row,name:'Plus',amount_toman:249000,micro:250000},inputs)
 ];
 assert.deepEqual(estimateMix(plans,[2,3],inputs,9000),{customers:5,revenue:'947000',reserve:'47880',support:'0',ai:'447000',fullServer:'720000',server:'720000',balance:'-267880'});
 assert.equal(estimateMix(plans,[0,0],{...inputs,server_percent:25},9000).balance,'-627000');
 assert.equal(estimateMix(plans,[2,3],{...inputs,minimum_ai_cents:0},9000).ai,'285000');
 assert.equal(estimateMix(plans,[2,3],{...inputs,minimum_ai_cents:0},0).reserve,'37880');
 for(const counts of [[-1,2],[1,1.1],[10001,1],[1],['2',3]])assert.equal(estimateMix(plans,counts,inputs,9000),null);
 assert.equal(estimateMix([{...plans[0],days:7},plans[1]],[2,3],inputs,9000),null);
 assert.equal(estimateMix(plans,[2,3],inputs,-1),null);
});

test('launch proposal never reports unrelated gateway fee as verified',async()=>{
 const {launchPlanProposals}=await import('../billing/launch-plans.js');
 const [basic,...others]=launchPlanProposals();
 assert.equal(basic.estimatedBluePalFeeBeforeTaxToman,null);
 assert.equal(basic.additionalReserveToman,9000);
 assert.equal(basic.estimatedContributionToman,59000);
 assert.ok(others.every(x=>x.estimatedBluePalFeeBeforeTaxToman===null&&x.additionalReserveToman>=9000));
});
