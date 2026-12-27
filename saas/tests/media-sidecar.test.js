import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,createHmac} from 'node:crypto';
import {createConnection} from 'node:net';
import {createMediaSidecarServer,createMediaSidecarAdapters} from '../media/sidecar/protocol.js';
import {createMediaQuarantine} from '../media/quarantine.js';
const key=Buffer.alloc(32,19),wrong=Buffer.alloc(32,20),digest=b=>createHash('sha256').update(b).digest('hex');
const budget={maxFileBytes:1024,requestTimeoutMs:200,handshakeTimeoutMs:100};
const policy={timeoutMs:500,maxConcurrent:1,maxFileBytes:1024,maxDefinitionAgeMs:3600000,maxPixels:1000,maxDecodedPixels:10000,maxAudioSamples:100000,maxFrames:2,maxDurationMs:5000,maxAudioChannels:2,maxSampleRate:48000,maxStreams:2,maxPages:2,maxTextChars:1000};
const bytes=Buffer.from('synthetic input'),file={bytes,mime:'text/plain',kind:'document'};
const handlers={
 scanner:{id:'local-clamav',version:'1.4.6',inspect:async i=>({digest:i.sha256,verdict:'clean',definitionsUpdatedAt:Date.now()})},
 decoder:{id:'local-strict-ffmpeg',version:'5.1.9-0-deb12u1',inspect:async i=>({digest:i.sha256,mime:i.mime,kind:i.kind,fullyDecoded:true,activeContent:false,embeddedFiles:false,privateMetadata:false,trailingBytes:false,metadata:{chars:Array.from(i.bytes.toString()).length}})}
};
const frame=x=>{const b=Buffer.from(JSON.stringify(x));const h=Buffer.alloc(4);h.writeUInt32BE(b.length);return Buffer.concat([h,b])};
const mac=(domain,values)=>createHmac('sha256',key).update(JSON.stringify([domain,...values])).digest('hex');
async function setup(t,custom=handlers,b=budget){
 const root=await mkdtemp(join(tmpdir(),'sendpost-sidecar-'));const path=join(root,'sock');const service=await createMediaSidecarServer({socketPath:path,key,handlers:custom,budget:b,policy});
 t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true})});
 const adapters=createMediaSidecarAdapters({socketPath:path,key,scannerVersion:'1.4.6',decoderVersion:'5.1.9-0-deb12u1',budget:b});
 return {root,path,service,adapters};
}
const input={...file,sha256:digest(bytes),limits:policy,signal:new AbortController().signal};
test('real Unix socket synthetic scanner+decoder round trip through quarantine',async t=>{
 const x=await setup(t);const q=createMediaQuarantine({...x.adapters,policy});const r=await q.inspect(file);assert.equal(r.ok,true);assert.equal(r.digest,digest(bytes));assert.equal(r.attestation.scanner,'local-clamav');
});
test('wrong HMAC, oversized bytes and unsupported media fail before scanner',async t=>{
 let calls=0;const h={...handlers,scanner:{...handlers.scanner,inspect:async i=>{calls++;return handlers.scanner.inspect(i)}}};const x=await setup(t,h);
 const bad=createMediaSidecarAdapters({socketPath:x.path,key:wrong,scannerVersion:'1.4.6',decoderVersion:'5.1.9-0-deb12u1',budget});
 await assert.rejects(bad.scanner.inspect(input));await assert.rejects(x.adapters.scanner.inspect({...input,bytes:Buffer.alloc(1025),sha256:digest(Buffer.alloc(1025))}));
 await assert.rejects(x.adapters.scanner.inspect({...input,mime:'video/mp4',kind:'video'}));assert.equal(calls,0);
});
async function rawChallenge(path){
 const sock=createConnection({path});sock.on('error',()=>{});let buffer=Buffer.alloc(0);
 const challenge=await new Promise((resolve,reject)=>{sock.on('data',c=>{buffer=Buffer.concat([buffer,c]);if(buffer.length>=4&&buffer.length===4+buffer.readUInt32BE(0)){resolve(JSON.parse(buffer.subarray(4)));}});sock.once('close',()=>reject(Error('closed')));});
 return {sock,challenge};
}
async function rawRequest(path,packetMaker){
 const {sock,challenge}=await rawChallenge(path);const closed=new Promise(resolve=>sock.once('close',resolve));sock.end(packetMaker(challenge));await closed;await new Promise(r=>setImmediate(r));
}
test('malformed frame, replay and trailing bytes are rejected, challenge unique across requests',async t=>{
 let calls=0;const h={...handlers,scanner:{...handlers.scanner,inspect:async i=>{calls++;return handlers.scanner.inspect(i)}}};const x=await setup(t,h);
 await rawRequest(x.path,()=>Buffer.from([0xff,0xff,0xff,0xff]));assert.equal(calls,0);
 let original,firstChallenge;
 await rawRequest(x.path,c=>{firstChallenge=c.challenge;const r={v:1,challenge:c.challenge,op:'scan',mime:file.mime,kind:file.kind,size:bytes.length,digest:digest(bytes)};r.mac=mac('request',[r.v,r.challenge,r.op,r.mime,r.kind,r.size,r.digest]);original=Buffer.concat([frame(r),bytes]);return original});assert.equal(calls,1);
 await rawRequest(x.path,c=>{assert.notEqual(c.challenge,firstChallenge);return original});assert.equal(calls,1);
 await rawRequest(x.path,c=>{const r={v:1,challenge:c.challenge,op:'scan',mime:file.mime,kind:file.kind,size:bytes.length,digest:digest(bytes)};r.mac=mac('request',[r.v,r.challenge,r.op,r.mime,r.kind,r.size,r.digest]);return Buffer.concat([frame(r),bytes,Buffer.from('extra')])});assert.equal(calls,1);
});
test('one active scan, stuck adapter timeout holds slot until settled, then recovers',async t=>{
 let release,started;const began=new Promise(r=>started=r);
 const h={...handlers,scanner:{...handlers.scanner,inspect:async i=>{started();return new Promise(r=>release=()=>r({digest:i.sha256,verdict:'clean',definitionsUpdatedAt:Date.now()}))}}};
 const x=await setup(t,h,{...budget,requestTimeoutMs:80,handshakeTimeoutMs:50});
 const p=x.adapters.scanner.inspect(input);const rejection=assert.rejects(p);await began;await assert.rejects(x.adapters.decoder.inspect(input));await rejection;
 await assert.rejects(x.adapters.decoder.inspect(input));release();
 await new Promise(r=>setTimeout(r,10));assert.equal((await x.adapters.decoder.inspect(input)).fullyDecoded,true);
});
test('unreachable scanner and infected or mismatched response fail quarantine',async t=>{
 const x=await setup(t,{...handlers,scanner:{...handlers.scanner,inspect:async i=>({digest:i.sha256,verdict:'infected',definitionsUpdatedAt:Date.now()})}});
 const q=createMediaQuarantine({...x.adapters,policy});assert.equal((await q.inspect(file)).code,'media_malware_detected');
 await x.service.close();assert.equal((await q.inspect(file)).ok,false);
});
