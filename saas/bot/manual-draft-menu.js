import {splitSupportText} from './support-menu.js';
export const manualPageSize=8,manualMaxOffset=96;
export const clipUtf16=(text,max)=>{const clipped=text.slice(0,max);return /[\uD800-\uDBFF]$/.test(clipped)?clipped.slice(0,-1):clipped;};
export const validManualOffset=x=>Number.isSafeInteger(x)&&x>=0&&x<=manualMaxOffset&&x%manualPageSize===0;
export const validManualChoice=r=>!!r&&typeof r.postId==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(r.postId)&&typeof r.channelId==='string'&&/^-100\d{1,13}$/.test(r.channelId);
const forbidden=/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069\uD800-\uDFFF]/u;
export const validManualBody=x=>typeof x==='string'&&x.trim()&&x.length<=4000&&!forbidden.test(x);
const newBody=x=>typeof x==='string'&&validManualBody(x)&&x.trim().length<=3000&&!x.trim().startsWith('/')?x.trim():null;
const copy={
 fa:{manualOpen:'✏️ ویرایش پیش‌نویس دستی',manualList:'پیش‌نویس‌های دستی',manualHint:'فقط پیش‌نویس‌های متنی دستی که هنوز در صف یا تأیید نشده‌اند قابل تغییرند.',manualEmpty:'پیش‌نویس دستی قابل تغییر وجود ندارد.',manualReview:'متن پیش‌نویس',manualEdit:'✏️ ویرایش متن',manualInput:'متن جدید را در یک پیام تا ۳۰۰۰ نویسه بفرستید.',manualEditReview:'پیش‌نمایش متن جایگزین · بدون انتشار',manualConfirmEdit:'✅ ذخیره متن جدید',manualDiscard:'🗃 بایگانی',manualDiscardReview:'بایگانی این پیش‌نویس را تأیید کنید. متن در سابقه حفظ می‌شود و چیزی منتشر نمی‌شود.',manualConfirmDiscard:'✅ تأیید بایگانی',manualEdited:'متن پیش‌نویس تغییر کرد. چیزی منتشر نشد.',manualArchived:'پیش‌نویس بایگانی شد؛ متن حفظ شده است.',manualConflict:'تغییر انجام نشد؛ متن یا وضعیت تغییر کرده، متن تکراری است یا دسترسی کافی نیست. فهرست را دوباره بررسی کنید.',manualPrev:'‹ قبلی',manualNext:'بعدی ›',manualRefresh:'🔄 تازه‌سازی',manualPage:'صفحه'},
 ckb:{manualOpen:'✏️ دەستکاریی ڕەشنووسی دەستی',manualList:'ڕەشنووسە دەستییەکان',manualHint:'تەنها ڕەشنووسی دەقی دەستی کە هێشتا پەسەند نەکراوە و لە ڕیزدا نییە دەستکاری دەکرێت.',manualEmpty:'هیچ ڕەشنووسێکی دەستیی گونجاو نییە.',manualReview:'دەقی ڕەشنووس',manualEdit:'✏️ دەستکاریی دەق',manualInput:'دەقی نوێ لە یەک پەیامدا بنێرە، تا ٣٠٠٠ پیت.',manualEditReview:'پێشبینیی دەقی نوێ · بێ بڵاوکردنەوە',manualConfirmEdit:'✅ پاشەکەوتکردنی دەقی نوێ',manualDiscard:'🗃 ئەرشیفکردن',manualDiscardReview:'ئەرشیفکردنی ڕەشنووسەکە پشتڕاست بکەرەوە. دەق لە مێژوودا دەپارێزرێت و هیچ شتێک بڵاو ناکرێتەوە.',manualConfirmDiscard:'✅ پشتڕاستکردنەوەی ئەرشیف',manualEdited:'دەقی ڕەشنووسەکە گۆڕدرا؛ هیچ شتێک بڵاو نەکرایەوە.',manualArchived:'ڕەشنووس ئەرشیف کرا و دەق پارێزرا.',manualConflict:'گۆڕانکاری نەکرا؛ دەق یان دۆخ گۆڕاوە، دووبارەیە یان ماف بەردەست نییە.',manualPrev:'‹ پێشوو',manualNext:'دواتر ›',manualRefresh:'🔄 نوێکردنەوە',manualPage:'پەڕە'},
 en:{manualOpen:'✏️ Edit manual drafts',manualList:'Manual drafts',manualHint:'Only unreviewed, unqueued manual text drafts can be changed.',manualEmpty:'No editable manual drafts.',manualReview:'Draft text',manualEdit:'✏️ Edit text',manualInput:'Send replacement text in one message, up to 3,000 characters.',manualEditReview:'Replacement preview · no publication',manualConfirmEdit:'✅ Save replacement',manualDiscard:'🗃 Archive',manualDiscardReview:'Confirm archiving this draft. The text is retained in history; nothing is published.',manualConfirmDiscard:'✅ Confirm archive',manualEdited:'Draft text updated. Nothing was published.',manualArchived:'Draft archived; text retained.',manualConflict:'The change was not saved. The text or state may have changed, text may be duplicate, or access is unavailable. Refresh the list.',manualPrev:'‹ Previous',manualNext:'Next ›',manualRefresh:'🔄 Refresh',manualPage:'Page'},
 ar:{manualOpen:'✏️ تعديل المسودات اليدوية',manualList:'المسودات اليدوية',manualHint:'يمكن تعديل المسودات النصية اليدوية التي لم تعتمد ولم تتم جدولتها فقط.',manualEmpty:'لا توجد مسودات يدوية قابلة للتعديل.',manualReview:'نص المسودة',manualEdit:'✏️ تعديل النص',manualInput:'أرسل النص البديل في رسالة واحدة حتى ٣٠٠٠ حرف.',manualEditReview:'معاينة النص البديل · دون نشر',manualConfirmEdit:'✅ حفظ النص الجديد',manualDiscard:'🗃 أرشفة',manualDiscardReview:'أكد أرشفة المسودة. يُحفظ النص في السجل دون نشر أي شيء.',manualConfirmDiscard:'✅ تأكيد الأرشفة',manualEdited:'تم تعديل المسودة دون نشر أي شيء.',manualArchived:'تمت أرشفة المسودة مع حفظ النص.',manualConflict:'لم يُحفظ التغيير. ربما تغير النص أو الحالة، أو كان النص مكررًا، أو لم يتوفر الوصول.',manualPrev:'‹ السابق',manualNext:'التالي ›',manualRefresh:'🔄 تحديث',manualPage:'صفحة'}
};
export const manualText=(s,k)=>copy[s.locale]?.[k]??copy.en[k];
export const canManualDrafts=store=>['manualDraftPage','manualDraftReview','mutateManualDraft'].every(k=>typeof store[k]==='function');
export function clearManualDrafts(s){for(const k of ['manualAvailable','manualOptions','manualOffset','manualHasNext','manualSelected','manualTextPage','manualReplacement'])delete s[k];}
export async function openManualDrafts(s,store,id,offset=0){
 if(!validManualOffset(offset))offset=0;let page=await store.manualDraftPage(id,offset);
 if(offset&&Array.isArray(page?.items)&&!page.items.length){offset=0;page=await store.manualDraftPage(id,0);}
 clearManualDrafts(s);delete s.section;delete s.sectionText;
 s.stage='manualList';s.manualOffset=offset;s.manualOptions=(page?.items??[]).filter(validManualChoice).slice(0,manualPageSize);
 s.manualHasNext=page?.hasNext===true&&offset<manualMaxOffset&&s.manualOptions.length===manualPageSize;return '';
}
export function manualDraftPanel(s,b){
 if(s.stage==='manualList'){
  const items=s.manualOptions??[],offset=s.manualOffset??0,a=items.map((r,i)=>[b('manual-review:'+i,'📝 '+clipUtf16(r.title??r.channelId,25)+' · '+clipUtf16(r.preview??'',40))]);
  const nav=[];if(offset>0)nav.push(b('manual-prev',manualText(s,'manualPrev')));if(s.manualHasNext)nav.push(b('manual-next',manualText(s,'manualNext')));if(nav.length)a.push(nav);a.push([b('manual-refresh',manualText(s,'manualRefresh'))]);
  return {title:'manualList',extra:items.length?manualText(s,'manualHint')+'\n'+manualText(s,'manualPage')+' '+new Intl.NumberFormat(s.locale).format(offset/manualPageSize+1):manualText(s,'manualEmpty'),a};
 }
 const r=s.manualSelected;
 if(!validManualChoice(r)||!validManualBody(r.body))return {title:'manualReview',extra:manualText(s,'manualConflict'),a:[]};
 if(s.stage==='manualInput')return {title:'manualInput',extra:r.title,a:[]};
 if(s.stage==='manualEditReview')return {title:'manualEditReview',extra:r.title+'\n\n'+s.manualReplacement,a:[[b('manual-confirm-edit',manualText(s,'manualConfirmEdit'))]]};
 const parts=splitSupportText(r.body),page=Math.max(0,Math.min(s.manualTextPage??0,parts.length-1)),nav=[],a=[];
 if(page>0)nav.push(b('manual-prev-text',manualText(s,'manualPrev')));if(page+1<parts.length)nav.push(b('manual-next-text',manualText(s,'manualNext')));if(nav.length)a.push(nav);
 a.push(s.stage==='manualDiscardReview'?[b('manual-confirm-discard',manualText(s,'manualConfirmDiscard'))]:[b('manual-edit',manualText(s,'manualEdit')),b('manual-discard',manualText(s,'manualDiscard'))]);
 return {title:s.stage,extra:[r.title,r.channelId,manualText(s,'manualPage')+' '+(page+1)+' / '+parts.length,parts[page],s.stage==='manualDiscardReview'?manualText(s,'manualDiscardReview'):''].filter(Boolean).join('\n\n'),a};
}
export async function handleManualDraftAction({s,store,id,action,message,section,check}){
 if(s.stage==='section'&&s.section==='drafts'&&action==='manual-open'&&canManualDrafts(store))return openManualDrafts(s,store,id);
 if(!['manualList','manualReview','manualInput','manualEditReview','manualDiscardReview'].includes(s.stage))return null;
 if(!canManualDrafts(store)){await section();return 'unavailable';}
 const offset=s.manualOffset??0;
 if(s.stage==='manualList'){
  if(action==='back'){await section();return '';}
  if(action==='manual-refresh')return openManualDrafts(s,store,id,offset);
  if(action==='manual-prev'&&offset>0)return openManualDrafts(s,store,id,offset-manualPageSize);
  if(action==='manual-next'&&s.manualHasNext)return openManualDrafts(s,store,id,offset+manualPageSize);
  if(/^manual-review:[0-7]$/.test(action??'')){
   const choice=s.manualOptions?.[Number(action.slice('manual-review:'.length))];if(!validManualChoice(choice))return 'badInput';
   const current=await store.manualDraftReview(id,choice);
   if(!validManualChoice(current)||!validManualBody(current.body)||current.postId!==choice.postId||current.channelId!==choice.channelId){await openManualDrafts(s,store,id,offset);return 'manualConflict';}
   s.manualSelected=current;s.manualTextPage=0;s.stage='manualReview';return '';
  }
  return 'badInput';
 }
 const r=s.manualSelected;if(!validManualChoice(r)||!validManualBody(r.body)){await openManualDrafts(s,store,id,offset);return 'manualConflict';}
 if(action==='back'){
  if(s.stage==='manualReview')return openManualDrafts(s,store,id,offset);
  if(s.stage==='manualEditReview'){s.stage='manualInput';delete s.manualReplacement;return '';}
  s.stage='manualReview';delete s.manualReplacement;return '';
 }
 if(['manualReview','manualDiscardReview'].includes(s.stage)){
  const end=splitSupportText(r.body).length-1,page=s.manualTextPage??0;
  if(action==='manual-prev-text'&&page>0){s.manualTextPage=page-1;return '';}
  if(action==='manual-next-text'&&page<end){s.manualTextPage=page+1;return '';}
 }
 if(s.stage==='manualReview'&&action==='manual-edit'){s.stage='manualInput';return '';}
 if(s.stage==='manualReview'&&action==='manual-discard'){s.stage='manualDiscardReview';return '';}
 if(s.stage==='manualInput'&&!action){
  const replacement=newBody(message?.text);if(!replacement||replacement===r.body)return 'badInput';
  s.manualReplacement=replacement;s.stage='manualEditReview';return '';
 }
 const edit=s.stage==='manualEditReview'&&action==='manual-confirm-edit',discard=s.stage==='manualDiscardReview'&&action==='manual-confirm-discard';
 if(edit||discard){
  if(edit&&(!newBody(s.manualReplacement)||(await check(r.channelId))?.id!==r.channelId))return 'permission';
  const result=await store.mutateManualDraft(id,{action:edit?'edit':'discard',channelId:r.channelId,postId:r.postId,expectedBody:r.body,...(edit?{body:s.manualReplacement}:{confirm:true})});
  await openManualDrafts(s,store,id,offset);return result?.ok===true?(edit?'manualEdited':'manualArchived'):'manualConflict';
 }
 return 'badInput';
}
