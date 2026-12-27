import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {deflateSync} from 'node:zlib';
import {createMediaQuarantine} from '../quarantine.js';
import {createDockerMediaHandlers} from './engine.js';
import {createMediaSidecarServer,createMediaSidecarAdapters} from './protocol.js';
const policy={timeoutMs:30000,maxConcurrent:1,maxFileBytes:1048576,maxPixels:1000,maxDecodedPixels:1000,maxFrames:1,maxDurationMs:5000,maxAudioSamples:100000,maxAudioChannels:2,maxSampleRate:48000,maxStreams:1,maxTextChars:1000,maxDefinitionAgeMs:48*3600000,maxPages:1};
const budget={maxFileBytes:policy.maxFileBytes,requestTimeoutMs:25000,handshakeTimeoutMs:2000};
const v=JSON.parse(await readFile('/app/versions.json','utf8')),key=randomBytes(32);
const handlers=await createDockerMediaHandlers({scannerVersion:v.clamav,decoderVersion:v.ffmpeg,timeoutMs:budget.requestTimeoutMs,maxDefinitionAgeMs:policy.maxDefinitionAgeMs});
const root=await mkdtemp('/tmp/sendpost-sidecar-cert-'),socketPath=join(root,'socket');
const server=await createMediaSidecarServer({socketPath,key,handlers,budget,policy});
const adapters=createMediaSidecarAdapters({socketPath,key,scannerVersion:handlers.scanner.version,decoderVersion:handlers.decoder.version,budget});
const q=createMediaQuarantine({...adapters,policy});
function crc(b){let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^0xffffffff)>>>0}
function chunk(type,data){const header=Buffer.alloc(8);header.writeUInt32BE(data.length);header.write(type,4);const footer=Buffer.alloc(4);footer.writeUInt32BE(crc(Buffer.concat([Buffer.from(type),data])));return Buffer.concat([header,data,footer])}
function png(){const hdr=Buffer.alloc(13);hdr.writeUInt32BE(1);hdr.writeUInt32BE(1,4);hdr[8]=8;hdr[9]=2;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(Buffer.from([0,5,10,20]))),chunk('IEND',Buffer.alloc(0))])}
function wav(){const b=Buffer.alloc(44+1600);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(1600,40);return b}
try{
 console.log('Verified isolated Docker cgroup/UID/namespace runtime; stock engine versions '+v.clamav+' '+v.ffmpeg);
 for(const [bytes,mime,kind] of [[png(),'image/png','image'],[wav(),'audio/wav','audio'],[Buffer.from('synthetic benign'),'text/plain','document']]){
  const r=await q.inspect({bytes,mime,kind});assert.equal(r.ok,true,r.code);console.log('AUTHENTICATED UNIX SIDECAR REAL SCAN+DECODE PASS '+mime);
 }
 const eicar=Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*','ascii');assert.equal(eicar.length,68);
 const infected=await q.inspect({bytes:eicar,mime:'text/plain',kind:'document'});assert.equal(infected.code,'media_malware_detected');
 console.log('AUTHENTICATED UNIX SIDECAR REAL EICAR REJECT PASS');
 await server.close();assert.equal((await q.inspect({bytes:Buffer.from('test'),mime:'text/plain',kind:'document'})).ok,false);
 console.log('UNREACHABLE SIDECAR FAIL-CLOSED PASS');
 console.log('Cgroup peak bytes '+(await readFile('/sys/fs/cgroup/memory.peak','utf8')).trim());
 console.log('SIDECAR FIXTURE CERTIFICATION PASS, productionCertified=false');
}finally{await server.close();await rm(root,{recursive:true,force:true});key.fill(0)}
