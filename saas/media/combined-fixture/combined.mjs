import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {randomBytes} from 'node:crypto';
import {readFile,readdir,lstat} from 'node:fs/promises';
import {networkInterfaces} from 'node:os';
import {join} from 'node:path';
import {deflateSync} from 'node:zlib';
import {createMediaAdmission} from './media/admission.js';
import {createPrivateMediaStorage} from './media/index.js';
import {createMediaQuarantine} from './media/quarantine.js';
import {createMediaSidecarAdapters} from './media/sidecar/protocol.js';
const ROOT='/var/lib/sendpost/media',SOCKET='/run/sendpost-media/scanner.sock',SECRET='/run/secrets/sendpost_media_hmac';
assert.equal(process.getuid(),10001);assert.ok(process.getgroups().includes(57051));assert.ok(Object.keys(networkInterfaces()).every(n=>n==='lo'));
const proc=await readFile('/proc/self/status','utf8');assert.match(proc,/^CapEff:\s*0+$/m);assert.match(proc,/^NoNewPrivs:\s*1$/m);
const mounts=(await readFile('/proc/self/mountinfo','utf8')).split('\n').map(l=>l.split(' '));const flags=p=>mounts.find(x=>x[4]===p)?.[5].split(',')??[];
for(const f of ['rw','nodev','nosuid','noexec'])assert.ok(flags(ROOT).includes(f),f);
assert.ok(flags('/').includes('ro'));assert.ok(flags('/run/sendpost-media').includes('ro'));assert.ok(flags('/run/secrets').includes('ro'));
for(const p of ['/var/run/docker.sock','/run/docker.sock'])await assert.rejects(lstat(p),e=>e.code==='ENOENT');
assert.deepEqual(await readdir(ROOT),[]);
const st=await lstat(SECRET);assert.equal(st.uid,0);assert.equal(st.gid,57051);assert.equal(st.mode&0o777,0o440);assert.equal(st.size,32);
const secret=await readFile(SECRET);
const policy={timeoutMs:30000,maxConcurrent:1,maxFileBytes:1048576,maxPixels:1000,maxDecodedPixels:1000,maxFrames:1,maxDurationMs:5000,maxAudioSamples:100000,maxAudioChannels:2,maxSampleRate:48000,maxStreams:1,maxTextChars:1000,maxDefinitionAgeMs:48*3600000,maxPages:1};
const budget={maxFileBytes:policy.maxFileBytes,requestTimeoutMs:25000,handshakeTimeoutMs:2000};
const quarantine=createMediaQuarantine({...createMediaSidecarAdapters({socketPath:SOCKET,key:secret,scannerVersion:'1.4.6',decoderVersion:'5.1.9-0-deb12u1',budget}),policy});secret.fill(0);
const storage=createPrivateMediaStorage?await createPrivateMediaStorage({root:ROOT,masterKey:randomBytes(32),maxDiskBytes:10485760,minFreeBytes:0}):null;
const db=new PGlite(),limits={maxFileBytes:1048576,maxTenantAssets:3,maxTenantBytes:3145728};
const query=async(sql,params=[])=>{const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}};
const pool={connect:async()=>({query,release(){}})};
const scope=async(t,fn)=>{await db.exec('BEGIN');try{await db.query("SELECT set_config('app.tenant_id',$1,true)",[t]);const v=await fn();await db.exec('COMMIT');return v}catch(e){await db.exec('ROLLBACK');throw e}};
const user={tenantId:'a',id:'1',role:'customer'},other={tenantId:'b',id:'2',role:'customer'},channelId='-10012345';
function crc(b){let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^0xffffffff)>>>0}
function chunk(type,data){const header=Buffer.alloc(8);header.writeUInt32BE(data.length);header.write(type,4);const footer=Buffer.alloc(4);footer.writeUInt32BE(crc(Buffer.concat([Buffer.from(type),data])));return Buffer.concat([header,data,footer])}
function png(){const hdr=Buffer.alloc(13);hdr.writeUInt32BE(1);hdr.writeUInt32BE(1,4);hdr[8]=8;hdr[9]=2;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(Buffer.from([0,5,10,20]))),chunk('IEND',Buffer.alloc(0))])}
const req=(id,bytes,mime,filename)=>({requestId:id,channelId,bytes,mime,filename,consent:true,rights:'owner_provided',evidence:'Disposable generated fixture ownership'});
try{
 console.log('API isolation verified: network none, readonly root/socket/secret, protected storage nodev,nosuid,noexec, no Docker socket, nonroot');
 for(const p of ['./migrations/0001-core.sql','./billing/001_billing.sql','./media/migrations/0001-media.sql','./media/migrations/0002-media-validation.sql','./media/admission-migrations/0001-admission.sql'])await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
 await db.exec("INSERT INTO saas_tenants(id,name) VALUES ('a','A'),('b','B'); INSERT INTO saas_users(id,display_name) VALUES ('1','A'),('2','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('a','1','customer'),('b','2','customer'); INSERT INTO billing_plans(id,name,active) VALUES ('p','Test',true)");
 const plan=JSON.stringify({channels:1,posts:2,postTypes:['document','image'],media:limits});
 await db.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('v','p','Test',1,'XTR',30,$1)",[plan]);
 const before=new Date(Date.now()-86400000),until=new Date(Date.now()+86400000);
 for(const [t,i,ch] of [['a','1',channelId],['b','2','-10012346']]){
  const o='00000000-0000-4000-8000-00000000000'+i,sub='00000000-0000-4000-9000-00000000000'+i;
  await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'p','v','Test',$4,1,'XTR',30,'paid',$5,$6)",[o,t,i,plan,before,until]);
  await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,1,'XTR',$5)",['charge-'+i,o,t,i,before]);
  await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'p','v',$4,$5,$6)",[sub,o,t,plan,before,until]);
  await db.query("INSERT INTO saas_channels(tenant_id,id,title,verified) VALUES($1,$2,'test',true)",[t,ch]);
 }
 await db.exec("CREATE ROLE admission_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO admission_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO admission_runtime; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO admission_runtime; SET ROLE admission_runtime");
 const disabled=createMediaAdmission(pool,{storage,quarantine,limits}),enabled=createMediaAdmission(pool,{storage,quarantine,limits,uploadEnabled:true,downloadEnabled:true});
 const img=req('img1',png(),'image/png','pixel.png'),txt=req('txt1',Buffer.from('SendPost synthetic encrypted text fixture.\n'),'text/plain','note.txt');
 assert.equal((await disabled.customer.upload(user,img)).ok,false);
 assert.equal((await enabled.customer.upload(user,img)).ok,false);
 assert.deepEqual(await readdir(ROOT),[]);
 console.log('Independent process and DB feature gates block by default');
 await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='media_upload'");
 assert.equal((await enabled.customer.upload(other,img)).ok,false);
 const assets=[];
 for(const input of [img,txt]){
  const result=await enabled.customer.upload(user,input);assert.equal(result.ok,true,result.code);assert.equal(result.state,'completed');assets.push(result.asset);
  const object=join(ROOT,result.asset.id+'.spm');const cipher=await readFile(object),meta=await lstat(object);
  assert.equal(meta.mode&0o777,0o600);assert.equal(cipher.subarray(0,4).toString(),'SPM1');assert.equal(cipher.length,input.bytes.length+32);assert.ok(!cipher.includes(input.bytes));
  const row=await scope('a',()=>db.query('SELECT validation FROM saas_media_assets WHERE id=$1',[result.asset.id]));
  assert.equal(row.rows[0].validation.scanner,'local-clamav');assert.equal(row.rows[0].validation.decoder,'local-strict-ffmpeg');assert.equal(row.rows[0].validation.scannerVersion,'1.4.6');
  console.log('REAL AUTHENTICATED SIDECAR ADMISSION AND ENCRYPTED OBJECT PASS '+input.mime);
 }
 assert.equal((await enabled.customer.download(user,{channelId,assetId:assets[0].id})).ok,false);
 await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='media_download'");
 for(const [asset,input] of [[assets[0],img],[assets[1],txt]]){
  const download=await enabled.customer.download(user,{channelId,assetId:asset.id});assert.ok(download.ok);assert.deepEqual(download.bytes,input.bytes);
  assert.equal(download.headers['content-type'],'application/octet-stream');assert.equal(download.headers['cache-control'],'private, no-store');assert.equal(download.headers['x-content-type-options'],'nosniff');assert.match(download.headers['content-disposition'],/^attachment;/);
  assert.equal((await enabled.customer.download(other,{channelId,assetId:asset.id})).ok,false);
 }
 console.log('AUTHENTICATED PRIVATE DOWNLOAD, EXACT BYTES, SAFE HEADERS, CROSS-TENANT DENIAL PASS');
 assert.equal((await enabled.customer.upload(user,img)).duplicate,true);
 const eicar=Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*','ascii');assert.equal(eicar.length,68);
 const rejected=await enabled.customer.upload(user,req('infect1',eicar,'text/plain','test.txt'));assert.equal(rejected.code,'media_malware_detected');
 const files=await readdir(ROOT);assert.equal(files.length,2);
 const count=await scope('a',()=>db.query('SELECT count(*)::int AS n FROM saas_media_assets'));assert.equal(count.rows[0].n,2);
 const failed=await enabled.customer.status(user,{requestId:'infect1'});assert.equal(failed.state,'failed');assert.equal(failed.code,'media_malware_detected');
 assert.equal((await db.query('SELECT * FROM saas_media_assets')).rows.length,0);
 console.log('REAL HARMLESS EICAR REJECT PASS: zero additional ciphertext/asset, denied request recorded, RLS no-scope returns zero');
 console.log('COMBINED DISPOSABLE MULTI-CONTAINER MEDIA ADMISSION ACCEPTANCE PASS, productionCertified=false');
}finally{await db.close()}
