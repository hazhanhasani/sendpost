/** Staged-only HTTP bridge. No production service is instantiated or enabled. */
const HARD_CAP=1024*1024; // only the independently tested initial staging profile
const requestId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const channelId=x=>typeof x==='string'&&/^-100\d{5,13}$/.test(x);
const assetId=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const exact=(x,fields)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const fields=['requestId','channelId','filename','mime','consent','rights','evidence','base64'];
const types=new Set(['image/png','audio/wav','text/plain']);
const sections=new Set(['media-upload','media-request','media-cancel','media-download']);
export const isMediaBridgeRoute=section=>sections.has(section);
const error=(status,code)=>({status,body:{ok:false,error:code}});
async function envelope(req,maxBytes){
 const cap=Math.ceil(maxBytes/3)*4+8192,length=req.headers['content-length'];
 if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type']||'')||typeof length!=='string'||!/^\d{1,8}$/.test(length)||Number(length)<1||Number(length)>cap||req.headers['transfer-encoding'])throw Error('invalid_media_request');
 const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>cap||n>Number(length))throw Error('media_request_too_large');chunks.push(c)}if(n!==Number(length))throw Error('invalid_media_request');
 const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
 if(!exact(data,fields)||!requestId(data.requestId)||!channelId(data.channelId)||!types.has(data.mime)||data.consent!==true||!['owner_provided','permission_granted','license_verified'].includes(data.rights)||typeof data.filename!=='string'||data.filename.length>180||typeof data.evidence!=='string'||data.evidence.length>400||typeof data.base64!=='string'||data.base64.length>Math.ceil(maxBytes/3)*4||data.base64.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(data.base64))throw Error('invalid_media_request');
 const bytes=Buffer.from(data.base64,'base64');if(bytes.length<1||bytes.length>maxBytes||bytes.toString('base64')!==data.base64)throw Error('invalid_media_request');
 const {base64,...metadata}=data;return {...metadata,bytes};
}
const safeCodes=new Set(['media_not_available','media_limit','duplicate_asset','media_already_pending','request_conflict','invalid_media','invalid_request','media_malware_detected','media_scan_unavailable','media_decode_unavailable','media_decode_rejected','media_validation_unavailable','media_validation_busy','media_validation_timeout','reservation_unavailable','media_storage_limit','media_admission_uncertain','media_write_failed','media_admission_unavailable','media_request_unavailable','asset_unavailable','cancelled','reservation_expired','write_uncertain','write_rolled_back','permission_or_quota_changed']);
function result(r){
 if(!r||typeof r.ok!=='boolean')return error(503,'media_unavailable');
 const o={ok:r.ok};if(['reserved','writing','completed','cancelled','failed','uncertain'].includes(r.state))o.state=r.state;if(requestId(r.requestId))o.requestId=r.requestId;if(typeof r.duplicate==='boolean')o.duplicate=r.duplicate;
 if(!r.ok){o.code=safeCodes.has(r.code)?r.code:'media_unavailable';return {status:409,body:o};}
 if(r.asset){const a=r.asset;if(!assetId(a.id)||typeof a.filename!=='string'||a.filename.length>180||!types.has(a.mime)||!Number.isSafeInteger(a.size)||a.size<1||a.size>HARD_CAP||!['image','audio','document'].includes(a.kind)||!['owner_provided','permission_granted','license_verified'].includes(a.rights)||typeof a.createdAt!=='string'||!Number.isFinite(Date.parse(a.createdAt))||new Date(a.createdAt).toISOString()!==a.createdAt)return error(503,'media_unavailable');o.asset={id:a.id,filename:a.filename,mime:a.mime,kind:a.kind,size:a.size,rights:a.rights,createdAt:a.createdAt};}
 return {status:200,body:o};
}
function query(url,keys){if([...url.searchParams.keys()].length!==keys.length||keys.some(k=>url.searchParams.getAll(k).length!==1))throw Error('invalid_media_request');return Object.fromEntries(keys.map(k=>[k,url.searchParams.get(k)]));}
export function createMediaHttpBridge({service,enabled=false,maxFileBytes=HARD_CAP}={}){
 if(typeof enabled!=='boolean'||!Number.isSafeInteger(maxFileBytes)||maxFileBytes<1||maxFileBytes>HARD_CAP||enabled&&!['upload','status','cancel','download'].every(k=>typeof service?.customer?.[k]==='function'))throw Error('invalid_media_bridge');
 let busy=false;
 return async ({section,method,req,url,user})=>{
  if(!enabled)return error(503,'media_unavailable');
  if(!user||!['customer','channel_manager'].includes(user.role))return error(403,'permission_denied');
  const mutating=['media-upload','media-cancel'].includes(section);
  if(method!==(mutating?'POST':'GET'))return error(405,'method_not_allowed');
  try{
   if(section==='media-upload'||section==='media-download'){
    if(busy)return error(429,'media_busy');busy=true;
    try{
     if(section==='media-upload'){if(url.search)return error(400,'invalid_media_request');return result(await service.customer.upload(user,await envelope(req,maxFileBytes)))}
     const x=query(url,['channelId','assetId']);if(!channelId(x.channelId)||!assetId(x.assetId))return error(400,'invalid_media_request');
     const r=await service.customer.download(user,x);if(!r?.ok)return result(r);
     const b=r.bytes,h=r.headers;if(!Buffer.isBuffer(b)||b.length<1||b.length>maxFileBytes||h?.['content-length']!==String(b.length)||h?.['content-type']!=='application/octet-stream'||h?.['x-content-type-options']!=='nosniff'||h?.['cache-control']!=='private, no-store'||typeof h?.['content-disposition']!=='string'||!/^attachment; filename\*=UTF-8''[A-Za-z0-9_.!~%\-]+$/.test(h['content-disposition'])||h['content-disposition'].length>2048)return error(503,'media_unavailable');
     return {status:200,bytes:b,headers:{'Content-Type':'application/octet-stream','Content-Length':String(b.length),'Content-Disposition':h['content-disposition'],'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}};
    }finally{busy=false}
   }
   if(section==='media-request'){const x=query(url,['requestId']);return requestId(x.requestId)?result(await service.customer.status(user,x)):error(400,'invalid_media_request')}
   if(section==='media-cancel'){
    // Small exact request envelope; no media bytes or tenant/actor overrides.
    if(url.search||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type']||'')||req.headers['transfer-encoding']||!/^[0-9]{1,4}$/.test(req.headers['content-length']||'')||Number(req.headers['content-length'])>1024)return error(400,'invalid_media_request');
    let n=0;const chunks=[];for await(const c of req){n+=c.length;if(n>1024)return error(400,'invalid_media_request');chunks.push(c)}
    const x=JSON.parse(Buffer.concat(chunks).toString('utf8'));return exact(x,['requestId'])&&requestId(x.requestId)?result(await service.customer.cancel(user,x)):error(400,'invalid_media_request');
   }
   return error(404,'media_unavailable');
  }catch{return error(400,'invalid_media_request')}
 };
}
