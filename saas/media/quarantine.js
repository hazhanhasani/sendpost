import {createHash} from 'node:crypto';
const hash=b=>createHash('sha256').update(b).digest('hex');
const fail=code=>({ok:false,code});
const bounds={
 timeoutMs:30000,maxConcurrent:8,maxFileBytes:32*1024*1024,maxDefinitionAgeMs:7*86400000,
 maxPixels:50000000,maxDecodedPixels:10000000000,maxAudioSamples:10000000000,maxFrames:1000000,maxDurationMs:86400000,maxAudioChannels:8,maxSampleRate:192000,maxStreams:16,maxPages:2000,maxTextChars:2000000
};
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(x);
const kinds={'image/png':'image','image/jpeg':'image','image/webp':'image','audio/wav':'audio','audio/mpeg':'audio','video/mp4':'video','application/pdf':'document','text/plain':'document'};
const issued=new WeakSet();
function adapter(x){
 if(x==null)return null;
 if(!label(x.id)||!label(x.version)||typeof x.inspect!=='function')throw Error('invalid_media_validation_adapter');
 return Object.freeze({id:x.id,version:x.version,inspect:x.inspect.bind(x)});
}
function exactKeys(x,keys){return x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))}
function validMetadata(m,mime,p){
 const pixels=()=>int(m.width,1,p.maxPixels)&&int(m.height,1,p.maxPixels)&&m.width<=Math.floor(p.maxPixels/m.height);
 const dur=()=>int(m.durationMs,1,p.maxDurationMs);
 const audio=()=>int(m.channels,1,p.maxAudioChannels)&&int(m.sampleRate,1,p.maxSampleRate)&&m.durationMs/1000*m.channels*m.sampleRate<=p.maxAudioSamples;
 if(kinds[mime]==='image')return exactKeys(m,['width','height','frames'])&&pixels()&&int(m.frames,1,p.maxFrames)&&m.width*m.height<=Math.floor(p.maxDecodedPixels/m.frames);
 if(kinds[mime]==='audio')return exactKeys(m,['durationMs','channels','sampleRate','streams'])&&dur()&&audio()&&int(m.streams,1,p.maxStreams);
 if(kinds[mime]==='video')return exactKeys(m,['durationMs','width','height','frames','streams','audioChannels','sampleRate'])&&dur()&&pixels()&&int(m.frames,1,p.maxFrames)&&m.width*m.height<=Math.floor(p.maxDecodedPixels/m.frames)&&int(m.streams,1,p.maxStreams)&&int(m.audioChannels,0,p.maxAudioChannels)&&(m.audioChannels===0?m.sampleRate===0:int(m.sampleRate,1,p.maxSampleRate)&&m.durationMs/1000*m.audioChannels*m.sampleRate<=p.maxAudioSamples);
 if(mime==='application/pdf')return exactKeys(m,['pages'])&&int(m.pages,1,p.maxPages);
 return mime==='text/plain'&&exactKeys(m,['chars'])&&int(m.chars,1,p.maxTextChars);
}
/** Trusted server adapters only. Does not launch processes, fetch URLs or
 * classify a mocked scanner as a production-certified engine. */
export function createMediaQuarantine({scanner,decoder,policy,clock=()=>Date.now()}={}){
 if(!policy||Object.keys(policy).length!==Object.keys(bounds).length||Object.entries(bounds).some(([k,max])=>!int(policy[k],1,max))||typeof clock!=='function')throw Error('invalid_media_validation_policy');
 const p=Object.freeze({...policy}),s=adapter(scanner),d=adapter(decoder);let inFlight=0;
 const api={
  status(){return {scannerConfigured:!!s,decoderConfigured:!!d,productionCertified:false,inFlight,maxConcurrent:p.maxConcurrent}},
  async inspect(file){
   if(!s||!d)return fail('media_validation_unavailable');
   if(!file||!Buffer.isBuffer(file.bytes)||!Object.hasOwn(kinds,file.mime)||kinds[file.mime]!==file.kind||!int(file.bytes.length,1,p.maxFileBytes))return fail('invalid_media');
   if(inFlight>=p.maxConcurrent)return fail('media_validation_busy');
   const original=Buffer.from(file.bytes),digest=hash(original),controller=new AbortController();let timer;
   inFlight++;
   const inspect=async a=>{
    if(controller.signal.aborted)throw Error('aborted');
    const bytes=Buffer.from(original);const out=await a.inspect(Object.freeze({bytes,mime:file.mime,kind:file.kind,sha256:digest,signal:controller.signal,limits:p}));
    if(controller.signal.aborted||hash(bytes)!==digest||out?.digest!==digest)throw Error('invalid attestation');
    return out;
   };
   const task=(async()=>{
    try{
     let scan;try{scan=await inspect(s)}catch{return fail('media_scan_unavailable')}
     if(scan.verdict==='infected')return fail('media_malware_detected');
     const now=clock();
     if(scan.verdict!=='clean'||!Number.isSafeInteger(now)||!Number.isSafeInteger(scan.definitionsUpdatedAt)||scan.definitionsUpdatedAt>now||scan.definitionsUpdatedAt<now-p.maxDefinitionAgeMs)return fail('media_scan_unavailable');
     let decoded;try{decoded=await inspect(d)}catch{return fail('media_decode_unavailable')}
     if(decoded.mime!==file.mime||decoded.kind!==file.kind||decoded.fullyDecoded!==true||decoded.activeContent!==false||decoded.embeddedFiles!==false||decoded.privateMetadata!==false||decoded.trailingBytes!==false||!validMetadata(decoded.metadata,file.mime,p)||(file.mime==='text/plain'&&decoded.metadata.chars!==Array.from(new TextDecoder('utf-8',{fatal:true}).decode(original)).length))return fail('media_decode_rejected');
     // Do not leak raw metadata, hashes outside this trusted internal result,
     // scanner details, or raw provider errors to the customer.
     return {ok:true,digest,attestation:Object.freeze({scanner:s.id,scannerVersion:s.version,decoder:d.id,decoderVersion:d.version,definitionsUpdatedAt:new Date(scan.definitionsUpdatedAt).toISOString(),validatedAt:new Date(clock()).toISOString()})};
    }catch{return fail('media_validation_unavailable')}
   })();
   // If a non-cooperative adapter times out, preserve the permit until its
   // promise settles. A production adapter must kill/reap its sandboxed worker.
   task.finally(()=>{inFlight--}).catch(()=>{});
   const deadline=new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(fail('media_validation_timeout'))},p.timeoutMs)});
   try{return await Promise.race([task,deadline])}finally{clearTimeout(timer)}
  }
 };
 issued.add(api);return Object.freeze(api);
}
export async function inspectQuarantined(gate,file){
 if(!issued.has(gate))return fail('media_validation_unavailable');
 const r=await gate.inspect(file);
 return r.ok&&r.digest!==hash(file.bytes)?fail('media_validation_unavailable'):r;
}
