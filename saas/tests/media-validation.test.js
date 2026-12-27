import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createMediaQuarantine} from '../media/quarantine.js';
const now=Date.now(),hash=b=>createHash('sha256').update(b).digest('hex');
const policy={timeoutMs:100,maxConcurrent:1,maxFileBytes:1024,maxDefinitionAgeMs:3600000,maxPixels:1000,maxDecodedPixels:10000,maxAudioSamples:1000000,maxFrames:2,maxDurationMs:5000,maxAudioChannels:2,maxSampleRate:48000,maxStreams:2,maxPages:2,maxTextChars:1000};
const bytes=Buffer.from('synthetic customer input'),file={bytes,mime:'text/plain',kind:'document'};
const clean=async ({bytes})=>({verdict:'clean',digest:hash(bytes),definitionsUpdatedAt:now});
const decode=async ({bytes,mime,kind})=>({digest:hash(bytes),mime,kind,fullyDecoded:true,activeContent:false,embeddedFiles:false,privateMetadata:false,trailingBytes:false,metadata:{chars:bytes.toString('utf8').length}});
const gate=(scanner=clean,decoder=decode,extra={})=>createMediaQuarantine({scanner:{id:'fixture-scan',version:'1',inspect:scanner},decoder:{id:'fixture-decode',version:'1',inspect:decoder},policy,clock:()=>now,...extra});
test('clean scanner and full decoder bind result to exact bytes; no raw metadata returned',async()=>{
 const q=gate(),r=await q.inspect(file);assert.equal(r.ok,true);assert.equal(r.digest,hash(bytes));assert.equal(r.attestation.scanner,'fixture-scan');assert.equal(r.attestation.decoder,'fixture-decode');assert.equal(r.attestation.digest,undefined);assert.equal(r.attestation.metadata,undefined);assert.equal(q.status().productionCertified,false);
});
test('absent scanner, stale definitions, mismatch, indeterminate or detected malware all fail closed',async()=>{
 for(const scanner of [async()=>({verdict:'infected',digest:hash(bytes),definitionsUpdatedAt:now}),async()=>({verdict:'unknown'}),async()=>({verdict:'clean',digest:'wrong',definitionsUpdatedAt:now}),async()=>({verdict:'clean',digest:hash(bytes),definitionsUpdatedAt:now-7200000}),async()=>{throw Error('private path /secret')}]){let called=0;const r=await gate(scanner,async i=>{called++;return decode(i)}).inspect(file);assert.equal(r.ok,false);assert.equal(called,0);assert.ok(!JSON.stringify(r).includes('secret'))}
 assert.equal((await createMediaQuarantine({policy,clock:()=>now}).inspect(file)).code,'media_validation_unavailable');
});
test('decoder rejects wrong MIME, partial, active, attachments, private tags, trailing bytes',async()=>{
 for(const patch of [{mime:'application/pdf'},{fullyDecoded:false},{activeContent:true},{embeddedFiles:true},{privateMetadata:true},{trailingBytes:true},{digest:'wrong'},{metadata:{chars:1001}}])assert.equal((await gate(clean,async i=>({...await decode(i),...patch})).inspect(file)).ok,false);
});
test('typed metadata bounds reject decompression bomb and overlong media',async()=>{
 const cases=[['image/png','image',{width:100,height:100,frames:1}],['image/png','image',{width:10,height:10,frames:3}],['audio/wav','audio',{durationMs:6000,channels:2,sampleRate:48000,streams:1}],['video/mp4','video',{durationMs:1000,width:20,height:20,frames:3,streams:3,audioChannels:2,sampleRate:48000}],['application/pdf','document',{pages:3}]];
 for(const [mime,kind,metadata] of cases)assert.equal((await gate(clean,async i=>({...await decode(i),metadata})).inspect({...file,mime,kind})).ok,false);
 const good=await gate(clean,async i=>({...await decode(i),metadata:{width:10,height:10,frames:1}})).inspect({...file,mime:'image/png',kind:'image'});assert.equal(good.ok,true);
});
test('timeout preserves concurrency permit until abandoned adapter settles',async()=>{
 let release,signal;const q=gate(i=>{signal=i.signal;return new Promise(r=>{release=r})},decode,{policy:{...policy,timeoutMs:20}});const r=await q.inspect(file);assert.equal(r.code,'media_validation_timeout');assert.equal(signal.aborted,true);assert.equal((await q.inspect(file)).code,'media_validation_busy');release({verdict:'clean',digest:hash(bytes),definitionsUpdatedAt:now});await new Promise(r=>setImmediate(r));assert.equal(q.status().inFlight,0);
});
test('scanner mutation never changes original bytes and is rejected',async()=>{
 const copy=Buffer.from(bytes);const result=await gate(async i=>{i.bytes[0]^=1;return clean(i)}).inspect({...file,bytes:copy});assert.equal(result.ok,false);assert.deepEqual(copy,bytes);
});
test('policy, adapter identity and untrusted input bounds validated',async()=>{
 assert.throws(()=>createMediaQuarantine({policy:{...policy,maxConcurrent:0}}));
 assert.throws(()=>gate(clean,decode,{scanner:{id:'https://example.test/scan',version:'1',inspect:clean}}));
 assert.equal((await gate().inspect({...file,bytes:Buffer.alloc(1025)})).ok,false);
 assert.equal((await gate().inspect({...file,mime:'text/html'})).ok,false);
});
