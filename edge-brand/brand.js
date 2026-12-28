import {Buffer} from 'node:buffer';
import jpeg from 'jpeg-js';
import png from 'pngjs/browser.js';
import {overlayBase64} from './overlay.js';
const {PNG}=png;
export const MAX_INPUT=8*1024*1024,MAX_OUTPUT=4*1024*1024;
const MAX_PIXELS=4_194_304,MAX_EDGE=2048;
const HEX=/^[a-f0-9]{64}$/,STAMP=/^\d{13}$/;
const enc=new TextEncoder();
const invariant=(ok)=>{if(!ok)throw Error('invalid_image')};
const dims=(w,h)=>{invariant(Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>=64&&h>=64&&w*h<=MAX_PIXELS);return {width:w,height:h};};
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const str=(b,i,n)=>String.fromCharCode(...b.subarray(i,i+n));
function orientation(bytes,start,end){
 try{
  if(end-start<14||str(bytes,start,6)!=='Exif\0\0')return 1;
  const d=view(bytes),base=start+6,order=str(bytes,base,2),le=order==='II';
  if(!le&&order!=='MM')return 1;
  const u16=i=>{invariant(i>=base&&i+2<=end);return d.getUint16(i,le)};
  const u32=i=>{invariant(i>=base&&i+4<=end);return d.getUint32(i,le)};
  invariant(u16(base+2)===42);
  const p=base+u32(base+4),count=u16(p);invariant(count<=256&&p+2+count*12<=end);
  for(let n=0;n<count;n++){const q=p+2+12*n;if(u16(q)===0x112&&u16(q+2)===3&&u32(q+4)===1){const o=u16(q+8);return o>=1&&o<=8?o:1;}}
  return 1;
 }catch{return 1}
}
function jpegMeta(b){
 const d=view(b);let p=2,size=null,rotate=1;
 while(p+4<=b.length){
  invariant(b[p++]===0xff);while(b[p]===0xff)p++;const marker=b[p++];
  if(marker===0xd9||marker===0xda)break;
  invariant(p+2<=b.length);const len=d.getUint16(p);invariant(len>=2&&p+len<=b.length);
  const a=p+2,end=p+len;
  if(marker===0xe1)rotate=orientation(b,a,end);
  if([0xc0,0xc1,0xc2].includes(marker)){invariant(len>=8);size=dims(d.getUint16(a+3),d.getUint16(a+1));}
  p=end;
 }
 invariant(size);return {...size,orientation:rotate,kind:'jpeg'};
}
function pngMeta(b){
 const d=view(b);invariant(b.length>=33&&d.getUint32(8)===13&&str(b,12,4)==='IHDR');
 const size=dims(d.getUint32(16),d.getUint32(20));
 invariant(b[24]<=8&&b[28]===0); // bounded non-interlaced, at most 8-bit channels
 // Reject animated PNG and large ancillary chunks before decoding; bound compressed input separately.
 let pos=8,ended=false,n=0;
 while(pos+12<=b.length&&n++<10000){const len=d.getUint32(pos),kind=str(b,pos+4,4);invariant(len<=b.length-pos-12);
  invariant(!['acTL','fcTL','fdAT','eXIf'].includes(kind));
  pos+=len+12;if(kind==='IEND'){invariant(len===0);ended=true;break;}
 }
 invariant(ended&&pos===b.length);return {...size,orientation:1,kind:'png'};
}
function webpMeta(b){
 const d=view(b);invariant(b.length>=20&&d.getUint32(4,true)+8===b.length);let p=12,size=null,actual=null,n=0;
 while(p+8<=b.length&&n++<10000){const tag=str(b,p,4),len=d.getUint32(p+4,true),a=p+8;invariant(len<=b.length-a);
  invariant(!['ANIM','ANMF','EXIF'].includes(tag));
  if(tag==='VP8X'){invariant(len===10&&!(b[a]&2));size=dims(1+b[a+4]+(b[a+5]<<8)+(b[a+6]<<16),1+b[a+7]+(b[a+8]<<8)+(b[a+9]<<16));}
  if(tag==='VP8 '){invariant(len>=10&&!(b[a]&1)&&b[a+3]===0x9d&&b[a+4]===1&&b[a+5]===0x2a);actual=dims(d.getUint16(a+6,true)&0x3fff,d.getUint16(a+8,true)&0x3fff);}
  if(tag==='VP8L'){invariant(len>=5&&b[a]===0x2f);const bits=d.getUint32(a+1,true);actual=dims(1+(bits&0x3fff),1+((bits>>>14)&0x3fff));}
  p=a+len+(len%2);
 }
 invariant(actual&&p===b.length&&(!size||(actual.width===size.width&&actual.height===size.height)));return {...actual,orientation:1,kind:'webp'};
}
export function imageMetadata(b){
 invariant(b instanceof Uint8Array&&b.byteLength>=12&&b.byteLength<=MAX_INPUT);
 if(b[0]===0xff&&b[1]===0xd8)return jpegMeta(b);
 if(b[0]===137&&str(b,1,7)==='PNG\r\n\x1a\n')return pngMeta(b);
 if(str(b,0,4)==='RIFF'&&str(b,8,4)==='WEBP')return webpMeta(b);
 throw Error('unsupported_image');
}
let overlay;
function getOverlay(){if(!overlay)overlay=PNG.sync.read(Buffer.from(overlayBase64,'base64'));return overlay;}
function rotateScale(image,meta){
 const {width:w,height:h}=image;const o=meta.orientation;const swap=o>=5;
 const ow=swap?h:w,oh=swap?w:h,scale=Math.min(1,MAX_EDGE/Math.max(ow,oh)),dw=Math.max(1,Math.round(ow*scale)),dh=Math.max(1,Math.round(oh*scale));
 const dst=new Uint8Array(dw*dh*4),src=image.data;
 invariant(src?.length===w*h*4);
 // Nearest sampling preserves unchanged native resolution; bounded downscale
 // and orientation are performed in one pass without an extra full-frame buffer.
 for(let y=0;y<dh;y++){const yy=Math.min(oh-1,Math.floor((y+.5)*oh/dh));
  for(let x=0;x<dw;x++){const xx=Math.min(ow-1,Math.floor((x+.5)*ow/dw));let a,b;
   switch(o){case 2:a=w-1-xx;b=yy;break;case 3:a=w-1-xx;b=h-1-yy;break;case 4:a=xx;b=h-1-yy;break;case 5:a=yy;b=xx;break;case 6:a=yy;b=h-1-xx;break;case 7:a=w-1-yy;b=h-1-xx;break;case 8:a=w-1-yy;b=xx;break;default:a=xx;b=yy;}
   const si=(b*w+a)*4,di=(y*dw+x)*4,alpha=src[si+3];
   for(let c=0;c<3;c++)dst[di+c]=Math.round((src[si+c]*alpha+255*(255-alpha))/255);
   dst[di+3]=255;
  }
 }
 return {width:dw,height:dh,data:dst};
}
function overlayBrand(image){
 const mark=getOverlay(),unit=Math.min(image.width,image.height),ratio=unit/1024;
 const w=Math.min(image.width-2,Math.max(1,Math.round(mark.width*ratio))),h=Math.min(image.height-2,Math.max(1,Math.round(mark.height*ratio))),margin=Math.max(3,Math.round(unit*.016));
 const left=Math.max(0,image.width-margin-w),top=Math.max(0,image.height-margin-h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const si=(Math.min(mark.height-1,Math.floor((y+.5)*mark.height/h))*mark.width+Math.min(mark.width-1,Math.floor((x+.5)*mark.width/w)))*4;
  const di=((top+y)*image.width+left+x)*4,alpha=mark.data[si+3];
  for(let c=0;c<3;c++)image.data[di+c]=Math.round((mark.data[si+c]*alpha+image.data[di+c]*(255-alpha))/255);
 }
 return image;
}
export async function brandImage(raw,{decodeWebp}={}){
 const meta=imageMetadata(raw);let decoded;
 if(meta.kind==='jpeg')decoded=jpeg.decode(raw,{useTArray:true,formatAsRGBA:true,tolerantDecoding:false,maxResolutionInMP:MAX_PIXELS/1e6,maxMemoryUsageInMB:48});
 else if(meta.kind==='png')decoded=PNG.sync.read(Buffer.from(raw.buffer,raw.byteOffset,raw.byteLength),{checkCRC:true});
 else {invariant(typeof decodeWebp==='function');decoded=await decodeWebp(raw);}
 invariant(decoded?.width===meta.width&&decoded?.height===meta.height);
 const image=overlayBrand(rotateScale(decoded,meta));decoded=null;
 const result=jpeg.encode(image,92).data;
 invariant(result.length>4&&result.length<=MAX_OUTPUT&&result[0]===255&&result[1]===216);
 return new Uint8Array(result);
}
const response=(message,status)=>new Response(message,{status,headers:{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'}});
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const fromHex=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
async function authenticate(req,secret,now){
 const stamp=req.headers.get('X-Brand-Time')??'',digest=req.headers.get('X-Brand-Digest')??'',sig=req.headers.get('X-Brand-Signature')??'';
 if(!HEX.test(secret??'')||!STAMP.test(stamp)||Math.abs(now-Number(stamp))>90000||!HEX.test(digest)||!HEX.test(sig))return null;
 const hmac=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 return await crypto.subtle.verify('HMAC',hmac,fromHex(sig),enc.encode('sendpost-brand-v1:'+stamp+':'+digest))?digest:null;
}
async function bounded(req){
 if(!req.body)return new Uint8Array(0);
 const reader=req.body.getReader(),chunks=[];let total=0;
 // An incomplete request cannot monopolize the renderer indefinitely.
 let timer;
 const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('body_timeout')),12000);});
 try{
  while(true){const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;total+=value.byteLength;if(total>MAX_INPUT)throw Error('body_limit');chunks.push(value);}
  const bytes=new Uint8Array(total);let offset=0;for(const x of chunks){bytes.set(x,offset);offset+=x.length;}
  return bytes;
 }finally{clearTimeout(timer);await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function createBrandHandler({secret,clock=Date.now,render=brandImage}){
 let busy=false;
 return async req=>{
  if(req.method!=='POST'||new URL(req.url).pathname!=='/internal/brand')return response('Not found',404);
  let digest;try{digest=await authenticate(req,secret,clock());}catch{return response('Forbidden',403);}
  if(!digest)return response('Forbidden',403);
  const length=req.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_INPUT))return response('Image too large',413);
  if(req.headers.get('content-type')?.split(';')[0]!=='application/octet-stream')return response('Unsupported type',415);
  if(busy)return response('Renderer busy',429);
  busy=true;
  try{
   let raw;try{raw=await bounded(req);}catch(e){return response('Unable to read image',e?.message==='body_limit'?413:400);}
   const observed=hex(await crypto.subtle.digest('SHA-256',raw));
   if(observed!==digest)return response('Forbidden',403);
   if(!raw.byteLength)return Response.json({ok:true},{headers:{'Cache-Control':'no-store'}});
   try{
    const out=await render(raw);
    if(!(out instanceof Uint8Array)||out.length<4||out.length>MAX_OUTPUT||out[0]!==255||out[1]!==216)throw Error('bad_result');
    return new Response(out,{headers:{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
   }catch{return response('Unable to process photo',400);}
  }finally{busy=false;}
 };
}
