import {normalizeOtp,otpInputPattern} from './otp-input.js';
import {faField,faValue,faRole,faReadinessDetail} from './fa-localization.js';
import {renderAIRuntime} from './ai-runtime-web.js';
import {normalizeMediaLibrary,normalizeMediaOwner,renderMediaOwner,renderMediaCustomer} from './media-web.js';
import {renderEconomics} from './economics.js';
import {canWebCheckout,renderBluePal,normalizeBluePal} from './bluepal-web.js';
import {webTabs,webText,renderInvites,renderBrief,renderSafety,planTemplates} from './private-web.js';
let authMode='admin';
const PATH='/subscription/api/';
const MINIAPP='/subscription/miniapp/';
export function telegramLaunch(env=globalThis){
 const location=env.location,hash=new URLSearchParams(location?.hash?.slice(1)??'');
 const proof=env.Telegram?.WebApp?.initData||hash.get('tgWebAppData')||null;
 const inside=location?.pathname===MINIAPP||Boolean(proof)||hash.has('tgWebAppVersion')||hash.has('tgWebAppPlatform');
 return {inside,proof,redirect:inside&&location?.pathname!==MINIAPP?MINIAPP+(location?.hash??''):null};
}
let inMiniApp=false,activeWrites=0;
const customerRoles=['customer','channel manager'];
const adminRoles=['super admin','administrator','finance manager','support agent','content moderator'];
const roleKey=role=>{const key=typeof role==='string'?role.trim().toLowerCase().replace(/[_-]+/g,' '):'';return key==='admin'?'administrator':key;};
const V=(id,group,icon,labels,roles,endpoint=id)=>Object.freeze({id,group,icon,labels,roles,endpoint:PATH+endpoint});
const C=(id,group,icon,labels)=>V(id,group,icon,labels,customerRoles);
const A=(id,group,icon,labels,roles)=>V('admin-'+id,group,icon,labels,['super admin','administrator',...roles],'admin/'+id);
const views=Object.freeze([
 C('dashboard','workspace','◈',['Dashboard','داشبورد','داشبۆرد']),
 C('channels','workspace','◉',['My channels','کانال‌های من','کەناڵەکانم']),
 C('channel-requests','workspace','◈',['Pending channels','درخواست‌های کانال','داواکارییەکانی کەناڵ']),
 C('plans','workspace','◇',['Plan limits','سهمیهٔ پلن‌ها','سنووری پلانەکان']),
 C('subscription','workspace','◇',['Subscription','اشتراک','بەشداریکردن']),
 C('usage','workspace','⌁',['Usage','مصرف منابع','بەکارهێنان']),
 C('schedule','content','▦',['Publishing calendar','تقویم انتشار','ڕۆژژمێری بڵاوکردنەوە']),
 C('schedule-config','content','▦',['Schedule planner','برنامه‌ریز آزمایشی انتشار','پلاندانەری بڵاوکردنەوە']),
 V('automatic-publication','content','◉',['Automatic text publishing','انتشار خودکار متن','بڵاوکردنەوەی خۆکاری دەق'],['customer'],'automatic-publication'),
 V('scheduled-drafts','content','✧',['Scheduled drafts','پیش‌نویس زمان‌بندی‌شده','ڕەشنووسی پلاندانراو'],['customer'],'scheduled-drafts'),
 C('drafts','content','▤',['Drafts','پیش‌نویس‌ها','ڕەشنووسەکان']),
 C('draft-generation','content','✧',['AI draft status','وضعیت تولید پیش‌نویس','دۆخی دروستکردنی ڕەشنووس']),
 C('posts','content','▧',['Published posts','پست‌های منتشرشده','پۆستە بڵاوکراوەکان']),
 C('media','content','▧',['Media library','کتابخانه رسانه','کتێبخانەی میدیا']),
 C('sources','content','▱',['Sources','منابع','سەرچاوەکان']),
 V('source-quality','content','⌁',['Source yield','بازده منابع','بەرهەمی سەرچاوەکان'],customerRoles,'channels'),
 C('ai','content','✧',['AI settings','تنظیمات هوش مصنوعی','ڕێکخستنەکانی زیرەکی دەستکرد']),
 C('profiles','content','♧',['Content profiles','سبک محتوا','شێوازی ناوەڕۆک']),
 V('profile-samples','content','▤',['Style samples','نمونه‌های نگارشی','نموونەکانی نووسین'],customerRoles,'profiles'),
 C('analytics','reports','↗',['Analytics','تحلیل عملکرد','شیکردنەوە']),
 C('payments','reports','▰',['Payments','پرداخت‌ها','پارەدانەکان']),
 V('finance-report','reports','↗',['Finance report','گزارش مالی','ڕاپۆرتی دارایی'],['customer'],'finance-report'),
 C('wallet','reports','◫',['Stars history','سوابق استارز','مێژووی ئەستێرەکان']),
 C('support','account','◎',['Support','پشتیبانی','پشتگیری']),
 C('notifications','account','◈',['Notifications','اعلان‌ها','ئاگادارکردنەوەکان']),
 C('notification-preferences','account','⚙',['Notification preferences','تنظیمات اعلان‌ها','ڕێکخستنی ئاگادارکردنەوەکان']),
 C('settings','account','⚙',['Account settings','تنظیمات حساب','ڕێکخستنەکانی هەژمار']),
 A('dashboard','workspace','◈',['Overview','نمای کلی','پوختە'],['finance manager','support agent','content moderator']),
 V('admin-media-storage','system','▧',['Private media storage','ذخیره‌سازی خصوصی رسانه','هەڵگرتنی تایبەتی میدیا'],['super admin'],'admin/media-storage'),
 V('admin-readiness','workspace','◇',['Setup readiness','آمادگی راه‌اندازی','ئامادەیی دامەزراندن'],['super admin'],'admin/readiness'),
 V('admin-web-invites','workspace','◎',['Web invitations','دعوت به پنل وب','بانگهێشتی وێب'],['super admin'],'admin/web-invites'),
 A('users','workspace','◎',['Customers','مشتریان','کڕیارەکان'],['support agent']),
 V('admin-channel-requests','workspace','◈',['Channel requests','درخواست‌های کانال','داواکارییەکانی کەناڵ'],['super admin','administrator'],'admin/channel-requests'),
 A('channels','workspace','◉',['Channels','کانال‌ها','کەناڵەکان'],['content moderator']),
 V('admin-sources','workspace','▱',['Source review','بررسی منابع','پشکنینی سەرچاوەکان'],['super admin'],'admin/sources'),
 A('subscriptions','billing','◇',['Subscriptions','اشتراک‌ها','بەشداریکردنەکان'],['finance manager']),
 A('plan-versions','billing','▤',['Plan history','تاریخچه پلن‌ها','مێژووی پلانەکان'],['finance manager']),
 A('subscription-proposals','billing','▤',['Staged proposals','پیشنهادهای آزمایشی اشتراک','پێشنیارە تاقیکردنەوەییەکان'],['finance manager']),
 V('admin-schedule-config','workspace','▦',['Schedule planner','برنامه‌ریز آزمایشی انتشار','پلاندانەری بڵاوکردنەوە'],['super admin','administrator'],'admin/schedule-config'),
 V('admin-schedule-runtime','workspace','▦',['Calendar planning runtime','اجرای برنامه‌ریز تقویم','جێبەجێکردنی پلاندانانی ڕۆژژمێر'],['super admin'],'admin/schedule-runtime'),
 V('admin-scheduled-drafts','workspace','✧',['Scheduled draft admission','اجرای پیش‌نویس زمان‌بندی‌شده','جێبەجێکردنی ڕەشنووسی پلاندانراو'],['super admin'],'admin/scheduled-drafts'),
 V('admin-economics','billing','↗',['Break-even calculator','هزینه و نقطهٔ سربه‌سر','تێچوو و خاڵی یەکسانی'],['super admin'],'admin/economics'),
 V('admin-stars','billing','✦',['Telegram Stars','استارز تلگرام','ئەستێرەکانی تێلێگرام'],['super admin'],'admin/stars'),
 V('admin-bluepal','billing','▰',['BluePal gateway','درگاه بلوپال','دەروازەی بلوپاڵ'],['super admin'],'admin/bluepal'),
 A('plans','billing','◇',['Plans','پلن‌ها','پلانەکان'],['finance manager']),
 V('admin-promotions','billing','◇',['Promotions','تخفیف و معرفی','داشکاندن و ناساندن'],['super admin','finance manager'],'admin/promotions'),
 A('financial','billing','▰',['Finance','امور مالی','دارایی'],['finance manager']),
 A('finance-report','billing','↗',['Finance report','گزارش مالی','ڕاپۆرتی دارایی'],['finance manager']),
 A('providers','intelligence','✧',['AI providers','ارائه‌دهندگان هوش مصنوعی','دابینکەرانی زیرەکی دەستکرد'],[]),
 V('admin-ai-runtime','intelligence','✧',['AI draft admission','فعال‌سازی هوش مصنوعی','چالاککردنی زیرەکی دەستکرد'],['super admin'],'admin/ai-runtime'),
 V('admin-provider-catalog','intelligence','▤',['Inspect provider catalog','مشاهدهٔ فهرست رسمی مدل‌ها','پشکنینی لیستی فەرمی مۆدێلەکان'],['super admin'],'admin/provider-credential'),
 V('admin-provider-credential','intelligence','⚿',['Provider credential','کلید ارائه‌دهنده','کلیلی دابینکەر'],['super admin'],'admin/provider-credential'),
 A('prompts','intelligence','▤',['Prompt Studio','استودیوی پرامپت','ستۆدیۆی پرۆمپت'],['content moderator']),
 A('queues','system','▦',['Job queues','صف‌های پردازش','ڕیزی کارەکان'],[]),
 A('monitoring','system','⌁',['Container monitoring','پایش کانتینر','چاودێریی کۆنتەینەر'],[]),
 A('system','system','⚙',['System health','وضعیت سیستم','تەندروستی سیستەم'],[]),
 V('admin-bot-health','system','◈',['Bot readiness','آمادگی ربات','ئامادەیی بۆت'],['super admin'],'admin/bot-health'),
 V('admin-bot','system','◉',['Customer bot','ربات مشتریان','بۆتی کڕیاران'],['super admin'],'admin/bot'),
 A('audit','system','▱',['Audit log','گزارش ممیزی','تۆماری پشکنین'],[]),
 A('support','account','◎',['Customer support','پشتیبانی مشتریان','پشتگیری کڕیاران'],['support agent']),
]);
export function viewsForRole(role) {
 const key=roleKey(role);
 if(![...customerRoles,...adminRoles].includes(key))return [];
 return views.filter(v=>v.roles.includes(key));
}
const bluepalView=V('bluepal','reports','▰',['Web subscriptions','اشتراک وب','بەشداریکردنی وێب'],['customer'],'bluepal');
const briefView=V('web-brief','workspace','▤',['Channel brief','آماده‌سازی کانال','ئامادەکردنی کەناڵ'],['customer']);
export function workspaceViews(identity){
 const allowed=viewsForRole(identity?.user?.role);
 if(!identity?.webUntil)return allowed;
 if(identity.linkedAccount===true&&identity.authMode==='web'&&roleKey(identity.user?.role)==='customer')return [...allowed,...(canWebCheckout(identity)?[bluepalView]:[])];
 return roleKey(identity?.user?.role)==='customer'?[briefView,...(canWebCheckout(identity)?[bluepalView]:[]),...allowed.filter(x=>['support','notifications','notification-preferences','settings'].includes(x.id))]:[];
}
export const canOpenMainPanel=role=>['super admin','administrator'].includes(roleKey(role));
export const getView=(role,id)=>viewsForRole(role).find(v=>v.id===id);
export function primaryViews(role){const allowed=viewsForRole(role),ids=customerRoles.includes(roleKey(role))?['dashboard','channels','drafts','schedule']:['admin-dashboard','admin-users','admin-channels','admin-plans','admin-financial','admin-support','admin-prompts','admin-system'];return ids.map(id=>allowed.find(v=>v.id===id)).filter(Boolean).slice(0,4);}
export const safeHref=u=>typeof u==='string'&&/^\/subscription\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]*$/.test(u)&&!u.split('/').includes('..')?u:null;
export const isValidLanguage=l=>['en','fa','ckb'].includes(l);
export const languageDirection=l=>l==='en'?'ltr':'rtl';
const scalar=v=>v===null||typeof v==='string'||typeof v==='number'&&Number.isFinite(v)||typeof v==='boolean';
const keyAllowed=k=>typeof k==='string'&&/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,80}$/.test(k);
export function normalizePayload(input) {
 const obj=input&&typeof input==='object'&&!Array.isArray(input)?input:{};
 // Rendering is limited to declared columns, never arbitrary keys or server HTML.
 const metrics=Array.isArray(obj.metrics)?obj.metrics.filter(m=>m&&keyAllowed(m.key)&&scalar(m.value)).slice(0,40).map(m=>({key:m.key,value:m.value,label:typeof m.label==='string'?m.label:undefined})): [];
 const channelColumns=['id','title','verified','paused','publication_mode','time_zone'].map(key=>({key,label:undefined}));
 const columns=Array.isArray(obj.columns)?obj.columns.filter(c=>c&&keyAllowed(c.key)).slice(0,24).map(c=>({key:c.key,label:typeof c.label==='string'?c.label:undefined})):Array.isArray(obj.channels)?channelColumns:[];
 const items=(Array.isArray(obj.items)?obj.items:Array.isArray(obj.channels)?obj.channels:[]).filter(r=>r&&typeof r==='object'&&!Array.isArray(r)).slice(0,1000);
 return {metrics,columns,items};
}
export function normalizeBotPayload(payload){
 const columns=['username','botId','configuredAt','status'].map(key=>({key,label:undefined}));
 const candidates=Array.isArray(payload?.items)?payload.items:[];
 const items=candidates.filter(r=>r&&typeof r==='object'&&!Array.isArray(r)).slice(0,20).map(r=>{
  const username=typeof r.username==='string'&&/^@?[A-Za-z0-9_]{5,32}$/.test(r.username)?r.username:null;
  const botId=typeof r.botId==='string'&&/^\d{1,15}$/.test(r.botId)?r.botId:Number.isSafeInteger(r.botId)&&r.botId>0?String(r.botId):null;
  const configuredAt=typeof r.configuredAt==='string'&&r.configuredAt.length<=35&&/^\d{4}-\d{2}-\d{2}T[0-9:.+-]+Z?$/.test(r.configuredAt)?r.configuredAt:null;
  const status=['pending','pending_activation','pending activation','configured','disabled','active','unconfigured','inactive','not_configured','pending_verification','error'].includes(r.status)?r.status:null;
  return {username,botId,configuredAt,status};
 });
 return {metrics:[],columns,items};
}
export function normalizeCredentialPayload(payload){
 const columns=['providerId','configured','revision','state','verification','updatedAt'].map(key=>({key,label:undefined}));
 const candidates=Array.isArray(payload?.items)?payload.items:[];
 const items=candidates.filter(r=>r?.providerId==='freemodel'&&typeof r.configured==='boolean'&&boundedInt(r.revision,0)).slice(0,1).map(r=>({providerId:'freemodel',configured:r.configured,revision:r.revision,state:['configured','unconfigured','pending_verification','pending','disabled','revoked','active','inactive','not_configured','error'].includes(r.state)?r.state:null,verification:['unverified','not_verified','pending','not_attempted','verified','failed','not_configured','not_applicable','unconfigured'].includes(r.verification)?r.verification:null,updatedAt:isoTime(r.updatedAt)?r.updatedAt:null}));
 return {metrics:[],columns,items};
}
export function normalizePromotionPayload(payload){
 const keys=['promotionId','kind','planId','discountType','discountValue','maxRedemptions','startsAt','expiresAt','active','firstPurchaseOnly'];
 const columns=keys.map(key=>({key,label:undefined}));
 const items=(Array.isArray(payload?.items)?payload.items:[]).filter(r=>validIdentifier(r?.promotionId)).slice(0,1000).map(r=>({promotionId:r.promotionId,kind:['coupon','referral'].includes(r.kind)?r.kind:null,planId:topicSlug(r.planId)?r.planId:null,discountType:['basis_points','fixed_xtr'].includes(r.discountType)?r.discountType:null,discountValue:boundedInt(r.discountValue,1,2147483647)?r.discountValue:null,maxRedemptions:boundedInt(r.maxRedemptions,1,100000)?r.maxRedemptions:null,startsAt:isoTime(r.startsAt)?r.startsAt:null,expiresAt:isoTime(r.expiresAt)?r.expiresAt:null,active:typeof r.active==='boolean'?r.active:null,firstPurchaseOnly:typeof r.firstPurchaseOnly==='boolean'?r.firstPurchaseOnly:null}));
 return {metrics:[],columns,items};
}
export function toCell(value) {return scalar(value)&&value!==null?String(value):'—';}
export async function api(endpoint, options={}, fetcher=globalThis.fetch) {
 const sampleListQuery=typeof endpoint==='string'&&(isAnalyticsQuery(endpoint)||isFinanceQuery(endpoint)||isSchedulePreviewQuery(endpoint)||/^\/subscription\/api\/(?:profile-samples|source-quality|member-sampling)\?channelId=-100\d{1,13}$/.test(endpoint)||/^\/subscription\/api\/support-messages\?ticketId=[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(endpoint)||/^\/subscription\/api\/draft-generation\?requestId=[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(endpoint));
 if(typeof endpoint!=='string'||!sampleListQuery&&!/^\/subscription\/api\/(?:[a-z-]+\/)*[a-z-]+$/.test(endpoint))throw new Error('Rejected endpoint');
 const method=options.method??'GET';
 if(!['GET','POST'].includes(method)||sampleListQuery&&method!=='GET')throw new Error('Rejected method');
 if(method==='POST')activeWrites++;
 try{const res=await fetcher(endpoint,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(inMiniApp||options.workspace==='telegram'?{'X-Sendpost-Workspace':'telegram'}:{}),...(method==='POST'?{'Content-Type':'application/json',...(options.csrfToken?{'X-CSRF-Token':options.csrfToken}:{})}:{})},...(method==='POST'?{body:JSON.stringify(options.body)}:{}),signal:options.signal});
 if(!res.ok){const e=new Error('Request failed');e.status=res.status;throw e;}
 return await res.json();}finally{if(method==='POST')activeWrites--;}
}
export async function telegramLogin(initData,fetcher=globalThis.fetch,signal) {
 if(typeof initData!=='string'||!initData.trim()||initData.length>16_384)throw new Error('Missing or invalid init data');
 return api(PATH+'auth/telegram',{method:'POST',workspace:'telegram',body:{initData},signal},fetcher);
}
export async function adminLogin(input,fetcher=globalThis.fetch){
 const otp=normalizeOtp(input?.otp);
 if(!input||typeof input!=='object'||Object.keys(input).some(k=>!['username','password','otp'].includes(k))||typeof input.username!=='string'||!input.username.trim()||input.username.length>128||typeof input.password!=='string'||!input.password||input.password.length>1024||!otp)throw Error('invalid_credentials');
 const result=await api(PATH+'auth/admin',{method:'POST',body:{username:input.username.trim(),password:input.password,otp}},fetcher);
 if(result?.ok!==true)throw Error('unconfirmed');
 return result;
}
export async function logout(identity,fetcher=globalThis.fetch){
 if(typeof identity?.csrfToken!=='string'||!identity.csrfToken)throw Error('forbidden');
 const result=await api(PATH+'auth/logout',{method:'POST',body:{},csrfToken:identity.csrfToken},fetcher);
 if(result?.ok!==true)throw Error('unconfirmed');
 return result;
}
const allowedKinds=['website','rss','telegram','api','file','custom'];
const planPostTypes=['text','image','album','mixed','video','poll','file'];
const sourceRights=['permission_granted','owner_provided','license_verified','public_reference'];
const capFields=['dailyTokens','monthlyTokens','dailyMicrousd','monthlyMicrousd','concurrency'];
const capScopes=['tenant','channel','model'];
export function mediaCaps(value){
 if(!exactFields(value,['maxFileBytes','maxTenantBytes','maxTenantAssets'])||!boundedInt(value.maxFileBytes,1,32*1024*1024)||!boundedInt(value.maxTenantBytes,value.maxFileBytes)||!boundedInt(value.maxTenantAssets,1,1000))throw Error('invalid_media_caps');
 return {maxFileBytes:value.maxFileBytes,maxTenantBytes:value.maxTenantBytes,maxTenantAssets:value.maxTenantAssets};
}
const mutationKeys={'schedule-cancel':['jobId','postId','channelId','confirm'],'draft-manage':['action','channelId','postId','expectedBody','body'],'admin-subscriptions':['action','requestId','tenantId','customerId','planId','planVersionId','durationDays','reason','confirm'],'admin-provider-catalog':['providerId','expectedRevision','confirm'],'notification-preferences':['preferences'],'schedule-config':['channelId','cadence','jitterMinutes','enabled','expectedRevision','quotaTimezone'],'admin-schedule-config':['tenantId','channelId','cadence','jitterMinutes','enabled','expectedRevision','quotaTimezone'],'source-quality':['channelId'],'source-supplied':['channelId','sourceId','revision','consent','text','publishedAt','attribution'],'admin-subscription-proposals':['action','requestId','kind','tenantId','reason'],'admin-users':['action','userId','tenantId','disabled','confirm'],'admin-channels':['action','tenantId','channelId','paused','timezone','quietStart','quietEnd','publicationMode','confirm'],'admin-bot-health':['action','confirm'],'draft-generation':['requestId'],'draft-generate':['channelId','requestId'],'support-reply':['ticketId','text'],'admin-support':['action','tenantId','ticketId','text','close'],'notifications':['notificationId'],'notification-read':['notificationId'],'profile-samples':['channelId','text','consent','rights','evidence','expiresAt'],'profile-sample-revoke':['channelId','sampleId'],'admin-provider-credential':['action','providerId','secret','expectedRevision','confirmDedicated'],'admin-promotions':['action','code','kind','discountType','discountValue','planId','startsAt','expiresAt','maxRedemptions'],profiles:['channelId','expectedRevision','profile'],'admin-providers':['id','providerId','roles','priority','inputMicrousdPerMillionTokens','outputMicrousdPerMillionTokens','timeoutMs','enabled'],'source-consent':['channelId','sourceId','consent','rights','evidence','expiresAt','maxAgeHours'],'source-revoke':['channelId','sourceId'],'admin-prompts':['action','language','topic','scope','content'],'admin-sources':['sourceId','tenantId','decision','permissionNote'],schedule:['postId','channelId','scheduledAt','expiresAt','publicationConsent','publicationRevision','approvedBody'],'admin-plans':['planId','name','amount','durationDays','limits','active'],'admin-bot':['token'],support:['subject','text'],drafts:['channelId','body'],settings:['locale'],channels:['channelId','paused','timezone','quietStart','quietEnd','publicationMode'],sources:['channelId','kind','uri','permission']};
const timePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const validChannelId=id=>typeof id==='string'&&/^-100\d{1,13}$/.test(id);
function limitedText(text,max) {if(typeof text!=='string'||!text.trim()||text.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))throw Error('invalid_text');return text.trim();}
export function canMutate(section,identity){
 const role=roleKey(identity?.user?.role);
 const permitted=section==='admin-subscriptions'?role==='super admin':['admin-users','admin-channels','admin-schedule-config'].includes(section)?['super admin','administrator'].includes(role):section==='admin-support'?['super admin','administrator','support agent'].includes(role):section==='admin-prompts'?['super admin','administrator','content moderator'].includes(role):section==='admin-sources'?role==='super admin':['admin-plans','admin-promotions','admin-subscription-proposals'].includes(section)?['super admin','finance manager'].includes(role):['admin-bot','admin-providers','admin-provider-credential','admin-bot-health','admin-provider-catalog'].includes(section)?role==='super admin':customerRoles.includes(role);
 return Object.hasOwn(mutationKeys,section)&&permitted&&typeof identity?.csrfToken==='string'&&identity.csrfToken.length>0;
}
const validIdentifier=value=>typeof value==='string'&&/^[A-Za-z0-9_][A-Za-z0-9_.:\-]{0,127}$/.test(value);
const safeModelId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const boundedInt=(value,min,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
const exactFields=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
export function modelChoices(payload){
 const result=[],seen=new Set();
 for(const row of Array.isArray(payload?.items)?payload.items:[]){
  if(!row||!safeModelId(row.id)||(row.provider_id??row.providerId)!=='freemodel'||seen.has(row.id))continue;
  seen.add(row.id);const roles=typeof row.roles==='string'?row.roles.split(',').filter(r=>['writer','editor'].includes(r)):Array.isArray(row.roles)?row.roles.filter(r=>['writer','editor'].includes(r)):[];
  result.push({id:row.id,roles:[...new Set(roles)],enabled:typeof row.enabled==='boolean'?row.enabled:null,priority:row.priority,inputMicrousdPerMillionTokens:row.input_microusd_per_million_tokens??row.inputMicrousdPerMillionTokens,outputMicrousdPerMillionTokens:row.output_microusd_per_million_tokens??row.outputMicrousdPerMillionTokens,timeoutMs:row.timeout_ms??row.timeoutMs});
  if(result.length>=200)break;
 }
 return result;
}
function aiPolicy(a){
 if(!exactFields(a,['allowedModelIds',...capScopes,'maxOutputTokens','maxAttempts','maxChars','requiresSources'])||!Array.isArray(a.allowedModelIds)||a.allowedModelIds.length<1||a.allowedModelIds.length>100||new Set(a.allowedModelIds).size!==a.allowedModelIds.length||!a.allowedModelIds.every(safeModelId)||!boundedInt(a.maxOutputTokens,16,4096)||!boundedInt(a.maxAttempts,2,4)||!boundedInt(a.maxChars,10,3000)||typeof a.requiresSources!=='boolean')throw Error('invalid_ai');
 for(const k of capScopes){const c=a[k];if(!exactFields(c,capFields)||!capFields.every(f=>boundedInt(c[f],1))||c.monthlyTokens<c.dailyTokens||c.monthlyMicrousd<c.dailyMicrousd)throw Error('invalid_ai_caps');}
 return {allowedModelIds:[...a.allowedModelIds],tenant:{...a.tenant},channel:{...a.channel},model:{...a.model},maxOutputTokens:a.maxOutputTokens,maxAttempts:a.maxAttempts,maxChars:a.maxChars,requiresSources:a.requiresSources};
}
const promptLanguage=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9_-]{0,23}$/.test(value);
const topicSlug=value=>typeof value==='string'&&/^[a-z0-9_-]{1,64}$/.test(value);
const isoTime=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
function localIso(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error('invalid_datetime');
 const parts=value.split(/[-T:]/).map(Number);const [year,month,day,hour,minute]=parts;
 const parsed=new Date(year,month-1,day,hour,minute,0,0);
 if(!Number.isFinite(parsed.getTime())||parsed.getFullYear()!==year||parsed.getMonth()!==month-1||parsed.getDate()!==day||parsed.getHours()!==hour||parsed.getMinutes()!==minute)throw Error('invalid_datetime');
 return parsed.toISOString();
}
export function scheduleWindow(start,end){
 const scheduledAt=localIso(start),expiresAt=localIso(end);
 if(Date.parse(scheduledAt)<=Date.now()||Date.parse(expiresAt)<=Date.parse(scheduledAt))throw Error('invalid_schedule');
 return {scheduledAt,expiresAt};
}
function mutationEndpoint(section){
 return ({'admin-subscriptions':'admin/subscriptions','admin-plans':'admin/plans','admin-bot':'admin/bot','admin-prompts':'admin/prompts','admin-sources':'admin/sources','admin-providers':'admin/providers','admin-provider-credential':'admin/provider-credential','admin-promotions':'admin/promotions','admin-support':'admin/support','notifications':'notification-read','admin-bot-health':'admin/bot-health','draft-generation':'draft-generate','admin-users':'admin/users','admin-channels':'admin/channels','admin-subscription-proposals':'admin/subscription-proposals','admin-provider-catalog':'admin/provider-catalog','admin-schedule-config':'admin/schedule-config'})[section]??section;
}

const profileTypes=['text','image','album','video','poll','file','mixed','audio'];
const profileEmojiPolicies=['none','minimal','balanced','expressive'];
const countCodepoints=value=>[...value].length;
const bidi=/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
const links=/(?:https?:\/\/|www\.|t\.me\/)/iu;
function profileLabel(value){if(typeof value!=='string'||!value.trim()||countCodepoints(value.trim())>120||/[\u0000-\u001f\u007f<>[\]{}]/u.test(value)||bidi.test(value)||links.test(value)||!/^[\p{L}\p{M}\p{N}\p{Zs}\u200c\u200d.,،؛؛:!؟?'"’()_\-/&]+$/u.test(value.trim()))throw Error('invalid_profile_label');return value.trim();}
function emojiAllowed(value){
 if(typeof value!=='string'||!value||value.length>32||!/(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Regional_Indicator}|\u20e3)/u.test(value)||!/^(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\u200d\ufe0e\ufe0f\u20e3#*0-9]|\u{e0020}|\u{e0021}|\u{e0022}|\u{e0023}|\u{e0024}|\u{e0025}|\u{e0026}|\u{e0027}|\u{e0028}|\u{e0029}|\u{e002a}|\u{e002b}|\u{e002c}|\u{e002d}|\u{e002e}|\u{e002f}|[\u{e0030}-\u{e007f}])+$/u.test(value))return false;
 try{return [...new Intl.Segmenter('en',{granularity:'grapheme'}).segment(value)].length===1;}catch{return false;}
}
export function normalizeProfile(input){
 const required=['language','topic','style','minChars','maxChars','emojiPolicy','emojis','hashtags','signature','types'],optional=['tone','restrictions'];
 if(!input||typeof input!=='object'||Array.isArray(input)||!required.every(k=>Object.hasOwn(input,k))||Object.keys(input).some(k=>![...required,...optional].includes(k)))throw Error('invalid_profile');
 if(typeof input.language!=='string'||!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/.test(input.language)||!boundedInt(input.minChars,10,3000)||!boundedInt(input.maxChars,input.minChars,3000)||!profileEmojiPolicies.includes(input.emojiPolicy))throw Error('invalid_profile');
 if(!Array.isArray(input.emojis)||input.emojis.length>12||!input.emojis.every(emojiAllowed)||input.emojiPolicy==='none'&&input.emojis.length)throw Error('invalid_emoji');
 if(!Array.isArray(input.hashtags)||input.hashtags.length>8)throw Error('invalid_hashtag');
 const hashtags=input.hashtags.map(h=>{if(typeof h!=='string')throw Error('invalid_hashtag');const v=h.replace(/^#/,'');if(countCodepoints(v)<1||countCodepoints(v)>40||!/^[\p{L}\p{M}\p{N}_]+$/u.test(v)||!/[\p{L}\p{N}]/u.test(v))throw Error('invalid_hashtag');return v;});
 const signature=input.signature;
 if(typeof signature!=='string'||signature.length>350||countCodepoints(signature)>160||signature.split('\n').length>2||/[\u0000-\u0009\u000b-\u001f\u007f<>[\]{}]/u.test(signature)||bidi.test(signature)||links.test(signature))throw Error('invalid_signature');
 if(!Array.isArray(input.types)||!input.types.length||new Set(input.types).size!==input.types.length||!input.types.every(t=>profileTypes.includes(t)))throw Error('invalid_profile_types');
 let restrictions;if(Object.hasOwn(input,'restrictions')){if(!Array.isArray(input.restrictions)||input.restrictions.length>10)throw Error('invalid_restrictions');restrictions=input.restrictions.map(profileLabel);}
 return {language:input.language,topic:profileLabel(input.topic),style:profileLabel(input.style),...(Object.hasOwn(input,'tone')?{tone:profileLabel(input.tone)}:{}),minChars:input.minChars,maxChars:input.maxChars,emojiPolicy:input.emojiPolicy,emojis:[...new Set(input.emojis)],hashtags:[...new Set(hashtags)],signature,types:[...input.types],...(restrictions?{restrictions}:{})};
}
export function validateProfileLimits(profile,limits){return !!limits&&boundedInt(limits.maxChars,10,3000)&&Array.isArray(limits.postTypes)&&Array.isArray(profile?.types)&&profile.maxChars<=limits.maxChars&&profile.types.every(t=>limits.postTypes.includes(t));}
export function profileChoices(payload){
 return (Array.isArray(payload?.items)?payload.items:[]).filter(r=>r&&typeof r==='object').map(r=>({channelId:r.channelId??r.channel_id??r.id,title:r.title,revision:r.revision??r.profile_revision,profile:r.profile??null,limits:r.limits})).filter(r=>validChannelId(r.channelId)&&boundedInt(r.revision,0,2147483646)&&r.limits&&boundedInt(r.limits.maxChars,10,3000)&&Array.isArray(r.limits.postTypes)&&r.limits.postTypes.length>0&&r.limits.postTypes.every(t=>profileTypes.includes(t))).slice(0,200);
}
function profilePayloadForTable(payload){const data=normalizePayload(payload);const items=data.items.map(r=>{const profile=r.profile&&typeof r.profile==='object'&&!Array.isArray(r.profile)?r.profile:null;return {...r,channelId:r.channelId??r.channel_id??r.id,revision:r.revision??r.profile_revision,language:profile?.language??null,topic:profile?.topic??null,style:profile?.style??null,minChars:profile?.minChars??null,maxChars:profile?.maxChars??null,emojiPolicy:profile?.emojiPolicy??null,types:Array.isArray(profile?.types)?profile.types.join(', '):null};});return {...data,columns:['channelId','title','revision','language','topic','style','minChars','maxChars','emojiPolicy','types'].map(key=>({key})),items};}

const sampleRights=['owner_provided','permission_granted','license_verified'];
const sampleId=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
function samplePlain(value,max){if(typeof value!=='string'||!value.trim()||[...value.trim()].length>max||/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value))throw Error('invalid_sample_field');return value.trim();}
function sampleBody(value){if(typeof value!=='string'||!value.trim()||[...value.trim()].length>2000||/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value))throw Error('invalid_sample_text');return value.trim();}
export function normalizeSamples(payload){
 const seen=new Set(),rows=[];
 for(const r of Array.isArray(payload?.items)?payload.items:[]){
  if(!sampleId(r?.id)||seen.has(r.id)||!sampleRights.includes(r.rights)||!isoTime(r.expiresAt)||Date.parse(r.expiresAt)<=Date.now())continue;
  try{const item={id:r.id,text:sampleBody(r.text),rights:r.rights,attribution:r.attribution==null?null:samplePlain(r.attribution,200),expiresAt:r.expiresAt,createdAt:isoTime(r.createdAt)?r.createdAt:null};rows.push(item);seen.add(r.id);}catch{}
  if(rows.length>=20)break;
 }
 return rows;
}
export async function fetchProfileSamples(channelId,identity,fetcher=globalThis.fetch,signal){
 if(!canMutate('profile-samples',identity)||!validChannelId(channelId))throw Error('forbidden');
 return normalizeSamples(await api(PATH+'profile-samples?channelId='+channelId,{signal},fetcher));
}
function supportText(v,max){if(typeof v!=='string'||!v.trim()||[...v.trim()].length>max||/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(v))throw Error('invalid_support_text');return v.trim();}
function supportSubject(v){const text=supportText(v,160);if(/[\r\n\t]/.test(text))throw Error('invalid_support_subject');return text;}
const supportId=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
export function normalizeSupport(payload,admin=false){
 const cols=[...(admin?['tenant_id']:[]),'id','subject','state','created_at','updated_at','closed_at'];
 const items=(Array.isArray(payload?.items)?payload.items:[]).filter(r=>supportId(r?.id)&&(!admin||supportId(r.tenant_id))).slice(0,200).map(r=>({...(admin?{tenant_id:r.tenant_id}:{}),id:r.id,subject:typeof r.subject==='string'?r.subject.slice(0,320):null,state:typeof r.state==='string'&&/^[a-z_]{1,32}$/.test(r.state)?r.state:null,created_at:isoTime(r.created_at)?r.created_at:null,updated_at:isoTime(r.updated_at)?r.updated_at:null,closed_at:r.closed_at===null?null:isoTime(r.closed_at)?r.closed_at:'unknown'}));
 return {metrics:[],columns:cols.map(key=>({key})),items};
}
const safeCatalogType=v=>['chat','image','video','audio','embedding','rerank','other'].includes(v);
function providerPrice(v){return boundedInt(v,0)?v:null;}
export function normalizeProviderCatalog(payload,expectedRevision){
 if(payload?.ok!==true||payload.providerId!=='freemodel'||payload.revision!==expectedRevision||payload.catalogVerified!==true||payload.inferenceVerified!==false||!isoTime(payload.observedAt)||!Array.isArray(payload.models))throw Error('catalog_unconfirmed');
 const seen=new Set(),models=[];
 for(const raw of payload.models){if(!safeModelId(raw?.id)||seen.has(raw.id))continue;seen.add(raw.id);const caps=Array.isArray(raw.capabilities)?raw.capabilities.filter(c=>['streaming','tools','vision','reasoning','json_mode','web_search'].includes(c)).slice(0,6):[];models.push({id:raw.id,type:safeCatalogType(raw.type)?raw.type:null,contextWindow:boundedInt(raw.contextWindow,1)?raw.contextWindow:null,inputMicrousdPerMillionTokens:providerPrice(raw.inputMicrousdPerMillionTokens),outputMicrousdPerMillionTokens:providerPrice(raw.outputMicrousdPerMillionTokens),capabilities:[...new Set(caps)]});if(models.length>=200)break;}
 return {providerId:'freemodel',revision:expectedRevision,observedAt:payload.observedAt,catalogVerified:true,inferenceVerified:false,models,truncated:payload.models.length>200};
}
export async function inspectProviderCatalog(input,identity,fetcher=globalThis.fetch){
 if(!canMutate('admin-provider-catalog',identity))throw Error('forbidden');
 const body=mutationPayload('admin-provider-catalog',input),result=await api(PATH+'admin/provider-catalog',{method:'POST',body,csrfToken:identity.csrfToken},fetcher);
 return normalizeProviderCatalog(result,body.expectedRevision);
}
const noticeKinds=['support_reply','support_closed','subscription_expiring','subscription_expired','quota_near','quota_exhausted','payment_confirmed','payment_refunded'];
const financeNoticeKinds=['subscription_expiring','subscription_expired','payment_confirmed','payment_refunded'];
const noticePrefs=['subscriptionExpiry','quotaUsage','paymentEvents'];
export function normalizeNotificationPreferences(payload,role){
 const owner=roleKey(role)==='customer',manager=roleKey(role)==='channel manager',prefs={},editable={};
 for(const key of noticePrefs){const allowed=owner||manager&&key==='quotaUsage';prefs[key]=allowed&&typeof payload?.[key]==='boolean'?payload[key]:null;editable[key]=allowed&&payload?.editable?.[key]===true&&typeof prefs[key]==='boolean';}
 return {metrics:[],columns:[],items:[],confirmed:(owner||manager)&&payload?.support===true&&payload?.externalDelivery===false,support:payload?.support===true?true:null,externalDelivery:payload?.externalDelivery===false?false:null,preferences:prefs,editable};
}
export function normalizeNotifications(payload,role='customer'){
 const owner=roleKey(role)==='customer',rows=[];
 for(const raw of Array.isArray(payload?.items)?payload.items:[]){
  const target=raw?.targetId??raw?.target_id,created=raw?.createdAt??raw?.created_at,read=Object.hasOwn(raw??{},'readAt')?raw.readAt:raw?.read_at,kind=raw?.kind;
  if(!supportId(raw?.id)||!supportId(target)||!noticeKinds.includes(kind)||!owner&&financeNoticeKinds.includes(kind))continue;
  const row={id:raw.id,kind,target_id:target,created_at:isoTime(created)?created:null,read_at:read===null?null:isoTime(read)?read:'unknown'};
  const details=raw.details&&typeof raw.details==='object'&&!Array.isArray(raw.details)?raw.details:{};
  if(['subscription_expiring','subscription_expired'].includes(kind))row.endsAt=isoTime(details.endsAt)?details.endsAt:null;
  if(['payment_confirmed','payment_refunded'].includes(kind)){row.amountXtr=details.currency==='XTR'?decimal(details.amountXtr):null;if(details.currency==='IRR')row.amountToman=decimal(details.amountToman);row.eventAt=isoTime(details.eventAt)?details.eventAt:null;}
  if(['quota_near','quota_exhausted'].includes(kind)){row.quotaDay=plannerDay(details.quotaDay)?details.quotaDay:null;for(const k of ['cap','published','uncertain','pending','used'])row[k]=decimal(details[k]);}
  rows.push(row);if(rows.length>=200)break;
 }
 // Only kinds and explicit event detail fields are retained; no arbitrary server JSON or HTML.
 return {metrics:[],columns:['kind','target_id','created_at','read_at',...['endsAt','amountXtr','amountToman','eventAt','quotaDay','cap','published','uncertain','pending','used'].filter(k=>rows.some(r=>Object.hasOwn(r,k)))].map(key=>({key})),items:rows,unreadCount:decimal(payload?.unreadCount),truncated:typeof payload?.truncated==='boolean'?payload.truncated:null};
}
export function normalizeSupportMessages(payload){
 const items=[];for(const r of Array.isArray(payload?.items)?payload.items:[]){if(!supportId(r?.id)||!['customer','admin'].includes(r.author_kind))continue;try{items.push({id:r.id,author_kind:r.author_kind,body:supportText(r.body,2000),created_at:isoTime(r.created_at)?r.created_at:null});}catch{}if(items.length>=200)break;}return items;
}
export async function fetchSupportMessages(ticketId,identity,tenantId=null,fetcher=globalThis.fetch,signal){
 if(!supportId(ticketId))throw Error('invalid_ticket');
 if(tenantId!==null){if(!canMutate('admin-support',identity)||!supportId(tenantId))throw Error('forbidden');const result=await api(PATH+'admin/support',{method:'POST',csrfToken:identity.csrfToken,body:{action:'messages',tenantId,ticketId},signal},fetcher);if(result?.ok!==true)throw Error('unconfirmed');return normalizeSupportMessages(result);}
 if(!canMutate('support',identity))throw Error('forbidden');
 return normalizeSupportMessages(await api(PATH+'support-messages?ticketId='+ticketId,{signal},fetcher));
}
const lifecycleStates=['public_active','unconfigured','suspended','secret_missing','configured_unverified','checking','verification_stale','webhook_unregistered','webhook_conflict','webhook_backlog','webhook_error','ready_for_certification','identity_mismatch','provider_unavailable'];
const lifeFields=['configured','botId','username','configRevision','state','expectedWebhook','secretConfigured','observedWebhook','pendingUpdates','lastErrorAt','customCertificate','attemptedAt','checkedAt','checkExpiresAt','admissionEnabled','webhookRegistrationEnabled','certified'];
function lifeRow(r){
 if(!r||!lifecycleStates.includes(r.state)||typeof r.configured!=='boolean'||typeof r.secretConfigured!=='boolean')return null;
 const flags=['publicAvailable','admissionEnabled','webhookRegistrationEnabled','certified'];
 const row={lifecycleRevision:boundedInt(r.lifecycleRevision,1)?r.lifecycleRevision:null,configured:r.configured,botId:typeof r.botId==='string'&&/^\d{5,16}$/.test(r.botId)?r.botId:null,username:typeof r.username==='string'&&/^[A-Za-z0-9_]{5,32}$/.test(r.username)?r.username:null,configRevision:boundedInt(r.configRevision,1,2147483646)?r.configRevision:null,state:r.state,secretConfigured:r.secretConfigured,observedWebhook:['unknown','empty','exact','different'].includes(r.observedWebhook)?r.observedWebhook:null,pendingUpdates:boundedInt(r.pendingUpdates,0,2147483647)?r.pendingUpdates:null,customCertificate:typeof r.customCertificate==='boolean'?r.customCertificate:null};
 try{const u=new URL(r.expectedWebhook);row.expectedWebhook=u.protocol==='https:'&&u.pathname==='/subscription/telegram'&&!u.search&&!u.hash&&!u.username&&!u.password&&!u.port?u.href:null;}catch{row.expectedWebhook=null;}
 for(const key of ['lastErrorAt','attemptedAt','checkedAt','checkExpiresAt'])row[key]=isoTime(r[key])?r[key]:null;
 for(const key of flags)row[key]=typeof r[key]==='boolean'?r[key]:null;
 return row;
}
export function normalizeBotHealth(payload){return {metrics:[],columns:lifeFields.map(key=>({key})),items:(Array.isArray(payload?.items)?payload.items:[]).map(lifeRow).filter(Boolean).slice(0,1)};}
export function botHealthActions(row){
 if(row?.publicAvailable===true&&row.configured&&row.botId&&row.username==='post_airbot'&&row.secretConfigured&&row.configRevision&&row.lifecycleRevision){
  if(row.state==='suspended')return ['enable'];
  if(row.state==='public_active')return ['verify','suspend'];
  if(row.state!=='checking')return ['verify','suspend','enable'];
 }
 if(!row||row.configured!==true||!row.botId||!row.username||!boundedInt(row.configRevision,1,2147483646)||row.state==='suspended'||row.admissionEnabled!==false||row.webhookRegistrationEnabled!==false||row.certified!==false)return [];
 return [...(row.secretConfigured===true&&row.state!=='checking'?['verify']:[]),'suspend'];
}
const requestUuid=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
const genStates=['pending','queued','running','processing','completed','succeeded','failed','rejected','cancelled','ready','generated','disabled','not_found','uncertain','draft','reserved','reviewing','produced'];
export function normalizeDraftGeneration(payload){
 const enabled=payload?.enabled===true,rows=[];
 const candidates=Array.isArray(payload?.items)?payload.items:payload?.requestId?[payload]:[];
 for(const r of candidates){if(!requestUuid(r?.requestId))continue;rows.push({requestId:r.requestId,state:genStates.includes(r.state)?r.state:null,postId:supportId(r.postId)?r.postId:null,code:typeof r.code==='string'&&/^[a-z_]{1,48}$/.test(r.code)?r.code:null,duplicate:typeof r.duplicate==='boolean'?r.duplicate:null});if(rows.length>=100)break;}
 return {enabled,code:payload?.code==='ai_disabled'?'ai_disabled':null,metrics:[],columns:['requestId','state','postId','code','duplicate'].map(key=>({key})),items:rows};
}
export async function fetchGenerationStatus(requestId,identity,fetcher=globalThis.fetch,signal){
 if(!canMutate('draft-generation',identity)||!requestUuid(requestId))throw Error('forbidden');
 return normalizeDraftGeneration(await api(PATH+'draft-generation?requestId='+requestId,{signal},fetcher));
}
export async function generateDraft(input,identity,enabled,fetcher=globalThis.fetch){
 if(enabled!==true||!canMutate('draft-generate',identity))throw Error('ai_disabled');
 const body=mutationPayload('draft-generate',input);const response=await api(PATH+'draft-generate',{method:'POST',body,csrfToken:identity.csrfToken},fetcher);
 if(response?.ok!==true||response?.requestId!==body.requestId)throw Error('unconfirmed');
 return normalizeDraftGeneration(response);
}
const adminUserId=v=>typeof v==='string'&&/^[1-9][0-9]{0,15}$/.test(v);
function validTimezone(value){if(typeof value!=='string'||value!==value.trim()||value.length<1||value.length>128)return false;try{new Intl.DateTimeFormat('en',{timeZone:value});return true;}catch{return false;}}
const nonnegative=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const monitorFields={process:['uptimeSeconds','rssBytes','heapUsedBytes','heapTotalBytes','cpuUsedCores'],memory:['usedBytes','limitBytes','usedPercent'],cpu:['limitCores','usedCores','usedPercent'],rootFilesystem:['totalBytes','availableBytes','usedPercent']};
function monitorGroup(raw,fields){
 const available=raw?.available===true;
 return {available,...Object.fromEntries(fields.map(key=>[key,available&&nonnegative(raw[key])&&(!/Bytes$|Seconds$/.test(key)||Number.isSafeInteger(raw[key]))?raw[key]:null]))};
}
const plannerDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export function plannerBounds(zone,now=Date.now()){if(!validTimezone(zone))return null;const p=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now));const today=['year','month','day'].map(k=>p.find(x=>x.type===k)?.value).join('-');return plannerDay(today)?{min:today,max:new Date(Date.parse(today+'T00:00:00Z')+31*86400000).toISOString().slice(0,10)}:null;}
export function schedulePreviewEndpoint(day,admin=false,tenantId=null){
 if(!plannerDay(day)||admin&&!supportId(tenantId)||!admin&&tenantId!==null)throw Error('invalid_schedule_preview');
 return PATH+(admin?'admin/':'')+'schedule-preview?'+new URLSearchParams({day,...(admin?{tenantId}:{})}).toString();
}
function isSchedulePreviewQuery(endpoint){
 const match=endpoint.match(/^\/subscription\/api\/(admin\/)?schedule-preview\?(.+)$/);if(!match)return false;
 try{const p=new URLSearchParams(match[2]),keys=[...p.keys()],admin=!!match[1];if(keys.length!==(admin?2:1)||new Set(keys).size!==keys.length||keys.some(k=>!['day',...(admin?['tenantId']:[])].includes(k)))return false;schedulePreviewEndpoint(p.get('day'),admin,admin?p.get('tenantId'):null);return true;}catch{return false;}
}
const hashId=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function normalizeScheduleConfigs(payload,admin=false){
 const cols=[...(admin?['tenantId']:[]),'channelId','title','verified','paused','timeZone','quietStart','quietEnd','publicationMode','configured','cadence','jitterMinutes','enabled','revision','quotaTimezone'];
 const items=(Array.isArray(payload?.items)?payload.items:[]).filter(r=>validChannelId(r?.channelId)&&(!admin||supportId(r.tenantId))).slice(0,1000).map(r=>({channelId:r.channelId,...(admin?{tenantId:r.tenantId}:{}),title:typeof r.title==='string'?r.title.slice(0,200):null,verified:typeof r.verified==='boolean'?r.verified:null,paused:typeof r.paused==='boolean'?r.paused:null,timeZone:validTimezone(r.timeZone)?r.timeZone:null,quietStart:timePattern.test(r.quietStart??'')?r.quietStart:null,quietEnd:timePattern.test(r.quietEnd??'')?r.quietEnd:null,publicationMode:['draft','approval','auto','automatic'].includes(r.publicationMode)?r.publicationMode:null,configured:typeof r.configured==='boolean'?r.configured:null,cadence:boundedInt(r.cadence,1,100)?r.cadence:null,jitterMinutes:boundedInt(r.jitterMinutes,0,120)?r.jitterMinutes:null,enabled:typeof r.enabled==='boolean'?r.enabled:null,revision:boundedInt(r.revision,0,2147483646)?r.revision:null,quotaTimezone:r.quotaTimezone===null?null:validTimezone(r.quotaTimezone)?r.quotaTimezone:'unknown'}));
 return {planningEnabled:typeof payload?.planningEnabled==='boolean'?payload.planningEnabled:null,metrics:[],columns:cols.map(key=>({key})),items};
}
function scheduleConfigEditable(r){return !!r&&r.verified===true&&validTimezone(r.timeZone)&&timePattern.test(r.quietStart??'')&&timePattern.test(r.quietEnd??'')&&boundedInt(r.revision,0,2147483646)&&(r.quotaTimezone===null||validTimezone(r.quotaTimezone))&&(r.configured===false&&r.revision===0&&r.enabled===false&&r.cadence===null&&r.jitterMinutes===null||r.configured===true&&r.revision>0&&typeof r.enabled==='boolean'&&boundedInt(r.cadence,1,100)&&boundedInt(r.jitterMinutes,0,120));}
export function normalizeSchedulePreview(payload){
 if(payload?.ok!==true||!plannerDay(payload.day)||!validTimezone(payload.quotaTimezone)||!supportId(payload.subscriptionId)||!boundedInt(payload.quotaCap,1)||!boundedInt(payload.usedCount,0)||!hashId(payload.snapshotHash)||!Array.isArray(payload.slots)||payload.slots.length>100)return {confirmed:false,code:typeof payload?.code==='string'&&/^[a-z_]{1,60}$/.test(payload.code)?payload.code:null,slots:[]};
 const seen=new Set(),slots=[];
 for(const r of payload.slots){if(!r||!hashId(r.id)||seen.has(r.id)||!validChannelId(r.channelId)||!plannerDay(r.localDay)||!timePattern.test(r.wallTime??'')||!isoTime(r.scheduledAt)||!validTimezone(r.timezone)||!boundedInt(r.revision,1,2147483647)||!timePattern.test(r.quietStart??'')||!timePattern.test(r.quietEnd??''))return {confirmed:false,code:null,slots:[]};seen.add(r.id);slots.push({id:r.id,channelId:r.channelId,localDay:r.localDay,wallTime:r.wallTime,scheduledAt:r.scheduledAt,timezone:r.timezone,revision:r.revision,quietStart:r.quietStart,quietEnd:r.quietEnd});}
 if(slots.length>Math.max(0,payload.quotaCap-payload.usedCount))return {confirmed:false,code:null,slots:[]};
 const saved=payload.persistedPlan;const persistedPlan=saved&&typeof saved.matchesPreview==='boolean'&&boundedInt(saved.plannedCount,1,100)&&isoTime(saved.createdAt)?{matchesPreview:saved.matchesPreview,plannedCount:saved.plannedCount,createdAt:saved.createdAt}:null;
 return {confirmed:true,day:payload.day,quotaTimezone:payload.quotaTimezone,subscriptionId:payload.subscriptionId,quotaCap:payload.quotaCap,usedCount:payload.usedCount,snapshotHash:payload.snapshotHash,slots,persistedPlan};
}
export async function fetchSchedulePreview(day,identity,admin=false,tenantId=null,fetcher=globalThis.fetch,signal){
 if(admin?!['super admin','administrator'].includes(roleKey(identity?.user?.role)):!customerRoles.includes(roleKey(identity?.user?.role)))throw Error('forbidden');
 return normalizeSchedulePreview(await api(schedulePreviewEndpoint(day,admin,tenantId),{signal},fetcher));
}
const financeFields={receipts:['confirmedReceiptCount','confirmedReceivedXtr','confirmedRefundCount','confirmedRefundedXtr','netConfirmedXtr'],subscriptions:['active','expired','scheduled','revoked','refunded','inconsistent'],ai:['chargedMicrousd','uncertainMicrousd','reservedMicrousd','chargedTokens','uncertainTokens','reservedTokens','chargedCount','uncertainCount','reservedCount','releasedCount','tenantCount']};
const decimal=(v,signed=false)=>typeof v==='string'&&(signed?/^-?(?:0|[1-9]\d{0,127})$/:/^(?:0|[1-9]\d{0,127})$/).test(v)?v:null;
export function financeNumber(value,locale='en'){if(decimal(value,true)===null)return '—';try{return new Intl.NumberFormat(locale,{maximumFractionDigits:0}).format(BigInt(value));}catch{return value;}}
function financeAllowed(identity,admin){const role=roleKey(identity?.user?.role);return admin?['super admin','administrator','finance manager'].includes(role):role==='customer';}
function financeFilters(value,admin){
 const keys=['from','to','limit',...(admin?['tenantId']:[])];
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))throw Error('invalid_finance_filter');
 const result={};if(Object.hasOwn(value,'from')||Object.hasOwn(value,'to')){if(!isoTime(value.from)||!isoTime(value.to)||Date.parse(value.to)<=Date.parse(value.from)||Date.parse(value.to)-Date.parse(value.from)>366*86400000||Date.parse(value.to)>Date.now())throw Error('invalid_finance_window');result.from=value.from;result.to=value.to;}
 if(Object.hasOwn(value,'limit')){if(!boundedInt(value.limit,1,100))throw Error('invalid_finance_limit');result.limit=value.limit;}
 if(Object.hasOwn(value,'tenantId')){if(!admin||!supportId(value.tenantId))throw Error('invalid_tenant');result.tenantId=value.tenantId;}
 return result;
}
export function financeEndpoint(filters={},admin=false,csv=false){
 const value=financeFilters(filters,admin);if(csv)delete value.limit;const query=new URLSearchParams(value).toString();return PATH+(admin?'admin/':'')+'finance-report'+(csv?'-csv':'')+(query?'?'+query:'');
}
function isFinanceQuery(endpoint){
 const match=endpoint.match(/^\/subscription\/api\/(admin\/)?finance-report\?(.+)$/);if(!match)return false;
 try{const params=new URLSearchParams(match[2]);if(new Set(params.keys()).size!==[...params.keys()].length)return false;const raw=Object.fromEntries(params);if(Object.hasOwn(raw,'limit')){if(!/^\d{1,3}$/.test(raw.limit))return false;raw.limit=Number(raw.limit);}financeFilters(raw,!!match[1]);return true;}catch{return false;}
}
export function normalizeFinanceReport(payload){
 if(payload?.ok===false||!isoTime(payload?.window?.from)||!isoTime(payload?.window?.to)||!isoTime(payload?.window?.asOf)||!payload?.scope||!(payload.scope.tenantId===null||supportId(payload.scope.tenantId)))return {confirmed:false,metrics:[],columns:[],items:[]};
 const receipts=Object.fromEntries(financeFields.receipts.map(k=>[k,payload.receipts?.currency==='XTR'?decimal(payload.receipts[k],k==='netConfirmedXtr'):null]));
 const subscriptions=Object.fromEntries(financeFields.subscriptions.map(k=>[k,decimal(payload.subscriptions?.[k])]));
 const ai=Object.fromEntries(financeFields.ai.map(k=>[k,payload.ai?.unit==='microUSD'&&payload.ai?.cohort==='reservation_created_at'?decimal(payload.ai[k]):null]));
 const ledger=(Array.isArray(payload.ledger?.items)?payload.ledger.items:[]).filter(r=>r&&['receipt','refund'].includes(r.eventType)&&isoTime(r.eventAt)&&supportId(r.tenantId)&&supportId(r.orderId)&&supportId(r.planId)&&supportId(r.planVersionId)&&decimal(r.amountXtr,true)!==null).slice(0,100).map(r=>({eventType:r.eventType,eventAt:r.eventAt,tenantId:r.tenantId,orderId:r.orderId,planId:r.planId,planVersionId:r.planVersionId,planName:typeof r.planName==='string'?r.planName.slice(0,200):null,amountXtr:r.amountXtr}));
 return {confirmed:true,metrics:[],columns:[],items:[],window:{from:payload.window.from,to:payload.window.to,asOf:payload.window.asOf},scope:{tenantId:payload.scope.tenantId},receipts,subscriptions,ai,ledger:{items:ledger,truncated:typeof payload.ledger?.truncated==='boolean'?payload.ledger.truncated:null}};
}
export async function fetchFinanceCsv(filters,identity,admin=false,fetcher=globalThis.fetch){
 if(!financeAllowed(identity,admin))throw Error('forbidden');
 const endpoint=financeEndpoint(filters,admin,true),res=await fetcher(endpoint,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'text/csv'}});
 if(!res.ok){const err=Error('csv_unavailable');err.status=res.status;throw err;}
 if(!/^text\/csv(?:;|$)/i.test(res.headers.get('content-type')??'')||!/^attachment(?:;|$)/i.test(res.headers.get('content-disposition')??''))throw Error('unconfirmed_csv');
 const length=Number(res.headers.get('content-length'));if(Number.isFinite(length)&&length>2*1024*1024)throw Error('csv_too_large');
 const blob=await res.blob();if(blob.size>2*1024*1024)throw Error('csv_too_large');
 return {blob,filename:'sendpost-finance-report.csv'};
}
const analyticsOutcomeKeys=['sent','failed','uncertain','rateLimited'];
function analyticsFilterPayload(value){
 const keys=['from','to','timezone'],allowed=[...keys,'channelId'];if(!value||typeof value!=='object'||Array.isArray(value)||!keys.every(k=>Object.hasOwn(value,k))||Object.keys(value).some(k=>!allowed.includes(k))||!isoTime(value.from)||!isoTime(value.to)||Date.parse(value.to)<=Date.parse(value.from)||Date.parse(value.to)-Date.parse(value.from)>90*86400000||Date.parse(value.to)>Date.now()+300000||!validTimezone(value.timezone)||Object.hasOwn(value,'channelId')&&!validChannelId(value.channelId))throw Error('invalid_analytics_filter');
 return {from:value.from,to:value.to,timezone:value.timezone,...(value.channelId?{channelId:value.channelId}:{})};
}
export function analyticsEndpoint(filters){
 const value=analyticsFilterPayload(filters);return PATH+'analytics?'+new URLSearchParams(value).toString();
}
function isAnalyticsQuery(endpoint){
 if(!endpoint.startsWith(PATH+'analytics?'))return false;
 try{const params=new URLSearchParams(endpoint.slice((PATH+'analytics?').length));if(new Set(params.keys()).size!==[...params.keys()].length)return false;analyticsFilterPayload(Object.fromEntries(params));return true;}catch{return false;}
}
const analyticsCount=v=>boundedInt(v,0)?v:null;
export function normalizeMemberHistory(rows,observedAt){
 const unavailable={history:null,growth:null};
 if(!Array.isArray(rows)||rows.length>90||!isoTime(observedAt))return unavailable;
 const today=Date.parse(observedAt.slice(0,10)+'T00:00:00.000Z'),earliest=today-89*86400000;
 const history=[];let previous='';
 for(const r of rows){
  if(typeof r?.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.day)||!isoTime(r.observedAt)||r.day!==r.observedAt.slice(0,10)||
   r.day<=previous||Date.parse(r.day)<earliest||Date.parse(r.day)>today||Date.parse(r.observedAt)>Date.parse(observedAt)||
   !Number.isSafeInteger(r.count)||r.count<0)return unavailable;
  previous=r.day;history.push({day:r.day,count:r.count,observedAt:r.observedAt});
 }
 return {history,growth:history.length>=2?history.at(-1).count-history[0].count:null};
}
export async function fetchMemberCount(channelId,identity,fetcher=globalThis.fetch,signal){
 if(!validChannelId(channelId)||!customerRoles.includes(roleKey(identity?.user?.role))||typeof identity?.csrfToken!=='string'||!identity.csrfToken)throw Error('forbidden');
 const r=await api(PATH+'channel-members',{method:'POST',body:{channelId},csrfToken:identity.csrfToken,signal},fetcher);
 if(r?.ok!==true||r.scope!=='telegram_member_count'||r.channelId!==channelId||!Number.isSafeInteger(r.count)||r.count<0||!isoTime(r.observedAt))throw Error('unconfirmed_member_count');
 return {channelId,count:r.count,observedAt:r.observedAt,...(Object.hasOwn(r,'history')?normalizeMemberHistory(r.history,r.observedAt):{})};
}

const samplingChannel=id=>validChannelId(id)&&Number.isSafeInteger(Number(id));
export function normalizeMemberSampling(payload,channelId){
 if(!samplingChannel(channelId)||payload?.ok!==true||payload.scope!=='recorded_member_sampling'||payload.channelId!==channelId||
    typeof payload.verified!=='boolean'||typeof payload.eligible!=='boolean'||payload.eligible&&!payload.verified||
    typeof payload.enabled!=='boolean'||!boundedInt(payload.revision,0,2147483646)||
    (payload.lastAttemptDay===null)!==(payload.lastResult===null)||
    payload.lastAttemptDay!==null&&(!isoTime(payload.lastAttemptDay+'T00:00:00.000Z')||!['claimed','observed','unavailable'].includes(payload.lastResult))||
    payload.revision===0&&(payload.enabled||payload.lastAttemptDay!==null))throw Error('unconfirmed_sampling');
 let history=null,growth=null;
 if(payload.verified){
  if(!Array.isArray(payload.history)||payload.history.length>14)throw Error('unconfirmed_sampling');
  if(payload.history.length){const h=normalizeMemberHistory(payload.history,payload.history.at(-1)?.observedAt);if(h.history===null)throw Error('unconfirmed_sampling');history=h.history;growth=h.growth;}
  else history=[];
 }else if(payload.history!==null)throw Error('unconfirmed_sampling');
 return {channelId,verified:payload.verified,eligible:payload.eligible,enabled:payload.enabled,revision:payload.revision,lastAttemptDay:payload.lastAttemptDay,lastResult:payload.lastResult,history,growth};
}
export async function fetchMemberSamplingChannels(identity,fetcher=globalThis.fetch,signal){
 if(!customerRoles.includes(roleKey(identity?.user?.role)))throw Error('forbidden');
 const r=await api(PATH+'member-sampling',{signal},fetcher);
 if(r?.ok!==true||r.scope!=='recorded_member_sampling_channels'||!Array.isArray(r.items)||r.items.length>100)throw Error('unconfirmed_sampling');
 const seen=new Set(),out=[];
 for(const x of r.items){
  if(!samplingChannel(x?.channelId)||seen.has(x.channelId)||typeof x.title!=='string'||x.title.length>240||typeof x.verified!=='boolean'||typeof x.enabled!=='boolean'||!x.verified&&!x.enabled)throw Error('unconfirmed_sampling');
  seen.add(x.channelId);out.push({id:x.channelId,title:x.title,verified:x.verified,enabled:x.enabled});
 }
 return out;
}
export async function fetchMemberSampling(channelId,identity,fetcher=globalThis.fetch,signal){
 if(!samplingChannel(channelId)||!customerRoles.includes(roleKey(identity?.user?.role)))throw Error('forbidden');
 const r=await api(PATH+'member-sampling?channelId='+channelId,{signal},fetcher);
 return normalizeMemberSampling(r,channelId);
}
export async function setMemberSampling(input,identity,fetcher=globalThis.fetch,signal){
 if(!exactFields(input,['channelId','enabled','revision','confirm'])||!samplingChannel(input.channelId)||typeof input.enabled!=='boolean'||
    !boundedInt(input.revision,0,2147483645)||input.confirm!==true||!customerRoles.includes(roleKey(identity?.user?.role))||
    typeof identity?.csrfToken!=='string'||!identity.csrfToken)throw Error('forbidden');
 const r=normalizeMemberSampling(await api(PATH+'member-sampling',{method:'POST',body:input,csrfToken:identity.csrfToken,signal},fetcher),input.channelId);
 if(r.enabled!==input.enabled||r.revision!==input.revision+1)throw Error('unconfirmed_sampling');
 return r;
}

export function normalizeDeliveryAnalytics(payload){
 if(payload?.ok!==true||payload.scope!=='confirmed_delivery_records'||payload.engagementAvailable!==false||!isoTime(payload.from)||!isoTime(payload.to)||!validTimezone(payload.timezone))return {confirmed:false,metrics:[],columns:[],items:[]};
 const totals=Object.fromEntries(analyticsOutcomeKeys.map(k=>[k,analyticsCount(payload.totals?.[k])]));totals.avgSentLatencyMs=nonnegative(payload.totals?.avgSentLatencyMs)?payload.totals.avgSentLatencyMs:null;
 const clean=(rows,field,valid)=>{const seen=new Set(),out=[];for(const row of Array.isArray(rows)?rows:[]){if(!row||!valid(row[field])||seen.has(row[field]))continue;seen.add(row[field]);out.push({[field]:row[field],...Object.fromEntries(analyticsOutcomeKeys.map(k=>[k,analyticsCount(row[k])]))});if(out.length>=100)break;}return out;};
 return {confirmed:true,metrics:[],columns:[],items:[],timezone:payload.timezone,from:payload.from,to:payload.to,totals,byHour:clean(payload.byHour,'hour',h=>boundedInt(h,0,23)).sort((a,b)=>a.hour-b.hour),byKind:clean(payload.byKind,'kind',k=>['text','image','album','mixed','video','poll','file','audio','other'].includes(k)),engagementAvailable:false};
}
const setupStates=['ready','missing','blocked','staged','unavailable'];
const readinessSections=['admin-media-storage','admin-ai-runtime','admin-bot','admin-bot-health','admin-provider-credential','admin-providers','admin-plans','admin-monitoring','admin-system','admin-schedule-runtime'];
const readinessKeys=['infrastructure','owner_mfa','customer_bot','webhook_secret','commercial_credential','model_catalog','plans','media_storage','payment_certification','ai_certification','publication_certification','source_refresh','schedule_planning'];
export function normalizeReadiness(payload){
 const seen=new Set(),items=[];
 for(const raw of Array.isArray(payload?.items)?payload.items:[]){
  if(!raw||!readinessKeys.includes(raw.key)||seen.has(raw.key)||!setupStates.includes(raw.state))continue;
  const section=typeof raw.section==='string'?(raw.section.startsWith('admin-')?raw.section:'admin-'+raw.section):null;
  items.push({key:raw.key,state:raw.state,label:typeof raw.label==='string'&&raw.label.trim()?raw.label.slice(0,200):raw.key,detail:typeof raw.detail==='string'?raw.detail.slice(0,1000):null,section:readinessSections.includes(section)?section:null});seen.add(raw.key);if(items.length>=100)break;
 }
 return {metrics:[],columns:[],items,liveEnabled:payload?.liveEnabled===false?false:null,productionReady:payload?.productionReady===false?false:null};
}
export function normalizeMediaAvailability(payload){
 return {metrics:[],columns:[],...normalizeMediaLibrary(payload),confirmedDisabled:payload?.enabled===false&&payload?.code==='media_storage_unavailable',code:['media_storage_unavailable'].includes(payload?.code)?payload.code:null};
}
export function normalizeMonitoring(payload){
 const confirmed=payload?.scope==='api_container';
 if(!confirmed)return {confirmed:false,scope:null,sampledAt:null,metrics:[],columns:[],items:[]};
 const services={};
 for(const name of ['database','redis','worker']){
  const row=payload.services?.[name],allow=name==='worker'?['ready','stale','missing','invalid','unavailable']:['ready','not_ready','unavailable'];
  services[name]={state:allow.includes(row?.state)?row.state:null,...(name==='worker'?{ageSeconds:['ready','stale'].includes(row?.state)&&nonnegative(row.ageSeconds)&&Number.isSafeInteger(row.ageSeconds)?row.ageSeconds:null}:{})};
 }
 return {confirmed:true,scope:'api_container',sampledAt:isoTime(payload.sampledAt)?payload.sampledAt:null,metrics:[],columns:[],items:[],process:monitorGroup(payload.process,monitorFields.process),memory:monitorGroup(payload.cgroup?.memory,monitorFields.memory),cpu:monitorGroup(payload.cgroup?.cpu,monitorFields.cpu),rootFilesystem:monitorGroup(payload.rootFilesystem,monitorFields.rootFilesystem),services};
}
export function monitoringValue(value,unit,locale='en'){
 if(!nonnegative(value))return {value:'—',exact:null};
 const print=(v,max=2)=>new Intl.NumberFormat(locale,{maximumFractionDigits:max}).format(v);
 if(unit==='bytes'){const scales=['B','KiB','MiB','GiB','TiB','PiB'];let i=0,v=value;while(v>=1024&&i<scales.length-1){v/=1024;i++;}return {value:print(v)+' '+scales[i],exact:print(value,0)+' B'};}
 if(unit==='seconds')return {value:print(value,0)+' s',exact:null};
 if(unit==='percent')return {value:print(value)+' %',exact:null};
 if(unit==='cores')return {value:print(value,3)+' cores',exact:null};
 return {value:print(value),exact:null};
}
export function normalizeAdminUsers(payload){
 const columns=['id','display_name','locale','disabled','role','tenant_id'].map(key=>({key}));
 const items=(Array.isArray(payload?.items)?payload.items:[]).filter(r=>adminUserId(r?.id)&&supportId(r.tenant_id)).slice(0,1000).map(r=>({id:r.id,tenant_id:r.tenant_id,display_name:typeof r.display_name==='string'?r.display_name.slice(0,200):null,locale:typeof r.locale==='string'&&/^[a-zA-Z0-9-]{1,24}$/.test(r.locale)?r.locale:null,disabled:typeof r.disabled==='boolean'?r.disabled:null,role:customerRoles.includes(roleKey(r.role))?roleKey(r.role):null}));
 return {metrics:[],columns,items};
}
export function normalizeAdminChannels(payload){
 const columns=['tenant_id','id','title','verified','paused','publication_mode','time_zone','quiet_start','quiet_end'].map(key=>({key}));
 const items=(Array.isArray(payload?.items)?payload.items:[]).filter(r=>validChannelId(r?.id)&&supportId(r.tenant_id)).slice(0,1000).map(r=>({id:r.id,tenant_id:r.tenant_id,title:typeof r.title==='string'?r.title.slice(0,200):null,verified:typeof r.verified==='boolean'?r.verified:null,paused:typeof r.paused==='boolean'?r.paused:null,publication_mode:['draft','approval','auto','automatic'].includes(r.publication_mode)?r.publication_mode:null,time_zone:validTimezone(r.time_zone)?r.time_zone:null,quiet_start:timePattern.test(r.quiet_start??'')?r.quiet_start:null,quiet_end:timePattern.test(r.quiet_end??'')?r.quiet_end:null}));
 return {metrics:[],columns,items};
}
const userEditable=r=>r&&customerRoles.includes(r.role)&&typeof r.disabled==='boolean';
const channelEditable=r=>r&&typeof r.verified==='boolean'&&typeof r.paused==='boolean'&&['draft','approval'].includes(r.publication_mode)&&validTimezone(r.time_zone)&&timePattern.test(r.quiet_start??'')&&timePattern.test(r.quiet_end??'');
const manualReasons=['customer_support','service_compensation','admin_grant','other'];
const lifecycleKinds=['extension','trial','grant','revoke'];
const lifecycleReasons=['customer_support','service_compensation','trial_access','admin_grant','policy_violation','other'];
const lifecycleId=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const lifeSafeText=v=>typeof v==='string'?v.slice(0,200):null;
const lifeAmount=v=>boundedInt(v,1,2147483647)?v:null;
const lifeTime=v=>isoTime(v)?v:null;
function readonlyLimits(r){return {channelsLimit:boundedInt(r?.channels,1)?r.channels:null,postsLimit:boundedInt(r?.posts,1)?r.posts:null,postTypes:Array.isArray(r?.postTypes)?r.postTypes.filter(t=>planPostTypes.includes(t)).join(', '):null};}
function safeTerms(terms){
 if(!terms||typeof terms!=='object'||Array.isArray(terms))return null;
 return {planId:supportId(terms.planId)?terms.planId:null,planVersionId:supportId(terms.planVersionId)?terms.planVersionId:null,name:lifeSafeText(terms.name),limits:readonlyLimits(terms.limits),originalDurationDays:boundedInt(terms.originalDurationDays,1,3660)?terms.originalDurationDays:null,paidAmount:lifeAmount(terms.paidAmount),paidCurrency:['XTR','IRR'].includes(terms.paidCurrency)?terms.paidCurrency:null,originalStartsAt:lifeTime(terms.originalStartsAt),originalEndsAt:lifeTime(terms.originalEndsAt),proposedDurationDays:boundedInt(terms.proposedDurationDays,1,3660)?terms.proposedDurationDays:null,proposedStartAt:lifeTime(terms.proposedStartAt),proposedEndAt:lifeTime(terms.proposedEndAt)};
}
export function normalizeSubscriptionAdmin(payload,section){
 const candidates=Array.isArray(payload?.items)?payload.items:[],result={metrics:[],columns:[],items:[]};
 if(section==='admin-subscriptions'){
  result.columns=['subscriptionId','tenantId','orderId','planId','planVersionId','name','channelsLimit','postsLimit','postTypes','durationDays','startsAt','endsAt','paidAmount','currency','paidAt','status','source','reason','customerId','grantedBy','grantedAt','revokedAt','refundedAt'].map(key=>({key}));
  result.items=candidates.filter(r=>lifecycleId(r?.subscriptionId)&&supportId(r.tenantId)).slice(0,100).map(r=>({subscriptionId:r.subscriptionId,tenantId:r.tenantId,orderId:lifecycleId(r.orderId)?r.orderId:null,planId:supportId(r.planId)?r.planId:null,planVersionId:supportId(r.planVersionId)?r.planVersionId:null,name:lifeSafeText(r.name),...readonlyLimits(r.limits),durationDays:boundedInt(r.durationDays,1,3660)?r.durationDays:null,startsAt:lifeTime(r.startsAt),endsAt:lifeTime(r.endsAt),paidAmount:lifeAmount(r.paidAmount),currency:['XTR','IRR'].includes(r.currency)?r.currency:null,paidAt:lifeTime(r.paidAt),revokedAt:lifeTime(r.revokedAt),refundedAt:lifeTime(r.refundedAt),status:['active','scheduled','expired','revoked','refunded','inconsistent'].includes(r.status)?r.status:null,source:['manual','paid'].includes(r.source)?r.source:null,reason:manualReasons.includes(r.reason)?r.reason:null,customerId:adminUserId(r.customerId)?r.customerId:null,grantedBy:lifecycleId(r.grantedBy)?r.grantedBy:null,grantedAt:lifeTime(r.grantedAt)}));
 }else if(section==='admin-plan-versions'){
  result.columns=['versionId','planId','name','starsEnabled','amount','currency','channelsLimit','postsLimit','postTypes','durationDays','createdAt','active','current'].map(key=>({key}));
  result.items=candidates.filter(r=>supportId(r?.versionId)&&supportId(r.planId)).slice(0,100).map(r=>({versionId:r.versionId,planId:r.planId,name:lifeSafeText(r.name),starsEnabled:typeof r.starsEnabled==='boolean'?r.starsEnabled:typeof r.stars_enabled==='boolean'?r.stars_enabled:null,amount:lifeAmount(r.amount),currency:r.currency==='XTR'?'XTR':null,...readonlyLimits(r.limits),durationDays:boundedInt(r.durationDays,1,3660)?r.durationDays:null,createdAt:lifeTime(r.createdAt),active:typeof r.active==='boolean'?r.active:null,current:typeof r.current==='boolean'?r.current:null}));
 }else if(section==='admin-subscription-proposals'){
  result.columns=['proposalId','requestId','tenantId','kind','targetSubscriptionId','reason','state','planId','planVersionId','proposedDurationDays','proposedStartAt','proposedEndAt','createdAt','reviewedAt','executionEnabled'].map(key=>({key}));
  result.items=candidates.filter(r=>lifecycleId(r?.proposalId)&&lifecycleId(r.requestId)&&supportId(r.tenantId)&&lifecycleKinds.includes(r.kind)&&lifecycleReasons.includes(r.reason)&&['proposed','approved_staged','rejected'].includes(r.state)).slice(0,100).map(r=>{const terms=safeTerms(r.terms);return {proposalId:r.proposalId,requestId:r.requestId,tenantId:r.tenantId,kind:r.kind,targetSubscriptionId:lifecycleId(r.targetSubscriptionId)?r.targetSubscriptionId:null,reason:r.reason,state:r.state,terms,...(terms?{planId:terms.planId,planVersionId:terms.planVersionId,proposedDurationDays:terms.proposedDurationDays,proposedStartAt:terms.proposedStartAt,proposedEndAt:terms.proposedEndAt}:{}),createdAt:lifeTime(r.createdAt),reviewedAt:lifeTime(r.reviewedAt),executionEnabled:r.executionEnabled===false?false:null};});
 }
 return result;
}
export function normalizeSourceQuality(payload){
 if(payload?.ok!==true||!Array.isArray(payload.sources))throw Error('unconfirmed');
 return payload.sources.filter(r=>supportId(r?.sourceId)&&allowedKinds.includes(r.kind)&&sourceRights.includes(r.rights)&&boundedInt(r.revision,1,2147483647)&&boundedInt(r.freshCount,0)).slice(0,100).map(r=>({sourceId:r.sourceId,kind:r.kind,rights:r.rights,revision:r.revision,freshCount:r.freshCount,latestPublishedAt:isoTime(r.latestPublishedAt)?r.latestPublishedAt:null,lastAttemptAt:isoTime(r.lastAttemptAt)?r.lastAttemptAt:null}));
}
export async function fetchSourceQuality(channelId,identity,fetcher=globalThis.fetch,signal){
 if(!canMutate('source-quality',identity)||!validChannelId(channelId))throw Error('forbidden');
 return normalizeSourceQuality(await api(PATH+'source-quality?channelId='+channelId,{signal},fetcher));
}
export function mutationPayload(section,input){
 if(section==='schedule-cancel'){
  if(!exactFields(input,mutationKeys[section])||!hashId(input.jobId)||!safeModelId(input.postId)||!validChannelId(input.channelId)||input.confirm!==true)throw Error('invalid_schedule_cancel');
  return {jobId:input.jobId,postId:input.postId,channelId:input.channelId,confirm:true};
 }
 if(section==='draft-manage'){
  const edit=input?.action==='edit',keys=['action','channelId','postId','expectedBody',edit?'body':'confirm'];
  if(!['edit','discard'].includes(input?.action)||!exactFields(input,keys)||!validChannelId(input.channelId)||!safeModelId(input.postId)||typeof input.expectedBody!=='string'||!input.expectedBody.trim()||input.expectedBody.length>4000||!edit&&input.confirm!==true)throw Error('invalid_draft');
  return {action:input.action,channelId:input.channelId,postId:input.postId,expectedBody:input.expectedBody,...(edit?{body:limitedText(input.body,4000)}:{confirm:true})};
 }
 if(section==='admin-provider-catalog'){
  if(!exactFields(input,mutationKeys[section])||input.providerId!=='freemodel'||!boundedInt(input.expectedRevision,1,2147483646)||input.confirm!==true)throw Error('invalid_catalog_inspection');
  return {providerId:'freemodel',expectedRevision:input.expectedRevision,confirm:true};
 }

 if(section==='notification-preferences'){
  if(!exactFields(input,mutationKeys[section])||!input.preferences||typeof input.preferences!=='object'||Array.isArray(input.preferences)||!Object.keys(input.preferences).length||Object.keys(input.preferences).some(k=>!noticePrefs.includes(k)||typeof input.preferences[k]!=='boolean'))throw Error('invalid_preferences');
  return {preferences:Object.fromEntries(Object.keys(input.preferences).map(k=>[k,input.preferences[k]]))};
 }

 if(['schedule-config','admin-schedule-config'].includes(section)){
  const admin=section==='admin-schedule-config';if(!exactFields(input,mutationKeys[section])||admin&&!supportId(input.tenantId)||!validChannelId(input.channelId)||!boundedInt(input.cadence,1,100)||!boundedInt(input.jitterMinutes,0,120)||typeof input.enabled!=='boolean'||!boundedInt(input.expectedRevision,0,2147483646)||!validTimezone(input.quotaTimezone))throw Error('invalid_schedule_config');
  return {...(admin?{tenantId:input.tenantId}:{}),channelId:input.channelId,cadence:input.cadence,jitterMinutes:input.jitterMinutes,enabled:input.enabled,expectedRevision:input.expectedRevision,quotaTimezone:input.quotaTimezone};
 }

 if(section==='source-quality')throw Error('use_scoped_read');
 if(section==='source-supplied'){
  if(!exactFields(input,mutationKeys[section])||!validChannelId(input.channelId)||!supportId(input.sourceId)||!boundedInt(input.revision,1,2147483647)||input.consent!==true||typeof input.text!=='string'||!input.text.trim()||new TextEncoder().encode(input.text).length>65536||!isoTime(input.publishedAt)||Date.parse(input.publishedAt)>Date.now()+300000||typeof input.attribution!=='string'||!input.attribution.trim()||input.attribution.length>200||/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(input.attribution))throw Error('invalid_source_sample');
  return {channelId:input.channelId,sourceId:input.sourceId,revision:input.revision,consent:true,text:input.text,publishedAt:input.publishedAt,attribution:input.attribution.trim()};
 }

 if(section==='admin-subscriptions'){
  if(!exactFields(input,mutationKeys[section])||input.action!=='grant'||!lifecycleId(input.requestId)||!supportId(input.tenantId)||!adminUserId(input.customerId)||!supportId(input.planId)||!supportId(input.planVersionId)||!boundedInt(input.durationDays,1,3660)||!manualReasons.includes(input.reason)||input.confirm!==true)throw Error('invalid_manual_grant');
  return Object.fromEntries(mutationKeys[section].map(k=>[k,input[k]]));
 }
 if(section==='admin-subscription-proposals'){
  if(input?.action==='review'){if(!exactFields(input,['action','proposalId','decision'])||!lifecycleId(input.proposalId)||!['approve','reject'].includes(input.decision))throw Error('invalid_proposal_review');return {action:'review',proposalId:input.proposalId,decision:input.decision};}
  const keys=['action','requestId','kind','tenantId','reason'];if(input?.kind==='extension'||input?.kind==='revoke')keys.push('targetSubscriptionId');else keys.push('planId','planVersionId');if(input?.kind!=='revoke')keys.push('durationDays');
  if(!exactFields(input,keys)||input.action!=='create'||!lifecycleId(input.requestId)||!lifecycleKinds.includes(input.kind)||!supportId(input.tenantId)||!lifecycleReasons.includes(input.reason)||(keys.includes('targetSubscriptionId')?!lifecycleId(input.targetSubscriptionId):!supportId(input.planId)||!supportId(input.planVersionId))||(keys.includes('durationDays')&&!boundedInt(input.durationDays,1,3660)))throw Error('invalid_proposal');
  return Object.fromEntries(keys.map(k=>[k,input[k]]));
 }

 if(section==='admin-users'){
  if(!exactFields(input,mutationKeys[section])||input.action!=='set_disabled'||!adminUserId(input.userId)||!supportId(input.tenantId)||typeof input.disabled!=='boolean'||input.confirm!==true)throw Error('invalid_admin_user');
  return {action:'set_disabled',userId:input.userId,tenantId:input.tenantId,disabled:input.disabled,confirm:true};
 }
 if(section==='admin-channels'){
  if(!exactFields(input,mutationKeys[section])||input.action!=='set_channel'||!supportId(input.tenantId)||!validChannelId(input.channelId)||typeof input.paused!=='boolean'||!validTimezone(input.timezone)||!timePattern.test(input.quietStart??'')||!timePattern.test(input.quietEnd??'')||!['draft','approval'].includes(input.publicationMode)||input.confirm!==true)throw Error('invalid_admin_channel');
  return {action:'set_channel',tenantId:input.tenantId,channelId:input.channelId,paused:input.paused,timezone:input.timezone,quietStart:input.quietStart,quietEnd:input.quietEnd,publicationMode:input.publicationMode,confirm:true};
 }

 if(section==='admin-bot-health'&&input?.action==='enable'&&exactFields(input,['action','configRevision','lifecycleRevision','confirm'])&&input.confirm===true&&boundedInt(input.configRevision,1)&&boundedInt(input.lifecycleRevision,1))return {...input};
 if(section==='admin-bot-health'){if(!exactFields(input,mutationKeys[section])||!['verify','suspend'].includes(input.action)||input.confirm!==true)throw Error('invalid_bot_health');return {action:input.action,confirm:true};}
 if(section==='draft-generate'){if(!exactFields(input,mutationKeys[section])||!validChannelId(input.channelId)||!requestUuid(input.requestId))throw Error('invalid_generation_request');return {channelId:input.channelId,requestId:input.requestId};}
 if(section==='draft-generation')throw Error('use_explicit_generation_workflow');

 if(section==='admin-support'){if(!exactFields(input,mutationKeys[section])||input.action!=='reply'||!supportId(input.tenantId)||!supportId(input.ticketId)||typeof input.close!=='boolean')throw Error('invalid_support_reply');return {action:'reply',tenantId:input.tenantId,ticketId:input.ticketId,text:supportText(input.text,2000),close:input.close};}
 if(section==='support-reply'){if(!exactFields(input,mutationKeys[section])||!supportId(input.ticketId))throw Error('invalid_support_reply');return {ticketId:input.ticketId,text:supportText(input.text,2000)};}
 if(['notifications','notification-read'].includes(section)){if(!exactFields(input,mutationKeys[section])||!supportId(input.notificationId))throw Error('invalid_notification');return {notificationId:input.notificationId};}

 if(section==='profile-samples'){
  const required=mutationKeys[section],allowed=[...required,'attribution'];
  if(!input||typeof input!=='object'||Array.isArray(input)||!required.every(k=>Object.hasOwn(input,k))||Object.keys(input).some(k=>!allowed.includes(k))||!validChannelId(input.channelId)||input.consent!==true||!sampleRights.includes(input.rights)||!isoTime(input.expiresAt)||Date.parse(input.expiresAt)<=Date.now()||Date.parse(input.expiresAt)>Date.now()+90*86400000)throw Error('invalid_sample');
  return {channelId:input.channelId,text:sampleBody(input.text),consent:true,rights:input.rights,evidence:samplePlain(input.evidence,400),expiresAt:input.expiresAt,...(Object.hasOwn(input,'attribution')?{attribution:samplePlain(input.attribution,200)}:{})};
 }
 if(section==='profile-sample-revoke'){if(!exactFields(input,mutationKeys[section])||!validChannelId(input.channelId)||!sampleId(input.sampleId))throw Error('invalid_revoke');return {channelId:input.channelId,sampleId:input.sampleId};}

 if(section==='admin-provider-credential'){
  const revoke=input?.action==='revoke',keys=revoke?['action','providerId','expectedRevision']:mutationKeys[section];
  if(!exactFields(input,keys)||input.providerId!=='freemodel'||!boundedInt(input.expectedRevision,0)||(!revoke&&(input.action!=='configure'||input.confirmDedicated!==true||typeof input.secret!=='string'||!/^[!-~]{8,512}$/.test(input.secret))))throw Error('invalid_credential');
  return revoke?{action:'revoke',providerId:'freemodel',expectedRevision:input.expectedRevision}:{action:'configure',providerId:'freemodel',secret:input.secret,expectedRevision:input.expectedRevision,confirmDedicated:true};
 }
 if(section==='admin-promotions'){
  if(input?.action==='disable'&&exactFields(input,['action','promotionId'])&&validIdentifier(input.promotionId))return {action:'disable',promotionId:input.promotionId};
  const keys=mutationKeys[section],optional=['referrerTenantId','eligibleTenantId','eligiblePayerId','firstPurchaseOnly'];
  if(!input||typeof input!=='object'||Array.isArray(input)||!keys.every(k=>Object.hasOwn(input,k))||Object.keys(input).some(k=>![...keys,...optional].includes(k))||input.action!=='create'||typeof input.code!=='string'||!/^[A-Za-z0-9_-]{6,32}$/.test(input.code)||!['coupon','referral'].includes(input.kind)||!['basis_points','fixed_xtr'].includes(input.discountType)||!boundedInt(input.discountValue,1,input.discountType==='basis_points'?9999:2147483647)||!topicSlug(input.planId)||!isoTime(input.startsAt)||!isoTime(input.expiresAt)||Date.parse(input.expiresAt)<=Math.max(Date.parse(input.startsAt),Date.now())||Date.parse(input.expiresAt)-Date.parse(input.startsAt)>366*86400000||!boundedInt(input.maxRedemptions,1,100000))throw Error('invalid_promotion');
  if(optional.slice(0,3).some(k=>Object.hasOwn(input,k)&&!validIdentifier(input[k]))||Object.hasOwn(input,'firstPurchaseOnly')&&typeof input.firstPurchaseOnly!=='boolean'||input.kind==='referral'&&(!input.referrerTenantId||input.firstPurchaseOnly!==true)||input.kind==='coupon'&&Object.hasOwn(input,'referrerTenantId'))throw Error('invalid_promotion_eligibility');
  return Object.fromEntries([...keys,...optional].filter(k=>Object.hasOwn(input,k)).map(k=>[k,input[k]]));
 }
 const keys=section==='admin-plans'&&Object.hasOwn(input??{},'starsEnabled')?[...mutationKeys[section],'starsEnabled']:section==='admin-prompts'&&input?.action==='activate_version'?['action','promptId','versionId']:section==='schedule'&&!['publicationConsent','publicationRevision','approvedBody'].some(k=>Object.hasOwn(input??{},k))?mutationKeys[section].slice(0,4):mutationKeys[section];
 if(!Object.hasOwn(mutationKeys,section)||!Array.isArray(keys)||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!keys.includes(key))||!keys.every(key=>Object.hasOwn(input,key)))throw Error('invalid_fields');
 if(section==='profiles'){if(!validChannelId(input.channelId)||!boundedInt(input.expectedRevision,0,2147483646))throw Error('invalid_revision');return {channelId:input.channelId,expectedRevision:input.expectedRevision,profile:normalizeProfile(input.profile)};}
 if(section==='admin-providers'){
  if(!safeModelId(input.id)||input.providerId!=='freemodel'||!Array.isArray(input.roles)||input.roles.length<1||input.roles.length>2||new Set(input.roles).size!==input.roles.length||!input.roles.every(r=>['writer','editor'].includes(r))||!boundedInt(input.priority,0,100000)||!boundedInt(input.inputMicrousdPerMillionTokens,0,1e12)||!boundedInt(input.outputMicrousdPerMillionTokens,0,1e12)||!boundedInt(input.timeoutMs,100,120000)||typeof input.enabled!=='boolean')throw Error('invalid_model');
  return {id:input.id,providerId:'freemodel',roles:[...input.roles],priority:input.priority,inputMicrousdPerMillionTokens:input.inputMicrousdPerMillionTokens,outputMicrousdPerMillionTokens:input.outputMicrousdPerMillionTokens,timeoutMs:input.timeoutMs,enabled:input.enabled};
 }
 if(section==='source-consent'||section==='source-revoke'){
  if(!safeModelId(input.sourceId)||!validChannelId(input.channelId))throw Error('invalid_source');
  const base={channelId:input.channelId,sourceId:input.sourceId};
  if(section==='source-revoke')return base;
  if(input.consent!==true||!sourceRights.includes(input.rights)||!isoTime(input.expiresAt)||Date.parse(input.expiresAt)<=Date.now()||Date.parse(input.expiresAt)>Date.now()+90*86400000||!boundedInt(input.maxAgeHours,1,720))throw Error('invalid_consent');
  return {...base,consent:true,rights:input.rights,evidence:limitedText(input.evidence,400),expiresAt:input.expiresAt,maxAgeHours:input.maxAgeHours};
 }
 if(section==='admin-prompts'){
  if(input.action==='create_version'){
   if(!promptLanguage(input.language)||!topicSlug(input.topic)||!['global','language','topic'].includes(input.scope))throw Error('invalid_prompt');
   return {action:'create_version',language:input.language,topic:input.topic,scope:input.scope,content:limitedText(input.content,4000)};
  }
  if(input.action==='activate_version'&&validIdentifier(input.promptId)&&validIdentifier(input.versionId))return {action:'activate_version',promptId:input.promptId,versionId:input.versionId};
  throw Error('invalid_prompt_action');
 }
 if(section==='admin-sources'){
  if(!validIdentifier(input.sourceId)||!validIdentifier(input.tenantId)||!['approve','reject'].includes(input.decision))throw Error('invalid_source_review');
  return {sourceId:input.sourceId,tenantId:input.tenantId,decision:input.decision,permissionNote:limitedText(input.permissionNote,1000)};
 }
 if(section==='schedule'){
  if(!validIdentifier(input.postId)||!validChannelId(input.channelId)||!isoTime(input.scheduledAt)||!isoTime(input.expiresAt)||Date.parse(input.scheduledAt)<=Date.now()||Date.parse(input.expiresAt)<=Date.parse(input.scheduledAt))throw Error('invalid_schedule');
  const hasConsent=['publicationConsent','publicationRevision','approvedBody'].some(k=>Object.hasOwn(input,k));
  if(hasConsent&&(input.publicationConsent!==true||!boundedInt(input.publicationRevision,1,2147483646)||typeof input.approvedBody!=='string'||!input.approvedBody.trim()||input.approvedBody.length>4096))throw Error('invalid_publication_consent');
  return {postId:input.postId,channelId:input.channelId,scheduledAt:input.scheduledAt,expiresAt:input.expiresAt,...(hasConsent?{publicationConsent:true,publicationRevision:input.publicationRevision,approvedBody:input.approvedBody}:{})};
 }
 if(section==='admin-bot'){
  if(typeof input.token!=='string'||!/^\d{5,15}:[A-Za-z0-9_-]{16,100}$/.test(input.token))throw Error('invalid_token');
  return {token:input.token};
 }
 if(section==='admin-plans'){
  const l=input.limits,positive=(n,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=1&&n<=max;
  if(typeof input.planId!=='string'||! /^[a-z0-9_-]{1,64}$/.test(input.planId)||!(input.starsEnabled===false?input.amount===null:positive(input.amount,2147483647))||(Object.hasOwn(input,'starsEnabled')&&typeof input.starsEnabled!=='boolean')||!positive(input.durationDays,3660)||typeof input.active!=='boolean'||!l||typeof l!=='object'||Array.isArray(l)||Object.keys(l).some(k=>!['channels','posts','postTypes','ai','media'].includes(k))||!positive(l.channels)||!positive(l.posts)||!Array.isArray(l.postTypes)||!l.postTypes.length||new Set(l.postTypes).size!==l.postTypes.length||!l.postTypes.every(t=>planPostTypes.includes(t)))throw Error('invalid_plan');
  const ai=l.ai===undefined?undefined:aiPolicy(l.ai),media=l.media===undefined?undefined:mediaCaps(l.media);if(ai&&!l.postTypes.includes('text'))throw Error('ai_requires_text');
  return {planId:input.planId,name:limitedText(input.name,128),amount:input.amount,...(Object.hasOwn(input,'starsEnabled')?{starsEnabled:input.starsEnabled}:{}),durationDays:input.durationDays,limits:{channels:l.channels,posts:l.posts,postTypes:[...l.postTypes],...(ai?{ai}:{}),...(media?{media}:{})},active:input.active};
 }
 if(section==='support')return {subject:supportSubject(input.subject),text:supportText(input.text,2000)};
 if(section==='settings'){if(!isValidLanguage(input.locale))throw Error('invalid_locale');return {locale:input.locale};}
 if(!validChannelId(input.channelId))throw Error('invalid_channel');
 if(section==='drafts')return {channelId:input.channelId,body:limitedText(input.body,4000)};
 if(section==='channels'){
  if(typeof input.paused!=='boolean'||typeof input.timezone!=='string'||input.timezone.length>128||!timePattern.test(input.quietStart)||!timePattern.test(input.quietEnd)||!['draft','approval'].includes(input.publicationMode))throw Error('invalid_channel_settings');
  try{new Intl.DateTimeFormat('en',{timeZone:input.timezone}).format();}catch{throw Error('invalid_timezone');}
  return {channelId:input.channelId,paused:input.paused,timezone:input.timezone,quietStart:input.quietStart,quietEnd:input.quietEnd,publicationMode:input.publicationMode};
 }
 const uri=limitedText(input.uri,500);
 if(!allowedKinds.includes(input.kind)||input.permission!=='pending')throw Error('invalid_source');
 if(['file','custom'].includes(input.kind)){if(uri.length>200||links.test(uri)||/[@<>\[\]{}\u0000-\u001f]/u.test(uri))throw Error('invalid_label');}
 else if(input.kind==='telegram'&&/^@[A-Za-z0-9_]{5,32}$/.test(uri)){}
 else{
  let url;try{url=new URL(uri);}catch{throw Error('invalid_uri');}
  const host=url.hostname.toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||!host.includes('.')||/^[\d.]+$/.test(host)||/\.(?:local|test|invalid|localhost|example|internal|onion|lan)$/.test(host)||host.includes(':')||[...url.searchParams.keys()].some(k=>/(?:token|secret|password|credential|api[_-]?key|signature|auth)/i.test(k)))throw Error('invalid_uri');
  if(input.kind==='telegram'&&(host!=='t.me'||url.search||!/^\/[A-Za-z0-9_]{5,32}(?:\/[1-9]\d{0,14})?\/?$/.test(url.pathname)||/^\/(?:joinchat|addlist|proxy|share|login|c|s)(?:\/|$)/i.test(url.pathname)))throw Error('invalid_telegram_source');
 }
 return {channelId:input.channelId,kind:input.kind,uri,permission:'pending'};
}
export async function submitMutation(section,input,identity,fetcher=globalThis.fetch){
 if(!canMutate(section,identity)||['draft-generate','draft-generation','source-quality','admin-provider-catalog'].includes(section))throw Error('forbidden');
 const body=mutationPayload(section,input);
 if(section==='notification-preferences'&&roleKey(identity.user.role)==='channel manager'&&Object.keys(body.preferences).some(k=>k!=='quotaUsage'))throw Error('forbidden');
 if(section==='admin-subscription-proposals'&&body.action==='review'&&roleKey(identity.user.role)!=='super admin')throw Error('forbidden');
 const endpoint=mutationEndpoint(section);
 try{
  const result=await api(PATH+endpoint,{method:'POST',body,csrfToken:identity.csrfToken},fetcher);
  if(result?.ok!==true||section==='schedule'&&(result.state!=='queued'||!hashId(result.jobId))||section==='schedule-cancel'&&(result.state!=='cancelled'||result.jobId!==body.jobId||typeof result.duplicate!=='boolean'))throw Error('unconfirmed');
  if(section==='source-supplied')return {ok:true,...Object.fromEntries(['inserted','duplicates','skipped'].map(k=>[k,boundedInt(result[k],0)?result[k]:null]))};
  // Never return token/configuration blob or other unexpected admin response fields.
  return ['admin-bot','admin-provider-credential','admin-promotions','profile-samples','profile-sample-revoke','support','support-reply','admin-support','notifications','notification-read'].includes(section)?{ok:true}:result;
 }finally{if(section==='admin-bot')body.token='';if(section==='admin-provider-credential'&&Object.hasOwn(body,'secret'))body.secret='';}
}
const copy={
 en:{tag:'CHANNEL MANAGEMENT',subtitle:'Your Intelligent Channel Administrator',workspace:'Workspace',content:'Editorial desk',reports:'Reports & billing',account:'Account',billing:'Billing',intelligence:'Intelligence',system:'Operations',refresh:'Refresh',search:'Search this page…',menu:'Menu',overview:'Overview',session:'Checking secure session',loading:'Loading live data…',empty:'No records to display',emptyDetail:'There is no data for this section yet.',unavailable:'This feature is not available yet',unauthorized:'Sign-in required',signInDetail:'Open the official customer bot Mini App or use an authenticated dashboard session.',forbidden:'You do not have permission to access this area.',network:'Unable to load current data',tryAgain:'Try again',connected:'Authenticated session',notConnected:'Not signed in',light:'Light theme',dark:'Dark theme',table:'Records',noMatch:'No matching records',status:'Status',unknown:'Unknown',access:'Secure access',limited:'Access restricted',dataNotice:'Only server-confirmed data is shown.',noMetrics:'No metrics returned',recordCount:'Records',sort:'Sort',results:'results',activeWorkspace:'Current workspace'},
 fa:{tag:'مدیریت هوشمند کانال',subtitle:'دستیار هوشمند مدیریت کانال شما',workspace:'فضای کاری',content:'تحریریه',reports:'گزارش و مالی',account:'حساب کاربری',billing:'امور مالی',intelligence:'هوش مصنوعی',system:'عملیات سیستم',refresh:'به‌روزرسانی',search:'جستجو در این صفحه…',menu:'منو',overview:'نمای کلی',session:'بررسی نشست امن',loading:'دریافت اطلاعات واقعی…',empty:'هیچ رکوردی وجود ندارد',emptyDetail:'هنوز اطلاعاتی برای این بخش ثبت نشده است.',unavailable:'این قابلیت هنوز در دسترس نیست',unauthorized:'ابتدا وارد حساب شوید',signInDetail:'مینی‌اپ رسمی ربات مشتریان را باز کنید یا با نشست احرازشده وارد شوید.',forbidden:'شما مجوز دسترسی به این بخش را ندارید.',network:'دریافت اطلاعات ناموفق بود',tryAgain:'تلاش مجدد',connected:'نشست تأییدشده',notConnected:'وارد نشده‌اید',light:'تم روشن',dark:'تم تاریک',table:'رکوردها',noMatch:'نتیجه‌ای یافت نشد',status:'وضعیت',unknown:'نامشخص',access:'دسترسی امن',limited:'دسترسی محدود',dataNotice:'فقط داده‌های تأییدشده سرور نمایش داده می‌شوند.',noMetrics:'معیاری دریافت نشد',recordCount:'تعداد رکوردها',sort:'مرتب‌سازی',results:'نتیجه',activeWorkspace:'فضای کاری فعلی'},
 ckb:{tag:'بەڕێوەبردنی زیرەکانەی کەناڵ',subtitle:'یاریدەدەری زیرەکی بەڕێوەبردنی کەناڵەکەت',workspace:'شوێنی کار',content:'ناوەڕۆک',reports:'ڕاپۆرت و دارایی',account:'هەژمار',billing:'دارایی',intelligence:'زیرەکی دەستکرد',system:'سیستەم',refresh:'نوێکردنەوە',search:'لەم پەڕەیەدا بگەڕێ…',menu:'مێنیو',overview:'پوختە',session:'پشکنینی دانیشتنی پارێزراو',loading:'زانیارییەکان دەهێنرێن…',empty:'هیچ تۆمارێک نییە',emptyDetail:'هێشتا زانیاری بۆ ئەم بەشە تۆمار نەکراوە.',unavailable:'ئەم تایبەتمەندییە هێشتا بەردەست نییە',unauthorized:'پێویستە بچیتە ژوورەوە',signInDetail:'مینی ئەپی فەرمی بۆتەکە بکەرەوە یان بە دانیشتنێکی پشتڕاستکراو بچۆ ژوورەوە.',forbidden:'مۆڵەتی دەستگەیشتنت بەو بەشە نییە.',network:'زانیارییەکان نەهێنران',tryAgain:'دووبارە هەوڵ بدە',connected:'دانیشتنی پشتڕاستکراو',notConnected:'نەچوویتەتە ژوورەوە',light:'ڕووخساری ڕووناک',dark:'ڕووخساری تاریک',table:'تۆمارەکان',noMatch:'هیچ ئەنجامێک نەدۆزرایەوە',status:'دۆخ',unknown:'نادیار',access:'دەستگەیشتنی پارێزراو',limited:'دەستگەیشتنی سنووردار',dataNotice:'تەنها زانیارییە پشتڕاستکراوەکانی سێرڤەر پیشان دەدرێن.',noMetrics:'هیچ پێوەرێک نەهێنرا',recordCount:'ژمارەی تۆمارەکان',sort:'ڕیزکردن',results:'ئەنجام',activeWorkspace:'شوێنی کاری ئێستا'}
};
const localeIndex={en:0,fa:1,ckb:2};
let publicMode='checking';
let lang='fa',theme='light',session=null,current=null,loadController=null,rendered=null,requestCounter=0,sortKey=null,sortDirection=1,tableFilter='',tablePage=0,lastLoadedAt=null,lastDrawerTrigger=null,analyticsFilter=null,financeFilter=null;
const mutationCopy={
 en:{support:'New support ticket',drafts:'Create draft',settings:'Edit account language',channels:'Channel settings',sources:'Register source',subject:'Subject',body:'Draft text',locale:'Content interface language',channelId:'Channel',paused:'Pause publishing',timezone:'Time zone',quietStart:'Quiet hours start',quietEnd:'Quiet hours end',publicationMode:'Publication mode',kind:'Source type',uri:'HTTPS address or @username',cancel:'Close',save:'Save',saving:'Saving…',success:'Saved by the server.',invalid:'Check the values and try again.',unknownFailure:'The server did not confirm the change. Refresh this page before trying again.',pending:'The source will remain disabled and pending authorization. No content is fetched.',noPublish:'This creates an unpublished draft. No AI or publishing calls are made.',channelNote:'Automatic publishing is not enabled. Existing settings are shown below.',noChannels:'No verified channel is available. Add a channel in the customer bot first.',completeSettings:'Current time-zone and quiet-hour settings could not be loaded. Please refresh.',select:'Select a channel',draft:'Draft only',approval:'Approval required',website:'Website',rss:'RSS feed',telegram:'Telegram',api:'API',file:'File',custom:'Custom',confirm:'Allow this change?',request:'Loading current channels…',unavailable:'This action is not available yet.'},
 fa:{support:'تیکت پشتیبانی جدید',drafts:'ایجاد پیش‌نویس',settings:'ویرایش زبان حساب',channels:'تنظیمات کانال',sources:'ثبت منبع',subject:'موضوع',body:'متن پیش‌نویس',locale:'زبان رابط حساب',channelId:'کانال',paused:'توقف انتشار',timezone:'منطقه زمانی',quietStart:'شروع ساعات سکوت',quietEnd:'پایان ساعات سکوت',publicationMode:'حالت انتشار',kind:'نوع منبع',uri:'نشانی HTTPS یا نام کاربری @',cancel:'بستن',save:'ذخیره',saving:'در حال ذخیره…',success:'تغییر توسط سرور ثبت شد.',invalid:'مقادیر را بررسی و دوباره تلاش کنید.',unknownFailure:'سرور ذخیره تغییر را تأیید نکرد. پیش از تلاش مجدد صفحه را به‌روز کنید.',pending:'منبع غیرفعال و در انتظار مجوز خواهد بود. هیچ محتوایی دریافت نمی‌شود.',noPublish:'پیش‌نویس منتشر نمی‌شود؛ پردازش هوش مصنوعی انجام نخواهد شد.',channelNote:'انتشار خودکار فعال نیست. تنظیمات فعلی در فرم نمایش داده می‌شوند.',noChannels:'کانال تأییدشده‌ای وجود ندارد. ابتدا از ربات مشتریان کانال اضافه کنید.',completeSettings:'تنظیمات فعلی منطقه زمانی و ساعات سکوت دریافت نشد. صفحه را به‌روز کنید.',select:'انتخاب کانال',draft:'فقط پیش‌نویس',approval:'نیازمند تأیید',website:'وب‌سایت',rss:'خوراک RSS',telegram:'تلگرام',api:'API',file:'فایل',custom:'سفارشی',confirm:'این تغییر ثبت شود؟',request:'در حال دریافت کانال‌ها…',unavailable:'این عملیات هنوز در دسترس نیست.'},
 ckb:{support:'تیکەتی پشتگیریی نوێ',drafts:'دروستکردنی ڕەشنووس',settings:'گۆڕینی زمانی هەژمار',channels:'ڕێکخستنەکانی کەناڵ',sources:'تۆمارکردنی سەرچاوە',subject:'بابەت',body:'دەقی ڕەشنووس',locale:'زمانی هەژمار',channelId:'کەناڵ',paused:'وەستاندنی بڵاوکردنەوە',timezone:'ناوچەی کاتی',quietStart:'دەستپێکی کاتی بێدەنگی',quietEnd:'کۆتایی کاتی بێدەنگی',publicationMode:'شێوازی بڵاوکردنەوە',kind:'جۆری سەرچاوە',uri:'بەستەری HTTPS یان ناوی بەکارهێنەر @',cancel:'داخستن',save:'پاشەکەوت',saving:'خەریکی پاشەکەوتکردنە…',success:'گۆڕانکارییەکە لە سێرڤەر تۆمار کرا.',invalid:'بەهاکان بپشکنە و دووبارە هەوڵ بدە.',unknownFailure:'سێرڤەر پاشەکەوتکردنی پشتڕاست نەکردەوە. پێش هەوڵدانەوە پەڕەکە نوێ بکەرەوە.',pending:'سەرچاوەکە ناچالاک دەبێت و چاوەڕێی مۆڵەت دەکات. ناوەڕۆک وەرناگیرێت.',noPublish:'ڕەشنووسەکە بڵاوناکرێتەوە و هیچ بانگێکی زیرەکی دەستکرد ناکرێت.',channelNote:'بڵاوکردنەوەی خۆکار چالاک نییە. ڕێکخستنەکانی ئێستا لە خوارەوەن.',noChannels:'هیچ کەناڵێکی پشتڕاستکراو نییە. لە بۆتەکە کەناڵێک زیاد بکە.',completeSettings:'ڕێکخستنەکانی کات بەردەست نین. پەڕەکە نوێ بکەرەوە.',select:'کەناڵێک هەڵبژێرە',draft:'تەنها ڕەشنووس',approval:'پێویستی بە پەسەندکردن هەیە',website:'وێبسایت',rss:'RSS',telegram:'تێلێگرام',api:'API',file:'فایل',custom:'تایبەت',confirm:'ئەم گۆڕانکارییە تۆمار بکرێت؟',request:'کەناڵەکان دەهێنرێن…',unavailable:'ئەم کردارە هێشتا بەردەست نییە.'}
};
const authCopy={
 en:{signIn:'Administrator sign-in',signInNote:'For enrolled administrators only. Use your username, password and current authenticator code.',username:'Username',password:'Password',otp:'6-digit code',login:'Sign in securely',invalid:'Invalid sign-in credentials or authentication code.',error:'Sign-in unavailable. Try again later.',logout:'Sign out',logoutError:'Sign-out was not confirmed. Refresh the page to check your session.',conflict:'Change rejected: duplicate, limit reached, or resource unavailable.'},
 fa:{signIn:'ورود مدیران',signInNote:'ویژه مدیران ثبت‌شده. نام کاربری، رمز عبور و کد برنامه احراز هویت را وارد کنید.',username:'نام کاربری',password:'رمز عبور',otp:'کد ۶ رقمی',login:'ورود امن',invalid:'اطلاعات ورود یا کد احراز هویت معتبر نیست.',error:'ورود فعلاً در دسترس نیست. بعداً تلاش کنید.',logout:'خروج',logoutError:'خروج تأیید نشد. برای بررسی نشست صفحه را به‌روز کنید.',conflict:'تغییر ثبت نشد: تکراری، محدودیت مصرف یا عدم دسترسی به منبع.'},
 ckb:{signIn:'چوونەژوورەوەی بەڕێوەبەر',signInNote:'تەنها بۆ بەڕێوەبەرانی تۆمارکراو. ناوی بەکارهێنەر، وشەی نهێنی و کۆدی پشتڕاستکردنەوە بنووسە.',username:'ناوی بەکارهێنەر',password:'وشەی نهێنی',otp:'کۆدی ٦ ژمارەیی',login:'چوونەژوورەوەی پارێزراو',invalid:'زانیارییەکانی چوونەژوورەوە یان کۆدەکە دروست نییە.',error:'چوونەژوورەوە بەردەست نییە. دواتر هەوڵ بدە.',logout:'چوونەدەرەوە',logoutError:'چوونەدەرەوە پشتڕاست نەکرایەوە. پەڕەکە نوێ بکەرەوە.',conflict:'گۆڕانکارییەکە ڕەتکرایەوە؛ دووبارەیە، سنوور پڕە یان سەرچاوە بەردەست نییە.'}
};
const adminCopy={
 en:{'admin-plans':'Create plan version','admin-bot':'Configure independent bot',planId:'Plan ID',name:'Plan name',amount:'Price (Telegram Stars · XTR)',durationDays:'Duration (days)',channelsLimit:'Channel limit',postsLimit:'Daily post limit',postTypes:'Permitted post types',active:'Active plan listing',planNote:'Live billing is disabled. Choose a price explicitly; new plans are inactive by default. Saving an existing plan ID creates a new version; previously purchased terms remain unchanged.',planIdNote:'Use letters a–z, digits, hyphens or underscores. Use an existing ID to version that plan.',text:'Text',image:'Image',album:'Album',mixed:'Mixed',video:'Video',poll:'Poll',file:'File',token:'Independent bot token',botNote:'Use only an already-authorized separate customer bot. Do not enter the editorial bot token. If Telegram denies creation, use the official support route; do not bypass the restriction.',botNotice:'Configuration is saved for pending activation only. This does not start the bot, publish posts or enable billing.',botSaved:'Configuration saved. Pending activation.',planSaved:'Plan version saved. Live billing remains disabled.'},
 fa:{'admin-plans':'ایجاد نسخهٔ پلن','admin-bot':'تنظیم ربات مستقل',planId:'شناسهٔ پلن',name:'نام پلن',amount:'قیمت (Telegram Stars · XTR)',durationDays:'مدت اعتبار (روز)',channelsLimit:'سقف تعداد کانال',postsLimit:'سقف پست روزانه',postTypes:'انواع پست مجاز',active:'فعال بودن در فهرست پلن‌ها',planNote:'پرداخت زنده غیرفعال است. قیمت را صریحاً تعیین کنید؛ پلن جدید به‌صورت پیش‌فرض غیرفعال است. ذخیره با شناسهٔ موجود نسخهٔ جدید می‌سازد و شرایط اشتراک‌های خریداری‌شده تغییر نمی‌کند.',planIdNote:'حروف لاتین کوچک، عدد، خط تیره یا زیرخط؛ برای نسخهٔ جدید یک پلن، شناسهٔ قبلی را وارد کنید.',text:'متن',image:'تصویر',album:'آلبوم',mixed:'ترکیبی',video:'ویدئو',poll:'نظرسنجی',file:'فایل',token:'توکن ربات مستقل',botNote:'فقط از توکن ربات مشتریان مستقلی که مجوز مدیریت آن را دارید استفاده کنید. توکن ربات فعلی تحریریه را وارد نکنید. اگر تلگرام ساخت ربات را رد کرده، از مسیر رسمی پشتیبانی اقدام کنید و محدودیت را دور نزنید.',botNotice:'تنظیمات صرفاً برای فعال‌سازی بعدی ذخیره می‌شود. ربات راه‌اندازی نمی‌شود، پستی منتشر نمی‌شود و پرداخت فعال نمی‌شود.',botSaved:'تنظیمات ثبت شد؛ در انتظار فعال‌سازی.',planSaved:'نسخهٔ پلن ذخیره شد؛ پرداخت زنده غیرفعال است.'},
 ckb:{'admin-plans':'دروستکردنی وەشانی پلان','admin-bot':'ڕێکخستنی بۆتی سەربەخۆ',planId:'ناسنامەی پلان',name:'ناوی پلان',amount:'نرخ (Telegram Stars · XTR)',durationDays:'ماوە (ڕۆژ)',channelsLimit:'سنووری کەناڵەکان',postsLimit:'سنووری پۆستی ڕۆژانە',postTypes:'جۆرە ڕێپێدراوەکانی پۆست',active:'چالاک لە لیستی پلانەکان',planNote:'پارەدانی ڕاستەوخۆ ناچالاکە. نرخەکە دیاری بکە؛ پلانی نوێ لە بنەڕەتدا ناچالاکە. هەڵگرتن بە ناسنامەی پێشوو وەشانێکی نوێ دروست دەکات؛ مەرجەکانی کڕینە پێشووەکان ناگۆڕێن.',planIdNote:'پیتی لاتینی بچووک، ژمارە، هێڵ یان ژێرهێڵ. بۆ وەشانی نوێ ناسنامەی پێشوو بنووسە.',text:'دەق',image:'وێنە',album:'ئەلبووم',mixed:'تێکەڵ',video:'ڤیدیۆ',poll:'ڕاپرسی',file:'فایل',token:'تۆکێنی بۆتی سەربەخۆ',botNote:'تەنها تۆکێنی بۆتی سەربەخۆی کڕیاران بەکاربهێنە کە مۆڵەتی بەڕێوەبردنت هەیە. تۆکێنی بۆتی ئێستای ناوەڕۆک بەکارمەهێنە. ئەگەر تێلێگرام ڕەتی کردەوە، پشتگیریی فەرمی بەکاربهێنە و سنوورەکە تێپەڕ مەکە.',botNotice:'ڕێکخستنەکان تەنها بۆ چالاککردنی داهاتوو تۆمار دەکرێن. بۆتەکە چالاک ناکرێت و پۆست یان پارەدان ئەنجام نادرێت.',botSaved:'ڕێکخستنەکان تۆمار کران؛ چاوەڕێی چالاککردنە.',planSaved:'وەشانی پلان تۆمار کرا؛ پارەدانی ڕاستەوخۆ ناچالاکە.'}
};
const reviewCopy={
 en:{'admin-prompts':'Prompt Studio','admin-sources':'Review source permission',schedule:'Queue text draft',action:'Action',create_version:'Create immutable version',activate_version:'Activate or roll back to existing version',language:'Language code',topic:'Topic code',scope:'Scope',content:'Prompt text',global:'Global',topicScope:'Topic',languageScope:'Language',versionChoice:'Select existing version',promptNote:'Version and review editorial instructions only. No AI prompt execution, spending, publication or security-policy overrides are performed by this form.',versionNote:'Activation selects an existing immutable version, including an earlier version for rollback. Review the exact version before confirming.',confirmVersion:'I have reviewed this version and intend to activate it.',sourceChoice:'Source (tenant and channel)',decision:'Permission decision',approve:'Approve permission',reject:'Reject permission',permissionNote:'Authorization or rejection note',sourceNote:'Check the actual source and its owner’s authorization. Approval records permission only; it does not fetch, scrape or automatically republish content.',confirmSource:'I verified that the required permission exists for this source.',noVersions:'No version is available to activate.',noSources:'No source record is available for review.',promptSaved:'Prompt version change saved. No AI request was made.',sourceSaved:'Permission review saved. No source was fetched.',draftChoice:'Text draft',scheduledAt:'Scheduled time (local)',expiresAt:'Expiry (local)',confirmQueue:'I authorize this exact text to be published in the selected channel at or after the scheduled time, before expiry.',queueNote:'Only text drafts are eligible. Approved text may be delivered to Telegram before expiry, subject to quiet hours and current permissions. Times use the browser’s local timezone.',queueSaved:'Draft approved and queued for publication. Delivery is not yet confirmed.',publicationDisabled:'Manual text publication is not currently enabled. Existing drafts remain private.',noDrafts:'No eligible text draft is available. Create a draft first.',timeZoneLabel:'Browser timezone',sourcePending:'Permission pending',sourceApproved:'Permission approved',sourceRejected:'Permission rejected',fetchEnabled:'Collection enabled',fetchDisabled:'Collection disabled',versionActive:'Active version',versionInactive:'Inactive version'},
 fa:{'admin-prompts':'استودیوی پرامپت','admin-sources':'بررسی مجوز منبع',schedule:'صف‌بندی پیش‌نویس متنی',action:'عملیات',create_version:'ایجاد نسخهٔ تغییرناپذیر',activate_version:'فعال‌سازی یا بازگشت به نسخهٔ قبلی',language:'کد زبان',topic:'کد موضوع',scope:'دامنهٔ اعتبار',content:'متن پرامپت',global:'سراسری',topicScope:'موضوعی',languageScope:'زبانی',versionChoice:'انتخاب نسخهٔ موجود',promptNote:'این فرم فقط برای نسخه‌بندی و بررسی دستورهای تحریریه است. هیچ اجرای هوش مصنوعی، هزینه، انتشار یا تغییر سیاست امنیتی انجام نمی‌شود.',versionNote:'فعال‌سازی یک نسخهٔ ثبت‌شده و تغییرناپذیر را انتخاب می‌کند؛ برای بازگشت، نسخهٔ قبلی را انتخاب و متن دقیق آن را بررسی کنید.',confirmVersion:'این نسخه را بررسی کرده‌ام و قصد فعال‌سازی آن را دارم.',sourceChoice:'منبع (مشتری و کانال)',decision:'تصمیم دربارهٔ مجوز',approve:'تأیید مجوز',reject:'رد مجوز',permissionNote:'یادداشت مجوز یا دلیل رد',sourceNote:'منبع واقعی و مجوز صاحب آن را بررسی کنید. تأیید فقط مجوز را ثبت می‌کند؛ هیچ دریافت، استخراج یا بازنشر خودکاری انجام نمی‌شود.',confirmSource:'وجود مجوز لازم برای این منبع را بررسی و تأیید کرده‌ام.',noVersions:'نسخه‌ای برای فعال‌سازی وجود ندارد.',noSources:'منبعی برای بررسی ثبت نشده است.',promptSaved:'تغییر نسخهٔ پرامپت ثبت شد؛ هیچ درخواست هوش مصنوعی ارسال نشد.',sourceSaved:'بررسی مجوز ثبت شد؛ هیچ منبعی دریافت نشد.',draftChoice:'پیش‌نویس متنی',scheduledAt:'زمان انتشار (محلی)',expiresAt:'زمان انقضا (محلی)',confirmQueue:'انتشار همین متن در کانال انتخاب‌شده از زمان تعیین‌شده تا پیش از انقضا را تأیید می‌کنم.',queueNote:'فقط متن پذیرفته می‌شود. در صورت اعتبار مجوزها و رعایت ساعات سکوت، متن پیش از انقضا به تلگرام ارسال می‌شود. زمان‌ها بر اساس منطقهٔ زمانی مرورگر هستند.',queueSaved:'متن برای انتشار در صف قرار گرفت؛ تحویل هنوز تأیید نشده است.',publicationDisabled:'انتشار دستی متن فعلاً فعال نیست. پیش‌نویس‌های موجود خصوصی می‌مانند.',noDrafts:'پیش‌نویس متنی قابل صف‌بندی وجود ندارد؛ ابتدا پیش‌نویس بسازید.',timeZoneLabel:'منطقهٔ زمانی مرورگر',sourcePending:'در انتظار مجوز',sourceApproved:'مجوز تأیید شده',sourceRejected:'مجوز رد شده',fetchEnabled:'جمع‌آوری فعال',fetchDisabled:'جمع‌آوری غیرفعال',versionActive:'نسخهٔ فعال',versionInactive:'نسخهٔ غیرفعال'},
 ckb:{'admin-prompts':'ستۆدیۆی پرۆمپت','admin-sources':'پشکنینی مۆڵەتی سەرچاوە',schedule:'خستنە ڕیزی ڕەشنووسی دەقی',action:'کردار',create_version:'دروستکردنی وەشانی نەگۆڕ',activate_version:'چالاککردن یان گەڕانەوە بۆ وەشانی پێشوو',language:'کۆدی زمان',topic:'کۆدی بابەت',scope:'سنوور',content:'دەقی پرۆمپت',global:'گشتی',topicScope:'بابەتی',languageScope:'زمانی',versionChoice:'وەشانێک هەڵبژێرە',promptNote:'تەنها بۆ وەشان و پشکنینی ڕێنماییەکانی ناوەڕۆکە. هیچ داواکارییەکی زیرەکی دەستکرد، خەرجی، بڵاوکردنەوە یان گۆڕینی ئاسایش ئەنجام نادرێت.',versionNote:'وەشانێکی تۆمارکراوی نەگۆڕ چالاک دەکرێت؛ بۆ گەڕانەوە وەشانی پێشوو هەڵبژێرە و دەقەکەی بپشکنە.',confirmVersion:'ئەم وەشانەم پشکنیوە و دەمەوێت چالاکی بکەم.',sourceChoice:'سەرچاوە (کڕیار و کەناڵ)',decision:'بڕیاری مۆڵەت',approve:'پەسەندکردنی مۆڵەت',reject:'ڕەتکردنەوەی مۆڵەت',permissionNote:'تێبینی مۆڵەت یان هۆکاری ڕەتکردنەوە',sourceNote:'سەرچاوەی ڕاستەقینە و مۆڵەتی خاوەنەکەی بپشکنە. پەسەندکردن تەنها مۆڵەت تۆمار دەکات؛ هیچ ناوەڕۆکێک وەرناگیرێت یان بڵاوناکرێتەوە.',confirmSource:'مۆڵەتی پێویست بۆ سەرچاوەکەم پشتڕاست کردەوە.',noVersions:'هیچ وەشانێک بۆ چالاککردن بەردەست نییە.',noSources:'هیچ سەرچاوەیەک بۆ پشکنین نییە.',promptSaved:'وەشانی پرۆمپت تۆمار کرا؛ هیچ داواکارییەکی زیرەکی دەستکرد نەنێردرا.',sourceSaved:'پشکنینی مۆڵەت تۆمار کرا؛ هیچ سەرچاوەیەک وەرنەگیرا.',draftChoice:'ڕەشنووسی دەقی',scheduledAt:'کاتی بڵاوکردنەوە (ناوخۆیی)',expiresAt:'کاتی بەسەرچوون (ناوخۆیی)',confirmQueue:'بڵاوکردنەوەی ئەم دەقە لە کەناڵە هەڵبژێردراوەکە لە کاتی دیاریکراو تا پێش بەسەرچوون پەسەند دەکەم.',queueNote:'تەنها دەق ڕێپێدراوە. ئەگەر مۆڵەتەکان بەردەوام بن و کاتی بێدەنگی ڕەچاو بکرێت، دەق دەبڵاوکرێتەوە. کاتەکان بە کاتی وێبگەڕەکەن.',queueSaved:'دەق بۆ بڵاوکردنەوە خراوەتە ڕیز؛ هێشتا ناردن پشتڕاست نەکراوەتەوە.',publicationDisabled:'بڵاوکردنەوەی دەق بە دەست ئێستا ناچالاکە. ڕەشنووسەکان تایبەت دەمێننەوە.',noDrafts:'هیچ ڕەشنووسی دەقی گونجاو نییە؛ سەرەتا ڕەشنووسێک دروست بکە.',timeZoneLabel:'ناوچەی کاتی وێبگەڕ',sourcePending:'چاوەڕێی مۆڵەت',sourceApproved:'مۆڵەت پەسەند کراوە',sourceRejected:'مۆڵەت ڕەت کراوەتەوە',fetchEnabled:'کۆکردنەوە چالاکە',fetchDisabled:'کۆکردنەوە ناچالاکە',versionActive:'وەشانی چالاک',versionInactive:'وەشانی ناچالاک'}
};
const aiSourceCopy={
 en:{'admin-providers':'Configure AI model',sources:'Manage source permissions',registerSource:'Register new source',consentSource:'Record customer consent',revokeSource:'Revoke consent',consentSaved:'Customer consent recorded. Independent owner review is still required.',revokeSaved:'Consent revoked.',rights:'Rights basis',permission_granted:'Explicit permission granted',owner_provided:'Owner-provided content',license_verified:'Verified license',public_reference:'Public reference only',evidence:'Permission evidence or reference (max 400 characters)',maxAgeHours:'Maximum source age (hours)',consentNote:'Record only real authorization. Public reference does not allow copying or unrestricted reuse. Owner review remains separate; no collection starts automatically.',consent:'I confirm this permission and understand its limits.',confirmRevoke:'I intend to revoke this source consent.',consentExpiry:'Permission expiry (browser local time, up to 90 days)',providerId:'Provider',id:'Model ID',roles:'Allowed roles',writer:'Writer',editor:'Independent editor',priority:'Routing priority',inputMicrousdPerMillionTokens:'Input µUSD per million tokens',outputMicrousdPerMillionTokens:'Output µUSD per million tokens',timeoutMs:'Timeout (milliseconds)',enabled:'Catalog model enabled',providerNote:'Configure the exact model ID and verified unit prices. A µUSD is one millionth of a US dollar. New models are disabled by default. This form does not run inference, store API keys or enable spending.',modelSaved:'Model configuration saved. No inference was run.',includeAI:'Include explicit AI policy in this plan version',aiNote:'AI is optional. Configure every limit explicitly; monthly caps must cover daily caps. All costs are µUSD; no payment or generation is enabled by saving.',allowedModelIds:'Allowed model IDs (server catalog)',catalogMissing:'Model catalog unavailable or empty; AI policy cannot be selected in this session.',tenant:'Tenant cap',channel:'Channel cap',model:'Model cap',dailyTokens:'Daily tokens',monthlyTokens:'Monthly tokens',dailyMicrousd:'Daily cost (µUSD)',monthlyMicrousd:'Monthly cost (µUSD)',concurrency:'Concurrent requests',maxOutputTokens:'Maximum output tokens',maxAttempts:'Maximum attempts',maxChars:'Maximum characters',requiresSources:'Requires permitted sources',requiredSources:'Required',optionalSources:'Optional',yes:'Yes',no:'No',catalogEnabled:'Enabled',catalogDisabled:'Disabled',rightsNote:'Use factual public references only when no reproduction right is granted.'},
 fa:{'admin-providers':'تنظیم مدل هوش مصنوعی',sources:'مدیریت مجوز منابع',registerSource:'ثبت منبع جدید',consentSource:'ثبت رضایت و مجوز مشتری',revokeSource:'لغو مجوز مشتری',consentSaved:'مجوز مشتری ثبت شد؛ تأیید مستقل مالک همچنان لازم است.',revokeSaved:'مجوز منبع لغو شد.',rights:'مبنای حقوق استفاده',permission_granted:'مجوز صریح دریافت‌شده',owner_provided:'محتوای ارائه‌شده توسط مالک',license_verified:'مجوز استفادهٔ بررسی‌شده',public_reference:'فقط ارجاع عمومی',evidence:'مدرک یا مرجع مجوز (حداکثر ۴۰۰ کاراکتر)',maxAgeHours:'حداکثر عمر محتوای منبع (ساعت)',consentNote:'فقط مجوز واقعی را ثبت کنید. ارجاع عمومی مجوز کپی یا بازنشر نامحدود نیست. بررسی مالک جداگانه است و جمع‌آوری خودکار آغاز نمی‌شود.',consent:'این مجوز و محدودیت‌های آن را تأیید می‌کنم.',confirmRevoke:'لغو مجوز این منبع را تأیید می‌کنم.',consentExpiry:'انقضای مجوز (زمان محلی مرورگر، حداکثر ۹۰ روز)',providerId:'ارائه‌دهنده',id:'شناسه مدل',roles:'نقش‌های مجاز',writer:'نویسنده',editor:'ویراستار مستقل',priority:'اولویت مسیریابی',inputMicrousdPerMillionTokens:'هزینه ورودی µUSD به ازای یک میلیون توکن',outputMicrousdPerMillionTokens:'هزینه خروجی µUSD به ازای یک میلیون توکن',timeoutMs:'مهلت پاسخ (میلی‌ثانیه)',enabled:'فعال بودن مدل در فهرست',providerNote:'شناسه و قیمت واحد تأییدشدهٔ مدل را وارد کنید. µUSD یک‌میلیونیم دلار است. مدل جدید به‌صورت پیش‌فرض غیرفعال است. این فرم هیچ پردازش، ذخیره کلید API یا هزینه‌ای انجام نمی‌دهد.',modelSaved:'تنظیمات مدل ثبت شد؛ هیچ پردازشی اجرا نشد.',includeAI:'تعیین سیاست صریح هوش مصنوعی برای نسخهٔ پلن',aiNote:'هوش مصنوعی اختیاری است. همه سقف‌ها را صریحاً تعیین کنید؛ سقف ماهانه نباید کمتر از روزانه باشد. واحد هزینه µUSD است. ذخیره، پرداخت یا تولید را فعال نمی‌کند.',allowedModelIds:'مدل‌های مجاز (فهرست واقعی سرور)',catalogMissing:'فهرست مدل‌ها در دسترس نیست یا خالی است؛ سیاست هوش مصنوعی در این نشست قابل انتخاب نیست.',tenant:'سقف مشتری',channel:'سقف کانال',model:'سقف مدل',dailyTokens:'توکن روزانه',monthlyTokens:'توکن ماهانه',dailyMicrousd:'هزینه روزانه (µUSD)',monthlyMicrousd:'هزینه ماهانه (µUSD)',concurrency:'درخواست هم‌زمان',maxOutputTokens:'حداکثر توکن خروجی',maxAttempts:'حداکثر تلاش',maxChars:'حداکثر کاراکتر',requiresSources:'نیاز به منابع دارای مجوز',requiredSources:'الزامی',optionalSources:'اختیاری',yes:'بله',no:'خیر',catalogEnabled:'فعال',catalogDisabled:'غیرفعال',rightsNote:'بدون حق بازتولید، فقط به اطلاعات عمومی ارجاع دهید.'},
 ckb:{'admin-providers':'ڕێکخستنی مۆدێلی زیرەکی دەستکرد',sources:'بەڕێوەبردنی مۆڵەتی سەرچاوەکان',registerSource:'تۆمارکردنی سەرچاوەی نوێ',consentSource:'تۆمارکردنی ڕەزامەندیی کڕیار',revokeSource:'هەڵوەشاندنەوەی مۆڵەت',consentSaved:'مۆڵەت تۆمار کرا؛ پەسەندکردنی سەربەخۆی خاوەن هێشتا پێویستە.',revokeSaved:'مۆڵەتی سەرچاوە هەڵوەشایەوە.',rights:'بنەمای مافی بەکارهێنان',permission_granted:'مۆڵەتی ڕوون وەرگیراوە',owner_provided:'ناوەڕۆکی خاوەن',license_verified:'مۆڵەتی پشکنراو',public_reference:'تەنها ئاماژەی گشتی',evidence:'بەڵگە یان سەرچاوەی مۆڵەت (تا ٤٠٠ کاراکتەر)',maxAgeHours:'زۆرترین تەمەنی ناوەڕۆک (کاتژمێر)',consentNote:'تەنها مۆڵەتی ڕاستەقینە تۆمار بکە. ئاماژەی گشتی مافی کۆپی یان بڵاوکردنەوەی بێسنوور نییە. پشکنینی خاوەن جیاوازە و کۆکردنەوە خۆکارانە دەست پێ ناکات.',consent:'مۆڵەت و سنوورەکانی پشتڕاست دەکەمەوە.',confirmRevoke:'هەڵوەشاندنەوەی مۆڵەت پشتڕاست دەکەمەوە.',consentExpiry:'بەسەرچوونی مۆڵەت (کاتی وێبگەڕ، تا ٩٠ ڕۆژ)',providerId:'دابینکەر',id:'ناسنامەی مۆدێل',roles:'ڕۆڵە ڕێپێدراوەکان',writer:'نووسەر',editor:'دەستکاریکەری سەربەخۆ',priority:'پێشینە',inputMicrousdPerMillionTokens:'نرخی هاتنەژوورەوە µUSD بۆ ملیۆن تۆکێن',outputMicrousdPerMillionTokens:'نرخی دەرچوون µUSD بۆ ملیۆن تۆکێن',timeoutMs:'ماوەی چاوەڕوانی (میلی چرکە)',enabled:'مۆدێلی چالاک لە لیستدا',providerNote:'ناسنامە و نرخی پشتڕاستکراوی مۆدێل بنووسە. µUSD یەک ملیۆنەمی دۆلارە. مۆدێلی نوێ ناچالاکە. هیچ پردازش، هەڵگرتنی کلیلی API یان خەرجی ئەنجام نادرێت.',modelSaved:'ڕێکخستنەکانی مۆدێل تۆمار کران؛ هیچ پردازشێک نەکرا.',includeAI:'دیاریکردنی سیاسەتی زیرەکی دەستکرد بۆ وەشانی پلان',aiNote:'زیرەکی دەستکرد ئارەزوومەندانەیە. هەموو سنوورەکان دیاری بکە؛ سنووری مانگانە لە ڕۆژانە کەمتر نەبێت. خەرجی بە µUSD ـە، هەڵگرتن پارەدان یان بەرهەمهێنان چالاک ناکات.',allowedModelIds:'مۆدێلە ڕێپێدراوەکان (لیستی سێرڤەر)',catalogMissing:'لیستی مۆدێلەکان بەردەست نییە یان بەتاڵە؛ سیاسەتی زیرەکی دەستکرد هەڵنابژێردرێت.',tenant:'سنووری کڕیار',channel:'سنووری کەناڵ',model:'سنووری مۆدێل',dailyTokens:'تۆکێنی ڕۆژانە',monthlyTokens:'تۆکێنی مانگانە',dailyMicrousd:'خەرجی ڕۆژانە (µUSD)',monthlyMicrousd:'خەرجی مانگانە (µUSD)',concurrency:'داواکاریی هاوکات',maxOutputTokens:'زۆرترین تۆکێنی دەرچوون',maxAttempts:'زۆرترین هەوڵ',maxChars:'زۆرترین کاراکتەر',requiresSources:'پێویستی بە سەرچاوەی مۆڵەتدار',requiredSources:'پێویستە',optionalSources:'دڵخوازی',yes:'بەڵێ',no:'نەخێر',catalogEnabled:'چالاک',catalogDisabled:'ناچالاک',rightsNote:'بێ مافی دووبارە بەرهەمهێنانەوە، تەنها ئاماژە بە زانیاریی گشتی بکە.'}
};
const profileCopy={
 en:{profiles:'Edit channel profile',profileNote:'Choose an actual channel profile and review its settings. Saving updates the current revision only. The subscription limits are enforced on the server; no AI request or post is sent.',profileMissing:'No verified channel profile with plan limits is available.',profileChoice:'Channel profile',profileLanguage:'Content language (language code)',profileTopic:'Topic',profileStyle:'Writing style',profileTone:'Tone (optional)',minChars:'Minimum characters',maxChars:'Maximum characters',emojiPolicy:'Emoji policy',none:'None',minimal:'Minimal',balanced:'Balanced',expressive:'Expressive',emojis:'Emojis (comma separated)',hashtags:'Hashtags (one per line)',signature:'Signature (up to two plain lines)',restrictions:'Additional restrictions (one per line)',types:'Allowed post types',audio:'Audio',profileLimits:'Verified plan maximum',profileSaved:'Channel profile updated. No post or AI request was sent.',profileNoChange:'The current profile has changed. Refresh and review it again.',revision:'Revision'},
 fa:{profiles:'ویرایش پروفایل کانال',profileNote:'پروفایل واقعی کانال را انتخاب و تنظیمات آن را بررسی کنید. ذخیره فقط نسخهٔ فعلی را به‌روزرسانی می‌کند. سقف اشتراک در سرور کنترل می‌شود؛ هیچ درخواست هوش مصنوعی یا پستی ارسال نمی‌شود.',profileMissing:'پروفایل کانال تأییدشده با سقف اشتراک در دسترس نیست.',profileChoice:'پروفایل کانال',profileLanguage:'زبان محتوا (کد زبان)',profileTopic:'موضوع',profileStyle:'سبک نگارش',profileTone:'لحن (اختیاری)',minChars:'حداقل کاراکتر',maxChars:'حداکثر کاراکتر',emojiPolicy:'سیاست ایموجی',none:'بدون ایموجی',minimal:'کم',balanced:'متعادل',expressive:'بیشتر',emojis:'ایموجی‌ها (با ویرگول جدا کنید)',hashtags:'هشتگ‌ها (هر خط یکی)',signature:'امضا (حداکثر دو خط ساده)',restrictions:'محدودیت‌های اضافی (هر خط یکی)',types:'انواع پست مجاز',audio:'صوت',profileLimits:'حداکثر تأییدشده در پلن',profileSaved:'پروفایل کانال به‌روزرسانی شد؛ هیچ پست یا درخواست هوش مصنوعی ارسال نشد.',profileNoChange:'پروفایل تغییر کرده است. صفحه را به‌روز کرده و دوباره بررسی کنید.',revision:'نسخه'},
 ckb:{profiles:'دەستکاریکردنی پرۆفایلی کەناڵ',profileNote:'پرۆفایلی ڕاستەقینەی کەناڵ هەڵبژێرە و ڕێکخستنەکان بپشکنە. پاشەکەوت تەنها وەشانی ئێستا نوێ دەکاتەوە. سنووری بەشداریکردن لە سێرڤەر پشکنین دەکرێت؛ هیچ داواکارییەکی زیرەکی دەستکرد یان پۆست نەنێردرێت.',profileMissing:'هیچ پرۆفایلێکی پشتڕاستکراو لەگەڵ سنووری پلان بەردەست نییە.',profileChoice:'پرۆفایلی کەناڵ',profileLanguage:'زمانی ناوەڕۆک (کۆدی زمان)',profileTopic:'بابەت',profileStyle:'شێوازی نووسین',profileTone:'تۆن (دڵخوازی)',minChars:'کەمترین کاراکتەر',maxChars:'زۆرترین کاراکتەر',emojiPolicy:'سیاسەتی ئیمۆجی',none:'بێ ئیمۆجی',minimal:'کەم',balanced:'هاوسەنگ',expressive:'زۆرتر',emojis:'ئیمۆجییەکان (بە کۆما جیا بکەرەوە)',hashtags:'هاشتاگەکان (هەر دێڕێک یەکێک)',signature:'واژۆ (تا دوو دێڕی سادە)',restrictions:'سنوورەکانی دیکە (هەر دێڕ یەکێک)',types:'جۆرە ڕێپێدراوەکانی پۆست',audio:'دەنگ',profileLimits:'سنووری پشتڕاستکراوی پلان',profileSaved:'پرۆفایلی کەناڵ نوێ کرایەوە؛ هیچ پۆست یان داواکارییەکی زیرەکی دەستکرد نەنێردرا.',profileNoChange:'پرۆفایل گۆڕاوە. پەڕەکە نوێ بکەرەوە و دووبارە بپشکنە.',revision:'وەشان'}
};
const commerceCopy={
 en:{'admin-provider-credential':'Configure credential','admin-promotions':'Manage promotions',credentialNote:'Staging only. Use a dedicated SendPost Subscription credential; never use the editorial bot or shared credential. Saving does not verify the provider, generate content or enable spending.',secret:'Dedicated API secret',confirmDedicated:'I confirm this credential is dedicated to SendPost Subscription.',credentialMissing:'Provider revision is unavailable. Refresh before configuring.',credentialAction:'Credential action',configure:'Configure / rotate',revoke:'Revoke',confirmCredentialRevoke:'I confirm revoking this credential.',credentialSaved:'Credential configuration recorded. No inference or activation.',promotionNote:'Staging configuration only. No payment, coupon redemption or referral reward is activated by saving.',promotionAction:'Promotion action',create:'Create promotion',disable:'Disable promotion',promotionChoice:'Promotion',code:'Promotion code',coupon:'Coupon',referral:'Referral',discountType:'Discount unit',basis_points:'Basis points (100 = 1%)',fixed_xtr:'Fixed Telegram Stars',discountValue:'Discount amount',startsAt:'Start (local time)',expiresAt:'Expiry (local time)',maxRedemptions:'Maximum redemptions',referrerTenantId:'Referring tenant ID',eligibleTenantId:'Eligible tenant ID (optional)',eligiblePayerId:'Eligible payer ID (optional)',firstPurchaseOnly:'First purchase only',confirmDisable:'Confirm disabling this promotion',promotionSaved:'Promotion configuration recorded. No live redemption.'},
 fa:{'admin-provider-credential':'تنظیم کلید اختصاصی','admin-promotions':'مدیریت تخفیف‌ها',credentialNote:'فقط محیط آزمایشی. کلید اختصاصی سرویس اشتراکی SendPost را وارد کنید؛ نه کلید مشترک یا کلید تحریریه. ذخیره، اعتبارسنجی زنده یا تولید و هزینه را فعال نمی‌کند.',secret:'کلید API اختصاصی',confirmDedicated:'تأیید می‌کنم این کلید مختص سرویس اشتراکی است.',credentialMissing:'نسخهٔ تنظیمات در دسترس نیست؛ صفحه را به‌روز کنید.',credentialAction:'عملیات کلید',configure:'تنظیم / تعویض',revoke:'لغو کلید',confirmCredentialRevoke:'لغو این کلید را تأیید می‌کنم.',credentialSaved:'تنظیم کلید ثبت شد؛ هیچ پردازش یا فعال‌سازی انجام نشد.',promotionNote:'فقط تنظیمات آزمایشی؛ با ذخیره، پرداخت، استفاده از تخفیف یا پاداش معرفی فعال نمی‌شود.',promotionAction:'عملیات تخفیف',create:'ایجاد تخفیف',disable:'غیرفعال‌کردن تخفیف',promotionChoice:'تخفیف',code:'کد تخفیف',coupon:'کوپن',referral:'معرفی',discountType:'واحد تخفیف',basis_points:'صدم درصد (۱۰۰ = ۱٪)',fixed_xtr:'مبلغ ثابت Telegram Stars',discountValue:'مقدار تخفیف',startsAt:'شروع (زمان محلی)',expiresAt:'انقضا (زمان محلی)',maxRedemptions:'سقف تعداد استفاده',referrerTenantId:'شناسه مشتری معرف',eligibleTenantId:'شناسه مشتری مجاز (اختیاری)',eligiblePayerId:'شناسه پرداخت‌کننده مجاز (اختیاری)',firstPurchaseOnly:'فقط خرید اول',confirmDisable:'غیرفعال‌کردن این تخفیف را تأیید می‌کنم',promotionSaved:'تنظیمات تخفیف ثبت شد؛ استفادهٔ زنده فعال نیست.'},
 ckb:{'admin-provider-credential':'ڕێکخستنی کلیلی تایبەت','admin-promotions':'بەڕێوەبردنی داشکاندن',credentialNote:'تەنها تاقیکردنەوە. کلیلی تایبەتی خزمەتگوزاریی بەشداریکردن بەکاربهێنە، نە کلیلی هاوبەش یان تحریریە. هیچ پردازش و خەرجی چالاک ناکرێت.',secret:'کلیلی API تایبەت',confirmDedicated:'پشتڕاست دەکەمەوە کە ئەم کلیلە تایبەتە بە خزمەتگوزاریی بەشداریکردن.',credentialMissing:'وەشانی ڕێکخستنەکان بەردەست نییە؛ پەڕەکە نوێ بکەرەوە.',credentialAction:'کاری کلیل',configure:'ڕێکخستن / گۆڕین',revoke:'هەڵوەشاندنەوە',confirmCredentialRevoke:'هەڵوەشاندنەوەی ئەم کلیلە پشتڕاست دەکەمەوە.',credentialSaved:'ڕێکخستن تۆمار کرا؛ هیچ پردازش یان چالاککردن نەکرا.',promotionNote:'تەنها ڕێکخستنی تاقیکردنەوە؛ پارەدان و داشکاندن و خەڵاتی ناساندن چالاک ناکرێت.',promotionAction:'کاری داشکاندن',create:'دروستکردنی داشکاندن',disable:'ناچالاککردنی داشکاندن',promotionChoice:'داشکاندن',code:'کۆدی داشکاندن',coupon:'کوپۆن',referral:'ناساندن',discountType:'یەکەی داشکاندن',basis_points:'سەدیی بچووک (١٠٠ = ١٪)',fixed_xtr:'بڕی جێگیری Telegram Stars',discountValue:'بڕی داشکاندن',startsAt:'دەستپێک (کاتی ناوخۆ)',expiresAt:'بەسەرچوون (کاتی ناوخۆ)',maxRedemptions:'سنووری بەکارهێنان',referrerTenantId:'ناسنامەی کڕیاری ناسێنەر',eligibleTenantId:'ناسنامەی کڕیاری ڕێپێدراو (دڵخوازی)',eligiblePayerId:'ناسنامەی پارەدەر (دڵخوازی)',firstPurchaseOnly:'تەنها کڕینی یەکەم',confirmDisable:'ناچالاککردنی داشکاندن پشتڕاست دەکەمەوە',promotionSaved:'ڕێکخستنەکانی داشکاندن تۆمار کران؛ بەکارهێنانی ڕاستەوخۆ ناچالاکە.'}
};
const sampleCopy={
 en:{'profile-samples':'Manage writing samples',sampleNote:'Use only your own text or text you have permission to use. Samples remain in this channel workspace; the service derives aggregate style hints only. Raw text is not sent to an AI model and models are not trained or fine-tuned. Nothing is published.',sampleChannels:'Choose a verified channel to view its writing samples.',sampleAction:'Sample action',addSample:'Add a sample',revokeSample:'Revoke a sample',sampleText:'Writing sample (up to 2,000 characters)',sampleEvidence:'Permission evidence or reference (up to 400 characters)',sampleAttribution:'Attribution (optional, up to 200 characters)',sampleExpires:'Permission expiry (local time, up to 90 days)',sampleConfirm:'I have permission to provide this sample for aggregate style analysis.',sampleRevokeConfirm:'I confirm revoking this sample.',sampleChoice:'Stored sample',sampleEmpty:'No active samples for this channel.',sampleLoaded:'Active writing samples',sampleUnavailable:'Samples could not be loaded. Choose the channel again to retry.',sampleSaved:'Writing sample saved. No model or publication request was sent.',sampleRevoked:'Writing sample consent revoked.',sampleCount:'Active samples'},
 fa:{'profile-samples':'مدیریت نمونه‌های نگارشی',sampleNote:'فقط متن متعلق به خودتان یا متنی را استفاده کنید که مجوز استفاده از آن را دارید. نمونه‌ها در فضای همین کانال می‌مانند و فقط ویژگی‌های آماری سبک نگارش استخراج می‌شود. متن خام به مدل هوش مصنوعی ارسال نمی‌شود و مدل آموزش یا تنظیم مجدد نمی‌بیند. هیچ پستی منتشر نمی‌شود.',sampleChannels:'یک کانال تأییدشده برای مشاهدهٔ نمونه‌های نگارشی انتخاب کنید.',sampleAction:'عملیات نمونه',addSample:'افزودن نمونه',revokeSample:'لغو مجوز نمونه',sampleText:'متن نمونه (تا ۲۰۰۰ کاراکتر)',sampleEvidence:'مدرک یا مرجع مجوز (تا ۴۰۰ کاراکتر)',sampleAttribution:'انتساب (اختیاری، تا ۲۰۰ کاراکتر)',sampleExpires:'انقضای مجوز (زمان محلی، تا ۹۰ روز)',sampleConfirm:'مجوز ارائهٔ این نمونه برای تحلیل آماری سبک را دارم.',sampleRevokeConfirm:'لغو مجوز این نمونه را تأیید می‌کنم.',sampleChoice:'نمونهٔ ذخیره‌شده',sampleEmpty:'نمونهٔ فعالی برای این کانال وجود ندارد.',sampleLoaded:'نمونه‌های فعال نگارشی',sampleUnavailable:'دریافت نمونه‌ها ناموفق بود. کانال را دوباره انتخاب کنید.',sampleSaved:'نمونهٔ نگارشی ثبت شد؛ هیچ درخواست مدل یا انتشار ارسال نشد.',sampleRevoked:'مجوز نمونهٔ نگارشی لغو شد.',sampleCount:'نمونه‌های فعال'},
 ckb:{'profile-samples':'بەڕێوەبردنی نموونەکانی نووسین',sampleNote:'تەنها دەقی خۆت یان دەقێک بەکاربهێنە کە مۆڵەتی بەکارهێنانی هەیە. نموونەکان لە شوێنی کاری هەمان کەناڵ دەمێننەوە و تەنها ئاماری شێوازی نووسین دەردەهێنرێت. دەقی خام بۆ مۆدێلی زیرەکی دەستکرد نانێردرێت و مۆدێل ڕاهێنان ناکرێت. هیچ پۆستێک بڵاوناکرێتەوە.',sampleChannels:'کەناڵێکی پشتڕاستکراو هەڵبژێرە بۆ بینینی نموونەکانی نووسین.',sampleAction:'کاری نموونە',addSample:'زیادکردنی نموونە',revokeSample:'هەڵوەشاندنەوەی مۆڵەت',sampleText:'دەقی نموونە (تا ٢٠٠٠ کاراکتەر)',sampleEvidence:'بەڵگە یان سەرچاوەی مۆڵەت (تا ٤٠٠ کاراکتەر)',sampleAttribution:'ناوی سەرچاوە (دڵخوازی، تا ٢٠٠ کاراکتەر)',sampleExpires:'بەسەرچوونی مۆڵەت (کاتی ناوخۆ، تا ٩٠ ڕۆژ)',sampleConfirm:'مۆڵەتی پێشکەشکردنی ئەم نموونەیەم بۆ شیکردنەوەی ئاماری شێواز هەیە.',sampleRevokeConfirm:'هەڵوەشاندنەوەی مۆڵەتی ئەم نموونەیە پشتڕاست دەکەمەوە.',sampleChoice:'نموونەی هەڵگیراو',sampleEmpty:'هیچ نموونەیەکی چالاک بۆ ئەم کەناڵە نییە.',sampleLoaded:'نموونە چالاکەکانی نووسین',sampleUnavailable:'نموونەکان نەهێنران. کەناڵ دووبارە هەڵبژێرە.',sampleSaved:'نموونە تۆمار کرا؛ هیچ داواکاریی مۆدێل یان بڵاوکردنەوە نەنێردرا.',sampleRevoked:'مۆڵەتی نموونە هەڵوەشایەوە.',sampleCount:'نموونە چالاکەکان'}
};
const supportCopy={
 en:{support:'Manage support tickets','admin-support':'View / reply to tickets',notifications:'Mark notification as read',supportNote:'Create a private support ticket or read and reply to existing tickets. Messages remain inside the service; no external message is sent.',supportAction:'Ticket action',createTicket:'Create ticket',viewTicket:'View / reply',ticketChoice:'Ticket',ticketMessage:'Message (up to 2,000 characters)',subject:'Subject (up to 160 characters)',ticketNoMessages:'No messages returned for this ticket.',ticketThread:'Ticket conversation',ticketClosed:'This ticket is closed. Messages are read-only.',ticketReadOnly:'This ticket is read-only until its status is confirmed.',closeTicket:'Close this ticket with my reply',ticketSaved:'Ticket created.',ticketReplied:'Reply recorded.',notificationNote:'Read status is saved inside the service only.',notificationChoice:'Unread notification',notificationEmpty:'No unread notifications.',notificationSaved:'Notification marked as read.',support_reply:'Support reply',support_closed:'Support ticket closed',customer:'Customer',admin:'Administrator',support_agent:'Support agent',read_at:'Read at',target_id:'Related ticket',author_kind:'Author'},
 fa:{support:'مدیریت تیکت‌های پشتیبانی','admin-support':'مشاهده و پاسخ به تیکت‌ها',notifications:'خواندن اعلان',supportNote:'تیکت خصوصی پشتیبانی بسازید یا گفتگوهای قبلی را مشاهده و به آن‌ها پاسخ دهید. پیام‌ها داخل سرویس باقی می‌مانند و هیچ پیام خارجی ارسال نمی‌شود.',supportAction:'عملیات تیکت',createTicket:'ایجاد تیکت',viewTicket:'مشاهده و پاسخ',ticketChoice:'تیکت',ticketMessage:'متن پیام (تا ۲۰۰۰ کاراکتر)',subject:'موضوع (تا ۱۶۰ کاراکتر)',ticketNoMessages:'برای این تیکت پیامی دریافت نشد.',ticketThread:'گفتگوی تیکت',ticketClosed:'تیکت بسته است و فقط امکان مشاهده دارد.',ticketReadOnly:'تا تأیید وضعیت تیکت، فقط امکان مشاهده وجود دارد.',closeTicket:'تیکت را همراه پاسخ من ببند',ticketSaved:'تیکت ایجاد شد.',ticketReplied:'پاسخ ثبت شد.',notificationNote:'وضعیت خواندن فقط داخل سرویس ثبت می‌شود.',notificationChoice:'اعلان خوانده‌نشده',notificationEmpty:'اعلان خوانده‌نشده‌ای وجود ندارد.',notificationSaved:'اعلان خوانده شد.',support_reply:'پاسخ پشتیبانی',support_closed:'تیکت پشتیبانی بسته شد',customer:'مشتری',admin:'مدیر',support_agent:'کارشناس پشتیبانی',read_at:'زمان خواندن',target_id:'تیکت مرتبط',author_kind:'فرستنده'},
 ckb:{support:'بەڕێوەبردنی تیکەتەکانی پشتگیری','admin-support':'بینین و وەڵامدانەوەی تیکەت',notifications:'خوێندنەوەی ئاگادارکردنەوە',supportNote:'تیکەتی تایبەتی پشتگیری دروست بکە یان گفتوگۆکانی پێشوو ببینە و وەڵام بدەرەوە. پەیامەکان لە خزمەتگوزارییەکە دەمێننەوە؛ هیچ پەیامی دەرەکی نانێردرێت.',supportAction:'کاری تیکەت',createTicket:'دروستکردنی تیکەت',viewTicket:'بینین و وەڵامدانەوە',ticketChoice:'تیکەت',ticketMessage:'دەقی پەیام (تا ٢٠٠٠ کاراکتەر)',subject:'بابەت (تا ١٦٠ کاراکتەر)',ticketNoMessages:'هیچ پەیامێک بۆ ئەم تیکەتە وەرنەگیرا.',ticketThread:'گفتوگۆی تیکەت',ticketClosed:'تیکەت داخراوە؛ تەنها بۆ خوێندنەوەیە.',ticketReadOnly:'تا پشتڕاستکردنەوەی دۆخ، تەنها بۆ خوێندنەوەیە.',closeTicket:'تیکەت لەگەڵ وەڵامەکەم دابخە',ticketSaved:'تیکەت دروست کرا.',ticketReplied:'وەڵام تۆمار کرا.',notificationNote:'دۆخی خوێندنەوە تەنها لە خزمەتگوزارییەکە تۆمار دەکرێت.',notificationChoice:'ئاگادارکردنەوەی نەخوێندراوە',notificationEmpty:'هیچ ئاگادارکردنەوەیەکی نەخوێندراوە نییە.',notificationSaved:'ئاگادارکردنەوە خوێندرایەوە.',support_reply:'وەڵامی پشتگیری',support_closed:'تیکەتی پشتگیری داخرا',customer:'کڕیار',admin:'بەڕێوەبەر',support_agent:'کارمەندی پشتگیری',read_at:'کاتی خوێندنەوە',target_id:'تیکەتی پەیوەندیدار',author_kind:'نێرەر'}
};
const readinessCopy={
 en:{'admin-bot-health':'Readiness controls','draft-generation':'Check generation status',botHealthNote:'Observational checks only. Verify calls Telegram read-only identity and webhook-status endpoints. It never sets or deletes webhooks, sends messages, enables admission, or certifies activation. Dedicated bot credentials and separate webhook secret must already be configured.',botHealthAction:'Readiness action',verify:'Verify configuration',suspend:'Suspend readiness (sticky)',verifyConfirm:'I authorize a read-only Telegram verification check now.',suspendConfirm:'I understand suspension is sticky and does not change Telegram webhooks.',botHealthUnavailable:'No eligible readiness action. Configure the independent bot and dedicated server-side secret, or review the current status.',botHealthSaved:'Readiness action recorded. Review observed status; live admission is not enabled.',generationNote:'AI generation is disabled unless the server explicitly enables it. Existing manual drafts are still available. You can check an existing request without starting inference.',generationAction:'Generation action',lookupGeneration:'Look up request status',createGeneration:'Request AI draft',requestId:'Request ID',generationChannel:'Verified channel',generationConfirm:'I authorize creating an AI draft under this plan’s limits; publication is not requested.',generationDisabled:'AI generation is disabled. Use manual drafts, or check an existing request.',generationEnabled:'Server reports AI generation available; plan, quota and authorization are checked again by the server.',generationNotFound:'No confirmed result was returned for this request.',generationRequested:'Request accepted; review the reported state. This is not a publication.',generationUnknown:'Status could not be confirmed. Do not retry generation blindly; check the request ID.',status:'Status',preview:'Preview'},
 fa:{'admin-bot-health':'کنترل آمادگی ربات','draft-generation':'بررسی وضعیت تولید',botHealthNote:'فقط بررسی مشاهداتی. تأیید، وضعیت هویت و وب‌هوک تلگرام را به‌صورت فقط خواندنی بررسی می‌کند. وب‌هوک ثبت یا حذف نمی‌شود؛ پیام ارسال نمی‌شود و پذیرش زنده یا گواهی فعال‌سازی فعال نمی‌شود. ابتدا کلید ربات مستقل و رمز جداگانه وب‌هوک باید روی سرور تنظیم شده باشد.',botHealthAction:'عملیات آمادگی',verify:'بررسی تنظیمات',suspend:'تعلیق آمادگی (ماندگار)',verifyConfirm:'اجازهٔ بررسی فقط خواندنی تلگرام در حال حاضر را می‌دهم.',suspendConfirm:'می‌دانم تعلیق ماندگار است و وب‌هوک تلگرام را تغییر نمی‌دهد.',botHealthUnavailable:'عملیات مجاز آمادگی وجود ندارد. تنظیمات ربات مستقل و رمز وب‌هوک را بررسی کنید یا وضعیت فعلی را ببینید.',botHealthSaved:'عملیات آمادگی ثبت شد؛ وضعیت مشاهده‌شده را بررسی کنید. پذیرش زنده فعال نشده است.',generationNote:'تولید هوش مصنوعی تا فعال‌سازی صریح توسط سرور غیرفعال است. پیش‌نویس دستی همچنان در دسترس است. بررسی وضعیت درخواست قبلی باعث تولید نمی‌شود.',generationAction:'عملیات تولید',lookupGeneration:'بررسی وضعیت درخواست',createGeneration:'درخواست پیش‌نویس هوش مصنوعی',requestId:'شناسه درخواست',generationChannel:'کانال تأییدشده',generationConfirm:'ایجاد پیش‌نویس در سقف پلن را تأیید می‌کنم؛ درخواست انتشار ندارم.',generationDisabled:'تولید هوش مصنوعی غیرفعال است. پیش‌نویس دستی بسازید یا درخواست قبلی را بررسی کنید.',generationEnabled:'سرور امکان تولید را گزارش کرده است؛ پلن، سهمیه و مجوز دوباره در سرور بررسی می‌شوند.',generationNotFound:'نتیجهٔ تأییدشده‌ای برای این درخواست دریافت نشد.',generationRequested:'درخواست پذیرفته شد؛ وضعیت گزارش‌شده را بررسی کنید. این به معنی انتشار نیست.',generationUnknown:'وضعیت تأیید نشد. درخواست تولید را کورکورانه تکرار نکنید؛ شناسه را بررسی کنید.',status:'وضعیت',preview:'پیش‌نمایش'},
 ckb:{'admin-bot-health':'کۆنترۆڵی ئامادەیی بۆت','draft-generation':'پشکنینی دۆخی ڕەشنووس',botHealthNote:'تەنها پشکنین. ناسنامە و دۆخی وێبهووکی تێلێگرام تەنها دەخوێندرێنەوە. وێبهووک ناگۆڕدرێت، پەیام نانێردرێت و چالاککردن یان مۆڵەتی ڕاستەوخۆ ئەنجام نادرێت. کلیلی بۆتی سەربەخۆ و نهێنیی جیاوازی وێبهووک دەبێت پێشتر لە سێرڤەر دیاری کرابن.',botHealthAction:'کاری ئامادەیی',verify:'پشکنینی ڕێکخستنەکان',suspend:'ڕاگرتنی بەردەوام',verifyConfirm:'مۆڵەت دەدەم تێلێگرام تەنها بۆ خوێندنەوە بپشکنرێت.',suspendConfirm:'دەزانم ڕاگرتن بەردەوامە و وێبهووکی تێلێگرام ناگۆڕێت.',botHealthUnavailable:'هیچ کاری ڕێپێدراوی ئامادەیی نییە. ڕێکخستنەکان و نهێنیی وێبهووک بپشکنە یان دۆخی ئێستا ببینە.',botHealthSaved:'کاری ئامادەیی تۆمار کرا؛ دۆخەکە ببینە. چالاککردنی ڕاستەوخۆ نەکراوە.',generationNote:'دروستکردنی زیرەکی دەستکرد ناچالاکە تا سێرڤەر بە ڕوونی چالاکی بکات. ڕەشنووسی دەستی بەردەستە. پشکنینی داواکاریی پێشوو پردازش دەست پێ ناکات.',generationAction:'کاری ڕەشنووس',lookupGeneration:'پشکنینی دۆخی داواکاری',createGeneration:'داوای ڕەشنووسی زیرەکی دەستکرد',requestId:'ناسنامەی داواکاری',generationChannel:'کەناڵی پشتڕاستکراو',generationConfirm:'دروستکردنی ڕەشنووس لە سنووری پلان پشتڕاست دەکەمەوە؛ داوای بڵاوکردنەوە ناکەم.',generationDisabled:'دروستکردنی زیرەکی دەستکرد ناچالاکە؛ ڕەشنووسی دەستی دروست بکە یان داواکاریی پێشوو بپشکنە.',generationEnabled:'سێرڤەر دروستکردن ڕێپێدەدات؛ پلان و سنوور و مۆڵەت دووبارە دەپشکنرێن.',generationNotFound:'هیچ ئەنجامێکی پشتڕاستکراو وەرنەگیرا.',generationRequested:'داواکاری وەرگیرا؛ دۆخی ڕاپۆرتکراو ببینە. ئەمە بڵاوکردنەوە نییە.',generationUnknown:'دۆخ پشتڕاست نەکرایەوە. داواکاری بە کوێرانە دووبارە مەکە؛ ناسنامەکە بپشکنە.',status:'دۆخ',preview:'پێشبینین'}
};
const adminControlCopy={
 en:{'admin-users':'Manage customer access','admin-channels':'Manage channel settings',adminUserNote:'Disable or restore only the selected customer’s access. Existing customer data, channels and purchased subscriptions are preserved; nothing is deleted. This does not change subscription terms.',adminChannelNote:'Only the selected channel is changed. Existing subscription terms and records are preserved. Unpausing requires a verified channel and active subscription; automatic or live publication cannot be enabled here.',adminUserChoice:'Customer account',adminChannelChoice:'Channel and tenant',adminDisabled:'Disable this customer account',adminConfirmDisable:'I confirm disabling access to this customer account.',adminConfirmRestore:'I confirm restoring access to this customer account.',adminConfirmChannel:'I confirm these settings for the selected channel only.',adminSelectionMissing:'No eligible records with confirmed settings were returned.',adminNoChange:'Choose a different access state before confirming.',adminAccountSaved:'Customer access updated. No record or subscription was deleted.',adminChannelSaved:'Channel settings recorded. No automatic publication was enabled.',display_name:'Display name',disabled:'Access disabled',tenant_id:'Tenant ID',role:'Role',locale:'Language',publication_mode:'Publication mode',time_zone:'Time zone',quiet_start:'Quiet hours start',quiet_end:'Quiet hours end'},
 fa:{'admin-users':'مدیریت دسترسی مشتریان','admin-channels':'مدیریت تنظیمات کانال',adminUserNote:'فقط دسترسی حساب مشتری انتخاب‌شده را غیرفعال یا بازیابی کنید. اطلاعات، کانال‌ها و اشتراک‌های خریداری‌شده حفظ می‌شوند؛ هیچ داده‌ای حذف نمی‌شود و شرایط اشتراک تغییر نمی‌کند.',adminChannelNote:'فقط تنظیمات کانال انتخاب‌شده تغییر می‌کند؛ اشتراک و رکوردهای قبلی محفوظ‌اند. رفع توقف نیازمند کانال تأییدشده و اشتراک فعال است. انتشار خودکار یا زنده از اینجا فعال نمی‌شود.',adminUserChoice:'حساب مشتری',adminChannelChoice:'کانال و مشتری',adminDisabled:'غیرفعال‌کردن دسترسی این مشتری',adminConfirmDisable:'غیرفعال‌کردن دسترسی این حساب را تأیید می‌کنم.',adminConfirmRestore:'بازیابی دسترسی این حساب را تأیید می‌کنم.',adminConfirmChannel:'این تنظیمات را فقط برای کانال انتخاب‌شده تأیید می‌کنم.',adminSelectionMissing:'رکورد مجازی با تنظیمات تأییدشده دریافت نشد.',adminNoChange:'پیش از تأیید، وضعیت متفاوتی برای دسترسی انتخاب کنید.',adminAccountSaved:'دسترسی مشتری به‌روزرسانی شد؛ هیچ رکورد یا اشتراکی حذف نشد.',adminChannelSaved:'تنظیمات کانال ثبت شد؛ انتشار خودکار فعال نشد.',display_name:'نام نمایشی',disabled:'دسترسی غیرفعال',tenant_id:'شناسه مشتری',role:'نقش',locale:'زبان',publication_mode:'حالت انتشار',time_zone:'منطقه زمانی',quiet_start:'آغاز ساعات سکوت',quiet_end:'پایان ساعات سکوت'},
 ckb:{'admin-users':'بەڕێوەبردنی دەستگەیشتنی کڕیاران','admin-channels':'بەڕێوەبردنی ڕێکخستنەکانی کەناڵ',adminUserNote:'تەنها دەستگەیشتنی هەژماری کڕیاری هەڵبژێردراو ناچالاک یان چالاک بکەرەوە. زانیارییەکان و کەناڵ و بەشداریکردنە کڕدراوەکان دەپارێزرێن؛ هیچ شتێک ناسڕدرێتەوە.',adminChannelNote:'تەنها ڕێکخستنەکانی کەناڵی هەڵبژێردراو دەگۆڕێن. بەشداریکردن و تۆمارەکان دەپارێزرێن. چالاککردنەوە کەناڵی پشتڕاستکراو و بەشداریکردنی چالاکی دەوێت. بڵاوکردنەوەی خۆکار یان ڕاستەوخۆ چالاک ناکرێت.',adminUserChoice:'هەژماری کڕیار',adminChannelChoice:'کەناڵ و کڕیار',adminDisabled:'دەستگەیشتنی ئەم کڕیارە ناچالاک بکە',adminConfirmDisable:'ناچالاککردنی دەستگەیشتنی ئەم هەژمارە پشتڕاست دەکەمەوە.',adminConfirmRestore:'چالاککردنەوەی دەستگەیشتنی ئەم هەژمارە پشتڕاست دەکەمەوە.',adminConfirmChannel:'ئەم ڕێکخستنانە تەنها بۆ کەناڵی هەڵبژێردراو پشتڕاست دەکەمەوە.',adminSelectionMissing:'هیچ تۆمارێکی ڕێپێدراو بە ڕێکخستنی پشتڕاستکراو وەرنەگیرا.',adminNoChange:'پێش پشتڕاستکردنەوە دۆخێکی جیاواز هەڵبژێرە.',adminAccountSaved:'دەستگەیشتن نوێ کرایەوە؛ هیچ تۆمار یان بەشداریکردنێک نەسڕایەوە.',adminChannelSaved:'ڕێکخستنەکانی کەناڵ تۆمار کران؛ بڵاوکردنەوەی خۆکار چالاک نەکرا.',display_name:'ناوی پیشاندان',disabled:'دەستگەیشتن ناچالاکە',tenant_id:'ناسنامەی کڕیار',role:'ڕۆڵ',locale:'زمان',publication_mode:'جۆری بڵاوکردنەوە',time_zone:'ناوچەی کات',quiet_start:'دەستپێکی کاتی بێدەنگی',quiet_end:'کۆتایی کاتی بێدەنگی'}
};
const monitorCopy={
 en:{monitorTitle:'API container monitoring',monitorScope:'Measured only inside the service API container and its cgroup. These are not total VPS or host metrics.',monitorScopeUnknown:'No confirmed API-container sample was returned.',sampledAt:'Sample time',unknownSample:'Unknown sample time',process:'API process',memory:'Container RAM (cgroup)',cpu:'Container CPU (cgroup)',rootFilesystem:'Container root filesystem',services:'Dependency health',uptimeSeconds:'Process uptime',rssBytes:'Resident memory',heapUsedBytes:'Heap used',heapTotalBytes:'Heap total',cpuUsedCores:'Process CPU usage',usedBytes:'RAM used',limitBytes:'RAM limit',usedPercent:'Used fraction',limitCores:'CPU quota',usedCores:'CPU usage',totalBytes:'Filesystem capacity',availableBytes:'Filesystem available',database:'PostgreSQL',redis:'Redis',worker:'Worker heartbeat',ready:'Ready',not_ready:'Not ready',stale:'Stale',missing:'Missing',invalid:'Invalid',unavailable:'Unavailable',ageSeconds:'Heartbeat age',monitorNoValue:'Unavailable or not measured yet',monitorAvailable:'Sample available',monitorUnavailable:'Sample unavailable',monitorCores:'cores',monitorSeconds:'seconds',monitorNote:'CPU rates need two samples; unavailable quota is not zero. Root filesystem capacity is not guaranteed VPS physical storage.'},
 fa:{monitorTitle:'پایش کانتینر سرویس',monitorScope:'اندازه‌گیری فقط در کانتینر سرویس API و cgroup آن انجام می‌شود؛ این مقادیر کل VPS یا سخت‌افزار میزبان نیستند.',monitorScopeUnknown:'نمونهٔ تأییدشدهٔ کانتینر API دریافت نشد.',sampledAt:'زمان نمونه‌گیری',unknownSample:'زمان نمونه‌گیری نامشخص',process:'پردازهٔ سرویس',memory:'حافظهٔ کانتینر (cgroup)',cpu:'پردازندهٔ کانتینر (cgroup)',rootFilesystem:'فایل‌سیستم ریشهٔ کانتینر',services:'سلامت سرویس‌های وابسته',uptimeSeconds:'زمان کارکرد پردازه',rssBytes:'حافظهٔ مقیم',heapUsedBytes:'حافظه پویا مصرف‌شده',heapTotalBytes:'کل حافظه پویا',cpuUsedCores:'مصرف پردازنده',usedBytes:'حافظهٔ مصرف‌شده',limitBytes:'سقف حافظه',usedPercent:'درصد مصرف',limitCores:'سهمیهٔ هسته پردازنده',usedCores:'مصرف پردازنده',totalBytes:'ظرفیت فایل‌سیستم',availableBytes:'فضای در دسترس',database:'پایگاه داده پستگرس',redis:'ردیس',worker:'ضربان پردازشگر',ready:'آماده',not_ready:'آماده نیست',stale:'قدیمی',missing:'مفقود',invalid:'نامعتبر',unavailable:'در دسترس نیست',ageSeconds:'عمر آخرین ضربان',monitorNoValue:'در دسترس نیست یا هنوز اندازه‌گیری نشده',monitorAvailable:'نمونه موجود است',monitorUnavailable:'نمونه در دسترس نیست',monitorCores:'هسته',monitorSeconds:'ثانیه',monitorNote:'محاسبهٔ نرخ CPU به دو نمونه نیاز دارد؛ سهمیهٔ نامشخص به معنی صفر نیست. ظرفیت فایل‌سیستم ریشه الزاماً فضای فیزیکی VPS نیست.'},
 ckb:{monitorTitle:'چاودێریی کۆنتەینەری API',monitorScope:'پێوانەکان تەنها لە ناو کۆنتەینەری API و cgroup ـی ئەودا وەرگیراون؛ ئاماری تەواوی VPS یان ئامێری سەرەکی نین.',monitorScopeUnknown:'هیچ نموونەیەکی پشتڕاستکراوی کۆنتەینەری API وەرنەگیرا.',sampledAt:'کاتی نموونەوەرگرتن',unknownSample:'کاتی نموونە نادیارە',process:'پرۆسەی API',memory:'بیرگەی کۆنتەینەر (cgroup)',cpu:'CPU ـی کۆنتەینەر (cgroup)',rootFilesystem:'سیستەمی فایلی ڕەگی کۆنتەینەر',services:'تەندروستیی خزمەتگوزارییە وابەستەکان',uptimeSeconds:'ماوەی کارکردنی پرۆسە',rssBytes:'بیرگەی نیشتەجێ',heapUsedBytes:'Heap بەکارهاتوو',heapTotalBytes:'کۆی Heap',cpuUsedCores:'بەکارهێنانی CPU ـی پرۆسە',usedBytes:'بیرگەی بەکارهاتوو',limitBytes:'سنووری بیرگە',usedPercent:'ڕێژەی بەکارهێنان',limitCores:'سنووری ناوکی CPU',usedCores:'بەکارهێنانی CPU',totalBytes:'قەبارەی سیستەمی فایل',availableBytes:'شوێنی بەردەست',database:'PostgreSQL',redis:'Redis',worker:'دڵەڕاوکێی Worker',ready:'ئامادە',not_ready:'ئامادە نییە',stale:'کۆن',missing:'ونبوو',invalid:'نادروست',unavailable:'بەردەست نییە',ageSeconds:'تەمەنی دوا دڵەڕاوکێ',monitorNoValue:'بەردەست نییە یان هێشتا نەپێوراوە',monitorAvailable:'نموونە بەردەستە',monitorUnavailable:'نموونە بەردەست نییە',monitorCores:'ناوک',monitorSeconds:'چرکە',monitorNote:'پێوانەی CPU دوو نموونە دەوێت؛ سنووری نادیار واتە سفر نییە. قەبارەی سیستەمی فایل هەموو قەبارەی فیزیکی VPS نییە.'}
};
const manualCopy={
 en:{'admin-subscriptions':'Grant / renew manually',manualNote:'Grant actual access without recording a payment. If another valid term exists, the selected current plan starts when it ends. Sales-inactive plans remain unavailable for purchase. Existing purchased limits do not change.',manualConfirm:'I authorize this real, complimentary subscription term for the selected customer.',manualCustomer:'Customer and workspace',manualPlan:'Current plan version',manualSaved:'Manual subscription recorded. No payment or revenue was created.',manualRetry:'Result unknown. Retry this exact request to avoid duplicate terms.',manual:'Manual grant',paid:'Paid',source:'Access source',reason:'Reason',customerId:'Customer ID',grantedBy:'Granted by',grantedAt:'Granted at',salesInactive:'Not for sale',salesActive:'Available for sale'},
 fa:{'admin-subscriptions':'فعال‌سازی یا تمدید دستی',manualNote:'اعطای دسترسی واقعی بدون ثبت پرداخت. اگر دوره معتبر دیگری وجود داشته باشد، پلن انتخابی پس از پایان آن آغاز می‌شود. پلن غیرفعال برای فروش همچنان قابل خرید نیست. شرایط خرید قبلی تغییر نمی‌کند.',manualConfirm:'اعطای این دوره اشتراک واقعی و بدون پرداخت به مشتری انتخاب‌شده را تأیید می‌کنم.',manualCustomer:'مشتری و فضای کاری',manualPlan:'نسخه فعلی پلن',manualSaved:'اشتراک دستی ثبت شد؛ هیچ پرداخت یا درآمدی ایجاد نشد.',manualRetry:'نتیجه نامشخص است. برای جلوگیری از اشتراک تکراری، همین درخواست را دوباره ارسال کنید.',manual:'اعطای دستی',paid:'پرداخت‌شده',source:'منشأ دسترسی',reason:'دلیل',customerId:'شناسه مشتری',grantedBy:'مدیر فعال‌کننده',grantedAt:'زمان فعال‌سازی',salesInactive:'غیرفعال برای فروش',salesActive:'فعال برای فروش'},
 ckb:{'admin-subscriptions':'چالاککردن یان نوێکردنەوە بە دەست',manualNote:'دەستگەیشتنی ڕاستەقینە بێ تۆمارکردنی پارەدان. ئەگەر ماوەیەکی چالاک هەبێت، پلانی هەڵبژێردراو دوای کۆتایی ئەو دەست پێ دەکات. پلانی ناچالاک بۆ فرۆشتن ناکڕدرێت. مەرجەکانی کڕینی پێشوو ناگۆڕێن.',manualConfirm:'ئەم بەشداریکردنە ڕاستەقینە و بێ پارەدانە بۆ کڕیاری هەڵبژێردراو پشتڕاست دەکەمەوە.',manualCustomer:'کڕیار و شوێنی کار',manualPlan:'وەشانی ئێستای پلان',manualSaved:'بەشداریکردن تۆمار کرا؛ هیچ پارەدان یان داهاتێک دروست نەکرا.',manualRetry:'ئەنجام نادیارە. بۆ ڕێگرتن لە دووبارەبوونەوە هەمان داوا بنێرەوە.',manual:'بەخشینی دەستی',paid:'پارەدراو',source:'سەرچاوەی دەستگەیشتن',reason:'هۆکار',customerId:'ناسنامەی کڕیار',grantedBy:'بەڕێوەبەری بەخشەر',grantedAt:'کاتی چالاککردن',salesInactive:'ناچالاک بۆ فرۆشتن',salesActive:'چالاک بۆ فرۆشتن'}
};
const proposalCopy={
 en:{'admin-subscription-proposals':'Manage staged proposals',proposalNote:'Staging only. Creating or approving a proposal does not activate, extend, start trials, revoke access, or create payments. Purchased terms remain immutable; there is no execution route.',proposalAction:'Proposal action',createProposal:'Create proposal',reviewProposal:'Review proposal',proposalKind:'Proposal type',extension:'Proposed extension',trial:'Proposed trial',grant:'Proposed grant',revoke:'Proposed revocation',proposalTenant:'Existing tenant ID (verified by server)',targetSubscription:'Purchased subscription',proposalPlan:'Active current plan version',durationDays:'Duration in days',reason:'Reason',customer_support:'Customer support',service_compensation:'Service compensation',trial_access:'Trial access',admin_grant:'Administrative grant',policy_violation:'Policy violation',other:'Other',proposalChoice:'Pending proposal',approve:'Approve for staging only',reject:'Reject',proposalConfirm:'I confirm recording this proposal in staging only.',proposalReviewConfirm:'I confirm this staged decision; it does not change subscription access.',proposalSaved:'Proposal recorded. Nothing has been activated.',proposalReviewed:'Decision recorded in staging only. No entitlement was changed.',proposalMissing:'No eligible real records were returned.',approved_staged:'Approved · staging only',proposed:'Proposed',executionEnabled:'Execution enabled',paidAmount:'Paid amount (XTR Stars)',proposalHistory:'Original purchased versions and actual payments are read-only.'},
 fa:{'admin-subscription-proposals':'مدیریت پیشنهادهای آزمایشی',proposalNote:'فقط محیط آزمایشی. ایجاد یا تأیید پیشنهاد باعث اعطا، تمدید، شروع دوره آزمایشی، لغو دسترسی یا پرداخت نمی‌شود. شرایط خرید قبلی تغییرناپذیر است و مسیر اجرای واقعی وجود ندارد.',proposalAction:'عملیات پیشنهاد',createProposal:'ایجاد پیشنهاد',reviewProposal:'بررسی پیشنهاد',proposalKind:'نوع پیشنهاد',extension:'پیشنهاد تمدید',trial:'پیشنهاد دوره آزمایشی',grant:'پیشنهاد اعطای اشتراک',revoke:'پیشنهاد لغو اشتراک',proposalTenant:'شناسه مشتری موجود (تأیید در سرور)',targetSubscription:'اشتراک خریداری‌شده',proposalPlan:'نسخه فعلی و فعال پلن',durationDays:'مدت (روز)',reason:'دلیل',customer_support:'پشتیبانی مشتری',service_compensation:'جبران خدمات',trial_access:'دسترسی آزمایشی',admin_grant:'اعطای مدیریتی',policy_violation:'نقض مقررات',other:'سایر',proposalChoice:'پیشنهاد در انتظار',approve:'تأیید فقط برای محیط آزمایشی',reject:'رد',proposalConfirm:'ثبت این پیشنهاد فقط در محیط آزمایشی را تأیید می‌کنم.',proposalReviewConfirm:'این تصمیم آزمایشی را تأیید می‌کنم؛ دسترسی اشتراک تغییر نمی‌کند.',proposalSaved:'پیشنهاد ثبت شد؛ هیچ چیز فعال نشده است.',proposalReviewed:'تصمیم فقط در محیط آزمایشی ثبت شد؛ هیچ دسترسی تغییر نکرد.',proposalMissing:'رکورد واقعی واجد شرایط دریافت نشد.',approved_staged:'تأییدشده · فقط آزمایشی',proposed:'پیشنهاد شده',executionEnabled:'اجرای واقعی فعال',paidAmount:'مبلغ پرداخت‌شده (XTR Stars)',proposalHistory:'نسخه‌های خریداری‌شده و مبالغ پرداخت واقعی فقط خواندنی هستند.'},
 ckb:{'admin-subscription-proposals':'بەڕێوەبردنی پێشنیارە تاقیکردنەوەییەکان',proposalNote:'تەنها تاقیکردنەوە. دروستکردن یان پەسەندکردنی پێشنیار بەشداریکردن چالاک ناکات، درێژی پێ نادات، پارەدان دروست ناکات و مۆڵەت هەڵناوەشێنێتەوە. مەرجەکانی کڕین ناگۆڕدرێن.',proposalAction:'کاری پێشنیار',createProposal:'دروستکردنی پێشنیار',reviewProposal:'پشکنینی پێشنیار',proposalKind:'جۆری پێشنیار',extension:'پێشنیاری درێژکردنەوە',trial:'پێشنیاری تاقیکردنەوە',grant:'پێشنیاری بەخشین',revoke:'پێشنیاری هەڵوەشاندنەوە',proposalTenant:'ناسنامەی کڕیاری هەبوو (پشکنینی سێرڤەر)',targetSubscription:'بەشداریکردنی کڕدراو',proposalPlan:'وەشانی چالاک و ئێستای پلان',durationDays:'ماوە (ڕۆژ)',reason:'هۆکار',customer_support:'پشتگیریی کڕیار',service_compensation:'قەرەبووکردنەوە',trial_access:'دەستگەیشتنی تاقیکردنەوە',admin_grant:'بەخشینی بەڕێوەبەر',policy_violation:'پێشێلکردنی ڕێسا',other:'دیکە',proposalChoice:'پێشنیاری چاوەڕوان',approve:'پەسەندکردن تەنها بۆ تاقیکردنەوە',reject:'ڕەتکردنەوە',proposalConfirm:'تۆمارکردنی ئەم پێشنیارە تەنها بۆ تاقیکردنەوە پشتڕاست دەکەمەوە.',proposalReviewConfirm:'بڕیاری تاقیکردنەوە پشتڕاست دەکەمەوە؛ دەستگەیشتن ناگۆڕێت.',proposalSaved:'پێشنیار تۆمار کرا؛ هیچ شتێک چالاک نەکرا.',proposalReviewed:'بڕیار تەنها بۆ تاقیکردنەوە تۆمار کرا؛ هیچ مۆڵەتێک نەگۆڕا.',proposalMissing:'هیچ تۆمارێکی شایستە وەرنەگیرا.',approved_staged:'پەسەندکراو · تەنها تاقیکردنەوە',proposed:'پێشنیارکراو',executionEnabled:'جێبەجێکردن چالاکە',paidAmount:'بڕی پارەدان (XTR Stars)',proposalHistory:'وەشانە کڕدراوەکان و پارەدانە ڕاستەقینەکان تەنها بۆ خوێندنەوەن.'}
};
const sourceYieldCopy={
 en:{'source-quality':'Inspect source yield / supply text',sourceQualityNote:'Observed fresh sample count and recency only, not a credibility or truth score. This view does not fetch external websites or Telegram history. Only current approved sources are shown.',qualityChannel:'Verified channel',sourceQualityEmpty:'No approved current sources returned for this channel.',freshCount:'Fresh samples',latestPublishedAt:'Latest publication',lastAttemptAt:'Last fetch attempt',sourceSuppliedNote:'Supply text you are authorized to use only. Direct approved Telegram/file/custom sources require rights beyond public reference. Existing revision, active subscription and freshness are rechecked on the server. Nothing is published or fetched externally.',sourceSuppliedChoice:'Approved direct source',sourceSuppliedText:'Authorized text (max 65,536 UTF-8 bytes)',sourceSuppliedPublished:'Original publication time (local time)',sourceSuppliedAttribution:'Attribution (max 200 characters)',sourceSuppliedConfirm:'I authorize this text sample and confirm its attribution and publication date.',sourceSuppliedSaved:'Text sample processed. No external fetch or post was sent.',inserted:'Inserted',duplicates:'Duplicates',skipped:'Skipped'},
 fa:{'source-quality':'بررسی بازده و ثبت متن منبع',sourceQualityNote:'فقط تعداد نمونه‌های تازه و زمان آخرین نمونه گزارش می‌شود؛ امتیاز اعتبار یا صحت خبر نیست. این نما هیچ وب‌سایت یا تاریخچه تلگرام را دریافت نمی‌کند. فقط منابع تأییدشدهٔ فعلی نمایش داده می‌شوند.',qualityChannel:'کانال تأییدشده',sourceQualityEmpty:'منبع تأییدشدهٔ فعالی برای این کانال دریافت نشد.',freshCount:'نمونه‌های تازه',latestPublishedAt:'آخرین انتشار',lastAttemptAt:'آخرین تلاش دریافت',sourceSuppliedNote:'فقط متن دارای مجوز را وارد کنید. منابع مستقیم تأییدشدهٔ تلگرام، فایل و سفارشی باید حق استفاده فراتر از ارجاع عمومی داشته باشند. نسخه، اشتراک فعال و تازگی دوباره در سرور بررسی می‌شوند؛ هیچ دریافت خارجی یا انتشاری انجام نمی‌شود.',sourceSuppliedChoice:'منبع مستقیم تأییدشده',sourceSuppliedText:'متن دارای مجوز (حداکثر ۶۵۵۳۶ بایت UTF-8)',sourceSuppliedPublished:'زمان انتشار اصلی (زمان محلی)',sourceSuppliedAttribution:'انتساب (حداکثر ۲۰۰ کاراکتر)',sourceSuppliedConfirm:'مجوز این نمونه و زمان انتشار و انتساب آن را تأیید می‌کنم.',sourceSuppliedSaved:'نمونه متن پردازش شد؛ هیچ دریافت خارجی یا پستی ارسال نشد.',inserted:'ثبت‌شده',duplicates:'تکراری',skipped:'ردشده'},
 ckb:{'source-quality':'پشکنینی بەرهەمی سەرچاوە و دەق',sourceQualityNote:'تەنها ژمارە و کاتی نموونە تازەکانە، نە پێوەری ڕاستی یان باوەڕپێکراوی. هیچ ماڵپەڕ یان مێژووی تێلێگرام ناهێنرێت. تەنها سەرچاوە پەسەندکراوەکانی ئێستا پیشان دەدرێن.',qualityChannel:'کەناڵی پشتڕاستکراو',sourceQualityEmpty:'هیچ سەرچاوەیەکی پەسەندکراو و چالاک وەرنەگیرا.',freshCount:'نموونە تازەکان',latestPublishedAt:'دوا بڵاوکردنەوە',lastAttemptAt:'دوا هەوڵی وەرگرتن',sourceSuppliedNote:'تەنها دەقی مۆڵەتپێدراو بنووسە. سەرچاوە ڕاستەوخۆ پەسەندکراوەکان دەبێت مافی بەکارهێنانیان هەبێت. وەشان و بەشداریکردن و تازەیی لە سێرڤەر دووبارە دەپشکنرێن. هیچ شتێک بڵاوناکرێتەوە یان لە دەرەوە ناهێنرێت.',sourceSuppliedChoice:'سەرچاوەی ڕاستەوخۆی پەسەندکراو',sourceSuppliedText:'دەقی مۆڵەتپێدراو (تا ٦٥٥٣٦ بایتی UTF-8)',sourceSuppliedPublished:'کاتی بڵاوکردنەوەی سەرەتایی (کاتی ناوخۆ)',sourceSuppliedAttribution:'ناوی سەرچاوە (تا ٢٠٠ کاراکتەر)',sourceSuppliedConfirm:'مۆڵەت و کاتی بڵاوکردنەوە و ناوی سەرچاوە پشتڕاست دەکەمەوە.',sourceSuppliedSaved:'نموونەی دەق پردازش کرا؛ هیچ پۆست یان وەرگرتنی دەرەکی نەکرا.',inserted:'تۆمارکراو',duplicates:'دووبارە',skipped:'تێپەڕێنراو'}
};
const setupReadinessCopy={
 en:{setupReadinessTitle:'Deployment readiness',setupReadinessIntro:'Owner setup checklist using server-reported evidence. These checks are independent; staged or ready checks are not a production certificate.',setupLive:'Live admission',setupProduction:'Production readiness',setupFalse:'Not enabled / certified',setupUnknown:'Not confirmed',setupReady:'Ready',setupMissing:'Missing',setupBlocked:'Blocked',setupStaged:'Staged only',setupUnavailable:'Unavailable',setupEmpty:'No readiness checks were returned by the server.',setupShortcuts:'Open setup controls',setupMediaTitle:'Media capability',setupMediaDisabled:'Media storage and upload are disabled. Secure storage and scanning must be verified before activation.',setupMediaUnknown:'Media capability is not confirmed. No upload is available.',setupMediaNoUpload:'This page has no upload or storage action.',includeMedia:'Include explicit media limits in this version',mediaLimitsNote:'Optional staging limits only. No defaults; enter each limit in bytes or asset count. Maximum file size is 32 MiB. Saving these limits does not enable uploads or storage.',maxFileBytes:'Maximum bytes per file',maxTenantBytes:'Maximum bytes per tenant',maxTenantAssets:'Maximum asset count per tenant'},
 fa:{setupReadinessTitle:'چک‌لیست آمادگی راه‌اندازی',setupReadinessIntro:'چک‌لیست اختصاصی مالک، بر اساس شواهد گزارش‌شده سرور. بررسی‌ها مستقل‌اند؛ وضعیت آماده یا آزمایشی به معنی تأیید تولید نیست.',setupLive:'پذیرش زنده',setupProduction:'آمادگی محیط تولید',setupFalse:'فعال یا تأیید نشده',setupUnknown:'تأیید نشده',setupReady:'آماده',setupMissing:'ناقص',setupBlocked:'مسدود',setupStaged:'فقط آزمایشی',setupUnavailable:'در دسترس نیست',setupEmpty:'هیچ بررسی آمادگی از سرور دریافت نشد.',setupShortcuts:'دسترسی به تنظیمات راه‌اندازی',setupMediaTitle:'قابلیت رسانه',setupMediaDisabled:'ذخیره‌سازی و بارگذاری رسانه غیرفعال است. ذخیره‌سازی امن و اسکن باید پیش از فعال‌سازی تأیید شوند.',setupMediaUnknown:'قابلیت رسانه تأیید نشده است؛ بارگذاری در دسترس نیست.',setupMediaNoUpload:'این صفحه هیچ عملیات بارگذاری یا ذخیره‌سازی ندارد.',includeMedia:'تعیین سقف صریح رسانه در نسخه پلن',mediaLimitsNote:'سقف‌های اختیاری فقط آزمایشی هستند. مقدار پیش‌فرض ندارند؛ هر سقف را به بایت یا تعداد فایل تعیین کنید. حداکثر حجم فایل ۳۲ MiB است. ثبت این سقف‌ها بارگذاری یا ذخیره‌سازی را فعال نمی‌کند.',maxFileBytes:'حداکثر بایت هر فایل',maxTenantBytes:'حداکثر بایت هر مشتری',maxTenantAssets:'حداکثر تعداد رسانه هر مشتری'},
 ckb:{setupReadinessTitle:'لیستی پشکنینی ئامادەیی دامەزراندن',setupReadinessIntro:'لیستی خاوەن بەپێی بەڵگەکانی سێرڤەر. پشکنینەکان سەربەخۆن؛ ئامادە یان تاقیکردنەوە بە مانای بڕوانامەی ڕاستەوخۆ نییە.',setupLive:'مۆڵەتی ڕاستەوخۆ',setupProduction:'ئامادەیی بەرهەمهێنان',setupFalse:'چالاک یان پشتڕاست نەکراوە',setupUnknown:'پشتڕاست نەکراوە',setupReady:'ئامادە',setupMissing:'کەمە',setupBlocked:'ڕاگیراوە',setupStaged:'تەنها تاقیکردنەوە',setupUnavailable:'بەردەست نییە',setupEmpty:'هیچ پشکنینێکی ئامادەیی لە سێرڤەر وەرنەگیرا.',setupShortcuts:'کردنەوەی ڕێکخستنەکان',setupMediaTitle:'توانای میدیا',setupMediaDisabled:'هەڵگرتن و بارکردنی میدیا ناچالاکە. هەڵگرتنی پارێزراو و پشکنین دەبێت پێش چالاککردن پشتڕاست بکرێنەوە.',setupMediaUnknown:'توانای میدیا پشتڕاست نەکراوە؛ بارکردن بەردەست نییە.',setupMediaNoUpload:'ئەم پەڕەیە هیچ کاری بارکردن یان هەڵگرتنی نییە.',includeMedia:'دیاریکردنی سنووری میدیا بۆ وەشانی پلان',mediaLimitsNote:'سنوورە دڵخوازەکان تەنها بۆ تاقیکردنەوەن. بەهای بنەڕەت نییە؛ سنوور بە بایت یان ژمارە دیاری بکە. زۆرترین قەبارەی فایل ٣٢ MiB ـە. تۆمارکردن بارکردن چالاک ناکات.',maxFileBytes:'زۆرترین بایتی هەر فایل',maxTenantBytes:'زۆرترین بایتی هەر کڕیار',maxTenantAssets:'زۆرترین ژمارەی میدیای هەر کڕیار'}
};
const setupLabels={
 en:{infrastructure:'Infrastructure',owner_mfa:'Owner MFA',customer_bot:'Independent customer bot',webhook_secret:'Dedicated webhook secret',commercial_credential:'Commercial AI credential',model_catalog:'Model catalog',plans:'Subscription plans',media_storage:'Media storage',payment_certification:'Payment certification',ai_certification:'AI certification',publication_certification:'Publication certification',source_refresh:'Source refresh',schedule_planning:'Calendar planning'},
 fa:{infrastructure:'زیرساخت',owner_mfa:'احراز هویت دومرحله‌ای مالک',customer_bot:'ربات مستقل مشتریان',webhook_secret:'رمز اختصاصی وب‌هوک',commercial_credential:'کلید تجاری هوش مصنوعی',model_catalog:'فهرست مدل‌ها',plans:'پلن‌های اشتراک',media_storage:'ذخیره‌سازی رسانه',payment_certification:'تأیید پرداخت',ai_certification:'تأیید هوش مصنوعی',publication_certification:'تأیید انتشار',source_refresh:'به‌روزرسانی منابع',schedule_planning:'برنامه‌ریزی تقویم'},
 ckb:{infrastructure:'ژێرخان',owner_mfa:'پشتڕاستکردنەوەی دوو هەنگاوی خاوەن',customer_bot:'بۆتی سەربەخۆی کڕیاران',webhook_secret:'نهێنیی تایبەتی وێبهووک',commercial_credential:'کلیلی بازرگانیی زیرەکی دەستکرد',model_catalog:'لیستی مۆدێلەکان',plans:'پلانەکانی بەشداریکردن',media_storage:'هەڵگرتنی میدیا',payment_certification:'پشتڕاستکردنەوەی پارەدان',ai_certification:'پشتڕاستکردنەوەی زیرەکی دەستکرد',publication_certification:'پشتڕاستکردنەوەی بڵاوکردنەوە',source_refresh:'نوێکردنەوەی سەرچاوەکان',schedule_planning:'پلاندانانی ڕۆژژمێر'}
};
const deliveryCopy={
 en:{other:'Other',deliveryTitle:'Confirmed delivery outcomes',deliveryNote:'Internal publication records only; not audience views, reactions or engagement. Uncertain delivery outcomes are tracked separately and never counted as confirmed sends.',deliveryUnavailable:'No confirmed delivery report was returned.',deliveryFilters:'Filter report',analytics:'Filter report',deliveryAllChannels:'All my channels',deliveryFrom:'From (local browser time)',deliveryTo:'To (local browser time)',deliveryTimezone:'Analysis time zone (IANA)',deliveryRange:'Maximum 90 days. Dates entered in local browser time are converted to UTC; the selected time zone groups hourly records.',deliveryHour:'By local hour',deliveryKind:'By post type',deliveryEmpty:'No grouped records were returned for this period.',deliverySent:'Confirmed sent',deliveryFailed:'Failed',deliveryUncertain:'Uncertain',deliveryRateLimited:'Rate limited',deliveryLatency:'Average confirmed-send latency',deliveryNoMetric:'Not measured',deliveryOpenReport:'Apply report filter',deliveryPeriod:'Report period',deliveryUnknown:'Unavailable'},
 fa:{other:'سایر',deliveryTitle:'نتایج تأییدشدهٔ ارسال',deliveryNote:'فقط رکوردهای داخلی انتشار؛ نه بازدید، واکنش یا تعامل مخاطب. ارسال‌های نامطمئن جداگانه ثبت می‌شوند و ارسال تأییدشده محسوب نمی‌شوند.',deliveryUnavailable:'گزارش تأییدشدهٔ ارسال دریافت نشد.',deliveryFilters:'فیلتر گزارش',analytics:'فیلتر گزارش',deliveryAllChannels:'همه کانال‌های من',deliveryFrom:'از (زمان محلی مرورگر)',deliveryTo:'تا (زمان محلی مرورگر)',deliveryTimezone:'منطقه زمانی تحلیل (IANA)',deliveryRange:'حداکثر ۹۰ روز. تاریخ‌های محلی مرورگر به UTC تبدیل می‌شوند؛ گروه‌بندی ساعات بر اساس منطقه زمانی انتخاب‌شده است.',deliveryHour:'بر اساس ساعت محلی',deliveryKind:'بر اساس نوع پست',deliveryEmpty:'در بازه انتخاب‌شده رکورد گروه‌بندی‌شده‌ای دریافت نشد.',deliverySent:'ارسال تأییدشده',deliveryFailed:'ناموفق',deliveryUncertain:'نامطمئن',deliveryRateLimited:'محدودیت نرخ ارسال',deliveryLatency:'میانگین تأخیر ارسال تأییدشده',deliveryNoMetric:'اندازه‌گیری نشده',deliveryOpenReport:'اعمال فیلتر گزارش',deliveryPeriod:'بازه گزارش',deliveryUnknown:'در دسترس نیست'},
 ckb:{other:'دیکە',deliveryTitle:'ئەنجامە پشتڕاستکراوەکانی ناردن',deliveryNote:'تەنها تۆمارە ناوخۆییەکانی بڵاوکردنەوە؛ نە بینین و کاردانەوە و چالاکیی بینەران. ناردنە نادیارەکان جیا تۆمار دەکرێن و بە ناردنی پشتڕاستکراو دانانرێن.',deliveryUnavailable:'هیچ ڕاپۆرتێکی پشتڕاستکراوی ناردن وەرنەگیرا.',deliveryFilters:'پاڵاوتنی ڕاپۆرت',analytics:'پاڵاوتنی ڕاپۆرت',deliveryAllChannels:'هەموو کەناڵەکانم',deliveryFrom:'لە (کاتی ناوخۆی وێبگەڕ)',deliveryTo:'تا (کاتی ناوخۆی وێبگەڕ)',deliveryTimezone:'ناوچەی کاتی شیکردنەوە (IANA)',deliveryRange:'زۆرترین ٩٠ ڕۆژ. کاتی ناوخۆ دەگۆڕدرێت بۆ UTC؛ گرووپکردنی کاتژمێر بەپێی ناوچەی کاتی هەڵبژێردراوە.',deliveryHour:'بەپێی کاتژمێری ناوخۆ',deliveryKind:'بەپێی جۆری پۆست',deliveryEmpty:'هیچ تۆمارێکی گرووپکراو بۆ ئەم ماوەیە وەرنەگیرا.',deliverySent:'ناردنی پشتڕاستکراو',deliveryFailed:'سەرنەکەوتوو',deliveryUncertain:'نادیار',deliveryRateLimited:'سنووری خێرایی ناردن',deliveryLatency:'تێکڕای دواکەوتنی ناردنی پشتڕاستکراو',deliveryNoMetric:'نەپێوراوە',deliveryOpenReport:'جێبەجێکردنی پاڵاوتن',deliveryPeriod:'ماوەی ڕاپۆرت',deliveryUnknown:'بەردەست نییە'}
};
const financeReportCopy={
 en:{financeReportTitle:'Exact-unit finance report',financeReportIntro:'Confirmed receipts and refunds in Telegram Stars, subscription counts as of the report time, and separate AI usage estimates from the internal ledger. No fiat conversion, MRR, profit, or external provider statement is inferred.',financeReportUnavailable:'No confirmed financial report was returned.',financeReportFilter:'Filter dates',financeReportExport:'Export actual ledger CSV',financeReportWindow:'Window (UTC), start inclusive and end exclusive',financeReportScope:'Tenant scope',financeReportAll:'All authorized tenants',financeReportFrom:'From (local browser time)',financeReportTo:'To (local browser time)',financeReportLimit:'Preview row limit (1–100)',financeReportRange:'Maximum 366 days. Dates are converted to UTC. CSV exports actual ledger events only; narrow the period if export is refused.',financeReport:'Filter report',confirmedReceiptCount:'Confirmed receipt count',confirmedReceivedXtr:'Confirmed Stars received (XTR)',confirmedRefundCount:'Confirmed refund count',confirmedRefundedXtr:'Confirmed Stars refunded (XTR)',netConfirmedXtr:'Net confirmed Stars movement (XTR)',receipts:'Confirmed Stars movement',subscriptions:'Purchased subscriptions as of report time',ai:'AI reservation cohort · internal ledger',chargedMicrousd:'Known metered charges (microUSD)',uncertainMicrousd:'Uncertain maximum exposure (microUSD)',reservedMicrousd:'Outstanding reserved maximum (microUSD)',chargedTokens:'Charged tokens',uncertainTokens:'Uncertain tokens',reservedTokens:'Reserved tokens',chargedCount:'Charged reservations',uncertainCount:'Uncertain reservations',reservedCount:'Outstanding reservations',releasedCount:'Released reservations',tenantCount:'Tenant count',active:'Active',expired:'Expired',scheduled:'Scheduled',revoked:'Revoked',refunded:'Refunded',inconsistent:'Inconsistent',financeAiNote:'Creation-time reservation cohort; uncertain and reserved maximums are not actual charges. MicroUSD and XTR are never combined.',financeLedger:'Actual receipt/refund ledger',financeLedgerTruncated:'Preview is limited; export or narrow the period.',financeLedgerUnknown:'Preview completeness is not confirmed.',financeLedgerEmpty:'No matching ledger events returned.',eventType:'Event',eventAt:'Event time',tenantId:'Tenant ID',orderId:'Order ID',planId:'Purchased plan',planVersionId:'Purchased version',planName:'Purchased plan name',amountXtr:'Signed amount (XTR)',receipt:'Receipt',refund:'Refund',financeExported:'CSV prepared.',financeExportFailed:'CSV could not be exported. Try a narrower period; no partial file was downloaded.'},
 fa:{financeReportTitle:'گزارش مالی با واحدهای دقیق',financeReportIntro:'دریافت‌ها و بازپرداخت‌های تأییدشده با Telegram Stars، تعداد اشتراک‌ها در زمان گزارش و مصرف مستقل هوش مصنوعی بر اساس دفتر داخلی. تبدیل ارزی، MRR، سود یا صورت‌حساب خارجی برآورد نمی‌شود.',financeReportUnavailable:'گزارش مالی تأییدشده دریافت نشد.',financeReportFilter:'فیلتر تاریخ',financeReportExport:'خروجی CSV دفتر واقعی',financeReportWindow:'بازه UTC؛ شامل شروع و بدون پایان',financeReportScope:'دامنه مشتری',financeReportAll:'همه مشتریان مجاز',financeReportFrom:'از (زمان محلی مرورگر)',financeReportTo:'تا (زمان محلی مرورگر)',financeReportLimit:'سقف ردیف پیش‌نمایش (۱ تا ۱۰۰)',financeReportRange:'حداکثر ۳۶۶ روز؛ تاریخ‌ها به UTC تبدیل می‌شوند. CSV فقط رویدادهای واقعی دفتر را دارد؛ در صورت رد خروجی، بازه را کوچک‌تر کنید.',financeReport:'فیلتر گزارش',confirmedReceiptCount:'تعداد دریافت‌های تأییدشده',confirmedReceivedXtr:'استارز دریافت‌شده (XTR)',confirmedRefundCount:'تعداد بازپرداخت‌های تأییدشده',confirmedRefundedXtr:'استارز بازپرداخت‌شده (XTR)',netConfirmedXtr:'خالص گردش تأییدشده (XTR)',receipts:'گردش تأییدشده استارز',subscriptions:'اشتراک‌های خریداری‌شده در زمان گزارش',ai:'رزروهای هوش مصنوعی · دفتر داخلی',chargedMicrousd:'هزینه اندازه‌گیری‌شده (microUSD)',uncertainMicrousd:'حداکثر مواجهه نامطمئن (microUSD)',reservedMicrousd:'حداکثر رزرو باقی‌مانده (microUSD)',chargedTokens:'توکن ثبت‌شده',uncertainTokens:'توکن نامطمئن',reservedTokens:'توکن رزروشده',chargedCount:'رزروهای هزینه‌شده',uncertainCount:'رزروهای نامطمئن',reservedCount:'رزروهای باز',releasedCount:'رزروهای آزادشده',tenantCount:'تعداد مشتریان',active:'فعال',expired:'منقضی',scheduled:'زمان‌بندی‌شده',revoked:'لغوشده',refunded:'بازپرداخت‌شده',inconsistent:'ناسازگار',financeAiNote:'گروه‌بندی بر اساس زمان ایجاد رزرو است؛ سقف نامطمئن و رزروشده هزینه قطعی نیستند. microUSD و XTR با هم جمع نمی‌شوند.',financeLedger:'دفتر رویدادهای واقعی دریافت و بازپرداخت',financeLedgerTruncated:'پیش‌نمایش محدود است؛ خروجی بگیرید یا بازه را کوچک‌تر کنید.',financeLedgerUnknown:'کامل‌بودن پیش‌نمایش تأیید نشده است.',financeLedgerEmpty:'رویداد منطبق دریافت نشد.',eventType:'رویداد',eventAt:'زمان رویداد',tenantId:'شناسه مشتری',orderId:'شناسه سفارش',planId:'پلن خریداری‌شده',planVersionId:'نسخه خریداری‌شده',planName:'نام پلن خریداری‌شده',amountXtr:'مبلغ علامت‌دار (XTR)',receipt:'دریافت',refund:'بازپرداخت',financeExported:'CSV آماده شد.',financeExportFailed:'خروجی CSV ناموفق بود. بازه کوتاه‌تر را امتحان کنید؛ فایل ناقص دریافت نشد.'},
 ckb:{financeReportTitle:'ڕاپۆرتی دارایی بە یەکەی ورد',financeReportIntro:'وەرگرتن و گەڕاندنەوەی پارەی پشتڕاستکراو بە Telegram Stars، ژمارەی بەشداریکردن و بەکارهێنانی جیاوازی زیرەکی دەستکرد لە تۆماری ناوخۆ. هیچ گۆڕینی دراو، MRR، قازانج یان وەسڵی دەرەکی دانانرێت.',financeReportUnavailable:'هیچ ڕاپۆرتێکی دارایی پشتڕاستکراو وەرنەگیرا.',financeReportFilter:'پاڵاوتنی بەروار',financeReportExport:'داگرتنی CSV ـی تۆماری ڕاستەقینە',financeReportWindow:'ماوەی UTC؛ دەستپێک دەگرێتەوە و کۆتایی نا',financeReportScope:'سنووری کڕیار',financeReportAll:'هەموو کڕیارە ڕێپێدراوەکان',financeReportFrom:'لە (کاتی ناوخۆی وێبگەڕ)',financeReportTo:'تا (کاتی ناوخۆی وێبگەڕ)',financeReportLimit:'سنووری ڕیزی پیشاندان (١ تا ١٠٠)',financeReportRange:'زۆرترین ٣٦٦ ڕۆژ؛ کاتەکان دەگۆڕدرێن بۆ UTC. CSV تەنها تۆمارە ڕاستەقینەکانە؛ ئەگەر ڕەت کرایەوە ماوەکە کورت بکەرەوە.',financeReport:'پاڵاوتنی ڕاپۆرت',confirmedReceiptCount:'ژمارەی وەرگرتنی پشتڕاستکراو',confirmedReceivedXtr:'ستارزی وەرگیراو (XTR)',confirmedRefundCount:'ژمارەی گەڕاندنەوەی پشتڕاستکراو',confirmedRefundedXtr:'ستارزی گەڕێنراوە (XTR)',netConfirmedXtr:'کۆی جوڵەی پشتڕاستکراو (XTR)',receipts:'جوڵەی پشتڕاستکراوی ستارز',subscriptions:'بەشداریکردنە کڕدراوەکان لە کاتی ڕاپۆرتدا',ai:'رزروەکانی زیرەکی دەستکرد · تۆماری ناوخۆ',chargedMicrousd:'خەرجی پێوراو (microUSD)',uncertainMicrousd:'زۆرترین خەرجی نادیار (microUSD)',reservedMicrousd:'زۆرترین رزروی ماوە (microUSD)',chargedTokens:'تۆکێنی تۆمارکراو',uncertainTokens:'تۆکێنی نادیار',reservedTokens:'تۆکێنی رزروکراو',chargedCount:'رزروە خەرجکراوەکان',uncertainCount:'رزروە نادیارەکان',reservedCount:'رزروە کراوەکان',releasedCount:'رزروە ئازادکراوەکان',tenantCount:'ژمارەی کڕیاران',active:'چالاک',expired:'بەسەرچوو',scheduled:'کات بۆ دیاریکراو',revoked:'هەڵوەشاوە',refunded:'پارە گەڕێنراوەتەوە',inconsistent:'ناهاوساز',financeAiNote:'گرووپکردن بەپێی کاتی دروستکردنی رزروە؛ سنووری نادیار و رزرو خەرجی قطعی نییە. microUSD و XTR کۆ ناکرێنەوە.',financeLedger:'تۆماری ڕاستەقینەی وەرگرتن و گەڕاندنەوە',financeLedgerTruncated:'پیشاندان سنووردارە؛ CSV بگرە یان ماوە کورت بکە.',financeLedgerUnknown:'تەواوی پیشاندان پشتڕاست نەکراوە.',financeLedgerEmpty:'هیچ تۆمارێکی گونجاو وەرنەگیرا.',eventType:'ڕووداو',eventAt:'کاتی ڕووداو',tenantId:'ناسنامەی کڕیار',orderId:'ناسنامەی داواکاری',planId:'پلانی کڕدراو',planVersionId:'وەشانی کڕدراو',planName:'ناوی پلانی کڕدراو',amountXtr:'بڕی نیشانەدار (XTR)',receipt:'وەرگرتن',refund:'گەڕاندنەوە',financeExported:'CSV ئامادەیە.',financeExportFailed:'CSV ئامادە نەکرا؛ ماوەی کورتتر تاقی بکەوە، فایلی ناتەواو دانەگیرا.'}
};
const plannerCopy={
 en:{'schedule-config':'Configure planning rule','admin-schedule-config':'Configure planning rule',plannerTitle:'Calendar planning only',plannerNote:'Proposed times are not approved posts, drafts, publishing jobs or quota reservations. No live publication, inference or external request starts. The server rechecks subscription, quiet hours, pause status and quota.',plannerDisabled:'Automatic persistent planning is disabled.',plannerUnknown:'Planning capability is not confirmed.',plannerPreview:'Preview proposed day',plannerDay:'Quota-calendar day',plannerTenant:'Select tenant',plannerRange:'Pick today through 31 future days in the fixed quota time zone.',plannerMissing:'No eligible verified channel configuration returned.',plannerPreviewUnavailable:'No confirmed proposal returned. Check subscription, fixed quota time zone, configuration and day.',plannerPreviewEmpty:'No proposed slots for this day.',plannerQuotaCap:'Plan daily quota',plannerUsedCount:'Quota already used / occupied',plannerSlotCount:'Proposed slots (not reservations)',plannerConfigNote:'Choose an actual verified channel. Cadence is per channel-local day (1–100); jitter is 0–120 eligible minute positions. First configuration permanently pins the tenant quota time zone. Saving does not create jobs.',plannerChoice:'Channel configuration',cadence:'Posts per channel-local day',jitterMinutes:'Jitter (eligible minute positions)',plannerEnabled:'Enable rule for preview only',quotaTimezone:'Fixed quota time zone (IANA)',plannerConfirm:'I confirm these planning-only settings and fixed time zone.',plannerSaved:'Planning rule recorded; no jobs or quota reservations created.',plannerSlots:'Proposed calendar slots'},
 fa:{'schedule-config':'تنظیم قانون برنامه‌ریزی','admin-schedule-config':'تنظیم قانون برنامه‌ریزی',plannerTitle:'فقط برنامه‌ریزی تقویم',plannerNote:'زمان‌های پیشنهادی، پست یا پیش‌نویس تأییدشده، وظیفه انتشار یا رزرو سهمیه نیستند. انتشار زنده، هوش مصنوعی یا درخواست خارجی آغاز نمی‌شود. اشتراک، ساعات سکوت، توقف و سهمیه در سرور بررسی می‌شوند.',plannerDisabled:'برنامه‌ریزی پایدار خودکار غیرفعال است.',plannerUnknown:'قابلیت برنامه‌ریزی تأیید نشده است.',plannerPreview:'پیش‌نمایش روز پیشنهادی',plannerDay:'روز تقویم سهمیه',plannerTenant:'انتخاب مشتری',plannerRange:'یک روز از امروز تا ۳۱ روز آینده بر اساس منطقه زمانی ثابت سهمیه انتخاب کنید.',plannerMissing:'تنظیمات کانال تأییدشدهٔ واجد شرایط دریافت نشد.',plannerPreviewUnavailable:'پیشنهاد تأییدشده دریافت نشد. اشتراک، منطقه زمانی ثابت، تنظیمات و روز را بررسی کنید.',plannerPreviewEmpty:'هیچ زمان پیشنهادی برای این روز وجود ندارد.',plannerQuotaCap:'سقف روزانه پلن',plannerUsedCount:'سهمیه مصرف‌شده یا اشغال‌شده',plannerSlotCount:'زمان‌های پیشنهادی (بدون رزرو)',plannerConfigNote:'کانال تأییدشده واقعی را انتخاب کنید. تعداد پست برای روز محلی کانال (۱ تا ۱۰۰) است. تغییر زمان صفر تا ۱۲۰ موقعیت دقیقه مجاز است. منطقه زمانی سهمیه مشتری در اولین تنظیم ثابت می‌شود. ثبت، وظیفه انتشار ایجاد نمی‌کند.',plannerChoice:'تنظیمات کانال',cadence:'پست در روز محلی کانال',jitterMinutes:'تغییر زمان (موقعیت دقیقه مجاز)',plannerEnabled:'فعال‌کردن قانون فقط برای پیش‌نمایش',quotaTimezone:'منطقه زمانی ثابت سهمیه (IANA)',plannerConfirm:'تنظیمات صرفاً آزمایشی و منطقه زمانی ثابت سهمیه را تأیید می‌کنم.',plannerSaved:'قانون برنامه‌ریزی ثبت شد؛ هیچ وظیفه انتشار یا رزرو سهمیه ایجاد نشد.',plannerSlots:'زمان‌های پیشنهادی تقویم'},
 ckb:{'schedule-config':'ڕێکخستنی یاسای پلاندانان','admin-schedule-config':'ڕێکخستنی یاسای پلاندانان',plannerTitle:'تەنها پلاندانانی ڕۆژژمێر',plannerNote:'ئەم کاتانە پێشنیارن، نە پۆست یان ڕەشنووسی پەسەندکراو یان کاری بڵاوکردنەوە یان رزروی سنوور. بڵاوکردنەوەی ڕاستەوخۆ و زیرەکی دەستکرد و داواکاریی دەرەکی دەست پێ ناکەن.',plannerDisabled:'پلاندانانی بەردەوام و خۆکار ناچالاکە.',plannerUnknown:'توانای پلاندانان پشتڕاست نەکراوە.',plannerPreview:'پێشبینیی ڕۆژی پێشنیارکراو',plannerDay:'ڕۆژی ڕۆژژمێری سنوور',plannerTenant:'کڕیار هەڵبژێرە',plannerRange:'ڕۆژێک لە ئەمڕۆ تا ٣١ ڕۆژی داهاتوو بە کاتی ناوچەی جێگیری سنوور هەڵبژێرە.',plannerMissing:'هیچ ڕێکخستنێکی کەناڵی پشتڕاستکراو وەرنەگیرا.',plannerPreviewUnavailable:'هیچ پێشنیارێکی پشتڕاستکراو وەرنەگیرا. بەشداریکردن و کات و ڕێکخستنەکان بپشکنە.',plannerPreviewEmpty:'هیچ کاتێکی پێشنیارکراو بۆ ئەم ڕۆژە نییە.',plannerQuotaCap:'سنووری ڕۆژانەی پلان',plannerUsedCount:'سنووری بەکارهاتوو',plannerSlotCount:'کاتە پێشنیارکراوەکان (نە رزرو)',plannerConfigNote:'کەناڵێکی پشتڕاستکراو هەڵبژێرە. ژمارەی پۆست بۆ ڕۆژی ناوخۆی کەناڵە (١ تا ١٠٠). گۆڕینی کات تا ١٢٠ خولەکی ڕێپێدراو. ناوچەی کاتی سنوور لە یەکەم ڕێکخستندا جێگیر دەکرێت؛ هیچ کاری بڵاوکردنەوە دروست ناکرێت.',plannerChoice:'ڕێکخستنی کەناڵ',cadence:'پۆست لە ڕۆژی ناوخۆی کەناڵ',jitterMinutes:'گۆڕینی کات (خولەکی ڕێپێدراو)',plannerEnabled:'چالاککردنی یاسا تەنها بۆ پێشبینی',quotaTimezone:'ناوچەی کاتی جێگیری سنوور (IANA)',plannerConfirm:'ڕێکخستنی تاقیکردنەوە و ناوچەی کاتی جێگیری سنوور پشتڕاست دەکەمەوە.',plannerSaved:'یاسا تۆمار کرا؛ هیچ کاری بڵاوکردنەوە یان رزرو دروست نەکرا.',plannerSlots:'کاتە پێشنیارکراوەکانی ڕۆژژمێر'}
};
const ownerSetupCopy={
 en:{ownerSetupTitle:'Guided owner setup',ownerSetupIntro:'Complete the configuration steps in this order, then review the certification gates below. Configuration is staging only; none of these steps enables live operations.',ownerSetupNext:'Recommended next configuration step',ownerSetupReview:'Review staged setup and independent certification gates',ownerSetupInfrastructure:'1 · Verify infrastructure and owner access',ownerSetupInfrastructureDetail:'Database, Redis and worker heartbeat should be ready. Review container monitoring if a service is blocked. Owner access remains protected by MFA.',ownerSetupBot:'2 · Configure the independent customer bot',ownerSetupBotDetail:'Use an already-authorized separate customer bot, not the current editorial bot. Paste its token only into the protected bot configuration form. The dedicated webhook secret is configured separately on the server; readiness checks are observational and do not register webhooks.',ownerSetupCredential:'3 · Configure dedicated commercial AI',ownerSetupCredentialDetail:'Use a dedicated FreeModel API secret in the protected credential form, never a shared editorial secret or a chat message. Set model IDs and verified unit prices in the catalog; saving runs no inference.',ownerSetupPlans:'4 · Configure priced plan versions',ownerSetupPlansDetail:'Choose the billing method, explicit price, duration, channel count, post limits and optional AI/media caps. Manage toman prices separately under BluePal. Plan activation only lists staged offers; existing purchased terms are immutable and checkout is not enabled.',ownerSetupCertification:'5 · Review remaining certification gates',ownerSetupCertificationDetail:'Media storage, payment, AI, publication and source collection require separate certification and authorization. Staged approval and healthy container checks do not certify production. No live gate can be enabled here.',ownerSetupOpen:'Open settings',ownerSetupMissing:'No confirmed status',ownerSetupGuard:'Never paste bot tokens or API secrets into chat or public forms. Use only the protected, authenticated form for that specific credential. If creation of a bot is denied by Telegram, use the official support route; do not bypass the restriction.'},
 fa:{ownerSetupTitle:'راهنمای راه‌اندازی مالک',ownerSetupIntro:'تنظیمات را به ترتیب انجام دهید و سپس موانع تأیید را بررسی کنید. تمام تنظیمات صرفاً آزمایشی‌اند و هیچ عملیات زنده‌ای را فعال نمی‌کنند.',ownerSetupNext:'مرحلهٔ پیشنهادی بعدی',ownerSetupReview:'بررسی تنظیمات آزمایشی و تأییدهای مستقل',ownerSetupInfrastructure:'۱ · بررسی زیرساخت و دسترسی مالک',ownerSetupInfrastructureDetail:'PostgreSQL، Redis و ضربان پردازشگر باید آماده باشند. اگر سرویسی مسدود یا نامشخص است، پایش کانتینر را بررسی کنید. ورود مالک با احراز هویت دومرحله‌ای محافظت می‌شود.',ownerSetupBot:'۲ · تنظیم ربات مستقل مشتریان',ownerSetupBotDetail:'از ربات مستقل دارای مجوز مدیریت استفاده کنید، نه ربات تحریریه فعلی. توکن را تنها در فرم امن تنظیم ربات وارد کنید. رمز اختصاصی وب‌هوک جداگانه روی سرور تنظیم می‌شود؛ بررسی آمادگی فقط خواندنی است و وب‌هوک ثبت نمی‌کند.',ownerSetupCredential:'۳ · تنظیم هوش مصنوعی تجاری اختصاصی',ownerSetupCredentialDetail:'کلید اختصاصی FreeModel را فقط در فرم امن وارد کنید؛ از کلید مشترک تحریریه یا ارسال در گفتگو خودداری کنید. شناسه مدل‌ها و قیمت واحد تأییدشده را در فهرست ثبت کنید؛ ذخیره هیچ پردازشی اجرا نمی‌کند.',ownerSetupPlans:'۴ · تنظیم نسخه‌های قیمت‌دار پلن',ownerSetupPlansDetail:'قیمت Stars، مدت، تعداد کانال، سقف پست و در صورت نیاز سقف هوش مصنوعی و رسانه را صریحاً تعیین کنید. فعال‌کردن پلن فقط آن را در فهرست آزمایشی قرار می‌دهد؛ شرایط خریدهای قبلی محفوظ است و پرداخت فعال نمی‌شود.',ownerSetupCertification:'۵ · بررسی موانع باقی‌ماندهٔ تأیید',ownerSetupCertificationDetail:'ذخیره‌سازی امن رسانه، پرداخت، هوش مصنوعی، انتشار و دریافت منابع هرکدام به تأیید و مجوز جداگانه نیاز دارند. تأیید آزمایشی و سلامت کانتینر به معنی آماده بودن محیط تولید نیست. هیچ قابلیت زنده‌ای از اینجا فعال نمی‌شود.',ownerSetupOpen:'بازکردن تنظیمات',ownerSetupMissing:'وضعیت تأیید نشده',ownerSetupGuard:'توکن ربات و کلید API را در گفتگو یا فرم عمومی وارد نکنید. فقط از فرم امن و احرازشده همان کلید استفاده کنید. اگر تلگرام ساخت ربات را رد کرده، از پشتیبانی رسمی اقدام کنید و محدودیت را دور نزنید.'},
 ckb:{ownerSetupTitle:'ڕێنمایی دامەزراندنی خاوەن',ownerSetupIntro:'ڕێکخستنەکان بە ڕیز ئەنجام بدە، پاشان هەنگاوەکانی پشتڕاستکردنەوە بپشکنە. هەموو ڕێکخستنەکان تەنها تاقیکردنەوەن و هیچ کاری ڕاستەوخۆ چالاک ناکەن.',ownerSetupNext:'هەنگاوی پێشنیارکراوی دواتر',ownerSetupReview:'پشکنینی ڕێکخستنە تاقیکردنەوەییەکان',ownerSetupInfrastructure:'١ · پشکنینی ژێرخان و دەستگەیشتنی خاوەن',ownerSetupInfrastructureDetail:'PostgreSQL و Redis و دڵەڕاوکێی Worker دەبێت ئامادە بن. ئەگەر خزمەتگوزارییەک ڕاگیراوە، چاودێریی کۆنتەینەر بپشکنە. دەستگەیشتنی خاوەن بە دوو هەنگاو دەپارێزرێت.',ownerSetupBot:'٢ · ڕێکخستنی بۆتی سەربەخۆی کڕیاران',ownerSetupBotDetail:'بۆتێکی سەربەخۆی مۆڵەتپێدراو بەکاربهێنە، نە بۆتی ناوەڕۆکی ئێستا. تۆکێن تەنها لە فۆڕمی پارێزراوی بۆت دابنێ. نهێنیی وێبهووک جیاوازە و لە سێرڤەر دیاری دەکرێت؛ پشکنینەکان تەنها بۆ خوێندنەوەن.',ownerSetupCredential:'٣ · ڕێکخستنی زیرەکی دەستکردی بازرگانی',ownerSetupCredentialDetail:'کلیلی تایبەتی FreeModel تەنها لە فۆڕمی پارێزراو دابنێ، نە کلیلی هاوبەش یان پەیامی گفتوگۆ. ناسنامەی مۆدێل و نرخی پشتڕاستکراو تۆمار بکە؛ تۆمارکردن هیچ پردازشێک ناکات.',ownerSetupPlans:'٤ · ڕێکخستنی وەشانە نرخدارەکانی پلان',ownerSetupPlansDetail:'نرخی Stars و ماوە و ژمارەی کەناڵ و پۆست و سنووری زیرەکی دەستکرد و میدیا دیاری بکە. چالاککردنی پلان تەنها لیستی تاقیکردنەوەیە؛ مەرجەکانی کڕینە پێشووەکان دەپارێزرێن و پارەدان چالاک ناکرێت.',ownerSetupCertification:'٥ · پشکنینی پشتڕاستکردنەوەکانی ماوە',ownerSetupCertificationDetail:'میدیا و پارەدان و زیرەکی دەستکرد و بڵاوکردنەوە و سەرچاوە جیاواز پشتڕاستکردنەوە و مۆڵەت دەوێت. پەسەندکردنی تاقیکردنەوە بە مانای بەرهەمهێنانی ڕاستەوخۆ نییە.',ownerSetupOpen:'کردنەوەی ڕێکخستنەکان',ownerSetupMissing:'دۆخ پشتڕاست نەکراوە',ownerSetupGuard:'تۆکێنی بۆت و کلیلی API لە گفتوگۆ یان فۆڕمی گشتی دانەمەزرێنە. تەنها فۆڕمی پارێزراوی هەمان کلیل بەکاربهێنە. ئەگەر تێلێگرام ڕەتی کردەوە پشتگیریی فەرمی بەکاربهێنە و سنوور تێپەڕ مەکە.'}
};
const ownerSetupSteps=[
 {key:'ownerSetupInfrastructure',detail:'ownerSetupInfrastructureDetail',checks:['infrastructure','owner_mfa'],sections:['admin-monitoring','admin-system']},
 {key:'ownerSetupBot',detail:'ownerSetupBotDetail',checks:['customer_bot','webhook_secret'],sections:['admin-bot','admin-bot-health']},
 {key:'ownerSetupCredential',detail:'ownerSetupCredentialDetail',checks:['commercial_credential','model_catalog'],sections:['admin-provider-credential','admin-provider-catalog','admin-providers','admin-ai-runtime']},
 {key:'ownerSetupPlans',detail:'ownerSetupPlansDetail',checks:['plans'],sections:['admin-plans','admin-plan-versions']},
 {key:'ownerSetupCertification',detail:'ownerSetupCertificationDetail',checks:['media_storage','payment_certification','ai_certification','publication_certification','source_refresh','schedule_planning'],sections:['admin-readiness','admin-system']}
];
export function ownerSetupGuide(items){
 const byKey=new Map((Array.isArray(items)?items:[]).filter(r=>r&&readinessKeys.includes(r.key)&&setupStates.includes(r.state)).map(r=>[r.key,r]));
 const steps=ownerSetupSteps.map(step=>({...step,checks:step.checks.map(key=>({key,state:byKey.get(key)?.state??null}))}));
 const next=steps.slice(0,4).find(step=>step.checks.some(c=>c.state===null||['missing','blocked','unavailable'].includes(c.state)))??steps.at(-1);
 return {steps,nextKey:next.key};
}
const noticeCopy={
 en:{'notification-preferences':'Change preferences',noticeTitle:'In-app notification preferences',noticeIntro:'These preferences affect notices inside your workspace only. Support notices cannot be disabled. External delivery through Telegram, email or other services is not enabled.',noticeSubscriptionExpiry:'Subscription expiry reminders',noticeQuotaUsage:'Quota warnings',noticePaymentEvents:'Payment and refund notices',noticeSupport:'Support notices (required)',noticeExternal:'External delivery',noticeEnabled:'Enabled',noticeDisabled:'Disabled',noticeUnavailable:'Not confirmed',noticeNoPrefs:'No editable confirmed preferences were returned.',noticeSaved:'Notification preferences saved.',noticeUnread:'Unread notices (server reported)',noticeTruncated:'List preview is limited.',subscription_expiring:'Subscription expiry approaching',subscription_expired:'Subscription expired',quota_near:'Quota nearing limit',quota_exhausted:'Quota exhausted',payment_confirmed:'Payment confirmed',payment_refunded:'Payment refunded',endsAt:'Subscription ends',quotaDay:'Quota day',cap:'Quota cap',published:'Confirmed published',uncertain:'Uncertain',pending:'Pending',used:'Occupied quota',amountXtr:'Amount (XTR Stars)',amountToman:'Amount (toman)',eventAt:'Event time',noticeFinanceRestricted:'Financial notices are available only to the account owner.'},
 fa:{'notification-preferences':'ویرایش ترجیحات اعلان',noticeTitle:'ترجیحات اعلان‌های داخل سرویس',noticeIntro:'این تنظیمات فقط بر اعلان‌های داخل فضای کاری اثر دارند. اعلان پشتیبانی قابل غیرفعال‌کردن نیست. ارسال خارجی از طریق تلگرام، ایمیل یا سایر سرویس‌ها فعال نیست.',noticeSubscriptionExpiry:'یادآوری پایان اشتراک',noticeQuotaUsage:'هشدارهای سهمیه',noticePaymentEvents:'اعلان پرداخت و بازپرداخت',noticeSupport:'اعلان پشتیبانی (الزامی)',noticeExternal:'ارسال خارجی',noticeEnabled:'فعال',noticeDisabled:'غیرفعال',noticeUnavailable:'تأیید نشده',noticeNoPrefs:'ترجیحات تأییدشدهٔ قابل ویرایش دریافت نشد.',noticeSaved:'ترجیحات اعلان ذخیره شد.',noticeUnread:'اعلان‌های خوانده‌نشده (گزارش سرور)',noticeTruncated:'پیش‌نمایش فهرست محدود است.',subscription_expiring:'نزدیک‌شدن پایان اشتراک',subscription_expired:'اشتراک منقضی شد',quota_near:'نزدیک‌شدن به سقف سهمیه',quota_exhausted:'سهمیه تمام شد',payment_confirmed:'پرداخت تأیید شد',payment_refunded:'بازپرداخت تأیید شد',endsAt:'پایان اشتراک',quotaDay:'روز سهمیه',cap:'سقف سهمیه',published:'انتشار تأییدشده',uncertain:'نامطمئن',pending:'در انتظار',used:'سهمیه اشغال‌شده',amountXtr:'مبلغ (XTR Stars)',amountToman:'مبلغ (تومان)',eventAt:'زمان رویداد',noticeFinanceRestricted:'اعلان‌های مالی فقط برای مالک حساب در دسترس هستند.'},
 ckb:{'notification-preferences':'گۆڕینی حەزەکانی ئاگادارکردنەوە',noticeTitle:'حەزەکانی ئاگادارکردنەوەی ناوخۆ',noticeIntro:'ئەم ڕێکخستنانە تەنها ئاگادارکردنەوەکانی شوێنی کار دەگۆڕن. ئاگادارکردنەوەی پشتگیری ناچالاک ناکرێت. ناردنی دەرەکی بە تێلێگرام یان ئیمەیڵ چالاک نییە.',noticeSubscriptionExpiry:'بیرهێنانەوەی بەسەرچوونی بەشداریکردن',noticeQuotaUsage:'ئاگادارکردنەوەی سنوور',noticePaymentEvents:'ئاگادارکردنەوەی پارەدان و گەڕاندنەوە',noticeSupport:'ئاگادارکردنەوەی پشتگیری (پێویست)',noticeExternal:'ناردنی دەرەکی',noticeEnabled:'چالاک',noticeDisabled:'ناچالاک',noticeUnavailable:'پشتڕاست نەکراوە',noticeNoPrefs:'هیچ حەزێکی پشتڕاستکراوی دەستکاریکراو وەرنەگیرا.',noticeSaved:'حەزەکانی ئاگادارکردنەوە تۆمار کران.',noticeUnread:'ئاگادارکردنەوە نەخوێندراوەکان (ڕاپۆرتی سێرڤەر)',noticeTruncated:'پیشاندانی لیست سنووردارە.',subscription_expiring:'نزیکبوونی بەسەرچوونی بەشداریکردن',subscription_expired:'بەشداریکردن بەسەرچوو',quota_near:'نزیکبوونەوە لە سنوور',quota_exhausted:'سنوور تەواو بوو',payment_confirmed:'پارەدان پشتڕاست کراوە',payment_refunded:'گەڕاندنەوەی پارە پشتڕاست کراوە',endsAt:'کۆتایی بەشداریکردن',quotaDay:'ڕۆژی سنوور',cap:'سنوور',published:'بڵاوکردنەوەی پشتڕاستکراو',uncertain:'نادیار',pending:'چاوەڕوان',used:'سنووری گیراو',amountXtr:'بڕ (XTR Stars)',amountToman:'بڕ (تمەن)',eventAt:'کاتی ڕووداو',noticeFinanceRestricted:'ئاگادارکردنەوەی دارایی تەنها بۆ خاوەنی هەژمارە.'}
};
const providerInspectionCopy={
 en:{'admin-provider-catalog':'Inspect official model list',providerInspectTitle:'Read-only FreeModel catalog inspection',providerInspectNote:'An explicit inspection reads the official FreeModel /v1/models endpoint using the current dedicated credential with models:read access. Only sanitized catalog metadata is stored for readiness; no inference, paid request or model activation is performed.',providerInspectMissing:'No configured dedicated credential with a confirmed current revision. First open the protected credential settings.',providerInspectConfirm:'I authorize reading the official FreeModel model list now, without inference or automatic activation.',providerInspectObserved:'Provider list observed',providerInspectUnverified:'Model inference is NOT verified.',providerInspectPrices:'Official listed input/output prices in microUSD per million tokens, if returned. They are not confirmed actual charges, provider statements, plan prices or net costs. Missing prices remain unavailable.',providerInspectEmpty:'No verified model metadata returned.',providerInspectLimited:'The model list preview is limited.',providerInspectSaved:'Official list received. No model was saved or enabled.',providerInspectFailed:'Inspection was unavailable or credential revision changed. Review credential and try again explicitly.',providerInspectModelId:'Model ID',providerInspectContext:'Context window',providerInspectType:'Type',providerInspectCapabilities:'Capabilities',providerInspectInput:'Listed input (microUSD / million tokens)',providerInspectOutput:'Listed output (microUSD / million tokens)'},
 fa:{'admin-provider-catalog':'مشاهده فهرست رسمی مدل‌ها',providerInspectTitle:'بررسی فقط خواندنی فهرست FreeModel',providerInspectNote:'بررسی با تأیید صریح، فهرست رسمی /v1/models را با کلید اختصاصی فعلی و دسترسی models:read دریافت می‌کند. فقط داده‌های پالایش‌شده فهرست برای آمادگی ذخیره می‌شوند؛ هیچ پردازش پولی یا فعال‌سازی مدل انجام نمی‌شود.',providerInspectMissing:'کلید اختصاصی تنظیم‌شده با نسخه تأییدشده در دسترس نیست؛ ابتدا فرم امن تنظیم کلید را باز کنید.',providerInspectConfirm:'دریافت فقط خواندنی فهرست رسمی FreeModel را اکنون تأیید می‌کنم؛ بدون پردازش یا فعال‌سازی خودکار.',providerInspectObserved:'زمان دریافت فهرست ارائه‌دهنده',providerInspectUnverified:'عملکرد پردازش مدل تأیید نشده است.',providerInspectPrices:'قیمت رسمی اعلام‌شده ورودی و خروجی بر حسب microUSD به ازای یک میلیون توکن، در صورت دریافت. این مقادیر هزینه واقعی، صورت‌حساب ارائه‌دهنده، قیمت پلن یا سود خالص نیستند. قیمت ناموجود، نامشخص باقی می‌ماند.',providerInspectEmpty:'اطلاعات تأییدشده‌ای از مدل‌ها دریافت نشد.',providerInspectLimited:'پیش‌نمایش فهرست مدل‌ها محدود است.',providerInspectSaved:'فهرست رسمی دریافت شد؛ هیچ مدلی ذخیره یا فعال نشد.',providerInspectFailed:'بررسی در دسترس نبود یا نسخه کلید تغییر کرد؛ کلید را بررسی کنید و دوباره با تأیید صریح اقدام کنید.',providerInspectModelId:'شناسه مدل',providerInspectContext:'پنجره زمینه',providerInspectType:'نوع مدل',providerInspectCapabilities:'قابلیت‌ها',providerInspectInput:'قیمت ورودی (microUSD / یک میلیون توکن)',providerInspectOutput:'قیمت خروجی (microUSD / یک میلیون توکن)'},
 ckb:{'admin-provider-catalog':'پشکنینی لیستی فەرمی مۆدێلەکان',providerInspectTitle:'پشکنینی تەنها خوێندنەوەی لیستی FreeModel',providerInspectNote:'بە پشتڕاستکردنەوەی ڕوون لیستی فەرمی /v1/models بە کلیلی تایبەت و مۆڵەتی models:read دەخوێندرێتەوە. تەنها زانیاریی پالێوراو بۆ ئامادەیی تۆمار دەکرێت؛ هیچ پردازشی پارەیی یان چالاککردن ناکرێت.',providerInspectMissing:'کلیلی تایبەت بە وەشانی پشتڕاستکراو بەردەست نییە؛ سەرەتا فۆڕمی پارێزراوی کلیل بکەرەوە.',providerInspectConfirm:'ئێستا خوێندنەوەی لیستی فەرمی FreeModel پشتڕاست دەکەمەوە، بێ پردازش و چالاککردنی خۆکار.',providerInspectObserved:'کاتی وەرگرتنی لیستی دابینکەر',providerInspectUnverified:'پردازشی مۆدێل پشتڕاست نەکراوە.',providerInspectPrices:'نرخی فەرمی هاتنەژوورەوە و دەرچوون بە microUSD بۆ ملیۆن تۆکێن، ئەگەر وەرگیرابێت. خەرجی ڕاستەقینە یان وەسڵی دابینکەر یان نرخی پلان نین. نرخی ونبوو نادیار دەمێنێتەوە.',providerInspectEmpty:'هیچ زانیارییەکی پشتڕاستکراوی مۆدێل وەرنەگیرا.',providerInspectLimited:'پیشاندانی لیستی مۆدێل سنووردارە.',providerInspectSaved:'لیستی فەرمی وەرگیرا؛ هیچ مۆدێلێک تۆمار یان چالاک نەکرا.',providerInspectFailed:'پشکنین بەردەست نەبوو یان وەشانی کلیل گۆڕا؛ کلیل بپشکنە و بە ڕوونی پشتڕاست بکەرەوە.',providerInspectModelId:'ناسنامەی مۆدێل',providerInspectContext:'پەنجەرەی چوارچێوە',providerInspectType:'جۆری مۆدێل',providerInspectCapabilities:'تواناکان',providerInspectInput:'نرخی هاتنەژوورەوە (microUSD / ملیۆن تۆکێن)',providerInspectOutput:'نرخی دەرچوون (microUSD / ملیۆن تۆکێن)'}
};
const bluepalPlanCopy={en:{stars_enabled:'Telegram Stars enabled',starsEnabled:'Offer this plan for Telegram Stars too',webOnlyPlanNote:'Uncheck to create a web-only plan without an XTR price. Set its toman price separately in BluePal settings.'},fa:{stars_enabled:'پرداخت استارز فعال است',starsEnabled:'عرضه این پلن برای Telegram Stars نیز فعال باشد',webOnlyPlanNote:'برای پلن فقط وب، تیک را بردارید؛ قیمت تومانی را جداگانه در بخش بلوپال تعیین کنید.'},ckb:{stars_enabled:'پارەدانی ستارز چالاکە',starsEnabled:'ئەم پلانە بۆ Telegram Stars ـیش بەردەست بێت',webOnlyPlanNote:'بۆ پلانی تەنها وێب، نیشانەکە لاببە و نرخ بە تمەن لە ڕێکخستنی بلوپاڵ دابنێ.'}};
const publicBotCopy={
 fa:{enable:'فعال‌سازی عمومی',enableConfirm:'اتصال وب‌هوک و ثبت‌نام عمومی را تأیید می‌کنم',botHealthNote:'تعلیق، ثبت‌نام و پاسخ‌گویی را متوقف می‌کند. فعال‌سازی، هویت و نشانی وب‌هوک را بررسی و پیام‌های در صف را حفظ می‌کند.',botHealthSaved:'وضعیت ربات به‌روز شد.',suspendConfirm:'توقف دسترسی عمومی ربات را تأیید می‌کنم'},
 en:{enable:'Enable public access',enableConfirm:'Register the webhook and open public registration',botHealthNote:'Suspending stops customer access. Enabling checks the bot and webhook and retains queued updates.',botHealthSaved:'Bot status updated.',suspendConfirm:'Suspend public bot access'},
 ckb:{enable:'چالاککردن بۆ هەمووان',enableConfirm:'وێبهووک و تۆمارکردنی گشتی چالاک بکە',botHealthNote:'ڕاگرتن دەستگەیشتنی کڕیار ڕادەگرێت. چالاککردن ناسنامە و وێبهووک دەپشکنێت و پەیامەکان دەپارێزێت.',botHealthSaved:'دۆخی بۆت نوێ کرایەوە.',suspendConfirm:'ڕاگرتنی دەستگەیشتنی گشتی'}
};
const draftManageCopy={
 en:{drafts:'Manage drafts',draftOperation:'Action',draftChoice:'Select a manual draft',draftConfirm:'Archive this draft without publishing',draftCreate:'Create new draft',draftEdit:'Edit draft',draftDiscard:'Discard draft',draftNote:'Only unqueued manual text drafts may be edited or discarded. Reviewed or scheduled drafts remain unchanged.',draftSaved:'Draft updated. Nothing published.',draftDiscarded:'Draft archived. Nothing published.'},
 fa:{drafts:'مدیریت پیش‌نویس‌ها',draftOperation:'عملیات',draftChoice:'انتخاب پیش‌نویس دستی',draftConfirm:'بایگانی این پیش‌نویس بدون انتشار را تأیید می‌کنم',draftCreate:'ایجاد پیش‌نویس جدید',draftEdit:'ویرایش پیش‌نویس',draftDiscard:'بایگانی پیش‌نویس',draftNote:'فقط پیش‌نویس‌های متنی دستی که در صف نیستند قابل ویرایش یا بایگانی‌اند؛ پیش‌نویس‌های بررسی‌شده و زمان‌بندی‌شده دست‌نخورده می‌مانند.',draftSaved:'پیش‌نویس ویرایش شد؛ هیچ پستی منتشر نشد.',draftDiscarded:'پیش‌نویس بایگانی شد؛ هیچ پستی منتشر نشد.'},
 ckb:{drafts:'بەڕێوەبردنی ڕەشنووسەکان',draftOperation:'کار',draftChoice:'ڕەشنووسێکی دەستی هەڵبژێرە',draftConfirm:'تۆمارکردنی ڕەشنووسەکە بێ بڵاوکردنەوە پشتڕاست دەکەمەوە',draftCreate:'دروستکردنی ڕەشنووسی نوێ',draftEdit:'دەستکاریکردنی ڕەشنووس',draftDiscard:'تۆمارکردنی ڕەشنووس',draftNote:'تەنها ڕەشنووسی دەقی دەستی کە لە ڕیزدا نییە دەستکاری دەکرێت؛ ڕەشنووسی پشکنراو و پلاندانراو ناگۆڕدرێت.',draftSaved:'ڕەشنووس دەستکاری کرا؛ هیچ پۆستێک بڵاونەکرایەوە.',draftDiscarded:'ڕەشنووس تۆمار کرا؛ هیچ پۆستێک بڵاونەکرایەوە.'}
};
const scheduleCancelCopy={
 en:{mode:'Publication mode',manual:'Manual',automatic:'Automatic','schedule-cancel':'Cancel queued post',cancelJobChoice:'Select queued post',cancelJobConfirm:'I confirm cancelling this publication',cancelJobNote:'Only unsent queued posts can be cancelled. A sending, delivered or uncertain post cannot be retracted here. The text and delivery history are retained.',cancelJobSaved:'Queued post cancelled. Nothing was sent by this action.',cancelJobConflict:'Could not confirm cancellation. Refresh to check the latest delivery state.',cancelJobEmpty:'No queued post can currently be cancelled.'},
 fa:{mode:'حالت انتشار',manual:'دستی',automatic:'خودکار','schedule-cancel':'لغو پست در صف',cancelJobChoice:'انتخاب پست در صف',cancelJobConfirm:'لغو انتشار این پست را تأیید می‌کنم',cancelJobNote:'فقط پست‌های در صف که هنوز ارسال نشده‌اند قابل لغو هستند. پست در حال ارسال، ارسال‌شده یا با نتیجه نامشخص از اینجا لغو نمی‌شود. متن و سابقه حفظ می‌شوند.',cancelJobSaved:'پست در صف لغو شد؛ این عملیات پیامی ارسال نکرد.',cancelJobConflict:'لغو تأیید نشد. صفحه را تازه کنید و آخرین وضعیت انتشار را ببینید.',cancelJobEmpty:'در حال حاضر پست قابل لغوی در صف نیست.'},
 ckb:{mode:'شێوازی بڵاوکردنەوە',manual:'دەستی',automatic:'خۆکار','schedule-cancel':'هەڵوەشاندنەوەی پۆستی ناو ڕیز',cancelJobChoice:'پۆستێکی ناو ڕیز هەڵبژێرە',cancelJobConfirm:'هەڵوەشاندنەوەی بڵاوکردنەوەی ئەم پۆستە پشتڕاست دەکەمەوە',cancelJobNote:'تەنها پۆستی ناو ڕیز کە هێشتا نەنێردراوە هەڵدەوەشێندرێتەوە. پۆستی لە ناردندایە یان نێردراو یان نادیار لێرە هەڵناوەشێتەوە. دەق و مێژوو دەپارێزرێن.',cancelJobSaved:'پۆستی ناو ڕیز هەڵوەشایەوە؛ هیچ پەیامێک نەنێردرا.',cancelJobConflict:'هەڵوەشاندنەوە پشتڕاست نەکراوە؛ پەڕەکە نوێ بکەرەوە.',cancelJobEmpty:'ئێستا هیچ پۆستێک لە ڕیزدا نییە کە بتوانرێت هەڵبوەشێندرێتەوە.'}
};
const memberCountCopy={
 en:{'channel-members':'Current channel member count',memberCountNote:'Read the current aggregate directly from Telegram. Requires current channel administrator access for you and the customer bot. This is not a measure of views or reactions.',memberCountRead:'Read member count',memberCountObserved:'Observed at',memberCountNoChannel:'No verified channel is available.',memberCountDenied:'Channel management access could not be verified.',memberCountRate:'Please wait at least 30 seconds before another lookup.',memberCountUnavailable:'Telegram member count is unavailable. No count has been estimated.'},
 fa:{'channel-members':'تعداد اعضای کانال',memberCountNote:'تعداد فعلی اعضا مستقیماً از تلگرام دریافت می‌شود. دسترسی مدیریت شما و ربات باید برقرار باشد. این عدد، بازدید یا واکنش مخاطبان نیست.',memberCountRead:'دریافت تعداد اعضا',memberCountObserved:'زمان دریافت',memberCountNoChannel:'کانال تأییدشده‌ای در دسترس نیست.',memberCountDenied:'دسترسی مدیریت کانال تأیید نشد.',memberCountRate:'برای استعلام دوباره حداقل ۳۰ ثانیه صبر کنید.',memberCountUnavailable:'تعداد اعضا از تلگرام دریافت نشد؛ عددی تخمین زده نشده است.'},
 ckb:{'channel-members':'ژمارەی ئەندامانی کەناڵ',memberCountNote:'ژمارەی ئێستای ئەندامان ڕاستەوخۆ لە تێلێگرام وەردەگیرێت. دەبێت تۆ و بۆتەکە مافی بەڕێوەبردنی کەناڵتان هەبێت. ئەمە ژمارەی بینین یان کاردانەوە نییە.',memberCountRead:'وەرگرتنی ژمارەی ئەندامان',memberCountObserved:'کاتی وەرگرتن',memberCountNoChannel:'هیچ کەناڵێکی پشتڕاستکراو بەردەست نییە.',memberCountDenied:'مافی بەڕێوەبردنی کەناڵ پشتڕاست نەکرایەوە.',memberCountRate:'لانیکەم ٣٠ چرکە چاوەڕێ بکە.',memberCountUnavailable:'ژمارەی ئەندامان لە تێلێگرام وەرنەگیرا؛ هیچ ژمارەیەک خەملێنراو نییە.'}
};
const memberHistoryCopy={
 en:{memberHistoryTitle:'Recorded membership history',memberHistoryNote:'Up to 90 UTC days; only the latest successful manual or automatic lookup each day is retained. The 14 most recent observations are shown. Missing days are not estimated.',memberHistoryGrowth:'Net change across observed days',memberHistoryStart:'First observation',memberHistoryEnd:'Latest observation',memberHistoryInsufficient:'At least two different observation days are required for growth.',memberHistoryEmpty:'No observations have been recorded yet.',memberHistoryUnavailable:'No confirmed history was returned.'},
 fa:{memberHistoryTitle:'سابقه واقعی تعداد اعضا',memberHistoryNote:'تا ۹۰ روز به وقت جهانی؛ فقط آخرین استعلام موفق دستی یا خودکار هر روز ثبت می‌شود. ۱۴ نمونه اخیر نمایش داده می‌شود و روزهای بدون استعلام تخمین زده نمی‌شوند.',memberHistoryGrowth:'تغییر خالص در روزهای ثبت‌شده',memberHistoryStart:'اولین نمونه',memberHistoryEnd:'آخرین نمونه',memberHistoryInsufficient:'برای محاسبه رشد حداقل دو روز متفاوت لازم است.',memberHistoryEmpty:'هنوز نمونه‌ای ثبت نشده است.',memberHistoryUnavailable:'سابقه تأییدشده دریافت نشد.'},
 ckb:{memberHistoryTitle:'مێژووی ڕاستەقینەی ژمارەی ئەندامان',memberHistoryNote:'تا ٩٠ ڕۆژ بە کاتی جیهانی؛ تەنها دوا داواکاریی سەرکەوتووی دەستی یان خۆکاری هەر ڕۆژ تۆمار دەکرێت. ١٤ نموونەی دوایی پیشان دەدرێن؛ ڕۆژە نەپێوراوەکان خەمڵاندن ناکرێن.',memberHistoryGrowth:'گۆڕانی خالص لە ڕۆژە تۆمارکراوەکان',memberHistoryStart:'یەکەم نموونە',memberHistoryEnd:'دوا نموونە',memberHistoryInsufficient:'بۆ هەژمارکردنی گەشە لانیکەم دوو ڕۆژی جیاواز پێویستە.',memberHistoryEmpty:'هێشتا هیچ نموونەیەک تۆمار نەکراوە.',memberHistoryUnavailable:'مێژووی پشتڕاستکراو وەرنەگیرا.'}
};
const memberSamplingCopy={
 en:{'member-sampling':'Daily member history',samplingNote:'Review saved member counts without querying Telegram. Optional daily recording checks access and entitlement; it never reads member identities, posts or reactions.',samplingChannel:'Channel',samplingActive:'Daily recording enabled (subject to access and subscription)',samplingInactive:'Daily recording disabled',samplingAttempt:'Latest attempt (UTC)',samplingObserved:'Recorded',samplingClaimed:'Started; outcome not recorded',samplingUnavailable:'Unavailable',samplingNever:'No automatic attempts yet.',samplingEnable:'Enable daily recording',samplingStop:'Stop daily recording',samplingConfirm:'Confirm change',samplingConfirmEnable:'I agree to one automatic aggregate count attempt per UTC day for this channel.',samplingConfirmStop:'Stop new automatic counts; previous history is kept. An in-progress read may finish without saving a new sample after stopping.',samplingNotEligible:'An active subscription and verified channel are needed to enable recording.',samplingReload:'Refresh saved data',samplingSaved:'Daily recording setting saved.',samplingConflict:'Setting changed or access is unavailable. Check current status before trying again.'},
 fa:{'member-sampling':'روند اعضا و ثبت روزانه',samplingNote:'سابقه ذخیره‌شده را بدون استعلام جدید تلگرام ببینید. ثبت روزانه اختیاری است و فقط تعداد کلی اعضا را با بررسی اشتراک و دسترسی می‌گیرد؛ هویت، پست و واکنش افراد دریافت نمی‌شود.',samplingChannel:'کانال',samplingActive:'ثبت روزانه فعال (مشروط به اشتراک و دسترسی معتبر)',samplingInactive:'ثبت روزانه غیرفعال',samplingAttempt:'آخرین تلاش (UTC)',samplingObserved:'ثبت شد',samplingClaimed:'آغاز شد؛ نتیجه ثبت نشده',samplingUnavailable:'دریافت ناموفق',samplingNever:'هنوز تلاش خودکاری انجام نشده است.',samplingEnable:'فعال‌سازی ثبت روزانه',samplingStop:'توقف ثبت روزانه',samplingConfirm:'تأیید تغییر',samplingConfirmEnable:'موافقم روزانه حداکثر یک تلاش خودکار برای شمارش کلی اعضای این کانال انجام شود.',samplingConfirmStop:'ثبت خودکار جدید متوقف شود؛ سابقه قبلی حفظ می‌شود. استعلام در حال انجام ممکن است تمام شود، اما پس از توقف نمونه جدیدی ذخیره نمی‌شود.',samplingNotEligible:'برای فعال‌سازی، اشتراک معتبر و کانال تأییدشده لازم است.',samplingReload:'تازه‌سازی داده‌های ثبت‌شده',samplingSaved:'تنظیم ثبت روزانه ذخیره شد.',samplingConflict:'تنظیم یا دسترسی تغییر کرده است؛ پیش از تلاش دوباره وضعیت فعلی را بررسی کنید.'},
 ckb:{'member-sampling':'گۆڕانی ژمارەی ئەندامان و تۆماری ڕۆژانە',samplingNote:'مێژووی پاشەکەوتکراو ببینە بێ داواکاریی نوێ لە تێلێگرام. تۆماری ڕۆژانە ئارەزوومەندانەیە و تەنها ژمارەی گشتی لەگەڵ پشکنینی ماف و بەشداریکردن وەردەگرێت؛ ناسنامە، پۆست و کاردانەوە وەرناگیرێن.',samplingChannel:'کەناڵ',samplingActive:'تۆمارکردنی ڕۆژانە چالاکە (بە ماف و بەشداریکردنی دروست)',samplingInactive:'تۆمارکردنی ڕۆژانە ناچالاکە',samplingAttempt:'دوا هەوڵ (UTC)',samplingObserved:'تۆمار کرا',samplingClaimed:'دەستی پێکرد؛ ئەنجام تۆمار نەکرا',samplingUnavailable:'بەردەست نەبوو',samplingNever:'هێشتا هەوڵی خۆکار نەدراوە.',samplingEnable:'چالاککردنی تۆماری ڕۆژانە',samplingStop:'ڕاگرتنی تۆماری ڕۆژانە',samplingConfirm:'پشتڕاستکردنەوەی گۆڕان',samplingConfirmEnable:'ڕازیم زۆرترین جارێک لە ڕۆژێکدا ژمارەی گشتیی ئەندامانی ئەم کەناڵە بپێورێت.',samplingConfirmStop:'تۆماری خۆکار ڕابگیرێت؛ مێژووی پێشوو دەپارێزرێت. پشکنینی دەستپێکراو لەوانەیە تەواو بێت، بەڵام دوای ڕاگرتن تۆمار ناکرێت.',samplingNotEligible:'بەشداریکردنی چالاک و کەناڵی پشتڕاستکراوە پێویستە.',samplingReload:'نوێکردنەوەی زانیاریی تۆمارکراو',samplingSaved:'ڕێکخستنی تۆماری ڕۆژانە پاشەکەوت کرا.',samplingConflict:'ڕێکخستن یان ماف گۆڕاوە؛ دۆخەکە بپشکنە.'}
};
const M=k=>memberSamplingCopy[lang][k]??memberHistoryCopy[lang][k]??memberCountCopy[lang][k]??scheduleCancelCopy[lang][k]??draftManageCopy[lang][k]??manualCopy[lang][k]??publicBotCopy[lang][k]??bluepalPlanCopy[lang][k]??providerInspectionCopy[lang][k]??noticeCopy[lang][k]??ownerSetupCopy[lang][k]??plannerCopy[lang][k]??financeReportCopy[lang][k]??deliveryCopy[lang][k]??setupReadinessCopy[lang][k]??sourceYieldCopy[lang][k]??proposalCopy[lang][k]??monitorCopy[lang][k]??adminControlCopy[lang][k]??readinessCopy[lang][k]??supportCopy[lang][k]??sampleCopy[lang][k]??commerceCopy[lang][k]??profileCopy[lang][k]??aiSourceCopy[lang][k]??reviewCopy[lang][k]??adminCopy[lang][k]??mutationCopy[lang][k]??authCopy[lang][k]??k;
const publicCopy={
 en:{title:'Sign in to your workspace',intro:'Administrators can use their enrolled credentials and authenticator code.',art:'Your intelligent channel administrator',artSub:'One workspace for channel management.',customer:'Channel owner?',customerDetail:'Open the official customer bot Mini App in Telegram to access your account.',retry:'Check connection again',private:'Private access · two-factor authentication'},
 fa:{title:'ورود به سرویس اشتراکی',intro:'مدیران ثبت‌شده با نام کاربری، رمز عبور و کد احراز هویت وارد شوند.',art:'مدیریت هوشمند کانال',artSub:'فضای کاری اختصاصی برای مدیریت کانال‌های شما',customer:'مالک کانال هستید؟',customerDetail:'برای دسترسی به حساب مشتریان، مینی‌اپ رسمی ربات را در تلگرام باز کنید.',retry:'بررسی دوباره اتصال',private:'دسترسی خصوصی · احراز هویت دومرحله‌ای'},
 ckb:{title:'چوونەژوورەوەی خزمەتگوزاریی بەشداریکردن',intro:'بەڕێوەبەرانی تۆمارکراو بە ناوی بەکارهێنەر، وشەی نهێنی و کۆدی پشتڕاستکردنەوە بچنە ژوورەوە.',art:'بەڕێوەبردنی زیرەکانەی کەناڵ',artSub:'شوێنی کاری تایبەت بۆ بەڕێوەبردنی کەناڵەکانت',customer:'خاوەنی کەناڵیت؟',customerDetail:'بۆ دەستگەیشتن بە هەژمارەکەت، مینی ئەپی فەرمی بۆتەکە لە تێلێگرام بکەرەوە.',retry:'دووبارە پشکنینی پەیوەندی',private:'دەستگەیشتنی تایبەت · پشتڕاستکردنەوەی دوو هەنگاوی'}
};
const P=k=>publicCopy[lang][k];
const miniAppCopy={
 en:{title:'Open SendPost in Telegram',detail:'Return to @post_airbot, finish registration and open the Mini App again.'},
 fa:{title:'ارسال پست در تلگرام',detail:'به ربات @post_airbot برگردید، ثبت‌نام را کامل کنید و مینی‌اپ را دوباره باز کنید.'},
 ckb:{title:'SendPost لە تێلێگرام',detail:'بگەڕێوە بۆ @post_airbot، تۆمارکردن تەواو بکە و مینی ئەپەکە دووبارە بکەرەوە.'}
};
export function publicStateForStatus(status){return status===undefined?'checking':status===401?'signin':status===403?'forbidden':'unavailable';}
function showPublic(mode){
 publicMode=mode;$('shell').hidden=true;$('public-login').hidden=mode==='checking';$('session-progress').hidden=mode!=='checking';$('skip-link').hidden=mode==='checking';$('skip-link').href='#public-title';
 if(mode==='checking')return;
 $('public-form').replaceChildren();$('customer-note').hidden=false;$('public-retry').hidden=false;$('public-private').textContent=P('private');
 setText('public-art-title',P('art'));setText('public-art-subtitle',P('artSub'));setText('customer-title',P('customer'));setText('customer-detail',P('customerDetail'));setText('public-retry',P('retry'));
 if(inMiniApp){
  setText('public-title',miniAppCopy[lang].title);setText('public-intro',miniAppCopy[lang].detail);setText('customer-detail','');$('public-private').textContent='Telegram Mini App';return;
 }
 if(mode==='signin'){
  const admin=authMode==='admin';
  setText('public-title',admin?P('title'):webText(lang,'title'));setText('public-intro',admin?P('intro'):webText(lang,'about'));
  setText('customer-detail',admin?P('customerDetail'):webText(lang,'note'));
  if(!admin)setText('public-private',webText(lang,'title'));
  if(authMode==='account'){
   setText('public-title',webText(lang,'access'));setText('public-intro',webText(lang,'instructions'));
   setText('customer-detail',P('customerDetail'));setText('public-private',webText(lang,'code'));
  }
  webTabs({lang,parent:$('public-form'),mode:authMode,renderAdmin:renderAdminSignIn,
   change:mode=>{authMode=mode;showPublic('signin')},
   submit:async(route,body)=>{const r=await api(PATH+'auth/'+route,{method:'POST',body});if(!r?.ok)throw Error();await connect(false)}});

 }else{
  setText('public-title',mode==='forbidden'?T('forbidden'):T('network'));setText('public-intro','');
 }
}
function showAuthenticated(){
 $('public-form').replaceChildren();$('public-login').hidden=true;$('session-progress').hidden=true;$('shell').hidden=false;$('skip-link').hidden=false;$('skip-link').href='#heading';
}

function updateActionButton(){
 $('manual-shortcut').hidden=!canMutate('admin-subscriptions',session)||current?.id==='admin-subscriptions';$('manual-shortcut').textContent=M('admin-subscriptions');
 const button=$('mutation');const available=rendered&&canMutate(current?.id,session);button.hidden=!available;button.disabled=!available;
 if(available)button.textContent=M(current.id);
}
function inputField(form,name,type,opts={},choices){
 const wrapper=el('label','field');wrapper.append(el('span','',M(name)));
 let input;
 if(choices){input=el('select');for(const [value,title] of choices){const option=el('option','',title);option.value=value;input.append(option);}}
 else input=el(type==='textarea'?'textarea':'input');
 input.name=name;if(!choices&&type!=='textarea')input.type=type;
 for(const [key,value] of Object.entries(opts))input[key]=value;
 wrapper.append(input);form.append(wrapper);return input;
}
function actionDialog(section){
 const dialog=el('dialog','action-drawer');dialog.setAttribute('aria-labelledby','mutation-title');const header=el('header','drawer-head');
 const caption=el('div');caption.append(el('span','eyebrow','SENDPOST'),el('h2','',M(section)));caption.lastChild.id='mutation-title';
 const close=el('button','icon-button','×');close.type='button';close.setAttribute('aria-label',M('cancel'));header.append(caption,close);
 const form=el('form','drawer-form');form.method='post';form.action=PATH+mutationEndpoint(section);const response=el('div','action-response');response.setAttribute('role','status');
 const foot=el('div','drawer-foot'),save=el('button','primary',M('save'));save.type='submit';save.disabled=true;
 const cancel=el('button','secondary',M('cancel'));cancel.type='button';foot.append(cancel,save);form.append(response,foot);dialog.append(header,form);document.body.append(dialog);
 let busy=false;const dismiss=()=>{if(!busy)dialog.close();};close.addEventListener('click',dismiss);cancel.addEventListener('click',dismiss);
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 dialog.showModal();
 return {dialog,form,response,save,close,cancel,foot,addField(name,type,opts,choices){const input=inputField(form,name,type,opts,choices);form.insertBefore(input.parentElement,response);return input;},setBusy(value){busy=value;save.disabled=value;close.disabled=value;cancel.disabled=value;},notify(text,error=false){response.textContent=text;response.classList.toggle('error',error);}};
}
function cancellableScheduleRows(data){
 return (data?.items??[]).filter(r=>r?.cancellable===true&&r.state==='queued'&&hashId(r.id)&&safeModelId(r.post_id)&&validChannelId(r.channel_id)&&isoTime(r.scheduled_at)&&typeof r.body==='string'&&r.body.trim()&&r.body.length<=4096).slice(0,100);
}
function openScheduleCancel(data){
 const identity=session,generation=requestCounter;
 const fresh=()=>identity===session&&current?.id==='schedule'&&generation===requestCounter;
 if(!fresh()||!canMutate('schedule-cancel',identity)||document.querySelector('.action-drawer'))return;
 const rows=cancellableScheduleRows(data);if(!rows.length)return;
 const view=actionDialog('schedule-cancel');view.save.textContent=M('schedule-cancel');
 view.form.insertBefore(el('p','form-note',M('cancelJobNote')),view.response);
 const choose=view.addField('cancelJobChoice','select',{required:true},[['',M('select')],...rows.map((r,i)=>[String(i),(typeof r.title==='string'&&r.title.trim()?r.title:r.channel_id)+' · '+displayCell(r.scheduled_at,'scheduled_at')+' · '+r.body.slice(0,55)])]);
 const preview=el('pre','review-preview');preview.setAttribute('aria-live','polite');view.form.insertBefore(preview,view.response);
 const confirm=view.addField('cancelJobConfirm','checkbox',{required:true,checked:false});
 const selected=()=>choose.value===''?null:rows[Number(choose.value)];
 function update(reset=false){const r=selected();if(reset)confirm.checked=false;confirm.disabled=!r;preview.textContent=r?[r.channel_id,displayCell(r.scheduled_at,'scheduled_at'),r.body].join('\n\n'):'';view.save.disabled=!r||!confirm.checked;}
 choose.addEventListener('change',()=>update(true));confirm.addEventListener('change',()=>update());update(true);
 view.form.addEventListener('submit',async e=>{
  e.preventDefault();const row=selected();if(!fresh()||!row||!confirm.checked||view.save.disabled)return;
  view.setBusy(true);view.notify(M('saving'));let completed=false;
  try{await submitMutation('schedule-cancel',{jobId:row.id,postId:row.post_id,channelId:row.channel_id,confirm:true},identity);completed=true;}
  catch(err){if(fresh())view.notify(err.status===401||err.status===403?T('forbidden'):M('cancelJobConflict'),true);}
  finally{view.setBusy(false);view.save.disabled=true;}
  if(completed){view.dialog.close();if(fresh()){$('mutation-result').textContent=M('cancelJobSaved');void loadView();}}
 });
}
function renderScheduleCancel(data){
 const box=el('section','overview-card schedule-cancel-card');box.append(el('h2','group-heading',M('schedule-cancel')),el('p','form-note',M('cancelJobNote')));
 if(cancellableScheduleRows(data).length&&canMutate('schedule-cancel',session)){const button=el('button','secondary',M('schedule-cancel'));button.type='button';button.addEventListener('click',()=>openScheduleCancel(data));box.append(button);}
 else box.append(el('p','',M('cancelJobEmpty')));
 return box;
}
async function openMutation(){
 const section=current?.id,identity=session;
 if(!rendered||!canMutate(section,identity)||document.querySelector('.action-drawer'))return;
 const view=actionDialog(section),values={};let validForm=true;
 const field=(name,type,opts,choices)=>(values[name]=view.addField(name,type,opts,choices));
 const note=txt=>view.form.insertBefore(el('p','form-note',txt),view.response);
 const typeInputs=[],roleInputs=[],modelInputs=[],profileTypeInputs=[];let publicationRevision=null,versionRows=[],sourceRows=[],draftRows=[],catalogRows=[],aiFields={},customerSources=[],profileRows=[],sampleRows=[],sampleChannel=null,supportRows=[],supportTicket=null,administratorRows=[],proposalSubscriptions=[],proposalPlans=[],proposalRows=[],plannerRows=[],manualDraftRows=[];
 const preview=()=>{const box=el('pre','review-preview');box.setAttribute('aria-live','polite');view.form.insertBefore(box,view.response);return box;};

 if(section==='admin-provider-catalog'){
  note(M('providerInspectNote'));const row=normalizeCredentialPayload(rendered).items[0];
  if(!row||row.configured!==true||!boundedInt(row.revision,1,2147483646)){view.notify(M('providerInspectMissing'));return;}
  const confirm=field('catalogConfirm','checkbox',{required:true});confirm.parentElement.children[0].textContent=M('providerInspectConfirm');
  const output=el('div','review-preview provider-inspection-result');output.setAttribute('aria-live','polite');view.form.insertBefore(output,view.response);view.save.disabled=false;
  view.form.addEventListener('submit',async e=>{e.preventDefault();if(!view.dialog.open||session!==identity||current?.id!==section||view.save.disabled||!confirm.checked){view.notify(M('invalid'),true);return;}view.setBusy(true);confirm.disabled=true;output.replaceChildren();view.notify(M('saving'));
   try{const result=await inspectProviderCatalog({providerId:'freemodel',expectedRevision:row.revision,confirm:true},identity);if(!view.dialog.open||session!==identity)return;output.append(el('strong','',M('providerInspectObserved')+': '+result.observedAt),el('p','form-note',M('providerInspectPrices')),el('p','form-note',M('providerInspectUnverified')));
    if(result.truncated)output.append(el('p','form-note',M('providerInspectLimited')));if(!result.models.length)output.append(el('p','form-note',M('providerInspectEmpty')));
    for(const model of result.models){const item=el('div','sample-entry');item.append(el('strong','',model.id),el('p','',M('providerInspectType')+': '+toCell(model.type)+' · '+M('providerInspectContext')+': '+toCell(model.contextWindow)),el('p','',M('providerInspectInput')+': '+(model.inputMicrousdPerMillionTokens===null?'—':numberText(model.inputMicrousdPerMillionTokens))),el('p','',M('providerInspectOutput')+': '+(model.outputMicrousdPerMillionTokens===null?'—':numberText(model.outputMicrousdPerMillionTokens))),el('p','',M('providerInspectCapabilities')+': '+(model.capabilities.length?model.capabilities.join(', '):'—')));output.append(item);}
    const edit=el('button','secondary compact',label(getView(identity.user.role,'admin-providers'))+' ↗');edit.type='button';edit.addEventListener('click',()=>{view.dialog.close();select('admin-providers',true);});output.append(edit);view.notify(M('providerInspectSaved'));
   }catch(err){if(view.dialog.open&&session===identity)view.notify(err.status===403?T('forbidden'):M('providerInspectFailed'),true);}
   finally{if(view.dialog.open&&session===identity){confirm.checked=false;confirm.disabled=false;view.setBusy(false);}}
  });return;
 }
 if(['schedule-config','admin-schedule-config'].includes(section)){
  note(M('plannerConfigNote'));const admin=section==='admin-schedule-config';plannerRows=rendered.items.filter(scheduleConfigEditable);if(!plannerRows.length){view.notify(M('plannerMissing'));return;}
  const choice=field('plannerChoice','select',{required:true},[['',M('select')],...plannerRows.map((r,i)=>[String(i),(r.title??r.channelId)+' · '+r.channelId+(admin?' · '+r.tenantId:'')])]);
  const cadence=field('cadence','number',{required:true,min:'1',max:'100',step:'1'}),jitter=field('jitterMinutes','number',{required:true,min:'0',max:'120',step:'1'}),enabled=field('enabled','checkbox',{checked:false}),zone=field('quotaTimezone','text',{required:true,maxLength:128,dir:'ltr',placeholder:'Asia/Tehran / UTC'}),confirm=field('plannerConfirm','checkbox',{required:true});
  enabled.parentElement.children[0].textContent=M('plannerEnabled');const details=el('div','review-preview');view.form.insertBefore(details,view.response);
  const fields=[cadence,jitter,enabled,zone,confirm],toggle=()=>{const r=choice.value===''?null:plannerRows[Number(choice.value)];for(const f of fields)f.disabled=!r;cadence.value=r?.cadence??'';jitter.value=r?.jitterMinutes??'';enabled.checked=r?.enabled===true;zone.value=r?.quotaTimezone??'';zone.readOnly=r?.quotaTimezone!=null;confirm.checked=false;details.textContent=r?[M('timezone')+': '+r.timeZone,M('quietStart')+': '+r.quietStart,M('quietEnd')+': '+r.quietEnd,M('revision')+': '+r.revision].join(' · '):'';validForm=!!r;view.save.disabled=!r;};choice.addEventListener('change',toggle);for(const f of fields.slice(0,-1)){f.addEventListener('change',()=>confirm.checked=false);f.addEventListener('input',()=>confirm.checked=false);}toggle();
 }
 if(section==='source-quality'){
  note(M('sourceQualityNote'));const channels=rendered.items.filter(r=>r?.verified===true&&validChannelId(r.id));
  if(!channels.length){view.notify(M('noChannels'));return;}
  const channel=field('qualityChannel','select',{required:true},[['',M('select')],...channels.map(r=>[r.id,(r.title??r.id)+' · '+r.id])]);
  const list=el('div','review-preview');list.setAttribute('aria-live','polite');view.form.insertBefore(list,view.response);
  note(M('sourceSuppliedNote'));
  const choice=field('sourceSuppliedChoice','select',{required:true},[['',M('select')]]);
  const txt=field('sourceSuppliedText','textarea',{required:true,maxLength:65536,rows:7});
  const published=field('sourceSuppliedPublished','datetime-local',{required:true});
  const attribution=field('sourceSuppliedAttribution','text',{required:true,maxLength:200});
  const confirm=field('sourceSuppliedConfirm','checkbox',{required:true});
  const all=[choice,txt,published,attribution,confirm];
  let generation=0,controller=null,rows=[],eligible=[],loadedChannel=null;
  const toggle=()=>{const chosen=eligible.find(r=>r.sourceId===choice.value);for(const f of all.slice(1))f.disabled=!chosen;choice.disabled=!eligible.length;view.save.disabled=!chosen;confirm.checked=false;};
  const get=async()=>{const g=++generation;controller?.abort();controller=new AbortController();rows=[];eligible=[];loadedChannel=null;choice.value='';txt.value='';published.value='';attribution.value='';toggle();list.replaceChildren();if(!channels.some(r=>r.id===channel.value))return;
   const selected=channel.value;list.textContent=T('loading');view.notify('');
   try{const result=await fetchSourceQuality(selected,identity,globalThis.fetch,controller.signal);if(g!==generation||!view.dialog.open||session!==identity||channel.value!==selected)return;rows=result;loadedChannel=selected;eligible=rows.filter(r=>['telegram','file','custom'].includes(r.kind)&&r.rights!=='public_reference');list.replaceChildren();if(!rows.length)list.append(el('p','',M('sourceQualityEmpty')));
    for(const row of rows){const block=el('div','sample-entry');block.append(el('strong','',row.sourceId+' · '+M(row.kind)),el('p','sample-text',M(row.rights)+' · '+M('revision')+': '+row.revision),el('p','',M('freshCount')+': '+numberText(row.freshCount)),el('p','',M('latestPublishedAt')+': '+toCell(row.latestPublishedAt)),el('p','',M('lastAttemptAt')+': '+toCell(row.lastAttemptAt)));list.append(block);}
    choice.replaceChildren();let empty=el('option','',M('select'));empty.value='';choice.append(empty);for(const r of eligible){const o=el('option','',r.sourceId+' · '+M(r.kind)+' · '+M(r.rights));o.value=r.sourceId;choice.append(o);}choice.value='';toggle();
   }catch(err){if(g===generation&&view.dialog.open&&session===identity){list.textContent=err.status===403?T('forbidden'):T('network');view.notify(T('network'),true);}}
  };
  channel.addEventListener('change',get);choice.addEventListener('change',()=>{txt.value='';published.value='';attribution.value='';toggle();});for(const f of [txt,published,attribution])f.addEventListener('input',()=>confirm.checked=false);
  view.dialog.addEventListener('close',()=>{generation++;controller?.abort();txt.value='';attribution.value='';rows=[];eligible=[];list.replaceChildren();},{once:true});toggle();
  view.form.addEventListener('submit',async e=>{e.preventDefault();if(!view.dialog.open||session!==identity||view.save.disabled)return;const row=eligible.find(r=>r.sourceId===choice.value);if(!row||channel.value!==loadedChannel||!confirm.checked){view.notify(M('invalid'),true);return;}let raw;try{raw=mutationPayload('source-supplied',{channelId:loadedChannel,sourceId:row.sourceId,revision:row.revision,consent:true,text:txt.value,publishedAt:localIso(published.value),attribution:attribution.value});}catch{view.notify(M('invalid'),true);return;}
   view.setBusy(true);channel.disabled=true;for(const f of all)f.disabled=true;view.notify(M('saving'));try{const result=await submitMutation('source-supplied',raw,identity);if(!view.dialog.open||session!==identity)return;txt.value='';attribution.value='';published.value='';confirm.checked=false;const counts=['inserted','duplicates','skipped'].filter(k=>result[k]!==null).map(k=>M(k)+': '+numberText(result[k])).join(' · ');view.notify(M('sourceSuppliedSaved')+(counts?' '+counts:''));}catch(err){if(view.dialog.open&&session===identity)view.notify(err.status===403?T('forbidden'):err.status===409?M('conflict'):M('unknownFailure'),true);}finally{raw.text='';if(view.dialog.open&&session===identity){view.setBusy(false);channel.disabled=false;toggle();}}
  });return;
 }
 if(section==='admin-subscriptions'){
  note(M('manualNote'));view.notify(M('request'));let customers=[],plans=[];
  try{const [users,versions]=await Promise.all([api(PATH+'admin/users'),api(PATH+'admin/plan-versions')]);customers=normalizeAdminUsers(users).items.filter(r=>r.role==='customer'&&r.disabled===false);plans=normalizeSubscriptionAdmin(versions,'admin-plan-versions').items.filter(r=>r.current===true&&r.channelsLimit!==null&&r.postsLimit!==null&&r.postTypes);}catch{}
  if(!view.dialog.open||identity!==session)return;view.notify('');
  const customer=field('manualCustomer','select',{required:true},[['',M('select')],...customers.map((r,i)=>[String(i),(r.display_name??r.id)+' · '+r.id+' · '+r.tenant_id])]);
  const plan=field('manualPlan','select',{required:true},[['',M('select')],...plans.map((r,i)=>[String(i),(r.name??r.planId)+' · '+M(r.active===true?'salesActive':'salesInactive')+' · '+r.versionId])]);
  const duration=field('durationDays','number',{required:true,min:'1',max:'3660',step:'1'}),reason=field('reason','select',{required:true},[['',M('select')],...manualReasons.map(r=>[r,M(r)])]),confirm=field('manualConfirm','checkbox',{required:true});
  const summary=el('div','review-preview');summary.setAttribute('aria-live','polite');view.form.insertBefore(summary,view.response);let pending=null;
  const choose=(rows,v)=>v===''?null:rows[Number(v)];
  const refresh=(resetDuration=false)=>{const a=choose(customers,customer.value),p=choose(plans,plan.value);confirm.checked=false;if(resetDuration)duration.value=p?.durationDays??'';summary.replaceChildren();if(a&&p)for(const [k,v] of [['name',p.name],['channelsLimit',p.channelsLimit],['postsLimit',p.postsLimit],['postTypes',p.postTypes]])summary.append(el('div','',M(k)+': '+toCell(v)));validForm=!!a&&!!p;view.save.disabled=!validForm;if(!customers.length||!plans.length)view.notify(M('proposalMissing'));};
  customer.addEventListener('change',()=>refresh());plan.addEventListener('change',()=>refresh(true));for(const f of [duration,reason])f.addEventListener('input',()=>{confirm.checked=false;});refresh();
  view.form.addEventListener('submit',async e=>{e.preventDefault();if(!view.dialog.open||session!==identity||view.save.disabled)return;
   if(!pending){const a=choose(customers,customer.value),p=choose(plans,plan.value);if(!a||!p||confirm.checked!==true){view.notify(M('invalid'),true);return;}
    try{pending=mutationPayload(section,{action:'grant',requestId:globalThis.crypto.randomUUID(),tenantId:a.tenant_id,customerId:a.id,planId:p.planId,planVersionId:p.versionId,durationDays:duration.valueAsNumber,reason:reason.value,confirm:true});}catch{view.notify(M('invalid'),true);return;}}
   view.setBusy(true);view.notify(M('saving'));for(const f of [customer,plan,duration,reason,confirm])f.disabled=true;
   try{await submitMutation(section,pending,identity);if(session!==identity)return;view.setBusy(false);view.dialog.close();$('mutation-result').textContent=M('manualSaved');await loadView();}
   catch(err){if(!view.dialog.open||session!==identity)return;view.setBusy(false);if(err.status===400){pending=null;for(const f of [customer,plan,duration,reason,confirm])f.disabled=false;refresh();view.notify(M('invalid'),true);}else if(err.status===401||err.status===403){view.save.disabled=true;view.notify(T('forbidden'),true);}else{view.save.disabled=false;view.notify(M('manualRetry'),true);}}
  });return;
 }
 if(section==='admin-subscription-proposals'){
  note(M('proposalNote'));view.notify(M('request'));const owner=roleKey(identity.user.role)==='super admin';proposalRows=rendered.items.filter(r=>r.state==='proposed'&&r.executionEnabled===false&&r.terms);
  try{const [subscriptions,plans]=await Promise.all([api(PATH+'admin/subscriptions'),api(PATH+'admin/plan-versions')]);proposalSubscriptions=normalizeSubscriptionAdmin(subscriptions,'admin-subscriptions').items.filter(r=>['active','scheduled','expired'].includes(r.status)&&r.currency==='XTR'&&r.paidAmount!==null);proposalPlans=normalizeSubscriptionAdmin(plans,'admin-plan-versions').items.filter(r=>r.current===true&&r.active===true&&r.currency==='XTR'&&r.amount!==null);}catch{}
  if(!view.dialog.open||identity!==session)return;view.notify('');
  const action=field('proposalAction','select',{required:true},[['create',M('createProposal')],...(owner&&proposalRows.length?[['review',M('reviewProposal')]]:[])]);
  const kind=field('proposalKind','select',{required:true},lifecycleKinds.map(k=>[k,M(k)]));
  const tenant=field('proposalTenant','text',{required:true,maxLength:128,dir:'ltr',spellcheck:false});
  const target=field('targetSubscription','select',{required:true},[['',M('select')],...proposalSubscriptions.map((r,i)=>[String(i),(r.name??r.planId)+' · '+r.tenantId+' · '+r.subscriptionId])]);
  const plan=field('proposalPlan','select',{required:true},[['',M('select')],...proposalPlans.map((r,i)=>[String(i),(r.name??r.planId)+' · '+r.versionId+' · '+r.amount+' XTR'])]);
  const duration=field('durationDays','number',{required:true,min:'1',max:'3660',step:'1'}),reason=field('reason','select',{required:true},[['',M('select')],...lifecycleReasons.map(k=>[k,M(k)])]);
  const proposal=field('proposalChoice','select',{required:true},[['',M('select')],...proposalRows.map((r,i)=>[String(i),M(r.kind)+' · '+r.tenantId+' · '+r.proposalId])]);
  const decision=field('decision','select',{required:true},[['',M('select')],['approve',M('approve')],['reject',M('reject')]]);
  const summary=el('div','review-preview');summary.setAttribute('aria-live','polite');view.form.insertBefore(summary,view.response);
  const confirm=field('confirmProposal','checkbox',{required:true});
  const choose=(rows,value)=>value===''?null:rows[Number(value)];
  const toggle=()=>{const reviewing=action.value==='review',targeted=['extension','revoke'].includes(kind.value),selected=choose(proposalRows,proposal.value),selectedSub=choose(proposalSubscriptions,target.value),selectedPlan=choose(proposalPlans,plan.value);
   for(const [f,visible] of [[kind,!reviewing],[tenant,!reviewing&&!targeted],[target,!reviewing&&targeted],[plan,!reviewing&&!targeted],[duration,!reviewing&&kind.value!=='revoke'],[reason,!reviewing],[proposal,reviewing],[decision,reviewing]]){f.disabled=!visible;f.parentElement.hidden=!visible;}
   confirm.checked=false;confirm.parentElement.children[0].textContent=M(reviewing?'proposalReviewConfirm':'proposalConfirm');summary.replaceChildren();
   const details=reviewing?selected?.terms:targeted?selectedSub:selectedPlan;
   if(details){for(const k of ['name','tenantId','planId','planVersionId','versionId','paidAmount','currency','amount','channelsLimit','postsLimit','postTypes','durationDays','originalDurationDays','originalStartsAt','originalEndsAt','paidCurrency','proposedDurationDays','proposedStartAt','proposedEndAt','startsAt','endsAt'])if(details[k]!=null)summary.append(el('div','',M(k)+': '+toCell(details[k])));if(reviewing&&details.limits)for(const k of ['channelsLimit','postsLimit','postTypes'])if(details.limits[k]!=null)summary.append(el('div','',M(k)+': '+toCell(details.limits[k])));}
   validForm=reviewing?owner&&!!selected:targeted?!!selectedSub:!!selectedPlan;view.save.disabled=!validForm;if(!validForm)summary.append(el('p','',M('proposalMissing')));
  };
  for(const f of [action,kind,tenant,target,plan,duration,reason,proposal,decision]){f.addEventListener('change',toggle);f.addEventListener('input',()=>confirm.checked=false);}toggle();
 }
 if(section==='admin-users'){
  note(M('adminUserNote'));administratorRows=normalizeAdminUsers(rendered).items.filter(userEditable);if(!administratorRows.length){view.notify(M('adminSelectionMissing'));return;}
  const choice=field('administratorChoice','select',{required:true},[['',M('select')],...administratorRows.map((r,i)=>[String(i),(r.display_name??r.id)+' · '+r.id+' · '+r.tenant_id])]);
  const disabled=field('disabled','checkbox'),confirm=field('confirm','checkbox',{required:true});
  disabled.parentElement.children[0].textContent=M('adminDisabled');
  const label=confirm.parentElement.children[0];
  const refresh=({changed=false}={})=>{const row=choice.value===''?null:administratorRows[Number(choice.value)];if(!changed)disabled.checked=row?.disabled===true;confirm.checked=false;disabled.disabled=!row;confirm.disabled=!row||disabled.checked===row.disabled;label.textContent=M(disabled.checked?'adminConfirmDisable':'adminConfirmRestore');validForm=!!row&&disabled.checked!==row.disabled;view.save.disabled=!validForm;view.notify(row&&!validForm?M('adminNoChange'):'');};
  choice.addEventListener('change',()=>refresh());disabled.addEventListener('change',()=>refresh({changed:true}));refresh();
 }
 if(section==='admin-channels'){
  note(M('adminChannelNote'));administratorRows=normalizeAdminChannels(rendered).items.filter(channelEditable);if(!administratorRows.length){view.notify(M('adminSelectionMissing'));return;}
  const choice=field('administratorChoice','select',{required:true},[['',M('select')],...administratorRows.map((r,i)=>[String(i),(r.title??r.id)+' · '+r.id+' · '+r.tenant_id])]);
  const paused=field('paused','checkbox'),timezone=field('timezone','text',{required:true,maxLength:128,dir:'ltr'}),quietStart=field('quietStart','time',{required:true}),quietEnd=field('quietEnd','time',{required:true}),mode=field('publicationMode','select',{required:true},[['draft',M('draft')],['approval',M('approval')]]),confirm=field('confirm','checkbox',{required:true});
  confirm.parentElement.children[0].textContent=M('adminConfirmChannel');
  const settings=[paused,timezone,quietStart,quietEnd,mode,confirm];
  const refresh=()=>{const r=choice.value===''?null:administratorRows[Number(choice.value)];for(const f of settings)f.disabled=!r;confirm.checked=false;paused.checked=r?.paused===true;if(r){if(r.verified!==true){paused.checked=true;paused.disabled=true;}timezone.value=r.time_zone;quietStart.value=r.quiet_start;quietEnd.value=r.quiet_end;mode.value=r.publication_mode;}else{timezone.value='';quietStart.value='';quietEnd.value='';mode.value='draft';}validForm=!!r;view.save.disabled=!r;};
  choice.addEventListener('change',refresh);for(const f of settings.slice(0,-1)){f.addEventListener('change',()=>confirm.checked=false);f.addEventListener('input',()=>confirm.checked=false);}refresh();
 }
 if(section==='admin-bot-health'){
  note(M('botHealthNote'));const row=normalizeBotHealth(rendered).items[0],actions=botHealthActions(row);
  if(!actions.length){view.notify(M('botHealthUnavailable'));return;}
  const action=field('action','select',{required:true},actions.map(a=>[a,M(a)]));
  const confirm=field('confirm','checkbox',{required:true});
  const label=confirm.parentElement.children[0];const toggle=()=>{confirm.checked=false;label.textContent=M(action.value==='suspend'?'suspendConfirm':action.value==='enable'?'enableConfirm':'verifyConfirm');};
  action.addEventListener('change',toggle);toggle();
 }
 if(section==='draft-generation'){
  note(M('generationNote'));const enabled=rendered.enabled===true;
  let channels=[];if(enabled){view.notify(M('request'));try{channels=normalizePayload(await api(PATH+'channels')).items.filter(r=>r.verified===true&&validChannelId(r.id));}catch{}if(!view.dialog.open||session!==identity)return;view.notify('');}
  const action=field('generationAction','select',{required:true},[['lookup',M('lookupGeneration')],...(enabled&&channels.length?[['create',M('createGeneration')]]:[])]);
  const requestId=field('requestId','text',{required:true,maxLength:128,dir:'ltr',spellcheck:false});
  const channel=field('channelId','select',{required:true},[['',M('select')],...channels.map(r=>[r.id,(r.title??r.id)+' · '+r.id])]);
  const confirm=field('generationConfirm','checkbox',{required:true});
  const output=el('div','review-preview');output.setAttribute('aria-live','polite');view.form.insertBefore(output,view.response);
  let generation=0,controller=null,pendingId=null;
  const toggle=(clear=true)=>{const creating=action.value==='create';for(const f of [channel,confirm]){f.disabled=!creating;f.parentElement.hidden=!creating;}requestId.disabled=creating;requestId.parentElement.hidden=creating;confirm.checked=false;view.save.disabled=false;if(clear)output.replaceChildren();};
  function showResult(data){output.replaceChildren();if(!data.items.length){output.append(el('p','',M('generationNotFound')));return;}for(const row of data.items){const block=el('div','sample-entry');for(const k of ['requestId','state','postId','code','duplicate'])if(row[k]!=null)block.append(el('strong','',lang==='fa'?faField(k)??M(k):M(k)),el('p','sample-text',displayCell(row[k],k)));if(row.postId){const go=el('button','secondary compact',label(getView(identity.user.role,'drafts')));go.type='button';go.addEventListener('click',()=>{view.dialog.close();select('drafts',true);});block.append(go);}output.append(block);}}
  action.addEventListener('change',()=>{generation++;controller?.abort();toggle();});toggle();
  view.dialog.addEventListener('close',()=>{generation++;controller?.abort();output.replaceChildren();},{once:true});
  view.form.addEventListener('submit',async e=>{
   e.preventDefault();if(!view.dialog.open||session!==identity||view.save.disabled)return;
   const lookup=action.value!=='create';let id;
   if(lookup){id=requestId.value.trim();if(!requestUuid(id)){view.notify(M('invalid'),true);return;}}
   else{if(!enabled||!channels.some(r=>r.id===channel.value)||!confirm.checked||pendingId){view.notify(M('invalid'),true);return;}try{id=globalThis.crypto.randomUUID();}catch{view.notify(M('unknownFailure'),true);return;}pendingId=id;}
   const rev=++generation;controller?.abort();controller=new AbortController();view.setBusy(true);action.disabled=true;channel.disabled=true;confirm.disabled=true;requestId.disabled=true;view.notify(M('saving'));output.replaceChildren();
   try{const data=lookup?await fetchGenerationStatus(id,identity,globalThis.fetch,controller.signal):await generateDraft({channelId:channel.value,requestId:id},identity,enabled);if(rev!==generation||!view.dialog.open||session!==identity)return;showResult(data);view.notify(lookup?'':M('generationRequested'));}
   catch(err){if(rev===generation&&view.dialog.open&&session===identity)view.notify(err.status===403?T('forbidden'):err.status===409?M('generationDisabled'):M('generationUnknown'),true);}
   finally{if(view.dialog.open&&session===identity){view.setBusy(false);action.disabled=false;if(!lookup){action.value='lookup';toggle(false);requestId.value=id;output.append(el('p','',M('requestId')+': '+id));}else toggle(false);}}
  });return;
 }
 if(section==='profile-samples'){
  note(M('sampleNote'));const channels=profileChoices(rendered);if(!channels.length){view.notify(M('profileMissing'));return;}
  const channel=field('sampleChannel','select',{required:true},[['',M('select')],...channels.map(r=>[r.channelId,(r.title??r.channelId)+' · '+r.channelId])]);
  const list=el('div','review-preview');list.setAttribute('aria-live','polite');view.form.insertBefore(list,view.response);
  const action=field('sampleAction','select',{required:true},[['add',M('addSample')],['revoke',M('revokeSample')]]);
  const txt=field('sampleText','textarea',{required:true,maxLength:4000,rows:6});
  const rights=field('rights','select',{required:true},sampleRights.map(r=>[r,M(r)]));
  const evidence=field('sampleEvidence','text',{required:true,maxLength:800});
  const attribution=field('sampleAttribution','text',{maxLength:400});
  const expires=field('sampleExpires','datetime-local',{required:true});
  const consent=field('sampleConfirm','checkbox',{required:true});
  const choice=field('sampleChoice','select',{required:true},[['',M('select')]]);
  const revoke=field('sampleRevokeConfirm','checkbox',{required:true});
  const addFields=[txt,rights,evidence,attribution,expires,consent],revokeFields=[choice,revoke];
  let generation=0,controller=null,loaded=false;
  const toggle=()=>{const removing=action.value==='revoke';for(const f of addFields){f.disabled=removing||!loaded;f.parentElement.hidden=removing;}for(const f of revokeFields){f.disabled=!removing||!loaded;f.parentElement.hidden=!removing;}action.disabled=!loaded;validForm=loaded&&(!removing||sampleRows.length>0&&sampleRows.some(r=>r.id===choice.value));view.save.disabled=!validForm;};
  const reset=()=>{txt.value='';evidence.value='';attribution.value='';expires.value='';consent.checked=false;revoke.checked=false;};
  const get=async()=>{
   const revision=++generation;controller?.abort();controller=new AbortController();loaded=false;sampleRows=[];sampleChannel=null;reset();toggle();list.replaceChildren();if(!channels.some(r=>r.channelId===channel.value)){list.textContent=M('sampleChannels');return;}
   const selected=channel.value;list.textContent=T('loading');view.notify('');
   try{
    const rows=await fetchProfileSamples(selected,identity,globalThis.fetch,controller.signal);
    if(revision!==generation||!view.dialog.open||session!==identity||channel.value!==selected)return;
    sampleRows=rows;sampleChannel=selected;loaded=true;list.replaceChildren();list.append(el('strong','',M('sampleLoaded')+' · '+rows.length));
    if(!rows.length)list.append(el('p','',M('sampleEmpty')));
    for(const row of rows){const block=el('div','sample-entry');block.append(el('span','eyebrow',M(row.rights)+' · '+row.expiresAt.slice(0,10)),el('p','sample-text',row.text));if(row.attribution)block.append(el('small','',row.attribution));list.append(block);}
    choice.replaceChildren();const blank=el('option','',M('select'));blank.value='';choice.append(blank);for(const row of rows){const o=el('option','',row.text.slice(0,64)+' · '+row.id);o.value=row.id;choice.append(o);}choice.value='';toggle();
   }catch(err){if(revision===generation&&view.dialog.open&&session===identity){list.textContent=M('sampleUnavailable');view.notify(err.status===403?T('forbidden'):M('sampleUnavailable'),true);}}
  };
  action.addEventListener('change',()=>{reset();toggle();});choice.addEventListener('change',()=>{revoke.checked=false;toggle();});channel.addEventListener('change',get);
  view.dialog.addEventListener('close',()=>{generation++;controller?.abort();reset();sampleRows=[];sampleChannel=null;list.replaceChildren();},{once:true});toggle();
 }
 if(section==='profiles'){
  note(M('profileNote'));profileRows=profileChoices(rendered);
  if(!profileRows.length){view.notify(M('profileMissing'));return;}
  const choose=field('profileChoice','select',{required:true},[['',M('select')],...profileRows.map((r,i)=>[String(i),(r.title??r.channelId)+' · '+r.channelId])]);
  const limitNote=el('p','form-note');view.form.insertBefore(limitNote,view.response);
  const fields={};fields.language=field('profileLanguage','text',{required:true,maxLength:32,dir:'ltr',placeholder:'ckb / fa / en'});
  for(const key of ['Topic','Style','Tone'])fields[key.toLowerCase()]=field('profile'+key,'text',{required:key!=='Tone',maxLength:240});
  fields.minChars=field('minChars','number',{required:true,min:'10',max:'3000',step:'1'});fields.maxChars=field('maxChars','number',{required:true,min:'10',max:'3000',step:'1'});
  fields.emojiPolicy=field('emojiPolicy','select',{required:true},[['',M('select')],...profileEmojiPolicies.map(k=>[k,M(k)])]);fields.emojis=field('emojis','textarea',{rows:2,maxLength:500});fields.hashtags=field('hashtags','textarea',{rows:3,maxLength:440});fields.signature=field('signature','textarea',{rows:2,maxLength:350});fields.restrictions=field('restrictions','textarea',{rows:4,maxLength:1400});
  const group=el('fieldset','type-options');group.append(el('legend','',M('types')));view.form.insertBefore(group,view.response);
  for(const type of profileTypes){const label=el('label','type-option'),input=el('input');input.type='checkbox';input.value=type;profileTypeInputs.push(input);label.append(input,el('span','',M(type)));group.append(label);}
  const fill=()=>{
   const r=choose.value===''?null:profileRows[Number(choose.value)],p=r?.profile??{};
   for(const k of ['language','topic','style','tone','minChars','maxChars','emojiPolicy','signature'])fields[k].value=scalar(p[k])&&p[k]!==null?String(p[k]):'';
   fields.emojis.value=Array.isArray(p.emojis)?p.emojis.join(', '):'';fields.hashtags.value=Array.isArray(p.hashtags)?p.hashtags.map(h=>String(h).startsWith('#')?h:'#'+h).join('\n'):'';fields.restrictions.value=Array.isArray(p.restrictions)?p.restrictions.join('\n'):'';
   for(const f of Object.values(fields))f.disabled=!r;fields.maxChars.max=String(r?.limits.maxChars??3000);fields.minChars.max=String(r?.limits.maxChars??3000);
   for(const item of profileTypeInputs){item.disabled=!r||!r.limits.postTypes.includes(item.value);item.parentElement.hidden=item.disabled;item.checked=!item.disabled&&Array.isArray(p.types)&&p.types.includes(item.value);}
   limitNote.textContent=r?M('profileLimits')+': '+r.limits.maxChars+' · '+r.limits.postTypes.join(', ')+' · '+M('revision')+': '+r.revision:M('profileMissing');view.save.disabled=!r;
  };
  choose.addEventListener('change',fill);fields.emojiPolicy.addEventListener('change',()=>{if(fields.emojiPolicy.value==='none')fields.emojis.value='';});fill();
 }

 if(section==='admin-providers'){
  note(M('providerNote'));catalogRows=modelChoices({items:rendered.items});
  const id=field('id','text',{required:true,maxLength:128,dir:'ltr',spellcheck:false});
  if(catalogRows.length){const choices=el('datalist');choices.id='available-model-ids';for(const r of catalogRows){const option=el('option');option.value=r.id;choices.append(option);}view.form.append(choices);id.setAttribute('list',choices.id);}
  field('providerId','select',{required:true},[['freemodel','FreeModel']]);
  const group=el('fieldset','type-options');group.append(el('legend','',M('roles')));
  for(const role of ['writer','editor']){const label=el('label','type-option'),box=el('input');box.type='checkbox';box.value=role;roleInputs.push(box);label.append(box,el('span','',M(role)));group.append(label);}view.form.insertBefore(group,view.response);
  for(const [name,min,max] of [['priority',0,100000],['inputMicrousdPerMillionTokens',0,1e12],['outputMicrousdPerMillionTokens',0,1e12],['timeoutMs',100,120000]])field(name,'number',{required:true,min:String(min),max:String(max),step:'1',inputMode:'numeric'});
  field('enabled','checkbox',{checked:false});
  const fillConfigured=()=>{const r=catalogRows.find(x=>x.id===id.value);for(const n of roleInputs)n.checked=!!r?.roles.includes(n.value);for(const k of ['priority','inputMicrousdPerMillionTokens','outputMicrousdPerMillionTokens','timeoutMs'])values[k].value=r?.[k]??'';values.enabled.checked=r?.enabled===true;};
  id.addEventListener('change',fillConfigured);
  // Only fresh stored model metadata; this GET never calls the provider.
  const officialCopy=({en:{label:'Choose from the saved official catalog',missing:'No current catalog with eligible priced chat models. Inspect the official catalog first; manual editing is still available.',note:'Price fields are prefilled from the official observation. Review roles, prices and enabled status before saving.'},fa:{label:'انتخاب از فهرست رسمی ذخیره‌شده',missing:'فهرست تازه‌ای با مدل متنی قیمت‌دار در دسترس نیست. ابتدا فهرست رسمی را بررسی کنید؛ ویرایش دستی همچنان ممکن است.',note:'قیمت‌ها از فهرست رسمی تکمیل می‌شوند. نقش‌ها، قیمت‌ها و وضعیت فعال بودن را پیش از ذخیره بررسی کنید.'},ckb:{label:'هەڵبژاردن لە لیستی فەرمی تۆمارکراو',missing:'لیستی نوێی مۆدێلی دەقی نرخدار بەردەست نییە. لیستی فەرمی بپشکنە؛ ڕێکخستنی دەستی بەردەستە.',note:'نرخەکان لە لیستی فەرمی پڕ دەکرێنەوە. پێش تۆمارکردن ڕۆڵ و نرخ و دۆخ بپشکنە.'}})[lang];
  let official=[];
  try{const r=await api(PATH+'admin/provider-catalog');if(r?.catalogVerified===true&&boundedInt(r.revision,1,2147483647)){
   official=normalizeProviderCatalog(r,r.revision).models.filter(m=>m.type==='chat'&&boundedInt(m.contextWindow,1)&&boundedInt(m.inputMicrousdPerMillionTokens,1,1e12)&&boundedInt(m.outputMicrousdPerMillionTokens,1,1e12));
  }}catch{}
  if(!view.dialog.open||session!==identity||current?.id!==section)return;
  if(official.length){
   const selectModel=view.addField('officialModelChoice','select',{},[['',M('select')],...official.map(m=>[m.id,m.id])]);selectModel.parentElement.children[0].textContent=officialCopy.label;
   view.form.insertBefore(selectModel.parentElement,id.parentElement);note(officialCopy.note);
   selectModel.addEventListener('change',()=>{
    if(!view.dialog.open||session!==identity||current?.id!==section)return;
    const m=official.find(x=>x.id===selectModel.value);if(!m)return;
    id.value=m.id;fillConfigured();const existing=catalogRows.find(r=>r.id===m.id);
    for(const k of ['inputMicrousdPerMillionTokens','outputMicrousdPerMillionTokens']){
     const prior=Number(existing?.[k]);values[k].value=String(Math.max(m[k],Number.isSafeInteger(prior)&&prior>=0&&prior<=1e12?prior:0));
    }
    if(!existing){values.priority.value='100';values.timeoutMs.value='60000';values.enabled.checked=false;}
   });
  }else note(officialCopy.missing);
 }
 if(section==='admin-prompts'){
  note(M('promptNote'));
  const action=field('action','select',{required:true},[['create_version',M('create_version')],['activate_version',M('activate_version')]]);
  const language=field('language','text',{required:true,maxLength:24,placeholder:'fa / ckb / en',dir:'ltr',spellcheck:false});
  const topic=field('topic','text',{required:true,maxLength:64,placeholder:'poetry',dir:'ltr',spellcheck:false});
  const scope=field('scope','select',{required:true},[['global',M('global')],['language',M('languageScope')],['topic',M('topicScope')]]);
  const content=field('content','textarea',{required:true,maxLength:4000,rows:7});
  versionRows=(rendered.items??[]).filter(r=>validIdentifier(r.promptId??r.prompt_id)&&validIdentifier(r.versionId??r.version_id)&&typeof r.content==='string').slice(0,200);
  const versions=field('versionChoice','select',{required:true},[['',M('select')],...versionRows.map((r,i)=>[String(i),[r.language,r.topic,r.scope,r.version!=null?'v'+r.version:r.versionId??r.version_id,r.active===true?M('versionActive'):r.active===false?M('versionInactive'):T('unknown')].filter(x=>x!=null).join(' · ')])]);
  const body=preview(),versionNote=el('p','form-note',M('versionNote'));view.form.insertBefore(versionNote,view.response);
  const confirm=field('confirmVersion','checkbox',{checked:false});
  const toggle=()=>{
   const create=action.value==='create_version';
   for(const input of [language,topic,scope,content]){input.disabled=!create;input.parentElement.hidden=!create;}
   for(const input of [versions,confirm]){input.disabled=create;input.parentElement.hidden=create;}
   body.hidden=create;versionNote.hidden=create;confirm.checked=false;
   const r=versions.value===''?null:versionRows[Number(versions.value)];
   body.textContent=r?.content??M('noVersions');view.save.disabled=!create&&!r;
  };
  action.addEventListener('change',toggle);versions.addEventListener('change',toggle);toggle();
 }
 if(section==='admin-sources'){
  note(M('sourceNote'));sourceRows=(rendered.items??[]).filter(r=>validIdentifier(r.sourceId??r.source_id??r.id)&&validIdentifier(r.tenantId??r.tenant_id)).slice(0,200);
  const source=field('sourceChoice','select',{required:true},[['',M('select')],...sourceRows.map((r,i)=>[String(i),[r.tenantId??r.tenant_id,r.channelId??r.channel_id,r.kind,r.sourceId??r.source_id??r.id].filter(x=>x!=null).join(' · ')])]);
  const box=preview(),decision=field('decision','select',{required:true},[['',M('select')],['approve',M('approve')],['reject',M('reject')]]);
  const reviewNote=field('permissionNote','textarea',{required:true,maxLength:1000,rows:4});const confirm=field('confirmSource','checkbox',{checked:false});
  const toggle=()=>{
   const r=source.value===''?null:sourceRows[Number(source.value)];
   box.textContent=r?[r.kind,r.uri,r.permission,r.reviewState,r.rights,r.evidence,r.expiresAt,r.maxAgeHours,r.enabled===true?M('fetchEnabled'):r.enabled===false?M('fetchDisabled'):T('unknown')].filter(x=>x!==undefined&&x!==null).join('\n'):M('noSources');
   confirm.checked=false;confirm.parentElement.hidden=decision.value!=='approve';confirm.disabled=decision.value!=='approve';
   view.save.disabled=!r||!decision.value;reviewNote.disabled=!r;
  };
  source.addEventListener('change',()=>{reviewNote.value='';toggle();});decision.addEventListener('change',toggle);toggle();
 }
 if(section==='schedule'){
  note(M('queueNote')+' '+M('timeZoneLabel')+': '+Intl.DateTimeFormat().resolvedOptions().timeZone);
  view.notify(M('request'));try{const admission=await api(PATH+'publication-status');if(admission?.enabled!==true||!boundedInt(admission.revision,1,2147483646)){view.notify(M('publicationDisabled'));return;}publicationRevision=admission.revision;draftRows=normalizePayload(await api(PATH+'drafts')).items.filter(r=>r.kind==='text'&&['draft','approved'].includes(r.state)&&validIdentifier(r.id??r.postId)&&validChannelId(r.channel_id??r.channelId));}catch{if(view.dialog.open)view.notify(M('unknownFailure'),true);return;}
  if(!view.dialog.open||session!==identity)return;
  if(!draftRows.length){view.notify(M('noDrafts'));return;}
  view.notify('');const choose=field('draftChoice','select',{required:true},[['',M('select')],...draftRows.map((r,i)=>[String(i),(r.channel_id??r.channelId)+' · '+(r.id??r.postId)])]);
  const box=preview(),start=field('scheduledAt','datetime-local',{required:true}),expiry=field('expiresAt','datetime-local',{required:true}),confirm=field('confirmQueue','checkbox',{checked:false});
  choose.addEventListener('change',()=>{box.textContent=choose.value===''?'':draftRows[Number(choose.value)]?.body??'';confirm.checked=false;});
 }
 if(section==='admin-plans'){
  note(M('planNote'));
  const id=field('planId','text',{required:true,maxLength:64,pattern:'[a-z0-9_\\-]{1,64}',spellcheck:false,autocapitalize:'off',dir:'ltr'});
  const knownIds=[...new Set((rendered.items??[]).map(r=>r.planId??r.plan_id??r.id).filter(v=>typeof v==='string'&&/^[a-z0-9_-]{1,64}$/.test(v)))].slice(0,100);
  if(knownIds.length){const choices=el('datalist');choices.id='available-plan-ids';for(const value of knownIds){const option=el('option');option.value=value;choices.append(option);}view.form.append(choices);id.setAttribute('list',choices.id);}
  note(M('planIdNote'));field('name','text',{required:true,maxLength:128});const stars=field('starsEnabled','checkbox',{checked:false}),amount=field('amount','number',{required:true,min:'1',max:'2147483647',step:'1',inputMode:'numeric'});note(M('webOnlyPlanNote'));const toggleStars=()=>{amount.disabled=!stars.checked;amount.required=stars.checked;amount.parentElement.hidden=!stars.checked;if(!stars.checked)amount.value='';};stars.addEventListener('change',toggleStars);toggleStars();field('durationDays','number',{required:true,min:'1',max:'3660',step:'1',inputMode:'numeric'});
  field('channelsLimit','number',{required:true,min:'1',max:String(Number.MAX_SAFE_INTEGER),step:'1',inputMode:'numeric'});field('postsLimit','number',{required:true,min:'1',max:String(Number.MAX_SAFE_INTEGER),step:'1',inputMode:'numeric'});
  const group=el('fieldset','type-options');group.append(el('legend','',M('postTypes')));
  for(const kind of planPostTypes){const label=el('label','type-option'),box=el('input');box.type='checkbox';box.value=kind;typeInputs.push(box);label.append(box,el('span','',M(kind)));group.append(label);}
  view.form.insertBefore(group,view.response);field('active','checkbox',{checked:false});
  const media=field('includeMedia','checkbox',{checked:false});note(M('mediaLimitsNote'));
  const mediaControls=[];for(const [name,max] of [['maxFileBytes',32*1024*1024],['maxTenantBytes',Number.MAX_SAFE_INTEGER],['maxTenantAssets',1000]])mediaControls.push(field(name,'number',{required:true,min:'1',max:String(max),step:'1',inputMode:'numeric'}));
  const toggleMedia=()=>{for(const control of mediaControls){control.disabled=!media.checked;control.parentElement.hidden=!media.checked;if(!media.checked)control.value='';}};media.addEventListener('change',toggleMedia);toggleMedia();
  const include=field('includeAI','checkbox',{checked:false}),aiNote=el('p','form-note',M('aiNote'));view.form.insertBefore(aiNote,view.response);
  const aiCard=el('fieldset','ai-policy');aiCard.append(el('legend','',M('includeAI')));view.form.insertBefore(aiCard,view.response);aiCard.hidden=true;
  const modelGroup=el('fieldset','type-options ai-model-options');modelGroup.append(el('legend','',M('allowedModelIds')));aiCard.append(modelGroup);
  for(const scope of capScopes){const sectionBox=el('fieldset','cap-grid');sectionBox.append(el('legend','',M(scope)));for(const k of capFields){const input=inputField(sectionBox,k,'number',{required:true,min:'1',max:String(Number.MAX_SAFE_INTEGER),step:'1',inputMode:'numeric'});aiFields[scope+'.'+k]=input;}aiCard.append(sectionBox);}
  for(const [name,min,max] of [['maxOutputTokens',16,4096],['maxAttempts',2,4],['maxChars',10,3000]])aiFields[name]=inputField(aiCard,name,'number',{required:true,min:String(min),max:String(max),step:'1',inputMode:'numeric'});
  aiFields.requiresSources=inputField(aiCard,'requiresSources','select',{required:true},[['',M('select')],['true',M('requiredSources')],['false',M('optionalSources')]]);
  void planTemplates({view,values,typeInputs,lang,load:()=>api(PATH+'admin/plan-templates'),save:body=>{
   if(session!==identity||!view.dialog.open)throw Error('session_changed');
   return api(PATH+'admin/plan-templates',{method:'POST',csrfToken:identity.csrfToken,body})
  }});
  let catalogLoaded=false,loadingCatalog=false;
  const toggleFields=()=>{aiCard.hidden=!include.checked;for(const control of aiCard.querySelectorAll('input,select'))control.disabled=!include.checked;};
  toggleFields();
  include.addEventListener('change',async()=>{
   if(!include.checked){toggleFields();view.save.disabled=false;view.notify('');return;}
   if(loadingCatalog)return;
   if(!catalogLoaded){loadingCatalog=true;include.disabled=true;view.save.disabled=true;view.notify(M('request'));try{catalogRows=modelChoices(await api(PATH+'admin/providers'));catalogLoaded=true;}catch{catalogRows=[];}finally{loadingCatalog=false;include.disabled=false;}}
   if(!view.dialog.open||session!==identity)return;
   if(!catalogRows.length){include.checked=false;include.disabled=true;toggleFields();view.save.disabled=false;view.notify(M('catalogMissing'),true);return;}
   if(!modelInputs.length)for(const model of catalogRows){const label=el('label','type-option'),input=el('input');input.type='checkbox';input.value=model.id;modelInputs.push(input);label.append(input,el('span','',model.id+' · '+(model.enabled===true?M('catalogEnabled'):model.enabled===false?M('catalogDisabled'):T('unknown'))+' · '+model.roles.join('/')));modelGroup.append(label);}
   toggleFields();view.save.disabled=false;view.notify('');
  });
 }
 if(section==='admin-provider-credential'){
  note(M('credentialNote'));const row=normalizeCredentialPayload(rendered).items[0];
  if(!row){view.notify(M('credentialMissing'),true);return;}
  const action=field('credentialAction','select',{required:true},[['configure',M('configure')],...(row.configured?[['revoke',M('revoke')]]:[])]);
  const secret=field('secret','password',{required:true,minLength:8,maxLength:512,autocomplete:'new-password',spellcheck:false,autocapitalize:'off',dir:'ltr'});
  const confirm=field('confirmDedicated','checkbox',{required:true}),remove=field('confirmCredentialRevoke','checkbox',{required:true});
  const toggle=()=>{const revoking=action.value==='revoke';secret.value='';confirm.checked=false;remove.checked=false;for(const f of [secret,confirm]){f.disabled=revoking;f.parentElement.hidden=revoking;}remove.disabled=!revoking;remove.parentElement.hidden=!revoking;};
  action.addEventListener('change',toggle);toggle();view.dialog.addEventListener('close',()=>{secret.value='';},{once:true});
 }
 if(section==='admin-promotions'){
  note(M('promotionNote'));const rows=normalizePromotionPayload(rendered).items.filter(r=>r.active===true);
  const action=field('promotionAction','select',{required:true},[['create',M('create')],...(rows.length?[['disable',M('disable')]]:[])]);
  const select=field('promotionChoice','select',{required:true},[['',M('select')],...rows.map(r=>[r.promotionId,r.promotionId+' · '+(r.planId??'—')])]);const confirm=field('confirmDisable','checkbox',{required:true});
  const code=field('code','text',{required:true,minLength:6,maxLength:32,dir:'ltr',spellcheck:false});
  const kind=field('kind','select',{required:true},[['coupon',M('coupon')],['referral',M('referral')]]);
  const discountType=field('discountType','select',{required:true},[['basis_points',M('basis_points')],['fixed_xtr',M('fixed_xtr')]]);
  const discountValue=field('discountValue','number',{required:true,min:'1',max:'9999',step:'1'});
  const planId=field('planId','text',{required:true,maxLength:64,dir:'ltr'});
  const startsAt=field('startsAt','datetime-local',{required:true}),expiresAt=field('expiresAt','datetime-local',{required:true}),maxRedemptions=field('maxRedemptions','number',{required:true,min:'1',max:'100000',step:'1'});
  const referrer=field('referrerTenantId','text',{required:true,maxLength:128,dir:'ltr'}),eligible=field('eligibleTenantId','text',{maxLength:128,dir:'ltr'}),payer=field('eligiblePayerId','text',{maxLength:128,dir:'ltr'}),first=field('firstPurchaseOnly','checkbox');
  const controls=[code,kind,discountType,discountValue,planId,startsAt,expiresAt,maxRedemptions,referrer,eligible,payer,first];
  const toggle=()=>{const disabling=action.value==='disable',referral=kind.value==='referral';for(const f of controls){f.disabled=disabling;f.parentElement.hidden=disabling;}for(const f of [select,confirm]){f.disabled=!disabling;f.parentElement.hidden=!disabling;}referrer.disabled=disabling||!referral;referrer.parentElement.hidden=referrer.disabled;if(referral)first.checked=true;discountValue.max=discountType.value==='basis_points'?'9999':'2147483647';};
  action.addEventListener('change',toggle);kind.addEventListener('change',toggle);discountType.addEventListener('change',toggle);toggle();
 }
 if(section==='admin-bot'){
  note(M('botNote'));field('token','password',{required:true,maxLength:116,autocomplete:'off',spellcheck:false,autocapitalize:'off',dir:'ltr'});note(M('botNotice'));
 }
 if(['support','admin-support'].includes(section)){
  const admin=section==='admin-support';
  note(M('supportNote'));supportRows=normalizeSupport(rendered,admin).items;
  const action=field('supportAction','select',{required:true},[...(!admin?[['create',M('createTicket')]]:[]),['view',M('viewTicket')]]);
  const subject=field('subject','text',{required:true,maxLength:320});
  const ticket=field('ticketChoice','select',{required:true},[['',M('select')],...supportRows.map((r,i)=>[String(i),(r.subject??r.id)+' · '+(admin?r.tenant_id+' · ':'')+r.id])]);
  const thread=el('div','review-preview support-thread');thread.setAttribute('aria-live','polite');view.form.insertBefore(thread,view.response);
  const message=field('ticketMessage','textarea',{required:true,maxLength:4000,rows:6});
  const close=admin?field('closeTicket','checkbox'):null;
  let generation=0,controller=null,loaded=false;
  const toggle=()=>{const creating=!admin&&action.value==='create',canReply=!creating&&loaded&&supportTicket&&supportTicket.state!=='closed'&&supportTicket.closed_at===null&&supportTicket.state==='open';subject.disabled=!creating;subject.parentElement.hidden=!creating;ticket.disabled=creating;ticket.parentElement.hidden=creating;thread.hidden=creating;message.disabled=!creating&&!canReply;message.parentElement.hidden=!creating&&!canReply;if(close){close.disabled=!canReply;close.parentElement.hidden=!canReply;}validForm=creating||!!canReply;view.save.disabled=!validForm;};
  const get=async()=>{
   const request=++generation;controller?.abort();controller=new AbortController();loaded=false;supportTicket=null;message.value='';if(close)close.checked=false;thread.replaceChildren();toggle();
   const selected=ticket.value===''?null:supportRows[Number(ticket.value)];if(!selected||action.value==='create')return;
   thread.textContent=T('loading');view.notify('');
   try{const rows=await fetchSupportMessages(selected.id,identity,admin?selected.tenant_id:null,globalThis.fetch,controller.signal);if(request!==generation||!view.dialog.open||session!==identity)return;supportTicket=selected;loaded=true;thread.replaceChildren();thread.append(el('strong','',M('ticketThread')));if(!rows.length)thread.append(el('p','',M('ticketNoMessages')));for(const row of rows){const block=el('div','sample-entry');block.append(el('span','eyebrow',M(row.author_kind)+' · '+(row.created_at??'—')),el('p','sample-text',row.body));thread.append(block);}if(selected.state!=='open'||selected.closed_at!==null)thread.append(el('p','',selected.state==='closed'?M('ticketClosed'):M('ticketReadOnly')));toggle();}
   catch(err){if(request===generation&&view.dialog.open&&session===identity){thread.textContent=err.status===403?T('forbidden'):T('network');view.notify(T('network'),true);}}
  };
  action.addEventListener('change',()=>{subject.value='';message.value='';ticket.value='';get();});ticket.addEventListener('change',get);
  view.dialog.addEventListener('close',()=>{generation++;controller?.abort();thread.replaceChildren();message.value='';subject.value='';supportTicket=null;},{once:true});toggle();
 }
 if(section==='notification-preferences'){
  note(M('noticeIntro'));if(!rendered.confirmed){view.notify(M('noticeNoPrefs'));return;}
  const keys=noticePrefs.filter(k=>rendered.editable[k]===true);
  if(!keys.length){view.notify(M('noticeNoPrefs'));return;}
  for(const key of keys){const control=field(key,'checkbox',{checked:rendered.preferences[key]===true});control.parentElement.children[0].textContent=M(({subscriptionExpiry:'noticeSubscriptionExpiry',quotaUsage:'noticeQuotaUsage',paymentEvents:'noticePaymentEvents'})[key]);}
 }
 if(section==='notifications'){
  note(M('notificationNote'));const rows=rendered.items.filter(r=>r.read_at===null);if(!rows.length){view.notify(M('notificationEmpty'));return;}
  field('notificationId','select',{required:true},[['',M('select')],...rows.map(r=>[r.id,M(r.kind)+' · '+r.target_id])]);
 }
 if(section==='settings')field('locale','select',{required:true,value:isValidLanguage(identity.user.locale)?identity.user.locale:lang},[['fa','فارسی'],['ckb','کوردی'],['en','English']]);
 let channel;
 if(section==='sources'){
  const sourceAction=field('sourceAction','select',{required:true},[['register',M('registerSource')],['consent',M('consentSource')],['revoke',M('revokeSource')]]);
  customerSources=(rendered.items??[]).filter(r=>safeModelId(r.id??r.sourceId)&&validChannelId(r.channel_id??r.channelId)).slice(0,200);
  let rows=[];view.notify(M('request'));try{rows=normalizePayload(await api(PATH+'channels')).items.filter(row=>row.verified===true&&validChannelId(row.id));}catch{}
  if(!view.dialog.open||session!==identity)return;
  const registerNote=el('p','form-note',M('pending'));view.form.insertBefore(registerNote,view.response);
  const channel=field('channelId','select',{required:true},[['',M('select')],...rows.map(row=>[row.id,(row.title??row.id)+' · '+row.id])]);
  const kind=field('kind','select',{required:true},allowedKinds.map(k=>[k,M(k)])),uri=field('uri','text',{required:true,maxLength:500});
  const choose=field('sourceChoice','select',{required:true},[['',M('select')],...customerSources.map((r,i)=>[String(i),[r.channel_id??r.channelId,r.kind,r.uri].filter(Boolean).join(' · ')])]);
  const box=preview(),consentNote=el('p','form-note',M('consentNote'));view.form.insertBefore(consentNote,view.response);
  const rights=field('rights','select',{required:true},[['',M('select')],...sourceRights.map(r=>[r,M(r)])]),evidence=field('evidence','textarea',{required:true,maxLength:400,rows:4}),expiry=field('consentExpiry','datetime-local',{required:true}),age=field('maxAgeHours','number',{required:true,min:'1',max:'720',step:'1',inputMode:'numeric'}),confirm=field('consent','checkbox',{checked:false}),revokeConfirm=field('confirmRevoke','checkbox',{checked:false});
  const visible=(input,show)=>{input.disabled=!show;input.parentElement.hidden=!show;};
  const toggle=()=>{
   const action=sourceAction.value,register=action==='register',consent=action==='consent',revoke=action==='revoke';
   for(const c of [channel,kind,uri])visible(c,register);visible(choose,!register);
   for(const c of [rights,evidence,expiry,age,confirm])visible(c,consent);visible(revokeConfirm,revoke);
   registerNote.hidden=!register;consentNote.hidden=!consent;box.hidden=register;confirm.checked=false;revokeConfirm.checked=false;
   const r=choose.value===''?null:customerSources[Number(choose.value)];
   box.textContent=r?[displayCell(r.kind,'kind'),r.uri,displayCell(r.permission,'permission'),displayCell(r.review_state??r.reviewState,'review_state'),displayCell(r.rights,'rights'),displayCell(r.expires_at??r.expiresAt,'expires_at'),r.enabled===true?M('fetchEnabled'):r.enabled===false?M('fetchDisabled'):T('unknown')].filter(x=>x!==undefined&&x!==null).join('\n'):M('noSources');
   view.save.disabled=register?!rows.length:!r;
   view.notify(register&&!rows.length?M('noChannels'):!register&&!customerSources.length?M('noSources'):'');
  };
  sourceAction.addEventListener('change',toggle);choose.addEventListener('change',()=>{evidence.value='';toggle();});toggle();
 }
 if(['channels','drafts'].includes(section)){
  view.notify(M('request'));
  let rows;
  try{rows=normalizePayload(await api(PATH+'channels')).items.filter(row=>row.verified===true&&validChannelId(row.id));}catch{if(view.dialog.open)view.notify(M('unknownFailure'),true);return;}
  if(!view.dialog.open||session!==identity)return;
  if(!rows.length&&section==='channels'){view.notify(M('noChannels'));return;}
  if(section==='drafts'){
   manualDraftRows=rendered.items.filter(r=>r.editable===true&&r.kind==='text'&&r.state==='draft'&&safeModelId(r.id)&&validChannelId(r.channel_id)&&typeof r.body==='string'&&r.body.trim()&&r.body.length<=4000).slice(0,100);
   const op=field('draftOperation','select',{},[['create',M('draftCreate')],...(manualDraftRows.length?[['edit',M('draftEdit')],['discard',M('draftDiscard')]]:[])]);
   const choose=field('draftChoice','select',{},[['',M('select')],...manualDraftRows.map((r,i)=>[String(i),r.body.slice(0,85)+' · '+r.channel_id])]);
   channel=field('channelId','select',{required:true},[['',M('select')],...rows.map(row=>[row.id,(row.title??row.id)+' · '+row.id])]);
   const bodyField=field('body','textarea',{required:true,maxLength:4000,rows:7}),confirm=field('draftConfirm','checkbox');
   note(M('draftNote'));note(M('noPublish'));view.notify('');
   const refreshDraft=()=>{const create=op.value==='create',discard=op.value==='discard',r=choose.value===''?null:manualDraftRows[Number(choose.value)];choose.disabled=create;choose.parentElement.hidden=create;channel.disabled=!create;channel.parentElement.hidden=!create;bodyField.disabled=discard||(!create&&!r);bodyField.parentElement.hidden=discard;confirm.disabled=!discard||!r;confirm.parentElement.hidden=!discard;confirm.checked=false;bodyField.value=create?'':r?.body??'';validForm=create?rows.length>0:!!r;view.save.disabled=!validForm;};
   op.addEventListener('change',()=>{choose.value='';refreshDraft()});choose.addEventListener('change',refreshDraft);refreshDraft();
  }else{
   channel=field('channelId','select',{required:true},[['',M('select')],...rows.map(row=>[row.id,(row.title??row.id)+' · '+row.id])]);
   view.notify('');
  }
  if(section==='channels'){
   note(M('channelNote'));const paused=field('paused','checkbox');const timezone=field('timezone','text',{required:true,maxLength:128,placeholder:'Asia/Tehran'});const quietStart=field('quietStart','time',{required:true});const quietEnd=field('quietEnd','time',{required:true});
   const mode=field('publicationMode','select',{required:true},[['draft',M('draft')],['approval',M('approval')]]);
   const choose=()=>{
    const row=rows.find(r=>r.id===channel.value);const complete=row&&typeof row.paused==='boolean'&&typeof row.time_zone==='string'&&timePattern.test(row.quiet_start)&&timePattern.test(row.quiet_end)&&['draft','approval'].includes(row.publication_mode);
    validForm=!!complete;for(const control of [paused,timezone,quietStart,quietEnd,mode])control.disabled=!complete;
    if(complete){paused.checked=row.paused;timezone.value=row.time_zone;quietStart.value=row.quiet_start;quietEnd.value=row.quiet_end;mode.value=row.publication_mode;view.notify('');}else view.notify(row?M('completeSettings'):'',!!row);
    view.save.disabled=!validForm;
   };
   choose();channel.addEventListener('change',choose);
  }
 }
 if(!['channels','drafts','admin-sources','sources','profiles','profile-samples','support','admin-support','admin-users','admin-channels','admin-subscription-proposals','schedule-config','admin-schedule-config'].includes(section))view.save.disabled=false;
 view.form.addEventListener('submit',async e=>{
  e.preventDefault();if(!validForm||view.save.disabled||session!==identity)return;
  let target=section,raw={};for(const [name,input] of Object.entries(values))if(!input.disabled)raw[name]=input.type==='checkbox'?input.checked:input.type==='number'?input.valueAsNumber:input.value;
  if(section==='drafts'){
   if(raw.draftOperation==='create')raw={channelId:raw.channelId,body:raw.body};
   else{const r=raw.draftChoice===''?null:manualDraftRows[Number(raw.draftChoice)];if(!r||!['edit','discard'].includes(raw.draftOperation)||raw.draftOperation==='discard'&&raw.draftConfirm!==true){view.notify(M('invalid'),true);return;}target='draft-manage';raw={action:raw.draftOperation,channelId:r.channel_id,postId:r.id,expectedBody:r.body,...(raw.draftOperation==='edit'?{body:raw.body}:{confirm:true})};}
  }
  if(section==='notification-preferences'){
   if(!rendered.confirmed){view.notify(M('noticeNoPrefs'),true);return;}const prefs={};for(const key of noticePrefs)if(rendered.editable[key]===true&&typeof raw[key]==='boolean'&&raw[key]!==rendered.preferences[key])prefs[key]=raw[key];if(!Object.keys(prefs).length){view.notify(M('invalid'),true);return;}raw={preferences:prefs};
  }
  if(['schedule-config','admin-schedule-config'].includes(section)){
   const r=raw.plannerChoice===''?null:plannerRows[Number(raw.plannerChoice)];if(!scheduleConfigEditable(r)||raw.plannerConfirm!==true||r.quotaTimezone!=null&&raw.quotaTimezone!==r.quotaTimezone){view.notify(M('invalid'),true);return;}raw={...(section==='admin-schedule-config'?{tenantId:r.tenantId}:{}),channelId:r.channelId,cadence:raw.cadence,jitterMinutes:raw.jitterMinutes,enabled:raw.enabled,expectedRevision:r.revision,quotaTimezone:raw.quotaTimezone};
  }
  if(section==='admin-subscription-proposals'){
   if(raw.confirmProposal!==true){view.notify(M('invalid'),true);return;}
   if(raw.proposalAction==='review'){
    const selected=raw.proposalChoice===''?null:proposalRows[Number(raw.proposalChoice)];if(roleKey(identity.user.role)!=='super admin'||!selected){view.notify(M('invalid'),true);return;}raw={action:'review',proposalId:selected.proposalId,decision:raw.decision};
   }else{
    let requestId;try{requestId=globalThis.crypto.randomUUID();}catch{view.notify(M('unknownFailure'),true);return;}
    const kind=raw.proposalKind,targeted=['extension','revoke'].includes(kind),selected=targeted?(raw.targetSubscription===''?null:proposalSubscriptions[Number(raw.targetSubscription)]):(raw.proposalPlan===''?null:proposalPlans[Number(raw.proposalPlan)]);if(!selected){view.notify(M('invalid'),true);return;}
    raw={action:'create',requestId,kind,tenantId:targeted?selected.tenantId:raw.proposalTenant,...(targeted?{targetSubscriptionId:selected.subscriptionId}:{planId:selected.planId,planVersionId:selected.versionId}),...(kind==='revoke'?{}:{durationDays:raw.durationDays}),reason:raw.reason};
   }
  }
  if(section==='admin-users'){
   const row=raw.administratorChoice===''?null:administratorRows[Number(raw.administratorChoice)];
   if(!userEditable(row)||raw.confirm!==true||typeof raw.disabled!=='boolean'||raw.disabled===row.disabled){view.notify(M('invalid'),true);return;}raw={action:'set_disabled',userId:row.id,tenantId:row.tenant_id,disabled:raw.disabled,confirm:true};
  }
  if(section==='admin-channels'){
   const row=raw.administratorChoice===''?null:administratorRows[Number(raw.administratorChoice)];
   if(!channelEditable(row)||raw.confirm!==true||row.verified!==true&&values.paused.checked!==true){view.notify(M('invalid'),true);return;}raw={action:'set_channel',tenantId:row.tenant_id,channelId:row.id,paused:values.paused.checked,timezone:raw.timezone,quietStart:raw.quietStart,quietEnd:raw.quietEnd,publicationMode:raw.publicationMode,confirm:true};
  }
  if(section==='admin-bot-health'&&raw.action==='enable'){
   const r=normalizeBotHealth(rendered).items[0];raw={...raw,configRevision:r?.configRevision,lifecycleRevision:r?.lifecycleRevision};
  }
  if(section==='admin-bot-health'&&!botHealthActions(normalizeBotHealth(rendered).items[0]).includes(raw.action)){view.notify(M('invalid'),true);return;}
  if(section==='notifications'&&!rendered.items.some(r=>r.id===raw.notificationId&&r.read_at===null)){view.notify(M('invalid'),true);return;}
  if(['support','admin-support'].includes(section)){
   if(section==='support'&&raw.supportAction==='create')raw={subject:raw.subject,text:raw.ticketMessage};
   else{const chosen=raw.ticketChoice===''?null:supportRows[Number(raw.ticketChoice)];if(!chosen||chosen!==supportTicket){view.notify(M('invalid'),true);return;}if(section==='admin-support')raw={action:'reply',tenantId:chosen.tenant_id,ticketId:chosen.id,text:raw.ticketMessage,close:raw.closeTicket===true};else{target='support-reply';raw={ticketId:chosen.id,text:raw.ticketMessage};}}
  }
  if(section==='profile-samples'){
   if(!sampleChannel||raw.sampleChannel!==sampleChannel){view.notify(M('invalid'),true);return;}
   if(raw.sampleAction==='revoke'){if(!raw.sampleRevokeConfirm||!sampleRows.some(r=>r.id===raw.sampleChoice)){view.notify(M('invalid'),true);return;}target='profile-sample-revoke';raw={channelId:sampleChannel,sampleId:raw.sampleChoice};}
   else{try{raw={channelId:sampleChannel,text:raw.sampleText,consent:raw.sampleConfirm===true,rights:raw.rights,evidence:raw.sampleEvidence,expiresAt:localIso(raw.sampleExpires),...(raw.sampleAttribution?.trim()?{attribution:raw.sampleAttribution}:{})};}catch{view.notify(M('invalid'),true);return;}}
  }
  if(section==='profiles'){
   const r=raw.profileChoice===''?null:profileRows[Number(raw.profileChoice)],splitLines=v=>String(v??'').split(/[\n,،]+/u).map(x=>x.trim()).filter(Boolean);
   if(!r){view.notify(M('invalid'),true);return;}
   const profile={language:raw.profileLanguage,topic:raw.profileTopic,style:raw.profileStyle,...(raw.profileTone?.trim()?{tone:raw.profileTone}:{}),minChars:raw.minChars,maxChars:raw.maxChars,emojiPolicy:raw.emojiPolicy,emojis:splitLines(raw.emojis),hashtags:splitLines(raw.hashtags),signature:raw.signature??'',types:profileTypeInputs.filter(box=>!box.disabled&&box.checked).map(box=>box.value),restrictions:splitLines(raw.restrictions)};
   if(!validateProfileLimits(profile,r.limits)){view.notify(M('invalid'),true);return;}
   raw={channelId:r.channelId,expectedRevision:r.revision,profile};
  }
  if(section==='admin-providers')raw.roles=roleInputs.filter(box=>box.checked).map(box=>box.value);
  if(section==='sources'){
   if(raw.sourceAction==='register'){raw={channelId:raw.channelId,kind:raw.kind,uri:raw.uri,permission:'pending'};}
   else{
    const row=raw.sourceChoice===''?null:customerSources[Number(raw.sourceChoice)];
    if(!row||raw.sourceAction==='consent'&&!raw.consent||raw.sourceAction==='revoke'&&!raw.confirmRevoke){view.notify(M('invalid'),true);return;}
    const base={channelId:row.channel_id??row.channelId,sourceId:row.id??row.sourceId};
    if(raw.sourceAction==='consent'){target='source-consent';try{raw={...base,consent:true,rights:raw.rights,evidence:raw.evidence,expiresAt:localIso(raw.consentExpiry),maxAgeHours:raw.maxAgeHours};}catch{view.notify(M('invalid'),true);return;}}
    else if(raw.sourceAction==='revoke'){target='source-revoke';raw=base;}else{view.notify(M('invalid'),true);return;}
   }
  }
  if(section==='admin-prompts'){
   if(raw.action==='activate_version'){
    const selected=raw.versionChoice===''?null:versionRows[Number(raw.versionChoice)];
    if(!selected||!raw.confirmVersion){view.notify(M('invalid'),true);return;}
    raw={action:'activate_version',promptId:selected.promptId??selected.prompt_id,versionId:selected.versionId??selected.version_id};
   }else raw={action:'create_version',language:raw.language,topic:raw.topic,scope:raw.scope,content:raw.content};
  }
  if(section==='admin-sources'){
   const selected=raw.sourceChoice===''?null:sourceRows[Number(raw.sourceChoice)];
   if(!selected||raw.decision==='approve'&&!raw.confirmSource){view.notify(M('invalid'),true);return;}
   raw={sourceId:selected.sourceId??selected.source_id??selected.id,tenantId:selected.tenantId??selected.tenant_id,decision:raw.decision,permissionNote:raw.permissionNote};
  }
  if(section==='schedule'){
   const selected=raw.draftChoice===''?null:draftRows[Number(raw.draftChoice)];
   if(!selected||!raw.confirmQueue||!publicationRevision||typeof selected.body!=='string'){view.notify(M('invalid'),true);return;}
   try{raw={postId:selected.id??selected.postId,channelId:selected.channel_id??selected.channelId,...scheduleWindow(raw.scheduledAt,raw.expiresAt),publicationConsent:true,publicationRevision,approvedBody:selected.body};}catch{view.notify(M('invalid'),true);return;}
  }
  if(section==='admin-plans'){
   if(raw.starsEnabled===false)raw.amount=null;else delete raw.starsEnabled;
   raw.limits={channels:raw.channelsLimit,posts:raw.postsLimit,postTypes:typeInputs.filter(box=>box.checked).map(box=>box.value)};
   if(raw.includeAI){
    const a={allowedModelIds:modelInputs.filter(box=>box.checked).map(box=>box.value)};
    for(const k of capScopes){a[k]={};for(const f of capFields)a[k][f]=aiFields[k+'.'+f].valueAsNumber;}
    for(const k of ['maxOutputTokens','maxAttempts','maxChars'])a[k]=aiFields[k].valueAsNumber;
    a.requiresSources=aiFields.requiresSources.value==='true';raw.limits.ai=a;
   }
   if(raw.includeMedia)raw.limits.media={maxFileBytes:raw.maxFileBytes,maxTenantBytes:raw.maxTenantBytes,maxTenantAssets:raw.maxTenantAssets};
   for(const k of ['includeMedia','maxFileBytes','maxTenantBytes','maxTenantAssets','includeAI','channelsLimit','postsLimit'])delete raw[k];
  }
  if(section==='admin-provider-credential'){
   const row=normalizeCredentialPayload(rendered).items[0],secret=raw.secret;values.secret.value='';
   if(!row){raw.secret='';view.notify(M('credentialMissing'),true);return;}
   if(raw.credentialAction==='revoke'&&raw.confirmCredentialRevoke===true)raw={action:'revoke',providerId:'freemodel',expectedRevision:row.revision};
   else if(raw.credentialAction==='configure'&&raw.confirmDedicated===true)raw={action:'configure',providerId:'freemodel',expectedRevision:row.revision,secret,confirmDedicated:true};
   else{raw.secret='';view.notify(M('invalid'),true);return;}
  }
  if(section==='admin-promotions'){
   if(raw.promotionAction==='disable'){if(!raw.confirmDisable){view.notify(M('invalid'),true);return;}raw={action:'disable',promotionId:raw.promotionChoice};}
   else{try{raw={action:'create',code:raw.code,kind:raw.kind,discountType:raw.discountType,discountValue:raw.discountValue,planId:raw.planId,startsAt:localIso(raw.startsAt),expiresAt:localIso(raw.expiresAt),maxRedemptions:raw.maxRedemptions,...(raw.kind==='referral'?{referrerTenantId:raw.referrerTenantId}:{}),...(raw.eligibleTenantId?{eligibleTenantId:raw.eligibleTenantId}:{}),...(raw.eligiblePayerId?{eligiblePayerId:raw.eligiblePayerId}:{}),firstPurchaseOnly:raw.firstPurchaseOnly};}catch{view.notify(M('invalid'),true);return;}}
  }
  if(section==='admin-bot')values.token.value='';
  try{mutationPayload(target,raw);}catch{if(section==='admin-bot')raw.token='';if(section==='admin-provider-credential'&&Object.hasOwn(raw,'secret'))raw.secret='';view.notify(M('invalid'),true);return;}
  view.setBusy(true);view.notify(M('saving'));let confirmed=false,allowRetry=false;
  try{await submitMutation(target,raw,identity);confirmed=true;}
  catch(err){
   if(err.status===400||err.status===422){view.notify(M('invalid'),true);allowRetry=true;}
   else if(err.status===401||err.status===403){view.notify(T('forbidden'),true);}
   else if(err.status===501){view.notify(M('unavailable'),true);}
   else if(err.status===409){view.notify(M(section==='profiles'?'profileNoChange':'conflict'),true);}
   else view.notify(M('unknownFailure'),true);
  }finally{if(section==='admin-bot')raw.token='';if(section==='admin-provider-credential'&&Object.hasOwn(raw,'secret'))raw.secret='';view.setBusy(false);view.save.disabled=!allowRetry;}
  if(confirmed){view.dialog.close();$('mutation-result').textContent=M(target==='draft-manage'?(raw.action==='edit'?'draftSaved':'draftDiscarded'):target==='notification-preferences'?'noticeSaved':['schedule-config','admin-schedule-config'].includes(target)?'plannerSaved':target==='admin-subscription-proposals'?(raw.action==='review'?'proposalReviewed':'proposalSaved'):target==='admin-users'?'adminAccountSaved':target==='admin-channels'?'adminChannelSaved':target==='admin-bot-health'?'botHealthSaved':target==='support'?'ticketSaved':['support-reply','admin-support'].includes(target)?'ticketReplied':target==='notifications'?'notificationSaved':target==='profile-samples'?'sampleSaved':target==='profile-sample-revoke'?'sampleRevoked':target==='admin-provider-credential'?'credentialSaved':target==='admin-promotions'?'promotionSaved':target==='profiles'?'profileSaved':target==='source-consent'?'consentSaved':target==='source-revoke'?'revokeSaved':target==='admin-providers'?'modelSaved':section==='admin-bot'?'botSaved':section==='admin-plans'?'planSaved':section==='admin-prompts'?'promptSaved':section==='admin-sources'?'sourceSaved':section==='schedule'?'queueSaved':'success');if(section==='settings'){identity.user.locale=raw.locale;lang=raw.locale;storeSetting('lang',lang);applyPreferences();buildNav();setText('heading',label(current));setText('path',T(current.group));}await loadView();}
 });
}

const uxCopy={
 en:{overview:'Confirmed overview',intro:'Current server-reported totals, not a forecast or live activity feed.',customers:'Customers',subscriptions:'Subscriptions',publishing:'Publishing',other:'Other reported metrics',customersMetric:'Customer accounts',customersDetail:'All customer accounts counted by the server.',enabledMetric:'Enabled accounts',enabledDetail:'Accounts not disabled; not recent user activity.',activeMetric:'Active subscriptions',activeDetail:'Unexpired subscriptions that have not been revoked.',expiredMetric:'Expired subscriptions',expiredDetail:'Subscriptions whose expiry date has passed.',channelsMetric:'Channels',channelsDetail:'Channels in this customer workspace.',publishedMetric:'Published posts',publishedDetail:'Records with a confirmed sent state.',reportedMetric:'Value reported by the server.',missingMetric:'Value was not provided.',noMetrics:'No confirmed metrics for this view',noMetricsDetail:'The server did not return any values for your role. This is not a zero total.',loadedAt:'Loaded at',quickLinks:'Workspace shortcuts',quickDetail:'Open a section to work with current records.',more:'More',filter:'Status filter',allStatuses:'All statuses',clearFilters:'Clear filters',previous:'Previous',next:'Next',showing:'Showing',of:'of',records:'records',scrollTable:'Scroll table horizontally',details:'Full value',true:'Yes',false:'No',pending:'Pending',draft:'Draft',approved:'Approved',rejected:'Rejected',sent:'Sent',queued:'Queued',active:'Active',failed:'Failed',expired:'Expired',state:'State',status:'Status',permission:'Permission',review_state:'Review state',reviewState:'Review state',kind:'Type',title:'Title',name:'Name',id:'ID',channel_id:'Channel ID',channelId:'Channel ID',tenant_id:'Tenant ID',tenantId:'Tenant ID',body:'Content',created_at:'Created at',scheduled_at:'Scheduled at',expires_at:'Expires at',amount:'Amount',currency:'Currency',duration_days:'Duration (days)',version:'Version',language:'Language',topic:'Topic',scope:'Scope',provider_id:'Provider',roles:'Roles',priority:'Priority',rights:'Rights',uri:'Source address',evidence:'Evidence',verified:'Verified',paused:'Paused',enabled:'Enabled'},
 fa:{overview:'نمای کلی تأییدشده',intro:'مقادیر فعلی دریافت‌شده از سرور؛ بدون پیش‌بینی یا ادعای فعالیت زنده.',customers:'مشتریان',subscriptions:'اشتراک‌ها',publishing:'انتشار',other:'سایر معیارهای گزارش‌شده',customersMetric:'حساب‌های مشتریان',customersDetail:'تعداد کل حساب‌های مشتری ثبت‌شده در سرور.',enabledMetric:'حساب‌های فعال از نظر دسترسی',enabledDetail:'حساب‌های غیرفعال‌نشده؛ نه فعالیت اخیر کاربران.',activeMetric:'اشتراک‌های فعال',activeDetail:'اشتراک‌های منقضی‌نشده و لغونشده.',expiredMetric:'اشتراک‌های منقضی',expiredDetail:'اشتراک‌هایی که تاریخ انقضایشان گذشته است.',channelsMetric:'کانال‌ها',channelsDetail:'کانال‌های ثبت‌شده در فضای کاری مشتری.',publishedMetric:'پست‌های منتشرشده',publishedDetail:'رکوردهایی که وضعیت ارسالشان تأیید شده است.',reportedMetric:'مقدار گزارش‌شده توسط سرور.',missingMetric:'مقداری از سرور دریافت نشد.',noMetrics:'معیار تأییدشده‌ای برای این نما وجود ندارد',noMetricsDetail:'سرور برای نقش شما مقداری گزارش نکرده است؛ این به معنی صفر بودن نیست.',loadedAt:'زمان دریافت',quickLinks:'دسترسی سریع به بخش‌ها',quickDetail:'برای مدیریت رکوردهای فعلی، بخش موردنظر را باز کنید.',more:'بیشتر',filter:'فیلتر وضعیت',allStatuses:'همهٔ وضعیت‌ها',clearFilters:'پاک کردن فیلترها',previous:'قبلی',next:'بعدی',showing:'نمایش',of:'از',records:'رکورد',scrollTable:'جدول قابل پیمایش افقی',details:'مقدار کامل',true:'بله',false:'خیر',pending:'در انتظار',draft:'پیش‌نویس',approved:'تأیید شده',rejected:'رد شده',sent:'ارسال شده',queued:'در صف',active:'فعال',failed:'ناموفق',expired:'منقضی',state:'وضعیت',status:'وضعیت',permission:'مجوز',review_state:'وضعیت بررسی',reviewState:'وضعیت بررسی',kind:'نوع',title:'عنوان',name:'نام',id:'شناسه',channel_id:'شناسهٔ کانال',channelId:'شناسهٔ کانال',tenant_id:'شناسهٔ مشتری',tenantId:'شناسهٔ مشتری',body:'محتوا',created_at:'زمان ایجاد',scheduled_at:'زمان برنامه‌ریزی',expires_at:'تاریخ انقضا',amount:'مبلغ',currency:'واحد پول',duration_days:'مدت (روز)',version:'نسخه',language:'زبان',topic:'موضوع',scope:'دامنه',provider_id:'ارائه‌دهنده',roles:'نقش‌ها',priority:'اولویت',rights:'حقوق استفاده',uri:'نشانی منبع',evidence:'مدرک',verified:'تأیید شده',paused:'متوقف',enabled:'فعال'},
 ckb:{overview:'پوختەی پشتڕاستکراو',intro:'بەهاکانی وەرگیراو لە سێرڤەر؛ نە پێشبینی یان بانگەشەی چالاکی ڕاستەوخۆ.',customers:'کڕیارەکان',subscriptions:'بەشداریکردنەکان',publishing:'بڵاوکردنەوە',other:'پێوەرەکانی دیکە',customersMetric:'هەژمارەکانی کڕیاران',customersDetail:'هەموو هەژمارە تۆمارکراوەکانی سێرڤەر.',enabledMetric:'هەژمارە مۆڵەتپێدراوەکان',enabledDetail:'هەژمارە ناوەستێنراوەکان؛ نە چالاکیی نوێ.',activeMetric:'بەشداریکردنە چالاکەکان',activeDetail:'بەسەرنەچوون و هەڵنەوەشاوەتەوە.',expiredMetric:'بەشداریکردنە بەسەرچووەکان',expiredDetail:'بەشداریکردنەکانی کە کاتیان بەسەرچووە.',channelsMetric:'کەناڵەکان',channelsDetail:'کەناڵە تۆمارکراوەکانی شوێنی کاری کڕیار.',publishedMetric:'پۆستە بڵاوکراوەکان',publishedDetail:'تۆمارەکانی کە دۆخی ناردنیان پشتڕاست کراوەتەوە.',reportedMetric:'بەهای ڕاپۆرتکراو لەلایەن سێرڤەر.',missingMetric:'هیچ بەهایەک وەرنەگیرا.',noMetrics:'هیچ پێوەرێکی پشتڕاستکراو نییە',noMetricsDetail:'سێرڤەر هیچ بەهایەکی بۆ ڕۆڵەکەت ڕاپۆرت نەکردووە؛ ئەمە بە مانای سفر نییە.',loadedAt:'کاتی وەرگرتن',quickLinks:'دەستگەیشتنی خێرا',quickDetail:'بەشێک بکەرەوە بۆ بەڕێوەبردنی تۆمارەکان.',more:'زیاتر',filter:'پاڵاوتنی دۆخ',allStatuses:'هەموو دۆخەکان',clearFilters:'سڕینەوەی پاڵاوتنەکان',previous:'پێشوو',next:'دواتر',showing:'پیشاندانی',of:'لە',records:'تۆمار',scrollTable:'خشتەی ڕۆیشتنەوەی ئاسۆیی',details:'بەهای تەواو',true:'بەڵێ',false:'نەخێر',pending:'چاوەڕوان',draft:'ڕەشنووس',approved:'پەسەندکراو',rejected:'ڕەتکراوە',sent:'نێردراو',queued:'لە ڕیزدا',active:'چالاک',failed:'سەرنەکەوتوو',expired:'بەسەرچوو',state:'دۆخ',status:'دۆخ',permission:'مۆڵەت',review_state:'دۆخی پشکنین',reviewState:'دۆخی پشکنین',kind:'جۆر',title:'ناونیشان',name:'ناو',id:'ناسنامە',channel_id:'ناسنامەی کەناڵ',channelId:'ناسنامەی کەناڵ',tenant_id:'ناسنامەی کڕیار',tenantId:'ناسنامەی کڕیار',body:'ناوەڕۆک',created_at:'کاتی دروستکردن',scheduled_at:'کاتی بەرنامە',expires_at:'کاتی بەسەرچوون',amount:'بڕ',currency:'یەکەی پارە',duration_days:'ماوە (ڕۆژ)',version:'وەشان',language:'زمان',topic:'بابەت',scope:'سنوور',provider_id:'دابینکەر',roles:'ڕۆڵەکان',priority:'پێشینە',rights:'مافەکان',uri:'بەستەری سەرچاوە',evidence:'بەڵگە',verified:'پشتڕاستکراو',paused:'وەستاو',enabled:'چالاک'}
};
const metricsCopy={
 en:{finance:'Finance',aiCosts:'AI costs',operations:'Operations',verified_channels:'Verified channels',drafts:'Drafts',publishing_queued:'Queued publication',publication_failed:'Failed publications',publication_uncertain:'Uncertain publications',revenue_today_xtr:'Today revenue (XTR Stars)',revenue_month_xtr:'Monthly revenue (XTR Stars)',revenue_today_toman:'Today paid base prices (toman)',revenue_month_toman:'Monthly paid base prices (toman)',ai_charged_microusd:'AI charged (microUSD)',ai_uncertain_microusd:'AI uncertain cost (microUSD)',pending_jobs:'Pending jobs',receipt_pending:'Receipts pending recovery',receipt_processing:'Receipts reconciling',receipt_applied:'Receipts reconciled',receipt_review:'Receipts requiring review'},
 fa:{finance:'امور مالی',aiCosts:'هزینه هوش مصنوعی',operations:'عملیات',verified_channels:'کانال‌های تأییدشده',drafts:'پیش‌نویس‌ها',publishing_queued:'انتشار در صف',publication_failed:'انتشار ناموفق',publication_uncertain:'انتشار با وضعیت نامشخص',revenue_today_xtr:'درآمد امروز (XTR Stars)',revenue_month_xtr:'درآمد ماه (XTR Stars)',revenue_today_toman:'مبلغ پایه اشتراک‌های پرداخت‌شده امروز (تومان)',revenue_month_toman:'مبلغ پایه اشتراک‌های پرداخت‌شده ماه (تومان)',ai_charged_microusd:'هزینه ثبت‌شده هوش مصنوعی (microUSD)',ai_uncertain_microusd:'هزینه نامشخص هوش مصنوعی (microUSD)',pending_jobs:'کارهای در انتظار',receipt_pending:'رسیدهای در انتظار بازیابی',receipt_processing:'رسیدهای در حال تطبیق',receipt_applied:'رسیدهای تطبیق‌یافته',receipt_review:'رسیدهای نیازمند بررسی'},
 ckb:{finance:'دارایی',aiCosts:'خەرجی زیرەکی دەستکرد',operations:'کارەکان',verified_channels:'کەناڵە پشتڕاستکراوەکان',drafts:'ڕەشنووسەکان',publishing_queued:'بڵاوکردنەوە لە ڕیزدا',publication_failed:'بڵاوکردنەوەی سەرنەکەوتوو',publication_uncertain:'بڵاوکردنەوەی نادیار',revenue_today_xtr:'داهاتی ئەمڕۆ (XTR Stars)',revenue_month_xtr:'داهاتی مانگ (XTR Stars)',revenue_today_toman:'نرخی بنەڕەتی بەشداربوونی دراوەی ئەمڕۆ (تمەن)',revenue_month_toman:'نرخی بنەڕەتی بەشداربوونی دراوەی مانگ (تمەن)',ai_charged_microusd:'خەرجی تۆمارکراوی زیرەکی دەستکرد (microUSD)',ai_uncertain_microusd:'خەرجی نادیاری زیرەکی دەستکرد (microUSD)',pending_jobs:'کارە چاوەڕوانەکان',receipt_pending:'پسووڵە چاوەڕوانەکان',receipt_processing:'پسووڵە لە پشکنیندا',receipt_applied:'پسووڵە پشتڕاستکراوەکان',receipt_review:'پسووڵە پێویست بە پشکنین'}
};
const O=(k,locale=lang)=>metricsCopy[locale]?.[k]??(Object.hasOwn(uxCopy[locale]??{},k)?uxCopy[locale][k]:Object.hasOwn(uxCopy.en,k)?uxCopy.en[k]:k);
const metricSpec={...Object.fromEntries(Object.entries({publishing:['verified_channels','drafts','publishing_queued','publication_failed','publication_uncertain'],finance:['revenue_today_xtr','revenue_month_xtr','revenue_today_toman','revenue_month_toman','receipt_pending','receipt_processing','receipt_applied','receipt_review'],aiCosts:['ai_charged_microusd','ai_uncertain_microusd'],operations:['pending_jobs']}).flatMap(([group,keys])=>keys.map(key=>[key,[group,key,'reportedMetric','chart']]))),customers:['customers','customersMetric','customersDetail','users'],active_customers:['customers','enabledMetric','enabledDetail','users'],active_subscriptions:['subscriptions','activeMetric','activeDetail','card'],expired_subscriptions:['subscriptions','expiredMetric','expiredDetail','history'],channels:['publishing','channelsMetric','channelsDetail','channel'],published:['publishing','publishedMetric','publishedDetail','chart']};
export function metricGroups(metrics,locale='en'){const groups=new Map();for(const m of Array.isArray(metrics)?metrics:[]){if(!m||!keyAllowed(m.key)||!scalar(m.value))continue;const [group,title,detail,icon]=Object.hasOwn(metricSpec,m.key)?metricSpec[m.key]:['other',null,'reportedMetric','chart'];if(!groups.has(group))groups.set(group,{key:group,label:O(group,locale),items:[]});groups.get(group).items.push({key:m.key,value:m.value,label:title?O(title,locale):locale==='fa'?(faField(m.key)??(typeof m.label==='string'&&/[\u0600-\u06ff]/.test(m.label)?m.label:'معیار گزارش‌شده')):typeof m.label==='string'?m.label:m.key.replace(/_/g,' '),detail:m.value===null?O('missingMetric',locale):O(detail,locale),icon});}return [...groups.values()];}
function numberText(value,locale=lang){try{return typeof value==='number'&&Number.isFinite(value)?new Intl.NumberFormat(locale,{maximumFractionDigits:20}).format(value):toCell(value);}catch{return toCell(value);}}
const statusKeys=['state','status','permission','review_state','reviewState','refund_state','active','enabled','verified','paused'];
function tableFilterKey(data){return statusKeys.find(k=>data.columns?.some(c=>c.key===k)&&data.items?.some(r=>scalar(r[k])&&r[k]!==null))??null;}
export function tableFilterValues(data){const key=tableFilterKey(data);return key?[...new Set(data.items.filter(r=>scalar(r[key])&&r[key]!==null).map(r=>toCell(r[key])))].sort():[];}
function displayCell(value,key,locale=lang){if(value===null||value===undefined)return '—';if(locale==='fa'){const localized=faValue(key,value,current?.id);if(localized!==null)return localized;}if(typeof value==='boolean')return O(value?'true':'false',locale);if(statusKeys.includes(key)&&typeof value==='string')return O(value,locale);if(typeof value==='number')return numberText(value,locale);if(key==='kind'&&noticeKinds.includes(value))return M(value);if(key==='mode'&&['manual','automatic'].includes(value))return scheduleCancelCopy[locale][value];if(key==='source'&&['manual','paid'].includes(value))return manualCopy[locale][value];return toCell(value);}
export function visibleRows(data,{query='',filter='',sortKey=null,sortDirection=1,locale='en'}={}){const q=String(query).trim().toLocaleLowerCase(),filterKey=tableFilterKey(data);let rows=(data.items??[]).filter(r=>(!filter||!filterKey||toCell(r[filterKey])===filter)&&(!q||data.columns.some(c=>toCell(r[c.key]).toLocaleLowerCase().includes(q)||displayCell(r[c.key],c.key,locale).toLocaleLowerCase().includes(q))));if(sortKey&&data.columns.some(c=>c.key===sortKey))rows=[...rows].sort((a,b)=>{const x=a[sortKey],y=b[sortKey];return sortDirection*(typeof x==='number'&&typeof y==='number'?x-y:toCell(x).localeCompare(toCell(y),undefined,{numeric:true}));});return rows;}

function T(k){return copy[lang][k]??k;}
const label=v=>v.labels[localeIndex[lang]];
const $=id=>document.getElementById(id);
function el(tag,cls,value) {const node=document.createElement(tag);if(cls)node.className=cls;if(value!==undefined)node.textContent=value;return node;}
function setText(id,value){$(id).textContent=value;}
function titleForColumn(v){if(lang==='fa'){if(typeof v.label==='string'&&/[\u0600-\u06ff]/.test(v.label))return v.label;const native=faField(v.key);if(native)return native;}return (lang==='fa'?undefined:v.label)??(v.key==='mode'?scheduleCancelCopy[lang].mode:undefined)??manualCopy[lang][v.key]??bluepalPlanCopy[lang][v.key==='starsEnabled'?'stars_enabled':v.key]??noticeCopy[lang][v.key]??proposalCopy[lang][v.key]??adminControlCopy[lang][v.key]??readinessCopy[lang][v.key]??supportCopy[lang][v.key]??(Object.hasOwn(uxCopy[lang],v.key)?uxCopy[lang][v.key]:(lang==='fa'?'فیلد داده':v.key.replace(/_/g,' ')));}
export function preferenceKey(key){return key==='theme'?'sendpostTheme':key==='lang'?'sendpost_lang':null;}
function storeSetting(key,value){try{const name=preferenceKey(key);if(name)localStorage.setItem(name,value);}catch{}}
function readSetting(key){try{const name=preferenceKey(key);return name?localStorage.getItem(name):null;}catch{return null;}}
function applyPreferences(){
 if(session){setText('role',lang==='fa'?faRole(session.user.role):session.user.role);setText('tenant',lang==='fa'&&session.tenant?.name==='SendPost Administration'?'مدیریت مرکزی سندپست':session.tenant?.name??'—');}
 const uiText={fa:['پرش به محتوا','زبان','سرویس اشتراکی سندپست'],ckb:['بازدان بۆ ناوەڕۆک','زمان','خزمەتگوزاریی بەشداریکردنی SendPost'],en:['Skip to content','Language','SENDPOST SUBSCRIPTION']}[lang];setText('skip-link',uiText[0]);setText('main-language-label',uiText[1]);setText('public-language-label',uiText[1]);setText('public-kicker',uiText[2]);setText('main-kicker',uiText[2]);
 document.documentElement.lang=lang;document.documentElement.dir=languageDirection(lang);document.documentElement.dataset.theme=theme;
 $('language').value=lang;$('public-language').value=lang;setText('theme',theme==='dark'?'☀':'☾');setText('public-theme',theme==='dark'?'☀':'☾');$('theme').ariaLabel=T(theme==='dark'?'light':'dark');$('public-theme').ariaLabel=T(theme==='dark'?'light':'dark');
 setText('brand-tag',T('tag'));setText('subtitle',T('subtitle'));setText('refresh',T('refresh'));$('menu').ariaLabel=T('menu');$('search').placeholder=T('search');$('search').ariaLabel=T('search');setText('footer',T('dataNotice'));setText('workspace-label',T('activeWorkspace'));setText('logout',M('logout'));$('main-panel').textContent=lang==='en'?'Main panel ↗':lang==='ckb'?'پانێڵی سەرەکی ↗':'پنل اصلی ↗';
}
function showState(kind,title,detail,action) {
 updateActionButton();$('panel').setAttribute('aria-busy',String(kind==='loading'));$('panel').replaceChildren();const state=el('div','state '+kind);state.setAttribute('role',kind==='error'?'alert':'status');
 state.append(el('div','state-icon',kind==='error'?'!':kind==='loading'?'·':'◇'),el('h2','',title));
 if(detail)state.append(el('p','',detail));
 if(action){const btn=el('button','primary',T('tryAgain'));btn.addEventListener('click',action);state.append(btn);}
 $('panel').append(state);
}
function renderAdminSignIn(){
 const form=el('form','signin-form public-signin');form.method='post';form.action='/subscription/api/auth/admin';
 const username=inputField(form,'username','text',{required:true,maxLength:128,autocomplete:'username'});
 const password=inputField(form,'password','password',{required:true,maxLength:1024,autocomplete:'current-password'});
 const otp=inputField(form,'otp','text',{required:true,maxLength:6,pattern:otpInputPattern,inputMode:'numeric',dir:'ltr',autocomplete:'one-time-code'});
 const signIn=el('button','primary',M('login'));signIn.type='submit';const response=el('div','action-response');response.setAttribute('role','status');form.append(signIn,response);$('public-form').append(form);
 let pending=false;
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(pending)return;pending=true;signIn.disabled=true;$('public-language').disabled=true;response.textContent=M('saving');
  const input={username:username.value,password:password.value,otp:otp.value};password.value='';otp.value='';
  try{await adminLogin(input);username.value='';if(!session)await connect(false);}
  catch(err){response.textContent=err.status===401||err.status===403||!normalizeOtp(input.otp)?M('invalid'):M('error');response.classList.add('error');}
  finally{input.password='';input.otp='';pending=false;signIn.disabled=false;$('public-language').disabled=false;}
 });
}
function setUnauthorized(status=401){
 requestCounter++;loadController?.abort();$('panel').replaceChildren();$('main-panel').hidden=true;$('logout').hidden=true;$('logout').disabled=true;$('mutation-result').textContent='';session=null;current=null;rendered=null;lastLoadedAt=null;$('nav').replaceChildren();$('mobile-links').replaceChildren();$('search').disabled=true;$('refresh').disabled=true;setText('status',T('notConnected'));$('status').className='status inactive';setText('person',T('access'));setText('role',T('limited'));setText('tenant',T('unknown'));setText('heading',T('access'));setText('path',T('access'));showPublic(publicStateForStatus(status));
}
const lineIcons={
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 channel:'M3 10 21 3l-6 18-5-7-7-4ZM10 14 21 3',
 calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM8 3v4m8-4v4M3 10h18M8 14h1m3 0h1m3 0h1m-9 3h1m3 0h1',
 chart:'M4 20V10m5 10V4m6 16v-7m5 7V7',
 brain:'M12 5a4 4 0 0 0-8 1 5 5 0 0 0-1 8 4 4 0 0 0 2 5 4 4 0 0 0 7 0V5a4 4 0 0 1 8 1 5 5 0 0 1 1 8 4 4 0 0 1-2 5 4 4 0 0 1-7 0M4 6q4 0 4 4m12-4q-4 0-4 4',
 link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
 sliders:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
 text:'m15 5 4 4M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 20h7',
 card:'M3 6h18v13H3zM3 10h18M6 15h4',
 users:'M8 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm-6 10v-3a6 6 0 0 1 12 0v3M16 3a4 4 0 0 1 0 8m1 3a5 5 0 0 1 5 5v2',
 support:'M3 4h18v13H9l-5 4v-4H3zM7 8h10M7 12h6',
 database:'M21 6c0 4-18 4-18 0s18-4 18 0v12c0 4-18 4-18 0V6m0 6c0 4 18 4 18 0',
 history:'M3 5v6h6m-6 0a9 9 0 1 1 2 7m7-11v5l3 2',
};
function lineGraphic(key,cls='nav-icon'){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class',cls);svg.setAttribute('aria-hidden','true');path.setAttribute('d',lineIcons[key]??lineIcons.grid);svg.append(path);return svg;}
function navGraphic(view){
 const id=view.id.replace(/^admin-/,''),key=({'web-brief':'text','web-invites':'users',dashboard:'grid',channels:'channel',subscription:'card',usage:'chart',schedule:'calendar',drafts:'text',posts:'text',sources:'link',ai:'brain',profiles:'sliders','profile-samples':'text','draft-generation':'brain','bot-health':'channel',analytics:'chart',payments:'card',wallet:'card',support:'support',notifications:'history',settings:'sliders',users:'users',plans:'card',financial:'card',providers:'brain',prompts:'text',queues:'history',system:'database',monitoring:'chart',bot:'channel',audit:'history'})[id]??'grid';
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','nav-icon');svg.setAttribute('aria-hidden','true');path.setAttribute('d',lineIcons[key]);svg.append(path);return svg;
}
function setDrawer(open,trigger=null){$('shell').classList.toggle('drawer',open);$('menu').setAttribute('aria-expanded',String(open));$('mobile-more').setAttribute('aria-expanded',String(open));if(open){lastDrawerTrigger=trigger??$('menu');$('nav').querySelector?.('button')?.focus?.();}else if(trigger==='restore'){lastDrawerTrigger?.focus?.();lastDrawerTrigger=null;}}
function buildMobileNav(){const links=$('mobile-links');links.replaceChildren();for(const view of (session?.webUntil?workspaceViews(session).slice(0,4):primaryViews(session?.user?.role))){const item=el('button','mobile-nav-item');item.type='button';item.dataset.mobileView=view.id;item.append(navGraphic(view),el('span','mobile-label',label(view)));if(current?.id===view.id){item.classList.add('selected');item.setAttribute('aria-current','page');}item.addEventListener('click',()=>select(view.id,true));links.append(item);}const more=$('mobile-more');more.replaceChildren();more.append(el('span','more-icon','…'),el('span','mobile-label',O('more')));more.setAttribute('aria-label',O('more'));more.classList.toggle('selected',!!current&&!primaryViews(session?.user?.role).some(v=>v.id===current.id));}
function buildNav(){
 const nav=$('nav');nav.replaceChildren();let g;
 for(const view of workspaceViews(session)){
  if(view.group!==g){g=view.group;nav.append(el('div','nav-label',T(g)));}
  const btn=el('button','nav-item');btn.type='button';btn.dataset.view=view.id;
  btn.append(navGraphic(view),el('span','',label(view)));if(current?.id===view.id){btn.classList.add('selected');btn.setAttribute('aria-current','page');}
  btn.addEventListener('click',()=>select(view.id,true));nav.append(btn);
 }
 buildMobileNav();
}
function select(id,focusHeading=false){
 const view=workspaceViews(session).find(v=>v.id===id);if(!view)return;
 $('search').hidden=['web-brief','admin-web-invites','bluepal','admin-bluepal'].includes(view.id);current=view;analyticsFilter=null;financeFilter=null;$('mutation-result').textContent='';sortKey=null;sortDirection=1;tableFilter='';tablePage=0;$('search').value='';setDrawer(false);
 buildNav();setText('heading',label(view));setText('path',T(view.group));if(focusHeading)$('heading').focus?.();return loadView();
}
function renderMetrics(metrics){const wrapper=el('div','metric-groups');for(const group of metricGroups(metrics,lang)){const section=el('section','metric-section');section.append(el('h2','group-heading',group.label));const grid=el('div','metrics');for(const m of group.items){const tile=el('article','metric');const title=el('div','metric-label',m.label);const marker=el('span','metric-marker');marker.append(lineGraphic(m.icon,'metric-svg'));title.append(marker);tile.append(title,el('div','metric-value',numberText(m.value)),el('p','metric-description',m.detail));if(m.value===null)tile.classList.add('metric-unavailable');grid.append(tile);}section.append(grid);wrapper.append(section);}return wrapper;}
function renderOverview(data){const wrapper=el('section','overview-card'),head=el('div','overview-header'),heading=el('div');heading.append(el('h2','',O('overview')),el('p','',O('intro')));head.append(heading);if(lastLoadedAt)head.append(el('span','overview-timestamp',O('loadedAt')+' '+new Intl.DateTimeFormat(lang,{hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(lastLoadedAt)));wrapper.append(head);if(data.metrics.length)wrapper.append(renderMetrics(data.metrics));else{const no=el('div','overview-empty');no.append(lineGraphic('chart','overview-empty-icon'),el('strong','',O('noMetrics')),el('p','',O('noMetricsDetail')));wrapper.append(no);}return wrapper;}
function renderShortcuts(){const card=el('section','shortcut-card'),title=el('div','shortcut-head');title.append(el('h2','',O('quickLinks')),el('p','',O('quickDetail')));card.append(title);const grid=el('div','shortcut-grid'),candidates=viewsForRole(session?.user?.role).filter(v=>v.id!==current?.id);for(const view of candidates.slice(0,9)){const link=el('button','shortcut');link.type='button';const icon=el('span','shortcut-icon');icon.append(navGraphic(view));link.append(icon,el('span','',label(view)),el('span','shortcut-arrow','↗'));link.addEventListener('click',()=>select(view.id,true));grid.append(link);}if(candidates.length)card.append(grid);return card;}
function renderTable(data){
 const card=el('section','table-card'),head=el('div','table-title'),header=el('div','table-heading');header.append(el('h2','',T('table')));head.append(header);if(!data.columns.length){card.append(head,el('p','hint',T('emptyDetail')));return card;}
 const query=$('search').value.trim(),options=tableFilterValues(data),filterKey=tableFilterKey(data);if(tableFilter&&!options.includes(tableFilter))tableFilter='';const controls=el('div','table-controls');
 if(options.length){const label=el('label','table-filter');label.append(el('span','',O('filter')));const select=el('select');select.id='table-filter-value';const all=el('option','',O('allStatuses'));all.value='';select.append(all);for(const value of options){const option=el('option','',displayCell(value,filterKey));option.value=value;select.append(option);}select.value=tableFilter;select.addEventListener('change',()=>{tableFilter=select.value;tablePage=0;renderData(data);$('table-filter-value')?.focus?.();});label.append(select);controls.append(label);}
 if(query||tableFilter){const clear=el('button','secondary compact',O('clearFilters'));clear.type='button';clear.addEventListener('click',()=>{$('search').value='';tableFilter='';tablePage=0;renderData(data);$('search').focus?.();});controls.append(clear);}head.append(controls);card.append(head);
 let rows=visibleRows(data,{query,filter:tableFilter,sortKey,sortDirection,locale:lang});const pageSize=20,pages=Math.ceil(rows.length/pageSize);tablePage=Math.max(0,Math.min(tablePage,Math.max(0,pages-1)));const first=tablePage*pageSize,pageRows=rows.slice(first,first+pageSize);header.append(el('span','table-count',numberText(rows.length)+' '+O('of')+' '+numberText(data.items.length)+' '+O('records')));
 if(!rows.length){card.append(el('p','hint',query||tableFilter?T('noMatch'):T('empty')));return card;}
 const viewport=el('div','table-scroll');viewport.tabIndex=0;viewport.setAttribute('role','region');viewport.setAttribute('aria-label',O('scrollTable'));const table=el('table'),thead=el('thead'),tr=el('tr');
 for(const c of data.columns){const th=el('th');th.scope='col';th.setAttribute('aria-sort',sortKey===c.key?(sortDirection===1?'ascending':'descending'):'none');const b=el('button','sort-button',titleForColumn(c)+' '+(sortKey===c.key?(sortDirection===1?'↑':'↓'):'↕'));b.dataset.sortKey=c.key;b.addEventListener('click',()=>{sortDirection=sortKey===c.key?-sortDirection:1;sortKey=c.key;tablePage=0;renderData(data);});th.append(b);tr.append(th);}thead.append(tr);table.append(thead);const tbody=el('tbody');
 for(const r of pageRows){const row=el('tr');for(const c of data.columns){const td=el('td'),value=displayCell(r[c.key],c.key);if(lang==='fa'&&typeof r[c.key]==='string'&&value!==r[c.key]&&['role','roles','status','state','permission','verification','action','name','code','last_error_code'].includes(c.key))td.title=r[c.key];if(statusKeys.includes(c.key)&&r[c.key]!==null&&r[c.key]!==undefined){const chip=el('span','record-status',value);chip.dataset.value=String(r[c.key]).toLowerCase();td.append(chip);}else if(value.length>94){const details=el('details','cell-details'),summary=el('summary','',value.slice(0,91)+'…'),full=el('pre','cell-full',value);summary.setAttribute('aria-label',O('details'));details.append(summary,full);td.append(details);}else td.textContent=value;row.append(td);}tbody.append(row);}table.append(tbody);viewport.append(table);card.append(viewport);
 if(pages>1){const footer=el('div','table-pagination'),count=el('span','',O('showing')+' '+numberText(first+1)+'–'+numberText(Math.min(rows.length,first+pageSize))+' '+O('of')+' '+numberText(rows.length)),buttons=el('div','page-buttons'),prev=el('button','secondary compact',O('previous')),next=el('button','secondary compact',O('next'));prev.type='button';next.type='button';prev.disabled=tablePage===0;next.disabled=tablePage>=pages-1;prev.addEventListener('click',()=>{tablePage--;renderData(data);});next.addEventListener('click',()=>{tablePage++;renderData(data);});buttons.append(prev,next);footer.append(count,buttons);card.append(footer);}return card;
}
const deliveryLabels={sent:'deliverySent',failed:'deliveryFailed',uncertain:'deliveryUncertain',rateLimited:'deliveryRateLimited',avgSentLatencyMs:'deliveryLatency'};
function localDateInput(iso){const date=new Date(iso);if(!Number.isFinite(date.getTime()))return '';const pad=n=>String(n).padStart(2,'0');return date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate())+'T'+pad(date.getHours())+':'+pad(date.getMinutes());}
function renderMemberHistory(observation){
   const history=el('section','metric-section');history.append(el('h3','group-heading',M('memberHistoryTitle')),el('p','form-note',M('memberHistoryNote')));
   if(!observation.history?.length)history.append(el('p','form-note',M(Array.isArray(observation.history)?'memberHistoryEmpty':'memberHistoryUnavailable')));
   else{
    if(observation.growth===null)history.append(el('p','form-note',M('memberHistoryInsufficient')));
    else history.append(el('div','metric-label',M('memberHistoryGrowth')),el('div','metric-value',(observation.growth>0?'+':'')+numberText(observation.growth)),
     el('p','form-note',M('memberHistoryStart')+': '+displayCell(observation.history[0].observedAt,'created_at')+' · '+M('memberHistoryEnd')+': '+displayCell(observation.history.at(-1).observedAt,'created_at')));
    const scroll=el('div','table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label',M('memberHistoryTitle'));
    const table=el('table'),thead=el('thead'),header=el('tr');for(const key of ['memberCountObserved','channel-members']){const th=el('th','',M(key));th.scope='col';header.append(th);}thead.append(header);table.append(thead);
    const tbody=el('tbody');for(const point of observation.history.slice(-14).reverse()){const row=el('tr');row.append(el('td','',displayCell(point.observedAt,'created_at')),el('td','',numberText(point.count)));tbody.append(row);}table.append(tbody);scroll.append(table);history.append(scroll);
   }
 return history;
}
async function openMemberCount(){
 const identity=session,generation=requestCounter;
 const fresh=()=>identity===session&&current?.id==='analytics'&&generation===requestCounter;
 if(!fresh()||!customerRoles.includes(roleKey(identity?.user?.role))||document.querySelector('.action-drawer'))return;
 const view=actionDialog('channel-members');view.save.textContent=M('memberCountRead');
 view.form.insertBefore(el('p','form-note',M('memberCountNote')),view.response);view.notify(M('request'));
 let rows;
 try{rows=normalizePayload(await api(PATH+'channels')).items.filter(r=>r?.verified===true&&validChannelId(r.id));}
 catch{if(view.dialog.open&&fresh())view.notify(T('network'),true);return;}
 if(!view.dialog.open||!fresh())return;
 if(!rows.length){view.notify(M('memberCountNoChannel'));return;}
 const channel=view.addField('channelId','select',{required:true},[['',M('select')],...rows.map(r=>[r.id,(r.title??r.id)+' · '+r.id])]);
 const result=el('div','metric');result.setAttribute('aria-live','polite');result.hidden=true;view.form.insertBefore(result,view.response);
 const update=()=>{result.hidden=true;result.replaceChildren();view.notify('');view.save.disabled=!rows.some(r=>r.id===channel.value);};
 channel.addEventListener('change',update);update();
 view.form.addEventListener('submit',async e=>{
  e.preventDefault();const id=channel.value;if(!fresh()||!view.dialog.open||view.save.disabled||!rows.some(r=>r.id===id))return;
  view.setBusy(true);channel.disabled=true;result.hidden=true;result.replaceChildren();view.notify(M('request'));
  try{
   const observation=await fetchMemberCount(id,identity,globalThis.fetch,AbortSignal.timeout(25000));
   if(!fresh()||!view.dialog.open)return;
   result.append(el('div','metric-label',M('channel-members')),el('div','metric-value',numberText(observation.count)),el('p','metric-description',M('memberCountObserved')+': '+displayCell(observation.observedAt,'created_at')));
   const history=renderMemberHistory(observation);
   result.append(history);result.hidden=false;view.notify('');
  }catch(err){if(fresh()&&view.dialog.open)view.notify(M(err.status===429?'memberCountRate':err.status===403?'memberCountDenied':'memberCountUnavailable'),true);}
  finally{if(view.dialog.open){view.setBusy(false);channel.disabled=false;view.save.disabled=!fresh();}}
 });
}
async function openMemberSampling(){
 const identity=session,generation=requestCounter;
 const fresh=()=>identity===session&&current?.id==='analytics'&&generation===requestCounter;
 if(!fresh()||!customerRoles.includes(roleKey(identity?.user?.role))||document.querySelector('.action-drawer'))return;
 const view=actionDialog('member-sampling');view.dialog.classList.add('member-sampling-drawer');view.form.insertBefore(el('p','form-note',M('samplingNote')),view.response);
 view.save.textContent=M('samplingEnable');view.notify(M('request'));let rows;
 try{rows=await fetchMemberSamplingChannels(identity,globalThis.fetch,AbortSignal.timeout(10000));}
 catch{if(fresh()&&view.dialog.open)view.notify(T('network'),true);return;}
 if(!fresh()||!view.dialog.open)return;
 if(!rows.length){view.notify(M('memberCountNoChannel'));return;}
 const channel=view.addField('samplingChannel','select',{required:true},[['',M('select')],...rows.map(r=>[r.id,(r.title||r.id)+' · '+r.id])]);
 const panel=el('section','metric-section sampling-panel');panel.setAttribute('aria-live','polite');view.form.insertBefore(panel,view.response);
 const refresh=el('button','secondary compact',M('samplingReload'));refresh.type='button';refresh.disabled=true;view.form.insertBefore(refresh,view.response);
 const confirm=view.addField('samplingConfirm','checkbox',{checked:false});confirm.disabled=true;
 let state=null,epoch=0,busy=false;
 const selected=()=>rows.some(r=>r.id===channel.value);
 function action(){
  confirm.disabled=busy||!state||!state.enabled&&!state.eligible;
  view.save.disabled=!fresh()||busy||!state||state.channelId!==channel.value||confirm.disabled||!confirm.checked;
  view.save.textContent=M(state?.enabled?'samplingStop':'samplingEnable');
  confirm.parentElement.children[0].textContent=M(state?(state.enabled?'samplingConfirmStop':'samplingConfirmEnable'):'samplingConfirm');
 }
 function draw(){
  panel.replaceChildren();
  if(state){const badge=el('p','record-status',M(state.enabled?'samplingActive':'samplingInactive'));badge.dataset.value=state.enabled?'active':'inactive';panel.append(badge);
   panel.append(el('p','form-note',state.lastAttemptDay?M('samplingAttempt')+': '+state.lastAttemptDay+' · '+M(({observed:'samplingObserved',claimed:'samplingClaimed',unavailable:'samplingUnavailable'})[state.lastResult]):M('samplingNever')));
   if(!state.eligible)panel.append(el('p','form-note',M('samplingNotEligible')));
   panel.append(renderMemberHistory(state));}
  action();
 }
 async function load(){
  if(busy)return;const id=channel.value,stamp=++epoch;state=null;confirm.checked=false;refresh.disabled=true;draw();view.notify('');
  if(!selected())return;
  view.notify(M('request'));
  try{const r=await fetchMemberSampling(id,identity,globalThis.fetch,AbortSignal.timeout(10000));if(!fresh()||!view.dialog.open||stamp!==epoch||channel.value!==id)return;state=r;draw();view.notify('');}
  catch(err){if(fresh()&&view.dialog.open&&stamp===epoch)view.notify(M(err.status===403?'memberCountDenied':'memberCountUnavailable'),true);}
  finally{if(fresh()&&view.dialog.open&&stamp===epoch)refresh.disabled=!selected()||busy;}
 }
 channel.addEventListener('change',load);refresh.addEventListener('click',()=>busy?undefined:load());confirm.addEventListener('change',action);draw();view.notify('');
 view.form.addEventListener('submit',async e=>{
  e.preventDefault();const s=state;if(!fresh()||!view.dialog.open||busy||!s||s.channelId!==channel.value||!confirm.checked||view.save.disabled)return;
  busy=true;view.setBusy(true);channel.disabled=true;refresh.disabled=true;confirm.disabled=true;view.notify(M('saving'));
  try{const updated=await setMemberSampling({channelId:s.channelId,enabled:!s.enabled,revision:s.revision,confirm:true},identity,globalThis.fetch,AbortSignal.timeout(25000));
   if(!fresh()||!view.dialog.open||channel.value!==s.channelId)return;state=updated;confirm.checked=false;draw();view.notify(M('samplingSaved'));
  }catch(err){if(fresh()&&view.dialog.open){state=null;confirm.checked=false;draw();view.notify(M(err.status===429?'memberCountRate':err.status===403?'memberCountDenied':'samplingConflict'),true);}}
  finally{busy=false;if(view.dialog.open){view.setBusy(false);channel.disabled=false;refresh.disabled=!selected();action();}}
 });
 if(rows.length===1){channel.value=rows[0].id;await load();}
}
async function openAnalyticsFilter(data){
 const identity=session;if(!customerRoles.includes(roleKey(identity?.user?.role))||current?.id!=='analytics'||document.querySelector('.action-drawer'))return;
 const view=actionDialog('analytics');view.form.method='get';view.form.action=PATH+'analytics';view.save.textContent=M('deliveryOpenReport');
 const note=el('p','form-note',M('deliveryRange'));view.form.insertBefore(note,view.response);view.notify(M('request'));let rows=[];
 try{rows=normalizePayload(await api(PATH+'channels')).items.filter(r=>r?.verified===true&&validChannelId(r.id));}catch{view.notify(T('network'),true);return;}
 if(!view.dialog.open||session!==identity||current?.id!=='analytics')return;
 const channel=view.addField('channelId','select',{},[['',M('deliveryAllChannels')],...rows.map(r=>[r.id,(r.title??r.id)+' · '+r.id])]);channel.value=analyticsFilter?.channelId??'';
 const from=view.addField('deliveryFrom','datetime-local',{required:true}),to=view.addField('deliveryTo','datetime-local',{required:true}),zone=view.addField('deliveryTimezone','text',{required:true,maxLength:128,dir:'ltr'});from.value=localDateInput(data.from);to.value=localDateInput(data.to);zone.value=data.timezone??'UTC';view.notify('');view.save.disabled=false;
 view.form.addEventListener('submit',async e=>{e.preventDefault();if(!view.dialog.open||session!==identity||current?.id!=='analytics')return;try{if(channel.value&&!rows.some(r=>r.id===channel.value))throw Error('invalid_channel');analyticsFilter=analyticsFilterPayload({from:localIso(from.value),to:localIso(to.value),timezone:zone.value,...(channel.value?{channelId:channel.value}:{})});}catch{view.notify(M('invalid'),true);return;}view.dialog.close();await loadView();});
}
async function openFinanceFilter(data){
 const identity=session,admin=current?.id==='admin-finance-report';if(!financeAllowed(identity,admin)||!['finance-report','admin-finance-report'].includes(current?.id)||document.querySelector('.action-drawer'))return;
 const view=actionDialog('financeReport');view.form.method='get';view.form.action=PATH+(admin?'admin/':'')+'finance-report';view.save.textContent=M('financeReportFilter');view.form.insertBefore(el('p','form-note',M('financeReportRange')),view.response);
 const from=view.addField('financeReportFrom','datetime-local',{required:true}),to=view.addField('financeReportTo','datetime-local',{required:true}),limit=view.addField('financeReportLimit','number',{required:true,min:'1',max:'100',step:'1'});from.value=localDateInput(data.window?.from);to.value=localDateInput(data.window?.to);limit.value=financeFilter?.limit??100;
 const tenants=admin?[...new Set([...(data.scope?.tenantId?[data.scope.tenantId]:[]),...(data.ledger?.items??[]).map(r=>r.tenantId)])]:[];const tenant=admin?view.addField('financeReportScope','select',{},[['',M('financeReportAll')],...tenants.map(t=>[t,t])]):null;if(tenant)tenant.value=data.scope?.tenantId??'';view.save.disabled=false;
 view.form.addEventListener('submit',async e=>{e.preventDefault();if(!view.dialog.open||session!==identity)return;try{if(tenant?.value&&!tenants.includes(tenant.value))throw Error('unknown_tenant');financeFilter=financeFilters({from:localIso(from.value),to:localIso(to.value),limit:limit.valueAsNumber,...(tenant?.value?{tenantId:tenant.value}:{})},admin);}catch{view.notify(M('invalid'),true);return;}view.dialog.close();await loadView();});
}
const planningRuntimeCopy={
 en:{title:'Durable calendar proposals',intro:'Owner approval permits the worker to save calendar proposals for today and tomorrow. No draft generation, approval, quota reservation, Telegram publishing or paid AI starts. The automatic publication pipeline remains uncertified.',active:'Calendar proposal worker enabled',off:'Calendar proposal worker disabled',maintenance:'Customer maintenance blocks planning',unavailable:'Current runtime state unavailable.',lastBatch:'Last worker batch selection',confirm:'I confirm this change is for calendar proposals only.',enable:'Enable proposal worker',disable:'Disable proposal worker',savedCurrent:'Saved proposal matches this preview (not an approval)',savedStale:'Saved historical proposal differs from current preview; it is not executable',error:'The state could not be changed. Refresh and retry.'},
 fa:{title:'پیشنهادهای ماندگار تقویم',intro:'تأیید مالک به کارگر اجازه ثبت پیشنهادهای امروز و فردا می‌دهد. هیچ پیش‌نویس، تأیید محتوا، رزرو سهمیه، انتشار تلگرام یا پردازش پولی ایجاد نمی‌شود. مسیر انتشار خودکار هنوز تأیید عملیاتی نشده است.',active:'کارگر پیشنهاد تقویم فعال است',off:'کارگر پیشنهاد تقویم غیرفعال است',maintenance:'حالت تعمیرات مشتری مانع برنامه‌ریزی است',unavailable:'وضعیت فعلی در دسترس نیست.',lastBatch:'آخرین انتخاب دستهٔ کارگر',confirm:'تأیید می‌کنم که تغییر فقط برای پیشنهاد تقویم است.',enable:'فعال‌سازی کارگر پیشنهادها',disable:'غیرفعال‌سازی کارگر پیشنهادها',savedCurrent:'پیشنهاد ذخیره‌شده با پیش‌نمایش یکسان است (نه مجوز انتشار)',savedStale:'پیشنهاد ذخیره‌شدهٔ قبلی با پیش‌نمایش متفاوت و غیرقابل اجراست',error:'تغییر وضعیت ناموفق بود. صفحه را تازه‌سازی کنید.'},
 ckb:{title:'پێشنیارە بەردەوامەکانی ڕۆژژمێر',intro:'پشتڕاستکردنەوەی خاوەن ڕێگە بە تۆمارکردنی پێشنیاری ئەمڕۆ و سبەی دەدات. هیچ ڕەشنووس، پەسەندکردن، رزرو، ناردنی تێلێگرام یان خەرجی زیرەکی دەستکرد دروست ناکرێت. ڕێگای بڵاوکردنەوەی خۆکار پشتڕاست نەکراوەتەوە.',active:'کارگەری پێشنیار چالاکە',off:'کارگەری پێشنیار ناچالاکە',maintenance:'چاککردنەوەی کڕیار پلاندانان ڕادەگرێت',unavailable:'دۆخی ئێستا بەردەست نییە.',lastBatch:'دوا هەڵبژاردنی کۆمەڵەی کارگەر',confirm:'پشتڕاستی دەکەمەوە کە گۆڕانکاری تەنها بۆ پێشنیاری ڕۆژژمێرە.',enable:'چالاککردنی کارگەری پێشنیار',disable:'ناچالاککردنی کارگەری پێشنیار',savedCurrent:'پێشنیاری تۆمارکراو لەگەڵ پێشبینی یەکسانە (نە مۆڵەت)',savedStale:'پێشنیاری کۆن جیاوازە و جێبەجێ ناکرێت',error:'گۆڕینی دۆخ سەرنەکەوت؛ دووبارە هەوڵ بدە.'}
};
export function normalizePlanningRuntime(data){
 if(data?.ok!==true||data.proposalOnly!==true||!boundedInt(data.revision,0,2147483646)||['enabled','runtimeConfigured','flagEnabled','maintenance'].some(k=>typeof data[k]!=='boolean')||data.enabled&&(!data.runtimeConfigured||!data.flagEnabled||data.maintenance))return null;
 return {enabled:data.enabled,revision:data.revision,runtimeConfigured:data.runtimeConfigured,flagEnabled:data.flagEnabled,maintenance:data.maintenance,lastBatchAt:isoTime(data.lastBatchAt)?data.lastBatchAt:null};
}
const scheduledCopies={en:['Scheduled drafts only','Automatic drafting spends within the certified AI budget and starts at most 30 minutes before a saved slot. This does not publish; approval-mode channels require explicit customer consent.','Enabled','Disabled','Enable / renew consent','Revoke consent','I confirm automatic draft creation and its AI usage, not publication.','Save','The setting could not be saved. Refresh and retry.'],fa:['فقط پیش‌نویس زمان‌بندی‌شده','پیش‌نویس خودکار فقط در بودجهٔ AI تأییدشده و تا ۳۰ دقیقه قبل از زمان ذخیره‌شده ایجاد می‌شود؛ انتشار خودکار انجام نمی‌شود. رضایت صریح مشتری و حالت تأیید کانال لازم است.','فعال','غیرفعال','فعال‌سازی یا تمدید رضایت','لغو رضایت','ایجاد پیش‌نویس خودکار و مصرف AI را تأیید می‌کنم، نه انتشار.','ذخیره','ذخیره ناموفق بود. صفحه را تازه‌سازی کنید.'],ckb:['تەنها ڕەشنووسی پلاندانراو','ڕەشنووسی خۆکار تا ٣٠ خولەک پێش کاتی تۆمارکراو و لە بودجەی زیرەکی دەستکرد دروست دەکرێت؛ بڵاوکردنەوە ناکرێت. ڕەزامەندیی ڕوونی کڕیار پێویستە.','چالاک','ناچالاک','چالاککردن یان نوێکردنەوەی ڕەزامەندی','هەڵوەشاندنەوەی ڕەزامەندی','دروستکردنی ڕەشنووسی خۆکار و خەرجی زیرەکی، نە بڵاوکردنەوە، پشتڕاست دەکەمەوە.','تۆمارکردن','تۆمارکردن سەرنەکەوت؛ پەڕەکە نوێ بکەرەوە.']};
const autoCopies={en:['Automatic text publication','Explicitly authorize AI-reviewed scheduled text to be sent without manual approval. AI spending still follows the certified budget. Existing drafts and older slots are never activated.','Enabled','Disabled','Enable / renew consent','Revoke consent','I authorize automatic AI text generation AND public publication on the selected channel.','Save','The setting could not be saved. Refresh and retry.'],fa:['انتشار خودکار متن','با رضایت صریح شما، متن زمان‌بندی‌شدهٔ بررسی‌شده توسط AI بدون تأیید دستی ارسال می‌شود. مصرف AI در بودجهٔ تأییدشده می‌ماند. پیش‌نویس‌ها و زمان‌های قبلی فعال نمی‌شوند.','فعال','غیرفعال','فعال‌سازی یا تمدید رضایت','لغو رضایت','تولید خودکار متن با AI و انتشار عمومی در کانال منتخب را تأیید می‌کنم.','ذخیره','ذخیره ناموفق بود. صفحه را تازه‌سازی کنید.'],ckb:['بڵاوکردنەوەی خۆکاری دەق','بە ڕەزامەندیی ڕوون، دەقی پێداچوونەوەکراوی زیرەکی دەستکرد لە کاتی دیاریکراودا بڵاو دەکرێتەوە. بودجە دەپارێزرێت و ڕەشنووسی کۆن بڵاو ناکرێتەوە.','چالاک','ناچالاک','چالاککردن یان نوێکردنەوەی ڕەزامەندی','هەڵوەشاندنەوەی ڕەزامەندی','دروستکردنی دەق بە زیرەکی دەستکرد و بڵاوکردنەوەی گشتی لە کەناڵە دیاریکراوەکە پشتڕاست دەکەمەوە.','تۆمارکردن','تۆمارکردن سەرنەکەوت؛ پەڕەکە نوێ بکەرەوە.']};
function renderScheduledDraftControl(data){
 const auto=current.id==='automatic-publication',cp=(auto?autoCopies:scheduledCopies)[lang],card=el('section','overview-card');card.append(el('h2','',cp[0]),el('p','form-note',cp[1]));
 if(data?.ok!==true||(auto?data.automatic!==true:data.draftOnly!==true)||typeof data.enabled!=='boolean')return card;
 card.append(el('p','record-status',cp[data.enabled?2:3]));const admin=current.id==='admin-scheduled-drafts',identity=session,view=current,generation=requestCounter;
 const fresh=()=>identity===session&&current===view&&generation===requestCounter&&roleKey(identity.user.role)===(admin?'super admin':'customer');
 const form=el('form','planner-preview-form');let pick=null,rows=[];
 if(admin){if(!boundedInt(data.revision,0,2147483646))return card;}else{rows=(Array.isArray(data.items)?data.items:[]).filter(r=>validChannelId(r.channelId)&&boundedInt(r.revision,0,2147483646)&&boundedInt(r.configRevision,1,2147483647)&&typeof r.enabled==='boolean').slice(0,100);if(!rows.length)return card;pick=el('select');for(const r of rows){const o=el('option','',String(r.title??r.channelId).slice(0,200)+' · '+cp[r.enabled?2:3]);o.value=r.channelId;pick.append(o);}form.append(pick);}
 const action=el('select');for(const [v,l] of [['enable',cp[4]],['disable',cp[5]]]){const o=el('option','',l);o.value=v;action.append(o);}form.append(action);const check=el('input');check.type='checkbox';check.required=true;const label=el('label','field');label.append(check,el('span','',cp[6]));form.append(label);const submit=el('button','primary compact',cp[7]),response=el('p','form-note');submit.type='submit';form.append(submit,response);card.append(form);
 form.addEventListener('submit',async e=>{e.preventDefault();if(!fresh()||!check.checked||submit.disabled)return;const on=action.value==='enable';let body;if(admin)body={enabled:on,expectedRevision:data.revision,confirm:true};else{const r=rows.find(x=>x.channelId===pick.value);if(!r||on&&(!r.verified||r.paused||!r.configEnabled||r.publicationMode!==(auto?'automatic':'approval')))return;body={channelId:r.channelId,enabled:on,expectedRevision:r.revision,expectedConfigRevision:r.configRevision,confirm:true};}submit.disabled=true;try{const result=await api(view.endpoint,{method:'POST',csrfToken:identity.csrfToken,body});if(result?.ok!==true)throw Error();if(fresh())await loadView();}catch{if(fresh()){response.textContent=cp[8];submit.disabled=false;}}});return card;
}
function renderPlanningRuntime(raw){
 const copy=planningRuntimeCopy[lang],data=normalizePlanningRuntime(raw),card=el('section','overview-card');card.append(el('h2','',copy.title),el('p','form-note',copy.intro));
 if(!data){card.append(el('p','form-note',copy.unavailable));return card;}
 card.append(el('p','record-status',copy[data.enabled?'active':'off']),el('p','form-note',copy.lastBatch+': '+(data.lastBatchAt?toCell(data.lastBatchAt):'—')));
 if(data.maintenance)card.append(el('p','form-note',copy.maintenance));
 const identity=session,generation=requestCounter,fresh=()=>identity===session&&requestCounter===generation&&current?.id==='admin-schedule-runtime'&&roleKey(identity?.user?.role)==='super admin';
 const form=el('form','planner-preview-form');const checkbox=el('input');checkbox.type='checkbox';checkbox.required=true;
 const label=el('label','field');label.append(checkbox,el('span','',copy.confirm));form.append(label);
 const button=el('button','primary compact',copy[data.enabled?'disable':'enable']);button.type='submit';button.disabled=data.maintenance&&!data.enabled&&!data.runtimeConfigured;
 const response=el('p','form-note');response.setAttribute('role','status');form.append(button,response);card.append(form);
 // If emergency stop or maintenance closed the flag, a deliberate re-enable is
 // required. While maintenance is on, a configured gate can still be disabled.
 const enabling=!data.enabled&&!(data.maintenance&&data.runtimeConfigured);
 button.textContent=copy[enabling?'enable':'disable'];
 form.addEventListener('submit',async e=>{e.preventDefault();if(!fresh()||!checkbox.checked||button.disabled)return;button.disabled=true;try{const result=await api(PATH+'admin/schedule-runtime',{method:'POST',csrfToken:identity.csrfToken,body:{enabled:enabling,expectedRevision:data.revision,confirm:true}});if(!normalizePlanningRuntime(result))throw Error('invalid_runtime');if(fresh())await loadView();}catch(e){if(fresh()){response.textContent=copy.error;button.disabled=false;}}});return card;
}
function renderSchedulePlanner(data){
 const wrapper=el('section','overview-card planner-overview'),head=el('div','overview-header'),title=el('div');title.append(el('h2','',M('plannerTitle')),el('p','',M('plannerNote')));head.append(title);wrapper.append(head,el('p','form-note',data.planningEnabled===true?planningRuntimeCopy[lang].active:M(data.planningEnabled===false?'plannerDisabled':'plannerUnknown')));
 const previewForm=el('form','planner-preview-form');previewForm.method='get';const admin=current.id==='admin-schedule-config';previewForm.action=PATH+(admin?'admin/':'')+'schedule-preview';let tenant=null;
 const tenantIds=admin?[...new Set(data.items.map(r=>r.tenantId))]:[];if(admin)tenant=inputField(previewForm,'plannerTenant','select',{required:true},[['',M('select')],...tenantIds.map(t=>[t,t])]);const day=inputField(previewForm,'plannerDay','date',{required:true});const button=el('button','primary compact',M('plannerPreview'));button.type='submit';previewForm.append(button);wrapper.append(previewForm,el('p','form-note',M('plannerRange')));
 const output=el('div','planner-preview');output.setAttribute('aria-live','polite');wrapper.append(output);let request=0,controller=null;
 const zoneFor=()=>{const rows=admin?data.items.filter(r=>r.tenantId===tenant.value):data.items;const zones=[...new Set(rows.map(r=>r.quotaTimezone).filter(validTimezone))];return zones.length===1?zones[0]:null;};
 const bounds=()=>{day.value='';output.replaceChildren();const b=plannerBounds(zoneFor());day.min=b?.min??'';day.max=b?.max??'';button.disabled=admin&&!tenantIds.includes(tenant.value);};
 if(tenant)tenant.addEventListener('change',()=>{request++;controller?.abort();bounds();});bounds();
 previewForm.addEventListener('submit',async e=>{e.preventDefault();const identity=session,selected=admin?tenant.value:null,date=day.value;if(!plannerDay(date)||(admin&&!tenantIds.includes(selected))||!['schedule-config','admin-schedule-config'].includes(current?.id))return;const zone=zoneFor(),b=plannerBounds(zone);if(b&&(date<b.min||date>b.max)){output.textContent=M('plannerRange');return;}const generation=++request;controller?.abort();controller=new AbortController();button.disabled=true;output.textContent=T('loading');
  try{const result=await fetchSchedulePreview(date,identity,admin,selected,globalThis.fetch,controller.signal);if(generation!==request||session!==identity||!['schedule-config','admin-schedule-config'].includes(current?.id)||day.value!==date||admin&&tenant.value!==selected)return;output.replaceChildren();if(!result.confirmed||result.day!==date){output.append(el('p','form-note',M('plannerPreviewUnavailable')+(result.code?' · '+result.code:'')));return;}
   output.append(el('p','form-note',M('quotaTimezone')+': '+displayCell(result.quotaTimezone,'timezone')+' · '+result.day));if(result.persistedPlan){const saved=result.persistedPlan;output.append(el('p','form-note',planningRuntimeCopy[lang][saved.matchesPreview?'savedCurrent':'savedStale']+' · '+numberText(saved.plannedCount)+' · '+displayCell(saved.createdAt,'created_at')));}const metric=el('div','metrics');for(const [k,v] of [['plannerQuotaCap',result.quotaCap],['plannerUsedCount',result.usedCount],['plannerSlotCount',result.slots.length]]){const card=el('article','metric');card.append(el('div','metric-label',M(k)),el('div','metric-value',numberText(v)),el('p','metric-description',M('plannerTitle')));metric.append(card);}output.append(metric);
   const section=el('section','metric-section');section.append(el('h2','group-heading',M('plannerSlots')));if(!result.slots.length)section.append(el('p','form-note',M('plannerPreviewEmpty')));else{const scroll=el('div','table-scroll');const table=el('table'),thead=el('thead'),header=el('tr'),keys=['channelId','localDay','wallTime','timezone','scheduledAt','quietStart','quietEnd','revision'];for(const key of keys){const th=el('th','',M(key));th.scope='col';header.append(th);}thead.append(header);table.append(thead);const tbody=el('tbody');for(const r of result.slots){const tr=el('tr');for(const key of keys)tr.append(el('td','',displayCell(r[key],key)));tbody.append(tr);}table.append(tbody);scroll.append(table);section.append(scroll);}output.append(section);
  }catch(err){if(generation===request&&session===identity){output.textContent=err.status===403?T('forbidden'):M('plannerPreviewUnavailable');}}
  finally{if(generation===request)button.disabled=false;}
 });return wrapper;
}
function renderFinanceReport(data){
 const wrapper=el('section','overview-card finance-report'),head=el('div','overview-header'),title=el('div');title.append(el('h2','',M('financeReportTitle')),el('p','',M('financeReportIntro')));head.append(title);const controls=el('div','finance-controls'),filter=el('button','secondary compact',M('financeReportFilter'));filter.type='button';filter.addEventListener('click',()=>openFinanceFilter(data));controls.append(filter);head.append(controls);wrapper.append(head);
 if(!data.confirmed){wrapper.append(el('p','form-note',M('financeReportUnavailable')));return wrapper;}
 const admin=current?.id==='admin-finance-report',identity=session,exportButton=el('button','secondary compact',M('financeReportExport')),message=el('span','hint');message.setAttribute('role','status');exportButton.type='button';controls.append(exportButton);wrapper.append(message);
 exportButton.addEventListener('click',async()=>{if(session!==identity||!financeAllowed(identity,admin)||exportButton.disabled)return;exportButton.disabled=true;message.textContent=M('request');try{const filters={from:data.window.from,to:data.window.to,...(admin&&data.scope.tenantId?{tenantId:data.scope.tenantId}:{})};const result=await fetchFinanceCsv(filters,identity,admin);if(session!==identity)return;const url=URL.createObjectURL(result.blob),a=el('a');a.href=url;a.download=result.filename;a.rel='noopener';document.body.append(a);try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}message.textContent=M('financeExported');}catch{message.textContent=M('financeExportFailed');}finally{exportButton.disabled=false;}});
 wrapper.append(el('p','form-note',M('financeReportWindow')+': '+displayCell(data.window.from,'from')+' ← '+displayCell(data.window.to,'to')+' · '+M('financeReportScope')+': '+(data.scope.tenantId??M('financeReportAll'))+' · '+(lang==='fa'?'تا زمان':lang==='ckb'?'تا کات':'as of')+' '+displayCell(data.window.asOf,'created_at')));
 for(const section of ['receipts','subscriptions','ai']){const group=el('section','metric-section');group.append(el('h2','group-heading',M(section)));const grid=el('div','metrics');
  for(const key of financeFields[section]){const value=data[section][key],card=el('article','metric');card.append(el('div','metric-label',M(key)),el('div','metric-value finance-exact',financeNumber(value,lang)),el('p','metric-description',value===null?M('deliveryNoMetric'):/Xtr$/.test(key)?(lang==='fa'?'استارز':'XTR'):/Microusd$/.test(key)?(lang==='fa'?'میکرودلار':'microUSD'):M(section)));if(value===null)card.classList.add('metric-unavailable');grid.append(card);}group.append(grid);if(section==='ai')group.append(el('p','form-note',M('financeAiNote')));wrapper.append(group);}
 const ledger=el('section','metric-section');ledger.append(el('h2','group-heading',M('financeLedger')));if(data.ledger.truncated!==false)ledger.append(el('p','form-note',M(data.ledger.truncated===true?'financeLedgerTruncated':'financeLedgerUnknown')));
 if(!data.ledger.items.length)ledger.append(el('p','form-note',M('financeLedgerEmpty')));else{const scroll=el('div','table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label',M('financeLedger'));const table=el('table'),thead=el('thead'),header=el('tr'),keys=['eventType','eventAt',...(admin?['tenantId']:[]),'orderId','planId','planVersionId','planName','amountXtr'];for(const key of keys){const th=el('th','',M(key));th.scope='col';header.append(th);}thead.append(header);table.append(thead);const tbody=el('tbody');for(const item of data.ledger.items){const tr=el('tr');for(const key of keys)tr.append(el('td','',key==='eventType'?M(item[key]):key==='amountXtr'?financeNumber(item[key],lang):displayCell(item[key],key)));tbody.append(tr);}table.append(tbody);scroll.append(table);ledger.append(scroll);}wrapper.append(ledger);return wrapper;
}
function renderDeliveryAnalytics(data){
 const wrapper=el('section','overview-card analytics-overview'),heading=el('div','overview-header'),title=el('div');title.append(el('h2','',M('deliveryTitle')),el('p','',M('deliveryNote')));heading.append(title);const actions=el('div','analytics-actions');const filter=el('button','secondary compact',M('deliveryFilters'));filter.type='button';filter.addEventListener('click',()=>openAnalyticsFilter(data));actions.append(filter);const members=el('button','secondary compact',M('channel-members'));members.type='button';members.addEventListener('click',openMemberCount);actions.append(members);const daily=el('button','secondary compact',M('member-sampling'));daily.type='button';daily.addEventListener('click',openMemberSampling);actions.append(daily);heading.append(actions);wrapper.append(heading);
 if(!data.confirmed){wrapper.append(el('p','form-note',M('deliveryUnavailable')));return wrapper;}
 wrapper.append(el('p','form-note',M('deliveryPeriod')+': '+displayCell(data.from,'from')+' ← '+displayCell(data.to,'to')+' · '+displayCell(data.timezone,'timezone')));
 const metrics=el('div','metrics');for(const key of [...analyticsOutcomeKeys,'avgSentLatencyMs']){const card=el('article','metric');card.append(el('div','metric-label',M(deliveryLabels[key])),el('div','metric-value',data.totals[key]===null?'—':numberText(data.totals[key])+(key==='avgSentLatencyMs'?(lang==='fa'?' میلی‌ثانیه':' ms'):'')),el('p','metric-description',data.totals[key]===null?M('deliveryNoMetric'):M('deliveryTitle')));if(data.totals[key]===null)card.classList.add('metric-unavailable');metrics.append(card);}wrapper.append(metrics);
 const legend=el('div','delivery-legend');for(const key of analyticsOutcomeKeys){const item=el('span','delivery-legend-key');const swatch=el('i','delivery-swatch');swatch.dataset.outcome=key;item.append(swatch,el('span','',M(deliveryLabels[key])));legend.append(item);}wrapper.append(legend);
 for(const [field,rows,titleKey] of [['hour',data.byHour,'deliveryHour'],['kind',data.byKind,'deliveryKind']]){
  const block=el('section','metric-section delivery-chart');block.append(el('h2','group-heading',M(titleKey)));if(!rows.length){block.append(el('p','form-note',M('deliveryEmpty')));wrapper.append(block);continue;}
  const complete=r=>analyticsOutcomeKeys.every(k=>r[k]!==null),total=r=>complete(r)?analyticsOutcomeKeys.reduce((n,k)=>n+r[k],0):null,max=Math.max(1,...rows.map(r=>total(r)??0));
  for(const row of rows){const item=el('div','delivery-row'),label=field==='hour'?String(row.hour).padStart(2,'0')+':00':M(row.kind),name=el('span','delivery-row-label',label),bars=el('div','delivery-bars');bars.setAttribute('role','img');bars.setAttribute('aria-label',label+' · '+analyticsOutcomeKeys.map(k=>M(deliveryLabels[k])+': '+toCell(row[k])).join(', '));
   if(complete(row))for(const key of analyticsOutcomeKeys){const bar=el('span','delivery-bar');bar.dataset.outcome=key;bar.style.inlineSize=(row[key]/max*100)+'%';bars.append(bar);}else bars.append(el('span','delivery-missing',M('deliveryUnknown')));
   const counts=el('div','delivery-counts');for(const key of analyticsOutcomeKeys){const n=el('span','',toCell(row[key]));n.dataset.outcome=key;n.setAttribute('aria-label',M(deliveryLabels[key])+': '+toCell(row[key]));counts.append(n);}item.append(name,bars,counts);block.append(item);}
  wrapper.append(block);
 }
 return wrapper;
}
function renderOwnerSetupGuide(data){
 const guide=ownerSetupGuide(data.items),wrapper=el('section','owner-setup-guide'),heading=el('div','overview-header'),title=el('div');title.append(el('h2','',M('ownerSetupTitle')),el('p','',M('ownerSetupIntro')));heading.append(title);wrapper.append(heading);
 const next=el('div','owner-next-step');next.append(el('span','eyebrow',M('ownerSetupNext')),el('strong','',guide.nextKey==='ownerSetupCertification'?M('ownerSetupReview'):M(guide.nextKey)));wrapper.append(next);const grid=el('div','owner-steps');
 const states={ready:'setupReady',missing:'setupMissing',blocked:'setupBlocked',staged:'setupStaged',unavailable:'setupUnavailable'};
 for(const step of guide.steps){const card=el('article','owner-step');card.append(el('h3','',M(step.key)),el('p','',M(step.detail)));const status=el('div','owner-step-status');for(const check of step.checks){const row=el('span','owner-check-chip'),label=el('span','',setupLabels[lang][check.key]??check.key),badge=el('span','record-status',check.state?M(states[check.state]):M('ownerSetupMissing'));badge.dataset.value=check.state??'unavailable';row.append(label,badge);status.append(row);}card.append(status);const actions=el('div','owner-step-actions');for(const id of step.sections){const v=getView(session?.user?.role,id);if(!v||id==='admin-readiness')continue;const button=el('button','secondary compact',label(v)+' ↗');button.type='button';button.addEventListener('click',()=>select(v.id,true));actions.append(button);}card.append(actions);grid.append(card);}wrapper.append(grid,el('p','form-note',M('ownerSetupGuard')));return wrapper;
}
function renderNotificationPreferences(data){
 const wrapper=el('section','overview-card notice-preferences'),head=el('div','overview-header');const title=el('div');title.append(el('h2','',M('noticeTitle')),el('p','',M('noticeIntro')));head.append(title);wrapper.append(head);if(!data.confirmed){wrapper.append(el('p','form-note',M('noticeNoPrefs')));return wrapper;}
 const owner=roleKey(session?.user?.role)==='customer';const names={subscriptionExpiry:'noticeSubscriptionExpiry',quotaUsage:'noticeQuotaUsage',paymentEvents:'noticePaymentEvents'},grid=el('div','owner-steps');for(const key of noticePrefs){if(!owner&&key!=='quotaUsage')continue;const card=el('article','owner-step'),value=data.preferences[key];card.append(el('h3','',M(names[key])),el('span','record-status',M(value===true?'noticeEnabled':value===false?'noticeDisabled':'noticeUnavailable')));grid.append(card);}for(const [name,value] of [['noticeSupport',data.support],['noticeExternal',data.externalDelivery]]){const card=el('article','owner-step');card.append(el('h3','',M(name)),el('span','record-status',M(value===true?'noticeEnabled':value===false?'noticeDisabled':'noticeUnavailable')));grid.append(card);}wrapper.append(grid);if(!owner)wrapper.append(el('p','form-note',M('noticeFinanceRestricted')));return wrapper;
}
function renderReadiness(data){
 const wrapper=el('section','overview-card readiness-overview'),heading=el('div','overview-header');const title=el('div');title.append(el('h2','',M('setupReadinessTitle')),el('p','',M('setupReadinessIntro')));heading.append(title);wrapper.append(heading);
 const gates=el('div','metrics readiness-gates');for(const [key,flag] of [['setupLive',data.liveEnabled],['setupProduction',data.productionReady]]){const card=el('article','metric');card.append(el('div','metric-label',M(key)),el('strong','readiness-gate',M(flag===false?'setupFalse':'setupUnknown')));gates.append(card);}wrapper.append(gates,renderOwnerSetupGuide(data));
 const stateLabel={ready:'setupReady',missing:'setupMissing',blocked:'setupBlocked',staged:'setupStaged',unavailable:'setupUnavailable'};
 const list=el('div','readiness-list');if(!data.items.length)list.append(el('p','form-note',M('setupEmpty')));
 for(const row of data.items){const card=el('article','readiness-check'),icon=el('div','readiness-symbol');icon.append(lineGraphic(row.state==='ready'?'channel':row.state==='blocked'?'support':'grid','metric-svg'));icon.dataset.state=row.state;const content=el('div','readiness-content'),head=el('div','readiness-row-head');head.append(el('h3','',setupLabels[lang][row.key]??row.label));const badge=el('span','record-status',M(stateLabel[row.state]));badge.dataset.value=row.state;head.append(badge);content.append(head,el('p','',lang==='fa'?(faReadinessDetail(row.detail)??(row.detail&&/[\u0600-\u06ff]/.test(row.detail)?row.detail:'جزئیات فنی در بخش مربوطه قابل بررسی است.')):row.detail??M('setupUnknown')));card.append(icon,content);const v=getView(session?.user?.role,row.section);if(v){const link=el('button','secondary compact',label(v)+' ↗');link.type='button';link.addEventListener('click',()=>select(v.id,true));card.append(link);}list.append(card);}wrapper.append(list);
 const foot=el('div','shortcut-card');foot.append(el('h2','group-heading',M('setupShortcuts')));const grid=el('div','shortcut-grid');for(const id of ['admin-bot','admin-bot-health','admin-provider-credential','admin-providers','admin-plans','admin-monitoring']){const v=getView(session?.user?.role,id);if(!v)continue;const link=el('button','shortcut');link.type='button';link.append(navGraphic(v),el('span','',label(v)),el('span','shortcut-arrow','↗'));link.addEventListener('click',()=>select(v.id,true));grid.append(link);}foot.append(grid);wrapper.append(foot);return wrapper;
}

function renderMonitoring(data){
 const wrapper=el('section','overview-card monitor-overview'),head=el('div','overview-header'),heading=el('div');heading.append(el('h2','',M('monitorTitle')),el('p','',M('monitorScope')));head.append(heading);if(data.sampledAt)head.append(el('span','overview-timestamp',M('sampledAt')+' · '+(lang==='fa'?faValue('created_at',data.sampledAt)??data.sampledAt:data.sampledAt)));else head.append(el('span','overview-timestamp',M('unknownSample')));wrapper.append(head);
 if(!data.confirmed){const empty=el('div','overview-empty');empty.append(lineGraphic('chart','overview-empty-icon'),el('strong','',M('monitorScopeUnknown')));wrapper.append(empty);return wrapper;}
 const serviceSection=el('section','metric-section');serviceSection.append(el('h2','group-heading',M('services')));const serviceGrid=el('div','metrics');
 for(const name of ['database','redis','worker']){const row=data.services[name],card=el('article','metric monitor-service'),title=el('div','metric-label',M(name)),badge=el('span','record-status',row.state?M(row.state):M('monitorNoValue'));badge.dataset.value=row.state??'unavailable';card.append(title,badge);if(name==='worker')card.append(el('p','metric-description',M('ageSeconds')+': '+monitoringValue(row.ageSeconds,'seconds',lang).value));serviceGrid.append(card);}serviceSection.append(serviceGrid);wrapper.append(serviceSection);
 for(const group of ['process','memory','cpu','rootFilesystem']){
  const row=data[group],section=el('section','metric-section'),heading=el('div','monitor-group-title');heading.append(el('h2','group-heading',M(group)),el('span','record-status',M(row.available?'monitorAvailable':'monitorUnavailable')));section.append(heading);const grid=el('div','metrics');
  for(const key of monitorFields[group]){const value=row[key],unit=/Bytes$/.test(key)?'bytes':/Seconds$/.test(key)?'seconds':/Percent$/.test(key)?'percent':'cores';const display=monitoringValue(value,unit,lang),card=el('article','metric');card.append(el('div','metric-label',M(key)),el('div','metric-value monitor-value',display.value),el('p','metric-description',value===null?M('monitorNoValue'):display.exact??M(group)));if(value===null)card.classList.add('metric-unavailable');if(unit==='percent'&&nonnegative(value)){const meter=el('progress','monitor-progress');meter.max=100;meter.value=Math.min(value,100);meter.setAttribute('aria-label',M(key)+' '+display.value);card.append(meter);}grid.append(card);}section.append(grid);wrapper.append(section);
 }
 wrapper.append(el('p','form-note',M('monitorNote')));return wrapper;
}
function renderData(data){$('panel').replaceChildren();$('panel').setAttribute('aria-busy','false');rendered=data;updateActionButton();
 if(current?.id==='admin-ai-runtime'){
  const identity=session,generation=requestCounter;
  const fresh=()=>identity===session&&requestCounter===generation&&current?.id==='admin-ai-runtime';
  const send=body=>{if(!fresh())throw Error('forbidden');return api(PATH+'admin/ai-runtime',{method:'POST',body,csrfToken:identity.csrfToken})};
  $('search').hidden=true;$('mutation').hidden=true;$('panel').append(renderAIRuntime(data,{lang,identity,send,fresh,navigate:id=>{if(fresh()&&getView(identity.user.role,id))select(id,true)},reload:()=>{if(fresh())loadView()}}));return;
 }
 if(['admin-scheduled-drafts','scheduled-drafts','automatic-publication'].includes(current?.id)){$('search').hidden=true;$('mutation').hidden=true;$('panel').append(renderScheduledDraftControl(data));return;}
 if(current?.id==='admin-schedule-runtime'){$('search').hidden=true;$('mutation').hidden=true;$('panel').append(renderPlanningRuntime(data));return;}
 if(current?.id==='admin-stars'){
  const identity=session,view=current,generation=requestCounter;
  const fresh=()=>identity===session&&current===view&&generation===requestCounter;
  const c=({en:{title:'Telegram Stars checkout',on:'Enabled',off:'Disabled',bot:'Customer bot ready',plan:'Active priced XTR plan',enable:'Enable live Stars checkout',disable:'Disable new checkouts',note:'Real purchases only after activation. In-flight verified receipts remain recoverable after disable. Refunds below are internal requests, not provider refunds.',refund:'Record refund request (not a refund)',order:'Order ID from Finance',reason:'Refund reason',confirm:'I confirm this action'},fa:{title:'پرداخت استارز تلگرام',on:'فعال',off:'غیرفعال',bot:'ربات مشتری آماده است',plan:'پلن فعال با قیمت XTR',enable:'فعال‌سازی خرید واقعی با استارز',disable:'توقف خرید جدید',note:'خرید واقعی فقط پس از فعال‌سازی. رسیدهای قبلی قابل بازیابی هستند. درخواست بازپرداخت داخلی است، نه استرداد وجه توسط تلگرام.',refund:'ثبت درخواست بازپرداخت (بدون استرداد وجه)',order:'شناسه سفارش از بخش مالی',reason:'دلیل بازپرداخت',confirm:'این عمل را تأیید می‌کنم'},ckb:{title:'پارەدان بە ئەستێرەکانی تێلێگرام',on:'چالاک',off:'ناچالاک',bot:'بۆتی کڕیار ئامادەیە',plan:'پلانی چالاک بە نرخی XTR',enable:'چالاککردنی کڕینی ڕاستەقینە',disable:'وەستاندنی کڕینی نوێ',note:'کڕینی ڕاستەقینە تەنها دوای چالاککردن. پسووڵەی پێشوو دەپشکنرێتەوە. داوای گەڕاندنەوە ناوخۆییە و پارە ناگەڕێنێتەوە.',refund:'تۆمارکردنی داوای گەڕاندنەوە (بێ پارەدان)',order:'ناسنامەی داواکاری',reason:'هۆکاری گەڕاندنەوە',confirm:'ئەم کارە پشتڕاست دەکەمەوە'}})[lang];
  const box=el('section','metric-section');box.append(el('h2','group-heading',c.title),el('p','form-note',c.note),el('p','record-status',data.enabled?c.on:c.off),el('p','form-note',c.bot+': '+(data.botReady?c.on:c.off)),el('p','form-note',c.plan+': '+(data.pricedPlan?c.on:c.off)));
  const confirm=el('input');confirm.type='checkbox';const label=el('label');label.append(confirm,document.createTextNode(c.confirm));box.append(label);
  const action=el('button','button',data.configured?c.disable:c.enable);action.type='button';action.disabled=!data.configured&&(!data.botReady||!data.pricedPlan);
  const status=el('p','form-note');
  async function send(body){if(!fresh()||!confirm.checked)return;action.disabled=true;refund.disabled=true;try{await api(view.endpoint,{method:'POST',csrfToken:identity.csrfToken,body});if(fresh())loadView()}catch{if(fresh())status.textContent=T('network')}finally{if(fresh()){action.disabled=!data.configured&&(!data.botReady||!data.pricedPlan);refund.disabled=false;confirm.checked=false}}}
  action.onclick=()=>send({action:data.configured?'disable':'enable',generation:data.generation,configurationRevision:data.configurationRevision,confirm:true});box.append(action);
  const order=el('input');order.placeholder=c.order;order.maxLength=36;
  const reason=el('select');reason.setAttribute('aria-label',c.reason);for(const r of ['customer_support','duplicate_purchase','service_issue','other']){const opt=el('option','',lang==='fa'?faValue('reason',r)??r:r);opt.value=r;reason.append(opt);}
  const refund=el('button','button',c.refund);refund.type='button';refund.onclick=()=>send({action:'requestRefund',orderId:order.value.trim(),reason:reason.value,confirm:true});
  box.append(order,reason,refund,status);$('search').disabled=true;$('mutation').hidden=true;$('panel').append(box);return;
 }
 if(current?.id==='admin-economics'){
  const identity=session,generation=requestCounter;
  const fresh=()=>identity===session&&requestCounter===generation&&current?.id==='admin-economics';
  const send=body=>{if(!fresh())throw Error();return api(PATH+'admin/economics',{method:'POST',body,csrfToken:identity.csrfToken})};
  $('search').hidden=true;$('panel').append(renderEconomics(data,{lang,send,reload:()=>{if(fresh())loadView()}}));return;
 }
 if(['bluepal','admin-bluepal'].includes(current?.id)){
  const identity=session,view=current,generation=requestCounter;
  const fresh=()=>identity===session&&current===view&&generation===requestCounter;
  const admin=view.id==='admin-bluepal';
  $('search').disabled=true;$('mutation').hidden=true;
  $('panel').append(renderBluePal(data,{lang,identity,admin,fresh,send:body=>{if(!fresh()||!admin&&!canWebCheckout(identity))throw Error('forbidden');return api(view.endpoint,{method:'POST',body,csrfToken:identity.csrfToken});},reload:()=>{if(fresh())loadView();}}));return;
 }
 if(['admin-web-invites','web-brief'].includes(current?.id)){
  const identity=session,view=current,generation=requestCounter;
  const fresh=()=>identity===session&&current===view&&generation===requestCounter;
  const send=async body=>{
   if(!fresh())throw Error();
   try{
    const r=await api(view.endpoint,{method:'POST',csrfToken:identity.csrfToken,body});
    if(!fresh())throw Error();
    return r;
   }catch(e){if(fresh()&&e.status===401)setUnauthorized();throw e}
  };
  const make=view.id==='web-brief'?renderBrief:renderInvites;
  $('search').disabled=true;$('mutation').hidden=true;
  $('panel').append(make(data,{identity,lang,send,reload:()=>{if(fresh())loadView()}}));return;
 }
 if(current?.id==='admin-system'&&roleKey(session?.user?.role)==='super admin'){
  const identity=session,generation=requestCounter;
  const send=body=>{
   if(identity!==session||generation!==requestCounter)throw Error();
   return api(PATH+'admin/operations',{method:'POST',body,csrfToken:identity.csrfToken});
  };
  $('panel').append(renderSafety(data,{lang,send,read:()=>api(PATH+'admin/operations'),reload:()=>{if(identity===session&&generation===requestCounter)loadView()}}));
 }
 if(current?.id==='admin-monitoring'){$('panel').append(renderMonitoring(data));return;}if(current?.id==='admin-readiness'){$('panel').append(renderReadiness(data));return;}if(current?.id==='notification-preferences'){$('panel').append(renderNotificationPreferences(data));return;}if(current?.id==='admin-provider-catalog'){$('panel').append(el('p','form-note',M('providerInspectNote')));if(!data.items.some(r=>r.configured===true&&boundedInt(r.revision,1,2147483646)))$('panel').append(el('p','form-note',M('providerInspectMissing')));}if(current?.id==='notifications'&&data.unreadCount!==null)$('panel').append(el('p','form-note',M('noticeUnread')+': '+financeNumber(data.unreadCount,lang)+(data.truncated===true?' · '+M('noticeTruncated'):'')));if(current?.id==='analytics'){$('panel').append(renderDeliveryAnalytics(data));return;}if(['finance-report','admin-finance-report'].includes(current?.id)){$('panel').append(renderFinanceReport(data));return;}if(['schedule-config','admin-schedule-config'].includes(current?.id)){$('panel').append(renderSchedulePlanner(data));if(data.columns.length)$('panel').append(renderTable(data));return;}if(['media','admin-media-storage'].includes(current?.id)){$('search').disabled=true;const id=current.id,identity=session,generation=requestCounter,fresh=()=>session===identity&&current?.id===id&&generation===requestCounter,ctx={lang,workspace:inMiniApp?'telegram':'web',valid:fresh,post:(section,body)=>{if(!fresh())throw Error('forbidden');return api(PATH+section,{method:'POST',body,csrfToken:identity.csrfToken})},refresh:()=>fresh()&&loadView()};if(id==='media')renderMediaCustomer($('panel'),data,ctx);else renderMediaOwner($('panel'),data,ctx);return;}if(['admin-subscriptions','admin-plan-versions','admin-subscription-proposals'].includes(current?.id))$('panel').append(el('p','form-note',M(current.id==='admin-subscription-proposals'?'proposalNote':current.id==='admin-subscriptions'?'manualNote':'proposalHistory')));const dashboard=current?.id==='dashboard'||current?.id==='admin-dashboard';if(dashboard){$('panel').append(renderOverview(data));if(data.columns.length||data.items.length)$('panel').append(renderTable(data));$('panel').append(renderShortcuts());return;}if(current?.id==='draft-generation')$('panel').append(el('p','form-note',M(data.enabled===true?'generationEnabled':'generationDisabled')));
 if(current?.id==='schedule')$('panel').append(renderScheduleCancel(data));
 if(current?.id==='source-quality')$('panel').append(el('p','form-note',M('sourceQualityNote')));
 if(current?.id==='profile-samples'){$('panel').append(el('p','form-note',M('sampleChannels')));}
 const info={
  subscription:data.items?.length?null:['No active subscription.','اشتراک فعالی وجود ندارد.','بەشداریی چالاک نییە.'],
  'draft-generation':data.enabled===true?null:['Commercial AI is disabled.','تولید با هوش مصنوعی تجاری غیرفعال است.','زیرەکیی دەستکرد چالاک نییە.'],
  'channel-requests':['Verified requests stay pending until subscription and fresh access checks.','درخواست‌های بررسی‌شده تا تأیید اشتراک و بررسی دوبارهٔ مجوزها در انتظار می‌مانند.','داواکارییەکان چاوەڕێی بەشداریکردن و پشکنینەوەی مۆڵەتن.'],
  plans:['Plan limits are per account. Sales are closed.','سهمیهٔ پست، مجموع روزانهٔ همهٔ کانال‌های هر حساب است. فروش هنوز فعال نیست.','سنووری پۆست بۆ هەموو کەناڵەکانی هەژمارەکەیە. فرۆشتن ناچالاکە.'],
  ai:['Check AI draft availability in Draft generation.','وضعیت فعلی تولید را در بخش پیش‌نویس هوش مصنوعی بررسی کنید.','دۆخی دروستکردن لە بەشی ڕەشنووسی زیرەکی دەستکرد بپشکنە.'],
  wallet:['Successful Stars receipts and refunds. Top-ups are unavailable.','سوابق پرداخت و بازپرداخت استارز. شارژ کیف پول غیرفعال است.','مێژووی پارەدان و گەڕاندنەوەی ئەستێرە. پڕکردنەوە ناچالاکە.']
 }[current?.id];
 if(info)$('panel').append(el('p','form-note',info[lang==='fa'?1:lang==='ckb'?2:0]));
 if(!data.metrics.length&&!data.items.length&&!data.columns.length){showState('empty',T('empty'),T('emptyDetail'));return;}if(data.metrics.length)$('panel').append(renderMetrics(data.metrics));if(data.columns.length||data.items.length)$('panel').append(renderTable(data));}
async function loadView(){
 if(!current)return;
 const generation=++requestCounter;loadController?.abort();loadController=new AbortController();rendered=null;
 showState('loading',T('loading'));$('refresh').disabled=true;$('search').disabled=true;
 try{
  const endpoint=current.id==='analytics'&&analyticsFilter?analyticsEndpoint(analyticsFilter):['finance-report','admin-finance-report'].includes(current.id)&&financeFilter?financeEndpoint(financeFilter,current.id==='admin-finance-report'):current.endpoint;const payload=await api(endpoint,{signal:loadController.signal});
  if(generation!==requestCounter)return;
  lastLoadedAt=new Date();if(['admin-economics','admin-ai-runtime','admin-schedule-runtime','admin-stars','admin-scheduled-drafts','scheduled-drafts','automatic-publication'].includes(current.id)){renderData(payload);return}if(['bluepal','admin-bluepal'].includes(current.id)){renderData(normalizeBluePal(payload,current.id==='admin-bluepal'));return}if(['web-brief','admin-web-invites'].includes(current.id)){renderData(payload);return}if(current.id==='admin-media-storage'){renderData(normalizeMediaOwner(payload));return}renderData(current.id==='admin-bot'?normalizeBotPayload(payload):['admin-provider-credential','admin-provider-catalog'].includes(current.id)?normalizeCredentialPayload(payload):current.id==='admin-promotions'?normalizePromotionPayload(payload):current.id==='admin-bot-health'?normalizeBotHealth(payload):current.id==='admin-users'?normalizeAdminUsers(payload):current.id==='admin-channels'?normalizeAdminChannels(payload):current.id==='admin-monitoring'?normalizeMonitoring(payload):current.id==='admin-readiness'?normalizeReadiness(payload):current.id==='media'?normalizeMediaAvailability(payload):current.id==='analytics'?normalizeDeliveryAnalytics(payload):['schedule-config','admin-schedule-config'].includes(current.id)?normalizeScheduleConfigs(payload,current.id==='admin-schedule-config'):['finance-report','admin-finance-report'].includes(current.id)?normalizeFinanceReport(payload):['admin-subscriptions','admin-plan-versions','admin-subscription-proposals'].includes(current.id)?normalizeSubscriptionAdmin(payload,current.id):current.id==='draft-generation'?normalizeDraftGeneration(payload):['support','admin-support'].includes(current.id)?normalizeSupport(payload,current.id==='admin-support'):current.id==='notifications'?normalizeNotifications(payload,session.user.role):current.id==='notification-preferences'?normalizeNotificationPreferences(payload,session.user.role):['profiles','profile-samples'].includes(current.id)?profilePayloadForTable(payload):normalizePayload(payload));$('search').disabled=!rendered?.columns.length;
 }catch(e){
  if(generation!==requestCounter||e.name==='AbortError')return;
  if(e.status===401){setUnauthorized();return;}
  if(e.status===403)showState('error',T('forbidden'));
  else if(e.status===501||e.status===404)showState('empty',T('unavailable'));
  else showState('error',T('network'),null,loadView);
 }finally{if(generation===requestCounter&&current)$('refresh').disabled=false;}
}
async function connect(allowTelegram=true){
 $('refresh').disabled=true;if(!session)showPublic('checking');else showState('loading',T('session'));
 try{
  let data;
  const {proof,inside}=telegramLaunch();inMiniApp=inside;
  if(proof&&allowTelegram){
   await telegramLogin(proof,globalThis.fetch,AbortSignal.timeout(15000));
   if(globalThis.history?.replaceState)globalThis.history.replaceState(null,'',MINIAPP);
  }
  data=await api(PATH+'session',{signal:AbortSignal.timeout(15000)});
  if(inMiniApp&&data?.authMode!=='telegram')throw Object.assign(Error('forbidden'),{status:403});
  if(data.user?.locale==='ar'&&!isValidLanguage(readSetting('lang'))){lang='en';applyPreferences()}
  if((data?.authMode==='telegram'||data?.linkedAccount===true)&&isValidLanguage(data.user?.locale)&&!isValidLanguage(readSetting('lang'))){lang=data.user.locale;applyPreferences()}
  if(!workspaceViews(data).length){setUnauthorized(403);return;}
  session=data;showAuthenticated(); $('main-panel').hidden=!canOpenMainPanel(data.user.role);const canLogout=typeof data.csrfToken==='string'&&!!data.csrfToken;$('logout').hidden=!canLogout;$('logout').disabled=!canLogout;setText('person',data.user.displayName??T('unknown'));setText('role',lang==='fa'?faRole(data.user.role):data.user.role);setText('tenant',lang==='fa'&&data.tenant?.name==='SendPost Administration'?'مدیریت مرکزی سندپست':data.tenant?.name??'—');setText('status',T('connected'));$('status').className='status';
  $('refresh').disabled=false;
  select(workspaceViews(data)[0].id);
 }catch(e){if(e.status===401||e.status===403)setUnauthorized(e.status);else{session=null;showPublic('unavailable');}}
}
export function releaseWatcher({current,read,busy,notice,reload,now=Date.now}){
 const valid=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 let pending=false,since=null,state=null,checking=false,reloaded=false;
 function emit(next){if(state!==next){state=next;notice(next);}}
 function tick(){
  if(!pending||reloaded)return;
  if(busy()){since=null;emit('waiting');return;}
  if(since===null){since=now();emit('ready');}
  if(now()-since>=3000){reloaded=true;reload();}
 }
 async function check(){
  if(checking||reloaded||!valid(current))return;
  checking=true;
  try{
   const next=await read();if(!valid(next))return;
   if(next===current){pending=false;since=null;emit(null);return;}
   pending=true;tick();
  }catch{/* A network failure is not a release. */}finally{checking=false;}
 }
 return {check,tick};
}
export function releaseNotesFor(data,revision,language,dismissed){
 if(typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision)||data?.revision!==revision||dismissed===revision||typeof data.version!=='string'||!/^\d+\.\d+\.\d+(?:[-.][a-zA-Z0-9.-]+)?$/.test(data.version))return null;
 const items=data.changes?.[language];
 return Array.isArray(items)&&items.length>=1&&items.length<=8&&items.every(x=>typeof x==='string'&&x.trim()&&x.length<=240)?{version:data.version,items:[...items]}:null;
}
function monitorReleases(){
 // Telegram can replay a consumed signed launch proof on reload. This watcher
 // is for standalone web; Mini App still shares the quiet startup flow.
 if(inMiniApp)return;
 const revision=document.querySelector('meta[name="sendpost-release"]')?.content;
 if(!revision||!globalThis.location?.reload)return;
 const touched=new Set(),field='input:not([type=hidden]):not([type=search]),textarea,select:not(#language):not(#public-language):not(#table-filter-value),[contenteditable=true]';
 const mark=e=>{if(e.target?.matches?.(field)&&e.target.closest('form, #panel, dialog'))touched.add(e.target)};
 document.addEventListener('input',mark,true);document.addEventListener('change',mark,true);
 const copy={
  fa:{ready:'نسخهٔ جدیدی در دسترس است. صفحه خودکار به‌روزرسانی می‌شود…',waiting:'نسخهٔ جدیدی در دسترس است. پس از پایان ویرایش، صفحه خودکار به‌روزرسانی می‌شود.'},
  ckb:{ready:'وەشانێکی نوێ بەردەستە؛ پەڕەکە خۆکار نوێ دەکرێتەوە…',waiting:'وەشانێکی نوێ بەردەستە؛ دوای تەواوبوونی دەستکاری پەڕەکە نوێ دەکرێتەوە.'},
  en:{ready:'A new version is available. Reloading automatically…',waiting:'A new version is available. The page will reload when you finish editing.'}
 };
 const notesKey='sendpost_release_dismissed';
 let latest=null,notesShown=false;
 const details=$('release-details');
 const noteText={fa:['تازه‌های این نسخه','متوجه شدم'],ckb:['نوێییەکانی ئەم وەشانە','تێگەیشتم'],en:["What's new","Got it"]};
 function dismissed(){try{return localStorage.getItem(notesKey);}catch{return null;}}
 const busy=()=>{
  for(const node of touched)if(!node.isConnected||node.closest('[hidden]'))touched.delete(node);
  return document.hidden||activeWrites>0||!$('session-progress').hidden||!!document.querySelector('dialog[open]')||
   !!document.activeElement?.matches(field)||touched.size>0;
 };
 function showNotes(){
  if(notesShown||!session||busy()||!latest)return;
  const notes=releaseNotesFor(latest,revision,lang,dismissed());if(!notes)return;
  notesShown=true;
  setText('release-version','v'+notes.version);setText('release-title',noteText[lang][0]);setText('release-dismiss',noteText[lang][1]);
  $('release-changes').replaceChildren(...notes.items.map(x=>el('li','',x)));
  details.showModal();
 }
 details.addEventListener('close',()=>{try{localStorage.setItem(notesKey,revision)}catch{}});
 $('release-dismiss').addEventListener('click',()=>details.close());
 const w=releaseWatcher({current:revision,read:async()=>{
  const r=await fetch('/subscription/version.json',{credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!r.ok)return null;const value=await r.json();latest=value.revision===revision?value:null;showNotes();return value.revision;
 },busy,notice:state=>{$('release-notice').hidden=!state;if(state)setText('release-message',copy[lang][state]);},reload:()=>location.reload()});
 void w.check();setInterval(()=>{if(!document.hidden)void w.check()},20000);
 setInterval(()=>{w.tick();showNotes();},250);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void w.check()});
}
function boot(){
 const launch=telegramLaunch();inMiniApp=launch.inside;
 if(launch.redirect){globalThis.location.replace(launch.redirect);return;}
 // Notify Telegram as soon as the real document can render; authentication may fail or be slow.
 if(inMiniApp)try{globalThis.Telegram?.WebApp?.ready?.()}catch{/* A bridge failure cannot skip server authentication. */}
 lang=isValidLanguage(readSetting('lang'))?readSetting('lang'):'fa';theme=readSetting('theme')==='dark'?'dark':'light';applyPreferences();
 const changeLanguage=e=>{if(current?.id==='web-brief'&&rendered?.fields){for(const input of $('panel').querySelectorAll('input[name],textarea[name]'))rendered.fields[input.name]=input.value;}lang=isValidLanguage(e.target.value)?e.target.value:'fa';storeSetting('lang',lang);applyPreferences();if(session){buildNav();setText('heading',label(current));setText('path',T(current.group));setText('status',T('connected'));if(rendered)renderData(rendered);else loadView();}else showPublic(publicMode);};
 $('language').addEventListener('change',changeLanguage);$('public-language').addEventListener('change',changeLanguage);
 const changeTheme=()=>{theme=theme==='dark'?'light':'dark';storeSetting('theme',theme);applyPreferences();};
 $('theme').addEventListener('click',changeTheme);$('public-theme').addEventListener('click',changeTheme);$('public-retry').addEventListener('click',()=>connect());
 const toggle=e=>setDrawer(!$('shell').classList.contains('drawer'),e.target);$('menu').addEventListener('click',toggle);$('mobile-more').addEventListener('click',toggle);$('overlay').addEventListener('click',()=>setDrawer(false,'restore'));document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('shell').classList.contains('drawer'))setDrawer(false,'restore');});
 $('logout').addEventListener('click',async()=>{if(!session||$('logout').disabled)return;$('logout').disabled=true;try{await logout(session);setUnauthorized();}catch(e){if(e.status===401)setUnauthorized();else {$('mutation-result').textContent=M('logoutError');$('logout').disabled=false;}}});
 $('manual-shortcut').addEventListener('click',async()=>{const identity=session;if(!canMutate('admin-subscriptions',identity))return;await select('admin-subscriptions',true);if(session===identity&&current?.id==='admin-subscriptions'&&rendered)await openMutation();});
 $('mutation').addEventListener('click',openMutation);$('refresh').addEventListener('click',()=>{$('mutation-result').textContent='';loadView();});$('search').addEventListener('input',()=>{tablePage=0;if(rendered)renderData(rendered);});
 connect();monitorReleases();
}
if(typeof document!=='undefined') document.addEventListener('DOMContentLoaded',boot);
