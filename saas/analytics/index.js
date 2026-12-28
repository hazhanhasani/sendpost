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
// engagement data are stored, and the editorial bot is never used.
export function createMemberAnalyticsRepository(pool){
 return {async authorized({tenantId,actorId,channelId}){
  return tenantTransaction(pool,tenantId,async db=>(await db.query(
   `SELECT 1 FROM saas_channels c JOIN saas_members m ON m.tenant_id=c.tenant_id
    JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=c.tenant_id
    WHERE c.tenant_id=$1 AND c.id=$2 AND c.verified AND m.user_id=$3
      AND m.role IN ('customer','channel_manager') AND NOT u.disabled AND NOT t.disabled`,
   [tenantId,channelId,actorId])).rows.length===1);
 }};
}
const sameBinding=(row,cfg)=>Boolean(row&&cfg&&row.bot_id===cfg.botId&&row.config_revision===cfg.revision&&row.release_epoch===cfg.releaseEpoch);
const channelAdmin=(member,id,isBot)=>member?.user?.id===id&&member.user.is_bot===isBot&&['administrator','creator'].includes(member.status);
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
   const count=await cfg.call('getChatMemberCount',{chat_id});
   if(!Number.isSafeInteger(count)||count<0)return fail('member_count_unavailable');
   if(!await repository.authorized(scope))return fail('permission_denied');
   if(!sameBinding(await connection.current(),cfg))return fail('member_count_unavailable');
   return {ok:true,scope:'telegram_member_count',channelId:scope.channelId,count,observedAt:new Date(clock()).toISOString()};
  }catch(e){return fail(e?.status===429?'rate_limit':e?.status===403||e?.status===400?'permission_denied':'member_count_unavailable')}
 }};
}
