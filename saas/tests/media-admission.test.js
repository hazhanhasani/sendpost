import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const engine=process.env.MEDIA_ADMISSION_TEST_PGLITE_MODULE;
test('real PostgreSQL staged admission: pre-scan quota, isolated encrypted volume, idempotency, revocation and cleanup',{skip:!engine},async()=>{
 const {PGlite}=await import(engine),db=new PGlite(),{createMediaAdmission}=await import('../media/admission.js'),{createPrivateMediaStorage}=await import('../media/index.js'),{createMediaQuarantine}=await import('../media/quarantine.js');
 const query=async(sql,params=[])=>{const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}};
 const pool={connect:async()=>({query,release(){}})};
 const scope=async(t,fn)=>{await db.exec('BEGIN');try{await db.query("SELECT set_config('app.tenant_id',$1,true)",[t]);const v=await fn();await db.exec('COMMIT');return v}catch(e){await db.exec('ROLLBACK');throw e}};
 const root=await mkdtemp(join(tmpdir(),'sendpost-admission-fixture-'));
 let now=Date.parse('2026-12-27T09:00:00Z'),scanCount=0,mode='normal',releaseScan,started;
 const storage=await createPrivateMediaStorage({root,masterKey:Buffer.alloc(32,44),maxDiskBytes:4096,minFreeBytes:0});
 const policy={timeoutMs:10000,maxConcurrent:2,maxFileBytes:1024,maxDefinitionAgeMs:3600000,maxPixels:1000,maxDecodedPixels:10000,maxAudioSamples:10000,maxFrames:10,maxDurationMs:1000,maxAudioChannels:2,maxSampleRate:48000,maxStreams:2,maxPages:10,maxTextChars:1000};
 const quarantine=createMediaQuarantine({clock:()=>now,policy,scanner:{id:'fixture',version:'1',async inspect(x){scanCount++;if(mode==='block'){started();await new Promise(r=>releaseScan=r)}return {verdict:mode==='infected'?'infected':'clean',digest:x.sha256,definitionsUpdatedAt:now-1000}}},decoder:{id:'fixture',version:'1',async inspect(x){return {digest:x.sha256,mime:x.mime,kind:x.kind,fullyDecoded:true,activeContent:false,embeddedFiles:false,privateMetadata:false,trailingBytes:false,metadata:{chars:Array.from(x.bytes.toString('utf8')).length}}}}});
 const limits={maxFileBytes:1024,maxTenantAssets:1,maxTenantBytes:1024};
 const user={tenantId:'a',id:'1',role:'customer'},other={tenantId:'b',id:'2',role:'customer'};
 const request={requestId:'upload-1',channelId:'-10012345',bytes:Buffer.from('Synthetic owner document.'),filename:'note.txt',mime:'text/plain',consent:true,rights:'owner_provided',evidence:'Fixture ownership'};
 try{
 for(const p of ['../migrations/0001-core.sql','../billing/001_billing.sql','../media/migrations/0001-media.sql','../media/migrations/0002-media-validation.sql','../media/admission-migrations/0001-admission.sql'])await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
 await db.exec("INSERT INTO saas_tenants(id,name) VALUES ('a','A'),('b','B'); INSERT INTO saas_users(id,display_name) VALUES ('1','A'),('2','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('a','1','customer'),('b','2','customer'); INSERT INTO billing_plans(id,name,active) VALUES ('p','Test',true)");
 const plan=JSON.stringify({channels:1,posts:2,postTypes:['document'],media:limits});
 await db.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('v','p','Test',1,'XTR',30,$1)",[plan]);
 for(const [t,i,ch] of [['a','1',request.channelId],['b','2','-10012346']]){
  const o='00000000-0000-4000-8000-00000000000'+i,sub='00000000-0000-4000-9000-00000000000'+i;
  await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'p','v','Test',$4,1,'XTR',30,'paid','2026-12-01','2027-01-01')",[o,t,i,plan]);
  await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,1,'XTR','2026-12-01')",['charge-'+i,o,t,i]);
  await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'p','v',$4,'2026-12-01','2027-01-01')",[sub,o,t,plan]);
  await db.query("INSERT INTO saas_channels(tenant_id,id,title,verified) VALUES($1,$2,'test',true)",[t,ch]);
 }
 await db.exec("CREATE ROLE admission_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO admission_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO admission_runtime; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO admission_runtime; SET ROLE admission_runtime");
 const disabled=createMediaAdmission(pool,{storage,quarantine,limits,clock:()=>now}),enabled=createMediaAdmission(pool,{storage,quarantine,limits,clock:()=>now,uploadEnabled:true,downloadEnabled:true});
 assert.equal((await disabled.customer.upload(user,request)).ok,false);
 assert.equal((await enabled.customer.upload(user,request)).ok,false);assert.equal(scanCount,0);
 await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='media_upload'");
 assert.equal((await enabled.customer.upload(other,request)).ok,false);assert.equal(scanCount,0);
 mode='block';const begun=new Promise(r=>started=r);const first=enabled.customer.upload(user,request);await begun;
 assert.equal((await enabled.customer.upload(user,{...request,requestId:'upload-2',bytes:Buffer.from('Second document.')})).ok,false);
 assert.equal((await enabled.customer.upload(user,request)).state,'reserved');assert.equal(scanCount,1);
 assert.deepEqual(await readdir(root),[]);mode='normal';releaseScan();const completed=await first;assert.ok(completed.ok);
 const files=await readdir(root);assert.equal(files.length,1);assert.ok(!(await readFile(join(root,files[0]))).includes(request.bytes));
 assert.equal((await enabled.customer.upload(user,request)).duplicate,true);assert.equal(scanCount,1);
 assert.equal((await enabled.customer.upload(user,{...request,evidence:'Differing evidence'})).ok,false);
 assert.equal((await enabled.customer.status(other,{requestId:request.requestId})).ok,false);
 assert.ok(!JSON.stringify(await enabled.customer.status(user,{requestId:request.requestId})).includes('Fixture ownership'));
 const assetId=completed.asset.id;
 assert.equal((await enabled.customer.download(user,{channelId:request.channelId,assetId})).ok,false);
 await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='media_download'");
 const download=await enabled.customer.download(user,{channelId:request.channelId,assetId});assert.ok(download.ok);assert.deepEqual(download.bytes,request.bytes);assert.equal(download.headers['x-content-type-options'],'nosniff');
 assert.equal((await enabled.customer.download(other,{channelId:request.channelId,assetId})).ok,false);
 // Tenant B has its own cap. Revocation while scan is in flight must not persist bytes.
 mode='block';const started2=new Promise(r=>started=r);const reqB={...request,requestId:'b1',channelId:'-10012346'};const wait=enabled.customer.upload(other,reqB);await started2;
 await db.query("UPDATE billing_subscriptions SET revoked_at=$1 WHERE tenant_id='b'",[new Date(now)]);mode='normal';releaseScan();assert.equal((await wait).ok,false);
 assert.equal((await scope('b',()=>db.query('SELECT count(*)::int AS n FROM saas_media_assets'))).rows[0].n,0);assert.equal((await readdir(root)).length,1);
 await db.query("UPDATE billing_subscriptions SET revoked_at=NULL WHERE tenant_id='b'");
 // Known write succeeded but read-back failed: clean orphan, no metadata, release reserved quota.
 const broken={...storage,get:async()=>{throw Error('fixture read-back failure')}};
 const bad=createMediaAdmission(pool,{storage:broken,quarantine,limits,clock:()=>now,uploadEnabled:true});
 assert.equal((await bad.customer.upload(other,{...reqB,requestId:'b2'})).ok,false);
 assert.equal((await readdir(root)).length,1);
 assert.equal((await scope('b',()=>db.query('SELECT count(*)::int AS n FROM saas_media_assets'))).rows[0].n,0);
 assert.equal((await enabled.customer.upload(other,{...reqB,requestId:'b3'})).ok,true);
 assert.equal((await db.query('SELECT * FROM saas_media_upload_requests')).rows.length,0);
 }finally{await db.close();await rm(root,{recursive:true,force:true})}
});
