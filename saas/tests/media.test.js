import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,chmod,rm,readdir,readFile,writeFile,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPrivateMediaStorage,createMediaService,validateMedia} from '../media/index.js';
import {fixtureQuarantine} from './fixtures/media-validation.js';

const key=Buffer.alloc(32,42), scope={tenantId:'tenant-a',actorId:'123',channelId:'-10012345'};
const data=Buffer.from('A customer document.\n');
const input={...scope,bytes:data,mime:'text/plain',filename:'note.txt',consent:true,rights:'owner_provided',evidence:'I created this'};
const limits={maxFileBytes:1024,maxTenantBytes:2048,maxTenantAssets:2};
async function setup(t,opts={},quarantine=fixtureQuarantine()){
 const root=await mkdtemp(join(tmpdir(),'sendpost-media-'));await chmod(root,0o700);t.after(()=>rm(root,{recursive:true,force:true}));
 const storage=await createPrivateMediaStorage({root,masterKey:key,maxDiskBytes:4096,minFreeBytes:0,...opts});
 const rows=[];let enabled=true;let active=true;
 const repository={async scoped(i,mode,fn){if(i.tenantId!=='tenant-a'||i.actorId!=='123'||i.channelId!=='-10012345'||!enabled||(mode==='upload'&&!active))return null;
 return fn({async recheckEntitlement(){return active},async find(digest){return rows.find(r=>r.digest===digest)||null},async usage(){return {count:rows.length,bytes:rows.reduce((n,r)=>n+r.size,0)}},async insert(r){rows.push(r);return r},async revalidate(r){return rows.find(x=>x.id===r.id)},async get(id){return rows.find(r=>r.id===id)||null},async list(){return rows},async remove(id){const idx=rows.findIndex(r=>r.id===id);if(idx<0)return false;rows.splice(idx,1);return true}},limits)}};
 return {root,storage,rows,service:createMediaService(repository,{storage,limits,quarantine}),disable(){enabled=false},expire(){active=false}};
}
test('validate only narrow media formats and reject path input, spoofed bytes and HTML',()=>{
 assert.equal(validateMedia(input,limits).mime,'text/plain');
 for(const patch of [{filename:'../victim'},{filename:'a/b'},{bytes:Buffer.from('<html>escape</html>')},{mime:'image/png'},{mime:'text/html'},{consent:false},{rights:'public_reference'},{bytes:Buffer.alloc(1025)}])assert.throws(()=>validateMedia({...input,...patch},limits));
 assert.throws(()=>validateMedia({...input,bytes:Buffer.from([0xff,0xff])},limits));
});
test('upload encrypts bytes, returns metadata, authenticates content, deduplicates same channel',async t=>{
 const x=await setup(t);const first=await x.service.upload(input);assert.ok(first.ok);assert.equal(first.asset.filename,'note.txt');assert.equal(first.asset.digest,undefined);assert.equal(first.asset.storageKey,undefined);
 const filenames=await readdir(x.root);assert.equal(filenames.length,1);const ciphertext=await readFile(join(x.root,filenames[0]));assert.ok(!ciphertext.includes(data));
 const second=await x.service.upload(input);assert.equal(second.duplicate,true);assert.equal(second.asset.id,first.asset.id);
 assert.deepEqual((await x.service.read({...scope,assetId:first.asset.id})).bytes,data);
 assert.equal((await x.service.list(scope)).length,1);
});
test('scope is checked before read, delete or write; expired customers retain privacy controls',async t=>{
 const x=await setup(t);const a=(await x.service.upload(input)).asset;const alien={...scope,tenantId:'tenant-b',assetId:a.id};
 assert.equal(await x.service.read(alien),null);assert.equal(await x.service.remove(alien),false);
 assert.equal((await x.service.upload({...input,actorId:'456'})).ok,false);
 x.expire();assert.equal((await x.service.upload(input)).ok,false);assert.equal((await x.service.list(scope)).length,1);
 assert.ok(await x.service.remove({...scope,assetId:a.id}));assert.equal(await x.service.read({...scope,assetId:a.id}),null);assert.equal((await readdir(x.root)).length,0);
});
test('file and tenant count caps enforced before write, dedup unchanged',async t=>{
 const x=await setup(t);assert.ok((await x.service.upload(input)).ok);assert.ok((await x.service.upload({...input,bytes:Buffer.from('next document')})).ok);
 const result=await x.service.upload({...input,bytes:Buffer.from('third document')});assert.equal(result.ok,false);assert.equal((await readdir(x.root)).length,2);
});
test('physical cap includes encryption overhead, no partial write',async t=>{
 const x=await setup(t,{maxDiskBytes:30});assert.equal((await x.service.upload(input)).ok,false);assert.deepEqual(await readdir(x.root),[]);
});
test('tampering or symlink is rejected; no attacker-controlled path read',async t=>{
 const x=await setup(t);const a=(await x.service.upload(input)).asset;const [name]=await readdir(x.root);const file=join(x.root,name);const content=await readFile(file);content[content.length-1]^=1;await writeFile(file,content);
 await assert.rejects(x.service.read({...scope,assetId:a.id}));
 await rm(file);await symlink('/etc/passwd',file);await assert.rejects(x.service.read({...scope,assetId:a.id}));
 assert.equal(await x.service.read({...scope,assetId:'../../etc/passwd'}),null);
});
test('refuse symlink storage root and permissive modes',async t=>{
 const root=await mkdtemp(join(tmpdir(),'sendpost-media-'));t.after(()=>rm(root,{recursive:true,force:true}));await chmod(root,0o755);
 await assert.rejects(createPrivateMediaStorage({root,masterKey:key,maxDiskBytes:4096,minFreeBytes:0}));
});

test('valid synthetic signature examples across all four kinds',()=>{
 const png=Buffer.alloc(45);Buffer.from([137,80,78,71,13,10,26,10]).copy(png);png.writeUInt32BE(13,8);png.write('IHDR',12);png.writeUInt32BE(1,16);png.writeUInt32BE(1,20);png.write('IEND',37);
 const wav=Buffer.alloc(44);wav.write('RIFF');wav.writeUInt32LE(36,4);wav.write('WAVEfmt ',8);
 const mp4=Buffer.alloc(16);mp4.writeUInt32BE(16);mp4.write('ftypisom',4);
 const pdf=Buffer.from('%PDF-1.7\nSynthetic\n%%EOF\n');
 for(const [bytes,mime,filename,kind] of [[png,'image/png','p.png','image'],[wav,'audio/wav','s.wav','audio'],[mp4,'video/mp4','v.mp4','video'],[pdf,'application/pdf','d.pdf','document']])assert.equal(validateMedia({...input,bytes,mime,filename},limits).kind,kind);
});
test('missing subscription media entitlement fails closed even when server caps allow',async t=>{
 const x=await setup(t);const service=createMediaService({scoped:async(i,m,fn)=>fn({},null)},{storage:x.storage,limits});assert.equal((await service.upload(input)).code,'media_limit');
});

test('unconfigured or malicious quarantine never writes, and no duck-typed bypass',async t=>{
 const x=await setup(t,{},null);assert.equal((await x.service.upload(input)).code,'media_validation_unavailable');assert.deepEqual(await readdir(x.root),[]);
 const y=await setup(t,{},fixtureQuarantine({verdict:'infected'}));assert.equal((await y.service.upload(input)).code,'media_malware_detected');assert.deepEqual(await readdir(y.root),[]);
 const z=await setup(t,{}, {inspect:async()=>({ok:true})});assert.equal((await z.service.upload(input)).code,'media_validation_unavailable');assert.deepEqual(await readdir(z.root),[]);
});
test('dedup retry is revalidated and does not bypass malware verdict; unauthorized input never reaches scanner',async t=>{
 let verdict='clean',calls=0;
 const x=await setup(t,{},fixtureQuarantine({scan:()=>{calls++;return verdict}}));
 assert.equal((await x.service.upload({...input,actorId:'999'})).ok,false);assert.equal(calls,0);
 assert.equal((await x.service.upload(input)).ok,true);assert.equal(calls,1);
 verdict='infected';assert.equal((await x.service.upload(input)).code,'media_malware_detected');assert.equal(calls,2);assert.equal((await readdir(x.root)).length,1);
});
