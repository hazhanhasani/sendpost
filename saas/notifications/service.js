import {randomUUID} from 'node:crypto';
export class NotificationError extends Error{constructor(code){super(code);this.code=code;this.name='NotificationError';}}
const fail=code=>{throw new NotificationError(code);};
const roles=new Set(['customer','channel_manager']),financial=['subscription_expiring','subscription_expired','payment_confirmed','payment_refunded'],common=['support_reply','support_closed','quota_near','quota_exhausted'];
const keys=['subscriptionExpiry','quotaUsage','paymentEvents'],DAY=86400000;
const id=x=>typeof x==='string'&&x.length>0&&x.length<=128?x:fail('INVALID_SCOPE');
// In-app only. A verified web session supplies a separate numeric principal.
// Keep bot, Mini App and payer validators limited to actual Telegram IDs.
function actor(x) {
 if(typeof x!=='string'||!/^[1-9]\d{0,15}$/.test(x))fail('INVALID_SCOPE');
 if(BigInt(x)<=4503599627370495n||/^8\d{15}$/.test(x))return x;
 fail('INVALID_SCOPE');
}
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)?x:fail('INVALID_NOTIFICATION_ID');
const integer=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max?x:fail('INVALID_LIMIT');
const decimal=x=>{const s=typeof x==='bigint'?String(x):typeof x==='number'&&Number.isSafeInteger(x)?String(x):x;if(typeof s!=='string'||!/^\d+$/.test(s))fail('INVALID_NOTIFICATION_DATA');return BigInt(s).toString();};
const iso=x=>{if(x==null)fail('INVALID_NOTIFICATION_DATA');return new Date(x).toISOString();};
const allowedKinds=role=>role==='customer'?[...common,...financial]:common;
function prefsView(row,role){const owner=role==='customer';return {subscriptionExpiry:owner&&(row?.subscription_expiry??true),quotaUsage:row?.quota_usage??true,paymentEvents:owner&&(row?.payment_events??true),support:true,externalDelivery:false,editable:{subscriptionExpiry:owner,quotaUsage:true,paymentEvents:owner}};}
async function currentMember(tx,u){const m=await tx.member(u);if(!m||!roles.has(m.role))fail('ACCESS_DENIED');return m;}
function safeDetails(kind,d){if(!d||typeof d!=='object'||Array.isArray(d))return {};try{
 if(kind==='subscription_expiring'||kind==='subscription_expired')return {endsAt:iso(d.endsAt)};
 if(kind==='payment_confirmed'||kind==='payment_refunded'){if(d.currency==='XTR'){const amount=decimal(d.amountXtr);if(BigInt(amount)<1n)return {};return {amountXtr:amount,currency:'XTR',eventAt:iso(d.eventAt)}}if(d.currency==='IRR'){const amount=decimal(d.amountToman);if(BigInt(amount)<1n)return {};return {amountToman:amount,currency:'IRR',eventAt:iso(d.eventAt)}}return {};}
 if(kind==='quota_near'||kind==='quota_exhausted'){if(typeof d.quotaDay!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d.quotaDay))return {};const cap=decimal(d.cap),published=decimal(d.published),uncertain=decimal(d.uncertain),pending=decimal(d.pending),used=decimal(d.used);if(BigInt(cap)<1n||BigInt(published)+BigInt(uncertain)+BigInt(pending)!==BigInt(used))return {};return {quotaDay:d.quotaDay,cap,published,uncertain,pending,used};}
 }catch{}return {};}
function item(r){return {id:r.id,kind:r.kind,targetId:r.target_id,details:safeDetails(r.kind,r.details),createdAt:iso(r.created_at),readAt:r.read_at?iso(r.read_at):null};}
function quotaNotice(q,warnPercent){if(!q||!Number.isSafeInteger(q.cap)||q.cap<1||q.cap>2147483647||typeof q.quota_day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(q.quota_day))return null;const cap=String(q.cap),published=decimal(q.published),uncertain=decimal(q.uncertain),pending=decimal(q.pending),used=String(BigInt(published)+BigInt(uncertain)+BigInt(pending));const kind=BigInt(used)>=BigInt(cap)?'quota_exhausted':BigInt(used)*100n>=BigInt(cap)*BigInt(warnPercent)?'quota_near':null;return kind?{kind,targetId:q.quota_day,details:{quotaDay:q.quota_day,cap,published,uncertain,pending,used}}:null;}
/** In-app notifications only. No outbound delivery, payment or AI calls. Identity comes from verified server session. */
export function createNotificationService(repo,{sweepEnabled=false,clock=()=>new Date(),tenantBatch=10,recipientBatch=20,paymentBatch=10,expiryLeadDays=3,expiredLookbackDays=7,paymentLookbackDays=30,quotaWarnPercent=80}={}){
 if(!repo||typeof repo.tenant!=='function'||typeof repo.claimTenants!=='function'||typeof sweepEnabled!=='boolean')throw Error('INVALID_NOTIFICATION_CONFIG');
 integer(tenantBatch,1,100);integer(recipientBatch,1,100);integer(paymentBatch,1,50);integer(expiryLeadDays,1,30);integer(expiredLookbackDays,1,30);integer(paymentLookbackDays,1,90);integer(quotaWarnPercent,1,99);
 async function customer(input,fn){const t=id(input.tenantId),u=actor(input.actorId);return repo.tenant(t,async tx=>fn(tx,u,await currentMember(tx,u)));}
 async function insert(tx,u,event,now){const target=id(event.targetId),kind=event.kind,details=safeDetails(kind,event.details);if(!Object.keys(details).length)fail('INVALID_NOTIFICATION_DATA');return tx.insertNotice({id:randomUUID(),recipient_id:u,kind,target_id:target,details,created_at:now,read_at:null,dedup_key:kind+':'+target});}
 return {
  preferences(input={}){return customer(input,async(tx,u,m)=>prefsView(await tx.readPreferences(u),m.role));},
  async updatePreferences(input={}){const patch=input.preferences;if(!patch||typeof patch!=='object'||Array.isArray(patch)||!Object.keys(patch).length||Object.keys(patch).some(k=>!keys.includes(k)||typeof patch[k]!=='boolean'))fail('INVALID_PREFERENCES');return customer(input,async(tx,u,m)=>{const stored=await tx.readPreferences(u),prev=prefsView(stored,m.role);for(const k of Object.keys(patch))if(!prev.editable[k]&&patch[k]!==false)fail('ACCESS_DENIED');const next={subscription_expiry:prev.editable.subscriptionExpiry?(patch.subscriptionExpiry??prev.subscriptionExpiry):(stored?.subscription_expiry??true),quota_usage:patch.quotaUsage??prev.quotaUsage,payment_events:prev.editable.paymentEvents?(patch.paymentEvents??prev.paymentEvents):(stored?.payment_events??true)};return prefsView(await tx.savePreferences(u,next,clock()),m.role);});},
  async list(input={}){const limit=integer(input.limit??100,1,100);return customer(input,async(tx,u,m)=>{const kinds=allowedKinds(m.role),rows=await tx.listNotifications(u,kinds,limit+1);return {items:rows.slice(0,limit).map(item),unreadCount:decimal(await tx.unreadCount(u,kinds)),truncated:rows.length>limit};});},
  async acknowledge(input={}){const notificationId=uuid(input.notificationId);return customer(input,async(tx,u,m)=>{if(!await tx.acknowledge(u,notificationId,allowedKinds(m.role),clock()))fail('NOTIFICATION_NOT_FOUND');return {ok:true};});},
  async tick(){if(!sweepEnabled)return {enabled:false,scanned:0,recipients:0,created:0,failed:0};const tenants=await repo.claimTenants(tenantBatch);let created=0,recipients=0,failed=0;for(const t of tenants){try{
    const result=await repo.tenant(t,async tx=>{const now=clock(),ids=await tx.claimRecipients(recipientBatch);let count=0,seen=0;let subscriptionEvents=null,quota=null;
      for(const u of ids){const m=await tx.member(u);if(!m||!roles.has(m.role))continue;seen++;const pref=prefsView(await tx.readPreferences(u),m.role);
        if(pref.subscriptionExpiry){subscriptionEvents??=await tx.subscriptionEvents(now,expiryLeadDays,expiredLookbackDays);for(const e of subscriptionEvents)if(['subscription_expiring','subscription_expired'].includes(e.kind)&&await insert(tx,u,{kind:e.kind,targetId:e.target_id,details:{endsAt:iso(e.ends_at)}},now))count++;}
        if(pref.quotaUsage){quota??=await tx.quotaState(now);const event=quotaNotice(quota,quotaWarnPercent);if(event&&await insert(tx,u,event,now))count++;}
        if(pref.paymentEvents){const events=await tx.paymentEvents(u,new Date(now.getTime()-paymentLookbackDays*DAY),now,paymentBatch);for(const e of events){if(!['payment_confirmed','payment_refunded'].includes(e.kind))continue;const amount=BigInt(decimal(e.amount_value)),details=e.currency==='XTR'?{amountXtr:String(amount),currency:'XTR'}:e.currency==='IRR'&&amount%10n===0n?{amountToman:String(amount/10n),currency:'IRR'}:null;if(details&&amount>0n&&await insert(tx,u,{kind:e.kind,targetId:e.target_id,details:{...details,eventAt:iso(e.event_at)}},now))count++;}}
      }return {count,seen};});created+=result.count;recipients+=result.seen;
   }catch{failed++;}}
   return {enabled:true,scanned:tenants.length,recipients,created,failed};
  }
 };
}
const activeSubscriptionSql=`SELECT s.id,s.ends_at,s.limits FROM billing_subscriptions s LEFT JOIN billing_payments p ON p.order_id=s.order_id AND p.tenant_id=s.tenant_id WHERE s.tenant_id=$1 AND s.revoked_at IS NULL AND (s.order_id IS NULL OR (p.order_id IS NOT NULL AND p.refunded_at IS NULL)) AND s.starts_at<=$2 AND s.ends_at>$2 ORDER BY s.ends_at DESC,s.id LIMIT 1`;
function localDay(date,zone){try{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;}catch{return null;}}
/** SQL adapter uses transaction-local tenant RLS context; cross-tenant cursor contains only IDs. */
export function createNotificationRepository(pool){
 async function transaction(fn){const db=await pool.connect();const q=(sql,p=[])=>db.query(sql,p),one=async(...args)=>(await q(...args)).rows[0]??null;try{await q('BEGIN');const result=await fn(q,one);await q('COMMIT');return result;}catch(e){try{await q('ROLLBACK');}catch{}throw e;}finally{db.release();}}
 return {
  claimTenants:limit=>transaction(async(q,one)=>{
   await q("INSERT INTO saas_notification_sweep_state(id) VALUES('customer-notifications') ON CONFLICT DO NOTHING");const state=await one("SELECT last_tenant_id FROM saas_notification_sweep_state WHERE id='customer-notifications' FOR UPDATE"),cursor=state.last_tenant_id;
   const first=(await q('SELECT id FROM saas_tenants WHERE NOT disabled AND ($1::text IS NULL OR id>$1) ORDER BY id LIMIT $2',[cursor,limit])).rows.map(r=>r.id);
   const rest=cursor&&first.length<limit?(await q('SELECT id FROM saas_tenants WHERE NOT disabled AND id<=$1 ORDER BY id LIMIT $2',[cursor,limit-first.length])).rows.map(r=>r.id):[];const ids=[...first,...rest];if(ids.length)await q("UPDATE saas_notification_sweep_state SET last_tenant_id=$1 WHERE id='customer-notifications'",[ids.at(-1)]);return ids;
  }),
  tenant:(t,fn)=>transaction(async(q,one)=>{
   await q("SELECT set_config('app.tenant_id',$1,true)",[t]);if(!await one('SELECT id FROM saas_tenants WHERE id=$1 AND NOT disabled FOR SHARE',[t]))fail('ACCESS_DENIED');
   const tx={
    member:u=>one("SELECT m.user_id AS id,m.role FROM saas_members m JOIN saas_users u ON u.id=m.user_id WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.role IN ('customer','channel_manager') AND NOT u.disabled FOR UPDATE OF m,u",[t,u]),
    readPreferences:u=>one('SELECT subscription_expiry,quota_usage,payment_events FROM saas_notification_preferences WHERE tenant_id=$1 AND recipient_id=$2',[t,u]),
    savePreferences:(u,p,now)=>one('INSERT INTO saas_notification_preferences(tenant_id,recipient_id,subscription_expiry,quota_usage,payment_events,updated_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(tenant_id,recipient_id) DO UPDATE SET subscription_expiry=excluded.subscription_expiry,quota_usage=excluded.quota_usage,payment_events=excluded.payment_events,updated_at=excluded.updated_at RETURNING *',[t,u,p.subscription_expiry,p.quota_usage,p.payment_events,now]),
    listNotifications:async(u,kinds,limit)=>(await q('SELECT id,kind,target_id,details,created_at,read_at FROM saas_customer_notifications WHERE tenant_id=$1 AND recipient_id=$2 AND kind=ANY($3::text[]) ORDER BY created_at DESC,id DESC LIMIT $4',[t,u,kinds,limit])).rows,
    unreadCount:async(u,kinds)=>(await one('SELECT count(*)::text AS n FROM saas_customer_notifications WHERE tenant_id=$1 AND recipient_id=$2 AND kind=ANY($3::text[]) AND read_at IS NULL',[t,u,kinds])).n,
    acknowledge:async(u,id,kinds,now)=>!!await one('UPDATE saas_customer_notifications SET read_at=COALESCE(read_at,$4) WHERE tenant_id=$1 AND recipient_id=$2 AND id=$3 AND kind=ANY($5::text[]) RETURNING id',[t,u,id,now,kinds]),
    claimRecipients:async limit=>{await q('INSERT INTO saas_notification_recipient_cursor(tenant_id) VALUES($1) ON CONFLICT DO NOTHING',[t]);const {last_recipient_id:cursor}=await one('SELECT last_recipient_id FROM saas_notification_recipient_cursor WHERE tenant_id=$1 FOR UPDATE',[t]);
     const base="SELECT m.user_id FROM saas_members m JOIN saas_users u ON u.id=m.user_id WHERE m.tenant_id=$1 AND m.role IN ('customer','channel_manager') AND NOT u.disabled";
     const first=(await q(base+' AND ($2::text IS NULL OR m.user_id>$2) ORDER BY m.user_id LIMIT $3',[t,cursor,limit])).rows.map(r=>r.user_id);
     const rest=cursor&&first.length<limit?(await q(base+' AND m.user_id<=$2 ORDER BY m.user_id LIMIT $3',[t,cursor,limit-first.length])).rows.map(r=>r.user_id):[];const ids=[...first,...rest];if(ids.length)await q('UPDATE saas_notification_recipient_cursor SET last_recipient_id=$2 WHERE tenant_id=$1',[t,ids.at(-1)]);return ids;},
    subscriptionEvents:async(now,lead,lookback)=>{const active=await one(activeSubscriptionSql,[t,now]);if(active){if(new Date(active.ends_at)>new Date(now.getTime()+lead*DAY))return [];const next=await one('SELECT 1 FROM billing_subscriptions s LEFT JOIN billing_payments p ON p.order_id=s.order_id AND p.tenant_id=s.tenant_id WHERE s.tenant_id=$1 AND s.revoked_at IS NULL AND (s.order_id IS NULL OR (p.order_id IS NOT NULL AND p.refunded_at IS NULL)) AND s.starts_at<=$2 AND s.ends_at>$2 LIMIT 1',[t,active.ends_at]);return next?[]:[{kind:'subscription_expiring',target_id:active.id,ends_at:active.ends_at}];}
     const old=await one('SELECT s.id,s.ends_at FROM billing_subscriptions s LEFT JOIN billing_payments p ON p.order_id=s.order_id AND p.tenant_id=s.tenant_id WHERE s.tenant_id=$1 AND s.revoked_at IS NULL AND (s.order_id IS NULL OR (p.order_id IS NOT NULL AND p.refunded_at IS NULL)) AND s.ends_at<=$2 AND s.ends_at>=$3 ORDER BY s.ends_at DESC,s.id LIMIT 1',[t,now,new Date(now.getTime()-lookback*DAY)]);return old?[{kind:'subscription_expired',target_id:old.id,ends_at:old.ends_at}]:[];},
    quotaState:async now=>{const active=await one(activeSubscriptionSql.replace('ORDER BY s.ends_at DESC,s.id','ORDER BY s.starts_at DESC,s.id DESC'),[t,now]),cap=active?.limits?.posts;if(!Array.isArray(active?.limits?.postTypes)||!active.limits.postTypes.includes('text')||!Number.isSafeInteger(cap)||cap<1||cap>2147483647)return null;const zone=(await one('SELECT quota_timezone FROM saas_queue_tenants WHERE tenant_id=$1',[t]))?.quota_timezone,day=zone?localDay(now,zone):null;if(!day)return null;
     const row=await one('SELECT COALESCE(sum(published::bigint) FILTER(WHERE day=$2::date),0)::text AS published,COALESCE(sum(uncertain::bigint) FILTER(WHERE day=$2::date),0)::text AS uncertain,COALESCE(sum(pending::bigint),0)::text AS pending FROM saas_usage WHERE tenant_id=$1',[t,day]);return {quota_day:day,cap,...row};},
    paymentEvents:async(u,from,now,limit)=>(await q(`SELECT e.* FROM (SELECT 'payment_confirmed'::text AS kind,order_id::text AS target_id,amount::text AS amount_value,currency,paid_at AS event_at FROM billing_payments WHERE tenant_id=$1 AND currency IN ('XTR','IRR') AND paid_at>=$3 AND paid_at<=$4 UNION ALL SELECT 'payment_refunded',order_id::text,amount::text,currency,refunded_at FROM billing_payments WHERE tenant_id=$1 AND currency IN ('XTR','IRR') AND refunded_at>=$3 AND refunded_at<=$4) e WHERE NOT EXISTS(SELECT 1 FROM saas_customer_notifications n WHERE n.tenant_id=$1 AND n.recipient_id=$2 AND n.dedup_key=e.kind||':'||e.target_id) ORDER BY e.event_at,e.kind,e.target_id LIMIT $5`,[t,u,from,now,limit])).rows,
    insertNotice:async n=>!!await one('INSERT INTO saas_customer_notifications(tenant_id,recipient_id,id,kind,target_id,details,created_at,dedup_key) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8) ON CONFLICT DO NOTHING RETURNING id',[t,n.recipient_id,n.id,n.kind,n.target_id,JSON.stringify(n.details),n.created_at,n.dedup_key]),
   };return fn(tx);
  })
 };
}
