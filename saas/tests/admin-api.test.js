import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAdminApi} from '../core/admin-api.js';
test('unverified fabricated admin object cannot read or change commercial plans',async()=>{
 const store={query:async()=>{throw Error('must not query')}},repo={transaction:async()=>{throw Error('must not mutate')}};
 const api=createAdminApi(store,repo),principal={role:'super_admin',id:'fake'};
 assert.equal((await api({principal,section:'dashboard',method:'GET'})).status,403);
 assert.equal((await api({principal,section:'plans',method:'POST',body:{}})).status,403);
});
test('plan mutation schema validates allowed finite values',async()=>{
 const {validatePlan}=await import('../core/admin-api.js');
 const p={planId:'basic',name:'Basic',amount:3,durationDays:30,active:false,limits:{channels:1,posts:3,postTypes:['text','image']}};
 assert.deepEqual(validatePlan(p),p);
 assert.equal(validatePlan({...p,amount:0}),null);
 assert.equal(validatePlan({...p,limits:{...p.limits,postTypes:['unknown']}}),null);
 assert.equal(validatePlan({...p,planId:'a/b'}),null);
 assert.equal(validatePlan({...p,limits:{...p.limits,ai:{unbounded:true}}}),null);
});
