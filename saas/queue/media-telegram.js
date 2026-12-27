const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export const validChannel=x=>typeof x==='string'&&/^-[1-9]\d{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
export const validActor=x=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
export const validAsset=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
export const validBody=(x,max)=>typeof x==='string'&&x.length<=max&&!!x.trim()&&!/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(x);
const methods=Object.freeze({text:'sendMessage',image:'sendPhoto',album:'sendMediaGroup',video:'sendVideo',document:'sendDocument',audio:'sendAudio'});
export const mediaMethod=kind=>Object.hasOwn(methods,kind)?methods[kind]:null;
const supported={image:new Set(['image/jpeg','image/png']),video:new Set(['video/mp4']),document:new Set(['application/pdf','text/plain']),audio:new Set(['audio/mpeg'])};
export function validAssetSet(kind,assets){
 if(!mediaMethod(kind)||!Array.isArray(assets))return false;
 if(kind==='text')return assets.length===0;
 if(kind==='album'?!integer(assets.length,2,10):assets.length!==1)return false;
 const k=kind==='album'?'image':kind;
 return new Set(assets.map(a=>a?.id)).size===assets.length&&assets.every(a=>validAsset(a?.id)&&a.kind===k&&supported[k]?.has(a.mime)&&integer(a.size,1,33554432)&&typeof a.digest==='string'&&/^[a-f0-9]{64}$/.test(a.digest))&&assets.reduce((n,a)=>n+a.size,0)<=33554432;
}
/** Data-only fixture descriptor. Attachments are internal metadata references,
 * NOT URLs, Telegram file IDs, paths, raw bytes or real multipart requests. */
export function buildMediaFixtureRequest(intent){
 if(!intent||!validChannel(intent.channelId)||!validActor(intent.actorId)||!validBody(intent.body,intent.kind==='text'?4096:1024)||!validAssetSet(intent.kind,intent.assets))return null;
 const {kind,body,channelId,assets}=intent,method=mediaMethod(kind);
 if(kind==='text')return {method,payload:{chat_id:channelId,text:body,link_preview_options:{is_disabled:true}},files:[]};
 const files=assets.map((a,i)=>({field:'asset'+i,assetId:a.id,mime:a.mime,size:a.size}));
 const payload={chat_id:channelId};
 if(kind==='album')payload.media=files.map((f,i)=>({type:'photo',media:'attach://'+f.field,...(i===0?{caption:body}:{})}));
 else{payload[kind==='image'?'photo':kind]='attach://'+files[0].field;payload.caption=body}
 return {method,payload,files};
}
const uncertain=()=>({state:'uncertain'});
const okResponse=r=>r?.status===200&&r.data?.ok===true;
const message=(m,ch)=>m&&m.chat?.type==='channel'&&String(m.chat.id)===ch&&integer(m.message_id,1,Number.MAX_SAFE_INTEGER);
export function classifyMediaReceipt(kind,channelId,count,r){
 if(!mediaMethod(kind)||!validChannel(channelId)||!integer(count,kind==='album'?2:0,kind==='album'?10:1))return uncertain();
 if(okResponse(r)){
  const rows=kind==='album'?r.data.result:[r.data.result];
  if(!Array.isArray(rows)||rows.length!==(kind==='album'?count:1)||rows.some(m=>!message(m,channelId))||new Set(rows.map(m=>m.message_id)).size!==rows.length)return uncertain();
  if(kind==='album'&&(typeof rows[0].media_group_id!=='string'||!rows[0].media_group_id||rows[0].media_group_id.length>128||rows.some(m=>m.media_group_id!==rows[0].media_group_id)))return uncertain();
  return {state:'sent',messageIds:rows.map(m=>String(m.message_id))};
 }
 if(r?.status===429&&r.data?.ok===false&&r.data.error_code===429&&integer(r.data.parameters?.retry_after,1,86400))return {state:'rate_limit',rejected:true,retryAfterSeconds:r.data.parameters.retry_after};
 if([400,401,403].includes(r?.status)&&r.data?.ok===false&&r.data.error_code===r.status)return {state:'failed',rejected:true};
 return uncertain();
}
const failed=()=>({state:'failed',rejected:true});
/** Simulation only: no URL, token, global fetch, file bytes or provider. The
 * trusted fixture function is test infrastructure, not an actual HTTP adapter. */
export function createMediaTelegramSimulation({botId,legacyBotId,expectedUsername,fixtureCall,deadlineMs=5000}={}){
 if(!validActor(botId)||!validActor(legacyBotId)||botId===legacyBotId||typeof fixtureCall!=='function'||!integer(deadlineMs,100,8000)||expectedUsername!==undefined&&(typeof expectedUsername!=='string'||!/^[A-Za-z0-9_]{5,32}$/.test(expectedUsername)))throw Error('invalid_fixture_transport');
 const call=async(method,payload,files=[])=>{let timer;try{return await Promise.race([Promise.resolve().then(()=>fixtureCall(method,payload,files)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('fixture_timeout')),deadlineMs)})])}finally{clearTimeout(timer)}};
 async function verify(channelId,actorId){
  if(!validChannel(channelId)||!validActor(actorId)||actorId===botId||actorId===legacyBotId)return false;
  try{
   const me=await call('getMe',{});if(!okResponse(me)||me.data.result?.is_bot!==true||String(me.data.result.id)!==botId||typeof me.data.result.username!=='string'||!/^[A-Za-z0-9_]{5,32}$/.test(me.data.result.username)||(me.data.result.username.toLowerCase()==='aweneyjiyanbot'||expectedUsername!==undefined&&me.data.result.username.toLowerCase()!==expectedUsername.toLowerCase()))return false;
   const ch=await call('getChat',{chat_id:channelId});if(!okResponse(ch)||String(ch.data.result?.id)!==channelId||ch.data.result.type!=='channel')return false;
   for(const [id,isBot] of [[botId,true],[actorId,false]]){
    const r=await call('getChatMember',{chat_id:channelId,user_id:Number(id)}),m=r?.data?.result;
    if(!okResponse(r)||String(m?.user?.id)!==id||m.user.is_bot!==isBot||!(m.status==='creator'||m.status==='administrator'&&m.can_post_messages===true))return false;
   }
   return true;
  }catch{return false}
 }
 return {verify,async send(intent,{authorize}={}){
  const r=buildMediaFixtureRequest(intent);if(!r||typeof authorize!=='function'||!await verify(intent.channelId,intent.actorId))return failed();
  try{if(await authorize()!==true)return failed()}catch{return failed()}
  try{return classifyMediaReceipt(intent.kind,intent.channelId,intent.assets.length,await call(r.method,r.payload,r.files))}catch{return uncertain()}
 }};
}
