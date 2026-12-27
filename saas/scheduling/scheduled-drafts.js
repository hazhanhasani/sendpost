import {autoConsent} from '../queue/automatic-publication.js';
import {canAdmin} from '../admin/auth.js';
import {readAIRuntime} from '../ai/runtime-admission.js';
import {verifiedAILimits} from '../ai/postgres.js';
import {slotAllowed} from '../core/policy.js';
import {localDate,localMoment,dayWindow,validZone,validQuiet,int} from './planner.js';
const LEAD=30*60000;
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const safeActor=x=>typeof x==='string'&&/^[1-9]\d{0,19}$/.test(x);
const safeChannel=x=>typeof x==='string'&&/^-[1-9]\d{0,19}$/.test(x);
const slotId=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const scheduledDraftId=x=>slotId(x)?'scheduled-'+x:null;
export const isScheduledDraftRequest=x=>typeof x==='string'&&x.startsWith('scheduled-');
const exact=(x,fields)=>x&&typeof x==='object'&&!Array.isArray(x)&&fields.every(k=>Object.hasOwn(x,k))&&Object.keys(x).length===fields.length;
const fail=code=>({ok:false,code});
const iso=x=>new Date(x).toISOString(),one=async(c,sql,p=[])=>(await c.query(sql,p)).rows[0]??null;
const day=x=>typeof x==='string'?x.slice(0,10):iso(x).slice(0,10);
const lock=(c,t)=>c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.publication:' || $1))",[t]);
async function tx(pool,t,fn){const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('app.tenant_id',$1,true)",[t]);const v=await fn(c);await c.query('COMMIT');return v}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}}
async function gate(c,aiRevision,write=false){
 const row=await one(c,"SELECT r.*,EXISTS(SELECT 1 FROM saas_admins o WHERE o.id=r.approved_by AND o.active AND o.role='super_admin') AS approver_active FROM saas_scheduled_draft_runtime r WHERE singleton "+(write?'FOR UPDATE OF r':'FOR SHARE OF r'));
 const planning=await one(c,'SELECT enabled,revision FROM saas_schedule_runtime WHERE singleton FOR SHARE');
 const flags=Object.fromEntries((await c.query("SELECT name,enabled FROM saas_feature_flags WHERE name IN ('scheduled_draft_generation','schedule_planning','customer_maintenance','ai_inference') ORDER BY name FOR SHARE")).rows.map(x=>[x.name,x.enabled]));
 const planningReady=planning?.enabled===true&&flags.schedule_planning===true;
 return {row,planningReady,planningRevision:planning?.revision??0,aiRevision,maintenance:flags.customer_maintenance!==false,enabled:row?.enabled===true&&row.approver_active===true&&flags.scheduled_draft_generation===true&&flags.ai_inference===true&&flags.customer_maintenance===false&&planningReady&&row.planning_revision===planning.revision&&row.ai_revision===aiRevision};
}
const member=(c,t,a)=>one(c,"SELECT m.user_id FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.role='customer' AND NOT u.disabled AND NOT t.disabled FOR SHARE OF m,u,t",[t,a]);
async function subscription(c,t,when){return one(c,"SELECT id,limits,starts_at,ends_at FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL AND starts_at<=$2::timestamptz AND ends_at>$2::timestamptz ORDER BY starts_at DESC,id DESC LIMIT 1 FOR SHARE",[t,iso(when)])}
async function allowedChannel(c,t,ch,cap){return int(cap,1,2147483647)&&(await c.query('SELECT id FROM saas_channels WHERE tenant_id=$1 ORDER BY created_at,id LIMIT $2 FOR SHARE',[t,cap])).rows.some(x=>x.id===ch)}
async function candidate(c,{tenantId:t,slotId:id,aiRevision,when,handoff=null,connectionCurrent}){
 if(!safeId(t)||!slotId(id)||!int(aiRevision,1,2147483647)||!Number.isSafeInteger(when))return null;
 const g=await gate(c,aiRevision);if(!g.enabled)return null;
 const r=await one(c,`SELECT s.*,d.subscription_id,d.quota_timezone,d.quota_cap,d.planning_revision,
  co.actor_id,co.enabled AS consent_enabled,co.revision AS consent_revision,co.config_revision AS consent_config,
  cfg.revision AS current_config,cfg.enabled AS config_enabled,ch.verified,ch.paused,ch.time_zone,ch.quiet_start AS current_quiet_start,ch.quiet_end AS current_quiet_end,ch.publication_mode AS current_mode,q.quota_timezone AS current_quota
  FROM saas_schedule_slots s JOIN saas_schedule_days d ON d.tenant_id=s.tenant_id AND d.quota_day=s.quota_day
  LEFT JOIN saas_scheduled_draft_consents co ON co.tenant_id=s.tenant_id AND co.channel_id=s.channel_id
  JOIN saas_schedule_configs cfg ON cfg.tenant_id=s.tenant_id AND cfg.channel_id=s.channel_id
  JOIN saas_channels ch ON ch.tenant_id=s.tenant_id AND ch.id=s.channel_id
  JOIN saas_queue_tenants q ON q.tenant_id=s.tenant_id
  WHERE s.tenant_id=$1 AND s.id=$2 FOR SHARE OF s,d,cfg,ch,q`,[t,id]);
 if(r?.current_mode==='automatic'&&r.publication_mode==='automatic'){
  const co=await autoConsent(c,t,r.channel_id,when,connectionCurrent);if(!co)return null;
  Object.assign(r,{actor_id:co.actor_id,consent_enabled:co.enabled,consent_revision:co.revision,consent_config:co.config_revision,auto_revision:co.gate_revision});
 }else if(r){const co=await one(c,'SELECT revision,enabled,config_revision,actor_id FROM saas_scheduled_draft_consents WHERE tenant_id=$1 AND channel_id=$2 FOR SHARE',[t,r.channel_id]);if(!co||co.revision!==r.consent_revision||co.enabled!==r.consent_enabled||co.actor_id!==r.actor_id)return null;}
 if(!r||!r.consent_enabled||!r.config_enabled||!r.verified||r.paused||!safeActor(r.actor_id)||!safeChannel(r.channel_id)||!['approval','automatic'].includes(r.current_mode)||r.publication_mode!==r.current_mode||r.planning_revision!==g.planningRevision||r.config_revision!==r.current_config||r.consent_config!==r.current_config||r.timezone!==r.time_zone||r.quiet_start!==r.current_quiet_start||r.quiet_end!==r.current_quiet_end||r.quota_timezone!==r.current_quota||!validZone(r.timezone)||!validZone(r.current_quota)||!validQuiet(r.quiet_start,r.quiet_end))return null;
 if(handoff&&((handoff.automatic_revision??null)!==(r.auto_revision??null)||handoff.gate_revision!==g.row.revision||handoff.consent_revision!==r.consent_revision||handoff.ai_revision!==aiRevision||handoff.actor_id!==r.actor_id||handoff.channel_id!==r.channel_id))return null;
 const time=+new Date(r.scheduled_at),quotaDay=day(r.quota_day),local=localMoment(time,r.timezone),bounds=dayWindow(quotaDay,r.current_quota);
 const policy={zone:r.timezone,quietStart:r.quiet_start,quietEnd:r.quiet_end};
 if(!bounds||time<=when||time>when+LEAD||time<bounds.start||time>=bounds.end||localDate(when,r.current_quota)!==quotaDay||local.localDay!==day(r.local_day)||local.wallTime!==r.wall_time||!slotAllowed(policy,new Date(time))||!slotAllowed(policy,new Date(when)))return null;
 if(!await member(c,t,r.actor_id))return null;
 const sub=await subscription(c,t,when);if(!sub||sub.id!==r.subscription_id||time>=+new Date(sub.ends_at)||!verifiedAILimits(sub.limits)||!Array.isArray(sub.limits.postTypes)||!sub.limits.postTypes.includes('text')||!int(sub.limits.posts,1,2147483647)||!await allowedChannel(c,t,r.channel_id,sub.limits.channels))return null;
 const usage=await one(c,`SELECT COALESCE(sum(CASE WHEN day=$2::date THEN published::bigint+uncertain ELSE 0 END),0) AS settled,COALESCE(sum(pending::bigint),0) AS pending FROM saas_usage WHERE tenant_id=$1 AND day<=$2::date`,[t,quotaDay]);
 const queued=(await c.query(`SELECT j.id FROM saas_jobs j JOIN saas_queue_jobs q ON q.tenant_id=j.tenant_id AND q.job_id=j.id WHERE j.tenant_id=$1 AND j.state='queued' AND j.scheduled_at<$2 AND q.expires_at>GREATEST($3::timestamptz,$4::timestamptz) LIMIT 101`,[t,iso(bounds.end),iso(bounds.start),iso(when)])).rows.length;
 const used=await one(c,`SELECT count(*)::int AS n FROM saas_scheduled_draft_handoffs h JOIN saas_schedule_slots s ON s.tenant_id=h.tenant_id AND s.id=h.slot_id WHERE h.tenant_id=$1 AND s.quota_day=$2::date AND h.slot_id<>$3`,[t,quotaDay,id]);
 if(queued>100||Number(usage.settled)+Number(usage.pending)+queued+used.n>=Math.min(sub.limits.posts,r.quota_cap))return null;
 return {actorId:r.actor_id,channelId:r.channel_id,gateRevision:g.row.revision,consentRevision:r.consent_revision,aiRevision,automaticRevision:r.auto_revision??null};
}
export const getScheduledDraftCandidate=candidate;
export async function validateScheduledDraft(c,{tenantId,requestId,aiRevision,when,connectionCurrent}){
 if(!isScheduledDraftRequest(requestId))return true;
 const id=requestId.slice('scheduled-'.length);if(!slotId(id))return false;
 const link=await one(c,`SELECT h.*,d.actor_id,d.channel_id,a.gate_revision AS automatic_revision FROM saas_scheduled_draft_handoffs h JOIN saas_ai_draft_requests d ON d.tenant_id=h.tenant_id AND d.id=h.request_id LEFT JOIN saas_auto_publication_intents a ON a.tenant_id=h.tenant_id AND a.request_id=h.request_id WHERE h.tenant_id=$1 AND h.request_id=$2 AND h.slot_id=$3 FOR SHARE OF h,d`,[tenantId,requestId,id]);
 return !!link&&!!await candidate(c,{tenantId,slotId:id,aiRevision,when,handoff:link,connectionCurrent});
}
export async function linkScheduledDraft(c,{tenantId,slotId,requestId,gateRevision,consentRevision,aiRevision,automaticRevision=null,when}){
 await c.query('INSERT INTO saas_scheduled_draft_handoffs(tenant_id,slot_id,request_id,gate_revision,consent_revision,ai_revision,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[tenantId,slotId,requestId,gateRevision,consentRevision,aiRevision,iso(when)]);
 if(automaticRevision!==null)await c.query('INSERT INTO saas_auto_publication_intents(tenant_id,slot_id,request_id,gate_revision,consent_revision) VALUES($1,$2,$3,$4,$5)',[tenantId,slotId,requestId,automaticRevision,consentRevision]);
}
export function createScheduledDraftControl(pool,{now=()=>Date.now(),enabled=false}={}){
 const okOwner=p=>canAdmin(p,'system.write')&&p.role==='super_admin';
 const activeOwner=(c,p)=>okOwner(p)&&one(c,"SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role='super_admin' FOR SHARE",[p.id]);
 const safe=async fn=>{try{return await fn()}catch{return fail('scheduled_draft_unavailable')}};
 const scope=u=>u?.role==='customer'&&safeId(u.tenantId)&&safeActor(u.id)?{t:u.tenantId,a:u.id}:null;
 const status=(g,ai)=>({ok:true,enabled:enabled&&g.enabled&&ai.enabled,requested:g.row?.enabled===true,revision:g.row?.revision??null,planningReady:g.planningReady,aiReady:ai.enabled===true,maintenance:g.maintenance,lastBatchAt:g.row?.last_batch_at??null,draftOnly:true});
 let running=false;
 return {
  admin:{status:p=>!okOwner(p)?fail('permission_denied'):safe(()=>tx(pool,'',async c=>{if(!await activeOwner(c,p))return fail('permission_denied');const ai=await readAIRuntime(c,now());return status(await gate(c,ai.revision),ai)})),
   mutate:(p,input)=>!okOwner(p)?fail('permission_denied'):!exact(input,['enabled','expectedRevision','confirm'])||typeof input.enabled!=='boolean'||input.confirm!==true||!int(input.expectedRevision,0,2147483646)?fail('invalid_request'):safe(()=>tx(pool,'',async c=>{
    if(!await activeOwner(c,p))return fail('permission_denied');const ai=await readAIRuntime(c,now()),g=await gate(c,ai.revision,true);
    if(g.row?.revision!==input.expectedRevision)return fail('revision_conflict');if(input.enabled&&(!enabled||!ai.enabled||!g.planningReady||g.maintenance))return fail('scheduled_draft_unavailable');
    await c.query('UPDATE saas_scheduled_draft_runtime SET enabled=$1,revision=revision+1,planning_revision=$2,ai_revision=$3,approved_by=$4,updated_at=$5,last_tenant_id=NULL WHERE singleton',[input.enabled,g.planningRevision||null,ai.revision||null,p.id,iso(now())]);
    await c.query("UPDATE saas_feature_flags SET enabled=$1 WHERE name='scheduled_draft_generation'",[input.enabled]);
    await c.query("INSERT INTO saas_audit(actor_id,action,target_id) VALUES($1,$2,'scheduled_draft_generation')",[p.id,input.enabled?'admin.scheduled_drafts.enable':'admin.scheduled_drafts.disable']);
    return status(await gate(c,ai.revision),ai);
   }))},
  customer:{list:u=>{const s=scope(u);return !s?fail('permission_denied'):safe(()=>tx(pool,s.t,async c=>{if(!await member(c,s.t,s.a))return fail('permission_denied');const ai=await readAIRuntime(c,now()),g=await gate(c,ai.revision);
   const rows=(await c.query(`SELECT ch.id AS "channelId",ch.title,ch.verified,ch.paused,ch.publication_mode AS "publicationMode",cfg.revision AS "configRevision",cfg.enabled AS "configEnabled",COALESCE(co.revision,0) AS revision,COALESCE(co.enabled,false) AS enabled,co.config_revision AS "consentConfigRevision" FROM saas_channels ch LEFT JOIN saas_schedule_configs cfg ON cfg.tenant_id=ch.tenant_id AND cfg.channel_id=ch.id LEFT JOIN saas_scheduled_draft_consents co ON co.tenant_id=ch.tenant_id AND co.channel_id=ch.id WHERE ch.tenant_id=$1 ORDER BY ch.created_at,ch.id LIMIT 100`,[s.t])).rows;
   return {ok:true,enabled:enabled&&g.enabled&&ai.enabled,items:rows,draftOnly:true};}))},
   consent:(u,input)=>{const s=scope(u);return !s?fail('permission_denied'):!exact(input,['channelId','enabled','expectedRevision','expectedConfigRevision','confirm'])||!safeChannel(input.channelId)||typeof input.enabled!=='boolean'||input.confirm!==true||!int(input.expectedRevision,0,2147483646)||!int(input.expectedConfigRevision,1,2147483647)?fail('invalid_request'):safe(()=>tx(pool,s.t,async c=>{
    await lock(c,s.t);await c.query('SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[s.t]);if(!await member(c,s.t,s.a))return fail('permission_denied');
    const cfg=await one(c,`SELECT c.revision,c.enabled,ch.verified,ch.paused,ch.publication_mode FROM saas_schedule_configs c JOIN saas_channels ch ON ch.tenant_id=c.tenant_id AND ch.id=c.channel_id WHERE c.tenant_id=$1 AND c.channel_id=$2 FOR SHARE OF c,ch`,[s.t,input.channelId]);
    const old=await one(c,'SELECT revision FROM saas_scheduled_draft_consents WHERE tenant_id=$1 AND channel_id=$2 FOR UPDATE',[s.t,input.channelId]);if(cfg?.revision!==input.expectedConfigRevision||(old?.revision??0)!==input.expectedRevision)return fail('revision_conflict');
    if(input.enabled){const sub=await subscription(c,s.t,now());if(!cfg.enabled||!cfg.verified||cfg.paused||cfg.publication_mode!=='approval'||!verifiedAILimits(sub?.limits)||!sub.limits.postTypes?.includes('text')||!await allowedChannel(c,s.t,input.channelId,sub.limits.channels))return fail('channel_unavailable');}
    const revision=input.expectedRevision+1;await c.query(`INSERT INTO saas_scheduled_draft_consents(tenant_id,channel_id,enabled,revision,config_revision,actor_id,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(tenant_id,channel_id) DO UPDATE SET enabled=EXCLUDED.enabled,revision=EXCLUDED.revision,config_revision=EXCLUDED.config_revision,actor_id=EXCLUDED.actor_id,updated_at=EXCLUDED.updated_at`,[s.t,input.channelId,input.enabled,revision,cfg.revision,s.a,iso(now())]);
    await c.query(`UPDATE saas_ai_draft_requests d SET status='failed',result_code='scheduled_authorization_changed',updated_at=$3 WHERE d.tenant_id=$1 AND d.channel_id=$2 AND d.status='pending' AND EXISTS(SELECT 1 FROM saas_scheduled_draft_handoffs h WHERE h.tenant_id=d.tenant_id AND h.request_id=d.id)`,[s.t,input.channelId,iso(now())]);
    await c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[s.t,s.a,input.enabled?'scheduled_drafts.consent':'scheduled_drafts.revoke',input.channelId]);return {ok:true,revision,enabled:input.enabled};
   }))}},
  worker:{async tick(prepareSlot){
   const result={attempted:0,prepared:0,failed:0};if(!enabled||running||typeof prepareSlot!=='function')return result;running=true;
   try{const tenants=await tx(pool,'',async c=>{const ai=await readAIRuntime(c,now()),g=await gate(c,ai.revision,true);if(!ai.enabled||!g.enabled)return [];
    const cursor=g.row.last_tenant_id;const first=(await c.query('SELECT id FROM saas_tenants WHERE NOT disabled AND ($1::text IS NULL OR id COLLATE "C">$1 COLLATE "C") ORDER BY id COLLATE "C" LIMIT 4',[cursor])).rows;
    const rest=cursor&&first.length<4?(await c.query('SELECT id FROM saas_tenants WHERE NOT disabled AND id COLLATE "C"<=$1 COLLATE "C" ORDER BY id COLLATE "C" LIMIT $2',[cursor,4-first.length])).rows:[];
    const rows=[...first,...rest];await c.query('UPDATE saas_scheduled_draft_runtime SET last_tenant_id=$1,last_batch_at=$2 WHERE singleton',[rows.at(-1)?.id??null,iso(now())]);return rows;});
    for(const t of tenants){if(!safeId(t.id))continue;const slots=await tx(pool,t.id,async c=>{const time=now();return (await c.query(`SELECT s.id FROM saas_schedule_slots s LEFT JOIN saas_scheduled_draft_consents co ON co.tenant_id=s.tenant_id AND co.channel_id=s.channel_id AND co.enabled LEFT JOIN saas_auto_publication_consents ac ON ac.tenant_id=s.tenant_id AND ac.channel_id=s.channel_id AND ac.enabled WHERE s.tenant_id=$1 AND s.scheduled_at>$2 AND s.scheduled_at<=$3 AND (s.publication_mode='approval' AND co.enabled OR s.publication_mode='automatic' AND ac.enabled) AND NOT EXISTS(SELECT 1 FROM saas_scheduled_draft_handoffs h WHERE h.tenant_id=s.tenant_id AND h.slot_id=s.id) ORDER BY s.scheduled_at,s.id LIMIT 8`,[t.id,iso(time),iso(time+LEAD)])).rows});
     let attempts=0;for(const s of slots){if(attempts>=3)break;attempts++;result.attempted++;try{const r=await prepareSlot(t.id,s.id);if(r?.ok&&!r.duplicate){result.prepared++;break;}}catch{result.failed++}}
    }return result;
   }catch{return {...result,failed:result.failed+1}}finally{running=false;}
  }}
 };
}
