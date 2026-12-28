import {createHmac} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {transaction} from '../core/store.js';
const allowed=new Set(['getMe','getWebhookInfo','setWebhook','getChat','getChatMember','getChatMemberCount','sendMessage','editMessageText','answerCallbackQuery','answerPreCheckoutQuery','sendInvoice']);
const operator='00000000-0000-0000-0000-000000000000'; // deployment actor, never an MFA principal
const lock="SELECT pg_advisory_xact_lock(hashtext('sendpost.saas.customer-bot.configuration'))";
const fail=()=>{throw Error('customer_bot_unavailable')};
const healthyCheckMs=180000,recoveryCheckMs=30000;
// Only these two read-only verification operations are eligible for a bounded
// transport/5xx retry. Do not retry webhook mutation or any outgoing message.
const transientHealth=e=>e?.message==='telegram_transport'&&(!Number.isInteger(e.httpStatus)||e.httpStatus>=200&&e.httpStatus<300||e.httpStatus>=500&&e.httpStatus<600)||e?.message==='telegram_rejected'&&Number.isInteger(e.httpStatus)&&e.httpStatus>=500&&e.httpStatus<600;
async function readHealth(call,method){
 if(!['getMe','getWebhookInfo'].includes(method))fail();
 try{return await call(method)}catch(e){if(!transientHealth(e))throw e;await pause(250);return call(method);}
}
export function telegramClient(token,fetcher=globalThis.fetch){
 if(!/^[1-9]\d{4,15}:[A-Za-z0-9_-]{30,100}$/.test(token))fail();
 return async function call(method,payload={}){
  if(!allowed.has(method))fail();
  let r,data;
  try{
   r=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',redirect:'error',cache:'no-store',
    headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(4500)});
   let bytes=0;const chunks=[];
   for await(const chunk of r.body){if((bytes+=chunk.length)>524288)fail();chunks.push(chunk)}
   data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }catch{throw Object.assign(Error('telegram_transport'),{httpStatus:Number.isInteger(r?.status)?r.status:null})}
  if(!r.ok||data?.ok!==true){
   if(method==='editMessageText'&&data?.error_code===400&&/message is not modified/i.test(data.description))return true;
   const code=Number.isInteger(data?.error_code)?data.error_code:r.status;
   const confirmedRejection=!r.ok&&data?.ok===false&&data.error_code===r.status&&r.status>=400&&r.status<500;
   const retry=data?.parameters?.retry_after;
   throw Object.assign(Error('telegram_rejected'),{status:code,httpStatus:r.status,retryAfter:Math.max(1,Math.min(3600,Number(retry)||1)),confirmedRejection,confirmedRetryAfter:confirmedRejection&&code===429&&Number.isSafeInteger(retry)&&retry>=1&&retry<=86400?retry:null});
  }
  return data.result;
 };
}
export function createConnection({pool,configuration,legacyBotId,masterKey,webhookSecret,origin,fetcher}){
 if(!configuration||!Buffer.isBuffer(masterKey)||masterKey.length!==32||!/^https:\/\/[a-z0-9.-]+$/.test(origin)||
 !/^[1-9]\d{4,15}$/.test(legacyBotId)||typeof webhookSecret!=='string'||!/^[A-Za-z0-9_-]{32,256}$/.test(webhookSecret)||
 new Set(webhookSecret).size<12||[masterKey.toString('hex'),masterKey.toString('base64url')].includes(webhookSecret))fail();
 const url=origin+'/subscription/telegram';
 const digest=createHmac('sha256',masterKey).update('sendpost.saas.customer-webhook.v1\0'+webhookSecret).digest('hex');
 async function resolve(){
  const cfg=await configuration.resolve();
  if(!cfg||cfg.botId===String(legacyBotId)||cfg.username?.toLowerCase()!=='post_airbot'||!cfg.token.startsWith(cfg.botId+':'))fail();
  return {...cfg,call:telegramClient(cfg.token,fetcher)};
 }
 async function current(db=pool,includeOffline=false){
  const row=(await db.query(`SELECT r.bot_id,r.config_revision,r.observation,r.pending,r.checked_at,r.last_error_at,extract(epoch from r.activated_at)::text AS release_epoch
    FROM saas_bot_release r JOIN saas_customer_bot_config c USING(singleton) JOIN saas_customer_bot_lifecycle l USING(singleton)
    WHERE r.enabled AND r.bot_id=c.bot_id AND c.revision=r.config_revision AND l.bot_id=c.bot_id AND l.config_revision=c.revision
    AND lower(c.username)='post_airbot' AND c.bot_id<>$1 AND l.state<>'suspended'
    AND r.expected_webhook=$2 AND r.secret_digest=$3 AND l.secret_digest=r.secret_digest AND l.expected_webhook=r.expected_webhook
    AND NOT EXISTS(SELECT 1 FROM saas_feature_flags WHERE name='customer_maintenance' AND enabled)`,[legacyBotId,url,digest])).rows[0];
  return row&&(includeOffline||row.observation==='exact')?row:null;
 }
 async function active(){
  const binding=await current();if(!binding)return null;
  const cfg=await resolve();
  return cfg.botId===binding.bot_id&&cfg.revision===binding.config_revision?{...cfg,releaseEpoch:binding.release_epoch}:null;
 }
 let syncDelay=healthyCheckMs;
 async function sync({activate=false,expectedRevision,expectedLifecycle,principal=null}={}){
  syncDelay=healthyCheckMs;
  // No network call on a fresh install, an owner's suspension, or a token rotation.
  if(!activate&&!await current(pool,true))return false;
  const cfg=await resolve();
  return transaction(pool,async db=>{
   await db.query(lock);
   const meta=(await db.query(`SELECT c.revision,c.bot_id,l.revision AS life,l.state FROM saas_customer_bot_config c
     JOIN saas_customer_bot_lifecycle l USING(singleton) WHERE c.singleton=1 AND l.bot_id=c.bot_id FOR UPDATE OF l`)).rows[0];
   if(!meta||meta.revision!==cfg.revision||meta.bot_id!==cfg.botId)fail();
   if(activate){
    if(meta.revision!==expectedRevision||meta.life!==expectedLifecycle||meta.state==='checking')fail();
    if(principal&&!(await db.query("SELECT 1 FROM saas_admins WHERE active AND role='super_admin' AND id=$1 FOR SHARE",[principal.id])).rowCount)fail();
   }else if(!await current(db,true))return false;
   const {call}=cfg;
   let info,observation='unavailable';
   try{
    const me=await readHealth(call,'getMe');
    if(me?.is_bot!==true||String(me.id)!==cfg.botId||me.username!==cfg.username)fail();
    info=await readHealth(call,'getWebhookInfo');
    if(info?.has_custom_certificate!==false||!['',url].includes(info.url)){observation='conflict';fail()}
    if(activate||info.url===''){
     if(await call('setWebhook',{url,secret_token:webhookSecret,drop_pending_updates:false,max_connections:4,
        allowed_updates:['message','callback_query','pre_checkout_query']})!==true)fail();
     info=await readHealth(call,'getWebhookInfo');
    }
    if(info?.url!==url||info.has_custom_certificate!==false||!Number.isSafeInteger(info.pending_update_count)||info.pending_update_count<0)fail();
    observation='exact';
   }catch(e){
    if(activate)fail();
    // Never serve an unverified binding. A sustained transient failure gets
    // a faster next verification; authoritative rejection remains fail-closed.
    if(e?.status===429&&e.confirmedRetryAfter)syncDelay=Math.max(healthyCheckMs,e.confirmedRetryAfter*1000);
    else if(transientHealth(e))syncDelay=recoveryCheckMs;
    await db.query("UPDATE saas_bot_release SET observation=$1,checked_at=now() WHERE singleton=1",[observation]);return false;
   }
   const pending=info.pending_update_count,lastError=info.last_error_date?new Date(info.last_error_date*1000):null;
   if(activate){
    const actor=principal?.id??operator;
    const state=pending?'webhook_backlog':lastError&&Date.now()-lastError.getTime()<1800000?'webhook_error':'ready_for_certification';
    await db.query(`UPDATE saas_customer_bot_lifecycle SET revision=revision+1,username=$1,config_revision=$2,expected_webhook=$3,
     secret_digest=$4,state=$5,operation_id=NULL,attempted_at=now(),checked_at=now(),lease_until=NULL,observed_webhook='exact',
     pending_updates=$6,last_error_at=$7,custom_certificate=false,checked_by=$8 WHERE singleton=1`,
     [cfg.username,cfg.revision,url,digest,state,pending,lastError,actor]);
    await db.query(`INSERT INTO saas_customer_bot_lifecycle_audit(actor_id,action,state,bot_id,config_revision,revision,created_at)
      VALUES($1,'verification_completed',$2,$3,$4,$5,now())`,[actor,state,cfg.botId,cfg.revision,meta.life+1]);
    await db.query(`INSERT INTO saas_bot_release(singleton,bot_id,config_revision,expected_webhook,secret_digest,enabled,observation)
      VALUES(1,$1,$2,$3,$4,true,'exact') ON CONFLICT(singleton) DO UPDATE SET bot_id=EXCLUDED.bot_id,config_revision=EXCLUDED.config_revision,
      expected_webhook=EXCLUDED.expected_webhook,secret_digest=EXCLUDED.secret_digest,enabled=true,activated_at=now()`,[cfg.botId,cfg.revision,url,digest]);
    await db.query("INSERT INTO saas_audit(actor_id,action,target_id) VALUES($1,'customer_bot.public_enabled',$2)",[principal?.id??'deployment',cfg.username]);
   }
   await db.query("UPDATE saas_bot_release SET observation='exact',checked_at=now(),pending=$1,last_error_at=$2 WHERE singleton=1",[pending,lastError]);
   return true;
  });
 }
 return {active,current,sync,origin,nextSyncDelay:()=>syncDelay};
}
