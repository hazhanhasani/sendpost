import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const web=name=>readFile(new URL('../web/'+name,import.meta.url),'utf8');
test('overview groups only reported metrics, preserves real zero and missing state, and uses accurate labels',async()=>{
 const {metricGroups}=await import('../web/dashboard.js');
 const rows=[{key:'customers',value:0},{key:'active_customers',value:0},{key:'active_subscriptions',value:3},{key:'published',value:null}];
 const groups=metricGroups(rows,'en');
 assert.equal(groups.flatMap(g=>g.items).length,4);
 assert.equal(groups.flatMap(g=>g.items).find(m=>m.key==='customers').value,0);
 assert.equal(groups.flatMap(g=>g.items).find(m=>m.key==='published').value,null);
 assert.match(groups.flatMap(g=>g.items).find(m=>m.key==='active_customers').label,/enabled/i);
 assert.ok(!groups.flatMap(g=>g.items).some(m=>m.key==='monthly_revenue'));
 assert.deepEqual(metricGroups([],'en'),[]);
 assert.equal(metricGroups([{key:'constructor',value:1}],'en')[0].items[0].value,1);
});
test('mobile navigation is compact and role-scoped',async()=>{
 const {primaryViews,viewsForRole}=await import('../web/dashboard.js');
 for(const role of ['super_admin','admin','finance_manager','content_moderator','support_agent','customer','channel_manager']){
  const safe=viewsForRole(role).map(v=>v.id),primary=primaryViews(role);
  assert.ok(primary.length>0&&primary.length<=4);assert.ok(primary.every(v=>safe.includes(v.id)));
 }
 assert.ok(primaryViews('finance_manager').some(v=>v.id==='admin-dashboard'));assert.ok(primaryViews('customer').every(v=>!v.id.startsWith('admin-')));assert.deepEqual(primaryViews('unknown'),[]);
 const html=await web('index.html');assert.match(html,/id="mobile-nav"/);assert.match(html,/id="mobile-more"/);
});
test('table filters use declared real status values, preserve zero, and filter/search before pagination',async()=>{
 const {tableFilterValues,visibleRows}=await import('../web/dashboard.js');
 const data={columns:[{key:'name'},{key:'state'},{key:'count'}],items:[{name:'One',state:'draft',count:0,private:'secret'},{name:'Two',state:'sent',count:2},{name:'Another',state:'draft',count:3}]};
 assert.deepEqual(tableFilterValues(data),['draft','sent']);
 assert.equal(visibleRows(data,{query:'secret'}).length,0);assert.equal(visibleRows(data,{query:'0',filter:'draft'}).length,1);assert.deepEqual(visibleRows(data,{filter:'draft',sortKey:'count',sortDirection:-1}).map(x=>x.count),[3,0]);
});
