import {tenantTransaction} from './store.js';
import {activeChannels} from './entitled-channels.js';
export const channelSettingsId=x=>typeof x==='string'&&/^-100\d{1,13}$/.test(x);
export const channelSettingsTime=x=>typeof x==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x);
export const channelSettingsZone=x=>{if(typeof x!=='string'||x.length>100||!/^(?:[A-Za-z][A-Za-z0-9_+/-]*|[+-]\d{2}(?::?\d{2})?)$/.test(x))return false;try{new Intl.DateTimeFormat('en',{timeZone:x});return true}catch{return false}};
export const validChannelSettings=x=>!!x&&channelSettingsId(x.channelId)&&typeof x.verified==='boolean'&&typeof x.paused==='boolean'&&['draft','approval','automatic'].includes(x.publicationMode)&&channelSettingsZone(x.timezone)&&channelSettingsTime(x.quietStart)&&channelSettingsTime(x.quietEnd);
const keys=['channelId','verified','paused','publicationMode','timezone','quietStart','quietEnd'];
const select='SELECT id AS "channelId",title,verified,paused,publication_mode AS "publicationMode",time_zone AS timezone,quiet_start AS "quietStart",quiet_end AS "quietEnd" FROM saas_channels';
const one=async(c,sql,p=[])=>(await c.query(sql,p)).rows[0]??null;
const deny=code=>({ok:false,code});
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const member=(c,u)=>one(c,"SELECT t.id FROM saas_tenants t JOIN saas_members m ON m.tenant_id=t.id JOIN saas_users u ON u.id=m.user_id WHERE t.id=$1 AND NOT t.disabled AND u.id=$2 AND NOT u.disabled AND m.role IN ('customer','channel_manager') FOR SHARE OF t,m,u",[u.tenantId,u.id]);
const lockedChannel=(c,u,id)=>one(c,select+' WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[u.tenantId,id]);
const audit=(c,u,id,action)=>c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[u.tenantId,u.id,action,id]);
// Stop is one-way. Publication workers lock/recheck the same channel row before
// authorizing a send; a send already authorized before the stop may complete.
// Time edits never alter pause, publication mode, quota timezone or admission.
export function createChannelSettings(pool){
 return {
  async page(u,offset=0){
   if(!Number.isSafeInteger(offset)||offset<0||offset>96||offset%8!==0)return {items:[],hasNext:false};
   return tenantTransaction(pool,u.tenantId,async c=>{if(!await member(c,u))return {items:[],hasNext:false};const r=(await c.query(select+' WHERE tenant_id=$1 ORDER BY created_at,id LIMIT 9 OFFSET $2',[u.tenantId,offset])).rows;return {items:r.slice(0,8),hasNext:r.length>8&&offset<96};});
  },
  async review(u,id){
   if(!channelSettingsId(id))return null;
   return tenantTransaction(pool,u.tenantId,async c=>await member(c,u)?one(c,select+' WHERE tenant_id=$1 AND id=$2',[u.tenantId,id]):null);
  },
  async pause(u,id){
   if(!channelSettingsId(id))return deny('invalid_action');
   return tenantTransaction(pool,u.tenantId,async c=>{
    if(!await member(c,u))return deny('permission_denied');
    const ch=await lockedChannel(c,u,id);if(!ch)return deny('channel_unavailable');
    if(ch.paused)return {ok:true,unchanged:true};
    await c.query('UPDATE saas_channels SET paused=true WHERE tenant_id=$1 AND id=$2',[u.tenantId,id]);
    await audit(c,u,id,'customer.channel.pause');return {ok:true};
   });
  },
  async edit(u,input){
   if(!exact(input,['expected','timezone','quietStart','quietEnd'])||!exact(input.expected,keys)||!validChannelSettings(input.expected)||!input.expected.verified||!channelSettingsZone(input.timezone)||!channelSettingsTime(input.quietStart)||!channelSettingsTime(input.quietEnd))return deny('invalid_action');
   const expected=input.expected,id=expected.channelId;
   return tenantTransaction(pool,u.tenantId,async c=>{
    if(!await member(c,u))return deny('permission_denied');
    if(!expected.paused){const plan=await activeChannels(c,u.tenantId,true);if(!plan?.rows.some(r=>r.id===id&&r.verified))return deny('subscription_required');}
    const current=await lockedChannel(c,u,id);
    if(!validChannelSettings(current)||keys.some(k=>current[k]!==expected[k]))return deny('channel_changed');
    if(current.timezone===input.timezone&&current.quietStart===input.quietStart&&current.quietEnd===input.quietEnd)return {ok:true,unchanged:true};
    await c.query('UPDATE saas_channels SET time_zone=$3,quiet_start=$4,quiet_end=$5 WHERE tenant_id=$1 AND id=$2',[u.tenantId,id,input.timezone,input.quietStart,input.quietEnd]);
    await audit(c,u,id,'customer.channel.time_settings');return {ok:true};
   });
  }
 };
}
