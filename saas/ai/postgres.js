import {decryptProviderKey,encryptProviderKey} from './gateway.js';
import {boundAttemptId,modelFingerprint,validPhase} from './attempt-policy.js';
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const safeChannel=x=>typeof x==='string'&&/^-?[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const int=(x,min=0)=>Number.isSafeInteger(x)&&x>=min;
const CAP_KEYS=['dailyTokens','monthlyTokens','dailyMicrousd','monthlyMicrousd','concurrency'];
const validCaps=x=>x&&CAP_KEYS.every(k=>int(x[k],1));
export function verifiedAILimits(limits){
 const a=limits?.ai;
 if(!a||!Array.isArray(a.allowedModelIds)||!a.allowedModelIds.length||a.allowedModelIds.length>100||
  !a.allowedModelIds.every(safeId)||!['tenant','channel','model'].every(k=>validCaps(a[k])))return null;
 return a;
}
async function tenantTx(pool,tenantId,fn){
 const c=await pool.connect();
 try{await c.query('BEGIN');await c.query("SELECT set_config('app.tenant_id',$1,true)",[tenantId]);const r=await fn(c);await c.query('COMMIT');return r}
 catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}
}
/** Same purchased-channel ordering as activeChannels: even paused/unverified
 * earlier records occupy slots. Never let a verified later record jump the cap. */
export async function aiEntitledChannels(c,tenantId,limits,lock=false){
 if(!int(limits?.channels,1)||!Array.isArray(limits.postTypes)||!limits.postTypes.includes('text'))return [];
 return (await c.query('SELECT id,verified,paused FROM saas_channels WHERE tenant_id=$1 ORDER BY created_at,id LIMIT $2'+(lock?' FOR SHARE':''),[tenantId,limits.channels])).rows;
}
export async function aiChannelWithinLimit(c,tenantId,channelId,limits,lock=false){
 return (await aiEntitledChannels(c,tenantId,limits,lock)).some(x=>x.id===channelId&&x.verified===true&&!x.paused);
}
async function entitlement(c,tenantId,channelId,time){
 const r=await c.query(`SELECT b.limits,b.starts_at FROM billing_subscriptions b JOIN saas_tenants t ON t.id=b.tenant_id
  JOIN saas_channels ch ON ch.tenant_id=t.id AND ch.id=$2
  WHERE b.tenant_id=$1 AND NOT t.disabled AND ch.verified AND NOT ch.paused
    AND b.revoked_at IS NULL AND b.starts_at <= $3::timestamptz AND b.ends_at > $3::timestamptz
    AND EXISTS(SELECT 1 FROM saas_feature_flags WHERE name='ai_inference' AND enabled)
  ORDER BY b.starts_at DESC,b.id DESC LIMIT 1 FOR SHARE OF b,ch,t`,[tenantId,channelId,time]);
 const plan=r.rows[0]?.limits,limits=verifiedAILimits(plan);
 if(!limits||!await aiChannelWithinLimit(c,tenantId,channelId,plan,true))return null;
 return limits?{...limits,startsAt:r.rows[0].starts_at}:null;
}
const utcWindows=t=>{
 const d=new Date(t),day=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate())).toISOString(),
 month=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)).toISOString();
 return {day,month};
};
const effectiveTokens="CASE WHEN state IN ('uncertain','reserved') THEN max_tokens ELSE charged_tokens END";
const effectiveCost="CASE WHEN state IN ('uncertain','reserved') THEN max_microusd ELSE charged_microusd END";
async function usage(c,tenantId,channelId,modelId,day,month,scope){
 const where=scope==='tenant'?'TRUE':scope==='channel'?'channel_id=$2':'model_id=$3';
 // Placeholders must all be typed even if scope does not use them in the filter.
 const r=await c.query(`SELECT
 COALESCE(SUM(${effectiveTokens}) FILTER(WHERE created_at >= $4::timestamptz),0) AS day_tokens,
 COALESCE(SUM(${effectiveTokens}) FILTER(WHERE created_at >= $5::timestamptz),0) AS month_tokens,
 COALESCE(SUM(${effectiveCost}) FILTER(WHERE created_at >= $4::timestamptz),0) AS day_cost,
 COALESCE(SUM(${effectiveCost}) FILTER(WHERE created_at >= $5::timestamptz),0) AS month_cost,
 COUNT(*) FILTER(WHERE state='reserved') AS concurrent
 FROM saas_ai_reservations WHERE tenant_id=$1 AND $2::text IS NOT NULL AND $3::text IS NOT NULL AND (${where})
 AND (created_at >= $5::timestamptz OR state='reserved')`,[tenantId,channelId,modelId,day,month]);
 return r.rows[0];
}
function within(u,caps,tokens,cost){
 const add=(prev,n,cap)=>BigInt(prev??0)+BigInt(n)<=BigInt(cap);
 return add(u.day_tokens,tokens,caps.dailyTokens)&&add(u.month_tokens,tokens,caps.monthlyTokens)
 &&add(u.day_cost,cost,caps.dailyMicrousd)&&add(u.month_cost,cost,caps.monthlyMicrousd)&&add(u.concurrent,1,caps.concurrency);
}
const lock=(c,t)=>c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.ai:' || $1))",[t]);
/** Trusted application binds each store to the authenticated tenant; RLS is defense in depth. */
export function createPgGatewayStores(pool,tenantId,{now=()=>Date.now(),masterKey}={}){
 if(!safeId(tenantId))throw new Error('invalid_tenant');
 const scoped=x=>x?.tenantId===tenantId;
 const tx=fn=>tenantTx(pool,tenantId,fn);
 const nowISO=()=>new Date(now()).toISOString();
 return {
  catalog:{async list(arg){
   if(!scoped(arg)||!safeChannel(arg.channelId))return [];
   return tx(async c=>{
    const a=await entitlement(c,tenantId,arg.channelId,nowISO());if(!a)return [];
    const r=await c.query(`SELECT id,provider_id AS "providerId",enabled,roles,priority,
      input_microusd_per_million_tokens AS "inputMicrousdPerMillionTokens",
      output_microusd_per_million_tokens AS "outputMicrousdPerMillionTokens",timeout_ms AS "timeoutMs"
      FROM saas_ai_models WHERE enabled AND id=ANY($1::text[]) ORDER BY priority,id`,[a.allowedModelIds]);
    return r.rows.map(m=>({...m,inputMicrousdPerMillionTokens:Number(m.inputMicrousdPerMillionTokens),outputMicrousdPerMillionTokens:Number(m.outputMicrousdPerMillionTokens)}))
   });
  }},
  state:{
   async claimJob(arg){
    if(!scoped(arg)||!safeChannel(arg.channelId)||!safeId(arg.jobId))return false;
    return tx(async c=>{
     const time=nowISO();if(!await entitlement(c,tenantId,arg.channelId,time))return false;
     return (await c.query('INSERT INTO saas_ai_claims(tenant_id,channel_id,job_id,created_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING job_id',[tenantId,arg.channelId,arg.jobId,time])).rows.length===1;
    })
   },
   async load(arg){
    if(!scoped(arg)||!safeId(arg.modelId)||!safeId(arg.providerId))return null;
    return tx(async c=>{
     const r=(await c.query('SELECT attempts,valid,last_state AS "lastState",latency_ms AS "latencyMs",cooldown_until AS "cooldownUntil" FROM saas_ai_stats WHERE tenant_id=$1 AND model_id=$2 AND provider_id=$3',[tenantId,arg.modelId,arg.providerId])).rows[0];
     return r?{...r,attempts:Number(r.attempts),valid:Number(r.valid),latencyMs:Number(r.latencyMs),cooldownUntil:Number(r.cooldownUntil)}:null;
    })
   },
   async record(arg){
    if(!scoped(arg)||!safeId(arg.modelId)||!safeId(arg.providerId)||!['valid','invalid','not_accepted','uncertain'].includes(arg.status)||!int(arg.latencyMs)||!int(arg.cooldownUntil))throw new Error('invalid_stat');
    return tx(async c=>{await c.query(`INSERT INTO saas_ai_stats(tenant_id,model_id,provider_id,attempts,valid,last_state,latency_ms,cooldown_until)
     VALUES($1,$2,$3,1,$4,$5,$6,$7) ON CONFLICT(tenant_id,model_id,provider_id) DO UPDATE SET
     attempts=saas_ai_stats.attempts+1,valid=saas_ai_stats.valid+excluded.valid,last_state=excluded.last_state,
     latency_ms=excluded.latency_ms,cooldown_until=GREATEST(saas_ai_stats.cooldown_until,excluded.cooldown_until)`,
     [tenantId,arg.modelId,arg.providerId,arg.status==='valid'?1:0,arg.status,arg.latencyMs,arg.cooldownUntil])})
   }
  },
  budget:{
   async reserve(arg){
    if(!scoped(arg)||!safeChannel(arg.channelId)||![arg.jobId,arg.attemptId,arg.modelId,arg.providerId].every(safeId)||!int(arg.maxTokens,1)||!int(arg.maxMicrousd))return {granted:false};
    return tx(async c=>{
     await lock(c,tenantId);
     const t=now(),time=new Date(t).toISOString(),a=await entitlement(c,tenantId,arg.channelId,time);
     if(!a||!a.allowedModelIds.includes(arg.modelId))return {granted:false};
     const current=(await c.query('SELECT id,provider_id,enabled,roles,priority,input_microusd_per_million_tokens,output_microusd_per_million_tokens,timeout_ms FROM saas_ai_models WHERE id=$1 AND provider_id=$2 AND enabled FOR SHARE',[arg.modelId,arg.providerId])).rows[0];
     if(!current)return {granted:false};
     if(arg.phase!==undefined||arg.modelConfig!==undefined){
      if(!validPhase(arg.phase)||!current.roles.includes(arg.phase)||modelFingerprint(current)!==arg.modelConfig||
      boundAttemptId(tenantId,arg.channelId,arg.jobId,arg.phase,arg.modelId,arg.modelConfig)!==arg.attemptId)return {granted:false};
     }else if(/^[0-9a-f]{64}$/.test(arg.attemptId))return {granted:false}; // Bound IDs require explicit phase and model fingerprint.
     // Legacy isolated stores may reserve without a phase; commercial key resolution always rejects such IDs.

     if(!(await c.query('SELECT 1 FROM saas_ai_claims WHERE tenant_id=$1 AND channel_id=$2 AND job_id=$3',[tenantId,arg.channelId,arg.jobId])).rows.length)return {granted:false};
     const {day,month}=utcWindows(t);
     // A monthly counter can reset in the middle of a paid term. Keep the same ceiling
     // across the purchased term as well, including unknown or outstanding charges.
     const start=new Date(a.startsAt).toISOString();
     for(const scope of ['tenant','channel','model']){
      const u=await usage(c,tenantId,arg.channelId,arg.modelId,day,month,scope);
      if(!within(u,a[scope],arg.maxTokens,arg.maxMicrousd))return {granted:false};
      if(start<month){
       const term=await usage(c,tenantId,arg.channelId,arg.modelId,day,start,scope);
       if(!within(term,a[scope],arg.maxTokens,arg.maxMicrousd))return {granted:false};
      }
     }
     const r=await c.query(`INSERT INTO saas_ai_reservations(tenant_id,id,channel_id,job_id,model_id,provider_id,created_at,max_tokens,max_microusd)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id`,
      [tenantId,arg.attemptId,arg.channelId,arg.jobId,arg.modelId,arg.providerId,time,arg.maxTokens,arg.maxMicrousd]);
     return r.rows.length?{granted:true,reservationId:r.rows[0].id}:{granted:false};
    })
   },
   async settle(arg){
    if(!safeId(arg?.reservationId)||!['released','charged','uncertain'].includes(arg.state))throw new Error('invalid_settlement');
    return tx(async c=>{
     await lock(c,tenantId);
     const r=(await c.query('SELECT state,max_tokens,max_microusd,charged_tokens,charged_microusd FROM saas_ai_reservations WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[tenantId,arg.reservationId])).rows[0];
     if(!r)throw new Error('reservation_not_found');
     let tokens=0,cost=0;
     if(arg.state==='uncertain'){tokens=Number(r.max_tokens);cost=Number(r.max_microusd)}
     if(arg.state==='charged'){
      if(!int(arg.usage?.inputTokens)||!int(arg.usage?.outputTokens)||!int(arg.actualMicrousd))throw new Error('invalid_usage');
      tokens=arg.usage.inputTokens+arg.usage.outputTokens;cost=arg.actualMicrousd;
      if(!int(tokens)||tokens>Number(r.max_tokens)||cost>Number(r.max_microusd))throw new Error('usage_exceeds_bound');
     }
     if(r.state!=='reserved'){
      if(r.state===arg.state&&Number(r.charged_tokens)===tokens&&Number(r.charged_microusd)===cost)return;
      throw new Error('already_settled');
     }
     await c.query(`UPDATE saas_ai_reservations SET state=$3,charged_tokens=$4,charged_microusd=$5,settled_at=$6
      WHERE tenant_id=$1 AND id=$2 AND state='reserved'`,[tenantId,arg.reservationId,arg.state,tokens,cost,nowISO()]);
    })
   }
  },
  keys:{
   async resolveKey(arg){
    if(!scoped(arg)||!safeId(arg.providerId)||!masterKey)return null;
    return tx(async c=>{
     const r=(await c.query('SELECT encrypted_key FROM saas_ai_provider_keys WHERE tenant_id=$1 AND provider_id=$2',[tenantId,arg.providerId])).rows[0];
     return r?decryptProviderKey(masterKey,{tenantId,providerId:arg.providerId},r.encrypted_key):null;
    })
   },
   // Server admin-only authorization must be checked before invoking this function.
   async saveKey({providerId,secret}){
    if(!safeId(providerId)||!masterKey)throw new Error('invalid_provider');
    const encrypted=encryptProviderKey(masterKey,{tenantId,providerId},secret);
    await tx(c=>c.query(`INSERT INTO saas_ai_provider_keys(tenant_id,provider_id,encrypted_key,updated_at)
      VALUES($1,$2,$3,$4) ON CONFLICT(tenant_id,provider_id) DO UPDATE SET encrypted_key=excluded.encrypted_key,updated_at=excluded.updated_at`,
      [tenantId,providerId,encrypted,nowISO()]));
   }
  }
 };
}
