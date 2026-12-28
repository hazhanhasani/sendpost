import {activeChannels} from './entitled-channels.js';
import {randomUUID,createHash} from 'node:crypto';
import {normalizeSourceReference} from '../sources/references.js';
import {validateProfileShape} from '../profiles/policy.js';
import {tenantTransaction} from './store.js';
const invalid=()=>{throw Error('invalid_action')},str=(x,n)=>{if(typeof x!=='string'||!x.trim()||x.length>n||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(x))invalid();return x.trim()};
const channel=x=>{if(typeof x!=='string'||!/^\-100\d{1,13}$/.test(x))invalid();return x};
// A reviewed/queued draft is immutable here. Do not detach review provenance or approvals.
export const manualDraftPredicate=`p.kind='text' AND p.state='draft' AND p.source_metadata='[]'::jsonb
 AND NOT EXISTS(SELECT 1 FROM saas_jobs j WHERE j.tenant_id=p.tenant_id AND j.post_id=p.id)
 AND NOT EXISTS(SELECT 1 FROM saas_ai_draft_requests a WHERE a.tenant_id=p.tenant_id AND a.post_id=p.id)`;
const clock=x=>{if(typeof x!=='string'||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x))invalid();return x};
export function validateAction(section,b){
 if(!b||typeof b!=='object'||Array.isArray(b))invalid();
 if(section==='settings'){if(!['fa','ckb','en'].includes(b.locale))invalid();return {locale:b.locale}}
 if(section==='support'||section==='support-reply'||section==='notification-read'){
  const keys=section==='support'?['subject','text']:section==='support-reply'?['ticketId','text']:['notificationId'];
  if(Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k)))invalid();
  if(section==='support')return {subject:str(b.subject,160),text:str(b.text,2000)};
  const id=str(b[section==='support-reply'?'ticketId':'notificationId'],128);if(!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(id))invalid();
  return section==='support-reply'?{ticketId:id,text:str(b.text,2000)}:{notificationId:id};
 }
 if(section==='drafts')return {channelId:channel(b.channelId),body:str(b.body,4000)};
 if(section==='draft-manage'){
  const edit=b.action==='edit',keys=['action','channelId','postId','expectedBody',edit?'body':'confirm'];
  if(!['edit','discard'].includes(b.action)||Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k))||typeof b.postId!=='string'||! /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(b.postId)||typeof b.expectedBody!=='string'||!b.expectedBody.trim()||b.expectedBody.length>4000||!edit&&b.confirm!==true)invalid();
  return {action:b.action,channelId:channel(b.channelId),postId:b.postId,expectedBody:b.expectedBody,...(edit?{body:str(b.body,4000)}:{confirm:true})};
 }
 if(section==='channels'){let zone=str(b.timezone,128);try{new Intl.DateTimeFormat('en',{timeZone:zone})}catch{invalid()};if(typeof b.paused!=='boolean'||!['draft','approval'].includes(b.publicationMode))invalid();return {channelId:channel(b.channelId),paused:b.paused,timezone:zone,quietStart:clock(b.quietStart),quietEnd:clock(b.quietEnd),publicationMode:b.publicationMode}}
 if(section==='schedule-cancel'){
  const keys=['jobId','postId','channelId','confirm'];
  if(Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k))||typeof b.jobId!=='string'||!/^[a-f0-9]{64}$/.test(b.jobId)||typeof b.postId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(b.postId)||b.confirm!==true)invalid();
  return {jobId:b.jobId,postId:b.postId,channelId:channel(b.channelId),confirm:true};
 }
 if(section==='schedule'){
  const allowed=['postId','channelId','scheduledAt','expiresAt','publicationConsent','publicationRevision','approvedBody'];if(Object.keys(b).some(k=>!allowed.includes(k)))invalid();
  const postId=str(b.postId,128);if(!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(postId))invalid();const t=b.scheduledAt,e=b.expiresAt;
  const iso=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x));
  if(!iso(t)||!iso(e)||Date.parse(e)<=Date.parse(t))invalid();
  const consentFields=['publicationConsent','publicationRevision','approvedBody'];
  const provided=consentFields.some(k=>Object.hasOwn(b,k));
  if(provided&&(b.publicationConsent!==true||!Number.isSafeInteger(b.publicationRevision)||b.publicationRevision<1||b.publicationRevision>=2147483647||typeof b.approvedBody!=='string'||!b.approvedBody.trim()||b.approvedBody.length>4096))invalid();
  return {postId,channelId:channel(b.channelId),scheduledAt:t,expiresAt:e,...(provided?{publicationConsent:true,publicationRevision:b.publicationRevision,approvedBody:b.approvedBody}:{})}
 }
 if(section==='source-consent'||section==='source-revoke'){
  const keys=section==='source-consent'?['channelId','sourceId','consent','rights','evidence','expiresAt','maxAgeHours']:['channelId','sourceId'];
  if(Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k)))invalid();
  const base={channelId:channel(b.channelId),sourceId:str(b.sourceId,128)};
  if(!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(base.sourceId))invalid();
  if(section==='source-revoke')return base;
  if(b.consent!==true||!['permission_granted','owner_provided','license_verified','public_reference'].includes(b.rights)||!Number.isSafeInteger(b.maxAgeHours)||b.maxAgeHours<1||b.maxAgeHours>720||typeof b.expiresAt!=='string'||!Number.isFinite(Date.parse(b.expiresAt)))invalid();
  return {...base,consent:true,rights:b.rights,evidence:str(b.evidence,400),expiresAt:b.expiresAt,maxAgeHours:b.maxAgeHours}
 }
 if(section==='profiles'){
  const keys=['channelId','expectedRevision','profile'];
  if(Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k))||!Number.isSafeInteger(b.expectedRevision)||b.expectedRevision<0)invalid();
  let profile;try{profile=validateProfileShape(b.profile)}catch{invalid()}
  return {channelId:channel(b.channelId),expectedRevision:b.expectedRevision,profile};
 }
 if(section==='profile-samples'||section==='profile-sample-revoke'){
  const required=section==='profile-samples'?['channelId','text','consent','rights','evidence','expiresAt']:['channelId','sampleId'];
  const allowed=section==='profile-samples'?[...required,'attribution']:required;
  if(required.some(k=>!Object.hasOwn(b,k))||Object.keys(b).some(k=>!allowed.includes(k)))invalid();
  return {...b,channelId:channel(b.channelId)};
 }
 if(section==='sources'){
  if(!['website','rss','telegram','api','file','custom'].includes(b.kind)||b.permission!=='pending')invalid();
  const uri=normalizeSourceReference(b.kind,str(b.uri,500));
  return {channelId:channel(b.channelId),kind:b.kind,uri,permission:'pending'}
 }
 invalid()
}
export function createCustomerActions(pool,queue,sourceService,profileService,supportService){
 return async function(u,section,input){
  const b=validateAction(section,input),t=u.tenantId;
  if(['support','support-reply','notification-read'].includes(section)){
   if(!supportService)return {ok:false,code:'support_unavailable'};
   try{return await supportService[section==='support'?'open':section==='support-reply'?'reply':'acknowledge']({...b,tenantId:t,actorId:u.id})}catch{return {ok:false,code:'support_operation_denied'}}
  }
  if(['profiles','profile-samples','profile-sample-revoke'].includes(section)){
   if(!profileService)return {ok:false,code:'profile_unavailable'};
   try{
    const scope={...b,tenantId:t,actorId:u.id};
    if(section==='profiles')return await profileService.update(scope);
    if(section==='profile-samples'){const result=await profileService.addSample(scope);return result?.ok===true?result:{ok:false,code:'sample_not_available'}}
    return await profileService.revokeSample(scope)?{ok:true}:{ok:false,code:'sample_not_available'};
   }catch{return {ok:false,code:'profile_operation_denied'}}
  }
  if(section==='source-consent'||section==='source-revoke'){if(!sourceService)return {ok:false,code:'source_review_unavailable'};try{const result=await sourceService[section==='source-consent'?'approve':'revoke']({...b,tenantId:t,actorId:u.id});return result?{ok:true}:{ok:false,code:'source_operation_denied'}}catch{return {ok:false,code:'source_operation_denied'}}}
  if(section==='schedule-cancel'){if(!queue?.cancel)return {ok:false,code:'queue_disabled'};return queue.cancel({tenantId:t,actorId:u.id,...b})}
  if(section==='schedule'){if(!queue)return {ok:false,code:'queue_disabled'};return queue.enqueue({tenantId:t,actorId:u.id,mode:'manual',...b})}
  try{return await tenantTransaction(pool,t,async c=>{
   const tenant=await c.query('SELECT id FROM saas_tenants WHERE id=$1 AND NOT disabled FOR UPDATE',[t]);
   if(!tenant.rowCount)return {ok:false,code:'account_disabled'};
   const member=await c.query("SELECT 1 FROM saas_members m JOIN saas_users u ON u.id=m.user_id WHERE m.tenant_id=$1 AND m.user_id=$2 AND NOT u.disabled AND m.role IN ('customer','channel_manager')",[t,u.id]);if(!member.rowCount)return {ok:false,code:'account_disabled'};
   if(section==='drafts'||section==='draft-manage'&&b.action==='edit'||section==='sources'||section==='channels'&&!b.paused){
    const plan=await activeChannels(c,t,true);
    if(!plan?.rows.some(row=>row.id===b.channelId&&row.verified))return {ok:false,code:'subscription_required'};
    if((section==='drafts'||section==='draft-manage')&&!plan.limits.postTypes.includes('text'))return {ok:false,code:'format_not_allowed'};
   }
   if(section==='draft-manage'){
    const base=[t,b.channelId,b.postId,b.expectedBody],where=`p.tenant_id=$1 AND p.channel_id=$2 AND p.id=$3 AND p.body=$4 AND ${manualDraftPredicate}`;
    const digest=b.action==='edit'?createHash('sha256').update(b.body.normalize('NFKC').trim()).digest('hex'):null;
    const r=b.action==='edit'?await c.query(`UPDATE saas_posts p SET body=$5,fingerprint=$6 WHERE ${where}
      AND p.body<>$5 AND NOT EXISTS(SELECT 1 FROM saas_posts q WHERE q.tenant_id=p.tenant_id AND q.channel_id=p.channel_id AND q.fingerprint=$6 AND q.id<>p.id) RETURNING p.id`,[...base,b.body,digest])
     :await c.query(`UPDATE saas_posts p SET state='cancelled' WHERE ${where} RETURNING p.id`,base);
    if(r.rowCount!==1)return {ok:false,code:'draft_changed_or_unavailable'};
    await c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[t,u.id,'customer.draft.'+b.action,b.postId]);return {ok:true};
   }
   let id=randomUUID(),r;
   if(section==='settings')r=await c.query('UPDATE saas_users SET locale=$1 WHERE id=$2 AND NOT disabled RETURNING id',[b.locale,u.id]);
   if(section==='channels'){id=b.channelId;r=await c.query('UPDATE saas_channels SET paused=$3,time_zone=$4,quiet_start=$5,quiet_end=$6,publication_mode=$7 WHERE tenant_id=$1 AND id=$2 AND verified RETURNING id',[t,id,b.paused,b.timezone,b.quietStart,b.quietEnd,b.publicationMode])}
   if(section==='drafts'){const digest=createHash('sha256').update(b.body.normalize('NFKC').trim()).digest('hex');r=await c.query("INSERT INTO saas_posts(tenant_id,channel_id,id,body,fingerprint) SELECT $1,$2,$3,$4,$5 WHERE EXISTS(SELECT 1 FROM saas_channels WHERE tenant_id=$1 AND id=$2 AND verified) AND (SELECT count(*) FROM saas_posts WHERE tenant_id=$1 AND state='draft')<100 ON CONFLICT DO NOTHING RETURNING id",[t,b.channelId,id,b.body,digest])}
   if(section==='sources')r=await c.query("INSERT INTO saas_sources(tenant_id,channel_id,id,kind,uri,permission,enabled) SELECT $1,$2,$3,$4,$5,'pending',false WHERE EXISTS(SELECT 1 FROM saas_channels WHERE tenant_id=$1 AND id=$2 AND verified) AND (SELECT count(*) FROM saas_sources WHERE tenant_id=$1)<100 AND NOT EXISTS(SELECT 1 FROM saas_sources WHERE tenant_id=$1 AND channel_id=$2 AND kind=$4 AND uri=$5) RETURNING id",[t,b.channelId,id,b.kind,b.uri]);
   if(r?.rowCount!==1)return {ok:false,code:'not_available'};
   await c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[t,u.id,'customer.'+section,id]);return {ok:true}
  })}catch(e){if(section==='draft-manage'&&e?.code==='23505')return {ok:false,code:'draft_changed_or_unavailable'};throw e}
 }
}
