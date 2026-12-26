const interval=30*60*1000;
const oneDay=86400000,iranOffset=12600000;
export function localDayStart(now){return Math.floor((now+iranOffset)/oneDay)*oneDay-iranOffset;}
// 2026-12-27 00:00 Tehran. Keep existing alarms valid until the local cutover.
const launch=Date.UTC(2026,11,26,20,30);
const minutes=[545,615,685,755,825,895,960,1020,1080,1135,1190,1240,1290,1340,1390];
export function growthDay(time){return Math.max(0,1+(localDayStart(time)-launch)/oneDay);}
export function dailySlots(now){
 const start=localDayStart(now),day=Math.floor((start+iranOffset)/oneDay);
 const legacy=start< Date.UTC(2026,11,25,20,30);
 const count=start>=launch?minutes.length:legacy?5:13;
 return Array.from({length:count},(_,i)=>{
  let x=(Math.imul(day,0x9e3779b1)+Math.imul(i+1,0x85ebca6b))|0;
  x=Math.imul(x^(x>>>16),0x7feb352d);x=Math.imul(x^(x>>>15),0x846ca68b);x=(x^(x>>>16))>>>0;
  if(start>=launch)return start+(minutes[i]+x%(i<8?11:6))*60000;
  if(legacy)return start+(18+i*6+x%(i===4?5:6))*interval;
  const low=Math.floor(i*29/count),high=Math.floor((i+1)*29/count);
  return start+(18+low+x%(high-low))*interval;
 });
}
export function slotKind(time){
 const slots=dailySlots(time),i=slots.indexOf(time);
 if(i<0)return null;
 if(slots.length===minutes.length){
  if([2,7,12].includes(i))return 'music';
  if(i===10)return 'album';
  if(i===0||i===4)return 'photo';
  return 'text';
 }
 if(slots.length===5)return 'text';
 if([2,6,10].includes(i))return 'music';
 if(i===4)return 'album';
 if([0,8].includes(i))return 'photo';
 return 'text';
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

