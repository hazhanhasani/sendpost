import {createSourceRepository} from './postgres.js';
import {createSourceService} from './service.js';
import {createPinnedTransport} from './transport.js';
import {sourceRuntimeRevision,readSourceRuntime} from './runtime.js';

const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const safeChannel=x=>typeof x==='string'&&/^-[1-9]\d{4,15}$/.test(x);
const safeActor=x=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x);
const exact=(x,required,allowed=required)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&required.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>allowed.includes(k));
const actor=u=>u&&safeId(u.tenantId)&&safeActor(u.id)&&['customer','channel_manager'].includes(u.role)?{tenantId:u.tenantId,actorId:u.id}:null;
const fail=code=>({ok:false,code});
const noNetwork={get:async()=>{throw Error('network_refresh_disabled')}};
const current=`p.review_state='approved' AND p.revoked_at IS NULL AND p.expires_at>$2
 AND s.permission='approved' AND s.enabled AND s.kind=p.kind AND s.uri=p.uri_snapshot
 AND NOT t.disabled AND ch.verified AND NOT u.disabled AND m.role IN ('customer','channel_manager')`;
const joins=` FROM saas_source_permissions p JOIN saas_sources s ON s.tenant_id=p.tenant_id AND s.channel_id=p.channel_id AND s.id=p.source_id
 JOIN saas_tenants t ON t.id=p.tenant_id JOIN saas_channels ch ON ch.tenant_id=p.tenant_id AND ch.id=p.channel_id
 JOIN saas_members m ON m.tenant_id=p.tenant_id AND m.user_id=p.consented_by JOIN saas_users u ON u.id=m.user_id`;
const activeSubscription=`EXISTS(SELECT 1 FROM billing_subscriptions b WHERE b.tenant_id=p.tenant_id AND b.starts_at<=$2 AND b.ends_at>$2 AND b.revoked_at IS NULL)`;
const fresh=`a.permission_revision=p.revision AND a.rights=p.rights AND a.freshness='fresh' AND a.published_at BETWEEN $2::timestamptz-p.max_age_hours*interval '1 hour' AND $2::timestamptz+interval '5 minutes'`;

export function createSourceRefreshRepository(pool){
 if(typeof pool?.connect!=='function')throw Error('invalid_source_repository');
 const tx=async(tenant,fn)=>{if(!safeId(tenant))throw Error('invalid_source_context');const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('app.tenant_id',$1,true)",[tenant]);const v=await fn(c);await c.query('COMMIT');return v}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}};
 return {
  async tenantPage(after,limit){const c=await pool.connect();try{return (await c.query('SELECT id FROM saas_tenants WHERE ($1::text IS NULL OR id COLLATE "C">$1 COLLATE "C") ORDER BY id COLLATE "C" LIMIT $2',[after,limit])).rows.map(x=>x.id)}finally{c.release()}},
  async due(tenant,time,limit,certifiedOnly=false){return tx(tenant,async c=>{
   const runtimeRevision=certifiedOnly?await sourceRuntimeRevision(c,time):null;if(certifiedOnly&&!runtimeRevision)return [];
   const rightsFilter=certifiedOnly?" AND p.kind IN ('rss','website') AND p.rights IN ('license_verified','owner_provided','permission_granted') AND position('?' in p.uri_snapshot)=0":'';
   return (await c.query(`SELECT p.source_id AS "sourceId",p.channel_id AS "channelId",p.revision`+joins+` WHERE p.tenant_id=$1 AND `+current+` AND `+activeSubscription+`
   AND p.kind IN ('rss','website','api') AND (p.last_fetch_at IS NULL OR p.last_fetch_at<=$2::timestamptz-interval '5 minutes')
   AND EXISTS(SELECT 1 FROM saas_feature_flags WHERE name='source_refresh' AND enabled)
   `+rightsFilter+` ORDER BY p.last_fetch_at ASC NULLS FIRST,CASE p.rights WHEN 'license_verified' THEN 0 WHEN 'owner_provided' THEN 1 WHEN 'permission_granted' THEN 2 ELSE 3 END,p.source_id COLLATE "C" LIMIT $3`,[tenant,new Date(time),limit])).rows.map(row=>({...row,...(certifiedOnly?{runtimeRevision}:{})}));})},
  // Remove expired/revoked/revised/no-longer-authorized data and old/unknown samples.
  // Never rely on this housekeeping to enforce eligibility: the draft bridge independently checks freshness.
  async prune(tenant,time,limit){return tx(tenant,async c=>(await c.query(`WITH expired AS (
   SELECT a.channel_id,a.fingerprint FROM saas_source_samples a WHERE a.tenant_id=$1 AND
   (a.observed_at<$2::timestamptz-interval '30 days' OR NOT EXISTS(SELECT 1`+joins+` WHERE p.tenant_id=a.tenant_id AND p.channel_id=a.channel_id AND p.source_id=a.source_id AND `+current+` AND `+fresh+`))
   ORDER BY a.observed_at,a.channel_id,a.fingerprint LIMIT $3)
   DELETE FROM saas_source_samples a USING expired e WHERE a.tenant_id=$1 AND a.channel_id=e.channel_id AND a.fingerprint=e.fingerprint RETURNING a.fingerprint`,[tenant,new Date(time),limit])).rowCount)},
  async quality(who,channel,time,certifiedOnly=false){return tx(who.tenantId,async c=>{
   const access=await c.query("SELECT ch.id FROM saas_channels ch JOIN saas_tenants t ON t.id=ch.tenant_id JOIN saas_members m ON m.tenant_id=t.id JOIN saas_users u ON u.id=m.user_id WHERE t.id=$1 AND ch.id=$2 AND u.id=$3 AND NOT t.disabled AND NOT u.disabled AND ch.verified AND m.role IN ('customer','channel_manager')",[who.tenantId,channel,who.actorId]);if(!access.rows.length)return null;
   // Aggregate observable freshness/yield only. This is not a credibility score.
   const sources=(await c.query(`SELECT p.source_id AS "sourceId",p.kind,p.rights,p.revision,count(a.fingerprint)::int AS "freshCount",
    max(a.published_at) AS "latestPublishedAt",p.last_fetch_at AS "lastAttemptAt"`+joins+`
    LEFT JOIN saas_source_samples a ON a.tenant_id=p.tenant_id AND a.channel_id=p.channel_id AND a.source_id=p.source_id AND `+fresh+`
    WHERE p.tenant_id=$1 AND p.channel_id=$3 AND `+current+`
    GROUP BY p.source_id,p.kind,p.rights,p.revision,p.last_fetch_at ORDER BY count(a.fingerprint) DESC,max(a.published_at) DESC NULLS LAST,p.source_id COLLATE "C" LIMIT 100`,[who.tenantId,new Date(time),channel])).rows;
   return {sources,networkEnabled:certifiedOnly&&(await readSourceRuntime(c))?.enabled===true};
  })}
 };
}
/** Application-owned authenticated customer facade and bounded single-flight worker.
 * Pinned HTTPS is the only network implementation. Both process and DB opt-in are required.
 * `pinned` is trusted server configuration/test injection, never a request parameter. */
export function createSourceRefreshSubsystem(pool,{networkEnabled=false,certifiedOnly=false,pinned,clock=()=>Date.now(),tenantBatch=10,maxFetchesPerTick=2,perTenant=1,pruneBatch=100,onError=()=>{}}={}){
 if(typeof networkEnabled!=='boolean'||typeof certifiedOnly!=='boolean'||typeof clock!=='function'||!integer(tenantBatch,1,100)||!integer(maxFetchesPerTick,1,20)||!integer(perTenant,1,5)||!integer(pruneBatch,1,500))throw Error('invalid_source_refresh');
 const repo=createSourceRefreshRepository(pool);
 const service=createSourceService(createSourceRepository(pool),{clock,transport:networkEnabled?createPinnedTransport(pinned):noNetwork});
 let cursor=null,running=false;
 const report=code=>{try{onError(code)}catch{}};
 return {
 customer:{
  async ingestSupplied(user,input){
   const who=actor(user);if(!who||!exact(input,['channelId','sourceId','revision','consent','text','publishedAt','attribution'])||!safeChannel(input.channelId)||!safeId(input.sourceId)||!integer(input.revision,1,2147483647)||input.consent!==true||
   typeof input.text!=='string'||!input.text.trim()||Buffer.byteLength(input.text)>65536||typeof input.attribution!=='string'||!input.attribution.trim()||input.attribution.length>200||typeof input.publishedAt!=='string'||!Number.isFinite(Date.parse(input.publishedAt)))return fail('invalid_request');
   try{const r=await service.ingestSupplied({...who,channelId:input.channelId,sourceId:input.sourceId,expectedRevision:input.revision,requireSubscription:true,text:input.text,contentType:'text/plain',publishedAt:input.publishedAt,attribution:input.attribution});return r.status==='ingested'?{ok:true,inserted:r.inserted,duplicates:r.duplicates,skipped:r.skipped??0}:fail(r.status==='not_approved'||r.status==='approval_changed'?'source_not_approved':'source_ingestion_unavailable')}catch{return fail('source_ingestion_unavailable')}
  },
  async quality(user,input){const who=actor(user);if(!who||!exact(input,['channelId'])||!safeChannel(input.channelId))return fail('invalid_request');try{const result=await repo.quality(who,input.channelId,clock(),certifiedOnly);return result?{ok:true,...result}:fail('source_not_approved')}catch{return fail('source_quality_unavailable')}}
 },
 worker:{async tick(){
  if(running)return {busy:true};running=true;
  const counts={attempted:0,ingested:0,inserted:0,duplicates:0,failed:0,skipped:0,pruned:0,processedTenants:0};
  try{
   let tenants;try{tenants=await repo.tenantPage(cursor,tenantBatch)}catch{report('source_tenant_page_failed');return counts}
   if(!tenants.length){cursor=null;return counts}
   let consumed=0;
   for(const tenant of tenants){
    if(networkEnabled&&counts.attempted>=maxFetchesPerTick)break;
    cursor=tenant;consumed++;counts.processedTenants++;
    try{counts.pruned+=await repo.prune(tenant,clock(),pruneBatch)}catch{report('source_prune_failed')}
    if(!networkEnabled)continue;
    let due;try{due=await repo.due(tenant,clock(),Math.min(perTenant,maxFetchesPerTick-counts.attempted),certifiedOnly)}catch{report('source_due_failed');continue}
    for(const job of due){
     counts.attempted++;
     try{const r=await service.ingestApproved({tenantId:tenant,channelId:job.channelId,sourceId:job.sourceId,expectedRevision:job.revision,scheduled:true,...(certifiedOnly?{runtimeRevision:job.runtimeRevision}:{})});
      if(r.status==='ingested'){counts.ingested++;counts.inserted+=r.inserted;counts.duplicates+=r.duplicates;counts.skipped+=r.skipped??0}
      else if(r.status==='failed'){counts.failed++;report('source_fetch_failed')}else counts.skipped++;
     }catch{counts.failed++;report('source_fetch_failed')}
    }
   }
   if(consumed===tenants.length&&tenants.length<tenantBatch)cursor=null;
   return counts;
  }finally{running=false}
 }}
 };
}
