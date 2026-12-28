import {tenantTransaction} from '../core/store.js';
import {createMemberAnalyticsRepository,createMemberAnalyticsService,verifyMemberAccess} from './index.js';
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const actorId=x=>typeof x==='string'&&/^[1-9][0-9]{0,15}$/.test(x)&&Number(x)<=4503599627370495;
const channelId=x=>typeof x==='string'&&/^-100\d{1,13}$/.test(x)&&Number.isSafeInteger(Number(x));
const role=x=>['customer','channel_manager'].includes(x);
const principal=x=>safeId(x?.tenantId)&&actorId(x?.id)&&role(x?.role);
const revision=x=>Number.isSafeInteger(x)&&x>=0&&x<2147483647;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x);
const validClaim=x=>principal(x)&&channelId(x.channelId)&&revision(x.revision)&&x.revision>0&&date(x.day);
const deny=()=>({ok:false,code:'sampling_not_changed'});
const one=async(db,sql,args)=>(await db.query(sql,args)).rows[0]??null;
const day="(clock_timestamp() AT TIME ZONE 'UTC')::date";
const member=(db,u,lock=false)=>one(db,`SELECT m.role FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id
 WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.role IN ('customer','channel_manager') AND NOT u.disabled AND NOT t.disabled`+(lock?' FOR SHARE OF t,m,u':''),[u.tenantId,u.id]);
// Lock the purchased subscription, not today's mutable plan; don't take channel
// share locks that the observation writer would have to upgrade.
async function entitledChannels(db,tenantId,lock=false){
 const sub=await one(db,`SELECT limits FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL
 AND starts_at<=clock_timestamp() AND ends_at>clock_timestamp() ORDER BY starts_at DESC,id DESC LIMIT 1`+(lock?' FOR SHARE':''),[tenantId]);
 const n=sub?.limits?.channels;if(!Number.isSafeInteger(n)||n<1||n>10000||!Array.isArray(sub.limits.postTypes))return [];
 const rows=(await db.query('SELECT id,verified FROM saas_channels WHERE tenant_id=$1 ORDER BY created_at,id LIMIT $2',[tenantId,n])).rows;
 return rows.filter(r=>r.verified).map(r=>r.id);
}
const entitled=async(db,u,id,lock=false)=>(await entitledChannels(db,u.tenantId,lock)).includes(id);
const columns='enabled,revision,last_attempt_day::text AS "lastAttemptDay",last_result AS "lastResult"';
export function createDailyMemberSampling(pool){
 async function setting(db,u,id){
  const c=await one(db,'SELECT title,verified FROM saas_channels WHERE tenant_id=$1 AND id=$2',[u.tenantId,id]);if(!c)return null;
  const r=await one(db,'SELECT '+columns+' FROM saas_channel_member_sampling WHERE tenant_id=$1 AND channel_id=$2',[u.tenantId,id]);
  return {channelId:id,title:c.title,verified:c.verified,eligible:c.verified&&await entitled(db,u,id),enabled:r?.enabled??false,revision:r?.revision??0,lastAttemptDay:r?.lastAttemptDay??null,lastResult:r?.lastResult??null};
 }
 return {
  async list(u){
   if(!principal(u))return null;
   return tenantTransaction(pool,u.tenantId,async db=>{
    if(!await member(db,u))return null;
    const rows=(await db.query(`SELECT c.id AS "channelId",c.title,c.verified,COALESCE(s.enabled,false) AS enabled
      FROM saas_channels c LEFT JOIN saas_channel_member_sampling s ON s.tenant_id=c.tenant_id AND s.channel_id=c.id
      WHERE c.tenant_id=$1 AND (c.verified OR s.enabled) ORDER BY c.created_at,c.id LIMIT 100`,[u.tenantId])).rows;
    return rows.filter(r=>channelId(r.channelId)).map(r=>({channelId:r.channelId,title:Array.from(String(r.title).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ')).slice(0,120).join(''),verified:r.verified,enabled:r.enabled}));
   });
  },
  async settings(u,id){
   if(!principal(u)||!channelId(id))return null;
   return tenantTransaction(pool,u.tenantId,async db=>await member(db,u)?setting(db,u,id):null);
  },
  async set(u,input){
   if(!principal(u)||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==3||
     !channelId(input.channelId)||typeof input.enabled!=='boolean'||!revision(input.revision))return deny();
   const id=input.channelId,a=[u.tenantId,id];
   return tenantTransaction(pool,u.tenantId,async db=>{
    if(!await member(db,u,true)||!await one(db,'SELECT 1 FROM saas_channels WHERE tenant_id=$1 AND id=$2',a))return deny();
    if(input.enabled&&!await entitled(db,u,id,true))return deny();
    const row=await one(db,'SELECT enabled,revision FROM saas_channel_member_sampling WHERE tenant_id=$1 AND channel_id=$2 FOR UPDATE',a);
    if((row?.revision??0)!==input.revision)return deny();
    if((row?.enabled??false)===input.enabled)return {ok:true,unchanged:true};
    const result=row?await db.query(`UPDATE saas_channel_member_sampling SET enabled=$3,actor_id=CASE WHEN $3 THEN $4 ELSE actor_id END,
      revision=revision+1,updated_at=now() WHERE tenant_id=$1 AND channel_id=$2 AND revision=$5`,[...a,input.enabled,u.id,input.revision]):
      await db.query('INSERT INTO saas_channel_member_sampling(tenant_id,channel_id,actor_id,enabled,revision) VALUES($1,$2,$3,true,1) ON CONFLICT DO NOTHING',[...a,u.id]);
    if(result.rowCount!==1)return deny();
    await db.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[u.tenantId,u.id,input.enabled?'customer.member_sampling.enable':'customer.member_sampling.disable',id]);
    return {ok:true};
   });
  },
  async claim(tenantId){
   if(!safeId(tenantId))return null;
   return tenantTransaction(pool,tenantId,async db=>{
    const eligible=await entitledChannels(db,tenantId);if(!eligible.length)return null;
    const candidates=(await db.query(`SELECT s.channel_id AS "channelId",s.actor_id AS id,m.role,s.revision
      FROM saas_channel_member_sampling s JOIN saas_channels c ON c.tenant_id=s.tenant_id AND c.id=s.channel_id
      JOIN saas_members m ON m.tenant_id=s.tenant_id AND m.user_id=s.actor_id JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id
      WHERE s.tenant_id=$1 AND s.channel_id=ANY($2::text[]) AND s.enabled AND c.verified AND NOT u.disabled AND NOT t.disabled AND m.role IN ('customer','channel_manager')
      AND (s.last_attempt_day IS NULL OR s.last_attempt_day<${day}) ORDER BY s.last_attempt_day NULLS FIRST,s.updated_at,s.channel_id LIMIT 100`,[tenantId,eligible])).rows;
    for(const c of candidates){
     const u={tenantId,id:c.id,role:c.role};
     if(!principal(u)||!channelId(c.channelId))continue;
     // Atomic daily claim before any network call, even across processes.
     const r=await one(db,`UPDATE saas_channel_member_sampling SET last_attempt_day=${day},last_result='claimed'
       WHERE tenant_id=$1 AND channel_id=$2 AND actor_id=$3 AND revision=$4 AND enabled
       AND (last_attempt_day IS NULL OR last_attempt_day<${day})
       RETURNING last_attempt_day::text AS day`,[tenantId,c.channelId,c.id,c.revision]);
     if(r)return {...u,channelId:c.channelId,revision:c.revision,day:r.day};
    }
    return null;
   });
  },
  // Applied immediately before a network read and atomically before persisting.
  // At the write boundary, the subscription and consent are locked before the
  // observation repository acquires the channel row. Stop never locks a channel.
  async guard(db,c,lock=false,observation=null){
   if(!validClaim(c)||observation&&observation.observedAt.slice(0,10)!==c.day)return false;
   if(!await member(db,c,lock)||!await entitled(db,c,c.channelId,lock))return false;
   return !!await one(db,`SELECT 1 FROM saas_channel_member_sampling WHERE tenant_id=$1 AND channel_id=$2 AND actor_id=$3 AND revision=$4
    AND enabled AND last_attempt_day=$5::date AND last_attempt_day=${day} AND last_result='claimed'`+(lock?' FOR SHARE':''),[c.tenantId,c.channelId,c.id,c.revision,c.day]);
  },
  async complete(c,ok){
   if(!validClaim(c)||typeof ok!=='boolean')return;
   return tenantTransaction(pool,c.tenantId,db=>db.query(`UPDATE saas_channel_member_sampling SET last_result=$6
    WHERE tenant_id=$1 AND channel_id=$2 AND actor_id=$3 AND revision=$4 AND enabled AND last_attempt_day=$5::date AND last_result='claimed'`,
    [c.tenantId,c.channelId,c.id,c.revision,c.day,ok?'observed':'unavailable']));
  }
 };
}
export function createDailyMemberWorker({pool,repo=createDailyMemberSampling(pool),connection,redis,tenantPage,onError=()=>{}}){
 let cursor=null,running=false;
 return {async tick(){
  if(running)return {busy:true};running=true;
  try{
   if(!await connection?.current())return {attempted:0};
   // Bound total automatic activity across worker processes, not just channels.
   if(await redis.set('saas:member-sampling:global','1',{NX:true,EX:45})!=='OK')return {attempted:0};
   const tenants=await tenantPage(cursor,8);
   for(const tenantId of tenants){
    cursor=tenantId;
    try{
     const claim=await repo.claim(tenantId);if(!claim)continue;
     const repository=createMemberAnalyticsRepository(pool,{guard:(db,_scope,locked,observation)=>repo.guard(db,claim,locked,observation)});
     const service=createMemberAnalyticsService({repository,connection,redis});
     const result=await service.observe({id:claim.id,tenantId:claim.tenantId,role:claim.role},{channelId:claim.channelId});
     await repo.complete(claim,result.ok===true);
     if(result.code==='rate_limit')await redis.set('saas:member-sampling:global','1',{EX:Math.max(60,result.retryAfter??300)});
     return {attempted:1,observed:result.ok===true?1:0};
    }catch{onError('daily_member_sampling_failed');return {attempted:0};}
   }
   if(tenants.length<8)cursor=null;
   return {attempted:0};
  }finally{running=false;}
 }};
}

// Linked customer web and Mini App share the same durable setting and audit
// path as the Telegram menu. Reading history does not call Telegram.
export function createMemberSamplingWebService({pool,connection,redis,repo=createDailyMemberSampling(pool),observations=createMemberAnalyticsRepository(pool)}){
 const invalid=()=>({ok:false,code:'invalid_request'}),denied=()=>({ok:false,code:'permission_denied'}),unavailable=()=>({ok:false,code:'member_count_unavailable'});
 async function read(u,id){
  const r=await repo.settings(u,id);if(!r)return denied();
  const history=r.verified?await observations.history({tenantId:u.tenantId,actorId:u.id,channelId:id}):null;
  if(r.verified&&history===null)return denied();
  return {ok:true,scope:'recorded_member_sampling',channelId:id,verified:r.verified,eligible:r.eligible,enabled:r.enabled,
   revision:r.revision,lastAttemptDay:r.lastAttemptDay,lastResult:r.lastResult,history};
 }
 return {
  async list(u){
   if(!principal(u))return invalid();
   try{const items=await repo.list(u);return items===null?denied():{ok:true,scope:'recorded_member_sampling_channels',items};}catch{return unavailable();}
  },
  async status(u,input){
   if(!principal(u)||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||!channelId(input.channelId))return invalid();
   try{return await read(u,input.channelId)}catch{return unavailable();}
  },
  async set(u,input){
   if(!principal(u)||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==4||
    !channelId(input.channelId)||typeof input.enabled!=='boolean'||!revision(input.revision)||input.confirm!==true)return invalid();
   try{
    const id=input.channelId,r=await repo.settings(u,id);if(!r)return denied();
    if(r.revision!==input.revision)return {ok:false,code:'sampling_not_changed'};
    if(input.enabled){
     if(!r.eligible)return denied();
     if(await redis.set('saas:member-sampling:enable:'+u.tenantId,'1',{NX:true,EX:30})!=='OK')return {ok:false,code:'rate_limit'};
     const access=await verifyMemberAccess(connection,{tenantId:u.tenantId,actorId:u.id,channelId:id});
     if(!access.ok)return {ok:false,code:access.code};
    }
    const result=await repo.set(u,{channelId:id,enabled:input.enabled,revision:input.revision});
    if(!result.ok)return result;
    return await read(u,id);
   }catch(e){return e?.status===429?{ok:false,code:'rate_limit'}:e?.status===403||e?.status===400?denied():unavailable();}
  }
 };
}
