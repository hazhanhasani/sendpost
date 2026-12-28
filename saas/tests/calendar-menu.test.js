import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarEntry,calendarPreview,validCalendarOffset} from '../queue/calendar.js';
import {calendarPanel,calendarText,openCalendar,handleCalendarAction,clearCalendar} from '../bot/calendar-menu.js';
const stamp='2026-12-29T13:00:00.000Z';
const entry=i=>({jobId:i.toString(16).padStart(64,'0'),postId:'p'+i,channelId:'-100123',title:'Fixture '+i,scheduledAt:stamp,timeZone:'Asia/Tehran',preview:'Text '+i});
const button=(action,label)=>({action,label});
test('calendar rows validate scoped identity, timezone, and bounded review text',()=>{
 const row={id:'a'.repeat(64),post_id:'p1',channel_id:'-100123',title:'Fixture',time_zone:'Asia/Tehran',scheduled_at:stamp,body:'a'.repeat(3000)};
 assert.deepEqual(calendarEntry(row),{jobId:row.id,postId:'p1',channelId:'-100123',title:'Fixture',scheduledAt:stamp,timeZone:'Asia/Tehran'});
 assert.equal(calendarPreview(row).preview.length,2800);assert.equal(calendarPreview(row).truncated,true);
 assert.equal(calendarPreview({...row,body:'a\n\u202e b'}).preview,'a\n  b');
 for(const patch of [{id:'bad'},{channel_id:'-123'},{time_zone:'invalid'},{scheduled_at:'invalid'},{scheduled_at:null},{body:'a'.repeat(4097)}])assert.equal(calendarPreview({...row,...patch}),null);
 for(const offset of [0,8,96])assert.equal(validCalendarOffset(offset),true);
 for(const offset of [-1,7,104,NaN,'8'])assert.equal(validCalendarOffset(offset),false);
});
test('bot calendar pagination refreshes stale rows and requires the exact separately reviewed post',async()=>{
 const s={locale:'fa',stage:'content'},calls=[];
 let vanished=false,confirmation='valid';
 const store={
  async schedulePage(user,offset){assert.equal(user,'42');calls.push(['page',offset]);return offset===0?{items:Array.from({length:8},(_,i)=>entry(i+1)),hasNext:true}:vanished?{items:[],hasNext:false}:{items:[entry(9)],hasNext:false};},
  async scheduleReview(user,row){calls.push(['review',row.jobId]);assert.equal(user,'42');return {...row,preview:'Full reviewed text',truncated:false};},
  async cancelSchedule(user,row){calls.push(['cancel',row.jobId]);assert.equal(user,'42');return confirmation==='valid'?{ok:true,state:'cancelled',jobId:row.jobId,duplicate:false}:{ok:true,state:'cancelled',jobId:'wrong',duplicate:false};}
 };
 const handle=action=>handleCalendarAction({s,store,userId:'42',action});
 assert.equal(await openCalendar(s,store,'42'), '');assert.equal(s.stage,'calendar');assert.equal(s.calendarOptions.length,8);
 assert.equal(await handle('calendar-review:'),'badInput');assert.equal(calls.filter(x=>x[0]==='review').length,0);
 assert.ok(calendarPanel(s,button).a.flat().some(b=>b.action==='calendar-next'));
 assert.equal(await handle('calendar-next'),'');assert.equal(s.calendarOffset,8);assert.equal(s.calendarOptions[0].jobId,entry(9).jobId);
 assert.equal(await handle('calendar-review:0'),'');assert.equal(s.stage,'calendarReview');assert.match(calendarPanel(s,button).extra,/Full reviewed text/);
 assert.equal(calls.filter(x=>x[0]==='cancel').length,0);
 assert.equal(await handle('back'),'');assert.equal(s.stage,'calendar');assert.equal(s.calendarSelected,undefined);
 assert.equal(await handle('calendar-confirm'),'badInput');assert.equal(calls.filter(x=>x[0]==='cancel').length,0);
 await handle('calendar-review:0');confirmation='wrong';assert.equal(await handle('calendar-confirm'),'calendarConflict');
 assert.equal(s.stage,'calendar');await handle('calendar-review:0');confirmation='valid';vanished=true;
 assert.equal(await handle('calendar-confirm'),'calendarSaved');assert.equal(s.calendarOffset,0);
 assert.equal(calls.filter(x=>x[0]==='cancel').length,2);
 assert.ok(calls.filter(x=>x[0]==='cancel').every(x=>x[1]===entry(9).jobId));
 assert.equal(s.calendarSelected,undefined);clearCalendar(s);assert.equal(s.calendarOptions,undefined);
});
test('calendar has real text in every supported customer language and stale review never cancels',async()=>{
 for(const locale of ['fa','ckb','en','ar']){
  const s={locale},store={schedulePage:async()=>({items:[entry(1)],hasNext:false}),scheduleReview:async()=>entry(2),cancelSchedule:async()=>{throw Error('must not cancel')}};
  await openCalendar(s,store,'42');const panel=calendarPanel(s,button);
  assert.notEqual(calendarText(s,panel.title),'calendar');assert.ok(panel.extra.length>20);
  assert.equal(await handleCalendarAction({s,store,userId:'42',action:'calendar-review:0'}),'calendarConflict');assert.equal(s.stage,'calendar');
  assert.equal(await handleCalendarAction({s,store,userId:'42',action:'calendar-confirm'}),'badInput');
  assert.match(calendarText(s,'calendarConfirm'),/.{4,}/);
 }
});
