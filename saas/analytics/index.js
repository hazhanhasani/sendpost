import {tenantTransaction} from '../core/store.js';
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const safeActor=x=>typeof x==='string'&&/^[1-9][0-9]{0,15}$/.test(x);
const safeChannel=x=>typeof x==='string'&&/^-100\d{1,13}$/.test(x);
const zone=x=>{if(typeof x!=='string'||x.length>100||x!==x.trim())return false;try{new Intl.DateTimeFormat('en',{timeZone:x});return true}catch{return false}};
const instant=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const fail=code=>({ok:false,code});
const keys=['channelId','from','to','timezone'];
const safeNum=x=>{const n=typeof x==='string'&&/^\d+$/.test(x)?Number(x):x;if(!Number.isSafeInteger(n)||n<0)throw Error('analytics_out_of_range');return n};
const counts=r=>({sent:safeNum(r.sent),failed:safeNum(r.failed),uncertain:safeNum(r.uncertain),rateLimited:safeNum(r.rate_limited)});
export function createAnalyticsService(repo,{clock=Date.now}={}){
 if(typeof repo?.report!=='function'||typeof clock!=='function')throw Error('analytics_unavailable');
 return {async report(user,input={}){
  if(!user||!safeId(user.tenantId)||!safeActor(user.id)||!['customer','channel_manager'].includes(user.role)||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!keys.includes(k)))return fail('invalid_request');
  const now=clock(),from=input.from===undefined?now-7*86400000:instant(input.from),to=input.to===undefined?now:instant(input.to),timezone=input.timezone??'UTC',channelId=input.channelId??null;
  if(!Number.isSafeInteger(now)||!Number.isFinite(from)||!Number.isFinite(to)||from>=to||to-from>90*86400000||to>now+300000||!zone(timezone)||channelId!==null&&!safeChannel(channelId))return fail('invalid_window');
  const scope={tenantId:user.tenantId,actorId:user.id,channelId,from:new Date(from).toISOString(),to:new Date(to).toISOString(),timezone};
  try{const r=await repo.report(scope);if(!r)return fail('permission_denied');return {ok:true,scope:'confirmed_delivery_records',timezone,from:scope.from,to:scope.to,...r,engagementAvailable:false}}
  catch{return fail('analytics_unavailable')}
 }}
}
const base=" FROM saas_queue_attempts a JOIN saas_jobs j ON j.tenant_id=a.tenant_id AND j.id=a.job_id JOIN saas_posts p ON p.tenant_id=j.tenant_id AND p.id=j.post_id WHERE a.tenant_id=$1 AND a.settled_at >= $2::timestamptz AND a.settled_at < $3::timestamptz AND ($4::text IS NULL OR p.channel_id=$4)";
const aggregate="count(*) FILTER(WHERE a.outcome='sent')::text AS sent,count(*) FILTER(WHERE a.outcome='failed')::text AS failed,count(*) FILTER(WHERE a.outcome='uncertain')::text AS uncertain,count(*) FILTER(WHERE a.outcome='rate_limit')::text AS rate_limited";
export function createAnalyticsRepository(pool){return {async report(s){
 return tenantTransaction(pool,s.tenantId,async c=>{
  const member=await c.query("SELECT 1 FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.role IN ('customer','channel_manager') AND NOT u.disabled AND NOT t.disabled",[s.tenantId,s.actorId]);if(!member.rows.length)return null;
  if(s.channelId!==null&&!((await c.query('SELECT 1 FROM saas_channels WHERE tenant_id=$1 AND id=$2',[s.tenantId,s.channelId])).rows.length))return null;
  const args=[s.tenantId,s.from,s.to,s.channelId];
  const r=(await c.query("SELECT "+aggregate+",round(avg(EXTRACT(EPOCH FROM (a.settled_at-a.claimed_at))*1000) FILTER(WHERE a.outcome='sent'))::text AS avg_latency"+base,args)).rows[0];
  const hours=(await c.query("SELECT extract(hour FROM a.settled_at AT TIME ZONE $5)::int AS hour,"+aggregate+base+" GROUP BY hour ORDER BY hour",[...args,s.timezone])).rows;
  const kinds=(await c.query("SELECT CASE WHEN p.kind IN ('text','image','album','video','poll','file','mixed','audio') THEN p.kind ELSE 'other' END AS kind,"+aggregate+base+" GROUP BY 1 ORDER BY 1",args)).rows;
  return {totals:{...counts(r),avgSentLatencyMs:r.avg_latency===null?null:safeNum(r.avg_latency)},byHour:hours.map(x=>({hour:x.hour,...counts(x)})),byKind:kinds.map(x=>({kind:x.kind,...counts(x)}))}
 })
}}}

// An explicit, live aggregate observation. No member identities or historical
// engagement data are stored; each UTC day retains only its latest real sample.
const memberScopeSql=`SELECT 1 FROM saas_channels c JOIN saas_members m ON m.tenant_id=c.tenant_id
    JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=c.tenant_id
    WHERE c.tenant_id=$1 AND c.id=$2 AND c.verified AND m.user_id=$3
      AND m.role IN ('customer','channel_manager') AND NOT u.disabled AND NOT t.disabled`;
const validObservation=x=>typeof x?.observedAt==='string'&&Number.isFinite(instant(x.observedAt))&&
 new Date(x.observedAt).toISOString()===x.observedAt&&Number.isSafeInteger(x.count)&&x.count>=0;
export function createMemberAnalyticsRepository(pool,{guard=async()=>true}={}){
 const permitted=async(db,s,locked=false)=>(await db.query(memberScopeSql+(locked?' FOR UPDATE OF c FOR SHARE OF m,u':''),[s.tenantId,s.channelId,s.actorId])).rows.length===1;
 return {
  async authorized(s){return tenantTransaction(pool,s.tenantId,async db=>await permitted(db,s)&&await guard(db,s,false));},
  async history(s){
   if(!safeId(s.tenantId)||!safeActor(s.actorId)||!safeChannel(s.channelId))return null;
   return tenantTransaction(pool,s.tenantId,async db=>{
    if(!await permitted(db,s))return null;
    const rows=(await db.query(`SELECT day::text AS day,member_count::text AS count,observed_at
      FROM saas_channel_member_observations WHERE tenant_id=$1 AND channel_id=$2
      ORDER BY day DESC LIMIT 14`,[s.tenantId,s.channelId])).rows;
    return rows.reverse().map(r=>({day:r.day,count:safeNum(r.count),observedAt:new Date(r.observed_at).toISOString()}));
   });
  },
  async record(s,observation){
   if(!validObservation(observation)||!safeId(s.tenantId)||!safeActor(s.actorId)||!safeChannel(s.channelId))throw Error('invalid_member_observation');
   return tenantTransaction(pool,s.tenantId,async db=>{
    // Recheck the membership and channel under row locks at the write boundary.
    const tenant=await db.query('SELECT 1 FROM saas_tenants WHERE id=$1 AND NOT disabled FOR SHARE',[s.tenantId]);
    if(!tenant.rows.length||!await guard(db,s,true,observation)||!await permitted(db,s,true))return null;
    const day=observation.observedAt.slice(0,10),args=[s.tenantId,s.channelId];
    await db.query(`INSERT INTO saas_channel_member_observations(tenant_id,channel_id,day,observed_at,member_count)
      VALUES($1,$2,$3::date,$4::timestamptz,$5)
      ON CONFLICT(tenant_id,channel_id,day) DO UPDATE SET observed_at=EXCLUDED.observed_at,member_count=EXCLUDED.member_count
      WHERE saas_channel_member_observations.observed_at < EXCLUDED.observed_at`,[...args,day,observation.observedAt,observation.count]);
    // Bound per-channel storage to 90 UTC days relative to its newest sample.
    // A delayed older sample cannot undo the latest reading or extend retention.
    await db.query(`DELETE FROM saas_channel_member_observations WHERE tenant_id=$1 AND channel_id=$2 AND day <
      (SELECT max(day)-89 FROM saas_channel_member_observations WHERE tenant_id=$1 AND channel_id=$2)`,args);
    const rows=(await db.query(`SELECT day::text AS day,member_count::text AS count,observed_at
      FROM saas_channel_member_observations WHERE tenant_id=$1 AND channel_id=$2 AND day BETWEEN $3::date-89 AND $3::date
      ORDER BY day LIMIT 90`,[...args,day])).rows;
    return rows.map(r=>({day:r.day,count:safeNum(r.count),observedAt:new Date(r.observed_at).toISOString()}));
   });
  }
 };
}
const sameBinding=(row,cfg)=>Boolean(row&&cfg&&row.bot_id===cfg.botId&&row.config_revision===cfg.revision&&row.release_epoch===cfg.releaseEpoch);
const channelAdmin=(member,id,isBot)=>member?.user?.id===id&&member.user.is_bot===isBot&&['administrator','creator'].includes(member.status);
// Server-side only. Returns a bound client to the caller, never to an HTTP response.
export async function verifyMemberAccess(connection,scope){
 if(!safeActor(scope?.actorId)||Number(scope.actorId)>4503599627370495||!safeChannel(scope.channelId)||!Number.isSafeInteger(Number(scope.channelId)))return fail('invalid_request');
 const cfg=await connection?.active();
 if(!cfg||!safeActor(cfg.botId)||!sameBinding(await connection.current(),cfg))return fail('member_count_unavailable');
 const chat_id=Number(scope.channelId),botId=Number(cfg.botId),actorId=Number(scope.actorId);
 if(botId===actorId)return fail('permission_denied');
 const chat=await cfg.call('getChat',{chat_id});
 if(chat?.id!==chat_id||chat.type!=='channel')return fail('permission_denied');
 const botMember=await cfg.call('getChatMember',{chat_id,user_id:botId});
 if(!channelAdmin(botMember,botId,true)||botMember.status==='administrator'&&botMember.can_post_messages!==true)return fail('permission_denied');
 const actorMember=await cfg.call('getChatMember',{chat_id,user_id:actorId});
 if(!channelAdmin(actorMember,actorId,false))return fail('permission_denied');
 if(!sameBinding(await connection.current(),cfg))return fail('member_count_unavailable');
 return {ok:true,cfg,chat_id};
}
export function createMemberAnalyticsService({repository,connection,redis,clock=Date.now}){
 return {async observe(user,input){
  if(!user||!safeId(user.tenantId)||!safeActor(user.id)||!Number.isSafeInteger(Number(user.id))||Number(user.id)>4503599627370495||
    !['customer','channel_manager'].includes(user.role)||!input||typeof input!=='object'||Array.isArray(input)||
    Object.keys(input).length!==1||!Object.hasOwn(input,'channelId')||!safeChannel(input.channelId)||!Number.isSafeInteger(Number(input.channelId)))return fail('invalid_request');
  const scope={tenantId:user.tenantId,actorId:user.id,channelId:input.channelId};
  try{
   if(!await repository.authorized(scope))return fail('permission_denied');
   // One lookup per tenant per 30 sec, shared across processes and channels.
   // Expiry remains even on failure; never retry Telegram automatically.
   if(await redis.set('saas:member-count:'+scope.tenantId,'1',{NX:true,EX:30})!=='OK')return fail('rate_limit');
   const access=await verifyMemberAccess(connection,scope);if(!access.ok)return access;
   const {cfg,chat_id}=access;
   if(!await repository.authorized(scope))return fail('permission_denied');
   const count=await cfg.call('getChatMemberCount',{chat_id});
   if(!Number.isSafeInteger(count)||count<0)return fail('member_count_unavailable');
   const observedAt=new Date(clock()).toISOString();
   if(!await repository.authorized(scope))return fail('permission_denied');
   if(!sameBinding(await connection.current(),cfg))return fail('member_count_unavailable');
   const history=await repository.record(scope,{count,observedAt});
   if(history===null)return fail('permission_denied');
   if(!Array.isArray(history)||history.length>90||!sameBinding(await connection.current(),cfg))return fail('member_count_unavailable');
   return {ok:true,scope:'telegram_member_count',channelId:scope.channelId,count,observedAt,history};
  }catch(e){const code=e?.status===429?'rate_limit':e?.status===403||e?.status===400?'permission_denied':'member_count_unavailable';return code==='rate_limit'&&Number.isSafeInteger(e.confirmedRetryAfter)&&e.confirmedRetryAfter>=1&&e.confirmedRetryAfter<=86400?{...fail(code),retryAfter:e.confirmedRetryAfter}:fail(code)}
 }};
}
