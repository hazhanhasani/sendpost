import {canAdmin} from '../admin/auth.js';
import {transaction} from '../core/store.js';
import {BillingError,createBillingService} from './service.js';
import {createBillingRepository} from './postgres.js';
const denied={status:403,body:{error:'permission_denied'}};
const invalid={status:400,body:{error:'invalid_request'}};
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const orderFrom=x=>typeof x==='string'&&x.startsWith('sp:')&&uuid.test(x.slice(3))?x.slice(3):null;
const configLock="SELECT pg_advisory_xact_lock_shared(hashtext('sendpost.saas.customer-bot.configuration'))";
const plansSQL="SELECT EXISTS(SELECT 1 FROM billing_plans p JOIN billing_plan_versions v ON v.id=p.current_version_id AND v.plan_id=p.id WHERE p.active AND v.stars_enabled AND v.currency='XTR' AND v.amount>0) AS priced";
const one=async(db,sql,args=[])=>(await db.query(sql,args)).rows[0]??null;
const scope=db=>({scoped:db,query:db.query.bind(db)});
const service=db=>createBillingService(createBillingRepository(scope(db)),{enabled:true,discountedOrdersEnabled:false});
function matches(row,cfg,binding){return row?.bot_id&&cfg?.botId===row.bot_id&&cfg.revision===row.config_revision&&binding?.bot_id===cfg.botId&&binding.config_revision===cfg.revision;}
export function createStarsRuntime({pool,connection,billing,refundService}){
 async function snapshot(db=pool,lock=false){
  if(lock)await db.query(configLock);
  const a=await one(db,'SELECT generation,bot_id,config_revision FROM billing_stars_admission WHERE singleton'+(lock?' FOR SHARE':''));
  if(!a)throw Error('stars_admission_unavailable');
  const current=await connection.current(db),priced=(await one(db,plansSQL))?.priced===true;
  return {a,current,priced,enabled:!!a.bot_id&&current?.bot_id===a.bot_id&&current.config_revision===a.config_revision&&priced};
 }
 async function permit(db,cfg){const s=await snapshot(db,true);return s.enabled&&matches(s.a,cfg,s.current)?s.a:null;}
 async function receiptBotMatches(botId,payload){
  const id=orderFrom(payload);
  if(!id)return false;
  const r=await one(pool,'SELECT bot_id FROM billing_stars_invoices WHERE order_id=$1',[id]);
  return !r||r.bot_id===botId; // Old, authenticated receipts remain recoverable.
 }
 return {
  async admin(principal,method,input){
   if(!canAdmin(principal,'system.write')||principal.role!=='super_admin')return denied;
   if(method==='POST'&&input?.action==='requestRefund'){
    if(!exact(input,['action','orderId','reason','confirm'])||!uuid.test(input.orderId)||!['customer_support','duplicate_purchase','service_issue','other'].includes(input.reason)||input.confirm!==true)return invalid;
    const payment=await one(pool,"SELECT charge_id FROM billing_payments WHERE order_id=$1 AND currency='XTR'",[input.orderId]);
    if(!payment)return {status:404,body:{error:'payment_not_found'}};
    // Internal request only. No outbound refund request and no entitlement or ledger mutation.
    const r=await refundService.requestRefund({principal,chargeId:payment.charge_id,reason:input.reason});
    return {status:200,body:{refundRequested:true,refundState:r.state,refundExecution:false}};
   }
   return transaction(pool,async db=>{
    if(!await one(db,"SELECT id FROM saas_admins WHERE id=$1 AND role='super_admin' AND active FOR SHARE",[principal.id]))return denied;
    await db.query(configLock);
    const a=await one(db,'SELECT generation,bot_id,config_revision FROM billing_stars_admission WHERE singleton FOR UPDATE');
    if(!a)throw Error('stars_admission_unavailable');
    const status=async()=>{const s=await snapshot(db);return {status:200,body:{enabled:s.enabled,configured:!!s.a.bot_id,generation:s.a.generation,configurationRevision:s.current?.config_revision??null,botReady:!!s.current,pricedPlan:s.priced,refundExecution:false}}};
    if(method==='GET')return status();
    if(method!=='POST'||!exact(input,['action','generation','configurationRevision','confirm'])||!['enable','disable'].includes(input.action)||input.confirm!==true||!Number.isSafeInteger(input.generation)||input.generation!==a.generation)return invalid;
    if(input.action==='enable'){
     const s=await snapshot(db);
     if(!s.current||!s.priced||input.configurationRevision!==s.current.config_revision)return {status:409,body:{error:'stars_not_ready'}};
     await db.query('UPDATE billing_stars_admission SET generation=generation+1,bot_id=$1,config_revision=$2 WHERE singleton',[s.current.bot_id,s.current.config_revision]);
    }else{
     await db.query('UPDATE billing_stars_admission SET generation=generation+1,bot_id=NULL,config_revision=NULL WHERE singleton');
    }
    await db.query("INSERT INTO saas_audit(actor_id,action,target_id) VALUES($1,$2,'telegram-stars')",[principal.id,'admin.stars.'+input.action]);
    return status();
   });
  },
  async allowed(db,cfg){return !!await permit(db,cfg)},
  // One transaction with the bot's idempotent update, menu revision and invoice intent.
  customer(db,cfg){
   const b=service(db);
   return {
    entitlement:b.entitlement,
    async createTelegramInvoice(args){
     const gate=await permit(db,cfg);if(!gate)return null;
     await db.query('SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[args.tenantId]);
     await db.query('SELECT id FROM saas_users WHERE id=$1 FOR UPDATE',[args.payerId]);
     const existing=await one(db,`SELECT o.id FROM billing_orders o JOIN billing_stars_invoices i ON i.order_id=o.id
      WHERE (o.tenant_id=$1 OR o.payer_id=$2) AND o.currency='XTR'
      AND (o.state='checkout' OR (o.state='pending' AND o.expires_at>now() AND i.state<>'failed')) LIMIT 1`,[args.tenantId,args.payerId]);
     if(existing)return null; // No blind resubmission or double payment while a live/ambiguous order exists.
     try{return await b.createTelegramInvoice(args)}catch(e){if(e instanceof BillingError&&e.code==='PLAN_UNAVAILABLE')return null;throw e}
    }
   };
  },
  async queue(db,cfg,body){
   const gate=await permit(db,cfg),id=orderFrom(body?.payload);if(!gate||!id)throw Error('stars_not_ready');
   const o=await one(db,"SELECT id,payer_id,amount,currency FROM billing_orders WHERE id=$1 AND state='pending'",[id]);
   if(!o||String(body.chat_id)!==o.payer_id||body.currency!=='XTR'||body.provider_token!==''||body.prices?.length!==1||body.prices[0].amount!==o.amount||o.currency!=='XTR')throw Error('invalid_invoice_binding');
   await db.query('INSERT INTO billing_stars_invoices(order_id,bot_id,config_revision,generation,body) VALUES($1,$2,$3,$4,$5)',[id,cfg.botId,cfg.revision,gate.generation,JSON.stringify(body)]);
  },
  async preCheckout(cfg,q){
   if(typeof q.id!=='string'||q.id.length<1||q.id.length>128||!orderFrom(q.invoice_payload))return false;
   try{return await transaction(pool,async db=>{
    const gate=await permit(db,cfg);if(!gate)return false;
    const r=await one(db,`SELECT i.bot_id,i.config_revision,i.generation,i.state,
     (p.active AND p.current_version_id=o.plan_version_id AND v.stars_enabled AND v.currency='XTR' AND v.amount=o.amount) AS current_price
     FROM billing_stars_invoices i JOIN billing_orders o ON o.id=i.order_id JOIN billing_plans p ON p.id=o.plan_id
     JOIN billing_plan_versions v ON v.id=o.plan_version_id AND v.plan_id=o.plan_id WHERE i.order_id=$1 FOR SHARE OF p`,[orderFrom(q.invoice_payload)]);
    if(!r||r.current_price!==true||r.bot_id!==cfg.botId||r.config_revision!==cfg.revision||r.generation!==gate.generation||!['sent','sending','uncertain'].includes(r.state))return false;
    return (await service(db).preCheckout(q)).ok===true;
   })}catch{return false;}
  },
  receiptBilling(cfg){return {...billing,async successfulPayment(message){
   if(!await receiptBotMatches(cfg.botId,message?.successful_payment?.invoice_payload))throw new BillingError('PAYMENT_MISMATCH');
   return billing.successfulPayment(message);
  }}},
  receiptRefunds(cfg){return {...refundService,async confirmTelegramRefund(input){
   if(!await receiptBotMatches(cfg.botId,input?.update?.message?.refunded_payment?.invoice_payload))throw Error('REFUND_BOT_MISMATCH');
   return refundService.confirmTelegramRefund(input);
  }}},
  async deliver(){
   // Recover abandoned ambiguous sends but never repeat them without an explicit provider rejection.
   await pool.query("UPDATE billing_stars_invoices SET state='uncertain',body=NULL,updated_at=now() WHERE state='sending' AND updated_at<now()-interval '2 minutes'");
   const cfg=await connection.active();
   if(!cfg)return false;
   // Persist claim before outbound call. Crash after provider send cannot produce a duplicate.
   const row=await one(pool,`UPDATE billing_stars_invoices SET state='sending',attempts=attempts+1,updated_at=now()
    WHERE order_id=(SELECT order_id FROM billing_stars_invoices WHERE state='queued' AND due_at<=now() ORDER BY due_at,order_id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`);
   if(!row)return false;
   return transaction(pool,async db=>{
    const finish=(state,seconds=0)=>db.query(`UPDATE billing_stars_invoices SET state=$2,body=CASE WHEN $2='queued' THEN body ELSE NULL END,due_at=now()+$3::int*interval '1 second',updated_at=now() WHERE order_id=$1 AND state='sending'`,[row.order_id,state,seconds]);
    const gate=await permit(db,cfg);
    const o=await one(db,`SELECT o.payer_id,o.tenant_id,o.state,o.expires_at,
     (p.active AND p.current_version_id=o.plan_version_id AND v.stars_enabled AND v.currency='XTR' AND v.amount=o.amount) AS current_price,
     EXISTS(SELECT 1 FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id
       WHERE m.user_id=o.payer_id AND m.tenant_id=o.tenant_id AND m.role='customer' AND NOT u.disabled AND NOT t.disabled) AS member
     FROM billing_orders o JOIN billing_plans p ON p.id=o.plan_id JOIN billing_plan_versions v ON v.id=o.plan_version_id AND v.plan_id=o.plan_id WHERE o.id=$1`,[row.order_id]);
    if(!gate||row.bot_id!==cfg.botId||row.config_revision!==cfg.revision||gate.generation!==row.generation||!o?.member||o.current_price!==true||o.state!=='pending'||new Date(o.expires_at)<=new Date()||String(row.body.chat_id)!==o.payer_id){await finish('failed');return true;}
    try{await cfg.call('sendInvoice',row.body)}catch(e){
     if(Number.isSafeInteger(e?.confirmedRetryAfter)&&e.confirmedRetryAfter>=1&&e.confirmedRetryAfter<=86400&&row.attempts<5){await finish('queued',e.confirmedRetryAfter);return true;}
     await finish('uncertain');return true;
    }
    await finish('sent');return true;
   });
  }
 };
}
