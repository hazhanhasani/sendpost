import {createDailyMemberSampling} from '../analytics/daily-members.js';
import {createAnalyticsRepository,createAnalyticsService,createMemberAnalyticsRepository} from '../analytics/index.js';
import {reportId,reportOffset} from './report-menu.js';
import {createBotDraftRequests} from './ai-draft-requests.js';
import {createChannelSettings} from '../core/channel-settings.js';
import {createSourceRepository} from '../sources/postgres.js';
import {sourceSampleGrant,sourceSampleRequest} from './source-sample-menu.js';
import {createSourceService} from '../sources/service.js';
import {sourcePageSize,sourceMaxOffset,validSourceOffset,validSourceChoice,displaySourceReference,sourceConsentSnapshot,sourceConsentRequest} from './source-menu.js';
import {normalizeSupportTicket,normalizeSupportThread,supportReplyText,validSupportOffset,validTicketId,supportPageSize,supportMaxOffset} from './support-menu.js';
import {createQueueRepository} from '../queue/postgres.js';
import {calendarEntry,calendarPreview,calendarPageSize,calendarMaxOffset,validCalendarChoice,validCalendarOffset,scheduleCancelPageSql,scheduleCancelReviewSql} from '../queue/calendar.js';
import {arabicRecords} from './arabic.js';
import {acceptRequest,activeChannels} from '../core/entitled-channels.js';
import {createCustomerActions,manualDraftPredicate} from '../core/customer-actions.js';
import {clipUtf16,validManualOffset,validManualChoice,validManualBody,manualPageSize,manualMaxOffset} from './manual-draft-menu.js';
import {randomUUID} from 'node:crypto';
import {createStore} from '../core/store.js';
import {createSupportRepository} from '../support/postgres.js';
import {createSupportService} from '../support/service.js';
const translations={
 ar:arabicRecords,
 fa:['کانال','پست در روز','روز','فروش و تمدید با استارز هنوز فعال نیست.','بدون اشتراک فعال','اعتبار تا','در انتظار اشتراک','موردی ثبت نشده است.','تیکت‌ها','ثبت‌نام با لینک شما','پاداش مالی فعال نیست.','پرداخت‌های تأییدشده با استارز','کیف پول داخلی و شارژ فعال نیست.','انتشار موفق','پیش‌نویس','هوش مصنوعی تجاری تا تأیید مجوز و کلید اختصاصی غیرفعال است.','مدیریت و ویرایش از پنل من','شناسه حساب','زمان‌ها به وقت UTC است.','انتشار خودکار غیرفعال است.'],
 ckb:['کەناڵ','پۆست لە ڕۆژێکدا','ڕۆژ','کڕین و نوێکردنەوە بە ئەستێرە هێشتا چالاک نییە.','بەشداریکردنی چالاک نییە','بەردەستە تا','چاوەڕێی بەشداریکردن','هیچ تۆمارێک نییە.','تیکەتەکان','تۆماربوو بە بەستەرەکەت','پاداشتی دارایی چالاک نییە.','پارەدانە پشتڕاستکراوەکان بە ئەستێرە','جزدانی ناوخۆ و پڕکردنەوە چالاک نین.','بڵاوکراوە','ڕەشنووس','تا پەسەندکردنی مۆڵەت و کلیلی تایبەت، زیرەکیی دەستکرد چالاک نییە.','بەڕێوەبردن و دەستکاری لە پانێڵەکەم','ناسنامەی هەژمار','کاتەکان بە UTC ن.','بڵاوکردنەوەی خۆکار ناچالاکە.'],
 en:['channels','posts/day','days','Stars purchases and renewals are currently unavailable.','No active subscription','Valid until','Waiting for subscription','No entries yet.','Tickets','Registrations via your link','Cash rewards are disabled.','Confirmed Stars purchases','Wallet top-ups and stored credit are unavailable.','Published','Drafts','Commercial AI awaits provider approval and a dedicated key.','Manage and edit in your dashboard.','Account ID','Times are UTC.','Automatic publishing is off.']
};
const utc=x=>new Date(x).toISOString().slice(0,16).replace('T',' ')+' UTC';
const lines=items=>items.filter(Boolean).join('\n');
const safe=s=>clipUtf16(String(s).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' '),150);
export function createCustomerMenu(db,{checkoutEnabled=false,aiDraftEnabled=false}={}){
 const pool={scoped:db,query:db.query.bind(db)};
 const base=createStore(pool),support=createSupportService(createSupportRepository(pool)),channelSettings=createChannelSettings(pool);
 const dailySampling=createDailyMemberSampling(pool);
 const analytics=createAnalyticsService(createAnalyticsRepository(pool)),memberAnalytics=createMemberAnalyticsRepository(pool);
 const aiDrafts=createBotDraftRequests(pool,{enabled:aiDraftEnabled});
 const sourceService=createSourceService(createSourceRepository(pool),{transport:{get:async()=>{throw Error('source_ingestion_disabled')}}});
 const sourceColumns=`s.id AS "sourceId",s.channel_id AS "channelId",s.kind,s.uri,c.title,s.permission,s.enabled,COALESCE(p.revision,0) AS revision,p.rights,p.expires_at AS "expiresAt",p.max_age_hours AS "maxAgeHours",
  CASE WHEN s.permission='approved' THEN CASE WHEN s.enabled AND p.review_state='approved' AND p.revoked_at IS NULL AND p.expires_at>now() AND p.kind=s.kind AND p.uri_snapshot=s.uri THEN 'approved' ELSE 'inactive' END ELSE s.permission END AS state`;
 const sourceJoin=' FROM saas_sources s JOIN saas_channels c ON c.tenant_id=s.tenant_id AND c.id=s.channel_id LEFT JOIN saas_source_permissions p ON p.tenant_id=s.tenant_id AND p.channel_id=s.channel_id AND p.source_id=s.id';
 const sourceView=r=>({sourceId:r.sourceId,channelId:r.channelId,title:safe(r.title),kind:r.kind,reference:displaySourceReference(r.kind,r.uri),state:r.state,consentSnapshot:sourceConsentSnapshot(r),rights:r.rights??null,expiresAt:r.expiresAt?new Date(r.expiresAt).toISOString():null,maxAgeHours:r.maxAgeHours??null,sampleGrant:sourceSampleGrant({...r,expiresAt:r.expiresAt?new Date(r.expiresAt).toISOString():null})});

 async function scope(userId){
  const u=await base.getCustomer(userId);
  if(!u||!['customer','channel_manager'].includes(u.role))throw Error('account_disabled');
  await db.query("SELECT set_config('app.tenant_id',$1,true)",[u.tenantId]);
  const query=async sql=>(await db.query(sql,[u.tenantId])).rows;
  return {u,query,t:translations[u.locale]??translations.en,actor:{tenantId:u.tenantId,actorId:u.id}};
 }
 async function invites(userId,referral){
  await db.query(`INSERT INTO saas_bot_invites(user_id,code,referred_by)
   VALUES($1,$2,(SELECT user_id FROM saas_bot_invites WHERE code=$3 AND user_id<>$1)) ON CONFLICT(user_id) DO NOTHING`,
   [userId,randomUUID(),/^[a-f0-9]{32}$/.test(referral)?referral:null]);
 }
 return {...base,atomic:true,checkoutEnabled,
  async upsertCustomer({userId,locale,referral}){
   const existing=await base.getCustomer(userId);
   const u=await base.upsertCustomer({userId,locale,displayName:existing?'':'SendPost'});
   if(!u)throw Error('account_disabled');
   await invites(userId,existing?null:referral);
   if(!existing)await db.query("INSERT INTO saas_audit(tenant_id,actor_id,action) VALUES($1,$2,'customer.register')",[u.tenantId,u.id]);
   return u;
  },
  async getAccount(id){
   const {u,query,t}=await scope(id);
   const [sub]=await query("SELECT COALESCE(o.name,to_jsonb(s)->>'manual_name') AS name,s.ends_at FROM billing_subscriptions s LEFT JOIN billing_orders o ON o.id=s.order_id AND o.tenant_id=s.tenant_id WHERE s.tenant_id=$1 AND s.revoked_at IS NULL AND s.starts_at<=now() AND s.ends_at>now() ORDER BY s.starts_at DESC LIMIT 1");
   const [r]=await query('SELECT count(*) AS n FROM saas_channels WHERE tenant_id=$1');
   return [t[17],u.id,'·',r.n,t[0],'·',sub?safe(sub.name)+' · '+t[5]+' '+utc(sub.ends_at):t[4]].join(' ');
  },
  async listChannels(id){
   const {query,t}=await scope(id);
   const pending=await query(`SELECT r.channel_id,r.title,r.preferences,r.checked_at,r.user_id FROM saas_channel_requests r WHERE tenant_id=$1
    AND NOT EXISTS(SELECT 1 FROM saas_channels c WHERE c.tenant_id=r.tenant_id AND c.id=r.channel_id) ORDER BY checked_at DESC LIMIT 20`);
   return [...await base.listChannels(id),...pending.map(r=>({title:'⏳ '+safe(r.title)+' · '+t[6],
     request:r.user_id===id?{id:r.channel_id,title:safe(r.title),checkedAt:r.checked_at.toISOString(),
      summary:[r.preferences.topic,r.preferences.language,r.preferences.style,r.preferences.types?.join(', ')].map(safe).join(' · ')}:null}))];
  },
  async connectRequest(id,choice,verified){
   const {u}=await scope(id);return acceptRequest(db,u,choice,verified);
  },
  async reportChannels(id,offset=0){
   if(!reportOffset(offset))return {items:[],hasNext:false};
   const {actor}=await scope(id);
   const rows=(await db.query('SELECT c.id AS "channelId",c.title,c.verified FROM saas_channels c LEFT JOIN saas_channel_member_sampling s ON s.tenant_id=c.tenant_id AND s.channel_id=c.id WHERE c.tenant_id=$1 AND (c.verified OR s.enabled) ORDER BY c.created_at,c.id LIMIT 9 OFFSET $2',[actor.tenantId,offset])).rows;
   const overview=(await db.query("SELECT count(*) FILTER(WHERE state='sent')::text AS sent,count(*) FILTER(WHERE state='draft')::text AS drafts FROM saas_posts WHERE tenant_id=$1",[actor.tenantId])).rows[0];
   return {items:rows.slice(0,8).filter(r=>reportId(r.channelId)).map(r=>({...r,title:safe(r.title)})),hasNext:rows.length>8&&offset<96,overview};
  },
  async dailySamplingSettings(id,channelId){
   const {u}=await scope(id),r=await dailySampling.settings(u,channelId);
   return r?{...r,title:safe(r.title)}:null;
  },
  async setDailySampling(id,request){const {u}=await scope(id);return dailySampling.set(u,request);},
  async reportChannel(id,channelId,days){
   if(!reportId(channelId)||![7,30].includes(days))return null;
   const {u,actor}=await scope(id);
   const scopeId={...actor,channelId};
   const row=(await db.query('SELECT title FROM saas_channels WHERE tenant_id=$1 AND id=$2 AND verified',[actor.tenantId,channelId])).rows[0];
   if(!row)return null;
   const now=Date.now(),delivery=await analytics.report(u,{channelId,timezone:'UTC',from:new Date(now-days*86400000).toISOString(),to:new Date(now).toISOString()});
   if(!delivery.ok)return null;
   const history=await memberAnalytics.history(scopeId);
   if(history===null)return null;
   return {channelId,title:safe(row.title),delivery,history};
  },
  async aiDraftOptions(id){const {u}=await scope(id);return aiDrafts.options(u);},
  async aiDraftPage(id,offset){const {u}=await scope(id);return aiDrafts.page(u,offset);},
  async aiDraftReview(id,requestId){const {u}=await scope(id);return aiDrafts.review(u,requestId);},
  async prepareAIDraft(id,selected,requestId){const {u}=await scope(id);return aiDrafts.prepare(u,selected,requestId);},
  async composeOptions(id){
   const {u}=await scope(id),plan=await activeChannels(db,u.tenantId);
   if(!plan?.limits.postTypes.includes('text'))return [];
   return plan.rows.filter(r=>r.verified).slice(0,20).map(r=>({id:r.id,title:safe(r.title)}));
  },
  async keepDraft(id,channelId,body){
   const {u}=await scope(id);
   return createCustomerActions(pool)(u,'drafts',{channelId,body});
  },
  async channelSettingsPage(id,offset=0){const {u}=await scope(id),r=await channelSettings.page(u,offset);return {...r,items:r.items.map(x=>({...x,title:safe(x.title)}))};},
  async channelSettingsReview(id,channelId){const {u}=await scope(id),r=await channelSettings.review(u,channelId);return r?{...r,title:safe(r.title)}:null;},
  async pauseChannel(id,channelId){const {u}=await scope(id);return channelSettings.pause(u,channelId);},
  async editChannelTime(id,request){const {u}=await scope(id);return channelSettings.edit(u,request);},
  async sourcePage(id,offset=0){
   if(!validSourceOffset(offset))throw Error('invalid_source_page');
   const {actor}=await scope(id);
   const rows=(await db.query('SELECT '+sourceColumns+sourceJoin+' WHERE s.tenant_id=$1 ORDER BY s.created_at DESC,s.id DESC LIMIT 9 OFFSET $2',[actor.tenantId,offset])).rows;
   return {items:rows.slice(0,sourcePageSize).filter(validSourceChoice).map(sourceView),hasNext:rows.length>sourcePageSize&&offset<sourceMaxOffset};
  },
  async sourceReview(id,choice){
   if(!validSourceChoice(choice))return null;
   const {actor}=await scope(id);
   const r=(await db.query('SELECT '+sourceColumns+sourceJoin+' WHERE s.tenant_id=$1 AND s.channel_id=$2 AND s.id=$3',[actor.tenantId,choice.channelId,choice.sourceId])).rows[0];
   return validSourceChoice(r)?sourceView(r):null;
  },
  async sourceChannels(id){
   const {actor}=await scope(id),plan=await activeChannels(db,actor.tenantId);
   return (plan?.rows??[]).filter(r=>r.verified).slice(0,30).map(r=>({id:r.id,title:safe(r.title)}));
  },
  async addSource(id,request){const {u}=await scope(id);return createCustomerActions(pool)(u,'sources',request);},
  async consentSource(id,selected,consent){
   const {u}=await scope(id),request=sourceConsentRequest(selected,consent);
   if(!request)return {ok:false,code:'invalid_source_context'};
   const result=await sourceService.approve({...request,tenantId:u.tenantId,actorId:u.id,requireSubscription:true});
   return result?{ok:true}:{ok:false,code:'source_operation_denied'};
  },
  async ingestSourceSample(id,selected,draft){
   const {u}=await scope(id),request=sourceSampleRequest(selected,draft);
   if(!request)return {ok:false,code:'invalid_source_context'};
   const plan=await activeChannels(db,u.tenantId,true);
   if(!plan?.rows.some(row=>row.id===request.channelId&&row.verified))return {ok:false,code:'source_operation_denied'};
   const result=await sourceService.ingestSupplied({...request,tenantId:u.tenantId,actorId:u.id});
   if(result.status==='ingested'&&result.inserted===1)await db.query("INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,'source.sample.supplied',$3)",[u.tenantId,u.id,request.sourceId]);
   return result.status==='ingested'?{ok:true,inserted:result.inserted,duplicates:result.duplicates,skipped:result.skipped??0}:{ok:false,code:'source_operation_denied'};
  },
  async revokeSource(id,request){const {u}=await scope(id);return createCustomerActions(pool,undefined,sourceService)(u,'source-revoke',request);},
  async manualDraftPage(id,offset=0){
   if(!validManualOffset(offset))throw Error('invalid_manual_page');
   const {actor}=await scope(id);
   const raw=(await db.query(`SELECT p.id AS "postId",p.channel_id AS "channelId",c.title,left(p.body,80) AS preview
     FROM saas_posts p JOIN saas_channels c ON c.tenant_id=p.tenant_id AND c.id=p.channel_id
     WHERE p.tenant_id=$1 AND ${manualDraftPredicate} ORDER BY p.created_at DESC,p.id DESC LIMIT 9 OFFSET $2`,[actor.tenantId,offset])).rows;
   return {items:raw.slice(0,manualPageSize).filter(validManualChoice).map(r=>({...r,title:safe(r.title),preview:safe(r.preview)})),hasNext:raw.length>manualPageSize&&offset<manualMaxOffset};
  },
  async manualDraftReview(id,choice){
   if(!validManualChoice(choice))return null;
   const {actor}=await scope(id);
   const r=(await db.query(`SELECT p.id AS "postId",p.channel_id AS "channelId",p.body,c.title
     FROM saas_posts p JOIN saas_channels c ON c.tenant_id=p.tenant_id AND c.id=p.channel_id
     WHERE p.tenant_id=$1 AND p.id=$2 AND p.channel_id=$3 AND ${manualDraftPredicate}`,[actor.tenantId,choice.postId,choice.channelId])).rows[0];
   return validManualChoice(r)&&validManualBody(r.body)?{...r,title:safe(r.title)}:null;
  },
  async mutateManualDraft(id,request){
   const {u}=await scope(id);
   return createCustomerActions(pool)(u,'draft-manage',request);
  },
  async schedulePage(id,offset=0){
   if(!validCalendarOffset(offset))throw Error('invalid_calendar_page');
   const {actor}=await scope(id);
   const raw=(await db.query(scheduleCancelPageSql,[actor.tenantId,offset])).rows;
   return {items:raw.slice(0,calendarPageSize).map(r=>{const row=calendarEntry(r);return row?{...row,preview:safe(r.preview).slice(0,100)}:null}).filter(Boolean),hasNext:raw.length>calendarPageSize&&offset<calendarMaxOffset};
  },
  async scheduleReview(id,choice){
   if(!validCalendarChoice(choice))return null;
   const {actor}=await scope(id);
   const row=(await db.query(scheduleCancelReviewSql,[actor.tenantId,choice.jobId,choice.postId,choice.channelId])).rows[0];
   return calendarPreview(row);
  },
  async cancelSchedule(id,choice){
   if(!validCalendarChoice(choice))return {ok:false,code:'invalid_queue_request'};
   const {u}=await scope(id);
   return createCustomerActions(pool,createQueueRepository(pool))(u,'schedule-cancel',{jobId:choice.jobId,postId:choice.postId,channelId:choice.channelId,confirm:true});
  },
  async saveRequest(id,d){
   const {u,query}=await scope(id);
   if(u.role!=='customer'||!/^\-100\d{1,13}$/.test(d.channelId))return false;
   await query('SELECT id FROM saas_tenants WHERE id=$1 AND NOT disabled FOR UPDATE');
   const prefs={topic:d.topic,language:d.language,style:d.style,types:d.types,sources:d.sources};
   const result=await db.query(`INSERT INTO saas_channel_requests (tenant_id,channel_id,user_id,title,preferences)
    SELECT $1,$2,$3,$4,$5 WHERE (SELECT count(*) FROM saas_channel_requests WHERE tenant_id=$1 AND channel_id<>$2)<20
    ON CONFLICT(tenant_id,channel_id) DO UPDATE SET title=EXCLUDED.title,preferences=EXCLUDED.preferences,checked_at=now()`,
    [u.tenantId,d.channelId,u.id,safe(d.channelTitle),JSON.stringify(prefs)]);
   if(!result.rowCount)return false;
   await db.query("INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,'channel.request',$3)",[u.tenantId,u.id,d.channelId]);
   return true;
  },
  async supportPage(id,offset=0){
   if(!validSupportOffset(offset))throw Error('invalid_support_page');
   const {actor}=await scope(id),result=await support.page({...actor,offset});
   if(result?.ok!==true)throw Error('support_unavailable');
   const rows=result.items.slice(0,supportPageSize).map(normalizeSupportTicket).filter(Boolean);
   return {items:rows,hasNext:result.items.length>supportPageSize&&offset<supportMaxOffset};
  },
  async supportThread(id,ticketId,page=null){
   if(!validTicketId(ticketId))return null;
   const {actor}=await scope(id);
   return normalizeSupportThread(await support.thread({...actor,ticketId}),page);
  },
  async replyTicket(id,ticketId,text){
   const valid=supportReplyText(text);if(!validTicketId(ticketId)||!valid)return {ok:false,code:'invalid_ticket'};
   const {actor}=await scope(id);return support.reply({...actor,ticketId,text:valid});
  },
  async contact(id,text){
   const {actor}=await scope(id);
   if(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(text))return false;
   return (await support.open({...actor,subject:safe(text).trim()||'SendPost',text})).ok;
  },
  async getSection({userId,section}){
   if(['terms','paymentSupport'].includes(section))return '';
   const {t,query,actor}=await scope(userId);
   if(['catalog','buy','renew'].includes(section)){
    // Only the four owner-selected launch packages or actual live offers. Never include a web price or payment link.
    const rows=(await db.query(`SELECT v.name,v.duration_days,v.limits,p.active,v.stars_enabled,v.amount FROM billing_plans p
     JOIN billing_plan_versions v ON p.current_version_id=v.id AND p.id=v.plan_id
     WHERE p.id IN ('basic','plus','pro','business') OR (p.active AND v.stars_enabled)
     ORDER BY (v.limits->>'channels')::int LIMIT 20`)).rows;
    return lines([...rows.map(r=>[safe(r.name),r.duration_days+' '+t[2],r.limits.channels+' '+t[0],r.limits.posts+' '+t[1],
      checkoutEnabled&&r.active&&r.stars_enabled?r.amount+' ⭐':null].filter(Boolean).join(' · ')),checkoutEnabled?'':t[3]]);
   }
   if(section==='support'){
    const {items}=await support.tickets(actor);
    return lines([t[8],...items.slice(0,6).map(x=>safe(x.subject)+' · '+x.state),items.length?'':t[7],t[16]]);
   }
   if(section==='referrals'){
    await invites(userId,null);
    const [row]=(await db.query('SELECT code,(SELECT count(*) FROM saas_bot_invites WHERE referred_by=$1) AS n FROM saas_bot_invites WHERE user_id=$1',[userId])).rows;
    return lines(['https://t.me/post_airbot?start=r_'+row.code.replaceAll('-',''),t[9]+' · '+row.n,t[10]]);
   }
   if(section==='wallet'){
    const orders=await query("SELECT name,amount FROM billing_orders WHERE tenant_id=$1 AND currency='XTR' AND state='paid' ORDER BY created_at DESC LIMIT 10");
    return lines([t[11],...orders.map(r=>safe(r.name)+' · '+r.amount+' ⭐'),orders.length?'':t[7],t[12]]);
   }
   if(section==='ai')return t[15];
   if(section==='reports'){
    const [r]=await query("SELECT count(*) FILTER(WHERE state='sent') AS posts,count(*) FILTER(WHERE state='draft') AS drafts FROM saas_posts WHERE tenant_id=$1");
    return lines([t[13]+' · '+r.posts,t[14]+' · '+r.drafts,t[16]]);
   }
   const views={
    schedule:["SELECT scheduled_at,state FROM saas_jobs WHERE tenant_id=$1 AND state='queued' ORDER BY scheduled_at LIMIT 8",r=>utc(r.scheduled_at)],
    sources:['SELECT kind,permission FROM saas_sources WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 10',r=>r.kind+' · '+r.permission],
    channelSettings:['SELECT title,time_zone,publication_mode FROM saas_channels WHERE tenant_id=$1 LIMIT 10',r=>safe(r.title)+' · '+r.time_zone+' · '+r.publication_mode],
    drafts:["SELECT body FROM saas_posts WHERE tenant_id=$1 AND state IN ('draft','approved') ORDER BY created_at DESC LIMIT 6",r=>safe(r.body)]
   };
   const [sql,format]=views[section==='manage'?'drafts':section]??[];
   if(!sql)return '';
   const rows=await query(sql);
   return lines([...rows.map(format),rows.length?'':t[7],t[16]]);
  }
 };
}
