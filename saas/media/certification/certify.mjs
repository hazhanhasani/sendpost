import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {readFile,mkdtemp,writeFile,rm,access} from 'node:fs/promises';
import {networkInterfaces} from 'node:os';
import {join} from 'node:path';
import {deflateSync} from 'node:zlib';
import {inspectLocalStructure,decoderArguments,scannerArguments,parseClamVersion,parseClamVerdict} from './local-validation.js';
const mode=process.argv[2];assert.equal(mode,'all');
const limits={maxFileBytes:1048576,maxPixels:1000,maxDecodedPixels:1000,maxFrames:1,maxDurationMs:5000,maxAudioSamples:100000,maxAudioChannels:2,maxSampleRate:48000,maxStreams:1,maxTextChars:1000,maxDefinitionAgeMs:48*3600000};
assert.notEqual(process.getuid(),0);
const status=await readFile('/proc/self/status','utf8');
assert.match(status,/^CapEff:\s*0+$/m);assert.match(status,/^NoNewPrivs:\s*1$/m);
assert.ok(Object.keys(networkInterfaces()).every(n=>n==='lo'));
await assert.rejects(writeFile('/cert/no-write-proof','x'));
console.log('Container checks: nonroot, no effective capabilities, no-new-privileges, no external interface, immutable cert directory');
const cg='/sys/fs/cgroup';
const cgText=name=>readFileSync(join(cg,name),'utf8').trim();
const cgMap=name=>Object.fromEntries(cgText(name).split('\n').map(l=>{const [key,value]=l.split(/\s+/);return [key,Number(value)]}));
assert.equal(cgText('memory.max'),'1610612736');
assert.equal(cgText('memory.swap.max'),'0');
const [quota,period]=cgText('cpu.max').split(' ').map(Number);
assert.equal(quota/period,1);
assert.equal(cgText('pids.max'),'64');
const snapshot=()=>({current:Number(cgText('memory.current')),peak:Number(cgText('memory.peak')),cpuUsec:cgMap('cpu.stat').usage_usec,events:cgMap('memory.events'),throttledUsec:cgMap('cpu.stat').throttled_usec});
const initial=snapshot();assert.ok(Number.isSafeInteger(initial.peak)&&initial.peak>0);
console.log('RESOURCE_BASELINE '+JSON.stringify(initial));

const versions=JSON.parse(await readFile('/cert/versions.json','utf8'));
const root=await mkdtemp('/tmp/sendpost-media-cert-');
function run(tool,args,expected=[0]){
 const label=tool.split('/').at(-1)+':'+(args.includes('-version')||args.includes('--version')?'version':tool.endsWith('ffmpeg')?'decode':'scan');
 const before=snapshot(),start=performance.now();
 const p=spawnSync(tool,args,{shell:false,timeout:45000,maxBuffer:65536,env:{LC_ALL:'C',TZ:'UTC',PATH:'/usr/bin',HOME:'/tmp'},cwd:'/tmp'});
 const after=snapshot();console.log('RESOURCE_OPERATION '+JSON.stringify({label,wallMs:Math.round(performance.now()-start),cpuUsec:after.cpuUsec-before.cpuUsec,throttledUsec:after.throttledUsec-before.throttledUsec,peakBytes:after.peak,currentBytes:after.current,oomDelta:after.events.oom-before.events.oom,oomKillDelta:after.events.oom_kill-before.events.oom_kill,exit:p.status,signal:p.signal}));
 assert.equal(after.events.oom,before.events.oom);assert.equal(after.events.oom_kill,before.events.oom_kill);
 if(p.error||p.signal||!expected.includes(p.status))throw Error('fixed tool failed: '+tool+' code='+p.status+' signal='+p.signal);
 return {code:p.status,stdout:p.stdout.toString('utf8'),stderr:p.stderr.toString('utf8')};
}
function crc32(b){let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^0xffffffff)>>>0}
function chunk(type,data){const header=Buffer.alloc(8);header.writeUInt32BE(data.length);header.write(type,4);const footer=Buffer.alloc(4);footer.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type),data])));return Buffer.concat([header,data,footer])}
function png(){const hdr=Buffer.alloc(13);hdr.writeUInt32BE(1);hdr.writeUInt32BE(1,4);hdr[8]=8;hdr[9]=2;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(Buffer.from([0,5,10,20]))),chunk('IEND',Buffer.alloc(0))])}
function wav(){const b=Buffer.alloc(44+1600);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(1600,40);return b}
try{
 {
  const v=run('/usr/bin/ffmpeg',['-version']);assert.equal(v.stderr.trim(),'');assert.equal(v.stdout.split('\n')[0].split(' ')[2],versions.ffmpeg);
  console.log('Pinned FFmpeg '+versions.ffmpeg);
  for(const [bytes,mime,expected] of [[png(),'image/png',{width:1,height:1,frames:1}],[wav(),'audio/wav',{durationMs:100,channels:1,sampleRate:8000,streams:1}]]){
   assert.deepEqual(inspectLocalStructure(bytes,mime,limits),expected);
   const path=join(root,'input.bin');await writeFile(path,bytes,{mode:0o600});
   const result=run('/usr/bin/ffmpeg',decoderArguments(mime).map(x=>x==='/input.bin'?path:x));
   assert.equal(result.stdout.trim(),'');assert.equal(result.stderr.trim(),'');
   console.log('REAL FULL DECODE PASS '+mime);
  }
  assert.deepEqual(inspectLocalStructure(Buffer.from('سڵاو'),'text/plain',limits),{chars:4});
  console.log('STRICT UTF8 PASS');
 }
 {
  const v=run('/usr/bin/clamscan',['--version']);assert.equal(v.stderr.trim(),'');
  const timestamp=parseClamVersion(v.stdout,versions.clamav);
  assert.ok(timestamp<=Date.now()&&timestamp>=Date.now()-limits.maxDefinitionAgeMs);
  console.log('Pinned ClamAV '+versions.clamav+' official daily date '+new Date(timestamp).toISOString());
  for(const [bytes,expected] of [[Buffer.from('SendPost local certification fixture.\n'),'clean'],[Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*','ascii'),'infected']]){
   const file=join(root,'input.bin');await writeFile(file,bytes,{mode:0o600});
   if(expected==='infected')assert.equal(bytes.length,68);
   const r=run('/usr/bin/clamscan',scannerArguments().map(x=>x==='/input.bin'?file:x),[0,1]);
   assert.equal(parseClamVerdict({...r,stdout:r.stdout.replaceAll(file,'/input.bin')}),expected);
   const after=run('/usr/bin/clamscan',['--version']);assert.equal(after.stderr.trim(),'');assert.equal(after.stdout,v.stdout);
   console.log(expected==='clean'?'REAL CLAMAV BENIGN PASS':'REAL CLAMAV HARMLESS EICAR DETECTED');
  }
 }
 console.log('LOW RESOURCE SEQUENTIAL CERTIFICATION PASS (not production bwrap certification)');
}finally{const last=snapshot();console.log('RESOURCE_FINAL '+JSON.stringify({peakBytes:last.peak,currentBytes:last.current,cpuUsec:last.cpuUsec-initial.cpuUsec,throttledUsec:last.throttledUsec-initial.throttledUsec,events:last.events}));await rm(root,{recursive:true,force:true})}
