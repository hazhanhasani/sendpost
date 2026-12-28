import {clearReports} from './report-menu.js';
import {clearAIDrafts} from './ai-draft-menu.js';
import {clearChannelSettings} from './channel-settings-menu.js';
import {clearSources} from './source-menu.js';
import {clearManualDrafts} from './manual-draft-menu.js';
import {clearSupport} from './support-menu.js';
import {clearCalendar} from './calendar-menu.js';
const copy={
 fa:{
  review:'بررسی درخواست',reviewChannel:'پیش‌نمایش مشخصات کانال',connect:'بررسی دسترسی و اتصال در حالت پیش‌نویس',
  requiresPlan:'برای این کار، اشتراک معتبر و دسترسی به کانال لازم است.',channelLimit:'تعداد کانال‌ها به سقف اشتراک رسیده است.',
  unsupportedProfile:'قالب یا منبع انتخابی با محدودیت‌های پلن سازگار نیست.',requestChanged:'کانال در دسترس نیست یا درخواست تغییر کرده است. فهرست را دوباره باز کنید.',
  connected:'کانال متصل شد. انتشار متوقف است و منابع نیاز به تأیید دارند.',compose:'نوشتن برای',draftInput:'متن پیش‌نویس را در یک پیام تا ۳۰۰۰ نویسه بفرستید.',
  draftReview:'پیش‌نمایش متن · بدون انتشار',keep:'ذخیرهٔ پیش‌نویس',kept:'پیش‌نویس ذخیره شد. پیام به کانال ارسال نشد.',
  noWrite:'برای پیش‌نویس متنی، کانال متصل و اشتراک معتبر لازم است.',notKept:'ذخیره انجام نشد. تکراری بودن متن و ظرفیت پیش‌نویس‌ها را بررسی کنید.'
 },
 ckb:{
  review:'پشکنینی داواکاری',reviewChannel:'پێشبینیی زانیاریی کەناڵ',connect:'پشکنینی دەسەڵات و پەیوەستکردن بۆ ڕەشنووس',
  requiresPlan:'بەشداریی چالاک و دەسەڵاتی بەڕێوەبردنی کەناڵ پێویستە.',channelLimit:'گەیشتوویتە سنووری ژمارەی کەناڵەکان.',
  unsupportedProfile:'جۆری ناوەڕۆک یان سەرچاوەکە لەگەڵ پلانەکەت ناگونجێت.',requestChanged:'کەناڵ بەردەست نییە یان داواکارییەکە گۆڕاوە. لیستەکە دووبارە بکەرەوە.',
  connected:'کەناڵ پەیوەست کرا. بڵاوکردنەوە ڕاگیراوە و سەرچاوەکان پێویستیان بە پەسەندکردن هەیە.',compose:'نووسین بۆ',draftInput:'دەقی ڕەشنووسەکە لە یەک پەیامدا بنێرە، تا ٣٠٠٠ پیت.',
  draftReview:'پێشبینیی دەق · بێ بڵاوکردنەوە',keep:'پاشەکەوتکردنی ڕەشنووس',kept:'ڕەشنووسەکە پاشەکەوت کرا. هیچ پەیامێک بۆ کەناڵەکە نەنێردرا.',
  noWrite:'بۆ نووسینی ڕەشنووس پێویستت بە کەناڵی پەیوەستکراو و بەشداریی چالاکە.',notKept:'پاشەکەوت نەکرا. دووبارەبوونەوەی دەق و ژمارەی ڕەشنووسەکان بپشکنە.'
 },
 en:{
  review:'Review request',reviewChannel:'Channel profile preview',connect:'Check access and connect for drafts',
  requiresPlan:'An active plan and channel access are required.',channelLimit:'Your channel limit has been reached.',
  unsupportedProfile:'The format or source is outside the plan limits.',requestChanged:'Channel unavailable or request changed. Reopen the list.',
  connected:'Connected. Publishing is paused. Sources still need approval.',compose:'Write for',draftInput:'Send your draft in a single message, up to 3,000 characters.',
  draftReview:'Text preview · no publication',keep:'Save draft',kept:'Draft saved. Nothing was posted.',
  noWrite:'Text drafts require a connected channel and an active plan.',notKept:'Nothing saved. Check for duplicate text or a full draft list.'
 }
};
export const draftText=(s,k)=>copy[s.locale]?.[k];
export function clearEditor(s){
 clearReports(s);clearAIDrafts(s);clearCalendar(s);clearSupport(s);clearManualDrafts(s);clearSources(s);clearChannelSettings(s);
 delete s.composition;delete s.composeOptions;delete s.requests;delete s.reviewing;
}
export async function showChannels(store,s,id,format){
 clearEditor(s);
 const channels=await store.listChannels(id);
 s.stage='channels';s.sectionText=format(channels);
 if(store.connectRequest)s.requests=channels.filter(x=>x.request).map(x=>x.request);
}
export async function editDraft({s,store,userId,action,message,check,manage,channels}){
 if(s.stage==='channels'&&action?.startsWith('review:')){
  const row=s.requests?.[Number(action.slice(7))];if(!row)return 'badInput';
  s.reviewing=row;s.stage='reviewChannel';return '';
 }
 if(s.stage==='reviewChannel'&&action==='connect'){
  const channel=await check(s.reviewing.id);
  if(!channel||channel.id!==s.reviewing.id)return 'permission';
  const notice=await store.connectRequest(userId,s.reviewing,channel);
  if(notice==='connected')await channels();
  return notice;
 }
 if(s.stage==='section'&&s.section==='manage'&&action?.startsWith('compose:')){
  const channel=s.composeOptions?.[Number(action.slice(8))];if(!channel)return 'badInput';
  s.composition={...channel};s.stage='draftInput';return '';
 }
 if(s.stage==='draftInput'&&action!=='back'){
  const text=message?.text?.trim();
  if(!text||text.startsWith('/')||text.length>3000||/[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/u.test(text))return 'badInput';
  s.composition.text=text;s.stage='draftReview';return '';
 }
 if(s.stage==='draftReview'&&action==='keep'){
  const {id,text}=s.composition;
  if((await check(id))?.id!==id)return 'permission';
  const r=await store.keepDraft(userId,id,text);
  if(!r.ok)return r.code==='subscription_required'?'requiresPlan':'notKept';
  await manage();return 'kept';
 }
 if(s.stage==='draftInput'&&action==='back'){await manage();return ''}
 if(s.stage==='reviewChannel'&&action==='back'){await channels();return ''}
 return null;
}
