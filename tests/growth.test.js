import {test} from 'node:test';
import assert from 'node:assert/strict';
import {growthDay,localDayStart,nextDraftTime,slotKind} from '../src/schedule.js';
import {buildPlan,sampleEnd} from '../src/growth.js';
const day=86400000,launch=Date.UTC(2026,11,26,20,30);
test('Tehran cutover keeps the original evening alarm, then 30 variable fifteen-slot days',()=>{
 assert.equal(growthDay(launch-1),0);
 assert.equal(growthDay(launch),1);
 const tonight=buildPlan(launch-1);
 assert.equal(tonight.length,13);
 assert.equal(nextDraftTime(tonight.at(-1).at),buildPlan(launch)[0].at);
 for(let i=0;i<30;i++){
  const t=launch+i*day,p=buildPlan(t);
  assert.deepEqual(p,buildPlan(t+day-1));
  assert.equal(p.length,15);
  assert.equal(p[0].kind,'morning');
  assert.equal(p.at(-1).category,'night');
  assert.equal(p.filter(x=>x.kind==='music').length,3);
  assert.equal(p.filter(x=>x.kind==='album').length,1);
  assert.equal(p.filter(x=>slotKind(x.at)==='photo').length,2);
  assert.equal(p.filter(x=>x.category==='poetry').length,2);
  assert.equal(p.filter(x=>x.at>=t+17*3600000).length,8);
  assert.ok(p[0].at>=t+9*3600000&&p.at(-1).at<t+day);
  p.slice(1).forEach((x,j)=>{
   const gap=(x.at-p[j].at)/60000;
   assert.ok(gap>=45&&gap<=90);assert.notEqual(x.category,p[j].category);
  });
 }
});
function history(t,gain){
 return Array.from({length:14*3},(_,i)=>({posted_at:sampleEnd(t)-(1+Math.floor(i/3))*day+(10+i%3)*3600000,
  views:100,reactions:i<21?gain:12,forwards:null,category:'life'}));
}
test('growth follows robust weekly trends only with sufficient immutable observations',()=>{
 for(const [index,min,base,max] of [[30,12,13,15],[60,10,11,12],[90,10,12,15]]){
  const t=launch+index*day;
  assert.equal(buildPlan(t).length,base);
  assert.equal(buildPlan(t,history(t,30).slice(0,22)).length,base);
  assert.equal(buildPlan(t,history(t,30)).length,max);
  const sparse=buildPlan(t,history(t,0));assert.equal(sparse.length,min);
  assert.equal(sparse.filter(x=>x.kind!=='text').length,6);
  assert.equal(sparse.at(-1).category,'night');
  const spikes=history(t,12);spikes[1].views=100000;
  assert.equal(buildPlan(t,spikes).length,base);
  const late=history(t,0).map(r=>({...r,posted_at:localDayStart(t)-day}));
  assert.deepEqual(buildPlan(t,late),buildPlan(t));
 }
});
test('strong subjects move to productive hours while preserving the launch mix',()=>{
 const rows=history(launch,12).map((r,i)=>({...r,category:i%3===0?'reflection':'life',views:i%3===0?300:100}));
 const plan=buildPlan(launch,rows);
 assert.equal(plan[1].category,'reflection');
 assert.deepEqual(plan.map(r=>r.category).sort(),buildPlan(launch).map(r=>r.category).sort());
});
