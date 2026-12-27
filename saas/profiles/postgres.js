import {createHash,randomUUID} from 'node:crypto';
import {validateContentProfile} from './policy.js';

const one=async(c,sql,p=[])=>((await c.query(sql,p)).rows[0]??null);
const fail=code=>({ok:false,code});
const selector='id AS "channelId",title,profile,profile_revision AS revision';
const validId=x=>typeof x==='string'&&x===x.trim()&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
async function tenantTx(pool,input,fn){
 if(!validId(input.tenantId))throw Error('invalid_profile_context');
 if(pool.scoped){await pool.scoped.query("SELECT set_config('app.tenant_id',$1,true)",[input.tenantId]);return fn(pool.scoped)}
 const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('app.tenant_id',$1,true)",[input.tenantId]);const r=await fn(c);await c.query('COMMIT');return r}
 catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}
}
async function member(c,i){
 return !!await one(c,"SELECT u.id FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id WHERE m.tenant_id=$1 AND m.user_id=$2 AND NOT u.disabled AND NOT t.disabled AND m.role IN ('customer','channel_manager') FOR SHARE OF t,m,u",[i.tenantId,i.actorId]);
}
async function plan(c,i){
 return one(c,"SELECT limits FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL AND starts_at<=$2 AND ends_at>$2 ORDER BY starts_at DESC,id DESC LIMIT 1 FOR SHARE",[i.tenantId,new Date(i.time)]);
}
async function channelRow(c,i,{verified=true,lock=false}={}){
 return one(c,'SELECT '+selector+' FROM saas_channels WHERE tenant_id=$1 AND id=$2'+(verified?' AND verified':'')+(lock?' FOR UPDATE':' FOR SHARE'),[i.tenantId,i.channelId]);
}
const audit=(c,i,action,target=i.channelId)=>c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[i.tenantId,i.actorId,action,target]);
const sampleRights=new Set(['owner_provided','permission_granted','license_verified']);
const digest=x=>createHash('sha256').update(x.normalize('NFKC').replace(/\s+/gu,' ').trim(),'utf8').digest('hex');
const validExpiry=i=>Number.isFinite(Date.parse(i.expiresAt))&&Date.parse(i.expiresAt)>i.time&&Date.parse(i.expiresAt)<=i.time+90*86400000;
function validSample(i){
 return i.consent===true&&sampleRights.has(i.rights)&&typeof i.evidence==='string'&&i.evidence===i.evidence.trim()&&Array.from(i.evidence).length>0&&Array.from(i.evidence).length<=400&&!/[\p{Cc}]/u.test(i.evidence)&&
 typeof i.text==='string'&&i.text===i.text.trim()&&Array.from(i.text).length>0&&Array.from(i.text).length<=2000&&Buffer.byteLength(i.text)<=8000&&!/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(i.text)&&
 (i.attribution===null||(typeof i.attribution==='string'&&Array.from(i.attribution).length<=200&&!/[\p{Cc}]/u.test(i.attribution)))&&i.fingerprint===digest(i.text)&&validExpiry(i);
}
const purgeExpired=(c,i)=>c.query('DELETE FROM saas_profile_samples WHERE tenant_id=$1 AND channel_id=$2 AND expires_at<=$3',[i.tenantId,i.channelId,new Date(i.time)]);
/** No production network, billing action, model call or publisher dependency. */
export function createProfileRepository(pool){
 if(!pool?.scoped&&typeof pool?.connect!=='function')throw Error('invalid_profile_repository');
 const tx=(i,fn)=>tenantTx(pool,i,fn);
 return {
  async list(i){return tx(i,async c=>{
   if(!await member(c,i))return [];
   const sub=await plan(c,i);if(!sub)return [];
   const channels=(await c.query('SELECT '+selector+' FROM saas_channels WHERE tenant_id=$1 AND verified ORDER BY created_at DESC LIMIT 100',[i.tenantId])).rows;
   return channels.map(row=>({...row,planLimits:sub.limits}));
  })},
  async get(i){return tx(i,async c=>{
   if(!await member(c,i))return null;
   const sub=await plan(c,i);if(!sub)return null;
   const row=await channelRow(c,i);return row?{...row,planLimits:sub.limits}:null;
  })},
  async update(i){return tx(i,async c=>{
   if(!await member(c,i))return fail('profile_not_available');
   const sub=await plan(c,i);if(!sub)return fail('profile_not_available');
   const row=await channelRow(c,i,{lock:true});if(!row)return fail('profile_not_available');
   if(row.revision!==i.expectedRevision)return fail('profile_conflict');
   let profile;try{profile=validateContentProfile(i.profile,sub.limits)}catch{return fail('invalid_profile')}
   const updated=await one(c,'UPDATE saas_channels SET profile=$3::jsonb,profile_revision=profile_revision+1 WHERE tenant_id=$1 AND id=$2 AND profile_revision=$4 AND verified RETURNING '+selector,[i.tenantId,i.channelId,JSON.stringify(profile),i.expectedRevision]);
   if(!updated)return fail('profile_conflict');
   await audit(c,i,'profile.update');
   return {ok:true,row:{...updated,planLimits:sub.limits}};
  })},
  async addSample(i){return tx(i,async c=>{
   if(!validSample(i))return fail('sample_consent_required');
   if(!await member(c,i)||!await plan(c,i)||!await channelRow(c,i,{lock:true}))return fail('profile_not_available');
   // Serialize against other additions/revocations via the channel lock.
   await purgeExpired(c,i);
   const prior=await one(c,'SELECT id FROM saas_profile_samples WHERE tenant_id=$1 AND channel_id=$2 AND fingerprint=$3',[i.tenantId,i.channelId,i.fingerprint]);
   if(prior)return {ok:true,duplicate:true,sampleId:prior.id};
   const count=await one(c,'SELECT count(*)::int AS n FROM saas_profile_samples WHERE tenant_id=$1 AND channel_id=$2',[i.tenantId,i.channelId]);
   if((count?.n??0)>=20)return fail('sample_limit');
   const id=randomUUID();
   const put=await one(c,'INSERT INTO saas_profile_samples(tenant_id,channel_id,id,fingerprint,body,rights,consent_evidence,consented_by,consented_at,expires_at,attribution) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(tenant_id,channel_id,fingerprint) DO NOTHING RETURNING id',[i.tenantId,i.channelId,id,i.fingerprint,i.text,i.rights,i.evidence,i.actorId,new Date(i.time),i.expiresAt,i.attribution]);
   if(!put)return fail('profile_conflict');
   await audit(c,i,'profile.sample.consent',put.id);return {ok:true,duplicate:false,sampleId:put.id};
  })},
  async listSamples(i){return tx(i,async c=>{
   // Keep privacy controls accessible without an active subscription or current
   // Telegram verification; still require same-tenant membership and channel.
   if(!await member(c,i)||!await channelRow(c,i,{verified:false,lock:true}))return null;
   await purgeExpired(c,i);
   const rows=(await c.query("SELECT id,body AS text,rights,attribution,consented_at AS \"createdAt\",expires_at AS \"expiresAt\" FROM saas_profile_samples WHERE tenant_id=$1 AND channel_id=$2 AND expires_at>$3 ORDER BY consented_at DESC LIMIT 20",[i.tenantId,i.channelId,new Date(i.time)])).rows;
   return rows;
  })},
  async revokeSample(i){return tx(i,async c=>{
   if(!await member(c,i)||!await channelRow(c,i,{verified:false,lock:true}))return false;
   const removed=await one(c,'DELETE FROM saas_profile_samples WHERE tenant_id=$1 AND channel_id=$2 AND id=$3 RETURNING id',[i.tenantId,i.channelId,i.sampleId]);
   if(!removed)return false;
   await audit(c,i,'profile.sample.revoke',i.sampleId);return true;
  })}
 };
}
