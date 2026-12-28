import {reportText,reportPanel,canReports,openReports,handleReportAction} from './report-menu.js';
import {aiDraftText,aiDraftPanel,canAIDrafts,openAIDrafts,handleAIDraftAction} from './ai-draft-menu.js';
import {channelSettingsText,channelSettingsPanel,canChannelSettings,openChannelSettings,handleChannelSettingsAction} from './channel-settings-menu.js';
import {sourceText,sourcePanel,handleSourceAction,canSourceMenu,openSources} from './source-menu.js';
import {manualText,manualDraftPanel,handleManualDraftAction,canManualDrafts,clipUtf16} from './manual-draft-menu.js';
import {supportText,supportReplyText,canThreadSupport,openSupport,supportPanel,handleSupportAction} from './support-menu.js';
import {calendarText,calendarPanel,openCalendar,handleCalendarAction} from './calendar-menu.js';
import {arabic,labelFor} from './arabic.js';
import {draftText,editDraft,showChannels,clearEditor} from './draft-menu.js';
// Independent customer bot. Transport, persistence, billing and AI are adapters.
// No secrets, direct publication, or external network access are owned here.
import {normalizeOnboardingReference} from '../sources/references.js';
import {normalizeContentLanguage,normalizeProfileLabel} from '../profiles/policy.js';
import {profileText,profilePanel,openProfiles,handleProfileAction} from '../profiles/bot.js';
const locales = ['fa','ckb','en','ar'];
const contentLanguages = [['fa','فارسی'],['ckb','کوردیی سۆرانی'],['kmr','Kurmancî'],['en','English'],['ar','العربية'],['tr','Türkçe'],['de','Deutsch']];
const topics = [
 ['news','News','خبر','هەواڵ'],['technology','Technology','فناوری','تەکنەلۆژیا'],['ai','AI','هوش مصنوعی','زیرەکیی دەستکرد'],
 ['sports','Sports','ورزش','وەرزش'],['culture','Culture','فرهنگ','کەلتوور'],['literature','Literature','ادبیات','ئەدەب'],
 ['religion','Religion','مذهبی','ئایینی'],['education','Education','آموزشی','پەروەردە'],['economy','Economy','اقتصاد','ئابووری'],
 ['travel','Travel','گردشگری','گەشتیاری'],['music','Music','موسیقی','مۆسیقا'],['entertainment','Entertainment','سرگرمی','کات بەسەربردن'],
 ['shop','Commerce','فروشگاهی','فرۆشتن'],['business','Business','کسب‌وکار','کاروبار'],['health','Health','سلامت','تەندروستی'],
 ['lifestyle','Lifestyle','سبک زندگی','شێوازی ژیان']
];
const styles=[['formal','Formal','رسمی','فەرمی'],['friendly','Friendly','دوستانه','دۆستانە'],['news','News','خبری','هەواڵی'],['literary','Literary','ادبی','ئەدەبی'],['humor','Humorous','طنز','گاڵتەجاڕی'],['education','Educational','آموزشی','فێرکاری'],['marketing','Marketing','تبلیغاتی','ڕیکلام'],['minimal','Minimal','مینیمال','سادە'],['professional','Professional','حرفه‌ای','پیشەیی']];
const mediaTypes=[['text','Text','متنی','دەقی'],['image','Text + image','متن و تصویر','دەق و وێنە'],['album','Album','آلبوم','ئەلبووم'],['mixed','Mixed','ترکیبی','تێکەڵ'],['video','Video','ویدئو','ڤیدیۆ'],['poll','Poll','نظرسنجی','ڕاپرسی'],['file','File','فایل','فایل']];
const copy={
 ar:arabic,
 en:{locale:'Welcome to SendPost Subscription. Choose your interface language.',register:'Create your customer account. Only your Telegram user ID and settings are used.',registerButton:'Create account',home:'Your Intelligent Channel Administrator\nChoose a section.',add:'➕ Add channel',account:'🏠 Account',channels:'📢 My channels',subscription:'💎 Subscription',content:'📝 Content',analytics:'📊 Analytics',support:'🎫 Support',settings:'⚙️ Settings',back:'‹ Back',topic:'Choose your channel topic (or enter a custom topic).',channel:'Send the channel @username, its Telegram numeric ID, or a forwarded channel post. Add the customer bot as an administrator with permission to post.',verify:'After adding the customer bot as administrator, verify both your own management permission and the bot’s posting permission.',verifyButton:'Check permissions',contentLanguage:'Choose the language of channel posts.',style:'Choose a writing style or type your own.',source:'Send an authorized source URL, @channel, or a short source description. Enter a new source later in the dashboard. Do not send private credentials.',nosources:'Continue without sources',types:'Choose your preferred post format.',plans:'Select a currently available plan. The exact price and entitlements are validated by the payment service.',payment:'One-time fixed-term payment in Telegram Stars, or check your existing subscription. No automatic renewal or channel publishing.',pay:'Pay using Stars',checkpayment:'Check subscription',preview:'Your first private preview is ready. Activation starts in draft-only mode; nothing has been published.',activate:'Activate in draft mode',busy:'A request is already being processed. Try /start shortly.',badInput:'This input is not valid for this step.',permission:'Unable to verify both channel management permission and customer bot posting rights. Check the channel and try again.',expired:'There is no active entitlement for this channel and selected plan yet.',unavailable:'This feature is not available yet. No operation was performed.',error:'The request could not be completed. Resume with /start. No automatic retry is performed.',success:'Channel registered in draft mode.',noPlans:'No plan is available. You can resume later.',wallet:'💳 Wallet',buy:'💎 Buy subscription',renew:'🔄 Renew subscription',referrals:'🎁 Invite friends',ai:'🧠 AI settings',manage:'📝 Manage content',schedule:'📅 Publishing schedule',drafts:'👁 Post previews',reports:'📊 Reports',uiLanguage:'🌐 Interface language',sources:'📚 Content sources',channelSettings:'⚙️ Channel settings',custom:'Custom (type your own)',paid:'Payment recorded. Resume with /start to check your subscription.',paidFail:'Payment requires reconciliation. Do not pay again; use /paysupport.',paymentSupport:'For payment help, open the SendPost dashboard, select Support and create a ticket with your order or Telegram receipt reference. Do not pay again while reconciliation is pending. Never send passwords or verification codes. SendPost handles purchase support; Telegram support cannot resolve these orders.',terms:'Payment information: one-time fixed-term Stars orders; automatic recurring renewal is not supported. Check the dashboard for availability and contact /paysupport for payment questions.',paymentFailed:'Unable to validate this payment.'},
 fa:{locale:'به SendPost Subscription خوش آمدید. زبان رابط کاربری را انتخاب کنید.',register:'برای ساخت حساب کاربری، شناسه تلگرام و تنظیمات شما ثبت می‌شود.',registerButton:'ساخت حساب',home:'دستیار هوشمند مدیریت کانال شما\nیک بخش را انتخاب کنید.',add:'➕ افزودن کانال',account:'🏠 حساب کاربری',channels:'📢 کانال‌های من',subscription:'💎 اشتراک',content:'📝 مدیریت محتوا',analytics:'📊 آمار',support:'🎫 پشتیبانی',settings:'⚙️ تنظیمات',back:'‹ بازگشت',topic:'موضوع کانال را انتخاب کنید یا موضوع سفارشی بنویسید.',channel:'نام کاربری یا شناسه عددی کانال را بفرستید یا یک پست کانال را فوروارد کنید. ربات مشتریان را با اجازه انتشار، مدیر کانال کنید.',verify:'پس از افزودن ربات به عنوان مدیر، مالکیت یا مجوز مدیریت شما و اجازه انتشار ربات بررسی می‌شود.',verifyButton:'بررسی دسترسی‌ها',contentLanguage:'زبان پست‌های کانال را انتخاب کنید.',style:'سبک نگارش را انتخاب کنید یا سبک دلخواه را بنویسید.',source:'یک منبع مجاز شامل آدرس سایت، آیدی کانال یا توضیح کوتاه وارد کنید. منابع بیشتر را بعداً اضافه کنید. اطلاعات محرمانه نفرستید.',nosources:'ادامه بدون منبع',types:'نوع پست دلخواه را انتخاب کنید.',plans:'یک پلن در دسترس انتخاب کنید. قیمت و امکانات توسط سرویس پرداخت اعتبارسنجی می‌شود.',payment:'پرداخت یک‌باره با استارز تلگرام برای مدت مشخص، یا بررسی اشتراک فعال. تمدید خودکار و انتشار پست انجام نمی‌شود.',pay:'پرداخت با استارز',checkpayment:'بررسی اشتراک',preview:'اولین پیش‌نمایش خصوصی آماده است. سرویس در حالت پیش‌نویس فعال می‌شود؛ هیچ پستی منتشر نشده است.',activate:'فعال‌سازی حالت پیش‌نویس',busy:'درخواست دیگری در حال پردازش است. کمی بعد /start را بزنید.',badInput:'ورودی برای این مرحله معتبر نیست.',permission:'مجوز مدیریت کانال شما و اجازه انتشار ربات تأیید نشد. دسترسی‌ها را بررسی کنید.',expired:'اشتراک فعال برای این کانال و پلن یافت نشد.',unavailable:'این قابلیت هنوز در دسترس نیست؛ عملیات انجام نشد.',error:'درخواست تکمیل نشد. با /start ادامه دهید. تلاش خودکار مجدد انجام نمی‌شود.',success:'کانال در حالت پیش‌نویس ثبت شد.',noPlans:'پلنی در دسترس نیست. بعداً ادامه دهید.',wallet:'💳 کیف پول',buy:'💎 خرید اشتراک',renew:'🔄 تمدید اشتراک',referrals:'🎁 دعوت دوستان',ai:'🧠 تنظیمات هوش مصنوعی',manage:'📝 مدیریت محتوا',schedule:'📅 برنامه انتشار',drafts:'👁 پیش‌نمایش پست‌ها',reports:'📊 گزارش‌ها',uiLanguage:'🌐 زبان رابط',sources:'📚 منابع محتوا',channelSettings:'⚙️ تنظیمات کانال',custom:'سفارشی (بنویسید)',paid:'پرداخت ثبت شد. با /start وضعیت اشتراک را بررسی کنید.',paidFail:'پرداخت به بررسی نیاز دارد؛ دوباره پرداخت نکنید و از /paysupport استفاده کنید.',paymentSupport:'برای پشتیبانی پرداخت، در داشبورد SendPost بخش پشتیبانی را باز کنید و با شناسه سفارش یا رسید تلگرام تیکت بسازید. تا پایان بررسی دوباره پرداخت نکنید. رمز عبور یا کد تأیید نفرستید. مسئول رسیدگی به خریدهای این ربات SendPost است، نه پشتیبانی تلگرام.',terms:'اطلاعات پرداخت: سفارش یک‌باره استارز برای مدت مشخص؛ تمدید دوره‌ای خودکار پشتیبانی نمی‌شود. دسترسی سرویس را در داشبورد بررسی کنید؛ پرسش مالی: /paysupport.',paymentFailed:'اعتبارسنجی پرداخت موفق نبود.'},
 ckb:{locale:'بەخێربێیت بۆ SendPost Subscription. زمانی ڕووکارەکە هەڵبژێرە.',register:'بۆ دروستکردنی هەژمار، تەنها ناسنامەی تێلێگرام و ڕێکخستنەکانت تۆمار دەکرێن.',registerButton:'دروستکردنی هەژمار',home:'یاریدەدەری زیرەکی بەڕێوەبردنی کەناڵەکەت\nبەشێک هەڵبژێرە.',add:'➕ زیادکردنی کەناڵ',account:'🏠 هەژمار',channels:'📢 کەناڵەکانم',subscription:'💎 بەشداریکردن',content:'📝 ناوەڕۆک',analytics:'📊 ئامار',support:'🎫 پشتیوانی',settings:'⚙️ ڕێکخستنەکان',back:'‹ گەڕانەوە',topic:'بابەتی کەناڵەکە هەڵبژێرە یان بابەتێکی تایبەت بنووسە.',channel:'ناوی بەکارهێنەر یان ناسنامەی ژمارەیی کەناڵەکە بنێرە، یان پۆستێکی کەناڵەکە ڕەوانە بکە. ڕۆبۆتەکە وەک بەڕێوەبەر بە مافی بڵاوکردنەوە زیاد بکە.',verify:'دوای زیادکردنی ڕۆبۆت، مافی بەڕێوەبردنی تۆ و مافی بڵاوکردنەوەی ڕۆبۆت بپشکنە.',verifyButton:'پشکنینی مافەکان',contentLanguage:'زمانی پۆستەکان هەڵبژێرە.',style:'شێوازی نووسین هەڵبژێرە یان بە دڵی خۆت بینووسە.',source:'بەستەر یان ناونیشانی سەرچاوەیەکی ڕێگەپێدراو بنێرە. زانیاریی نهێنی مەنووسە.',nosources:'بەردەوام بە بێ سەرچاوە',types:'جۆری پۆستەکە هەڵبژێرە.',plans:'پلانێکی بەردەست هەڵبژێرە. نرخ و تایبەتمەندییەکان لەلایەن سیستەمی پارەدان دەپشکنرێن.',payment:'پارەدانی یەکجارەکی بە ئەستێرەکانی تێلێگرام بۆ ماوەی دیاریکراو، یان پشکنینی بەشداریکردنەکەت. نوێکردنەوە و بڵاوکردنەوەی خۆکار ناکرێت.',pay:'پارەدان بە ئەستێرە',checkpayment:'پشکنینی بەشداریکردن',preview:'یەکەم پێشبینینی تایبەت ئامادەیە. خزمەتگوزارییەکە بە شێوازی ڕەشنووس چالاک دەبێت؛ هیچ پۆستێک بڵاو نەکراوەتەوە.',activate:'چالاککردن لە دۆخی ڕەشنووس',busy:'داواکارییەک لە پرۆسەدایە. دوای کەمێک /start بنێرە.',badInput:'زانیارییەکە بۆ ئەم هەنگاوە دروست نییە.',permission:'مافی بەڕێوەبردنی تۆ یان مافی بڵاوکردنەوەی ڕۆبۆت پشتڕاست نەکرایەوە. مافەکان بپشکنە.',expired:'بەشداریکردنێکی چالاک بۆ ئەم کەناڵ و پلانە نەدۆزرایەوە.',unavailable:'ئەم تایبەتمەندییە هێشتا بەردەست نییە؛ هیچ کارێک نەکرا.',error:'داواکارییەکە جێبەجێ نەبوو. بە /start بەردەوام بە. دووبارەکردنەوەی خۆکار ناکرێت.',success:'کەناڵەکە بە شێوازی ڕەشنووس تۆمار کرا.',noPlans:'هیچ پلانێک بەردەست نییە. دواتر بەردەوام بە.',wallet:'💳 جزدان',buy:'💎 کڕینی بەشداریکردن',renew:'🔄 نوێکردنەوەی بەشداریکردن',referrals:'🎁 بانگهێشتی هاوڕێیان',ai:'🧠 ڕێکخستنی زیرەکیی دەستکرد',manage:'📝 بەڕێوەبردنی ناوەڕۆک',schedule:'📅 کات‌بەندیی بڵاوکردنەوە',drafts:'👁 پێشبینینی پۆستەکان',reports:'📊 ڕاپۆرتەکان',uiLanguage:'🌐 زمانی ڕووکار',sources:'📚 سەرچاوەکان',channelSettings:'⚙️ ڕێکخستنی کەناڵ',custom:'تایبەت (بینووسە)',paid:'پارەدان تۆمار کرا. بە /start دۆخی بەشداریکردن بپشکنە.',paidFail:'پارەدان پێویستی بە پشکنین هەیە؛ دووبارە پارە مەدە و /paysupport بنێرە.',paymentSupport:'بۆ یارمەتی پارەدان، لە داشبۆردی SendPost بەشی پشتیوانی بکەرەوە و تیکەتێک بە ناسنامەی داواکاری یان پسووڵەی تێلێگرام دروست بکە. تا پشکنین تەواو دەبێت دووبارە پارە مەدە. تێپەڕەوشە و کۆدی پشتڕاستکردنەوە مەبنێرە. پشتیوانی کڕینەکانی ئەم ڕۆبۆتە لە SendPost ـە، نەک پشتیوانی تێلێگرام.',terms:'زانیاریی پارەدان: داواکاریی یەکجارەکیی ئەستێرە بۆ ماوەی دیاریکراو؛ نوێکردنەوەی خۆکار پشتگیری ناکرێت. بۆ پرسیاری پارەدان /paysupport بنێرە.',paymentFailed:'پارەدان پشتڕاست نەکرایەوە.'}
};
const extraCopy={
 fa:{dashboard:'باز کردن پنل من',catalog:'پلن‌ها',contact:'ارسال تیکت',write:'پیام پشتیبانی را در یک پیام بنویسید. رمز یا اطلاعات کارت نفرستید.',saved:'پیام شما ثبت شد. پاسخ را در پنل، بخش پشتیبانی ببینید.',pending:'درخواست کانال ثبت شد. انتشار تا فعال‌شدن اشتراک و بررسی دوبارهٔ مجوزها متوقف است.',empty:'هنوز کانالی ثبت نشده است.',noSales:'خرید و تمدید با استارز هنوز فعال نیست. هزینه‌ای دریافت نمی‌شود.',startOver:'منوی اصلی',noPlans:'هنوز پلن قابل خریدی وجود ندارد.'},
 ckb:{dashboard:'پانێڵەکەم بکەرەوە',catalog:'پلانەکان',contact:'ناردنی تیکەت',write:'پەیامەکەت بنووسە. وشەی نهێنی و زانیاریی کارتی بانکی مەنووسە.',saved:'پەیامەکەت تۆمار کرا. وەڵام لە بەشی پشتگیریی پانێڵەکەت ببینە.',pending:'داواکاریی کەناڵەکەت تۆمار کرا. تا بەشداریکردن و پشکنینەوەی مۆڵەتەکان هیچ بڵاو ناکرێتەوە.',empty:'هێشتا هیچ کەناڵێک تۆمار نەکراوە.',noSales:'هێشتا کڕین و نوێکردنەوە بە ئەستێرە چالاک نییە. هیچ پارەیەک وەرناگیرێت.',startOver:'سەرەکی',noPlans:'هێشتا هیچ پلانێک بۆ کڕین بەردەست نییە.'},
 en:{dashboard:'Open my dashboard',catalog:'Plans',contact:'New ticket',write:'Write your support request in one message. Leave out passwords and card details.',saved:'Ticket saved. See Support in your dashboard for replies.',pending:'Channel request saved. Publishing requires an active subscription and a fresh permission check.',empty:'No channels yet.',noSales:'Stars purchases and renewals are currently unavailable. No charge will be made.',startOver:'Main menu',noPlans:'No plan is available for purchase yet.'}
};
const textOf = (s,k)=>reportText(s,k)??aiDraftText(s,k)??channelSettingsText(s,k)??(k.startsWith('src')?sourceText(s,k):undefined)??manualText(s,k)??supportText(s,k)??calendarText(s,k)??draftText(s,k)??extraCopy[s.locale]?.[k]??copy[s.locale]?.[k]??profileText(s.locale,k)??copy.en[k]??k;
const localized = (s,item)=>labelFor(s.locale,item);
const bounded = (value,max=120)=>typeof value==='string'?clipUtf16(value.trim().replace(/[\u0000-\u001f\u007f]/g,' '),max):'';
const rows = (items,width=2)=>{const a=[];for(let i=0;i<items.length;i+=width)a.push(items.slice(i,i+width));return a};
const sectionGroups = {subscription:['catalog','buy','renew','wallet','referrals'],content:['manage','profiles','ai','schedule','drafts','sources'],analytics:['reports'],settings:['channelSettings','uiLanguage']};
const backStages={reportList:'analytics',reportDetail:'reportList',reportDaily:'reportList',reportDailyReview:'reportDaily',aiHome:'content',aiChannels:'aiHome',aiConfirm:'aiChannels',aiHistory:'aiHome',aiResult:'aiHome',chList:'settings',chDetail:'chList',chInput:'chDetail',chReview:'chInput',chPauseReview:'chDetail',srcList:'content',srcChannel:'srcList',srcKind:'srcChannel',srcInput:'srcKind',srcPreview:'srcInput',srcDetail:'srcList',srcRevokeReview:'srcDetail',srcRights:'srcDetail',srcEvidence:'srcRights',srcDays:'srcEvidence',srcAge:'srcDays',srcConsentReview:'srcAge',srcSampleText:'srcDetail',srcSampleDate:'srcSampleText',srcSampleCredit:'srcSampleDate',srcSampleReview:'srcSampleCredit',manualList:'section',manualReview:'manualList',manualInput:'manualReview',manualEditReview:'manualInput',manualDiscardReview:'manualReview',supportThread:'support',supportReplyInput:'supportThread',supportReplyReview:'supportReplyInput',calendar:'content',calendarReview:'calendar',reviewChannel:'channels',draftInput:'section',draftReview:'draftInput',write:'support',requested:'home',existingChannels:'subscription',register:'locale',topic:'home',channel:'topic',verify:'channel',contentLanguage:'verify',style:'contentLanguage',source:'style',types:'source',plans:'types',payment:'plans',preview:'payment',section:'home',subscription:'home',content:'home',analytics:'home',settings:'home',support:'home',account:'home',channels:'home',changeLocale:'settings',customLanguage:'contentLanguage',profileChannels:'content',profileEdit:'profileChannels',profileField:'profileEdit'};
function screen(s,notice=''){
 let title=s.stage, a=[], extra='';
 const b=(action,label=textOf(s,action))=>({text:bounded(label,80),callback_data:'sp:'+s.revision+':'+action});
 switch(s.stage){
  case 'locale':case 'changeLocale': title='locale';extra='فارسی · کوردیی سۆرانی · English · العربية'; a=[[b('locale:fa','فارسی'),b('locale:ckb','کوردیی سۆرانی')],[b('locale:en','English'),b('locale:ar','العربية')]];break;
  case 'register':a=[[b('register',textOf(s,'registerButton'))]];break;
  case 'home':a=rows(['account','channels','add','subscription','content','analytics','support','settings'].map(x=>b(x)));break;
  case 'topic':a=rows(topics.map(x=>b('topic:'+x[0],localized(s,x))));break;
  case 'channel':break;
  case 'verify':a=[[b('verify',textOf(s,'verifyButton'))]];extra=s.draft?.channelRef??'';break;
  case 'contentLanguage':a=rows(contentLanguages.map(x=>b('lang:'+x[0],x[1])));a.push([b('lang:custom',textOf(s,'custom'))]);break;
  case 'customLanguage':title='profileLanguage';break;
  case 'style':a=rows(styles.map(x=>b('style:'+x[0],localized(s,x))));break;
  case 'source':a=[[b('nosources')]];break;
  case 'types':a=rows(mediaTypes.map(x=>b('types:'+x[0],localized(s,x))));break;
  case 'existingChannels':title='channels';a=(s.existingChannels??[]).slice(0,30).map((p,i)=>[b('existing:'+i,p.title)]);a.push([b('add')]);break;
  case 'plans':{
   const all=s.plans??[],page=s.planPage??0,offset=page*6;
   a=all.slice(offset,offset+6).map((p,i)=>[b('plan:'+(offset+i),p.name+' · '+p.priceStars+' ⭐ · '+p.durationDays+'d')]);
   if(page>0)a.push([b('prevpage','‹')]);
   if(offset+6<all.length)a.push([b('nextpage','›')]);
   if(!all.length)extra=textOf(s,'noPlans');break;
  }
  case 'payment':a=[[b('pay')],[b('checkpayment')]];extra=s.draft?.planName??'';break;
  case 'preview':a=[[b('activate')]];extra=s.preview??'';break;
  case 'profileChannels':case 'profileEdit':case 'profileField':({title,extra,a}=profilePanel(s,b,rows,{contentLanguages,topics,styles,mediaTypes}));break;
  case 'subscription':case 'content':case 'analytics':case 'settings':a=rows(sectionGroups[s.stage].map(k=>b('section:'+k,textOf(s,k))));break;
  case 'write':break;
  case 'requested':title='pending';extra=s.draft?.channelTitle??'';break;
  case 'reviewChannel':extra=[s.reviewing.title,s.reviewing.id,s.reviewing.summary].join('\n');a=[[b('connect')]];break;
  case 'draftInput':extra=s.composition.title;break;
  case 'reportList':case 'reportDetail':case 'reportDaily':case 'reportDailyReview':({title,extra,a}=reportPanel(s,b));break;
  case 'aiHome':case 'aiChannels':case 'aiConfirm':case 'aiHistory':case 'aiResult':({title,extra,a}=aiDraftPanel(s,b));break;
  case 'chList':case 'chDetail':case 'chInput':case 'chReview':case 'chPauseReview':({title,extra,a}=channelSettingsPanel(s,b));break;
  case 'srcList':case 'srcChannel':case 'srcKind':case 'srcInput':case 'srcPreview':case 'srcDetail':case 'srcRevokeReview':case 'srcRights':case 'srcEvidence':case 'srcDays':case 'srcAge':case 'srcConsentReview':case 'srcSampleText':case 'srcSampleDate':case 'srcSampleCredit':case 'srcSampleReview':({title,extra,a}=sourcePanel(s,b));break;
  case 'manualList':case 'manualReview':case 'manualInput':case 'manualEditReview':case 'manualDiscardReview':({title,extra,a}=manualDraftPanel(s,b));break;
  case 'calendar':case 'calendarReview':({title,extra,a}=calendarPanel(s,b));break;
  case 'draftReview':extra=s.composition.title+'\n\n'+s.composition.text;a=[[b('keep')]];break;
  case 'section':title=s.section??'unavailable';extra=s.sectionText??'';
   if(s.section==='manage'&&Array.isArray(s.composeOptions)){
    a=s.composeOptions.map((x,i)=>[b('compose:'+i,'✎ '+textOf(s,'compose')+' · '+x.title)]);
    if(!a.length)extra+='\n'+textOf(s,'noWrite');
   }if(s.section==='drafts'&&s.manualAvailable)a.push([b('manual-open',textOf(s,'manualOpen'))]);break;
  case 'supportThread':case 'supportReplyInput':case 'supportReplyReview':({title,extra,a}=supportPanel(s,b,textOf(s,'contact')));break;
  case 'support':if(Array.isArray(s.supportOptions)){({title,extra,a}=supportPanel(s,b,textOf(s,'contact')));break;}
  case 'account':case 'channels':extra=s.sectionText??'';if(s.stage==='channels'){a=[...(s.requests??[]).map((x,i)=>[b('review:'+i,textOf(s,'review')+' · '+x.title)]),[b('add')]];extra||=textOf(s,'empty')}if(s.stage==='support'&&s.contactAvailable)a=[[b('contact')]];break;
  default:title='unavailable';
 }
 if(s.stage==='plans'&&!a.length&&s.draft?.channelId)a.push([b('startOver')]);
 if(backStages[s.stage])a.push([b('back')]);
 return {text:clipUtf16([textOf(s,title),extra,notice].filter(Boolean).join('\n\n'),3900),reply_markup:{inline_keyboard:a}};
}
function validUser(from){return from?.is_bot===false&&Number.isSafeInteger(from.id)&&from.id>0&&from.id<=4503599627370495}
function privateMessage(message,from){return validUser(from)&&message?.chat?.type==='private'&&message.chat.id===from.id}
function channelReference(message){
 const forwarded=message?.forward_origin;
 if(forwarded?.type==='channel'&&forwarded.chat?.type==='channel'&&Number.isSafeInteger(forwarded.chat.id)&&forwarded.chat.id<0)return String(forwarded.chat.id);
 const value=typeof message?.text==='string'?message.text.trim():'';
 if(/^@[A-Za-z0-9_]{5,32}$/.test(value))return value;
 if(/^-100\d{1,13}$/.test(value)&&Number.isSafeInteger(Number(value)))return value;
 const match=/^https:\/\/t\.me\/([A-Za-z0-9_]{5,32})\/?$/.exec(value);
 return match?'@'+match[1]:null;
}
const isStarsPayment=p=>p?.currency==='XTR'&&Number.isSafeInteger(p.total_amount)&&p.total_amount>0&&typeof p.invoice_payload==='string'&&Buffer.byteLength(p.invoice_payload)>0&&Buffer.byteLength(p.invoice_payload)<=128;
function invoicePayload(invoice,userId){
 if(!invoice||invoice.subscription_period!==undefined||invoice.currency!=='XTR'||(invoice.provider_token!==undefined&&invoice.provider_token!=='')||!Array.isArray(invoice.prices)||invoice.prices.length!==1)return null;
 const x=invoice.prices[0];
 if(!Number.isSafeInteger(x?.amount)||x.amount<=0||typeof invoice.payload!=='string'||!invoice.payload||Buffer.byteLength(invoice.payload)>128||typeof invoice.title!=='string'||!invoice.title||invoice.title.length>32||typeof invoice.description!=='string'||!invoice.description||invoice.description.length>255)return null;
 const p={chat_id:Number(userId),title:invoice.title,description:invoice.description,payload:invoice.payload,currency:'XTR',provider_token:'',prices:[{label:bounded(x.label,32)||invoice.title,amount:x.amount}]};
 if(invoice.start_parameter!==undefined){if(typeof invoice.start_parameter!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(invoice.start_parameter))return null;p.start_parameter=invoice.start_parameter;}
 return p;
}
function isPlan(p){
 return (typeof p?.id==='string'||Number.isSafeInteger(p?.id))&&String(p.id).length>0&&String(p.id).length<=128&&typeof p.name==='string'&&p.name.trim()&&Number.isSafeInteger(p.priceStars)&&p.priceStars>=0&&Number.isSafeInteger(p.durationDays)&&p.durationDays>0;
}
async function verifiedChannel(telegram,reference,userId){
 try{
   const chat=await telegram.call('getChat',{chat_id:/^-100/.test(reference)?Number(reference):reference});
   if(chat?.type!=='channel'||!Number.isSafeInteger(chat.id)||chat.id>=0)return null;
   const bot=await telegram.call('getMe',{});
   if(!Number.isSafeInteger(bot?.id)||bot.id<=0||bot.id===Number(userId))return null;
   const botMembership=await telegram.call('getChatMember',{chat_id:chat.id,user_id:bot.id});
   if(!((botMembership?.status==='administrator'&&botMembership.can_post_messages===true)||botMembership?.status==='creator'))return null;
   const ownerMembership=await telegram.call('getChatMember',{chat_id:chat.id,user_id:Number(userId)});
   if(!['creator','administrator'].includes(ownerMembership?.status)||ownerMembership?.user&&String(ownerMembership.user.id)!==String(userId)||botMembership?.user&&botMembership.user.id!==bot.id)return null;
   return {id:String(chat.id),title:bounded(chat.title,120),botId:bot.id};
 }catch{return null}
}
function accountText(a){if(typeof a==='string')return bounded(a,1500);return bounded(a?.displayName??a?.name??'',120)}
function channelsText(a){return Array.isArray(a)?a.slice(0,30).map(c=>bounded(c?.title??c?.name??'',120)).filter(Boolean).join('\n'):''}
function assertAdapter(adapter,keys){if(!adapter||keys.some(k=>typeof adapter[k]!=='function'))throw new TypeError('Customer bot adapter missing required method')}
export function createCustomerBot({store,telegram,billing,content,miniApp}){
 assertAdapter(store,['claimUpdate','getSession','saveSession','upsertCustomer','listChannels','listPlans','activateChannel','getAccount']);
 assertAdapter(telegram,['call']);assertAdapter(billing,['startCheckout','isEntitled','preCheckout','successfulPayment']);assertAdapter(content,['preview']);
 async function show(s,userId,notice='',newMessage=false){
   const data={chat_id:Number(userId),...screen(s,notice)};
   if(miniApp&&['home','account','channels','content','support','section','analytics','settings','requested','calendar','supportThread','srcList','srcDetail','chList','chDetail','aiHome','aiHistory','aiResult','reportList','reportDetail'].includes(s.stage))
     data.reply_markup.inline_keyboard.push([{text:textOf(s,'dashboard'),web_app:{url:miniApp}}]);
   if(!newMessage&&Number.isSafeInteger(s.messageId)){
     await telegram.call('editMessageText',{...data,message_id:s.messageId});
   }else await telegram.call('sendMessage',data);
 }
 async function plans(userId,s){
   const available=await store.listPlans(userId);
   s.plans=(Array.isArray(available)?available:[]).filter(isPlan).map(p=>({id:String(p.id),name:bounded(p.name,50),priceStars:p.priceStars,durationDays:p.durationDays}));
   s.planPage=0;s.stage='plans';
 }
 async function section(userId,section,s){
   clearEditor(s);if(section==='reports'&&canReports(store))return openReports(s,store,userId);if(section==='ai'&&canAIDrafts(store))return openAIDrafts(s,store,userId);if(section==='channelSettings'&&canChannelSettings(store))return openChannelSettings(s,store,userId);if(section==='sources'&&canSourceMenu(store))return openSources(s,store,userId);if(section==='schedule'&&store.schedulePage&&store.scheduleReview&&store.cancelSchedule)return openCalendar(s,store,userId);s.stage='section';s.section=section;
   if(section==='manage'&&store.composeOptions)s.composeOptions=await store.composeOptions(userId);
   if(section==='drafts')s.manualAvailable=canManualDrafts(store);
   s.sectionText=typeof store.getSection==='function'?clipUtf16(String(await store.getSection({userId,section})||''),3000)||textOf(s,'unavailable'):textOf(s,'unavailable');
 }
 function assertStage(s,step){return s.stage===step}
 async function handleAction(s,action,message,userId,updateId){
   const reportAction=await handleReportAction({s,store,id:userId,action,check:id=>verifiedChannel(telegram,id,userId)});if(reportAction!==null)return reportAction;
   const aiAction=await handleAIDraftAction({s,store,id:userId,action,check:id=>verifiedChannel(telegram,id,userId)});if(aiAction!==null)return aiAction;
   const settingsAction=await handleChannelSettingsAction({s,store,id:userId,action,message,check:id=>verifiedChannel(telegram,id,userId)});if(settingsAction!==null)return settingsAction;
   const sourceAction=await handleSourceAction({s,store,id:userId,action,message,check:id=>verifiedChannel(telegram,id,userId)});if(sourceAction!==null)return sourceAction;
   const supportAction=await handleSupportAction({s,store,userId,action,message});if(supportAction!==null)return supportAction;
   const calendarAction=await handleCalendarAction({s,store,userId,action});if(calendarAction!==null)return calendarAction;
   const manualAction=await handleManualDraftAction({s,store,id:userId,action,message,section:()=>section(userId,'drafts',s),check:id=>verifiedChannel(telegram,id,userId)});if(manualAction!==null)return manualAction;
   const channels=()=>showChannels(store,s,userId,channelsText);
   const result=await editDraft({s,store,userId,action,message,channels,manage:()=>section(userId,'manage',s),check:id=>verifiedChannel(telegram,id,userId)});
   if(result!==null)return result;
   const profileAction=await handleProfileAction({s,action,message,userId,store,verify:(channelId,id)=>verifiedChannel(telegram,channelId,id)});
   if(profileAction!==null)return profileAction;
   const d=s.draft;
   if(action==='back'){
     const prev=s.stage==='section'?Object.keys(sectionGroups).find(x=>sectionGroups[x].includes(s.section))??'home':backStages[s.stage];if(!prev)return 'badInput';
     // Going back always requires repeating the corresponding checks.
     if(prev==='channel')delete d.channelId;
     if(s.stage==='plans'&&d.checkoutOnly){s.stage='existingChannels';return ''}
     if(prev==='payment')delete s.preview;
     if(prev==='home'||prev==='content')clearEditor(s);
     s.stage=prev;return '';
   }
   if((s.stage==='locale'||s.stage==='changeLocale')&&action?.startsWith('locale:')){
     const l=action.slice(7);if(!locales.includes(l))return 'badInput';
     const change=s.stage==='changeLocale';s.locale=l;
     if(change)await store.upsertCustomer({userId,locale:l});
     s.stage=change?'settings':'register';return '';
   }
   if(assertStage(s,'register')&&action==='register'){
     await store.upsertCustomer({userId,locale:s.locale,referral:s.referral});delete s.referral;s.stage='home';return '';
   }
   if(['home','channels','existingChannels'].includes(s.stage)&&action==='add'){
     s.draft={mode:'draft'};s.stage='topic';return '';
   }
   if(s.stage==='support'&&action==='contact'&&store.contact){s.stage='write';return ''}
   if(s.stage==='write'){
     const body=supportReplyText(message?.text);if(!body)return 'badInput';
     if(!await store.contact(userId,body))return 'error';if(canThreadSupport(store)){await openSupport(s,store,userId);return 'saved';}s.stage='support';s.sectionText=await store.getSection({userId,section:'support'});return 'saved';
   }
   if(s.stage==='plans'&&action==='startOver'){s.stage='home';return ''}
   if(s.stage==='home'){
     if(['subscription','content','analytics','settings'].includes(action)){s.stage=action;return ''}
     if(action==='account'){s.stage='account';s.sectionText=accountText(await store.getAccount(userId))||textOf(s,'unavailable');return ''}
     if(action==='channels'){await channels();return ''}
     if(action==='support'){if(canThreadSupport(store)){clearEditor(s);return openSupport(s,store,userId);}s.stage='support';s.contactAvailable=!!store.contact;s.sectionText=typeof store.getSection==='function'?String(await store.getSection({userId,section:'support'})).slice(0,3000):textOf(s,'unavailable');return ''}
   }
   if(sectionGroups[s.stage]&&action?.startsWith('section:')){
     const k=action.slice(8);if(!sectionGroups[s.stage].includes(k))return 'badInput';
     if(k==='uiLanguage'){s.stage='changeLocale';return ''}
     if(k==='profiles')return openProfiles(s,store,userId);
     if(k==='buy'||k==='renew'){
       if(store.checkoutEnabled===false){await section(userId,k,s);return ''}
       const channels=await store.listChannels(userId);
       s.existingChannels=(Array.isArray(channels)?channels:[]).filter(c=>/^-100\d{1,13}$/.test(String(c?.telegramChatId))&&Number.isSafeInteger(Number(c.telegramChatId))).slice(0,30).map(c=>({id:String(c.telegramChatId),title:bounded(c.title??c.name,60)||String(c.telegramChatId)}));
       s.stage='existingChannels';return '';
     }
     await section(userId,k,s);return '';
   }
   if(s.stage==='existingChannels'&&action?.startsWith('existing:')){
     const selected=s.existingChannels?.[Number(action.slice(9))];
     if(!selected)return 'badInput';
     const verified=await verifiedChannel(telegram,selected.id,userId);
     if(!verified||verified.id!==selected.id)return 'permission';
     s.draft={mode:'draft',channelId:verified.id,channelTitle:verified.title,checkoutOnly:true};
     await plans(userId,s);return '';
   }
   if(s.stage==='topic'){
     let topic=action?.startsWith('topic:')?action.slice(6):null;
     if(topic&&!topics.some(t=>t[0]===topic))return 'badInput';
     if(!topic){try{topic=normalizeProfileLabel(message?.text)}catch{return 'badInput'}}
     s.draft={mode:'draft',topic};s.stage='channel';return '';
   }
   if(s.stage==='channel'){
     const channelRef=channelReference(message);if(!channelRef)return 'badInput';
     s.draft={mode:'draft',topic:d.topic,channelRef};s.stage='verify';return '';
   }
   if(s.stage==='verify'&&action==='verify'){
     const verified=await verifiedChannel(telegram,d.channelRef,userId);
     if(!verified){delete d.channelId;return 'permission'}
     d.channelId=verified.id;d.channelTitle=verified.title;s.stage='contentLanguage';return '';
   }
   if(s.stage==='contentLanguage'&&action?.startsWith('lang:')){
     const lang=action.slice(5);
     if(lang==='custom'){s.stage='customLanguage';return ''}
     if(!contentLanguages.some(l=>l[0]===lang))return 'badInput';
     d.language=lang;s.stage='style';return '';
   }
   if(s.stage==='customLanguage'){
     try{d.language=normalizeContentLanguage(message?.text)}catch{return 'badInput'}s.stage='style';return '';
   }
   if(s.stage==='style'){
     let style=action?.startsWith('style:')?action.slice(6):null;
     if(style&&!styles.some(x=>x[0]===style))return 'badInput';
     if(!style){try{style=normalizeProfileLabel(message?.text)}catch{return 'badInput'}}d.style=style;d.tone=style;s.stage='source';return '';
   }
   if(s.stage==='source'){
     if(action==='nosources')d.sources=[];
     else{const source=bounded(message?.text,500);if(!source)return 'badInput';try{d.sources=[normalizeOnboardingReference(source)]}catch{return 'badInput'}}
     s.stage='types';return '';
   }
   if(s.stage==='types'&&action?.startsWith('types:')){
     const type=action.slice(6);if(!mediaTypes.some(x=>x[0]===type))return 'badInput';
     Object.assign(d,{types:[type],minChars:30,maxChars:400,emojiPolicy:'minimal',emojis:[],hashtags:[],signature:'',restrictions:[]});
     if(store.saveRequest){
       const checked=await verifiedChannel(telegram,d.channelId,userId);
       if(checked?.id!==d.channelId)return 'permission';
       if(!await store.saveRequest(userId,d))return 'error';
       if(store.checkoutEnabled===false){s.stage='requested';return ''}
     }
     await plans(userId,s);return '';
   }
   if(s.stage==='plans'){
     if(action==='prevpage'){s.planPage=Math.max(0,s.planPage-1);return ''}
     if(action==='nextpage'){s.planPage=Math.min(Math.ceil(s.plans.length/6)-1,s.planPage+1);return ''}
     const p=action?.startsWith('plan:')?s.plans?.[Number(action.slice(5))]:null;
     if(!p)return 'badInput';d.planId=p.id;d.planName=p.name;s.stage='payment';return '';
   }
   if(s.stage==='payment'&&['pay','checkpayment'].includes(action)){
     const verified=d.channelId&&await verifiedChannel(telegram,d.channelId,userId);
     if(!verified||verified.id!==d.channelId)return 'permission';
     const request={userId,planId:d.planId,channelId:d.channelId,requestId:String(updateId)};
     if(action==='pay'){
       const invoice=invoicePayload(await billing.startCheckout(request),userId);
       if(!invoice)return 'unavailable';
       await telegram.call('sendInvoice',invoice);return '';
     }
     if(await billing.isEntitled(request)!==true)return 'expired';
     if(d.checkoutOnly||store.saveRequest){s.stage='home';s.draft={mode:'draft'};delete s.plans;delete s.existingChannels;return 'paid'}
     const result=await content.preview({...request,profile:{...d,mode:'draft'}});
     const preview=typeof result==='string'?result:result?.text;
     if(typeof preview!=='string'||!preview.trim())return 'unavailable';
     s.preview=preview.trim().slice(0,2900);s.stage='preview';return '';
   }
   if(s.stage==='preview'&&action==='activate'){
     const verified=d.channelId&&await verifiedChannel(telegram,d.channelId,userId);
     if(!verified||verified.id!==d.channelId)return 'permission';
     if(await billing.isEntitled({userId,planId:d.planId,channelId:d.channelId})!==true)return 'expired';
     // The persistence adapter MUST recheck active entitlement and channel cap
     // in one transaction. No auto-publication permission is granted here.
     const result=await store.activateChannel({userId,channelId:d.channelId,profile:{...d,mode:'draft'},planId:d.planId});
     if(result!==true)return 'unavailable';
     s.stage='home';s.draft={mode:'draft'};delete s.preview;delete s.plans;return 'success';
   }
   return 'badInput';
 }
 async function handleUpdate(update,context={}){
   if(!Number.isSafeInteger(update?.update_id)||update.update_id<0)return {status:'ignored'};
   const q=update.pre_checkout_query;
   if(q){
     if(!validUser(q.from)||typeof q.id!=='string')return {status:'ignored'};
     // Financial checkout queries are answered from the durable order state, not the generic update claim.
     let ok=false;
     try{if(isStarsPayment(q))ok=await billing.preCheckout(q)===true}catch{}
     await telegram.call('answerPreCheckoutQuery',{pre_checkout_query_id:q.id,ok,...(!ok?{error_message:copy.en.paymentFailed}:{})});
     return {status:ok?'approved':'rejected'};
   }
   const cb=update.callback_query;
   const m=update.message;
   const from=cb?.from??m?.from;
   if(!privateMessage(cb?.message??m,from))return {status:'ignored'};
   if(cb&&(!cb.message.from?.is_bot||typeof cb.id!=='string'||typeof cb.data!=='string'))return {status:'ignored'};
   const userId=String(from.id);
   // Verified financial receipts must be journaled before processing. A generic claimed update
   // cannot suppress replay after a failed payment transaction. The billing adapter owns durable recovery.
   if(m?.successful_payment){
     const result=await billing.successfulPayment({userId,payment:m.successful_payment,updateId:update.update_id,secret:context.webhookSecret});
     if(!result||!['applied','duplicate','review','retry'].includes(result.status)||result.status==='retry')throw Error('payment_reconciliation_pending');
     if(result.notify===true&&['applied','review'].includes(result.status)){
       const session=await store.getSession(userId)??{locale:'en'};
       await telegram.call('sendMessage',{chat_id:Number(userId),text:textOf(session,result.status==='applied'?'paid':'paidFail')});
     }
     return {status:result.status==='applied'?'payment_recorded':result.status==='review'?'payment_review':'duplicate'};
   }
   if(await store.claimUpdate(String(update.update_id))!==true)return {status:'duplicate'};
   let s=await store.getSession(userId)??{stage:'locale',locale:'en',revision:0,draft:{mode:'draft'}};
   s=structuredClone(s);
   const supportCommand=/^\/(paysupport|terms)(?:@[A-Za-z0-9_]+)?\s*$/.exec(m?.text??'');
   if(supportCommand){
     const key=supportCommand[1]==='terms'?'terms':'paymentSupport';
     let output=textOf(s,key);
     try{if(typeof store.getSection==='function')output=bounded(await store.getSection({userId,section:key}),3000)||output}catch{}
     await telegram.call('sendMessage',{chat_id:Number(userId),text:output});
     return {status:'handled'};
   }
   const start=/^\/start(?:@[A-Za-z0-9_]+)?(?:\s.*)?$/.test(m?.text??'');
   let action=null;
   if(cb){
     await telegram.call('answerCallbackQuery',{callback_query_id:cb.id});
     const prefix='sp:'+s.revision+':';
     if(!cb.data.startsWith(prefix)||Buffer.byteLength(cb.data)>64||!screen(s).reply_markup.inline_keyboard.flat().some(b=>b.callback_data===cb.data))return {status:'stale'};
     action=cb.data.slice(prefix.length);
   }
   if(!cb&&!start&&!m?.text&&m?.forward_origin?.type!=='channel')return {status:'ignored'};
   // Reserve before doing any side effect. A duplicate or concurrent update
   // cannot acquire this revision. Busy state is recoverable after two minutes.
   if(s.busy&&Date.now()-s.busy<120000){
     if(start)await telegram.call('sendMessage',{chat_id:Number(userId),text:textOf(s,'busy')});
     return {status:'busy'};
   }
   const before=s.revision;
   s.revision=before+1;s.busy=Date.now();
   if(cb)s.messageId=cb.message.message_id;
   if(start){
     delete s.messageId;
     if(store.atomic){
       const customer=await store.getCustomer(userId);
       if(customer){
        if(locales.includes(customer.locale))s.locale=customer.locale;
        if(['register','locale'].includes(s.stage))s.stage='home';
       }else if(!['register','locale'].includes(s.stage)){
        s={stage:'locale',locale:'en',revision:s.revision,draft:{mode:'draft'},busy:s.busy};
       }
     }
     const referral=/^\/start(?:@\w+)? r_([a-f0-9]{32})$/.exec(m.text)?.[1];
     if(s.stage==='locale'&&referral&&!s.referral)s.referral=referral;
   } // Fresh /start recovers a missing/edit-expired message.
   if(await store.saveSession(userId,s,before)!==true)return {status:'conflict'};
   let notice='';
   if(!start&&m?.text==='/menu'&&await store.getCustomer?.(userId)){clearEditor(s);s.stage='home'}
   else if(start&&['reportDaily','reportDailyReview'].includes(s.stage))notice=await handleReportAction({s,store,id:userId,action:'report-daily-refresh',check:id=>verifiedChannel(telegram,id,userId)})??'unavailable';
   else if(start&&s.stage==='reportDetail')notice=await handleReportAction({s,store,id:userId,action:'report-refresh',check:id=>verifiedChannel(telegram,id,userId)})??'unavailable';
   else if(start&&s.stage==='reportList'&&canReports(store))notice=await openReports(s,store,userId,s.reportOffset??0);
   else if(!start){
     const resume=structuredClone(s);
     try{notice=await handleAction(s,action,m,userId,update.update_id)}
     catch(e){if(store.atomic)throw e;s=resume;notice='error'}
   }
   const rev=s.revision;s.revision=rev+1;delete s.busy;
   if(await store.saveSession(userId,s,rev)!==true)return {status:'conflict'};
   try{await show(s,userId,notice?textOf(s,notice):'',start)}catch{return {status:'render_error'}}
   return {status:'handled'};
 }
 return {handleUpdate};
}
