import {normalizeSourceReference} from '../sources/references.js';
import {clipUtf16} from './manual-draft-menu.js';
export const sourcePageSize=8,sourceMaxOffset=96;
export const validSourceOffset=x=>Number.isSafeInteger(x)&&x>=0&&x<=sourceMaxOffset&&x%sourcePageSize===0;
const channelId=x=>typeof x==='string'&&/^-100\d{1,13}$/.test(x);
export const validSourceChoice=x=>!!x&&channelId(x.channelId)&&typeof x.sourceId==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x.sourceId);
const kinds=['website','rss','telegram','api'];
const forbidden=/[\p{Cc}\u202a-\u202e\u2066-\u2069\uD800-\uDFFF]/u;
// The Telegram workflow accepts public references only, not query strings,
// credentials, or media. Existing web references may contain a query: hide it.
export function sourceInput(kind,value){
 if(!kinds.includes(kind)||typeof value!=='string'||value.length>500||forbidden.test(value)||/[?#]/.test(value))return null;
 try{const ref=normalizeSourceReference(kind,value.trim());return ref.length<=500?ref:null;}catch{return null;}
}
export function displaySourceReference(kind,value){
 if(typeof value!=='string'||forbidden.test(value))return '';
 try{const ref=normalizeSourceReference(kind,value);if(ref.startsWith('https://')){const u=new URL(ref);u.search='';return clipUtf16(u.href,500);}return clipUtf16(ref,500);}catch{return '';}
}
const copy={
 fa:{srcList:'📚 مدیریت منابع',srcAdd:'➕ افزودن منبع',srcChannel:'کانال مقصد را انتخاب کنید.',srcNoChannel:'کانال تأییدشده با اشتراک فعال در دسترس نیست.',srcKind:'نوع منبع را انتخاب کنید.',website:'وب‌سایت',rss:'خبرخوان RSS',telegram:'کانال عمومی تلگرام',api:'API عمومی',file:'فایل',custom:'منبع سفارشی',srcInput:'آدرس عمومی HTTPS یا برای تلگرام @username را وارد کنید. پارامتر، رمز یا کلید خصوصی نفرستید.',srcPreview:'پیش‌نمایش ثبت منبع',srcHint:'منبع غیرفعال ثبت می‌شود؛ هیچ محتوایی دریافت یا منتشر نمی‌شود.',srcSave:'✅ ثبت منبع',srcSaved:'منبع ثبت شد و هنوز غیرفعال است.',srcConflict:'عملیات انجام نشد. منبع، ظرفیت یا دسترسی را بررسی کنید.',srcEmpty:'هنوز منبعی ثبت نشده است.',srcDetail:'جزئیات منبع',srcUnavailable:'آدرس قابل نمایش نیست.',srcRevoke:'⏸ توقف استفاده از منبع',srcRevokeReview:'توقف منبع را تأیید کنید. نمونه‌های ذخیره‌شده حذف می‌شوند؛ سابقه منبع حفظ خواهد شد.',srcConfirmRevoke:'✅ تأیید توقف منبع',srcRevoked:'استفاده از منبع متوقف شد.',srcPrev:'‹ قبلی',srcNext:'بعدی ›',srcRefresh:'🔄 تازه‌سازی',srcPage:'صفحه',pending:'در انتظار بررسی',consented:'در انتظار تأیید',approved:'تأییدشده',revoked:'متوقف',rejected:'ردشده',inactive:'غیرفعال'},
 ckb:{srcList:'📚 بەڕێوەبردنی سەرچاوەکان',srcAdd:'➕ زیادکردنی سەرچاوە',srcChannel:'کەناڵەکە هەڵبژێرە.',srcNoChannel:'کەناڵێکی پشتڕاستکراوە بە بەشداریکردنی چالاک بەردەست نییە.',srcKind:'جۆری سەرچاوەکە هەڵبژێرە.',website:'ماڵپەڕ',rss:'هەواڵخوانی RSS',telegram:'کەناڵی گشتیی تێلێگرام',api:'API گشتی',file:'فایل',custom:'سەرچاوەی تایبەت',srcInput:'بەستەری گشتیی HTTPS یان @username بۆ تێلێگرام بنێرە. وشەی نهێنی و کلیلی تایبەت مەبنێرە.',srcPreview:'پێشبینیی تۆمارکردنی سەرچاوە',srcHint:'سەرچاوەکە بە دۆخی ناچالاک تۆمار دەکرێت؛ هیچ ناوەڕۆکێک وەرناگیرێت و بڵاو ناکرێتەوە.',srcSave:'✅ تۆمارکردنی سەرچاوە',srcSaved:'سەرچاوە تۆمار کرا و هێشتا ناچالاکە.',srcConflict:'کارەکە جێبەجێ نەبوو؛ سەرچاوە و سنوور و دەسەڵات بپشکنە.',srcEmpty:'هێشتا هیچ سەرچاوەیەک تۆمار نەکراوە.',srcDetail:'وردەکاریی سەرچاوە',srcUnavailable:'ناونیشانەکە نیشان نادرێت.',srcRevoke:'⏸ ڕاگرتنی بەکارهێنانی سەرچاوە',srcRevokeReview:'ڕاگرتنی سەرچاوە پشتڕاست بکەرەوە. نموونە پاشەکەوتکراوەکان دەسڕدرێنەوە؛ مێژووی سەرچاوە دەپارێزرێت.',srcConfirmRevoke:'✅ پشتڕاستکردنەوەی ڕاگرتن',srcRevoked:'بەکارهێنانی سەرچاوە ڕاگیرا.',srcPrev:'‹ پێشوو',srcNext:'دواتر ›',srcRefresh:'🔄 نوێکردنەوە',srcPage:'پەڕە',pending:'چاوەڕێی پشکنین',consented:'چاوەڕێی پەسەندکردن',approved:'پەسەندکراو',revoked:'ڕاگیراو',rejected:'ڕەتکراوە',inactive:'ناچالاک'},
 en:{srcList:'📚 Manage sources',srcAdd:'➕ Add source',srcChannel:'Choose the destination channel.',srcNoChannel:'No verified channel with an active subscription is available.',srcKind:'Choose a source type.',website:'Website',rss:'RSS feed',telegram:'Public Telegram channel',api:'Public API',file:'File',custom:'Custom source',srcInput:'Send a public HTTPS address or a Telegram @username. Do not send query parameters, passwords or private keys.',srcPreview:'Source registration preview',srcHint:'This source is recorded disabled; no content is fetched or published.',srcSave:'✅ Register source',srcSaved:'Source registered; it remains disabled.',srcConflict:'Nothing changed. Check the source, capacity or access.',srcEmpty:'No sources registered yet.',srcDetail:'Source details',srcUnavailable:'Address unavailable for display.',srcRevoke:'⏸ Stop using source',srcRevokeReview:'Confirm stopping this source. Stored samples will be removed; the source history will be retained.',srcConfirmRevoke:'✅ Confirm stop',srcRevoked:'Use of the source has stopped.',srcPrev:'‹ Previous',srcNext:'Next ›',srcRefresh:'🔄 Refresh',srcPage:'Page',pending:'Awaiting review',consented:'Awaiting approval',approved:'Approved',revoked:'Stopped',rejected:'Rejected',inactive:'Inactive'},
 ar:{srcList:'📚 إدارة المصادر',srcAdd:'➕ إضافة مصدر',srcChannel:'اختر القناة المستهدفة.',srcNoChannel:'لا توجد قناة موثقة باشتراك نشط.',srcKind:'اختر نوع المصدر.',website:'موقع ويب',rss:'خلاصة RSS',telegram:'قناة تلغرام عامة',api:'واجهة عامة API',file:'ملف',custom:'مصدر مخصص',srcInput:'أرسل عنوان HTTPS عامًا أو @username لقناة تلغرام. لا ترسل معاملات الاستعلام أو كلمات المرور أو المفاتيح الخاصة.',srcPreview:'معاينة تسجيل المصدر',srcHint:'يُسجل المصدر معطلاً، دون جلب أو نشر أي محتوى.',srcSave:'✅ تسجيل المصدر',srcSaved:'تم تسجيل المصدر وهو معطل.',srcConflict:'لم يطرأ تغيير. تحقق من المصدر والسعة والصلاحيات.',srcEmpty:'لم يُسجل أي مصدر.',srcDetail:'تفاصيل المصدر',srcUnavailable:'العنوان غير متاح للعرض.',srcRevoke:'⏸ إيقاف استخدام المصدر',srcRevokeReview:'أكد إيقاف المصدر. ستُحذف العينات المحفوظة مع الاحتفاظ بسجل المصدر.',srcConfirmRevoke:'✅ تأكيد الإيقاف',srcRevoked:'تم إيقاف استخدام المصدر.',srcPrev:'‹ السابق',srcNext:'التالي ›',srcRefresh:'🔄 تحديث',srcPage:'صفحة',pending:'بانتظار المراجعة',consented:'بانتظار الاعتماد',approved:'معتمد',revoked:'متوقف',rejected:'مرفوض',inactive:'غير نشط'}
};
export const sourceText=(s,k)=>copy[s.locale]?.[k]??copy.en[k];
export const canSourceMenu=store=>['sourcePage','sourceReview','sourceChannels','addSource','revokeSource'].every(k=>typeof store[k]==='function');
export function clearSources(s){for(const k of ['sourceOptions','sourceOffset','sourceHasNext','sourceChannelOptions','sourceChannel','sourceKind','sourceRef','sourceSelected'])delete s[k];}
export async function openSources(s,store,id,offset=0){
 if(!validSourceOffset(offset))offset=0;
 let page=await store.sourcePage(id,offset);
 if(offset&&Array.isArray(page?.items)&&!page.items.length){offset=0;page=await store.sourcePage(id,0);}
 clearSources(s);delete s.section;delete s.sectionText;
 s.stage='srcList';s.sourceOffset=offset;s.sourceOptions=(page?.items??[]).filter(validSourceChoice).slice(0,sourcePageSize);
 s.sourceHasNext=page?.hasNext===true&&offset<sourceMaxOffset&&s.sourceOptions.length===sourcePageSize;return '';
}
export function sourcePanel(s,b){
 const label=k=>sourceText(s,k)??sourceText(s,'inactive'),r=s.sourceSelected;
 if(s.stage==='srcList'){
  const items=s.sourceOptions??[],offset=s.sourceOffset??0,a=items.map((x,i)=>[b('src-item:'+i,label(x.kind)+' · '+clipUtf16(x.title??x.channelId,25)+' · '+clipUtf16(x.reference||label(x.state),22))]);
  const nav=[];if(offset>0)nav.push(b('src-prev',label('srcPrev')));if(s.sourceHasNext)nav.push(b('src-next',label('srcNext')));if(nav.length)a.push(nav);
  a.push([b('src-add',label('srcAdd')),b('src-refresh',label('srcRefresh'))]);
  return {title:'srcList',extra:items.length?label('srcPage')+' '+new Intl.NumberFormat(s.locale).format(offset/sourcePageSize+1):label('srcEmpty'),a};
 }
 if(s.stage==='srcChannel'){const a=(s.sourceChannelOptions??[]).map((x,i)=>[b('src-channel:'+i,clipUtf16(x.title,70))]);return {title:'srcChannel',extra:a.length?'':label('srcNoChannel'),a};}
 if(s.stage==='srcKind')return {title:'srcKind',extra:s.sourceChannel?.title??'',a:kinds.map(k=>[b('src-kind:'+k,label(k))])};
 if(s.stage==='srcInput')return {title:'srcInput',extra:[s.sourceChannel?.title,label(s.sourceKind)].filter(Boolean).join(' · '),a:[]};
 if(s.stage==='srcPreview')return {title:'srcPreview',extra:[s.sourceChannel?.title,label(s.sourceKind),s.sourceRef,label('srcHint')].join('\n\n'),a:[[b('src-save',label('srcSave'))]]};
 if(!validSourceChoice(r))return {title:'srcDetail',extra:label('srcConflict'),a:[]};
 return {title:s.stage,extra:[r.title,label(r.kind),r.reference||label('srcUnavailable'),label(r.state)].join('\n\n'),a:s.stage==='srcRevokeReview'?[[b('src-confirm-revoke',label('srcConfirmRevoke'))]]:r.state!=='revoked'?[[b('src-revoke',label('srcRevoke'))]]:[]};
}
export async function handleSourceAction({s,store,id,action,message,check}){
 if(!['srcList','srcChannel','srcKind','srcInput','srcPreview','srcDetail','srcRevokeReview'].includes(s.stage))return null;
 if(!canSourceMenu(store)){clearSources(s);s.stage='content';return 'unavailable';}
 const offset=s.sourceOffset??0;
 if(s.stage==='srcList'){
  if(action==='back'){clearSources(s);s.stage='content';return '';}
  if(action==='src-refresh')return openSources(s,store,id,offset);
  if(action==='src-prev'&&offset>0)return openSources(s,store,id,offset-sourcePageSize);
  if(action==='src-next'&&s.sourceHasNext)return openSources(s,store,id,offset+sourcePageSize);
  if(action==='src-add'){s.sourceChannelOptions=(await store.sourceChannels(id)).filter(x=>channelId(x.id)).slice(0,30);s.stage='srcChannel';return '';}
  if(/^src-item:[0-7]$/.test(action??'')){
   const choice=s.sourceOptions?.[Number(action.slice(9))];if(!validSourceChoice(choice))return 'badInput';
   const current=await store.sourceReview(id,choice);if(!validSourceChoice(current)||current.sourceId!==choice.sourceId||current.channelId!==choice.channelId){await openSources(s,store,id,offset);return 'srcConflict';}
   s.sourceSelected=current;s.stage='srcDetail';return '';
  }
  return 'badInput';
 }
 if(action==='back'){
  if(['srcChannel','srcDetail'].includes(s.stage))return openSources(s,store,id,offset);
  if(s.stage==='srcRevokeReview'){s.stage='srcDetail';return '';}
  if(s.stage==='srcPreview'){delete s.sourceRef;s.stage='srcInput';return '';}
  if(s.stage==='srcInput'){delete s.sourceKind;s.stage='srcKind';return '';}
  delete s.sourceChannel;s.stage='srcChannel';return '';
 }
 if(s.stage==='srcChannel'&&/^src-channel:(?:[0-9]|[12][0-9])$/.test(action??'')){
  const r=s.sourceChannelOptions?.[Number(action.slice(12))];if(!channelId(r?.id))return 'badInput';
  s.sourceChannel=r;s.stage='srcKind';return '';
 }
 if(s.stage==='srcKind'&&action?.startsWith('src-kind:')&&kinds.includes(action.slice(9))){s.sourceKind=action.slice(9);s.stage='srcInput';return '';}
 if(s.stage==='srcInput'&&!action){const ref=sourceInput(s.sourceKind,message?.text);if(!ref)return 'badInput';s.sourceRef=ref;s.stage='srcPreview';return '';}
 if(s.stage==='srcPreview'&&action==='src-save'){
  const channel=s.sourceChannel?.id,ref=sourceInput(s.sourceKind,s.sourceRef);
  if(!channelId(channel)||!ref)return 'badInput';
  if((await check(channel))?.id!==channel)return 'permission';
  const result=await store.addSource(id,{channelId:channel,kind:s.sourceKind,uri:ref,permission:'pending'});
  await openSources(s,store,id,offset);return result?.ok===true?'srcSaved':'srcConflict';
 }
 const r=s.sourceSelected;
 if(s.stage==='srcDetail'&&action==='src-revoke'&&validSourceChoice(r)&&r.state!=='revoked'){s.stage='srcRevokeReview';return '';}
 if(s.stage==='srcRevokeReview'&&action==='src-confirm-revoke'&&validSourceChoice(r)){
  const current=await store.sourceReview(id,r);
  if(!validSourceChoice(current)||current.state==='revoked'){await openSources(s,store,id,offset);return 'srcConflict';}
  const result=await store.revokeSource(id,{channelId:r.channelId,sourceId:r.sourceId});
  await openSources(s,store,id,offset);return result?.ok===true?'srcRevoked':'srcConflict';
 }
 return 'badInput';
}
