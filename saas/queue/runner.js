// Tenant enumeration is done by a trusted worker, never client input.
// Keyset cursors avoid letting the same blocked early jobs starve later ones.
export function createQueueRunner({tenantPage,repo,publisher,enabled=false,canRun=async()=>true,tenantBatch=10,jobBatch=10,onError=()=>{}}){
 if(typeof tenantPage!=='function'||typeof canRun!=='function'||!Number.isInteger(tenantBatch)||tenantBatch<1||tenantBatch>100||!Number.isInteger(jobBatch)||jobBatch<1||jobBatch>100)throw Error('invalid_runner');
 let tenantCursor=null,running=false;const jobCursors=new Map();
 return {async tick(){
  if(running)return {busy:true};running=true;let attempted=0,reaped=0;
  try{
   const sending=enabled&&await canRun()===true;
   const page=await tenantPage(tenantCursor,tenantBatch);
   if(!page.length){tenantCursor=null;return {attempted,reaped}}
   for(const tenant of page){
    tenantCursor=tenant;
    try{
     const n=await repo.reapExpired(tenant);if(Number.isSafeInteger(n))reaped+=n;
     if(!sending)continue;
     if(repo.automaticCandidates)for(const candidate of await repo.automaticCandidates(tenant))await repo.enqueue(candidate);
     const after=jobCursors.get(tenant)??null;
     const jobs=await repo.duePage(tenant,{after,limit:jobBatch});
     if(jobs.length>=jobBatch){
      jobCursors.delete(tenant);jobCursors.set(tenant,jobs.at(-1));
      if(jobCursors.size>2000)jobCursors.delete(jobCursors.keys().next().value);
     }else jobCursors.delete(tenant);
     for(const job of jobs){try{await publisher.run(tenant,job.id);attempted++}catch{onError('publication_attempt_failed')}}
    }catch{onError('tenant_queue_failed')}
   }
   if(page.length<tenantBatch)tenantCursor=null;
   return {attempted,reaped}
  }finally{running=false}
 }}
}
