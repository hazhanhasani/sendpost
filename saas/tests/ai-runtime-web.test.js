import test from 'node:test';
import assert from 'node:assert/strict';
import {renderAIRuntime,usdToMicro} from '../web/ai-runtime-web.js';
import {getView} from '../web/dashboard.js';
class E{constructor(tag){this.tagName=tag;this.children=[];this.handlers={};this.textContent='';this.value='';this.checked=false;}append(...xs){this.children.push(...xs);}setAttribute(k,v){this[k]=v;}addEventListener(n,f){this.handlers[n]=f;}}
const walk=r=>[r,...r.children.flatMap(walk)],fixture={createElement:t=>new E(t)};
const owner={user:{role:'super_admin'},csrfToken:'fixture'};
test('owner AI runtime view is private; exact USD conversion, both written permission and budget confirmations',async()=>{
 assert.equal(getView('super_admin','admin-ai-runtime').endpoint,'/subscription/api/admin/ai-runtime');
 for(const role of ['administrator','customer','finance_manager'])assert.equal(getView(role,'admin-ai-runtime'),undefined);
 assert.equal(usdToMicro('0.000001'),1);assert.equal(usdToMicro('2.125'),2125000);for(const x of ['0','0.0000001','1e3','1.00.00','-1','1000001'])assert.equal(usdToMicro(x),null);
 const calls=[],raw={revision:0,credentialRevision:1,configured:true,catalogReady:true,modelPairReady:true,enabled:false,requestedActive:false,reason:'inactive',eligibleModels:[{id:'safe-model'}]};
 const render=(data,identity=owner)=>walk(renderAIRuntime(data,{identity,lang:'fa',env:{document:fixture},send:async b=>{calls.push(b);return {revision:1}},reload:()=>{}}));
 assert.ok(!render({...raw,catalogReady:false}).some(n=>n.name==='activate'));
 assert.ok(!render(raw,{user:{role:'customer'},csrfToken:'fixture'}).some(n=>n.name==='activate'));
 const nodes=render(raw),find=n=>nodes.find(x=>x.name===n);
 find('permissionReference').value='provider-letter-123';find('permissionExpiresOn').value='2027-01-31';find('dailyUsd').value='0.5';find('monthlyUsd').value='10';
 await find('activate').handlers.click();assert.equal(calls.length,0);
 find('confirmPermission').checked=true;await find('activate').handlers.click();assert.equal(calls.length,0);
 find('confirmSpend').checked=true;await find('activate').handlers.click();
 assert.deepEqual(calls,[{action:'activate',expectedRevision:0,expectedCredentialRevision:1,permissionReference:'provider-letter-123',permissionExpiresOn:'2027-01-31',dailyMicrousd:500000,monthlyMicrousd:10000000,confirmPermission:true,confirmSpend:true}]);
 const stop=render({...raw,enabled:true,requestedActive:true,revision:1});const get=n=>stop.find(x=>x.name===n);
 await get('deactivate').handlers.click();assert.equal(calls.length,1);get('confirmStop').checked=true;await get('deactivate').handlers.click();assert.deepEqual(calls[1],{action:'deactivate',expectedRevision:1,confirm:true});
});
