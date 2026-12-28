import {normalizeSourceReference} from '../sources/references.js';
import {sourceSampleGrant,sourceSampleText,sourceSampleDate,sourceSampleRequest,sampleStages,sampleText} from './source-sample-menu.js';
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
const rights=['permission_granted','owner_provided','license_verified','public_reference'];
const days=[7,30,90],ages=[24,72,168,720];
export const sourceConsentRights=kind=>kinds.includes(kind)?kind==='telegram'?rights.slice(0,3):rights:[];
export function sourceConsentEvidence(value){
 if(typeof value!=='string'||value.length>400||forbidden.test(value))return null;
 const text=value.trim();
 if(!text||/(?:bearer\s+|(?:api[_ -]?key|token|secret|password|credential|authorization)\s*[:=]|(?:sk|blu_live|blu_test)[-_][A-Za-z0-9_-]{12,}|\b[0-9]{6,12}:[A-Za-z0-9_-]{20,})/i.test(text))return null;
 for(const raw of text.match(/https?:\/\/[^\s]+/gi)??[]){try{const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.port)return null;}catch{return null;}}
 return text;
}
export function sourceConsentSnapshot(r){
 if(!r||!kinds.includes(r.kind)||typeof r.uri!=='string'||sourceInput(r.kind,r.uri)!==r.uri||
 !['pending','consented','approved','revoked','rejected'].includes(r.permission)||typeof r.enabled!=='boolean'||!Number.isSafeInteger(r.revision)||r.revision<0||r.revision>=2147483647)return null;
 return {kind:r.kind,uri:r.uri,permission:r.permission,enabled:r.enabled,revision:r.revision};
}
export function sourceConsentRequest(selected,consent,now=Date.now()){
 const expected=sourceConsentSnapshot(selected?.consentSnapshot),evidence=sourceConsentEvidence(consent?.evidence);
 if(!validSourceChoice(selected)||!expected||selected.kind!==expected.kind||selected.reference!==expected.uri||!consent||!sourceConsentRights(expected.kind).includes(consent.rights)||!evidence||evidence!==consent.evidence||!ages.includes(consent.maxAgeHours))return null;
 const expiry=Date.parse(consent.expiresAt);
 if(!Number.isFinite(expiry)||expiry<=now||expiry>now+90*86400000||new Date(expiry).toISOString()!==consent.expiresAt)return null;
 return {channelId:selected.channelId,sourceId:selected.sourceId,consent:true,rights:consent.rights,evidence:consent.evidence,expiresAt:consent.expiresAt,maxAgeHours:consent.maxAgeHours,expected};
}
const consentCopy={
 fa:{srcConsentStart:'🛡 ثبت یا تمدید مجوز منبع',srcRights:'نوع دسترسی را تعیین کنید',srcPermission:'اجازهٔ صاحب اثر',srcOwner:'محتوای متعلق به خودم',srcLicense:'مجوز انتشار معتبر',srcPublic:'ارجاع عمومی به منبع (نه کپی)',srcEvidence:'مدرک یا توضیح کوتاه مجوز را وارد کنید (حداکثر ۴۰۰ نویسه). کلید، رمز یا اطلاعات خصوصی نفرستید.',srcDays:'مدت اعتبار مجوز را انتخاب کنید',srcAge:'حداکثر قدمت نمونه‌ها را انتخاب کنید',srcDayUnit:'روز',srcHourUnit:'ساعت',srcConsentReview:'پیش‌نمایش ثبت مجوز',srcConfirmConsent:'✅ تأیید و ثبت درخواست مجوز',srcConsentSaved:'درخواست مجوز ثبت شد؛ منبع تا تأیید مدیر غیرفعال می‌ماند.',srcConsentWarning:'ثبت مجدد، مجوز قبلی را باطل و نمونه‌های ذخیره‌شده را حذف می‌کند.',srcConsentHint:'با تأیید، صحت حق استفاده را اعلام می‌کنید. بررسی مستقل مدیر لازم است؛ هیچ محتوایی دریافت یا منتشر نمی‌شود.',srcRightLabel:'نوع دسترسی',srcEvidenceLabel:'مدرک',srcExpiryLabel:'اعتبار تا',srcAgeLabel:'حداکثر قدمت',srcConsentUnavailable:'برای ثبت مجوز به منبع عمومی قابل نمایش و کانال تأییدشده با اشتراک فعال نیاز است.'},
 ckb:{srcConsentStart:'🛡 تۆمارکردن یان نوێکردنەوەی مۆڵەت',srcRights:'جۆری ماف هەڵبژێرە',srcPermission:'مۆڵەتی خاوەنی بەرهەم',srcOwner:'ناوەڕۆکی خۆم',srcLicense:'مۆڵەتی بڵاوکردنەوەی پشتڕاستکراو',srcPublic:'ئاماژەی گشتی (نەک کۆپی)',srcEvidence:'بەڵگە یان ڕوونکردنەوەی کورت بنێرە (تا ٤٠٠ پیت). کلیل و وشەی نهێنی مەبنێرە.',srcDays:'ماوەی مۆڵەت هەڵبژێرە',srcAge:'زۆرترین تەمەنی نموونە هەڵبژێرە',srcDayUnit:'ڕۆژ',srcHourUnit:'کاتژمێر',srcConsentReview:'پێشبینیی تۆمارکردنی مۆڵەت',srcConfirmConsent:'✅ پشتڕاستکردنەوە و تۆمارکردن',srcConsentSaved:'داواکاریی مۆڵەت تۆمار کرا؛ تا پەسەندکردنی بەڕێوەبەر سەرچاوە ناچالاک دەبێت.',srcConsentWarning:'تۆمارکردنەوە مۆڵەتی پێشوو هەڵدەوەشێنێتەوە و نموونەکان دەسڕێتەوە.',srcConsentHint:'بە پشتڕاستکردنەوە مافی بەکارهێنان ڕادەگەیەنیت. پشکنینی سەربەخۆ پێویستە؛ هیچ ناوەڕۆکێک وەرناگیرێت یان بڵاو ناکرێتەوە.',srcRightLabel:'جۆری ماف',srcEvidenceLabel:'بەڵگە',srcExpiryLabel:'بەردەستە تا',srcAgeLabel:'زۆرترین تەمەن',srcConsentUnavailable:'سەرچاوەی گشتیی پیشاندراو و کەناڵی پشتڕاستکراو بە بەشداریی چالاک پێویستە.'},
 en:{srcConsentStart:'🛡 Register or renew source rights',srcRights:'Choose the basis of rights',srcPermission:'Permission from the rightsholder',srcOwner:'My own content',srcLicense:'Verified reuse license',srcPublic:'Public reference only (not copying)',srcEvidence:'Send a brief rights reference or explanation (up to 400 characters). Do not send private keys, passwords or sensitive information.',srcDays:'Choose the validity period',srcAge:'Choose the maximum sample age',srcDayUnit:'days',srcHourUnit:'hours',srcConsentReview:'Source rights preview',srcConfirmConsent:'✅ Confirm rights request',srcConsentSaved:'Rights request recorded. The source remains disabled pending admin review.',srcConsentWarning:'Re-consent invalidates the previous grant and deletes stored samples.',srcConsentHint:'By confirming, you attest to the stated rights. Independent admin review is required; nothing is fetched or published.',srcRightLabel:'Rights basis',srcEvidenceLabel:'Evidence',srcExpiryLabel:'Valid until',srcAgeLabel:'Maximum age',srcConsentUnavailable:'A displayable public reference and a verified channel with active entitlement are required.'},
 ar:{srcConsentStart:'🛡 تسجيل أو تجديد حقوق المصدر',srcRights:'اختر أساس الحق',srcPermission:'إذن صاحب الحقوق',srcOwner:'محتوى أملكه',srcLicense:'ترخيص إعادة استخدام موثوق',srcPublic:'مرجع عام فقط (لا نسخ)',srcEvidence:'أرسل مرجعًا أو شرحًا موجزًا للحقوق (حتى ٤٠٠ حرف). لا ترسل أسرارًا أو كلمات مرور أو مفاتيح.',srcDays:'اختر مدة الصلاحية',srcAge:'اختر أقصى عمر للعينة',srcDayUnit:'يوم',srcHourUnit:'ساعة',srcConsentReview:'معاينة حقوق المصدر',srcConfirmConsent:'✅ تأكيد طلب الحقوق',srcConsentSaved:'سُجل طلب الحقوق؛ يبقى المصدر معطلاً حتى مراجعة المدير.',srcConsentWarning:'التجديد يلغي الإذن السابق ويحذف العينات المحفوظة.',srcConsentHint:'بالتأكيد تقر بصحة الحقوق المحددة. يلزم اعتماد مستقل؛ لن يجلب أو ينشر أي محتوى.',srcRightLabel:'أساس الحق',srcEvidenceLabel:'الدليل',srcExpiryLabel:'صالح حتى',srcAgeLabel:'أقصى عمر',srcConsentUnavailable:'يلزم مرجع عام قابل للعرض وقناة موثقة ذات اشتراك فعال.'}
};
const rightLabel={permission_granted:'srcPermission',owner_provided:'srcOwner',license_verified:'srcLicense',public_reference:'srcPublic'};
const consentStages=['srcRights','srcEvidence','srcDays','srcAge','srcConsentReview'];
const copy={
 fa:{srcList:'📚 مدیریت منابع',srcAdd:'➕ افزودن منبع',srcChannel:'کانال مقصد را انتخاب کنید.',srcNoChannel:'کانال تأییدشده با اشتراک فعال در دسترس نیست.',srcKind:'نوع منبع را انتخاب کنید.',website:'وب‌سایت',rss:'خبرخوان RSS',telegram:'کانال عمومی تلگرام',api:'API عمومی',file:'فایل',custom:'منبع سفارشی',srcInput:'آدرس عمومی HTTPS یا برای تلگرام @username را وارد کنید. پارامتر، رمز یا کلید خصوصی نفرستید.',srcPreview:'پیش‌نمایش ثبت منبع',srcHint:'منبع غیرفعال ثبت می‌شود؛ هیچ محتوایی دریافت یا منتشر نمی‌شود.',srcSave:'✅ ثبت منبع',srcSaved:'منبع ثبت شد و هنوز غیرفعال است.',srcConflict:'عملیات انجام نشد. منبع، ظرفیت یا دسترسی را بررسی کنید.',srcEmpty:'هنوز منبعی ثبت نشده است.',srcDetail:'جزئیات منبع',srcUnavailable:'آدرس قابل نمایش نیست.',srcRevoke:'⏸ توقف استفاده از منبع',srcRevokeReview:'توقف منبع را تأیید کنید. نمونه‌های ذخیره‌شده حذف می‌شوند؛ سابقه منبع حفظ خواهد شد.',srcConfirmRevoke:'✅ تأیید توقف منبع',srcRevoked:'استفاده از منبع متوقف شد.',srcPrev:'‹ قبلی',srcNext:'بعدی ›',srcRefresh:'🔄 تازه‌سازی',srcPage:'صفحه',pending:'در انتظار بررسی',consented:'در انتظار تأیید',approved:'تأییدشده',revoked:'متوقف',rejected:'ردشده',inactive:'غیرفعال'},
 ckb:{srcList:'📚 بەڕێوەبردنی سەرچاوەکان',srcAdd:'➕ زیادکردنی سەرچاوە',srcChannel:'کەناڵەکە هەڵبژێرە.',srcNoChannel:'کەناڵێکی پشتڕاستکراوە بە بەشداریکردنی چالاک بەردەست نییە.',srcKind:'جۆری سەرچاوەکە هەڵبژێرە.',website:'ماڵپەڕ',rss:'هەواڵخوانی RSS',telegram:'کەناڵی گشتیی تێلێگرام',api:'API گشتی',file:'فایل',custom:'سەرچاوەی تایبەت',srcInput:'بەستەری گشتیی HTTPS یان @username بۆ تێلێگرام بنێرە. وشەی نهێنی و کلیلی تایبەت مەبنێرە.',srcPreview:'پێشبینیی تۆمارکردنی سەرچاوە',srcHint:'سەرچاوەکە بە دۆخی ناچالاک تۆمار دەکرێت؛ هیچ ناوەڕۆکێک وەرناگیرێت و بڵاو ناکرێتەوە.',srcSave:'✅ تۆمارکردنی سەرچاوە',srcSaved:'سەرچاوە تۆمار کرا و هێشتا ناچالاکە.',srcConflict:'کارەکە جێبەجێ نەبوو؛ سەرچاوە و سنوور و دەسەڵات بپشکنە.',srcEmpty:'هێشتا هیچ سەرچاوەیەک تۆمار نەکراوە.',srcDetail:'وردەکاریی سەرچاوە',srcUnavailable:'ناونیشانەکە نیشان نادرێت.',srcRevoke:'⏸ ڕاگرتنی بەکارهێنانی سەرچاوە',srcRevokeReview:'ڕاگرتنی سەرچاوە پشتڕاست بکەرەوە. نموونە پاشەکەوتکراوەکان دەسڕدرێنەوە؛ مێژووی سەرچاوە دەپارێزرێت.',srcConfirmRevoke:'✅ پشتڕاستکردنەوەی ڕاگرتن',srcRevoked:'بەکارهێنانی سەرچاوە ڕاگیرا.',srcPrev:'‹ پێشوو',srcNext:'دواتر ›',srcRefresh:'🔄 نوێکردنەوە',srcPage:'پەڕە',pending:'چاوەڕێی پشکنین',consented:'چاوەڕێی پەسەندکردن',approved:'پەسەندکراو',revoked:'ڕاگیراو',rejected:'ڕەتکراوە',inactive:'ناچالاک'},
 en:{srcList:'📚 Manage sources',srcAdd:'➕ Add source',srcChannel:'Choose the destination channel.',srcNoChannel:'No verified channel with an active subscription is available.',srcKind:'Choose a source type.',website:'Website',rss:'RSS feed',telegram:'Public Telegram channel',api:'Public API',file:'File',custom:'Custom source',srcInput:'Send a public HTTPS address or a Telegram @username. Do not send query parameters, passwords or private keys.',srcPreview:'Source registration preview',srcHint:'This source is recorded disabled; no content is fetched or published.',srcSave:'✅ Register source',srcSaved:'Source registered; it remains disabled.',srcConflict:'Nothing changed. Check the source, capacity or access.',srcEmpty:'No sources registered yet.',srcDetail:'Source details',srcUnavailable:'Address unavailable for display.',srcRevoke:'⏸ Stop using source',srcRevokeReview:'Confirm stopping this source. Stored samples will be removed; the source history will be retained.',srcConfirmRevoke:'✅ Confirm stop',srcRevoked:'Use of the source has stopped.',srcPrev:'‹ Previous',srcNext:'Next ›',srcRefresh:'🔄 Refresh',srcPage:'Page',pending:'Awaiting review',consented:'Awaiting approval',approved:'Approved',revoked:'Stopped',rejected:'Rejected',inactive:'Inactive'},
 ar:{srcList:'📚 إدارة المصادر',srcAdd:'➕ إضافة مصدر',srcChannel:'اختر القناة المستهدفة.',srcNoChannel:'لا توجد قناة موثقة باشتراك نشط.',srcKind:'اختر نوع المصدر.',website:'موقع ويب',rss:'خلاصة RSS',telegram:'قناة تلغرام عامة',api:'واجهة عامة API',file:'ملف',custom:'مصدر مخصص',srcInput:'أرسل عنوان HTTPS عامًا أو @username لقناة تلغرام. لا ترسل معاملات الاستعلام أو كلمات المرور أو المفاتيح الخاصة.',srcPreview:'معاينة تسجيل المصدر',srcHint:'يُسجل المصدر معطلاً، دون جلب أو نشر أي محتوى.',srcSave:'✅ تسجيل المصدر',srcSaved:'تم تسجيل المصدر وهو معطل.',srcConflict:'لم يطرأ تغيير. تحقق من المصدر والسعة والصلاحيات.',srcEmpty:'لم يُسجل أي مصدر.',srcDetail:'تفاصيل المصدر',srcUnavailable:'العنوان غير متاح للعرض.',srcRevoke:'⏸ إيقاف استخدام المصدر',srcRevokeReview:'أكد إيقاف المصدر. ستُحذف العينات المحفوظة مع الاحتفاظ بسجل المصدر.',srcConfirmRevoke:'✅ تأكيد الإيقاف',srcRevoked:'تم إيقاف استخدام المصدر.',srcPrev:'‹ السابق',srcNext:'التالي ›',srcRefresh:'🔄 تحديث',srcPage:'صفحة',pending:'بانتظار المراجعة',consented:'بانتظار الاعتماد',approved:'معتمد',revoked:'متوقف',rejected:'مرفوض',inactive:'غير نشط'}
};
export const sourceText=(s,k)=>sampleText(s,k)??consentCopy[s.locale]?.[k]??consentCopy.en[k]??copy[s.locale]?.[k]??copy.en[k];
export const canSourceMenu=store=>['sourcePage','sourceReview','sourceChannels','addSource','revokeSource'].every(k=>typeof store[k]==='function');
export function clearSources(s){for(const k of ['sourceOptions','sourceOffset','sourceHasNext','sourceChannelOptions','sourceChannel','sourceKind','sourceRef','sourceSelected','sourceConsent','sourceSample'])delete s[k];}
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
 const details=[r.title,label(r.kind),r.reference||label('srcUnavailable'),label(r.state)];
 if(r.rights&&rightLabel[r.rights])details.push(label('srcRightLabel')+': '+label(rightLabel[r.rights]));
 if(r.expiresAt)details.push(label('srcExpiryLabel')+': '+r.expiresAt.slice(0,16).replace('T',' ')+' UTC');
 if(r.maxAgeHours)details.push(label('srcAgeLabel')+': '+r.maxAgeHours+' '+label('srcHourUnit'));
 if(s.stage==='srcRevokeReview')return {title:s.stage,extra:details.join('\n\n'),a:[[b('src-confirm-revoke',label('srcConfirmRevoke'))]]};
 const sample=s.sourceSample??{};
 if(sampleStages.includes(s.stage)){
  const request=sourceSampleRequest(r,sample);
  if(s.stage==='srcSampleReview')return {title:s.stage,extra:[r.title,r.reference,sample.text,sample.publishedAt?.slice(0,16).replace('T',' ')+' UTC',sample.attribution,label('srcSampleHint')].join('\n\n'),a:request?[[b('src-sample-confirm',label('srcSampleConfirm'))]]:[]};
  return {title:s.stage,extra:[r.title,r.reference].join(' · '),a:[]};
 }
 const c=s.sourceConsent??{};
 if(s.stage==='srcRights')return {title:s.stage,extra:[r.title,r.reference].join('\n'),a:sourceConsentRights(r.kind).map(k=>[b('src-rights:'+k,label(rightLabel[k]))])};
 if(s.stage==='srcEvidence')return {title:s.stage,extra:[r.title,label(rightLabel[c.rights])].join(' · '),a:[]};
 if(s.stage==='srcDays')return {title:s.stage,extra:r.title,a:days.map(n=>[b('src-days:'+n,new Intl.NumberFormat(s.locale).format(n)+' '+label('srcDayUnit'))])};
 if(s.stage==='srcAge')return {title:s.stage,extra:r.title,a:ages.map(n=>[b('src-age:'+n,new Intl.NumberFormat(s.locale).format(n)+' '+label('srcHourUnit'))])};
 if(s.stage==='srcConsentReview'){
  const extra=[r.title,r.reference,label('srcRightLabel')+': '+label(rightLabel[c.rights]),label('srcEvidenceLabel')+': '+c.evidence,label('srcExpiryLabel')+': '+c.expiresAt?.slice(0,16).replace('T',' ')+' UTC',label('srcAgeLabel')+': '+c.maxAgeHours+' '+label('srcHourUnit'),label('srcConsentHint')];
  if(r.consentSnapshot?.revision>0)extra.push(label('srcConsentWarning'));
  return {title:s.stage,extra:extra.join('\n\n'),a:sourceConsentRequest(r,c)?[[b('src-confirm-consent',label('srcConfirmConsent'))]]:[]};
 }
 const a=[];if(r.sampleGrant&&sourceSampleGrant({...r.sampleGrant,enabled:true,state:r.state}))a.push([b('src-sample-start',label('srcSampleStart'))]);if(sourceConsentSnapshot(r.consentSnapshot))a.push([b('src-consent-start',label('srcConsentStart'))]);if(r.state!=='revoked')a.push([b('src-revoke',label('srcRevoke'))]);
 return {title:s.stage,extra:details.join('\n\n'),a};
}
export async function handleSourceAction({s,store,id,action,message,check}){
 if(!['srcList','srcChannel','srcKind','srcInput','srcPreview','srcDetail','srcRevokeReview',...consentStages,...sampleStages].includes(s.stage))return null;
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
  if(sampleStages.includes(s.stage)){const i=sampleStages.indexOf(s.stage);if(i===0){delete s.sourceSample;s.stage='srcDetail';}else s.stage=sampleStages[i-1];return '';}
  if(consentStages.includes(s.stage)){const index=consentStages.indexOf(s.stage);if(index===0){delete s.sourceConsent;s.stage='srcDetail';}else s.stage=consentStages[index-1];return '';}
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
 if(s.stage==='srcDetail'&&action==='src-sample-start'){
  if(typeof store.ingestSourceSample!=='function'||!validSourceChoice(r))return 'srcConflict';
  const current=await store.sourceReview(id,r);
  if(!validSourceChoice(current)||!current.sampleGrant){await openSources(s,store,id,offset);return 'srcConflict';}
  s.sourceSelected=current;s.sourceSample={};s.stage='srcSampleText';return '';
 }
 if(sampleStages.includes(s.stage)){
  const d=s.sourceSample,g=r?.sampleGrant;
  if(!validSourceChoice(r)||!g||!sourceSampleGrant({...g,state:r.state,enabled:true})||!d||typeof store.ingestSourceSample!=='function'){await openSources(s,store,id,offset);return 'srcConflict';}
  if(s.stage==='srcSampleText'&&!action){const text=sourceSampleText(message?.text);if(!text)return 'badInput';s.sourceSample={text};s.stage='srcSampleDate';return '';}
  if(s.stage==='srcSampleDate'&&!action){const date=sourceSampleDate(message?.text,g.maxAgeHours);if(!date)return 'badInput';d.publishedAt=date;delete d.attribution;s.stage='srcSampleCredit';return '';}
  if(s.stage==='srcSampleCredit'&&!action){const credit=sourceSampleText(message?.text,200);if(!credit)return 'badInput';d.attribution=credit;if(!sourceSampleRequest(r,d))return 'badInput';s.stage='srcSampleReview';return '';}
  if(s.stage==='srcSampleReview'&&action==='src-sample-confirm'){
   if(!sourceSampleRequest(r,d)){await openSources(s,store,id,offset);return 'srcConflict';}
   if((await check(r.channelId))?.id!==r.channelId)return 'permission';
   const result=await store.ingestSourceSample(id,r,d);
   if(result?.ok!==true){await openSources(s,store,id,offset);return 'srcConflict';}
   delete s.sourceSample;s.sourceSelected=await store.sourceReview(id,r);s.stage='srcDetail';
   return result.inserted===1?'srcSampleSaved':result.duplicates===1?'srcSampleDuplicate':'srcSampleFull';
  }
  return 'badInput';
 }
 if(s.stage==='srcDetail'&&action==='src-consent-start'){
  if(typeof store.consentSource!=='function'||!validSourceChoice(r))return 'srcConsentUnavailable';
  const current=await store.sourceReview(id,r);
  if(!validSourceChoice(current)||!sourceConsentSnapshot(current.consentSnapshot)){await openSources(s,store,id,offset);return 'srcConsentUnavailable';}
  s.sourceSelected=current;s.sourceConsent={};s.stage='srcRights';return '';
 }
 if(consentStages.includes(s.stage)){
  const c=s.sourceConsent;
  if(!validSourceChoice(r)||!sourceConsentSnapshot(r.consentSnapshot)||!c||typeof store.consentSource!=='function'){await openSources(s,store,id,offset);return 'srcConflict';}
  if(s.stage==='srcRights'&&action?.startsWith('src-rights:')&&sourceConsentRights(r.kind).includes(action.slice(11))){s.sourceConsent={rights:action.slice(11)};s.stage='srcEvidence';return '';}
  if(s.stage==='srcEvidence'&&!action){const evidence=sourceConsentEvidence(message?.text);if(!evidence)return 'badInput';c.evidence=evidence;s.stage='srcDays';return '';}
  if(s.stage==='srcDays'&&action?.startsWith('src-days:')&&days.includes(Number(action.slice(9)))){c.expiresAt=new Date(Date.now()+Number(action.slice(9))*86400000).toISOString();s.stage='srcAge';return '';}
  if(s.stage==='srcAge'&&action?.startsWith('src-age:')&&ages.includes(Number(action.slice(8)))){c.maxAgeHours=Number(action.slice(8));s.stage='srcConsentReview';return '';}
  if(s.stage==='srcConsentReview'&&action==='src-confirm-consent'){
   if(!sourceConsentRequest(r,c)){await openSources(s,store,id,offset);return 'srcConflict';}
   if((await check(r.channelId))?.id!==r.channelId)return 'permission';
   const result=await store.consentSource(id,r,c);
   if(result?.ok!==true){await openSources(s,store,id,offset);return 'srcConflict';}
   const updated=await store.sourceReview(id,r);if(!validSourceChoice(updated)){await openSources(s,store,id,offset);return 'srcConflict';}
   delete s.sourceConsent;s.sourceSelected=updated;s.stage='srcDetail';return 'srcConsentSaved';
  }
  return 'badInput';
 }
 if(s.stage==='srcDetail'&&action==='src-revoke'&&validSourceChoice(r)&&r.state!=='revoked'){s.stage='srcRevokeReview';return '';}
 if(s.stage==='srcRevokeReview'&&action==='src-confirm-revoke'&&validSourceChoice(r)){
  const current=await store.sourceReview(id,r);
  if(!validSourceChoice(current)||current.state==='revoked'){await openSources(s,store,id,offset);return 'srcConflict';}
  const result=await store.revokeSource(id,{channelId:r.channelId,sourceId:r.sourceId});
  await openSources(s,store,id,offset);return result?.ok===true?'srcRevoked':'srcConflict';
 }
 return 'badInput';
}
