import test from 'node:test';
import assert from 'node:assert/strict';
import {createMonitoringCollector,createWorkerHeartbeat} from '../monitoring/index.js';
test('fixed TTL worker heartbeat distinguishes missing, stale, invalid and unavailable',async()=>{
 let time=100000,value=null,key,opts;
 const redis={isReady:true,async get(k){key=k;return value},async set(k,v,o){key=k;value=v;opts=o;return 'OK'}};
 const worker=createWorkerHeartbeat(redis,{clock:()=>time});
 assert.deepEqual(await worker.read(),{available:false,state:'missing'});
 assert.equal(await worker.beat(),true);
 assert.equal(key,'sendpost:saas:monitor:worker:v1');assert.deepEqual(opts,{EX:35});
 assert.deepEqual(await worker.read(),{available:true,state:'ready',ageSeconds:0});
 time+=30000;assert.deepEqual(await worker.read(),{available:true,state:'stale',ageSeconds:30});
 value='999999999';assert.deepEqual(await worker.read(),{available:false,state:'invalid'});
 value='secret-string';assert.deepEqual(await worker.read(),{available:false,state:'invalid'});
 redis.isReady=false;assert.equal(await worker.beat(),false);assert.deepEqual(await worker.read(),{available:false,state:'unavailable'});
});
test('collector reports genuine bounded data and cache/deltas, not host-wide claims',async()=>{
 let tick=1000,use=500000,procCpu=100000,calls=0;
 const source={'memory.current':'1000','memory.max':'2000','cpu.stat':'usage_usec 500000\n','cpu.max':'75000 100000'};
 const monitor=createMonitoringCollector({clock:()=>1700000000000,monotonic:()=>tick,cacheMs:1000,checkDatabase:async()=>{calls++;return true},checkRedis:async()=>false,heartbeatReader:async()=>({state:'ready',ageSeconds:3,secret:'never_return'}),
 readFile:async path=>{assert.match(path,/^\/sys\/fs\/cgroup\//);return path.endsWith('cpu.stat')?'usage_usec '+use+'\n':source[path.split('/').at(-1)]},
 diskInfo:async()=>({blocks:100n,bsize:4096n,bavail:25n}),processInfo:()=>({uptime:10,memory:{rss:100,heapUsed:20,heapTotal:30},cpu:{user:procCpu,system:0}})});
 const x=await monitor.sample();assert.equal(x.scope,'api_container');assert.equal(x.hostMetricsAvailable,false);
 assert.deepEqual(x.cgroup.memory,{available:true,usedBytes:1000,limitBytes:2000,usedPercent:50});
 assert.deepEqual(x.cgroup.cpu,{available:true,limitCores:.75,usedCores:null,usedPercent:null});
 assert.deepEqual(x.rootFilesystem,{available:true,totalBytes:409600,availableBytes:102400,usedPercent:75});
 assert.deepEqual(x.services,{database:{state:'ready'},redis:{state:'not_ready'},worker:{state:'ready',ageSeconds:3}});
 assert.equal(JSON.stringify(x).includes('never_return'),false);
 assert.equal(await monitor.sample(),x);assert.equal(calls,1);
 tick+=2000;use+=750000;procCpu+=200000;
 const y=await monitor.sample();assert.equal(y.cgroup.cpu.usedCores,.375);assert.equal(y.cgroup.cpu.usedPercent,50);assert.equal(y.process.cpuUsedCores,.1);
});
test('missing files and failed probes produce unavailable without error strings or unbounded overlapping calls',async()=>{
 let now=0,calls=0,resolve;
 const monitor=createMonitoringCollector({monotonic:()=>now,cacheMs:1000,timeoutMs:50,checkDatabase:()=>{calls++;return new Promise(r=>{resolve=r})},checkRedis:async()=>{throw Error('SECRET')},heartbeatReader:async()=>({state:'missing'}),readFile:async()=>{throw Error('SECRET')},diskInfo:async()=>{throw Error('SECRET')},processInfo:()=>{throw Error('SECRET')}});
 const [x,y]=await Promise.all([monitor.sample(),monitor.sample()]);assert.equal(x,y);assert.equal(calls,1);assert.equal(x.cgroup.memory.available,false);assert.equal(x.cgroup.cpu.available,false);assert.equal(x.rootFilesystem.available,false);assert.equal(x.process.available,false);assert.equal(x.services.database.state,'unavailable');assert.equal(x.services.redis.state,'unavailable');assert.equal(JSON.stringify(x).includes('SECRET'),false);
 now=2000;await monitor.sample();assert.equal(calls,1);resolve(true);
});
test('unlimited cgroup constraint is explicitly null not invented, malformed worker sanitizes',async()=>{
 const m=createMonitoringCollector({checkDatabase:async()=>true,checkRedis:async()=>true,heartbeatReader:async()=>({state:'bad-raw'}),readFile:async p=>({'memory.current':'42','memory.max':'max','cpu.stat':'usage_usec 99','cpu.max':'max 100000'})[p.split('/').at(-1)],diskInfo:async()=>({blocks:100n,bsize:4096n,bavail:101n})});
 const x=await m.sample();assert.equal(x.cgroup.memory.limitBytes,null);assert.equal(x.cgroup.memory.usedPercent,null);assert.equal(x.cgroup.cpu.limitCores,null);assert.equal(x.rootFilesystem.available,false);assert.equal(x.services.worker.state,'unavailable')
});
