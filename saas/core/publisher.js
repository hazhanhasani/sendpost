import {classifyDelivery} from '../queue/postgres.js';
// No network precedes a durable claim. Live permission check precedes a
// second, single-use authorization immediately before any outbound send.
export function createPublisher({enabled=false,repo,telegram}){
 return {async run(tenantId,jobId){
  if(!enabled)return false;
  const job=await repo.claim(tenantId,jobId);
  if(!job)return false;
  const leaseToken=job.leaseToken;
  if(!leaseToken)return false; // no unfenced settlement
  const settle=(result)=>repo.finish(tenantId,jobId,{...result,leaseToken});
  if(job.tenantId!==tenantId||job.id!==jobId||job.kind!=='text'||typeof job.body!=='string'||!job.body.trim()){
    await settle({state:'failed',errorCode:'invalid_job'});return false
  }
  let permitted=false;try{permitted=await telegram.verify(job.channelId,job.actorId,job.publicationRevision,job.body,...(job.mode?[job.mode]:[]))}catch{}
  if(!permitted){await settle({state:'failed',errorCode:'channel_permission'});return false}
  // A false authorization could mean another process consumed the fence.
  // Leave the reservation for conservative expiry rather than release it.
  if(await repo.authorizeSend(tenantId,jobId,leaseToken)!==true)return false;
  let result;try{result=await telegram.send(job.channelId,job.body,permitted)}catch{result={state:'uncertain',errorCode:'delivery_unconfirmed'}}
  const classified=classifyDelivery(result);
  const receipt={...classified,...(['rate_limit','failed'].includes(classified.state)?{rejected:true}:{})};
  const settled=await settle(receipt);return settled===true&&classified.state==='sent';
 }}
}
