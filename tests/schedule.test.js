import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nextDraftTime,ensureDraftAlarm,runDraftAlarm,dailySlots} from '../src/schedule.js';
const t=(h,m=0,d=25)=>Date.UTC(2026,11,d,h,m);
function storage(initial=null){let current=initial;return {getAlarm:async()=>current,setAlarm:async n=>{current=n},value:()=>current};}
test('ensure arms once without disturbing an existing valid alarm',async()=>{
 const a=dailySlots(t(4))[0],s=storage();assert.equal(await ensureDraftAlarm(s,a-1800000),a);assert.equal(await ensureDraftAlarm(s,a-1000),a);
});
test('alarm re-arms next time before processing and runs only the original slot',async()=>{
 const [a,b]=dailySlots(t(4)),s=storage();let events=[];
 await runDraftAlarm(s,a+120000,{scheduledTime:a},async event=>{assert.equal(s.value(),b);events.push(event.scheduledTime)});
 assert.deepEqual(events,[a]);
});
test('late or malformed alarm is skipped instead of backfilling',async()=>{
 const [a,b]=dailySlots(t(4)),s=storage();let events=[];
 await runDraftAlarm(s,b,{scheduledTime:a},async e=>events.push(e));
 await runDraftAlarm(s,b,{scheduledTime:b-1},async e=>events.push(e));
 assert.equal(s.value(),nextDraftTime(b));assert.deepEqual(events,[]);
});
test('five varied daylight slots without midnight activity',async()=>{
 const {dailySlots}=await import('../src/schedule.js');
 const a=dailySlots(t(0)), b=dailySlots(t(0,0,26));
 assert.equal(a.length,5);assert.equal(new Set(a).size,5);
 for(const slot of a){const hour=new Date(slot+12600000).getUTCHours();assert.ok(hour>=9&&hour<24);}
 assert.notDeepEqual(a.map(x=>x%86400000),b.map(x=>x%86400000));
 assert.equal(nextDraftTime(a.at(-1)),b[0]);
});

test('new plan offers ten normal posts including two single photos and one two-photo album plus three music slots, all daylight',async()=>{
 const {slotKind}=await import('../src/schedule.js');
 const slots=dailySlots(Date.UTC(2026,11,26,5));
 assert.equal(slots.length,13);
 assert.equal(slots.filter(s=>slotKind(s)==='photo').length,2);
 assert.equal(slots.filter(s=>slotKind(s)==='album').length,1);
 assert.equal(slots.filter(s=>slotKind(s)==='text').length,7);
 assert.equal(slotKind(slots[0]),'photo');
 assert.equal(slots.filter(s=>slotKind(s)==='music').length,3);
 assert.ok(slots.every(s=>{const h=new Date(s+12600000).getUTCHours();return h>=9&&h<24;}));
});
