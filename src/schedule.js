const interval=30*60*1000;
export function nextDraftTime(now){return (Math.floor(now/interval)+1)*interval;}
export async function ensureDraftAlarm(storage,now){
 const existing=await storage.getAlarm();
 if(existing!==null)return existing;
 const next=nextDraftTime(now);await storage.setAlarm(next);return next;
}
export async function runDraftAlarm(storage,now,info,run){
 const planned=info?.scheduledTime;
 await storage.setAlarm(nextDraftTime(now));
 // Never replay missed windows or make a burst of paid requests.
 if(!Number.isSafeInteger(planned)||planned%interval!==0||planned>now||now-planned>=interval)return;
 await run({scheduledTime:planned});
}
