import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {inspectLocalStructure,decoderArguments,parseClamVersion,createLocalMediaAdapters} from '../media/local-validation.js';
const limits={maxFileBytes:1048576,maxPixels:1000,maxDecodedPixels:1000,maxFrames:1,maxDurationMs:5000,maxAudioSamples:100000,maxAudioChannels:2,maxSampleRate:48000,maxStreams:1,maxTextChars:1000,maxDefinitionAgeMs:3600000};
const hash=b=>createHash('sha256').update(b).digest('hex');
function crc32(b){let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^0xffffffff)>>>0}
function chunk(type,data){const header=Buffer.alloc(8);header.writeUInt32BE(data.length);header.write(type,4);const footer=Buffer.alloc(4);footer.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type),data])));return Buffer.concat([header,data,footer])}
function png(extra=[],tail=Buffer.alloc(0)){const hdr=Buffer.alloc(13);hdr.writeUInt32BE(1);hdr.writeUInt32BE(1,4);hdr[8]=8;hdr[9]=2;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),...extra,chunk('IDAT',deflateSync(Buffer.from([0,5,10,20]))),chunk('IEND',Buffer.alloc(0)),tail])}
function wav(){const b=Buffer.alloc(44+1600);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(1600,40);return b}
test('strict complete PNG/WAV/UTF8 structure and exact metadata',()=>{
 assert.deepEqual(inspectLocalStructure(png(),'image/png',limits),{width:1,height:1,frames:1});
 assert.deepEqual(inspectLocalStructure(wav(),'audio/wav',limits),{durationMs:100,channels:1,sampleRate:8000,streams:1});
 assert.deepEqual(inspectLocalStructure(Buffer.from('سڵاو'),'text/plain',limits),{chars:4});
});
test('reject extra metadata, trailing payload, malformed CRC/RIFF, unsupported containers and oversized decode',()=>{
 const bad=png();bad[bad.length-1]^=1;const badWav=wav();badWav.writeUInt32LE(99,40);
 for(const [bytes,mime] of [[png([chunk('tEXt',Buffer.from('Location\0hidden'))]),'image/png'],[png([],Buffer.from('extra')),'image/png'],[bad,'image/png'],[badWav,'audio/wav'],[Buffer.from('not pdf'),'application/pdf'],[Buffer.from('not video'),'video/mp4'],[Buffer.from('<html>'),'text/plain']])assert.throws(()=>inspectLocalStructure(bytes,mime,limits));
 assert.throws(()=>inspectLocalStructure(wav(),'audio/wav',{...limits,maxAudioSamples:10}));
});
test('fixed decoder flags and only fixed file/pipe protocols; no arbitrary commands',()=>{
 const a=decoderArguments('image/png');assert.ok(a.includes('/input.bin'));assert.ok(a.includes('file,pipe'));assert.ok(a.includes('-xerror'));assert.throws(()=>decoderArguments('http://attacker/file'));
});
test('strict pinned ClamAV version and real definitions timestamp parsing',()=>{
 const v=parseClamVersion('ClamAV 1.4.3/27776/Sat Sep 20 08:00:00 2025\n','1.4.3');
 assert.equal(v,Date.parse('2025-09-20T08:00:00Z'));
 for(const s of ['ClamAV 1.4.3','ClamAV 1.4.3/0/Sat Sep 20 08:00:00 2025','ClamAV 1.1.1/27776/Sat Sep 20 08:00:00 2025','unexpected output'])assert.throws(()=>parseClamVersion(s,'1.4.3'));
});
test('real FFmpeg decodes fixed synthetic PNG/WAV in disposable test only, never production certification',async t=>{
 try{await access('/usr/bin/ffmpeg')}catch{t.skip('ffmpeg absent');return}
 const root=await mkdtemp(join(tmpdir(),'sendpost-media-decode-'));try{
  for(const [bytes,mime] of [[png(),'image/png'],[wav(),'audio/wav']]){
   const file=join(root,'input.bin');await writeFile(file,bytes,{mode:0o600});
   const args=decoderArguments(mime).map(x=>x==='/input.bin'?file:x);
   const p=spawnSync('/usr/bin/ffmpeg',args,{shell:false,timeout:5000,maxBuffer:16384,env:{LC_ALL:'C',TZ:'UTC',PATH:'/usr/bin'}});
   assert.equal(p.status,0,p.stderr?.toString());assert.equal(p.stderr?.length,0);
  }
 }finally{await rm(root,{recursive:true,force:true})}
});
const cert=process.env.SAAS_CERTIFY_LOCAL_MEDIA==='1';
const certAdapters=()=>createLocalMediaAdapters({scannerVersion:process.env.SAAS_CERT_CLAMAV_VERSION,decoderVersion:process.env.SAAS_CERT_FFMPEG_VERSION,timeoutMs:30000,memoryBytes:2147483648,cpuSeconds:30,maxOutputBytes:65536});
const certInspect=(adapter,bytes,mime,kind)=>adapter.inspect({bytes,mime,kind,sha256:hash(bytes),limits:{...limits,maxDefinitionAgeMs:48*3600000},signal:new AbortController().signal});
test('explicit disposable certification: fixed sandbox real ClamAV clean and harmless EICAR',{skip:!cert,timeout:120000},async()=>{
 const {scanner}=certAdapters();
 const benign=Buffer.from('SendPost local certification fixture.\n');
 assert.equal((await certInspect(scanner,benign,'text/plain','document')).verdict,'clean');
 const eicar=Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*','ascii');
 assert.equal(eicar.length,68);
 assert.equal((await certInspect(scanner,eicar,'text/plain','document')).verdict,'infected');
});
test('explicit disposable certification: fixed sandbox real full decoder',{skip:!cert,timeout:120000},async()=>{
 const {decoder}=certAdapters();
 assert.equal((await certInspect(decoder,png(),'image/png','image')).fullyDecoded,true);
 assert.equal((await certInspect(decoder,wav(),'audio/wav','audio')).fullyDecoded,true);
});
test('invalid resource budgets and unsupported format fail before invoking tools',async()=>{
 assert.throws(()=>createLocalMediaAdapters({scannerVersion:'1.4.3',decoderVersion:'7.1.6',timeoutMs:0,memoryBytes:2147483648,cpuSeconds:30,maxOutputBytes:65536}));
 const a=createLocalMediaAdapters({scannerVersion:'1.4.3',decoderVersion:'7.1.6',timeoutMs:2000,memoryBytes:2147483648,cpuSeconds:5,maxOutputBytes:65536});
 assert.equal(a.productionCertified,false);assert.deepEqual(a.supportedMimes,['image/png','audio/wav','text/plain']);
 await assert.rejects(a.decoder.inspect({bytes:Buffer.from('x'),mime:'video/mp4',kind:'video',sha256:hash(Buffer.from('x')),limits}));
});
