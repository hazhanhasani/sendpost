import {lookup} from 'node:dns/promises';
import {request} from 'node:https';
import {isIP} from 'node:net';

const fail=code=>{throw new Error(code)};
const mediaPath=/\.(?:mp3|wav|flac|m4a|aac|ogg|opus|aiff|wma|mp4|mov|mkv|avi|webm|m3u8?|mpd|zip|pdf)(?:$|\/)/i;
const blockedHosts=/\.(?:localhost|local|localdomain|internal|test|invalid|onion|example|arpa|lan|home)$/i;
const telegramHost=/(?:^|\.)(?:t\.me|telegram\.org|telegram\.me|telegram\.dog)$/i;
export function normalizeSourceUrl(value){
 if(typeof value!=='string'||value.length>1500||value!==value.trim()||value.includes('#')||/[\u0000-\u0020\u007f\\]/.test(value))fail('invalid_source_url');
 let u;try{u=new URL(value)}catch{fail('invalid_source_url')}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!u.hostname.includes('.')||
    u.hostname.endsWith('.')||u.hostname.startsWith('[')||isIP(u.hostname)||
    blockedHosts.test(u.hostname)||telegramHost.test(u.hostname)||u.hostname.length>253||!u.hostname.split('.').every(p=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(p)))fail('invalid_source_url');
 let decoded;try{decoded=decodeURIComponent(u.pathname)}catch{fail('invalid_source_url')}
 if(mediaPath.test(decoded)||/\/bot[0-9]+:[\w-]+(?:\/|$)/i.test(decoded))fail('invalid_source_url');
 for(const [name] of u.searchParams)if(/token|secret|password|credential|(?:api|access)_?key|signature|authorization|auth/i.test(name))fail('invalid_source_url');
 // Credentials, cookies and authenticated private APIs are deliberately out of scope.
 return u.href;
}
function ip4(value){
 if(isIP(value)!==4)return null;
 return value.split('.').reduce((n,p)=>(n<<8n)+BigInt(p),0n);
}
function ip6(value){
 if(isIP(value)!==6||value.includes('%'))return null;
 let text=value.toLowerCase();
 if(text.includes('.')){
  const last=text.lastIndexOf(':'),v=ip4(text.slice(last+1));
  if(v===null)return null;text=text.slice(0,last)+':'+(v>>16n).toString(16)+':'+(v&65535n).toString(16);
 }
 const sides=text.split('::');if(sides.length>2)return null;
 const a=sides[0]?sides[0].split(':'):[],b=sides.length===2&&sides[1]?sides[1].split(':'):[];
 const words=sides.length===2?[...a,...Array(8-a.length-b.length).fill('0'),...b]:a;
 if(words.length!==8)return null;
 return words.reduce((n,p)=>(n<<16n)+BigInt('0x'+p),0n);
}
function prefix(value,base,bits,width){
 const shift=BigInt(width-bits);return (value>>shift)===(base>>shift);
}
const deny4=[
 ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],
 ['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],
 ['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4],['168.63.129.16',32]
].map(([a,b])=>[ip4(a),b]);
const deny6=[['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]].map(([a,b])=>[ip6(a),b]);
export function isPublicAddress(address){
 if(typeof address!=='string'||address!==address.trim())return false;
 const a=ip4(address);if(a!==null)return !deny4.some(([b,n])=>prefix(a,b,n,32));
 const b=ip6(address);if(b===null||!prefix(b,ip6('2000::'),3,128))return false;
 return !deny6.some(([x,n])=>prefix(b,x,n,128));
}
function sameAddress(a,b){
 if(typeof a!=='string'||typeof b!=='string')return false;
 const fa=isIP(a),fb=isIP(b);if(fa!==fb||!fa)return false;
 return fa===4?ip4(a)===ip4(b):ip6(a)===ip6(b);
}
const header=(headers,name)=>{
 if(typeof headers?.get==='function')return headers.get(name);
 if(!headers||typeof headers!=='object')return null;
 const key=Object.keys(headers).find(k=>k.toLowerCase()===name);
 return key&&typeof headers[key]==='string'?headers[key]:null;
};
const types=new Set(['text/html','application/xhtml+xml','application/rss+xml','application/atom+xml','application/xml','text/xml','application/json']);
export function allowedContentType(value){
 const type=String(value??'').split(';',1)[0].trim().toLowerCase();
 return types.has(type)||/^application\/[a-z0-9.-]+\+json$/.test(type)?type:null;
}
function validateHeaders(headers,maxBytes){
 const encoding=header(headers,'content-encoding');
 if(encoding&&encoding.toLowerCase().trim()!=='identity')fail('source_encoding_denied');
 const length=header(headers,'content-length');
 if(length!==null&&length!==undefined&&(!/^\d+$/.test(length)||Number(length)>maxBytes))fail('source_body_too_large');
 const contentType=allowedContentType(header(headers,'content-type'));
 if(!contentType)fail('source_content_type_denied');
 return contentType;
}
// Node HTTPS only; never use fetch() after a separate DNS lookup. The connection
// lookup callback is pinned to one already verified public address, while TLS
// SNI/certificate verification remains bound to the original hostname.
export async function connectPinnedHTTPS({url,hostname,address,family,signal,maxBytes}){
 if(normalizeSourceUrl(url)!==url||new URL(url).hostname!==hostname||!isPublicAddress(address)||isIP(address)!==family)fail('source_address_denied');
 return new Promise((resolve,reject)=>{
  const req=request(url,{method:'GET',agent:false,family,autoSelectFamily:false,servername:hostname,rejectUnauthorized:true,signal,
   headers:{Accept:'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, text/html','Accept-Encoding':'identity','User-Agent':'SendPost-SourceReader/1.0'},
   lookup:(name,options,cb)=>{
    if(name!==hostname)return cb(Error('source_address_denied'));
    return options?.all?cb(null,[{address,family}]):cb(null,address,family);
   }
  },res=>{
   void (async()=>{
    try{
     const remoteAddress=res.socket?.remoteAddress;
     if(!sameAddress(remoteAddress,address)||!isPublicAddress(remoteAddress))fail('source_peer_denied');
     if(res.statusCode>=300&&res.statusCode<400)fail('source_redirect_denied');
     if(res.statusCode!==200)fail('source_http_failed');
     validateHeaders(res.headers,maxBytes);
     let bytes=0;const chunks=[];for await(const chunk of res){bytes+=chunk.length;if(bytes>maxBytes)fail('source_body_too_large');chunks.push(Buffer.from(chunk))}
     resolve({status:res.statusCode,remoteAddress,headers:res.headers,body:Buffer.concat(chunks)});
    }catch(error){res.destroy();reject(error)}
   })();
  });
  req.on('error',reject);req.end();
 });
}
const permittedErrors=new Set(['source_address_denied','source_peer_denied','source_redirect_denied','source_http_failed','source_body_too_large','source_encoding_denied','source_content_type_denied','source_timeout','invalid_source_url']);
export function createPinnedTransport({resolve=host=>lookup(host,{all:true,verbatim:true}),connect=connectPinnedHTTPS,timeoutMs=10000,maxBytes=262144}={}){
 if(typeof resolve!=='function'||typeof connect!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>30000||!Number.isSafeInteger(maxBytes)||maxBytes<1024||maxBytes>524288)fail('invalid_source_transport');
 return {async get(input){
  const url=normalizeSourceUrl(input),hostname=new URL(url).hostname,controller=new AbortController();
  // One deadline for DNS resolution, connection, TLS and full response.
  let timer;const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('source_timeout'))},timeoutMs)});
  const deadline=p=>Promise.race([p,timeout]);
  try{
   const records=await deadline(Promise.resolve().then(()=>resolve(hostname,{signal:controller.signal})));
   if(!Array.isArray(records)||!records.length||records.length>16||records.some(r=>!r||!isPublicAddress(r.address)||isIP(r.address)!==r.family))fail('source_address_denied');
   const {address,family}=records[0];
   const response=await deadline(Promise.resolve().then(()=>connect({url,hostname,address,family,signal:controller.signal,maxBytes})));
   if(!response||!sameAddress(response.remoteAddress,address)||!isPublicAddress(response.remoteAddress))fail('source_peer_denied');
   if(response.status>=300&&response.status<400)fail('source_redirect_denied');
   if(response.status!==200)fail('source_http_failed');
   const contentType=validateHeaders(response.headers,maxBytes);
   if(typeof response.body!=='string'&&!Buffer.isBuffer(response.body)&&!(response.body instanceof Uint8Array))fail('source_http_failed');
   const bytes=Buffer.from(response.body);
   if(bytes.byteLength>maxBytes)fail('source_body_too_large');
   let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{fail('source_encoding_denied')}
   return {url,contentType,text};
  }catch(error){if(controller.signal.aborted)fail('source_timeout');fail(permittedErrors.has(error?.message)?error.message:'source_network_failed')}
  finally{clearTimeout(timer);controller.abort()}
 }};
}
