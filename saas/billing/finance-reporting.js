import {canAdmin} from '../admin/auth.js';
export class FinanceReportError extends Error{constructor(code){super(code);this.code=code;this.name='FinanceReportError';}}
const fail=code=>{throw new FinanceReportError(code);};
const roles=new Set(['super_admin','administrator','finance_manager']),DAY=86400000;
const id=x=>typeof x==='string'&&x.length>0&&x.length<=128?x:fail('INVALID_SCOPE');
const userId=x=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x)&&BigInt(x)<=4503599627370495n?x:fail('INVALID_SCOPE');
const bounded=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max?x:fail('INVALID_LIMIT');
function date(x){if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)?$/.test(x))fail('INVALID_WINDOW');const d=new Date(x);if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==x.slice(0,10))fail('INVALID_WINDOW');return d;}
function windowFor(input,now){const end=input.to===undefined?now:date(input.to),start=input.from===undefined?new Date(end.getTime()-30*DAY):date(input.from);if(!Number.isFinite(now.getTime())||end>now||end<=start||end-start>366*DAY)fail('INVALID_WINDOW');return {start,end,asOf:now,public:{from:start.toISOString(),to:end.toISOString(),asOf:now.toISOString()}};}
function decimal(v,signed=false){const s=typeof v==='bigint'?String(v):typeof v==='number'&&Number.isSafeInteger(v)?String(v):v;if(typeof s!=='string'||!(signed?/^-?\d+$/:/^\d+$/).test(s))fail('REPORT_DATA_INVALID');return BigInt(s).toString();}
const add=(a,b)=>String(BigInt(a)+BigInt(b));
function receiptRows(r){const received=decimal(r.received_xtr),refunded=decimal(r.refunded_xtr);return {currency:'XTR',confirmedReceiptCount:decimal(r.receipt_count),confirmedReceivedXtr:received,confirmedRefundCount:decimal(r.refund_count),confirmedRefundedXtr:refunded,netConfirmedXtr:String(BigInt(received)-BigInt(refunded))};}
const stateKeys=['active','expired','scheduled','revoked','refunded','inconsistent'];
const subscriptionRows=r=>Object.fromEntries(stateKeys.map(k=>[k,decimal(r[k])]));
const aiKeys={chargedMicrousd:'charged_microusd',uncertainMicrousd:'uncertain_microusd',reservedMicrousd:'reserved_microusd',chargedTokens:'charged_tokens',uncertainTokens:'uncertain_tokens',reservedTokens:'reserved_tokens',chargedCount:'charged_count',uncertainCount:'uncertain_count',reservedCount:'reserved_count',releasedCount:'released_count'};
function ledgerItem(r){const amount=decimal(r.amount_xtr,true);if(r.event_type!=='receipt'&&r.event_type!=='refund'||r.event_type==='receipt'&&BigInt(amount)<=0n||r.event_type==='refund'&&BigInt(amount)>=0n)fail('REPORT_DATA_INVALID');return {eventType:r.event_type,eventAt:new Date(r.event_at).toISOString(),tenantId:String(r.tenant_id),orderId:String(r.order_id),planId:String(r.plan_id),planVersionId:String(r.plan_version_id),planName:String(r.plan_name),amountXtr:amount};}
function textCell(value){let s=String(value);if(/^[\s\uFEFF\u200B-\u200F\u202A-\u202E]*[=+\-@]/u.test(s)||/^[\s\x00-\x1f\x7f-\x9f\uFEFF]/u.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
const csvHeaders=['event_type','event_at_utc','tenant_id','order_id','plan_id','plan_version_id','plan_name','amount_xtr'];
function csvFor(items){return [csvHeaders.join(','),...items.map(r=>[r.eventType,r.eventAt,r.tenantId,r.orderId,r.planId,r.planVersionId,r.planName].map(textCell).concat([decimal(r.amountXtr,true)]).join(','))].join('\r\n')+'\r\n';}
function adminAuth(p){if(!canAdmin(p,'billing.read')||!roles.has(p.role))fail('ACCESS_DENIED');}
async function adminCheck(tx,p){const a=await tx.getAdmin(p.id);if(!a?.active||!roles.has(a.role))fail('ACCESS_DENIED');}
/** Financial reporting reads actual internal ledgers only. No provider, payment, FX, MRR or profit calculations. */
export function createFinanceReportingService(repo,{clock=()=>new Date(),maxTenants=500,exportMax=500}={}){
 if(!repo||typeof repo.transaction!=='function'||!Number.isSafeInteger(maxTenants)||maxTenants<1||maxTenants>1000||!Number.isSafeInteger(exportMax)||exportMax<1||exportMax>1000)throw Error('INVALID_REPORT_CONFIG');
 async function access(tx,input,admin){if(admin){adminAuth(input.principal);await adminCheck(tx,input.principal);const tid=input.tenantId==null?null:id(input.tenantId);if(tid!==null&&!(await tx.getTenants(tid,1)).length)fail('TENANT_NOT_FOUND');return tid;}const tid=id(input.tenantId),uid=userId(input.userId);if(!await tx.getMember(tid,uid))fail('ACCESS_DENIED');return tid;}
 async function report(input,admin){if(admin)adminAuth(input.principal);const window=windowFor(input,clock()),limit=bounded(input.limit??100,1,200);return repo.transaction(async tx=>{
  const tid=await access(tx,input,admin),tenantIds=tid!==null?[tid]:await tx.getTenants(null,maxTenants+1);if(tenantIds.length>maxTenants)fail('TENANT_SCOPE_TOO_LARGE');
  const receipts=receiptRows(await tx.receiptTotals(tid,window.start,window.end)),subscriptions=subscriptionRows(await tx.subscriptionCounts(tid,window.asOf));
  const ai=Object.fromEntries(Object.keys(aiKeys).map(k=>[k,'0']));for(const tenant of tenantIds){const row=await tx.aiTotals(tenant,window.start,window.end);for(const [k,column] of Object.entries(aiKeys))ai[k]=add(ai[k],decimal(row[column]));}
  ai.unit='microUSD';ai.tenantCount=String(tenantIds.length);ai.cohort='reservation_created_at';
  const rows=await tx.ledgerRows(tid,window.start,window.end,limit+1);return {window:window.public,scope:{tenantId:tid},receipts,subscriptions,ai,ledger:{items:rows.slice(0,limit).map(ledgerItem),truncated:rows.length>limit}};
 });}
 async function exportCsv(input,admin){if(admin)adminAuth(input.principal);const window=windowFor(input,clock()),limit=bounded(input.limit??exportMax,1,exportMax);return repo.transaction(async tx=>{
  const tid=await access(tx,input,admin),rows=await tx.ledgerRows(tid,window.start,window.end,limit+1);if(rows.length>limit)fail('EXPORT_ROW_LIMIT');const items=rows.map(ledgerItem);return {csv:csvFor(items),filename:'sendpost-xtr-ledger-'+window.public.from.slice(0,10)+'-'+window.public.to.slice(0,10)+'.csv',contentType:'text/csv; charset=utf-8',rowCount:items.length,window:window.public,scope:{tenantId:tid}};
 });}
 return {adminReport:(input={})=>report(input,true),customerReport:(input={})=>report(input,false),adminCsv:(input={})=>exportCsv(input,true),customerCsv:(input={})=>exportCsv(input,false)};
}
const receiptSql=`SELECT (count(*) FILTER(WHERE paid_at>=$2 AND paid_at<$3))::text AS receipt_count,
 COALESCE(sum(amount) FILTER(WHERE paid_at>=$2 AND paid_at<$3),0)::text AS received_xtr,
 (count(*) FILTER(WHERE refunded_at>=$2 AND refunded_at<$3))::text AS refund_count,
 COALESCE(sum(amount) FILTER(WHERE refunded_at>=$2 AND refunded_at<$3),0)::text AS refunded_xtr
 FROM billing_payments WHERE currency='XTR' AND ($1::text IS NULL OR tenant_id=$1) AND ((paid_at>=$2 AND paid_at<$3) OR (refunded_at>=$2 AND refunded_at<$3))`;
const subscriptionSql=`WITH states AS (SELECT CASE WHEN s.order_id IS NOT NULL AND (p.order_id IS NULL OR o.id IS NULL OR p.amount<>o.amount OR p.currency<>o.currency OR p.currency NOT IN ('XTR','IRR') OR (p.refunded_at IS NOT NULL AND s.revoked_at IS NULL)) THEN 'inconsistent'
 WHEN p.refunded_at IS NOT NULL THEN 'refunded' WHEN s.revoked_at IS NOT NULL THEN 'revoked' WHEN s.starts_at>$2 THEN 'scheduled' WHEN s.ends_at<=$2 THEN 'expired' ELSE 'active' END AS status
 FROM billing_subscriptions s LEFT JOIN billing_orders o ON o.id=s.order_id AND o.tenant_id=s.tenant_id LEFT JOIN billing_payments p ON p.order_id=s.order_id AND p.tenant_id=s.tenant_id WHERE ($1::text IS NULL OR s.tenant_id=$1))
 SELECT ${stateKeys.map(k=>`(count(*) FILTER(WHERE status='${k}'))::text AS ${k}`).join(',')} FROM states`;
const aiSql=`SELECT COALESCE(sum(charged_microusd) FILTER(WHERE state='charged'),0)::text AS charged_microusd,
 COALESCE(sum(charged_microusd) FILTER(WHERE state='uncertain'),0)::text AS uncertain_microusd,
 COALESCE(sum(max_microusd) FILTER(WHERE state='reserved'),0)::text AS reserved_microusd,
 COALESCE(sum(charged_tokens) FILTER(WHERE state='charged'),0)::text AS charged_tokens,
 COALESCE(sum(charged_tokens) FILTER(WHERE state='uncertain'),0)::text AS uncertain_tokens,
 COALESCE(sum(max_tokens) FILTER(WHERE state='reserved'),0)::text AS reserved_tokens,
 (count(*) FILTER(WHERE state='charged'))::text AS charged_count,(count(*) FILTER(WHERE state='uncertain'))::text AS uncertain_count,
 (count(*) FILTER(WHERE state='reserved'))::text AS reserved_count,(count(*) FILTER(WHERE state='released'))::text AS released_count
 FROM saas_ai_reservations WHERE tenant_id=$1 AND created_at>=$2 AND created_at<$3`;
const ledgerSql=`SELECT * FROM (
 SELECT 'receipt'::text AS event_type,p.paid_at AS event_at,p.tenant_id,p.order_id,o.plan_id,o.plan_version_id,o.name AS plan_name,p.amount::text AS amount_xtr
 FROM billing_payments p JOIN billing_orders o ON o.id=p.order_id AND o.tenant_id=p.tenant_id WHERE p.currency='XTR' AND ($1::text IS NULL OR p.tenant_id=$1) AND p.paid_at>=$2 AND p.paid_at<$3
 UNION ALL
 SELECT 'refund'::text,p.refunded_at,p.tenant_id,p.order_id,o.plan_id,o.plan_version_id,o.name,(-p.amount)::text
 FROM billing_payments p JOIN billing_orders o ON o.id=p.order_id AND o.tenant_id=p.tenant_id WHERE p.currency='XTR' AND ($1::text IS NULL OR p.tenant_id=$1) AND p.refunded_at>=$2 AND p.refunded_at<$3
 ) events ORDER BY event_at DESC,event_type,order_id LIMIT $4`;
export function createFinanceReportingRepository(pool){return {async transaction(fn){const db=await pool.connect();const q=(sql,p=[])=>db.query(sql,p),one=async(...args)=>(await q(...args)).rows[0]??null;try{
 await q('BEGIN ISOLATION LEVEL REPEATABLE READ');const tx={
  getAdmin:id=>one('SELECT id,role,active FROM saas_admins WHERE id=$1 FOR SHARE',[id]),
  // Financial account owner only; a delegated channel manager does not gain ledger access.
  getMember:async(t,u)=>!!await one("SELECT 1 FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.role='customer' AND NOT u.disabled AND NOT t.disabled FOR SHARE OF m,u,t",[t,u]),
  getTenants:async(t,l)=>(await q('SELECT id FROM saas_tenants WHERE ($1::text IS NULL OR id=$1) ORDER BY id LIMIT $2',[t,l])).rows.map(r=>r.id),
  receiptTotals:(t,f,to)=>one(receiptSql,[t,f,to]),subscriptionCounts:(t,asOf)=>one(subscriptionSql,[t,asOf]),
  aiTotals:async(t,f,to)=>{await q("SELECT set_config('app.tenant_id',$1,true)",[t]);return one(aiSql,[t,f,to]);},
  ledgerRows:async(t,f,to,limit)=>(await q(ledgerSql,[t,f,to,limit])).rows,
 };const result=await fn(tx);await q("SELECT set_config('app.tenant_id','',true)");await q('COMMIT');return result;}catch(e){try{await q('ROLLBACK');}catch{}throw e;}finally{db.release();}}};}
