import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
export class ReceiptRecoveryError extends Error{constructor(code){super(code);this.code=code;this.name='ReceiptRecoveryError';}}
const fail=code=>{throw new ReceiptRecoveryError(code);};
const digest=x=>createHash('sha256').update(x).digest('hex');
const secretValid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{16,256}$/.test(x);
const identity=x=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x)&&BigInt(x)<=4503599627370495n?x:fail('INVALID_RECEIPT_IDENTITY');
const updateId=x=>{const s=typeof x==='number'&&Number.isSafeInteger(x)?String(x):x;if(typeof s!=='string'||!/^(?:0|[1-9]\d{0,15})$/.test(s)||BigInt(s)>BigInt(Number.MAX_SAFE_INTEGER))fail('INVALID_RECEIPT');return s;};
const payloadValid=x=>typeof x==='string'&&/^sp:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
function normalize(kind,botId,uid,payer,payment){
 if(!payment||typeof payment!=='object'||Array.isArray(payment)||typeof payment.currency!=='string'||!/^[A-Z]{3}$/.test(payment.currency)||!Number.isSafeInteger(payment.total_amount)||payment.total_amount<1||typeof payment.invoice_payload!=='string'||Buffer.byteLength(payment.invoice_payload)<1||Buffer.byteLength(payment.invoice_payload)>128||typeof payment.telegram_payment_charge_id!=='string'||payment.telegram_payment_charge_id.length<1||payment.telegram_payment_charge_id.length>128||/[\x00-\x1f\x7f]/.test(payment.telegram_payment_charge_id))fail('INVALID_RECEIPT');
 const row={bot_id:botId,update_id:updateId(uid),kind,payer_id:kind==='successful_payment'?identity(payer):null,currency:payment.currency,amount:String(payment.total_amount),invoice_payload:payment.invoice_payload,charge_id:payment.telegram_payment_charge_id,recurring:kind==='successful_payment'&&(payment.is_recurring===true||payment.is_first_recurring===true||payment.subscription_expiration_date!=null)};
 return {...row,receipt_hash:digest(JSON.stringify(row))};
}
const deterministic=new Set(['INVALID_PAYMENT','INVALID_PAYLOAD','INVALID_ID','INVALID_PAYER','INVALID_AMOUNT','PAYMENT_MISMATCH','ORDER_ALREADY_PAID','ORDER_NOT_CHECKED_OUT','PROMOTION_STATE_MISMATCH']);
const currentStatus=row=>row?.state==='applied'?{status:'duplicate',notify:false}:row?.state==='review'?{status:'review',notify:false}:{status:'retry',notify:false};
/** Only trusted, secret-verified customer-bot ingress writes the inbox. The worker replays the original minimal receipt, never creates a purchase or activates a channel. */
export function createReceiptRecovery(repo,{botId,webhookSecret,billing,refundService,clock=()=>new Date(),workerEnabled=false,maxAttempts=8,leaseMs=60000,retryBaseMs=5000,batchSize=20}={}){
 identity(botId);if(!repo||typeof repo.record!=='function'||!secretValid(webhookSecret)||!billing||typeof billing.successfulPayment!=='function'||!refundService||typeof refundService.confirmTelegramRefund!=='function'||typeof workerEnabled!=='boolean'||!Number.isSafeInteger(maxAttempts)||maxAttempts<1||maxAttempts>20||!Number.isSafeInteger(leaseMs)||leaseMs<10000||leaseMs>300000||!Number.isSafeInteger(retryBaseMs)||retryBaseMs<1000||retryBaseMs>60000||!Number.isSafeInteger(batchSize)||batchSize<1||batchSize>100)throw Error('INVALID_RECEIPT_RECOVERY_CONFIG');
 const expected=Buffer.from(digest(webhookSecret),'hex');
 function verified(secret){if(!secretValid(secret)||!timingSafeEqual(expected,Buffer.from(digest(secret),'hex')))fail('UNVERIFIED_RECEIPT');}
 async function process(uid){
  const now=clock(),token=randomUUID(),row=await repo.claim(botId,uid,token,now,new Date(now.getTime()+leaseMs),maxAttempts);
  if(!row){const exhausted=await repo.exhaust(botId,uid,now,maxAttempts);if(exhausted)return {status:'review',notify:true};return currentStatus(await repo.get(botId,uid));}
  const finish=async(state,code=null,next=null)=>await repo.finish(botId,uid,token,state,clock(),code,next);
  if(row.recurring){return await finish('review','UNSUPPORTED_RECURRING')?{status:'review',notify:true}:{status:'retry',notify:false};}
  if(row.currency!=='XTR'||!payloadValid(row.invoice_payload)||Number(row.amount)>2147483647){return await finish('review','UNSUPPORTED_RECEIPT')?{status:'review',notify:true}:{status:'retry',notify:false};}
  const receipt={currency:row.currency,total_amount:Number(row.amount),invoice_payload:row.invoice_payload,telegram_payment_charge_id:row.charge_id};
  let result;
  try{
   if(row.kind==='successful_payment'){
    result=await billing.successfulPayment({from:{id:row.payer_id},successful_payment:receipt});
    if(!result||typeof result.duplicate!=='boolean'||result.orderId!==row.invoice_payload.slice(3))throw Error('unconfirmed_billing_result');
   }else{
    result=await refundService.confirmTelegramRefund({update:{update_id:Number(row.update_id),message:{refunded_payment:receipt}},secret:webhookSecret});
    if(!result||typeof result.duplicate!=='boolean'||typeof result.refundId!=='string'||!result.refundId)throw Error('unconfirmed_refund_result');
   }
  }catch(e){
   // Unknown/transient failures and refund-before-payment retry the same verified data. Deterministic success conflicts require manual review.
   const terminal=row.kind==='successful_payment'&&deterministic.has(e?.code),last=Number(row.attempts)>=maxAttempts;
   if(terminal||last)return await finish('review',terminal?'BILLING_REJECTED':'RECOVERY_LIMIT')?{status:'review',notify:true}:{status:'retry',notify:false};
   const delay=Math.min(300000,retryBaseMs*2**Math.min(Number(row.attempts)-1,10));await finish('pending','RECONCILIATION_RETRY',new Date(clock().getTime()+delay));return {status:'retry',notify:false};
  }
  // If this write fails after the financial transaction committed, leave the durable processing lease; replay uses the ledger's idempotence.
  if(!await finish('applied'))return {status:'retry',notify:false};
  return result.duplicate?{status:'duplicate',notify:false}:{status:'applied',notify:true};
 }
 async function receive(row){const stored=await repo.record(row,clock());if(!stored||stored.receipt_hash!==row.receipt_hash)fail('RECEIPT_CONFLICT');if(stored.state==='applied'||stored.state==='review')return currentStatus(stored);return process(row.update_id);}
 return {
  async acceptSuccessful({updateId:uid,userId,payment,secret}={}){verified(secret);return receive(normalize('successful_payment',botId,uid,userId,payment));},
  async acceptRefund({update,secret}={}){verified(secret);return receive(normalize('refunded_payment',botId,update?.update_id,null,update?.message?.refunded_payment));},
  async tick(){if(!workerEnabled)return {enabled:false,scanned:0,applied:0,review:0,retry:0};const rows=await repo.due(botId,clock(),batchSize),out={enabled:true,scanned:rows.length,applied:0,review:0,retry:0};for(const uid of rows){try{const r=await process(String(uid));out[r.status==='duplicate'?'applied':r.status]++;}catch{out.retry++;}}return out;},
  summary(){return repo.summary(botId);}
 };
}
export function createReceiptInboxRepository(pool){
 async function transaction(fn){const db=await pool.connect();const q=(sql,p=[])=>db.query(sql,p),one=async(...args)=>(await q(...args)).rows[0]??null;try{await q('BEGIN');const result=await fn(q,one);await q('COMMIT');return result;}catch(e){try{await q('ROLLBACK');}catch{}throw e;}finally{db.release();}}
 return {
  record:(r,now)=>transaction(async(q,one)=>{await q(`INSERT INTO billing_receipt_inbox(bot_id,update_id,kind,payer_id,currency,amount,invoice_payload,charge_id,recurring,receipt_hash,state,received_at,next_attempt_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending',$11,$11) ON CONFLICT(bot_id,update_id) DO NOTHING`,[r.bot_id,r.update_id,r.kind,r.payer_id,r.currency,r.amount,r.invoice_payload,r.charge_id,r.recurring,r.receipt_hash,now]);return one('SELECT * FROM billing_receipt_inbox WHERE bot_id=$1 AND update_id=$2',[r.bot_id,r.update_id]);}),
  get:(bot,uid)=>transaction((q,one)=>one('SELECT * FROM billing_receipt_inbox WHERE bot_id=$1 AND update_id=$2',[bot,uid])),
  claim:(bot,uid,token,now,leaseUntil,max)=>transaction((q,one)=>one(`UPDATE billing_receipt_inbox SET state='processing',attempts=attempts+1,lease_token=$3,lease_until=$5,next_attempt_at=NULL WHERE bot_id=$1 AND update_id=$2 AND attempts<$6 AND ((state='pending' AND next_attempt_at<=$4) OR (state='processing' AND lease_until<=$4)) RETURNING *`,[bot,uid,token,now,leaseUntil,max])),
  exhaust:(bot,uid,now,max)=>transaction(async(q,one)=>!!await one(`UPDATE billing_receipt_inbox SET state='review',last_error_code='RECOVERY_LIMIT',finished_at=$3,next_attempt_at=NULL,lease_token=NULL,lease_until=NULL WHERE bot_id=$1 AND update_id=$2 AND attempts>=$4 AND ((state='pending' AND next_attempt_at<=$3) OR (state='processing' AND lease_until<=$3)) RETURNING update_id`,[bot,uid,now,max])),
  finish:(bot,uid,token,state,now,code,next)=>transaction(async(q,one)=>!!await one(`UPDATE billing_receipt_inbox SET state=$4,last_error_code=$6,next_attempt_at=$7,finished_at=CASE WHEN $4 IN ('applied','review') THEN $5::timestamptz ELSE NULL::timestamptz END,lease_token=NULL,lease_until=NULL WHERE bot_id=$1 AND update_id=$2 AND state='processing' AND lease_token=$3 RETURNING update_id`,[bot,uid,token,state,now,code,next])),
  due:(bot,now,limit)=>transaction(async q=>(await q(`SELECT update_id FROM billing_receipt_inbox WHERE bot_id=$1 AND ((state='pending' AND next_attempt_at<=$2) OR (state='processing' AND lease_until<=$2)) ORDER BY COALESCE(next_attempt_at,lease_until),update_id LIMIT $3`,[bot,now,limit])).rows.map(r=>String(r.update_id))),
  summary:bot=>transaction(async(q,one)=>one(`SELECT (count(*) FILTER(WHERE state='pending'))::text AS pending,(count(*) FILTER(WHERE state='processing'))::text AS processing,(count(*) FILTER(WHERE state='applied'))::text AS applied,(count(*) FILTER(WHERE state='review'))::text AS review FROM billing_receipt_inbox WHERE bot_id=$1`,[bot])),
 };
}
