const PATH='/subscription/api/';
const customerRoles=['customer','channel manager'];
const adminRoles=['super admin','administrator','finance manager','support agent','content moderator'];
const roleKey=role=>{const key=typeof role==='string'?role.trim().toLowerCase().replace(/[_-]+/g,' '):'';return key==='admin'?'administrator':key;};
const V=(id,group,icon,labels,roles,endpoint=id)=>Object.freeze({id,group,icon,labels,roles,endpoint:PATH+endpoint});
const C=(id,group,icon,labels)=>V(id,group,icon,labels,customerRoles);
const A=(id,group,icon,labels,roles)=>V('admin-'+id,group,icon,labels,['super admin','administrator',...roles],'admin/'+id);
const views=Object.freeze([
 C('dashboard','workspace','◈',['Dashboard','داشبورد','داشبۆرد']),
 C('channels','workspace','◉',['My channels','کانال‌های من','کەناڵەکانم']),
 C('subscription','workspace','◇',['Subscription','اشتراک','بەشداریکردن']),
 C('usage','workspace','⌁',['Usage','مصرف منابع','بەکارهێنان']),
 C('schedule','content','▦',['Publishing calendar','تقویم انتشار','ڕۆژژمێری بڵاوکردنەوە']),
 C('drafts','content','▤',['Drafts','پیش‌نویس‌ها','ڕەشنووسەکان']),
 C('posts','content','▧',['Published posts','پست‌های منتشرشده','پۆستە بڵاوکراوەکان']),
 C('sources','content','▱',['Sources','منابع','سەرچاوەکان']),
 C('ai','content','✧',['AI settings','تنظیمات هوش مصنوعی','ڕێکخستنەکانی زیرەکی دەستکرد']),
 C('profiles','content','♧',['Content profiles','سبک محتوا','شێوازی ناوەڕۆک']),
 C('analytics','reports','↗',['Analytics','تحلیل عملکرد','شیکردنەوە']),
 C('payments','reports','▰',['Payments','پرداخت‌ها','پارەدانەکان']),
 C('wallet','reports','◫',['Credits','اعتبار','کرێدیت']),
 C('support','account','◎',['Support','پشتیبانی','پشتگیری']),
 C('settings','account','⚙',['Account settings','تنظیمات حساب','ڕێکخستنەکانی هەژمار']),
 A('dashboard','workspace','◈',['Overview','نمای کلی','پوختە'],[]),
 A('users','workspace','◎',['Customers','مشتریان','کڕیارەکان'],['support agent']),
 A('channels','workspace','◉',['Channels','کانال‌ها','کەناڵەکان'],['content moderator']),
 A('plans','billing','◇',['Plans','پلن‌ها','پلانەکان'],['finance manager']),
 A('financial','billing','▰',['Finance','امور مالی','دارایی'],['finance manager']),
 A('providers','intelligence','✧',['AI providers','ارائه‌دهندگان هوش مصنوعی','دابینکەرانی زیرەکی دەستکرد'],[]),
 A('prompts','intelligence','▤',['Prompt Studio','استودیوی پرامپت','ستۆدیۆی پرۆمپت'],['content moderator']),
 A('queues','system','▦',['Job queues','صف‌های پردازش','ڕیزی کارەکان'],[]),
 A('system','system','⚙',['System health','وضعیت سیستم','تەندروستی سیستەم'],[]),
 V('admin-bot','system','◉',['Customer bot','ربات مشتریان','بۆتی کڕیاران'],['super admin'],'admin/bot'),
 A('audit','system','▱',['Audit log','گزارش ممیزی','تۆماری پشکنین'],[]),
 A('support','account','◎',['Customer support','پشتیبانی مشتریان','پشتگیری کڕیاران'],['support agent']),
]);
export function viewsForRole(role) {
 const key=roleKey(role);
 if(![...customerRoles,...adminRoles].includes(key))return [];
 return views.filter(v=>v.roles.includes(key));
}
export const canOpenMainPanel=role=>['super admin','administrator'].includes(roleKey(role));
export const getView=(role,id)=>viewsForRole(role).find(v=>v.id===id);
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
export function toCell(value) {return scalar(value)&&value!==null?String(value):'—';}
export async function api(endpoint, options={}, fetcher=globalThis.fetch) {
 if(typeof endpoint!=='string'||!/^\/subscription\/api\/(?:[a-z-]+\/)*[a-z-]+$/.test(endpoint))throw new Error('Rejected endpoint');
 const method=options.method??'GET';
 if(!['GET','POST'].includes(method))throw new Error('Rejected method');
 const res=await fetcher(endpoint,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(method==='POST'?{'Content-Type':'application/json',...(options.csrfToken?{'X-CSRF-Token':options.csrfToken}:{})}:{})},...(method==='POST'?{body:JSON.stringify(options.body)}:{}),signal:options.signal});
 if(!res.ok){const e=new Error('Request failed');e.status=res.status;throw e;}
 return res.json();
}
export async function telegramLogin(initData,fetcher=globalThis.fetch) {
 if(typeof initData!=='string'||!initData.trim()||initData.length>16_384)throw new Error('Missing or invalid init data');
 return api(PATH+'auth/telegram',{method:'POST',body:{initData}},fetcher);
}
export async function adminLogin(input,fetcher=globalThis.fetch){
 if(!input||typeof input!=='object'||Object.keys(input).some(k=>!['username','password','otp'].includes(k))||typeof input.username!=='string'||!input.username.trim()||input.username.length>128||typeof input.password!=='string'||!input.password||input.password.length>1024||typeof input.otp!=='string'||!/^\d{6}$/.test(input.otp))throw Error('invalid_credentials');
 const result=await api(PATH+'auth/admin',{method:'POST',body:{username:input.username.trim(),password:input.password,otp:input.otp}},fetcher);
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
const mutationKeys={'admin-plans':['planId','name','amount','durationDays','limits','active'],'admin-bot':['token'],support:['subject'],drafts:['channelId','body'],settings:['locale'],channels:['channelId','paused','timezone','quietStart','quietEnd','publicationMode'],sources:['channelId','kind','uri','permission']};
const timePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const validChannelId=id=>typeof id==='string'&&/^-100\d{1,13}$/.test(id);
function limitedText(text,max) {if(typeof text!=='string'||!text.trim()||text.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))throw Error('invalid_text');return text.trim();}
export function canMutate(section,identity){
 const role=roleKey(identity?.user?.role);
 const permitted=section==='admin-plans'?['super admin','finance manager'].includes(role):section==='admin-bot'?role==='super admin':customerRoles.includes(role);
 return Object.hasOwn(mutationKeys,section)&&permitted&&typeof identity?.csrfToken==='string'&&identity.csrfToken.length>0;
}
export function mutationPayload(section,input){
 const keys=mutationKeys[section];
 if(!Object.hasOwn(mutationKeys,section)||!Array.isArray(keys)||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!keys.includes(key))||!keys.every(key=>Object.hasOwn(input,key)))throw Error('invalid_fields');
 if(section==='admin-bot'){
  if(typeof input.token!=='string'||!/^\d{5,15}:[A-Za-z0-9_-]{16,100}$/.test(input.token))throw Error('invalid_token');
  return {token:input.token};
 }
 if(section==='admin-plans'){
  const l=input.limits,positive=(n,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=1&&n<=max;
  if(typeof input.planId!=='string'||! /^[a-z0-9_-]{1,64}$/.test(input.planId)||!positive(input.amount,2147483647)||!positive(input.durationDays,3660)||typeof input.active!=='boolean'||!l||typeof l!=='object'||Array.isArray(l)||Object.keys(l).some(k=>!['channels','posts','postTypes'].includes(k))||!positive(l.channels)||!positive(l.posts)||!Array.isArray(l.postTypes)||!l.postTypes.length||new Set(l.postTypes).size!==l.postTypes.length||!l.postTypes.every(t=>planPostTypes.includes(t)))throw Error('invalid_plan');
  return {planId:input.planId,name:limitedText(input.name,128),amount:input.amount,durationDays:input.durationDays,limits:{channels:l.channels,posts:l.posts,postTypes:[...l.postTypes]},active:input.active};
 }
 if(section==='support')return {subject:limitedText(input.subject,500)};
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
 if(!/^@[A-Za-z0-9_]{5,32}$/.test(uri)){
  let url;try{url=new URL(uri);}catch{throw Error('invalid_uri');}
  if(url.protocol!=='https:'||url.username||url.password||url.port||!url.hostname.includes('.')||/^[\d.]+$/.test(url.hostname)||url.hostname.endsWith('.local')||url.hostname.includes(':'))throw Error('invalid_uri');
 }
 return {channelId:input.channelId,kind:input.kind,uri,permission:'pending'};
}
export async function submitMutation(section,input,identity,fetcher=globalThis.fetch){
 if(!canMutate(section,identity))throw Error('forbidden');
 const body=mutationPayload(section,input);
 const endpoint=section==='admin-plans'?'admin/plans':section==='admin-bot'?'admin/bot':section;
 try{
  const result=await api(PATH+endpoint,{method:'POST',body,csrfToken:identity.csrfToken},fetcher);
  if(result?.ok!==true)throw Error('unconfirmed');
  // Never return token/configuration blob or other unexpected admin response fields.
  return section==='admin-bot'?{ok:true}:result;
 }finally{if(section==='admin-bot')body.token='';}
}
const copy={
 en:{tag:'CHANNEL MANAGEMENT',subtitle:'Your Intelligent Channel Administrator',workspace:'Workspace',content:'Editorial desk',reports:'Reports & billing',account:'Account',billing:'Billing',intelligence:'Intelligence',system:'Operations',refresh:'Refresh',search:'Search this page…',menu:'Menu',overview:'Overview',session:'Checking secure session',loading:'Loading live data…',empty:'No records to display',emptyDetail:'There is no data for this section yet.',unavailable:'This feature is not available yet',unauthorized:'Sign-in required',signInDetail:'Open the official customer bot Mini App or use an authenticated dashboard session.',forbidden:'You do not have permission to access this area.',network:'Unable to load current data',tryAgain:'Try again',connected:'Authenticated session',notConnected:'Not signed in',light:'Light theme',dark:'Dark theme',table:'Records',noMatch:'No matching records',status:'Status',unknown:'Unknown',access:'Secure access',limited:'Access restricted',dataNotice:'Only server-confirmed data is shown.',noMetrics:'No metrics returned',recordCount:'Records',sort:'Sort',results:'results',activeWorkspace:'Current workspace'},
 fa:{tag:'مدیریت هوشمند کانال',subtitle:'دستیار هوشمند مدیریت کانال شما',workspace:'فضای کاری',content:'تحریریه',reports:'گزارش و مالی',account:'حساب کاربری',billing:'امور مالی',intelligence:'هوش مصنوعی',system:'عملیات سیستم',refresh:'به‌روزرسانی',search:'جستجو در این صفحه…',menu:'منو',overview:'نمای کلی',session:'بررسی نشست امن',loading:'دریافت اطلاعات واقعی…',empty:'هیچ رکوردی وجود ندارد',emptyDetail:'هنوز اطلاعاتی برای این بخش ثبت نشده است.',unavailable:'این قابلیت هنوز در دسترس نیست',unauthorized:'ابتدا وارد حساب شوید',signInDetail:'مینی‌اپ رسمی ربات مشتریان را باز کنید یا با نشست احرازشده وارد شوید.',forbidden:'شما مجوز دسترسی به این بخش را ندارید.',network:'دریافت اطلاعات ناموفق بود',tryAgain:'تلاش مجدد',connected:'نشست تأییدشده',notConnected:'وارد نشده‌اید',light:'تم روشن',dark:'تم تاریک',table:'رکوردها',noMatch:'نتیجه‌ای یافت نشد',status:'وضعیت',unknown:'نامشخص',access:'دسترسی امن',limited:'دسترسی محدود',dataNotice:'فقط داده‌های تأییدشده سرور نمایش داده می‌شوند.',noMetrics:'معیاری دریافت نشد',recordCount:'تعداد رکوردها',sort:'مرتب‌سازی',results:'نتیجه',activeWorkspace:'فضای کاری فعلی'},
 ckb:{tag:'بەڕێوەبردنی زیرەکانەی کەناڵ',subtitle:'یاریدەدەری زیرەکی بەڕێوەبردنی کەناڵەکەت',workspace:'شوێنی کار',content:'ناوەڕۆک',reports:'ڕاپۆرت و دارایی',account:'هەژمار',billing:'دارایی',intelligence:'زیرەکی دەستکرد',system:'سیستەم',refresh:'نوێکردنەوە',search:'لەم پەڕەیەدا بگەڕێ…',menu:'مێنیو',overview:'پوختە',session:'پشکنینی دانیشتنی پارێزراو',loading:'زانیارییەکان دەهێنرێن…',empty:'هیچ تۆمارێک نییە',emptyDetail:'هێشتا زانیاری بۆ ئەم بەشە تۆمار نەکراوە.',unavailable:'ئەم تایبەتمەندییە هێشتا بەردەست نییە',unauthorized:'پێویستە بچیتە ژوورەوە',signInDetail:'مینی ئەپی فەرمی بۆتەکە بکەرەوە یان بە دانیشتنێکی پشتڕاستکراو بچۆ ژوورەوە.',forbidden:'مۆڵەتی دەستگەیشتنت بەو بەشە نییە.',network:'زانیارییەکان نەهێنران',tryAgain:'دووبارە هەوڵ بدە',connected:'دانیشتنی پشتڕاستکراو',notConnected:'نەچوویتەتە ژوورەوە',light:'ڕووخساری ڕووناک',dark:'ڕووخساری تاریک',table:'تۆمارەکان',noMatch:'هیچ ئەنجامێک نەدۆزرایەوە',status:'دۆخ',unknown:'نادیار',access:'دەستگەیشتنی پارێزراو',limited:'دەستگەیشتنی سنووردار',dataNotice:'تەنها زانیارییە پشتڕاستکراوەکانی سێرڤەر پیشان دەدرێن.',noMetrics:'هیچ پێوەرێک نەهێنرا',recordCount:'ژمارەی تۆمارەکان',sort:'ڕیزکردن',results:'ئەنجام',activeWorkspace:'شوێنی کاری ئێستا'}
};
const localeIndex={en:0,fa:1,ckb:2};
let publicMode='checking';
let lang='fa',theme='light',session=null,current=null,loadController=null,rendered=null,requestCounter=0,sortKey=null,sortDirection=1;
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
const M=k=>adminCopy[lang][k]??mutationCopy[lang][k]??authCopy[lang][k]??k;
const publicCopy={
 en:{title:'Sign in to your workspace',intro:'Administrators can use their enrolled credentials and authenticator code.',art:'Your intelligent channel administrator',artSub:'One workspace for channel management.',customer:'Channel owner?',customerDetail:'Open the official customer bot Mini App in Telegram to access your account.',retry:'Check connection again',private:'Private access · two-factor authentication'},
 fa:{title:'ورود به سرویس اشتراکی',intro:'مدیران ثبت‌شده با نام کاربری، رمز عبور و کد احراز هویت وارد شوند.',art:'مدیریت هوشمند کانال',artSub:'فضای کاری اختصاصی برای مدیریت کانال‌های شما',customer:'مالک کانال هستید؟',customerDetail:'برای دسترسی به حساب مشتریان، مینی‌اپ رسمی ربات را در تلگرام باز کنید.',retry:'بررسی دوباره اتصال',private:'دسترسی خصوصی · احراز هویت دومرحله‌ای'},
 ckb:{title:'چوونەژوورەوەی خزمەتگوزاریی بەشداریکردن',intro:'بەڕێوەبەرانی تۆمارکراو بە ناوی بەکارهێنەر، وشەی نهێنی و کۆدی پشتڕاستکردنەوە بچنە ژوورەوە.',art:'بەڕێوەبردنی زیرەکانەی کەناڵ',artSub:'شوێنی کاری تایبەت بۆ بەڕێوەبردنی کەناڵەکانت',customer:'خاوەنی کەناڵیت؟',customerDetail:'بۆ دەستگەیشتن بە هەژمارەکەت، مینی ئەپی فەرمی بۆتەکە لە تێلێگرام بکەرەوە.',retry:'دووبارە پشکنینی پەیوەندی',private:'دەستگەیشتنی تایبەت · پشتڕاستکردنەوەی دوو هەنگاوی'}
};
const P=k=>publicCopy[lang][k];
export function publicStateForStatus(status){return status===undefined?'checking':status===401?'signin':status===403?'forbidden':'unavailable';}
function showPublic(mode){
 publicMode=mode;$('shell').hidden=true;$('public-login').hidden=false;$('skip-link').href='#public-title';
 $('public-form').replaceChildren();$('customer-note').hidden=mode==='checking';$('public-retry').hidden=mode==='checking';$('public-private').textContent=P('private');
 setText('public-art-title',P('art'));setText('public-art-subtitle',P('artSub'));setText('customer-title',P('customer'));setText('customer-detail',P('customerDetail'));setText('public-retry',P('retry'));
 if(mode==='signin'){
  setText('public-title',P('title'));setText('public-intro',P('intro'));renderAdminSignIn();
 }else{
  setText('public-title',mode==='checking'?T('session'):mode==='forbidden'?T('forbidden'):T('network'));setText('public-intro','');
  if(mode==='checking'){$('public-form').append(el('p','public-loading',T('loading')));}
 }
}
function showAuthenticated(){
 $('public-form').replaceChildren();$('public-login').hidden=true;$('shell').hidden=false;$('skip-link').href='#heading';
}

function updateActionButton(){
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
 const form=el('form','drawer-form');form.method='post';form.action=PATH+(section==='admin-plans'?'admin/plans':section==='admin-bot'?'admin/bot':section);const response=el('div','action-response');response.setAttribute('role','status');
 const foot=el('div','drawer-foot'),save=el('button','primary',M('save'));save.type='submit';save.disabled=true;
 const cancel=el('button','secondary',M('cancel'));cancel.type='button';foot.append(cancel,save);form.append(response,foot);dialog.append(header,form);document.body.append(dialog);
 let busy=false;const dismiss=()=>{if(!busy)dialog.close();};close.addEventListener('click',dismiss);cancel.addEventListener('click',dismiss);
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 dialog.showModal();
 return {dialog,form,response,save,close,cancel,foot,addField(name,type,opts,choices){const input=inputField(form,name,type,opts,choices);form.insertBefore(input.parentElement,response);return input;},setBusy(value){busy=value;save.disabled=value;close.disabled=value;cancel.disabled=value;},notify(text,error=false){response.textContent=text;response.classList.toggle('error',error);}};
}
async function openMutation(){
 const section=current?.id,identity=session;
 if(!rendered||!canMutate(section,identity)||document.querySelector('.action-drawer'))return;
 const view=actionDialog(section),values={};let validForm=true;
 const field=(name,type,opts,choices)=>(values[name]=view.addField(name,type,opts,choices));
 const note=txt=>view.form.insertBefore(el('p','form-note',txt),view.response);
 const typeInputs=[];
 if(section==='admin-plans'){
  note(M('planNote'));
  const id=field('planId','text',{required:true,maxLength:64,pattern:'[a-z0-9_\\-]{1,64}',spellcheck:false,autocapitalize:'off',dir:'ltr'});
  const knownIds=[...new Set((rendered.items??[]).map(r=>r.planId??r.plan_id??r.id).filter(v=>typeof v==='string'&&/^[a-z0-9_-]{1,64}$/.test(v)))].slice(0,100);
  if(knownIds.length){const choices=el('datalist');choices.id='available-plan-ids';for(const value of knownIds){const option=el('option');option.value=value;choices.append(option);}view.form.append(choices);id.setAttribute('list',choices.id);}
  note(M('planIdNote'));field('name','text',{required:true,maxLength:128});field('amount','number',{required:true,min:'1',max:'2147483647',step:'1',inputMode:'numeric'});field('durationDays','number',{required:true,min:'1',max:'3660',step:'1',inputMode:'numeric'});
  field('channelsLimit','number',{required:true,min:'1',max:String(Number.MAX_SAFE_INTEGER),step:'1',inputMode:'numeric'});field('postsLimit','number',{required:true,min:'1',max:String(Number.MAX_SAFE_INTEGER),step:'1',inputMode:'numeric'});
  const group=el('fieldset','type-options');group.append(el('legend','',M('postTypes')));
  for(const kind of planPostTypes){const label=el('label','type-option'),box=el('input');box.type='checkbox';box.value=kind;typeInputs.push(box);label.append(box,el('span','',M(kind)));group.append(label);}
  view.form.insertBefore(group,view.response);field('active','checkbox',{checked:false});
 }
 if(section==='admin-bot'){
  note(M('botNote'));field('token','password',{required:true,maxLength:116,autocomplete:'off',spellcheck:false,autocapitalize:'off',dir:'ltr'});note(M('botNotice'));
 }
 if(section==='support')field('subject','text',{required:true,maxLength:500});
 if(section==='settings')field('locale','select',{required:true,value:isValidLanguage(identity.user.locale)?identity.user.locale:lang},[['fa','فارسی'],['ckb','کوردی'],['en','English']]);
 let channel;
 if(['channels','drafts','sources'].includes(section)){
  view.notify(M('request'));
  let rows;
  try{rows=normalizePayload(await api(PATH+'channels')).items.filter(row=>row.verified===true&&validChannelId(row.id));}catch{if(view.dialog.open)view.notify(M('unknownFailure'),true);return;}
  if(!view.dialog.open||session!==identity)return;
  if(!rows.length){view.notify(M('noChannels'));return;}
  channel=field('channelId','select',{required:true},[['',M('select')],...rows.map(row=>[row.id,(row.title??row.id)+' · '+row.id])]);
  view.notify('');
  if(section==='drafts'){note(M('noPublish'));field('body','textarea',{required:true,maxLength:4000,rows:7});}
  if(section==='sources'){note(M('pending'));field('kind','select',{required:true},allowedKinds.map(k=>[k,M(k)]));field('uri','text',{required:true,maxLength:500});}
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
 if(section!=='channels')view.save.disabled=false;
 view.form.addEventListener('submit',async e=>{
  e.preventDefault();if(!validForm||view.save.disabled||session!==identity)return;
  const raw={};for(const [name,input] of Object.entries(values))raw[name]=input.type==='checkbox'?input.checked:input.type==='number'?input.valueAsNumber:input.value;
  if(section==='admin-plans'){raw.limits={channels:raw.channelsLimit,posts:raw.postsLimit,postTypes:typeInputs.filter(box=>box.checked).map(box=>box.value)};delete raw.channelsLimit;delete raw.postsLimit;}
  if(section==='admin-bot')values.token.value='';
  if(section==='sources')raw.permission='pending';
  try{mutationPayload(section,raw);}catch{if(section==='admin-bot')raw.token='';view.notify(M('invalid'),true);return;}
  view.setBusy(true);view.notify(M('saving'));let confirmed=false,allowRetry=false;
  try{await submitMutation(section,raw,identity);confirmed=true;}
  catch(err){
   if(err.status===400||err.status===422){view.notify(M('invalid'),true);allowRetry=true;}
   else if(err.status===401||err.status===403){view.notify(T('forbidden'),true);}
   else if(err.status===501){view.notify(M('unavailable'),true);}
   else if(err.status===409){view.notify(M('conflict'),true);}
   else view.notify(M('unknownFailure'),true);
  }finally{if(section==='admin-bot')raw.token='';view.setBusy(false);view.save.disabled=!allowRetry;}
  if(confirmed){view.dialog.close();$('mutation-result').textContent=M(section==='admin-bot'?'botSaved':section==='admin-plans'?'planSaved':'success');if(section==='settings'){identity.user.locale=raw.locale;lang=raw.locale;storeSetting('lang',lang);applyPreferences();buildNav();setText('heading',label(current));setText('path',T(current.group));}await loadView();}
 });
}

function T(k){return copy[lang][k]??k;}
const label=v=>v.labels[localeIndex[lang]];
const $=id=>document.getElementById(id);
function el(tag,cls,value) {const node=document.createElement(tag);if(cls)node.className=cls;if(value!==undefined)node.textContent=value;return node;}
function setText(id,value){$(id).textContent=value;}
function titleForColumn(v){return v.label??v.key.replace(/_/g,' ');}
export function preferenceKey(key){return key==='theme'?'sendpostTheme':key==='lang'?'sendpost_lang':null;}
function storeSetting(key,value){try{const name=preferenceKey(key);if(name)localStorage.setItem(name,value);}catch{}}
function readSetting(key){try{const name=preferenceKey(key);return name?localStorage.getItem(name):null;}catch{return null;}}
function applyPreferences(){
 document.documentElement.lang=lang;document.documentElement.dir=languageDirection(lang);document.documentElement.dataset.theme=theme;
 $('language').value=lang;$('public-language').value=lang;setText('theme',theme==='dark'?'☀':'☾');setText('public-theme',theme==='dark'?'☀':'☾');$('theme').ariaLabel=T(theme==='dark'?'light':'dark');$('public-theme').ariaLabel=T(theme==='dark'?'light':'dark');
 setText('brand-tag',T('tag'));setText('subtitle',T('subtitle'));setText('refresh',T('refresh'));$('menu').ariaLabel=T('menu');$('search').placeholder=T('search');$('search').ariaLabel=T('search');setText('footer',T('dataNotice'));setText('workspace-label',T('activeWorkspace'));setText('logout',M('logout'));$('main-panel').textContent=lang==='en'?'Main panel ↗':lang==='ckb'?'پانێڵی سەرەکی ↗':'پنل اصلی ↗';
}
function showState(kind,title,detail,action) {
 updateActionButton();$('panel').replaceChildren();const state=el('div','state '+kind);
 state.append(el('div','state-icon',kind==='error'?'!':kind==='loading'?'·':'◇'),el('h2','',title));
 if(detail)state.append(el('p','',detail));
 if(action){const btn=el('button','primary',T('tryAgain'));btn.addEventListener('click',action);state.append(btn);}
 $('panel').append(state);
}
function renderAdminSignIn(){
 const form=el('form','signin-form public-signin');form.method='post';form.action='/subscription/api/auth/admin';
 const username=inputField(form,'username','text',{required:true,maxLength:128,autocomplete:'username'});
 const password=inputField(form,'password','password',{required:true,maxLength:1024,autocomplete:'current-password'});
 const otp=inputField(form,'otp','text',{required:true,maxLength:6,pattern:'[0-9]{6}',inputMode:'numeric',autocomplete:'one-time-code'});
 const signIn=el('button','primary',M('login'));signIn.type='submit';const response=el('div','action-response');response.setAttribute('role','status');form.append(signIn,response);$('public-form').append(form);
 let pending=false;
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(pending)return;pending=true;signIn.disabled=true;$('public-language').disabled=true;response.textContent=M('saving');
  const input={username:username.value,password:password.value,otp:otp.value};password.value='';otp.value='';
  try{await adminLogin(input);username.value='';if(!session)await connect(false);}
  catch(err){response.textContent=err.status===401||err.status===403||!/^\d{6}$/.test(input.otp)?M('invalid'):M('error');response.classList.add('error');}
  finally{input.password='';input.otp='';pending=false;signIn.disabled=false;$('public-language').disabled=false;}
 });
}
function setUnauthorized(status=401){
 requestCounter++;loadController?.abort();$('main-panel').hidden=true;$('logout').hidden=true;$('logout').disabled=true;$('mutation-result').textContent='';session=null;current=null;rendered=null;$('nav').replaceChildren();$('search').disabled=true;$('refresh').disabled=true;setText('status',T('notConnected'));$('status').className='status inactive';setText('person',T('access'));setText('role',T('limited'));setText('tenant',T('unknown'));setText('heading',T('access'));setText('path',T('access'));showPublic(publicStateForStatus(status));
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
function navGraphic(view){
 const id=view.id.replace(/^admin-/,''),key=({dashboard:'grid',channels:'channel',subscription:'card',usage:'chart',schedule:'calendar',drafts:'text',posts:'text',sources:'link',ai:'brain',profiles:'sliders',analytics:'chart',payments:'card',wallet:'card',support:'support',settings:'sliders',users:'users',plans:'card',financial:'card',providers:'brain',prompts:'text',queues:'history',system:'database',bot:'channel',audit:'history'})[id]??'grid';
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','nav-icon');svg.setAttribute('aria-hidden','true');path.setAttribute('d',lineIcons[key]);svg.append(path);return svg;
}
function buildNav(){
 const nav=$('nav');nav.replaceChildren();let g;
 for(const view of viewsForRole(session?.user?.role)){
  if(view.group!==g){g=view.group;nav.append(el('div','nav-label',T(g)));}
  const btn=el('button','nav-item');btn.type='button';btn.dataset.view=view.id;
  btn.append(navGraphic(view),el('span','',label(view)));if(current?.id===view.id){btn.classList.add('selected');btn.setAttribute('aria-current','page');}
  btn.addEventListener('click',()=>select(view.id));nav.append(btn);
 }
}
function select(id){
 const view=getView(session?.user?.role,id);if(!view)return;
 current=view;$('mutation-result').textContent='';sortKey=null;sortDirection=1;$('search').value='';$('shell').classList.remove('drawer');$('menu').setAttribute('aria-expanded','false');
 buildNav();setText('heading',label(view));setText('path',T(view.group));loadView();
}
function renderMetrics(metrics){
 const wrap=el('div','metrics');
 for(const m of metrics){const tile=el('article','metric');const title=el('div','metric-label',titleForColumn(m));const marker=el('span','metric-marker','◌');title.append(marker);tile.append(title,el('div','metric-value',toCell(m.value)));wrap.append(tile);}
 return wrap;
}
function renderTable(data){
 const card=el('section','table-card'),head=el('div','table-title');head.append(el('h2','',T('table')),el('span','pill',data.items.length+' '+T('results')));card.append(head);
 if(!data.columns.length){card.append(el('p','hint',T('emptyDetail')));return card;}
 const query=$('search').value.trim().toLocaleLowerCase();
 let rows=data.items.filter(r=>data.columns.some(c=>toCell(r[c.key]).toLocaleLowerCase().includes(query)));
 if(sortKey)rows=[...rows].sort((a,b)=>{const x=a[sortKey],y=b[sortKey];return sortDirection*(typeof x==='number'&&typeof y==='number'?x-y:toCell(x).localeCompare(toCell(y)));});
 const viewport=el('div','table-scroll');const table=el('table');const thead=el('thead'),tr=el('tr');
 for(const c of data.columns){const th=el('th');th.scope='col';const b=el('button','sort-button',titleForColumn(c)+' '+(sortKey===c.key?(sortDirection===1?'↑':'↓'):'↕'));b.addEventListener('click',()=>{sortDirection=sortKey===c.key?-sortDirection:1;sortKey=c.key;renderData(data);});th.append(b);tr.append(th);}
 thead.append(tr);table.append(thead);const tbody=el('tbody');
 for(const r of rows){const row=el('tr');for(const c of data.columns)row.append(el('td','',toCell(r[c.key])));tbody.append(row);}
 table.append(tbody);viewport.append(table);card.append(viewport);
 if(!rows.length)card.append(el('p','hint',query?T('noMatch'):T('empty')));
 return card;
}
function renderData(data){
 $('panel').replaceChildren();rendered=data;updateActionButton();
 if(!data.metrics.length&&!data.items.length&&!data.columns.length){showState('empty',T('empty'),T('emptyDetail'));return;}
 if(data.metrics.length)$('panel').append(renderMetrics(data.metrics));
 if(data.columns.length||data.items.length)$('panel').append(renderTable(data));
}
async function loadView(){
 if(!current)return;
 const generation=++requestCounter;loadController?.abort();loadController=new AbortController();rendered=null;
 showState('loading',T('loading'));$('refresh').disabled=true;$('search').disabled=true;
 try{
  const payload=await api(current.endpoint,{signal:loadController.signal});
  if(generation!==requestCounter)return;
  renderData(current.id==='admin-bot'?normalizeBotPayload(payload):normalizePayload(payload));$('search').disabled=false;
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
  try {data=await api(PATH+'session');}
  catch(e) {if(e.status!==401||allowTelegram===false||!globalThis.Telegram?.WebApp?.initData)throw e;await telegramLogin(globalThis.Telegram.WebApp.initData);data=await api(PATH+'session');}
  if(!viewsForRole(data?.user?.role).length){setUnauthorized(403);return;}
  session=data;showAuthenticated(); $('main-panel').hidden=!canOpenMainPanel(data.user.role);const canLogout=typeof data.csrfToken==='string'&&!!data.csrfToken;$('logout').hidden=!canLogout;$('logout').disabled=!canLogout;setText('person',data.user.displayName??T('unknown'));setText('role',data.user.role);setText('tenant',data.tenant?.name??'—');setText('status',T('connected'));$('status').className='status';
  $('refresh').disabled=false;globalThis.Telegram?.WebApp?.ready?.();
  select(viewsForRole(data.user.role)[0].id);
 }catch(e){if(e.status===401||e.status===403)setUnauthorized(e.status);else{session=null;showPublic('unavailable');}}
}
function boot(){
 lang=isValidLanguage(readSetting('lang'))?readSetting('lang'):'fa';theme=readSetting('theme')==='dark'?'dark':'light';applyPreferences();
 const changeLanguage=e=>{lang=isValidLanguage(e.target.value)?e.target.value:'fa';storeSetting('lang',lang);applyPreferences();if(session){buildNav();setText('heading',label(current));setText('path',T(current.group));setText('status',T('connected'));if(rendered)renderData(rendered);else loadView();}else showPublic(publicMode);};
 $('language').addEventListener('change',changeLanguage);$('public-language').addEventListener('change',changeLanguage);
 const changeTheme=()=>{theme=theme==='dark'?'light':'dark';storeSetting('theme',theme);applyPreferences();};
 $('theme').addEventListener('click',changeTheme);$('public-theme').addEventListener('click',changeTheme);$('public-retry').addEventListener('click',()=>connect());
 $('menu').addEventListener('click',()=>{$('shell').classList.toggle('drawer');$('menu').setAttribute('aria-expanded',String($('shell').classList.contains('drawer')));});
 $('overlay').addEventListener('click',()=>{$('shell').classList.remove('drawer');$('menu').setAttribute('aria-expanded','false');});
 $('logout').addEventListener('click',async()=>{if(!session||$('logout').disabled)return;$('logout').disabled=true;try{await logout(session);setUnauthorized();}catch(e){if(e.status===401)setUnauthorized();else {$('mutation-result').textContent=M('logoutError');$('logout').disabled=false;}}});
 $('mutation').addEventListener('click',openMutation);$('refresh').addEventListener('click',()=>{$('mutation-result').textContent='';loadView();});$('search').addEventListener('input',()=>{if(rendered)renderData(rendered);});
 connect();
}
if(typeof document!=='undefined') document.addEventListener('DOMContentLoaded',boot);
