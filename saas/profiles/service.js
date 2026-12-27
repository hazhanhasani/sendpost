import {createHash} from 'node:crypto';
import {profileLimits,normalizeLegacyProfile,validateProfileShape} from './policy.js';

const fail=code=>{throw Error(code)};
const validId=x=>typeof x==='string'&&x===x.trim()&&x.length>0&&x.length<=128&&/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(x);
const actor=x=>typeof x==='string'&&x===x.trim()&&/^[1-9]\d{0,15}$/.test(x);
const channel=x=>typeof x==='string'&&x===x.trim()&&/^-100\d{1,13}$/.test(x);
const scoped=(x,needsChannel=true)=>!!x&&validId(x.tenantId)&&actor(x.actorId)&&(!needsChannel||channel(x.channelId));
const consentRights=new Set(['owner_provided','permission_granted','license_verified']);
const bounded=(x,n)=>typeof x==='string'&&x===x.trim()&&x.length>=1&&Array.from(x).length<=n&&!/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(x);
const sampleText=x=>typeof x==='string'&&x===x.trim()&&Array.from(x).length>=1&&Array.from(x).length<=2000&&Buffer.byteLength(x)<=8000&&!/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(x);
const revision=x=>Number.isSafeInteger(x)&&x>=0&&x<2147483647;
const readableRevision=x=>Number.isSafeInteger(x)&&x>=0&&x<=2147483647;
const date=x=>x instanceof Date?x.toISOString():x;
const fingerprint=x=>createHash('sha256').update(x.normalize('NFKC').replace(/\s+/gu,' ').trim(),'utf8').digest('hex');
const db=async fn=>{try{return await fn()}catch(error){fail(error?.message==='invalid_profile'?'invalid_profile':'profile_store_failed')}};
function safeRow(row){
 if(!row||!channel(row.channelId)||!readableRevision(row.revision))return null;
 const limits=profileLimits(row.planLimits);
 return {channelId:row.channelId,title:String(row.title??'').slice(0,200),revision:row.revision,profile:normalizeLegacyProfile(row.profile,row.planLimits),limits};
}
function sampleMeta(row){
 return {id:row.id,text:row.text,rights:row.rights,attribution:row.attribution??null,expiresAt:date(row.expiresAt),createdAt:date(row.createdAt)};
}
const average=(v,n)=>Math.round(v/n);
export function createProfileService(repo,{clock=()=>Date.now()}={}){
 if(!repo||['list','get','update','addSample','listSamples','revokeSample'].some(k=>typeof repo[k]!=='function')||typeof clock!=='function')fail('invalid_profile_service');
 const now=()=>{const t=clock();if(!Number.isSafeInteger(t)||t<=0)fail('invalid_profile_context');return t};
 return {
  async list(input){
   if(!scoped(input,false))fail('invalid_profile_context');
   const rows=await db(()=>repo.list({tenantId:input.tenantId,actorId:input.actorId,time:now()}));
   return (Array.isArray(rows)?rows:[]).slice(0,100).flatMap(r=>{try{const row=safeRow(r);return row?[row]:[]}catch{return []}});
  },
  async get(input){
   if(!scoped(input))fail('invalid_profile_context');
   const row=await db(()=>repo.get({tenantId:input.tenantId,actorId:input.actorId,channelId:input.channelId,time:now()}));
   return row?.channelId===input.channelId?safeRow(row):null;
  },
  async update(input){
   if(!scoped(input)||!revision(input.expectedRevision))fail('invalid_profile_context');
   const profile=validateProfileShape(input.profile);
   const result=await db(()=>repo.update({tenantId:input.tenantId,actorId:input.actorId,channelId:input.channelId,expectedRevision:input.expectedRevision,profile,time:now()}));
   // The repository validates current immutable plan limits and CAS revision
   // inside one transaction; this method never accepts client-provided limits.
   if(result?.ok===true){const row=result.row?.channelId===input.channelId?safeRow(result.row):null;if(!row||row.revision!==input.expectedRevision+1)fail('profile_store_failed');return {ok:true,...row}}
   return {ok:false,code:['profile_conflict','invalid_profile','profile_not_available'].includes(result?.code)?result.code:'profile_not_available'};
  },
  async addSample(input){
   if(!scoped(input))fail('invalid_profile_context');
   if(input.consent!==true||!consentRights.has(input.rights)||!bounded(input.evidence,400))fail('sample_consent_required');
   const time=now(),expires=Date.parse(input.expiresAt);
   if(!Number.isFinite(expires)||expires<=time||expires>time+90*86400000||!sampleText(input.text)||(input.attribution!==undefined&&input.attribution!==null&&!bounded(input.attribution,200)))fail('invalid_profile_sample');
   const text=input.text.normalize('NFC');
   return db(()=>repo.addSample({tenantId:input.tenantId,actorId:input.actorId,channelId:input.channelId,text,consent:true,rights:input.rights,evidence:input.evidence,
    attribution:input.attribution??null,expiresAt:new Date(expires).toISOString(),fingerprint:fingerprint(text),time}));
  },
  async listSamples(input){
   if(!scoped(input))fail('invalid_profile_context');
   const time=now(),rows=await db(()=>repo.listSamples({tenantId:input.tenantId,actorId:input.actorId,channelId:input.channelId,time}));
   return Array.isArray(rows)?rows.filter(r=>Date.parse(r.expiresAt)>time&&sampleText(r.text)&&consentRights.has(r.rights)).slice(0,20).map(sampleMeta):null;
  },
  // Privacy revocation remains available to the authenticated channel manager
  // even when a subscription expires or the channel loses verification.
  async revokeSample(input){
   if(!scoped(input)||!validId(input.sampleId))fail('invalid_profile_context');
   return await db(()=>repo.revokeSample({tenantId:input.tenantId,actorId:input.actorId,channelId:input.channelId,sampleId:input.sampleId,time:now()}))===true;
  },
  async styleHints(input){
   if(!scoped(input))fail('invalid_profile_context');
   const time=now(),ctx={tenantId:input.tenantId,actorId:input.actorId,channelId:input.channelId,time};
   // No sample body is sent to any model. Only active subscribers can derive
   // numeric guidance, and consent/expiry are checked on each read.
   if(!await db(()=>repo.get(ctx)))return {trust:'aggregate_only',sampleCount:0};
   const rows=await db(()=>repo.listSamples(ctx));
   const examples=(Array.isArray(rows)?rows:[]).filter(r=>Date.parse(r.expiresAt)>time&&sampleText(r.text)&&consentRights.has(r.rights)).slice(0,20);
   const n=examples.length;if(n<3)return {trust:'aggregate_only',sampleCount:n};
   let chars=0,lines=0,sentences=0,emoji=0,tags=0;
   for(const e of examples){const x=e.text;chars+=Array.from(x).length;lines+=x.split('\n').length;sentences+=x.split(/[.!؟?。؛]+/u).filter(s=>s.trim()).length;emoji+=(x.match(/\p{Extended_Pictographic}/gu)??[]).length;tags+=(x.match(/#[\p{L}\p{N}_]+/gu)??[]).length}
   return {trust:'aggregate_only',sampleCount:n,averageChars:average(chars,n),averageLines:average(lines,n),averageSentences:average(sentences,n),averageEmoji:average(emoji,n),averageHashtags:average(tags,n)};
  }
 };
}
