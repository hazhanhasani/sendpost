import {canAdmin} from '../admin/auth.js';
import {createHash} from 'node:crypto';
const provider='freemodel',DAY=86400000,MAX=1000000000000;
const one=async(c,sql,p=[])=>(await c.query(sql,p)).rows[0]??null;
const int=(x,min=1,max=MAX)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const exact=(x,fields)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const deny=code=>{throw Object.assign(Error(code),{code})};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const iso=x=>new Date(x).toISOString();
const dateText=x=>typeof x==='string'?x.slice(0,10):x instanceof Date?x.toISOString().slice(0,10):null;
const safeReference=x=>typeof x==='string'&&x===x.trim()&&x.length>=6&&x.length<=200&&!/[\x00-\x1f\x7f]/u.test(x)&&!/(?:bearer\s+|api[_ -]?key\s*[:=]|(?:sk|blu_live|blu_test)[-_][A-Za-z0-9_-]{12,})/i.test(x);
const validExpiry=(x,t)=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&iso(Date.parse(x+'T00:00:00Z')).slice(0,10)===x&&Date.parse(x+'T00:00:00Z')+DAY>t&&Date.parse(x+'T00:00:00Z')<=t+366*DAY;
export const lockAIRuntime=c=>c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.saas.commercial-provider:' || $1))",[provider]);
async function tx(pool,fn){const c=await pool.connect();try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}}
async function owner(c,p){if(!canAdmin(p,'system.write')||p.role!=='super_admin'||!uuid(p.id)||!await one(c,"SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role='super_admin' FOR SHARE",[p.id]))deny('permission_denied')}
const controlSql="SELECT a.*,EXISTS(SELECT 1 FROM saas_admins o WHERE o.id=a.approved_by AND o.active AND o.role='super_admin') AS approver_active FROM saas_commercial_ai_admission a WHERE provider_id='freemodel'";
const modelPair=list=>list.some(a=>a.roles.includes('writer')&&list.some(b=>a.id!==b.id&&b.roles.includes('editor')));
export function eligibleRuntimeModels(rows,catalog){
 if(!Array.isArray(catalog)||catalog.length>200)return [];
 const byId=new Map(catalog.map(x=>[x?.id,x]));
 return rows.filter(x=>{const official=byId.get(x.id),input=Number(x.iprice),output=Number(x.oprice);
  return x.enabled===true&&x.provider_id===provider&&Array.isArray(x.roles)&&x.roles.every(r=>['writer','editor'].includes(r))&&
   official?.type==='chat'&&int(official.contextWindow)&&int(official.inputMicrousdPerMillionTokens)&&int(official.outputMicrousdPerMillionTokens)&&
   int(input)&&int(output)&&input>=official.inputMicrousdPerMillionTokens&&output>=official.outputMicrousdPerMillionTokens;
 }).map(x=>({id:x.id,roles:x.roles,contextWindow:byId.get(x.id).contextWindow}));
}
async function bounds(c,when){
 const d=new Date(when),day=iso(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate())),month=iso(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1));
 const r=await one(c,`SELECT COALESCE(SUM(max_microusd) FILTER(WHERE resolved_at>=$1::timestamptz),0)::text AS daily,
  COALESCE(SUM(max_microusd),0)::text AS monthly FROM saas_commercial_ai_spend_bounds WHERE provider_id='freemodel' AND resolved_at>=$2::timestamptz`,[day,month]);
 return {daily:r.daily,monthly:r.monthly};
}
async function facts(c,when){
 const ctl=await one(c,controlSql);
 const cred=await one(c,"SELECT revision,state FROM saas_commercial_ai_credentials WHERE provider_id='freemodel'");
 const catalog=await one(c,"SELECT credential_revision,observed_at,models FROM saas_commercial_ai_catalog WHERE provider_id='freemodel'");
 const flags=Object.fromEntries((await c.query("SELECT name,enabled FROM saas_feature_flags WHERE name IN ('ai_inference','customer_maintenance')")).rows.map(x=>[x.name,x.enabled]));
 const models=(await c.query("SELECT id,provider_id,enabled,roles,input_microusd_per_million_tokens AS iprice,output_microusd_per_million_tokens AS oprice FROM saas_ai_models WHERE provider_id='freemodel' AND enabled ORDER BY id LIMIT 201")).rows;
 const observed=catalog?+new Date(catalog.observed_at):NaN,catalogReady=cred?.state==='configured'&&catalog?.credential_revision===cred.revision&&Number.isFinite(observed)&&observed<=when&&when-observed<=DAY;
 const eligible=catalogReady&&models.length<=200?eligibleRuntimeModels(models,catalog.models):[];
 const usage=await bounds(c,when);
 const approvalValid=ctl?.approver_active===true&&ctl?.credential_revision===cred?.revision&&!!ctl?.permission_reference&&validExpiry(dateText(ctl?.permission_expires_on),when);
 const affordable=int(Number(ctl?.daily_microusd))&&int(Number(ctl?.monthly_microusd))&&BigInt(usage.daily)<BigInt(ctl.daily_microusd)&&BigInt(usage.monthly)<BigInt(ctl.monthly_microusd);
 return {ctl,cred,catalog,flags,eligible,usage,catalogReady,approvalValid,affordable,modelPairReady:modelPair(eligible)};
}
function prerequisites(f){return f.cred?.state!=='configured'?'credential_missing':f.catalogReady!==true?'catalog_unavailable':!f.modelPairReady?'model_pair_unavailable':f.flags.customer_maintenance!==false?'maintenance':null}
/** Internal DB read. No key, tenant records, raw catalog or permission reference returned. */
export async function readAIRuntime(client,when=Date.now()){
 const f=await facts(client,when),c=f.ctl,prior=prerequisites(f);
 const authorizationBlock=prior??(!c?.active||f.flags.ai_inference!==true?'inactive':!f.approvalValid?'permission_required':null);
 const reason=authorizationBlock??(!f.affordable?'budget_exhausted':null);
 return {enabled:reason===null,authorized:authorizationBlock===null,reason:reason??'ready',revision:c?.revision??0,credentialRevision:f.cred?.revision??0,
  configured:f.cred?.state==='configured',requestedActive:c?.active===true,catalogReady:f.catalogReady===true,catalogObservedAt:f.catalog?iso(+new Date(f.catalog.observed_at)):null,
  modelPairReady:f.modelPairReady,eligibleModels:f.eligible,permissionRecorded:!!c?.permission_reference,permissionExpiresOn:dateText(c?.permission_expires_on),
  dailyMicrousd:Number(c?.daily_microusd)||null,monthlyMicrousd:Number(c?.monthly_microusd)||null,dailyBoundMicrousd:f.usage.daily,monthlyBoundMicrousd:f.usage.monthly};
}
export async function disableAIRuntimeForRotation(c){
 await c.query("UPDATE saas_commercial_ai_admission SET active=false,revision=revision+1,updated_at=now() WHERE provider_id='freemodel' AND active");
 await c.query("UPDATE saas_feature_flags SET enabled=false WHERE name='ai_inference'");
}
/** Called only inside the credential resolution transaction, after provider lock and exact tenant reservation checks. */
export async function claimAIRuntimeSpend(c,{state,tenantId,reservationId,amount,when}){
 if(state?.enabled!==true||!int(Number(amount))||BigInt(state.dailyBoundMicrousd)+BigInt(amount)>BigInt(state.dailyMicrousd)||
 BigInt(state.monthlyBoundMicrousd)+BigInt(amount)>BigInt(state.monthlyMicrousd))return false;
 const digest=createHash('sha256').update(JSON.stringify(['sendpost-ai-global-spend-v1',tenantId,reservationId])).digest('hex');
 return !!await one(c,"INSERT INTO saas_commercial_ai_spend_bounds(provider_id,reservation_digest,max_microusd,resolved_at) VALUES('freemodel',$1,$2,$3) ON CONFLICT DO NOTHING RETURNING reservation_digest",[digest,amount,iso(when)]);
}
export function createAIRuntimeAdmission(pool,{now=()=>Date.now()}={}){
 return {
  async status(principal){return tx(pool,async c=>{await owner(c,principal);return readAIRuntime(c,now())})},
  async mutate(principal,input){
   return tx(pool,async c=>{await owner(c,principal);await lockAIRuntime(c);const t=now(),f=await facts(c,t),revision=f.ctl?.revision;
    if(!int(input?.expectedRevision,0,2147483646)||revision!==input.expectedRevision)deny('revision_conflict');
    if(input.action==='deactivate'){
     if(!exact(input,['action','expectedRevision','confirm'])||input.confirm!==true)deny('explicit_confirmation_required');
     await c.query("UPDATE saas_commercial_ai_admission SET active=false,revision=revision+1,updated_at=$1 WHERE provider_id='freemodel'",[iso(t)]);
     await c.query("UPDATE saas_feature_flags SET enabled=false WHERE name='ai_inference'");
     await c.query("INSERT INTO saas_audit(actor_id,action,target_id) VALUES($1,'admin.ai_runtime.deactivate','freemodel')",[principal.id]);
    }else{
     if(!exact(input,['action','expectedRevision','expectedCredentialRevision','permissionReference','permissionExpiresOn','dailyMicrousd','monthlyMicrousd','confirmPermission','confirmSpend'])||input.action!=='activate'||input.confirmPermission!==true||input.confirmSpend!==true)deny('explicit_confirmation_required');
     if(!int(input.dailyMicrousd)||!int(input.monthlyMicrousd)||input.monthlyMicrousd<input.dailyMicrousd||!safeReference(input.permissionReference)||!validExpiry(input.permissionExpiresOn,t))deny('invalid_runtime_configuration');
     if(prerequisites(f))deny(prerequisites(f));
     if(input.expectedCredentialRevision!==f.cred.revision)deny('revision_conflict');
     if(BigInt(f.usage.daily)>=BigInt(input.dailyMicrousd)||BigInt(f.usage.monthly)>=BigInt(input.monthlyMicrousd))deny('budget_exhausted');
     await c.query("UPDATE saas_commercial_ai_admission SET active=true,revision=revision+1,credential_revision=$1,permission_reference=$2,permission_expires_on=$3,daily_microusd=$4,monthly_microusd=$5,approved_by=$6,updated_at=$7 WHERE provider_id='freemodel'",[f.cred.revision,input.permissionReference,input.permissionExpiresOn,input.dailyMicrousd,input.monthlyMicrousd,principal.id,iso(t)]);
     await c.query("UPDATE saas_feature_flags SET enabled=true WHERE name='ai_inference'");
     await c.query("INSERT INTO saas_audit(actor_id,action,target_id) VALUES($1,'admin.ai_runtime.activate','freemodel')",[principal.id]);
    }
    return readAIRuntime(c,t);
   })
  }
 };
}
