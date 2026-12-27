
import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerSetupGuide,normalizeReadiness,getView} from '../web/dashboard.js';
const observed=(key,state)=>({key,state,label:key,detail:'fixture'});
test('owner setup uses actual observed states and missing remains unknown',()=>{
 const guide=ownerSetupGuide([observed('infrastructure','ready'),observed('owner_mfa','ready'),observed('customer_bot','staged'),observed('webhook_secret','missing')]);
 assert.equal(guide.nextKey,'ownerSetupBot');assert.equal(guide.steps.find(s=>s.key==='ownerSetupCredential').checks[0].state,null);
 assert.equal(guide.steps.find(s=>s.key==='ownerSetupBot').checks[0].state,'staged');
});
test('completed configuration is staged, never promoted to live production',()=>{
 const rows=['infrastructure','owner_mfa','customer_bot','webhook_secret','commercial_credential','model_catalog','plans'].map(key=>observed(key,key==='infrastructure'||key==='owner_mfa'?'ready':'staged'));
 const guide=ownerSetupGuide(rows);assert.equal(guide.nextKey,'ownerSetupCertification');assert.equal(guide.steps[4].checks.every(c=>c.state===null),true);
 assert.equal(normalizeReadiness({items:rows,liveEnabled:false,productionReady:false}).productionReady,false);
 for(const step of guide.steps)for(const id of step.sections)assert.ok(getView('super_admin',id));
});
