import {open,statfs} from 'node:fs/promises';
const KEY='sendpost:saas:monitor:worker:v1', TTL=35, STALE=30000;
const safeInt=n=>Number.isSafeInteger(n)&&n>=0;
const fromDigits=v=>typeof v==='string'&&/^[0-9]{1,16}$/.test(v.trim())&&safeInt(Number(v))?Number(v):null;
const unavailable=()=>({available:false});
const timed=(fn,ms)=>{
 let timer;
 return Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),ms)})]).finally(()=>clearTimeout(timer));
};
function singleProbe(fn,ms){let pending=null;return async()=>{
 if(!pending)pending=Promise.resolve().then(fn).finally(()=>{pending=null});
 const active=pending;
 try{return {available:true,value:await timed(()=>active,ms)}}catch{return unavailable()}
}}
async function boundedRead(path){
 const f=await open(path,'r');
 try{const b=Buffer.alloc(4097),{bytesRead}=await f.read(b,0,b.length,0);if(bytesRead>4096)throw Error('metric_size');return b.subarray(0,bytesRead).toString('utf8')}
 finally{await f.close()}
}
const fixed='/sys/fs/cgroup/';
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const fraction=(n,d)=>finite(n)&&finite(d)&&d>0?Math.round(n/d*1000)/10:null;
const shapeHeartbeat=(value,now)=>{
 if(value===null)return {available:false,state:'missing'};
 const age=now-fromDigits(value);if(fromDigits(value)===null||!safeInt(now)||age<0)return {available:false,state:'invalid'};
 return {available:true,state:age<STALE?'ready':'stale',ageSeconds:Math.floor(age/1000)};
};
/** Fixed key and short TTL; trusted worker calls beat only after successful pulse.
 * Neither reader nor writer accepts externally chosen key, timestamp or TTL. */
export function createWorkerHeartbeat(redis,{clock=Date.now,timeoutMs=1000}={}){
 if(typeof redis?.get!=='function'||typeof redis?.set!=='function'||typeof clock!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<50||timeoutMs>5000)throw Error('invalid_monitor_config');
 const reader=singleProbe(async()=>{if(redis.isReady!==true)throw Error('not_ready');return redis.get(KEY)},timeoutMs);
 let write=null;
 return {
  async beat(){
   if(write||redis.isReady!==true)return false;
   const now=clock();if(!safeInt(now))return false;
   write=Promise.resolve().then(()=>redis.set(KEY,String(now),{EX:TTL})).finally(()=>{write=null});
   const active=write;
   try{return await timed(()=>active,timeoutMs)==='OK'}catch{return false}
  },
  async read(){const result=await reader();return result.available?shapeHeartbeat(result.value,clock()):{available:false,state:'unavailable'}}
 };
}
/** Internal-only metrics. Dependency injection exists for fixture tests and bounded app probes,
 * never request input. All paths are fixed and there are no host or Docker socket calls. */
export function createMonitoringCollector({checkDatabase,checkRedis,heartbeatReader,clock=Date.now,readFile=boundedRead,diskInfo=()=>statfs('/',{bigint:true}),processInfo=()=>({uptime:process.uptime(),memory:process.memoryUsage(),cpu:process.cpuUsage()}),monotonic=()=>Number(process.hrtime.bigint()/1000000n),timeoutMs=1000,cacheMs=5000}={}){
 if(![checkDatabase,checkRedis,heartbeatReader,clock,readFile,diskInfo,processInfo,monotonic].every(f=>typeof f==='function')||!Number.isInteger(timeoutMs)||timeoutMs<50||timeoutMs>5000||!Number.isInteger(cacheMs)||cacheMs<1000||cacheMs>60000)throw Error('invalid_monitor_config');
 const probeDb=singleProbe(checkDatabase,timeoutMs),probeRedis=singleProbe(checkRedis,timeoutMs),probeWorker=singleProbe(heartbeatReader,timeoutMs);
 const read=path=>singleProbe(()=>readFile(fixed+path),timeoutMs);
 const paths=['memory.current','memory.max','cpu.stat','cpu.max'];
 const files=paths.map(read),diskProbe=singleProbe(diskInfo,timeoutMs);
 let prior=null,cached=null,pending=null;
 const readiness=r=>({state:!r.available?'unavailable':r.value===true?'ready':'not_ready'});
 async function gather(){
  const started=clock(),tick=monotonic();
  const [db,redis,worker,disk,...cg]=await Promise.all([probeDb(),probeRedis(),probeWorker(),diskProbe(),...files.map(f=>f())]);
  const values=cg.map(r=>r.available?r.value:null),used=fromDigits(values[0]),limit=fromDigits(values[1]);
  const memory=used===null?unavailable():{available:true,usedBytes:used,limitBytes:limit,usedPercent:fraction(used,limit)};
  let cpu=unavailable();
  const usage=typeof values[2]==='string'?fromDigits(values[2].match(/^usage_usec ([0-9]+)$/m)?.[1]):null;
  const max=typeof values[3]==='string'?values[3].trim().match(/^([0-9]+|max)\s+([0-9]+)$/):null;
  const quota=max?fromDigits(max[1]):null,period=max?fromDigits(max[2]):null,limitCores=quota&&period?quota/period:null;
  let p=null;try{p=processInfo()}catch{}
  const processCpu=p?.cpu&&safeInt(p.cpu.user)&&safeInt(p.cpu.system)&&safeInt(p.cpu.user+p.cpu.system)?p.cpu.user+p.cpu.system:null;
  const elapsed=prior&&finite(tick)&&tick>prior.tick?tick-prior.tick:null;
  const delta=elapsed&&usage!==null&&prior.usage!==null&&usage>=prior.usage?(usage-prior.usage)/1000/elapsed:null;
  if(usage!==null)cpu={available:true,limitCores,usedCores:delta===null?null:Math.round(delta*1000)/1000,usedPercent:fraction(delta,limitCores)};
  const procDelta=elapsed&&processCpu!==null&&prior.processCpu!==null&&processCpu>=prior.processCpu?(processCpu-prior.processCpu)/1000/elapsed:null;
  prior=finite(tick)?{tick,usage,processCpu}:null;
  const proc=p&&finite(p.uptime)&&safeInt(p.memory?.rss)&&safeInt(p.memory?.heapUsed)&&safeInt(p.memory?.heapTotal)?{available:true,uptimeSeconds:Math.floor(p.uptime),rssBytes:p.memory.rss,heapUsedBytes:p.memory.heapUsed,heapTotalBytes:p.memory.heapTotal,cpuUsedCores:procDelta===null?null:Math.round(procDelta*1000)/1000}:unavailable();
  let volume=unavailable();
  if(disk.available){try{const d=disk.value,total=Number(d.blocks*d.bsize),free=Number(d.bavail*d.bsize);if(safeInt(total)&&safeInt(free)&&total>0&&free<=total)volume={available:true,totalBytes:total,availableBytes:free,usedPercent:fraction(total-free,total)}}catch{}}
  const w=worker.value,workerState=worker.available&&w&&['ready','stale','missing','invalid','unavailable'].includes(w.state)?{state:w.state,...(['ready','stale'].includes(w.state)&&safeInt(w.ageSeconds)?{ageSeconds:w.ageSeconds}:{})}:{state:'unavailable'};
  return {scope:'api_container',sampledAt:safeInt(started)&&started<=8640000000000000?new Date(started).toISOString():null,hostMetricsAvailable:false,process:proc,cgroup:{memory,cpu},rootFilesystem:volume,services:{database:readiness(db),redis:readiness(redis),worker:workerState}};
 }
 return {async sample(){
  const now=monotonic();if(cached&&finite(now)&&now>=cached.at&&now-cached.at<cacheMs)return cached.value;
  if(!pending)pending=gather().then(value=>{cached={at:monotonic(),value};return value}).finally(()=>{pending=null});
  return pending
 }};
}
