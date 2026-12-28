import {channelSettingsId,channelSettingsTime,channelSettingsZone,validChannelSettings} from '../core/channel-settings.js';
import {clipUtf16} from './manual-draft-menu.js';
export function parseQuietWindow(value){
 if(typeof value!=='string'||value.length>30)return null;
 const ascii=value.replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)-(d>='۰'?0x06f0:0x0660)));
 const parts=ascii.trim().split(/[ \t]+/);
 return parts.length===2&&parts.every(channelSettingsTime)?{quietStart:parts[0],quietEnd:parts[1]}:null;
}
const copy={
 fa:{chList:'⚙️ تنظیمات کانال',chEmpty:'هنوز کانالی ثبت نشده است.',chDetail:'تنظیمات فعلی کانال',chZone:'🌐 منطقه زمانی',chQuiet:'🌙 ساعات سکوت',chPause:'⏸ توقف انتشار',chZoneInput:'نام منطقه زمانی استاندارد را بفرستید؛ مانند Asia/Tehran، Asia/Baghdad یا UTC.',chQuietInput:'دو زمان آغاز و پایان سکوت را با فاصله بفرستید، مانند 23:00 08:00. زمان‌های برابر یعنی بدون ساعت سکوت.',chReview:'پیش‌نمایش تغییر تنظیمات',chSave:'✅ ذخیره تنظیمات',chPauseReview:'توقف انتشار این کانال را تأیید کنید. ارسال‌هایی که قبلاً مجاز شده‌اند ممکن است تکمیل شوند؛ صف و اشتراک حذف نمی‌شوند.',chConfirmPause:'✅ تأیید توقف انتشار',chPaused:'انتشار متوقف است',chRunning:'توقف انتشار فعال نیست',chDraft:'فقط پیش‌نویس',chApproval:'پس از تأیید',chAutomatic:'خودکار',chVerified:'کانال تأییدشده',chUnverified:'کانال تأییدنشده',chNoQuiet:'بدون ساعت سکوت',chSaved:'تنظیمات زمانی ذخیره شد؛ حالت انتشار و وضعیت توقف تغییر نکرد.',chStopped:'توقف انتشار ذخیره شد.',chConflict:'تنظیمات ذخیره نشد؛ وضعیت کانال، اشتراک یا تنظیمات تغییر کرده است. وضعیت فعلی را دوباره بررسی کنید.',chPrev:'‹ قبلی',chNext:'بعدی ›',chRefresh:'🔄 تازه‌سازی',chPage:'صفحه',chOld:'فعلی',chNew:'جدید'},
 ckb:{chList:'⚙️ ڕێکخستنەکانی کەناڵ',chEmpty:'هێشتا هیچ کەناڵێک تۆمار نەکراوە.',chDetail:'ڕێکخستنەکانی ئێستای کەناڵ',chZone:'🌐 ناوچەی کات',chQuiet:'🌙 کاتی بێدەنگی',chPause:'⏸ ڕاگرتنی بڵاوکردنەوە',chZoneInput:'ناوی ناوچەی کاتی ستاندارد بنێرە، وەک Asia/Tehran، Asia/Baghdad یان UTC.',chQuietInput:'کاتی دەستپێک و کۆتایی بێدەنگی بە بۆشایی بنێرە، وەک 23:00 08:00. دوو کاتی یەکسان واتە بێ کاتی بێدەنگی.',chReview:'پێشبینیی گۆڕینی ڕێکخستنەکان',chSave:'✅ پاشەکەوتکردن',chPauseReview:'ڕاگرتنی بڵاوکردنەوەی ئەم کەناڵە پشتڕاست بکەرەوە. ناردنێک کە پێشتر مۆڵەتی پێدراوە لەوانەیە تەواو بێت؛ ڕیز و بەشداریکردن ناسڕدرێنەوە.',chConfirmPause:'✅ پشتڕاستکردنەوەی ڕاگرتن',chPaused:'بڵاوکردنەوە ڕاگیراوە',chRunning:'ڕاگرتن چالاک نییە',chDraft:'تەنها ڕەشنووس',chApproval:'دوای پەسەندکردن',chAutomatic:'خۆکار',chVerified:'کەناڵی پشتڕاستکراوە',chUnverified:'کەناڵی پشتڕاستنەکراوە',chNoQuiet:'بێ کاتی بێدەنگی',chSaved:'ڕێکخستنەکانی کات پاشەکەوت کران؛ دۆخی بڵاوکردنەوە و ڕاگرتن نەگۆڕان.',chStopped:'ڕاگرتنی بڵاوکردنەوە پاشەکەوت کرا.',chConflict:'ڕێکخستنەکان پاشەکەوت نەکران؛ دۆخی کەناڵ یان بەشداریکردن گۆڕاوە. دووبارە بپشکنە.',chPrev:'‹ پێشوو',chNext:'دواتر ›',chRefresh:'🔄 نوێکردنەوە',chPage:'پەڕە',chOld:'ئێستا',chNew:'نوێ'},
 en:{chList:'⚙️ Channel settings',chEmpty:'No channels registered.',chDetail:'Current channel settings',chZone:'🌐 Time zone',chQuiet:'🌙 Quiet hours',chPause:'⏸ Pause publishing',chZoneInput:'Send a standard time-zone name such as Asia/Tehran, Asia/Baghdad or UTC.',chQuietInput:'Send start and end times separated by a space, e.g. 23:00 08:00. Equal times mean no quiet hours.',chReview:'Preview settings change',chSave:'✅ Save settings',chPauseReview:'Confirm stopping publication for this channel. A send already authorized may finish; the queue and subscription are retained.',chConfirmPause:'✅ Confirm publishing stop',chPaused:'Publishing paused',chRunning:'Publishing pause is off',chDraft:'Draft only',chApproval:'Approval required',chAutomatic:'Automatic',chVerified:'Verified channel',chUnverified:'Unverified channel',chNoQuiet:'No quiet hours',chSaved:'Time settings saved; publication mode and pause state are unchanged.',chStopped:'Publishing pause saved.',chConflict:'Settings were not saved. Channel, subscription or settings may have changed. Check the current values.',chPrev:'‹ Previous',chNext:'Next ›',chRefresh:'🔄 Refresh',chPage:'Page',chOld:'Current',chNew:'New'},
 ar:{chList:'⚙️ إعدادات القناة',chEmpty:'لا توجد قنوات مسجلة.',chDetail:'إعدادات القناة الحالية',chZone:'🌐 المنطقة الزمنية',chQuiet:'🌙 ساعات الصمت',chPause:'⏸ إيقاف النشر',chZoneInput:'أرسل اسم المنطقة الزمنية القياسية مثل Asia/Tehran أو Asia/Baghdad أو UTC.',chQuietInput:'أرسل وقت البداية والنهاية بينهما مسافة، مثل 23:00 08:00. تساوي الوقتين يعني عدم وجود ساعات صمت.',chReview:'معاينة تغيير الإعدادات',chSave:'✅ حفظ الإعدادات',chPauseReview:'أكد إيقاف النشر لهذه القناة. قد تكتمل عملية إرسال سبق السماح بها، ويُحفظ الطابور والاشتراك.',chConfirmPause:'✅ تأكيد إيقاف النشر',chPaused:'النشر متوقف',chRunning:'إيقاف النشر غير مفعل',chDraft:'مسودة فقط',chApproval:'بعد الموافقة',chAutomatic:'تلقائي',chVerified:'قناة موثقة',chUnverified:'قناة غير موثقة',chNoQuiet:'دون ساعات صمت',chSaved:'تم حفظ إعدادات الوقت دون تغيير وضع النشر أو حالة الإيقاف.',chStopped:'تم حفظ إيقاف النشر.',chConflict:'لم تُحفظ الإعدادات. ربما تغيرت القناة أو الاشتراك أو القيم. تحقق من الإعدادات الحالية.',chPrev:'‹ السابق',chNext:'التالي ›',chRefresh:'🔄 تحديث',chPage:'صفحة',chOld:'الحالي',chNew:'الجديد'}
};
export const channelSettingsText=(s,k)=>copy[s.locale]?.[k]??copy.en[k];
export const canChannelSettings=store=>['channelSettingsPage','channelSettingsReview','pauseChannel','editChannelTime'].every(k=>typeof store[k]==='function');
export function clearChannelSettings(s){for(const k of ['chOptions','chOffset','chHasNext','chSelected','chChange','chField'])delete s[k];}
const snapshot=r=>Object.fromEntries(['channelId','verified','paused','publicationMode','timezone','quietStart','quietEnd'].map(k=>[k,r[k]]));
export async function openChannelSettings(s,store,id,offset=0){
 if(!Number.isSafeInteger(offset)||offset<0||offset>96||offset%8!==0)offset=0;
 let page=await store.channelSettingsPage(id,offset);
 if(offset&&Array.isArray(page?.items)&&!page.items.length){offset=0;page=await store.channelSettingsPage(id,0);}
 clearChannelSettings(s);delete s.section;delete s.sectionText;
 s.stage='chList';s.chOffset=offset;s.chOptions=(page?.items??[]).filter(validChannelSettings).slice(0,8);
 s.chHasNext=page?.hasNext===true&&offset<96&&s.chOptions.length===8;return '';
}
export function channelSettingsPanel(s,b){
 const label=k=>channelSettingsText(s,k);
 if(s.stage==='chList'){
  const items=s.chOptions??[],offset=s.chOffset??0,a=items.map((r,i)=>[b('ch-item:'+i,(r.paused?'⏸ ':'')+clipUtf16(r.title??r.channelId,60))]),nav=[];
  if(offset>0)nav.push(b('ch-prev',label('chPrev')));if(s.chHasNext)nav.push(b('ch-next',label('chNext')));if(nav.length)a.push(nav);a.push([b('ch-refresh',label('chRefresh'))]);
  return {title:'chList',extra:items.length?label('chPage')+' '+new Intl.NumberFormat(s.locale).format(offset/8+1):label('chEmpty'),a};
 }
 const r=s.chSelected;if(!validChannelSettings(r))return {title:'chDetail',extra:label('chConflict'),a:[]};
 const mode=({draft:'chDraft',approval:'chApproval',automatic:'chAutomatic'})[r.publicationMode];
 const times=x=>x.timezone+' · '+x.quietStart+' – '+x.quietEnd+(x.quietStart===x.quietEnd?' ('+label('chNoQuiet')+')':'');
 const detail=[r.title,r.channelId,label(r.verified?'chVerified':'chUnverified'),label(r.paused?'chPaused':'chRunning'),label(mode),times(r)].join('\n');
 if(s.stage==='chInput')return {title:s.chField==='zone'?'chZoneInput':'chQuietInput',extra:r.title+'\n'+times(r),a:[]};
 if(s.stage==='chReview')return {title:'chReview',extra:detail+'\n\n'+label('chNew')+': '+times(s.chChange),a:[[b('ch-save',label('chSave'))]]};
 if(s.stage==='chPauseReview')return {title:'chPauseReview',extra:detail,a:[[b('ch-confirm-pause',label('chConfirmPause'))]]};
 const a=[];if(r.verified)a.push([b('ch-zone',label('chZone')),b('ch-quiet',label('chQuiet'))]);if(!r.paused)a.push([b('ch-pause',label('chPause'))]);a.push([b('ch-detail-refresh',label('chRefresh'))]);
 return {title:'chDetail',extra:detail,a};
}
export async function handleChannelSettingsAction({s,store,id,action,message,check}){
 if(!['chList','chDetail','chInput','chReview','chPauseReview'].includes(s.stage))return null;
 if(!canChannelSettings(store)){clearChannelSettings(s);s.stage='settings';return 'unavailable';}
 const offset=s.chOffset??0;
 async function review(channelId){const r=await store.channelSettingsReview(id,channelId);if(!validChannelSettings(r)||r.channelId!==channelId){await openChannelSettings(s,store,id,offset);return 'chConflict';}s.chSelected=r;s.stage='chDetail';delete s.chChange;delete s.chField;return '';}
 if(s.stage==='chList'){
  if(action==='back'){clearChannelSettings(s);s.stage='settings';return '';}
  if(action==='ch-refresh')return openChannelSettings(s,store,id,offset);
  if(action==='ch-prev'&&offset>0)return openChannelSettings(s,store,id,offset-8);
  if(action==='ch-next'&&s.chHasNext)return openChannelSettings(s,store,id,offset+8);
  if(/^ch-item:[0-7]$/.test(action??'')){const chosen=s.chOptions?.[Number(action.slice(8))];return channelSettingsId(chosen?.channelId)?review(chosen.channelId):'badInput';}
  return 'badInput';
 }
 const r=s.chSelected;if(!validChannelSettings(r)){await openChannelSettings(s,store,id,offset);return 'chConflict';}
 if(action==='back'){
  if(s.stage==='chDetail')return openChannelSettings(s,store,id,offset);
  if(s.stage==='chReview'){s.stage='chInput';delete s.chChange;return '';}
  s.stage='chDetail';delete s.chField;return '';
 }
 if(s.stage==='chDetail'){
  if(action==='ch-detail-refresh')return review(r.channelId);
  if(action==='ch-pause'&&!r.paused){s.stage='chPauseReview';return '';}
  if(r.verified&&['ch-zone','ch-quiet'].includes(action)){s.chField=action==='ch-zone'?'zone':'quiet';s.stage='chInput';return '';}
 }
 if(s.stage==='chInput'&&!action){
  let change={timezone:r.timezone,quietStart:r.quietStart,quietEnd:r.quietEnd};
  if(s.chField==='zone'){const zone=typeof message?.text==='string'?message.text.trim():null;if(!channelSettingsZone(zone))return 'badInput';change.timezone=zone;}
  else{const quiet=parseQuietWindow(message?.text);if(!quiet)return 'badInput';change={...change,...quiet};}
  s.chChange=change;s.stage='chReview';return '';
 }
 if(s.stage==='chReview'&&action==='ch-save'){
  if((await check(r.channelId))?.id!==r.channelId)return 'permission';
  const result=await store.editChannelTime(id,{expected:snapshot(r),...s.chChange});await review(r.channelId);return result?.ok===true?'chSaved':'chConflict';
 }
 if(s.stage==='chPauseReview'&&action==='ch-confirm-pause'){
  const result=await store.pauseChannel(id,r.channelId);await review(r.channelId);return result?.ok===true?'chStopped':'chConflict';
 }
 return 'badInput';
}
