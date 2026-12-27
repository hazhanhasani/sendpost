import {createHash} from 'node:crypto';
const MIN=60000,DAY=86400000;
const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
export const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const validDay=s=>typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
export const validZone=z=>{try{return typeof z==='string'&&z.length<=100&&!!new Intl.DateTimeFormat('en',{timeZone:z}).resolvedOptions().timeZone}catch{return false}};
export const validQuiet=(a,b)=>typeof a==='string'&&typeof b==='string'&&time.test(a)&&time.test(b);
const fmt=z=>new Intl.DateTimeFormat('en-CA',{timeZone:z,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const local=(f,t)=>{const p=Object.fromEntries(f.formatToParts(t).map(x=>[x.type,x.value]));return {localDay:p.year+'-'+p.month+'-'+p.day,wallTime:p.hour+':'+p.minute}};
export function localDate(t,z){return local(fmt(z),t).localDay}
export function localMoment(t,z){return local(fmt(z),t)}
function quiet(a,b,t){return a!==b&&(a<b?t>=a&&t<b:t>=a||t<b)}
/** Walk actual UTC minutes around the requested local date. DST gaps do not
 * exist; folded wall minutes use their earlier real occurrence, never twice. */
export function calendarMinutes(day,zone,{dedupe=true}={}){
 if(!validDay(day)||!validZone(zone))return [];
 const center=Date.parse(day+'T00:00:00Z'), f=fmt(zone),seen=new Set(),out=[];
 for(let t=center-DAY;t<center+2*DAY;t+=MIN){
  const p=local(f,t);if(p.localDay!==day||dedupe&&seen.has(p.wallTime))continue;
  seen.add(p.wallTime);out.push({...p,scheduledAt:new Date(t).toISOString()});
 }
 return out;
}
export function dayWindow(day,zone){const a=calendarMinutes(day,zone,{dedupe:false});return a.length?{start:Date.parse(a[0].scheduledAt),end:Date.parse(a.at(-1).scheduledAt)+MIN}:null}
export function channelSlots({tenantId,channelId,localDay,timezone,quietStart,quietEnd,cadence,jitterMinutes,revision},minutes=calendarMinutes(localDay,timezone)){
 if(!validQuiet(quietStart,quietEnd)||!int(cadence,1,100)||!int(jitterMinutes,0,120)||!int(revision,1,2147483647))return [];
 const open=minutes.filter(x=>!quiet(quietStart,quietEnd,x.wallTime)),n=Math.min(cadence,open.length);
 if(!n)return [];
 const results=[];
 for(let i=0;i<n;i++){
  const lo=Math.floor(i*open.length/n),hi=Math.floor((i+1)*open.length/n)-1,mid=Math.floor((lo+hi)/2);
  const a=Math.max(lo,mid-jitterMinutes),b=Math.min(hi,mid+jitterMinutes);
  const offset=jitterMinutes?parseInt(hash(['slot-v1',tenantId,channelId,localDay,revision,i]).slice(0,8),16)%(b-a+1):0;
  const p=open[jitterMinutes?a+offset:mid];
  results.push({...p,channelId,timezone,revision,quietStart,quietEnd});
 }
 return results;
}
// Allocate across channels in stable daily rotated order. Midpoint-first
// selection spreads a reduced allocation rather than publishing only at dawn.
function spread(input){const a=[...input],out=[];const segments=[[0,a.length-1]];while(segments.length){const [lo,hi]=segments.shift();if(lo>hi)continue;const mid=Math.floor((lo+hi)/2);out.push(a[mid]);segments.push([lo,mid-1],[mid+1,hi])}return out}
export function allocateSlots(channels,{capacity,day,tenantId,occupied=[]}){
 if(!int(capacity,0,100)||!Array.isArray(channels)||!channels.length)return [];
 const groups=channels.filter(x=>x.slots?.length).map(x=>({channelId:x.channelId,slots:spread([...x.slots].sort((a,b)=>a.scheduledAt.localeCompare(b.scheduledAt)))}))
 .sort((a,b)=>hash([tenantId,day,a.channelId]).localeCompare(hash([tenantId,day,b.channelId])));
 const used=new Set(occupied),out=[];
 while(out.length<capacity&&groups.some(x=>x.slots.length)){
  for(const g of groups){
   if(out.length>=capacity)break;
   while(g.slots.length){const s=g.slots.shift(),minute=Math.floor(Date.parse(s.scheduledAt)/MIN);if(used.has(minute))continue;used.add(minute);out.push(s);break}
  }
 }
 return out.sort((a,b)=>a.scheduledAt.localeCompare(b.scheduledAt));
}
