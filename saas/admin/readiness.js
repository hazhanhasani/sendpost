import {canAdmin} from './auth.js';
import {transaction} from '../core/store.js';
import {readSourceRuntime} from '../sources/runtime.js';
const item=(key,state,label,detail,section)=>({key,state,label,detail,...(section?{section}:{})});
const truth=x=>x===true;
export function createLaunchReadiness({snapshot,monitoring,botLifecycle,mediaReadiness,aiAdmission,publicationAdmission,paymentReadiness}={}){
 if(typeof snapshot!=='function')throw Error('readiness_unavailable');
 return {async status(principal){
  if(!canAdmin(principal,'system.write')||principal.role!=='super_admin')throw Error('permission_denied');
  const s=await snapshot(principal);if(!s)throw Error('permission_denied');
  let mon=null,bot=null,media=null,ai=null,publication=null,payments=null;try{mon=await monitoring?.sample()}catch{}try{bot=await botLifecycle?.status({principal})}catch{}try{media=await mediaReadiness?.()}catch{}
  try{ai=await aiAdmission?.status(principal)}catch{}
  try{publication=await publicationAdmission?.status()}catch{}
  try{payments=await paymentReadiness?.(principal)}catch{}
  const services=mon?.services,healthy=services&&['database','redis','worker'].every(x=>services[x]?.state==='ready');
  const flag=name=>s.flags?.[name]===true;
  const activePriced=s.activePlans>0||payments?.webPriced===true;
  const paymentEnabled=payments?.stars===true||payments?.bluepal===true;
  const items=[
   item('infrastructure',healthy?'ready':services?'blocked':'unavailable','Container services',healthy?'Database, Redis and worker heartbeat ready':'One or more service checks are unavailable or unhealthy','admin-monitoring'),
   item('owner_mfa','ready','Owner MFA','Authenticated active owner','admin-system'),
   item('customer_bot',bot?.admissionEnabled?'ready':s.botConfigured?'staged':'missing','Independent customer bot',bot?.admissionEnabled?'Public registration enabled':s.botConfigured?'Dedicated bot configured; admission not certified':'Dedicated bot credential is not configured','admin-bot'),
   item('webhook_secret',bot?.admissionEnabled?'ready':bot?.secretConfigured?'staged':bot?'missing':'unavailable','Webhook readiness',bot?.admissionEnabled?'HTTPS webhook registered':bot?.secretConfigured?'Separate secret present; ingress certification pending':'Dedicated webhook secret unavailable or missing','admin-bot-health'),
   item('commercial_credential',s.credentialConfigured?'staged':'missing','Commercial AI credential',s.credentialConfigured?'Encrypted dedicated credential; provider not certified':'No dedicated commercial credential configured','admin-provider-credential'),
   item('model_catalog',s.enabledModels>0?'staged':'missing','Model catalog',s.enabledModels>0?'Enabled models configured; pricing/capability test pending':'No enabled commercial model configured','admin-providers'),
   item('plans',activePriced?(paymentEnabled?'ready':'staged'):'missing','Commercial plans',activePriced?(paymentEnabled?'Active priced plan offers; eligible checkout enabled':'Active plan offers configured; checkout not enabled'):'No active priced plan configured','admin-plans'),
   item('media_storage',media?.admissionEnabled===true?'ready':'blocked','Private media storage',media?'Volume: '+media.volume.state+'; scanner: '+media.scanner.state+'; decoder: '+media.decoder.state+'; recovery: '+media.backupRestore.state:'Volume, decoder/scanner and recovery certification pending','admin-media-storage'),
   item('payment_certification',paymentEnabled?'ready':flag('live_billing')?'blocked':'staged','Payment admission',payments?'Stars: '+(payments.stars===true?'enabled':'disabled')+'; standalone BluePal: '+(payments.bluepal===true?'enabled':'disabled')+'; outbound refunds not certified':flag('live_billing')?'Unexpected live flag; payment approval pending':'Explicit owner certification and priced offer required','admin-system'),
   item('ai_certification',ai?.enabled?'ready':flag('ai_inference')?'blocked':'staged','AI draft admission',ai?.enabled?'Owner permission, fresh priced catalog and bounded draft-only inference enabled':ai?.reason?'Owner AI gate: '+ai.reason:flag('ai_inference')?'Unexpected live flag; staging remains locked':'Real provider and budget verification pending',ai?'admin-ai-runtime':'admin-system'),
   item('publication_certification',publication?.active?'ready':flag('customer_publish')?'blocked':'staged','Manual text publication',publication?.active?'Explicitly approved customer text only; automatic posting remains disabled':flag('customer_publish')?'Admission stale or unavailable; publication is blocked':'Disabled until explicit owner activation','admin-system'),
   item('source_refresh',s.sourceRuntime?.enabled===true?'ready':flag('source_refresh')?'blocked':'staged','Source refresh',s.sourceRuntime?.enabled===true?'Owner-certified public text collection enabled; last fresh retrieval: '+(s.sourceRuntime.lastSuccessfulAt?new Date(s.sourceRuntime.lastSuccessfulAt).toISOString():'none'):'Approved source network collection disabled or certification expired','admin-system'),
   item('schedule_planning',s.scheduleRuntimeReady===true?'ready':flag('schedule_planning')?'blocked':'staged','Calendar proposal planning',s.scheduleRuntimeReady===true?'Owner-enabled calendar proposal worker; automatic draft and publication pipeline is not certified':flag('schedule_planning')?'Planning admission or maintenance blocks worker':'Calendar preview available; durable planning is off; no publishing jobs are created','admin-schedule-runtime')
  ];
  return {items,liveEnabled:false,productionReady:false};
 }}
}
export function createReadinessSnapshot(pool,{sourceRuntime=false}={}){return principal=>transaction(pool,async c=>{
 const owner=(await c.query("SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role='super_admin' FOR SHARE",[principal.id])).rows[0];if(!owner)return null;
 const r=(await c.query("SELECT EXISTS(SELECT 1 FROM saas_customer_bot_config) AS bot_configured,EXISTS(SELECT 1 FROM saas_commercial_ai_credentials WHERE provider_id='freemodel' AND state='configured') AS credential_configured,(SELECT count(*)::int FROM saas_ai_models WHERE enabled) AS enabled_models,(SELECT count(*)::int FROM billing_plans p JOIN billing_plan_versions v ON p.current_version_id=v.id WHERE p.active AND v.amount>0) AS active_plans")).rows[0];
 const flags=Object.fromEntries((await c.query('SELECT name,enabled FROM saas_feature_flags')).rows.map(x=>[x.name,truth(x.enabled)]));
 const scheduleRuntime=(await c.query('SELECT enabled FROM saas_schedule_runtime WHERE singleton')).rows[0];
 return {botConfigured:truth(r.bot_configured),credentialConfigured:truth(r.credential_configured),enabledModels:r.enabled_models,activePlans:r.active_plans,flags,scheduleRuntimeReady:scheduleRuntime?.enabled===true&&flags.schedule_planning===true&&flags.customer_maintenance===false,...(sourceRuntime?{sourceRuntime:await readSourceRuntime(c)}:{})}
})}
