import {automaticJobProof} from './automatic-publication.js';
import {randomUUID,createHash} from 'node:crypto';
import {verifyDraftSources} from '../ai/drafts.js';
import {localDay,slotAllowed} from '../core/policy.js';
import {tenantTransaction} from '../core/store.js';

const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const safeChannel=x=>typeof x==='string'&&/^-[1-9][0-9]{0,19}$/.test(x);
const safeActor=x=>typeof x==='string'&&/^[1-9][0-9]{0,19}$/.test(x);
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const textHash=s=>createHash('sha256').update(s).digest('hex');
const jobIdentity=(t,p)=>textHash(JSON.stringify(['sendpost-publication-v1',t,p]));
const maxScheduleSpan=366*86400000;
const rejected=(code)=>({ok:false,code});
const instant=value=>{
 if(value instanceof Date)return value.getTime();
 if(typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value))return Date.parse(value);
 return NaN;
};
const iso=n=>new Date(n).toISOString();
const validZone=z=>{try{return typeof z==='string'&&z.length<=100&&!!localDay(new Date(0),z)}catch{return false}};
const openSlot=(c,t)=>{try{return slotAllowed({zone:c.time_zone,quietStart:c.quiet_start,quietEnd:c.quiet_end},new Date(t))}catch{return false}};
const validBody=s=>typeof s==='string'&&s.trim().length>0&&s.length<=4096;
const modes=(mode,current)=>mode==='automatic'?current==='automatic':mode==='manual'&&['automatic','approval'].includes(current);
export function publicationLimit(limits){return integer(limits?.posts,1,2147483647)?limits.posts:null}
const validToken=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const messageID=x=>{
 if(typeof x==='number'&&!integer(x,1,Number.MAX_SAFE_INTEGER))return null;
 const s=typeof x==='number'||typeof x==='string'?String(x):'';
 return /^[1-9][0-9]{0,19}$/.test(s)?s:null;
};
export function classifyDelivery(result){
 if(result?.state==='sent'&&messageID(result.messageId))return {state:'sent',messageId:messageID(result.messageId)};
 if(result?.state==='rate_limit'&&result.rejected===true&&integer(result.retryAfterSeconds,1,86400)){
  return {state:'rate_limit',retryAfterSeconds:result.retryAfterSeconds};
 }
 if(result?.state==='failed'&&(result.rejected===true||['invalid_job','channel_permission'].includes(result.errorCode)))return {state:'failed'};
 // Any ambiguous response is charged against quota. No automatic replay.
 return {state:'uncertain'};
}
async function tenantTx(pool,t,fn){
 const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('app.tenant_id',$1,true)",[t]);const r=await fn(c);await c.query('COMMIT');return r}
 catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}
}
const one=async(c,sql,p=[])=>(await c.query(sql,p)).rows[0]??null;
const lock=(c,t)=>c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.publication:' || $1))",[t]);
async function entitlement(c,t,time,strictChannel=null){
 const r=await one(c,`SELECT b.limits FROM billing_subscriptions b JOIN saas_tenants t ON t.id=b.tenant_id
  WHERE b.tenant_id=$1 AND NOT t.disabled AND b.revoked_at IS NULL AND b.starts_at <= $2::timestamptz AND b.ends_at > $2::timestamptz
  ORDER BY b.starts_at DESC,b.id DESC LIMIT 1${strictChannel?' FOR SHARE OF b,t':''}`,[t,time]);
 if(strictChannel){
  if(!integer(r?.limits?.channels,1,2147483647))return null;
  const allowed=await c.query('SELECT id FROM saas_channels WHERE tenant_id=$1 ORDER BY created_at,id LIMIT $2 FOR SHARE',[t,r.limits.channels]);
  if(!allowed.rows.some(x=>x.id===strictChannel))return null;
 }
 return Array.isArray(r?.limits?.postTypes)&&r.limits.postTypes.includes('text')?publicationLimit(r.limits):null;
}
const actorAllowed=async(c,t,id,strict=false)=>safeActor(id)&&!!await one(c,`SELECT 1 FROM saas_members m JOIN saas_users u ON u.id=m.user_id
 WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.role IN ('customer','channel_manager') AND NOT u.disabled${strict?' FOR SHARE OF m,u':''}`,[t,id]);
const channel=async(c,t,id)=>one(c,`SELECT id,verified,paused,time_zone,quiet_start,quiet_end,publication_mode FROM saas_channels
 WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[t,id]);
const approvedHash=(p,q)=>p.kind==='text'&&validBody(p.body)&&textHash(p.body)===q.body_sha256;
async function cancelJob(c,t,j,p,code){
 await c.query("UPDATE saas_jobs SET state='cancelled',lease_until=NULL,last_error_code=$3 WHERE tenant_id=$1 AND id=$2 AND state='queued'",[t,j,code]);
 await c.query("UPDATE saas_posts SET state='cancelled' WHERE tenant_id=$1 AND id=$2 AND state='queued'",[t,p]);
}
const existingJob=(c,t,job,strict=false)=>one(c,`SELECT j.id,j.post_id,j.state,j.scheduled_at,j.attempts,j.lease_until,j.last_error_code,q.mode,q.approved_by,q.body_sha256,
 q.original_scheduled_at,q.expires_at,q.active_lease_token${strict?",q.publication_revision, (to_jsonb(q)->>'automatic_revision')::integer AS automatic_revision":""}
 FROM saas_jobs j JOIN saas_queue_jobs q ON q.tenant_id=j.tenant_id AND q.job_id=j.id
 WHERE j.tenant_id=$1 AND j.id=$2 FOR UPDATE OF j,q`,[t,job]);
const postRow=(c,t,id)=>one(c,"SELECT id,channel_id,kind,body,state,source_metadata FROM saas_posts WHERE tenant_id=$1 AND id=$2 FOR UPDATE",[t,id]);
const sameInstant=(v,t)=>new Date(v).getTime()===t;
function priorMatches(attempt,outcome){
 return attempt.outcome===outcome.state&&((outcome.state!=='sent')||attempt.message_id===outcome.messageId)
  &&((outcome.state!=='rate_limit')||attempt.retry_after_seconds===outcome.retryAfterSeconds);
}
/** Only call with tenant identity authenticated by the application; automatic enqueue is worker-only. */
export function createQueueRepository(pool,{now=()=>Date.now(),leaseMs=120000,maxAttempts=5,manualPublication=null,automaticPublication=null,connectionCurrent=undefined}={}){
 const strict=manualPublication!==null;
 if(strict&&typeof manualPublication.current!=='function')throw Error('invalid_publication_gate');
 if(!integer(leaseMs,1000,600000)||!integer(maxAttempts,1,20))throw new Error('invalid_queue_config');
 const tx=(t,fn)=>tenantTx(pool,t,fn);
 async function settle(c,t,j,attempt,outcome,time){
  if(attempt.outcome!=='pending')return priorMatches(attempt,outcome);
  if(j.state!=='sending'||j.active_lease_token!==attempt.lease_token)return false;
  if(['sent','rate_limit'].includes(outcome.state)&&!attempt.send_authorized_at)return false;
  const counted=['sent','uncertain'].includes(outcome.state);
  let settledDay=attempt.quota_day;
  if(counted){const zone=(await one(c,'SELECT quota_timezone FROM saas_queue_tenants WHERE tenant_id=$1',[t]))?.quota_timezone;if(!validZone(zone))throw new Error('queue_timezone_inconsistent');settledDay=localDay(new Date(time),zone)}
  const crossed=settledDay!==attempt.quota_day;
  const published=outcome.state==='sent'&&!crossed?1:0;
  const uncertain=outcome.state==='uncertain'||outcome.state==='sent'&&crossed?1:0;
  let next=outcome.state,errorCode=outcome.state==='uncertain'?'delivery_unconfirmed':outcome.state==='failed'?'delivery_rejected':null;
  let retryAt=null;
  if(outcome.state==='rate_limit'){
   const retry=time+outcome.retryAfterSeconds*1000;
   if(j.attempts<maxAttempts&&retry<new Date(j.expires_at).getTime()){
    next='queued';retryAt=iso(retry);errorCode='telegram_rate_limit';
   }else{next='failed';errorCode='rate_limit_exhausted'}
  }
  const r=await c.query(`UPDATE saas_usage SET pending=pending-1,published=published+$3,uncertain=uncertain+$4
   WHERE tenant_id=$1 AND day=$2::date AND pending>0 RETURNING day`,[t,attempt.quota_day,published,uncertain]);
  if(!r.rows.length)throw new Error('queue_quota_inconsistent');
  // Pending reservations carry across the local-day boundary until their outcome is known.
  // If a send might have landed on either side, reserve both days conservatively; count a
  // confirmed receipt exactly once, in the observed settlement day.
  if(counted&&crossed)await c.query(`INSERT INTO saas_usage(tenant_id,day,published,uncertain) VALUES($1,$2::date,$3,$4)
   ON CONFLICT(tenant_id,day) DO UPDATE SET published=saas_usage.published+excluded.published,
    uncertain=saas_usage.uncertain+excluded.uncertain`,[t,settledDay,outcome.state==='sent'?1:0,outcome.state==='uncertain'?1:0]);
  await c.query(`UPDATE saas_queue_attempts SET outcome=$3,message_id=$4,retry_after_seconds=$5,settled_at=$6
   WHERE tenant_id=$1 AND lease_token=$2 AND outcome='pending'`,
   [t,attempt.lease_token,outcome.state,outcome.messageId??null,outcome.retryAfterSeconds??null,iso(time)]);
  await c.query(`UPDATE saas_jobs SET state=$3,lease_until=NULL,last_error_code=$4,
   scheduled_at=COALESCE($5::timestamptz,scheduled_at) WHERE tenant_id=$1 AND id=$2 AND state='sending'`,
   [t,j.id,next,errorCode,retryAt]);
  const p=await c.query(`UPDATE saas_posts SET state=$3,telegram_message_id=$4,
   scheduled_at=COALESCE($5::timestamptz,scheduled_at) WHERE tenant_id=$1 AND id=$2 AND state='sending' RETURNING id`,
   [t,j.post_id,next,outcome.messageId??null,retryAt]);
  if(!p.rows.length)throw new Error('queue_post_inconsistent');
  return true;
 }
 return {
  async enqueue(arg){
   const {tenantId:t,channelId:cid,postId:pid,mode,actorId}=arg??{};
   const scheduled=instant(arg?.scheduledAt),expires=instant(arg?.expiresAt),time=now();
   if(!safeId(t)||!safeChannel(cid)||!safeId(pid)||!['manual','automatic'].includes(mode)||
    (mode==='manual'?!safeActor(actorId):actorId!=null)||!Number.isFinite(scheduled)||!Number.isFinite(expires)||
    expires<=scheduled||expires<=time||expires-time>maxScheduleSpan)return rejected('invalid_queue_request');
   if(strict&&mode==='automatic'&&!automaticPublication)return rejected('publication_consent_required');
   if(strict&&mode==='manual'&&(arg.publicationConsent!==true||!integer(arg.publicationRevision,1,2147483646)||!validBody(arg.approvedBody)))return rejected('publication_consent_required');
   return tx(t,async c=>{
    await lock(c,t);
    const admission=strict?await (mode==='automatic'?automaticPublication:manualPublication).current(c,true):null;
    if(strict&&(!admission||mode==='manual'&&admission.revision!==arg.publicationRevision))return rejected('publication_disabled');
    if(mode==='manual'&&!await actorAllowed(c,t,actorId,strict))return rejected('permission_denied');
    const p=await postRow(c,t,pid);if(!p||p.channel_id!==cid||p.kind!=='text'||!validBody(p.body))return rejected('invalid_post');
    const proof=strict&&mode==='automatic'?await automaticJobProof(c,t,p,time,connectionCurrent):null;
    if(strict&&mode==='automatic'&&(!proof||proof.revision!==admission.revision||!sameInstant(proof.scheduledAt,scheduled)||!sameInstant(proof.expiresAt,expires)))return rejected('automatic_proof_required');
    if(strict&&mode==='manual'&&p.body!==arg.approvedBody)return rejected('approval_changed');
    if(!await verifyDraftSources(c,{tenantId:t,channelId:cid,metadata:p.source_metadata,time}))return rejected('source_permission_changed');
    const ch=await channel(c,t,cid);
    if(!ch||!ch.verified||!validZone(ch.time_zone)||!modes(mode,ch.publication_mode)||strict&&(ch.paused||ch.publication_mode!==(mode==='automatic'?'automatic':'approval')))return rejected('channel_unavailable');
    const id=jobIdentity(t,pid),previous=await existingJob(c,t,id,strict);
    if(previous){
     if(strict&&(mode==='automatic'?previous.automatic_revision:previous.publication_revision)!==admission.revision||previous.mode!==mode||previous.approved_by!==(actorId??null)||!sameInstant(previous.original_scheduled_at,scheduled)||
      !sameInstant(previous.expires_at,expires)||!approvedHash(p,previous))return rejected('job_conflict');
     return {ok:true,jobId:id,state:previous.state,duplicate:true};
    }
    if(!['approved',...(mode==='manual'||proof?['draft']:[])].includes(p.state))return rejected('not_approved');
    if(!await entitlement(c,t,iso(time),strict?cid:null))return rejected('subscription_unavailable');
    if(!openSlot(ch,scheduled))return rejected('quiet_hours');
    // Keep a single immutable quota timezone to prevent customers rotating channel zones.
    await c.query('INSERT INTO saas_queue_tenants(tenant_id,quota_timezone,created_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[t,ch.time_zone,iso(time)]);
    const inserted=await c.query(`INSERT INTO saas_jobs(tenant_id,post_id,id,scheduled_at,state) VALUES($1,$2,$3,$4,'queued')
     ON CONFLICT DO NOTHING RETURNING id`,[t,pid,id,iso(scheduled)]);
    if(!inserted.rows.length)return rejected('job_conflict');
    await c.query(`INSERT INTO saas_queue_jobs(tenant_id,job_id,mode,approved_by,body_sha256,original_scheduled_at,expires_at,created_at${strict?(mode==='automatic'?',automatic_revision':',publication_revision'):''})
     VALUES($1,$2,$3,$4,$5,$6,$7,$8${strict?',$9':''})`,[t,id,mode,actorId??null,textHash(p.body),iso(scheduled),iso(expires),iso(time),...(strict?[admission.revision]:[])]);
    await c.query("UPDATE saas_posts SET state='queued',scheduled_at=$3 WHERE tenant_id=$1 AND id=$2",[t,pid,iso(scheduled)]);
    return {ok:true,jobId:id,state:'queued',duplicate:false};
   })
  },
  // Cancellation serializes with claim/authorize/settle, never changes usage and
  // cannot retract an in-flight or confirmed/ambiguous Telegram send.
  async cancel(arg){
   const {tenantId:t,actorId,jobId:id,postId:pid,channelId:cid,confirm}=arg??{};
   if(confirm!==true||!safeId(t)||!safeActor(actorId)||!safeId(pid)||!safeChannel(cid)||id!==jobIdentity(t,pid))return rejected('invalid_queue_request');
   // Public bot callbacks already own a transaction; reuse it so the audit, journal and saved reply commit together.
   return tenantTransaction(pool,t,async c=>{
    await lock(c,t);
    if(!await one(c,'SELECT id FROM saas_tenants WHERE id=$1 AND NOT disabled FOR SHARE',[t])||!await actorAllowed(c,t,actorId,true))return rejected('permission_denied');
    const j=await existingJob(c,t,id,strict);
    if(!j||j.post_id!==pid)return rejected('job_unavailable');
    const p=await postRow(c,t,pid);
    if(!p||p.channel_id!==cid||p.kind!=='text')return rejected('job_unavailable');
    if(j.state==='cancelled'&&p.state==='cancelled'&&j.last_error_code==='customer_cancelled')return {ok:true,jobId:id,state:'cancelled',duplicate:true};
    if(j.state!=='queued'||p.state!=='queued'||j.lease_until!==null||
      await one(c,"SELECT 1 FROM saas_queue_attempts WHERE tenant_id=$1 AND job_id=$2 AND outcome<>'rate_limit' LIMIT 1",[t,id]))return rejected('job_unavailable');
    const job=await c.query("UPDATE saas_jobs SET state='cancelled',last_error_code='customer_cancelled' WHERE tenant_id=$1 AND id=$2 AND state='queued' RETURNING id",[t,id]);
    const post=await c.query("UPDATE saas_posts SET state='cancelled' WHERE tenant_id=$1 AND id=$2 AND state='queued' RETURNING id",[t,pid]);
    if(job.rows.length!==1||post.rows.length!==1)throw Error('queue_post_inconsistent');
    await c.query("INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,'customer.schedule.cancel',$3)",[t,actorId,id]);
    return {ok:true,jobId:id,state:'cancelled',duplicate:false};
   });
  },
  async automaticCandidates(t){if(!automaticPublication||!safeId(t))return [];return tx(t,async c=>{
   const rows=(await c.query(`SELECT p.id,p.channel_id,p.body,p.source_metadata FROM saas_posts p JOIN saas_auto_publication_reviews r ON r.tenant_id=p.tenant_id AND r.post_id=p.id WHERE p.tenant_id=$1 AND p.state='draft' AND r.reviewed_at>=$2 ORDER BY r.reviewed_at LIMIT 20`,[t,iso(now()-32*60000)])).rows;
   const result=[];for(const p of rows){const proof=await automaticJobProof(c,t,p,now(),connectionCurrent);if(proof)result.push({tenantId:t,channelId:p.channel_id,postId:p.id,mode:'automatic',scheduledAt:proof.scheduledAt,expiresAt:proof.expiresAt});}return result;
  })},
  async due(tenantId,limit=50){
   if(!safeId(tenantId)||!integer(limit,1,100))return [];
   return tx(tenantId,async c=>{
    const r=await c.query(`SELECT j.id FROM saas_jobs j JOIN saas_queue_jobs q ON q.tenant_id=j.tenant_id AND q.job_id=j.id
    WHERE j.tenant_id=$1 AND j.state='queued' AND j.scheduled_at <= $2 ORDER BY j.scheduled_at,j.id LIMIT $3`,[tenantId,iso(now()),limit]);
    return r.rows.map(x=>x.id);
   })
  },
  async duePage(tenantId,{after=null,limit=20}={}){
   if(!safeId(tenantId)||!integer(limit,1,100)||after&&(!safeId(after.id)||!Number.isFinite(instant(after.scheduledAt))))return [];
   return tx(tenantId,async c=>{const r=await c.query(`SELECT j.id,j.scheduled_at FROM saas_jobs j JOIN saas_queue_jobs q ON q.tenant_id=j.tenant_id AND q.job_id=j.id
    WHERE j.tenant_id=$1 AND j.state='queued' AND j.scheduled_at <= $2 AND ($4::timestamptz IS NULL OR (j.scheduled_at,j.id)>($4::timestamptz,$5::text))
    ORDER BY j.scheduled_at,j.id LIMIT $3`,[tenantId,iso(now()),limit,after?.scheduledAt??null,after?.id??'']);
    return r.rows.map(x=>({id:x.id,scheduledAt:new Date(x.scheduled_at).toISOString()}))})
  },
  async claim(t,id){
   if(!safeId(t)||!safeId(id))return null;
   return tx(t,async c=>{
    await lock(c,t);
    const time=now(),j=await existingJob(c,t,id,strict);
    if(!j||j.state!=='queued'||new Date(j.scheduled_at).getTime()>time)return null;
    if(new Date(j.expires_at).getTime()<=time){await cancelJob(c,t,id,j.post_id,'schedule_expired');return null}
    if(j.attempts>=maxAttempts){await cancelJob(c,t,id,j.post_id,'attempt_limit');return null}
    const admitted=strict?await (j.mode==='automatic'?automaticPublication:manualPublication)?.current(c,true):null;
    if(strict){if(!admitted)return null;if((j.mode==='automatic'?j.automatic_revision:j.publication_revision)!==admitted.revision){await cancelJob(c,t,id,j.post_id,'publication_admission_changed');return null}}
    if(!await one(c,"SELECT 1 FROM saas_feature_flags WHERE name=$1 AND enabled",[strict&&j.mode==='automatic'?'customer_auto_publish':'customer_publish']))return null;
    const p=await postRow(c,t,j.post_id);
    if(!p||p.state!=='queued'||!approvedHash(p,j)){await cancelJob(c,t,id,j.post_id,'approval_invalid');return null}
    const cap=await entitlement(c,t,iso(time),strict?p.channel_id:null);if(!cap)return null;
    if(!await verifyDraftSources(c,{tenantId:t,channelId:p.channel_id,metadata:p.source_metadata,time})){await cancelJob(c,t,id,j.post_id,'source_permission_changed');return null}
    const proof=strict&&j.mode==='automatic'?await automaticJobProof(c,t,p,time,connectionCurrent):null;
    if(strict&&j.mode==='automatic'&&(!proof||proof.revision!==admitted.revision)){await cancelJob(c,t,id,j.post_id,'automatic_authorization_changed');return null}
    const actorId=j.mode==='manual'?j.approved_by:proof?proof.actorId:(await one(c,"SELECT m.user_id FROM saas_members m JOIN saas_users u ON u.id=m.user_id WHERE m.tenant_id=$1 AND m.role='customer' AND NOT u.disabled ORDER BY m.user_id LIMIT 1",[t]))?.user_id;
    if(!await actorAllowed(c,t,actorId,strict)){await cancelJob(c,t,id,j.post_id,'permission_revoked');return null}
    const ch=await channel(c,t,p.channel_id);
    if(!ch||!ch.verified||ch.paused||!modes(j.mode,ch.publication_mode)||strict&&ch.publication_mode!==(j.mode==='automatic'?'automatic':'approval')||!openSlot(ch,time))return null;
    const setting=await one(c,"SELECT quota_timezone FROM saas_queue_tenants WHERE tenant_id=$1",[t]);
    if(!validZone(setting?.quota_timezone))return null;
    const day=localDay(new Date(time),setting.quota_timezone);
    await c.query('INSERT INTO saas_usage(tenant_id,day) VALUES($1,$2::date) ON CONFLICT DO NOTHING',[t,day]);
    const r=await c.query(`UPDATE saas_usage SET pending=pending+1 WHERE tenant_id=$1 AND day=$2::date
     AND published::bigint+pending::bigint+uncertain::bigint+COALESCE((SELECT SUM(carry.pending) FROM saas_usage carry WHERE carry.tenant_id=$1 AND carry.day<>$2::date),0)<$3::bigint RETURNING day`,[t,day,cap]);
    if(!r.rows.length)return null;
    const token=randomUUID(),lease=iso(Math.min(time+leaseMs,new Date(j.expires_at).getTime()));
    await c.query(`INSERT INTO saas_queue_attempts(tenant_id,job_id,lease_token,quota_day,claimed_at,lease_until,verified_actor_id)
     VALUES($1,$2,$3,$4::date,$5,$6,$7)`,[t,id,token,day,iso(time),lease,actorId]);
    await c.query("UPDATE saas_queue_jobs SET active_lease_token=$3 WHERE tenant_id=$1 AND job_id=$2",[t,id,token]);
    await c.query("UPDATE saas_jobs SET state='sending',lease_until=$3,attempts=attempts+1,last_error_code=NULL WHERE tenant_id=$1 AND id=$2",[t,id,lease]);
    await c.query("UPDATE saas_posts SET state='sending' WHERE tenant_id=$1 AND id=$2",[t,p.id]);
    return {tenantId:t,id,channelId:p.channel_id,kind:p.kind,body:p.body,leaseToken:token,actorId,...(strict?{publicationRevision:admitted.revision,...(j.mode==='automatic'?{mode:'automatic'}:{})}:{})};
   })
  },
  async authorizeSend(t,id,token){
   if(!safeId(t)||!safeId(id)||!validToken(token))return false;
   return tx(t,async c=>{
    await lock(c,t);const time=now(),j=await existingJob(c,t,id,strict);
    if(!j||j.state!=='sending'||j.active_lease_token!==token||new Date(j.expires_at).getTime()<=time||new Date(j.lease_until).getTime()<=time)return false;
    const a=await one(c,`SELECT send_authorized_at,outcome,verified_actor_id FROM saas_queue_attempts WHERE tenant_id=$1 AND job_id=$2 AND lease_token=$3::uuid FOR UPDATE`,[t,id,token]);
    if(!a||a.outcome!=='pending'||a.send_authorized_at)return false;
    const admitted=strict?await (j.mode==='automatic'?automaticPublication:manualPublication)?.current(c,true):null;
    if(strict&&(!admitted||(j.mode==='automatic'?j.automatic_revision:j.publication_revision)!==admitted.revision))return false;
    if(!await one(c,"SELECT 1 FROM saas_feature_flags WHERE name=$1 AND enabled",[strict&&j.mode==='automatic'?'customer_auto_publish':'customer_publish']))return false;
    const p=await postRow(c,t,j.post_id);
    if(!p||p.state!=='sending'||!approvedHash(p,j)||!await actorAllowed(c,t,a.verified_actor_id,strict)||j.mode==='manual'&&j.approved_by!==a.verified_actor_id)return false;
    const proof=strict&&j.mode==='automatic'?await automaticJobProof(c,t,p,time,connectionCurrent):null;
    if(strict&&j.mode==='automatic'&&(!proof||proof.revision!==admitted.revision||proof.actorId!==a.verified_actor_id))return false;
    const cap=await entitlement(c,t,iso(time),strict?p.channel_id:null);if(!cap)return false;
    if(!await verifyDraftSources(c,{tenantId:t,channelId:p.channel_id,metadata:p.source_metadata,time}))return false;
    const ch=await channel(c,t,p.channel_id);if(!ch||!ch.verified||ch.paused||!modes(j.mode,ch.publication_mode)||strict&&ch.publication_mode!==(j.mode==='automatic'?'automatic':'approval')||!openSlot(ch,time))return false;
    const setting=await one(c,'SELECT quota_timezone FROM saas_queue_tenants WHERE tenant_id=$1',[t]);if(!validZone(setting?.quota_timezone))return false;
    const day=localDay(new Date(time),setting.quota_timezone);
    const used=await one(c,`SELECT COALESCE(SUM(pending::bigint+CASE WHEN day=$2::date THEN published::bigint+uncertain::bigint ELSE 0 END),0) AS total FROM saas_usage WHERE tenant_id=$1`,[t,day]);
    if(BigInt(used.total)>BigInt(cap))return false;
    const r=await c.query(`UPDATE saas_queue_attempts SET send_authorized_at=$4 WHERE tenant_id=$1 AND job_id=$2 AND lease_token=$3::uuid
     AND outcome='pending' AND send_authorized_at IS NULL RETURNING lease_token`,[t,id,token,iso(time)]);
    return r.rows.length===1;
   })
  },
  async finish(t,id,result){
   if(!safeId(t)||!safeId(id)||!validToken(result?.leaseToken))return false;
   return tx(t,async c=>{
    await lock(c,t);const j=await existingJob(c,t,id);if(!j)return false;
    const attempt=await one(c,`SELECT lease_token,outcome,quota_day::text AS quota_day,message_id,retry_after_seconds,send_authorized_at FROM saas_queue_attempts
     WHERE tenant_id=$1 AND job_id=$2 AND lease_token=$3::uuid FOR UPDATE`,[t,id,result.leaseToken]);
    if(!attempt)return false;
    return settle(c,t,j,attempt,classifyDelivery(result),now());
   })
  },
  async reapExpired(t,limit=100){
   if(!safeId(t)||!integer(limit,1,100))return 0;
   return tx(t,async c=>{
    await lock(c,t);const time=now();
    const r=await c.query(`SELECT job_id,lease_token,outcome,quota_day::text AS quota_day,message_id,retry_after_seconds FROM saas_queue_attempts
    WHERE tenant_id=$1 AND outcome='pending' AND lease_until <= $2 ORDER BY lease_until LIMIT $3 FOR UPDATE`,[t,iso(time),limit]);
    let count=0;
    for(const a of r.rows){
     const j=await existingJob(c,t,a.job_id);if(j&&await settle(c,t,j,a,{state:'uncertain'},time))count++;
    }
    return count;
   })
  }
 };
}
