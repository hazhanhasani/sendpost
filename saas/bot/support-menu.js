import {supportPageSize,supportMaxOffset,validSupportOffset} from '../support/pagination.js';
export {supportPageSize,supportMaxOffset,validSupportOffset} from '../support/pagination.js';
const copy={
 fa:{supportIntro:'تیکت موردنظر را انتخاب کنید تا گفتگو و پاسخ پشتیبانی را ببینید.',supportEmpty:'هنوز تیکتی ثبت نشده است.',supportThread:'🎫 گفتگوی پشتیبانی',supportReplyInput:'✍️ نوشتن پاسخ',supportReplyReview:'پیش‌نمایش پاسخ',supportReply:'✍️ پاسخ به تیکت',supportConfirm:'✅ ارسال پاسخ',supportPrompt:'پاسخ خود را در یک پیام تا ۲۰۰۰ نویسه بنویسید. رمز عبور، کد تأیید و اطلاعات پرداخت نفرستید.',supportSent:'پاسخ شما ثبت شد.',supportConflict:'پاسخ ثبت نشد؛ ممکن است تیکت بسته شده یا تغییر کرده باشد.',supportUnavailable:'تیکت در دسترس نیست؛ فهرست را دوباره بررسی کنید.',supportTruncated:'بخشی از متن در پیش‌نمایش نمایش داده شده است؛ تمام متن نوشته‌شده ارسال می‌شود.',supportClosed:'بسته',supportOpen:'باز',supportCustomer:'مشتری',supportStaff:'پشتیبانی',supportPage:'صفحه',supportPrevious:'‹ قبلی',supportNext:'بعدی ›',supportRefresh:'🔄 تازه‌سازی',supportPart:'بخش',supportNoMessage:'هنوز پیامی در این تیکت وجود ندارد.'},
 ckb:{supportIntro:'تیکەتێک هەڵبژێرە بۆ بینینی گفتوگۆ و وەڵامی پشتگیری.',supportEmpty:'هێشتا هیچ تیکەتێک تۆمار نەکراوە.',supportThread:'🎫 گفتوگۆی پشتگیری',supportReplyInput:'✍️ نووسینی وەڵام',supportReplyReview:'پێشبینیی وەڵام',supportReply:'✍️ وەڵامدانەوەی تیکەت',supportConfirm:'✅ ناردنی وەڵام',supportPrompt:'وەڵامەکەت لە یەک پەیامدا تا ٢٠٠٠ پیت بنووسە. وشەی نهێنی و کۆدی پشتڕاستکردنەوە و زانیاریی پارەدان مەنووسە.',supportSent:'وەڵامەکەت تۆمار کرا.',supportConflict:'وەڵام تۆمار نەکرا؛ لەوانەیە تیکەت داخراوە یان گۆڕاوە.',supportUnavailable:'تیکەت بەردەست نییە؛ لیستەکە بپشکنەوە.',supportTruncated:'بەشێک لە دەقەکە لە پێشبینیدا پیشان دراوە؛ هەموو دەقەکە دەنێردرێت.',supportClosed:'داخراو',supportOpen:'کراوە',supportCustomer:'کڕیار',supportStaff:'پشتگیری',supportPage:'پەڕە',supportPrevious:'‹ پێشوو',supportNext:'دواتر ›',supportRefresh:'🔄 نوێکردنەوە',supportPart:'بەش',supportNoMessage:'هێشتا هیچ پەیامێک لەم تیکەتەدا نییە.'},
 en:{supportIntro:'Select a ticket to read the conversation and reply to support.',supportEmpty:'No tickets yet.',supportThread:'🎫 Support conversation',supportReplyInput:'✍️ Write a reply',supportReplyReview:'Review reply',supportReply:'✍️ Reply to ticket',supportConfirm:'✅ Send reply',supportPrompt:'Write one message up to 2,000 characters. Do not send passwords, verification codes or payment details.',supportSent:'Your reply was recorded.',supportConflict:'Reply not recorded. The ticket may have closed or changed.',supportUnavailable:'Ticket unavailable. Check your refreshed list.',supportTruncated:'Only part of the text is displayed here; your complete message will be sent.',supportClosed:'Closed',supportOpen:'Open',supportCustomer:'Customer',supportStaff:'Support',supportPage:'Page',supportPrevious:'‹ Previous',supportNext:'Next ›',supportRefresh:'🔄 Refresh',supportPart:'Part',supportNoMessage:'This ticket has no messages yet.'},
 ar:{supportIntro:'اختر تذكرة لقراءة المحادثة والرد على الدعم.',supportEmpty:'لا توجد تذاكر بعد.',supportThread:'🎫 محادثة الدعم',supportReplyInput:'✍️ كتابة رد',supportReplyReview:'معاينة الرد',supportReply:'✍️ الرد على التذكرة',supportConfirm:'✅ إرسال الرد',supportPrompt:'اكتب ردًا في رسالة واحدة حتى ٢٠٠٠ حرف. لا ترسل كلمات المرور أو رموز التحقق أو بيانات الدفع.',supportSent:'تم تسجيل ردّك.',supportConflict:'لم يُسجَّل الرد. ربما أُغلقت التذكرة أو تغيّرت.',supportUnavailable:'التذكرة غير متاحة. راجع القائمة المحدّثة.',supportTruncated:'تظهر معاينة لجزء من النص؛ ستُرسل الرسالة كاملة.',supportClosed:'مغلقة',supportOpen:'مفتوحة',supportCustomer:'العميل',supportStaff:'الدعم',supportPage:'صفحة',supportPrevious:'‹ السابق',supportNext:'التالي ›',supportRefresh:'🔄 تحديث',supportPart:'جزء',supportNoMessage:'لا توجد رسائل في التذكرة بعد.'}
};
export const supportText=(s,k)=>copy[s.locale]?.[k]??copy.en[k];
export const validTicketId=x=>typeof x==='string'&&x===x.trim()&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const forbidden=/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u;
const display=x=>typeof x==='string'?x.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,' '):'';
export function supportReplyText(x){
 if(typeof x!=='string')return null;const t=x.trim().normalize('NFC');
 return t&&!t.startsWith('/')&&Array.from(t).length<=2000&&Buffer.byteLength(t)<=8000&&!forbidden.test(t)?t:null;
}
export function normalizeSupportTicket(r){
 if(!r||!validTicketId(r.id)||!['open','closed'].includes(r.state)||typeof r.subject!=='string')return null;
 return {ticketId:r.id,state:r.state,subject:Array.from(display(r.subject)).slice(0,160).join('')};
}
// Keep each Telegram message safely below the existing 3900 UTF-16 screen
// bound without truncating the conversation or splitting surrogate pairs.
export function splitSupportText(text,max=2600){
 if(!Number.isSafeInteger(max)||max<2)throw Error('invalid_support_chunk');
 const chunks=[];let chunk='';
 for(const char of display(text)){if(chunk.length+char.length>max){chunks.push(chunk);chunk='';}chunk+=char;}
 if(chunk)chunks.push(chunk);return chunks;
}
export function normalizeSupportThread(raw,page=null){
 const ticket=normalizeSupportTicket(raw?.ticket);
 if(raw?.ok!==true||!ticket||!Array.isArray(raw.items)||page!==null&&(!Number.isSafeInteger(page)||page<0||page>200))return null;
 const pages=[];
 for(const m of raw.items.slice(0,100)){
  if(!['customer','admin'].includes(m?.author_kind)||typeof m.body!=='string'||Array.from(m.body).length>2000)continue;
  const when=typeof m.created_at==='string'||m.created_at instanceof Date?+new Date(m.created_at):NaN;if(!Number.isFinite(when))continue;
  const chunks=splitSupportText(m.body);
  chunks.forEach((text,i)=>pages.push({authorKind:m.author_kind,text,createdAt:new Date(when).toISOString(),part:i+1,parts:chunks.length}));
 }
 const index=pages.length?Math.min(page??pages.length-1,pages.length-1):0;
 return {ok:true,ticket,page:index,pageCount:pages.length,message:pages[index]??null};
}
export function clearSupport(s){for(const key of ['supportOptions','supportOffset','supportHasNext','supportCurrent','supportReplyDraft'])delete s[key];}
export const canThreadSupport=store=>typeof store?.supportPage==='function'&&typeof store.supportThread==='function'&&typeof store.replyTicket==='function';
const validOption=r=>!!r&&validTicketId(r.ticketId)&&['open','closed'].includes(r.state)&&typeof r.subject==='string';
export async function openSupport(s,store,userId,offset=0){
 if(!validSupportOffset(offset))offset=0;
 let page=await store.supportPage(userId,offset);
 if(offset&&Array.isArray(page?.items)&&!page.items.length){offset=0;page=await store.supportPage(userId,offset);}
 clearSupport(s);delete s.sectionText;s.stage='support';s.supportOffset=offset;s.contactAvailable=!!store.contact;
 s.supportOptions=(Array.isArray(page?.items)?page.items:[]).filter(validOption).slice(0,supportPageSize);
 s.supportHasNext=page?.hasNext===true&&offset<supportMaxOffset&&s.supportOptions.length===supportPageSize;
 return '';
}
async function openThread(s,store,userId,ticketId,page=null){
 const row=validTicketId(ticketId)?await store.supportThread(userId,ticketId,page):null;
 if(row?.ok!==true||!validOption(row.ticket)||row.ticket.ticketId!==ticketId){await openSupport(s,store,userId,s.supportOffset??0);return 'supportUnavailable';}
 s.supportCurrent=row;s.stage='supportThread';delete s.supportReplyDraft;return '';
}
const status=(s,r)=>supportText(s,r.state==='closed'?'supportClosed':'supportOpen');
const number=(s,n)=>new Intl.NumberFormat(s.locale).format(n);
const date=(s,x)=>{try{return new Intl.DateTimeFormat(s.locale==='fa'?'fa-IR':s.locale,{dateStyle:'short',timeStyle:'short',timeZone:'UTC'}).format(new Date(x))+' UTC'}catch{return ''}};
export function supportPanel(s,b,contactLabel){
 if(s.stage==='support'){
  const items=Array.isArray(s.supportOptions)&&s.supportOptions.every(validOption)?s.supportOptions.slice(0,supportPageSize):[],offset=validSupportOffset(s.supportOffset)?s.supportOffset:0;
  const a=items.map((r,i)=>[b('support-ticket:'+i,(r.state==='open'?'🟢 ':'⚫ ')+status(s,r)+' · '+(splitSupportText(r.subject,52)[0]??''))]);
  const nav=[];if(offset>0)nav.push(b('support-list-prev',supportText(s,'supportPrevious')));if(s.supportHasNext)nav.push(b('support-list-next',supportText(s,'supportNext')));if(nav.length)a.push(nav);
  if(s.contactAvailable)a.push([b('contact',contactLabel)]);a.push([b('support-refresh',supportText(s,'supportRefresh'))]);
  return {title:'support',extra:items.length?supportText(s,'supportIntro')+'\n'+supportText(s,'supportPage')+' '+number(s,offset/supportPageSize+1):supportText(s,'supportEmpty'),a};
 }
 const row=s.supportCurrent,ticket=row?.ticket;
 if(!validOption(ticket))return {title:'supportThread',extra:supportText(s,'supportUnavailable'),a:[]};
 const head=ticket.subject+' · '+status(s,ticket);
 if(s.stage==='supportReplyInput')return {title:'supportReplyInput',extra:head+'\n\n'+supportText(s,'supportPrompt'),a:[]};
 if(s.stage==='supportReplyReview'){
  const draft=supportReplyText(s.supportReplyDraft);if(!draft)return {title:'supportReplyReview',extra:supportText(s,'supportConflict'),a:[]};
  const chunks=splitSupportText(draft);
  return {title:'supportReplyReview',extra:[head,chunks[0],chunks.length>1?supportText(s,'supportTruncated'):''].filter(Boolean).join('\n\n'),a:[[b('support-confirm',supportText(s,'supportConfirm'))]]};
 }
 const m=row.message,a=[],nav=[];
 if(row.page>0)nav.push(b('support-prev',supportText(s,'supportPrevious')));if(row.page+1<row.pageCount)nav.push(b('support-next',supportText(s,'supportNext')));if(nav.length)a.push(nav);
 if(ticket.state==='open')a.push([b('support-reply',supportText(s,'supportReply'))]);
 a.push([b('support-thread-refresh',supportText(s,'supportRefresh'))]);
 const body=m?[supportText(s,m.authorKind==='admin'?'supportStaff':'supportCustomer')+' · '+date(s,m.createdAt),m.parts>1?supportText(s,'supportPart')+' '+number(s,m.part)+'/'+number(s,m.parts):'',m.text,supportText(s,'supportPage')+' '+number(s,row.page+1)+'/'+number(s,row.pageCount)]:[supportText(s,'supportNoMessage')];
 return {title:'supportThread',extra:[head,...body].filter(Boolean).join('\n\n'),a};
}
export async function handleSupportAction({s,store,userId,action,message}){
 if(s.stage==='support'&&!Array.isArray(s.supportOptions)||!['support','supportThread','supportReplyInput','supportReplyReview'].includes(s.stage))return null;
 if(!canThreadSupport(store)){clearSupport(s);s.stage='home';return 'unavailable';}
 if(s.stage==='support'){
  if(action==='back'||action==='contact')return null;const offset=s.supportOffset??0;
  if(action==='support-refresh')return openSupport(s,store,userId,offset);
  if(action==='support-list-prev'&&offset>0)return openSupport(s,store,userId,offset-supportPageSize);
  if(action==='support-list-next'&&s.supportHasNext&&offset<supportMaxOffset)return openSupport(s,store,userId,offset+supportPageSize);
  if(typeof action==='string'&&/^support-ticket:[0-7]$/.test(action)){
   const r=s.supportOptions[Number(action.slice('support-ticket:'.length))];return validOption(r)?openThread(s,store,userId,r.ticketId):'badInput';
  }
  return 'badInput';
 }
 const row=s.supportCurrent,ticket=row?.ticket;
 if(!validOption(ticket)){await openSupport(s,store,userId,s.supportOffset??0);return 'supportUnavailable';}
 if(s.stage==='supportThread'){
  if(action==='back')return openSupport(s,store,userId,s.supportOffset??0);
  if(action==='support-thread-refresh')return openThread(s,store,userId,ticket.ticketId);
  if(action==='support-prev'&&row.page>0)return openThread(s,store,userId,ticket.ticketId,row.page-1);
  if(action==='support-next'&&row.page+1<row.pageCount)return openThread(s,store,userId,ticket.ticketId,row.page+1);
  if(action==='support-reply'&&ticket.state==='open'){s.stage='supportReplyInput';return '';}
  return 'badInput';
 }
 if(s.stage==='supportReplyInput'){
  if(action==='back')return openThread(s,store,userId,ticket.ticketId);
  if(action)return 'badInput';
  const text=supportReplyText(message?.text);if(!text)return 'badInput';
  s.supportReplyDraft=text;s.stage='supportReplyReview';return '';
 }
 if(action==='back'){delete s.supportReplyDraft;s.stage='supportReplyInput';return '';}
 if(action==='support-confirm'){
  const text=supportReplyText(s.supportReplyDraft);if(!text)return 'badInput';
  const sent=await store.replyTicket(userId,ticket.ticketId,text);
  const recorded=sent?.ok===true&&validTicketId(sent.messageId);
  await openThread(s,store,userId,ticket.ticketId);
  return recorded?'supportSent':'supportConflict';
 }
 return 'badInput';
}
