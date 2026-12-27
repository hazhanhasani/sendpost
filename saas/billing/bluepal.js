import {randomUUID,randomBytes,createCipheriv,createDecipheriv,createHmac} from 'node:crypto';
import {canAdmin} from '../admin/auth.js';
const host='https://www.bluepal.ir',api=host+'/api/v1/payments';
const validTrack=v=>typeof v==='string'&&/^TRK-[A-Za-z0-9_-]{1,100}$/.test(v);
const validId=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const validPrice=v=>Number.isSafeInteger(v)&&v>=1000&&v<=214748364;
const err=code=>Object.assign(Error(code),{code});
const payUrl=track=>host+'/pay/'+track;
const retry=state=>({state});
export function createBluePalClient({fetchImpl=fetch}={}){
 async function call(url,config,body){
  const res=await fetchImpl(url,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+config.apiKey,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(res.status===429)return {result:429};
  if(!res.ok)throw err('BLUEPAL_HTTP_ERROR');
  const reader=res.body?.getReader();if(!reader)throw err('BLUEPAL_INVALID_RESPONSE');
  let size=0;const parts=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536)throw err('BLUEPAL_INVALID_RESPONSE');parts.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
 }
 return {
  async request(config,{amountToman,callbackUrl,description}){
   if(!validPrice(amountToman))throw err('BLUEPAL_INVALID_PRICE');
   const data=await call(api+'/request',config,{merchant_id:config.merchantId,amount:amountToman,callback_url:callbackUrl,description});
   if(data?.result!==100||!validTrack(data.track_id)||data.payment_url!==payUrl(data.track_id))throw err('BLUEPAL_REQUEST_UNCERTAIN');
   return {trackId:data.track_id,paymentUrl:data.payment_url};
  },
  async verify(config,track,amountToman){
   if(!validTrack(track)||!validPrice(amountToman))return retry('review');
   try{
    const data=await call(api+'/verify/'+track,config);
    if(data?.result===100)return retry(data.status==='success'&&data.amount===amountToman?'verified':'review');
    if(data?.result===202)return retry('failed');
    if(data?.result===429)return retry('retry');
    // 201 means already verified, but gives no guaranteed authoritative amount.
    return retry('review');
   }catch{return retry('retry');}
  }
 };
}
const transaction=async(pool,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c);await c.query('COMMIT');return value;}catch(e){try{await c.query('ROLLBACK')}catch{}throw e;}finally{c.release()}};
const one=async(c,sql,p=[])=> (await c.query(sql,p)).rows[0]??null;
const many=async(c,sql,p=[])=> (await c.query(sql,p)).rows;
const audit=(c,p,action,target)=>c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES(NULL,$1,$2,$3)',[p.id,action,target]);
const lock=async(c,scope)=>c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[scope]);
const cleanCred=r=>r?{revision:r.revision,merchantId:r.merchant_id,mode:r.mode,configured:true}:null;
const cleanOrder=(r,canPay=false,when=new Date())=>({orderId:r.order_id,planVersionId:r.plan_version_id,name:r.name,amountToman:r.amount/10,state:r.state,createdAt:r.created_at,nextCheckAt:r.next_check_at,paymentUrl:canPay&&r.state==='pending'&&+new Date(r.expires_at)>+when&&validTrack(r.track_id)?payUrl(r.track_id):null});
const ordersSQL='SELECT a.*,o.plan_version_id,o.name,o.amount,o.expires_at FROM billing_bluepal_attempts a JOIN billing_orders o ON o.id=a.order_id';
const catalogSQL='SELECT p.id AS plan_id,v.id AS plan_version_id,v.name,v.duration_days,v.limits,b.id AS price_id,b.amount_toman,p.active FROM billing_plans p JOIN billing_plan_versions v ON p.current_version_id=v.id AND p.id=v.plan_id LEFT JOIN billing_bluepal_current_prices cp ON v.id=cp.plan_version_id LEFT JOIN billing_bluepal_prices b ON cp.price_id=b.id';
const catalogItem=r=>({planId:r.plan_id,planVersionId:r.plan_version_id,name:r.name,durationDays:r.duration_days,limits:r.limits,priceId:r.price_id,amountToman:r.amount_toman,active:r.active});
const keyFor=master=>createHmac('sha256',master).update('sendpost.bluepal.v1').digest();
function seal(key,value,{revision,merchantId,mode}){const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);cipher.setAAD(Buffer.from(JSON.stringify([revision,merchantId,mode])));const ct=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return [nonce,ct,cipher.getAuthTag()].map(b=>b.toString('base64url')).join('.');}
function unseal(key,row){const [nonce,ct,tag]=row.sealed_key.split('.').map(x=>Buffer.from(x,'base64url'));const decipher=createDecipheriv('aes-256-gcm',key,nonce);decipher.setAAD(Buffer.from(JSON.stringify([row.revision,row.merchant_id,row.mode])));decipher.setAuthTag(tag);return {merchantId:row.merchant_id,apiKey:Buffer.concat([decipher.update(ct),decipher.final()]).toString('utf8')};}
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
 const status=async(c)=>({enabled,credential:cleanCred(await currentCredential(c)),plans:(await many(c,catalogSQL+' ORDER BY p.id')).map(catalogItem),orders:await many(c,"SELECT state,count(*)::text AS count FROM billing_bluepal_attempts GROUP BY state"),reviewOrders:(await many(c,ordersSQL+" WHERE a.state IN ('review','requesting','checking','pending') ORDER BY a.created_at DESC LIMIT 100")).map(r=>({orderId:r.order_id,tenantId:r.tenant_id,amountToman:r.amount/10,state:r.state,trackId:r.track_id,lastErrorCode:r.last_error_code,createdAt:r.created_at,canReconcile:enabled&&r.state==='pending'&&r.attempts<8&&validTrack(r.track_id)&&(!r.next_check_at||+new Date(r.next_check_at)<=+now())})),revenue:await one(c,`SELECT coalesce(sum(amount),0)::text AS "grossRial" FROM billing_payments WHERE currency='IRR' AND refunded_at IS NULL`)});
 async function updateState(c,id,state,code,next=null){await c.query('UPDATE billing_bluepal_attempts SET state=$2,last_error_code=$3,next_check_at=$4,lease_until=NULL WHERE order_id=$1',[id,state,code,next]);}
 async function verifyOrder(session,orderId,principal=null){
   if(!enabled)throw err('bluepal_disabled');if(!validId(orderId))throw err('invalid_order');
   const claim=await transaction(pool,async c=>{if(principal){
     await owner(c,principal);const initial=await one(c,'SELECT tenant_id,payer_id FROM billing_bluepal_attempts WHERE order_id=$1',[orderId]);if(!initial)throw err('order_not_found');
     session={tenantId:initial.tenant_id,userId:initial.payer_id};await one(c,'SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[session.tenantId]);await one(c,'SELECT id FROM saas_users WHERE id=$1 FOR UPDATE',[session.userId]);await audit(c,principal,'admin.bluepal.reconcile',orderId);
    }else await member(c,session);
    const r=await orderFor(c,session,orderId);if(!r)throw err('order_not_found');
    const when=now();if(r.state==='requesting'&&+when-Date.parse(r.created_at)>30000){await updateState(c,r.order_id,'review','REQUEST_UNCERTAIN');return {existing:await orderFor(c,session,r.order_id)}}
    if(r.state==='checking'&&+new Date(r.lease_until)<=+when){await updateState(c,r.order_id,'review','VERIFY_UNCERTAIN');return {existing:await orderFor(c,session,r.order_id)}}
    if(r.state!=='pending'||(r.next_check_at&&+new Date(r.next_check_at)>+when))return {existing:r};
    if(r.attempts>=8||!validTrack(r.track_id)){await updateState(c,r.order_id,'review','VERIFY_RETRY_EXHAUSTED');return {existing:await orderFor(c,session,r.order_id)}}
    const cred=await one(c,'SELECT * FROM billing_bluepal_credentials WHERE revision=$1',[r.credential_revision]);if(!cred||cred.mode!=='live')throw err('credential_unavailable');
    const lease=new Date(+when+30000);await c.query("UPDATE billing_bluepal_attempts SET state='checking',attempts=attempts+1,lease_until=$2 WHERE order_id=$1",[r.order_id,lease]);return {r,cred,lease};
   });
   if(claim.existing)return cleanOrder(claim.existing,false,now());
   let result;try{result=await provider.verify(unseal(key,claim.cred),claim.r.track_id,claim.r.amount/10)}catch{result=retry('review');}
   return transaction(pool,async c=>{await one(c,'SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[session.tenantId]);await one(c,'SELECT id FROM saas_users WHERE id=$1 FOR UPDATE',[session.userId]);
    const r=await orderFor(c,session,orderId);if(!r||r.state!=='checking'||+new Date(r.lease_until)!==+claim.lease)throw err('order_conflict');const when=now();
    if(result.state==='verified'){
     const o=await one(c,'SELECT * FROM billing_orders WHERE id=$1 FOR UPDATE',[r.order_id]);if(o.currency!=='IRR'||o.state!=='checkout'||o.amount!==r.amount)throw err('order_conflict');
     const charge='bluepal:'+r.track_id;await c.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,$5,'IRR',$6)",[charge,o.id,o.tenant_id,o.payer_id,o.amount,when]);
     const latest=await one(c,'SELECT s.ends_at FROM billing_subscriptions s JOIN billing_payments p ON p.order_id=s.order_id WHERE s.tenant_id=$1 AND s.revoked_at IS NULL AND p.refunded_at IS NULL ORDER BY s.ends_at DESC LIMIT 1',[o.tenant_id]);const starts=new Date(Math.max(+when,latest?+new Date(latest.ends_at):0)),ends=new Date(+starts+o.duration_days*86400000);
     await c.query('INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8)',[randomUUID(),o.id,o.tenant_id,o.plan_id,o.plan_version_id,JSON.stringify(o.limits),starts,ends]);
     await c.query("UPDATE billing_orders SET state='paid' WHERE id=$1",[o.id]);await updateState(c,r.order_id,'verified',null);
    }else if(result.state==='retry'&&r.attempts<8){await updateState(c,r.order_id,'pending','VERIFY_TEMPORARY',new Date(+when+15000*2**(r.attempts-1)));}
    else if(result.state==='failed'){await updateState(c,r.order_id,'failed','PROVIDER_FAILED');}
    else{await updateState(c,r.order_id,'review','VERIFY_REVIEW');}
    return cleanOrder(await orderFor(c,session,r.order_id),false,now());
   });
 }
 return {
 async admin(principal,body){
  if(body?.action==='reconcile'){if(body.confirm!==true)throw err('confirmation_required');return verifyOrder(null,body.orderId,principal);}
  return transaction(pool,async c=>{await owner(c,principal);if(!body)return status(c);
   if(body.confirm!==true)throw err('confirmation_required');
   if(body.action==='configure'){
    const {merchantId,apiKey,mode,expectedRevision}=body;
    if(typeof merchantId!=='string'||!/^[-A-Za-z0-9_]{1,128}$/.test(merchantId)||typeof apiKey!=='string'||!/^[!-~]{8,512}$/.test(apiKey)||!['sandbox','live'].includes(mode))throw err('invalid_credential');
    await lock(c,'sendpost:bluepal:credential');const current=await currentCredential(c);if((current?.revision??null)!==expectedRevision)throw err('revision_conflict');
    const revision=randomUUID(),sealed=seal(key,apiKey,{revision,merchantId,mode});
    await c.query('INSERT INTO billing_bluepal_credentials(revision,merchant_id,mode,sealed_key) VALUES($1,$2,$3,$4)',[revision,merchantId,mode,sealed]);
    await c.query('INSERT INTO billing_bluepal_current_credential(singleton,revision) VALUES(true,$1) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision',[revision]);await audit(c,principal,'admin.bluepal.configure',revision);
    return {revision,merchantId,mode,configured:true};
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
  if(!body)return transaction(pool,async c=>{await member(c,session);const cred=await currentCredential(c);return {enabled:enabled&&cred?.mode==='live',plans:(await many(c,catalogSQL+" WHERE b.id IS NOT NULL AND (p.active OR p.id IN ('basic','plus','pro','business')) ORDER BY b.amount_toman")).map(r=>{
    const item=catalogItem(r);
    return {...item,limits:{channels:r.limits?.channels,posts:r.limits?.posts}};
   }),orders:(await many(c,ordersSQL+' WHERE a.tenant_id=$1 AND a.payer_id=$2 ORDER BY a.created_at DESC LIMIT 100',[session.tenantId,session.userId])).map(r=>cleanOrder(r,enabled&&cred?.mode==='live',now()))}});
  if(!enabled)throw err('bluepal_disabled');
  if(body.action==='start'){
   if(body.confirm!==true||!validId(body.requestId)||!validId(body.expectedPriceId)||typeof body.planVersionId!=='string')throw err('invalid_order');
   const claim=await transaction(pool,async c=>{await member(c,session);const {tenantId,userId}=session;
    const cred=await currentCredential(c);if(cred?.mode!=='live')throw err('bluepal_not_configured');
    const prev=await one(c,ordersSQL+' WHERE a.tenant_id=$1 AND a.payer_id=$2 AND a.request_id=$3 FOR UPDATE OF a,o',[tenantId,userId,body.requestId]);if(prev){if(prev.plan_version_id!==body.planVersionId||prev.price_id!==body.expectedPriceId)throw err('request_conflict');return {existing:prev}}
    const outstanding=await one(c,"SELECT order_id FROM billing_bluepal_attempts WHERE tenant_id=$1 AND state IN ('requesting','pending','checking','review') LIMIT 1",[tenantId]);if(outstanding)throw err('checkout_outstanding');
    const p=await one(c,catalogSQL+' WHERE p.active AND v.id=$1 AND b.id IS NOT NULL FOR SHARE OF p',[body.planVersionId]);if(!p)throw err('plan_not_available');if(p.price_id!==body.expectedPriceId)throw err('price_changed');
    const id=randomUUID(),when=now(),expires=new Date(+when+1800000);await c.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,'IRR',$9,'pending',$10,$11)",[id,tenantId,userId,p.plan_id,p.plan_version_id,p.name,JSON.stringify(p.limits),p.amount_toman*10,p.duration_days,when,expires]);
    await c.query("INSERT INTO billing_bluepal_attempts(order_id,tenant_id,payer_id,request_id,price_id,credential_revision,state,created_at) VALUES($1,$2,$3,$4,$5,$6,'requesting',$7)",[id,tenantId,userId,body.requestId,p.price_id,cred.revision,when]);return {id,p,cred};
   });
   if(claim.existing)return cleanOrder(claim.existing,true,now());
   let outcome;try{outcome=await provider.request(unseal(key,claim.cred),{amountToman:claim.p.amount_toman,callbackUrl:origin.origin+'/subscription/',description:'SendPost subscription '+claim.id})}catch{}
   return transaction(pool,async c=>{const r=await orderFor(c,session,claim.id);if(!r||r.state!=='requesting')throw err('order_conflict');
    if(!outcome){await updateState(c,claim.id,'review','REQUEST_UNCERTAIN');}
    else{await c.query("UPDATE billing_orders SET state='checkout',checkout_id=$2,checkout_at=$3 WHERE id=$1 AND state='pending'",[claim.id,'bluepal:'+outcome.trackId,now()]);await c.query("UPDATE billing_bluepal_attempts SET state='pending',track_id=$2,next_check_at=$3 WHERE order_id=$1",[claim.id,outcome.trackId,now()]);}return cleanOrder(await orderFor(c,session,claim.id),enabled&&(await currentCredential(c))?.mode==='live',now());
   });
  }
  if(body.action==='verify')return verifyOrder(session,body.orderId);
  throw err('invalid_action');
 }
 };
}
