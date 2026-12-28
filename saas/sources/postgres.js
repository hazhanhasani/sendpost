import {tenantTransaction} from '../core/store.js';
import {activeChannels} from '../core/entitled-channels.js';
import {normalizeSourceUrl} from './transport.js';
import {sourceRuntimeRevision,admitSourceFetch} from './runtime.js';

const networkKinds=new Set(['rss','website','api']),directKinds=new Set(['telegram','file','custom']);
const maxRowsPerSource=500,minFetchIntervalMs=300000;
const rightsKinds=new Set(['permission_granted','owner_provided','license_verified','public_reference']);
const bounded=(value,max=400)=>typeof value==='string'&&value===value.trim()&&value.length>0&&value.length<=max&&!/[\p{Cc}]/u.test(value);
const date=x=>x instanceof Date?x.toISOString():x;
const meta=row=>row?{...row,expiresAt:date(row.expiresAt),consentedAt:date(row.consentedAt),reviewedAt:date(row.reviewedAt),lastFetchAt:date(row.lastFetchAt)}:null;
const validId=x=>typeof x==='string'&&x.length>0&&x.length<=128&&/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(x);
async function tenantTx(pool,tenantId,fn){
 if(!validId(tenantId))throw Error('invalid_source_context');
 return tenantTransaction(pool,tenantId,fn);
}
const one=async(c,sql,params=[])=>((await c.query(sql,params)).rows[0]??null);
const owner=async(c,id)=>!!await one(c,"SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role='super_admin' FOR SHARE",[id]);
async function member(c,{tenantId,channelId,actorId}){
 return !!await one(c,"SELECT u.id FROM saas_tenants t JOIN saas_members m ON m.tenant_id=t.id JOIN saas_users u ON u.id=m.user_id JOIN saas_channels ch ON ch.tenant_id=t.id AND ch.id=$2 WHERE t.id=$1 AND NOT t.disabled AND u.id=$3 AND NOT u.disabled AND m.role IN ('customer','channel_manager') AND ch.verified FOR SHARE OF t,m,u,ch",[tenantId,channelId,actorId]);
}
async function sourceRow(c,{tenantId,channelId,sourceId}){
 return one(c,'SELECT tenant_id AS "tenantId",channel_id AS "channelId",id AS "sourceId",kind,uri,permission,enabled FROM saas_sources WHERE tenant_id=$1 AND channel_id=$2 AND id=$3 FOR UPDATE',[tenantId,channelId,sourceId]);
}
const columns='p.tenant_id AS "tenantId",p.channel_id AS "channelId",p.source_id AS "sourceId",p.kind,p.uri_snapshot AS uri,p.rights,p.revision,p.expires_at AS "expiresAt",p.max_age_hours AS "maxAgeHours",p.review_state AS "reviewState",p.consented_by AS "approvedBy",p.consented_at AS "consentedAt",p.reviewed_at AS "reviewedAt",p.last_fetch_at AS "lastFetchAt",s.permission,s.enabled';
const join=' FROM saas_source_permissions p JOIN saas_sources s ON s.tenant_id=p.tenant_id AND s.channel_id=p.channel_id AND s.id=p.source_id';
const permissionJoin=" JOIN saas_tenants t ON t.id=p.tenant_id JOIN saas_channels ch ON ch.tenant_id=p.tenant_id AND ch.id=p.channel_id JOIN saas_members m ON m.tenant_id=p.tenant_id AND m.user_id=p.consented_by JOIN saas_users u ON u.id=m.user_id";
const current=" AND NOT t.disabled AND ch.verified AND NOT u.disabled AND m.role IN ('customer','channel_manager') AND p.revoked_at IS NULL AND p.expires_at>$4::timestamptz AND p.kind=s.kind AND p.uri_snapshot=s.uri";
const approved=" AND p.review_state='approved' AND s.permission='approved' AND s.enabled";
const scopeArgs=input=>[input.tenantId,input.channelId,input.sourceId,new Date(input.time)];
async function approvalRow(c,input,locked=true){
 return meta(await one(c,'SELECT '+columns+join+permissionJoin+' WHERE p.tenant_id=$1 AND p.channel_id=$2 AND p.source_id=$3'+current+approved+(locked?' FOR UPDATE OF p,s FOR SHARE OF t,ch,m,u':''),scopeArgs(input)));
}
// The staged scheduler and supplied-text facade require an active subscription.
// Existing manual internal service semantics remain unchanged.
async function refreshAuthorized(c,input,row){
 if(input.expectedRevision!==undefined&&row.revision!==input.expectedRevision)return false;
 if(input.expectedGrant!==undefined&&(!input.expectedGrant||['kind','uri','rights','revision','expiresAt','maxAgeHours'].some(k=>row[k]!==input.expectedGrant[k])))return false;
 if(input.runtimeRevision!==undefined&&(!input.scheduled||!['rss','website'].includes(row.kind)||!['license_verified','owner_provided','permission_granted'].includes(row.rights)||row.uri.includes('?')||!await sourceRuntimeRevision(c,input.time,input.runtimeRevision)))return false;
 if(!input.scheduled&&!input.requireSubscription)return true;
 if(input.scheduled&&!await one(c,"SELECT name FROM saas_feature_flags WHERE name='source_refresh' AND enabled FOR SHARE"))return false;
 return !!await one(c,"SELECT id FROM billing_subscriptions WHERE tenant_id=$1 AND starts_at<=$2 AND ends_at>$2 AND revoked_at IS NULL ORDER BY ends_at DESC LIMIT 1 FOR SHARE",[input.tenantId,new Date(input.time)]);
}
const audit=(c,input,actorId,action)=>c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[input.tenantId,actorId,action,input.sourceId]);
const safeReviewUri=(kind,uri)=>{if(typeof uri!=='string')return null;if(networkKinds.has(kind)){try{return normalizeSourceUrl(uri)}catch{return null}}if(!directKinds.has(kind)||uri.length>500||/[\p{Cc}]/u.test(uri))return null;if(uri.includes('://')){try{const u=new URL(uri);if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||u.search||u.hostname!=='t.me'||!/^\/[A-Za-z0-9_]{5,32}(?:\/\d+)?\/?$/.test(u.pathname))return null}catch{return null}}return uri};
function safeSample(r,row){
 return r&&r.sourceId===row.sourceId&&r.rights===row.rights&&r.requiresAttribution===true&&
 typeof r.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(r.fingerprint)&&typeof r.title==='string'&&Array.from(r.title).length<=250&&
 typeof r.summary==='string'&&Array.from(r.summary).length<=1200&&!!(r.title||r.summary)&&['fresh','stale','unknown'].includes(r.freshness)&&
 (r.publishedAt===null||Number.isFinite(Date.parse(r.publishedAt)))&&Number.isFinite(Date.parse(r.observedAt))&&
 (r.attribution===null||(typeof r.attribution==='string'&&Array.from(r.attribution).length<=200))&&
 (r.referenceUrl===null||(networkKinds.has(row.kind)&&safeReviewUri(row.kind,r.referenceUrl)!==null))&&
 (r.suppliedReference===undefined||r.suppliedReference===null||(typeof r.suppliedReference==='string'&&Array.from(r.suppliedReference).length<=160));
}
/** All queries are tenant scoped, parameterized, and rely on FORCE RLS as defense
 * in depth. Customer consent and central-admin review are separate transitions.
 */
export function createSourceRepository(pool){
 if(!pool?.scoped&&typeof pool?.connect!=='function')throw Error('invalid_source_repository');
 const tx=(input,fn)=>tenantTx(pool,input.tenantId,fn);
 return {
  async approve(input){return tx(input,async c=>{
   if(input.consent!==true||!rightsKinds.has(input.rights)||!bounded(input.evidence)||!Number.isSafeInteger(input.maxAgeHours)||input.maxAgeHours<1||input.maxAgeHours>720||
      !Number.isFinite(Date.parse(input.expiresAt))||Date.parse(input.expiresAt)<=input.time||Date.parse(input.expiresAt)>input.time+90*86400000||!await member(c,input))return null;
   if(input.requireSubscription===true){
    const plan=await activeChannels(c,input.tenantId,true);
    if(!plan?.rows.some(row=>row.id===input.channelId&&row.verified))return null;
   }
   const source=await sourceRow(c,input);
   if(!source||typeof source.uri!=='string'||(!networkKinds.has(source.kind)&&!directKinds.has(source.kind)))return null;
   const expected=input.expected;
   if(expected!==undefined&&(!expected||expected.kind!==source.kind||expected.uri!==source.uri||expected.permission!==source.permission||expected.enabled!==source.enabled))return null;
   if(networkKinds.has(source.kind))normalizeSourceUrl(source.uri);
   else if(!safeReviewUri(source.kind,source.uri)||input.rights==='public_reference')return null;
   // Re-consent revokes any previous reviewed version and its content.
   const previous=await one(c,'SELECT revision FROM saas_source_permissions WHERE tenant_id=$1 AND channel_id=$2 AND source_id=$3 FOR UPDATE',[input.tenantId,input.channelId,input.sourceId]);
   // The bot binds confirmation to the exact source and current consent
   // revision. Never erase newer consent/samples on a stale preview.
   if(expected!==undefined&&expected.revision!==(previous?.revision??0))return null;
   const revision=(previous?.revision??0)+1;
   await c.query('DELETE FROM saas_source_samples WHERE tenant_id=$1 AND channel_id=$2 AND source_id=$3',[input.tenantId,input.channelId,input.sourceId]);
   await c.query('INSERT INTO saas_source_permissions(tenant_id,channel_id,source_id,kind,uri_snapshot,rights,consent_evidence,consented_by,consented_at,expires_at,max_age_hours,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) '+
    "ON CONFLICT(tenant_id,source_id) DO UPDATE SET kind=EXCLUDED.kind,uri_snapshot=EXCLUDED.uri_snapshot,rights=EXCLUDED.rights,consent_evidence=EXCLUDED.consent_evidence,consented_by=EXCLUDED.consented_by,consented_at=EXCLUDED.consented_at,expires_at=EXCLUDED.expires_at,max_age_hours=EXCLUDED.max_age_hours,revision=EXCLUDED.revision,review_state='pending',reviewed_by=NULL,reviewed_at=NULL,review_note=NULL,revoked_at=NULL,last_fetch_at=NULL",
    [input.tenantId,input.channelId,input.sourceId,source.kind,source.uri,input.rights,input.evidence,input.actorId,new Date(input.time),input.expiresAt,input.maxAgeHours,revision]);
   await c.query("UPDATE saas_sources SET permission='consented',enabled=false WHERE tenant_id=$1 AND channel_id=$2 AND id=$3",[input.tenantId,input.channelId,input.sourceId]);
   await audit(c,input,input.actorId,'source.consent');
   return meta(await one(c,'SELECT '+columns+join+' WHERE p.tenant_id=$1 AND p.channel_id=$2 AND p.source_id=$3',[input.tenantId,input.channelId,input.sourceId]));
  })},
  async revoke(input){return tx(input,async c=>{
   if(!await member(c,input)||!await sourceRow(c,input))return false;
   await c.query('UPDATE saas_source_permissions SET revoked_at=$4,revision=revision+1 WHERE tenant_id=$1 AND channel_id=$2 AND source_id=$3 AND revoked_at IS NULL',[input.tenantId,input.channelId,input.sourceId,new Date(input.time)]);
   await c.query("UPDATE saas_sources SET permission='revoked',enabled=false WHERE tenant_id=$1 AND channel_id=$2 AND id=$3",[input.tenantId,input.channelId,input.sourceId]);
   await c.query('DELETE FROM saas_source_samples WHERE tenant_id=$1 AND channel_id=$2 AND source_id=$3',[input.tenantId,input.channelId,input.sourceId]);
   await audit(c,input,input.actorId,'source.revoke');return true;
  })},
  async review(input){return tx(input,async c=>{
   if(!['approve','reject'].includes(input.decision)||!bounded(input.permissionNote)||!await owner(c,input.principalId))return null;
   const source=await one(c,'SELECT channel_id AS "channelId" FROM saas_sources WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[input.tenantId,input.sourceId]);
   if(!source)return null;
   const scoped={...input,channelId:source.channelId};
   const row=await one(c,'SELECT '+columns+join+permissionJoin+' WHERE p.tenant_id=$1 AND p.channel_id=$2 AND p.source_id=$3'+current+" AND p.review_state='pending' AND s.permission='consented' AND NOT s.enabled FOR UPDATE OF p,s FOR SHARE OF t,ch,m,u",scopeArgs(scoped));
   if(!row)return null;
   if(networkKinds.has(row.kind))normalizeSourceUrl(row.uri);
   const state=input.decision==='approve'?'approved':'rejected',enabled=state==='approved';
   await c.query('UPDATE saas_source_permissions SET review_state=$4,reviewed_by=$5,reviewed_at=$6,review_note=$7 WHERE tenant_id=$1 AND channel_id=$2 AND source_id=$3',[input.tenantId,source.channelId,input.sourceId,state,input.principalId,new Date(input.time),input.permissionNote]);
   await c.query('UPDATE saas_sources SET permission=$4,enabled=$5 WHERE tenant_id=$1 AND channel_id=$2 AND id=$3',[input.tenantId,source.channelId,input.sourceId,state,enabled]);
   await audit(c,input,input.principalId,'source.review.'+state);
   return meta(await one(c,'SELECT '+columns+join+' WHERE p.tenant_id=$1 AND p.channel_id=$2 AND p.source_id=$3',[input.tenantId,source.channelId,input.sourceId]));
  })},
  async listReviews(input){return tx(input,async c=>{
   if(!await owner(c,input.principalId))return null;
   const rows=(await c.query('SELECT s.tenant_id AS "tenantId",s.channel_id AS "channelId",s.id AS "sourceId",s.kind,s.uri,s.permission,s.enabled,'+
     "COALESCE(p.review_state,'unconsented') AS \"reviewState\",p.rights,p.consent_evidence AS evidence,p.consented_at AS \"consentedAt\",p.expires_at AS \"expiresAt\",p.reviewed_at AS \"reviewedAt\",p.review_note AS \"permissionNote\",p.revoked_at AS \"revokedAt\",p.max_age_hours AS \"maxAgeHours\" FROM saas_sources s LEFT JOIN saas_source_permissions p ON p.tenant_id=s.tenant_id AND p.channel_id=s.channel_id AND p.source_id=s.id WHERE s.tenant_id=$1 ORDER BY s.created_at DESC LIMIT 100",[input.tenantId])).rows;
   return rows.map(x=>({...x,uri:safeReviewUri(x.kind,x.uri)}));
  })},
  async claimApproved(input){return tx(input,async c=>{
   const row=await approvalRow(c,input);
   if(!row||!await refreshAuthorized(c,input,row))return null;
   if(directKinds.has(row.kind))return row;
   if(networkKinds.has(row.kind)){
    if(row.lastFetchAt&&Date.parse(row.lastFetchAt)>input.time-minFetchIntervalMs)return {...row,cooldown:true};
    if(input.runtimeRevision!==undefined&&!await admitSourceFetch(c,input.runtimeRevision))return null;
    await c.query('UPDATE saas_source_permissions SET last_fetch_at=$4 WHERE tenant_id=$1 AND channel_id=$2 AND source_id=$3',[input.tenantId,input.channelId,input.sourceId,new Date(input.time)]);
    return row;
   }
   return null;
  })},
  async getApprovedSupplied(input){return tx(input,async c=>{if(!await member(c,input))return null;const row=await approvalRow(c,input);return row&&await refreshAuthorized(c,input,row)?row:null})},
  async commitSamples(input){return tx(input,async c=>{
   if(input.actorId!==null&&input.actorId!==undefined&&!await member(c,input))return null;
   const row=await approvalRow(c,input);
   if(!row||row.revision!==input.revision||!await refreshAuthorized(c,input,row)||!Array.isArray(input.samples)||input.samples.length>20||
      (input.actorId!=null?!directKinds.has(row.kind):!networkKinds.has(row.kind))||input.samples.some(s=>!safeSample(s,row)))return null;
   if(input.requireFresh===true&&input.samples.some(s=>s.freshness!=='fresh'||!s.attribution||!Number.isFinite(Date.parse(s.publishedAt))||Date.parse(s.publishedAt)<input.time-row.maxAgeHours*3600000||Date.parse(s.publishedAt)>input.time))return null;
   let inserted=0,duplicates=0,skipped=0;
   // Bounded per-source retention; consent withdrawal removes all content.
   await c.query('DELETE FROM saas_source_samples WHERE tenant_id=$1 AND channel_id=$2 AND source_id=$3 AND observed_at<$4',[input.tenantId,input.channelId,input.sourceId,new Date(input.time-30*86400000)]);
   const count=async()=>Number((await one(c,'SELECT count(*)::int AS n FROM saas_source_samples WHERE tenant_id=$1 AND channel_id=$2 AND source_id=$3',[input.tenantId,input.channelId,input.sourceId]))?.n??0);
   let used=await count();
   for(const item of input.samples){
    const duplicate=()=>one(c,'SELECT fingerprint FROM saas_source_samples WHERE tenant_id=$1 AND channel_id=$2 AND fingerprint=$3',[input.tenantId,input.channelId,item.fingerprint]);
    if(await duplicate()){duplicates++;continue}
    if(used>=maxRowsPerSource){skipped++;continue}
    const result=await c.query('INSERT INTO saas_source_samples(tenant_id,channel_id,source_id,permission_revision,fingerprint,title,summary,reference_url,supplied_reference,attribution,rights,published_at,observed_at,freshness) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT(tenant_id,channel_id,fingerprint) DO NOTHING RETURNING fingerprint',
    [input.tenantId,input.channelId,input.sourceId,input.revision,item.fingerprint,item.title,item.summary,item.referenceUrl,item.suppliedReference??null,item.attribution,item.rights,item.publishedAt,item.observedAt,item.freshness]);
    if(result.rowCount===1){inserted++;used++}else duplicates++;
   }
   if(input.runtimeRevision!==undefined&&input.samples.length>0&&input.samples.every(s=>s.freshness==='fresh'))await c.query('UPDATE saas_source_runtime SET last_success_at=GREATEST(COALESCE(last_success_at,$2),$2) WHERE singleton AND revision=$1',[input.runtimeRevision,new Date(input.time)]);
   return {inserted,duplicates,skipped};
  })},
  async listFresh(input){return tx(input,async c=>{
   const row=await approvalRow(c,input,false);if(!row)return [];
   const earliest=new Date(input.time-row.maxAgeHours*3600000);
   const r=await c.query("SELECT source_id AS \"sourceId\",title,summary,reference_url AS \"referenceUrl\",supplied_reference AS \"suppliedReference\",attribution,rights,published_at AS \"publishedAt\",freshness FROM saas_source_samples WHERE tenant_id=$1 AND channel_id=$2 AND source_id=$3 AND permission_revision=$4 AND freshness='fresh' AND published_at >= $5 AND published_at <= $6 ORDER BY published_at DESC LIMIT 20",[input.tenantId,input.channelId,input.sourceId,row.revision,earliest,new Date(input.time+300000)]);
   return r.rows.map(s=>({...s,publishedAt:date(s.publishedAt)}));
  })}
 };
}
