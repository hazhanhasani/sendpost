import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
class Element{constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.attributes={};this.handlers={};this.style={};this.className='';this.value='';this.checked=false;this.disabled=false;this.hidden=false;this.type='';this.open=false;this.textContent='';this.classList={add:(...n)=>{this.className=[...new Set(this.className.split(/\s+/).filter(Boolean).concat(n))].join(' ')},remove:(...n)=>{this.className=this.className.split(/\s+/).filter(x=>!n.includes(x)).join(' ')},contains:n=>this.className.split(/\s+/).includes(n),toggle:(n,f)=>{const change=f??!this.classList.contains(n);if(change)this.classList.add(n);else this.classList.remove(n);return change}};}
get validity(){const n=Number(this.value);return {valid:this.value!==''&&Number.isFinite(n)&&(!this.min||n>=Number(this.min))&&(!this.max||n<=Number(this.max))&&(this.step!=='1'||Number.isInteger(n))}}
get lastChild(){return this.children.at(-1)} get valueAsNumber(){return this.value===''?NaN:Number(this.value)}
append(...nodes){for(const node of nodes){node.parentElement=this;this.children.push(node);if(this.tagName==='SELECT'&&this.children.length===1)this.value=node.value;}}
insertBefore(node,ref){node.parentElement=this;const p=this.children.indexOf(ref);if(p<0)this.children.push(node);else this.children.splice(p,0,node);}
replaceChildren(...nodes){for(const n of this.children)n.parentElement=null;this.children=[];this.append(...nodes);}
setAttribute(k,v){this.attributes[k]=String(v);if(k==='class')this.className=String(v);if(k==='id')this.id=v;}
addEventListener(n,f){(this.handlers[n]??=[]).push(f);}async fire(n){for(const h of this.handlers[n]??[])await h({target:this,preventDefault(){}});}remove(){const p=this.parentElement;if(p)p.children=p.children.filter(n=>n!==this);this.parentElement=null;}showModal(){this.open=true;}close(){this.open=false;void this.fire('close');}querySelectorAll(selector){const tags=selector.toLowerCase().split(',');return walk(this).filter(n=>tags.includes(n.tagName.toLowerCase()));}}
function walk(root){return root.children.flatMap(n=>[n,...walk(n)]);}
const html=await readFile(new URL('../web/index.html',import.meta.url),'utf8');let run=0;const nativeInterval=globalThis.setInterval;const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function start(role,{holdSession=false,sessionStatus=200,releaseData=null,dismissedRelease=null}={}){const body=new Element('body'),ids=new Map(),posts=[],intervals=[],settings=new Map();if(dismissedRelease)settings.set('sendpost_release_dismissed',dismissedRelease);let samplingEnabled=false,samplingRevision=0;let resolveSession;const sessionGate=new Promise(resolve=>{resolveSession=resolve;});
 for(const m of html.matchAll(/\bid="([^"]+)"/g)){const node=new Element(/language/.test(m[1])?'select':'div');node.id=m[1];ids.set(m[1],node);body.append(node);}
 const doc={body,documentElement:new Element('html'),getElementById:id=>ids.get(id)??walk(body).find(n=>n.id===id),createElement:tag=>new Element(tag),createElementNS:(_ns,tag)=>new Element(tag),querySelector:selector=>selector==='meta[name="sendpost-release"]'&&releaseData?{content:releaseData.revision}:selector==='dialog[open]'?walk(body).find(n=>n.open)??null:walk(body).find(n=>selector==='.action-drawer'&&n.classList.contains('action-drawer'))??null,addEventListener:(name,fn)=>{if(name==='DOMContentLoaded')fn();}};
 globalThis.document=doc;globalThis.localStorage={getItem:k=>settings.get(k)??null,setItem(k,v){settings.set(k,v)}};
 if(releaseData){globalThis.location={pathname:'/subscription/',hash:'',reload(){}};globalThis.setInterval=fn=>{intervals.push(fn);return 1;};}
 globalThis.fetch=async(url,opts={})=>{const samplingPayload=id=>({ok:true,scope:'recorded_member_sampling',channelId:id,verified:id==='-100111',eligible:id==='-100111',enabled:samplingEnabled,revision:samplingRevision,lastAttemptDay:null,lastResult:null,history:id==='-100111'?[{day:'2026-12-24',count:80,observedAt:'2026-12-24T11:00:00.000Z'},{day:'2026-12-28',count:88,observedAt:'2026-12-28T09:00:00.000Z'}]:null,token:'never-show'});if(url==='/subscription/version.json'&&releaseData)return new Response(JSON.stringify(releaseData));const route=url.replace('/subscription/api/','');if(route==='session'){if(holdSession)await sessionGate;if(sessionStatus!==200)return new Response('{}',{status:sessionStatus});}if(opts.method==='POST'){posts.push({route,body:JSON.parse(opts.body),csrf:opts.headers['X-CSRF-Token']});if(route==='member-sampling'){const x=JSON.parse(opts.body);assert.equal(x.confirm,true);assert.equal(x.revision,samplingRevision);samplingEnabled=x.enabled;samplingRevision++;return new Response(JSON.stringify(samplingPayload(x.channelId)));}if(route==='schedule-cancel')return new Response(JSON.stringify({ok:true,state:'cancelled',jobId:JSON.parse(opts.body).jobId,duplicate:false}));if(route==='admin/schedule-runtime')return new Response(JSON.stringify({ok:true,proposalOnly:true,enabled:JSON.parse(opts.body).enabled,runtimeConfigured:JSON.parse(opts.body).enabled,flagEnabled:JSON.parse(opts.body).enabled,maintenance:false,revision:JSON.parse(opts.body).expectedRevision+1,lastBatchAt:null}));if(route==='admin/provider-catalog')return new Response(JSON.stringify({ok:true,providerId:'freemodel',revision:4,observedAt:new Date().toISOString(),catalogVerified:true,inferenceVerified:false,models:[{id:'fixture-model',type:'chat',contextWindow:32000,inputMicrousdPerMillionTokens:0,outputMicrousdPerMillionTokens:null,capabilities:['tools'],token:'never-show'}]}));if(route==='source-supplied')return new Response('{"ok":true,"inserted":1,"duplicates":0,"skipped":0}');if(route==='admin/support'&&JSON.parse(opts.body).action==='messages')return new Response(JSON.stringify({ok:true,items:[{id:'m1',author_kind:'customer',body:'Help fixture',created_at:new Date().toISOString()}]}));return new Response('{"ok":true}',{status:200});}
 if(route==='member-sampling')return new Response(JSON.stringify({ok:true,scope:'recorded_member_sampling_channels',items:[{channelId:'-100111',title:'Fixture channel',verified:true,enabled:samplingEnabled}]}));
 if(route.startsWith('member-sampling?channelId='))return new Response(JSON.stringify(samplingPayload(route.split('=')[1])));
 if(route==='admin/provider-catalog')return new Response(JSON.stringify({ok:true,providerId:'freemodel',revision:4,observedAt:new Date().toISOString(),catalogVerified:true,inferenceVerified:false,models:[{id:'fresh-model',type:'chat',contextWindow:32000,inputMicrousdPerMillionTokens:45000,outputMicrousdPerMillionTokens:90000,capabilities:[]},{id:'missing-price',type:'chat',contextWindow:32000,inputMicrousdPerMillionTokens:45000,outputMicrousdPerMillionTokens:null},{id:'image-only',type:'image',contextWindow:32000,inputMicrousdPerMillionTokens:45000,outputMicrousdPerMillionTokens:90000}]}));
 if(route==='admin/economics')return new Response(JSON.stringify({ok:true,inputs:{revision:1,hourly_toman:4500,server_percent:100,usd_toman:310000,reserve_percent:4,support_toman:0,minimum_ai_cents:0},plans:[{name:'Basic',days:30,price:119000,ai:'31000',reserve:'4760',contribution:'83240',server:'3240000',minimumCustomers:'39'},{name:'Weekly',days:7,price:49000,ai:'11000',reserve:'1960',contribution:'36040',server:'756000',minimumCustomers:'21'}]}));
 if(route==='schedule')return new Response(JSON.stringify({items:[{id:'a'.repeat(64),post_id:'p1',channel_id:'-100111',title:'Fixture channel',body:'Scheduled text',state:'queued',scheduled_at:new Date(Date.now()+3600000).toISOString(),cancellable:true},{id:'b'.repeat(64),post_id:'p2',channel_id:'-100111',title:'Fixture channel',body:'Sending text',state:'sending',scheduled_at:new Date().toISOString(),cancellable:false}],columns:['id','post_id','channel_id','scheduled_at','state'].map(key=>({key}))}));
 if(route==='drafts')return new Response(JSON.stringify({items:[{id:'d1',channel_id:'-100111',kind:'text',state:'draft',body:'Original draft',editable:true},{id:'protected',channel_id:'-100111',kind:'text',state:'draft',body:'AI reviewed draft',editable:false}],columns:[{key:'id'},{key:'body'}]}));
 const ticket={id:'ticket-fixture',subject:'Fixture support',state:'open',created_at:new Date().toISOString(),updated_at:new Date().toISOString(),closed_at:null};
 const proposalId='10000000-0000-4000-8000-000000000001',subscriptionId='10000000-0000-4000-8000-000000000002',requestId='10000000-0000-4000-8000-000000000003',now=new Date().toISOString();
 const terms={planId:'basic',planVersionId:'basic-v1',name:'Fixture',limits:{channels:1,posts:3,postTypes:['text']},originalDurationDays:30,paidAmount:100,paidCurrency:'XTR',originalStartsAt:now,originalEndsAt:now,proposedDurationDays:10,proposedStartAt:now,proposedEndAt:now};
 const analytics={ok:true,scope:'confirmed_delivery_records',timezone:'UTC',from:new Date(Date.now()-86400000).toISOString(),to:new Date().toISOString(),totals:{sent:2,failed:1,uncertain:1,rateLimited:0,avgSentLatencyMs:100},byHour:[{hour:9,sent:2,failed:1,uncertain:1,rateLimited:0}],byKind:[{kind:'text',sent:2,failed:1,uncertain:1,rateLimited:0}],engagementAvailable:false};
 if(route.startsWith('analytics?')){const params=new URLSearchParams(route.slice('analytics?'.length));return new Response(JSON.stringify({...analytics,from:params.get('from'),to:params.get('to'),timezone:params.get('timezone')}));}
 const finance={window:{from:analytics.from,to:analytics.to,asOf:analytics.to},scope:{tenantId:role==='customer'?'tenant-fixture':null},receipts:{currency:'XTR',confirmedReceiptCount:'1',confirmedReceivedXtr:'9007199254740993',confirmedRefundCount:'0',confirmedRefundedXtr:'0',netConfirmedXtr:'9007199254740993'},subscriptions:{active:'1',expired:'0',scheduled:'0',revoked:'0',refunded:'0',inconsistent:'0'},ai:{unit:'microUSD',cohort:'reservation_created_at',chargedMicrousd:'12',uncertainMicrousd:'0',reservedMicrousd:'0',chargedTokens:'5',uncertainTokens:'0',reservedTokens:'0',chargedCount:'1',uncertainCount:'0',reservedCount:'0',releasedCount:'0',tenantCount:'1'},ledger:{items:[{eventType:'receipt',eventAt:analytics.from,tenantId:'tenant-fixture',orderId:'fixture-order',planId:'basic',planVersionId:'basic-v1',planName:'Actual plan',amountXtr:'9007199254740993'}],truncated:false}};
 if(route.startsWith('finance-report?')||route.startsWith('admin/finance-report?')){const params=new URLSearchParams(route.slice(route.indexOf('?')+1));return new Response(JSON.stringify({...finance,window:{...finance.window,from:params.get('from'),to:params.get('to')},scope:{tenantId:params.get('tenantId')??finance.scope.tenantId}}));}
 const config={channelId:'-100111',title:'Fixture channel',verified:true,paused:false,timeZone:'UTC',quietStart:'00:00',quietEnd:'09:00',publicationMode:'draft',cadence:2,jitterMinutes:0,enabled:true,revision:1,quotaTimezone:'UTC',configured:true};
 if(route.startsWith('schedule-preview?')||route.startsWith('admin/schedule-preview?')){const params=new URLSearchParams(route.slice(route.indexOf('?')+1)),day=params.get('day');return new Response(JSON.stringify({ok:true,day,quotaTimezone:'UTC',subscriptionId:'fixture-subscription',quotaCap:5,usedCount:1,snapshotHash:'a'.repeat(64),slots:[{id:'b'.repeat(64),channelId:'-100111',localDay:day,wallTime:'13:00',scheduledAt:day+'T13:00:00.000Z',timezone:'UTC',revision:1,quietStart:'00:00',quietEnd:'09:00'}]}));}
 const noticePrefs={subscriptionExpiry:role==='customer',quotaUsage:true,paymentEvents:role==='customer',support:true,externalDelivery:false,editable:{subscriptionExpiry:role==='customer',quotaUsage:true,paymentEvents:role==='customer'}};
 const fixture={'admin/schedule-runtime':{ok:true,proposalOnly:true,enabled:false,runtimeConfigured:false,flagEnabled:false,maintenance:false,revision:0,lastBatchAt:null},analytics,'admin/provider-credential':{items:[{providerId:'freemodel',configured:true,revision:4,state:'configured',verification:'unverified',updatedAt:new Date().toISOString()}]},'notification-preferences':noticePrefs,'schedule-config':{items:[config],planningEnabled:false},'admin/schedule-config':{items:[{...config,tenantId:'tenant-fixture'}],planningEnabled:false},'finance-report':finance,'admin/finance-report':finance,'admin/readiness':{items:[{key:'infrastructure',state:'ready',label:'Infrastructure',detail:'Database, Redis and worker heartbeat ready',section:'admin-monitoring'},{key:'media_storage',state:'blocked',label:'Media storage',detail:'Scanning not configured'}],liveEnabled:false,productionReady:false},media:{enabled:false,items:[],code:'media_storage_unavailable'},'source-quality?channelId=-100111':{ok:true,sources:[{sourceId:'src-approved',kind:'custom',rights:'owner_provided',revision:4,freshCount:2,latestPublishedAt:now,lastAttemptAt:null},{sourceId:'src-reference',kind:'custom',rights:'public_reference',revision:5,freshCount:0,latestPublishedAt:null,lastAttemptAt:null}]},'admin/subscription-proposals':{items:[{proposalId,requestId,tenantId:'tenant-fixture',kind:'extension',targetSubscriptionId:subscriptionId,reason:'customer_support',state:'proposed',terms,executionEnabled:false,createdAt:now,reviewedAt:null}]},'admin/subscriptions':{items:[{subscriptionId,tenantId:'tenant-fixture',orderId:'10000000-0000-4000-8000-000000000004',planId:'basic',planVersionId:'basic-v1',name:'Fixture',limits:terms.limits,paidAmount:100,currency:'XTR',status:'active',durationDays:30,startsAt:now,endsAt:now,paidAt:now}]},'admin/plan-versions':{items:[{versionId:'basic-v1',planId:'basic',name:'Fixture plan',amount:100,currency:'XTR',limits:terms.limits,durationDays:30,active:true,current:true,createdAt:now}]},'admin/monitoring':{scope:'api_container',sampledAt:new Date().toISOString(),hostMetricsAvailable:false,process:{available:true,uptimeSeconds:900,rssBytes:1048576,heapUsedBytes:524288,heapTotalBytes:1048576,cpuUsedCores:null},cgroup:{memory:{available:true,usedBytes:1048576,limitBytes:null,usedPercent:null},cpu:{available:true,limitCores:1,usedCores:0.25,usedPercent:25}},rootFilesystem:{available:false},services:{database:{state:'ready'},redis:{state:'not_ready'},worker:{state:'stale',ageSeconds:35}}},'admin/users':{items:[{id:'123456789',tenant_id:'tenant-one',display_name:'Fixture A',locale:'fa',disabled:false,role:'customer'},{id:'987654321',tenant_id:'tenant-two',display_name:'Fixture B',locale:'ckb',disabled:true,role:'channel_manager'}]},'admin/channels':{items:[{id:'-100111',tenant_id:'tenant-one',title:'Fixture A',verified:true,paused:true,publication_mode:'draft',time_zone:'Asia/Tehran',quiet_start:'00:00',quiet_end:'09:00'},{id:'-100222',tenant_id:'tenant-two',title:'Fixture B',verified:false,paused:true,publication_mode:'approval',time_zone:'UTC',quiet_start:'23:00',quiet_end:'08:00'}]},'admin/bot-health':{items:[{configured:true,botId:'123456789',username:'fixture_bot',configRevision:1,state:'configured_unverified',secretConfigured:true,expectedWebhook:'https://example.com/subscription/telegram',observedWebhook:'unknown',admissionEnabled:false,webhookRegistrationEnabled:false,certified:false}]},'draft-generation':{enabled:false,items:[],code:'ai_disabled'},'draft-generation?requestId=fixture-request':{enabled:false,requestId:'fixture-request',state:'completed',postId:'fixture-post'},support:{items:[ticket]},'admin/support':{items:[{...ticket,tenant_id:'tenant-fixture'}]},'support-messages?ticketId=ticket-fixture':{items:[{id:'m1',author_kind:'admin',body:'<script>literal text</script>',created_at:new Date().toISOString()}]},notifications:{items:[{id:'notification-fixture',kind:'support_reply',target_id:'ticket-fixture',created_at:new Date().toISOString(),read_at:null},{id:'quota-fixture',kind:'quota_near',targetId:'2026-12-27',createdAt:new Date().toISOString(),readAt:null,details:{quotaDay:'2026-12-27',cap:'5',published:'2',uncertain:'1',pending:'1',used:'4'}},{id:'payment-fixture',kind:'payment_confirmed',targetId:'order-fixture',createdAt:new Date().toISOString(),readAt:null,details:{currency:'XTR',amountXtr:'100',eventAt:new Date().toISOString()}}],unreadCount:'3',truncated:false},'profile-samples?channelId=-100111':{items:[{id:'sample-private',text:'<img src=x onerror=alert(1)> fixture plain text',rights:'owner_provided',attribution:'Fixture author',expiresAt:new Date(Date.now()+7200000).toISOString(),createdAt:new Date().toISOString()}]},session:{user:{role,displayName:'Fixture',locale:'fa'},tenant:{name:'Fixture tenant'},csrfToken:'fixture-csrf'},'admin/dashboard':{metrics:[{key:'customers',value:0}],columns:[],items:[]},dashboard:{metrics:[],columns:[],items:[]},'admin/plans':{items:[],columns:[]},'admin/providers':{items:[{id:'m-real',provider_id:'freemodel',roles:'writer,editor',enabled:false,priority:0,input_microusd_per_million_tokens:'0',output_microusd_per_million_tokens:'5',timeout_ms:1000}],columns:['id','roles','input_microusd_per_million_tokens'].map(key=>({key}))},sources:{items:[{id:'src-real',channel_id:'-100111',kind:'website',uri:'https://example.com',permission:'pending',review_state:'pending',enabled:false}],columns:[{key:'id'}]},channels:{items:[{id:'-100111',title:'Fixture channel',verified:true}],columns:[{key:'id'}]},profiles:{items:[{channelId:'-100111',title:'Fixture',revision:2,profile:{language:'fa',topic:'poetry',style:'formal',minChars:10,maxChars:100,emojiPolicy:'none',emojis:[],hashtags:[],signature:'',types:['text']},limits:{postTypes:['text'],maxChars:100}}],columns:[{key:'channelId'}]}}[route];
 assert.ok(fixture,'Unexpected fixture route: '+route);return new Response(JSON.stringify(fixture),{status:200});};
 await import('../web/dashboard.js?domfixture='+ ++run);await tick();await tick();
 const find=pred=>walk(body).find(pred);
 const select=async id=>{const btn=find(n=>n.dataset.view===id);assert.ok(btn,'missing navigation '+id);await btn.fire('click');await tick();await tick();};
 const open=async()=>{await ids.get('mutation').fire('click');await tick();const dialog=doc.querySelector('.action-drawer');assert.ok(dialog);return {dialog,form:walk(dialog).find(n=>n.tagName==='FORM')};};
 return {ids,posts,select,open,doc,resolveSession,intervals,settings};}
const field=(root,name)=>{const found=walk(root).find(n=>n.name===name);assert.ok(found,'Missing field '+name);return found};const checked=(root,value)=>{const found=walk(root).find(n=>n.type==='checkbox'&&n.value===value);assert.ok(found,'Missing choice '+value);found.checked=true;};
function finish(){delete globalThis.document;delete globalThis.localStorage;delete globalThis.fetch;delete globalThis.location;globalThis.setInterval=nativeInterval;}
test('DOM fixture: super-admin creates model and plan with catalog-selected AI caps',async()=>{try{const c=await start('super_admin');await c.select('admin-providers');let {form}=await c.open();field(form,'id').value='m-new';field(form,'priority').value='0';field(form,'inputMicrousdPerMillionTokens').value='0';field(form,'outputMicrousdPerMillionTokens').value='5';field(form,'timeoutMs').value='1000';checked(form,'writer');await form.fire('submit');assert.equal(c.posts.at(-1).route,'admin/providers');assert.deepEqual(c.posts.at(-1).body,{id:'m-new',providerId:'freemodel',roles:['writer'],priority:0,inputMicrousdPerMillionTokens:0,outputMicrousdPerMillionTokens:5,timeoutMs:1000,enabled:false});
 await c.select('admin-plans');({form}=await c.open());field(form,'starsEnabled').checked=true;await field(form,'starsEnabled').fire('change');for(const [k,v] of Object.entries({planId:'basic',name:'Fixture plan',amount:'1',durationDays:'1',channelsLimit:'1',postsLimit:'1'}))field(form,k).value=v;checked(form,'text');const ai=field(form,'includeAI');ai.checked=true;await ai.fire('change');checked(form,'m-real');for(const n of walk(form).filter(n=>['dailyTokens','monthlyTokens','dailyMicrousd','monthlyMicrousd','concurrency'].includes(n.name)))n.value='100';field(form,'maxOutputTokens').value='16';field(form,'maxAttempts').value='2';field(form,'maxChars').value='10';field(form,'requiresSources').value='true';await form.fire('submit');const plan=c.posts.at(-1);assert.equal(plan.route,'admin/plans');assert.deepEqual(plan.body.limits.ai.allowedModelIds,['m-real']);assert.equal(plan.body.limits.ai.tenant.dailyTokens,100);assert.equal(plan.body.active,false);assert.equal(plan.csrf,'fixture-csrf');}finally{finish();}});
test('DOM fixture: customer consents and revokes actual source without collecting content',async()=>{try{const c=await start('customer');await c.select('sources');let {form}=await c.open();const action=field(form,'sourceAction');action.value='consent';await action.fire('change');const choose=field(form,'sourceChoice');choose.value='0';await choose.fire('change');field(form,'rights').value='public_reference';field(form,'evidence').value='authorized public reference';field(form,'maxAgeHours').value='24';const date=new Date(Date.now()+3600000),pad=n=>String(n).padStart(2,'0');field(form,'consentExpiry').value=date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate())+'T'+pad(date.getHours())+':'+pad(date.getMinutes());field(form,'consent').checked=true;await form.fire('submit');let result=c.posts.at(-1);assert.equal(result.route,'source-consent');assert.equal(result.body.sourceId,'src-real');assert.equal(result.body.rights,'public_reference');assert.equal(result.body.consent,true);
 ({form}=await c.open());const action2=field(form,'sourceAction');action2.value='revoke';await action2.fire('change');const choose2=field(form,'sourceChoice');choose2.value='0';await choose2.fire('change');field(form,'confirmRevoke').checked=true;await form.fire('submit');result=c.posts.at(-1);assert.equal(result.route,'source-revoke');assert.deepEqual(result.body,{sourceId:'src-real',channelId:'-100111'});assert.equal(c.posts.length,2);}finally{finish();}});
test('DOM fixture: customer changes the real profile revision without sending unauthorized types',async()=>{try{const c=await start('customer');await c.select('profiles');const {form}=await c.open();const choose=field(form,'profileChoice');choose.value='0';await choose.fire('change');assert.equal(field(form,'profileTopic').value,'poetry');field(form,'profileTopic').value='culture';field(form,'maxChars').value='90';await form.fire('submit');const updated=c.posts.at(-1);assert.equal(updated.route,'profiles');assert.equal(updated.body.channelId,'-100111');assert.equal(updated.body.expectedRevision,2);assert.equal(updated.body.profile.topic,'culture');assert.equal(updated.body.profile.maxChars,90);assert.deepEqual(updated.body.profile.types,['text']);}finally{finish();}});

test('DOM fixture: writing samples use actual selected channel, consent, expiry and explicit revocation',async()=>{try{
 const c=await start('customer');await c.select('profile-samples');let {form,dialog}=await c.open();
 const chosen=field(form,'sampleChannel');chosen.value='-100111';await chosen.fire('change');
 assert.equal(walk(dialog).find(n=>n.className==='sample-text').textContent,'<img src=x onerror=alert(1)> fixture plain text');
 field(form,'sampleText').value='Original text fixture';field(form,'rights').value='owner_provided';field(form,'sampleEvidence').value='I own this text';field(form,'sampleAttribution').value='Fixture author';
 const dt=new Date(Date.now()+3600000),pad=n=>String(n).padStart(2,'0');field(form,'sampleExpires').value=dt.getFullYear()+'-'+pad(dt.getMonth()+1)+'-'+pad(dt.getDate())+'T'+pad(dt.getHours())+':'+pad(dt.getMinutes());
 await form.fire('submit');assert.equal(c.posts.length,0);
 field(form,'sampleConfirm').checked=true;await form.fire('submit');assert.equal(c.posts.length,1);const added=c.posts[0];assert.equal(added.route,'profile-samples');assert.equal(added.body.channelId,'-100111');assert.equal(added.body.consent,true);assert.equal(added.body.attribution,'Fixture author');assert.equal(added.csrf,'fixture-csrf');
 ({form}=await c.open());const choose=field(form,'sampleChannel');choose.value='-100111';await choose.fire('change');
 const action=field(form,'sampleAction');action.value='revoke';await action.fire('change');const sample=field(form,'sampleChoice');sample.value='sample-private';await sample.fire('change');await form.fire('submit');assert.equal(c.posts.length,1);
 field(form,'sampleRevokeConfirm').checked=true;await form.fire('submit');assert.equal(c.posts.length,2);assert.equal(c.posts[1].route,'profile-sample-revoke');assert.deepEqual(c.posts[1].body,{channelId:'-100111',sampleId:'sample-private'});
 }finally{finish();}});

test('DOM fixture: customer opens support ticket, reads scoped thread, replies, marks notification read',async()=>{try{
 const c=await start('customer');await c.select('support');let {form,dialog}=await c.open();
 field(form,'subject').value='New question';field(form,'ticketMessage').value='Original support message';await form.fire('submit');
 assert.deepEqual(c.posts.at(-1),{route:'support',body:{subject:'New question',text:'Original support message'},csrf:'fixture-csrf'});
 ({form,dialog}=await c.open());const action=field(form,'supportAction');action.value='view';await action.fire('change');const choose=field(form,'ticketChoice');choose.value='0';await choose.fire('change');assert.equal(walk(dialog).find(n=>n.className==='sample-text').textContent,'<script>literal text</script>');
 field(form,'ticketMessage').value='Customer follow-up';await form.fire('submit');assert.equal(c.posts.at(-1).route,'support-reply');assert.deepEqual(c.posts.at(-1).body,{ticketId:'ticket-fixture',text:'Customer follow-up'});
 await c.select('notifications');({form}=await c.open());field(form,'notificationId').value='notification-fixture';await form.fire('submit');assert.equal(c.posts.at(-1).route,'notification-read');assert.deepEqual(c.posts.at(-1).body,{notificationId:'notification-fixture'});
 }finally{finish();}});
test('DOM fixture: support agent reads selected tenant ticket and explicitly replies to close',async()=>{try{
 const c=await start('support_agent');await c.select('admin-support');const {form,dialog}=await c.open();const choose=field(form,'ticketChoice');choose.value='0';await choose.fire('change');
 assert.deepEqual(c.posts.at(-1).body,{action:'messages',tenantId:'tenant-fixture',ticketId:'ticket-fixture'});assert.equal(walk(dialog).find(n=>n.className==='sample-text').textContent,'Help fixture');
 field(form,'ticketMessage').value='Resolved';field(form,'closeTicket').checked=true;await form.fire('submit');assert.deepEqual(c.posts.at(-1).body,{action:'reply',tenantId:'tenant-fixture',ticketId:'ticket-fixture',text:'Resolved',close:true});assert.equal(c.posts.at(-1).csrf,'fixture-csrf');
 }finally{finish();}});

test('DOM fixture: bot readiness verify/suspend require confirmation and no token output',async()=>{try{
 const c=await start('super_admin');await c.select('admin-bot-health');let {form}=await c.open();
 await form.fire('submit');assert.equal(c.posts.length,0);
 field(form,'confirm').checked=true;await form.fire('submit');assert.deepEqual(c.posts.at(-1),{route:'admin/bot-health',body:{action:'verify',confirm:true},csrf:'fixture-csrf'});
 ({form}=await c.open());const action=field(form,'action');action.value='suspend';await action.fire('change');assert.equal(field(form,'confirm').checked,false);
 field(form,'confirm').checked=true;await form.fire('submit');assert.deepEqual(c.posts.at(-1).body,{action:'suspend',confirm:true});
 }finally{finish();}});
test('DOM fixture: disabled generation offers only request lookup and no inference POST',async()=>{try{
 const c=await start('customer');await c.select('draft-generation');const {form,dialog}=await c.open();
 assert.deepEqual(field(form,'generationAction').children.map(n=>n.value),['lookup']);
 field(form,'requestId').value='fixture-request';await form.fire('submit');
 assert.ok(walk(dialog).some(n=>n.textContent==='fixture-post'));assert.equal(c.posts.length,0);
 }finally{finish();}});

test('DOM fixture: admin confirms access change using selected customer tenant and identity',async()=>{try{
 const c=await start('administrator');await c.select('admin-users');let {form}=await c.open();const choose=field(form,'administratorChoice');choose.value='1';await choose.fire('change');
 assert.equal(field(form,'disabled').checked,true);field(form,'disabled').checked=false;await field(form,'disabled').fire('change');
 await form.fire('submit');assert.equal(c.posts.length,0);
 field(form,'confirm').checked=true;await form.fire('submit');assert.deepEqual(c.posts.at(-1),{route:'admin/users',body:{action:'set_disabled',userId:'987654321',tenantId:'tenant-two',disabled:false,confirm:true},csrf:'fixture-csrf'});
 }finally{finish();}});
test('DOM fixture: admin retains actual channel settings and cannot unpause unverified channel',async()=>{try{
 const c=await start('super_admin');await c.select('admin-channels');let {form}=await c.open();
 const chosen=field(form,'administratorChoice');chosen.value='1';await chosen.fire('change');assert.equal(field(form,'paused').disabled,true);assert.equal(field(form,'paused').checked,true);
 chosen.value='0';await chosen.fire('change');assert.equal(field(form,'timezone').value,'Asia/Tehran');assert.equal(field(form,'quietStart').value,'00:00');
 field(form,'paused').checked=false;await field(form,'paused').fire('change');field(form,'publicationMode').value='approval';await field(form,'publicationMode').fire('change');
 await form.fire('submit');assert.equal(c.posts.length,0);field(form,'confirm').checked=true;await form.fire('submit');
 assert.deepEqual(c.posts.at(-1),{route:'admin/channels',body:{action:'set_channel',tenantId:'tenant-one',channelId:'-100111',paused:false,timezone:'Asia/Tehran',quietStart:'00:00',quietEnd:'09:00',publicationMode:'approval',confirm:true},csrf:'fixture-csrf'});
 }finally{finish();}});

test('DOM fixture: container monitoring shows actual values, scope, unavailable metrics and no mutation',async()=>{try{
 const c=await start('administrator');await c.select('admin-monitoring');const panel=c.ids.get('panel');const nodes=walk(panel);
 assert.ok(nodes.some(n=>n.textContent.includes('کانتینر سرویس API')));
 assert.ok(nodes.some(n=>n.textContent.includes('MiB')));
 assert.ok(nodes.some(n=>n.tagName==='PROGRESS'&&n.value===25));
 assert.ok(nodes.some(n=>n.textContent==='—'));
 assert.equal(c.ids.get('mutation').hidden,true);assert.equal(c.posts.length,0);
 }finally{finish();}});

test('DOM fixture: finance manager proposes an extension without executing; review hidden',async()=>{try{
 const c=await start('finance_manager');await c.select('admin-subscription-proposals');const {form}=await c.open();
 assert.deepEqual(field(form,'proposalAction').children.map(n=>n.value),['create']);
 const target=field(form,'targetSubscription');target.value='0';await target.fire('change');field(form,'durationDays').value='10';field(form,'reason').value='customer_support';
 await form.fire('submit');assert.equal(c.posts.length,0);field(form,'confirmProposal').checked=true;await form.fire('submit');
 const r=c.posts.at(-1);assert.equal(r.route,'admin/subscription-proposals');assert.equal(r.body.action,'create');assert.equal(r.body.kind,'extension');assert.equal(r.body.tenantId,'tenant-fixture');assert.equal(r.body.targetSubscriptionId,'10000000-0000-4000-8000-000000000002');assert.equal(r.body.durationDays,10);assert.match(r.body.requestId,/^[a-f0-9-]{36}$/);assert.equal(Object.hasOwn(r.body,'executionEnabled'),false);
 }finally{finish();}});
test('DOM fixture: owner reviews only selected real pending proposal and explicitly confirms staged approval',async()=>{try{
 const c=await start('super_admin');await c.select('admin-subscription-proposals');const {form}=await c.open();
 const action=field(form,'proposalAction');action.value='review';await action.fire('change');const proposal=field(form,'proposalChoice');proposal.value='0';await proposal.fire('change');field(form,'decision').value='approve';await field(form,'decision').fire('change');
 await form.fire('submit');assert.equal(c.posts.length,0);field(form,'confirmProposal').checked=true;await form.fire('submit');assert.deepEqual(c.posts.at(-1).body,{action:'review',proposalId:'10000000-0000-4000-8000-000000000001',decision:'approve'});
 }finally{finish();}});

test('DOM fixture: source yield only lists current metadata, accepts authorized supplied text and exact revision',async()=>{try{
 const c=await start('customer');await c.select('source-quality');const {form,dialog}=await c.open();
 const chosen=field(form,'qualityChannel');chosen.value='-100111';await chosen.fire('change');
 assert.deepEqual(field(form,'sourceSuppliedChoice').children.map(n=>n.value),['','src-approved']);
 assert.ok(walk(dialog).some(n=>n.textContent.includes('src-reference')));
 field(form,'sourceSuppliedChoice').value='src-approved';await field(form,'sourceSuppliedChoice').fire('change');
 field(form,'sourceSuppliedText').value='Authorized sample fixture';field(form,'sourceSuppliedAttribution').value='Fixture author';
 const dt=new Date(Date.now()-60000),pad=n=>String(n).padStart(2,'0');field(form,'sourceSuppliedPublished').value=dt.getFullYear()+'-'+pad(dt.getMonth()+1)+'-'+pad(dt.getDate())+'T'+pad(dt.getHours())+':'+pad(dt.getMinutes());
 await form.fire('submit');assert.equal(c.posts.length,0);field(form,'sourceSuppliedConfirm').checked=true;await form.fire('submit');
 const r=c.posts.at(-1);assert.equal(r.route,'source-supplied');assert.equal(r.body.channelId,'-100111');assert.equal(r.body.sourceId,'src-approved');assert.equal(r.body.revision,4);assert.equal(r.body.consent,true);assert.equal(r.body.text,'Authorized sample fixture');assert.equal(field(form,'sourceSuppliedText').value,'');
 }finally{finish();}});

test('DOM fixture: owner readiness shows real checks, safe shortcuts and no completion percentage',async()=>{try{
 const c=await start('super_admin');await c.select('admin-readiness');const nodes=walk(c.ids.get('panel'));
 assert.ok(nodes.some(n=>n.textContent==='زیرساخت'));assert.ok(nodes.some(n=>n.textContent==='پایگاه داده، ردیس و سرویس پردازش آماده‌اند.'));assert.ok(nodes.some(n=>n.textContent.includes('پایش کانتینر')));
 assert.ok(nodes.some(n=>n.textContent==='فعال یا تأیید نشده'));assert.equal(c.ids.get('mutation').hidden,true);assert.equal(c.posts.length,0);
 }finally{finish();}});
test('DOM fixture: media plan limits require explicit caps and media remains disabled',async()=>{try{
 const c=await start('super_admin');await c.select('admin-plans');const {form}=await c.open();field(form,'starsEnabled').checked=true;await field(form,'starsEnabled').fire('change');
 for(const [k,v] of Object.entries({planId:'basic',name:'Fixture plan',amount:'1',durationDays:'1',channelsLimit:'1',postsLimit:'1'}))field(form,k).value=v;checked(form,'text');
 const media=field(form,'includeMedia');assert.equal(media.checked,false);assert.equal(field(form,'maxFileBytes').disabled,true);
 media.checked=true;await media.fire('change');field(form,'maxFileBytes').value='1024';field(form,'maxTenantBytes').value='4096';field(form,'maxTenantAssets').value='4';
 await form.fire('submit');assert.equal(c.posts.at(-1).route,'admin/plans');assert.deepEqual(c.posts.at(-1).body.limits.media,{maxFileBytes:1024,maxTenantBytes:4096,maxTenantAssets:4});
 }finally{finish();}
 try{const c=await start('customer');await c.select('media');const nodes=walk(c.ids.get('panel'));assert.ok(nodes.some(n=>n.textContent.includes('بارگذاری رسانه غیرفعال است')));assert.equal(c.ids.get('mutation').hidden,true);assert.equal(c.posts.length,0);}finally{finish();}});

test('DOM fixture: saved member history and daily toggle use real selected scope, no new count and explicit consent',async()=>{try{
 const c=await start('customer');await c.select('analytics');
 const button=walk(c.doc.body).find(n=>n.tagName==='BUTTON'&&n.textContent==='روند اعضا و ثبت روزانه');assert.ok(button);
 await button.fire('click');await tick();const dialog=c.doc.querySelector('.action-drawer'),form=walk(dialog).find(n=>n.tagName==='FORM');
 const channel=field(form,'samplingChannel');channel.value='-100111';await channel.fire('change');
 assert.equal(c.posts.length,0);assert.ok(walk(dialog).some(n=>n.textContent==='سابقه واقعی تعداد اعضا'));
 assert.ok(walk(dialog).some(n=>n.textContent==='۸۸'));assert.ok(!walk(dialog).some(n=>n.textContent==='never-show'));
 const confirm=field(form,'samplingConfirm');await form.fire('submit');assert.equal(c.posts.length,0);
 confirm.checked=true;await confirm.fire('change');await form.fire('submit');
 assert.deepEqual(c.posts.at(-1),{route:'member-sampling',body:{channelId:'-100111',enabled:true,revision:0,confirm:true},csrf:'fixture-csrf'});
 assert.equal(confirm.checked,false);assert.ok(walk(dialog).some(n=>n.textContent.includes('ثبت روزانه فعال (')));
 await form.fire('submit');assert.equal(c.posts.length,1);
 confirm.checked=true;await confirm.fire('change');await form.fire('submit');
 assert.deepEqual(c.posts.at(-1).body,{channelId:'-100111',enabled:false,revision:1,confirm:true});
 assert.equal(c.posts.length,2);
 }finally{finish();}});
test('DOM fixture: delivery analytics shows actual outcomes, no audience engagement, and scoped read-only filter',async()=>{try{
 const c=await start('customer');await c.select('analytics');let panel=c.ids.get('panel'),nodes=walk(panel);
 assert.ok(nodes.some(n=>n.textContent.includes('نه بازدید، واکنش یا تعامل مخاطب')));
 assert.ok(nodes.some(n=>n.textContent===new Intl.NumberFormat('fa').format(100)+' میلی‌ثانیه'));assert.ok(nodes.some(n=>n.className==='delivery-bar'&&n.dataset.outcome==='uncertain'));assert.equal(c.ids.get('mutation').hidden,true);
 const filter=nodes.find(n=>n.tagName==='BUTTON'&&n.textContent==='فیلتر گزارش');assert.ok(filter);await filter.fire('click');await tick();
 const dialog=c.doc.querySelector('.action-drawer'),form=walk(dialog).find(n=>n.tagName==='FORM');field(form,'channelId').value='-100111';field(form,'deliveryTimezone').value='Asia/Tehran';await form.fire('submit');await tick();await tick();
 panel=c.ids.get('panel');assert.ok(walk(panel).some(n=>n.textContent.includes('تهران')));assert.equal(c.posts.length,0);
 }finally{finish();}});

test('DOM fixture: finance reports exact large integers, separates units, permits only selected tenant filter',async()=>{try{
 const c=await start('finance_manager');await c.select('admin-finance-report');let nodes=walk(c.ids.get('panel'));
 assert.ok(nodes.some(n=>n.textContent===new Intl.NumberFormat('fa').format(9007199254740993n)));assert.ok(nodes.some(n=>n.textContent==='میکرودلار'));assert.ok(nodes.some(n=>n.textContent==='استارز'));assert.equal(c.ids.get('mutation').hidden,true);
 const btn=nodes.find(n=>n.tagName==='BUTTON'&&n.textContent==='فیلتر تاریخ');await btn.fire('click');await tick();const dialog=c.doc.querySelector('.action-drawer'),form=walk(dialog).find(n=>n.tagName==='FORM');field(form,'financeReportScope').value='tenant-fixture';await form.fire('submit');await tick();await tick();nodes=walk(c.ids.get('panel'));
 assert.ok(nodes.some(n=>n.textContent.includes('دامنه مشتری: tenant-fixture')));assert.equal(c.posts.length,0);
 }finally{finish();}});

test('DOM fixture: customer preview displays actual proposed slot only on explicit date, no publication',async()=>{try{
 const c=await start('customer');await c.select('schedule-config');let nodes=walk(c.ids.get('panel'));assert.ok(!nodes.some(n=>n.textContent==='13:00'));
 const form=nodes.find(n=>n.tagName==='FORM'&&n.className==='planner-preview-form');const day=field(form,'plannerDay');assert.equal(day.value,'');day.value=new Date(Date.now()+86400000).toISOString().slice(0,10);await form.fire('submit');
 assert.ok(walk(c.ids.get('panel')).some(n=>n.textContent==='13:00'));assert.equal(c.posts.length,0);
 const config=await c.open();const choice=field(config.form,'plannerChoice');choice.value='0';await choice.fire('change');assert.equal(field(config.form,'quotaTimezone').readOnly,true);field(config.form,'cadence').value='3';await config.form.fire('submit');assert.equal(c.posts.length,0);field(config.form,'plannerConfirm').checked=true;await config.form.fire('submit');
 assert.deepEqual(c.posts.at(-1),{route:'schedule-config',body:{channelId:'-100111',cadence:3,jitterMinutes:0,enabled:true,expectedRevision:1,quotaTimezone:'UTC'},csrf:'fixture-csrf'});
 }finally{finish();}});
test('DOM fixture: admin schedule configuration uses selected tenant and no live jobs',async()=>{try{
 const c=await start('administrator');await c.select('admin-schedule-config');const {form}=await c.open();const choice=field(form,'plannerChoice');choice.value='0';await choice.fire('change');field(form,'cadence').value='4';field(form,'plannerConfirm').checked=true;await form.fire('submit');assert.deepEqual(c.posts.at(-1).body,{tenantId:'tenant-fixture',channelId:'-100111',cadence:4,jitterMinutes:0,enabled:true,expectedRevision:1,quotaTimezone:'UTC'});assert.equal(c.posts.at(-1).route,'admin/schedule-config');
 }finally{finish();}});

test('DOM fixture: guided setup recommends next observed missing/unavailable step with authenticated form links',async()=>{try{
 const c=await start('super_admin');await c.select('admin-readiness');const nodes=walk(c.ids.get('panel'));
 const guide=nodes.find(n=>n.className==='owner-setup-guide');assert.ok(guide);assert.ok(walk(guide).some(n=>n.textContent.includes('توکن را تنها در فرم امن')));
 assert.ok(walk(guide).some(n=>n.textContent.includes('کلید اختصاصی FreeModel')));
 const botLink=walk(guide).find(n=>n.tagName==='BUTTON'&&n.textContent.includes('ربات مشتریان'));assert.ok(botLink);
 assert.equal(c.posts.length,0);
 }finally{finish();}});

test('DOM fixture: notification preferences owner only sends changed booleans; manager only quota notices',async()=>{try{
 const c=await start('customer');await c.select('notification-preferences');let {form}=await c.open();assert.equal(field(form,'subscriptionExpiry').checked,true);field(form,'paymentEvents').checked=false;await form.fire('submit');assert.deepEqual(c.posts.at(-1),{route:'notification-preferences',body:{preferences:{paymentEvents:false}},csrf:'fixture-csrf'});
 }finally{finish();}
 try{const c=await start('channel_manager');await c.select('notification-preferences');let {form}=await c.open();assert.equal(walk(form).some(n=>n.name==='paymentEvents'||n.name==='subscriptionExpiry'),false);assert.equal(field(form,'quotaUsage').checked,true);field(form,'quotaUsage').checked=false;await form.fire('submit');assert.deepEqual(c.posts.at(-1).body,{preferences:{quotaUsage:false}});
 await c.select('notifications');const nodes=walk(c.ids.get('panel'));assert.ok(nodes.some(n=>n.textContent==='نزدیک‌شدن به سقف سهمیه'));assert.ok(!nodes.some(n=>n.textContent==='پرداخت تأیید شد'));
 }finally{finish();}});

test('DOM fixture: provider catalog does not inspect on page load; explicit confirmed read-only request and no model saves',async()=>{try{
 const c=await start('super_admin');await c.select('admin-provider-catalog');assert.equal(c.posts.length,0);const {form,dialog}=await c.open();assert.equal(c.posts.length,0);
 await form.fire('submit');assert.equal(c.posts.length,0);field(form,'catalogConfirm').checked=true;await form.fire('submit');assert.deepEqual(c.posts.at(-1),{route:'admin/provider-catalog',body:{providerId:'freemodel',expectedRevision:4,confirm:true},csrf:'fixture-csrf'});
 assert.ok(walk(dialog).some(n=>n.textContent==='fixture-model'));assert.ok(walk(dialog).some(n=>n.textContent.includes('قیمت خروجی')&&n.textContent.includes('—')));assert.ok(!walk(dialog).some(n=>n.textContent.includes('never-show')));assert.equal(c.posts.length,1);assert.equal(field(form,'catalogConfirm').checked,false);
 }finally{finish();}});

test('DOM fixture: new plan is web-only by default and stores null Stars price',async()=>{try{
 const c=await start('super_admin');await c.select('admin-plans');const {form}=await c.open();assert.equal(field(form,'starsEnabled').checked,false);assert.equal(field(form,'amount').disabled,true);
 for(const [k,v] of Object.entries({planId:'web-plan',name:'Web plan',durationDays:'30',channelsLimit:'1',postsLimit:'3'}))field(form,k).value=v;checked(form,'text');await form.fire('submit');
 assert.equal(c.posts.at(-1).route,'admin/plans');assert.equal(c.posts.at(-1).body.starsEnabled,false);assert.equal(c.posts.at(-1).body.amount,null);assert.equal(c.posts.at(-1).body.active,false);
 }finally{finish();}});

test('DOM fixture: owner calendar worker gate needs explicit confirmation and never sends publication',async()=>{try{
 const c=await start('super_admin');await c.select('admin-schedule-runtime');const nodes=walk(c.ids.get('panel')),form=nodes.find(n=>n.tagName==='FORM'&&n.className==='planner-preview-form');assert.ok(form);assert.ok(nodes.some(n=>n.textContent.includes('هیچ پیش‌نویس')));await form.fire('submit');assert.equal(c.posts.length,0);const confirm=walk(form).find(n=>n.type==='checkbox');confirm.checked=true;await form.fire('submit');assert.deepEqual(c.posts.at(-1),{route:'admin/schedule-runtime',body:{enabled:true,expectedRevision:0,confirm:true},csrf:'fixture-csrf'});assert.equal(c.posts.length,1);
 }finally{finish();}});

test('startup keeps the login card and protected dashboard hidden until secure session resolves',async()=>{try{
 const c=await start('super_admin',{holdSession:true});
 assert.equal(c.ids.get('public-login').hidden,true);
 assert.equal(c.ids.get('shell').hidden,true);
 c.resolveSession();await tick();await tick();
 assert.equal(c.ids.get('public-login').hidden,true);assert.equal(c.ids.get('shell').hidden,false);
 }finally{finish();}});
test('401 reveals login only after session check, never the protected dashboard',async()=>{try{
 const c=await start('super_admin',{holdSession:true,sessionStatus:401});
 assert.equal(c.ids.get('public-login').hidden,true);
 c.resolveSession();await tick();await tick();
 assert.equal(c.ids.get('public-login').hidden,false);assert.equal(c.ids.get('shell').hidden,true);
 }finally{finish();}});
test('owner can open the manual subscription grant directly from the dashboard',async()=>{try{
 const c=await start('super_admin');
 const button=c.ids.get('manual-shortcut');assert.ok(button);assert.equal(button.hidden,false);
 await button.fire('click');await tick();await tick();
 const dialog=c.doc.querySelector('.action-drawer');assert.ok(dialog?.open);
 assert.ok(walk(dialog).some(n=>n.name==='durationDays'));
 assert.equal(c.posts.length,0);
 }finally{finish();}});
test('customer has no manual subscription shortcut',async()=>{try{
 const c=await start('customer');assert.equal(c.ids.get('manual-shortcut')?.hidden,true);
 }finally{finish();}});

test('current-release modal appears after session and dismisses only this revision',async()=>{try{
 const releaseData={revision:'a'.repeat(64),version:'0.1.9',changes:{fa:['تغییر آخر نسخه'],en:['New'],ckb:['نوێ']}};
 const c=await start('super_admin',{releaseData,holdSession:true});
 assert.equal(c.ids.get('release-details').open,false);
 c.resolveSession();await tick();await tick();for(const f of c.intervals)f();await tick();
 assert.equal(c.ids.get('release-details').open,true);
 assert.equal(c.ids.get('release-version').textContent,'v0.1.9');
 assert.deepEqual(c.ids.get('release-changes').children.map(n=>n.textContent),['تغییر آخر نسخه']);
 await c.ids.get('release-dismiss').fire('click');
 assert.equal(c.ids.get('release-details').open,false);
 assert.equal(c.settings.get('sendpost_release_dismissed'),releaseData.revision);
 for(const f of c.intervals)f();assert.equal(c.ids.get('release-details').open,false);
 }finally{finish();}});
test('dismissed release is not displayed on subsequent dashboard load',async()=>{try{
 const revision='b'.repeat(64);
 const c=await start('super_admin',{releaseData:{revision,version:'0.1.9',changes:{fa:['تغییر آخر نسخه']}},dismissedRelease:revision});
 for(const f of c.intervals)f();await tick();assert.equal(c.ids.get('release-details').open,false);
 }finally{finish();}});

test('Persian dashboard renders role names and operational values without raw enum labels',async()=>{try{
 const c=await start('super_admin');assert.equal(c.ids.get('role').textContent,'مدیر ارشد');
 await c.select('admin-providers');const nodes=walk(c.ids.get('panel'));
 assert.ok(nodes.some(n=>n.textContent==='نویسنده، ویراستار'));
 assert.ok(nodes.some(n=>n.textContent.includes('هزینه ورودی هر میلیون توکن')));
 assert.ok(nodes.some(n=>n.textContent==='m-real'));
 assert.ok(!nodes.some(n=>n.textContent==='writer,editor'));
 await c.select('admin-users');assert.ok(walk(c.ids.get('panel')).some(n=>n.textContent==='مشتری'));
 }finally{finish();}});

test('DOM fixture: selecting a fresh official model prefills exact prices without saving or enabling it',async()=>{try{
 const c=await start('super_admin');await c.select('admin-providers');const {form}=await c.open();
 const chosen=field(form,'officialModelChoice');assert.ok(chosen.children.some(x=>x.value==='fresh-model'));assert.ok(!chosen.children.some(x=>['missing-price','image-only'].includes(x.value)));
 chosen.value='fresh-model';await chosen.fire('change');
 assert.equal(field(form,'id').value,'fresh-model');assert.equal(Number(field(form,'inputMicrousdPerMillionTokens').value),45000);assert.equal(Number(field(form,'outputMicrousdPerMillionTokens').value),90000);assert.equal(field(form,'enabled').checked,false);assert.equal(c.posts.length,0);
 checked(form,'writer');await form.fire('submit');assert.equal(c.posts.at(-1).route,'admin/providers');assert.equal(c.posts.at(-1).body.id,'fresh-model');assert.equal(c.posts.at(-1).body.enabled,false);assert.equal(c.posts.at(-1).body.inputMicrousdPerMillionTokens,45000);assert.equal(Object.hasOwn(c.posts.at(-1).body,'officialModelChoice'),false);
 }finally{finish();}});

test('DOM fixture: customer edits or discards only an unqueued manual text draft, with the original content bound',async()=>{try{
 const c=await start('customer');await c.select('drafts');let {form}=await c.open();
 const operation=field(form,'draftOperation');operation.value='edit';await operation.fire('change');
 const chosen=field(form,'draftChoice');assert.equal(chosen.children.length,2);chosen.value='0';await chosen.fire('change');
 assert.equal(field(form,'body').value,'Original draft');field(form,'body').value='Edited draft';await form.fire('submit');
 assert.deepEqual(c.posts.at(-1),{route:'draft-manage',body:{action:'edit',channelId:'-100111',postId:'d1',expectedBody:'Original draft',body:'Edited draft'},csrf:'fixture-csrf'});
 ({form}=await c.open());field(form,'draftOperation').value='discard';await field(form,'draftOperation').fire('change');field(form,'draftChoice').value='0';await field(form,'draftChoice').fire('change');await form.fire('submit');assert.equal(c.posts.length,1);
 field(form,'draftConfirm').checked=true;await form.fire('submit');assert.deepEqual(c.posts.at(-1).body,{action:'discard',channelId:'-100111',postId:'d1',expectedBody:'Original draft',confirm:true});
 }finally{finish();}});
test('DOM fixture: calendar allows cancellation independently of publication admission and excludes sending jobs',async()=>{try{
 const c=await start('customer');await c.select('schedule');
 const button=walk(c.ids.get('panel')).find(n=>n.tagName==='BUTTON'&&n.textContent==='لغو پست در صف');assert.ok(button);
 await button.fire('click');await tick();
 const dialog=c.doc.querySelector('.action-drawer'),form=walk(dialog).find(n=>n.tagName==='FORM');
 const choose=field(form,'cancelJobChoice'),confirm=field(form,'cancelJobConfirm');
 assert.deepEqual(choose.children.map(n=>n.value),['','0']);choose.value='0';await choose.fire('change');
 assert.ok(walk(dialog).some(n=>n.textContent.includes('Scheduled text')));await form.fire('submit');assert.equal(c.posts.length,0);
 confirm.checked=true;await confirm.fire('change');await form.fire('submit');await tick();
 assert.deepEqual(c.posts.at(-1),{route:'schedule-cancel',body:{jobId:'a'.repeat(64),postId:'p1',channelId:'-100111',confirm:true},csrf:'fixture-csrf'});
 assert.ok(c.ids.get('mutation-result').textContent.includes('لغو شد'));
 }finally{finish();}});

test('DOM fixture: a hypothetical mixed sale updates only local owner calculator, never checkout',async()=>{try{
 const c=await start('super_admin');await c.select('admin-economics');const panel=c.ids.get('panel'),count=field(panel,'mix-count-0'),floor=field(panel,'mix-reserve-floor');
 const format=x=>new Intl.NumberFormat('fa-IR').format(BigInt(x));
 assert.equal(walk(panel).filter(n=>n.name?.startsWith('mix-count-')).length,1);
 assert.ok(walk(panel).some(n=>n.textContent.includes('کارمزد حساب شما تأیید نشده است')));
 assert.equal(floor.value,'9000');count.value='50';await count.fire('input');
 assert.ok(walk(panel).some(n=>n.textContent===format(710000n)));
 floor.value='0';await floor.fire('input');assert.ok(walk(panel).some(n=>n.textContent===format(922000n)));
 count.value='-1';await count.fire('input');
 assert.ok(walk(panel).some(n=>n.textContent.includes('۰ تا ۱۰٬۰۰۰ مشتری')));
 assert.equal(c.posts.length,0);
 }finally{finish();}});
