import {createServer,createConnection} from 'node:net';
import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {lstat,realpath,chmod} from 'node:fs/promises';
import {dirname,isAbsolute,normalize} from 'node:path';
const V=1,H=2048,R=8192,MAX=32*1024*1024;
const hash=b=>createHash('sha256').update(b).digest('hex');
const hmac=(key,domain,values)=>createHmac('sha256',key).update(JSON.stringify([domain,...values])).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const equal=(a,b)=>hex(a)&&hex(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const keys=(x,fields)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(x);
const types={'image/png':'image','audio/wav':'audio','text/plain':'document'};
const err=()=>new Error('media_sidecar_unavailable');
const frame=(x,max)=>{const b=Buffer.from(JSON.stringify(x));if(!int(b.length,1,max))throw err();const h=Buffer.alloc(4);h.writeUInt32BE(b.length);return Buffer.concat([h,b])};
const reqFields=['v','challenge','op','mime','kind','size','digest','mac'];
const reqTuple=r=>[r.v,r.challenge,r.op,r.mime,r.kind,r.size,r.digest];
const resTuple=r=>[r.v,r.challenge,r.op,r.digest,r.ok,r.payload,r.code];
const checkBudget=b=>b&&int(b.maxFileBytes,1,MAX)&&int(b.requestTimeoutMs,10,30000)&&int(b.handshakeTimeoutMs,10,5000)&&b.handshakeTimeoutMs<=b.requestTimeoutMs;
function config(path,key,b){
 if(typeof path!=='string'||!isAbsolute(path)||normalize(path)!==path||Buffer.byteLength(path)>100||!Buffer.isBuffer(key)||key.length!==32||!checkBudget(b))throw err();
}
async function secureParent(path){
 const parent=dirname(path),st=await lstat(parent);
 if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o007)!==0||(st.mode&0o020)!==0||await realpath(parent)!==parent)throw err();
}
function requestOK(r,key,challenge,b){
 return keys(r,reqFields)&&r.v===V&&r.challenge===challenge&&['scan','decode'].includes(r.op)&&Object.hasOwn(types,r.mime)&&types[r.mime]===r.kind&&int(r.size,1,b.maxFileBytes)&&hex(r.digest)&&equal(r.mac,hmac(key,'request',reqTuple(r)));
}
const wireResponse=(key,r,ok,payload,code)=>{const x={v:V,challenge:r.challenge,op:r.op,digest:r.digest,ok,payload,code};return frame({...x,mac:hmac(key,'response',resTuple(x))},R)};
function sanitizeResult(handler,r,result){
 if(!result||result.digest!==r.digest)throw err();
 if(r.op==='scan'){
  if(!['clean','infected'].includes(result.verdict)||!Number.isSafeInteger(result.definitionsUpdatedAt))throw err();
  return {id:handler.id,version:handler.version,digest:result.digest,verdict:result.verdict,definitionsUpdatedAt:result.definitionsUpdatedAt};
 }
 if(result.mime!==r.mime||result.kind!==r.kind||result.fullyDecoded!==true||result.activeContent!==false||result.embeddedFiles!==false||result.privateMetadata!==false||result.trailingBytes!==false||!result.metadata||typeof result.metadata!=='object')throw err();
 const f=r.mime==='image/png'?['width','height','frames']:r.mime==='audio/wav'?['durationMs','channels','sampleRate','streams']:['chars'];
 if(!keys(result.metadata,f)||f.some(k=>!int(result.metadata[k],1,10000000000)))throw err();
 return {id:handler.id,version:handler.version,digest:result.digest,mime:r.mime,kind:r.kind,fullyDecoded:true,activeContent:false,embeddedFiles:false,privateMetadata:false,trailingBytes:false,metadata:Object.fromEntries(f.map(k=>[k,result.metadata[k]]))};
}
/** Trusted server constructor. One connection/job at a time; handshake challenge
 * is fresh random and authenticated, so old packets cannot be replayed. */
export async function createMediaSidecarServer({socketPath,key,handlers,budget,policy}={}){
 config(socketPath,key,budget);await secureParent(socketPath);
 if(!policy||policy.maxFileBytes<budget.maxFileBytes||!handlers?.scanner?.inspect||!handlers?.decoder?.inspect||![handlers.scanner,handlers.decoder].every(h=>label(h.id)&&label(h.version)))throw err();
 const secret=Buffer.from(key),b=Object.freeze({...budget}),limits=Object.freeze({...policy});let active=null,closing=false,closedPromise=null;
 const server=createServer({allowHalfOpen:true},socket=>{
  socket.on('error',()=>{});
  if(closing||active){socket.destroy();return}
  const challenge=randomBytes(32).toString('hex'),controller=new AbortController();
  const slot={socket,controller,task:false,closed:false};active=slot;
  let header=Buffer.alloc(0),length=null,request=null,parts=[],received=0;
  let handshake,deadline;
  const clear=()=>{clearTimeout(handshake);clearTimeout(deadline)};
  const release=()=>{if(slot.closed&&!slot.task&&active===slot){clear();active=null}};
  const reject=()=>{controller.abort();socket.destroy()};
  const onClose=()=>{slot.closed=true;controller.abort();release()};
  socket.once('close',onClose);
  handshake=setTimeout(reject,b.handshakeTimeoutMs);deadline=setTimeout(reject,b.requestTimeoutMs);
  socket.write(frame({v:V,challenge,mac:hmac(secret,'challenge',[V,challenge])},H));
  socket.on('data',chunk=>{
   try{
    if(slot.task||controller.signal.aborted)throw err();
    let rest=chunk;
    if(!request){
     if(length===null){const need=4-header.length;header=Buffer.concat([header,rest.subarray(0,need)]);rest=rest.subarray(Math.min(need,rest.length));if(header.length<4)return;length=header.readUInt32BE();if(!int(length,1,H))throw err();header=Buffer.alloc(0)}
     const need=length-header.length;header=Buffer.concat([header,rest.subarray(0,need)]);rest=rest.subarray(Math.min(need,rest.length));if(header.length<length)return;
     request=JSON.parse(header.toString('utf8'));if(!requestOK(request,secret,challenge,b))throw err();clearTimeout(handshake);header=Buffer.alloc(0);
    }
    if(received+rest.length>request.size)throw err();if(rest.length){parts.push(rest);received+=rest.length}
   }catch{reject()}
  });
  socket.once('end',()=>{
   if(!request||controller.signal.aborted||received!==request.size){reject();return}
   const bytes=Buffer.concat(parts,received);parts=[];
   if(hash(bytes)!==request.digest){reject();return}
   slot.task=true;
   const handler=request.op==='scan'?handlers.scanner:handlers.decoder;
   (async()=>{
    try{
     const result=await handler.inspect({bytes,mime:request.mime,kind:request.kind,sha256:request.digest,limits,signal:controller.signal});
     if(controller.signal.aborted)return;
     if(hash(bytes)!==request.digest)throw err();
     socket.end(wireResponse(secret,request,true,sanitizeResult(handler,request,result),null));
    }catch{if(!controller.signal.aborted){try{socket.end(wireResponse(secret,request,false,null,'unavailable'))}catch{reject()}}}
    finally{slot.task=false;if(active===slot&&!controller.signal.aborted){clear();active=null}else release()}
   })();
  });
 });
 server.maxConnections=2; // second connection closed immediately; never queued in memory
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen({path:socketPath,backlog:2},()=>{server.removeListener('error',reject);resolve()})});
 server.on('error',()=>{closing=true;active?.controller.abort();active?.socket.destroy()});
 try{await chmod(socketPath,0o660)}catch(e){await new Promise(r=>server.close(r));throw e}
 return Object.freeze({status:()=>({busy:!!active,productionCertified:false}),close(){
  if(closedPromise)return closedPromise;closing=true;active?.controller.abort();active?.socket.destroy();
  closedPromise=new Promise(resolve=>server.close(()=>resolve()));return closedPromise;
 }});
}
async function inspectClient({socketPath,key,budget,op,input,expectedId,expectedVersion}){
 if(!input||!Buffer.isBuffer(input.bytes)||!Object.hasOwn(types,input.mime)||types[input.mime]!==input.kind||!int(input.bytes.length,1,budget.maxFileBytes)||!hex(input.sha256)||input.sha256!==hash(input.bytes)||input.signal?.aborted)throw err();
 await secureParent(socketPath);const st=await lstat(socketPath);if(!st.isSocket()||st.isSymbolicLink()||(st.mode&0o007)!==0)throw err();
 const bytes=Buffer.from(input.bytes);
 return new Promise((resolve,reject)=>{
  const socket=createConnection({path:socketPath,allowHalfOpen:true});let stage='challenge',buf=Buffer.alloc(0),request=null,done=false,reply=null;
  const cleanup=()=>{clearTimeout(deadline);clearTimeout(handshake);input.signal?.removeEventListener('abort',abort)};
  const finish=(e,x)=>{if(done)return;done=true;cleanup();socket.destroy();e?reject(err()):resolve(x)};
  const abort=()=>finish(err());
  const deadline=setTimeout(abort,budget.requestTimeoutMs),handshake=setTimeout(abort,budget.handshakeTimeoutMs);
  socket.once('error',abort);socket.once('close',()=>{if(!done)abort()});
  input.signal?.addEventListener('abort',abort,{once:true});if(input.signal?.aborted)abort();
  socket.on('data',chunk=>{
   if(done)return;
   try{
    const max=stage==='challenge'?H:R;if(buf.length+chunk.length>max+4)throw err();buf=Buffer.concat([buf,chunk]);if(buf.length<4)return;
    const n=buf.readUInt32BE();if(!int(n,1,max)||buf.length>n+4)throw err();if(buf.length<n+4)return;
    const obj=JSON.parse(buf.subarray(4).toString('utf8'));buf=Buffer.alloc(0);
    if(stage==='challenge'){
     if(!keys(obj,['v','challenge','mac'])||obj.v!==V||!hex(obj.challenge)||!equal(obj.mac,hmac(key,'challenge',[V,obj.challenge])))throw err();
     clearTimeout(handshake);request={v:V,challenge:obj.challenge,op,mime:input.mime,kind:input.kind,size:bytes.length,digest:input.sha256};request.mac=hmac(key,'request',reqTuple(request));
     stage='reply';socket.end(Buffer.concat([frame(request,H),bytes]));return;
    }
    if(reply||!keys(obj,['v','challenge','op','digest','ok','payload','code','mac'])||obj.v!==V||obj.challenge!==request.challenge||obj.op!==op||obj.digest!==request.digest||!equal(obj.mac,hmac(key,'response',resTuple(obj)))||obj.ok!==true||obj.code!==null||obj.payload?.id!==expectedId||obj.payload?.version!==expectedVersion||obj.payload?.digest!==request.digest)throw err();
    reply=obj.payload;
   }catch{abort()}
  });
  socket.once('end',()=>{if(reply&&buf.length===0)finish(null,reply);else abort()});
 });
}
/** Trusted API adapter. No caller path/command or model inputs are accepted.
 * Use with existing createMediaQuarantine; absent socket/auth fails closed. */
export function createMediaSidecarAdapters({socketPath,key,scannerVersion,decoderVersion,budget}={}){
 config(socketPath,key,budget);if(!label(scannerVersion)||!label(decoderVersion))throw err();
 const secret=Buffer.from(key),b=Object.freeze({...budget});
 const adapter=(op,id,version)=>Object.freeze({id,version,inspect:input=>inspectClient({socketPath,key:secret,budget:b,op,input,expectedId:id,expectedVersion:version})});
 return Object.freeze({scanner:adapter('scan','local-clamav',scannerVersion),decoder:adapter('decode','local-strict-ffmpeg',decoderVersion),productionCertified:false});
}
