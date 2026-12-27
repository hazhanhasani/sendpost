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
