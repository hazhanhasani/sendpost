import {createDraftService,draftProfilePolicy} from '../ai/drafts.js';
import {readAIRuntime} from '../ai/runtime-admission.js';
import {verifiedAILimits} from '../ai/postgres.js';
import {clipUtf16} from './manual-draft-menu.js';
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const safeChannel=x=>typeof x==='string'&&/^-[1-9][0-9]{0,19}$/.test(x);
const safeText=x=>clipUtf16(String(x??'').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' '),150);
const validOffset=x=>Number.isSafeInteger(x)&&x>=0&&x<=96&&x%8===0;
const validRevision=x=>Number.isSafeInteger(x)&&x>=0&&x<=2147483647;
const validRequest=x=>typeof x==='string'&&/^bot-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const validSelected=x=>x&&safeChannel(x.channelId)&&safeId(x.subscriptionId)&&validRevision(x.profileRevision)&&validRevision(x.runtimeRevision)&&x.runtimeRevision>0;
const exactSnapshot=x=>({subscriptionId:x.subscriptionId,profileRevision:x.profileRevision,runtimeRevision:x.runtimeRevision});
const freshPair=(gate,limits)=>{const models=gate.eligibleModels.filter(m=>limits.allowedModelIds.includes(m.id));return models.some(m=>m.roles.includes('writer')&&models.some(n=>n.id!==m.id&&n.roles.includes('editor')))};
const statusView=r=>({requestId:r.id,title:safeText(r.title),channelId:r.channel_id,state:r.status,createdAt:new Date(r.created_at).toISOString()});
// Before the webhook takes shared membership locks, confirm actions serialize
// only the actor's current tenant. The draft service then rechecks entitlement.
export function lockBotDraftTenant(c,userId){
 return c.query('SELECT t.id FROM saas_tenants t JOIN saas_members m ON m.tenant_id=t.id WHERE m.user_id=$1 FOR UPDATE OF t',[userId]);
}
// This adapter runs only inside the same authenticated customer-bot transaction as
// the update journal, session and reply outbox. It never has a transport or key resolver.
export function createBotDraftRequests(pool,{enabled=false}={}){
 const service=createDraftService(pool,{enabled,requireCanonical:true,admission:c=>readAIRuntime(c)});
 const c=pool.scoped;
 const own=(u)=>u&&safeId(u.tenantId)&&/^[1-9][0-9]{0,19}$/.test(u.id)&&['customer','channel_manager'].includes(u.role);
 return {
  async options(u){
   if(!enabled||!own(u))return [];
   const gate=await readAIRuntime(c);if(!gate.enabled)return [];
   const sub=(await c.query(`SELECT id,limits FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL
     AND starts_at<=now() AND ends_at>now() ORDER BY starts_at DESC,id DESC LIMIT 1`,[u.tenantId])).rows[0];
   const limits=verifiedAILimits(sub?.limits);
   if(!limits||!Number.isSafeInteger(sub.limits.channels)||sub.limits.channels<1||!freshPair(gate,limits))return [];
   // Earlier unverified or paused channels still occupy their purchased slots.
   const rows=(await c.query("SELECT id,title,verified,paused,profile,profile_revision FROM saas_channels WHERE tenant_id=$1 ORDER BY created_at,id LIMIT $2",[u.tenantId,Math.min(sub.limits.channels,100)])).rows;
   return rows.filter(r=>r.verified&&!r.paused&&draftProfilePolicy({tenantId:u.tenantId,channelId:r.id,profile:r.profile,limits:sub.limits,requireCanonical:true,profileRevision:r.profile_revision}))
    .map(r=>({channelId:r.id,title:safeText(r.title),language:safeText(r.profile.language),topic:safeText(r.profile.topic),style:safeText(r.profile.style),profileRevision:r.profile_revision,subscriptionId:sub.id,runtimeRevision:gate.revision}));
  },
  async page(u,offset=0){
   if(!own(u)||!validOffset(offset))return {items:[],hasNext:false};
   const rows=(await c.query(`SELECT j.id,j.channel_id,j.status,j.created_at,ch.title FROM saas_ai_draft_requests j JOIN saas_channels ch ON ch.tenant_id=j.tenant_id AND ch.id=j.channel_id
    WHERE j.tenant_id=$1 AND j.actor_id=$2 ORDER BY j.created_at DESC,j.id DESC LIMIT 9 OFFSET $3`,[u.tenantId,u.id,offset])).rows;
   return {items:rows.slice(0,8).map(statusView),hasNext:rows.length>8&&offset<96};
  },
  async review(u,requestId){
   if(!own(u)||!safeId(requestId))return null;
   const r=(await c.query(`SELECT j.id,j.channel_id,j.status,j.created_at,ch.title,p.body FROM saas_ai_draft_requests j
    JOIN saas_channels ch ON ch.tenant_id=j.tenant_id AND ch.id=j.channel_id
    LEFT JOIN saas_posts p ON p.tenant_id=j.tenant_id AND p.channel_id=j.channel_id AND p.id=j.post_id
    WHERE j.tenant_id=$1 AND j.actor_id=$2 AND j.id=$3`,[u.tenantId,u.id,requestId])).rows[0];
   return r?{...statusView(r),body:r.status==='completed'&&typeof r.body==='string'?r.body:null}:null;
  },
  async prepare(u,selected,requestId){
   if(!enabled||!own(u)||!validSelected(selected)||!validRequest(requestId))return {ok:false,code:'invalid_request'};
   // Existing orchestrator checks immutable subscription / profile / runtime revision,
   // channel state, model pair, approved sources and pending capacity again.
   const r=await service.prepare({tenantId:u.tenantId,actorId:u.id,channelId:selected.channelId,requestId,expected:exactSnapshot(selected)});
   if(r.ok&&!r.duplicate)await c.query("INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,'customer.ai.draft.request',$3)",[u.tenantId,u.id,requestId]);
   return r;
  }
 };
}
