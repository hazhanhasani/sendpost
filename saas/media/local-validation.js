import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
const MAX=32*1024*1024,MAX_RAW=16*1024*1024;
const hash=b=>createHash('sha256').update(b).digest('hex');
const valid=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const no=()=>{throw Error('local_media_validation_rejected')};
const good=(b,p)=>Buffer.isBuffer(b)&&valid(b.length,1,Math.min(MAX,p?.maxFileBytes??0));
function crc32(b){let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^0xffffffff)>>>0}
function png(b,p){
 if(!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))no();
 let offset=8,hdr=null,ended=false,parts=[],n=0;
 while(offset+12<=b.length){
  const length=b.readUInt32BE(offset),end=offset+12+length;if(end>b.length||++n>1024)no();
  const type=b.toString('ascii',offset+4,offset+8),data=b.subarray(offset+8,end-4);
  if(crc32(b.subarray(offset+4,end-4))!==b.readUInt32BE(end-4))no();
  if(type==='IHDR'){if(hdr||offset!==8||length!==13)no();hdr=data}
  else if(type==='IDAT'){if(!hdr||ended||!length)no();parts.push(data)}
  else if(type==='IEND'){if(length||!parts.length||end!==b.length)no();ended=true;offset=end;break}
  else no(); // reject every metadata/ancillary/animation/unknown chunk
  offset=end;
 }
 if(!hdr||!ended||offset!==b.length||hdr[8]!==8||![2,6].includes(hdr[9])||hdr[10]!==0||hdr[11]!==0||hdr[12]!==0)no();
 const width=hdr.readUInt32BE(0),height=hdr.readUInt32BE(4);
 if(!valid(width,1,p.maxPixels)||!valid(height,1,p.maxPixels)||width>Math.floor(Math.min(p.maxPixels,p.maxDecodedPixels)/height)||p.maxFrames<1)no();
 const stride=1+width*(hdr[9]===2?3:4),rawLength=stride*height;
 if(!valid(rawLength,1,MAX_RAW))no();
 const compressed=Buffer.concat(parts);
 // Bounded exact inflate proves no trailing zlib stream or hidden data and
 // filters are valid. Real ffmpeg full decode is still required below.
 let raw;try{raw=inflateSync(compressed,{maxOutputLength:rawLength,info:true})}catch{no()}
 if(raw.buffer.length!==rawLength||raw.engine.bytesWritten!==compressed.length)no();
 for(let i=0;i<rawLength;i+=stride)if(raw.buffer[i]>4)no();
 return {width,height,frames:1};
}
function wav(b,p){
 if(b.length<46||b.toString('ascii',0,4)!=='RIFF'||b.readUInt32LE(4)!==b.length-8||b.toString('ascii',8,16)!=='WAVEfmt '||b.readUInt32LE(16)!==16||b.readUInt16LE(20)!==1||b.readUInt16LE(34)!==16||b.toString('ascii',36,40)!=='data'||b.readUInt32LE(40)!==b.length-44)no();
 const channels=b.readUInt16LE(22),sampleRate=b.readUInt32LE(24),align=channels*2,bytes=b.length-44;
 if(!valid(channels,1,p.maxAudioChannels)||!valid(sampleRate,1,p.maxSampleRate)||b.readUInt16LE(32)!==align||b.readUInt32LE(28)!==sampleRate*align||bytes%align||bytes/2>p.maxAudioSamples||p.maxStreams<1)no();
 const durationMs=Math.ceil(bytes/align/sampleRate*1000);if(!valid(durationMs,1,p.maxDurationMs))no();
 return {durationMs,channels,sampleRate,streams:1};
}
export function inspectLocalStructure(bytes,mime,p){
 if(!good(bytes,p))no();
 if(mime==='image/png')return png(bytes,p);
 if(mime==='audio/wav')return wav(bytes,p);
 if(mime==='text/plain'){let s;try{s=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{no()}
  const chars=Array.from(s).length;if(!s.trim()||!valid(chars,1,p.maxTextChars)||/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s))no();return {chars}
 }
 no(); // JPEG/WebP/MP3/MP4/PDF intentionally unsupported until safe full parsers
}
export function decoderArguments(mime){
 const [format,map]=mime==='image/png'?['png_pipe','0:v:0']:mime==='audio/wav'?['wav','0:a:0']:[null,null];
 if(!format)no();
 return ['-nostdin','-hide_banner','-v','error','-xerror','-err_detect','explode','-threads','1','-protocol_whitelist','file,pipe','-f',format,'-i','/input.bin','-map',map,'-f','null','-'];
}
const versionLabel=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._+-]{0,62}$/.test(x);
export function parseClamVersion(stdout,expected){
 if(!versionLabel(expected)||typeof stdout!=='string')no();
 const m=/^ClamAV ([A-Za-z0-9._+-]+)\/([1-9][0-9]*)\/((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) +[0-9]{1,2} [0-9]{2}:[0-9]{2}:[0-9]{2} [0-9]{4})\s*$/.exec(stdout);
 if(!m||m[1]!==expected)no();const epoch=Date.parse(m[3]+' UTC');if(!Number.isFinite(epoch))no();return epoch;
}

/** Fixed scanner argv and strict verdict parser are shared with the separate
 * disposable Docker-native fixture certification; production stays bwrap-only. */
export function scannerArguments(){return ['--database=/var/lib/clamav','--stdout','--no-summary','--alert-exceeds-max=yes','--alert-encrypted=yes','--max-filesize='+MAX,'--max-scansize='+MAX,'--max-files=100','--max-recursion=8','/input.bin']}
export function parseClamVerdict({code,stdout,stderr}){
 if(typeof stdout!=='string'||typeof stderr!=='string'||stderr.trim())no();
 if(code===0&&stdout.trim()==='/input.bin: OK')return 'clean';
 if(code===1&&/^\/input\.bin: [^\r\n]+ FOUND\s*$/.test(stdout))return 'infected';
 no();
}

const fixed={clam:'/usr/bin/clamscan',ffmpeg:'/usr/bin/ffmpeg'};
async function requireStockDefinitions(){
 let root;try{root=await lstat('/var/lib/clamav')}catch{throw Error('local_media_definitions_unavailable')}if(!root.isDirectory()||root.isSymbolicLink()||(root.mode&0o002)!==0)no();
 // Signed stock daily CVD/CLD and main database must be available; process'
 // actual version/daily timestamp still validated inside sandbox.
 for(const stem of ['daily','main']){
  let found=false;for(const ext of ['cvd','cld']){try{const st=await lstat('/var/lib/clamav/'+stem+'.'+ext);if(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&(st.mode&0o002)===0)found=true}catch(e){if(e.code!=='ENOENT')throw e}}
  if(!found)no();
 }
}
function command(tool,args,file,budget){
 if(!Object.hasOwn(fixed,tool))no();
 const p=['--as='+budget.memoryBytes,'--cpu='+budget.cpuSeconds,'--fsize='+MAX,'--nofile=64','--core=0','--','/usr/bin/bwrap','--unshare-all','--die-with-parent','--cap-drop','ALL','--clearenv','--setenv','PATH','/usr/bin','--setenv','LC_ALL','C','--setenv','TZ','UTC','--setenv','HOME','/tmp','--ro-bind','/usr','/usr','--ro-bind','/lib','/lib','--ro-bind-try','/lib64','/lib64','--proc','/proc','--dev','/dev','--size',String(MAX),'--tmpfs','/tmp','--chdir','/tmp'];
 if(tool==='clam')p.push('--ro-bind','/var/lib/clamav','/var/lib/clamav');
 if(file)p.push('--ro-bind',file,'/input.bin');
 p.push('--',fixed[tool],...args);return p;
}
// All child processes use the same fixed executable and private namespace;
// no untrusted argument enters argv (except internally generated temp path).
async function run(tool,args,file,budget,signal){
 if(signal?.aborted)no();
 const argv=command(tool,args,file,budget);
 return new Promise((resolve,reject)=>{
  let child,out=[],err=[],bytes=0,timer,failed=false,closed=false;
  const abort=()=>{failed=true;if(child?.pid)try{process.kill(-child.pid,'SIGKILL')}catch{try{child.kill('SIGKILL')}catch{}}};
  const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort)};
  try{child=spawn('/usr/bin/prlimit',argv,{shell:false,detached:true,stdio:['ignore','pipe','pipe'],env:{PATH:'/usr/bin',LC_ALL:'C',TZ:'UTC'},cwd:'/tmp'})}catch{reject(Error('local_media_tool_unavailable'));return}
  const collect=target=>chunk=>{bytes+=chunk.length;if(bytes>budget.maxOutputBytes){abort();return}if(!failed)target.push(chunk)};
  child.stdout.on('data',collect(out));child.stderr.on('data',collect(err));child.on('error',()=>{failed=true});child.on('close',(code,term)=>{
   if(closed)return;closed=true;cleanup();
   if(failed||term||!Number.isInteger(code)){reject(Error('local_media_tool_unavailable'));return}
   resolve({code,stdout:Buffer.concat(out).toString('utf8'),stderr:Buffer.concat(err).toString('utf8')});
  });
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  timer=setTimeout(abort,budget.timeoutMs);
 });
}
async function withFile(bytes,fn){
 const root=await mkdtemp('/tmp/sendpost-media-inspect-');try{const file=join(root,'input.bin');await writeFile(file,bytes,{flag:'wx',mode:0o600});return await fn(file)}finally{await rm(root,{recursive:true,force:true})}
}
const versionSafe=x=>x.replaceAll('+','-');
/** No injected executable, command, path, runtime network or sandbox bypass.
 * Caller must supply pinned installed distro versions and explicit resource caps.
 * Unsupported environments fail closed; this does not certify production. */
export function createLocalMediaAdapters({scannerVersion,decoderVersion,timeoutMs,memoryBytes,cpuSeconds,maxOutputBytes}={}){
 if(!versionLabel(scannerVersion)||!versionLabel(decoderVersion)||!valid(timeoutMs,1,30000)||!valid(memoryBytes,64*1024*1024,4*1024*1024*1024)||!valid(cpuSeconds,1,30)||!valid(maxOutputBytes,1024,262144))throw Error('invalid_local_media_budget');
 const budget=Object.freeze({timeoutMs,memoryBytes,cpuSeconds,maxOutputBytes});
 const scanner={
  id:'local-clamav',version:versionSafe(scannerVersion),
  async inspect({bytes,sha256,signal,limits}={}){
   if(!good(bytes,limits)||!valid(limits.maxDefinitionAgeMs,1,7*86400000)||sha256!==hash(bytes)||signal?.aborted)no();
   await requireStockDefinitions();
   const v=await run('clam',['--version'],null,budget,signal);
   if(v.code!==0||v.stderr.trim())no();
   const definitionsUpdatedAt=parseClamVersion(v.stdout,scannerVersion),now=Date.now();
   if(definitionsUpdatedAt>now||definitionsUpdatedAt<now-limits.maxDefinitionAgeMs)no();
   return withFile(bytes,async file=>{
    const verdict=await run('clam',scannerArguments(),file,budget,signal);
    // Verify same database version before/after scan; operators must update
    // stock definitions atomically outside requests, no runtime updater.
    const after=await run('clam',['--version'],null,budget,signal);
    if(after.code!==0||after.stderr.trim()||after.stdout!==v.stdout||verdict.stderr.trim())no();
    return {verdict:parseClamVerdict(verdict),digest:sha256,definitionsUpdatedAt};
   });
  }
 };
 const decoder={
  id:'local-strict-ffmpeg',version:versionSafe(decoderVersion),
  async inspect({bytes,mime,kind,sha256,signal,limits}={}){
   if(!good(bytes,limits)||sha256!==hash(bytes)||signal?.aborted)no();
   const metadata=inspectLocalStructure(bytes,mime,limits);
   if((mime==='image/png'&&kind!=='image')||(mime==='audio/wav'&&kind!=='audio')||(mime==='text/plain'&&kind!=='document'))no();
   const v=await run('ffmpeg',['-version'],null,budget,signal);
   if(v.code!==0||v.stderr.trim()||v.stdout.split('\n')[0].split(' ')[2]!==decoderVersion)no();
   if(mime!=='text/plain'){
    await withFile(bytes,async file=>{const r=await run('ffmpeg',decoderArguments(mime),file,budget,signal);if(r.code!==0||r.stdout.trim()||r.stderr.trim())no()});
   }
   return {digest:sha256,mime,kind,fullyDecoded:true,activeContent:false,embeddedFiles:false,privateMetadata:false,trailingBytes:false,metadata};
  }
 };
 return Object.freeze({scanner:Object.freeze(scanner),decoder:Object.freeze(decoder),supportedMimes:Object.freeze(['image/png','audio/wav','text/plain']),productionCertified:false});
}
