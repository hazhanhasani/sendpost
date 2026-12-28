import {createCipheriv,createDecipheriv,hkdfSync,randomBytes,createHash} from 'node:crypto';
import {canAdmin} from '../admin/auth.js';
import {verifiedAILimits,aiChannelWithinLimit} from './postgres.js';
import {boundAttemptId,modelFingerprint,validPhase} from './attempt-policy.js';
import {readAIRuntime,disableAIRuntimeForRotation,claimAIRuntimeSpend} from './runtime-admission.js';
import {validateScheduledDraft} from '../scheduling/scheduled-drafts.js';

const domain='sendpost-saas:commercial-ai-credential:v1';
const providerAllowed=x=>x==='freemodel'; // Only the compiled fixed-endpoint commercial transport is supported.
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const safeChannel=x=>typeof x==='string'&&/^-[1-9][0-9]{0,19}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const integer=(x,min,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const revision=x=>integer(x,0,2147483646);
const validSecret=x=>typeof x==='string'&&/^[\x21-\x7e]{8,512}$/.test(x);
const iso=x=>new Date(x).toISOString();
const timeValid=x=>integer(x,1)&&Number.isFinite(new Date(x).getTime());
const metadataColumns='provider_id,revision,state,created_at,updated_at,revoked_at';
class CredentialError extends Error{constructor(code){super(code);this.code=code;this.name='CredentialError'}}
const deny=code=>{throw new CredentialError(code)};
const sanitize=error=>error instanceof CredentialError?error:new CredentialError('credential_configuration_unavailable');
const one=async(c,sql,p=[])=>(await c.query(sql,p)).rows[0]??null;
const b64=x=>Buffer.from(x).toString('base64url');
function derived(masterKey){
 if(!Buffer.isBuffer(masterKey)||masterKey.length!==32)deny('invalid_credential_config');
 return Buffer.from(hkdfSync('sha256',masterKey,Buffer.alloc(0),Buffer.from(domain),32));
}
function decoded(x,n){
 if(typeof x!=='string'||!/^[A-Za-z0-9_-]+$/.test(x))throw Error('cipher');
 const b=Buffer.from(x,'base64url');if(b64(b)!==x||(n!==undefined&&b.length!==n))throw Error('cipher');return b;
}
const aad=(p,r)=>Buffer.from(JSON.stringify([domain,p,r]),'utf8');
function seal(key,provider,rev,secret){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
 cipher.setAAD(aad(provider,rev));
 const ct=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);
 return ['v1',b64(iv),b64(ct),b64(cipher.getAuthTag())].join('.');
}
function open(key,row){
 if(row.state!=='configured'||!providerAllowed(row.provider_id)||!integer(row.revision,1,2147483647)||typeof row.encrypted_key!=='string'||row.encrypted_key.length>1024)throw Error('cipher');
 const a=row.encrypted_key.split('.');if(a.length!==4||a[0]!=='v1')throw Error('cipher');
 const bytes=decoded(a[2]);if(bytes.length<8||bytes.length>512)throw Error('cipher');
 const decipher=createDecipheriv('aes-256-gcm',key,decoded(a[1],12));decipher.setAAD(aad(row.provider_id,row.revision));decipher.setAuthTag(decoded(a[3],16));
 const plaintext=Buffer.concat([decipher.update(bytes),decipher.final()]);
 try{const result=plaintext.toString('utf8');if(!validSecret(result))throw Error('cipher');return result}finally{plaintext.fill(0)}
}
function metadata(provider,row){
 if(!row)return {providerId:provider,configured:false,revision:0,state:'unconfigured',verification:'not_verified'};
 if(row.provider_id!==provider||!integer(row.revision,1,2147483647)||!['configured','revoked'].includes(row.state))deny('credential_configuration_unavailable');
 return {providerId:provider,configured:row.state==='configured',revision:row.revision,state:row.state,verification:'unverified',
  createdAt:iso(row.created_at),updatedAt:iso(row.updated_at),revokedAt:row.revoked_at?iso(row.revoked_at):null};
}
async function tx(pool,fn,tenantId=null){
 const c=await pool.connect();try{await c.query('BEGIN');if(tenantId!==null)await c.query("SELECT set_config('app.tenant_id',$1,true)",[tenantId]);const r=await fn(c);await c.query('COMMIT');return r}
 catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}
}
function assertPrincipal(p){if(!canAdmin(p,'system.write')||p.role!=='super_admin'||!uuid(p.id))deny('permission_denied')}
async function requireOwner(c,p){assertPrincipal(p);if(!await one(c,"SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role='super_admin' FOR SHARE",[p.id]))deny('permission_denied')}
const lockProvider=(c,p)=>c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.saas.commercial-provider:' || $1))",[p]);
const lockTenant=(c,t)=>c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.ai:' || $1))",[t]);
const modelTypes=new Set(['chat','image','video','audio','embedding','rerank']);
const catalogueCaps=new Set(['streaming','tools','vision','reasoning','json_mode','web_search']);
const catalogueEndpoint='https://freemodel.in/v1/models';
// USD per 1K tokens -> integer microUSD per 1M; ceil, no inferred zero.
function priceMicrousd(x){
 if(typeof x==='number'){if(!Number.isFinite(x)||x<0)return null;x=String(x)}
 if(typeof x!=='string'||x.length>32)return null;
 const m=x.match(/^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d{1,2}))?$/);if(!m)return null;
 const exponent=Number(m[3]??0),fraction=m[2]??'';if(exponent<-20||exponent>20)return null;
 const n=BigInt(m[1]+fraction),power=9+exponent-fraction.length;
 const v=power>=0?n*10n**BigInt(power):(n+10n**BigInt(-power)-1n)/10n**BigInt(-power);
 return v<=1000000000000n?Number(v):null
}
export function validateProviderCatalog(payload){
 if(payload?.object!=='list'||!Array.isArray(payload.data)||payload.data.length>200)deny('catalog_invalid');
 const seen=new Set(),out=[];
 for(const raw of payload.data){
  if(!raw||!safeId(raw.id)||seen.has(raw.id))deny('catalog_invalid');seen.add(raw.id);
  const capabilities=Array.isArray(raw.capabilities)?[...new Set(raw.capabilities.filter(x=>catalogueCaps.has(x)))]:[];
  out.push({id:raw.id,type:modelTypes.has(raw.type)?raw.type:'other',contextWindow:integer(raw.context_window,1,100000000)?raw.context_window:null,
   inputMicrousdPerMillionTokens:priceMicrousd(raw.pricing?.input_per_1k),outputMicrousdPerMillionTokens:priceMicrousd(raw.pricing?.output_per_1k),capabilities});
 }
 return out
}
async function catalogJson(res){
 if(!res?.ok||!res.body||!String(res.headers?.get('content-type')||'').includes('application/json')||Number(res.headers.get('content-length'))>262144)deny('catalog_unavailable');
 const reader=res.body.getReader(),chunks=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>262144)deny('catalog_invalid');chunks.push(Buffer.from(value))}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
/** Only authenticated MFA owner methods belong behind the admin API. No resolver or raw key is exposed here. */
export function createCommercialCredentialAdmin(pool,{masterKey,now=()=>Date.now(),catalogFetcher}={}){
 if(typeof pool?.connect!=='function'||typeof now!=='function'||catalogFetcher!==undefined&&typeof catalogFetcher!=='function')deny('invalid_credential_config');
 const key=derived(masterKey);
 return {
  // Fixed read-only provider metadata; explicit owner request, no inference or auto-enabling.
  async inspectCatalog({principal,providerId,expectedRevision,confirm}={}){
   try{
    assertPrincipal(principal);if(!providerAllowed(providerId))deny('invalid_provider');
    if(confirm!==true)deny('dedicated_confirmation_required');if(!revision(expectedRevision)||expectedRevision<1)deny('invalid_credential');
    if(!catalogFetcher)deny('catalog_unavailable');
    let secret=await tx(pool,async c=>{await requireOwner(c,principal);await lockProvider(c,providerId);
     const row=await one(c,'SELECT provider_id,revision,state,encrypted_key FROM saas_commercial_ai_credentials WHERE provider_id=$1 FOR SHARE',[providerId]);
     if(row?.revision!==expectedRevision||row.state!=='configured')deny('revision_conflict');
     try{return open(key,row)}catch{deny('credential_configuration_unavailable')}
    });
    let models;
    try{const response=await catalogFetcher(catalogueEndpoint,{method:'GET',redirect:'error',headers:{Authorization:'Bearer '+secret,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(6000)});models=validateProviderCatalog(await catalogJson(response))}
    catch(e){if(e instanceof CredentialError)throw e;deny('catalog_unavailable')}
    finally{secret=null}
    await tx(pool,async c=>{await requireOwner(c,principal);await lockProvider(c,providerId);
     const row=await one(c,'SELECT revision,state FROM saas_commercial_ai_credentials WHERE provider_id=$1 FOR SHARE',[providerId]);if(row?.revision!==expectedRevision||row.state!=='configured')deny('revision_conflict');
     await c.query("INSERT INTO saas_commercial_ai_catalog(provider_id,credential_revision,observed_at,models) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(provider_id) DO UPDATE SET credential_revision=excluded.credential_revision,observed_at=excluded.observed_at,models=excluded.models",[providerId,expectedRevision,iso(now()),JSON.stringify(models)]);
     await c.query("INSERT INTO saas_audit(actor_id,action,target_id) VALUES($1,'admin.ai_catalog.inspect',$2)",[principal.id,providerId])
    });
    return {providerId,revision:expectedRevision,observedAt:iso(now()),catalogVerified:true,inferenceVerified:false,models};
   }catch(e){throw sanitize(e)}
  },
  // Read only the sanitized observation already stored; never contact provider or decrypt key.
  async readCatalog({principal,providerId}={}){
   try{
    assertPrincipal(principal);if(!providerAllowed(providerId))deny('invalid_provider');
    return await tx(pool,async c=>{await requireOwner(c,principal);await lockProvider(c,providerId);
     const row=await one(c,`SELECT q.revision,q.state,k.credential_revision,k.observed_at,k.models
      FROM saas_commercial_ai_credentials q LEFT JOIN saas_commercial_ai_catalog k ON k.provider_id=q.provider_id WHERE q.provider_id=$1 FOR SHARE OF q`,[providerId]);
     const observed=row?.observed_at?+new Date(row.observed_at):NaN,t=now(),rev=row?.revision??0;
     const empty={providerId,revision:rev,observedAt:null,catalogVerified:false,inferenceVerified:false,models:[]};
     if(row?.state!=='configured'||row.credential_revision!==rev||!Number.isFinite(observed)||observed>t||t-observed>86400000||!Array.isArray(row.models)||row.models.length>200)return empty;
     const seen=new Set(),models=[];
     for(const m of row.models){
      if(!safeId(m?.id)||seen.has(m.id))return empty;seen.add(m.id);
      models.push({id:m.id,type:modelTypes.has(m.type)?m.type:'other',contextWindow:integer(m.contextWindow,1,100000000)?m.contextWindow:null,
       inputMicrousdPerMillionTokens:integer(m.inputMicrousdPerMillionTokens,0,1e12)?m.inputMicrousdPerMillionTokens:null,
       outputMicrousdPerMillionTokens:integer(m.outputMicrousdPerMillionTokens,0,1e12)?m.outputMicrousdPerMillionTokens:null,
       capabilities:Array.isArray(m.capabilities)?[...new Set(m.capabilities.filter(x=>catalogueCaps.has(x)))]:[]});
     }
     return {...empty,observedAt:iso(observed),catalogVerified:true,models};
    });
   }catch(e){throw sanitize(e)}
  },
  async status({principal,providerId}={}){
   try{assertPrincipal(principal);if(!providerAllowed(providerId))deny('invalid_provider');
    return await tx(pool,async c=>{await requireOwner(c,principal);return metadata(providerId,await one(c,'SELECT '+metadataColumns+' FROM saas_commercial_ai_credentials WHERE provider_id=$1',[providerId]))});
   }catch(e){throw sanitize(e)}
  },
  async configure({principal,providerId,secret,expectedRevision,confirmDedicated}={}){
   try{
    assertPrincipal(principal);if(!providerAllowed(providerId))deny('invalid_provider');
    if(confirmDedicated!==true)deny('dedicated_confirmation_required');
    if(!validSecret(secret)||!revision(expectedRevision))deny('invalid_credential');
    return await tx(pool,async c=>{
     await requireOwner(c,principal);await lockProvider(c,providerId);
     const previous=await one(c,'SELECT '+metadataColumns+' FROM saas_commercial_ai_credentials WHERE provider_id=$1 FOR UPDATE',[providerId]);
     if((previous?.revision??0)!==expectedRevision)deny('revision_conflict');
     if(!timeValid(now()))deny('credential_configuration_unavailable');
     const at=iso(now()),rev=expectedRevision+1,encrypted=seal(key,providerId,rev,secret);
     const row=await one(c,`INSERT INTO saas_commercial_ai_credentials(provider_id,revision,state,encrypted_key,configured_by,created_at,updated_at,revoked_at)
      VALUES($1,$2,'configured',$3,$4,$5,$5,NULL)
      ON CONFLICT(provider_id) DO UPDATE SET revision=excluded.revision,state='configured',encrypted_key=excluded.encrypted_key,
       configured_by=excluded.configured_by,updated_at=excluded.updated_at,revoked_at=NULL
      WHERE saas_commercial_ai_credentials.revision+1=excluded.revision RETURNING ${metadataColumns}`,
      [providerId,rev,encrypted,principal.id,at]);
     if(!row)deny('revision_conflict');
     await c.query(`INSERT INTO saas_commercial_ai_credential_audit(provider_id,actor_id,action,revision,created_at)
      VALUES($1,$2,$3,$4,$5)`,[providerId,principal.id,previous?'rotated':'configured',rev,at]);
     await disableAIRuntimeForRotation(c);
     return metadata(providerId,row);
    });
   }catch(e){throw sanitize(e)}
  },
  async revoke({principal,providerId,expectedRevision}={}){
   try{
    assertPrincipal(principal);if(!providerAllowed(providerId))deny('invalid_provider');
    if(!revision(expectedRevision))deny('invalid_credential');
    return await tx(pool,async c=>{
     await requireOwner(c,principal);await lockProvider(c,providerId);
     const previous=await one(c,'SELECT '+metadataColumns+' FROM saas_commercial_ai_credentials WHERE provider_id=$1 FOR UPDATE',[providerId]);
     if((previous?.revision??0)!==expectedRevision)deny('revision_conflict');
     if(!previous||previous.state==='revoked')return metadata(providerId,previous);
     const at=iso(now()),rev=expectedRevision+1;
     const row=await one(c,`UPDATE saas_commercial_ai_credentials SET revision=$2,state='revoked',encrypted_key=NULL,
     configured_by=$3,updated_at=$4,revoked_at=$4 WHERE provider_id=$1 AND revision=$5 RETURNING ${metadataColumns}`,
     [providerId,rev,principal.id,at,expectedRevision]);
     if(!row)deny('revision_conflict');
     await c.query(`INSERT INTO saas_commercial_ai_credential_audit(provider_id,actor_id,action,revision,created_at)
      VALUES($1,$2,'revoked',$3,$4)`,[providerId,principal.id,rev,at]);
     await disableAIRuntimeForRotation(c);
     return metadata(providerId,row);
    })
   }catch(e){throw sanitize(e)}
  }
 };
}
const stable=x=>JSON.stringify(x===null||typeof x!=='object'?x:Array.isArray(x)?x.map(v=>JSON.parse(stable(v))):Object.fromEntries(Object.keys(x).sort().map(k=>[k,JSON.parse(stable(x[k]))])));
const hash=x=>createHash('sha256').update(stable(x)).digest('hex');
const cost=(n,p)=>(BigInt(n)*BigInt(p)+999999n)/1000000n;
const utcWindows=t=>{const d=new Date(t);return [iso(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate())),iso(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1))]};
async function quotaStillFits(c,t,ch,modelId,time,limits){
 const [day,month]=utcWindows(time);
 const tokens="CASE WHEN state IN ('uncertain','reserved') THEN max_tokens ELSE charged_tokens END";
 const dollars="CASE WHEN state IN ('uncertain','reserved') THEN max_microusd ELSE charged_microusd END";
 for(const scope of ['tenant','channel','model']){
  const where=scope==='tenant'?'TRUE':scope==='channel'?'channel_id=$2':'model_id=$3';
  const u=await one(c,`SELECT COALESCE(SUM(${tokens}) FILTER(WHERE created_at >= $4::timestamptz),0) AS day_tokens,
    COALESCE(SUM(${tokens}) FILTER(WHERE created_at >= $5::timestamptz),0) AS month_tokens,
    COALESCE(SUM(${dollars}) FILTER(WHERE created_at >= $4::timestamptz),0) AS day_cost,
    COALESCE(SUM(${dollars}) FILTER(WHERE created_at >= $5::timestamptz),0) AS month_cost,
    COUNT(*) FILTER(WHERE state='reserved') AS concurrent
    FROM saas_ai_reservations WHERE tenant_id=$1 AND $2::text IS NOT NULL AND $3::text IS NOT NULL AND (${where})
    AND (created_at >= $5::timestamptz OR state='reserved')`,[t,ch,modelId,day,month]);
  const a=limits[scope];
  if(BigInt(u.day_tokens)>BigInt(a.dailyTokens)||BigInt(u.month_tokens)>BigInt(a.monthlyTokens)||
   BigInt(u.day_cost)>BigInt(a.dailyMicrousd)||BigInt(u.month_cost)>BigInt(a.monthlyMicrousd)||BigInt(u.concurrent)>BigInt(a.concurrency))return false;
 }
 return true;
}
/** Commercial runtime only; no tenant BYOK or legacy fallbacks, no in-memory key cache. */
export function createCommercialCredentialRuntime(pool,{tenantId,masterKey,enabled=false,now=()=>Date.now(),maxReservationAgeMs=300000,connectionCurrent=undefined}={}){
 if(typeof pool?.connect!=='function'||!safeId(tenantId)||typeof now!=='function'||!integer(maxReservationAgeMs,1000,900000))deny('invalid_credential_config');
 const key=derived(masterKey);
 return {async resolveKey(arg){
  // This capability must be injected into the trusted gateway transport, never an HTTP endpoint.
  if(!enabled||arg?.tenantId!==tenantId||!safeChannel(arg.channelId)||![arg.jobId,arg.reservationId,arg.modelId].every(safeId)||
   !providerAllowed(arg.providerId)||!validPhase(arg.phase)||boundAttemptId(tenantId,arg.channelId,arg.jobId,arg.phase,arg.modelId,arg.modelConfig)!==arg.reservationId||!integer(arg.inputTokenBound,1,10000000)||!integer(arg.maxOutputTokens,16,4096))return null;
  try{return await tx(pool,async c=>{
   await lockTenant(c,tenantId);await lockProvider(c,arg.providerId);
   const t=now();if(!timeValid(t))return null;const time=iso(t);
   if(!await one(c,"SELECT name FROM saas_feature_flags WHERE name='ai_inference' AND enabled FOR SHARE"))return null;
   const active=await one(c,`SELECT id,limits FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL
    AND starts_at<=$2::timestamptz AND ends_at>$2::timestamptz ORDER BY starts_at DESC,id DESC LIMIT 1 FOR SHARE`,[tenantId,time]);
   const limits=verifiedAILimits(active?.limits);
   if(!limits||!await aiChannelWithinLimit(c,tenantId,arg.channelId,active.limits,true)||!limits.allowedModelIds.includes(arg.modelId)||!integer(limits.maxOutputTokens,16,4096)||arg.maxOutputTokens>limits.maxOutputTokens)return null;
   const r=await one(c,`SELECT res.max_tokens,res.max_microusd,res.created_at,m.input_microusd_per_million_tokens AS iprice,
    m.output_microusd_per_million_tokens AS oprice,m.id,m.provider_id,m.enabled,m.roles,m.priority,m.timeout_ms,d.id AS request_id,d.plan_hash,d.policy_snapshot,d.runtime_revision
    FROM saas_ai_reservations res
    JOIN saas_ai_claims claim ON claim.tenant_id=res.tenant_id AND claim.channel_id=res.channel_id AND claim.job_id=res.job_id
    JOIN saas_ai_models m ON m.id=res.model_id AND m.provider_id=res.provider_id
    JOIN saas_ai_draft_requests d ON d.tenant_id=res.tenant_id AND d.channel_id=res.channel_id AND d.job_id=res.job_id
    JOIN saas_tenants t ON t.id=res.tenant_id JOIN saas_channels ch ON ch.tenant_id=t.id AND ch.id=res.channel_id
    JOIN saas_members member ON member.tenant_id=t.id AND member.user_id=d.actor_id JOIN saas_users u ON u.id=member.user_id
    WHERE res.tenant_id=$1 AND res.channel_id=$2 AND res.job_id=$3 AND res.id=$4 AND res.model_id=$5 AND res.provider_id=$6
      AND res.state='reserved' AND res.created_at<=$7::timestamptz AND res.created_at>$8::timestamptz
      AND d.status='running' AND d.subscription_id=$9::uuid AND m.enabled AND NOT t.disabled AND ch.verified AND NOT ch.paused
      AND NOT u.disabled AND member.role IN ('customer','channel_manager')
      AND EXISTS(SELECT 1 FROM saas_feature_flags WHERE name='ai_inference' AND enabled) FOR SHARE OF res,m,d,t,ch,member,u`,
    [tenantId,arg.channelId,arg.jobId,arg.reservationId,arg.modelId,arg.providerId,time,iso(t-maxReservationAgeMs),active.id]);
   if(!r||!r.roles.includes(arg.phase)||modelFingerprint(r)!==arg.modelConfig||utcWindows(new Date(r.created_at).getTime())[0]!==utcWindows(t)[0]||hash(active.limits)!==r.plan_hash||!Array.isArray(r.policy_snapshot?.allowedModelIds)||!r.policy_snapshot.allowedModelIds.includes(arg.modelId)||
    r.policy_snapshot.maxOutputTokens!==arg.maxOutputTokens)return null;
   const inputPrice=Number(r.iprice),outputPrice=Number(r.oprice);
   // A commercial key is not a way to send unpriced work. Positive, current prices and actual input/output bounds must fit the reservation.
   if(!integer(inputPrice,1,1e12)||!integer(outputPrice,1,1e12)||
    BigInt(r.max_tokens)!==BigInt(arg.inputTokenBound)+BigInt(arg.maxOutputTokens)||
    BigInt(r.max_microusd)<cost(arg.inputTokenBound,inputPrice)+cost(arg.maxOutputTokens,outputPrice))return null;
   if(!await quotaStillFits(c,tenantId,arg.channelId,arg.modelId,t,limits))return null;
   const admission=await readAIRuntime(c,t),model=admission.eligibleModels.find(x=>x.id===arg.modelId);
   if(!admission.enabled||r.runtime_revision!==admission.revision||!model||arg.inputTokenBound+arg.maxOutputTokens>model.contextWindow)return null;
   if(!await validateScheduledDraft(c,{tenantId,requestId:r.request_id,aiRevision:r.runtime_revision,when:t,connectionCurrent}))return null;
   const credential=await one(c,`SELECT ${metadataColumns},encrypted_key FROM saas_commercial_ai_credentials
     WHERE provider_id=$1 AND state='configured' FOR SHARE`,[arg.providerId]);
   if(!credential)return null;
   // Validate authenticated ciphertext; no raw provider errors escape.
   const secret=open(key,credential);
   if(!await claimAIRuntimeSpend(c,{state:admission,tenantId,reservationId:arg.reservationId,amount:r.max_microusd,when:t}))return null;
   const used=await one(c,`INSERT INTO saas_commercial_ai_credential_uses(tenant_id,reservation_id,provider_id,credential_revision,resolved_at)
     VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING reservation_id`,
     [tenantId,arg.reservationId,arg.providerId,credential.revision,time]);
   if(!used)deny('credential_use_duplicate');return secret;
  },tenantId)}catch{return null}
 }};
}
