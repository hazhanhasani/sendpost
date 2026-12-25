const interval=30*60*1000;
const oneDay=86400000,iranOffset=12600000;
export function localDayStart(now){return Math.floor((now+iranOffset)/oneDay)*oneDay-iranOffset;}
export function dailySlots(now){
 const start=localDayStart(now),day=Math.floor((start+iranOffset)/oneDay);
 return Array.from({length:5},(_,i)=>{
  let x=(Math.imul(day,0x9e3779b1)+Math.imul(i+1,0x85ebca6b))|0;
  x=Math.imul(x^(x>>>16),0x7feb352d);x=Math.imul(x^(x>>>15),0x846ca68b);x=(x^(x>>>16))>>>0;
  return start+(18+i*6+x%(i===4?5:6))*interval;
 });
}
export function isDraftTime(time){return Number.isSafeInteger(time)&&dailySlots(time).includes(time);}
export function nextDraftTime(now){return dailySlots(now).find(x=>x>now)??dailySlots(now+oneDay)[0];}
export async function ensureDraftAlarm(storage,now){
 const existing=await storage.getAlarm();
 if(existing!==null&&isDraftTime(existing)&&existing>=now)return existing;
 const next=nextDraftTime(now);await storage.setAlarm(next);return next;
}
export async function runDraftAlarm(storage,now,info,run){
 const planned=info?.scheduledTime;
 await storage.setAlarm(nextDraftTime(now));
 // No missed-window replay; nothing runs in the Tehran quiet period.
 if(!isDraftTime(planned)||planned>now||now-planned>=interval||now>=localDayStart(planned)+oneDay)return;
 await run({scheduledTime:planned});
}
