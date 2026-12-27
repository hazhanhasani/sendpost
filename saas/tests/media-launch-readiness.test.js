import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectMediaLaunchReadiness} from '../media/launch-readiness.js';
function io({mode=0o700,owner=10001,missing=false,mount='52 31 8:1 / /var/lib/sendpost/media rw,nodev,nosuid,noexec - ext4 /dev/example rw',free=90n,parentMode=0o755}={}){
 return {async lstat(p){if(missing&&p.endsWith('/media')){const e=Error('private path');e.code='ENOENT';throw e}const root=p.endsWith('/media');return {isDirectory:()=>true,isSymbolicLink:()=>false,mode:root?mode:parentMode,uid:root?owner:0}},async realpath(p){return p},async mountinfo(){return mount},async statfs(){return {blocks:100n,bsize:1024n,bavail:free}}};
}
test('missing private volume and unsupported adapters never claim readiness',async()=>{
 const x=await inspectMediaLaunchReadiness({io:io({missing:true})});
 assert.equal(x.volume.state,'volume_unavailable');assert.equal(x.scanner.state,'unsupported');assert.equal(x.decoder.state,'unsupported');assert.equal(x.productionReady,false);assert.equal(x.admissionEnabled,false);assert.equal(JSON.stringify(x).includes('private path'),false)
});
test('reject unsafe permissions, writable parents, missing dedicated mount and unsafe mount options',async()=>{
 for(const bad of [{mode:0o755},{owner:0},{parentMode:0o777}])assert.equal((await inspectMediaLaunchReadiness({io:io(bad)})).volume.state,'unsafe_permissions');
 assert.equal((await inspectMediaLaunchReadiness({io:io({mount:'52 31 8:1 / / rw - ext4 /dev/example rw'})})).volume.state,'dedicated_mount_missing');
 assert.equal((await inspectMediaLaunchReadiness({io:io({mount:'52 31 8:1 / /var/lib/sendpost/media rw - ext4 /dev/example rw'})})).volume.state,'unsafe_mount_options')
});
test('observed protected volume and adapter metadata are not scanner or production certification',async()=>{
 const x=await inspectMediaLaunchReadiness({io:io(),maxDiskBytes:50000,minFreeBytes:20000,gate:{status:()=>({scannerConfigured:true,decoderConfigured:true,productionCertified:true,secret:'never_return'})}});
 assert.equal(x.volume.state,'observable');assert.equal(x.capacity.state,'reserve_observed');assert.equal(x.scanner.state,'configured_unvalidated');assert.equal(x.decoder.state,'configured_unvalidated');assert.equal(x.backupRestore.state,'production_unverified');assert.equal(x.productionReady,false);assert.equal(JSON.stringify(x).includes('never_return'),false);assert.equal(JSON.stringify(x).includes('/dev'),false)
});
test('insufficient reserve, unset caps and unreadable probe remain explicit',async()=>{
 assert.equal((await inspectMediaLaunchReadiness({io:io({free:1n}),maxDiskBytes:50000,minFreeBytes:20000})).capacity.state,'insufficient_capacity');
 assert.equal((await inspectMediaLaunchReadiness({io:io()})).capacity.state,'unconfigured');
 assert.equal((await inspectMediaLaunchReadiness({io:{...io(),mountinfo:async()=>{throw Error('SECRET')}}})).volume.state,'unavailable')
});
