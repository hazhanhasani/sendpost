import {canAdmin} from './auth.js';
import {tenantTransaction} from '../core/store.js';
const invalid=()=>{throw Error('invalid_admin_control')};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const actor=x=>typeof x==='string'&&/^[1-9][0-9]{0,15}$/.test(x);
const channel=x=>typeof x==='string'&&/^-100\d{1,13}$/.test(x);
const clock=x=>typeof x==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const zone=x=>{if(typeof x!=='string'||x.length>100||x!==x.trim())return false;try{new Intl.DateTimeFormat('en',{timeZone:x});return true}catch{return false}};
export function validateAdminControl(section,b){
 if(section==='users'){
  if(!exact(b,['action','tenantId','userId','disabled','confirm'])||b.action!=='set_disabled'||!id(b.tenantId)||!actor(b.userId)||typeof b.disabled!=='boolean'||b.confirm!==true)invalid();
 }else if(section==='channels'){
  if(!exact(b,['action','tenantId','channelId','paused','timezone','quietStart','quietEnd','publicationMode','confirm'])||b.action!=='set_channel'||!id(b.tenantId)||!channel(b.channelId)||typeof b.paused!=='boolean'||!zone(b.timezone)||!clock(b.quietStart)||!clock(b.quietEnd)||!['draft','approval'].includes(b.publicationMode)||b.confirm!==true)invalid();
 }else invalid();
 return structuredClone(b)
}
export function createAdminControlService(repo){
 if(typeof repo?.mutate!=='function')throw Error('admin_control_unavailable');
 return {async mutate({principal,section,input}={}){
  const permission=section==='users'?'users.write':section==='channels'?'channels.write':null;
  if(!permission||!canAdmin(principal,permission)||!['super_admin','administrator'].includes(principal.role))throw Error('permission_denied');
  const b=validateAdminControl(section,input);
  return repo.mutate({principalId:principal.id,role:principal.role,...b});
 }}
}
const one=async(c,sql,p=[])=>(await c.query(sql,p)).rows[0]??null;
const deny=()=>({ok:false,code:'permission_denied'}),missing=()=>({ok:false,code:'record_unavailable'});
export function createAdminControlRepository(pool){return {async mutate(input){
 return tenantTransaction(pool,input.tenantId,async c=>{
  const owner=await one(c,"SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role=$2 AND role IN ('super_admin','administrator') FOR SHARE",[input.principalId,input.role]);
  if(!owner)return deny();
  const t=await one(c,'SELECT id,disabled FROM saas_tenants WHERE id=$1 FOR SHARE',[input.tenantId]);if(!t)return missing();
  if(input.action==='set_disabled'){
   const row=await one(c,"SELECT u.id,u.disabled FROM saas_users u JOIN saas_members m ON m.user_id=u.id WHERE m.tenant_id=$1 AND u.id=$2 AND m.role IN ('customer','channel_manager') FOR UPDATE OF u FOR SHARE OF m",[input.tenantId,input.userId]);if(!row)return missing();
   if(row.disabled===input.disabled)return {ok:true,unchanged:true,disabled:row.disabled};
   await c.query('UPDATE saas_users SET disabled=$1 WHERE id=$2',[input.disabled,input.userId]);
   if(input.disabled&&/^8[0-9]{15}$/.test(input.userId))await c.query('UPDATE saas_web_invites SET session_digest=NULL,session_until=NULL WHERE user_id=$1 AND tenant_id=$2',[input.userId,input.tenantId]);
   await c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[input.tenantId,input.principalId,input.disabled?'admin.user.disable':'admin.user.enable',input.userId]);
   return {ok:true,disabled:input.disabled};
  }
  if(input.action==='set_channel'){
   const ch=await one(c,'SELECT id,verified,paused,publication_mode,time_zone,quiet_start,quiet_end FROM saas_channels WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[input.tenantId,input.channelId]);if(!ch)return missing();
   if(!input.paused){
    if(t.disabled||!ch.verified)return {ok:false,code:'channel_unverified'};
    const active=await one(c,'SELECT id FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL AND starts_at<=now() AND ends_at>now() ORDER BY starts_at DESC LIMIT 1 FOR SHARE',[input.tenantId]);if(!active)return {ok:false,code:'subscription_required'};
   }
   if(ch.paused===input.paused&&ch.publication_mode===input.publicationMode&&ch.time_zone===input.timezone&&ch.quiet_start===input.quietStart&&ch.quiet_end===input.quietEnd)return {ok:true,unchanged:true};
   await c.query('UPDATE saas_channels SET paused=$3,publication_mode=$4,time_zone=$5,quiet_start=$6,quiet_end=$7 WHERE tenant_id=$1 AND id=$2',[input.tenantId,input.channelId,input.paused,input.publicationMode,input.timezone,input.quietStart,input.quietEnd]);
   await c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[input.tenantId,input.principalId,'admin.channel.settings',input.channelId]);
   return {ok:true,paused:input.paused,publicationMode:input.publicationMode};
  }
  return deny()
 })
}}}
