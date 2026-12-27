import {createHash} from 'node:crypto';
const sha=x=>createHash('sha256').update(x).digest('hex');
const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':x!==null&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
export function reviewDigest(body,sources){if(typeof body!=='string'||!body.trim()||body.length>4096||!Array.isArray(sources))throw Error('invalid_review_proof');return {body_sha256:sha(body),metadata_sha256:sha(stable(sources))};}
export function matchesReviewedContent(proof,body,sources){try{const d=reviewDigest(body,sources);return !!proof&&proof.body_sha256===d.body_sha256&&proof.metadata_sha256===d.metadata_sha256}catch{return false}}
export function autoExpiry(slot,subscriptionEnd){return Number.isSafeInteger(slot)&&Number.isSafeInteger(subscriptionEnd)&&subscriptionEnd>slot?Math.min(slot+120000,subscriptionEnd):null;}
const one=async(c,sql,p=[])=>(await c.query(sql,p)).rows[0]??null;
// Scheduler and credential release can check this without decrypting the bot key.
// Live adapter independently requires the HMAC-bound configured connection.
export async function automaticGate(c,now,connectionCurrent){
 if(typeof connectionCurrent!=='function')return null;const binding=await connectionCurrent(c);if(!binding)return null;
 const g=await one(c,`SELECT a.revision,a.bot_id,a.bot_revision,a.bot_epoch FROM saas_auto_publication_admission a JOIN saas_bot_release r ON r.singleton=1 JOIN saas_customer_bot_config cfg ON cfg.singleton=1 JOIN saas_customer_bot_lifecycle l ON l.singleton=1
 WHERE a.singleton=1 AND a.enabled AND a.revision>0 AND r.enabled AND r.observation='exact' AND r.checked_at BETWEEN $1::timestamptz-interval '10 minutes' AND $1::timestamptz+interval '30 seconds'
 AND a.bot_id=r.bot_id AND a.bot_revision=r.config_revision AND a.bot_epoch=extract(epoch from r.activated_at)::text AND cfg.bot_id=r.bot_id AND cfg.revision=r.config_revision AND lower(cfg.username)='post_airbot'
 AND l.config_revision=cfg.revision AND l.bot_id=cfg.bot_id AND l.state<>'suspended' AND l.expected_webhook=r.expected_webhook AND l.secret_digest=r.secret_digest
 AND EXISTS(SELECT 1 FROM saas_feature_flags WHERE name='customer_auto_publish' AND enabled) AND EXISTS(SELECT 1 FROM saas_feature_flags WHERE name='customer_maintenance' AND NOT enabled) FOR SHARE OF a,r,cfg,l`,[new Date(now).toISOString()]);if(!g||g.bot_id!==binding.bot_id||g.bot_revision!==binding.config_revision||g.bot_epoch!==binding.release_epoch)return null;const f=await one(c,"SELECT enabled FROM saas_feature_flags WHERE name='customer_auto_publish' FOR SHARE");return f?.enabled===true?g.revision:null;
}
export async function autoConsent(c,t,ch,now,connectionCurrent){
 const revision=await automaticGate(c,now,connectionCurrent);if(!revision)return null;
 const row=await one(c,`SELECT co.* FROM saas_auto_publication_consents co JOIN saas_channels ch ON ch.tenant_id=co.tenant_id AND ch.id=co.channel_id JOIN saas_schedule_configs cfg ON cfg.tenant_id=co.tenant_id AND cfg.channel_id=co.channel_id
 JOIN saas_members m ON m.tenant_id=co.tenant_id AND m.user_id=co.actor_id JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=co.tenant_id
 WHERE co.tenant_id=$1 AND co.channel_id=$2 AND co.enabled AND co.gate_revision=$3 AND co.config_revision=cfg.revision AND cfg.enabled AND co.profile_revision=ch.profile_revision AND ch.verified AND NOT ch.paused AND ch.publication_mode='automatic' AND m.role='customer' AND NOT u.disabled AND NOT t.disabled FOR SHARE OF co,ch,cfg,m,u,t`,[t,ch,revision]);return row;
}
export async function storeAutoReview(c,{tenantId,requestId,postId,body,sources,now}){
 const intention=await one(c,'SELECT request_id FROM saas_auto_publication_intents WHERE tenant_id=$1 AND request_id=$2',[tenantId,requestId]);if(!intention)return false;
 const proof=reviewDigest(body,sources);
 await c.query('INSERT INTO saas_auto_publication_reviews(tenant_id,request_id,post_id,body_sha256,metadata_sha256,reviewed_at) VALUES($1,$2,$3,$4,$5,$6)',[tenantId,requestId,postId,proof.body_sha256,proof.metadata_sha256,new Date(now).toISOString()]);return true;
}
export async function automaticJobProof(c,t,p,now,connectionCurrent){
 const consent=await autoConsent(c,t,p.channel_id,now,connectionCurrent);if(!consent)return null;
 const r=await one(c,`SELECT rv.body_sha256,rv.metadata_sha256,a.gate_revision,a.consent_revision,d.actor_id,d.plan_hash,d.subscription_id,d.profile_snapshot,d.writer_model_id,d.editor_model_id,d.status,
 s.scheduled_at,s.config_revision,s.publication_mode,s.timezone,s.quiet_start,s.quiet_end,dy.planning_revision,dy.subscription_id AS calendar_subscription,
 ch.time_zone,ch.quiet_start AS current_quiet_start,ch.quiet_end AS current_quiet_end,b.id AS current_subscription,b.limits,b.ends_at,pr.revision AS current_planning,dr.revision AS current_draft_gate,h.gate_revision AS draft_gate
 FROM saas_auto_publication_reviews rv JOIN saas_auto_publication_intents a ON a.tenant_id=rv.tenant_id AND a.request_id=rv.request_id
 JOIN saas_scheduled_draft_handoffs h ON h.tenant_id=a.tenant_id AND h.slot_id=a.slot_id AND h.request_id=a.request_id
 JOIN saas_ai_draft_requests d ON d.tenant_id=rv.tenant_id AND d.id=rv.request_id AND d.post_id=rv.post_id
 JOIN saas_schedule_slots s ON s.tenant_id=a.tenant_id AND s.id=a.slot_id AND s.channel_id=d.channel_id
 JOIN saas_schedule_days dy ON dy.tenant_id=s.tenant_id AND dy.quota_day=s.quota_day
 JOIN saas_channels ch ON ch.tenant_id=s.tenant_id AND ch.id=s.channel_id
 JOIN LATERAL (SELECT id,limits,ends_at FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL AND starts_at<=$4 AND ends_at>$4 ORDER BY starts_at DESC,id DESC LIMIT 1 FOR SHARE) b ON true
 JOIN saas_schedule_runtime pr ON pr.singleton AND pr.enabled JOIN saas_scheduled_draft_runtime dr ON dr.singleton AND dr.enabled
 WHERE rv.tenant_id=$1 AND rv.post_id=$2 AND d.channel_id=$3 AND EXISTS(SELECT 1 FROM saas_feature_flags WHERE name='schedule_planning' AND enabled)
 AND EXISTS(SELECT 1 FROM saas_feature_flags WHERE name='scheduled_draft_generation' AND enabled) FOR SHARE OF rv,a,h,d,s,dy,ch,pr,dr`,[t,p.id,p.channel_id,new Date(now).toISOString()]);
 if(!r||r.status!=='completed'||!r.writer_model_id||!r.editor_model_id||r.writer_model_id===r.editor_model_id||r.actor_id!==consent.actor_id||r.gate_revision!==consent.gate_revision||r.consent_revision!==consent.revision||r.config_revision!==consent.config_revision||r.profile_snapshot?.profileRevision!==consent.profile_revision||r.publication_mode!=='automatic'||r.timezone!==r.time_zone||r.quiet_start!==r.current_quiet_start||r.quiet_end!==r.current_quiet_end||r.planning_revision!==r.current_planning||r.draft_gate!==r.current_draft_gate||r.subscription_id!==r.current_subscription||r.calendar_subscription!==r.current_subscription||sha(stable(r.limits))!==r.plan_hash||!matchesReviewedContent(r,p.body,p.source_metadata))return null;
 const slot=+new Date(r.scheduled_at),expiry=autoExpiry(slot,+new Date(r.ends_at));if(!expiry||now>=expiry||now<slot-30*60000)return null;
 return {revision:consent.gate_revision,actorId:consent.actor_id,scheduledAt:new Date(slot).toISOString(),expiresAt:new Date(expiry).toISOString()};
}
export function createAutomaticConsentControl(pool,{now=()=>Date.now(),connectionCurrent=undefined}={}){
 const tx=async(u,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('app.tenant_id',$1,true)",[u.tenantId]);const v=await fn(c);await c.query('COMMIT');return v}catch(e){await c.query('ROLLBACK').catch(()=>{});return {ok:false,code:'automatic_unavailable'}}finally{c.release()}};
 const authenticated=u=>u?.role==='customer'&&typeof u.tenantId==='string'&&typeof u.id==='string'&&/^[1-9]\d{0,19}$/.test(u.id);
 const member=(c,u)=>one(c,`SELECT 1 FROM saas_members m JOIN saas_users x ON x.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.role='customer' AND NOT x.disabled AND NOT t.disabled FOR SHARE OF m,x,t`,[u.tenantId,u.id]);
 return {
  list:u=>!authenticated(u)?{ok:false,code:'permission_denied'}:tx(u,async c=>{if(!await member(c,u))return {ok:false,code:'permission_denied'};const r=await c.query(`SELECT ch.id AS "channelId",ch.title,ch.verified,ch.paused,ch.publication_mode AS "publicationMode",cfg.revision AS "configRevision",cfg.enabled AS "configEnabled",COALESCE(co.revision,0) AS revision,COALESCE(co.enabled,false) AS enabled FROM saas_channels ch LEFT JOIN saas_schedule_configs cfg ON cfg.tenant_id=ch.tenant_id AND cfg.channel_id=ch.id LEFT JOIN saas_auto_publication_consents co ON co.tenant_id=ch.tenant_id AND co.channel_id=ch.id WHERE ch.tenant_id=$1 ORDER BY ch.created_at,ch.id LIMIT 100`,[u.tenantId]);return {ok:true,automatic:true,enabled:!!await automaticGate(c,now(),connectionCurrent),items:r.rows}}),
  consent:(u,input)=>!authenticated(u)?{ok:false,code:'permission_denied'}:tx(u,async c=>{
   if(!input||Object.keys(input).length!==5||typeof input.enabled!=='boolean'||input.confirm!==true||!/^-[1-9]\d{0,19}$/.test(input.channelId)||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||input.expectedRevision>=2147483646||!Number.isSafeInteger(input.expectedConfigRevision)||input.expectedConfigRevision<1)return {ok:false,code:'invalid_request'};
   const t=u.tenantId,ch=input.channelId;await c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.publication:' || $1))",[t]);await c.query('SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[t]);if(!await member(c,u))return {ok:false,code:'permission_denied'};
   const cfg=await one(c,`SELECT cfg.revision,cfg.enabled,ch.profile_revision,ch.verified,ch.paused,ch.publication_mode FROM saas_schedule_configs cfg JOIN saas_channels ch ON ch.tenant_id=cfg.tenant_id AND ch.id=cfg.channel_id WHERE cfg.tenant_id=$1 AND cfg.channel_id=$2 FOR SHARE OF cfg,ch`,[t,ch]);
   const old=await one(c,'SELECT revision,gate_revision FROM saas_auto_publication_consents WHERE tenant_id=$1 AND channel_id=$2 FOR UPDATE',[t,ch]);if(!cfg||cfg.revision!==input.expectedConfigRevision||(old?.revision??0)!==input.expectedRevision)return {ok:false,code:'revision_conflict'};
   const g=input.enabled?await automaticGate(c,now(),connectionCurrent):old?.gate_revision;if(!g||input.enabled&&(!cfg.enabled||!cfg.verified||cfg.paused||cfg.publication_mode!=='automatic'))return {ok:false,code:'automatic_unavailable'};
   if(input.enabled){const sub=await one(c,'SELECT limits FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL AND starts_at<=$2 AND ends_at>$2 ORDER BY starts_at DESC,id DESC LIMIT 1 FOR SHARE',[t,new Date(now()).toISOString()]);if(!sub?.limits?.postTypes?.includes('text')||!Number.isSafeInteger(sub.limits.channels)||sub.limits.channels<1||!(await c.query('SELECT id FROM saas_channels WHERE tenant_id=$1 ORDER BY created_at,id LIMIT $2 FOR SHARE',[t,sub.limits.channels])).rows.some(x=>x.id===ch))return {ok:false,code:'subscription_required'};}
   const revision=input.expectedRevision+1;await c.query(`INSERT INTO saas_auto_publication_consents(tenant_id,channel_id,enabled,revision,config_revision,profile_revision,gate_revision,actor_id,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(tenant_id,channel_id) DO UPDATE SET enabled=EXCLUDED.enabled,revision=EXCLUDED.revision,config_revision=EXCLUDED.config_revision,profile_revision=EXCLUDED.profile_revision,gate_revision=EXCLUDED.gate_revision,actor_id=EXCLUDED.actor_id,updated_at=EXCLUDED.updated_at`,[t,ch,input.enabled,revision,cfg.revision,cfg.profile_revision,g,u.id,new Date(now()).toISOString()]);
   await c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[t,u.id,input.enabled?'automatic_publication.consent':'automatic_publication.revoke',ch]);return {ok:true,revision,enabled:input.enabled};
  })
 };
}
