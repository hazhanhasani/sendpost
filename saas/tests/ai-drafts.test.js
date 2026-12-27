import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {verifyDraftSources,createDraftService,draftProfilePolicy,resolveActivePrompt} from '../ai/drafts.js';

const caps={dailyTokens:100000,monthlyTokens:200000,dailyMicrousd:100000,monthlyMicrousd:200000,concurrency:1};
const ai={allowedModelIds:['writer','editor'],tenant:caps,channel:caps,model:caps,maxOutputTokens:150,maxAttempts:2,maxChars:400,requiresSources:true};
const limits={channels:2,posts:3,postTypes:['text'],ai};
const profile={language:'en',topic:'local culture',style:'friendly',types:['text'],prompt:'Original prompt v1'};
const tId='tenant-a',cId='-1001';
test('draft plan/profile must be explicit, bounded and text-entitled',()=>{
 const args={tenantId:tId,channelId:cId,profile,limits};
 const x=draftProfilePolicy(args);
 assert.equal(x.policy.maxOutputTokens,150);assert.equal(x.profile.tone,'friendly');assert.equal(x.profile.prompt,'Original prompt v1');
 for(const bad of [{limits:{...limits,ai:undefined}},{limits:{...limits,postTypes:['image']}},{limits:{...limits,ai:{...ai,maxChars:0}}},{profile:{...profile,types:['image']}},{profile:{...profile,maxChars:401}},{profile:{...profile,language:'invalid ???'}}]){
  assert.equal(draftProfilePolicy({...args,...bad}),null);
 }
});
const engine=process.env.DRAFT_TEST_PGLITE_MODULE;
test('real PostgreSQL draft orchestration: tenant, immutable snapshots, review, budget, no publishing',{skip:!engine},async()=>{
 const {PGlite}=await import(engine);const db=new PGlite();
 let failPersist=false;
 const pool={async connect(){return {async query(sql,params=[]){if(failPersist&&sql.startsWith('INSERT INTO saas_posts'))throw Error('private db error');const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}},release(){}}}};
 const start='2026-12-01T00:00:00Z',end='2027-01-01T00:00:00Z';
 let now=Date.parse('2026-12-26T14:00:00Z');
 const scope=async(tenant,fn)=>{await db.exec('BEGIN');try{await db.query("SELECT set_config('app.tenant_id',$1,true)",[tenant]);const r=await fn();await db.exec('COMMIT');return r}catch(e){await db.exec('ROLLBACK');throw e}};
 const rows=(tenant,sql,params=[])=>scope(tenant,async()=> (await db.query(sql,params)).rows);
 const source=(tenant,channel,id,kind='website',permission='approved')=>scope(tenant,()=>db.query("INSERT INTO saas_sources(tenant_id,channel_id,id,kind,uri,permission,enabled) VALUES($1,$2,$3,$4,'https://example.org/article',$5,true)",[tenant,channel,id,kind,permission]));
 const ctx={tenantId:tId,channelId:cId,actorId:'1'};
 const v={tenantId:tId,channelId:cId,sourceId:'src1',versionId:'v1',sampleFingerprint:'1'.repeat(64)};
 let calls=[],behavior='valid';
 const transport={async complete(r){
  calls.push(r);if(behavior==='timeout')throw Error('secret private error');
  const data=JSON.parse(r.messages[1].content);const txt=behavior==='bad_review'&&r.model.id==='editor'?'See https://bad.test':behavior==='unique'?'A new thought about keeping local memories alive.':'A vibrant community grows through shared traditions.';
  return {status:'success',text:JSON.stringify({text:txt,sourceIds:data.sources.map(x=>x.id)}),usage:{inputTokens:40,outputTokens:20}};
 }};
 try{
  for(const p of ['../migrations/0001-core.sql','../billing/001_billing.sql','../ai/migrations/0001-ai.sql','../admin/migrations/0001-admin.sql','../prompts/migrations/0001-prompts.sql','../sources/migrations/0001-sources.sql','../ai/draft-migrations/0001-drafts.sql'])
   await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
  await db.exec("INSERT INTO saas_tenants(id,name) VALUES ('tenant-a','A'),('tenant-b','B'); INSERT INTO saas_users(id,display_name) VALUES ('1','A'),('2','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('tenant-a','1','customer'),('tenant-b','2','customer'); INSERT INTO billing_plans(id,name,active) VALUES ('plan','Test',true)");
  const json=JSON.stringify(limits);
  await db.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES ('version','plan','Test',1,'XTR',30,$1)",[json]);
  for(const [i,t,c] of [[1,'tenant-a','-1001'],[2,'tenant-b','-1002']]){
   const order='00000000-0000-4000-8000-00000000000'+i,sub='00000000-0000-4000-9000-00000000000'+i;
   await db.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,publication_mode,profile) VALUES($1,$2,'test',true,false,'draft',$3)",[t,c,JSON.stringify(profile)]);
   await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'plan','version','Test',$4,1,'XTR',30,'paid',$5,$6)",[order,t,String(i),json,start,end]);
   await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,1,'XTR',$5)",['charge-'+i,order,t,String(i),start]);
   await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'plan','version',$4,$5,$6)",[sub,order,t,json,start,end]);
  }
  const promptAdmin='00000000-0000-4000-8000-111111111111',promptV1='00000000-0000-4000-8000-222222222221',promptV2='00000000-0000-4000-8000-222222222222';
  await db.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'test','super_admin','fixture','fixture',true)",[promptAdmin]);
  for(const [id,scopeCode,l,tp,vid,content] of [['a'.repeat(64),'global','all','all','00000000-0000-4000-8000-222222222223','Global prompt'],['b'.repeat(64),'language','en','all','00000000-0000-4000-8000-222222222224','English prompt'],['c'.repeat(64),'topic','en','local-culture',promptV1,'Approved topic prompt v1']]){
   await db.query('INSERT INTO saas_prompts(id,scope,language,topic,created_at) VALUES($1,$2,$3,$4,$5)',[id,scopeCode,l,tp,start]);
   await db.query('INSERT INTO saas_prompt_versions(id,prompt_id,version,content,created_at,created_by) VALUES($1,$2,1,$3,$4,$5)',[vid,id,content,start,promptAdmin]);
   await db.query('UPDATE saas_prompts SET active_version_id=$2 WHERE id=$1',[id,vid]);
  }
  await db.query('INSERT INTO saas_prompt_versions(id,prompt_id,version,content,created_at,created_by) VALUES($1,$2,2,$3,$4,$5)',[promptV2,'c'.repeat(64),'Approved topic prompt v2',start,promptAdmin]);
  assert.equal((await resolveActivePrompt(db,{language:'en',topic:'local culture'})).versionId,promptV1);
  assert.equal((await resolveActivePrompt(db,{language:'en',topic:'other'})).text,'English prompt');
  assert.equal((await resolveActivePrompt(db,{language:'ckb',topic:'سروشت'})).text,'Global prompt');
  await db.exec("INSERT INTO saas_ai_models(id,provider_id,enabled,roles,priority,input_microusd_per_million_tokens,output_microusd_per_million_tokens,timeout_ms) VALUES('writer','freemodel',true,ARRAY['writer'],1,1000,1000,1000),('editor','freemodel',true,ARRAY['editor'],2,1000,1000,1000); CREATE ROLE draft_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO draft_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO draft_runtime; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO draft_runtime; SET ROLE draft_runtime");
  await source(tId,cId,'src1');await source(tId,cId,'pending','website','pending');await source('tenant-b','-1002','srcB');
  const sample=async(t,ch,src,revision,fp)=>{
   await scope(t,()=>db.query("INSERT INTO saas_source_samples(tenant_id,channel_id,source_id,permission_revision,fingerprint,title,summary,reference_url,attribution,rights,published_at,observed_at,freshness) VALUES($1,$2,$3,$4,$5,'Authorized reference','Background on local heritage and community gatherings.','https://example.org/article','Source author','permission_granted',$6,$7,'fresh')",[t,ch,src,revision,fp,new Date(now-3600000).toISOString(),new Date(now).toISOString()]));
  };
  for(const [t,ch,src,actor,fp] of [[tId,cId,'src1','1',v.sampleFingerprint],['tenant-b','-1002','srcB','2','2'.repeat(64)]]){
   await scope(t,()=>db.query("INSERT INTO saas_source_permissions(tenant_id,channel_id,source_id,kind,uri_snapshot,rights,consent_evidence,consented_by,consented_at,expires_at,max_age_hours,revision,review_state,reviewed_by,reviewed_at,review_note) VALUES($1,$2,$3,'website','https://example.org/article','permission_granted','fixture authorization',$4,$5,$6,72,1,'approved',$7,$5,'fixture review')",[t,ch,src,actor,start,end,promptAdmin]));
   await sample(t,ch,src,1,fp);
  }
  const service=createDraftService(pool,{enabled:true,now:()=>now,transport});
  assert.equal((await service.recordSourceVersion({...v,sourceId:'pending'})).ok,false);
  assert.equal((await service.recordSourceVersion(v)).ok,true);
  assert.equal((await service.recordSourceVersion(v)).duplicate,true);
  assert.equal((await service.recordSourceVersion({...v,sampleFingerprint:'f'.repeat(64)})).ok,false);
  assert.equal((await service.recordSourceVersion({...v,tenantId:'tenant-b',channelId:'-1002',sourceId:'srcB',versionId:'foreign',sampleFingerprint:'2'.repeat(64)})).ok,true);
  const req={...ctx,requestId:'req1',sourceVersionIds:['v1']};
  assert.equal((await service.prepare(req)).ok,false); // DB flag off
  await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='ai_inference'");
  assert.equal((await createDraftService(pool,{transport}).prepare(req)).ok,false); // process flag off independently
  assert.equal((await service.prepare({...req,actorId:'2'})).ok,false);
  assert.equal((await service.prepare({...req,sourceVersionIds:['foreign']})).ok,false);
  assert.equal((await service.prepare(req)).ok,true);
  assert.equal((await service.prepare(req)).duplicate,true);
  assert.equal((await service.prepare({...req,sourceVersionIds:[]})).ok,false); // same id different input
  await assert.rejects(scope(tId,()=>db.query("UPDATE saas_ai_source_versions SET digest=repeat('0',64) WHERE tenant_id=$1 AND id='v1'",[tId])));
  await assert.rejects(scope(tId,()=>db.query("UPDATE saas_ai_draft_requests SET profile_snapshot='{}' WHERE tenant_id=$1 AND id='req1'",[tId])));
  await scope(tId,()=>db.query('UPDATE saas_channels SET profile=$3 WHERE tenant_id=$1 AND id=$2',[tId,cId,JSON.stringify({...profile,prompt:'New prompt v2'})]));
  await db.query('UPDATE saas_prompts SET active_version_id=$2 WHERE id=$1',['c'.repeat(64),promptV2]);
  assert.equal((await service.run('tenant-b','req1')).ok,false);
  const result=await service.run(tId,'req1');assert.equal(result.ok,true);assert.ok(result.postId);
  assert.equal(calls.length,2);assert.deepEqual(calls.map(x=>x.model.id),['writer','editor']);assert.ok(calls.every(x=>JSON.parse(x.messages[1].content).profile.prompt==='Approved topic prompt v1'));
  const posts=await rows(tId,'SELECT state,body,source_metadata FROM saas_posts');assert.equal(posts.length,1);assert.equal(posts[0].state,'draft');
  assert.match(posts[0].body,/Authorized reference/);assert.match(posts[0].body,/https:\/\/example.org\/article/);
  assert.equal(posts[0].source_metadata[0].versionId,'v1');
  assert.equal(await scope(tId,()=>verifyDraftSources(db,{tenantId:tId,channelId:cId,metadata:posts[0].source_metadata,time:now})),true);
  assert.equal((await rows(tId,"SELECT profile_snapshot FROM saas_ai_draft_requests WHERE id='req1'"))[0].profile_snapshot.promptVersionId,promptV1);
  assert.equal((await rows(tId,'SELECT count(*)::int AS count FROM saas_jobs'))[0].count,0);
  assert.equal((await service.run(tId,'req1')).duplicate,true);assert.equal(calls.length,2);
  assert.equal((await service.status({...ctx,requestId:'req1'})).postId,result.postId);
  assert.equal((await service.status({...ctx,actorId:'2',requestId:'req1'})).ok,false);
  assert.equal((await rows(tId,"SELECT count(*)::int AS n FROM saas_ai_reservations WHERE state='charged'"))[0].n,2);
  // Writer succeeds, reviewer invalid: no post.
  behavior='bad_review';assert.equal((await service.prepare({...req,requestId:'req2'})).ok,true);
  assert.equal((await service.run(tId,'req2')).ok,false);assert.equal((await rows(tId,'SELECT count(*)::int AS n FROM saas_posts'))[0].n,1);
  // Reset cooldown in test fixture so next scenario uses writer and independent editor again.
  await scope(tId,()=>db.query("UPDATE saas_ai_stats SET cooldown_until=0 WHERE tenant_id=$1",[tId]));
  // Source consent withdrawn between queue and processing: no calls.
  assert.equal((await service.prepare({...req,requestId:'req3'})).ok,true);
  await scope(tId,async()=>{await db.query("UPDATE saas_sources SET permission='revoked',enabled=false WHERE tenant_id=$1 AND id='src1'",[tId]);await db.query("UPDATE saas_source_permissions SET revision=2,revoked_at=$2 WHERE tenant_id=$1 AND source_id='src1'",[tId,new Date(now).toISOString()]);await db.query("DELETE FROM saas_source_samples WHERE tenant_id=$1 AND source_id='src1'",[tId])});let n=calls.length;
  assert.equal(await scope(tId,()=>verifyDraftSources(db,{tenantId:tId,channelId:cId,metadata:posts[0].source_metadata,time:now})),false);
  assert.equal((await service.run(tId,'req3')).ok,false);assert.equal(calls.length,n);
  await scope(tId,async()=>{await db.query("UPDATE saas_sources SET permission='approved',enabled=true WHERE tenant_id=$1 AND id='src1'",[tId]);await db.query("UPDATE saas_source_permissions SET revision=3,revoked_at=NULL WHERE tenant_id=$1 AND source_id='src1'",[tId])});await sample(tId,cId,'src1',3,v.sampleFingerprint);
  assert.equal((await service.recordSourceVersion(v)).ok,false);assert.equal((await service.recordSourceVersion({...v,versionId:'v2'})).ok,true);
  behavior='timeout';assert.equal((await service.prepare({...req,requestId:'req4',sourceVersionIds:['v2']})).ok,true);
  assert.equal((await service.run(tId,'req4')).state,'uncertain');assert.equal(calls.length,n+1);
  assert.equal((await service.run(tId,'req4')).state,'uncertain');assert.equal(calls.length,n+1);
  await scope(tId,()=>db.query("UPDATE saas_ai_stats SET cooldown_until=0 WHERE tenant_id=$1",[tId]));
  // A failed post transaction after review is terminal uncertain and never replays.
  behavior='unique';assert.equal((await service.prepare({...ctx,requestId:'reqPersist'})).ok,true);
  failPersist=true;n=calls.length;
  const persisted=await service.run(tId,'reqPersist');assert.equal(persisted.state,'uncertain');assert.equal(calls.length,n+2);
  assert.equal((await service.run(tId,'reqPersist')).state,'uncertain');assert.equal(calls.length,n+2);
  assert.equal((await rows(tId,'SELECT count(*)::int AS n FROM saas_posts'))[0].n,1);
  failPersist=false;
  // A tiny but valid budget snapshot denies before any network transport.
  const tiny={...limits,ai:{...ai,tenant:{...caps,dailyTokens:1}}};
  await db.query("UPDATE billing_subscriptions SET limits=$2 WHERE tenant_id=$1",[tId,JSON.stringify(tiny)]);
  behavior='unique';assert.equal((await service.prepare({...req,requestId:'req5',sourceVersionIds:['v2']})).ok,true);
  n=calls.length;assert.equal((await service.run(tId,'req5')).ok,false);assert.equal(calls.length,n);
  assert.equal((await rows(tId,'SELECT count(*)::int AS n FROM saas_posts'))[0].n,1);
  assert.equal((await db.query('SELECT * FROM saas_ai_draft_requests')).rows.length,0);
  assert.equal((await db.query('SELECT * FROM saas_ai_source_versions')).rows.length,0);
 }finally{await db.close()}
});
