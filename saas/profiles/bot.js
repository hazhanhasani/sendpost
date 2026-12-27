import {profileArabic,labelFor} from '../bot/arabic.js';
import {defaultContentProfile,normalizeContentLanguage,normalizeProfileLabel,validateContentProfile,emojiPolicies} from './policy.js';

const fields=['language','topic','style','tone','maxLength','emojiPolicy','emojis','hashtags','signature','types','restrictions'];
const profileStages=new Set(['profileChannels','profileEdit','profileField']);
const copy={
 ar:profileArabic,
 en:{profiles:'🎨 Content profile',profileChannels:'Choose a verified channel with an active subscription.',profileEdit:'Edit content settings, then save. No post is published.',profileField:'Choose or enter a value.',profileSave:'✅ Save changes',profileReload:'Reload saved settings',profileConflict:'Settings changed elsewhere. Reload before saving.',profileSaved:'Content settings saved.',profileClear:'Clear',profileLanguage:'Language / locale code (e.g. es-ES)',language:'Language',topic:'Topic',style:'Writing style',tone:'Tone',maxLength:'Text length',emojiPolicy:'Emoji policy',emojis:'Preferred emojis',hashtags:'Hashtags',signature:'Signature',types:'Post types',restrictions:'Content restrictions',none:'None',minimal:'Minimal',balanced:'Balanced',expressive:'Expressive',fieldMaxLength:'Enter minimum and maximum character counts separated by a space, e.g. 20 250.',fieldEmojis:'Enter up to 12 emojis separated by spaces or commas, or clear them.',fieldHashtags:'Enter up to 8 hashtags separated by spaces or commas.',fieldSignature:'Enter a plain signature up to 160 characters, or clear it.',fieldTypes:'Choose one post type or enter several allowed codes separated by commas.',fieldRestrictions:'Enter short content restrictions separated by commas.'},
 fa:{profiles:'🎨 پروفایل محتوا',profileChannels:'کانال تأییدشده دارای اشتراک فعال را انتخاب کنید.',profileEdit:'تنظیمات محتوا را ویرایش و سپس ذخیره کنید. هیچ پستی منتشر نمی‌شود.',profileField:'یک مقدار انتخاب کنید یا بنویسید.',profileSave:'✅ ذخیره تغییرات',profileReload:'بارگیری تنظیمات ذخیره‌شده',profileConflict:'تنظیمات تغییر کرده است. قبل از ذخیره دوباره بارگیری کنید.',profileSaved:'تنظیمات محتوا ذخیره شد.',profileClear:'پاک کردن',profileLanguage:'کد زبان (مانند es-ES)',language:'زبان',topic:'موضوع',style:'سبک نگارش',tone:'لحن',maxLength:'طول متن',emojiPolicy:'سبک ایموجی',emojis:'ایموجی‌های دلخواه',hashtags:'هشتگ‌ها',signature:'امضا',types:'نوع پست‌ها',restrictions:'محدودیت‌های محتوا',none:'بدون ایموجی',minimal:'کم',balanced:'متعادل',expressive:'زیاد',fieldMaxLength:'حداقل و حداکثر تعداد نویسه را با فاصله وارد کنید؛ مثلاً ۲۰ ۲۵۰.',fieldEmojis:'حداکثر ۱۲ ایموجی دلخواه را با فاصله یا ویرگول وارد کنید.',fieldHashtags:'حداکثر ۸ هشتگ را با فاصله یا ویرگول وارد کنید.',fieldSignature:'امضای متنی حداکثر ۱۶۰ نویسه وارد کنید یا آن را پاک کنید.',fieldTypes:'یک نوع را انتخاب کنید یا چند کد مجاز را با ویرگول وارد کنید.',fieldRestrictions:'محدودیت‌های کوتاه محتوا را با ویرگول جدا کنید.'},
 ckb:{profiles:'🎨 پڕۆفایلی ناوەڕۆک',profileChannels:'کەناڵێکی پشتڕاستکراوە بە بەشداریکردنی چالاک هەڵبژێرە.',profileEdit:'ڕێکخستنەکانی ناوەڕۆک بگۆڕە و پاشەکەوتی بکە. هیچ پۆستێک بڵاو ناکرێتەوە.',profileField:'بەهاکە هەڵبژێرە یان بینووسە.',profileSave:'✅ پاشەکەوتکردن',profileReload:'بارکردنەوەی ڕێکخستنەکان',profileConflict:'ڕێکخستنەکان گۆڕاون؛ پێش پاشەکەوتکردن بارکردنەوە بکە.',profileSaved:'ڕێکخستنەکانی ناوەڕۆک پاشەکەوت کران.',profileClear:'سڕینەوە',profileLanguage:'کۆدی زمان (وەک es-ES)',language:'زمان',topic:'بابەت',style:'شێوازی نووسین',tone:'لحن',maxLength:'درێژیی دەق',emojiPolicy:'شێوازی ئیمۆجی',emojis:'ئیمۆجیی دڵخواز',hashtags:'هاشتاگەکان',signature:'واژۆ',types:'جۆری پۆستەکان',restrictions:'سنوورەکانی ناوەڕۆک',none:'بێ ئیمۆجی',minimal:'کەم',balanced:'مامناوەند',expressive:'زۆر',fieldMaxLength:'کەمترین و زۆرترین ژمارەی پیت بە بۆشایی جیا بکەرەوە، بۆ نموونە ٢٠ ٢٥٠.',fieldEmojis:'تا ١٢ ئیمۆجی بە بۆشایی یان کۆما جیا بکەرەوە.',fieldHashtags:'تا ٨ هاشتاگ بە بۆشایی یان کۆما جیا بکەرەوە.',fieldSignature:'واژۆیەکی دەقی تا ١٦٠ پیت بنووسە یان بیسڕەوە.',fieldTypes:'جۆرێک هەڵبژێرە یان چەند کۆدێکی ڕێگەپێدراو بە کۆما جیا بکەرەوە.',fieldRestrictions:'سنوورە کورتی ناوەڕۆک بە کۆما جیا بکەرەوە.'}
};
export const profileText=(locale,k)=>copy[locale]?.[k]??copy.en[k];
const txt=(s,k)=>profileText(s.locale,k)??k;
const list=x=>x.split(/[\s,،]+/u).filter(Boolean);
const phrases=x=>x.split(/[,،]+/u).map(v=>v.trim()).filter(Boolean);
const digits=x=>x.replace(/[۰-۹٠-٩]/g,y=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(y)>=0?'۰۱۲۳۴۵۶۷۸۹'.indexOf(y):'٠١٢٣٤٥٦٧٨٩'.indexOf(y)));
const safeChannel=x=>typeof x==='string'&&/^-100\d{1,13}$/.test(x);
export function profilePanel(s,b,rows,choices){
 const edit=s.editingProfile,p=edit?.profile;
 if(s.stage==='profileChannels'){
  const all=s.profileChannels??[],page=s.profilePage??0,offset=page*6;
  const a=all.slice(offset,offset+6).map((ch,i)=>[b('profileChoose:'+(offset+i),ch.title||ch.channelId)]);
  if(page>0)a.push([b('profilePrev','‹')]);if(offset+6<all.length)a.push([b('profileNext','›')]);
  return {title:'profileChannels',a,extra:''};
 }
 if(s.stage==='profileEdit'&&p){
  const summary=[edit.title,txt(s,'language')+': '+p.language,txt(s,'topic')+': '+p.topic,txt(s,'style')+': '+p.style,txt(s,'tone')+': '+p.tone,txt(s,'maxLength')+': '+p.minChars+'–'+p.maxChars,txt(s,'emojiPolicy')+': '+txt(s,p.emojiPolicy),txt(s,'emojis')+': '+p.emojis.join(' '),txt(s,'hashtags')+': '+p.hashtags.map(h=>'#'+h).join(' '),txt(s,'signature')+': '+p.signature,txt(s,'types')+': '+p.types.join(', '),txt(s,'restrictions')+': '+p.restrictions.join(', ')].join('\n');
  const a=rows(fields.map(f=>b('profileField:'+f,txt(s,f))));a.push([b('profileSave',txt(s,'profileSave'))],[b('profileReload',txt(s,'profileReload'))]);
  return {title:'profileEdit',extra:summary,a};
 }
 if(s.stage==='profileField'&&p&&fields.includes(s.profileField)){
  const f=s.profileField,loc=item=>labelFor(s.locale,item);let a=[],extra='';
  if(f==='language'){a=rows(choices.contentLanguages.map(l=>b('profileValue:'+l[0],l[1])));extra=txt(s,'profileLanguage')}
  else if(f==='topic'){a=rows(choices.topics.map(x=>b('profileValue:'+x[0],loc(x))))}
  else if(f==='style'||f==='tone'){a=rows(choices.styles.map(x=>b('profileValue:'+x[0],loc(x))))}
  else if(f==='emojiPolicy'){a=rows(emojiPolicies.map(x=>b('profileValue:'+x,txt(s,x))))}
  else if(f==='types'){const allowed=edit.limits.postTypes,audioLabel=s.locale==='ar'?'صوت':s.locale==='fa'?'فایل صوتی':s.locale==='ckb'?'دەنگ':'Audio';a=rows(allowed.map(type=>b('profileValue:'+type,type==='audio'?audioLabel:loc(choices.mediaTypes.find(m=>m[0]===type)??[type,type,type,type]))));extra=txt(s,'fieldTypes')}
  else{extra=txt(s,'field'+f[0].toUpperCase()+f.slice(1));if(['emojis','hashtags','signature','restrictions'].includes(f))a=[[b('profileClear',txt(s,'profileClear'))]]}
  return {title:'profileField',extra:[txt(s,f),extra].filter(Boolean).join('\n'),a};
 }
 return {title:'unavailable',extra:'',a:[]};
}
function adapters(store){return ['listProfiles','getProfile','updateProfile'].every(k=>typeof store[k]==='function')}
export async function openProfiles(s,store,userId){
 if(!adapters(store))return 'unavailable';
 const candidates=await store.listProfiles(userId);
 s.profileChannels=(Array.isArray(candidates)?candidates:[]).filter(r=>safeChannel(r?.channelId)).slice(0,100).map(r=>({channelId:r.channelId,title:String(r.title??'').slice(0,80)}));
 s.profilePage=0;delete s.editingProfile;delete s.profileField;s.stage='profileChannels';return '';
}
async function loadProfile(s,store,userId,channelId,verify){
 if(!safeChannel(channelId))return 'badInput';
 const checked=await verify(channelId,userId);if(!checked||checked.id!==channelId)return 'permission';
 const row=await store.getProfile(userId,channelId);
 if(!row||row.channelId!==channelId||!Number.isSafeInteger(row.revision)||row.revision<0)return 'unavailable';
 const profile=validateContentProfile(row.profile??defaultContentProfile(row.limits),row.limits);
 s.editingProfile={channelId,revision:row.revision,title:String(row.title??'').slice(0,100),profile,limits:row.limits};
 delete s.profileField;s.stage='profileEdit';return '';
}
function applyField(edit,field,action,message){
 const cleared=action==='profileClear',raw=action?.startsWith('profileValue:')?action.slice(13):message?.text;
 const p={...edit.profile};
 if(cleared){
  if(field==='signature')p.signature='';
  else if(['emojis','hashtags','restrictions'].includes(field))p[field]=[];
  else throw Error('badInput');
 }else{
  if(typeof raw!=='string')throw Error('badInput');
  if(field==='language')p.language=normalizeContentLanguage(raw);
  else if(['topic','style','tone'].includes(field)){
   const value=normalizeProfileLabel(raw);if(field==='style'&&p.tone===p.style)p.tone=value;p[field]=value;
  }
  else if(field==='maxLength'){const m=/^(\d{1,4})\s+(\d{1,4})$/.exec(digits(raw.trim()));if(!m)throw Error('badInput');p.minChars=Number(m[1]);p.maxChars=Number(m[2])}
  else if(field==='emojiPolicy'){p.emojiPolicy=raw;if(raw==='none')p.emojis=[]}
  else if(['emojis','hashtags','types'].includes(field))p[field]=list(raw);
  else if(field==='restrictions')p.restrictions=phrases(raw);
  else if(field==='signature')p.signature=raw.trim();
  else throw Error('badInput');
 }
 return validateContentProfile(p,edit.limits);
}
/** Optional customer-bot control adapter. The caller owns authenticated sessions/CAS
 * and must map userId to their actual tenant before invoking the profile service.
 */
export async function handleProfileAction({s,action,message,userId,store,verify}){
 if(!profileStages.has(s.stage))return null;
 if(!adapters(store))return 'unavailable';
 if(action==='back'){
  if(s.stage==='profileField'){s.stage='profileEdit';delete s.profileField;return ''}
  if(s.stage==='profileEdit'){delete s.editingProfile;s.stage='profileChannels';return ''}
  s.stage='content';delete s.profileChannels;return '';
 }
 if(s.stage==='profileChannels'){
  const all=s.profileChannels??[];
  if(action==='profilePrev'){s.profilePage=Math.max(0,(s.profilePage??0)-1);return ''}
  if(action==='profileNext'){s.profilePage=Math.min(Math.max(0,Math.ceil(all.length/6)-1),(s.profilePage??0)+1);return ''}
  const chosen=action?.startsWith('profileChoose:')?all[Number(action.slice(14))]:null;
  if(!chosen)return 'badInput';
  return loadProfile(s,store,userId,chosen.channelId,verify);
 }
 const edit=s.editingProfile;if(!edit)return 'unavailable';
 if(s.stage==='profileEdit'){
  if(action==='profileReload')return loadProfile(s,store,userId,edit.channelId,verify);
  if(action==='profileSave'){
   const checked=await verify(edit.channelId,userId);
   if(!checked||checked.id!==edit.channelId)return 'permission';
   const profile=validateContentProfile(edit.profile,edit.limits);
   const result=await store.updateProfile({userId,channelId:edit.channelId,expectedRevision:edit.revision,profile});
   if(result?.ok!==true)return result?.code==='profile_conflict'?'profileConflict':'unavailable';
   if(result.channelId===edit.channelId&&Number.isSafeInteger(result.revision)&&result.revision===edit.revision+1&&result.profile&&result.limits){
    s.editingProfile={channelId:edit.channelId,revision:result.revision,title:String(result.title??edit.title).slice(0,100),profile:validateContentProfile(result.profile,result.limits),limits:result.limits};
   }else{delete s.editingProfile;s.stage='profileChannels'}
   return 'profileSaved';
  }
  const field=action?.startsWith('profileField:')?action.slice(13):null;
  if(!fields.includes(field))return 'badInput';
  s.profileField=field;s.stage='profileField';return '';
 }
 if(s.stage==='profileField'){
  try{edit.profile=applyField(edit,s.profileField,action,message);s.stage='profileEdit';delete s.profileField;return ''}
  catch{return 'badInput'}
 }
 return 'badInput';
}
