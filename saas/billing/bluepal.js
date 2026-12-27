import {randomUUID,randomBytes,createCipheriv,createDecipheriv,createHmac} from 'node:crypto';
import {canAdmin} from '../admin/auth.js';
const host='https://blupal.top',api=host+'/api/v1';
const providerId='blupal.top';
const validInvoice=v=>typeof v==='string'&&/^[1-9][0-9]{0,15}$/.test(v)&&Number.isSafeInteger(Number(v));
const numericId=v=>Number.isSafeInteger(v)&&v>0&&validInvoice(String(v))?String(v):null;
const validToken=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const validMode=v=>v==='live'||v==='sandbox';
const validKey=(v,mode)=>typeof v==='string'&&validMode(mode)&&new RegExp('^blu_'+(mode==='live'?'live':'test')+'_[!-~]{1,499}$').test(v);
const validId=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const validPrice=v=>Number.isSafeInteger(v)&&v>=10000&&v<=50000000;
const validAmount=v=>Number.isSafeInteger(v)&&v>=100000&&v<=500000000;
const validFinal=(amount,final)=>validAmount(amount)&&Number.isSafeInteger(final)&&final>=amount&&final<=amount+999;
const err=code=>Object.assign(Error(code),{code});
const payUrl=(token,mode='live')=>host+(mode==='sandbox'?'/sandbox':'')+'/payment/'+token;
const extractToken=(value,mode)=>{
 if(typeof value!=='string'||value.length>512)return null;
 const prefix=payUrl('',mode),token=value.startsWith(prefix)?value.slice(prefix.length):null;
 return validToken(token)&&value===payUrl(token,mode)?token:null;
};
const retry=state=>({state});
export function createBluePalClient({fetchImpl=fetch}={}){
 async function call(url,config,body){
  if(!validKey(config?.apiKey,config?.mode))throw err('BLUEPAL_INVALID_CREDENTIAL');
  const res=await fetchImpl(url,{method:body?'POST':'GET',headers:{'X-API-Key':config.apiKey,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(7000)});
  if(res.status===429||res.status>=500)throw err('BLUEPAL_TEMPORARY');
  if(!res.ok)throw err('BLUEPAL_HTTP_ERROR');
  const reader=res.body?.getReader();if(!reader)throw err('BLUEPAL_INVALID_RESPONSE');
  let size=0;const parts=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536)throw err('BLUEPAL_INVALID_RESPONSE');parts.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
 }
 return {
  async request(config,{amountRial}){
   if(!validAmount(amountRial))throw err('BLUEPAL_INVALID_PRICE');
   const data=await call(api+'/invoices/create',config,{amount:amountRial});
   const invoiceId=numericId(data?.invoice_id),token=extractToken(data?.payment_link,config.mode);
   if(data?.success!==true||!invoiceId||!token||data.status!=='PENDING'||data.mode!==config.mode||data.amount!==amountRial||!validFinal(data.amount,data.final_amount))throw err('BLUEPAL_REQUEST_UNCERTAIN');
   const expiresAt=data.expires_at==null?null:typeof data.expires_at==='string'&&Number.isFinite(Date.parse(data.expires_at))?new Date(data.expires_at).toISOString():undefined;
   if(expiresAt===undefined)throw err('BLUEPAL_REQUEST_UNCERTAIN');
   return {invoiceId,paymentUrl:data.payment_link,finalAmountRial:data.final_amount,expiresAt};
  },
  async verify(config,invoiceId,amountRial,finalAmountRial){
   if(!validInvoice(invoiceId)||!validFinal(amountRial,finalAmountRial)||!validKey(config?.apiKey,config?.mode))return retry('review');
   try{
    const data=await call(api+'/invoices/'+invoiceId,config);
    if(data?.success!==true||numericId(data.invoice_id)!==invoiceId||data.mode!==config.mode||data.amount!==amountRial||data.final_amount!==finalAmountRial)return retry('review');
    if(data.status==='PAID'){const transactionId=numericId(data.transaction_id);return transactionId?{state:'verified',transactionId}:retry('review');}
    if(data.status==='PENDING')return retry('pending');
    if(['EXPIRED','CANCELED'].includes(data.status))return retry('failed');
    return retry('review');
   }catch(e){return retry(e?.code==='BLUEPAL_HTTP_ERROR'?'review':'retry');}
  },
  async simulate(config,invoiceId){
   if(config?.mode!=='sandbox'||!validKey(config?.apiKey,'sandbox')||!validInvoice(invoiceId))throw err('BLUEPAL_SANDBOX_ONLY');
   const data=await call(api+'/sandbox/invoices/'+invoiceId+'/simulate',config,{scenario:'success'});
   const transactionId=numericId(data?.transaction_id);
   if(data?.success!==true||data.status!=='PAID'||numericId(data.invoice_id)!==invoiceId||!transactionId)throw err('BLUEPAL_SANDBOX_FAILED');
   return {transactionId};
  }
 };
}
const transaction=async(pool,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c);await c.query('COMMIT');return value;}catch(e){try{await c.query('ROLLBACK')}catch{}throw e;}finally{c.release()}};
const one=async(c,sql,p=[])=> (await c.query(sql,p)).rows[0]??null;
const many=async(c,sql,p=[])=> (await c.query(sql,p)).rows;
const audit=(c,p,action,target)=>c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES(NULL,$1,$2,$3)',[p.id,action,target]);
const lock=async(c,scope)=>c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[scope]);
const cleanCred=r=>r?{revision:r.revision,provider:r.provider,mode:r.mode,configured:r.provider===providerId}:null;
const awaiting=r=>r.state==='pending'||r.state==='review'&&r.last_error_code==='OPEN_INVOICE_AGE';
const cleanOrder=(r,canPay=false,when=new Date())=>({orderId:r.order_id,planVersionId:r.plan_version_id,name:r.name,amountToman:r.amount/10,provider:r.provider,state:r.state,createdAt:r.created_at,nextCheckAt:r.next_check_at,finalAmountRial:r.provider===providerId?r.final_amount_rial:null,canVerify:r.provider===providerId&&awaiting(r)&&validInvoice(r.invoice_id),paymentUrl:canPay&&r.provider===providerId&&awaiting(r)&&(!r.provider_expires_at||+new Date(r.provider_expires_at)>+when)&&validToken(r.payment_token)?payUrl(r.payment_token):null});
const ordersSQL='SELECT a.*,o.plan_version_id,o.name,o.amount,o.expires_at FROM billing_bluepal_attempts a JOIN billing_orders o ON o.id=a.order_id';
const catalogSQL='SELECT p.id AS plan_id,v.id AS plan_version_id,v.name,v.duration_days,v.limits,b.id AS price_id,b.amount_toman,p.active FROM billing_plans p JOIN billing_plan_versions v ON p.current_version_id=v.id AND p.id=v.plan_id LEFT JOIN billing_bluepal_current_prices cp ON v.id=cp.plan_version_id LEFT JOIN billing_bluepal_prices b ON cp.price_id=b.id';
const catalogItem=r=>({planId:r.plan_id,planVersionId:r.plan_version_id,name:r.name,durationDays:r.duration_days,limits:r.limits,priceId:r.price_id,amountToman:r.amount_toman,active:r.active});
const keyFor=master=>createHmac('sha256',master).update('sendpost.blupal.top.v1').digest();
function seal(key,value,{revision,merchantId,mode}){const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);cipher.setAAD(Buffer.from(JSON.stringify([revision,merchantId,mode])));const ct=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return [nonce,ct,cipher.getAuthTag()].map(b=>b.toString('base64url')).join('.');}
function unseal(key,row){const [nonce,ct,tag]=row.sealed_key.split('.').map(x=>Buffer.from(x,'base64url'));const decipher=createDecipheriv('aes-256-gcm',key,nonce);decipher.setAAD(Buffer.from(JSON.stringify([row.revision,row.merchant_id,row.mode])));decipher.setAuthTag(tag);return {mode:row.mode,apiKey:Buffer.concat([decipher.update(ct),decipher.final()]).toString('utf8')};}
const credentialSQL='SELECT c.* FROM billing_bluepal_current_credential x JOIN billing_bluepal_credentials c ON c.revision=x.revision WHERE x.singleton';
async function owner(c,p){if(!canAdmin(p,'system.write')||p.role!=='super_admin'||!await one(c,"SELECT id FROM saas_admins WHERE id=$1 AND role='super_admin' AND active FOR SHARE",[p.id]))throw err('permission_denied');}
async function member(c,s){
 if(s?.authMode==='account'&&typeof s.userId==='string'&&/^[1-9][0-9]{0,15}$/.test(s.userId)&&Number(s.userId)<=4503599627370495&&typeof s.tenantId==='string'){
  await one(c,'SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[s.tenantId]);
  const account=await one(c,"SELECT u.id FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON m.tenant_id=t.id WHERE m.user_id=$1 AND m.tenant_id=$2 AND m.role='customer' AND NOT t.disabled AND NOT u.disabled FOR UPDATE OF u",[s.userId,s.tenantId]);
  if(!account)throw err('permission_denied');
  return;
 }
 if(!s||s.authMode!=='web'||typeof s.userId!=='string'||!/^8[0-9]{15}$/.test(s.userId)||typeof s.tenantId!=='string')throw err('permission_denied');
 await one(c,'SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[s.tenantId]);await one(c,'SELECT id FROM saas_users WHERE id=$1 FOR UPDATE',[s.userId]);
 const row=await one(c,"SELECT i.id FROM saas_web_invites i JOIN saas_members m ON (m.tenant_id,m.user_id)=(i.tenant_id,i.user_id) JOIN saas_tenants t ON t.id=m.tenant_id JOIN saas_users u ON u.id=m.user_id WHERE i.tenant_id=$1 AND i.user_id=$2 AND i.revoked_at IS NULL AND i.valid_until>now() AND i.claimed_at IS NOT NULL AND m.role='customer' AND NOT t.disabled AND NOT u.disabled FOR SHARE OF i,m",[s.tenantId,s.userId]);if(!row)throw err('permission_denied');
}
const orderFor=(c,s,id)=>one(c,ordersSQL+' WHERE a.order_id=$1 AND a.tenant_id=$2 AND a.payer_id=$3 FOR UPDATE OF a,o',[id,s.tenantId,s.userId]);
export function createBluePalService(pool,{enabled=false,masterKey,publicOrigin,fetchImpl=fetch,clock=()=>new Date()}={}){
 if(!Buffer.isBuffer(masterKey)||masterKey.length!==32)throw err('BLUEPAL_MASTER_KEY_REQUIRED');
 const origin=new URL(publicOrigin);if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw err('BLUEPAL_INVALID_ORIGIN');
 const key=keyFor(masterKey),provider=createBluePalClient({fetchImpl});const now=()=>clock();
 const currentCredential=c=>one(c,credentialSQL);
 const admission=c=>one(c,'SELECT * FROM billing_blupal_admission WHERE singleton');
 const sandboxReady=a=>!!a?.sandbox_verified_at&&+new Date(a.sandbox_verified_at)<=+now()&&+now()-+new Date(a.sandbox_verified_at)<=30*86400000;
 const activeCheckout=(credential,a)=>enabled&&credential?.provider===providerId&&credential?.mode==='live'&&a?.active_revision===credential.revision&&sandboxReady(a);
 const status=async(c)=>{const credential=await currentCredential(c),a=await admission(c);return {enabled:activeCheckout(credential,a),reconcileEnabled:enabled,sandboxReady:sandboxReady(a),webhookUrl:origin.origin+'/subscription/bluepal/webhook',credential:cleanCred(credential),plans:(await many(c,catalogSQL+' ORDER BY p.id')).map(catalogItem),orders:await many(c,"SELECT state,count(*)::text AS count FROM billing_bluepal_attempts GROUP BY state"),reviewOrders:(await many(c,ordersSQL+" WHERE a.state IN ('review','requesting','checking','pending') ORDER BY a.created_at DESC LIMIT 100")).map(r=>({orderId:r.order_id,tenantId:r.tenant_id,amountToman:r.amount/10,state:r.state,provider:r.provider,invoiceId:r.invoice_id,lastErrorCode:r.last_error_code,createdAt:r.created_at,canResolveNoInvoice:r.provider===providerId&&r.state==='review'&&!r.invoice_id&&r.last_error_code==='REQUEST_UNCERTAIN',canReconcile:enabled&&r.provider===providerId&&(['pending','review'].includes(r.state)||r.state==='checking'&&+new Date(r.lease_until)<=+now())&&validInvoice(r.invoice_id)&&(!r.next_check_at||+new Date(r.next_check_at)<=+now())})),revenue:await one(c,`SELECT coalesce(sum(CASE WHEN a.provider='blupal.top' THEN a.final_amount_rial ELSE p.amount END),0)::text AS "grossRial" FROM billing_payments p LEFT JOIN billing_bluepal_attempts a ON a.order_id=p.order_id WHERE p.currency='IRR' AND p.refunded_at IS NULL`)};};
 async function updateState(c,id,state,code,next=null){await c.query('UPDATE billing_bluepal_attempts SET state=$2,last_error_code=$3,next_check_at=$4,lease_until=NULL WHERE order_id=$1',[id,state,code,next]);}
 async function verifyOrder(session,orderId,principal=null,internal=false){
   if(!enabled)throw err('bluepal_disabled');if(!validId(orderId))throw err('invalid_order');
   const claim=await transaction(pool,async c=>{if(principal||internal){
     if(principal)await owner(c,principal);const initial=await one(c,'SELECT tenant_id,payer_id FROM billing_bluepal_attempts WHERE order_id=$1',[orderId]);if(!initial)throw err('order_not_found');
     session={tenantId:initial.tenant_id,userId:initial.payer_id};await one(c,'SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[session.tenantId]);await one(c,'SELECT id FROM saas_users WHERE id=$1 FOR UPDATE',[session.userId]);if(principal)await audit(c,principal,'admin.bluepal.reconcile',orderId);
    }else await member(c,session);
    const r=await orderFor(c,session,orderId);if(!r)throw err('order_not_found');
    const when=now();if(r.provider!==providerId)return {existing:r};if(r.state==='requesting'&&+when-Date.parse(r.created_at)>30000){await updateState(c,r.order_id,'review','REQUEST_UNCERTAIN');return {existing:await orderFor(c,session,r.order_id)}}
    if(r.state==='checking'&&+new Date(r.lease_until)<=+when){await updateState(c,r.order_id,'pending','VERIFY_INTERRUPTED');r.state='pending';r.next_check_at=null;}
    if((principal||!internal&&r.last_error_code==='OPEN_INVOICE_AGE'&&(!r.next_check_at||+new Date(r.next_check_at)<=+when))&&r.state==='review'&&validInvoice(r.invoice_id)){await updateState(c,r.order_id,'pending',null);await c.query('UPDATE billing_bluepal_attempts SET attempts=0 WHERE order_id=$1',[r.order_id]);r.state='pending';r.attempts=0;r.next_check_at=null;}
    if(r.state!=='pending'||(r.next_check_at&&+new Date(r.next_check_at)>+when))return {existing:r};
    if(r.attempts>=8||!validInvoice(r.invoice_id)||!validFinal(r.amount,r.final_amount_rial)){await updateState(c,r.order_id,'review','VERIFY_RETRY_EXHAUSTED');return {existing:await orderFor(c,session,r.order_id)}}
    const cred=await one(c,'SELECT * FROM billing_bluepal_credentials WHERE revision=$1',[r.credential_revision]);if(!cred||cred.provider!==providerId||cred.mode!=='live')throw err('credential_unavailable');
    const lease=new Date(+when+30000);await c.query("UPDATE billing_bluepal_attempts SET state='checking',attempts=attempts+1,lease_until=$2 WHERE order_id=$1",[r.order_id,lease]);return {r,cred,lease};
   });
   if(claim.existing)return cleanOrder(claim.existing,false,now());
   let result;try{result=await provider.verify(unseal(key,claim.cred),claim.r.invoice_id,claim.r.amount,claim.r.final_amount_rial)}catch{result=retry('review');}
   return transaction(pool,async c=>{await one(c,'SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[session.tenantId]);await one(c,'SELECT id FROM saas_users WHERE id=$1 FOR UPDATE',[session.userId]);
    const r=await orderFor(c,session,orderId);if(!r||r.state!=='checking'||+new Date(r.lease_until)!==+claim.lease)throw err('order_conflict');const when=now();
    if(result.state==='verified'){
     const o=await one(c,'SELECT * FROM billing_orders WHERE id=$1 FOR UPDATE',[r.order_id]);if(o.currency!=='IRR'||o.state!=='checkout'||o.amount!==r.amount)throw err('order_conflict');
     await lock(c,'sendpost:blupal:transaction:'+result.transactionId);const duplicate=await one(c,'SELECT order_id FROM billing_bluepal_attempts WHERE provider_transaction_id=$1',[result.transactionId]);if(duplicate&&duplicate.order_id!==o.id){await updateState(c,r.order_id,'review','DUPLICATE_PROVIDER_TRANSACTION');return cleanOrder(await orderFor(c,session,r.order_id),false,now());}
     const charge='blupal:'+result.transactionId;await c.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,$5,'IRR',$6)",[charge,o.id,o.tenant_id,o.payer_id,o.amount,when]);
     const latest=await one(c,'SELECT s.ends_at FROM billing_subscriptions s LEFT JOIN billing_payments p ON p.order_id=s.order_id WHERE s.tenant_id=$1 AND s.revoked_at IS NULL AND (s.order_id IS NULL OR (p.order_id IS NOT NULL AND p.refunded_at IS NULL)) ORDER BY s.ends_at DESC LIMIT 1',[o.tenant_id]);const starts=new Date(Math.max(+when,latest?+new Date(latest.ends_at):0)),ends=new Date(+starts+o.duration_days*86400000);
     await c.query('INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8)',[randomUUID(),o.id,o.tenant_id,o.plan_id,o.plan_version_id,JSON.stringify(o.limits),starts,ends]);
     await c.query("UPDATE billing_orders SET state='paid' WHERE id=$1",[o.id]);await c.query('UPDATE billing_bluepal_attempts SET provider_transaction_id=$2 WHERE order_id=$1',[r.order_id,result.transactionId]);await updateState(c,r.order_id,'verified',null);
    }else if(result.state==='pending'){
     const age=+when-+new Date(r.created_at),stale=age>=86400000;
     await c.query('UPDATE billing_bluepal_attempts SET attempts=0 WHERE order_id=$1',[r.order_id]);await updateState(c,r.order_id,stale?'review':'pending',stale?'OPEN_INVOICE_AGE':null,new Date(+when+(age<3600000?60000:300000)));
    }
    else if(result.state==='retry'&&r.attempts<8){await updateState(c,r.order_id,'pending','VERIFY_TEMPORARY',new Date(+when+15000*2**(r.attempts-1)));}
    else if(result.state==='failed'){await updateState(c,r.order_id,'failed','PROVIDER_FAILED');}
    else{await updateState(c,r.order_id,'review','VERIFY_REVIEW');}
    return cleanOrder(await orderFor(c,session,r.order_id),false,now());
   });
 }
 return {
 async webhook(payload){
  if(!enabled)return {received:true};
  const id=numericId(payload?.invoice_id);
  if(payload?.success!==true||payload.event!=='payment.completed'||payload.status!=='PAID'||payload.mode!=='live'||!id||!validFinal(payload.amount,payload.final_amount))return null;
  await pool.query(`UPDATE billing_bluepal_attempts a SET webhook_received_at=now(),state=CASE WHEN a.state='review' THEN 'pending' ELSE a.state END,next_check_at=CASE WHEN a.last_error_code IS NULL OR a.last_error_code='OPEN_INVOICE_AGE' THEN LEAST(a.next_check_at,now()) ELSE a.next_check_at END FROM billing_orders o
    WHERE a.order_id=o.id AND a.provider='blupal.top' AND a.invoice_id=$1 AND o.amount=$2 AND a.final_amount_rial=$3 AND (a.state='pending' OR a.state='review' AND a.last_error_code='OPEN_INVOICE_AGE') AND (a.webhook_received_at IS NULL OR a.webhook_received_at<now()-interval '10 minutes')`,[id,payload.amount,payload.final_amount]);
  return {received:true};
 },
 async reconcileDue(){
  if(!enabled)return {checked:0};
  const rows=await many(pool,`SELECT order_id FROM billing_bluepal_attempts WHERE provider='blupal.top' AND ((state='pending' AND (next_check_at IS NULL OR next_check_at<=$1)) OR (state='checking' AND lease_until<=$1) OR (state='requesting' AND created_at<$1::timestamptz-interval '30 seconds')) ORDER BY next_check_at NULLS FIRST,webhook_received_at DESC NULLS LAST,created_at LIMIT 4`,[now()]);
  let checked=0,failed=0;for(const row of rows){try{await verifyOrder(null,row.order_id,null,true);checked++;}catch{failed++;/* durable pending or interrupted lease is retried */}}
  return {checked,failed};
 },
 async admin(principal,body){
  if(body?.action==='sandbox-test'){
   if(body.confirm!==true)throw err('confirmation_required');
   const cred=await transaction(pool,async c=>{await owner(c,principal);const r=await currentCredential(c);if(r?.provider!==providerId||r.mode!=='sandbox'||body.expectedRevision!==r.revision)throw err('credential_unavailable');await audit(c,principal,'admin.bluepal.sandbox_test',r.revision);return r;});
   const cfg=unseal(key,cred),invoice=await provider.request(cfg,{amountRial:100000}),sim=await provider.simulate(cfg,invoice.invoiceId),verified=await provider.verify(cfg,invoice.invoiceId,100000,invoice.finalAmountRial);
   if(verified.state!=='verified'||verified.transactionId!==sim.transactionId)throw err('payment_review');
   await transaction(pool,async c=>{await owner(c,principal);await lock(c,'sendpost:bluepal:credential');const latest=await currentCredential(c);if(latest?.revision!==cred.revision)throw err('revision_conflict');
    await c.query('UPDATE billing_blupal_admission SET sandbox_revision=$1,sandbox_verified_at=$2,active_revision=NULL,updated_at=$2 WHERE singleton',[cred.revision,now()]);await audit(c,principal,'admin.bluepal.sandbox_verified',cred.revision);
   });
   return {sandboxVerified:true};
  }
  if(body?.action==='resolve-no-invoice'){
   // No provider cancellation or payment is invented. This is only an explicit
   // operator attestation that the merchant dashboard has no matching invoice.
   if(body.confirm!==true||body.providerDashboardChecked!==true)throw err('confirmation_required');
   if(!validId(body.orderId))throw err('invalid_order');
   return transaction(pool,async c=>{await owner(c,principal);const initial=await one(c,'SELECT tenant_id,payer_id FROM billing_bluepal_attempts WHERE order_id=$1',[body.orderId]);if(!initial)throw err('order_not_found');
    await one(c,'SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[initial.tenant_id]);
    const session={tenantId:initial.tenant_id,userId:initial.payer_id};const r=await orderFor(c,session,body.orderId);
    if(!r||r.provider!==providerId||r.state!=='review'||r.last_error_code!=='REQUEST_UNCERTAIN'||r.invoice_id)throw err('order_conflict');
    await updateState(c,r.order_id,'failed','OWNER_CONFIRMED_NO_INVOICE');await audit(c,principal,'admin.blupal.confirm_no_invoice',r.order_id);
    return cleanOrder(await orderFor(c,session,r.order_id));
   });
  }
  if(body?.action==='reconcile'){if(body.confirm!==true)throw err('confirmation_required');return verifyOrder(null,body.orderId,principal);}
  return transaction(pool,async c=>{await owner(c,principal);if(!body)return status(c);
   if(body.confirm!==true)throw err('confirmation_required');
   if(body.action==='configure'){
    const {apiKey,mode,expectedRevision}=body,merchantId=providerId;
    if(!validKey(apiKey,mode))throw err('invalid_credential');
    await lock(c,'sendpost:bluepal:credential');const current=await currentCredential(c);if((current?.revision??null)!==expectedRevision)throw err('revision_conflict');
    const revision=randomUUID(),sealed=seal(key,apiKey,{revision,merchantId,mode});
    await c.query('INSERT INTO billing_bluepal_credentials(revision,merchant_id,mode,sealed_key,provider) VALUES($1,$2,$3,$4,\'blupal.top\')',[revision,merchantId,mode,sealed]);
    await c.query('INSERT INTO billing_bluepal_current_credential(singleton,revision) VALUES(true,$1) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision',[revision]);await audit(c,principal,'admin.bluepal.configure',revision);
    await c.query('UPDATE billing_blupal_admission SET active_revision=NULL,updated_at=$1 WHERE singleton',[now()]);
    return {revision,provider:providerId,mode,configured:true};
   }
   if(['activate','deactivate'].includes(body.action)){
    await lock(c,'sendpost:bluepal:credential');
    const cred=await currentCredential(c),a=await admission(c);
    if((cred?.revision??null)!==body.expectedRevision)throw err('revision_conflict');
    if(body.action==='activate'&&(!enabled||cred?.provider!==providerId||cred.mode!=='live'||!sandboxReady(a)))throw err('payment_review');
    const revision=body.action==='activate'?cred.revision:null;
    await c.query('UPDATE billing_blupal_admission SET active_revision=$1,updated_at=$2 WHERE singleton',[revision,now()]);
    await audit(c,principal,'admin.bluepal.'+body.action,cred?.revision??'blupal');
    return {enabled:revision!==null};
   }
   if(body.action==='set-price'){
    const {planVersionId,amountToman,expectedPriceId}=body;if(typeof planVersionId!=='string'||planVersionId.length>128||!validPrice(amountToman))throw err('invalid_price');
    await lock(c,'sendpost:bluepal:price:'+planVersionId);
    if(!await one(c,'SELECT id FROM billing_plan_versions WHERE id=$1',[planVersionId]))throw err('plan_not_found');
    const current=await one(c,'SELECT price_id FROM billing_bluepal_current_prices WHERE plan_version_id=$1',[planVersionId]);if((current?.price_id??null)!==expectedPriceId)throw err('revision_conflict');
    const priceId=randomUUID();await c.query('INSERT INTO billing_bluepal_prices(id,plan_version_id,amount_toman) VALUES($1,$2,$3)',[priceId,planVersionId,amountToman]);await c.query('INSERT INTO billing_bluepal_current_prices(plan_version_id,price_id) VALUES($1,$2) ON CONFLICT(plan_version_id) DO UPDATE SET price_id=excluded.price_id',[planVersionId,priceId]);await audit(c,principal,'admin.bluepal.set_price',priceId);
    return {priceId,planVersionId,amountToman};
   }
   throw err('invalid_action');
  });
 },
 async customer(session,body){
  if(!body)return transaction(pool,async c=>{await member(c,session);const cred=await currentCredential(c),active=activeCheckout(cred,await admission(c));return {enabled:active,reconcileEnabled:enabled,plans:(await many(c,catalogSQL+" WHERE b.id IS NOT NULL AND (p.active OR p.id IN ('basic','plus','pro','business')) ORDER BY b.amount_toman")).map(r=>{
    const item=catalogItem(r);
    return {...item,limits:{channels:r.limits?.channels,posts:r.limits?.posts}};
   }),orders:(await many(c,ordersSQL+' WHERE a.tenant_id=$1 AND a.payer_id=$2 ORDER BY a.created_at DESC LIMIT 100',[session.tenantId,session.userId])).map(r=>cleanOrder(r,active,now()))}});
  if(!enabled)throw err('bluepal_disabled');
  if(body.action==='start'){
   if(body.confirm!==true||!validId(body.requestId)||!validId(body.expectedPriceId)||typeof body.planVersionId!=='string')throw err('invalid_order');
   const claim=await transaction(pool,async c=>{await member(c,session);await lock(c,'sendpost:bluepal:credential');const {tenantId,userId}=session;
    const cred=await currentCredential(c);if(cred?.provider!==providerId||cred?.mode!=='live')throw err('bluepal_not_configured');
    if(!activeCheckout(cred,await admission(c)))throw err('bluepal_disabled');
    const prev=await one(c,ordersSQL+' WHERE a.tenant_id=$1 AND a.payer_id=$2 AND a.request_id=$3 FOR UPDATE OF a,o',[tenantId,userId,body.requestId]);if(prev){if(prev.provider!==providerId||prev.plan_version_id!==body.planVersionId||prev.price_id!==body.expectedPriceId)throw err('request_conflict');return {existing:prev}}
    const outstanding=await one(c,"SELECT order_id FROM billing_bluepal_attempts WHERE tenant_id=$1 AND provider='blupal.top' AND state IN ('requesting','pending','checking','review') LIMIT 1",[tenantId]);if(outstanding)throw err('checkout_outstanding');
    const p=await one(c,catalogSQL+' WHERE p.active AND v.id=$1 AND b.id IS NOT NULL FOR SHARE OF p',[body.planVersionId]);if(!p||!validPrice(p.amount_toman))throw err('plan_not_available');if(p.price_id!==body.expectedPriceId)throw err('price_changed');
    const id=randomUUID(),when=now(),expires=new Date(+when+1800000);await c.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,'IRR',$9,'pending',$10,$11)",[id,tenantId,userId,p.plan_id,p.plan_version_id,p.name,JSON.stringify(p.limits),p.amount_toman*10,p.duration_days,when,expires]);
    await c.query("INSERT INTO billing_bluepal_attempts(order_id,tenant_id,payer_id,request_id,price_id,credential_revision,state,created_at,provider) VALUES($1,$2,$3,$4,$5,$6,'requesting',$7,'blupal.top')",[id,tenantId,userId,body.requestId,p.price_id,cred.revision,when]);return {id,p,cred};
   });
   if(claim.existing)return cleanOrder(claim.existing,true,now());
   let outcome;try{outcome=await provider.request(unseal(key,claim.cred),{amountRial:claim.p.amount_toman*10})}catch{}
   return transaction(pool,async c=>{const r=await orderFor(c,session,claim.id);if(!r||r.state!=='requesting')throw err('order_conflict');
    if(!outcome){await updateState(c,claim.id,'review','REQUEST_UNCERTAIN');}
    else{await c.query("UPDATE billing_orders SET state='checkout',checkout_id=$2,checkout_at=$3 WHERE id=$1 AND state='pending'",[claim.id,'blupal:invoice:'+outcome.invoiceId,now()]);await c.query("UPDATE billing_bluepal_attempts SET state='pending',invoice_id=$2,next_check_at=$3,payment_token=$4,final_amount_rial=$5,provider_expires_at=$6 WHERE order_id=$1",[claim.id,outcome.invoiceId,now(),extractToken(outcome.paymentUrl,'live'),outcome.finalAmountRial,outcome.expiresAt]);}return cleanOrder(await orderFor(c,session,claim.id),activeCheckout(await currentCredential(c),await admission(c)),now());
   });
  }
  if(body.action==='verify')return verifyOrder(session,body.orderId);
  throw err('invalid_action');
 }
 };
}
