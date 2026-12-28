import {webpBase64} from './fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import png from 'pngjs/browser.js';
import {createBrandHandler,brandImage,MAX_INPUT} from './brand.js';
const {PNG}=png;
const key='a'.repeat(64),clock=()=>1798472000000;
const hex=b=>Buffer.from(b).toString('hex');
async function signed(bytes,opts={}){
 const stamp=String(opts.stamp??clock()),digest=opts.digest??hex(await crypto.subtle.digest('SHA-256',bytes));
 const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=opts.sig??hex(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode('sendpost-brand-v1:'+stamp+':'+digest)));
 return new Request('https://example.test/internal/brand',{method:'POST',headers:{'content-type':'application/octet-stream','X-Brand-Time':stamp,'X-Brand-Digest':digest,'X-Brand-Signature':sig,...opts.headers},body:bytes});
}
const fixture=(w=1024,h=1024)=>{const a=new PNG({width:w,height:h});for(let i=0;i<a.data.length;i+=4){a.data[i]=120;a.data[i+1]=140;a.data[i+2]=160;a.data[i+3]=255}return PNG.sync.write(a)};
test('authenticated empty probe is ready; malformed credentials, stale stamps and mismatched body are rejected',async()=>{
 const handle=createBrandHandler({secret:key,clock,render:()=>{throw Error('must not render')}});
 assert.deepEqual(await(await handle(await signed(new Uint8Array()))).json(),{ok:true});
 for(const r of [new Request('https://example.test/internal/brand',{method:'POST'}),await signed(new Uint8Array(),{sig:'0'.repeat(64)}),await signed(new Uint8Array(),{stamp:clock()-90001}),await signed(Uint8Array.of(1),{digest:'0'.repeat(64)})])assert.equal((await handle(r)).status,403);
 assert.equal((await handle(await signed(new Uint8Array(),{headers:{'content-length':String(MAX_INPUT+1)}}))).status,413);
 assert.equal((await handle(new Request('https://example.test/internal/brand'))).status,404);
});
test('brand image preserves dimensions and only changes a subtle small corner',async()=>{
 const out=await brandImage(fixture()),img=jpeg.decode(out,{useTArray:true});
 assert.equal(img.width,1024);assert.equal(img.height,1024);
 let minX=1024,minY=1024,maxX=-1,maxY=-1,n=0;
 for(let y=0;y<1024;y++)for(let x=0;x<1024;x++){let i=4*(y*1024+x);if(Math.max(Math.abs(img.data[i]-120),Math.abs(img.data[i+1]-140),Math.abs(img.data[i+2]-160))>14){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);n++}}
 assert.ok(n>40&&minX>780&&minY>950&&((maxX-minX+1)*(maxY-minY+1))<1024*1024*.012);
});
test('signed actual PNG and JPEG render to bounded JPEG, and bad input fails closed',async()=>{
 const handle=createBrandHandler({secret:key,clock});
 for(const input of [fixture(128,96),jpeg.encode({data:PNG.sync.read(fixture(128,96)).data,width:128,height:96},90).data]){
  const r=await handle(await signed(input));assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/jpeg');assert.equal(r.headers.get('cache-control'),'no-store');const img=jpeg.decode(new Uint8Array(await r.arrayBuffer()),{useTArray:true});assert.equal(img.width,128);assert.equal(img.height,96);
 }
 for(const input of [Uint8Array.of(1,2,3),fixture(32,32)])assert.equal((await handle(await signed(input))).status,400);
});
test('one authenticated render at a time; unauthenticated requests cannot occupy the gate',async()=>{
 let release;const pending=new Promise(r=>release=r);let called=0;
 const handle=createBrandHandler({secret:key,clock,render:async()=>{called++;await pending;return Uint8Array.of(255,216,255,217)}});
 const first=handle(await signed(Uint8Array.of(1))); await new Promise(r=>setTimeout(r,20));
 assert.equal((await handle(await signed(Uint8Array.of(2)))).status,429);
 assert.equal((await handle(new Request('https://example.test/internal/brand',{method:'POST'}))).status,403);
 release();assert.equal((await first).status,200);assert.equal(called,1);
});

test('real bounded static WebP is decoded and branded using the bundled WASM codec',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {default:decode,init}=await import('@jsquash/webp/decode.js');
 const wasm=await WebAssembly.compile(await readFile(new URL('./node_modules/@jsquash/webp/codec/dec/webp_dec.wasm',import.meta.url)));
 await init(wasm);
 const raw=Buffer.from(webpBase64,'base64');
 const result=await brandImage(raw,{decodeWebp:x=>decode(x.buffer.slice(x.byteOffset,x.byteOffset+x.byteLength))});
 const img=jpeg.decode(result,{useTArray:true});assert.equal(img.width,128);assert.equal(img.height,96);
});
