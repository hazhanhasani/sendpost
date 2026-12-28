import {storeAutoReview} from '../queue/automatic-publication.js';
import {createHash} from 'node:crypto';
import {tenantTransaction} from '../core/store.js';
import {createGateway} from './gateway.js';
import {createPgGatewayStores,verifiedAILimits,aiChannelWithinLimit} from './postgres.js';
import {validateContentProfile} from '../profiles/policy.js';
import {canonicalBudget,renderCanonicalDraft} from './content-profile.js';
import {getScheduledDraftCandidate,linkScheduledDraft,validateScheduledDraft,scheduledDraftId,isScheduledDraftRequest} from '../scheduling/scheduled-drafts.js';

const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const safeChannel=x=>typeof x==='string'&&/^-[1-9][0-9]{0,19}$/.test(x);
const safeActor=x=>typeof x==='string'&&/^[1-9][0-9]{0,19}$/.test(x);
const bounded=(s,n)=>typeof s==='string'&&s.length<=n&&!/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s);
const nonempty=(s,n)=>bounded(s,n)&&!!s.trim();
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const lang=/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/;
const fail=code=>({ok:false,code});
const revision='sendpost-ai-gateway-v1';
const stable=x=>JSON.stringify(x===null||typeof x!=='object'?x:Array.isArray(x)?x.map(v=>JSON.parse(stable(v))):Object.fromEntries(Object.keys(x).sort().map(k=>[k,JSON.parse(stable(x[k]))])));
const hash=x=>createHash('sha256').update(stable(x),'utf8').digest('hex');
const fingerprint=body=>createHash('sha256').update(body.normalize('NFKC').trim()).digest('hex');
const iso=t=>new Date(t).toISOString();
const validHttp=s=>{
 if(typeof s!=='string'||s.length>1024)return null;
 try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null}catch{return null}
};
const one=async(c,sql,p=[])=> (await c.query(sql,p)).rows[0]??null;
const member=(c,t,actor)=>one(c,`SELECT 1 FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id
 WHERE m.tenant_id=$1 AND m.user_id=$2 AND NOT u.disabled AND NOT t.disabled AND m.role IN ('customer','channel_manager')`,[t,actor]);
async function entitlement(c,t,ch,actor,time){
 const r=await one(c,`SELECT b.id AS sub_id,b.limits,ch.profile,COALESCE((to_jsonb(ch)->>'profile_revision')::int,0) AS profile_revision FROM billing_subscriptions b JOIN saas_tenants t ON t.id=b.tenant_id
 JOIN saas_channels ch ON ch.tenant_id=t.id AND ch.id=$2
 JOIN saas_members m ON m.tenant_id=t.id AND m.user_id=$3 JOIN saas_users u ON u.id=m.user_id
 WHERE b.tenant_id=$1 AND NOT t.disabled AND NOT u.disabled AND m.role IN ('customer','channel_manager') AND ch.verified AND NOT ch.paused
 AND b.revoked_at IS NULL AND b.starts_at <= $4::timestamptz AND b.ends_at > $4::timestamptz
 AND EXISTS(SELECT 1 FROM saas_feature_flags WHERE name='ai_inference' AND enabled)
 ORDER BY b.starts_at DESC,b.id DESC LIMIT 1 FOR SHARE OF b,ch,t,m,u`,[t,ch,actor,time]);return r&&await aiChannelWithinLimit(c,t,ch,r.limits,true)?r:null;
}
/** Only immutable server plan snapshot controls AI limits. Profile is a whitelist of editable content settings. */
export function draftProfilePolicy({tenantId,channelId,profile,limits,requireCanonical=false,profileRevision=0}={}){
 const a=verifiedAILimits(limits);
 if(!safeId(tenantId)||!safeChannel(channelId)||!a||!int(a.maxChars,10,3000)||!int(a.maxOutputTokens,16,4096)||!int(a.maxAttempts,2,4)||
  typeof a.requiresSources!=='boolean'||!Array.isArray(limits.postTypes)||!limits.postTypes.includes('text')||!profile)return null;
 const policy={tenantId,channelId,allowedModelIds:[...new Set(a.allowedModelIds)],maxOutputTokens:a.maxOutputTokens,maxAttempts:a.maxAttempts,requiresSources:a.requiresSources};
 if(requireCanonical||Object.hasOwn(profile,'minChars')||Object.hasOwn(profile,'emojiPolicy')){
  let c;try{c=validateContentProfile(profile,limits)}catch{return null}
  if(!c.types.includes('text')||!int(profileRevision,0,2147483647))return null;
  return {profile:{tenantId,channelId,language:c.language,topic:c.topic,tone:c.tone,style:c.style,
   maxChars:c.maxChars,minChars:c.minChars,profileSchema:'canonical-v1',profileRevision,canonicalProfile:c},policy};
 }
 // Explicit compatibility for old draft fixtures; commercial subsystem always requires canonical.
 if(!lang.test(profile.language)||!Array.isArray(profile.types)||!profile.types.includes('text')||!nonempty(profile.topic,200)||
  !nonempty(profile.tone??profile.style,200)||(profile.style!==undefined&&!bounded(profile.style,1000))||
  (profile.prompt!==undefined&&!bounded(profile.prompt,1000)))return null;
 const maxChars=profile.maxChars??a.maxChars;if(!int(maxChars,10,a.maxChars))return null;
 const p={tenantId,channelId,language:profile.language,topic:profile.topic,tone:profile.tone??profile.style,maxChars};
 if(profile.style!==undefined)p.style=profile.style;
 if(profile.prompt!==undefined)p.prompt=profile.prompt;
 return {profile:p,policy};
}
/** Exact approved Prompt Studio dimensions; all/all is the explicit global selector.
 * Topic slug is a normalized ASCII code; non-slug custom topics fall back to language/global.
 * Never grant prompt text system/tool/CDN authority.
 */
export async function resolveActivePrompt(client,{language,topic}={}){
 const l=typeof language==='string'?language.toLowerCase():'';
 if(!/^[a-z0-9][a-z0-9_-]{0,23}$/.test(l))return null;
 const slug=typeof topic==='string'?topic.trim().toLowerCase().replace(/ +/g,'-'):'';
 const t=/^[a-z0-9_-]{1,64}$/.test(slug)?slug:null;
 const r=await one(client,`SELECT p.id AS prompt_id,p.scope,p.language,p.topic,v.id AS version_id,v.content
  FROM saas_prompts p JOIN saas_prompt_versions v ON v.id=p.active_version_id AND v.prompt_id=p.id
  WHERE (p.scope='topic' AND p.language=$1 AND p.topic=$2)
     OR (p.scope='language' AND p.language=$1 AND p.topic='all')
     OR (p.scope='global' AND p.language='all' AND p.topic='all')
  ORDER BY CASE p.scope WHEN 'topic' THEN 0 WHEN 'language' THEN 1 ELSE 2 END LIMIT 1`,[l,t]);
 return r?{promptId:r.prompt_id,versionId:r.version_id,scope:r.scope,language:r.language,topic:r.topic,text:r.content}:null;
}
const kindMap={website:'website',rss:'rss',telegram:'telegram',api:'api',file:'file',custom:'customer'};
const validFingerprint=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sourceDigest=x=>hash({tenantId:x.tenant_id,channelId:x.channel_id,sourceId:x.source_id,id:x.id,kind:x.kind,
 title:x.title,body:x.body,url:x.url,attribution:x.attribution,rights:x.rights,permissionRevision:x.permission_revision,
 sampleFingerprint:x.sample_fingerprint,publishedAt:iso(new Date(x.published_at).getTime())});
const snapSource=r=>({sourceId:r.source_id,versionId:r.id,digest:r.digest,title:r.title,url:r.url,attribution:r.attribution,rights:r.rights,
 required:true,permissionRevision:r.permission_revision,sampleFingerprint:r.sample_fingerprint,publishedAt:iso(new Date(r.published_at).getTime())});
function normalizeSample(r,id){
 if(!r||!safeId(id)||!kindMap[r.kind]||!validFingerprint(r.sample_fingerprint)||!int(r.permission_revision,1,2147483647)||
 !['permission_granted','owner_provided','license_verified','public_reference'].includes(r.rights))return null;
 const title=r.title?.trim()||r.attribution?.trim()||'',body=r.summary?.trim()||r.title?.trim()||'';
 if(!nonempty(title,250)||!nonempty(body,1200)||(r.attribution!==null&&!bounded(r.attribution,200))||
  (r.rights==='public_reference'&&Array.from(body).length>240)||(r.reference_url!==null&&!validHttp(r.reference_url)))return null;
 return {...r,id,kind:kindMap[r.kind],title,body,url:r.reference_url,attribution_required:true};
}
// Require current consent, explicit independent review, identical source URI/kind and fresh vetted sample.
const sampleFields="sm.tenant_id,sm.channel_id,sm.source_id,sm.permission_revision,sm.fingerprint AS sample_fingerprint,sm.title,sm.summary,sm.reference_url,sm.attribution,sm.rights,sm.published_at,s.kind";
const sampleJoin=` FROM saas_source_samples sm
 JOIN saas_sources s ON s.tenant_id=sm.tenant_id AND s.channel_id=sm.channel_id AND s.id=sm.source_id
 JOIN saas_source_permissions p ON p.tenant_id=s.tenant_id AND p.channel_id=s.channel_id AND p.source_id=s.id
 JOIN saas_tenants t ON t.id=p.tenant_id JOIN saas_channels ch ON ch.tenant_id=p.tenant_id AND ch.id=p.channel_id
 JOIN saas_members m ON m.tenant_id=p.tenant_id AND m.user_id=p.consented_by JOIN saas_users u ON u.id=m.user_id`;
const freshWhere=` WHERE sm.tenant_id=$1 AND sm.channel_id=$2 AND NOT t.disabled AND ch.verified AND NOT u.disabled
 AND m.role IN ('customer','channel_manager') AND p.review_state='approved' AND p.revoked_at IS NULL AND p.expires_at>$3::timestamptz
 AND p.kind=s.kind AND p.uri_snapshot=s.uri AND s.permission='approved' AND s.enabled
 AND sm.permission_revision=p.revision AND sm.rights=p.rights AND sm.freshness='fresh'
 AND sm.published_at >= $3::timestamptz - p.max_age_hours * interval '1 hour' AND sm.published_at <= $3::timestamptz + interval '5 minutes'`;
const sampleSelect='SELECT '+sampleFields+sampleJoin+freshWhere;
async function saveVersion(c,row,id,time){
 const r=normalizeSample(row,id);if(!r)return null;
 const digest=sourceDigest(r);
 const inserted=await one(c,`INSERT INTO saas_ai_source_versions(tenant_id,channel_id,source_id,id,permission_revision,sample_fingerprint,digest,created_at)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id`,
 [r.tenant_id,r.channel_id,r.source_id,id,r.permission_revision,r.sample_fingerprint,digest,time]);
 if(inserted)return {row:{...r,digest},duplicate:false};
 const prev=await one(c,'SELECT digest FROM saas_ai_source_versions WHERE tenant_id=$1 AND id=$2',[r.tenant_id,id]);
 return prev?.digest===digest?{row:{...r,digest},duplicate:true}:null;
}
async function materializeLatest(c,t,ch,time){
 const rows=(await c.query(`SELECT DISTINCT ON(sm.source_id) ${sampleFields}${sampleJoin}${freshWhere}
  ORDER BY sm.source_id,sm.published_at DESC,sm.fingerprint LIMIT 12`,[t,ch,time])).rows;
 const out=[];
 for(const raw of rows){
  const id=hash(['approved-sample-v1',t,ch,raw.source_id,raw.permission_revision,raw.sample_fingerprint]);
  const saved=await saveVersion(c,raw,id,time);if(saved)out.push(saved.row);
 }
 return out;
}
async function selectSources(c,t,ch,requested,time){
 if(requested===null)return materializeLatest(c,t,ch,time);
 const rows=(await c.query(`SELECT v.id,v.digest,${sampleFields}${sampleJoin}
 JOIN saas_ai_source_versions v ON v.tenant_id=sm.tenant_id AND v.channel_id=sm.channel_id AND v.source_id=sm.source_id
  AND v.sample_fingerprint=sm.fingerprint AND v.permission_revision=sm.permission_revision
 ${freshWhere} AND v.id=ANY($4::text[]) ORDER BY v.id`,[t,ch,time,requested])).rows;
 if(rows.length!==requested.length)return null;
 const normalized=rows.map(r=>normalizeSample(r,r.id));
 if(normalized.some(x=>!x||sourceDigest(x)!==x.digest)||new Set(normalized.map(x=>x.source_id)).size!==rows.length)return null;
 return normalized;
}
/** Trusted publisher calls within its scoped transaction immediately before send.
 * A stale, revoked, missing or tampered reference never reaches Telegram. */
export async function verifyDraftSources(c,{tenantId:t,channelId:ch,metadata,time}={}){
 if(!safeId(t)||!safeChannel(ch)||!Array.isArray(metadata)||metadata.length>12||!Number.isSafeInteger(time))return false;
 if(!metadata.length)return true;
 const ids=metadata.map(x=>x?.versionId);
 if(ids.some(x=>!safeId(x))||new Set(ids).size!==ids.length)return false;
 try{
  const fresh=await selectSources(c,t,ch,ids,iso(time));if(!fresh||fresh.length!==ids.length)return false;
  const byId=new Map(fresh.map(v=>[v.id,v]));
  return metadata.every(x=>byId.has(x.versionId)&&stable(x)===stable({id:x.versionId,...snapSource(byId.get(x.versionId))}));
 }catch{return false}
}
const cite=s=>'— '+s.title+(s.attribution&&s.attribution!==s.title?' · '+s.attribution:'')+(s.url?'\n'+s.url:'');
const postId=(t,ch,id)=>hash(['sendpost-reviewed-draft-v1',t,ch,id]);
const response=(r,duplicate=false)=>{
 const payload={ok:['pending','running','completed'].includes(r.status),state:r.status,requestId:r.id,duplicate};
 if(r.post_id)payload.postId=r.post_id;
 if(r.result_code)payload.code=r.result_code;
 return payload;
};
const snapshotDigest=(profile,policy,sources,planHash,subscriptionId)=>hash({profile,policy,sources,planHash,subscriptionId,revision});
const safeResultCodes=new Set(['no_editor_pair','budget_or_duplicate','job_duplicate','invalid_output','invalid_catalog','invalid_scope_or_policy','invalid_sources','provider_uncertain','gateway_failure','editor_unavailable','unavailable','attempt_limit']);
function checkedResult(result,job,versions){
 if(result?.ok!==true||result.kind!=='reviewed_draft'||!nonempty(result.text,job.profile_snapshot.maxChars)||
  !safeId(result.writerModelId)||!safeId(result.editorModelId)||result.writerModelId===result.editorModelId||
  ![result.writerModelId,result.editorModelId].every(id=>job.policy_snapshot.allowedModelIds.includes(id))||
  !Array.isArray(result.sourceIds)||result.sourceIds.some(id=>!safeId(id))||new Set(result.sourceIds).size!==result.sourceIds.length)return null;
 const sourceById=new Map(versions.map(v=>[v.id,v]));
 if(result.sourceIds.some(id=>!sourceById.has(id))||(job.policy_snapshot.requiresSources&&!result.sourceIds.length))return null;
 // A source requiring attribution cannot silently disappear from the reviewed result.
 if(versions.some(v=>v.attribution_required&&!result.sourceIds.includes(v.id)))return null;
 const metadata=result.sourceIds.map(id=>({id,...snapSource(sourceById.get(id))}));
 const citations=metadata.filter(s=>s.required).map(cite);
 const body=job.profile_snapshot.profileSchema==='canonical-v1'?renderCanonicalDraft(job.profile_snapshot,result.text,citations):result.text.trim()+(citations.length?'\n\n'+citations.join('\n'):'');
 return nonempty(body,4096)?{body,metadata,writer:result.writerModelId,editor:result.editorModelId}:null;
}
/**
 * Application must bind authenticated tenant/actor; run and due are worker-only.
 * No live transport is constructed here, and disabled is the default.
 */
export function createDraftService(pool,{enabled=false,now=()=>Date.now(),transport,transportFactory,masterKey,admission,connectionCurrent=undefined,requireCanonical=false,maxPending=5,staleMs=900000}={}){
 if(admission!==undefined&&typeof admission!=='function')throw Error('invalid_draft_admission');
 if(!int(maxPending,1,100)||!int(staleMs,540000,86400000))throw new Error('invalid_draft_config');
 const tx=(t,fn)=>tenantTransaction(pool,t,fn);
 const lockTenant=(c,t)=>c.query('SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[t]);
 const requestRow=(c,t,id,locked=false)=>one(c,`SELECT * FROM saas_ai_draft_requests WHERE tenant_id=$1 AND id=$2${locked?' FOR UPDATE':''}`,[t,id]);
 async function context(c,t,j,time){
  if(admission){const a=await admission(c);if(!a.authorized||j.runtime_revision!==a.revision)return null;}
  if(!await validateScheduledDraft(c,{tenantId:t,requestId:j.id,aiRevision:j.runtime_revision,when:Date.parse(time),connectionCurrent}))return null;
  if(j.prompt_revision!==revision||snapshotDigest(j.profile_snapshot,j.policy_snapshot,j.sources_snapshot,j.plan_hash,j.subscription_id)!==j.snapshot_hash)return null;
  const e=await entitlement(c,t,j.channel_id,j.actor_id,time);
  // A changed subscription or immutable purchased-plan snapshot cancels this prepared request.
  if(!e||e.sub_id!==j.subscription_id||hash(e.limits)!==j.plan_hash)return null;
  const p=j.profile_snapshot;
  if(requireCanonical&&p.profileSchema!=='canonical-v1')return null;
  if(p.profileSchema==='canonical-v1'){
   const current=draftProfilePolicy({tenantId:t,channelId:j.channel_id,profile:e.profile,limits:e.limits,requireCanonical:true,profileRevision:e.profile_revision});
   if(!current||p.profileRevision!==current.profile.profileRevision||hash(p.canonicalProfile)!==hash(current.profile.canonicalProfile))return null;
  }
  const versions=await selectSources(c,t,j.channel_id,j.sources_snapshot.map(x=>x.versionId).sort(),time);
  if(!versions)return null;
  const byVersion=new Map(versions.map(x=>[x.id,x]));
  for(const s of j.sources_snapshot){const v=byVersion.get(s.versionId);if(!v||hash(snapSource(v))!==hash(s))return null}
  if(p.profileSchema==='canonical-v1'){const b=canonicalBudget(p,j.sources_snapshot.filter(s=>s.required).map(cite));if(!b||b.maxChars!==p.maxChars||b.postMaxChars!==p.postMaxChars||b.narrativeEmojiLimit!==p.narrativeEmojiLimit)return null;}
  return j.sources_snapshot.map(x=>byVersion.get(x.versionId));
 }
 async function setFailure(c,t,j,state,code){
  const r=await one(c,`UPDATE saas_ai_draft_requests SET status=$3,result_code=$4,updated_at=$5
    WHERE tenant_id=$1 AND id=$2 AND status IN ('pending','running') RETURNING *`,[t,j.id,state,code,iso(now())]);
  return r?response(r):fail('request_state_changed');
 }
 async function prepareInternal({tenantId:t,channelId:ch,actorId,requestId,sourceVersionIds,expected}={},scheduledSlot=null){
  if(!enabled)return fail('ai_disabled');
  if(!safeId(t)||(!scheduledSlot&&(!safeChannel(ch)||!safeActor(actorId)||!safeId(requestId)||isScheduledDraftRequest(requestId))))return fail('invalid_request');
  if(expected!==undefined&&(!admission||scheduledSlot||!expected||!safeId(expected.subscriptionId)||!int(expected.profileRevision,0,2147483647)||!int(expected.runtimeRevision,1,2147483647)))return fail('invalid_request');
  if(scheduledSlot&&(!admission||!scheduledDraftId(scheduledSlot)))return fail('invalid_request');
  if(sourceVersionIds!==undefined&&(!Array.isArray(sourceVersionIds)||sourceVersionIds.length>12||!sourceVersionIds.every(safeId)||new Set(sourceVersionIds).size!==sourceVersionIds.length))return fail('invalid_sources');
  const requested=sourceVersionIds===undefined?null:[...sourceVersionIds].sort();
  return tx(t,async c=>{
   if(scheduledSlot)await c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.publication:' || $1))",[t]);
   await lockTenant(c,t);
   let admitted=null,scheduled=null;
   if(scheduledSlot){
    admitted=await admission(c);if(!admitted?.enabled)return fail('ai_disabled');
    requestId=scheduledDraftId(scheduledSlot);scheduled=await getScheduledDraftCandidate(c,{tenantId:t,slotId:scheduledSlot,aiRevision:admitted.revision,when:now(),connectionCurrent});
    if(!scheduled)return fail('scheduled_authorization_changed');actorId=scheduled.actorId;ch=scheduled.channelId;
   }
   if(!await member(c,t,actorId))return fail('permission_denied');
   const inputHash=hash({channelId:ch,actorId,sources:requested,...(expected?{expected}:{})});
   const old=await requestRow(c,t,requestId,true);
   if(old)return old.actor_id===actorId&&old.input_hash===inputHash&&(!scheduledSlot||await validateScheduledDraft(c,{tenantId:t,requestId,aiRevision:admitted.revision,when:now(),connectionCurrent}))?response(old,true):fail('request_conflict');
   admitted=admitted??(admission?await admission(c):null);
   if(admission&&!admitted?.enabled)return fail('ai_disabled');
    const e=await entitlement(c,t,ch,actorId,iso(now()));
    if(!e)return fail('ai_or_entitlement_unavailable');
    if(expected&&(e.sub_id!==expected.subscriptionId||e.profile_revision!==expected.profileRevision||admitted?.revision!==expected.runtimeRevision))return fail('authorization_changed');
    const config=draftProfilePolicy({tenantId:t,channelId:ch,profile:e.profile,limits:e.limits,requireCanonical,profileRevision:e.profile_revision});
    if(!config)return fail('invalid_plan_or_profile');
    if(admission){const modelList=admitted.eligibleModels.filter(m=>config.policy.allowedModelIds.includes(m.id));if(!modelList.some(m=>m.roles.includes('writer')&&modelList.some(n=>n.id!==m.id&&n.roles.includes('editor'))))return fail('ai_model_pair_unavailable');}
    const approvedPrompt=await resolveActivePrompt(c,config.profile);
    // The existing gateway accepts at most 1,000 characters of style guidance. Do not silently truncate an active version.
    if(approvedPrompt){if(!nonempty(approvedPrompt.text,1000))return fail('prompt_exceeds_gateway_bound');
     Object.assign(config.profile,{prompt:approvedPrompt.text,promptVersionId:approvedPrompt.versionId,promptTemplateId:approvedPrompt.promptId,promptScope:approvedPrompt.scope,promptLanguage:approvedPrompt.language,promptTopic:approvedPrompt.topic});}

    const counts=await one(c,`SELECT (SELECT count(*)::int FROM saas_posts WHERE tenant_id=$1 AND state='draft') AS drafts,
      (SELECT count(*)::int FROM saas_ai_draft_requests WHERE tenant_id=$1 AND status IN ('pending','running')) AS pending`,[t]);
    if(counts.drafts>=100||counts.pending>=maxPending)return fail('draft_capacity');
    const versions=await selectSources(c,t,ch,requested,iso(now()));if(!versions||config.policy.requiresSources&&!versions.length)return fail('invalid_sources');
    const sources=versions.map(snapSource);
    if(config.profile.profileSchema==='canonical-v1'){const boundedProfile=canonicalBudget(config.profile,sources.filter(s=>s.required).map(cite));if(!boundedProfile)return fail('profile_format_exceeds_limit');config.profile=boundedProfile;}
    const planHash=hash(e.limits),snapshotHash=snapshotDigest(config.profile,config.policy,sources,planHash,e.sub_id);
    const job=hash(['sendpost-ai-draft-request-v1',t,ch,requestId]),time=iso(now());
    const row=await one(c,`INSERT INTO saas_ai_draft_requests(tenant_id,channel_id,actor_id,id,job_id,subscription_id,input_hash,plan_hash,profile_snapshot,policy_snapshot,sources_snapshot,snapshot_hash,prompt_revision,created_at,updated_at${admission?',runtime_revision':''})
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14${admission?',$15':''}) RETURNING *`,
      [t,ch,actorId,requestId,job,e.sub_id,inputHash,planHash,JSON.stringify(config.profile),JSON.stringify(config.policy),JSON.stringify(sources),snapshotHash,revision,time,...(admission?[admitted.revision]:[])]);
   if(scheduledSlot){await linkScheduledDraft(c,{tenantId:t,slotId:scheduledSlot,requestId,...scheduled,when:now()});await c.query("INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,'scheduled_drafts.prepared',$3)",[t,actorId,requestId]);}
   return response(row);
  });
 }
 return {
  // Trusted bridge: materialize only an existing, currently approved fresh sample.
  // Never accepts raw sample body or consent claims from request parameters.
  async recordSourceVersion({tenantId:t,channelId:ch,sourceId,versionId,sampleFingerprint}={}){
   if(!safeId(t)||!safeChannel(ch)||!safeId(sourceId)||!safeId(versionId)||!validFingerprint(sampleFingerprint))return fail('invalid_source');
   return tx(t,async c=>{
    const time=iso(now());
    const row=await one(c,sampleSelect+' AND sm.source_id=$4 AND sm.fingerprint=$5',[t,ch,time,sourceId,sampleFingerprint]);
    if(!row)return fail('source_not_approved');
    const saved=await saveVersion(c,row,versionId,time);
    return saved?{ok:true,versionId,duplicate:saved.duplicate}:fail('version_conflict');
   })
  },
  prepare:input=>prepareInternal(input),
  prepareScheduled:(tenantId,slotId)=>prepareInternal({tenantId},slotId),
  async status({tenantId:t,actorId,requestId}={}){
   if(!safeId(t)||!safeActor(actorId)||!safeId(requestId))return fail('invalid_request');
   return tx(t,async c=>{if(!await member(c,t,actorId))return fail('permission_denied');const j=await requestRow(c,t,requestId);return j?.actor_id===actorId?response(j):fail('request_not_found')})
  },
  async due(tenantId,limit=20){
   if(!enabled||!safeId(tenantId)||!int(limit,1,100))return [];
   return tx(tenantId,async c=>admission&&!(await admission(c)).enabled?[]:(await c.query("SELECT id FROM saas_ai_draft_requests WHERE tenant_id=$1 AND status='pending' ORDER BY created_at,id LIMIT $2",[tenantId,limit])).rows.map(r=>r.id))
  },
  async duePage(tenantId,{after=null,limit=20}={}){
   if(!enabled||!safeId(tenantId)||!int(limit,1,100)||after!==null&&(!safeId(after?.id)||typeof after.createdAt!=='string'||!Number.isFinite(Date.parse(after.createdAt))))return [];
   return tx(tenantId,async c=> admission&&!(await admission(c)).enabled?[]:(await c.query(`SELECT id,created_at FROM saas_ai_draft_requests WHERE tenant_id=$1 AND status='pending'
    AND ($2::timestamptz IS NULL OR created_at>$2 OR (created_at=$2 AND id>$3)) ORDER BY created_at,id LIMIT $4`,[tenantId,after?.createdAt??null,after?.id??null,limit])).rows.map(r=>({id:r.id,createdAt:iso(new Date(r.created_at).getTime())})));
  },
  async run(t,id){
   if(!enabled||!safeId(t)||!safeId(id))return fail('ai_disabled_or_invalid');
   // The server explicitly injects a transport; never instantiate a live provider by default.
   if(!transport&&!transportFactory)return fail('transport_unavailable');
   let claimed=false;
   try{
    const claim=await tx(t,async c=>{
     await lockTenant(c,t);const j=await requestRow(c,t,id,true);
     if(!j)return {out:fail('request_not_found')};
     if(j.status!=='pending')return {out:response(j,true)};
     const v=await context(c,t,j,iso(now()));if(!v)return {out:await setFailure(c,t,j,'failed','authorization_changed')};
     const r=await one(c,"UPDATE saas_ai_draft_requests SET status='running',updated_at=$3 WHERE tenant_id=$1 AND id=$2 AND status='pending' RETURNING *",[t,id,iso(now())]);
     return r?{job:r,versions:v}:{out:fail('request_state_changed')};
    });
    if(claim.out)return claim.out;
    claimed=true;
    const {job,versions}=claim,stores=createPgGatewayStores(pool,t,{now,masterKey});
    const underlying=transportFactory?await transportFactory({tenantId:t,stores}):transport;
    if(typeof underlying?.complete!=='function')throw new Error('transport_unavailable');
    // Re-check the request and consent immediately before each external model call;
    // denied locally means no accepted request and the gateway may safely release reservation.
    const guarded={async complete(args){
     const allowed=await tx(t,async c=>{const current=await requestRow(c,t,id);return current?.status==='running'&&!!await context(c,t,current,iso(now()))});
     if(!allowed)return {status:'not_accepted'};
     return underlying.complete(args)
    }};
    const sources=versions.map(v=>({tenantId:t,channelId:job.channel_id,id:v.id,authorized:true,kind:v.kind,title:Array.from(v.title).slice(0,200).join('').slice(0,200),text:v.body,
      attributionRequired:v.attribution_required,...(v.url?{url:v.url}:{})}));
    // The global catalog may include disabled/unpriced/provider-ineligible models.
    // Commercial routing sees only the currently admitted writer/editor candidates.
    const catalog=admission?{async list(args){
     const rows=await stores.catalog.list(args),gate=await tx(t,c=>admission(c));
     if(!gate.enabled||gate.revision!==job.runtime_revision)return [];
     const eligible=new Set(gate.eligibleModels.map(m=>m.id));return rows.filter(m=>eligible.has(m.id)&&m.providerId==='freemodel');
    }}:stores.catalog;
    const result=await createGateway({...stores,catalog,transport:guarded,now}).generate({tenantId:t,channelId:job.channel_id,jobId:job.job_id,profile:job.profile_snapshot,policy:job.policy_snapshot,sources});
    return await tx(t,async c=>{
     await lockTenant(c,t);const j=await requestRow(c,t,id,true);if(j?.status!=='running')return fail('request_state_changed');
     if(result.ok!==true){
      const code=safeResultCodes.has(result.code)?result.code:'gateway_failure';
      return setFailure(c,t,j,['provider_uncertain','gateway_failure','job_duplicate'].includes(code)?'uncertain':'failed',code);
     }
     const v=await context(c,t,j,iso(now()));if(!v)return setFailure(c,t,j,'failed','authorization_changed');
     const checked=checkedResult(result,j,v);if(!checked)return setFailure(c,t,j,'failed','invalid_review');
     const count=await one(c,"SELECT count(*)::int AS n FROM saas_posts WHERE tenant_id=$1 AND state='draft'",[t]);
     if(count.n>=100)return setFailure(c,t,j,'failed','draft_capacity');
     const pid=postId(t,j.channel_id,id);
     const post=await one(c,`INSERT INTO saas_posts(tenant_id,channel_id,id,body,kind,state,source_metadata,fingerprint,created_at)
       VALUES($1,$2,$3,$4,'text','draft',$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`,
       [t,j.channel_id,pid,checked.body,JSON.stringify(checked.metadata),fingerprint(checked.body),iso(now())]);
     if(!post)return setFailure(c,t,j,'failed','duplicate_content');
     const finished=await one(c,`UPDATE saas_ai_draft_requests SET status='completed',post_id=$3,writer_model_id=$4,editor_model_id=$5,result_code=NULL,updated_at=$6
       WHERE tenant_id=$1 AND id=$2 AND status='running' RETURNING *`,[t,id,pid,checked.writer,checked.editor,iso(now())]);
     if(!finished)throw new Error('draft_finalize_conflict');
     if(isScheduledDraftRequest(j.id))await storeAutoReview(c,{tenantId:t,requestId:j.id,postId:pid,body:checked.body,sources:checked.metadata,now:now()});
     await c.query("INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,'ai.draft_reviewed',$3)",[t,j.actor_id,pid]);
     return response(finished);
    })
   }catch{
    // Do not leak provider or DB errors. A claimed request is never replayed, even if persistence failed.
    if(claimed){try{await tx(t,async c=>{await lockTenant(c,t);const j=await requestRow(c,t,id,true);if(j?.status==='running')await setFailure(c,t,j,'uncertain','orchestration_uncertain')})}catch{}return {ok:false,state:'uncertain',code:'orchestration_uncertain'}}
    return fail('orchestration_unavailable');
   }
  },
  async reconcileReservations(tenantId,limit=100){
   if(!safeId(tenantId)||!int(limit,1,100))return 0;
   return tx(tenantId,async c=>{
    await c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.ai:' || $1))",[tenantId]);
    const r=await c.query(`UPDATE saas_ai_reservations SET state='uncertain',charged_tokens=max_tokens,charged_microusd=max_microusd,settled_at=$3
     WHERE tenant_id=$1 AND state='reserved' AND id IN(SELECT r.id FROM saas_ai_reservations r JOIN saas_ai_draft_requests j
      ON j.tenant_id=r.tenant_id AND j.channel_id=r.channel_id AND j.job_id=r.job_id WHERE r.tenant_id=$1 AND r.state='reserved'
      AND r.created_at<$2 AND j.status IN ('failed','uncertain','completed') ORDER BY r.created_at,r.id LIMIT $4) RETURNING id`,[tenantId,iso(now()-staleMs),iso(now()),limit]);
    return r.rows.length;
   })
  },
  async markStale(tenantId,limit=100){
   if(!safeId(tenantId)||!int(limit,1,100))return 0;
   return tx(tenantId,async c=>{
    await lockTenant(c,tenantId);
    const r=await c.query(`UPDATE saas_ai_draft_requests SET status='uncertain',result_code='orchestration_uncertain',updated_at=$3
      WHERE tenant_id=$1 AND id IN(SELECT id FROM saas_ai_draft_requests WHERE tenant_id=$1 AND status='running' AND updated_at < $2 ORDER BY updated_at LIMIT $4)
      AND status='running' RETURNING id`,[tenantId,iso(now()-staleMs),iso(now()),limit]);
    return r.rows.length;
   })
  }
 };
}
