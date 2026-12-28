import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createBillingRepository} from '../billing/postgres.js';
import {createBillingService} from '../billing/service.js';
import {createAdminEnrollment,createEnrollmentRepository} from '../admin/enrollment.js';
import {generateTotp,createAdminAuth} from '../admin/auth.js';
import {createAdminRepository} from '../admin/postgres.js';
import {createBotConfiguration,createBotConfigurationRepository} from '../bot/configuration.js';
import {createQueueRepository} from '../queue/postgres.js';
import {createSourceService} from '../sources/service.js';
import {createSourceRepository} from '../sources/postgres.js';
import {createCommercialCredentialAdmin} from '../ai/commercial-credentials.js';
import {createPromotionService,createPromotionRepository} from '../billing/promotions.js';
import {createBotLifecycle,createBotLifecycleRepository} from '../bot/lifecycle.js';
import {createSupportService} from '../support/service.js';
import {createSupportRepository} from '../support/postgres.js';
import {createCommercialDraftSubsystem} from '../ai/draft-worker.js';
import {createAdminControlService,createAdminControlRepository} from '../admin/controls.js';
import {createSubscriptionAdminService,createSubscriptionAdminRepository} from '../billing/subscription-admin.js';
import {createSourceRefreshSubsystem} from '../sources/refresh.js';
import {createLaunchReadiness,createReadinessSnapshot} from '../admin/readiness.js';
import {createAnalyticsService,createAnalyticsRepository,createMemberAnalyticsRepository} from '../analytics/index.js';
import {createFinanceReportingService,createFinanceReportingRepository} from '../billing/finance-reporting.js';
import {createScheduleSubsystem} from '../scheduling/service.js';
import {localDate} from '../scheduling/planner.js';
import {createAdminApi} from '../core/admin-api.js';
import {createNotificationService,createNotificationRepository} from '../notifications/service.js';
import {createPrivateWeb} from '../core/private-web.js';
import {createStore} from '../core/store.js';
import {tenantTransaction} from '../core/store.js';
const url=process.env.SAAS_TEST_DATABASE_URL;
test('real PostgreSQL schema, RLS and idempotent concurrent payment', {skip:!url}, async()=>{
 const {Pool}=await import('pg');
 const pool=new Pool({connectionString:url,max:5});
 const schema='saas_test_'+randomUUID().replaceAll('-',''),role=schema+'_app';
 const admin=await pool.connect();let scoped,restricted;
 try{
  await admin.query('CREATE SCHEMA '+schema);await admin.query('CREATE ROLE '+role+' NOSUPERUSER NOBYPASSRLS');
  await admin.query('SET search_path TO '+schema);
  for(const path of ['../migrations/0001-core.sql','../migrations/0002-member-observations.sql','../billing/001_billing.sql','../admin/migrations/0001-admin.sql','../admin/migrations/0002-enrollment.sql','../admin/migrations/0003-private-web.sql','../admin/migrations/0004-operations.sql','../bot/migrations/0001-bot-config.sql','../bot/migrations/0002-bot-lifecycle.sql','../queue/migrations/0001-queue.sql','../ai/migrations/0001-ai.sql','../billing/refund-migrations/0001-refunds.sql','../prompts/migrations/0001-prompts.sql','../sources/migrations/0001-sources.sql','../ai/draft-migrations/0001-drafts.sql','../profiles/migrations/0001-profiles.sql','../billing/promo-migrations/0001-promotions.sql','../billing/promo-migrations/0002-discounted-orders.sql','../ai/credential-migrations/0001-commercial-provider.sql','../ai/credential-migrations/0002-runtime-admission.sql','../support/migrations/0001-support.sql','../media/migrations/0001-media.sql','../media/migrations/0002-media-validation.sql','../sources/refresh-migrations/0001-refresh.sql','../billing/lifecycle-migrations/0001-subscription-proposals.sql','../billing/lifecycle-migrations/0002-manual-subscriptions.sql','../scheduling/migrations/0001-scheduling.sql','../scheduling/migrations/0002-planning-runtime.sql','../queue/media-migrations/0001-media-publication.sql','../notifications/migrations/0001-notification-lifecycle.sql','../media/admission-migrations/0001-admission.sql','../billing/receipt-migrations/0001-receipt-inbox.sql','../billing/receipt-migrations/0002-invoice-intents.sql','../billing/bluepal-migrations/0001-bluepal.sql','../billing/bluepal-migrations/0002-web-plan-amounts.sql'])await admin.query(await readFile(new URL(path,import.meta.url),'utf8'));
  await admin.query("INSERT INTO saas_tenants(id,name) VALUES ('a','A'),('b','B')");
  await admin.query('GRANT USAGE ON SCHEMA '+schema+' TO '+role);
  await admin.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA '+schema+' TO '+role);
  await admin.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA '+schema+' TO '+role);
  await admin.query('SET ROLE '+role);
  for(const [t,id] of [['a','-1001'],['b','-1002']]){
   await admin.query('BEGIN');await admin.query("SELECT set_config('app.tenant_id',$1,true)",[t]);await admin.query('INSERT INTO saas_channels(tenant_id,id,title) VALUES($1,$2,$1)',[t,id]);await admin.query('COMMIT')
  }
  await admin.query('BEGIN');await admin.query("SELECT set_config('app.tenant_id','a',true)");
  assert.deepEqual((await admin.query('SELECT tenant_id FROM saas_channels')).rows,[{tenant_id:'a'}]);await admin.query('COMMIT');
  assert.equal((await admin.query('SELECT * FROM saas_channels')).rowCount,0);
  await admin.query('RESET ROLE');
  scoped=new Pool({connectionString:url,options:'-c search_path='+schema,max:4});
  const repo=createBillingRepository(scoped),billing=createBillingService(repo,{enabled:true});
  await repo.transaction(tx=>tx.publishPlanVersion({planId:'basic',name:'Test fixture',amount:10,durationDays:30,limits:{channels:1,posts:3,postTypes:['text']},active:true}));
  await scoped.query("INSERT INTO saas_users(id,display_name) VALUES('42','test customer')");
  await scoped.query("INSERT INTO saas_members(tenant_id,user_id,role) VALUES('a','42','customer')");
  await assert.rejects(billing.createOrder({tenantId:'b',payerId:'42',planId:'basic'}),{code:'ACCESS_DENIED'});
  const order=await billing.createOrder({tenantId:'a',payerId:'42',planId:'basic'});
  const invoice=order.invoice;
  assert.equal((await billing.preCheckout({id:'checkout',from:{id:42},invoice_payload:invoice.payload,currency:'XTR',total_amount:10})).ok,true);
  const event={from:{id:42},successful_payment:{invoice_payload:invoice.payload,currency:'XTR',total_amount:10,telegram_payment_charge_id:'test-charge-'+schema}};
  const results=await Promise.all([billing.successfulPayment(event),billing.successfulPayment(event)]);
  assert.equal(results.filter(x=>x.duplicate).length,1);assert.equal((await billing.entitlement('a')).limits.posts,3);assert.equal(await billing.entitlement('b'),null);
  // Exercise enrollment and replay protection as the non-superuser runtime role.
  restricted=new Pool({connectionString:url,options:'-c search_path='+schema+' -c role='+role,max:4});
  const roleRow=(await restricted.query('SELECT current_user AS role')).rows[0];assert.equal(roleRow.role,role);
  const key=Buffer.alloc(32,7),raw=Buffer.from('12345678901234567890'),seed='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  let now=Date.parse('2026-01-01T00:00:00Z');const enrollment=createAdminEnrollment(createEnrollmentRepository(restricted),{masterKey:key,clock:()=>new Date(now)});
  const invite=await enrollment.issueToken();
  const attempt={token:invite.token,username:'testowner',password:'unique test fixture password',seed,otp:generateTotp(raw,now),clientKey:'fixture'};
  const setup=await Promise.all([enrollment.enroll(attempt),enrollment.enroll({...attempt,username:'testother'})]);assert.equal(setup.filter(Boolean).length,1);
  assert.equal(await enrollment.issueToken(),null);
  const auth=createAdminAuth(createAdminRepository(restricted),{masterKey:key,clock:()=>new Date(now)});
  const username=setup[0]?'testowner':'testother';
  assert.equal(await auth.login({username,password:attempt.password,otp:attempt.otp,clientKey:'fixture'}),null);
  now+=31000;const login=await auth.login({username,password:attempt.password,otp:generateTotp(raw,now),clientKey:'fixture'});assert.ok(login?.principal);const configuration=createBotConfiguration(createBotConfigurationRepository(restricted),{masterKey:key,legacyBotId:'9088653821',fetcher:async()=>Response.json({ok:true,result:{is_bot:true,id:123456789,username:'SyntheticFixtureBot'}})});
  const fixtureToken='123456789:'+('a'.repeat(35));
  const provision=await configuration.configure({token:fixtureToken,principalId:login.principal.id});assert.equal(provision.username,'SyntheticFixtureBot');assert.ok(!JSON.stringify(provision).includes(fixtureToken));
  const persisted=await configuration.resolve();assert.equal(persisted.token,fixtureToken);assert.ok(!JSON.stringify(await configuration.status({principalId:login.principal.id})).includes(fixtureToken));
  await auth.logout(login.token);assert.equal(await auth.authenticate(login.token),null);
  // Exercise concurrent claims with actual PostgreSQL row/advisory locks and RLS.
  await tenantTransaction(restricted,'a',async c=>{
   await c.query("UPDATE saas_channels SET verified=true,paused=false,publication_mode='approval',quiet_start='00:00',quiet_end='00:00' WHERE tenant_id='a'");
   for(let i=0;i<4;i++)await c.query("INSERT INTO saas_posts(tenant_id,channel_id,id,body,fingerprint) VALUES('a','-1001',$1,$2,$3)",['p'+i,'test text '+i,'fp'+i]);
  });
  const queue=createQueueRepository(restricted);
  const ts=Date.now(),jobs=[];
  for(let i=0;i<4;i++){const j=await queue.enqueue({tenantId:'a',channelId:'-1001',postId:'p'+i,actorId:'42',mode:'manual',scheduledAt:new Date(ts-1000).toISOString(),expiresAt:new Date(ts+600000).toISOString()});assert.equal(j.ok,true);jobs.push(j.jobId)}
  assert.equal(await queue.claim('a',jobs[0]),null);
  await restricted.query("UPDATE saas_feature_flags SET enabled=true WHERE name='customer_publish'");
  const candidates=await Promise.all([...jobs.map(id=>queue.claim('a',id)),queue.claim('a',jobs[0])]);const claims=candidates.filter(Boolean);
  assert.equal(claims.length,3);assert.equal(new Set(claims.map(x=>x.id)).size,3);
  assert.equal(await queue.authorizeSend('a',claims[0].id,claims[0].leaseToken),true);
  assert.equal(await queue.authorizeSend('a',claims[0].id,claims[0].leaseToken),false);
  assert.equal(await queue.finish('a',claims[0].id,{state:'sent',messageId:123,leaseToken:claims[0].leaseToken}),true);
  assert.equal(await queue.finish('a',claims[1].id,{state:'uncertain',leaseToken:claims[1].leaseToken}),true);
  assert.equal(await queue.finish('a',claims[2].id,{state:'failed',errorCode:'channel_permission',leaseToken:claims[2].leaseToken}),true);
  const usage=await tenantTransaction(restricted,'a',c=>c.query("SELECT published,pending,uncertain FROM saas_usage WHERE tenant_id='a'"));
  assert.deepEqual(usage.rows,[{published:1,pending:0,uncertain:1}]);
  assert.equal((await restricted.query('SELECT * FROM saas_queue_attempts')).rowCount,0);
  await restricted.query("UPDATE saas_feature_flags SET enabled=false WHERE name='customer_publish'");
  // Source consent/review/revocation runs under the actual RLS role. No network.
  await tenantTransaction(restricted,'a',async c=>{
   await c.query("INSERT INTO saas_channels(tenant_id,id,title,verified) VALUES('a','-100123','source channel',true)");
   await c.query("INSERT INTO saas_sources(tenant_id,channel_id,id,kind,uri,permission,enabled) VALUES('a','-100123','source-fixture','rss','https://example.com/rss','pending',false)");
  });
  const sourcing=createSourceService(createSourceRepository(restricted),{clock:()=>ts,transport:{get:async()=>{throw Error('network_must_not_run')}}});
  const scope={tenantId:'a',channelId:'-100123',sourceId:'source-fixture',actorId:'42'};
  assert.equal(await sourcing.approve({...scope,tenantId:'b',consent:true,rights:'license_verified',evidence:'fixture licence',expiresAt:new Date(ts+86400000).toISOString(),maxAgeHours:24}),null);
  const grant=await sourcing.approve({...scope,consent:true,rights:'license_verified',evidence:'fixture licence',expiresAt:new Date(ts+86400000).toISOString(),maxAgeHours:24});
  assert.equal(grant.reviewState,'pending');assert.equal(grant.enabled,false);
  const review=await sourcing.reviewDecision({tenantId:'a',sourceId:'source-fixture',principalId:login.principal.id,decision:'approve',permissionNote:'verified fixture'});assert.equal(review.enabled,true);
  assert.equal((await sourcing.listReviewRows({tenantId:'a',principalId:login.principal.id}))[0].reviewState,'approved');
  assert.equal(await sourcing.revoke(scope),true);
  assert.equal((await restricted.query('SELECT * FROM saas_source_permissions')).rowCount,0);
  // Admin-model metadata requires active authenticated principal and creates audit atomically.
  now+=31000;const logged=await auth.login({username,password:attempt.password,otp:generateTotp(raw,now),clientKey:'fixture'});assert.ok(logged.principal);
  const lifecycle=createBotLifecycle(createBotLifecycleRepository(restricted),{configuration,masterKey:key,legacyBotId:'9088653821',publicOrigin:'https://obs.bluepanel.sbs',webhookSecret:'',fetcher:async()=>{throw Error('network prohibited')}});
  const support=createSupportService(createSupportRepository(restricted));
  const readiness=createLaunchReadiness({snapshot:createReadinessSnapshot(restricted),monitoring:{sample:async()=>({services:{database:{state:'ready'},redis:{state:'ready'},worker:{state:'ready'}}})},botLifecycle:lifecycle});
  const finance=createFinanceReportingService(createFinanceReportingRepository(restricted)),schedule=createScheduleSubsystem(restricted,{planningEnabled:false});
  const api=createAdminApi(createStore(restricted),createBillingRepository(restricted),null,null,null,createCommercialCredentialAdmin(restricted,{masterKey:key}),createPromotionService(createPromotionRepository(restricted)),lifecycle,support,createAdminControlService(createAdminControlRepository(restricted)),{sample:async()=>({scope:'api_container',services:{database:{state:'ready'}}})},createSubscriptionAdminService(createSubscriptionAdminRepository(restricted),{lifecycleExecutionEnabled:false}),readiness,finance,schedule);
  const m={id:'fixture-model',providerId:'freemodel',roles:['writer','editor'],priority:3,inputMicrousdPerMillionTokens:100,outputMicrousdPerMillionTokens:120,timeoutMs:1000,enabled:false};
  assert.equal((await api({principal:logged.principal,section:'providers',method:'POST',body:m})).status,200);
  assert.equal((await api({principal:logged.principal,section:'providers',method:'GET'})).body.items[0].roles,'writer,editor');
  const metrics=(await api({principal:logged.principal,section:'dashboard',method:'GET'})).body.metrics;
  assert.equal(metrics.find(x=>x.key==='channels').value,3);assert.equal(metrics.find(x=>x.key==='published').value,1);
  assert.equal(metrics.find(x=>x.key==='ai_charged_microusd').value,0);assert.equal(metrics.find(x=>x.key==='receipt_review').value,'0');assert.equal(metrics.find(x=>x.key==='receipt_pending').value,'0');
  assert.equal((await api({principal:logged.principal,section:'provider-credential',method:'GET'})).body.items[0].revision,0);
  const cred=await api({principal:logged.principal,section:'provider-credential',method:'POST',body:{action:'configure',providerId:'freemodel',secret:'fixture-only-123',expectedRevision:0,confirmDedicated:true}});
  assert.equal(cred.status,200);assert.ok(!JSON.stringify(cred).includes('fixture-only-123'));
  assert.equal((await api({principal:logged.principal,section:'provider-credential',method:'POST',body:{action:'revoke',providerId:'freemodel',expectedRevision:1}})).status,200);
  assert.equal((await api({principal:logged.principal,section:'promotions',method:'GET'})).status,200);
  const health=(await api({principal:logged.principal,section:'bot-health',method:'GET'})).body.items[0];
  assert.equal(health.state,'secret_missing');assert.equal(health.admissionEnabled,false);
  assert.equal((await api({principal:logged.principal,section:'bot-health',method:'POST',body:{action:'verify',confirm:true}})).status,409);
  const drafted=createCommercialDraftSubsystem(restricted,{enabled:false});
  assert.equal((await drafted.customer.prepare({id:'42',tenantId:'a',role:'customer'},{channelId:'-1001',requestId:'fixture'})).code,'ai_disabled');
  const supportScope={tenantId:'a',actorId:'42'};
  const ticket=await support.open({...supportScope,subject:'Synthetic help',text:'Question'});assert.equal(ticket.ok,true);
  await restricted.query("INSERT INTO saas_users(id,display_name) VALUES('43','Second fixture')");
  await restricted.query("INSERT INTO saas_members(tenant_id,user_id,role) VALUES('b','43','customer')");
  assert.equal((await support.messages({tenantId:'b',actorId:'43',ticketId:ticket.ticketId})).ok,false);
  const reply=await api({principal:logged.principal,section:'support',method:'POST',body:{action:'reply',tenantId:'a',ticketId:ticket.ticketId,text:'Resolved',close:true}});assert.equal(reply.status,200);assert.equal(reply.body.state,'closed');
  const notifications=(await support.notifications(supportScope)).items;assert.equal(notifications.length,1);assert.equal(notifications[0].kind,'support_closed');
  assert.equal((await support.notifications({tenantId:'b',actorId:'43'})).items.length,0);
  assert.equal((await support.acknowledge({...supportScope,notificationId:notifications[0].id})).ok,true);
  assert.equal((await restricted.query('SELECT * FROM saas_support_messages')).rowCount,0);
  const adminUser=await api({principal:logged.principal,section:'users',method:'POST',body:{action:'set_disabled',tenantId:'a',userId:'42',disabled:true,confirm:true}});assert.equal(adminUser.status,200);
  assert.equal((await api({principal:logged.principal,section:'users',method:'POST',body:{action:'set_disabled',tenantId:'b',userId:'42',disabled:false,confirm:true}})).status,409);
  assert.equal((await api({principal:logged.principal,section:'users',method:'POST',body:{action:'set_disabled',tenantId:'a',userId:'42',disabled:false,confirm:true}})).status,200);
  const ch=await api({principal:logged.principal,section:'channels',method:'POST',body:{action:'set_channel',tenantId:'a',channelId:'-100123',paused:true,timezone:'Asia/Tehran',quietStart:'00:00',quietEnd:'09:00',publicationMode:'draft',confirm:true}});assert.equal(ch.status,200);
  assert.equal((await api({principal:logged.principal,section:'monitoring',method:'GET'})).body.scope,'api_container');
  const subscriptions=(await api({principal:logged.principal,section:'subscriptions',method:'GET'})).body.items;assert.equal(subscriptions.length,1);assert.equal(subscriptions[0].paidAmount,10);
  const proposal=await api({principal:logged.principal,section:'subscription-proposals',method:'POST',body:{action:'create',requestId:randomUUID(),kind:'extension',tenantId:'a',targetSubscriptionId:subscriptions[0].subscriptionId,durationDays:7,reason:'customer_support'}});assert.equal(proposal.status,200);assert.equal(proposal.body.executionEnabled,false);
  const proposed=(await api({principal:logged.principal,section:'subscription-proposals',method:'GET'})).body.items;assert.equal(proposed.length,1);
  const refresh=createSourceRefreshSubsystem(restricted,{networkEnabled:false});assert.equal((await refresh.worker.tick()).attempted,0);
  const check=(await api({principal:logged.principal,section:'readiness',method:'GET'})).body;assert.equal(check.productionReady,false);assert.equal(check.items.find(x=>x.key==='customer_bot').state,'staged');
  const f=(await api({principal:logged.principal,section:'finance-report',method:'GET',query:new URLSearchParams('tenantId=a')})).body;assert.equal(f.receipts.confirmedReceivedXtr,'10');
  const csv=await api({principal:logged.principal,section:'finance-report-csv',method:'GET',query:new URLSearchParams('tenantId=a')});assert.equal(csv.status,200);assert.equal(csv.attachment.contentType,'text/csv; charset=utf-8');
  const cfg=(await api({principal:logged.principal,section:'schedule-config',method:'GET',query:new URLSearchParams('tenantId=a')})).body.items;assert.ok(cfg.some(x=>x.channelId==='-1001'&&x.configured===false&&x.revision===0));
  const configured=await api({principal:logged.principal,section:'schedule-config',method:'POST',body:{tenantId:'a',channelId:'-1001',cadence:2,jitterMinutes:0,enabled:true,expectedRevision:0,quotaTimezone:'Asia/Tehran'}});assert.equal(configured.status,200);
  // A UTC date may already be today in the quota zone after its midnight.
  const tomorrow=localDate(Date.now()+86400000,configured.body.quotaTimezone);const preview=await api({principal:logged.principal,section:'schedule-preview',method:'GET',query:new URLSearchParams({tenantId:'a',day:tomorrow})});assert.equal(preview.status,200);assert.equal(preview.body.planningEnabled,false);assert.equal(preview.body.slots.length,2);
  assert.equal((await schedule.planner.planDay('a',{day:tomorrow})).code,'planning_disabled');
  const analytics=createAnalyticsService(createAnalyticsRepository(restricted));const delivery=await analytics.report({tenantId:'a',id:'42',role:'customer'},{timezone:'UTC'});assert.equal(delivery.ok,true);assert.equal(delivery.totals.sent,1);assert.equal(delivery.engagementAvailable,false);
  // Independent connections under restricted real PostgreSQL roles must keep
  // only the newest sample on the same UTC day, and never leak a foreign channel.
  const members=createMemberAnalyticsRepository(restricted),memberScope={tenantId:'a',actorId:'42',channelId:'-1001'};
  await members.record(memberScope,{count:3,observedAt:'2026-12-24T08:00:00.000Z'});
  await Promise.all([members.record(memberScope,{count:4,observedAt:'2026-12-28T08:00:00.000Z'}),members.record(memberScope,{count:8,observedAt:'2026-12-28T09:00:00.000Z'})]);
  const history=await members.record(memberScope,{count:5,observedAt:'2026-12-28T08:30:00.000Z'});
  assert.deepEqual(history,[{day:'2026-12-24',count:3,observedAt:'2026-12-24T08:00:00.000Z'},{day:'2026-12-28',count:8,observedAt:'2026-12-28T09:00:00.000Z'}]);
  assert.equal(await members.record({...memberScope,channelId:'-1002'},{count:999,observedAt:'2026-12-28T10:00:00.000Z'}),null);
  assert.equal((await restricted.query('SELECT count(*)::int AS n FROM saas_channel_member_observations')).rows[0].n,0);








  {
   const version=(await restricted.query("SELECT current_version_id FROM billing_plans WHERE id='basic'")).rows[0].current_version_id;
   const bill=createBillingService(createBillingRepository(restricted),{enabled:true});
   const intent={tenantId:'a',payerId:'42',planVersionId:version,channelId:'-1001',requestId:'741'};
   const retry=await Promise.all([bill.createTelegramInvoice(intent),bill.createTelegramInvoice(intent)]);
   assert.deepEqual(retry[0],retry[1]);
   assert.equal((await restricted.query('SELECT count(*)::int AS n FROM billing_invoice_intents')).rows[0].n,1);
   await assert.rejects(bill.createTelegramInvoice({...intent,channelId:'-1002'}),{code:'REQUEST_CONFLICT'});
  }
  { const web=createPrivateWeb(restricted,Buffer.alloc(32,5));
  const invite=await web.admin(logged.principal,'POST',{action:'issue',label:'Postgres',days:1,confirm:true});
  assert.equal(invite.status,200);
  const claim={token:invite.body.token,password:randomUUID(),locale:'ckb'};
  const attempts=await Promise.all(['one_user','two_user'].map(username=>web.authenticate({...claim,username},true)));
  assert.equal(attempts.filter(Boolean).length,1);
  const secret=attempts.find(Boolean),webSession=await web.session(secret);
  const inbox=createNotificationService(createNotificationRepository(restricted));
  const scope={tenantId:webSession.tenantId,actorId:webSession.userId};
  assert.equal((await inbox.list(scope)).unreadCount,'0');
  await assert.rejects(inbox.list({...scope,tenantId:'a'}),{code:'ACCESS_DENIED'});
  await inbox.updatePreferences({...scope,preferences:{paymentEvents:false}});
  assert.equal((await inbox.preferences(scope)).paymentEvents,false);
  const question=await support.open({...scope,subject:'Private web ticket',text:'Question'});
  assert.equal(question.ok,true);
  const answer=await api({principal:logged.principal,section:'support',method:'POST',
    body:{action:'reply',tenantId:scope.tenantId,ticketId:question.ticketId,text:'Response',close:false}});
  assert.equal(answer.status,200);
  const updated=await inbox.list(scope);
  assert.equal(updated.unreadCount,'1');
  assert.equal(updated.items[0].kind,'support_reply');
  await inbox.acknowledge({...scope,notificationId:updated.items[0].id});
  assert.equal((await inbox.list(scope)).unreadCount,'0');
  const fields={topic:'topic',language:'ckb',style:'spoken',signature:'',restrictions:'',references:'',sample:'',draft:'private'};
  const writes=await Promise.all([0,1].map(()=>web.brief(secret,'POST',{revision:0,fields})));
  assert.deepEqual(writes.map(r=>r.status).sort(),[200,409]);
  assert.equal((await restricted.query('SELECT * FROM saas_channel_briefs')).rowCount,0);
  assert.equal((await tenantTransaction(restricted,'a',c=>c.query('SELECT * FROM saas_channel_briefs'))).rowCount,0);
  assert.equal((await tenantTransaction(restricted,webSession.tenantId,c=>c.query('SELECT * FROM saas_channel_briefs'))).rowCount,1);
  assert.equal((await web.admin(logged.principal,'POST',{action:'revoke',id:invite.body.id,confirm:true})).status,200);
  assert.equal(await web.session(secret),null); }
 }finally{if(restricted)await restricted.end();if(scoped)await scoped.end();await admin.query('ROLLBACK').catch(()=>{});await admin.query('RESET ROLE');await admin.query('RESET search_path');await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await admin.query('DROP ROLE IF EXISTS '+role);admin.release();await pool.end()}
})
