import {createHmac,randomUUID} from 'node:crypto';
import {isIP} from 'node:net';
import {canAdmin} from '../admin/auth.js';

const ttlMs=15*60000,leaseMs=30000,recentErrorMs=30*60000;
const path='/subscription/telegram',legacyName='aweneyjiyanbot';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validUuid=x=>typeof x==='string'&&x.length===36&&uuid.test(x);
const validId=x=>typeof x==='string'&&x===x.trim()&&/^[1-9]\d{4,15}$/.test(x)&&Number.isSafeInteger(Number(x));
const usernameValid=x=>typeof x==='string'&&x===x.trim()&&/^[A-Za-z0-9_]{5,32}$/.test(x);
const revisionValid=x=>Number.isSafeInteger(x)&&x>0&&x<2147483647;
const finalStates=new Set(['webhook_unregistered','webhook_conflict','webhook_backlog','webhook_error','ready_for_certification','identity_mismatch','provider_unavailable']);
const observations=new Set(['unknown','empty','exact','different']);
const tokenId=x=>{
 if(typeof x!=='string'||x!==x.trim()||x.length>117)return null;
 const [id,part,...extra]=x.split(':');return !extra.length&&validId(id)&&/^[A-Za-z0-9_-]{30,100}$/.test(part)?id:null;
};
const secretValid=x=>typeof x==='string'&&x===x.trim()&&/^[A-Za-z0-9_-]{32,256}$/.test(x)&&new Set(x).size>=12;
class LifecycleError extends Error{constructor(code){super(code);this.code=code}}
const fail=code=>{throw new LifecycleError(code)};
const sanitized=e=>e instanceof LifecycleError?e:new LifecycleError('bot_lifecycle_unavailable');
function expectedWebhook(origin){
 if(typeof origin!=='string'||origin!==origin.trim()||origin.length>253)fail('invalid_bot_lifecycle_configuration');
 try{
  const u=new URL(origin);
  if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password||u.port||!u.hostname.includes('.')||u.hostname.startsWith('[')||isIP(u.hostname)||
     /\.(?:local|localhost|localdomain|internal|test|invalid|onion|example|arpa|lan|home)$/i.test(u.hostname)||u.hostname.endsWith('.')||!u.hostname.split('.').every(p=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(p)))throw Error('origin');
  return origin+path;
 }catch{fail('invalid_bot_lifecycle_configuration')}
}
const timeValue=x=>x==null?null:new Date(x).getTime();
const iso=x=>{const t=timeValue(x);return Number.isFinite(t)?new Date(t).toISOString():null};
function validConfig(c){return c&&validId(c.botId)&&usernameValid(c.username)&&revisionValid(c.revision)}
const sameConfig=(a,b)=>validConfig(a)&&validConfig(b)&&a.botId===b.botId&&a.username===b.username&&a.revision===b.revision;
const sameBinding=(r,c,url,digest)=>!!r&&r.bot_id===c.botId&&r.username===c.username&&r.config_revision===c.revision&&r.expected_webhook===url&&r.secret_digest===digest;
async function boundedJSON(response,max=16384){
 if(!response?.ok||!response.body||Number(response.headers.get('content-length'))>max)throw Error('response');
 const reader=response.body.getReader(),chunks=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max)throw Error('response');chunks.push(Buffer.from(value))}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
/**
 * Observational readiness ONLY. No setWebhook/deleteWebhook, sendMessage,
 * getUpdates, BotFather, registration or public admission. The dedicated secret
 * is server-side; getWebhookInfo cannot verify the incoming header's value.
 */
export function createBotLifecycle(repo,{configuration,masterKey,legacyBotId,legacyUsername='AweneyJiyanBot',publicOrigin,webhookSecret,fetcher=globalThis.fetch,clock=()=>new Date(),
 authorizeMfa=p=>canAdmin(p,'system.write')&&p.role==='super_admin'}={}){
 const legacy=typeof legacyBotId==='number'?String(legacyBotId):legacyBotId,alias=typeof legacyUsername==='string'?legacyUsername.replace(/^@/,''):null,url=expectedWebhook(publicOrigin);
 if(typeof repo?.transaction!=='function'||typeof configuration?.resolve!=='function'||!Buffer.isBuffer(masterKey)||masterKey.length!==32||
    !validId(legacy)||!usernameValid(alias)||typeof fetcher!=='function'||typeof clock!=='function'||typeof authorizeMfa!=='function')fail('invalid_bot_lifecycle_configuration');
 // The master/session keys must never be repurposed as this dedicated secret.
 const dedicated=secretValid(webhookSecret)&&webhookSecret!==masterKey.toString('hex')&&webhookSecret!==masterKey.toString('base64url');
 const digest=dedicated?createHmac('sha256',masterKey).update('sendpost.saas.customer-webhook.v1\u0000'+webhookSecret).digest('hex'):null;
 const forbidden=(id,name)=>id===legacy||name?.toLowerCase()===legacyName||name?.toLowerCase()===alias.toLowerCase();
 function now(){const d=clock();if(!(d instanceof Date)||!Number.isFinite(d.getTime()))fail('bot_lifecycle_unavailable');return d}
 async function requireMfa(p,action){
  let ok=false;try{ok=p?.role==='super_admin'&&validUuid(p.id)&&await authorizeMfa(p,{action})===true}catch{}
  if(!ok)fail('permission_denied');
 }
 async function requireOwner(tx,p){if(await tx.isOwner(p.id)!==true)fail('permission_denied')}
 function requireConfig(c){if(!c)fail('bot_not_configured');if(!validConfig(c))fail('bot_lifecycle_unavailable');if(forbidden(c.botId,c.username))fail('legacy_bot_forbidden')}
 const metadata=(c,state,row=null)=>({
  configured:!!c,botId:c?.botId??null,username:c?.username??null,configRevision:c?.revision??null,
  state,expectedWebhook:url,secretConfigured:dedicated,observedWebhook:observations.has(row?.observed_webhook)?row.observed_webhook:'unknown',
  pendingUpdates:Number.isSafeInteger(row?.pending_updates)&&row.pending_updates>=0?row.pending_updates:null,
  lastErrorAt:iso(row?.last_error_at),customCertificate:typeof row?.custom_certificate==='boolean'?row.custom_certificate:null,
  attemptedAt:iso(row?.attempted_at),checkedAt:iso(row?.checked_at),
  checkExpiresAt:row?.checked_at&&Number.isFinite(timeValue(row.checked_at))?new Date(timeValue(row.checked_at)+ttlMs).toISOString():null,
  admissionEnabled:false,webhookRegistrationEnabled:false,certified:false
 });
 function currentStatus(c,row,time){
  if(!c)return metadata(null,'unconfigured');
  requireConfig(c);
  if(row?.state==='suspended'&&row.bot_id===c.botId)return metadata(c,'suspended',row);
  if(!dedicated)return metadata(c,'secret_missing');
  if(!sameBinding(row,c,url,digest))return metadata(c,'configured_unverified');
  if(row.state==='checking')return metadata(c,timeValue(row.lease_until)>time.getTime()?'checking':'verification_stale',row);
  const checked=timeValue(row.checked_at);
  if(!finalStates.has(row.state)||!Number.isFinite(checked)||checked>time.getTime()+60000||time.getTime()-checked>=ttlMs)return metadata(c,'verification_stale',row);
  return metadata(c,row.state,row);
 }
 function newRow(c,old,state,at,p,operationId=null){
  return {bot_id:c.botId,username:c.username,config_revision:c.revision,revision:(old?.revision??0)+1,
   expected_webhook:url,secret_digest:digest,state,operation_id:operationId,
   attempted_at:at,lease_until:operationId?new Date(at.getTime()+leaseMs):null,checked_at:null,
   observed_webhook:'unknown',pending_updates:null,last_error_at:null,custom_certificate:null,checked_by:p.id};
 }
 async function record(tx,row,expected,p,action,at){
  if(await tx.saveLifecycle(row,expected)!==true)fail('verification_stale');
  await tx.audit({actor_id:p.id,action,state:row.state,bot_id:row.bot_id,config_revision:row.config_revision,revision:row.revision,created_at:at});
 }
 function checkable(row,c,at){
  if(row?.state==='suspended'&&row.bot_id===c.botId)fail('bot_lifecycle_suspended');
  // A prior check for an older revision or secret is stale and does not block the new revision.
  if(sameBinding(row,c,url,digest)&&row.state==='checking'&&timeValue(row.lease_until)>at.getTime())fail('verification_in_progress');
 }
 async function resolve(c){
  let r;try{r=await configuration.resolve()}catch(error){if(error?.message==='legacy_bot_forbidden')fail('legacy_bot_forbidden');fail('bot_configuration_unavailable')}
  if(!sameConfig(c,r)||tokenId(r?.token)!==c.botId)fail('bot_configuration_unavailable');
  if(forbidden(r.botId,r.username))fail('legacy_bot_forbidden');
  return r.token;
 }
 async function telegram(token,method){
  if(!['getMe','getWebhookInfo'].includes(method))throw Error('method');
  // The token is only used on Telegram's official fixed HTTPS endpoint; never
  // return request URLs, provider descriptions or transport exception causes.
  const response=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{
   method:'POST',headers:{'content-type':'application/json'},body:'{}',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)
  });
  const result=await boundedJSON(response);
  if(result?.ok!==true||!result.result||typeof result.result!=='object'||Array.isArray(result.result))throw Error('provider');
  return result.result;
 }
 function identity(bot,c){return bot?.is_bot===true&&Number.isSafeInteger(bot.id)&&String(bot.id)===c.botId&&usernameValid(bot.username)&&bot.username===c.username&&!forbidden(String(bot.id),bot.username)}
 function webhookState(result,time){
  if(typeof result.url!=='string'||result.url.length>2048||!Number.isSafeInteger(result.pending_update_count)||result.pending_update_count<0||result.pending_update_count>2147483647||typeof result.has_custom_certificate!=='boolean')throw Error('provider');
  const observed=result.url===''?'empty':result.url===url?'exact':'different';
  let lastError=null;
  for(const name of ['last_error_date','last_synchronization_error_date']){
   const v=result[name];if(v===undefined)continue;
   if(!Number.isSafeInteger(v)||v<0||v*1000>time.getTime()+60000)throw Error('provider');
   if(v>0&&(!lastError||v*1000>lastError.getTime()))lastError=new Date(v*1000);
  }
  const metrics={observed_webhook:observed,pending_updates:result.pending_update_count,last_error_at:lastError,custom_certificate:result.has_custom_certificate};
  let state='ready_for_certification';
  if(observed==='empty')state='webhook_unregistered';
  else if(observed==='different')state='webhook_conflict';
  else if(result.has_custom_certificate||lastError&&time.getTime()-lastError.getTime()<=recentErrorMs||
          typeof result.last_error_message==='string'&&result.last_error_message&&!lastError)state='webhook_error';
  else if(result.pending_update_count>0)state='webhook_backlog';
  return {state,...metrics};
 }
 async function currentClaim(tx,p,c,started,at){
  await tx.lock();await requireOwner(tx,p);
  const latest=await tx.getConfiguration(),row=await tx.getLifecycle();
  return sameConfig(c,latest)&&sameBinding(row,c,url,digest)&&row.revision===started.revision&&row.operation_id===started.operation_id&&row.state==='checking'&&timeValue(row.lease_until)>at.getTime()?row:null;
 }
 return {
  async status({principal}={}){
   try{
    await requireMfa(principal,'status');
    return await repo.transaction(async tx=>{await requireOwner(tx,principal);const c=await tx.getConfiguration(),row=await tx.getLifecycle(),result=currentStatus(c,row,now());return {...result,pilotEnabled:!!(await tx.pilotActive?.(c,row,dedicated?createHmac('sha256',masterKey).update('sendpost.saas.customer-pilot.v1\0'+webhookSecret).digest('hex'):null))}});
   }catch(e){throw sanitized(e)}
  },
  async verify({principal,confirm}={}){
   try{
    await requireMfa(principal,'verify');if(confirm!==true)fail('explicit_confirmation_required');
    if(!dedicated)fail('dedicated_secret_required');
    const config=await repo.transaction(async tx=>{await tx.lock();await requireOwner(tx,principal);
     const c=await tx.getConfiguration();requireConfig(c);checkable(await tx.getLifecycle(),c,now());return c});
    const token=await resolve(config);
    const started=await repo.transaction(async tx=>{
     await tx.lock();await requireOwner(tx,principal);const c=await tx.getConfiguration();
     if(!sameConfig(config,c))fail('verification_stale');
     const old=await tx.getLifecycle(),at=now();checkable(old,c,at);
     const row=newRow(c,old,'checking',at,principal,randomUUID());
     await record(tx,row,old?.revision??0,principal,'verification_started',at);return row;
    });
    let outcome={state:'provider_unavailable',observed_webhook:'unknown',pending_updates:null,last_error_at:null,custom_certificate:null};
    let bot=null;
    try{bot=await telegram(token,'getMe')}catch{}
    if(bot!==null&&!identity(bot,config))outcome.state='identity_mismatch';
    else if(bot!==null){
     // If suspended, rotated or owner authorization changed while getMe was
     // pending, do not issue another external request.
     const still=await repo.transaction(tx=>currentClaim(tx,principal,config,started,now()));
     if(!still)return metadata(config,'verification_stale');
     try{outcome=webhookState(await telegram(token,'getWebhookInfo'),now())}catch{}
    }
    const result=await repo.transaction(async tx=>{
     const at=now(),row=await currentClaim(tx,principal,config,started,at);
     if(!row)return null;
     const final={...row,...outcome,revision:row.revision+1,operation_id:null,lease_until:null,checked_at:at};
     await record(tx,final,row.revision,principal,'verification_completed',at);return final;
    });
    return result?metadata(config,result.state,result):metadata(config,'verification_stale');
   }catch(e){throw sanitized(e)}
  },
  async suspend({principal,confirm}={}){
   try{
    await requireMfa(principal,'suspend');if(confirm!==true)fail('explicit_confirmation_required');
    return await repo.transaction(async tx=>{await tx.lock();await requireOwner(tx,principal);
     const c=await tx.getConfiguration();if(!c)return metadata(null,'unconfigured');requireConfig(c);
     await tx.revokePilot?.();
     const old=await tx.getLifecycle(),at=now();if(old?.state==='suspended'&&old.bot_id===c.botId)return metadata(c,'suspended',old);
     const row=newRow(c,old,'suspended',at,principal);await record(tx,row,old?.revision??0,principal,'suspended',at);
     return metadata(c,'suspended',row);
    });
   }catch(e){throw sanitized(e)}
  },
  // Deliberate hard stop. Neither a matching webhook URL, a healthy response
  // nor possession of a valid secret proves live ingress/cutover is certified.
  admissionAllowed(){return false},
  authorizeIngress(){return false}
 };
}
const columns='bot_id,username,config_revision,revision,expected_webhook,secret_digest,state,operation_id,attempted_at,lease_until,checked_at,observed_webhook,pending_updates,last_error_at,custom_certificate,checked_by';
/** Parameterized singleton repository sharing the existing credential advisory lock. */
export function createBotLifecycleRepository(pool){
 if(typeof pool?.connect!=='function')fail('invalid_bot_lifecycle_configuration');
 return {async transaction(fn){
  const c=await pool.connect();const q=(sql,p=[])=>c.query(sql,p),one=async(...args)=>(await q(...args)).rows[0]??null;
  try{
   await q('BEGIN');
   const tx={
    async isOwner(id){return !!await one("SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role='super_admin' FOR SHARE",[id])},
    lock:()=>q("SELECT pg_advisory_xact_lock(hashtext('sendpost.saas.customer-bot.configuration'))"),
    getConfiguration:()=>one('SELECT bot_id AS "botId",username,revision FROM saas_customer_bot_config WHERE singleton=1'),
    getLifecycle:()=>one('SELECT '+columns+' FROM saas_customer_bot_lifecycle WHERE singleton=1'),
    async pilotActive(c,row,digest){if(!c||!row||row.state!=='suspended'||!digest||!(await one("SELECT to_regclass('saas_customer_bot_pilot') AS t"))?.t)return false;return !!await one("SELECT 1 FROM saas_customer_bot_pilot p JOIN saas_admins a ON a.id=p.authorized_by AND a.active AND a.role='super_admin' WHERE p.singleton=1 AND p.enabled AND p.expires_at>now() AND p.bot_id=$1 AND p.config_revision=$2 AND p.suspended_revision=$3 AND p.secret_digest=$4",[c.botId,c.revision,row.revision,digest])},
    async revokePilot(){if((await one("SELECT to_regclass('saas_customer_bot_pilot') AS t"))?.t)await q('UPDATE saas_customer_bot_pilot SET enabled=false,revoked_at=now() WHERE singleton=1 AND enabled')},
    async saveLifecycle(r,expected){
     const result=await q(
      'INSERT INTO saas_customer_bot_lifecycle(singleton,'+columns+') VALUES(1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) '+
      'ON CONFLICT(singleton) DO UPDATE SET bot_id=EXCLUDED.bot_id,username=EXCLUDED.username,config_revision=EXCLUDED.config_revision,revision=EXCLUDED.revision,expected_webhook=EXCLUDED.expected_webhook,secret_digest=EXCLUDED.secret_digest,state=EXCLUDED.state,operation_id=EXCLUDED.operation_id,attempted_at=EXCLUDED.attempted_at,lease_until=EXCLUDED.lease_until,checked_at=EXCLUDED.checked_at,observed_webhook=EXCLUDED.observed_webhook,pending_updates=EXCLUDED.pending_updates,last_error_at=EXCLUDED.last_error_at,custom_certificate=EXCLUDED.custom_certificate,checked_by=EXCLUDED.checked_by '+
      'WHERE saas_customer_bot_lifecycle.revision=$17 AND EXCLUDED.revision=$17+1 RETURNING singleton',
      [r.bot_id,r.username,r.config_revision,r.revision,r.expected_webhook,r.secret_digest,r.state,r.operation_id,r.attempted_at,r.lease_until,r.checked_at,r.observed_webhook,r.pending_updates,r.last_error_at,r.custom_certificate,r.checked_by,expected]);
     return result.rowCount===1;
    },
    audit:r=>q('INSERT INTO saas_customer_bot_lifecycle_audit(actor_id,action,state,bot_id,config_revision,revision,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[r.actor_id,r.action,r.state,r.bot_id,r.config_revision,r.revision,r.created_at])
   };
   const value=await fn(tx);await q('COMMIT');return value;
  }catch(e){await q('ROLLBACK').catch(()=>{});throw e}finally{c.release()}
 }};
}
