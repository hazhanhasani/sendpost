import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createDraftRunner,createCommercialDraftSubsystem} from '../ai/draft-worker.js';
import {draftProfilePolicy} from '../ai/drafts.js';
import {canonicalBudget,validateNarrative,renderCanonicalDraft} from '../ai/content-profile.js';
import {createAdminAuth} from '../admin/auth.js';
import {createAIRuntimeAdmission} from '../ai/runtime-admission.js';
import {createCommercialCredentialAdmin} from '../ai/commercial-credentials.js';
import {createPgGatewayStores} from '../ai/postgres.js';

const caps={dailyTokens:100000,monthlyTokens:200000,dailyMicrousd:100000,monthlyMicrousd:200000,concurrency:1};
const ai={allowedModelIds:['writer','editor'],tenant:caps,channel:caps,model:caps,maxOutputTokens:150,maxAttempts:2,maxChars:400,requiresSources:false};
const limits={channels:2,posts:3,postTypes:['text'],ai};
const canonical={language:'en',topic:'culture',style:'friendly',tone:'warm',minChars:20,maxChars:180,emojiPolicy:'minimal',emojis:['🌿'],hashtags:['Culture'],signature:'With care 🌿',types:['text'],restrictions:[]};
test('canonical profile enforces narrative bounds and deterministic approved branding without model-generated tags',()=>{
 const cfg=draftProfilePolicy({tenantId:'tenant-a',channelId:'-1001',profile:canonical,limits,requireCanonical:true,profileRevision:1});
 assert.ok(cfg?.profile?.canonicalProfile);
 const profile=canonicalBudget(cfg.profile,['— Source']);
 assert.ok(profile.maxChars<canonical.maxChars);assert.equal(profile.minChars,20);
 assert.equal(validateNarrative(profile,'A community grows through shared stories. 🌿'),true);
 for(const body of ['short','A community grows through stories. 🔥','A community grows through #Culture','A community grows through 🌿 and 🌿','A community grows through stories.\nWith care 🌿'])assert.equal(validateNarrative(profile,body),false);
 assert.equal(renderCanonicalDraft(profile,'A community grows through shared stories. 🌿',['— Source']),'A community grows through shared stories. 🌿\n\n— Source\n\n#Culture\n\nWith care 🌿');
 assert.equal(draftProfilePolicy({tenantId:'tenant-a',channelId:'-1001',profile:{language:'en',topic:'culture',style:'friendly',types:['text']},limits,requireCanonical:true}),null);
 assert.equal(canonicalBudget(cfg.profile,['— '+('x'.repeat(180))]),null);
});
test('draft runner pages tenants fairly and only reconciles while disabled',async()=>{
 const order=[],reap=[],reconcile=[];
 const service={markStale:async t=>{reap.push(t);return 1},reconcileReservations:async t=>{reconcile.push(t);return 2},duePage:async(t)=>[{id:'j-'+t,createdAt:'2026-12-26T14:00:00.000Z'}],run:async(t,id)=>{order.push(t+':'+id);return {ok:true,state:'completed'}}};
 const tenantPage=async(after,limit)=>['a','b','c'].filter(t=>after===null||t>after).slice(0,limit);
 const disabled=createDraftRunner({service,tenantPage,tenantBatch:2,jobBatch:1,maxJobsPerTick:1});
 const d=await disabled.tick();assert.equal(d.attempted,0);assert.equal(d.reaped,2);assert.equal(d.reconciled,4);assert.deepEqual(order,[]);
 const runner=createDraftRunner({service,tenantPage,enabled:true,tenantBatch:2,jobBatch:1,maxJobsPerTick:1});
 assert.equal((await runner.tick()).completed,1);assert.equal((await runner.tick()).completed,1);assert.equal((await runner.tick()).completed,1);assert.deepEqual(order,['a:j-a','b:j-b','c:j-c']);
});
const catalogFetcher=async()=>Response.json({object:'list',data:['writer','editor'].map(id=>({id,type:'chat',context_window:200000,pricing:{input_per_1k:0.000001,output_per_1k:0.000001}}))});
const admit=(gate,principal,expectedRevision=0,expectedCredentialRevision=1)=>gate.mutate(principal,{action:'activate',expectedRevision,expectedCredentialRevision,permissionReference:'Synthetic written provider consent fixture',permissionExpiresOn:'2027-01-31',dailyMicrousd:100000,monthlyMicrousd:200000,confirmPermission:true,confirmSpend:true});
const engine=process.env.DRAFT_WORKER_TEST_PGLITE_MODULE;
test('real PostgreSQL staged worker commercial key, canonical content, fairness, consent and conservative reconciliation',{skip:!engine},async()=>{
 const {PGlite}=await import(engine);const db=new PGlite(),masterKey=Buffer.alloc(32,9);
 const query=async(sql,params=[])=>{const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}};
 const pool={query,async connect(){return {query,release(){}}}};
 const start='2026-12-01T00:00:00Z',end='2027-01-01T00:00:00Z';let now=Date.parse('2026-12-26T14:00:00Z');
 const scope=async(tenant,fn)=>{await db.exec('BEGIN');try{await db.query("SELECT set_config('app.tenant_id',$1,true)",[tenant]);const r=await fn();await db.exec('COMMIT');return r}catch(e){await db.exec('ROLLBACK');throw e}};
 const rows=(t,sql,p=[])=>scope(t,async()=> (await db.query(sql,p)).rows);
 const ownerId='00000000-0000-4000-8000-111111111111';
 const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({id:ownerId,username:'test',role:'super_admin'})})},{masterKey});
 const principal=await auth.authenticate('A'.repeat(43));
 const key='commercial-worker-fixture-key';
 const a={id:'1',tenantId:'tenant-a',role:'customer'},b={id:'2',tenantId:'tenant-b',role:'customer'};
 const ach='-1001',bch='-1002';
 let calls=[],behavior='valid';
 const mockFetch=async(url,init)=>{
  assert.equal(url,'https://freemodel.in/v1/chat/completions');assert.equal(init.headers.Authorization,'Bearer '+key);
  const payload=JSON.parse(init.body),data=JSON.parse(payload.messages[1].content);calls.push({model:payload.model,topic:data.profile.topic});
  assert.equal(data.profile.minChars,20);assert.equal(data.profile.emojiPolicy,'minimal');assert.deepEqual(data.profile.emojis,['🌿']);
  assert.ok(!Object.hasOwn(data.profile,'signature')&&!Object.hasOwn(data.profile,'hashtags'));
  const narrative=behavior==='bad_review'&&payload.model==='editor'?'Too short':data.profile.topic==='culture'?'A community grows through shared stories. 🌿':'The mountains carry memories of quiet mornings. 🌿';
  return new Response(JSON.stringify({model:payload.model,choices:[{message:{content:JSON.stringify({text:narrative,sourceIds:data.sources.map(x=>x.id)})}}],usage:{prompt_tokens:40,completion_tokens:20}}));
 };
 try{
  for(const p of ['../migrations/0001-core.sql','../billing/001_billing.sql','../ai/migrations/0001-ai.sql','../admin/migrations/0001-admin.sql','../prompts/migrations/0001-prompts.sql','../sources/migrations/0001-sources.sql','../profiles/migrations/0001-profiles.sql','../ai/draft-migrations/0001-drafts.sql','../ai/credential-migrations/0001-commercial-provider.sql','../ai/credential-migrations/0002-runtime-admission.sql'])
   await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
  await db.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','fixture','fixture',true)",[ownerId]);
  await db.exec("INSERT INTO saas_tenants(id,name) VALUES ('tenant-a','A'),('tenant-b','B'); INSERT INTO saas_users(id,display_name) VALUES ('1','A'),('2','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('tenant-a','1','customer'),('tenant-b','2','customer'); INSERT INTO billing_plans(id,name,active) VALUES ('plan','Test',true)");
  const json=JSON.stringify(limits);
  await db.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES ('version','plan','Test',1,'XTR',30,$1)",[json]);
  for(const [i,t,c,topic] of [[1,'tenant-a',ach,'culture'],[2,'tenant-b',bch,'nature']]){
   const order='00000000-0000-4000-8000-00000000000'+i,sub='00000000-0000-4000-9000-00000000000'+i;
   await db.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,publication_mode,profile,profile_revision) VALUES($1,$2,'test',true,false,'draft',$3,1)",[t,c,JSON.stringify({...canonical,topic})]);
   await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'plan','version','Test',$4,1,'XTR',30,'paid',$5,$6)",[order,t,String(i),json,start,end]);
   await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,1,'XTR',$5)",['charge-'+i,order,t,String(i),start]);
   await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'plan','version',$4,$5,$6)",[sub,order,t,json,start,end]);
  }
  await db.exec("INSERT INTO saas_ai_models(id,provider_id,enabled,roles,priority,input_microusd_per_million_tokens,output_microusd_per_million_tokens,timeout_ms) VALUES('writer','freemodel',true,ARRAY['writer'],1,1000,1000,1000),('editor','freemodel',true,ARRAY['editor'],2,1000,1000,1000); CREATE ROLE worker_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO worker_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO worker_runtime; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO worker_runtime; SET ROLE worker_runtime");
  const management=createCommercialCredentialAdmin(pool,{masterKey,now:()=>now,catalogFetcher});await management.configure({principal,providerId:'freemodel',secret:key,expectedRevision:0,confirmDedicated:true});
  const disabled=createCommercialDraftSubsystem(pool,{masterKey,now:()=>now});
  const sub=createCommercialDraftSubsystem(pool,{masterKey,now:()=>now,enabled:true,fetcher:mockFetch,tenantBatch:2,jobBatch:1,maxJobsPerTick:1});
  assert.equal((await disabled.customer.prepare(a,{channelId:ach,requestId:'a1',sourceVersionIds:[]})).ok,false);
  assert.equal((await sub.customer.prepare(a,{channelId:ach,requestId:'a1',sourceVersionIds:[]})).ok,false); // DB flag off
  await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='ai_inference'");
  assert.equal((await sub.customer.prepare(a,{channelId:ach,requestId:'a1',sourceVersionIds:[]})).ok,false);
  await management.inspectCatalog({principal,providerId:'freemodel',expectedRevision:1,confirm:true});
  const gate=createAIRuntimeAdmission(pool,{now:()=>now});
  await admit(gate,principal);
  assert.equal((await sub.customer.availability(a)).enabled,true);
  // Retained channels beyond a purchased cap (for example after a downgrade)
  // cannot prepare paid work even if both verified and unpaused.
  await scope(a.tenantId,()=>db.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,created_at,profile,profile_revision) VALUES($1,'-1003','Retained',true,false,'2030-01-01',$2,1),($1,'-1004','Over cap',true,false,'2040-01-01',$2,1)",[a.tenantId,JSON.stringify(canonical)]));
  assert.equal((await sub.customer.prepare(a,{channelId:'-1004',requestId:'downgraded',sourceVersionIds:[]})).ok,false);
  assert.deepEqual(await createPgGatewayStores(pool,a.tenantId,{now:()=>now}).catalog.list({tenantId:a.tenantId,channelId:'-1004'}),[]);
  assert.equal(calls.length,0);

  assert.equal((await sub.customer.prepare(a,{channelId:ach,requestId:'a1',sourceVersionIds:[],tenantId:'tenant-b'})).ok,false);
  assert.equal((await sub.customer.prepare(a,{channelId:bch,requestId:'a1',sourceVersionIds:[]})).ok,false);
  assert.equal((await sub.customer.prepare(a,{channelId:ach,requestId:'a1',sourceVersionIds:[]})).ok,true);
  assert.equal((await sub.customer.prepare(b,{channelId:bch,requestId:'b1',sourceVersionIds:[]})).ok,true);
  assert.equal((await disabled.worker.tick()).attempted,0);assert.equal(calls.length,0);
  assert.equal((await sub.worker.tick()).completed,1);assert.equal(calls.length,2);
  assert.equal((await sub.worker.tick()).completed,1);assert.equal(calls.length,4);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM saas_commercial_ai_spend_bounds')).rows[0].n,4);
  assert.deepEqual(calls.map(x=>x.topic),['culture','culture','nature','nature']);
  const ap=(await rows(a.tenantId,'SELECT state,body FROM saas_posts'))[0];assert.equal(ap.state,'draft');
  assert.match(ap.body,/🌿\n\n#Culture\n\nWith care 🌿$/u);
  assert.equal((await rows(a.tenantId,'SELECT count(*)::int AS n FROM saas_jobs'))[0].n,0);
  assert.equal((await rows(a.tenantId,'SELECT count(*)::int AS n FROM saas_commercial_ai_credential_uses'))[0].n,2);
  assert.equal((await sub.customer.status(a,{requestId:'a1'})).state,'completed');
  assert.equal((await sub.customer.status(b,{requestId:'a1'})).ok,false);
  behavior='bad_review';assert.equal((await sub.customer.prepare(a,{channelId:ach,requestId:'bad',sourceVersionIds:[]})).ok,true);
  // Runner cursor wraps; no duplicate paid calls, invalid review saves nothing.
  for(let i=0;i<4;i++){await sub.worker.tick();if((await sub.customer.status(a,{requestId:'bad'})).state==='failed')break}
  assert.equal((await sub.customer.status(a,{requestId:'bad'})).state,'failed');
  assert.equal((await rows(a.tenantId,'SELECT count(*)::int AS n FROM saas_posts'))[0].n,1);
  // Canonical revision changes invalidate pending request, with no paid transport.
  behavior='valid';assert.equal((await sub.customer.prepare(a,{channelId:ach,requestId:'changed',sourceVersionIds:[]})).ok,true);
  await scope(a.tenantId,()=>db.query('UPDATE saas_channels SET profile_revision=2 WHERE tenant_id=$1 AND id=$2',[a.tenantId,ach]));
  let n=calls.length;for(let i=0;i<4;i++){await sub.worker.tick();if((await sub.customer.status(a,{requestId:'changed'})).state==='failed')break}
  assert.equal((await sub.customer.status(a,{requestId:'changed'})).state,'failed');assert.equal(calls.length,n);
  // Source consent revoked after prepare prevents even writer call; use real source rows.
  await scope(a.tenantId,async()=>{
   await db.query("INSERT INTO saas_sources(tenant_id,channel_id,id,kind,uri,permission,enabled) VALUES($1,$2,'src','website','https://example.org','approved',true)",[a.tenantId,ach]);
   await db.query("INSERT INTO saas_source_permissions(tenant_id,channel_id,source_id,kind,uri_snapshot,rights,consent_evidence,consented_by,consented_at,expires_at,max_age_hours,revision,review_state,reviewed_by,reviewed_at,review_note) VALUES($1,$2,'src','website','https://example.org','permission_granted','fixture','1',$3,$4,72,1,'approved',$5,$3,'fixture')",[a.tenantId,ach,start,end,ownerId]);
   await db.query("INSERT INTO saas_source_samples(tenant_id,channel_id,source_id,permission_revision,fingerprint,title,summary,reference_url,rights,published_at,observed_at,freshness) VALUES($1,$2,'src',1,$3,'Source','Background information','https://example.org','permission_granted',$4,$5,'fresh')",[a.tenantId,ach,'a'.repeat(64),new Date(now-30000).toISOString(),new Date(now).toISOString()]);
  });
  assert.equal((await sub.customer.prepare(a,{channelId:ach,requestId:'revoked'})).ok,true);
  await scope(a.tenantId,async()=>{await db.query("UPDATE saas_source_permissions SET revoked_at=$2,revision=2 WHERE tenant_id=$1 AND source_id='src'",[a.tenantId,new Date(now).toISOString()]);await db.query("UPDATE saas_sources SET enabled=false,permission='revoked' WHERE tenant_id=$1 AND id='src'",[a.tenantId]);await db.query("DELETE FROM saas_source_samples WHERE tenant_id=$1",[a.tenantId])});
  for(let i=0;i<4;i++){await sub.worker.tick();if((await sub.customer.status(a,{requestId:'revoked'})).state==='failed')break}
  assert.equal((await sub.customer.status(a,{requestId:'revoked'})).state,'failed');assert.equal(calls.length,n);
  // Reconcile an abandoned running request and reserved amount at maximum, even with process flag disabled.
  assert.equal((await sub.customer.prepare(a,{channelId:ach,requestId:'stale',sourceVersionIds:[]})).ok,true);
  const request=(await rows(a.tenantId,"SELECT job_id FROM saas_ai_draft_requests WHERE id='stale'"))[0];
  const stores=createPgGatewayStores(pool,a.tenantId,{now:()=>now});await stores.state.claimJob({tenantId:a.tenantId,channelId:ach,jobId:request.job_id});
  assert.equal((await stores.budget.reserve({tenantId:a.tenantId,channelId:ach,jobId:request.job_id,attemptId:'stale-reservation',modelId:'writer',providerId:'freemodel',maxTokens:100,maxMicrousd:10})).granted,true);
  await scope(a.tenantId,()=>db.query("UPDATE saas_ai_draft_requests SET status='running' WHERE tenant_id=$1 AND id='stale'",[a.tenantId]));
  now+=901000;n=calls.length;
  for(let i=0;i<4;i++)await disabled.worker.tick();
  assert.equal((await sub.customer.status(a,{requestId:'stale'})).state,'uncertain');
  const stale=(await rows(a.tenantId,"SELECT state,charged_microusd FROM saas_ai_reservations WHERE id='stale-reservation'"))[0];
  assert.equal(stale.state,'uncertain');assert.equal(Number(stale.charged_microusd),10);assert.equal(calls.length,n);
  // An old prepared request cannot be spent after deactivation/re-authorization.
  assert.equal((await sub.customer.prepare(b,{channelId:bch,requestId:'old-epoch',sourceVersionIds:[]})).ok,true);
  await gate.mutate(principal,{action:'deactivate',expectedRevision:1,confirm:true});
  assert.equal((await sub.customer.availability(b)).enabled,false);
  assert.equal((await sub.worker.tick()).attempted,0);assert.equal(calls.length,n);
  await admit(gate,principal,2,1);
  for(let i=0;i<4;i++){await sub.worker.tick();if((await sub.customer.status(b,{requestId:'old-epoch'})).state==='failed')break}
  assert.equal((await sub.customer.status(b,{requestId:'old-epoch'})).state,'failed');assert.equal(calls.length,n);
  // Global cost cap spans both tenants, even though the next customer has plan headroom.
  const spent=Number((await db.query('SELECT sum(max_microusd)::text AS total FROM saas_commercial_ai_spend_bounds')).rows[0].total);
  await gate.mutate(principal,{action:'activate',expectedRevision:3,expectedCredentialRevision:1,permissionReference:'Synthetic permission fixture',permissionExpiresOn:'2027-01-31',dailyMicrousd:spent+1,monthlyMicrousd:spent+1,confirmPermission:true,confirmSpend:true});
  assert.equal((await sub.customer.prepare(b,{channelId:bch,requestId:'over-global',sourceVersionIds:[]})).ok,true);
  for(let i=0;i<4;i++){await sub.worker.tick();if((await sub.customer.status(b,{requestId:'over-global'})).state==='failed')break}
  assert.equal((await sub.customer.status(b,{requestId:'over-global'})).state,'failed');assert.equal(calls.length,n);
  assert.equal(Number((await db.query('SELECT sum(max_microusd)::text AS total FROM saas_commercial_ai_spend_bounds')).rows[0].total),spent);

 }finally{await db.close()}
});
