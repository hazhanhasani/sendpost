// A strictly time-limited, owner-authorized single-tester pilot. No public admission,
// payment, generation, channel activation, or publishing is possible here.
import {createHmac,timingSafeEqual} from 'node:crypto';
import {createCustomerBot} from './index.js';
const validId=x=>typeof x==='string'&&/^[1-9][0-9]{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
const validSecret=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(x);
const safeEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export const pilotDigest=(master,secret)=>createHmac('sha256',master).update('sendpost.saas.customer-pilot.v1\0'+secret).digest('hex');
const isPrivate=(message,from)=>from?.is_bot===false&&Number.isSafeInteger(from.id)&&from.id>0&&message?.chat?.type==='private'&&message.chat.id===from.id;
export function selectPilotTester(updates,minutes){
 if(!Array.isArray(updates)||!Array.isArray(minutes)||minutes.length!==3||!minutes.every(x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(x)))return null;
 const matches=new Map(),seen=new Set();
 for(const u of updates){
  const m=u?.message;if(!Number.isSafeInteger(u?.update_id)||seen.has(u.update_id)||m?.text!=='/start'||!isPrivate(m,m.from)||!Number.isSafeInteger(m.date)||m.date<0||m.date>4102444800)continue;
  seen.add(u.update_id);const id=String(m.from.id),minute=new Date(m.date*1000).toISOString().slice(0,16);
  if(!minutes.includes(minute))continue;if(!matches.has(id))matches.set(id,[]);matches.get(id).push(minute);
 }
 const requested=[...minutes].sort().join('|');
 const eligible=[...matches].filter(([id,m])=>validId(id)&&m.sort().join('|')===requested);
 return eligible.length===1?eligible[0][0]:null;
}
export function lookupPilot(pool,digest){
 return async()=>{const r=await pool.query(`SELECT p.tester_id AS "testerId",p.bot_id AS "botId",p.username,p.config_revision AS "configRevision"
 FROM saas_customer_bot_pilot p JOIN saas_customer_bot_config c ON c.singleton=p.singleton
 JOIN saas_customer_bot_lifecycle l ON l.singleton=p.singleton
 JOIN saas_admins a ON a.id=p.authorized_by AND a.active AND a.role='super_admin'
 WHERE p.singleton=1 AND p.enabled AND p.expires_at>now() AND p.secret_digest=$1
 AND c.bot_id=p.bot_id AND c.username=p.username AND c.revision=p.config_revision
 AND l.bot_id=p.bot_id AND l.revision=p.suspended_revision AND l.state='suspended'
 AND NOT EXISTS(SELECT 1 FROM saas_feature_flags WHERE enabled AND name IN ('customer_maintenance','customer_publish','live_billing','ai_inference','source_refresh','schedule_planning','media_publish','media_upload','media_download'))`,[digest]);return r.rows[0]??null};
}
async function providerJSON(res,max=65536){
 if(!res?.ok||!res.body||Number(res.headers.get('content-length'))>max)throw Error('pilot_provider_error');
 const reader=res.body.getReader(),chunks=[];let bytes=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>max)throw Error('pilot_provider_error');chunks.push(Buffer.from(value))}const x=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(x?.ok!==true)throw Error('pilot_provider_error');return x.result}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export function createCustomerPilot({store,lookup,resolve,legacyBotId,webhookSecret,fetcher=globalThis.fetch}){
 const matches=(a,b)=>!!a&&!!b&&a.botId===b.botId&&a.username===b.username&&a.configRevision===b.configRevision&&a.testerId===b.testerId;
 const methods=new Set(['getMe','getChat','getChatMember','sendMessage','editMessageText','answerCallbackQuery']);
 const blocked={startCheckout:async()=>null,isEntitled:async()=>false,preCheckout:async()=>false,successfulPayment:async()=>false};
 return {async handleUpdate(update,context={}){
  if(!validSecret(webhookSecret)||!safeEqual(context.webhookSecret,webhookSecret))return {status:'ignored'};
  const g=await lookup();if(!g||!validId(g.testerId)||g.botId===legacyBotId||g.username?.toLowerCase()==='aweneyjiyanbot')return {status:'pilot_unavailable'};
  const cb=update?.callback_query,m=update?.message,from=cb?.from??m?.from;
  if(!Number.isSafeInteger(update?.update_id)||update.update_id<0||update.pre_checkout_query||m?.successful_payment||m?.refunded_payment||!isPrivate(cb?.message??m,from)||String(from.id)!==g.testerId)return {status:'ignored'};
  if(cb&&String(cb.message?.from?.id)!==g.botId)return {status:'ignored'};
  const config=await resolve();
  if(!config||config.botId!==g.botId||config.username!==g.username||config.revision!==g.configRevision||!validId(config.botId)||!config.token?.startsWith(config.botId+':'))return {status:'pilot_unavailable'};
  const telegram={async call(method,payload){
    if(!methods.has(method)||!matches(g,await lookup()))throw Error('pilot_unavailable');
    const data={...payload};
    if(method==='sendMessage'||method==='editMessageText'){
      if(String(data.chat_id)!==g.testerId)throw Error('pilot_scope');
      data.text='🧪 TEST MODE · حالت آزمایشی · دۆخی تاقیکردنەوە\n'+String(data.text).slice(0,3900);
    }
    try{return await providerJSON(await fetcher('https://api.telegram.org/bot'+config.token+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)}))}
    catch{throw Error('pilot_provider_error')}
  }};
  // Actual wizard and persistent sessions, but no real subscription or channel mutation.
  const sandboxStore={...store,listPlans:async()=>[],activateChannel:async()=>false,
   getSection:async()=> '🧪 قابلیت‌های تجاری هنوز غیرفعال‌اند. / Commercial features are disabled.'};
  const bot=createCustomerBot({store:sandboxStore,telegram,billing:blocked,content:{preview:async()=>null}});
  return bot.handleUpdate(update,context);
 }};
}
export async function registerPilotWebhook({call,expected,secret}){
 if(!validSecret(secret)||typeof expected!=='string')return false;
 try{const u=new URL(expected);if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash||u.pathname!=='/subscription/telegram')return false}catch{return false}
 const before=await call('getWebhookInfo',{});
 if(!before||before.has_custom_certificate!==false||!['',expected].includes(before.url))return false;
 if(await call('setWebhook',{url:expected,secret_token:secret,drop_pending_updates:false,max_connections:1,allowed_updates:['message','callback_query']})!==true)return false;
 const after=await call('getWebhookInfo',{});
 return after?.url===expected&&after.has_custom_certificate===false;
}
