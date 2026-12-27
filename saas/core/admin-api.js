import {canAdmin} from '../admin/auth.js';
const cols=(keys)=>keys.map(key=>({key}));
const spec={
 users:{perm:'users.read',sql:'SELECT u.id,u.display_name,u.locale,u.disabled,m.role,m.tenant_id FROM saas_users u JOIN saas_members m ON u.id=m.user_id ORDER BY u.created_at DESC LIMIT 200',cols:['id','display_name','locale','disabled','role','tenant_id']},
 plans:{perm:'billing.read',sql:'SELECT p.id,p.name,p.active,v.amount,v.currency,v.duration_days FROM billing_plans p LEFT JOIN billing_plan_versions v ON p.current_version_id=v.id ORDER BY p.id LIMIT 200',cols:['id','name','active','amount','currency','duration_days']},
 financial:{perm:'billing.read',sql:'SELECT p.order_id,p.tenant_id,p.amount,p.currency,p.paid_at,p.refunded_at,r.state AS refund_state,r.requested_at AS refund_requested_at FROM billing_payments p LEFT JOIN billing_refunds r ON r.charge_id=p.charge_id ORDER BY p.paid_at DESC LIMIT 200',cols:['order_id','tenant_id','amount','currency','paid_at','refunded_at','refund_state','refund_requested_at']},
 providers:{perm:'system.read',sql:"SELECT id,provider_id,array_to_string(roles, ',') AS roles,enabled,priority,input_microusd_per_million_tokens,output_microusd_per_million_tokens,timeout_ms FROM saas_ai_models ORDER BY priority LIMIT 200",cols:['id','provider_id','roles','enabled','priority','input_microusd_per_million_tokens','output_microusd_per_million_tokens','timeout_ms']},
 audit:{perm:'audit.read',sql:'SELECT tenant_id,actor_id,action,target_id,created_at FROM saas_audit ORDER BY created_at DESC LIMIT 200',cols:['tenant_id','actor_id','action','target_id','created_at']},
 system:{perm:'system.read',sql:'SELECT name,enabled FROM saas_feature_flags ORDER BY name',cols:['name','enabled']}
};
const tenantSpec={
 channels:{perm:'channels.read',sql:'SELECT tenant_id,id,title,verified,paused,publication_mode FROM saas_channels WHERE tenant_id=$1 LIMIT 100',cols:['tenant_id','id','title','verified','paused','publication_mode']},
 queues:{perm:'system.read',sql:'SELECT tenant_id,id,state,scheduled_at,attempts,last_error_code FROM saas_jobs WHERE tenant_id=$1 ORDER BY scheduled_at DESC LIMIT 100',cols:['tenant_id','id','state','scheduled_at','attempts','last_error_code']},
 support:{perm:'support.read',sql:'SELECT tenant_id,id,subject,state,created_at FROM saas_support_tickets WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 100',cols:['tenant_id','id','subject','state','created_at']}
};
const validPositive=(x,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>0&&x<=max;
const safeModelId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const caps=['dailyTokens','monthlyTokens','dailyMicrousd','monthlyMicrousd','concurrency'];
const integer=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
export function validateAI(a){
 if(!exact(a,['allowedModelIds','tenant','channel','model','maxOutputTokens','maxAttempts','maxChars','requiresSources']))return null;
 if(!Array.isArray(a.allowedModelIds)||!a.allowedModelIds.length||a.allowedModelIds.length>100||new Set(a.allowedModelIds).size!==a.allowedModelIds.length||!a.allowedModelIds.every(safeModelId))return null;
 if(!['tenant','channel','model'].every(k=>exact(a[k],caps)&&caps.every(c=>validPositive(a[k][c]))&&a[k].monthlyTokens>=a[k].dailyTokens&&a[k].monthlyMicrousd>=a[k].dailyMicrousd))return null;
 if(!integer(a.maxOutputTokens,16,4096)||!integer(a.maxAttempts,2,4)||!integer(a.maxChars,10,3000)||typeof a.requiresSources!=='boolean')return null;
 return structuredClone(a);
}
export function validateModel(m){
 const fields=['id','providerId','roles','priority','inputMicrousdPerMillionTokens','outputMicrousdPerMillionTokens','timeoutMs','enabled'];
 if(!exact(m,fields)||!safeModelId(m.id)||m.providerId!=='freemodel'||!Array.isArray(m.roles)||m.roles.length<1||m.roles.length>2||new Set(m.roles).size!==m.roles.length||!m.roles.every(x=>['writer','editor'].includes(x))||!integer(m.priority,0,100000)||!integer(m.inputMicrousdPerMillionTokens,0,1e12)||!integer(m.outputMicrousdPerMillionTokens,0,1e12)||!integer(m.timeoutMs,100,120000)||typeof m.enabled!=='boolean')return null;
 return structuredClone(m);
}
export function validatePlan(p){
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['planId','name','amount','durationDays','active','limits'].includes(k)))return null;
 const l=p.limits,types=['text','image','album','mixed','video','poll','file'];
 if(typeof p.planId!=='string'||!/^[a-z0-9_-]{1,64}$/.test(p.planId)||typeof p.name!=='string'||!p.name.trim()||p.name.length>128||!validPositive(p.amount,2147483647)||!validPositive(p.durationDays,3660)||typeof p.active!=='boolean'||!l||Object.keys(l).some(k=>!['channels','posts','postTypes','ai'].includes(k))||!validPositive(l.channels)||!validPositive(l.posts)||!Array.isArray(l.postTypes)||!l.postTypes.length||new Set(l.postTypes).size!==l.postTypes.length||!l.postTypes.every(x=>types.includes(x)))return null;
 const ai=l.ai===undefined?undefined:validateAI(l.ai);if(l.ai!==undefined&&(!ai||!l.postTypes.includes('text')))return null;
 return {planId:p.planId,name:p.name.trim(),amount:p.amount,durationDays:p.durationDays,active:p.active,limits:{channels:l.channels,posts:l.posts,postTypes:[...l.postTypes],...(ai?{ai}:{})}}
}
export function createAdminApi(store,repo,botConfiguration,promptService,sourceService){
 return async function({principal,section,method,body}){
  if(section==='sources'){
   if(!canAdmin(principal,'content.write')||principal.role!=='super_admin')return {status:403,body:{error:'permission_denied'}};
   if(!sourceService)return {status:503,body:{error:'source_review_unavailable'}};
   try{
    if(method==='POST'){
     if(!exact(body,['tenantId','sourceId','decision','permissionNote']))return {status:400,body:{error:'invalid_source_review'}};
     const result=await sourceService.reviewDecision({...body,principalId:principal.id});return result?{status:200,body:{ok:true}}:{status:409,body:{error:'source_review_denied'}};
    }
    const tenants=(await store.query('SELECT id FROM saas_tenants ORDER BY created_at DESC LIMIT 100')).rows,items=[];
    for(const t of tenants){const rows=await sourceService.listReviewRows({tenantId:t.id,principalId:principal.id});if(!rows)return {status:403,body:{error:'permission_denied'}};items.push(...rows);if(items.length>=200)break}
    return {status:200,body:{items:items.slice(0,200),columns:cols(['tenantId','channelId','sourceId','kind','uri','permission','enabled','reviewState','rights','evidence','expiresAt','maxAgeHours'])}};
   }catch{return {status:400,body:{error:'source_review_failed'}}}
  }
  if(section==='providers'&&method==='POST'){
   if(!canAdmin(principal,'system.write')||principal.role!=='super_admin')return {status:403,body:{error:'permission_denied'}};
   const m=validateModel(body);if(!m)return {status:400,body:{error:'invalid_model'}};
   try{const r=await store.query("WITH actor AS (SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role='super_admin' FOR SHARE), saved AS (INSERT INTO saas_ai_models(id,provider_id,roles,priority,input_microusd_per_million_tokens,output_microusd_per_million_tokens,timeout_ms,enabled) SELECT $2,$3,$4::text[],$5,$6,$7,$8,$9 FROM actor ON CONFLICT(id) DO UPDATE SET provider_id=EXCLUDED.provider_id,roles=EXCLUDED.roles,priority=EXCLUDED.priority,input_microusd_per_million_tokens=EXCLUDED.input_microusd_per_million_tokens,output_microusd_per_million_tokens=EXCLUDED.output_microusd_per_million_tokens,timeout_ms=EXCLUDED.timeout_ms,enabled=EXCLUDED.enabled RETURNING id) INSERT INTO saas_audit(actor_id,action,target_id) SELECT $1::text,'admin.ai_model.update',id FROM saved RETURNING target_id",[principal.id,m.id,m.providerId,m.roles,m.priority,m.inputMicrousdPerMillionTokens,m.outputMicrousdPerMillionTokens,m.timeoutMs,m.enabled]);return r.rowCount===1?{status:200,body:{ok:true}}:{status:403,body:{error:'permission_denied'}}}catch{return {status:400,body:{error:'invalid_model'}}}
  }
  if(section==='prompts'){
   if(!canAdmin(principal,'content.write'))return {status:403,body:{error:'permission_denied'}};
   if(!promptService)return {status:503,body:{error:'prompt_studio_unavailable'}};
   try{
    if(method==='POST'){
     if(!body||typeof body!=='object'||Array.isArray(body))return {status:400,body:{error:'invalid_prompt'}};
     const action=body.action,keys=action==='create_version'?['action','language','topic','scope','content']:['action','promptId','versionId'];
     if(!['create_version','activate_version'].includes(action)||Object.keys(body).some(k=>!keys.includes(k)))return {status:400,body:{error:'invalid_prompt'}};
     const result=await promptService.mutate({...body,principal});return {status:200,body:{ok:true,promptId:result.promptId,versionId:result.versionId}}
    }
    const items=await promptService.list({principal,limit:100});return {status:200,body:{items,columns:cols(['promptId','versionId','language','topic','scope','version','active','content','createdAt'])}}
   }catch(e){return {status:e.code==='ACCESS_DENIED'?403:400,body:{error:'prompt_operation_failed'}}}
  }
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
   try{if(plan.limits.ai){const r=await store.query('SELECT count(*)::int AS n FROM saas_ai_models WHERE id=ANY($1::text[])',[plan.limits.ai.allowedModelIds]);if(r.rows[0]?.n!==plan.limits.ai.allowedModelIds.length)return {status:400,body:{error:'invalid_plan'}}}await repo.transaction(async tx=>{await tx.publishPlanVersion({...plan,actorId:principal.id})});return {status:200,body:{ok:true}}}catch{return {status:400,body:{error:'invalid_plan'}}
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
