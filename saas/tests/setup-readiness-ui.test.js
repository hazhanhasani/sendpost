
import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,canMutate,normalizeReadiness,normalizeMediaAvailability,mutationPayload,mediaCaps} from '../web/dashboard.js';
test('owner readiness has exact role restriction and no actions',()=>{
 assert.equal(getView('super_admin','admin-readiness').endpoint,'/subscription/api/admin/readiness');
 for(const role of ['administrator','finance_manager','support_agent','customer','channel_manager'])assert.equal(getView(role,'admin-readiness'),undefined);
 assert.equal(canMutate('admin-readiness',{user:{role:'super_admin'},csrfToken:'fixture'}),false);
});
test('readiness only reports fixed real checks, explicit false flags, authorized section shortcuts',()=>{
 const d=normalizeReadiness({liveEnabled:false,productionReady:false,items:[{key:'infrastructure',state:'ready',label:'Fixture',detail:'Literal <b>safe</b>',section:'admin-monitoring',secret:'never-show'},{key:'media_storage',state:'missing',label:'Media',section:'https://example.com'},{key:'unknown',state:'ready'},{key:'owner_mfa',state:'fake'},{key:'infrastructure',state:'ready'}]});
 assert.equal(d.items.length,2);assert.equal(d.liveEnabled,false);assert.equal(d.productionReady,false);assert.equal(d.items[0].section,'admin-monitoring');assert.equal(d.items[1].section,null);assert.equal(JSON.stringify(d).includes('never-show'),false);assert.equal(normalizeReadiness({productionReady:true}).productionReady,null);
});
test('media caps have no defaults and validate file, tenant and asset bounds',()=>{
 const cap={maxFileBytes:32*1024*1024,maxTenantBytes:64*1024*1024,maxTenantAssets:1000};assert.deepEqual(mediaCaps(cap),cap);
 for(const patch of [{maxFileBytes:0},{maxFileBytes:cap.maxFileBytes+1},{maxTenantBytes:1},{maxTenantAssets:1001},{enabled:true}])assert.throws(()=>mediaCaps({...cap,...patch}));
 const plan={planId:'basic',name:'Fixture plan',amount:1,durationDays:1,limits:{channels:1,posts:1,postTypes:['text']},active:false};assert.equal(Object.hasOwn(mutationPayload('admin-plans',plan).limits,'media'),false);
 assert.deepEqual(mutationPayload('admin-plans',{...plan,limits:{...plan.limits,media:cap}}).limits.media,cap);
});
test('media capability only confirms exact disabled status; no capability action or upload',()=>{
 for(const r of ['customer','channel_manager'])assert.equal(getView(r,'media').endpoint,'/subscription/api/media');
 assert.equal(getView('super_admin','media'),undefined);
 assert.equal(canMutate('media',{user:{role:'customer'},csrfToken:'fixture'}),false);
 assert.equal(normalizeMediaAvailability({enabled:false,items:[],code:'media_storage_unavailable'}).confirmedDisabled,true);
 assert.equal(normalizeMediaAvailability({enabled:true,items:[{private:'never-show'}]}).confirmedDisabled,false);
 assert.equal(JSON.stringify(normalizeMediaAvailability({enabled:true,items:[{private:'never-show'}]})).includes('never-show'),false);
});