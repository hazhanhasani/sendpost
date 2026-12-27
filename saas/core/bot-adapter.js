import {createCustomerBot} from '../bot/index.js';
import {randomUUID} from 'node:crypto';
import {normalizeLegacyProfile} from '../profiles/policy.js';
import {normalizeOnboardingReference} from '../sources/references.js';
import {tenantTransaction} from './store.js';
const safeMethods=new Set(['getMe','getChat','getChatMember','sendMessage','editMessageText','answerCallbackQuery','sendInvoice','answerPreCheckoutQuery']);
export function createTelegramAdapter(token,{fetcher=fetch}={}){
 if(!/^\d{5,15}:[A-Za-z0-9_-]{16,100}$/.test(token))throw Error('invalid_bot_token');
 return {async call(method,payload){
  if(!safeMethods.has(method))throw Error('unsupported_telegram_method');
  const r=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(8000)});
  const data=await r.json();if(!r.ok||data.ok!==true)throw Error('telegram_request_failed');return data.result
 }}
}
export function createStagingBot({store,pool,repo,billing,token,content,profileService}){
 const getScope=async(userId,channelId)=>{const u=await store.getCustomer(userId);return u?{tenantId:u.tenantId,actorId:u.id,...(channelId?{channelId}:{})}:null};
 const customerStore={...store,
  async listProfiles(userId){const scope=await getScope(userId);return scope&&profileService?profileService.list(scope):[]},
  async getProfile(userId,channelId){const scope=await getScope(userId,channelId);return scope&&profileService?profileService.get(scope):null},
  async updateProfile({userId,channelId,expectedRevision,profile}){const scope=await getScope(userId,channelId);return scope&&profileService?profileService.update({...scope,expectedRevision,profile}):{ok:false,code:'profile_unavailable'}},

  async listPlans(userId){if(!await store.getCustomer(userId))return [];const plans=await repo.transaction(tx=>tx.listPlans());return plans.map(p=>({id:p.version_id,name:p.name,priceStars:p.amount,durationDays:p.duration_days}))},
  async activateChannel({userId,channelId,profile,planId}){
   const u=await store.getCustomer(userId);if(!u||!/^\-100\d{1,13}$/.test(channelId)||profile.mode!=='draft')return false;
   return tenantTransaction(pool,u.tenantId,async c=>{
    await c.query('SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[u.tenantId]);
    const sub=(await c.query('SELECT plan_version_id,limits FROM billing_subscriptions WHERE tenant_id=$1 AND starts_at<=now() AND ends_at>now() AND revoked_at IS NULL ORDER BY starts_at DESC LIMIT 1',[u.tenantId])).rows[0];
    if(!sub||sub.plan_version_id!==planId||!Number.isSafeInteger(sub.limits?.channels)||sub.limits.channels<1||!Array.isArray(profile.types)||!Array.isArray(sub.limits?.postTypes)||!profile.types.every(x=>sub.limits.postTypes.includes(x)))return false;
    const projection={...profile};delete projection.minChars;delete projection.maxChars;
    const canonical=normalizeLegacyProfile(projection,sub.limits);if(!canonical)return false;
    let refs=[];try{refs=(Array.isArray(profile.sources)?profile.sources:[]).slice(0,5).map(x=>normalizeOnboardingReference(x.reference))}catch{return false}
    const existing=(await c.query('SELECT id FROM saas_channels WHERE tenant_id=$1 AND id=$2',[u.tenantId,channelId])).rowCount;
    const used=(await c.query('SELECT count(*)::int AS count FROM saas_channels WHERE tenant_id=$1',[u.tenantId])).rows[0].count;
    if(!existing&&used>=sub.limits.channels)return false;
    try{const r=await c.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,publication_mode,profile) VALUES($1,$2,$3,true,true,'draft',$4) ON CONFLICT(tenant_id,id) DO UPDATE SET title=EXCLUDED.title,verified=true,profile=EXCLUDED.profile,profile_revision=saas_channels.profile_revision+1 RETURNING id",[u.tenantId,channelId,String(profile.channelTitle||channelId).slice(0,200),JSON.stringify(canonical)]);if(r.rowCount!==1)return false;for(const ref of refs)await c.query("INSERT INTO saas_sources(tenant_id,channel_id,id,kind,uri,permission,enabled) SELECT $1,$2,$3,$4,$5,'pending',false WHERE NOT EXISTS(SELECT 1 FROM saas_sources WHERE tenant_id=$1 AND channel_id=$2 AND kind=$4 AND uri=$5) AND (SELECT count(*) FROM saas_sources WHERE tenant_id=$1)<100",[u.tenantId,channelId,randomUUID(),ref.kind,ref.reference]);return true}catch(e){if(e.code==='23505')return false;throw e}
   })
  }
 };
 const adapter={
  // Paid checkout is deliberately disabled in this release. No live purchase,
  // even when a plan exists, pending full production financial certification.
  startCheckout:async()=>null,preCheckout:async()=>false,
  async successfulPayment({userId,payment}){const u=await store.getCustomer(userId);if(!u)return false;try{const result=await billing.successfulPayment({from:{id:userId},successful_payment:payment});return !!result}catch{return false}},
  async isEntitled({userId,planId}){const u=await store.getCustomer(userId);if(!u)return false;const active=await billing.entitlement(u.tenantId);return !!active&&active.plan_version_id===planId}
 };
 return createCustomerBot({store:customerStore,telegram:createTelegramAdapter(token),billing:adapter,content:content??{preview:async()=>null}})
}
