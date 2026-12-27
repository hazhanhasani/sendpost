import {createHash,randomUUID} from 'node:crypto';
import {validateMedia} from './index.js';
import {inspectQuarantined} from './quarantine.js';
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const safeAsset=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const safeChannel=x=>typeof x==='string'&&/^-100\d{5,13}$/.test(x);
const safeActor=x=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x);
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const who=u=>u&&safeId(u.tenantId)&&safeActor(u.id)&&['customer','channel_manager'].includes(u.role)?{tenantId:u.tenantId,actorId:u.id}:null;
const validLimits=x=>x&&int(x.maxFileBytes,1,33554432)&&int(x.maxTenantBytes,x.maxFileBytes,Number.MAX_SAFE_INTEGER)&&int(x.maxTenantAssets,1,1000);
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const fingerprint=(s,f,d)=>hash([s.tenantId,s.channelId,s.actorId,f.filename,f.mime,f.kind,f.size,f.rights,f.evidence,d]);
const iso=n=>new Date(n).toISOString();
const one=async(c,sql,p=[])=>(await c.query(sql,p)).rows[0]??null;
const fail=code=>({ok:false,code});
const cols='tenant_id AS "tenantId",channel_id AS "channelId",id,filename,mime,kind,size_bytes AS size,digest,rights,validation,created_at AS "createdAt"';
const assetRow=r=>r?{...r,size:Number(r.size),createdAt:new Date(r.createdAt).toISOString()}:null;
const metadata=r=>({id:r.id,filename:r.filename,mime:r.mime,kind:r.kind,size:r.size,rights:r.rights,createdAt:r.createdAt});
const proofKeys=['scanner','scannerVersion','decoder','decoderVersion','definitionsUpdatedAt','validatedAt'];
const proofOK=(p,time)=>exact(p,proofKeys)&&proofKeys.slice(0,4).every(k=>typeof p[k]==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(p[k]))&&proofKeys.slice(4).every(k=>typeof p[k]==='string'&&Number.isFinite(Date.parse(p[k]))&&new Date(p[k]).toISOString()===p[k])&&p.definitionsUpdatedAt<=p.validatedAt&&Date.parse(p.validatedAt)<=time&&Date.parse(p.validatedAt)>=time-86400000&&Date.parse(p.definitionsUpdatedAt)>=time-7*86400000;
const uploadedType=(plan,kind)=>Array.isArray(plan?.postTypes)&&(plan.postTypes.includes(kind)||kind==='image'&&(plan.postTypes.includes('album')||plan.postTypes.includes('mixed'))||['audio','document'].includes(kind)&&plan.postTypes.includes('file'));
const safeCodes=new Set(['media_malware_detected','media_scan_unavailable','media_decode_unavailable','media_decode_rejected','media_validation_unavailable','media_validation_busy','media_validation_timeout','invalid_media']);
/** Server-only staged admission. Hand supplied bytes only; no external fetching.
 * Default false process gates + independent DB flags. Storage and quarantine
 * are trusted server capabilities, not request configuration. */
export function createMediaAdmission(pool,{storage,quarantine,limits,clock=()=>Date.now(),uploadEnabled=false,downloadEnabled=false,leaseMs=120000}={}){
 if(typeof pool?.connect!=='function'||!['digest','put','get','remove'].every(k=>typeof storage?.[k]==='function')||!validLimits(limits)||typeof clock!=='function'||typeof uploadEnabled!=='boolean'||typeof downloadEnabled!=='boolean'||!int(leaseMs,30000,600000))throw Error('invalid_media_admission');
 const tx=async(t,fn,shared=false)=>{const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('app.tenant_id',$1,true)",[t]);await c.query("SELECT "+(shared?'pg_advisory_xact_lock_shared':'pg_advisory_xact_lock')+"(hashtext('sendpost-media-volume-v1'))");const v=await fn(c);await c.query('COMMIT');return v}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}};
 const safe=async fn=>{try{return await fn()}catch{return fail('media_admission_unavailable')}};
 const flag=(c,n)=>one(c,"SELECT name FROM saas_feature_flags WHERE name=$1 AND enabled FOR SHARE",[n]);
 const member=(c,s)=>one(c,"SELECT ch.id FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id JOIN saas_channels ch ON ch.tenant_id=t.id AND ch.id=$2 WHERE t.id=$1 AND u.id=$3 AND NOT u.disabled AND NOT t.disabled AND ch.verified AND m.role IN ('customer','channel_manager') FOR SHARE OF t,m,u,ch",[s.tenantId,s.channelId,s.actorId]);
 const request=(c,t,id)=>one(c,'SELECT * FROM saas_media_upload_requests WHERE tenant_id=$1 AND request_id=$2 FOR UPDATE',[t,id]);
 const asset=async(c,t,ch,id)=>assetRow(await one(c,'SELECT '+cols+' FROM saas_media_assets WHERE tenant_id=$1 AND channel_id=$2 AND id=$3 FOR SHARE',[t,ch,id]));
 const audit=(c,t,actor,action,target)=>c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[t,actor,action,target]);
 async function entitlement(c,s,file,time,expected=null){
  if(!await flag(c,'media_upload')||!await member(c,s))return null;
  const sub=await one(c,"SELECT id,limits FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL AND starts_at<=$2 AND ends_at>$2 ORDER BY starts_at DESC,id DESC LIMIT 1 FOR SHARE",[s.tenantId,iso(time)]);
  if(!sub||expected&&sub.id!==expected||!validLimits(sub.limits?.media)||!uploadedType(sub.limits,file.kind)||!int(sub.limits.channels,1,Number.MAX_SAFE_INTEGER))return null;
  if(!await one(c,'SELECT 1 FROM (SELECT id FROM saas_channels WHERE tenant_id=$1 ORDER BY created_at,id LIMIT $2) ch WHERE ch.id=$3',[s.tenantId,sub.limits.channels,s.channelId]))return null;
  const cap=Object.fromEntries(['maxFileBytes','maxTenantBytes','maxTenantAssets'].map(k=>[k,Math.min(limits[k],sub.limits.media[k])]));
  return file.size<=cap.maxFileBytes?{id:sub.id,cap}:null;
 }
 async function capacity(c,t,file,cap,exclude=null){
  const u=await one(c,"SELECT count(*)::int AS n,COALESCE(sum(size_bytes),0) AS bytes FROM saas_media_assets WHERE tenant_id=$1",[t]);
  const r=await one(c,"SELECT count(*)::int AS n,COALESCE(sum(size_bytes),0) AS bytes FROM saas_media_upload_requests WHERE tenant_id=$1 AND state IN ('reserved','writing','uncertain') AND ($2::text IS NULL OR request_id<>$2)",[t,exclude]);
  return u.n+r.n+1<=cap.maxTenantAssets&&BigInt(u.bytes)+BigInt(r.bytes)+BigInt(file.size)<=BigInt(cap.maxTenantBytes);
 }
 const terminal=(c,t,id,state,code,time)=>c.query("UPDATE saas_media_upload_requests SET state=$3,result_code=$4,updated_at=$5 WHERE tenant_id=$1 AND request_id=$2 AND state IN ('reserved','writing','uncertain')",[t,id,state,code,iso(time)]);
 async function response(c,r,duplicate=false){
  if(!r)return fail('media_request_unavailable');
  if(r.state==='completed'){const a=await asset(c,r.tenant_id,r.channel_id,r.asset_id);return a?{ok:true,state:'completed',duplicate,requestId:r.request_id,asset:metadata(a)}:fail('asset_unavailable')}
  return {ok:['reserved','writing'].includes(r.state),state:r.state,duplicate,requestId:r.request_id,...(r.result_code?{code:r.result_code}:{})};
 }
 async function reserve(s,input,file,digest,fp){
  return tx(s.tenantId,async c=>{const time=clock();
   if(!await member(c,s)||!await flag(c,'media_upload'))return fail('media_not_available');
   const old=await request(c,s.tenantId,input.requestId);
   if(old)return old.actor_id===s.actorId&&old.channel_id===s.channelId&&old.fingerprint===fp?response(c,old,true):fail('request_conflict');
   const plan=await entitlement(c,s,file,time);if(!plan)return fail('media_limit');
   // Expired scans never wrote to volume, so releasing reserved quota is safe.
   await c.query("UPDATE saas_media_upload_requests SET state='failed',result_code='reservation_expired',updated_at=$2 WHERE tenant_id=$1 AND state='reserved' AND lease_until<=$2",[s.tenantId,iso(time)]);
   const existing=await one(c,'SELECT id FROM saas_media_assets WHERE tenant_id=$1 AND channel_id=$2 AND digest=$3',[s.tenantId,s.channelId,digest]);
   if(existing)return fail('duplicate_asset'); // no scan bypass or metadata rewrite
   if(await one(c,"SELECT request_id FROM saas_media_upload_requests WHERE tenant_id=$1 AND channel_id=$2 AND digest=$3 AND state IN ('reserved','writing','uncertain')",[s.tenantId,s.channelId,digest]))return fail('media_already_pending');
   if(!await capacity(c,s.tenantId,file,plan.cap))return fail('media_limit');
   const id=randomUUID();
   await c.query("INSERT INTO saas_media_upload_requests(tenant_id,channel_id,request_id,actor_id,asset_id,digest,fingerprint,size_bytes,subscription_id,state,lease_until,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'reserved',$10,$11,$11)",[s.tenantId,s.channelId,input.requestId,s.actorId,id,digest,fp,file.size,plan.id,iso(time+leaseMs),iso(time)]);
   await audit(c,s.tenantId,s.actorId,'media_admission.reserve',id);
   return {ok:true,reserved:true,id,subscriptionId:plan.id};
  });
 }
 // Recovery after an error is conservative: confirm the committed row first;
 // only remove a known finished write, never an unknown in-flight write.
 async function recover(s,id,ownedWrite){
  return safe(()=>tx(s.tenantId,async c=>{const r=await request(c,s.tenantId,id);if(!r)return fail('media_request_unavailable');if(r.state==='completed')return response(c,r);
   if(r.state!=='writing')return response(c,r);
   if(await asset(c,s.tenantId,s.channelId,r.asset_id))return fail('media_admission_uncertain');
   if(ownedWrite){
    try{if(await storage.remove({id:r.asset_id})!==true)throw Error('remove_uncertain');await terminal(c,s.tenantId,id,'failed','write_rolled_back',clock());await audit(c,s.tenantId,s.actorId,'media_admission.cleanup',r.asset_id);return fail('media_write_failed')}catch{}
   }
   await terminal(c,s.tenantId,id,'uncertain','write_uncertain',clock());return fail('media_admission_uncertain');
  }));
 }
 return {
 customer:{
  async upload(user,input){
   const a=who(user);if(!uploadEnabled||!a||!exact(input,['requestId','channelId','bytes','filename','mime','consent','rights','evidence'])||!safeId(input.requestId)||!safeChannel(input.channelId))return fail('media_not_available');
   const s={...a,channelId:input.channelId};let file,digest,fp;
   try{file=validateMedia({...input,...s},limits);digest=storage.digest(s,file.bytes);if(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))throw Error('digest');fp=fingerprint(s,file,digest)}catch{return fail('invalid_media')}
   const r=await safe(()=>reserve(s,input,file,digest,fp));if(!r.reserved)return r;
   // Expensive scan occurs outside the database/volume lock. Quota is already held.
   let checked;try{checked=await inspectQuarantined(quarantine,file)}catch{checked=fail('media_validation_unavailable')}
   if(!checked.ok||!proofOK(checked.attestation,clock())){
    const code=safeCodes.has(checked.code)?checked.code:'media_validation_unavailable';
    await safe(()=>tx(s.tenantId,async c=>{const old=await request(c,s.tenantId,input.requestId);if(old?.state==='reserved')await terminal(c,s.tenantId,input.requestId,'failed',code,clock())}));return fail(code);
   }
   const begin=await safe(()=>tx(s.tenantId,async c=>{
    const time=clock(),old=await request(c,s.tenantId,input.requestId);if(!old||old.state!=='reserved'||old.asset_id!==r.id)return fail('reservation_unavailable');
    const plan=await entitlement(c,s,file,time,r.subscriptionId);
    if(!plan||Date.parse(old.lease_until)<=time||!proofOK(checked.attestation,time)||!await capacity(c,s.tenantId,file,plan.cap,input.requestId)){
     await terminal(c,s.tenantId,input.requestId,'failed','permission_or_quota_changed',time);return fail('media_not_available')
    }
    await c.query("UPDATE saas_media_upload_requests SET state='writing',lease_until=$3,updated_at=$4 WHERE tenant_id=$1 AND request_id=$2",[s.tenantId,input.requestId,iso(time+leaseMs),iso(time)]);
    return {ok:true};
   }));if(!begin.ok)return begin;
   let wrote=false;
   try{return await tx(s.tenantId,async c=>{
    const time=clock(),old=await request(c,s.tenantId,input.requestId);
    if(!old||old.state!=='writing'||old.asset_id!==r.id)return fail('reservation_unavailable');
    const plan=await entitlement(c,s,file,time,r.subscriptionId);
    if(!plan||Date.parse(old.lease_until)<=time||!proofOK(checked.attestation,time)||!await capacity(c,s.tenantId,file,plan.cap,input.requestId)||await one(c,'SELECT id FROM saas_media_assets WHERE tenant_id=$1 AND channel_id=$2 AND digest=$3',[s.tenantId,s.channelId,digest])){
     await terminal(c,s.tenantId,input.requestId,'failed','permission_or_quota_changed',time);return fail('media_not_available')
    }
    const record={...s,id:r.id,filename:file.filename,mime:file.mime,kind:file.kind,size:file.size,digest,rights:file.rights,evidence:file.evidence,validation:checked.attestation,createdAt:iso(time)};
    if(await storage.put(record,file.bytes)!==true){await terminal(c,s.tenantId,input.requestId,'failed','media_storage_limit',time);return fail('media_storage_limit')}
    wrote=true;
    const bytes=await storage.get(record);if(!Buffer.isBuffer(bytes)||bytes.length!==file.size||storage.digest(s,bytes)!==digest)throw Error('media_storage_verification');
    // Keep permission checks after I/O: lease can expire while encrypted write/read-back runs.
    if(clock()>=Date.parse(old.lease_until)||!proofOK(checked.attestation,clock())||!await entitlement(c,s,file,clock(),r.subscriptionId))throw Error('media_permission_changed');
    const saved=assetRow(await one(c,'INSERT INTO saas_media_assets(tenant_id,channel_id,id,filename,mime,kind,size_bytes,digest,rights,consent_evidence,uploaded_by,created_at,validation) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb) RETURNING '+cols,[s.tenantId,s.channelId,r.id,file.filename,file.mime,file.kind,file.size,digest,file.rights,file.evidence,s.actorId,record.createdAt,JSON.stringify(checked.attestation)]));
    await terminal(c,s.tenantId,input.requestId,'completed',null,clock());await audit(c,s.tenantId,s.actorId,'media_admission.completed',r.id);
    return {ok:true,state:'completed',duplicate:false,requestId:input.requestId,asset:metadata(saved)};
   })}catch{return recover(s,input.requestId,wrote)}
  },
  async status(user,input){const a=who(user);if(!a||!exact(input,['requestId'])||!safeId(input.requestId))return fail('invalid_request');return safe(()=>tx(a.tenantId,async c=>{const r=await request(c,a.tenantId,input.requestId);return r&&r.actor_id===a.actorId&&await member(c,{...a,channelId:r.channel_id})?response(c,r,true):fail('media_request_unavailable')}))},
  async cancel(user,input){const a=who(user);if(!a||!exact(input,['requestId'])||!safeId(input.requestId))return fail('invalid_request');return safe(()=>tx(a.tenantId,async c=>{const r=await request(c,a.tenantId,input.requestId);if(!r||r.actor_id!==a.actorId||r.state!=='reserved'||!await member(c,{...a,channelId:r.channel_id}))return fail('media_request_unavailable');await terminal(c,a.tenantId,input.requestId,'cancelled','cancelled',clock());await audit(c,a.tenantId,a.actorId,'media_admission.cancel',r.asset_id);return {ok:true,state:'cancelled',requestId:r.request_id}}))},
  async download(user,input){
   const a=who(user);if(!downloadEnabled||!a||!exact(input,['channelId','assetId'])||!safeChannel(input.channelId)||!safeAsset(input.assetId))return fail('media_not_available');
   const s={...a,channelId:input.channelId};return safe(()=>tx(a.tenantId,async c=>{
    if(!await flag(c,'media_download')||!await member(c,s))return fail('media_not_available');
    const r=await asset(c,a.tenantId,s.channelId,input.assetId);if(!r||!proofOK(r.validation,clock()))return fail('media_not_available');
    const bytes=await storage.get(r);if(!Buffer.isBuffer(bytes)||bytes.length!==r.size||storage.digest(s,bytes)!==r.digest||!await flag(c,'media_download')||!await member(c,s))return fail('media_not_available');
    return {ok:true,asset:metadata(r),bytes,headers:{'content-type':'application/octet-stream','content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(r.filename).replace(/['()*]/g,x=>'%'+x.charCodeAt(0).toString(16).toUpperCase()),'content-length':String(bytes.length),'x-content-type-options':'nosniff','cache-control':'private, no-store'}};
   },true));
  }
 },
 maintenance:{
  async reconcile(tenantId,limit=20){if(!safeId(tenantId)||!int(limit,1,100))return fail('invalid_request');return safe(()=>tx(tenantId,async c=>{const r=await c.query("WITH expired AS (SELECT request_id FROM saas_media_upload_requests WHERE tenant_id=$1 AND state IN ('reserved','writing') AND lease_until<=$2 ORDER BY lease_until,request_id LIMIT $3 FOR UPDATE) UPDATE saas_media_upload_requests a SET state=CASE WHEN a.state='reserved' THEN 'failed' ELSE 'uncertain' END,result_code=CASE WHEN a.state='reserved' THEN 'reservation_expired' ELSE 'write_uncertain' END,updated_at=$2 FROM expired e WHERE a.tenant_id=$1 AND a.request_id=e.request_id RETURNING a.request_id",[tenantId,iso(clock()),limit]);return {ok:true,reconciled:r.rowCount}}))}
  // Ambiguous writes are not erased automatically: retain quota for explicit
  // offline operator verification. No customer-facing recovery endpoint.
 }
 };
}
