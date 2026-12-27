import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,canMutate,normalizeMonitoring,monitoringValue} from '../web/dashboard.js';
const sample={scope:'api_container',sampledAt:'2026-12-27T10:00:00.000Z',hostMetricsAvailable:false,process:{available:true,uptimeSeconds:0,rssBytes:1048576,heapUsedBytes:0,heapTotalBytes:1048576,cpuUsedCores:null},cgroup:{memory:{available:true,usedBytes:1048576,limitBytes:null,usedPercent:null},cpu:{available:true,limitCores:1,usedCores:1.2,usedPercent:120}},rootFilesystem:{available:false,totalBytes:0,availableBytes:0,usedPercent:0},services:{database:{state:'ready'},redis:{state:'not_ready'},worker:{state:'stale',ageSeconds:35}}};
test('real monitoring visible only to system.read roles and has no mutation',()=>{
 for(const r of ['super_admin','administrator','admin'])assert.equal(getView(r,'admin-monitoring').endpoint,'/subscription/api/admin/monitoring');
 for(const r of ['customer','channel_manager','finance_manager','content_moderator','support_agent'])assert.equal(getView(r,'admin-monitoring'),undefined);
 assert.equal(canMutate('admin-monitoring',{user:{role:'super_admin'},csrfToken:'fixture-csrf'}),false);
});
test('monitoring accepts container scope, real zero and missing/unavailable as null',()=>{
 const d=normalizeMonitoring({...sample,hostTotalRam:999,privateMetadata:'never-show'});
 assert.equal(d.confirmed,true);assert.equal(d.scope,'api_container');assert.equal(d.process.uptimeSeconds,0);assert.equal(d.process.cpuUsedCores,null);assert.equal(d.memory.limitBytes,null);assert.equal(d.cpu.usedPercent,120);assert.equal(d.rootFilesystem.totalBytes,null);assert.equal(d.services.worker.ageSeconds,35);
 assert.equal(JSON.stringify(d).includes('never-show'),false);assert.equal(Object.hasOwn(d,'hostTotalRam'),false);
 assert.equal(normalizeMonitoring({...sample,scope:'host'}).confirmed,false);
});
test('invalid metric numbers, missing service state and invalid worker age fail closed',()=>{
 const d=normalizeMonitoring({...sample,process:{available:true,uptimeSeconds:-1,rssBytes:'5',heapUsedBytes:Infinity,cpuUsedCores:NaN},services:{database:{state:'unknown'},worker:{state:'missing',ageSeconds:99}}});
 assert.equal(d.process.uptimeSeconds,null);assert.equal(d.process.rssBytes,null);assert.equal(d.process.heapUsedBytes,null);assert.equal(d.process.cpuUsedCores,null);assert.equal(d.services.database.state,null);assert.equal(d.services.redis.state,null);assert.equal(d.services.worker.ageSeconds,null);
});
test('display retains raw B and explicit IEC/core/percent/second units; unknown never zero',()=>{
 assert.deepEqual(monitoringValue(1048576,'bytes'),{value:'1 MiB',exact:'1,048,576 B'});
 assert.equal(monitoringValue(120,'percent').value,'120 %');assert.equal(monitoringValue(0,'seconds').value,'0 s');
 assert.equal(monitoringValue(0.25,'cores').value,'0.25 cores');
 assert.equal(monitoringValue(null,'bytes').value,'—');
});
