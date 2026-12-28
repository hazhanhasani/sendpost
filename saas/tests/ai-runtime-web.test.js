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

test('Persian and Arabic keyboard budgets convert exactly, without accepting grouping or scientific notation',()=>{
 for(const value of ['۰٫۱۲۵','٠٫١٢٥','۰.۱۲۵','0.125'])assert.equal(usdToMicro(value),125000);
 for(const value of ['۱٬۰۰۰','۱,۰۰۰','۱٫۲٫۳','۱e۳','۰٫۰۰۰۰۰۰۱','۱۰۰۰۰۰۱'])assert.equal(usdToMicro(value),null);
});

test('owner AI setup shows actionable prerequisite links and does not issue inference or navigation for stale sessions',()=>{
 const raw={revision:0,credentialRevision:1,configured:true,catalogReady:false,modelPairReady:false,enabled:false,requestedActive:false,reason:'catalog_unavailable'};
 const visits=[],calls=[];let valid=true;
 const render=()=>walk(renderAIRuntime(raw,{identity:owner,env:{document:fixture},fresh:()=>valid,send:b=>calls.push(b),navigate:id=>visits.push(id),reload:()=>{}}));
 const nodes=render(),find=name=>nodes.find(x=>x.name===name);
 assert.ok(find('openProviderCredential'));assert.ok(find('openProviderCatalog'));assert.ok(find('openProviderModels'));
 assert.ok(!find('activate'));
 find('openProviderCatalog').handlers.click();assert.deepEqual(visits,['admin-provider-catalog']);assert.deepEqual(calls,[]);
 valid=false;find('openProviderModels').handlers.click();assert.equal(visits.length,1);assert.equal(render().length,1);
});

test('AI activation explains invalid fields before sending and accepts localized budgets with exact microUSD',async()=>{
 const raw={revision:3,credentialRevision:4,configured:true,catalogReady:true,modelPairReady:true,enabled:false,requestedActive:false,reason:'inactive'};
 const calls=[],nodes=walk(renderAIRuntime(raw,{identity:owner,lang:'fa',env:{document:fixture},send:async b=>{calls.push(b);return {revision:4}}}));
 const find=n=>nodes.find(x=>x.name===n),status=nodes.find(x=>x.role==='status');
 await find('activate').handlers.click();assert.match(status.textContent,/مرجع/);assert.equal(calls.length,0);
 find('permissionReference').value='ticket-reference-123';find('permissionExpiresOn').value='2027-01-31';find('dailyUsd').value='۰٫۱';find('monthlyUsd').value='۳';
 await find('activate').handlers.click();assert.match(status.textContent,/تأیید/);assert.equal(calls.length,0);
 find('confirmPermission').checked=true;find('confirmSpend').checked=true;
 await find('activate').handlers.click();assert.equal(calls.length,1);assert.equal(calls[0].dailyMicrousd,100000);assert.equal(calls[0].monthlyMicrousd,3000000);
});
