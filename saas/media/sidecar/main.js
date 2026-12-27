import {readFile,lstat,realpath} from 'node:fs/promises';
import {createMediaQuarantine} from '../quarantine.js';
import {createMediaSidecarServer} from './protocol.js';
import {createDockerMediaHandlers} from './engine.js';
const SOCKET='/run/sendpost-media/scanner.sock',SECRET='/run/secrets/sendpost_media_hmac';
async function start(){
 if(process.env.SENDPOST_MEDIA_SIDECAR_STAGING!=='1')throw Error('sidecar_staging_disabled');
 const policy=JSON.parse(process.env.SENDPOST_MEDIA_POLICY_JSON??'null');createMediaQuarantine({policy});
 if(policy.maxConcurrent!==1)throw Error('sidecar_concurrency');
 const config=JSON.parse(process.env.SENDPOST_MEDIA_SOCKET_BUDGET_JSON??'null');
 if(!config||config.maxFileBytes!==policy.maxFileBytes||config.requestTimeoutMs>policy.timeoutMs)throw Error('sidecar_budget');
 const dir=await lstat('/run/sendpost-media');
 if(!dir.isDirectory()||dir.isSymbolicLink()||dir.uid!==65534||dir.gid!==57051||(dir.mode&0o777)!==0o750||await realpath('/run/sendpost-media')!=='/run/sendpost-media')throw Error('sidecar_socket_volume');
 const secret=await lstat(SECRET);if(!secret.isFile()||secret.isSymbolicLink()||secret.size!==32||secret.gid!==57051||secret.uid!==0||(secret.mode&0o777)!==0o440||await realpath(SECRET)!==SECRET)throw Error('sidecar_secret_permissions');
 const key=await readFile(SECRET);const versions=JSON.parse(await readFile('/app/versions.json','utf8'));
 const handlers=await createDockerMediaHandlers({scannerVersion:versions.clamav,decoderVersion:versions.ffmpeg,timeoutMs:config.requestTimeoutMs,maxDefinitionAgeMs:policy.maxDefinitionAgeMs});
 const service=await createMediaSidecarServer({socketPath:SOCKET,key,handlers,budget:config,policy});key.fill(0);
 console.log('Media sidecar staging listener ready; no public admission, productionCertified=false');
 for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>{service.close().catch(()=>{process.exitCode=1})});
}
start().catch(()=>{console.error('Media sidecar startup refused. Check isolation, socket ownership, secret permissions, policies and stock tools.');process.exitCode=1});
