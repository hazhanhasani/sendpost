import {normalizeSourceReference} from '../sources/references.js';
import {parseSupplied} from '../sources/parser.js';

const directKinds=new Set(['telegram','file','custom']);
const rights=new Set(['owner_provided','permission_granted','license_verified']);
const secret=/(?:bearer\s+|(?:api[_ -]?key|token|secret|password|credential|authorization)\s*[:=]|(?:sk|blu_live|blu_test)[-_][A-Za-z0-9_-]{12,}|\b[0-9]{6,12}:[A-Za-z0-9_-]{20,})/i;
export function sourceSampleText(value,max=1200){
 if(typeof value!=='string'||value.length>max||/[<>]|&(?:[a-zA-Z]{2,12}|#\d{1,7}|#x[0-9a-fA-F]{1,6});/.test(value)||
 /[\p{Cc}\u202a-\u202e\u2066-\u2069\uD800-\uDFFF]/u.test(value.replace(/[\n\r\t]/g,''))||secret.test(value))return null;
 for(const raw of value.match(/https?:\/\/[^\s]+/gi)??[]){try{const u=new URL(raw);if(u.username||u.password||u.search||u.hash)return null;}catch{return null;}}
 return value.replace(/\s+/gu,' ').trim()||null;
}
export function sourceSampleGrant(r,now=Date.now()){
 if(!r||r.state!=='approved'||!directKinds.has(r.kind)||!rights.has(r.rights)||r.enabled!==true||
 !Number.isSafeInteger(r.revision)||r.revision<1||!Number.isSafeInteger(r.maxAgeHours)||r.maxAgeHours<1||r.maxAgeHours>720||
 typeof r.expiresAt!=='string'||Date.parse(r.expiresAt)<=now||!Number.isFinite(Date.parse(r.expiresAt)))return null;
 try{if(normalizeSourceReference(r.kind,r.uri)!==r.uri)return null;}catch{return null;}
 return {kind:r.kind,uri:r.uri,rights:r.rights,revision:r.revision,expiresAt:r.expiresAt,maxAgeHours:r.maxAgeHours};
}
// Accept exact Gregorian UTC minutes, including localized decimal digits.
export function sourceSampleDate(value,maxAgeHours,now=Date.now()){
 if(typeof value!=='string'||!Number.isSafeInteger(maxAgeHours)||maxAgeHours<1||maxAgeHours>720)return null;
 const text=value.trim().replace(/[۰-۹٠-٩]/g,x=>String(x.charCodeAt(0)-(x.charCodeAt(0)>=0x6f0?0x6f0:0x660)));
 if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text))return null;
 const iso=text.replace(' ','T')+':00.000Z',time=Date.parse(iso);
 return Number.isFinite(time)&&time>=now-maxAgeHours*3600000&&time<=now&&new Date(time).toISOString()===iso?iso:null;
}
export function sourceSampleRequest(selected,draft,now=Date.now()){
 const g=selected?.sampleGrant;
 if(!g||!sourceSampleGrant({...g,state:selected.state,enabled:true},now)||selected.kind!==g.kind||selected.reference!==g.uri||
 typeof selected.sourceId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(selected.sourceId)||!/^\-100\d{1,13}$/.test(selected.channelId??''))return null;
 const text=sourceSampleText(draft?.text),attribution=sourceSampleText(draft?.attribution,200);
 if(!text||!attribution||text!==draft.text||attribution!==draft.attribution||typeof draft.publishedAt!=='string'||
 sourceSampleDate(draft.publishedAt.slice(0,16).replace('T',' '),g.maxAgeHours,now)!==draft.publishedAt)return null;
 try{
  const sample=parseSupplied({text,attribution,publishedAt:draft.publishedAt,reference:g.uri,contentType:'text/plain',time:now,maxAgeHours:g.maxAgeHours});
  if(sample.freshness!=='fresh'||sample.summary!==text||sample.attribution!==attribution)return null;
 }catch{return null;}
 return {channelId:selected.channelId,sourceId:selected.sourceId,text,attribution,publishedAt:draft.publishedAt,contentType:'text/plain',expectedRevision:g.revision,expectedGrant:g,requireSubscription:true,requireFresh:true};
}
export const sampleStages=['srcSampleText','srcSampleDate','srcSampleCredit','srcSampleReview'];
const copy={
 fa:{srcSampleStart:'📝 ثبت نمونهٔ متنی',srcSampleText:'متن متعلق به خودتان یا دارای مجوز را در یک پیام (حداکثر ۱۲۰۰ نویسه) بفرستید. اطلاعات خصوصی یا رمز نفرستید.',srcSampleDate:'زمان واقعی انتشار نمونه را به میلادی و UTC وارد کنید؛ قالب YYYY-MM-DD HH:mm',srcSampleCredit:'نام صاحب اثر یا انتساب لازم را وارد کنید (حداکثر ۲۰۰ نویسه).',srcSampleReview:'پیش‌نمایش نمونهٔ منبع',srcSampleConfirm:'✅ تأیید و ذخیرهٔ نمونه',srcSampleHint:'با تأیید، حق استفاده از متن و صحت زمان آن را اعلام می‌کنید. فقط نمونه ذخیره می‌شود؛ هیچ پستی منتشر نمی‌شود.',srcSampleSaved:'نمونهٔ متنی ذخیره شد؛ هیچ پستی منتشر نشد.',srcSampleDuplicate:'این نمونه قبلاً ذخیره شده است.',srcSampleFull:'ظرفیت نمونه‌های منبع تکمیل است.'},
 ckb:{srcSampleStart:'📝 تۆمارکردنی نموونەی دەقی',srcSampleText:'دەقێکی خۆت یان دەقێکی مۆڵەتپێدراو لە یەک پەیامدا بنێرە (تا ١٢٠٠ پیت). زانیاریی تایبەت و وشەی نهێنی مەبنێرە.',srcSampleDate:'کاتی ڕاستەقینەی بڵاوکردنەوە بە زایینی و UTC بنووسە؛ YYYY-MM-DD HH:mm',srcSampleCredit:'ناوی خاوەنی بەرهەم یان سەرچاوەی پێویست بنووسە (تا ٢٠٠ پیت).',srcSampleReview:'پێشبینیی نموونەی سەرچاوە',srcSampleConfirm:'✅ پشتڕاستکردنەوە و پاشەکەوتکردن',srcSampleHint:'بە پشتڕاستکردنەوە مافی بەکارهێنانی دەق و ڕاستیی کاتەکە ڕادەگەیەنیت. تەنها نموونە پاشەکەوت دەکرێت؛ پۆست بڵاو ناکرێتەوە.',srcSampleSaved:'نموونەی دەق پاشەکەوت کرا؛ پۆست بڵاو نەکرایەوە.',srcSampleDuplicate:'ئەم نموونەیە پێشتر پاشەکەوت کراوە.',srcSampleFull:'سنووری نموونەکانی سەرچاوە پڕ بووە.'},
 en:{srcSampleStart:'📝 Add a text sample',srcSampleText:'Send a single excerpt you own or may reuse (up to 1,200 characters). Do not send private information or credentials.',srcSampleDate:'Enter the actual Gregorian publication time in UTC: YYYY-MM-DD HH:mm',srcSampleCredit:'Enter the creator or required attribution (up to 200 characters).',srcSampleReview:'Source sample preview',srcSampleConfirm:'✅ Confirm and save sample',srcSampleHint:'Confirm that you have reuse rights and the date is accurate. Only the sample is stored; nothing is published.',srcSampleSaved:'Text sample saved; nothing was published.',srcSampleDuplicate:'This sample was already stored.',srcSampleFull:'The sample capacity for this source is full.'},
 ar:{srcSampleStart:'📝 إضافة عينة نصية',srcSampleText:'أرسل مقتطفًا واحدًا تملكه أو لديك إذن باستخدامه (حتى ١٢٠٠ حرف). لا ترسل معلومات خاصة أو أسرارًا.',srcSampleDate:'أدخل وقت النشر الميلادي الفعلي بتوقيت UTC: YYYY-MM-DD HH:mm',srcSampleCredit:'أدخل اسم صاحب العمل أو النسبة اللازمة (حتى ٢٠٠ حرف).',srcSampleReview:'معاينة عينة المصدر',srcSampleConfirm:'✅ تأكيد وحفظ العينة',srcSampleHint:'بالتأكيد تقر بحق إعادة الاستخدام وصحة التاريخ. تحفظ العينة فقط دون نشر.',srcSampleSaved:'حفظت العينة النصية دون نشر.',srcSampleDuplicate:'هذه العينة محفوظة بالفعل.',srcSampleFull:'بلغ المصدر الحد الأقصى للعينات.'}
};
export const sampleText=(s,k)=>copy[s.locale]?.[k]??copy.en[k];
