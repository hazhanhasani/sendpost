import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,readdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
import {createPrivateMediaStorage} from '../media/index.js';
// Synthetic-only backup format test, not a production backup utility. No args,
// live volume, environment secrets, network, or DB access.
const aad=Buffer.from('sendpost-media-synthetic-backup-v1');
function seal(value,key){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(aad);return Buffer.concat([iv,c.update(JSON.stringify(value),'utf8'),c.final(),c.getAuthTag()])}
function unseal(value,key){const d=createDecipheriv('aes-256-gcm',key,value.subarray(0,12));d.setAAD(aad);d.setAuthTag(value.subarray(-16));return JSON.parse(Buffer.concat([d.update(value.subarray(12,-16)),d.final()]).toString('utf8'))}
test('synthetic encrypted media + metadata archive restores only to a fresh temporary directory',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'sendpost-media-backup-lab-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const primary=join(dir,'primary'),restored=join(dir,'restore');await mkdir(primary,{mode:0o700});await mkdir(restored,{mode:0o700});
 const mediaKey=randomBytes(32),backupKey=randomBytes(32),limits={maxDiskBytes:65536,minFreeBytes:0};
 const storage=await createPrivateMediaStorage({root:primary,masterKey:mediaKey,...limits});
 const bytes=Buffer.from('synthetic media backup marker, not customer data');
 const row={tenantId:'synthetic-tenant',channelId:'synthetic-channel',id:randomUUID(),mime:'text/plain',size:bytes.length};
 row.digest=storage.digest(row,bytes);assert.equal(await storage.put(row,bytes),true);
 const [name]=await readdir(primary);assert.equal(name,row.id+'.spm');
 const ciphertext=await readFile(join(primary,name));assert.equal(ciphertext.includes(bytes),false);
 assert.equal((await lstat(join(primary,name))).mode&0o777,0o600);
 const backup=seal({row,ciphertext:ciphertext.toString('base64')},backupKey);
 assert.equal(backup.includes(bytes),false);assert.equal(backup.includes(Buffer.from(row.tenantId)),false);assert.throws(()=>unseal(backup,randomBytes(32)));
 const corrupted=Buffer.from(backup);corrupted[13]^=1;assert.throws(()=>unseal(corrupted,backupKey));
 const backupPath=join(dir,'encrypted.synthetic');await writeFile(backupPath,backup,{mode:0o600,flag:'wx'});
 assert.equal((await lstat(backupPath)).mode&0o777,0o600);
 const unpacked=unseal(await readFile(backupPath),backupKey);assert.deepEqual(unpacked.row,row);
 // Fixed trusted generated UUID, not a path supplied by archive or customer.
 await writeFile(join(restored,name),Buffer.from(unpacked.ciphertext,'base64'),{mode:0o600,flag:'wx'});
 const copy=await createPrivateMediaStorage({root:restored,masterKey:mediaKey,...limits});assert.deepEqual(await copy.get(row),bytes);
 await assert.rejects(copy.get({...row,tenantId:'other-tenant'}));
 const wrong=await createPrivateMediaStorage({root:restored,masterKey:randomBytes(32),...limits});await assert.rejects(wrong.get(row));
 // Damage to restored object is rejected and normal source remains unchanged.
 const bad=Buffer.from(ciphertext);bad[bad.length-1]^=1;await writeFile(join(restored,name),bad);await assert.rejects(copy.get(row));assert.deepEqual(await storage.get(row),bytes);
});
