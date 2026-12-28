import {exactQuery,financeQuery} from './query.js';
import {canAdmin} from '../admin/auth.js';
const cols=(keys)=>keys.map(key=>({key}));
const spec={
 users:{perm:'users.read',sql:'SELECT u.id,u.display_name,u.locale,u.disabled,m.role,m.tenant_id FROM saas_users u JOIN saas_members m ON u.id=m.user_id ORDER BY u.created_at DESC LIMIT 200',cols:['id','display_name','locale','disabled','role','tenant_id']},
 plans:{perm:'billing.read',sql:'SELECT p.id,p.name,p.active,v.amount,v.currency,v.stars_enabled,v.duration_days FROM billing_plans p LEFT JOIN billing_plan_versions v ON p.current_version_id=v.id ORDER BY p.id LIMIT 200',cols:['id','name','active','amount','currency','stars_enabled','duration_days']},
 financial:{perm:'billing.read',sql:'SELECT p.order_id,p.tenant_id,p.amount,p.currency,p.paid_at,p.refunded_at,r.state AS refund_state,r.requested_at AS refund_requested_at FROM billing_payments p LEFT JOIN billing_refunds r ON r.charge_id=p.charge_id ORDER BY p.paid_at DESC LIMIT 200',cols:['order_id','tenant_id','amount','currency','paid_at','refunded_at','refund_state','refund_requested_at']},
 providers:{perm:'system.read',sql:"SELECT id,provider_id,array_to_string(roles, ',') AS roles,enabled,priority,input_microusd_per_million_tokens,output_microusd_per_million_tokens,timeout_ms FROM saas_ai_models ORDER BY priority LIMIT 200",cols:['id','provider_id','roles','enabled','priority','input_microusd_per_million_tokens','output_microusd_per_million_tokens','timeout_ms']},
 audit:{perm:'audit.read',sql:'SELECT tenant_id,actor_id,action,target_id,created_at FROM saas_audit ORDER BY created_at DESC LIMIT 200',cols:['tenant_id','actor_id','action','target_id','created_at']},
 system:{perm:'system.read',sql:'SELECT name,enabled FROM saas_feature_flags ORDER BY name',cols:['name','enabled']}
};
const tenantSpec={
 channels:{perm:'channels.read',sql:'SELECT tenant_id,id,title,verified,paused,publication_mode,time_zone,quiet_start,quiet_end FROM saas_channels WHERE tenant_id=$1 LIMIT 100',cols:['tenant_id','id','title','verified','paused','publication_mode','time_zone','quiet_start','quiet_end']},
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
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['planId','name','amount','durationDays','active','limits','starsEnabled'].includes(k)))return null;
 const l=p.limits,types=['text','image','album','mixed','video','poll','file'];
 if(typeof p.planId!=='string'||!/^[a-z0-9_-]{1,64}$/.test(p.planId)||typeof p.name!=='string'||!p.name.trim()||p.name.length>128||(p.starsEnabled===false?p.amount!==null:(![true,undefined].includes(p.starsEnabled)||!validPositive(p.amount,2147483647)))||!validPositive(p.durationDays,3660)||typeof p.active!=='boolean'||!l||Object.keys(l).some(k=>!['channels','posts','postTypes','ai','media'].includes(k))||!validPositive(l.channels)||!validPositive(l.posts)||!Array.isArray(l.postTypes)||!l.postTypes.length||new Set(l.postTypes).size!==l.postTypes.length||!l.postTypes.every(x=>types.includes(x)))return null;
 const media=l.media===undefined?undefined:l.media;
 if(media!==undefined&&(!exact(media,['maxFileBytes','maxTenantBytes','maxTenantAssets'])||!integer(media.maxFileBytes,1,32*1024*1024)||!validPositive(media.maxTenantBytes)||!integer(media.maxTenantAssets,1,1000)||media.maxTenantBytes<media.maxFileBytes))return null;
 const ai=l.ai===undefined?undefined:validateAI(l.ai);if(l.ai!==undefined&&(!ai||!l.postTypes.includes('text')))return null;
 return {planId:p.planId,name:p.name.trim(),amount:p.amount,durationDays:p.durationDays,active:p.active,...(p.starsEnabled!==undefined?{starsEnabled:p.starsEnabled}:{}),limits:{channels:l.channels,posts:l.posts,postTypes:[...l.postTypes],...(ai?{ai}:{}),...(media?{media:structuredClone(media)}:{})}}
}
export function createAdminApi(store,repo,botConfiguration,promptService,sourceService,credentialService,promotionService,botLifecycle,supportService,adminControls,monitoring,subscriptionAdmin,launchReadiness,financeReporting,scheduleSubsystem){
 return async function({principal,section,method,body,query}){
  if(section==='channel-requests'){
   if(!canAdmin(principal,'channels.read')||!['super_admin','administrator'].includes(principal.role))return {status:403,body:{error:'permission_denied'}};
   if(method!=='GET')return {status:405,body:{error:'method_not_allowed'}};
   exactQuery(query,[]);
   const tenants=(await store.query('SELECT id FROM saas_tenants ORDER BY created_at DESC LIMIT 100')).rows,items=[];
   for(const t of tenants){
    const r=await store.tenantQuery(t.id,"SELECT r.tenant_id,r.channel_id,r.user_id,r.title,r.preferences->>'language' AS language,r.checked_at FROM saas_channel_requests r WHERE r.tenant_id=$1 AND NOT EXISTS(SELECT 1 FROM saas_channels c WHERE c.tenant_id=$1 AND c.id=r.channel_id) ORDER BY checked_at DESC LIMIT 20",[t.id]);
    items.push(...r.rows);
   }
   return {status:200,body:{items:items.slice(0,1000),columns:cols(['tenant_id','channel_id','user_id','title','language','checked_at'])}};
  }
  if(section==='readiness'){
   if(!canAdmin(principal,'system.write')||principal.role!=='super_admin')return {status:403,body:{error:'permission_denied'}};
   if(method!=='GET')return {status:405,body:{error:'method_not_allowed'}};
   if(!launchReadiness)return {status:503,body:{error:'readiness_unavailable'}};
   try{exactQuery(query,[]);return {status:200,body:await launchReadiness.status(principal)}}catch{return {status:503,body:{error:'readiness_unavailable'}}}
  }
  if(['finance-report','finance-report-csv'].includes(section)){
   if(!canAdmin(principal,'billing.read'))return {status:403,body:{error:'permission_denied'}};
   if(method!=='GET')return {status:405,body:{error:'method_not_allowed'}};
   if(!financeReporting)return {status:503,body:{error:'finance_unavailable'}};
   try{const x=financeQuery(query,true);const r=await financeReporting[section==='finance-report'?'adminReport':'adminCsv']({principal,...x});return section==='finance-report'?{status:200,body:r}:{status:200,attachment:r}}catch(e){const code=['ACCESS_DENIED','EXPORT_ROW_LIMIT','TENANT_SCOPE_TOO_LARGE'].includes(e?.code)?e.code:'invalid_finance_request';return {status:code==='ACCESS_DENIED'?403:400,body:{error:code}}}
  }
  if(section==='scheduled-drafts'){
   if(!canAdmin(principal,'system.write')||principal.role!=='super_admin')return {status:403,body:{error:'permission_denied'}};
   if(!scheduleSubsystem?.scheduled)return {status:503,body:{error:'scheduled_draft_unavailable'}};
   try{exactQuery(query,[]);if(!['GET','POST'].includes(method))return {status:405,body:{error:'method_not_allowed'}};
    const r=method==='POST'?await scheduleSubsystem.scheduled.admin.mutate(principal,body):await scheduleSubsystem.scheduled.admin.status(principal);
    return {status:r.ok?200:r.code==='permission_denied'?403:r.code==='invalid_request'?400:409,body:r};
   }catch{return {status:400,body:{error:'invalid_scheduled_draft_request'}}}
  }
  if(section==='schedule-runtime'){
   if(!canAdmin(principal,'system.write')||principal.role!=='super_admin')return {status:403,body:{error:'permission_denied'}};
   if(!scheduleSubsystem)return {status:503,body:{error:'schedule_unavailable'}};
   try{exactQuery(query,[]);if(!['GET','POST'].includes(method))return {status:405,body:{error:'method_not_allowed'}};
    const r=method==='POST'?await scheduleSubsystem.admin.setRuntime(principal,body):await scheduleSubsystem.admin.status(principal);
    return {status:r.ok?200:r.code==='permission_denied'?403:r.code==='invalid_request'?400:409,body:r};
   }catch{return {status:400,body:{error:'invalid_schedule_request'}}}
  }
  if(['schedule-config','schedule-preview'].includes(section)){
   const perm=method==='POST'?'channels.write':'channels.read';
   if(!canAdmin(principal,perm)||!['super_admin','administrator'].includes(principal.role))return {status:403,body:{error:'permission_denied'}};
   if(!scheduleSubsystem)return {status:503,body:{error:'schedule_unavailable'}};
   try{
    if(method==='POST'){
     if(section!=='schedule-config'||!exact(body,['tenantId','channelId','cadence','jitterMinutes','enabled','expectedRevision','quotaTimezone']))return {status:400,body:{error:'invalid_request'}};
     const {tenantId,...input}=body;const r=await scheduleSubsystem.admin.configure(principal,tenantId,input);return {status:r.ok?200:409,body:r};
    }
    if(section==='schedule-preview'){const x=exactQuery(query,['tenantId','day']);if(!x.tenantId||!x.day)return {status:400,body:{error:'invalid_request'}};const r=await scheduleSubsystem.admin.preview(principal,x.tenantId,{day:x.day});return {status:r.ok?200:409,body:r}}
    const x=exactQuery(query,['tenantId']);const tenants=x.tenantId?[{id:x.tenantId}]:(await store.query('SELECT id FROM saas_tenants ORDER BY created_at DESC LIMIT 100')).rows,items=[];let planningEnabled=false;
    for(const t of tenants){const r=await scheduleSubsystem.admin.listConfig(principal,t.id);if(!r.ok)return {status:403,body:{error:'permission_denied'}};items.push(...r.items.map(y=>({...y,tenantId:t.id})));planningEnabled=r.planningEnabled===true;if(items.length>=200)break}
    return {status:200,body:{items:items.slice(0,200),planningEnabled}};
   }catch{return {status:400,body:{error:'invalid_schedule_request'}}}
  }
  if(['users','channels'].includes(section)&&method==='POST'){
   const perm=section==='users'?'users.write':'channels.write';
   if(!canAdmin(principal,perm)||!['super_admin','administrator'].includes(principal.role))return {status:403,body:{error:'permission_denied'}};
   if(!adminControls)return {status:503,body:{error:'admin_control_unavailable'}};
   try{const r=await adminControls.mutate({principal,section,input:body});return {status:r.ok?200:r.code==='permission_denied'?403:409,body:r}}catch{return {status:400,body:{error:'invalid_admin_control'}}}
  }
  if(section==='monitoring'){
   if(!canAdmin(principal,'system.read'))return {status:403,body:{error:'permission_denied'}};
   if(method!=='GET')return {status:405,body:{error:'method_not_allowed'}};
   if(!monitoring)return {status:503,body:{error:'monitoring_unavailable'}};
   try{return {status:200,body:await monitoring.sample()}}catch{return {status:503,body:{error:'monitoring_unavailable'}}}
  }
  if(['subscriptions','plan-versions','subscription-proposals'].includes(section)){
   if(!canAdmin(principal,method==='POST'?'billing.write':'billing.read'))return {status:403,body:{error:'permission_denied'}};
   if(!subscriptionAdmin)return {status:503,body:{error:'subscription_admin_unavailable'}};
   try{
    if(method==='POST'){
     if(section==='subscriptions'){
      exactQuery(query,[]);
      if(principal.role!=='super_admin')return {status:403,body:{error:'permission_denied'}};
      if(!exact(body,['action','requestId','tenantId','customerId','planId','planVersionId','durationDays','reason','confirm'])||body.action!=='grant'||body.confirm!==true)return {status:400,body:{error:'invalid_manual_grant'}};
      const {action,...input}=body;const r=await subscriptionAdmin.grantManual({principal,...input});return {status:200,body:{ok:true,...r}};
     }
     if(section!=='subscription-proposals'||!body||typeof body!=='object'||Array.isArray(body))return {status:400,body:{error:'invalid_proposal'}};
     const {action,...input}=body;
     if(action==='review'){
      if(principal.role!=='super_admin'||!exact(input,['proposalId','decision']))return {status:403,body:{error:'permission_denied'}};
      const r=await subscriptionAdmin.reviewProposal({principal,...input});return {status:200,body:{ok:true,...r,executionEnabled:false}};
     }
     const required=['requestId','kind','tenantId','reason'],allowed=[...required,'targetSubscriptionId','planId','planVersionId','durationDays'];
     if(action!=='create'||!required.every(k=>Object.hasOwn(input,k))||Object.keys(input).some(k=>!allowed.includes(k)))return {status:400,body:{error:'invalid_proposal'}};
     const r=await subscriptionAdmin.createProposal({principal,...input});return {status:200,body:{ok:true,...r,executionEnabled:false}};
    }
    const route={
     subscriptions:['listSubscriptions',['subscriptionId','tenantId','orderId','planId','planVersionId','name','durationDays','startsAt','endsAt','paidAmount','currency','paidAt','revokedAt','refundedAt','status','source','reason','customerId','grantedBy','grantedAt']],
     'plan-versions':['listPlanVersions',['versionId','planId','name','amount','currency','starsEnabled','durationDays','createdAt','active','current']],
     'subscription-proposals':['listProposals',['proposalId','requestId','tenantId','kind','targetSubscriptionId','reason','state','createdAt','reviewedAt','createdBy','reviewedBy','executionEnabled']]
    }[section];
    const items=await subscriptionAdmin[route[0]]({principal,limit:100});return {status:200,body:{items,columns:cols(route[1]),executionEnabled:false}};
   }catch(e){
    if(method==='POST'&&section==='subscriptions'){
     const code=e?.code;if(code==='ACCESS_DENIED')return {status:403,body:{error:'permission_denied'}};
     if(['INVALID_ID','INVALID_VALUE','INVALID_MANUAL_GRANT','TENANT_NOT_FOUND','CUSTOMER_UNAVAILABLE','PLAN_UNAVAILABLE','INVALID_TERM','IDEMPOTENCY_CONFLICT'].includes(code))return {status:400,body:{error:'subscription_operation_denied'}};
     return {status:503,body:{error:'subscription_admin_unavailable'}};
    }
    const code=e?.code==='ACCESS_DENIED'?'permission_denied':'subscription_operation_denied';return {status:code==='permission_denied'?403:400,body:{error:code}}
   }
  }
  if(section==='bot-health'){
   if(!canAdmin(principal,'system.write')||principal.role!=='super_admin')return {status:403,body:{error:'permission_denied'}};
   if(!botLifecycle)return {status:503,body:{error:'bot_lifecycle_unavailable'}};
   try{
    if(method==='POST'){
     if(body?.action==='enable'&&botLifecycle.enable&&exact(body,['action','confirm','configRevision','lifecycleRevision'])&&body.confirm===true&&
      Number.isSafeInteger(body.configRevision)&&Number.isSafeInteger(body.lifecycleRevision)){
      const r=await botLifecycle.enable({principal,confirm:true,configRevision:body.configRevision,lifecycleRevision:body.lifecycleRevision});
      return {status:200,body:{ok:true,...r}};
     }
     if(!exact(body,['action','confirm'])||!['verify','suspend'].includes(body.action)||body.confirm!==true)return {status:400,body:{error:'explicit_confirmation_required'}};
     const r=await botLifecycle[body.action]({principal,confirm:true});return {status:200,body:{ok:true,...r}};
    }
    const r=await botLifecycle.status({principal});return {status:200,body:{items:[r],columns:cols(Object.keys(r))}};
   }catch(e){const safe=['permission_denied','explicit_confirmation_required','dedicated_secret_required','bot_not_configured','legacy_bot_forbidden','bot_configuration_unavailable','verification_in_progress','bot_lifecycle_suspended','verification_stale','bot_lifecycle_unavailable','invalid_bot_lifecycle_configuration'];const code=safe.includes(e?.message)?e.message:'bot_lifecycle_unavailable';return {status:code==='permission_denied'?403:409,body:{error:code}}}
  }
  if(section==='support'){
   if(!canAdmin(principal,method==='POST'&&body?.action==='reply'?'support.write':'support.read'))return {status:403,body:{error:'permission_denied'}};
   if(!supportService)return {status:503,body:{error:'support_unavailable'}};
   try{
    if(method==='POST'){
     const fields=body?.action==='messages'?['action','tenantId','ticketId']:['action','tenantId','ticketId','text','close'];
     if(!exact(body,fields)||!['messages','reply'].includes(body.action))return {status:400,body:{error:'invalid_ticket'}};
     const result=await supportService[body.action==='messages'?'adminMessages':'adminReply']({...body,principal});
     return {status:result.ok?200:result.code==='permission_denied'?403:409,body:result};
    }
    const tenants=(await store.query('SELECT id FROM saas_tenants ORDER BY created_at DESC LIMIT 100')).rows,items=[];
    for(const t of tenants){const result=await supportService.adminTickets({principal,tenantId:t.id});if(!result.ok)return {status:403,body:{error:'permission_denied'}};items.push(...result.items.map(x=>({...x,tenant_id:t.id})));if(items.length>=200)break}
    return {status:200,body:{items:items.slice(0,200),columns:cols(['tenant_id','id','subject','state','created_at','updated_at','closed_at'])}};
   }catch{return {status:400,body:{error:'support_operation_failed'}}}
  }
  if(section==='provider-catalog'){
   if(!canAdmin(principal,'system.write')||principal.role!=='super_admin')return {status:403,body:{error:'permission_denied'}};
   if(method==='GET'){
    if(!credentialService?.readCatalog)return {status:503,body:{error:'catalog_unavailable'}};
    try{const r=await credentialService.readCatalog({principal,providerId:'freemodel'});return {status:200,body:{ok:true,...r}}}
    catch(e){return {status:e?.code==='permission_denied'?403:409,body:{error:e?.code==='permission_denied'?'permission_denied':'catalog_unavailable'}}}
   }
   if(method!=='POST')return {status:405,body:{error:'method_not_allowed'}};
   if(!exact(body,['providerId','expectedRevision','confirm'])||body.providerId!=='freemodel'||body.confirm!==true||!validPositive(body.expectedRevision,2147483647))return {status:400,body:{error:'explicit_confirmation_required'}};
   if(!credentialService?.inspectCatalog)return {status:503,body:{error:'catalog_unavailable'}};
   try{const r=await credentialService.inspectCatalog({principal,...body});return {status:200,body:{ok:true,...r}}}
   catch(e){const safe=['permission_denied','revision_conflict','invalid_credential','invalid_provider','dedicated_confirmation_required','catalog_unavailable','credential_configuration_unavailable'];const code=safe.includes(e?.code)?e.code:'catalog_unavailable';return {status:code==='permission_denied'?403:409,body:{error:code}}}
  }
  if(section==='provider-credential'){
   if(!canAdmin(principal,'system.write')||principal.role!=='super_admin')return {status:403,body:{error:'permission_denied'}};
   if(!credentialService)return {status:503,body:{error:'credential_configuration_unavailable'}};
   try{
    if(method==='POST'){
     const fields=body?.action==='configure'?['action','providerId','secret','expectedRevision','confirmDedicated']:['action','providerId','expectedRevision'];
     if(!exact(body,fields)||!['configure','revoke'].includes(body.action)||body.providerId!=='freemodel')return {status:400,body:{error:'invalid_credential'}};
     const r=await credentialService[body.action]({...body,principal});
     return {status:200,body:{ok:true,providerId:r.providerId,configured:r.configured,revision:r.revision,state:r.state,verification:r.verification,updatedAt:r.updatedAt??null}}
    }
    const r=await credentialService.status({principal,providerId:'freemodel'});
    const item={providerId:r.providerId,configured:r.configured,revision:r.revision,state:r.state,verification:r.verification,updatedAt:r.updatedAt??null};
    return {status:200,body:{items:[item],columns:cols(Object.keys(item))}};
   }catch(e){const code=['permission_denied','invalid_provider','invalid_credential','dedicated_confirmation_required','revision_conflict','credential_configuration_unavailable'].includes(e?.message)?e.message:'credential_configuration_unavailable';return {status:code==='permission_denied'?403:code==='revision_conflict'?409:400,body:{error:code}}}
  }
  if(section==='promotions'){
   if(!canAdmin(principal,'billing.write'))return {status:403,body:{error:'permission_denied'}};
   if(!promotionService)return {status:503,body:{error:'promotion_configuration_unavailable'}};
   try{
    if(method==='POST'){
     if(body?.action==='disable'&&exact(body,['action','promotionId'])){const result=await promotionService.disablePromotion({principal,promotionId:body.promotionId});return {status:200,body:{ok:true,promotionId:result.promotionId,active:result.active}}}
     const required=['action','code','kind','discountType','discountValue','planId','startsAt','expiresAt','maxRedemptions'];
     const allowed=[...required,'referrerTenantId','eligibleTenantId','eligiblePayerId','firstPurchaseOnly'];
     if(body?.action!=='create'||!required.every(x=>Object.hasOwn(body,x))||Object.keys(body).some(x=>!allowed.includes(x)))return {status:400,body:{error:'invalid_promotion'}};
     const result=await promotionService.createPromotion({...body,principal});return {status:200,body:{ok:true,promotionId:result.promotionId,active:result.active}};
    }
    const items=await promotionService.listPromotions({principal,limit:100});return {status:200,body:{items,columns:cols(['promotionId','kind','planId','discountType','discountValue','maxRedemptions','startsAt','expiresAt','active','firstPurchaseOnly'])}};
   }catch{return {status:400,body:{error:'promotion_operation_failed'}}}
  }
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
   if(canAdmin(principal,'billing.read')){
    const r=(await store.query("SELECT COALESCE(sum(amount) FILTER(WHERE paid_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AND refunded_at IS NULL),0)::text AS today, COALESCE(sum(amount) FILTER(WHERE paid_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AND refunded_at IS NULL),0)::text AS month FROM billing_payments WHERE currency='XTR'")).rows[0];
    metrics.push({key:'revenue_today_xtr',value:r.today,label:'Non-refunded Stars receipts today (UTC)'},{key:'revenue_month_xtr',value:r.month,label:'Non-refunded Stars receipts this month (UTC)'});
    const toman=(await store.query("SELECT COALESCE(sum(amount/10) FILTER(WHERE paid_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AND refunded_at IS NULL),0)::text AS today, COALESCE(sum(amount/10) FILTER(WHERE paid_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AND refunded_at IS NULL),0)::text AS month FROM billing_payments WHERE currency='IRR' AND amount%10=0")).rows[0];
    metrics.push({key:'revenue_today_toman',value:toman.today,label:'Paid subscription base prices today (toman, UTC)'},{key:'revenue_month_toman',value:toman.month,label:'Paid subscription base prices this month (toman, UTC)'});
    // Internal global journal: aggregate only. No raw payer, charge, invoice or receipt identifiers.
    const receipt=(await store.query("SELECT count(*) FILTER(WHERE state='pending')::text AS pending,count(*) FILTER(WHERE state='processing')::text AS processing,count(*) FILTER(WHERE state='applied')::text AS applied,count(*) FILTER(WHERE state='review')::text AS review FROM billing_receipt_inbox")).rows[0];
    for(const state of ['pending','processing','applied','review'])metrics.push({key:'receipt_'+state,value:receipt[state]});
   }
   if(canAdmin(principal,'channels.read')||canAdmin(principal,'system.read')){
    const tenantRows=(await store.query('SELECT id FROM saas_tenants ORDER BY id LIMIT 201')).rows;
    // Do not display partial totals as global totals. Keep per-tenant RLS for reads.
    if(tenantRows.length<=200){
     const rows={channels:0n,verified_channels:0n,drafts:0n,published:0n,publishing_queued:0n,publication_failed:0n,publication_uncertain:0n,pending_jobs:0n,ai_charged_microusd:0n,ai_uncertain_microusd:0n};
     const keys=[];
     if(canAdmin(principal,'channels.read'))keys.push('channels','verified_channels','drafts','published','publishing_queued','publication_failed','publication_uncertain');
     if(canAdmin(principal,'system.read'))keys.push('pending_jobs','ai_charged_microusd','ai_uncertain_microusd');
     for(const t of tenantRows){
      if(canAdmin(principal,'channels.read')){
       const r=(await store.tenantQuery(t.id,"SELECT (SELECT count(*) FROM saas_channels WHERE tenant_id=$1)::text AS channels,(SELECT count(*) FROM saas_channels WHERE tenant_id=$1 AND verified)::text AS verified_channels,count(*) FILTER(WHERE state='draft')::text AS drafts,count(*) FILTER(WHERE state='sent')::text AS published,count(*) FILTER(WHERE state='queued')::text AS publishing_queued,count(*) FILTER(WHERE state='failed')::text AS publication_failed,count(*) FILTER(WHERE state='uncertain')::text AS publication_uncertain FROM saas_posts WHERE tenant_id=$1",[t.id])).rows[0];
       for(const key of ['channels','verified_channels','drafts','published','publishing_queued','publication_failed','publication_uncertain'])rows[key]+=BigInt(r[key]);
      }
      if(canAdmin(principal,'system.read')){
       const r=(await store.tenantQuery(t.id,"SELECT (SELECT count(*) FROM saas_jobs WHERE tenant_id=$1 AND state IN ('queued','sending'))::text AS pending_jobs,COALESCE(sum(charged_microusd) FILTER(WHERE state='charged'),0)::text AS ai_charged_microusd,COALESCE(sum(max_microusd) FILTER(WHERE state='uncertain'),0)::text AS ai_uncertain_microusd FROM saas_ai_reservations WHERE tenant_id=$1",[t.id])).rows[0];
       for(const key of ['pending_jobs','ai_charged_microusd','ai_uncertain_microusd'])rows[key]+=BigInt(r[key]);
      }
     }
     for(const key of keys)metrics.push({key,value:rows[key]<=BigInt(Number.MAX_SAFE_INTEGER)?Number(rows[key]):String(rows[key])});
    }
   }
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
