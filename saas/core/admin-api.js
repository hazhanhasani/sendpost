import {canAdmin} from '../admin/auth.js';
const cols=(keys)=>keys.map(key=>({key}));
const spec={
 users:{perm:'users.read',sql:'SELECT u.id,u.display_name,u.locale,u.disabled,m.role,m.tenant_id FROM saas_users u JOIN saas_members m ON u.id=m.user_id ORDER BY u.created_at DESC LIMIT 200',cols:['id','display_name','locale','disabled','role','tenant_id']},
 plans:{perm:'billing.read',sql:'SELECT p.id,p.name,p.active,v.amount,v.currency,v.duration_days FROM billing_plans p LEFT JOIN billing_plan_versions v ON p.current_version_id=v.id ORDER BY p.id LIMIT 200',cols:['id','name','active','amount','currency','duration_days']},
 financial:{perm:'billing.read',sql:'SELECT order_id,tenant_id,amount,currency,paid_at,refunded_at FROM billing_payments ORDER BY paid_at DESC LIMIT 200',cols:['order_id','tenant_id','amount','currency','paid_at','refunded_at']},
 providers:{perm:'system.read',sql:'SELECT id,provider_id,enabled,priority,input_microusd_per_million_tokens,output_microusd_per_million_tokens,timeout_ms FROM saas_ai_models ORDER BY priority LIMIT 200',cols:['id','provider_id','enabled','priority','input_microusd_per_million_tokens','output_microusd_per_million_tokens','timeout_ms']},
 audit:{perm:'audit.read',sql:'SELECT tenant_id,actor_id,action,target_id,created_at FROM saas_audit ORDER BY created_at DESC LIMIT 200',cols:['tenant_id','actor_id','action','target_id','created_at']},
 system:{perm:'system.read',sql:'SELECT name,enabled FROM saas_feature_flags ORDER BY name',cols:['name','enabled']}
};
const tenantSpec={
 channels:{perm:'channels.read',sql:'SELECT tenant_id,id,title,verified,paused,publication_mode FROM saas_channels WHERE tenant_id=$1 LIMIT 100',cols:['tenant_id','id','title','verified','paused','publication_mode']},
 queues:{perm:'system.read',sql:'SELECT tenant_id,id,state,scheduled_at,attempts,last_error_code FROM saas_jobs WHERE tenant_id=$1 ORDER BY scheduled_at DESC LIMIT 100',cols:['tenant_id','id','state','scheduled_at','attempts','last_error_code']},
 support:{perm:'support.read',sql:'SELECT tenant_id,id,subject,state,created_at FROM saas_support_tickets WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 100',cols:['tenant_id','id','subject','state','created_at']}
};
const validPositive=(x,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>0&&x<=max;
export function validatePlan(p){
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['planId','name','amount','durationDays','active','limits'].includes(k)))return null;
 const l=p.limits,types=['text','image','album','mixed','video','poll','file'];
 if(typeof p.planId!=='string'||!/^[a-z0-9_-]{1,64}$/.test(p.planId)||typeof p.name!=='string'||!p.name.trim()||p.name.length>128||!validPositive(p.amount,2147483647)||!validPositive(p.durationDays,3660)||typeof p.active!=='boolean'||!l||Object.keys(l).some(k=>!['channels','posts','postTypes'].includes(k))||!validPositive(l.channels)||!validPositive(l.posts)||!Array.isArray(l.postTypes)||!l.postTypes.length||new Set(l.postTypes).size!==l.postTypes.length||!l.postTypes.every(x=>types.includes(x)))return null;
 return {planId:p.planId,name:p.name.trim(),amount:p.amount,durationDays:p.durationDays,active:p.active,limits:{channels:l.channels,posts:l.posts,postTypes:[...l.postTypes]}}
}
export function createAdminApi(store,repo,botConfiguration){
 return async function({principal,section,method,body}){
  if(section==='bot'){
   if(!canAdmin(principal,'system.write')||principal.role!=='super_admin')return {status:403,body:{error:'permission_denied'}};
   if(!botConfiguration)return {status:503,body:{error:'bot_configuration_unavailable'}};
   try{
    if(method==='POST'){
     if(!body||Object.keys(body).some(k=>k!=='token')||typeof body.token!=='string')return {status:400,body:{error:'invalid_bot_token'}};
     const result=await botConfiguration.configure({token:body.token,principalId:principal.id});
     return {status:200,body:{ok:true,username:result.username,botId:result.botId,status:'pending_activation'}}
    }
    const result=await botConfiguration.status({principalId:principal.id});
    return {status:200,body:{items:result.configured?[{username:result.username,botId:result.botId,configuredAt:result.updatedAt,status:'pending_activation'}]:[],columns:cols(['username','botId','configuredAt','status'])}}
   }catch(e){const code=['permission_denied','invalid_bot_token','legacy_bot_forbidden','bot_verification_failed','bot_identity_change_requires_migration'].includes(e.code)?e.code:'bot_configuration_unavailable';return {status:code==='permission_denied'?403:400,body:{error:code}}}
  }
  if(method==='POST'){
   if(section!=='plans'||!canAdmin(principal,'billing.write'))return {status:403,body:{error:'permission_denied'}};
   const plan=validatePlan(body);if(!plan)return {status:400,body:{error:'invalid_plan'}};
   try{await repo.transaction(async tx=>{await tx.publishPlanVersion({...plan,actorId:principal.id})});return {status:200,body:{ok:true}}}catch{return {status:400,body:{error:'invalid_plan'}}
   }
  }
  if(section==='dashboard'){
   if(!canAdmin(principal,'dashboard.read'))return {status:403,body:{error:'permission_denied'}};
   const metrics=[];if(canAdmin(principal,'users.read')){const r=(await store.query('SELECT count(*)::int AS users,count(*) FILTER (WHERE NOT disabled)::int AS active FROM saas_users')).rows[0];metrics.push({key:'customers',value:r.users},{key:'active_customers',value:r.active})}
   if(canAdmin(principal,'billing.read')){const r=(await store.query("SELECT count(*) FILTER(WHERE starts_at<=now() AND ends_at>now() AND revoked_at IS NULL)::int AS active,count(*) FILTER(WHERE ends_at<=now())::int AS expired FROM billing_subscriptions")).rows[0];metrics.push({key:'active_subscriptions',value:r.active},{key:'expired_subscriptions',value:r.expired})}
   return {status:200,body:{metrics,items:[],columns:[]}}
  }
  if(spec[section]){const v=spec[section];if(!canAdmin(principal,v.perm))return {status:403,body:{error:'permission_denied'}};const r=await store.query(v.sql);return {status:200,body:{items:r.rows,columns:cols(v.cols)}}}
  if(tenantSpec[section]){
   const v=tenantSpec[section];if(!canAdmin(principal,v.perm))return {status:403,body:{error:'permission_denied'}};
   const tenants=(await store.query('SELECT id FROM saas_tenants ORDER BY created_at DESC LIMIT 100')).rows;
   const items=[];for(const t of tenants){items.push(...(await store.tenantQuery(t.id,v.sql,[t.id])).rows);if(items.length>=200)break}
   return {status:200,body:{items:items.slice(0,200),columns:cols(v.cols)}}
  }
  return {status:501,body:{error:'section_not_enabled'}}
 }
}
