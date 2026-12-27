const safeChannel=x=>typeof x==='string'&&/^-100\d{1,13}$/.test(x)&&Number.isSafeInteger(Number(x))&&Math.abs(Number(x))<=4503599627370495;
const safeUser=x=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x)&&Number.isSafeInteger(Number(x))&&Number(x)<=4503599627370495;
const same=(g,cfg)=>g&&cfg&&g.botId===cfg.botId&&g.botRevision===cfg.revision&&g.botEpoch===cfg.releaseEpoch;
const hasPermission=(m,id,isBot)=>m?.user?.id===Number(id)&&m.user.is_bot===isBot&&(m.status==='administrator'&&m.can_post_messages===true||!isBot&&m.status==='creator');
const validText=x=>typeof x==='string'&&x.trim().length>0&&x.length<=4096;
const deny=()=>({state:'failed',errorCode:'channel_permission'});
/** Internal capability restricted to one generation, one exact verified channel and one use. */
export function createPublicationTelegram({connection,admission,automaticAdmission,legacyBotId}){
 const permits=new WeakMap();
 return {
  async verify(channelId,actorId,revision,text,mode){
   const gate=mode==='automatic'?automaticAdmission:admission;
   if(!safeChannel(channelId)||!safeUser(actorId)||!Number.isSafeInteger(revision)||revision<1||!validText(text))return null;
   try{
    const g=await gate?.current();if(g?.revision!==revision||!safeUser(g.botId)||g.botId===String(legacyBotId)||g.botId===actorId)return null;
    const cfg=await connection.active();if(!same(g,cfg))return null;
    const chat=await cfg.call('getChat',{chat_id:Number(channelId)});if(chat?.id!==Number(channelId)||chat.type!=='channel')return null;
    const bot=await cfg.call('getChatMember',{chat_id:chat.id,user_id:Number(cfg.botId)});if(!hasPermission(bot,cfg.botId,true))return null;
    const actor=await cfg.call('getChatMember',{chat_id:chat.id,user_id:Number(actorId)});if(!hasPermission(actor,actorId,false))return null;
    const permit=Object.freeze({});permits.set(permit,{channelId,cfg,revision,text,gate});return permit;
   }catch{return null}
  },
  async send(channelId,text,permit){
   const p=permits.get(permit);if(!p)return deny();permits.delete(permit);
   if(p.channelId!==channelId||p.text!==text||!validText(text))return deny();
   // Recheck the admitted credential binding after durable authorization. A
   // stop can still race an already-dispatched HTTP request; never replay it.
   try{
    const g=await p.gate.current();const cfg=await connection.active();
    if(g?.revision!==p.revision||!same(g,p.cfg)||!same(g,cfg))return deny();
   }catch{return deny()}
   try{
    const msg=await p.cfg.call('sendMessage',{chat_id:Number(channelId),text,link_preview_options:{is_disabled:true}});
    if(msg?.chat?.id!==Number(channelId)||msg.chat.type!=='channel'||!Number.isSafeInteger(msg.message_id)||msg.message_id<=0)return {state:'uncertain'};
    return {state:'sent',messageId:msg.message_id};
   }catch(e){
    if(e?.confirmedRejection===true){
     if(e.status===429&&Number.isSafeInteger(e.confirmedRetryAfter)&&e.confirmedRetryAfter>=1&&e.confirmedRetryAfter<=86400)return {state:'rate_limit',rejected:true,retryAfterSeconds:e.confirmedRetryAfter};
     if([400,401,403,404].includes(e.status))return {state:'failed',rejected:true};
    }
    return {state:'uncertain'};
   }
  }
 };
}
