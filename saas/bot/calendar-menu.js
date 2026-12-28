import {calendarPageSize,calendarMaxOffset,validCalendarChoice,validCalendarOffset} from '../queue/calendar.js';

const copy={
 fa:{calendar:'📅 پست‌های در صف',calendarHint:'پست موردنظر را انتخاب کنید تا پیش از لغو، متن و زمان آن را ببینید.',calendarEmpty:'در حال حاضر پست قابل لغوی در صف نیست.',calendarReview:'پیش‌نمایش لغو انتشار',calendarConfirm:'لغو قطعی این پست',calendarWarning:'فقط پست ارسال‌نشده لغو می‌شود. متن و سابقه حفظ می‌شوند؛ لغو، انتشار تازه‌ای ایجاد نمی‌کند.',calendarSaved:'پست در صف لغو شد؛ هیچ پیامی ارسال نشد.',calendarConflict:'لغو تأیید نشد؛ شاید وضعیت ارسال تغییر کرده باشد. فهرست را دوباره بررسی کنید.',calendarTruncated:'بخشی از متن نمایش داده شده است.',calendarRefresh:'🔄 تازه‌سازی',calendarPrev:'‹ قبلی',calendarNext:'بعدی ›',calendarPage:'صفحه'},
 ckb:{calendar:'📅 پۆستەکانی ناو ڕیز',calendarHint:'پۆستێک هەڵبژێرە بۆ بینینی دەق و کاتی ناردن پێش هەڵوەشاندنەوە.',calendarEmpty:'ئێستا هیچ پۆستێک لە ڕیزدا نییە کە بتوانرێت هەڵبوەشێندرێتەوە.',calendarReview:'پێشبینیی هەڵوەشاندنەوە',calendarConfirm:'هەڵوەشاندنەوەی ئەم پۆستە پشتڕاست بکەرەوە',calendarWarning:'تەنها پۆستی نەنێردراو هەڵدەوەشێندرێتەوە. دەق و مێژوو دەپارێزرێن و هیچ پۆستێکی نوێ بڵاو ناکرێتەوە.',calendarSaved:'پۆستی ناو ڕیز هەڵوەشایەوە؛ هیچ پەیامێک نەنێردرا.',calendarConflict:'هەڵوەشاندنەوە پشتڕاست نەکراوە؛ دۆخەکە بپشکنەوە.',calendarTruncated:'بەشێک لە دەقەکە پیشان دراوە.',calendarRefresh:'🔄 نوێکردنەوە',calendarPrev:'‹ پێشوو',calendarNext:'دواتر ›',calendarPage:'پەڕە'},
 en:{calendar:'📅 Queued posts',calendarHint:'Choose a post to review its content and time before cancelling it.',calendarEmpty:'No queued post can currently be cancelled.',calendarReview:'Review cancellation',calendarConfirm:'Confirm cancellation',calendarWarning:'Only an unsent queued post can be cancelled. Content and history are retained; this does not send anything.',calendarSaved:'Queued post cancelled. Nothing was sent.',calendarConflict:'Cancellation was not confirmed. The delivery state may have changed; check the refreshed list.',calendarTruncated:'Only part of the text is displayed.',calendarRefresh:'🔄 Refresh',calendarPrev:'‹ Previous',calendarNext:'Next ›',calendarPage:'Page'},
 ar:{calendar:'📅 المنشورات في قائمة الانتظار',calendarHint:'اختر منشورًا لمراجعة النص والموعد قبل إلغائه.',calendarEmpty:'لا توجد منشورات قابلة للإلغاء حاليًا.',calendarReview:'مراجعة الإلغاء',calendarConfirm:'تأكيد إلغاء هذا المنشور',calendarWarning:'يمكن إلغاء المنشورات التي لم يبدأ إرسالها فقط. يُحفظ النص والسجل، ولا يُرسل شيء جديد.',calendarSaved:'تم إلغاء المنشور في قائمة الانتظار دون إرسال أي رسالة.',calendarConflict:'لم يتأكد الإلغاء؛ ربما تغيّرت حالة الإرسال. راجع القائمة المحدّثة.',calendarTruncated:'يُعرض جزء من النص فقط.',calendarRefresh:'🔄 تحديث',calendarPrev:'‹ السابق',calendarNext:'التالي ›',calendarPage:'صفحة'}
};
export const calendarText=(s,k)=>copy[s.locale]?.[k]??copy.en[k];
const stamp=(s,r)=>{
 try{return new Intl.DateTimeFormat(s.locale==='fa'?'fa-IR':s.locale,{dateStyle:'short',timeStyle:'short',hourCycle:'h23',timeZone:r.timeZone}).format(new Date(r.scheduledAt))+' · '+r.timeZone;}
 catch{return String(r.scheduledAt);}
};
export function clearCalendar(s){delete s.calendarOptions;delete s.calendarOffset;delete s.calendarHasNext;delete s.calendarSelected;}
export async function openCalendar(s,store,userId,offset=0){
 if(!validCalendarOffset(offset))offset=0;
 let page=await store.schedulePage(userId,offset);
 if(offset&&Array.isArray(page?.items)&&!page.items.length){offset=0;page=await store.schedulePage(userId,offset);}
 clearCalendar(s);delete s.section;delete s.sectionText;s.stage='calendar';s.calendarOffset=offset;
 s.calendarOptions=(Array.isArray(page?.items)?page.items:[]).filter(validCalendarChoice).slice(0,calendarPageSize);
 s.calendarHasNext=page?.hasNext===true&&offset<calendarMaxOffset&&s.calendarOptions.length===calendarPageSize;
 return '';
}
export function calendarPanel(s,b){
 if(s.stage==='calendarReview'){
  const r=s.calendarSelected;
  if(!validCalendarChoice(r))return {title:'calendarReview',extra:calendarText(s,'calendarConflict'),a:[]};
  const text=[r.title,r.channelId,stamp(s,r),r.preview,r.truncated?calendarText(s,'calendarTruncated'):'',calendarText(s,'calendarWarning')].filter(Boolean).join('\n\n');
  return {title:'calendarReview',extra:text,a:[[b('calendar-confirm','✅ '+calendarText(s,'calendarConfirm'))]]};
 }
 const items=Array.isArray(s.calendarOptions)&&s.calendarOptions.every(validCalendarChoice)?s.calendarOptions.slice(0,calendarPageSize):[],offset=validCalendarOffset(s.calendarOffset)?s.calendarOffset:0;
 const a=items.map((r,i)=>[b('calendar-review:'+i,'🕓 '+String(r.title??r.channelId).slice(0,30)+' · '+String(r.preview??'').slice(0,30)+' · '+stamp(s,r))]);
 const nav=[];
 if(offset>0)nav.push(b('calendar-prev',calendarText(s,'calendarPrev')));
 if(s.calendarHasNext)nav.push(b('calendar-next',calendarText(s,'calendarNext')));
 if(nav.length)a.push(nav);
 a.push([b('calendar-refresh',calendarText(s,'calendarRefresh'))]);
 return {title:'calendar',extra:items.length?calendarText(s,'calendarHint')+'\n'+calendarText(s,'calendarPage')+' '+new Intl.NumberFormat(s.locale).format(offset/calendarPageSize+1):calendarText(s,'calendarEmpty'),a};
}
export async function handleCalendarAction({s,store,userId,action}){
 if(!['calendar','calendarReview'].includes(s.stage))return null;
 if(!store.schedulePage||!store.scheduleReview||!store.cancelSchedule){clearCalendar(s);s.stage='content';return 'unavailable';}
 if(s.stage==='calendar'){
  if(action==='back')return null;
  const offset=s.calendarOffset??0;
  if(action==='calendar-refresh')return openCalendar(s,store,userId,offset);
  if(action==='calendar-prev'&&offset>0)return openCalendar(s,store,userId,offset-calendarPageSize);
  if(action==='calendar-next'&&s.calendarHasNext&&offset<calendarMaxOffset)return openCalendar(s,store,userId,offset+calendarPageSize);
  if(typeof action==='string'&&/^calendar-review:[0-7]$/.test(action)){
   const chosen=s.calendarOptions?.[Number(action.slice('calendar-review:'.length))];
   if(!validCalendarChoice(chosen))return 'badInput';
   const current=await store.scheduleReview(userId,chosen);
   if(!validCalendarChoice(current)||current.jobId!==chosen.jobId||current.postId!==chosen.postId||current.channelId!==chosen.channelId){
    await openCalendar(s,store,userId,offset);return 'calendarConflict';
   }
   s.calendarSelected=current;s.stage='calendarReview';return '';
  }
  return 'badInput';
 }
 if(action==='back')return openCalendar(s,store,userId,s.calendarOffset??0);
 if(action==='calendar-confirm'&&validCalendarChoice(s.calendarSelected)){
  const chosen=s.calendarSelected,result=await store.cancelSchedule(userId,chosen);
  const stopped=result?.ok===true&&result.state==='cancelled'&&result.jobId===chosen.jobId&&typeof result.duplicate==='boolean';
  await openCalendar(s,store,userId,s.calendarOffset??0);return stopped?'calendarSaved':'calendarConflict';
 }
 return 'badInput';
}
