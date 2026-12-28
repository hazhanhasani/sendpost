const {Miniflare}=require('miniflare');
const {PNG}=require('pngjs/browser.js');
const jpeg=require('jpeg-js'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const key='a'.repeat(64),origin='http://localhost/internal/brand';
const mf=new Miniflare({modules:[{type:'ESModule',path:'dist/worker.js'},{type:'CompiledWasm',path:'dist/webp_dec.wasm'}],compatibilityDate:'2026-08-06',compatibilityFlags:['nodejs_compat'],durableObjects:{RENDERER:{className:'BrandRenderer',useSQLite:true}},bindings:{PANEL_TOKEN_SHA256:key}});
function headers(body){const stamp=String(Date.now()),digest=crypto.createHash('sha256').update(body).digest('hex'),sig=crypto.createHmac('sha256',key).update('sendpost-brand-v1:'+stamp+':'+digest).digest('hex');return {'content-type':'application/octet-stream','X-Brand-Time':stamp,'X-Brand-Digest':digest,'X-Brand-Signature':sig}}
(async()=>{try{
 assert.equal((await mf.dispatchFetch(origin,{method:'POST'})).status,403);
 const empty=Buffer.alloc(0);assert.deepEqual(await(await mf.dispatchFetch(origin,{method:'POST',headers:headers(empty),body:empty})).json(),{ok:true});
 const source=new PNG({width:1024,height:1024});for(let i=0;i<source.data.length;i+=4){source.data[i]=120;source.data[i+1]=140;source.data[i+2]=160;source.data[i+3]=255}
 const bytes=PNG.sync.write(source),r=await mf.dispatchFetch(origin,{method:'POST',headers:headers(bytes),body:bytes});
 assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/jpeg');const image=jpeg.decode(new Uint8Array(await r.arrayBuffer()),{useTArray:true});assert.equal(image.width,1024);assert.equal(image.height,1024);
 const {webpBase64}=await import('./fixtures.js');const webp=Buffer.from(webpBase64,'base64');
 const w=await mf.dispatchFetch(origin,{method:'POST',headers:headers(webp),body:webp});assert.equal(w.status,200);const decoded=jpeg.decode(new Uint8Array(await w.arrayBuffer()),{useTArray:true});assert.equal(decoded.width,128);assert.equal(decoded.height,96);
 console.log('Workerd SQLite Durable Object: signed empty probe, unauthorized rejection, PNG and WebP to branded JPEG passed.');
}finally{await mf.dispose()}})().catch(e=>{console.error(e);process.exitCode=1});
