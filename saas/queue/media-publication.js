import {createHash,randomUUID} from 'node:crypto';
import {validActor,validChannel,validAsset,validBody,validAssetSet,createMediaTelegramSimulation} from './media-telegram.js';
import {verifyDraftSources} from '../ai/drafts.js';
import {localDay,slotAllowed} from '../core/policy.js';
import {dayWindow} from '../scheduling/planner.js';
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const fail=code=>({ok:false,code});
const who=u=>u&&safeId(u.tenantId)&&validActor(u.id)&&['customer','channel_manager'].includes(u.role)?{tenantId:u.tenantId,actorId:u.id}:null;
const stable=x=>JSON.stringify(x===null||typeof x!=='object'?x:Array.isArray(x)?x.map(v=>JSON.parse(stable(v))):Object.fromEntries(Object.keys(x).sort().map(k=>[k,JSON.parse(stable(x[k]))])));
const hash=x=>createHash('sha256').update(stable(x)).digest('hex');
const instant=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const iso=t=>new Date(t).toISOString();
const one=async(c,sql,p=[])=>(await c.query(sql,p)).rows[0]??null;
const proofKeys=['scanner','scannerVersion','decoder','decoderVersion','definitionsUpdatedAt','validatedAt'];
const validProof=(p,t)=>exact(p,proofKeys)&&proofKeys.slice(0,4).every(k=>typeof p[k]==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(p[k]))&&
 proofKeys.slice(4).every(k=>Number.isFinite(instant(p[k])))&&Date.parse(p.definitionsUpdatedAt)<=Date.parse(p.validatedAt)&&Date.parse(p.validatedAt)<=t&&Date.parse(p.validatedAt)>=t-86400000&&Date.parse(p.definitionsUpdatedAt)>=t-7*86400000;
const rights=new Set(['owner_provided','permission_granted','license_verified']);
const inputKeys=['channelId','postId','assetIds','credits','scheduledAt','expiresAt'];
const validInput=x=>exact(x,inputKeys)&&validChannel(x.channelId)&&safeId(x.postId)&&Array.isArray(x.assetIds)&&x.assetIds.length<=10&&x.assetIds.every(validAsset)&&new Set(x.assetIds).size===x.assetIds.length&&Array.isArray(x.credits)&&x.credits.length===x.assetIds.length&&x.credits.every((v,i)=>exact(v,['assetId','credit'])&&v.assetId===x.assetIds[i]&&validBody(v.credit,200)&&!/[\r\n]/.test(v.credit))&&Number.isFinite(instant(x.scheduledAt))&&Number.isFinite(instant(x.expiresAt));
const approvedSourceAttribution=(metadata,body)=>Array.isArray(metadata)&&metadata.every(s=>!s.required||[s.title,s.attribution,s.url].filter(Boolean).every(v=>typeof v==='string'&&body.includes(v)));
const status=(row,duplicate=false)=>({ok:!['failed','uncertain','cancelled'].includes(row.state),intentId:row.id,state:row.state,duplicate,...(row.state==='simulated'?{simulatedMessageIds:row.simulated_message_ids}:{})});
/** Staging only; no real media transport, token resolution, file access or
 * live queue mutation. Simulation uses test-only data descriptors. */
export function createMediaPublicationSubsystem(pool,{now=()=>Date.now(),legacyBotId,simulationEnabled=false,fixtureCall}={}){
 if(typeof pool?.connect!=='function'||typeof now!=='function'||!validActor(legacyBotId)||typeof simulationEnabled!=='boolean'||simulationEnabled&&typeof fixtureCall!=='function')throw Error('invalid_media_publication');
 const tx=async(t,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('app.tenant_id',$1,true)",[t]);await c.query("SELECT pg_advisory_xact_lock_shared(hashtext('sendpost-media-volume-v1'))");await c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.publication:' || $1))",[t]);const v=await fn(c);await c.query('COMMIT');return v}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}};
 const safe=async fn=>{try{return await fn()}catch{return fail('media_publication_unavailable')}};
 const member=(c,t,actor)=>one(c,"SELECT u.id FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id WHERE m.tenant_id=$1 AND u.id=$2 AND NOT u.disabled AND NOT t.disabled AND m.role IN ('customer','channel_manager') FOR SHARE OF t,m,u",[t,actor]);
 const row=(c,t,id)=>one(c,'SELECT * FROM saas_media_publication_intents WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[t,id]);
 const flags=async c=>!!await one(c,"SELECT name FROM saas_feature_flags WHERE name='media_publication_simulation' AND enabled FOR SHARE")&&!!await one(c,"SELECT name FROM saas_feature_flags WHERE name='media_publish' AND NOT enabled FOR SHARE");
 async function current(c,t,actor,input,time,{due=false,exclude=null}={}){
  const schedule=instant(input.scheduledAt),expires=instant(input.expiresAt);
  if(!validInput(input)||expires<=schedule||expires<=time||expires-time>31*86400000||(due?schedule>time:schedule<time)||!await member(c,t,actor))return null;
  const post=await one(c,"SELECT id,channel_id,kind,body,state,source_metadata FROM saas_posts WHERE tenant_id=$1 AND id=$2 FOR SHARE",[t,input.postId]);
  if(!post||post.channel_id!==input.channelId||post.state!=='approved'||!validBody(post.body,post.kind==='text'?4096:1024)||!input.credits.every(x=>post.body.split(/\r?\n/).includes(x.credit))||!approvedSourceAttribution(post.source_metadata,post.body)||!await verifyDraftSources(c,{tenantId:t,channelId:input.channelId,metadata:post.source_metadata,time}))return null;
  if(await one(c,'SELECT id FROM saas_jobs WHERE tenant_id=$1 AND post_id=$2',[t,input.postId]))return null;
  const ch=await one(c,"SELECT verified,paused,time_zone,quiet_start,quiet_end,publication_mode FROM saas_channels WHERE tenant_id=$1 AND id=$2 FOR SHARE",[t,input.channelId]);
  if(!ch?.verified||ch.paused||!['approval','automatic'].includes(ch.publication_mode)||!slotAllowed({zone:ch.time_zone,quietStart:ch.quiet_start,quietEnd:ch.quiet_end},new Date(schedule))||due&&!slotAllowed({zone:ch.time_zone,quietStart:ch.quiet_start,quietEnd:ch.quiet_end},new Date(time)))return null;
  const sub=await one(c,"SELECT id,limits,starts_at,ends_at FROM billing_subscriptions WHERE tenant_id=$1 AND starts_at<=$2 AND ends_at>$2 AND revoked_at IS NULL ORDER BY starts_at DESC,id DESC LIMIT 1 FOR SHARE",[t,iso(time)]);
  if(!sub||!int(sub.limits?.posts,1,2147483647)||!Array.isArray(sub.limits.postTypes)||!sub.limits.postTypes.includes(post.kind)||schedule<Date.parse(sub.starts_at)||expires>Date.parse(sub.ends_at))return null;
  const bot=await one(c,"SELECT bot_id,username,revision FROM saas_customer_bot_config WHERE singleton=1 FOR SHARE");
  if(!bot||!validActor(bot.bot_id)||bot.bot_id===legacyBotId||bot.bot_id===actor||bot.username.toLowerCase()==='aweneyjiyanbot')return null;
  const zone=(await one(c,'SELECT quota_timezone FROM saas_queue_tenants WHERE tenant_id=$1',[t]))?.quota_timezone;
  if(!zone)return null;
  const day=localDay(new Date(schedule),zone),window=dayWindow(day,zone);
  if(!window||due&&day!==localDay(new Date(time),zone))return null;
  const records=input.assetIds.length?(await c.query("SELECT id,kind,mime,size_bytes AS size,digest,rights,validation FROM saas_media_assets WHERE tenant_id=$1 AND channel_id=$2 AND id=ANY($3::text[]) FOR SHARE",[t,input.channelId,input.assetIds])).rows:[];
  const byId=new Map(records.map(a=>[a.id,a])),assets=input.assetIds.map(id=>({...byId.get(id),size:Number(byId.get(id)?.size)}));
  if(!validAssetSet(post.kind,assets)||assets.some(a=>!rights.has(a.rights)||!validProof(a.validation,time)))return null;
  if(assets.length){const cap=sub.limits.media;if(!int(cap?.maxFileBytes,1,33554432)||!int(cap.maxTenantAssets,1,1000)||!int(cap.maxTenantBytes,1,Number.MAX_SAFE_INTEGER)||assets.length>cap.maxTenantAssets||assets.some(a=>a.size>cap.maxFileBytes)||assets.reduce((n,a)=>n+a.size,0)>cap.maxTenantBytes)return null;
   // Direct user-supplied media library only. Audio is restricted to owner-provided MP3 in this tranche.
   if(post.kind==='audio'&&assets[0].rights!=='owner_provided')return null;
  }
  const u=await one(c,"SELECT COALESCE(sum(pending::bigint+CASE WHEN day=$2::date THEN published::bigint+uncertain ELSE 0 END),0) AS n FROM saas_usage WHERE tenant_id=$1",[t,day]);
  const queued=await one(c,"SELECT count(*)::int AS n FROM saas_jobs j JOIN saas_queue_jobs q ON q.tenant_id=j.tenant_id AND q.job_id=j.id WHERE j.tenant_id=$1 AND j.state='queued' AND j.scheduled_at<$2 AND q.expires_at>GREATEST($3::timestamptz,$4::timestamptz)",[t,iso(window.end),iso(window.start),iso(time)]);
  const staged=await one(c,"SELECT count(*)::int AS n FROM saas_media_publication_intents WHERE tenant_id=$1 AND quota_day=$2::date AND state IN ('proposed','simulating','simulated','uncertain') AND ($3::text IS NULL OR id<>$3) AND (expires_at>$4 OR state IN ('simulated','uncertain'))",[t,day,exclude,iso(time)]);
  if(BigInt(u.n)+BigInt(queued.n)+BigInt(staged.n)>=BigInt(sub.limits.posts))return null;
  const snapshot={input:{...input,scheduledAt:iso(schedule),expiresAt:iso(expires)},bodyHash:hash(post.body),sourcesHash:hash(post.source_metadata),kind:post.kind,assets,bot,subscription:sub.id,quotaTimezone:zone,channelSettings:ch};
  return {snapshot,snapshotHash:hash(snapshot),day,body:post.body,assets,kind:post.kind,bot};
 }
 async function revalidate(c,r,t,time){const p=await current(c,t,r.actor_id,r.snapshot.input,time,{due:true,exclude:r.id});return p&&p.snapshotHash===r.snapshot_hash?p:null}
 async function settle(c,t,id,token,result,time){
  const prior=await row(c,t,id);if(!prior||prior.state!=='simulating'||prior.attempt_token!==token)return fail('simulation_conflict');
  const state=Date.parse(prior.lease_until)<=time?(prior.authorized_at?'uncertain':'failed'):result.state==='sent'?'simulated':result.state==='uncertain'?'uncertain':'failed';
  const receipts=state==='simulated'?JSON.stringify(result.messageIds):null;
  const r=await one(c,"UPDATE saas_media_publication_intents SET state=$4,simulated_message_ids=$5::jsonb,settled_at=$6,lease_until=NULL WHERE tenant_id=$1 AND id=$2 AND attempt_token=$3::uuid AND state='simulating' AND ($4<>'simulated' OR authorized_at IS NOT NULL) RETURNING *",[t,id,token,state,receipts,iso(time)]);
  return r?status(r):fail('simulation_conflict');
 }
 return {
 customer:{
  async prepare(user,input){const a=who(user);if(!a||!validInput(input))return fail('invalid_request');
   return safe(()=>tx(a.tenantId,async c=>{const time=now(),id=hash(['media-intent-v1',a.tenantId,input.postId]),prior=await row(c,a.tenantId,id),p=await current(c,a.tenantId,a.actorId,input,time,{exclude:id});
    if(!p)return fail('media_publication_denied');
    if(prior)return prior.actor_id===a.actorId&&prior.snapshot_hash===p.snapshotHash?status(prior,true):fail('intent_conflict');
    const r=await one(c,"INSERT INTO saas_media_publication_intents(tenant_id,channel_id,post_id,id,actor_id,kind,scheduled_at,expires_at,quota_day,snapshot,snapshot_hash,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10::jsonb,$11,$12) RETURNING *",[a.tenantId,input.channelId,input.postId,id,a.actorId,p.kind,p.snapshot.input.scheduledAt,p.snapshot.input.expiresAt,p.day,JSON.stringify(p.snapshot),p.snapshotHash,iso(time)]);
    await c.query("INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,'media_publication.prepare',$3)",[a.tenantId,a.actorId,id]);return status(r);
   }));
  },
  async status(user,input){const a=who(user);if(!a||!exact(input,['intentId'])||!safeId(input.intentId))return fail('invalid_request');return safe(()=>tx(a.tenantId,async c=>{if(!await member(c,a.tenantId,a.actorId))return fail('permission_denied');const r=await row(c,a.tenantId,input.intentId);return r&&r.actor_id===a.actorId?status(r):fail('intent_unavailable')}))},
  async cancel(user,input){const a=who(user);if(!a||!exact(input,['intentId'])||!safeId(input.intentId))return fail('invalid_request');return safe(()=>tx(a.tenantId,async c=>{if(!await member(c,a.tenantId,a.actorId))return fail('permission_denied');const r=await one(c,"UPDATE saas_media_publication_intents SET state='cancelled',settled_at=$4,lease_until=NULL WHERE tenant_id=$1 AND id=$2 AND actor_id=$3 AND state IN ('proposed','simulating') AND authorized_at IS NULL RETURNING id",[a.tenantId,input.intentId,a.actorId,iso(now())]);if(!r)return fail('intent_unavailable');await c.query("INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,'media_publication.cancel',$3)",[a.tenantId,a.actorId,r.id]);return {ok:true,state:'cancelled',intentId:r.id}}))}
 },
 simulator:{
  async run(t,id){
   if(!simulationEnabled||!safeId(t)||!safeId(id))return fail('simulation_disabled');
   const claim=await safe(()=>tx(t,async c=>{if(!await flags(c))return fail('simulation_disabled');const time=now(),r=await row(c,t,id);if(!r||r.state!=='proposed')return fail('intent_unavailable');const p=await revalidate(c,r,t,time);if(!p)return fail('media_publication_denied');const token=randomUUID();
    await c.query("UPDATE saas_media_publication_intents SET state='simulating',attempt_token=$3,lease_until=$4 WHERE tenant_id=$1 AND id=$2",[t,id,token,iso(Math.min(time+30000,Date.parse(r.expires_at)))]);return {ok:true,token,p,actorId:r.actor_id,channelId:r.channel_id}}));
   if(!claim.ok)return claim;
   const transport=createMediaTelegramSimulation({botId:claim.p.bot.bot_id,expectedUsername:claim.p.bot.username,legacyBotId,fixtureCall});
   const authorize=()=>safe(()=>tx(t,async c=>{if(!await flags(c))return false;const time=now(),r=await row(c,t,id);
    if(!r||r.state!=='simulating'||r.attempt_token!==claim.token||r.authorized_at||Date.parse(r.lease_until)<=time||!await revalidate(c,r,t,time))return false;
    return !!await one(c,"UPDATE saas_media_publication_intents SET authorized_at=$4 WHERE tenant_id=$1 AND id=$2 AND attempt_token=$3::uuid AND authorized_at IS NULL RETURNING id",[t,id,claim.token,iso(time)]);
   })).then(v=>v===true);
   const result=await transport.send({channelId:claim.channelId,actorId:claim.actorId,kind:claim.p.kind,body:claim.p.body,assets:claim.p.assets},{authorize});
   return safe(()=>tx(t,c=>settle(c,t,id,claim.token,result,now())));
  },
  async reconcile(t,limit=20){if(!safeId(t)||!int(limit,1,100))return fail('invalid_request');return safe(()=>tx(t,async c=>{
   const r=await c.query("WITH expired AS (SELECT id FROM saas_media_publication_intents WHERE tenant_id=$1 AND state='simulating' AND lease_until<=$2 ORDER BY lease_until,id LIMIT $3 FOR UPDATE) UPDATE saas_media_publication_intents i SET state=CASE WHEN authorized_at IS NULL THEN 'failed' ELSE 'uncertain' END,settled_at=$2,lease_until=NULL FROM expired e WHERE i.tenant_id=$1 AND i.id=e.id RETURNING i.id",[t,iso(now()),limit]);return {ok:true,reconciled:r.rowCount}
  }))}
 }};
}
