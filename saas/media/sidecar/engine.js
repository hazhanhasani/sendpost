import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,lstat,mkdtemp,writeFile,rm,realpath} from 'node:fs/promises';
import {networkInterfaces} from 'node:os';
import {join} from 'node:path';
import {inspectLocalStructure,decoderArguments,scannerArguments,parseClamVersion,parseClamVerdict} from '../local-validation.js';
const error=()=>new Error('media_engine_unavailable');
const hash=b=>createHash('sha256').update(b).digest('hex');
const valid=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const version=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._+-]{0,62}$/.test(x);
const safe=x=>x.replaceAll('+','-');
const FIXED={clam:'/usr/bin/clamscan',decode:'/usr/bin/ffmpeg'};
/** Refuse to run real child engines outside the isolated container boundary.
 * Host-side Compose/Docker inspection is still necessary to verify mounts. */
export async function assertMediaContainer(){
 if(process.getuid()!==65534||process.getgid()!==57051||Object.keys(networkInterfaces()).some(n=>n!=='lo'))throw error();
 const proc=await readFile('/proc/self/status','utf8');
 if(!/^CapEff:\s*0+$/m.test(proc)||!/^NoNewPrivs:\s*1$/m.test(proc))throw error();
 const mount=await readFile('/proc/self/mountinfo','utf8');const root=mount.split('\n').map(l=>l.split(' ')).find(x=>x[4]==='/');
 if(!root||!root[5].split(',').includes('ro'))throw error();
 const cg=async n=>(await readFile('/sys/fs/cgroup/'+n,'utf8')).trim();
 const [quota,period]=(await cg('cpu.max')).split(' ').map(Number);
 if(await cg('memory.max')!=='1610612736'||await cg('memory.swap.max')!=='0'||await cg('pids.max')!=='64'||quota/period!==1)throw error();
 for(const path of ['/var/run/docker.sock','/run/docker.sock','/var/lib/sendpost/media']){try{await lstat(path);throw error()}catch(e){if(e.code!=='ENOENT')throw e}}
 return true;
}
async function stock(){
 const root=await lstat('/var/lib/clamav');
 if(!root.isDirectory()||root.isSymbolicLink()||(root.mode&0o002)!==0||await realpath('/var/lib/clamav')!=='/var/lib/clamav')throw error();
 for(const stem of ['daily','main']){let found=false;for(const ext of ['cvd','cld']){try{const st=await lstat('/var/lib/clamav/'+stem+'.'+ext);if(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&(st.mode&0o002)===0)found=true}catch(e){if(e.code!=='ENOENT')throw e}}if(!found)throw error()}
}
async function run(tool,args,signal,timeoutMs){
 if(!Object.hasOwn(FIXED,tool)||signal?.aborted)throw error();
 return new Promise((resolve,reject)=>{
  let child,out=[],err=[],bytes=0,timer,failed=false;
  const abort=()=>{failed=true;if(child?.pid)try{process.kill(-child.pid,'SIGKILL')}catch{try{child.kill('SIGKILL')}catch{}}};
  try{child=spawn(FIXED[tool],args,{shell:false,detached:true,stdio:['ignore','pipe','pipe'],env:{PATH:'/usr/bin',LC_ALL:'C',TZ:'UTC',HOME:'/tmp'},cwd:'/tmp'})}catch{reject(error());return}
  const collect=target=>chunk=>{bytes+=chunk.length;if(bytes>65536){abort();return}if(!failed)target.push(chunk)};
  child.stdout.on('data',collect(out));child.stderr.on('data',collect(err));child.on('error',()=>{failed=true});
  child.once('close',(code,term)=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);if(failed||term||!Number.isInteger(code)){reject(error());return}resolve({code,stdout:Buffer.concat(out).toString('utf8'),stderr:Buffer.concat(err).toString('utf8')})});
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();timer=setTimeout(abort,timeoutMs);
 });
}
async function withFile(bytes,fn){const dir=await mkdtemp('/tmp/sendpost-media-engine-');try{const path=join(dir,'input.bin');await writeFile(path,bytes,{flag:'wx',mode:0o600});return await fn(path)}finally{await rm(dir,{recursive:true,force:true})}}
function validate(i){if(!i||!Buffer.isBuffer(i.bytes)||!valid(i.bytes.length,1,Math.min(32*1024*1024,i.limits?.maxFileBytes??0))||hash(i.bytes)!==i.sha256||i.signal?.aborted)throw error()}
export async function createDockerMediaHandlers({scannerVersion,decoderVersion,timeoutMs,maxDefinitionAgeMs}={}){
 if(!version(scannerVersion)||!version(decoderVersion)||!valid(timeoutMs,1,30000)||!valid(maxDefinitionAgeMs,1,7*86400000))throw error();await assertMediaContainer();await stock();
 const cv=await run('clam',['--version'],null,timeoutMs),fv=await run('decode',['-version'],null,timeoutMs);
 if(cv.code!==0||cv.stderr.trim()||fv.code!==0||fv.stderr.trim()||fv.stdout.split('\n')[0].split(' ')[2]!==decoderVersion)throw error();
 const initialDate=parseClamVersion(cv.stdout,scannerVersion),now=Date.now();if(initialDate>now||initialDate<now-maxDefinitionAgeMs)throw error();
 return Object.freeze({
  scanner:Object.freeze({id:'local-clamav',version:safe(scannerVersion),async inspect(i){
   validate(i);await stock();
   if(!valid(i.limits.maxDefinitionAgeMs,1,7*86400000))throw error();
   const v=await run('clam',['--version'],i.signal,timeoutMs);
   if(v.code!==0||v.stderr.trim())throw error();const definitionsUpdatedAt=parseClamVersion(v.stdout,scannerVersion),now=Date.now();
   if(definitionsUpdatedAt>now||definitionsUpdatedAt<now-i.limits.maxDefinitionAgeMs)throw error();
   return withFile(i.bytes,async file=>{
    const verdict=await run('clam',scannerArguments().map(x=>x==='/input.bin'?file:x),i.signal,timeoutMs);
    const after=await run('clam',['--version'],i.signal,timeoutMs);
    if(after.code!==0||after.stderr.trim()||after.stdout!==v.stdout)throw error();
    return {digest:i.sha256,definitionsUpdatedAt,verdict:parseClamVerdict({...verdict,stdout:verdict.stdout.replaceAll(file,'/input.bin')})};
   });
  }}),
  decoder:Object.freeze({id:'local-strict-ffmpeg',version:safe(decoderVersion),async inspect(i){
   validate(i);const metadata=inspectLocalStructure(i.bytes,i.mime,i.limits);
   if((i.mime==='image/png'&&i.kind!=='image')||(i.mime==='audio/wav'&&i.kind!=='audio')||(i.mime==='text/plain'&&i.kind!=='document'))throw error();
   const v=await run('decode',['-version'],i.signal,timeoutMs);
   if(v.code!==0||v.stderr.trim()||v.stdout.split('\n')[0].split(' ')[2]!==decoderVersion)throw error();
   if(i.mime!=='text/plain')await withFile(i.bytes,async file=>{const r=await run('decode',decoderArguments(i.mime).map(x=>x==='/input.bin'?file:x),i.signal,timeoutMs);if(r.code!==0||r.stdout.trim()||r.stderr.trim())throw error()});
   return {digest:i.sha256,mime:i.mime,kind:i.kind,fullyDecoded:true,activeContent:false,embeddedFiles:false,privateMetadata:false,trailingBytes:false,metadata};
  }})
 });
}
