import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {boundAttemptId,modelFingerprint} from '../ai/attempt-policy.js';
import {createAIRuntimeAdmission} from '../ai/runtime-admission.js';
import {createCommercialCredentialAdmin,createCommercialCredentialRuntime} from '../ai/commercial-credentials.js';
import {createAdminAuth} from '../admin/auth.js';
import {createPgGatewayStores} from '../ai/postgres.js';
import {createFreeModelTransport} from '../ai/transport.js';

test('FreeModel adapter passes reserved request context to resolver and uses a fixed endpoint',async()=>{
 const expected={tenantId:'tenant-a',channelId:'-1001',jobId:'job-1',reservationId:'attempt-1',providerId:'freemodel',modelId:'writer',inputTokenBound:1000,maxOutputTokens:100};
 let called=0;
 const provider=createFreeModelTransport({resolveKey:async ctx=>{assert.deepEqual(ctx,expected);return 'commercial-fixture-key'},fetcher:async(url,init)=>{
  called++;assert.equal(url,'https://freemodel.in/v1/chat/completions');assert.equal(init.headers.Authorization,'Bearer commercial-fixture-key');
  assert.equal(init.redirect,'error');return new Response(JSON.stringify({model:'writer',choices:[{message:{content:'test'}}],usage:{prompt_tokens:10,completion_tokens:10}}))
 }});
 const result=await provider.complete({tenantId:expected.tenantId,channelId:expected.channelId,jobId:expected.jobId,reservationId:expected.reservationId,inputTokenBound:1000,maxOutputTokens:100,model:{id:'writer',providerId:'freemodel'},messages:[]});
 assert.equal(result.status,'success');assert.equal(called,1);
});
const catalogFetcher=async()=>Response.json({object:'list',data:['writer','editor'].map(id=>({id,type:'chat',context_window:200000,pricing:{input_per_1k:0.000001,output_per_1k:0.000001}}))});
const admit=(gate,principal,expectedRevision=0,expectedCredentialRevision=1)=>gate.mutate(principal,{action:'activate',expectedRevision,expectedCredentialRevision,permissionReference:'Synthetic written provider consent fixture',permissionExpiresOn:'2027-01-31',dailyMicrousd:100000,monthlyMicrousd:200000,confirmPermission:true,confirmSpend:true});
const engine=process.env.CREDENTIAL_TEST_PGLITE_MODULE;
const stable=x=>JSON.stringify(x===null||typeof x!=='object'?x:Array.isArray(x)?x.map(v=>JSON.parse(stable(v))):Object.fromEntries(Object.keys(x).sort().map(k=>[k,JSON.parse(stable(x[k]))])));
const hash=x=>createHash('sha256').update(stable(x)).digest('hex');
test('real PostgreSQL commercial credential authorization, AES scope, revision, audit, budget and no fallback',{skip:!engine},async()=>{
 const {PGlite}=await import(engine);const db=new PGlite(),masterKey=Buffer.alloc(32,7);
 const pool={async connect(){return {async query(sql,params=[]){const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}},release(){}}}};
 const start='2026-12-01T00:00:00Z',end='2027-01-01T00:00:00Z';let now=Date.parse('2026-12-26T14:00:00Z');
 const scope=async(tenant,fn)=>{await db.exec('BEGIN');try{await db.query("SELECT set_config('app.tenant_id',$1,true)",[tenant]);const r=await fn();await db.exec('COMMIT');return r}catch(e){await db.exec('ROLLBACK');throw e}};
 const ownerId='00000000-0000-4000-8000-111111111111',adminId='00000000-0000-4000-8000-111111111112';
 const auth=createAdminAuth({transaction:fn=>fn({getSession:async h=>({id:h===createHash('sha256').update('A'.repeat(43)).digest('hex')?ownerId:adminId,username:'test',role:h===createHash('sha256').update('A'.repeat(43)).digest('hex')?'super_admin':'administrator'})})},{masterKey});
 const owner=await auth.authenticate('A'.repeat(43)),admin=await auth.authenticate('B'.repeat(43));
 const cap={dailyTokens:100000,monthlyTokens:200000,dailyMicrousd:100000,monthlyMicrousd:200000,concurrency:10};
 const limits={channels:1,posts:3,postTypes:['text'],ai:{allowedModelIds:['writer','editor'],tenant:cap,channel:cap,model:cap,maxOutputTokens:100,maxAttempts:2,maxChars:400,requiresSources:false}};
 const profile={tenantId:'tenant-a',channelId:'-1001',language:'en',topic:'culture',tone:'friendly',maxChars:400};
 const policy={tenantId:'tenant-a',channelId:'-1001',allowedModelIds:['writer','editor'],maxOutputTokens:100,maxAttempts:2,requiresSources:false};
 const modelConfig=modelFingerprint({id:'writer',providerId:'freemodel',enabled:true,roles:['writer'],priority:1,inputMicrousdPerMillionTokens:1000,outputMicrousdPerMillionTokens:2000,timeoutMs:1000});
 const context={tenantId:'tenant-a',channelId:'-1001',jobId:'job-1',reservationId:boundAttemptId('tenant-a','-1001','job-1','writer','writer',modelConfig),providerId:'freemodel',modelId:'writer',inputTokenBound:1000,maxOutputTokens:100,phase:'writer',modelConfig};
 try{
  for(const p of ['../migrations/0001-core.sql','../billing/001_billing.sql','../ai/migrations/0001-ai.sql','../admin/migrations/0001-admin.sql','../ai/draft-migrations/0001-drafts.sql','../ai/credential-migrations/0001-commercial-provider.sql','../ai/credential-migrations/0002-runtime-admission.sql'])
   await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
  await db.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','fixture','fixture',true),($2,'admin','administrator','fixture','fixture',true)",[ownerId,adminId]);
  await db.exec("INSERT INTO saas_tenants(id,name) VALUES ('tenant-a','A'),('tenant-b','B'); INSERT INTO saas_users(id,display_name) VALUES ('1','A'),('2','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('tenant-a','1','customer'),('tenant-b','2','customer'); INSERT INTO billing_plans(id,name,active) VALUES ('plan','Test',true)");
  const json=JSON.stringify(limits);
  await db.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES ('version','plan','Test',1,'XTR',30,$1)",[json]);
  for(const [i,t,c] of [[1,'tenant-a','-1001'],[2,'tenant-b','-1002']]){
   const order='00000000-0000-4000-8000-00000000000'+i,sub='00000000-0000-4000-9000-00000000000'+i;
   await db.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,publication_mode,profile) VALUES($1,$2,'test',true,false,'draft',$3)",[t,c,JSON.stringify(profile)]);
   await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'plan','version','Test',$4,1,'XTR',30,'paid',$5,$6)",[order,t,String(i),json,start,end]);
   await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,1,'XTR',$5)",['charge-'+i,order,t,String(i),start]);
   await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'plan','version',$4,$5,$6)",[sub,order,t,json,start,end]);
   await db.query("INSERT INTO saas_ai_draft_requests(tenant_id,channel_id,actor_id,id,job_id,subscription_id,input_hash,plan_hash,profile_snapshot,policy_snapshot,sources_snapshot,snapshot_hash,prompt_revision,status,created_at,updated_at,runtime_revision) VALUES($1,$2,$3,'request-1','job-1',$4,$5,$6,$7,$8,'[]',$5,'fixture','running',$9,$9,1)",[t,c,String(i),sub,'a'.repeat(64),hash(limits),JSON.stringify(profile),JSON.stringify(policy),new Date(now).toISOString()]);
  }
  await db.exec("INSERT INTO saas_ai_models(id,provider_id,enabled,roles,priority,input_microusd_per_million_tokens,output_microusd_per_million_tokens,timeout_ms) VALUES('writer','freemodel',true,ARRAY['writer'],1,1000,2000,1000),('editor','freemodel',true,ARRAY['editor'],2,1000,2000,1000); CREATE ROLE cred_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO cred_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cred_runtime; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO cred_runtime; SET ROLE cred_runtime");
  const management=createCommercialCredentialAdmin(pool,{masterKey,now:()=>now,catalogFetcher});
  const providerId='freemodel',secret='commercial-fixture-key-first',secret2='commercial-fixture-key-second';
  const cfg={principal:owner,providerId,secret,expectedRevision:0,confirmDedicated:true};
  assert.equal((await management.status({principal:owner,providerId})).configured,false);
  await assert.rejects(management.configure({...cfg,principal:{id:ownerId,role:'super_admin'}}),/permission_denied/);
  await assert.rejects(management.configure({...cfg,principal:admin}),/permission_denied/);
  await assert.rejects(management.configure({...cfg,confirmDedicated:false}),/dedicated_confirmation_required/);
  await assert.rejects(management.configure({...cfg,secret:'bad\nkey'}),/invalid_credential/);
  const saved=await management.configure(cfg);assert.equal(saved.revision,1);assert.equal(saved.configured,true);assert.equal(saved.verification,'unverified');
  assert.ok(!JSON.stringify(saved).includes(secret));assert.ok(!JSON.stringify(await management.status({principal:owner,providerId})).includes(secret));
  const credential=await db.query('SELECT encrypted_key FROM saas_commercial_ai_credentials WHERE provider_id=$1',[providerId]);assert.notEqual(credential.rows[0].encrypted_key,secret);
  await assert.rejects(management.configure({...cfg,secret:secret2}),/revision_conflict/);
  await db.query('UPDATE saas_admins SET active=false WHERE id=$1',[ownerId]);await assert.rejects(management.status({principal:owner,providerId}),/permission_denied/);
  await db.query('UPDATE saas_admins SET active=true WHERE id=$1',[ownerId]);
  const runtime=createCommercialCredentialRuntime(pool,{tenantId:'tenant-a',masterKey,enabled:true,now:()=>now});
  const off=createCommercialCredentialRuntime(pool,{tenantId:'tenant-a',masterKey,now:()=>now});
  assert.equal(await off.resolveKey(context),null);assert.equal(await runtime.resolveKey(context),null); // DB flag off/reservation absent
  await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='ai_inference'");
  assert.equal(await runtime.resolveKey(context),null); // DB flag alone insufficient
  const gate=createAIRuntimeAdmission(pool,{now:()=>now});
  await management.inspectCatalog({principal:owner,providerId,expectedRevision:1,confirm:true});
  await admit(gate,owner);

  const stores=createPgGatewayStores(pool,'tenant-a',{masterKey,now:()=>now});
  // Tenant-specific key belongs to a distinct explicit BYOK workflow and is never fallback for shared SaaS.
  await stores.keys.saveKey({providerId,secret:'tenant-specific-fixture-key'});
  assert.equal(await stores.state.claimJob({tenantId:context.tenantId,channelId:context.channelId,jobId:context.jobId}),true);
  async function reserve(id,maxMicrousd=2,modelId='writer'){return stores.budget.reserve({tenantId:context.tenantId,channelId:context.channelId,jobId:context.jobId,attemptId:id==='attempt-1'?context.reservationId:id,modelId,providerId,maxTokens:1100,maxMicrousd,...(id==='attempt-1'?{phase:context.phase,modelConfig}:{})})}
  const pinned={tenantId:context.tenantId,channelId:context.channelId,jobId:context.jobId,attemptId:context.reservationId,modelId:context.modelId,providerId,maxTokens:1100,maxMicrousd:2};
  assert.equal((await stores.budget.reserve(pinned)).granted,false); // hash without phase/fingerprint is not authorized
  assert.equal((await stores.budget.reserve({...pinned,phase:'editor',modelConfig})).granted,false);
  assert.equal((await stores.budget.reserve({...pinned,phase:'writer',modelConfig:'a'.repeat(64)})).granted,false);
  assert.equal((await reserve('attempt-1')).granted,true);
  assert.equal(await runtime.resolveKey({...context,tenantId:'tenant-b'}),null);
  assert.equal(await runtime.resolveKey({...context,channelId:'-1002'}),null);
  assert.equal(await runtime.resolveKey({...context,modelId:'editor'}),null);
  assert.equal(await runtime.resolveKey({...context,inputTokenBound:999}),null);
  assert.equal(await runtime.resolveKey({...context,phase:'editor'}),null);
  await db.query("UPDATE saas_ai_models SET input_microusd_per_million_tokens=1000000 WHERE id='writer'");
  assert.equal(await runtime.resolveKey(context),null); // price grew after reservation
  await db.query("UPDATE saas_ai_models SET input_microusd_per_million_tokens=1000 WHERE id='writer'");
  // Global writer/editor availability remains true, but the selected writer no longer has the writer role.
  await db.query("UPDATE saas_ai_models SET roles=CASE id WHEN 'writer' THEN ARRAY['editor'] ELSE ARRAY['writer'] END");
  assert.equal((await gate.status(owner)).modelPairReady,true);
  assert.equal(await runtime.resolveKey(context),null);
  await db.query("UPDATE saas_ai_models SET roles=CASE id WHEN 'writer' THEN ARRAY['writer'] ELSE ARRAY['editor'] END");
  // A channel beyond the first purchased slot must not use a paid reservation even if verified/unpaused.
  await scope('tenant-a',()=>db.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,created_at) VALUES('tenant-a','-1000','Earlier retained',true,false,'2000-01-01T00:00:00Z')"));
  assert.equal(await runtime.resolveKey(context),null);
  await scope('tenant-a',()=>db.query("DELETE FROM saas_channels WHERE tenant_id='tenant-a' AND id='-1000'"));
  assert.equal(await runtime.resolveKey(context),secret);
  assert.equal(await runtime.resolveKey(context),null); // single-use attempt
  await stores.budget.settle({reservationId:context.reservationId,state:'released'});
  const rotated=await management.configure({...cfg,secret:secret2,expectedRevision:1});assert.equal(rotated.revision,2);
  assert.ok(!JSON.stringify(rotated).includes(secret2));
  await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='ai_inference'");
  assert.equal((await reserve('attempt-2')).granted,true);
  assert.equal(await runtime.resolveKey({...context,reservationId:'attempt-2'}),null);
  assert.equal((await gate.status(owner)).enabled,false);
  await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='ai_inference'");
  assert.equal(await runtime.resolveKey({...context,reservationId:'attempt-2'}),null);
  await stores.budget.settle({reservationId:'attempt-2',state:'released'});
  const beforeBoundary=now;now=Date.parse('2026-12-26T23:59:59Z');assert.equal((await reserve('boundary')).granted,true);
  now+=2000;assert.equal(await runtime.resolveKey({...context,reservationId:'boundary'}),null);
  await stores.budget.settle({reservationId:'boundary',state:'released'});now=beforeBoundary;
  await assert.rejects(management.revoke({principal:owner,providerId,expectedRevision:1}),/revision_conflict/);
  const revoked=await management.revoke({principal:owner,providerId,expectedRevision:2});assert.equal(revoked.configured,false);assert.equal(revoked.revision,3);
  assert.equal((await db.query('SELECT encrypted_key FROM saas_commercial_ai_credentials')).rows[0].encrypted_key,null);
  await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='ai_inference'");
  assert.equal((await reserve('attempt-3')).granted,true);
  assert.equal(await runtime.resolveKey({...context,reservationId:'attempt-3'}),null); // no legacy or tenant fallback
  await stores.budget.settle({reservationId:'attempt-3',state:'released'});
  const again=await management.configure({...cfg,expectedRevision:3});assert.equal(again.revision,4);
  // A changed revision breaks authenticated encryption; never disclose corrupt ciphertext.
  await db.query('UPDATE saas_commercial_ai_credentials SET revision=5 WHERE provider_id=$1',[providerId]);
  await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='ai_inference'");
  assert.equal((await reserve('attempt-4')).granted,true);
  assert.equal(await runtime.resolveKey({...context,reservationId:'attempt-4'}),null);
  await stores.budget.settle({reservationId:'attempt-4',state:'released'});
  assert.equal((await db.query('SELECT * FROM saas_commercial_ai_credential_uses')).rows.length,0); // RLS unscoped
  assert.equal((await scope('tenant-a',()=>db.query('SELECT provider_id,credential_revision FROM saas_commercial_ai_credential_uses'))).rows.length,1);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM saas_commercial_ai_spend_bounds')).rows[0].n,1);
  await assert.rejects(db.query('DELETE FROM saas_commercial_ai_spend_bounds'));
  await assert.rejects(scope('tenant-a',()=>db.query('DELETE FROM saas_commercial_ai_credential_uses')));
  const audit=(await db.query('SELECT * FROM saas_commercial_ai_credential_audit ORDER BY revision')).rows;
  assert.deepEqual(audit.map(x=>x.action),['configured','rotated','revoked','rotated']);
  assert.ok(!JSON.stringify(audit).includes(secret));
  await assert.rejects(db.query('DELETE FROM saas_commercial_ai_credential_audit'));
 }finally{await db.close()}
});
