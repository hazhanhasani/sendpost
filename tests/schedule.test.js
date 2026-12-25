import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nextDraftTime,ensureDraftAlarm,runDraftAlarm} from '../src/schedule.js';
const t=(h,m=0,d=25)=>Date.UTC(2026,11,d,h,m);
function storage(initial=null){let current=initial;return {getAlarm:async()=>current,setAlarm:async n=>{current=n},value:()=>current};}
test('next slots are every half hour across midnight',()=>{
 assert.equal(nextDraftTime(t(4)),t(4,30));assert.equal(nextDraftTime(t(5)),t(5,30));assert.equal(nextDraftTime(t(12,45)),t(13));assert.equal(nextDraftTime(t(23,30)),t(0,0,26));
});
test('ensure arms once without disturbing an existing alarm',async()=>{
 const s=storage();assert.equal(await ensureDraftAlarm(s,t(4)),t(4,30));assert.equal(s.value(),t(4,30));assert.equal(await ensureDraftAlarm(s,t(4,15)),t(4,30));assert.equal(s.value(),t(4,30));
});
test('alarm re-arms next time before processing and runs only the original slot',async()=>{
 const s=storage();let events=[];
 await runDraftAlarm(s,t(5,2),{scheduledTime:t(5)},async event=>{assert.equal(s.value(),t(5,30));events.push(event.scheduledTime)});
 assert.deepEqual(events,[t(5)]);
});
test('late or malformed alarm is skipped instead of backfilling',async()=>{
 const s=storage();let events=[];
 await runDraftAlarm(s,t(7),{scheduledTime:t(5)},async e=>events.push(e));
 await runDraftAlarm(s,t(7),{scheduledTime:t(6)},async e=>events.push(e));
 assert.equal(s.value(),t(7,30));assert.deepEqual(events,[]);
});
