// Fixed tenant-scoped statements used by the web and Telegram views. A listing
// is only a snapshot; the cancellation transaction always rechecks eligibility.
const eligible=`q.job_id IS NOT NULL AND p.kind='text' AND j.state='queued' AND p.state='queued' AND j.lease_until IS NULL
 AND NOT EXISTS(SELECT 1 FROM saas_queue_attempts a WHERE a.tenant_id=j.tenant_id AND a.job_id=j.id AND a.outcome<>'rate_limit')`;
const calendarFrom=`FROM saas_jobs j JOIN saas_posts p ON p.tenant_id=j.tenant_id AND p.id=j.post_id
 JOIN saas_channels c ON c.tenant_id=p.tenant_id AND c.id=p.channel_id
 LEFT JOIN saas_queue_jobs q ON q.tenant_id=j.tenant_id AND q.job_id=j.id`;
export const scheduleListSql=`SELECT j.id,j.post_id,p.channel_id,c.title,CASE WHEN j.state='queued' AND p.kind='text' THEN p.body ELSE NULL END AS body,j.scheduled_at,j.state,q.mode,
 (${eligible}) AS cancellable
 ${calendarFrom}
 WHERE j.tenant_id=$1 ORDER BY (j.state='queued') DESC,CASE WHEN j.state='queued' THEN j.scheduled_at END ASC,j.scheduled_at DESC,j.id LIMIT 100`;
export const calendarPageSize=8,calendarMaxOffset=96;
export const validCalendarOffset=n=>Number.isSafeInteger(n)&&n>=0&&n<=calendarMaxOffset&&n%calendarPageSize===0;
export const scheduleCancelPageSql=`SELECT j.id,j.post_id,p.channel_id,c.title,c.time_zone,j.scheduled_at,left(p.body,120) AS preview
 ${calendarFrom} WHERE j.tenant_id=$1 AND (${eligible}) ORDER BY j.scheduled_at,j.id LIMIT 9 OFFSET $2`;
export const scheduleCancelReviewSql=`SELECT j.id,j.post_id,p.channel_id,c.title,c.time_zone,j.scheduled_at,p.body
 ${calendarFrom} WHERE j.tenant_id=$1 AND j.id=$2 AND j.post_id=$3 AND p.channel_id=$4 AND (${eligible})`;
export const validCalendarChoice=r=>!!r&&typeof r.jobId==='string'&&/^[a-f0-9]{64}$/.test(r.jobId)&&typeof r.postId==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(r.postId)&&typeof r.channelId==='string'&&/^-100\d{1,13}$/.test(r.channelId);
const safeText=(x,max)=>typeof x==='string'?x.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,max):'';
export function calendarEntry(r){
 const item={jobId:r?.id,postId:r?.post_id,channelId:r?.channel_id};
 const value=r?.scheduled_at,when=typeof value==='string'||value instanceof Date?+new Date(value):NaN;
 if(!validCalendarChoice(item)||!Number.isFinite(when)||typeof r.time_zone!=='string')return null;
 try{new Intl.DateTimeFormat('en',{timeZone:r.time_zone}).format(when)}catch{return null;}
 return {...item,title:safeText(r.title,80)||item.channelId,scheduledAt:new Date(when).toISOString(),timeZone:r.time_zone};
}
export function calendarPreview(row){
 const item=calendarEntry(row),body=row?.body;
 if(!item||typeof body!=='string'||!body.trim()||body.length>4096)return null;
 return {...item,preview:safeText(body,2800),truncated:body.length>2800};
}
