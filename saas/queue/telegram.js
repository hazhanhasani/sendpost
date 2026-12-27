const tokenPattern=/^[1-9]\d{4,15}:[A-Za-z0-9_-]{30,100}$/;
const channelValid=x=>typeof x==='string'&&/^-[1-9]\d{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
const actorValid=x=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
async function boundedJSON(response,max=65536){
 if(!response?.body||Number(response.headers.get('content-length'))>max)throw Error('unconfirmed');
 const reader=response.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max)throw Error('unconfirmed');chunks.push(Buffer.from(value))}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export function createTelegramPublisher({token,legacyBotId,fetcher=globalThis.fetch}={}){
 if(typeof token!=='string'||!tokenPattern.test(token)||!actorValid(String(legacyBotId))||token.split(':')[0]===String(legacyBotId))throw Error('invalid_customer_bot');
 const botId=token.split(':')[0];
 async function request(method,body){
  const res=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  return {status:res.status,ok:res.ok,data:await boundedJSON(res)}
 }
 return {async verify(channelId,actorId){
  if(!channelValid(channelId)||!actorValid(actorId)||actorId===botId)return false;
  try{
   const me=await request('getMe',{});if(!me.ok||!me.data?.ok||me.data.result?.is_bot!==true||String(me.data.result.id)!==botId||me.data.result.username?.toLowerCase()==='aweneyjiyanbot')return false;
   const bot=await request('getChatMember',{chat_id:channelId,user_id:Number(botId)});
   const actor=await request('getChatMember',{chat_id:channelId,user_id:Number(actorId)});
   const allowed=r=>r.ok&&r.data?.ok===true&&(r.data.result?.status==='creator'||r.data.result?.status==='administrator'&&r.data.result?.can_post_messages===true);
   return allowed(bot)&&allowed(actor);
  }catch{return false}
 },async send(channelId,body){
  if(!channelValid(channelId)||typeof body!=='string'||!body.trim()||body.length>4096)return {state:'failed',errorCode:'invalid_job'};
  try{
   const r=await request('sendMessage',{chat_id:channelId,text:body,link_preview_options:{is_disabled:true}});
   if(r.ok&&r.data?.ok===true&&String(r.data.result?.chat?.id)===channelId&&Number.isSafeInteger(r.data.result?.message_id)&&r.data.result.message_id>0)return {state:'sent',messageId:String(r.data.result.message_id)};
   if(r.status===429&&r.data?.ok===false&&r.data.error_code===429&&Number.isSafeInteger(r.data.parameters?.retry_after)&&r.data.parameters.retry_after>=1&&r.data.parameters.retry_after<=86400)return {state:'rate_limit',rejected:true,retryAfterSeconds:r.data.parameters.retry_after};
   if([400,401,403].includes(r.status)&&r.data?.ok===false&&r.data.error_code===r.status)return {state:'failed',rejected:true};
   return {state:'uncertain'}
  }catch{return {state:'uncertain'}}
 }}
}
