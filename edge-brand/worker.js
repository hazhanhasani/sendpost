import {DurableObject} from 'cloudflare:workers';
import webpDecode,{init as initWebp} from '@jsquash/webp/decode.js';
import webpWasm from './webp_dec.wasm';
import {brandImage,createBrandHandler,MAX_INPUT} from './brand.js';
let initialized;
async function decodeWebp(raw){
 if(!initialized)initialized=Promise.resolve(initWebp(webpWasm));
 await initialized;
 return webpDecode(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
}
// One object for the single existing channel's renderer: deliberately serialize
// bounded memory-heavy transforms, without retaining any images or customer data.
export class BrandRenderer extends DurableObject {
 constructor(ctx,env){
  super(ctx,env);
  this.handle=createBrandHandler({secret:env.PANEL_TOKEN_SHA256,render:raw=>brandImage(raw,{decodeWebp})});
 }
 async fetch(req){return this.handle(req);}
}
export default {async fetch(req,env){
 const path=new URL(req.url).pathname;
 if(req.method!=='POST'||path!=='/internal/brand')return new Response('Not found',{status:404});
 const length=req.headers.get('content-length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_INPUT))return new Response('Image too large',{status:413});
 return env.RENDERER.getByName('aweney-jiyan-brand').fetch(req);
}};
