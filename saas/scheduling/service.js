import {createAutomaticConsentControl} from '../queue/automatic-publication.js';
import {canAdmin} from '../admin/auth.js';
import {createScheduledDraftControl} from './scheduled-drafts.js';
import {int,hash,validDay,validZone,validQuiet,localDate,dayWindow,calendarMinutes,channelSlots,allocateSlots} from './planner.js';
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const safeChannel=x=>typeof x==='string'&&/^-[1-9]\d{0,19}$/.test(x);
const safeActor=x=>typeof x==='string'&&/^[1-9]\d{0,19}$/.test(x);
const exact=(x,fields)=>x&&typeof x==='object'&&!Array.isArray(x)&&fields.every(k=>Object.hasOwn(x,k))&&Object.keys(x).length===fields.length;
const fail=code=>({ok:false,code});
const who=u=>u&&safeId(u.tenantId)&&safeActor(u.id)&&['customer','channel_manager'].includes(u.role)?{tenant:u.tenantId,id:u.id,kind:'customer'}:null;
const configKeys=['channelId','cadence','jitterMinutes','enabled','expectedRevision','quotaTimezone'];
const validConfig=x=>exact(x,configKeys)&&safeChannel(x.channelId)&&int(x.cadence,1,100)&&int(x.jitterMinutes,0,120)&&typeof x.enabled==='boolean'&&int(x.expectedRevision,0,2147483646)&&validZone(x.quotaTimezone);
const iso=t=>new Date(t).toISOString(),one=async(c,sql,p=[])=>(await c.query(sql,p)).rows[0]??null;
const lock=(c,t)=>c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.publication:' || $1))",[t]);
async function auth(c,a,write){
 if(a.kind==='customer')return !!await one(c,"SELECT u.id FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id WHERE m.tenant_id=$1 AND u.id=$2 AND NOT u.disabled AND NOT t.disabled AND m.role IN ('customer','channel_manager') FOR SHARE OF t,m,u",[a.tenant,a.id]);
 if(a.kind==='admin')return !!await one(c,"SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role=$2 AND role IN ('super_admin','administrator') FOR SHARE",[a.id,a.role]);
 return false;
}
async function entitlement(c,t,now){
 const s=await one(c,"SELECT b.id,b.limits,b.starts_at,b.ends_at FROM billing_subscriptions b JOIN saas_tenants t ON t.id=b.tenant_id WHERE b.tenant_id=$1 AND NOT t.disabled AND b.revoked_at IS NULL AND b.starts_at<=$2 AND b.ends_at>$2 ORDER BY b.starts_at DESC,b.id DESC LIMIT 1 FOR SHARE OF b,t",[t,iso(now)]);
 return s&&int(s.limits?.posts,1,2147483647)&&int(s.limits?.channels,1,2147483647)&&Array.isArray(s.limits.postTypes)&&s.limits.postTypes.includes('text')?s:null;
}
export function createScheduleSubsystem(pool,{now=()=>Date.now(),planningEnabled=false,tenantBatch=4,connectionCurrent=undefined}={}){
 if(typeof pool?.connect!=='function'||typeof now!=='function'||typeof planningEnabled!=='boolean'||!int(tenantBatch,1,16))throw Error('invalid_schedule_subsystem');
 const tx=async(t,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('app.tenant_id',$1,true)",[t]);const v=await fn(c);await c.query('COMMIT');return v}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}};
 const safe=async fn=>{try{return await fn()}catch{return fail('schedule_unavailable')}};
 const owner=principal=>canAdmin(principal,'system.write')&&principal.role==='super_admin';
 const activeOwner=(c,p)=>owner(p)&&one(c,"SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role='super_admin' FOR SHARE",[p.id]);
 // Read gate and both safety flags under one transaction. Each planner write
 // holds these shared locks until commit; emergency stop cannot race past it.
 async function gate(c,write=false){
  const row=await one(c,'SELECT * FROM saas_schedule_runtime WHERE singleton '+(write?'FOR UPDATE':'FOR SHARE'));
  const flags=Object.fromEntries((await c.query("SELECT name,enabled FROM saas_feature_flags WHERE name IN ('schedule_planning','customer_maintenance') ORDER BY name FOR SHARE")).rows.map(r=>[r.name,r.enabled]));
  const enabled=planningEnabled&&row?.enabled===true&&flags.schedule_planning===true&&flags.customer_maintenance===false;
  return {row,flags,enabled};
 }
 const gateStatus=g=>({ok:true,enabled:g.enabled,runtimeConfigured:g.row?.enabled===true,flagEnabled:g.flags.schedule_planning===true,maintenance:g.flags.customer_maintenance!==false,revision:g.row?.revision??null,lastBatchAt:g.row?.last_batch_at??null,proposalOnly:true});
 async function changeGate(principal,input){
  if(!owner(principal))return fail('permission_denied');
  if(!exact(input,['enabled','expectedRevision','confirm'])||typeof input.enabled!=='boolean'||input.confirm!==true||!int(input.expectedRevision,0,2147483646))return fail('invalid_request');
  return safe(()=>tx('',async c=>{
   if(!await activeOwner(c,principal))return fail('permission_denied');const g=await gate(c,true);
   if(!g.row||typeof g.flags.schedule_planning!=='boolean'||typeof g.flags.customer_maintenance!=='boolean')return fail('schedule_unavailable');
   if(g.row.revision!==input.expectedRevision)return fail('revision_conflict');
   if(input.enabled&&(!planningEnabled||g.flags.customer_maintenance))return fail('planning_unavailable');
   if(g.row.enabled!==input.enabled||g.flags.schedule_planning!==input.enabled){
    await c.query('UPDATE saas_schedule_runtime SET enabled=$1,revision=revision+1,updated_by=$2::uuid,updated_at=$3,last_tenant_id=NULL WHERE singleton',[input.enabled,principal.id,iso(now())]);
    await c.query("UPDATE saas_feature_flags SET enabled=$1 WHERE name='schedule_planning'",[input.enabled]);
    await c.query("INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES(NULL,$1,$2,'schedule_planning')",[principal.id,input.enabled?'admin.schedule_planning_on':'admin.schedule_planning_off']);
   }
   return gateStatus(await gate(c));
  }));
 }
 const runtimeStatus=principal=>!owner(principal)?fail('permission_denied'):safe(()=>tx('',async c=>await activeOwner(c,principal)?gateStatus(await gate(c)):fail('permission_denied')));

 async function configure(a,input){
  if(!a||!validConfig(input))return fail('invalid_request');
  return safe(()=>tx(a.tenant,async c=>{await lock(c,a.tenant);if(!await auth(c,a,true))return fail('permission_denied');
   const time=now(),sub=await entitlement(c,a.tenant,time);if(!sub||input.cadence>sub.limits.posts)return fail('subscription_unavailable');
   const ch=await one(c,"SELECT id,verified,time_zone,quiet_start,quiet_end FROM saas_channels WHERE tenant_id=$1 AND id=$2 FOR SHARE",[a.tenant,input.channelId]);
   if(!ch?.verified||!validZone(ch.time_zone)||!validQuiet(ch.quiet_start,ch.quiet_end))return fail('channel_unavailable');
   const old=await one(c,'SELECT revision,enabled FROM saas_schedule_configs WHERE tenant_id=$1 AND channel_id=$2 FOR UPDATE',[a.tenant,input.channelId]);
   if((old?.revision??0)!==input.expectedRevision)return fail('revision_conflict');
   const count=await one(c,'SELECT count(*)::int AS n FROM saas_schedule_configs WHERE tenant_id=$1 AND enabled AND channel_id<>$2',[a.tenant,input.channelId]);
   if(input.enabled&&count.n>=Math.min(sub.limits.channels,25))return fail('channel_limit');
   // Same publication ledger lock and immutable timezone; explicit first
   // configuration pins the tenant's quota boundary before any jobs exist.
   await c.query('INSERT INTO saas_queue_tenants(tenant_id,quota_timezone,created_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[a.tenant,input.quotaTimezone,iso(time)]);
   const q=await one(c,'SELECT quota_timezone FROM saas_queue_tenants WHERE tenant_id=$1',[a.tenant]);
   if(q?.quota_timezone!==input.quotaTimezone)return fail('quota_timezone_fixed');
   const revision=input.expectedRevision+1;
   await c.query('INSERT INTO saas_schedule_configs(tenant_id,channel_id,cadence,jitter_minutes,enabled,revision,updated_by,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(tenant_id,channel_id) DO UPDATE SET cadence=EXCLUDED.cadence,jitter_minutes=EXCLUDED.jitter_minutes,enabled=EXCLUDED.enabled,revision=EXCLUDED.revision,updated_by=EXCLUDED.updated_by,updated_at=EXCLUDED.updated_at',[a.tenant,input.channelId,input.cadence,input.jitterMinutes,input.enabled,revision,a.id,iso(time)]);
   await c.query("INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,'schedule.configure',$3)",[a.tenant,a.id,input.channelId]);return {ok:true,revision,quotaTimezone:q.quota_timezone,planningEnabled:(await gate(c)).enabled};
  }));
 }
 async function calculate(c,t,day,time){
  const sub=await entitlement(c,t,time);if(!sub)return fail('subscription_unavailable');
  const q=await one(c,'SELECT quota_timezone FROM saas_queue_tenants WHERE tenant_id=$1',[t]);if(!validZone(q?.quota_timezone))return fail('schedule_not_configured');
  const zone=q.quota_timezone,today=localDate(time,zone);
  if(day<today||Date.parse(day)-Date.parse(today)>31*86400000)return fail('invalid_day');
  const bounds=dayWindow(day,zone);if(!bounds)return fail('invalid_day');
  const configs=(await c.query(`SELECT s.channel_id AS "channelId",s.cadence,s.jitter_minutes AS "jitterMinutes",s.revision,ch.time_zone AS timezone,ch.quiet_start AS "quietStart",ch.quiet_end AS "quietEnd",ch.verified,ch.paused,ch.publication_mode
   FROM saas_schedule_configs s JOIN saas_channels ch ON ch.tenant_id=s.tenant_id AND ch.id=s.channel_id WHERE s.tenant_id=$1 AND s.enabled ORDER BY s.channel_id COLLATE "C" LIMIT 26 FOR SHARE OF s,ch`,[t])).rows;
  if(!configs.length)return fail('schedule_not_configured');
  if(configs.length>Math.min(sub.limits.channels,25))return fail('channel_limit');
  const usage=await one(c,`SELECT COALESCE(sum(CASE WHEN day=$2::date THEN published::bigint+uncertain ELSE 0 END),0) AS settled,COALESCE(sum(pending::bigint),0) AS pending FROM saas_usage WHERE tenant_id=$1 AND day<=$2::date`,[t,day]);
  // Count queued work carried from earlier days conservatively; pending
  // sending work is accounted in usage, not re-counted here.
  const queued=(await c.query(`SELECT j.scheduled_at FROM saas_jobs j JOIN saas_queue_jobs q ON q.tenant_id=j.tenant_id AND q.job_id=j.id WHERE j.tenant_id=$1 AND j.state='queued' AND j.scheduled_at<$2 AND q.expires_at>GREATEST($3::timestamptz,$4::timestamptz) ORDER BY j.scheduled_at LIMIT 101`,[t,iso(bounds.end),iso(bounds.start),iso(time)])).rows;
  // Over the safety horizon of 100 slots, fail closed rather than pretending
  // the truncated queued count is the actual subscription usage.
  if(queued.length>100)return fail('queue_capacity_unavailable');
  const used=Number(usage.settled)+Number(usage.pending)+queued.length;if(!int(used,0,2147483647))return fail('quota_unavailable');
  const groups=[],calendarCache=new Map(),capacity=Math.max(0,Math.min(100,sub.limits.posts-used));
  if(capacity>0&&Date.parse(sub.ends_at)>bounds.start)for(const cfg of configs){
   if(!cfg.verified||cfg.paused||!validZone(cfg.timezone)||!validQuiet(cfg.quietStart,cfg.quietEnd))continue;
   const days=[...new Set([localDate(bounds.start,cfg.timezone),localDate(bounds.end-1,cfg.timezone)])];
   // A DST 25-hour quota day may intersect three local dates in some zone pairs.
   for(let cursor=bounds.start;cursor<bounds.end;cursor+=3600000){const d=localDate(cursor,cfg.timezone);if(!days.includes(d))days.push(d)}
   const slots=days.flatMap(localDay=>{const key=cfg.timezone+'\n'+localDay;if(!calendarCache.has(key))calendarCache.set(key,calendarMinutes(localDay,cfg.timezone));return channelSlots({...cfg,tenantId:t,localDay},calendarCache.get(key))}).filter(s=>{
    const v=Date.parse(s.scheduledAt);return v>=bounds.start&&v<bounds.end&&v>=time&&v>=Date.parse(sub.starts_at)&&v<Date.parse(sub.ends_at);
   });
   groups.push({channelId:cfg.channelId,slots:slots.map(s=>({...s,publicationMode:cfg.publication_mode}))});
  }
  const slots=allocateSlots(groups,{capacity,day,tenantId:t,occupied:queued.map(x=>Math.floor(Date.parse(x.scheduled_at)/60000))});
  const snapshotHash=hash(['schedule-v1',t,day,zone,sub.id,sub.limits,sub.starts_at,sub.ends_at,configs,used,slots]);
  return {ok:true,day,quotaTimezone:zone,subscriptionId:sub.id,quotaCap:sub.limits.posts,usedCount:used,snapshotHash,slots:slots.map(s=>({...s,id:hash(['schedule-slot-v1',t,s.channelId,s.localDay,s.wallTime])}))};
 }
 const preview=async(a,input)=>!a||!exact(input,['day'])||!validDay(input.day)?fail('invalid_request'):safe(()=>tx(a.tenant,async c=>{await lock(c,a.tenant);if(!await auth(c,a,false))return fail('permission_denied');
  const current=await calculate(c,a.tenant,input.day,now());if(!current.ok)return current;
  const saved=await one(c,'SELECT snapshot_hash,planned_count,created_at FROM saas_schedule_days WHERE tenant_id=$1 AND quota_day=$2::date',[a.tenant,input.day]);
  return {...current,planningEnabled:(await gate(c)).enabled,persistedPlan:saved?{matchesPreview:saved.snapshot_hash===current.snapshotHash,plannedCount:saved.planned_count,createdAt:iso(saved.created_at)}:null};
 }));
 const listConfig=async a=>!a?fail('permission_denied'):safe(()=>tx(a.tenant,async c=>{
  if(!await auth(c,a,false))return fail('permission_denied');
  const items=(await c.query(`SELECT ch.id AS "channelId",ch.title,ch.verified,ch.paused,ch.time_zone AS "timeZone",ch.quiet_start AS "quietStart",ch.quiet_end AS "quietEnd",ch.publication_mode AS "publicationMode",sc.cadence,sc.jitter_minutes AS "jitterMinutes",COALESCE(sc.enabled,false) AS enabled,COALESCE(sc.revision,0) AS revision,qt.quota_timezone AS "quotaTimezone",sc.channel_id IS NOT NULL AS configured
    FROM saas_channels ch LEFT JOIN saas_schedule_configs sc ON sc.tenant_id=ch.tenant_id AND sc.channel_id=ch.id
    LEFT JOIN saas_queue_tenants qt ON qt.tenant_id=ch.tenant_id WHERE ch.tenant_id=$1 ORDER BY ch.created_at,ch.id LIMIT 100`,[a.tenant])).rows;
  return {ok:true,items,planningEnabled:(await gate(c)).enabled}
 }));
 const admin=(principal,t,perm)=>safeId(t)&&canAdmin(principal,perm)&&['super_admin','administrator'].includes(principal.role)?{kind:'admin',tenant:t,id:principal.id,role:principal.role}:null;
 async function planInTx(c,tenantId,day,time,g,skipExisting){
  const existing=await one(c,'SELECT snapshot_hash FROM saas_schedule_days WHERE tenant_id=$1 AND quota_day=$2::date FOR UPDATE',[tenantId,day]);
  if(existing&&skipExisting)return {ok:true,duplicate:true};
  const p=await calculate(c,tenantId,day,time);if(!p.ok)return p;
  if(existing)return existing.snapshot_hash===p.snapshotHash?{...p,duplicate:true}:fail('plan_stale');
  if(!p.slots.length)return fail('no_eligible_slots');
  await c.query('INSERT INTO saas_schedule_days(tenant_id,quota_day,quota_timezone,subscription_id,snapshot_hash,quota_cap,used_count,planned_count,created_at,planning_revision) VALUES($1,$2::date,$3,$4,$5,$6,$7,$8,$9,$10)',[tenantId,p.day,p.quotaTimezone,p.subscriptionId,p.snapshotHash,p.quotaCap,p.usedCount,p.slots.length,iso(time),g.row.revision]);
  for(const s of p.slots)await c.query('INSERT INTO saas_schedule_slots(tenant_id,quota_day,id,channel_id,scheduled_at,local_day,wall_time,timezone,config_revision,quiet_start,quiet_end,publication_mode) VALUES($1,$2::date,$3,$4,$5,$6::date,$7,$8,$9,$10,$11,$12)',[tenantId,p.day,s.id,s.channelId,s.scheduledAt,s.localDay,s.wallTime,s.timezone,s.revision,s.quietStart,s.quietEnd,s.publicationMode]);
  return {...p,duplicate:false};
 }
 // Durable keyset cursor. Advances once per bounded batch, including failures;
 // failed tenants are retried on the next full circuit rather than starving peers.
 let ticking=false;
 async function tick(){
  if(!planningEnabled||ticking)return {enabled:false,attempted:0,planned:0,failed:0};
  ticking=true;const counts={enabled:false,attempted:0,planned:0,failed:0};
  try{
   const tenants=await tx('',async c=>{const g=await gate(c,true);if(!g.enabled)return [];
    counts.enabled=true;const cursor=g.row.last_tenant_id;
    const first=(await c.query('SELECT id FROM saas_tenants WHERE NOT disabled AND ($1::text IS NULL OR id COLLATE "C">$1 COLLATE "C") ORDER BY id COLLATE "C" LIMIT $2',[cursor,tenantBatch])).rows;
    const rest=cursor&&first.length<tenantBatch?(await c.query('SELECT id FROM saas_tenants WHERE NOT disabled AND id COLLATE "C"<=$1 COLLATE "C" ORDER BY id COLLATE "C" LIMIT $2',[cursor,tenantBatch-first.length])).rows:[];
    const rows=[...first,...rest];await c.query('UPDATE saas_schedule_runtime SET last_tenant_id=$1,last_batch_at=$2 WHERE singleton',[rows.at(-1)?.id??null,iso(now())]);return rows;
   });
   for(const t of tenants){
    if(!safeId(t.id)){counts.failed++;continue;}counts.attempted++;
    try{const r=await tx(t.id,async c=>{await lock(c,t.id);const g=await gate(c);if(!g.enabled)return null;
     const time=now(),q=await one(c,'SELECT quota_timezone FROM saas_queue_tenants WHERE tenant_id=$1',[t.id]);if(!validZone(q?.quota_timezone))return [];
     const day=localDate(time,q.quota_timezone),tomorrow=new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString().slice(0,10),out=[];
     for(const d of [day,tomorrow])out.push(await planInTx(c,t.id,d,time,g,true));return out;
    });if(r===null){counts.enabled=false;break;}counts.planned+=r.filter(x=>x.ok&&!x.duplicate).length;
     if(r.some(x=>!x.ok&&!['schedule_not_configured','subscription_unavailable','no_eligible_slots','channel_limit','quota_unavailable','queue_capacity_unavailable'].includes(x.code)))counts.failed++;
    }catch{counts.failed++;}
   }
   return counts;
  }catch{return {...counts,enabled:false,failed:counts.failed+1}}finally{ticking=false;}
 }
 return {
  scheduled:createScheduledDraftControl(pool,{now,enabled:planningEnabled}),
  automatic:createAutomaticConsentControl(pool,{now,connectionCurrent}),
  customer:{listConfig:user=>listConfig(who(user)),configure:(user,input)=>configure(who(user),input),preview:(user,input)=>preview(who(user),input)},
  admin:{status:runtimeStatus,setRuntime:changeGate,listConfig:(principal,tenantId)=>listConfig(admin(principal,tenantId,'channels.read')),configure:(principal,tenantId,input)=>configure(admin(principal,tenantId,'channels.write'),input),preview:(principal,tenantId,input)=>preview(admin(principal,tenantId,'channels.read'),input)},
  planner:{async planDay(tenantId,input){
   if(!planningEnabled||!safeId(tenantId)||!exact(input,['day'])||!validDay(input.day))return fail('planning_disabled');
   return safe(()=>tx(tenantId,async c=>{await lock(c,tenantId);const g=await gate(c);if(!g.enabled)return fail('planning_disabled');return planInTx(c,tenantId,input.day,now(),g,false)}));
  }},worker:{tick}
 };
}
