// The repository must atomically reserve quota, lock the job and recheck
// entitlement in claim(). No network call occurs prior to that reservation.
export function createPublisher({enabled=false,repo,telegram}){
 return {async run(tenantId,jobId){
  if(!enabled)return false;
  const job=await repo.claim(tenantId,jobId);
  if(!job)return false;
  if(job.tenantId!==tenantId||job.id!==jobId||job.kind!=='text'||typeof job.body!=='string'||!job.body.trim()){
    await repo.finish(tenantId,jobId,{state:'failed',errorCode:'invalid_job'});return false
  }
  let permitted=false;try{permitted=await telegram.verify(job.channelId)}catch{}
  if(!permitted){await repo.finish(tenantId,jobId,{state:'failed',errorCode:'channel_permission'});return false}
  let result;try{result=await telegram.send(job.channelId,job.body)}catch{result={state:'uncertain',errorCode:'delivery_unconfirmed'}}
  if(!result||!['sent','uncertain','rate_limit','failed'].includes(result.state)||(result.state==='sent'&&!result.messageId))result={state:'uncertain',errorCode:'delivery_unconfirmed'};
  await repo.finish(tenantId,jobId,result);return result.state==='sent';
 }}
}
