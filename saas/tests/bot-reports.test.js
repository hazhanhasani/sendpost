import test from 'node:test';
import assert from 'node:assert/strict';
import {reportPanel,openReports,handleReportAction,reportText} from '../bot/report-menu.js';
const b=(action,label)=>({action,label});
const channelId='-100123';
const delivery={totals:{sent:0,failed:1,uncertain:2,rateLimited:3},byHour:[{hour:3,sent:0}],byKind:[{kind:'text',sent:0}]};
test('reports distinguish recorded zero deliveries from unavailable member observations and engagement',()=>{
 for(const locale of ['fa','ckb','en','ar']){
  const s={locale,stage:'reportDetail',reportDays:7,reportData:{title:'Channel',delivery,history:[]}};
  const p=reportPanel(s,b);
  assert.ok(p.extra.includes(reportText(s,'reportMissing')));
  assert.ok(p.extra.includes(reportText(s,'reportEngagement')));
  assert.ok(!p.extra.includes(reportText(s,'reportGrowth')));
  assert.ok(!p.extra.includes('03:00'));
  assert.ok(p.a.flat().every(x=>x.label!==undefined));
 }
 const s={locale:'en',stage:'reportDetail',reportDays:30,reportData:{title:'Channel',delivery,history:[{day:'2026-12-24',count:10},{day:'2026-12-28',count:8}]}};
 const p=reportPanel(s,b);
 assert.match(p.extra,/30 days/);assert.match(p.extra,/2026-12-24 · 10/);assert.match(p.extra,/2026-12-28 · 8/);assert.match(p.extra,/−2/);assert.doesNotMatch(p.extra,/2026-12-25/);
});
test('report menu paginates exact server choices and refresh rechecks membership without retaining stale numbers',async()=>{
 const s={locale:'en'},seen=[],store={reportChannels:async(id,offset)=>{seen.push(offset);return {items:Array.from({length:offset===0?8:1},(_,i)=>({channelId:'-100'+(123+offset+i),title:'Channel '+i})),hasNext:offset===0}},reportChannel:async(id,selected,days)=>({channelId:selected,title:'Verified',delivery,history:[{day:'2026-12-28',count:4321}],days})};
 let allowed=true;const check=async id=>allowed?{id}:null;
 const action=x=>handleReportAction({s,store,id:'42',action:x,check});
 await openReports(s,store,'42');assert.equal(reportPanel(s,b).a.flat().filter(x=>x.action.startsWith('report-item:')).length,8);
 await action('report-next');assert.deepEqual(seen,[0,8]);assert.equal(s.reportOptions.length,1);
 assert.equal(await action('report-item:7'),'badInput');
 await action('report-item:0');assert.equal(s.reportSelected,'-100131');assert.match(reportPanel(s,b).extra,/4321/);
 await action('report-30');assert.equal(s.reportDays,30);
 allowed=false;assert.equal(await action('report-refresh'),'reportChanged');assert.equal(s.stage,'reportList');assert.equal(s.reportData,undefined);assert.equal(s.reportSelected,undefined);
 await action('back');assert.equal(s.stage,'analytics');assert.equal(s.reportOptions,undefined);
});
