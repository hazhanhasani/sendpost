import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMediaLibrary,normalizeMediaOwner,fetchPrivateMedia} from '../web/media-web.js';
import {getView,normalizeMediaAvailability} from '../web/dashboard.js';
const item={id:'11111111-1111-4111-8111-111111111111',channelId:'-10012345',filename:'note.txt',mime:'text/plain',size:3,rights:'owner_provided',downloadable:true,secret:'never-show'};
test('owner-only media control navigation, strict customer library projection, disabled by default',()=>{
 assert.equal(getView('super_admin','admin-media-storage').endpoint,'/subscription/api/admin/media-storage');
 for(const role of ['administrator','finance_manager','customer','support_agent','channel_manager'])assert.equal(getView(role,'admin-media-storage'),undefined);
 for(const role of ['customer','channel_manager'])assert.equal(getView(role,'media').endpoint,'/subscription/api/media');
 assert.equal(normalizeMediaAvailability({enabled:false,items:[item],code:'media_storage_unavailable'}).items.length,0);
 const d=normalizeMediaLibrary({enabled:true,uploadEnabled:true,downloadEnabled:true,maxFileBytes:64,types:['text/plain','audio/mpeg'],channels:[{id:item.channelId,title:'Fixture',secret:'never-show'}],items:[item,{...item,id:'../unsafe'}, {...item,mime:'audio/mpeg'}]});
 assert.equal(d.uploadEnabled,true);assert.equal(d.items.length,1);assert.deepEqual(d.types,['text/plain']);assert.equal(JSON.stringify(d).includes('never-show'),false);assert.equal(normalizeMediaOwner({state:'fake',enabled:'true',secret:'never-show'}).enabled,false);
});
test('private download uses exact same-origin binary endpoint, Telegram workspace and size bounds',async()=>{
 const fixtureFetch=async(url,o)=>{assert.equal(url,'/subscription/api/media-download?channelId=-10012345&assetId='+item.id);assert.equal(o.headers['X-Sendpost-Workspace'],'telegram');assert.equal(o.credentials,'same-origin');return new Response('abc',{headers:{'content-type':'application/octet-stream','content-length':'3','content-disposition':'attachment; filename=note.txt'}})};
 const ctx={valid:()=>true,workspace:'telegram'};assert.equal(await (await fetchPrivateMedia(item,ctx,fixtureFetch)).text(),'abc');
 await assert.rejects(fetchPrivateMedia({...item,channelId:'https://example.com'},ctx,()=>{throw Error('must not fetch')}));
 await assert.rejects(fetchPrivateMedia(item,ctx,async()=>new Response('oversized',{headers:{'content-type':'application/octet-stream','content-length':'3','content-disposition':'attachment;'}})));
 await assert.rejects(fetchPrivateMedia(item,ctx,async()=>new Response('abc',{headers:{'content-type':'text/html','content-length':'3','content-disposition':'attachment;'}})));
});
