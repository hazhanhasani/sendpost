import {createCustomerBot} from '../bot/index.js';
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
export function createStagingBot({store,pool,repo,billing,token,content}){
 const customerStore={...store,
  async listPlans(userId){if(!await store.getCustomer(userId))return [];const plans=await repo.transaction(tx=>tx.listPlans());return plans.map(p=>({id:p.version_id,name:p.name,priceStars:p.amount,durationDays:p.duration_days}))},
  async activateChannel({userId,channelId,profile,planId}){
   const u=await store.getCustomer(userId);if(!u||!/^\-100\d{1,13}$/.test(channelId)||profile.mode!=='draft')return false;
   return tenantTransaction(pool,u.tenantId,async c=>{
    await c.query('SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[u.tenantId]);
    const sub=(await c.query('SELECT plan_version_id,limits FROM billing_subscriptions WHERE tenant_id=$1 AND starts_at<=now() AND ends_at>now() AND revoked_at IS NULL ORDER BY starts_at DESC LIMIT 1',[u.tenantId])).rows[0];
    if(!sub||sub.plan_version_id!==planId||!Number.isSafeInteger(sub.limits?.channels)||sub.limits.channels<1||!Array.isArray(profile.types)||!Array.isArray(sub.limits?.postTypes)||!profile.types.every(x=>sub.limits.postTypes.includes(x)))return false;
    const existing=(await c.query('SELECT id FROM saas_channels WHERE tenant_id=$1 AND id=$2',[u.tenantId,channelId])).rowCount;
    const used=(await c.query('SELECT count(*)::int AS count FROM saas_channels WHERE tenant_id=$1',[u.tenantId])).rows[0].count;
    if(!existing&&used>=sub.limits.channels)return false;
    try{const r=await c.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,publication_mode,profile) VALUES($1,$2,$3,true,true,'draft',$4) ON CONFLICT(tenant_id,id) DO UPDATE SET title=EXCLUDED.title,verified=true,paused=true,publication_mode='draft',profile=EXCLUDED.profile RETURNING id",[u.tenantId,channelId,String(profile.channelTitle||channelId).slice(0,200),JSON.stringify(profile)]);return r.rowCount===1}catch(e){if(e.code==='23505')return false;throw e}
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
