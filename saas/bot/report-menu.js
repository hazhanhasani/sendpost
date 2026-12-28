import {samplingPanel,samplingText,canSampling,clearSampling,openSampling,handleSamplingAction} from './sampling-menu.js';
import {clipUtf16} from './manual-draft-menu.js';
export const reportId=x=>typeof x==='string'&&/^-100\d{1,13}$/.test(x)&&Number.isSafeInteger(Number(x));
export const reportOffset=x=>Number.isSafeInteger(x)&&x>=0&&x<=96&&x%8===0;
const copy={
 fa:{reportList:'📊 گزارش کانال‌ها',reportDetail:'📊 عملکرد کانال',reportEmpty:'هیچ کانال تأییدشده‌ای وجود ندارد.',reportChoose:'برای گزارش، کانال را انتخاب کنید.',reportOverview:'همه کانال‌ها؛ مجموع ثبت‌شده',reportDrafts:'پیش‌نویس',reportRefresh:'🔄 تازه‌سازی',reportPrev:'‹ قبلی',reportNext:'بعدی ›',report7:'۷ روز',report30:'۳۰ روز',reportSent:'انتشار موفق',reportFailed:'تلاش ناموفق',reportUncertain:'نتیجه نامشخص',reportRate:'محدودیت تلگرام',reportHours:'پرتعدادترین ساعات ارسال موفق (UTC)',reportKinds:'ارسال موفق بر اساس نوع',reportMembers:'آخرین شمارش‌های ثبت‌شده اعضا (UTC؛ نه شمارش زنده)',reportGrowth:'تغییر بین اولین و آخرین شمارش نمایش‌داده‌شده',reportMissing:'داده‌ای ثبت نشده است.',reportEngagement:'بازدید و واکنش در این گزارش موجود نیست؛ تعداد ارسال به معنی محبوبیت یا بهترین زمان انتشار نیست.',reportChanged:'دسترسی یا وضعیت کانال تأیید نشد؛ گزارش نمایش داده نشد.'},
 ckb:{reportList:'📊 ڕاپۆرتی کەناڵەکان',reportDetail:'📊 کارایی کەناڵ',reportEmpty:'هیچ کەناڵێکی پشتڕاستکراوە نییە.',reportChoose:'کەناڵێک بۆ ڕاپۆرت هەڵبژێرە.',reportOverview:'هەموو کەناڵەکان؛ کۆی تۆمارکراو',reportDrafts:'ڕەشنووس',reportRefresh:'🔄 نوێکردنەوە',reportPrev:'‹ پێشوو',reportNext:'دواتر ›',report7:'٧ ڕۆژ',report30:'٣٠ ڕۆژ',reportSent:'بڵاوکردنەوەی سەرکەوتوو',reportFailed:'هەوڵی ناسەرکەوتوو',reportUncertain:'ئەنجامی نادیار',reportRate:'سنووری تێلێگرام',reportHours:'کاتە زۆرترین ناردنە سەرکەوتووەکان (UTC)',reportKinds:'ناردنی سەرکەوتوو بەپێی جۆر',reportMembers:'دوا ژمارە تۆمارکراوەکانی ئەندامان (UTC؛ نەک ڕاستەوخۆ)',reportGrowth:'گۆڕان لەنێوان یەکەم و دوا ژمارەی پیشاندراو',reportMissing:'هیچ زانیارییەک تۆمار نەکراوە.',reportEngagement:'ژمارەی بینین و کاردانەوە بەردەست نییە؛ ژمارەی ناردن بە مانای بەناوبانگی یان باشترین کات نییە.',reportChanged:'ماف یان دۆخی کەناڵ پشتڕاست نەکرایەوە؛ ڕاپۆرت پیشان نەدرا.'},
 en:{reportList:'📊 Channel reports',reportDetail:'📊 Channel performance',reportEmpty:'No verified channels.',reportChoose:'Choose a channel to report on.',reportOverview:'All channels; recorded totals',reportDrafts:'Drafts',reportRefresh:'🔄 Refresh',reportPrev:'‹ Previous',reportNext:'Next ›',report7:'7 days',report30:'30 days',reportSent:'Confirmed successful posts',reportFailed:'Failed attempts',reportUncertain:'Uncertain outcomes',reportRate:'Telegram rate limits',reportHours:'Hours with most confirmed sends (UTC)',reportKinds:'Confirmed sends by type',reportMembers:'Latest recorded member counts (UTC; not live)',reportGrowth:'Change from first to last displayed sample',reportMissing:'No recorded data.',reportEngagement:'Views and reactions are unavailable; send counts do not measure popularity or the best time to post.',reportChanged:'Channel access or state could not be verified; report not displayed.'},
 ar:{reportList:'📊 تقارير القنوات',reportDetail:'📊 أداء القناة',reportEmpty:'لا توجد قنوات مؤكدة.',reportChoose:'اختر قناة لعرض تقريرها.',reportOverview:'كل القنوات؛ المجاميع المسجلة',reportDrafts:'المسودات',reportRefresh:'🔄 تحديث',reportPrev:'‹ السابق',reportNext:'التالي ›',report7:'٧ أيام',report30:'٣٠ يوماً',reportSent:'المنشورات الناجحة',reportFailed:'المحاولات الفاشلة',reportUncertain:'النتائج غير المؤكدة',reportRate:'قيود تيليجرام',reportHours:'ساعات أكثر عمليات النشر نجاحاً (UTC)',reportKinds:'النشر الناجح بحسب النوع',reportMembers:'آخر أعداد الأعضاء المسجلة (UTC؛ ليست مباشرة)',reportGrowth:'التغير بين أول وآخر قياس معروض',reportMissing:'لا توجد بيانات مسجلة.',reportEngagement:'المشاهدات والتفاعلات غير متاحة؛ عدد المنشورات لا يقيس الشعبية أو أفضل وقت للنشر.',reportChanged:'تعذر تأكيد صلاحية القناة؛ لم يُعرض التقرير.'}
};
const kinds={fa:{text:'متن',image:'تصویر',album:'آلبوم',video:'ویدئو',poll:'نظرسنجی',file:'فایل',mixed:'ترکیبی',audio:'صوت',other:'سایر'},ckb:{text:'دەق',image:'وێنە',album:'ئەلبووم',video:'ڤیدیۆ',poll:'ڕاپرسی',file:'فایل',mixed:'تێکەڵ',audio:'دەنگ',other:'هیتر'},ar:{text:'نص',image:'صورة',album:'ألبوم',video:'فيديو',poll:'استطلاع',file:'ملف',mixed:'مختلط',audio:'صوت',other:'أخرى'}};
export const reportText=(s,k)=>samplingText(s,k)??(copy[s.locale]??copy.en)[k];
export const canReports=store=>typeof store.reportChannels==='function'&&typeof store.reportChannel==='function';
export function clearReports(s){clearSampling(s);for(const k of ['reportOptions','reportOverview','reportOffset','reportHasNext','reportSelected','reportData','reportDays'])delete s[k];}
export async function openReports(s,store,id,offset=0){
 clearReports(s);const p=await store.reportChannels(id,offset);
 s.stage='reportList';s.reportOffset=offset;s.reportOptions=p.items;s.reportHasNext=p.hasNext;s.reportOverview=p.overview;s.reportDailyAvailable=canSampling(store);return '';
}
export function reportPanel(s,b){
 const label=k=>reportText(s,k),offset=s.reportOffset??0;
 if(['reportDaily','reportDailyReview'].includes(s.stage))return samplingPanel(s,b);
 if(s.stage==='reportList'){
  const items=s.reportOptions??[],a=items.map((r,i)=>[...(r.verified!==false?[b('report-item:'+i,clipUtf16(r.title,60))]:[]),...(s.reportDailyAvailable?[b('report-daily:'+i,r.verified===false?label('reportDailyShort')+' · '+clipUtf16(r.title,48):label('reportDailyShort'))]:[])]),nav=[];
  if(offset>0)nav.push(b('report-prev',label('reportPrev')));if(s.reportHasNext)nav.push(b('report-next',label('reportNext')));if(nav.length)a.push(nav);a.push([b('report-list-refresh',label('reportRefresh'))]);
  const overview=s.reportOverview,fmt=n=>new Intl.NumberFormat(s.locale,{useGrouping:false}).format(n);
  return {title:'reportList',extra:[overview?label('reportOverview')+'\n'+label('reportSent')+': '+fmt(overview.sent)+' · '+label('reportDrafts')+': '+fmt(overview.drafts):'',items.length?label('reportChoose'):label('reportEmpty')].filter(Boolean).join('\n\n'),a};
 }
 const r=s.reportData;
 if(!r)return {title:'reportDetail',extra:label('reportChanged'),a:[]};
 const fmt=n=>new Intl.NumberFormat(s.locale,{useGrouping:false}).format(n);
 const t=r.delivery.totals;
 const hours=r.delivery.byHour.filter(x=>x.sent>0).sort((a,b)=>b.sent-a.sent||a.hour-b.hour).slice(0,5).map(x=>String(x.hour).padStart(2,'0')+':00 · '+fmt(x.sent));
 const types=r.delivery.byKind.filter(x=>x.sent>0).map(x=>(kinds[s.locale]?.[x.kind]??x.kind)+' · '+fmt(x.sent));
 const members=r.history.map(x=>x.day+' · '+fmt(x.count));
 const growth=r.history.length>1?r.history.at(-1).count-r.history[0].count:null;
 const extra=[r.title,label(s.reportDays===30?'report30':'report7')+' · UTC',label('reportSent')+': '+fmt(t.sent),label('reportFailed')+': '+fmt(t.failed),label('reportUncertain')+': '+fmt(t.uncertain),label('reportRate')+': '+fmt(t.rateLimited),'',label('reportHours'),...(hours.length?hours:[label('reportMissing')]),'',label('reportKinds'),...(types.length?types:[label('reportMissing')]),'',label('reportMembers'),...(members.length?members:[label('reportMissing')]),...(growth===null?[]:[label('reportGrowth')+': '+(growth>0?'+':growth<0?'−':'')+fmt(Math.abs(growth))]),'',label('reportEngagement')].join('\n');
 return {title:'reportDetail',extra,a:[[b('report-7',label('report7')),b('report-30',label('report30'))],[b('report-refresh',label('reportRefresh'))]]};
}
export async function handleReportAction({s,store,id,action,check}){
 if(!['reportList','reportDetail','reportDaily','reportDailyReview'].includes(s.stage))return null;
 if(!canReports(store)){clearReports(s);s.stage='analytics';return 'unavailable';}
 const offset=s.reportOffset??0;
 const samplingAction=await handleSamplingAction({s,store,id,action,check,back:()=>openReports(s,store,id,offset)});if(samplingAction!==null)return samplingAction;
 async function review(channelId,days){
  delete s.reportData;delete s.reportSelected;
  if(!reportId(channelId)||(await check(channelId))?.id!==channelId){await openReports(s,store,id,offset);return 'reportChanged';}
  const r=await store.reportChannel(id,channelId,days);
  if(!r||r.channelId!==channelId){await openReports(s,store,id,offset);return 'reportChanged';}
  s.reportSelected=channelId;s.reportDays=days;s.reportData=r;s.stage='reportDetail';return '';
 }
 if(s.stage==='reportList'){
  if(action==='back'){clearReports(s);s.stage='analytics';return '';}
  if(action==='report-list-refresh')return openReports(s,store,id,offset);
  if(action==='report-prev'&&offset>0)return openReports(s,store,id,offset-8);
  if(action==='report-next'&&s.reportHasNext)return openReports(s,store,id,offset+8);
  if(/^report-daily:[0-7]$/.test(action??'')&&canSampling(store)){const chosen=s.reportOptions?.[Number(action.slice(13))];return reportId(chosen?.channelId)?openSampling(s,store,id,chosen.channelId):'badInput';}
  if(/^report-item:[0-7]$/.test(action??'')){const chosen=s.reportOptions?.[Number(action.slice(12))];return reportId(chosen?.channelId)?review(chosen.channelId,7):'badInput';}
  return 'badInput';
 }
 if(action==='back')return openReports(s,store,id,offset);
 if(['report-refresh','report-7','report-30'].includes(action))return review(s.reportSelected,action==='report-7'?7:action==='report-30'?30:s.reportDays);
 return review(s.reportSelected,s.reportDays);
}
