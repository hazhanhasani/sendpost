import {randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {open,lstat,realpath} from 'node:fs/promises';
import {deflateSync} from 'node:zlib';
import {createPrivateMediaStorage} from './index.js';
import {createMediaQuarantine,inspectQuarantined} from './quarantine.js';
import {createMediaSidecarAdapters} from './sidecar/protocol.js';
import {createMediaAdmission} from './admission.js';
import {inspectMediaLaunchReadiness} from './launch-readiness.js';
import {canAdmin} from '../admin/auth.js';
import {transaction,tenantTransaction} from '../core/store.js';
import {createMediaHttpBridge} from '../core/media-http.js';
const ROOT='/var/lib/sendpost/media',CONFIG='/run/secrets/commercial_media_config',MASTER='/run/secrets/commercial_media_key',SOCKET='/run/sendpost-media/scanner.sock',AUTH='/run/sendpost-media-auth/sendpost_media_hmac';
const MiB=1048576,GiB=1024*MiB,DAY=86400000;
const types=['image/png','audio/wav','text/plain'];
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(x);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const fail=()=>({ok:false,code:'media_not_available'});
const deny=(status,code)=>({status,body:{error:code}});
const disabled=()=>({enabled:false,items:[],code:'media_storage_unavailable'});
const one=async(c,s,p=[])=> (await c.query(s,p)).rows[0]??null;
const userOK=u=>u&&typeof u.tenantId==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(u.tenantId)&&typeof u.id==='string'&&/^[1-9]\d{0,15}$/.test(u.id)&&['customer','channel_manager'].includes(u.role);
const backupOK=(c,now)=>iso(c.backupRestoreVerifiedAt)&&Date.parse(c.backupRestoreVerifiedAt)<=now&&Date.parse(c.backupRestoreVerifiedAt)>=now-30*DAY&&/^[a-f0-9]{64}$/.test(c.backupRestoreEvidenceSha256)&&!/^(.)\1{63}$/.test(c.backupRestoreEvidenceSha256);
/** Host-held opt-in only. Version 1 staging preparation is intentionally incompatible. */
export function parseMediaRuntimeConfig(c,now=Date.now()){
 const keys=['version','admissionEnabled','maxDiskBytes','minFreeBytes','maxFileBytes','maxTenantBytes','maxTenantAssets','backupRestoreVerifiedAt','backupRestoreEvidenceSha256','scannerVersion','decoderVersion','policy','budget'];
 if(!exact(c,keys)||c.version!==2||c.admissionEnabled!==true||!int(c.maxDiskBytes,MiB,4*GiB)||!int(c.minFreeBytes,8*GiB,32*GiB)||!int(c.maxFileBytes,1,MiB)||!int(c.maxTenantBytes,c.maxFileBytes,Math.min(c.maxDiskBytes,512*MiB))||!int(c.maxTenantAssets,1,1000)||!backupOK(c,now)||!label(c.scannerVersion)||!label(c.decoderVersion))throw Error('media_runtime_config');
 const p=c.policy,b=c.budget;createMediaQuarantine({policy:p});
 if(p.maxConcurrent!==1||p.maxFileBytes!==c.maxFileBytes||p.maxFrames!==1||p.maxPixels>4000000||p.maxDecodedPixels>4000000||p.maxDurationMs>5000||p.maxAudioSamples>480000||p.maxAudioChannels>2||p.maxSampleRate>48000||p.maxStreams!==1||p.maxTextChars>100000||p.maxDefinitionAgeMs>48*3600000||p.maxPages!==1||!exact(b,['maxFileBytes','requestTimeoutMs','handshakeTimeoutMs'])||b.maxFileBytes!==c.maxFileBytes||!int(b.requestTimeoutMs,1000,25000)||b.requestTimeoutMs>p.timeoutMs||!int(b.handshakeTimeoutMs,100,2000)||b.handshakeTimeoutMs>b.requestTimeoutMs)throw Error('media_runtime_policy');
 return structuredClone(c);
}
async function fixedRead(path,{size,max,mode,gid}){
 const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{
  const s=await f.stat(),before=await lstat(path);
  if(!s.isFile()||s.nlink!==1||s.uid!==0||(gid!==undefined&&s.gid!==gid)||(s.mode&0o7777)!==mode||before.ino!==s.ino||before.dev!==s.dev||await realpath(path)!==path||!int(s.size,1,max)||(size!==undefined&&s.size!==size))throw Error('media_runtime_secret');
  const data=Buffer.alloc(s.size+1),n=(await f.read(data,0,data.length,0)).bytesRead;if(n!==s.size)throw Error('media_runtime_secret');return data.subarray(0,n);
 }finally{await f.close()}
}
async function socketOK(){try{
 const parent=await lstat('/run/sendpost-media'),s=await lstat(SOCKET);
 return parent.isDirectory()&&!parent.isSymbolicLink()&&parent.uid===65534&&parent.gid===57051&&(parent.mode&0o7777)===0o750&&await realpath('/run/sendpost-media')==='/run/sendpost-media'&&s.isSocket()&&!s.isSymbolicLink()&&s.uid===65534&&s.gid===57051&&(s.mode&0o7777)===0o660;
 }catch{return false}}
/** Default path never writes or contacts sidecar unless a reviewed filesystem setup exists. */
export async function loadMediaCapabilities({clock=()=>Date.now()}={}){
 let master,auth;
 try{
  const raw=await fixedRead(CONFIG,{max:8192,mode:0o444}),c=parseMediaRuntimeConfig(JSON.parse(raw.toString('utf8')),clock());
  const probe=()=>inspectMediaLaunchReadiness({maxDiskBytes:c.maxDiskBytes,minFreeBytes:c.minFreeBytes,gate});
  let gate;
  const check=async()=>{if(!backupOK(c,clock())||!await socketOK())return false;const x=await probe();return x.volume.state==='observable'&&x.capacity.state==='reserve_observed'};
  if(!await check())return null;
  master=await fixedRead(MASTER,{max:65,mode:0o444});const hex=master.toString('ascii').trim();if(!/^[a-f0-9]{64}$/.test(hex))throw Error('media_runtime_secret');
  auth=await fixedRead(AUTH,{max:32,size:32,mode:0o440,gid:57051});const key=Buffer.from(hex,'hex');
  let storage;try{storage=await createPrivateMediaStorage({root:ROOT,masterKey:key,maxDiskBytes:c.maxDiskBytes,minFreeBytes:c.minFreeBytes})}finally{key.fill(0)}
  const adapters=createMediaSidecarAdapters({socketPath:SOCKET,key:auth,scannerVersion:c.scannerVersion,decoderVersion:c.decoderVersion,budget:c.budget});gate=createMediaQuarantine({...adapters,policy:c.policy,clock});
  return {storage,quarantine:gate,limits:{maxFileBytes:c.maxFileBytes,maxTenantBytes:c.maxTenantBytes,maxTenantAssets:c.maxTenantAssets},check,probe};
 }catch{return null}finally{master?.fill(0);auth?.fill(0)}
}
function crc(b){let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^0xffffffff)>>>0}
function chunk(type,data){const header=Buffer.alloc(8);header.writeUInt32BE(data.length);header.write(type,4);const f=Buffer.alloc(4);f.writeUInt32BE(crc(Buffer.concat([Buffer.from(type),data])));return Buffer.concat([header,data,f]);}
function png(){const h=Buffer.alloc(13);h.writeUInt32BE(1);h.writeUInt32BE(1,4);h[8]=8;h[9]=2;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(Buffer.from([0,5,10,20]))),chunk('IEND',Buffer.alloc(0))]);}
function wav(){const b=Buffer.alloc(44+1600);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(1600,40);return b;}
async function certify(pool,cap){
 // Synthetic fixtures only. No user metadata, remote files, publication or provider calls.
 for(const [bytes,mime,kind] of [[png(),'image/png','image'],[wav(),'audio/wav','audio'],[Buffer.from('synthetic benign'),'text/plain','document']])if(!(await inspectQuarantined(cap.quarantine,{bytes,mime,kind})).ok)throw Error('media_certification_failed');
 const eicar=Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*','ascii');
 if((await inspectQuarantined(cap.quarantine,{bytes:eicar,mime:'text/plain',kind:'document'})).code!=='media_malware_detected')throw Error('media_certification_failed');
 // Protect the same filesystem lock as actual admission. Remove only this known synthetic object.
 await transaction(pool,async c=>{
  await c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost-media-volume-v1'))");
  const bytes=Buffer.from('synthetic encrypted storage roundtrip'),r={tenantId:'runtime-certification',channelId:'runtime-test',actorId:'1',id:randomUUID(),mime:'text/plain',size:bytes.length};r.digest=cap.storage.digest(r,bytes);
  if(!await cap.check()||await cap.storage.put(r,bytes)!==true)throw Error('media_certification_failed');
  try{const b=await cap.storage.get(r);if(!Buffer.isBuffer(b)||!b.equals(bytes))throw Error('media_certification_failed');}finally{if(await cap.storage.remove(r)!==true)throw Error('media_certification_failed');}
 });
}
const allowedTypes=postTypes=>{if(!Array.isArray(postTypes))return [];return types.filter(t=>t==='image/png'?postTypes.some(x=>['image','album','mixed'].includes(x)):t==='audio/wav'?postTypes.some(x=>['audio','file'].includes(x)):postTypes.some(x=>['document','file'].includes(x)));};
/** Owner-controlled local process gate. Dependency injection only from trusted server/test code. */
export function createMediaRuntimeController(pool,{loadCapabilities=()=>loadMediaCapabilities(),clock=()=>Date.now()}={}){
 let state='disabled',cap=null,service=null,bridge=null,task=null,command=false,generation=0;
 const check=async()=>{try{return !!cap&&await cap.check()===true}catch{return false}};
 const flags=async c=>{const r=(await c.query("SELECT name,enabled FROM saas_feature_flags WHERE name IN ('media_upload','media_download')")).rows;return r.length===2&&r.every(x=>x.enabled===true)};
 async function owner(c,p){return canAdmin(p,'system.write')&&p.role==='super_admin'&&!!await one(c,"SELECT id FROM saas_admins WHERE id=$1 AND role='super_admin' AND active FOR SHARE",[p.id]);}
 async function setFlags(p,enabled,action){return transaction(pool,async c=>{if(!await owner(c,p))return false;const r=await c.query("UPDATE saas_feature_flags SET enabled=$1 WHERE name IN ('media_upload','media_download') RETURNING name",[enabled]);if(r.rows.length!==2)throw Error('media_control_unavailable');await c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES(NULL,$1,$2,\'media-admission\')',[p.id,'admin.media.'+action]);return true});}
 const effective=async()=>state==='enabled'&&await check();
 const invoke=(method)=>(async(u,input)=>await effective()?service.customer[method](u,input):fail());
 const customer={upload:invoke('upload'),status:invoke('status'),cancel:invoke('cancel'),download:invoke('download')};
 const controller={customer,
  async admin(p,method,input){
   if(!canAdmin(p,'system.write')||p.role!=='super_admin')return deny(403,'permission_denied');
   try{if(!await transaction(pool,c=>owner(c,p)))return deny(403,'permission_denied');
    if(method==='GET'){const configured=cap??await loadCapabilities(),enabled=await effective()&&await flags(pool);return {status:200,body:{state:state==='enabled'&&!enabled?'failed':state,configured:!!configured,enabled,maxFileBytes:configured?.limits.maxFileBytes??null,backupRestore:configured?'operator_attestation_present':'operator_review_required',publicationEnabled:false}};}
    if(method!=='POST'||!exact(input,['action','confirm'])||input.confirm!==true||!['verify','enable','disable'].includes(input.action))return deny(400,'invalid_request');
    if(command)return deny(409,'media_busy');command=true;
    try{
     if(input.action==='disable'){generation++;state='disabled';return await setFlags(p,false,'disable')?{status:200,body:{ok:true,state}}:deny(403,'permission_denied');}
     if(task)return deny(409,'media_busy');
     if(input.action==='verify'){
      state='disabled';if(!await setFlags(p,false,'verify'))return deny(403,'permission_denied');cap=await loadCapabilities();service=null;bridge=null;if(!await check()){state='failed';return deny(409,'media_setup_required');}
      state='testing';const token=++generation,checked=cap;
      task=certify(pool,checked).then(async()=>{if(token===generation)state=await check()?'verified':'failed'}).catch(()=>{if(token===generation)state='failed'}).finally(()=>{task=null;});
      return {status:200,body:{ok:true,state:'testing'}};
     }
     if(state!=='verified'||!await check())return deny(409,'media_certification_required');
     service=createMediaAdmission(pool,{storage:cap.storage,quarantine:cap.quarantine,limits:cap.limits,clock,uploadEnabled:true,downloadEnabled:true});bridge=createMediaHttpBridge({service:{customer},enabled:true,maxFileBytes:cap.limits.maxFileBytes});
     if(!await setFlags(p,true,'enable'))return deny(403,'permission_denied');state='enabled';return {status:200,body:{ok:true,state:'enabled'}};
    }finally{command=false;}
   }catch{return deny(503,'media_control_unavailable')}
  },
  async waitForCertification(){await task;},
  async readiness(){
   const x=cap?.probe?await cap.probe():await inspectMediaLaunchReadiness();
   const verified=['verified','enabled'].includes(state)&&await check();return {...x,scanner:verified?{state:'local_fixtures_verified'}:x.scanner,decoder:verified?{state:'local_fixtures_verified'}:x.decoder,admissionEnabled:await effective()&&await flags(pool),backupRestore:{state:cap?'operator_attestation_present':'production_unverified'},productionReady:false};
  },
  async bridge(request){return await effective()&&bridge?bridge(request):deny(503,'media_unavailable')},
  async customerStatus(u){
   if(!userOK(u)||!await effective())return disabled();
   try{return await tenantTransaction(pool,u.tenantId,async c=>{
    const member=await one(c,"SELECT 1 FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.role IN ('customer','channel_manager') AND NOT u.disabled AND NOT t.disabled",[u.tenantId,u.id]);
    if(!member||!await flags(c))return disabled();
    const s=await one(c,"SELECT limits FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL AND starts_at<=now() AND ends_at>now() ORDER BY starts_at DESC,id DESC LIMIT 1",[u.tenantId]);
    const m=s?.limits?.media,valid=m&&int(m.maxFileBytes,1,33554432)&&int(m.maxTenantBytes,m.maxFileBytes,Number.MAX_SAFE_INTEGER)&&int(m.maxTenantAssets,1,1000)&&int(s.limits.channels,1,Number.MAX_SAFE_INTEGER),supported=valid?allowedTypes(s.limits.postTypes):[];
    const channels=valid&&supported.length?(await c.query("SELECT id,title FROM (SELECT id,title,verified FROM saas_channels WHERE tenant_id=$1 ORDER BY created_at,id LIMIT $2) ch WHERE verified",[u.tenantId,Math.min(s.limits.channels,100)])).rows:[];
    const items=(await c.query("SELECT a.id,a.channel_id AS \"channelId\",a.filename,a.mime,a.kind,a.size_bytes::int AS size,a.rights,a.created_at AS \"createdAt\",(a.validation IS NOT NULL AND a.validation->>'validatedAt'>=$2 AND a.validation->>'definitionsUpdatedAt'>=$3 AND a.validation->>'validatedAt'<=$4) AS downloadable FROM saas_media_assets a JOIN saas_channels ch ON (ch.tenant_id,ch.id)=(a.tenant_id,a.channel_id) WHERE a.tenant_id=$1 AND ch.verified AND a.mime IN ('image/png','audio/wav','text/plain') AND a.size_bytes<=$5 ORDER BY a.created_at DESC,a.id LIMIT 100",[u.tenantId,new Date(clock()-DAY).toISOString(),new Date(clock()-7*DAY).toISOString(),new Date(clock()).toISOString(),cap.limits.maxFileBytes])).rows;
    return {enabled:true,uploadEnabled:channels.length>0,downloadEnabled:true,maxFileBytes:valid?Math.min(m.maxFileBytes,cap.limits.maxFileBytes):null,types:supported,channels,items,publicationEnabled:false};
   })}catch{return disabled()}
  }
 };return controller;
}
