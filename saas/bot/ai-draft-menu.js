import {randomUUID} from 'node:crypto';
import {clipUtf16} from './manual-draft-menu.js';
import {splitSupportText} from './support-menu.js';
const copy={
 fa:{aiHome:'🧠 تولید هوشمند متن',aiAvailable:'یک پیش‌نویس بازبینی‌شده برای کانال بسازید؛ انتشار انجام نمی‌شود.',aiUnavailable:'تولید هوشمند در دسترس نیست؛ اشتراک، کانال فعال، تنظیمات و بودجهٔ مدل‌ها باید معتبر باشند. پیگیری درخواست‌های قبلی همچنان ممکن است.',aiNew:'✨ پیش‌نویس جدید',aiHistory:'📋 درخواست‌های من',aiRefresh:'🔄 تازه‌سازی',aiChannels:'انتخاب کانال',aiConfirm:'پیش‌نمایش درخواست',aiConfirmNote:'با تأیید، یک درخواست تولید متن با تنظیمات و منابع تأییدشدهٔ فعلی به صف می‌رود و از سهمیهٔ فعال هوش مصنوعی استفاده می‌کند. انتشار انجام نمی‌شود.',aiSubmit:'✅ درخواست تولید',aiLanguage:'زبان',aiTopic:'موضوع',aiStyle:'سبک',aiResult:'وضعیت درخواست',aiEmpty:'هنوز درخواستی ثبت نشده است.',aiPending:'در صف تولید',aiRunning:'در حال پردازش',aiCompleted:'تولید و بازبینی کامل شد',aiFailed:'تولید ناموفق؛ چیزی منتشر نشد',aiUncertain:'نتیجه نامشخص؛ درخواست خودکار تکرار نمی‌شود',aiBlocked:'درخواست ثبت نشد؛ شرایط کانال، اشتراک، پروفایل، مدل یا منابع تغییر کرده است. وضعیت را تازه‌سازی کنید.',aiPrev:'‹ قبلی',aiNext:'بعدی ›',aiNoResult:'درخواست یافت نشد.',aiPage:'صفحه'},
 ckb:{aiHome:'🧠 دروستکردنی دەقی زیرەک',aiAvailable:'ڕەشنووسێکی پێداچوونەوەکراو بۆ کەناڵەکەت دروست بکە؛ بڵاو ناکرێتەوە.',aiUnavailable:'دروستکردنی زیرەک بەردەست نییە؛ بەشداریکردن، کەناڵی چالاک، ڕێکخستن و بودجەی مۆدێلەکان دەبێت دروست بن. دەتوانیت داواکارییەکانی پێشوو بپشکنیت.',aiNew:'✨ ڕەشنووسی نوێ',aiHistory:'📋 داواکارییەکانم',aiRefresh:'🔄 نوێکردنەوە',aiChannels:'هەڵبژاردنی کەناڵ',aiConfirm:'پێشبینیی داواکاری',aiConfirmNote:'بە پشتڕاستکردنەوە، یەک داواکاریی دروستکردنی دەق بە ڕێکخستن و سەرچاوە پەسەندکراوەکانی ئێستا دەچێتە ڕیز و لە سهمی زیرەکیی دەستکرد کەم دەکرێتەوە. بڵاو ناکرێتەوە.',aiSubmit:'✅ داواکاریی دروستکردن',aiLanguage:'زمان',aiTopic:'بابەت',aiStyle:'شێواز',aiResult:'دۆخی داواکاری',aiEmpty:'هێشتا هیچ داواکارییەک نییە.',aiPending:'لە ڕیزی دروستکردندایە',aiRunning:'لە پرۆسەدایە',aiCompleted:'دروستکردن و پێداچوونەوە تەواو بوو',aiFailed:'دروستکردن سەرنەکەوت؛ هیچ شتێک بڵاو نەکرایەوە',aiUncertain:'ئەنجام نادیارە؛ خۆکارانە دووبارە ناکرێتەوە',aiBlocked:'داواکاری تۆمار نەکرا؛ دۆخی کەناڵ، پلان، پرۆفایل، مۆدێل یان سەرچاوە گۆڕاوە. نوێی بکەرەوە.',aiPrev:'‹ پێشوو',aiNext:'دواتر ›',aiNoResult:'داواکاری نەدۆزرایەوە.',aiPage:'پەڕە'},
 en:{aiHome:'🧠 AI text generation',aiAvailable:'Create a reviewed private draft for your channel; nothing will be published.',aiUnavailable:'AI generation is unavailable. An active subscription, eligible channel, valid model configuration and budget are required. You can still check earlier requests.',aiNew:'✨ New AI draft',aiHistory:'📋 My requests',aiRefresh:'🔄 Refresh',aiChannels:'Choose a channel',aiConfirm:'Request preview',aiConfirmNote:'Confirm to queue one text generation using the current profile and approved sources. It consumes the active AI allowance. Nothing will be published.',aiSubmit:'✅ Request generation',aiLanguage:'Language',aiTopic:'Topic',aiStyle:'Style',aiResult:'Request status',aiEmpty:'No requests yet.',aiPending:'Queued for generation',aiRunning:'Processing',aiCompleted:'Generation and review completed',aiFailed:'Generation failed; nothing published',aiUncertain:'Outcome uncertain; no automatic retry',aiBlocked:'No request created. The channel, subscription, profile, models or sources may have changed. Refresh and check.',aiPrev:'‹ Previous',aiNext:'Next ›',aiNoResult:'Request not found.',aiPage:'Page'},
 ar:{aiHome:'🧠 إنشاء نص بالذكاء الاصطناعي',aiAvailable:'أنشئ مسودة خاصة مراجعة لقناتك؛ لن يتم نشر شيء.',aiUnavailable:'الإنشاء الذكي غير متاح؛ يلزم اشتراك فعال وقناة مؤهلة وإعدادات نماذج وميزانية صالحة. يمكنك متابعة الطلبات السابقة.',aiNew:'✨ مسودة جديدة',aiHistory:'📋 طلباتي',aiRefresh:'🔄 تحديث',aiChannels:'اختر القناة',aiConfirm:'معاينة الطلب',aiConfirmNote:'بالتأكيد سيضاف طلب واحد لإنشاء نص وفق الإعدادات والمصادر المعتمدة الحالية، ويستهلك الحصة الفعالة للذكاء الاصطناعي. لن يتم نشر شيء.',aiSubmit:'✅ طلب الإنشاء',aiLanguage:'اللغة',aiTopic:'الموضوع',aiStyle:'الأسلوب',aiResult:'حالة الطلب',aiEmpty:'لا توجد طلبات بعد.',aiPending:'في طابور الإنشاء',aiRunning:'قيد المعالجة',aiCompleted:'اكتمل الإنشاء والمراجعة',aiFailed:'فشل الإنشاء؛ لم ينشر شيء',aiUncertain:'النتيجة غير مؤكدة؛ لا إعادة تلقائية',aiBlocked:'لم يسجل الطلب؛ ربما تغيرت القناة أو الاشتراك أو الملف أو النماذج أو المصادر. حدث الحالة.',aiPrev:'‹ السابق',aiNext:'التالي ›',aiNoResult:'لم يعثر على الطلب.',aiPage:'صفحة'}
};
export const aiDraftText=(s,k)=>copy[s.locale]?.[k]??copy.en[k];
export const canAIDrafts=store=>['aiDraftOptions','aiDraftPage','aiDraftReview','prepareAIDraft'].every(k=>typeof store[k]==='function');
export function clearAIDrafts(s){for(const k of ['aiOptions','aiSelected','aiRequestId','aiHistory','aiOffset','aiHasNext','aiChannelOffset','aiResult','aiTextPage'])delete s[k];}
const stateKey={pending:'aiPending',running:'aiRunning',completed:'aiCompleted',failed:'aiFailed',uncertain:'aiUncertain'};
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const validOption=x=>x&&typeof x.channelId==='string'&&/^-[1-9][0-9]{0,19}$/.test(x.channelId)&&validId(x.subscriptionId)&&Number.isSafeInteger(x.profileRevision)&&Number.isSafeInteger(x.runtimeRevision);
const validStatus=x=>x&&validId(x.requestId)&&Object.hasOwn(stateKey,x.state);
export async function openAIDrafts(s,store,id){
 clearAIDrafts(s);delete s.section;delete s.sectionText;
 s.aiOptions=(await store.aiDraftOptions(id)??[]).filter(validOption).slice(0,100);
 s.stage='aiHome';return '';
}
async function history(s,store,id,offset=0){
 if(!Number.isSafeInteger(offset)||offset<0||offset>96||offset%8!==0)offset=0;
 let page=await store.aiDraftPage(id,offset);
 if(offset&&!page?.items?.length){offset=0;page=await store.aiDraftPage(id,0);}
 s.aiHistory=(page?.items??[]).filter(validStatus).slice(0,8);s.aiOffset=offset;
 s.aiHasNext=page?.hasNext===true&&offset<96&&s.aiHistory.length===8;s.stage='aiHistory';return '';
}
async function result(s,store,id,requestId,reset=true){
 const r=await store.aiDraftReview(id,requestId);
 if(!validStatus(r)||r.requestId!==requestId){await openAIDrafts(s,store,id);return 'aiNoResult';}
 s.aiResult=r;if(reset)s.aiTextPage=0;s.stage='aiResult';return '';
}
export function aiDraftPanel(s,b){
 const label=k=>aiDraftText(s,k),btn=(a,k)=>b(a,label(k)),status=r=>label(stateKey[r.state]??'aiNoResult');
 if(s.stage==='aiHome'){
  const a=[];if(s.aiOptions?.length)a.push([btn('ai-new','aiNew')]);a.push([btn('ai-history','aiHistory')],[btn('ai-refresh','aiRefresh')]);
  return {title:'aiHome',extra:label(s.aiOptions?.length?'aiAvailable':'aiUnavailable'),a};
 }
 if(s.stage==='aiChannels'){
  const offset=s.aiChannelOffset??0,items=s.aiOptions??[],a=items.slice(offset,offset+8).map((r,i)=>[b('ai-channel:'+i,clipUtf16(r.title,65))]),nav=[];
  if(offset>0)nav.push(btn('ai-prev-channel','aiPrev'));if(offset+8<items.length)nav.push(btn('ai-next-channel','aiNext'));if(nav.length)a.push(nav);
  return {title:'aiChannels',extra:label('aiPage')+' '+(offset/8+1),a};
 }
 if(s.stage==='aiConfirm'){
  const r=s.aiSelected;if(!validOption(r))return {title:'aiConfirm',extra:label('aiBlocked'),a:[]};
  return {title:'aiConfirm',extra:[r.title,r.channelId,label('aiLanguage')+': '+r.language,label('aiTopic')+': '+r.topic,label('aiStyle')+': '+r.style,label('aiConfirmNote')].join('\n'),a:[[btn('ai-confirm','aiSubmit')]]};
 }
 if(s.stage==='aiHistory'){
  const items=s.aiHistory??[],a=items.map((r,i)=>[b('ai-item:'+i,clipUtf16(r.title,20)+' · '+status(r))]),nav=[];
  if(s.aiOffset>0)nav.push(btn('ai-prev-history','aiPrev'));if(s.aiHasNext)nav.push(btn('ai-next-history','aiNext'));if(nav.length)a.push(nav);a.push([btn('ai-history-refresh','aiRefresh')]);
  return {title:'aiHistory',extra:items.length?label('aiPage')+' '+((s.aiOffset??0)/8+1):label('aiEmpty'),a};
 }
 const r=s.aiResult;if(!validStatus(r))return {title:'aiResult',extra:label('aiNoResult'),a:[]};
 const parts=r.body?splitSupportText(r.body):[],page=Math.max(0,Math.min(s.aiTextPage??0,parts.length-1)),nav=[],a=[];
 if(page>0)nav.push(btn('ai-prev-text','aiPrev'));if(page+1<parts.length)nav.push(btn('ai-next-text','aiNext'));if(nav.length)a.push(nav);
 a.push([btn('ai-result-refresh','aiRefresh')]);
 return {title:'aiResult',extra:[r.title,r.channelId,status(r),r.createdAt?.slice(0,16).replace('T',' ')+' UTC',r.requestId,parts.length?label('aiPage')+' '+(page+1)+' / '+parts.length:'',parts[page]].filter(Boolean).join('\n\n'),a};
}
export async function handleAIDraftAction({s,store,id,action,check}){
 if(!['aiHome','aiChannels','aiConfirm','aiHistory','aiResult'].includes(s.stage))return null;
 if(!canAIDrafts(store)){clearAIDrafts(s);s.stage='content';return 'unavailable';}
 if(action==='back'){
  if(s.stage==='aiHome'){clearAIDrafts(s);s.stage='content';return '';}
  if(s.stage==='aiConfirm'){delete s.aiSelected;delete s.aiRequestId;s.stage='aiChannels';return '';}
  return openAIDrafts(s,store,id);
 }
 if(s.stage==='aiHome'){
  if(action==='ai-refresh')return openAIDrafts(s,store,id);
  if(action==='ai-history')return history(s,store,id);
  if(action==='ai-new'&&s.aiOptions?.length){s.stage='aiChannels';s.aiChannelOffset=0;return '';}
 }
 if(s.stage==='aiChannels'){
  const offset=s.aiChannelOffset??0;
  if(action==='ai-prev-channel'&&offset>0){s.aiChannelOffset=offset-8;return '';}
  if(action==='ai-next-channel'&&offset+8<s.aiOptions?.length){s.aiChannelOffset=offset+8;return '';}
  if(/^ai-channel:[0-7]$/.test(action??'')){
   const r=s.aiOptions?.[offset+Number(action.slice(11))];if(!validOption(r))return 'badInput';
   s.aiSelected=r;s.aiRequestId='bot-'+randomUUID();s.stage='aiConfirm';return '';
  }
 }
 if(s.stage==='aiConfirm'&&action==='ai-confirm'){
  const r=s.aiSelected,requestId=s.aiRequestId;
  if(!validOption(r)||!validId(requestId))return 'badInput';
  if((await check(r.channelId))?.id!==r.channelId)return 'permission';
  const saved=await store.prepareAIDraft(id,r,requestId);
  if(!saved?.ok){await openAIDrafts(s,store,id);return 'aiBlocked';}
  return result(s,store,id,requestId);
 }
 if(s.stage==='aiHistory'){
  const offset=s.aiOffset??0;
  if(action==='ai-prev-history'&&offset>0)return history(s,store,id,offset-8);
  if(action==='ai-next-history'&&s.aiHasNext)return history(s,store,id,offset+8);
  if(action==='ai-history-refresh')return history(s,store,id,offset);
  if(/^ai-item:[0-7]$/.test(action??'')){
   const r=s.aiHistory?.[Number(action.slice(8))];return validStatus(r)?result(s,store,id,r.requestId):'badInput';
  }
 }
 if(s.stage==='aiResult'&&validStatus(s.aiResult)){
  if(action==='ai-result-refresh')return result(s,store,id,s.aiResult.requestId,false);
  const page=s.aiTextPage??0,parts=s.aiResult.body?splitSupportText(s.aiResult.body):[];
  if(action==='ai-prev-text'&&page>0){s.aiTextPage=page-1;return '';}
  if(action==='ai-next-text'&&page+1<parts.length){s.aiTextPage=page+1;return '';}
 }
 return 'badInput';
}
