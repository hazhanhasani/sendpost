import {lockBotDraftTenant} from './ai-draft-requests.js';
import {timingSafeEqual} from 'node:crypto';
import {transaction} from '../core/store.js';
import {createStagingBot} from '../core/bot-adapter.js';
import {createCustomerMenu} from './customer.js';
import {createProfileService} from '../profiles/service.js';
import {createProfileRepository} from '../profiles/postgres.js';
import {createReceiptRecovery,createReceiptInboxRepository} from '../billing/receipt-inbox.js';
import {createBillingRepository} from '../billing/postgres.js';
import {canAdmin} from '../admin/auth.js';

const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const allowedUser=u=>u?.is_bot===false&&Number.isSafeInteger(u.id)&&u.id>0&&u.id<=4503599627370495;
const throttle="local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n";
const retry=()=>{throw Error('bot_processing_unavailable')};
export function createPublicBot({pool,redis,accountWeb,connection,webhookSecret,repo,billing,refundService,starsRuntime,aiDraftEnabled=false}){
 const canReceive=async()=>!!await connection.current();
 const rate=async(name,max)=>{
  const n=await redis.eval(throttle,{keys:['saas:tg:'+name],arguments:[]});
  return Number.isSafeInteger(n)&&n<=max;
 };
 const recovery=cfg=>createReceiptRecovery(createReceiptInboxRepository(pool),{botId:cfg.botId,webhookSecret,billing:starsRuntime?.receiptBilling(cfg)??billing,refundService:starsRuntime?.receiptRefunds(cfg)??refundService,workerEnabled:true});
 async function handleUpdate(update,context={}){
  if(!same(context.webhookSecret,webhookSecret))retry();
  if(!Number.isSafeInteger(update?.update_id)||update.update_id<0)return {status:'ignored'};
  let cfg=await connection.active();
  if(!cfg){
   // During setWebhook Telegram may deliver before the activation transaction commits.
   await pool.query("SELECT pg_advisory_xact_lock_shared(hashtext('sendpost.saas.customer-bot.configuration'))");
   cfg=await connection.active();if(!cfg)retry();
  }
  const cb=update.callback_query,m=update.message,q=update.pre_checkout_query;
  if(q){
   if(!allowedUser(q.from)||typeof q.id!=='string')return {status:'ignored'};
   const ok=!!await starsRuntime?.preCheckout(cfg,q);
   await cfg.call('answerPreCheckoutQuery',{pre_checkout_query_id:q.id,ok,...(!ok?{error_message:'Stars checkout is currently unavailable or invalid.'}:{})});
   return {status:ok?'approved':'rejected'};
  }
  const who=cb?.from??m?.from,chat=cb?.message?.chat??m?.chat;
  if(!allowedUser(who)||chat?.type!=='private'||chat.id!==who.id||cb&&(m||String(cb.message?.from?.id)!==cfg.botId||!cb.message.from.is_bot))return {status:'ignored'};
  const user=String(who.id),uid=String(update.update_id);
  if(m?.successful_payment){
   const r=await recovery(cfg).acceptSuccessful({updateId:uid,userId:user,payment:m.successful_payment,secret:webhookSecret});
   return {status:({applied:'payment_recorded',review:'payment_review'})[r.status]??r.status};
  }
  if(!cb&&!m?.text&&m?.forward_origin?.type!=='channel')return {status:'ignored'};
  const start=/^\/start(?:@post_airbot)?(?:\s.*)?$/i.test(m?.text??'');
  if(!await rate('user:'+user,45)||!await rate('all',1200))return {status:'limited'};
  if(cb?.data?.endsWith(':register')&&(!await rate('signup:'+user,4)||!await rate('signup',100)))return {status:'limited'};
  return transaction(pool,async db=>{
   await db.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.tg.' || $1))",[user]);
   const binding=await connection.current(db);
   if(binding?.bot_id!==cfg.botId||binding.config_revision!==cfg.revision)retry();
   if((await db.query('SELECT 1 FROM saas_telegram_updates WHERE update_id=$1',[uid])).rowCount)return {status:'duplicate'};
   // The prepare service takes an exclusive tenant row lock. Acquire it before any
   // shared tenant lock, so two managers cannot deadlock upgrading share locks.
   if(aiDraftEnabled&&typeof cb?.data==='string'&&/^sp:[0-9]+:ai-confirm$/.test(cb.data))
    await lockBotDraftTenant(db,user);
   const existing=(await db.query(`SELECT u.disabled OR t.disabled OR m.role NOT IN ('customer','channel_manager') AS disabled
    FROM saas_users u JOIN saas_members m ON m.user_id=u.id JOIN saas_tenants t ON t.id=m.tenant_id WHERE u.id=$1 FOR SHARE OF u,t,m`,[user])).rows[0];
   if(existing?.disabled)return {status:'disabled'};
   const checkoutEnabled=!!await starsRuntime?.allowed(db,cfg);
   const store=createCustomerMenu(db,{checkoutEnabled,aiDraftEnabled});
   if(existing&&accountWeb&&/^\/login(?:@post_airbot)?\s*$/i.test(m?.text??'')){
    if(!await rate('login:'+user,3))return {status:'limited'};
    if(!await store.claimUpdate(uid))return {status:'duplicate'};
    await db.query("INSERT INTO saas_bot_replies(update_id,user_id,bot_id,method,body) VALUES($1,$2,$3,'sendMessage',$4)",
     [uid,user,cfg.botId,JSON.stringify({chat_id:who.id,webLogin:true})]);
    return {status:'handled'};
   }
   if(!existing&&!cb&&/^\/(menu|login)(?:@post_airbot)?\s*$/i.test(m?.text??'')){
    update={...update,message:{...m,text:'/start'}};
   }else if(!start&&!existing&&!cb&&!/^\/(paysupport|terms)/.test(m?.text??'')&&!await store.getSession(user))return {status:'ignored'};
   const scoped={scoped:db,query:db.query.bind(db)};
   let reply=null,invoice=null;
   const telegram={async call(method,body){
    if(method==='answerCallbackQuery'){
     try{await cfg.call(method,body)}catch{/* An expired callback must not discard the action. */}
     return true;
    }
    if(['getChat','getChatMember','getMe'].includes(method)){
     if(method==='getMe')return {id:Number(cfg.botId),username:cfg.username,is_bot:true};
     return cfg.call(method,body);
    }
    if(method==='sendInvoice'&&checkoutEnabled&&String(body.chat_id)===user&&!invoice){invoice=body;return true;}
    if(!['sendMessage','editMessageText'].includes(method)||String(body.chat_id)!==user||reply)retry();
    reply={method,body:{...body,link_preview_options:{is_disabled:true}}};return true;
   }};
   const bot=createStagingBot({store,pool:scoped,repo:checkoutEnabled?createBillingRepository(scoped):repo,billing:checkoutEnabled?starsRuntime.customer(db,cfg):billing,receiptRecovery:checkoutEnabled?recovery(cfg):undefined,checkoutEnabled,telegram,miniApp:connection.origin+'/subscription/miniapp/',
    profileService:createProfileService(createProfileRepository(scoped))});
   const result=await bot.handleUpdate(update,context);
   if(['conflict','render_error','busy'].includes(result.status))retry();
   if(invoice)await starsRuntime.queue(db,cfg,invoice);
   if(reply){
    const revision=reply.body.reply_markup?(await store.getSession(user))?.revision:null;
    if(revision){
     // A burst of /start messages after an outage needs one current keyboard.
     await db.query("UPDATE saas_bot_replies SET state='superseded',body=NULL,updated_at=now() WHERE user_id=$1 AND state='queued' AND session_revision IS NOT NULL",[user]);
    }
    const delayed=start&&m.date*1000<Date.now()-60000;
    await db.query(`INSERT INTO saas_bot_replies(update_id,user_id,bot_id,method,body,session_revision,due_at)
     VALUES($1,$2,$3,$4,$5,$6,now()+$7::int*interval '1 millisecond')`,
     [uid,user,cfg.botId,reply.method,JSON.stringify(reply.body),revision,delayed?1400:0]);
   }
   return result;
  });
 }
 async function deliver(){
  // Claim first. If the process disappears during sendMessage its outcome is ambiguous.
  // Never resend an ambiguous new message. A new /start recovers the saved screen.
  const row=(await pool.query(`UPDATE saas_bot_replies SET state='sending',attempts=attempts+1,updated_at=now()
    WHERE update_id=(SELECT update_id FROM saas_bot_replies WHERE state='queued' AND due_at<=now()
    ORDER BY due_at,update_id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`)).rows[0];
  if(!row)return false;
  const finish=async(state,delay=0,editFallback=false)=>pool.query(`UPDATE saas_bot_replies SET state=$2,updated_at=now(),
    due_at=now()+$3::int*interval '1 second',method=CASE WHEN $4 THEN 'sendMessage' ELSE method END,
    body=CASE WHEN $2<>'queued' THEN NULL WHEN $4 THEN body-'message_id' ELSE body END WHERE update_id=$1`,
    [row.update_id,state,delay,editFallback]);
  const cfg=await connection.active();
  if(!cfg){await finish('queued',10);return false}
  if(row.bot_id!==cfg.botId||String(row.body.chat_id)!==row.user_id){await finish('failed');return true}
  const stale=(await pool.query(`SELECT EXISTS(SELECT 1 FROM saas_bot_sessions WHERE user_id=$1 AND revision<>$2)
    OR EXISTS(SELECT 1 FROM saas_users u JOIN saas_members m ON m.user_id=u.id JOIN saas_tenants t ON t.id=m.tenant_id
      WHERE u.id=$1 AND (u.disabled OR t.disabled OR m.role NOT IN ('customer','channel_manager'))) AS stale`,[row.user_id,row.session_revision])).rows[0].stale;
  if(stale){await finish('superseded');return true}
  try{
   if(row.body.webLogin){
    const code=await accountWeb.issue(row.user_id);
    if(!code){await finish('failed');return true}
    const lang=(await pool.query('SELECT locale FROM saas_users WHERE id=$1',[row.user_id])).rows[0]?.locale;
    const prompt={ar:'رمز الدخول صالح لمرة واحدة خلال ثلاث دقائق. أدخله في صفحة SendPost الرسمية فقط ولا تشاركه مع أحد.',fa:'کد یک‌بارمصرف ورود به حساب SendPost تا ۳ دقیقه معتبر است. آن را فقط در صفحهٔ ورود رسمی وارد کنید و برای کسی نفرستید.',
     ckb:'کۆدی یەکجاری بۆ چوونەژوورەوەی SendPost بۆ ٣ خولەک کار دەکات. تەنها لە پەڕەی فەرمی بەکاری بهێنە و بۆ کەسی مەینێرە.',
     en:'Your single-use SendPost login code expires in 3 minutes. Enter it only on the official sign-in page. Never share this code.'};
    await cfg.call('sendMessage',{chat_id:row.body.chat_id,protect_content:true,parse_mode:'HTML',text:(prompt[lang]??prompt.en)+'\n\n<code>'+code+'</code>'});
   }else await cfg.call(row.method,row.body);
  }catch(e){
   const editing=row.method==='editMessageText';
   if(row.attempts<5&&(e.status===429||editing&&(!e.status||e.status>=500||e.status===400))){
    await finish('queued',e.retryAfter||2**row.attempts,editing&&e.status===400);return true;
   }
   await finish(!e.status||e.status>=500?'uncertain':'failed');return true;
  }
  await finish('sent');return true;
 }
 let flushing=false;
 async function drain(shouldStop=()=>false){
  if(flushing||shouldStop())return;flushing=true;
  try{for(let n=0;n<10&&!shouldStop()&&await deliver();n++){};if(starsRuntime&&!shouldStop())await starsRuntime.deliver()}
  finally{flushing=false}
 }
 let checking=false;
 async function maintain(shouldStop=()=>false){
  if(checking||shouldStop())return;checking=true;
  try{
   await pool.query(`UPDATE saas_bot_replies SET state=CASE WHEN method='editMessageText' AND attempts<5 THEN 'queued' ELSE 'uncertain' END,
    body=CASE WHEN method='editMessageText' AND attempts<5 THEN body END,updated_at=now()
    WHERE state='sending' AND updated_at<now()-interval '2 minutes'`);
   if(shouldStop())return;
   await connection.sync();
   if(shouldStop())return;
   const cfg=await connection.active();if(cfg&&!shouldStop())await recovery(cfg).tick();
  }finally{checking=false}
 }
 function start(){
  let stopped=false,health=null,healthTask=null,outTask=null;
  const flush=()=>{if(stopped||outTask)return;outTask=drain(()=>stopped).catch(()=>console.error('customer_bot_drain_failed')).finally(()=>{outTask=null;});};
  // Reschedule only after the previous verification completes. Normal health
  // polling stays at three minutes; recovery and provider backoff are bounded
  // by the connection state, and shutdown waits for existing work.
  const check=()=>{
   if(stopped||healthTask)return;
   healthTask=maintain(()=>stopped).catch(()=>console.error('customer_bot_maintain_failed')).finally(()=>{
    healthTask=null;
    if(!stopped)health=setTimeout(check,connection.nextSyncDelay?.()??180000);
   });
  };
  const out=setInterval(flush,500);check();
  return async()=>{stopped=true;clearInterval(out);clearTimeout(health);await Promise.allSettled([healthTask,outTask].filter(Boolean));};
 }
 const receipts={async acceptRefund({update,secret}){
  const cfg=await connection.active();if(!cfg)retry();
  return recovery(cfg).acceptRefund({update,secret});
 }};
 return {handleUpdate,start,drain,maintain,canReceive,receipts,token:async()=>(await connection.active())?.token};
}

export function publicLifecycle(lifecycle,connection,pool){
 const snapshot=async input=>{
  const status=await lifecycle.status(input);
  const binding=await connection.current(pool,true);
  const row=(await pool.query('SELECT revision FROM saas_customer_bot_lifecycle WHERE singleton=1')).rows[0];
  if(!row||status.username?.toLowerCase()!=='post_airbot')return status;
  const extra={lifecycleRevision:row.revision,publicAvailable:true};
  if(!binding)return {...status,...extra};
  const admitted=binding.observation==='exact';
  return {...status,...extra,state:admitted?'public_active':binding.observation==='conflict'?'webhook_conflict':'provider_unavailable',
   observedWebhook:admitted?'exact':binding.observation==='conflict'?'different':'unknown',checkedAt:binding.checked_at?.toISOString(),
   pendingUpdates:binding.pending,lastErrorAt:binding.last_error_at?.toISOString()??null,admissionEnabled:admitted};
 };
 return {...lifecycle,status:snapshot,async enable(input){
  if(!canAdmin(input.principal,'system.write')||input.principal.role!=='super_admin'||input.confirm!==true)throw Error('permission_denied');
  await connection.sync({activate:true,expectedRevision:input.configRevision,expectedLifecycle:input.lifecycleRevision,principal:input.principal});
  return snapshot(input);
 },async verify(input){
  await lifecycle.verify(input);await connection.sync();return snapshot(input);
 }};
}
