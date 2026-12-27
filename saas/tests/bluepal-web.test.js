import test from 'node:test';
import assert from 'node:assert/strict';
import {canWebCheckout, safeBluePalUrl, normalizeBluePal, renderBluePal} from '../web/bluepal-web.js';
import {mutationPayload,workspaceViews} from '../web/dashboard.js';
const web={user:{role:'customer'},authMode:'web',webUntil:new Date(Date.now()+3600000).toISOString(),csrfToken:'test'};
const u='a1234567-1234-4234-8234-123456789abc', v='b1234567-1234-4234-8234-123456789abc';
const plan={planId:'basic',planVersionId:u,priceId:v,name:'Basic',durationDays:30,limits:{channels:1,posts:3},amountToman:139000,active:true};
const payload={enabled:true,plans:[plan],orders:[]};
test('checkout requires explicit standalone web identity and no Telegram signal',()=>{
 assert.equal(canWebCheckout(web,{}),true);
 for(const id of [{...web,authMode:'telegram'},{...web,authMode:undefined},{...web,webUntil:null},{...web,user:{role:'channel_manager'}}])assert.equal(canWebCheckout(id,{}),false);
 for(const ctx of [{Telegram:{WebApp:{initData:'data'}}},{location:{hash:'#tgWebAppData=x'}},{location:{search:'?tgWebAppVersion=1'}}])assert.equal(canWebCheckout(web,ctx),false);
 assert.ok(workspaceViews(web).some(v=>v.id==='bluepal'));
 assert.ok(!workspaceViews({...web,authMode:'telegram'}).some(v=>v.id==='bluepal'));
});
test('checkout URL uses only exact provider path and host; no arbitrary links',()=>{
 const url='https://blupal.top/payment/TEST1234';assert.equal(safeBluePalUrl(url),url);
 for(const bad of ['https://blupal.top.evil.test/payment/TEST1234',url+'?x=1',url+'#x',url.replace('https','http'),'https://blupal.top/other/TEST1234','https://foo@blupal.top/payment/TEST1234'])assert.equal(safeBluePalUrl(bad),null);
 assert.deepEqual(normalizeBluePal({...payload,apiKey:'secret',plans:[{...plan,apiKey:'secret'}]},false).plans,[plan]);
});
test('Stars-free plans have no pretend XTR amount',()=>{
 const p={planId:'basic',name:'Basic',amount:null,starsEnabled:false,durationDays:30,limits:{channels:1,posts:3,postTypes:['text']},active:false};
 assert.deepEqual(mutationPayload('admin-plans',p),p);
 assert.throws(()=>mutationPayload('admin-plans',{...p,amount:1}));
 assert.throws(()=>mutationPayload('admin-plans',{...p,starsEnabled:true}));
});
class E{constructor(tag){this.tagName=tag;this.children=[];this.handlers={};this.textContent='';this.value='';this.checked=false;}append(...xs){this.children.push(...xs);}setAttribute(k,v){this[k]=v;}addEventListener(n,f){this.handlers[n]=f;}}
const walk=r=>[r,...r.children.flatMap(walk)];const fixture={createElement:t=>new E(t)};
test('localized DOM renders disabled empty-state; owner controls clear API key; customer purchase only after consent',async()=>{
 for(const lang of ['en','fa','ckb']){
 const calls=[];const env={document:fixture,crypto:{randomUUID:()=>u}};
 const make=(data,admin=false,identity=web)=>renderBluePal(data,{lang,identity,admin,env,send:async x=>{calls.push({...x});return admin?{configured:true,revision:u}: {orderId:u,planVersionId:u,name:'Basic',amountToman:139000,provider:'blupal.top',finalAmountRial:1390123,state:'pending',createdAt:'2026-12-27T00:00:00Z',paymentUrl:'https://blupal.top/payment/TEST1234'}},reload:()=>{}});
 let dom=make({...payload,enabled:false});
 assert.ok(!walk(dom).some(n=>n.name==='bluepal-start'));
 dom=make(payload);const buy=walk(dom).find(n=>n.name==='bluepal-start');const check=walk(dom).find(n=>n.name==='bluepal-consent');
 await buy.handlers.click();assert.equal(calls.length,0);check.checked=true;await buy.handlers.click();assert.equal(calls.length,1);assert.deepEqual(calls[0],{action:'start',planVersionId:u,expectedPriceId:v,requestId:u,confirm:true});
 assert.ok(walk(dom).some(n=>n.href==='https://blupal.top/payment/TEST1234'));
 dom=make({enabled:false,credential:null,plans:[plan],orders:[]},true,{user:{role:'super_admin'},csrfToken:'test'});
 const field=n=>walk(dom).find(x=>x.name===n);assert.equal(field('merchantId'),undefined);field('apiKey').value='blu_test_fixture';field('mode').value='sandbox';field('configure-confirm').checked=true;await field('configure-submit').handlers.click();
 assert.equal(field('apiKey').value,'');assert.equal(calls.at(-1).apiKey,'blu_test_fixture');
 }
});

test('owner reconciliation only appears for eligible orders and requires explicit confirmation',async()=>{
 const calls=[];const env={document:fixture};const identity={user:{role:'super_admin'},csrfToken:'test'};
 const data={enabled:true,credential:null,plans:[],orders:[],reviewOrders:[{orderId:u,tenantId:'tenant-fixture',amountToman:139000,state:'pending',canReconcile:true},{orderId:v,tenantId:'tenant-fixture',amountToman:139000,state:'review',canReconcile:false}]};
 const make=(d,id=identity)=>renderBluePal(d,{identity:id,admin:true,lang:'fa',env,send:async b=>{calls.push(b);return {orderId:u,planVersionId:u,name:'Basic',amountToman:139000,state:'verified',paymentUrl:null}},reload:()=>{}});
 assert.equal(walk(make({...data,enabled:false})).filter(n=>n.name==='reconcile-submit').length,0);
 assert.equal(walk(make(data,{user:{role:'finance_manager'},csrfToken:'test'})).filter(n=>n.name==='reconcile-submit').length,0);
 const dom=make(data),buttons=walk(dom).filter(n=>n.name==='reconcile-submit');assert.equal(buttons.length,1);
 await buttons[0].handlers.click();assert.equal(calls.length,0);walk(dom).find(n=>n.name==='reconcile-confirm').checked=true;await buttons[0].handlers.click();assert.deepEqual(calls,[{action:'reconcile',orderId:u,confirm:true}]);assert.equal(buttons[0].disabled,true);
 assert.equal(walk(make({...data,reviewOrders:[{...data.reviewOrders[1],canReconcile:true}]})).filter(n=>n.name==='reconcile-submit').length,1);
});
test('confirmed toman revenue and notices stay separate from XTR in every locale',async()=>{
 const {metricGroups,normalizeNotifications,normalizeSubscriptionAdmin}=await import('../web/dashboard.js');
 for(const locale of ['en','fa','ckb']){
  const rows=metricGroups([{key:'revenue_today_toman',value:'139000'},{key:'revenue_month_toman',value:'900000'},{key:'revenue_today_xtr',value:42}],locale);
  assert.equal(rows.length,1);assert.equal(rows[0].key,'finance');assert.equal(rows[0].items[0].value,'139000');assert.notEqual(rows[0].items[0].label,'revenue today toman');assert.notEqual(rows[0].items[0].label,rows[0].items[2].label);
 }
 const n={id:'payment',targetId:'order',kind:'payment_confirmed',createdAt:'2026-12-27T00:00:00Z',readAt:null,details:{currency:'IRR',amountToman:'139000',amountXtr:'100',eventAt:'2026-12-27T00:00:00Z'}};
 const owner=normalizeNotifications({items:[n]},'customer');assert.equal(owner.items[0].amountToman,'139000');assert.equal(owner.items[0].amountXtr,null);
 assert.equal(normalizeNotifications({items:[n]},'channel_manager').items.length,0);
 const wrong=normalizeNotifications({items:[{...n,details:{currency:'XTR',amountToman:'139000',amountXtr:'100'}}]},'customer');assert.equal(wrong.items[0].amountXtr,'100');assert.equal(wrong.items[0].amountToman,undefined);
 const history=normalizeSubscriptionAdmin({items:[{versionId:u,planId:'basic',name:'Basic',stars_enabled:false,amount:null,currency:null}]},'admin-plan-versions');assert.equal(history.items[0].starsEnabled,false);assert.equal(history.items[0].amount,null);
});

test('the four published price references are informational until both the web gate and plan are live',()=>{
 const env={document:fixture};
 for(const enabled of [false,true]){
  const data={enabled,orders:[],plans:[{...plan,active:false},{...plan,name:'Internal',planId:'custom',active:false}]};
  const page=walk(renderBluePal(data,{lang:'fa',identity:web,admin:false,env}));
  assert.ok(page.some(n=>n.textContent==='Basic'));
  assert.ok(!page.some(n=>n.textContent==='Internal'||n.name==='bluepal-start'||n.name==='bluepal-consent'));
 }
});

test('owner approval controls keep live checkout disabled until sandbox certification',async()=>{
 const calls=[];const identity={user:{role:'super_admin'},csrfToken:'test'};const env={document:fixture};
 const base={enabled:false,sandboxReady:false,credential:{configured:true,provider:'blupal.top',revision:u,mode:'live'},plans:[],orders:[]};
 const make=data=>walk(renderBluePal(data,{identity,admin:true,lang:'fa',env,send:async b=>{calls.push(b);return {enabled:true}},reload:()=>{}}));
 assert.ok(!make(base).some(n=>n.name==='admission-submit'));
 const nodes=make({...base,sandboxReady:true}),find=n=>nodes.find(x=>x.name===n);
 await find('admission-submit').handlers.click();assert.equal(calls.length,0);
 find('admission-confirm').checked=true;await find('admission-submit').handlers.click();
 assert.deepEqual(calls,[{action:'activate',expectedRevision:u,confirm:true}]);
 const sandbox=make({...base,credential:{...base.credential,mode:'sandbox'}});
 assert.ok(sandbox.some(n=>n.name==='sandbox-test'));assert.ok(!sandbox.some(n=>n.name==='admission-submit'));
});
