import test from 'node:test';
import assert from 'node:assert/strict';
import {validateProviderCatalog,createCommercialCredentialAdmin} from '../ai/commercial-credentials.js';
test('metadata catalogue computes listed USD/1K into conservative integer microUSD/1M without invented pricing',()=>{
 const rows=validateProviderCatalog({object:'list',data:[{id:'test-chat',type:'chat',context_window:100000,pricing:{input_per_1k:0.0001,output_per_1k:'0.0005'},capabilities:['vision','tools','arbitrary'],description:'ignore'},{id:'test-video',type:'video',pricing:{per_video:0.26}}]});
 assert.deepEqual(rows,[{id:'test-chat',type:'chat',contextWindow:100000,inputMicrousdPerMillionTokens:100000,outputMicrousdPerMillionTokens:500000,capabilities:['vision','tools']},{id:'test-video',type:'video',contextWindow:null,inputMicrousdPerMillionTokens:null,outputMicrousdPerMillionTokens:null,capabilities:[]}]);
 assert.throws(()=>validateProviderCatalog({object:'list',data:[{id:'bad\nmodel'}]}));
 assert.throws(()=>validateProviderCatalog({object:'list',data:[{id:'duplicate'},{id:'duplicate'}]}));
});
test('catalogue discovery never accepts fabricated principal or new provider',async()=>{
 const service=createCommercialCredentialAdmin({connect:async()=>{throw Error('must not call')}},{masterKey:Buffer.alloc(32,7),catalogFetcher:async()=>{throw Error('must not call')}});
 await assert.rejects(service.inspectCatalog({principal:{role:'super_admin',id:'fake'},providerId:'freemodel',expectedRevision:1,confirm:true}),/permission_denied/);
});
test('actual PostgreSQL owner credential read-only catalogue, fixed GET and no model writes, rotation invalidates response',{skip:!process.env.CREDENTIAL_TEST_PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.CREDENTIAL_TEST_PGLITE_MODULE);const {readFile}=await import('node:fs/promises');const {createAdminAuth}=await import('../admin/auth.js');
 const db=new PGlite(),pool={async connect(){return {async query(sql,params=[]){const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}},release(){}}}};
 try{
  for(const path of ['../migrations/0001-core.sql','../billing/001_billing.sql','../ai/migrations/0001-ai.sql','../admin/migrations/0001-admin.sql','../ai/draft-migrations/0001-drafts.sql','../ai/credential-migrations/0001-commercial-provider.sql','../ai/credential-migrations/0002-runtime-admission.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
  const principalId='11111111-1111-4111-8111-111111111111',key=Buffer.alloc(32,7),secret='synthetic-key-123';
  await db.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','fixture','fixture',true)",[principalId]);
  await db.exec("CREATE ROLE catalog_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO catalog_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO catalog_runtime; GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO catalog_runtime; SET ROLE catalog_runtime");
  const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:principalId,username:'owner',role:'super_admin'})})},{masterKey:key}),principal=await auth.authenticate('a'.repeat(43));
  let calls=0,rotate=false,service,now=Date.now();service=createCommercialCredentialAdmin(pool,{masterKey:key,now:()=>now,catalogFetcher:async(url,options)=>{
   calls++;assert.equal(url,'https://freemodel.in/v1/models');assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,'Bearer '+secret);
   if(rotate)await service.configure({principal,providerId:'freemodel',secret:'synthetic-key-456',expectedRevision:1,confirmDedicated:true});
   return Response.json({object:'list',data:[{id:'safe-model',type:'chat',pricing:{input_per_1k:0.00001,output_per_1k:0.00005}}]})
  }});
  await service.configure({principal,providerId:'freemodel',secret,expectedRevision:0,confirmDedicated:true});
  assert.equal((await service.readCatalog({principal,providerId:'freemodel'})).catalogVerified,false);assert.equal(calls,0);
  await assert.rejects(service.inspectCatalog({principal,providerId:'freemodel',expectedRevision:1,confirm:false}));assert.equal(calls,0);
  const x=await service.inspectCatalog({principal,providerId:'freemodel',expectedRevision:1,confirm:true});assert.equal(x.catalogVerified,true);assert.equal(x.inferenceVerified,false);assert.equal(x.models[0].inputMicrousdPerMillionTokens,10000);assert.ok(!JSON.stringify(x).includes(secret));
  const cached=await service.readCatalog({principal,providerId:'freemodel'});assert.deepEqual(cached.models,x.models);assert.equal(cached.catalogVerified,true);assert.equal(cached.inferenceVerified,false);assert.equal(calls,1);assert.ok(!JSON.stringify(cached).includes(secret));
  now+=86400001;const stale=await service.readCatalog({principal,providerId:'freemodel'});assert.equal(stale.catalogVerified,false);assert.deepEqual(stale.models,[]);assert.equal(calls,1);now-=86400001;
  assert.equal((await db.query('SELECT count(*)::int AS n FROM saas_ai_models')).rows[0].n,0);
  rotate=true;await assert.rejects(service.inspectCatalog({principal,providerId:'freemodel',expectedRevision:1,confirm:true}),/revision_conflict/);assert.equal(calls,2);const rotated=await service.readCatalog({principal,providerId:'freemodel'});assert.equal(rotated.catalogVerified,false);assert.deepEqual(rotated.models,[]);assert.equal(calls,2);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM saas_audit WHERE action='admin.ai_catalog.inspect'")).rows[0].n,1);
 }finally{await db.close()}
});
