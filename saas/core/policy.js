export function canPublish(p,now=Date.now()){
  const ns=[p.startsAt,p.endsAt,p.published,p.pending,p.postCap,p.spent,p.reserved,p.costCap,p.estimatedCost];
  return p.state==='active'&&p.channelVerified===true&&p.paused===false&&ns.every(n=>Number.isSafeInteger(n)&&n>=0)&&p.startsAt<=now&&now<p.endsAt&&p.published+p.pending<p.postCap&&p.spent+p.reserved+p.estimatedCost<=p.costCap;
}
const parts=(date,zone)=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));
export function localDay(date,zone){const p=parts(date,zone);return p.year+'-'+p.month+'-'+p.day}
export function slotAllowed({zone,quietStart,quietEnd},date){const valid=/^(?:[01]\d|2[0-3]):[0-5]\d$/;if(!valid.test(quietStart)||!valid.test(quietEnd)||!zone)return false;const p=parts(date,zone),t=p.hour+':'+p.minute;if(quietStart===quietEnd)return true;return !(quietStart<quietEnd?t>=quietStart&&t<quietEnd:t>=quietStart||t<quietEnd)}
const transitions={queued:{claim:'sending',cancel:'cancelled'},sending:{ack:'sent',unknown:'uncertain',rate_limit:'queued',permanent:'failed'}};
export function transitionJob(from,event){const to=transitions[from]?.[event];if(!to)throw Error('invalid_transition');return to}
