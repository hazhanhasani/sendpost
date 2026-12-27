import {lstat,realpath,statfs,open} from 'node:fs/promises';
const ROOT='/var/lib/sendpost/media', UID=10001, MAX_MOUNTINFO=262144;
const dirs=['/','/var','/var/lib','/var/lib/sendpost',ROOT];
const positive=n=>Number.isSafeInteger(n)&&n>0;
const unavailable=state=>({state});
async function mountinfo(){
 const f=await open('/proc/self/mountinfo','r');
 try{const b=Buffer.alloc(MAX_MOUNTINFO+1);let n=0;while(n<b.length){const r=await f.read(b,n,b.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead}if(n>MAX_MOUNTINFO)throw Error('mountinfo_size');return b.subarray(0,n).toString('utf8')}
 finally{await f.close()}
}
/** Fixed path only; no source device, mount paths or raw mount data are returned. */
function mountState(text){
 if(typeof text!=='string'||text.length>MAX_MOUNTINFO)return 'unavailable';
 const exact=[];
 for(const line of text.split('\n')){
  const parts=line.split(' ');if(parts[4]===ROOT)exact.push(parts);
 }
 if(exact.length!==1)return exact.length?'ambiguous_mount':'dedicated_mount_missing';
 const p=exact[0],flags=new Set((p[5]||'').split(','));
 if(!p.includes('-')||!['rw','nodev','nosuid','noexec'].every(x=>flags.has(x))||flags.has('ro'))return 'unsafe_mount_options';
 return 'observable';
}
/** Internal-only read-only launch evidence. Never creates directories or files,
 * scans bytes, reads keys, invokes commands or makes provider/network calls.
 * Fixture adapters are server code, not request-controlled configuration. */
export async function inspectMediaLaunchReadiness({maxDiskBytes,minFreeBytes,gate,io={lstat,realpath,statfs,mountinfo}}={}){
 let volume=unavailable('unavailable'),capacity=unavailable('unconfigured');
 try{
  // Reject symlink path components and writable parents. The dedicated service
  // UID owns the mount root; ancestors are not writable by unrelated users.
  for(const path of dirs){
   const s=await io.lstat(path);
   if(!s.isDirectory()||s.isSymbolicLink()||(path===ROOT?(s.uid!==UID||(s.mode&0o7777)!==0o700):((s.mode&0o022)!==0||![0,UID].includes(s.uid))))throw Error('unsafe');
  }
  if(await io.realpath(ROOT)!==ROOT)throw Error('unsafe');
  const state=mountState(await io.mountinfo());
  volume={state};
  if(state==='observable'){
   if(!positive(maxDiskBytes)||!positive(minFreeBytes))capacity=unavailable('unconfigured');
   else{
    const fs=await io.statfs(ROOT,{bigint:true});
    const free=fs.bavail*fs.bsize,total=fs.blocks*fs.bsize;
    if(typeof free!=='bigint'||typeof total!=='bigint'||free<0n||total<=0n||free>total)capacity=unavailable('unavailable');
    else capacity={state:free>BigInt(minFreeBytes)&&BigInt(maxDiskBytes)<=total?'reserve_observed':'insufficient_capacity'};
   }
  }
 }catch(e){if(e?.message==='unsafe')volume=unavailable('unsafe_permissions');else if(e?.code==='ENOENT')volume=unavailable('volume_unavailable');else if(volume.state!=='observable')volume=unavailable('unavailable');else capacity=unavailable('unavailable')}
 let status=null;try{status=typeof gate?.status==='function'?gate.status():null}catch{}
 const scanner={state:status?.scannerConfigured===true?'configured_unvalidated':'unsupported'};
 const decoder={state:status?.decoderConfigured===true?'configured_unvalidated':'unsupported'};
 return {scope:'commercial_media_container',volume,capacity,scanner,decoder,backupRestore:{state:'production_unverified'},admissionEnabled:false,productionReady:false};
}
