import {dailySlots,growthDay,localDayStart,slotKind} from './schedule.js';

const day=86400000;
const hour=stamp=>new Date(stamp+12600000).getUTCHours();
const signal=r=>r.views+2*(r.reactions??0)+3*(r.forwards??0);
function medianScore(rows){
 const scores=rows.map(signal).sort((a,b)=>a-b);
 const i=Math.floor(scores.length/2);
 return scores.length?(scores[i]+scores[scores.length-1-i])/2:null;
}
// Even tomorrow's preview is based exclusively on completed, immutable 24h samples.
export const sampleEnd=time=>localDayStart(time)-3*day;
function target(n,rows,end){
 if(n<=30)return 15;
 const [min,base,max]=n<=60?[12,13,15]:n<=90?[10,11,12]:[10,12,15];
 const prior=rows.filter(r=>r.posted_at<end-7*day),last=rows.filter(r=>r.posted_at>=end-7*day);
 if(Math.min(prior.length,last.length)<14)return base;
 const before=medianScore(prior),after=medianScore(last);
 if(before<=0)return base;
 if(after<=before*.85)return min;
 if(after>=before*1.15)return max;
 return base;
}

export function buildPlan(time,samples=[]){
 const n=growthDay(time),slots=dailySlots(time);
 const plan=slots.map((at,i)=>({at,kind:i===0&&slotKind(at)==='photo'?'morning':slotKind(at)}));
 if(!n)return plan;
 const end=sampleEnd(time);
 const rows=samples.filter(r=>r.posted_at>=end-14*day&&r.posted_at<end);
 const score=(key,get)=>{
  const group=rows.filter(r=>get(r)===key);
  return group.length>=3?medianScore(group):null;
 };
 const byHour=i=>score(hour(slots[i]),r=>hour(r.posted_at));
 // Keep the morning calendar, both media formats, three music windows,
 // hope, goodnight, a poem and one post in each of the other two genres.
 const optional=[3,1,5,11,6];
 const remove=15-target(n,rows,end);
 const baseline=medianScore(rows)??0;
 optional.sort((a,b)=>(byHour(a)??baseline)-(byHour(b)??baseline));
 const skipped=new Set(optional.slice(0,remove));
 const categories=['morning','life','friendship','poetry','nature','love','reflection','family',
  'hope','poetry',['culture','family','friendship'][(n-1)%3],'memories','nature','longing','night'];
 // Rotate ties. Match the strongest measured literary and emotional subjects to
 // strong hours without displacing other formats or changing the alarm clock.
 for(const indices of [[1,6,11],[5,13]]){
  const pool=indices.map((_,i)=>categories[indices[(i+n-1)%indices.length]]);
  const byTopic=k=>score(k,r=>r.category)??baseline;
  pool.sort((a,b)=>byTopic(b)-byTopic(a));
  const active=indices.filter(i=>!skipped.has(i)).sort((a,b)=>(byHour(b)??baseline)-(byHour(a)??baseline));
  active.forEach((j,i)=>{categories[j]=pool[i];});
 }
 return plan.map((item,i)=>({...item,category:categories[i]})).filter((_,i)=>!skipped.has(i));
}

export function writingBrief(slot,category){
 if(slot.startsWith('fill:'))return ' Write only two short lines of original Sorani prose. Do not mention music or scheduling.';
 if(!slot.startsWith('cron:'))return '';
 const at=Date.parse(slot.slice(5)+'Z');
 if(!growthDay(at))return '';
 switch(category){
  case 'night':return ' End the day with a warm, natural Sorani goodnight wish.';
  case 'poetry':return hour(at)<16?' Write an original two-line Kurdish poem about a small detail of the day.':' Write a new four-line Sorani free verse with a quiet evening image.';
  case 'life':case 'reflection':case 'memories':return ' Write a literary miniature with one thoughtful philosophical observation.';
  case 'love':case 'longing':return ' Write an intimate, emotional moment in original prose.';
  case 'hope':return ' Offer a gentle, specific reason for hope.';
  default:return ' Write a concise caption for a photograph in this theme.';
 }
}
