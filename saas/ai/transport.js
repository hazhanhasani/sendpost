// Provider URL is fixed by the server implementation, never accepted from a customer prompt.
const ENDPOINT='https://freemodel.in/v1/chat/completions';
const knownUnavailable=new Map([
 [404,new Set(['model_not_found','model_not_available'])],
 [503,new Set(['model_temporarily_unavailable','model_under_maintenance','no_upstream_capacity','engine_capacity_exceeded'])]
]);
async function boundedJSON(res,max){
 if(!res.body)throw new Error('Empty response');
 const reader=res.body.getReader(), chunks=[];
 let size=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max)throw new Error('Response too large');chunks.push(Buffer.from(value))}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
/**
 * resolveKey must resolve an encrypted approved provider key by authenticated tenant scope.
 * Only explicit provider rejection codes are treated as not accepted; unknown outcomes remain uncertain.
 * No raw provider data, auth headers, secrets, or errors are logged.
 */
export function createFreeModelTransport({resolveKey,fetcher=(...args)=>fetch(...args)}){
 return {async complete({tenantId,channelId,jobId,reservationId,inputTokenBound,phase,modelConfig,model,messages,maxOutputTokens,signal}){
  if(model?.providerId!=='freemodel')return {status:'not_accepted'};
  let key;
  try{const scope={tenantId,providerId:model.providerId};if(channelId!==undefined)Object.assign(scope,{channelId,jobId,reservationId,modelId:model.id,inputTokenBound,maxOutputTokens});if(phase!==undefined||modelConfig!==undefined)Object.assign(scope,{phase,modelConfig});key=await resolveKey(scope)}catch{return {status:'not_accepted'}}
  if(typeof key!=='string'||!key||key.length>4096||/[\r\n]/.test(key))return {status:'not_accepted'};
  try{
   const res=await fetcher(ENDPOINT,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({model:model.id,stream:false,max_tokens:maxOutputTokens,messages}),signal});
   if(!res.ok){
    let code;try{code=(await boundedJSON(res,16384))?.error?.code}catch{}
    if(knownUnavailable.get(res.status)?.has(code)){
     const seconds=Number(res.headers.get('Retry-After')||0);
     return {status:'not_accepted',retryAfterMs:Number.isFinite(seconds)&&seconds>=0?Math.min(3600000,seconds*1000):600000};
    }
    return {status:'uncertain'};
   }
   const data=await boundedJSON(res,65536);
   if(data?.model!==model.id||typeof data?.choices?.[0]?.message?.content!=='string')return {status:'uncertain'};
   return {status:'success',text:data.choices[0].message.content,usage:{inputTokens:data.usage?.prompt_tokens,outputTokens:data.usage?.completion_tokens}};
  }catch{return {status:'uncertain'}}
 }};
}
