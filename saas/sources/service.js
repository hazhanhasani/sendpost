import {normalizeSourceUrl} from './transport.js';
import {parseSource,parseSupplied,editorialSourceData} from './parser.js';

const fail=code=>{throw Error(code)};
const networkKinds=new Set(['rss','website','api']),directKinds=new Set(['telegram','file','custom']);
const rightsKinds=new Set(['permission_granted','owner_provided','license_verified','public_reference']);
const safeId=value=>typeof value==='string'&&value===value.trim()&&value.length<=128&&/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value);
const validChannel=value=>typeof value==='string'&&value===value.trim()&&/^-[1-9]\d{4,15}$/.test(value);
const validActor=value=>typeof value==='string'&&value===value.trim()&&/^[1-9]\d{0,15}$/.test(value);
const validPrincipal=value=>typeof value==='string'&&value.length===36&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const bounded=(value,max=300)=>typeof value==='string'&&value===value.trim()&&value.length>0&&value.length<=max&&!/[\p{Cc}]/u.test(value)?value:null;
const scopeValid=x=>!!x&&safeId(x.tenantId)&&validChannel(x.channelId)&&safeId(x.sourceId);
const sameScope=(row,input)=>row?.tenantId===input.tenantId&&row?.channelId===input.channelId&&row?.sourceId===input.sourceId;
const active=(row,input,time)=>sameScope(row,input)&&row.enabled===true&&row.permission==='approved'&&row.reviewState==='approved'&&rightsKinds.has(row.rights)&&Number.isSafeInteger(row.revision)&&row.revision>0&&Number.isSafeInteger(row.maxAgeHours)&&row.maxAgeHours>=1&&row.maxAgeHours<=720&&Number.isFinite(Date.parse(row.expiresAt))&&Date.parse(row.expiresAt)>time&&
 (networkKinds.has(row.kind)||directKinds.has(row.kind));
const grantMetadata=row=>row?{tenantId:row.tenantId,channelId:row.channelId,sourceId:row.sourceId,kind:row.kind,uri:row.uri,rights:row.rights,revision:row.revision,expiresAt:row.expiresAt,maxAgeHours:row.maxAgeHours,permission:row.permission,reviewState:row.reviewState,enabled:row.enabled===true}:null;
const knownErrors=new Set(['invalid_source_url','source_document_denied','source_content_type_denied','source_body_too_large','source_address_denied','source_peer_denied','source_redirect_denied','source_http_failed','source_network_failed','source_timeout','source_encoding_denied','invalid_source_context','source_store_failed']);
const safeFailure=error=>knownErrors.has(error?.message)?error.message:'source_ingestion_failed';
const dbCall=async fn=>{try{return await fn()}catch(error){fail(knownErrors.has(error?.message)?error.message:'source_store_failed')}};
/** No real background scheduler or LLM execution. Calls are trusted internal
 * capabilities; HTTP/Telegram routes must derive actor and tenant identities
 * from authenticated sessions. The repository independently revalidates them.
 */
export function createSourceService(repo,{transport,clock=()=>Date.now()}={}){
 if(!repo||['approve','revoke','review','listReviews','claimApproved','getApprovedSupplied','commitSamples','listFresh'].some(k=>typeof repo[k]!=='function')||typeof transport?.get!=='function'||typeof clock!=='function')fail('invalid_source_service');
 function now(){const value=clock();if(!Number.isSafeInteger(value)||value<=0)fail('invalid_source_context');return value}
 async function persist(input,row,samples,time,actorId=null){
  // Recheck identity/permission/revision/expiry in the repository after I/O.
  // Never write arbitrary metadata from a provider as instructions or approval.
  const verified=samples.map(item=>({...item,summary:row.rights==='public_reference'?Array.from(item.summary).slice(0,240).join(''):item.summary,sourceId:input.sourceId,rights:row.rights,requiresAttribution:true}));
  const saved=await dbCall(()=>repo.commitSamples({...input,actorId,revision:row.revision,time,samples:verified}));
  return saved?{status:'ingested',inserted:saved.inserted,duplicates:saved.duplicates,...(saved.skipped>0?{skipped:saved.skipped}:{})}:{status:'approval_changed'};
 }
 return {
  // Customer/channel manager explicitly attests to rights. Admin review is
  // separate, and alone cannot create a grant or enable fetching.
  async approve(input){
   if(!scopeValid(input)||!validActor(input.actorId))fail('invalid_source_context');
   if(input.consent!==true||!rightsKinds.has(input.rights)||!bounded(input.evidence,400))fail('source_consent_required');
   const time=now(),expires=Date.parse(input.expiresAt);
   if(!Number.isFinite(expires)||expires<=time||expires>time+90*86400000||!Number.isSafeInteger(input.maxAgeHours)||input.maxAgeHours<1||input.maxAgeHours>720)fail('invalid_source_context');
   const row=await dbCall(()=>repo.approve({...input,time,expiresAt:new Date(expires).toISOString()}));
   return sameScope(row,input)&&row.reviewState==='pending'&&row.enabled!==true?grantMetadata(row):null;
  },
  async revoke(input){
   if(!scopeValid(input)||!validActor(input.actorId))fail('invalid_source_context');
   return await dbCall(()=>repo.revoke({...input,time:now()}))===true;
  },
  async reviewDecision(input){
   if(!input||!safeId(input.tenantId)||!safeId(input.sourceId)||!validPrincipal(input.principalId)||
      !['approve','reject'].includes(input.decision)||!bounded(input.permissionNote,400))fail('invalid_source_context');
   const row=await dbCall(()=>repo.review({...input,time:now()}));
   return row&&row.tenantId===input.tenantId&&row.sourceId===input.sourceId?grantMetadata(row):null;
  },
  async listReviewRows(input){
   if(!input||!safeId(input.tenantId)||!validPrincipal(input.principalId))fail('invalid_source_context');
   const rows=await dbCall(()=>repo.listReviews({...input,time:now()}));
   // The repository returns only bounded metadata, never sample bodies or credentials.
   return Array.isArray(rows)?rows.slice(0,100):null;
  },
  async ingestApproved(input){
   if(!scopeValid(input))fail('invalid_source_context');
   const time=now();let row;try{row=await dbCall(()=>repo.claimApproved({...input,time}))}catch(error){return {status:'failed',code:'source_store_failed'}}
   if(!active(row,input,time))return {status:'not_approved'};
   if(directKinds.has(row.kind))return {status:'direct_input_only'};
   if(row.cooldown===true)return {status:'cooldown'};
   try{
    const url=normalizeSourceUrl(row.uri);
    const response=await transport.get(url);
    if(response.url!==url)fail('invalid_source_url');
    let samples=parseSource({kind:row.kind,text:response.text,contentType:response.contentType,url,time,maxAgeHours:row.maxAgeHours});
    // Certified network collection stores only short, timestamped excerpts.
    if(input.runtimeRevision!==undefined)samples=samples.filter(item=>item.freshness==='fresh').map(item=>({...item,summary:Array.from(item.summary).slice(0,240).join(''),referenceUrl:item.referenceUrl?.includes('?')?url:item.referenceUrl}));
    return await persist(input,row,samples,now());
   }catch(error){return {status:'failed',code:safeFailure(error)}}
  },
  async ingestSupplied(input){
   if(!scopeValid(input)||!validActor(input.actorId))fail('invalid_source_context');
   if(String(input.contentType??'').split(';',1)[0].trim().toLowerCase()!=='text/plain')fail('source_content_type_denied');
   const time=now(),row=await dbCall(()=>repo.getApprovedSupplied({tenantId:input.tenantId,channelId:input.channelId,sourceId:input.sourceId,actorId:input.actorId,time,expectedRevision:input.expectedRevision,expectedGrant:input.expectedGrant,requireSubscription:input.requireSubscription}));
   if(!active(row,input,time)||!directKinds.has(row.kind)||row.rights==='public_reference')return {status:'not_approved'};
   const item=parseSupplied({text:input.text,contentType:input.contentType,publishedAt:input.publishedAt,attribution:input.attribution,reference:row.uri,time,maxAgeHours:row.maxAgeHours});
   if(input.requireFresh===true&&(item.freshness!=='fresh'||!item.attribution||Date.parse(item.publishedAt)>time))return {status:'not_approved'};
   const {tenantId,channelId,sourceId,actorId}=input;
   return persist({tenantId,channelId,sourceId,expectedRevision:input.expectedRevision,expectedGrant:input.expectedGrant,requireSubscription:input.requireSubscription,requireFresh:input.requireFresh},row,[item],now(),actorId);
  },
  async listFresh(input){
   if(!scopeValid(input))fail('invalid_source_context');
   const time=now(),rows=await dbCall(()=>repo.listFresh({...input,time}));
   // Defense in depth: only current, timestamped, fresh records can reach editorial data.
   return editorialSourceData((Array.isArray(rows)?rows:[]).filter(row=>row.freshness==='fresh'&&Number.isFinite(Date.parse(row.publishedAt))&&Date.parse(row.publishedAt)<=time+300000&&row.sourceId===input.sourceId));
  }
 };
}
