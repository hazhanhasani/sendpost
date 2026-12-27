import {createDraftService} from './drafts.js';
import {createCommercialCredentialRuntime} from './commercial-credentials.js';
import {createFreeModelTransport} from './transport.js';

const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const safeChannel=x=>typeof x==='string'&&/^-[1-9][0-9]{0,19}$/.test(x);
const safeActor=x=>typeof x==='string'&&/^[1-9][0-9]{0,19}$/.test(x);
const fail=code=>({ok:false,code});
const keys=(value,required,allowed=required)=>!!value&&typeof value==='object'&&!Array.isArray(value)&&required.every(k=>Object.hasOwn(value,k))&&Object.keys(value).every(k=>allowed.includes(k));
const scope=u=>u&&safeId(u.tenantId)&&safeActor(u.id)&&['customer','channel_manager'].includes(u.role)?{tenantId:u.tenantId,actorId:u.id}:null;
const validJob=x=>x&&safeId(x.id)&&typeof x.createdAt==='string'&&Number.isFinite(Date.parse(x.createdAt));
/** Tenant-fair bounded scheduler, with a single-flight guard per worker instance.
 * DB request claims are the distributed duplicate guard. No external operation in disabled mode.
 */
export function createDraftRunner({service,tenantPage,enabled=false,tenantBatch=10,jobBatch=1,maxJobsPerTick=2,reconcileBatch=10,onError=()=>{}}={}){
 if(typeof tenantPage!=='function'||!['duePage','run','markStale','reconcileReservations'].every(k=>typeof service?.[k]==='function')||
 !integer(tenantBatch,1,100)||!integer(jobBatch,1,20)||!integer(maxJobsPerTick,1,20)||!integer(reconcileBatch,1,100)||typeof enabled!=='boolean')throw Error('invalid_draft_runner');
 let tenantCursor=null,running=false;const jobCursors=new Map();
 const report=code=>{try{onError(code)}catch{}};
 return {async tick(){
  if(running)return {busy:true};running=true;
  const count={attempted:0,completed:0,failed:0,uncertain:0,duplicates:0,reaped:0,reconciled:0,processedTenants:0};
  try{
   let page;
   try{page=await tenantPage(tenantCursor,tenantBatch)}catch{report('draft_tenant_page_failed');return count}
   if(!Array.isArray(page)||page.length>tenantBatch||page.some((t,i)=>!safeId(t)||i>0&&t<=page[i-1]||i===0&&tenantCursor!==null&&t<=tenantCursor)){
    report('draft_tenant_page_invalid');return count;
   }
   if(!page.length){tenantCursor=null;return count}
   let consumed=0;
   for(const tenant of page){
    if(enabled&&count.attempted>=maxJobsPerTick)break;
    tenantCursor=tenant;consumed++;count.processedTenants++;
    try{const n=await service.markStale(tenant,reconcileBatch);if(integer(n,0,reconcileBatch))count.reaped+=n}catch{report('draft_reconcile_requests_failed')}
    try{const n=await service.reconcileReservations(tenant,reconcileBatch);if(integer(n,0,reconcileBatch))count.reconciled+=n}catch{report('draft_reconcile_reservations_failed')}
    if(!enabled)continue;
    const limit=Math.min(jobBatch,maxJobsPerTick-count.attempted),after=jobCursors.get(tenant)??null;
    let jobs;
    try{jobs=await service.duePage(tenant,{after,limit})}catch{report('draft_due_page_failed');continue}
    if(!Array.isArray(jobs)||jobs.length>limit||jobs.some(x=>!validJob(x))){report('draft_due_page_invalid');continue}
    if(jobs.length>=limit){
     jobCursors.delete(tenant);jobCursors.set(tenant,jobs.at(-1));
     if(jobCursors.size>2000)jobCursors.delete(jobCursors.keys().next().value);
    }else jobCursors.delete(tenant);
    for(const job of jobs){
     count.attempted++;
     try{
      const result=await service.run(tenant,job.id);
      if(result?.duplicate)count.duplicates++;
      else if(result?.state==='completed'&&result.ok===true)count.completed++;
      else if(result?.state==='uncertain')count.uncertain++;
      else if(result?.ok===false)count.failed++;
     }catch{report('draft_attempt_failed');count.uncertain++}
    }
   }
   if(consumed===page.length&&page.length<tenantBatch)tenantCursor=null;
   return count;
  }finally{running=false}
 }};
}
/** Server-only staged subsystem. Never inject global fetch by default. Application owns
 * actual activation certification, customer session ACL and separate worker scheduling.
 */
export function createCommercialDraftSubsystem(pool,{masterKey,enabled=false,fetcher,now=()=>Date.now(),tenantPage,tenantBatch=10,jobBatch=1,maxJobsPerTick=2,reconcileBatch=10,onError=()=>{}}={}){
 if(typeof pool?.connect!=='function'||typeof enabled!=='boolean'||enabled&&(!Buffer.isBuffer(masterKey)||masterKey.length!==32||typeof fetcher!=='function'))throw Error('draft_processing_not_certified');
 const service=createDraftService(pool,{enabled,requireCanonical:true,now,masterKey,
  ...(enabled?{transportFactory:async({tenantId})=>{
   const access=createCommercialCredentialRuntime(pool,{tenantId,masterKey,enabled:true,now});
   return createFreeModelTransport({resolveKey:arg=>access.resolveKey(arg),fetcher});
  }}:{})});
 const page=tenantPage??(async(after,limit)=>{
  const c=await pool.connect();try{return (await c.query("SELECT id FROM saas_tenants WHERE ($1::text IS NULL OR id COLLATE \"C\">$1 COLLATE \"C\") ORDER BY id COLLATE \"C\" LIMIT $2",[after,limit])).rows.map(x=>x.id)}finally{c.release()}
 });
 return {
  customer:{
   async prepare(user,input){
    const who=scope(user);if(!who||!keys(input,['channelId','requestId'],['channelId','requestId','sourceVersionIds'])||!safeChannel(input.channelId)||!safeId(input.requestId))return fail('invalid_request');
    try{return await service.prepare({...input,...who})}catch{return fail('draft_operation_unavailable')}
   },
   async status(user,input){
    const who=scope(user);if(!who||!keys(input,['requestId'])||!safeId(input.requestId))return fail('invalid_request');
    try{return await service.status({...who,requestId:input.requestId})}catch{return fail('draft_operation_unavailable')}
   }
  },
  worker:createDraftRunner({service,tenantPage:page,enabled,tenantBatch,jobBatch,maxJobsPerTick,reconcileBatch,onError})
 };
}
