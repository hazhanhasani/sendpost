import {inspectQuarantined} from './quarantine.js';
import {createCipheriv,createDecipheriv,createHmac,hkdfSync,randomBytes,randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat,realpath,readdir,open,link,unlink,statfs} from 'node:fs/promises';
import {isAbsolute,normalize,join} from 'node:path';

const MAX_FILE=32*1024*1024; // security/memory bound; commercial limits must be lower/equal
const MAGIC=Buffer.from('SPM1'), OVERHEAD=32;
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const assetId=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const scopeOK=x=>x&&validId(x.tenantId)&&(validId(x.channelId)||typeof x.channelId==='string'&&/^-100[0-9]{5,13}$/.test(x.channelId))&&typeof x.actorId==='string'&&/^[1-9][0-9]{0,15}$/.test(x.actorId);
const bounded=(x,n)=>typeof x==='string'&&x===x.trim()&&x.length>0&&Array.from(x).length<=n&&!/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(x);
const rightsSet=new Set(['owner_provided','permission_granted','license_verified']);
const positive=x=>Number.isSafeInteger(x)&&x>0;
const validLimits=x=>x&&positive(x.maxFileBytes)&&x.maxFileBytes<=MAX_FILE&&positive(x.maxTenantBytes)&&positive(x.maxTenantAssets)&&x.maxTenantAssets<=1000;
const fail=code=>({ok:false,code});
const mimeTypes={
 'image/png':['image',['png']], 'image/jpeg':['image',['jpg','jpeg']], 'image/webp':['image',['webp']],
 'audio/wav':['audio',['wav']], 'audio/mpeg':['audio',['mp3']], 'video/mp4':['video',['mp4']],
 'application/pdf':['document',['pdf']], 'text/plain':['document',['txt']]
};
const starts=(b,s)=>b.subarray(0,s.length).equals(Buffer.from(s));
function match(b,m){
 switch(m){
 case 'image/png':return b.length>=45&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&b.readUInt32BE(8)===13&&b.toString('ascii',12,16)==='IHDR'&&b.readUInt32BE(16)>0&&b.readUInt32BE(20)>0&&b.subarray(-12,-4).equals(Buffer.from([0,0,0,0,73,69,78,68]));
 case 'image/jpeg':return b.length>=8&&b[0]===255&&b[1]===216&&b[2]===255&&b.at(-2)===255&&b.at(-1)===217;
 case 'image/webp':return b.length>=20&&starts(b,'RIFF')&&b.readUInt32LE(4)===b.length-8&&b.toString('ascii',8,12)==='WEBP'&&['VP8 ','VP8L','VP8X'].includes(b.toString('ascii',12,16));
 case 'audio/wav':return b.length>=44&&starts(b,'RIFF')&&b.readUInt32LE(4)===b.length-8&&b.toString('ascii',8,12)==='WAVE'&&b.toString('ascii',12,16)==='fmt ';
 case 'audio/mpeg':{
  let i=0;if(starts(b,'ID3')){if(b.length<14||b[3]<2||b[3]>4||b.subarray(6,10).some(x=>x>127))return false;i=10+(b[6]<<21)+(b[7]<<14)+(b[8]<<7)+b[9];}
  return i+4<=b.length&&b[i]===255&&(b[i+1]&0xe0)===0xe0&&(b[i+1]&0x06)!==0&&(b[i+2]&0xf0)!==0&&(b[i+2]&0xf0)!==0xf0;
 }
 case 'video/mp4':return b.length>=16&&b.toString('ascii',4,8)==='ftyp'&&b.readUInt32BE(0)>=16&&b.readUInt32BE(0)<=b.length&&['isom','iso2','mp41','mp42','avc1','M4V '].includes(b.toString('ascii',8,12));
 case 'application/pdf':return b.length>=16&&/^%PDF-[12]\.\d/.test(b.toString('ascii',0,8))&&/%%EOF\s*$/.test(b.subarray(-128).toString('ascii'));
 case 'text/plain':try{const s=new TextDecoder('utf-8',{fatal:true}).decode(b);return !!s.trim()&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f<>]/u.test(s)}catch{return false}
 default:return false;
 }
}
export function validateMedia(i,limits){
 if(!validLimits(limits)||!scopeOK(i)||i.consent!==true||!rightsSet.has(i.rights)||!bounded(i.evidence,400)||!Buffer.isBuffer(i.bytes)||i.bytes.length<1||i.bytes.length>limits.maxFileBytes||!bounded(i.filename,180)||/[\\/:\u0000]/u.test(i.filename)||i.filename.startsWith('.')||!Object.hasOwn(mimeTypes,i.mime))throw Error('invalid_media');
 const [kind,extensions]=mimeTypes[i.mime];
 if(!extensions.includes(i.filename.split('.').at(-1).toLowerCase())||!match(i.bytes,i.mime))throw Error('invalid_media');
 return {bytes:Buffer.from(i.bytes),mime:i.mime,kind,filename:i.filename,rights:i.rights,evidence:i.evidence,size:i.bytes.length};
}
const aad=r=>Buffer.from(JSON.stringify(['sendpost-media/v1',r.tenantId,r.channelId,r.id,r.mime,r.size]));
/** Storage must be a dedicated private directory owned by the service uid,
 * on an encrypted/backed-up disk. No paths or raw keys enter user payloads. */
export async function createPrivateMediaStorage({root,masterKey,maxDiskBytes,minFreeBytes}={}){
 if(typeof root!=='string'||!isAbsolute(root)||normalize(root)!==root||root==='/'||!Buffer.isBuffer(masterKey)||masterKey.length!==32||!positive(maxDiskBytes)||!Number.isSafeInteger(minFreeBytes)||minFreeBytes<0)throw Error('invalid_media_storage');
 const key=Buffer.from(hkdfSync('sha256',masterKey,Buffer.alloc(0),'sendpost-media/encrypt/v1',32));
 const digestKey=Buffer.from(hkdfSync('sha256',masterKey,Buffer.alloc(0),'sendpost-media/dedup/v1',32));
 let rootIdentity;
 async function checkRoot(){
  const s=await lstat(root);if(!s.isDirectory()||s.isSymbolicLink()||(s.mode&0o777)!==0o700||s.uid!==process.getuid()||await realpath(root)!==root)throw Error('unsafe_media_root');
  const identity=s.dev+':'+s.ino;if(rootIdentity&&rootIdentity!==identity)throw Error('unsafe_media_root');rootIdentity=identity;
 }
 await checkRoot();
 function path(id){if(!assetId(id))throw Error('invalid_media_id');return join(root,id+'.spm')}
 async function checkedFile(p){const s=await lstat(p);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.uid!==process.getuid()||(s.mode&0o777)!==0o600)throw Error('unsafe_media_file');return s}
 async function capacity(bytes){
  await checkRoot();const names=await readdir(root);if(names.length>=10000)return false;let used=0;for(const name of names){if(!/^(?:[a-f0-9-]{36}\.spm|\.pending-[a-f0-9-]{36})$/.test(name))throw Error('unsafe_media_file');const s=await checkedFile(join(root,name));used+=s.size;if(used>maxDiskBytes)return false;}
  const fs=await statfs(root,{bigint:true});return used+bytes<=maxDiskBytes&&fs.bavail*fs.bsize>=BigInt(minFreeBytes)+BigInt(bytes);
 }
 const digest=(r,b)=>createHmac('sha256',digestKey).update(JSON.stringify([r.tenantId,r.channelId])+'\0').update(b).digest('hex');
 async function syncDir(){const d=await open(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{await d.sync()}finally{await d.close()}}
 return {
  digest,
  async put(r,bytes){
   if(!Buffer.isBuffer(bytes)||bytes.length!==r.size||bytes.length>MAX_FILE||!await capacity(bytes.length+OVERHEAD))return false;
   const dest=path(r.id),tmp=join(root,'.pending-'+randomUUID());const iv=randomBytes(12);
   const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(aad(r));
   const encrypted=Buffer.concat([MAGIC,iv,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);
   let created=false,linked=false;
   try{const f=await open(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);created=true;try{await f.writeFile(encrypted);await f.sync()}finally{await f.close()}
    await checkRoot();await link(tmp,dest);linked=true;await unlink(tmp);created=false;await syncDir();return true;
   }catch(e){if(created)await unlink(tmp).catch(()=>{});if(linked)await unlink(dest).catch(()=>{});throw e}
  },
  async get(r){
   await checkRoot();if(!positive(r.size)||r.size>MAX_FILE)throw Error('invalid_media_size');
   const p=path(r.id),before=await checkedFile(p),f=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW);
   try{const s=await f.stat();if(s.ino!==before.ino||s.dev!==before.dev||s.nlink!==1||s.size!==r.size+OVERHEAD)throw Error('unsafe_media_file');
    const encrypted=await f.readFile();if(encrypted.length!==r.size+OVERHEAD||!encrypted.subarray(0,4).equals(MAGIC))throw Error('invalid_media_ciphertext');
    const dec=createDecipheriv('aes-256-gcm',key,encrypted.subarray(4,16));dec.setAAD(aad(r));dec.setAuthTag(encrypted.subarray(-16));
    const bytes=Buffer.concat([dec.update(encrypted.subarray(16,-16)),dec.final()]);if(digest(r,bytes)!==r.digest)throw Error('invalid_media_digest');return bytes;
   }finally{await f.close()}
  },
  async remove(r){await checkRoot();const p=path(r.id);try{await checkedFile(p);await unlink(p);await syncDir()}catch(e){if(e.code!=='ENOENT')throw e}return true}
 };
}
const metadata=r=>({id:r.id,filename:r.filename,mime:r.mime,kind:r.kind,size:r.size,rights:r.rights,createdAt:r.createdAt});
export function createMediaService(repository,{storage,limits,quarantine,clock=()=>Date.now()}={}){
 if(!repository?.scoped||!storage?.put||!validLimits(limits))throw Error('invalid_media_service');
 const scoped=(i,mode,fn)=>scopeOK(i)?repository.scoped(i,mode,fn):Promise.resolve(null);
 return {
  async upload(i){
   let file;try{file=validateMedia(i,limits)}catch{return fail('invalid_media')}
   const result=await scoped(i,'upload',async(tx,planLimits)=>{
    if(!validLimits(planLimits))return fail('media_limit');
    const caps={maxFileBytes:Math.min(limits.maxFileBytes,planLimits.maxFileBytes),maxTenantBytes:Math.min(limits.maxTenantBytes,planLimits.maxTenantBytes),maxTenantAssets:Math.min(limits.maxTenantAssets,planLimits.maxTenantAssets)};
    if(file.size>caps.maxFileBytes)return fail('media_limit');
    const digest=storage.digest(i,file.bytes);const prior=await tx.find(digest);
    if(!prior){const usage=await tx.usage();if(usage.count>=caps.maxTenantAssets||usage.bytes+file.size>caps.maxTenantBytes)return fail('media_limit');}
    // Permission and quotas precede inspection. Dedup is not a scanner bypass.
    const verdict=await inspectQuarantined(quarantine,file);
    if(!verdict.ok)return fail(verdict.code);
    if(!await tx.recheckEntitlement())return fail('media_not_available');
    if(prior){await storage.get(prior);const verified=await tx.revalidate({...prior,validation:verdict.attestation});return {ok:true,duplicate:true,asset:metadata(verified)}}
    const r={tenantId:i.tenantId,channelId:i.channelId,id:randomUUID(),filename:file.filename,mime:file.mime,kind:file.kind,size:file.size,digest,rights:file.rights,evidence:file.evidence,actorId:i.actorId,createdAt:new Date(clock()).toISOString(),validation:verdict.attestation};
    if(!await storage.put(r,file.bytes))return fail('media_storage_limit');
    const saved=await tx.insert(r);return {ok:true,duplicate:false,asset:metadata(saved)};
   });
   return result??fail('media_not_available');
  },
  async list(i){return await scoped(i,'read',async tx=>(await tx.list()).map(metadata))??[]},
  async read(i){if(!assetId(i?.assetId))return null;return scoped(i,'read',async tx=>{const r=await tx.get(i.assetId);return r?{asset:metadata(r),bytes:await storage.get(r)}:null})},
  async remove(i){if(!assetId(i?.assetId))return false;return await scoped(i,'remove',async tx=>{const r=await tx.get(i.assetId);if(!r)return false;await storage.remove(r);return tx.remove(r.id)})??false}
 };
}
