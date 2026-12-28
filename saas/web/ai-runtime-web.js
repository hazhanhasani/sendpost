const text={
 en:{heading:'Commercial AI draft admission',intro:'Draft generation only. No automatic Telegram publication. Written provider permission, a recent authenticated catalog, enabled priced chat models, and an explicit shared budget are required.',active:'Draft generation enabled',inactive:'Paid inference off',models:'Eligible text models',catalog:'Catalog inspected',permission:'Commercial permission recorded',expiry:'Provider permission expiration (UTC date)',evidence:'Written permission reference (ticket or agreement ID, not a key)',daily:'Global daily spend ceiling (USD)',monthly:'Global monthly spend ceiling (USD)',usage:'Conservative admitted maximum (USD)',day:'Today',month:'This month',permissionCheck:'I have written provider permission covering this managed commercial service, not merely a personal quota or key.',spendCheck:'I authorize bounded paid AI draft requests under the ceilings shown; this does not buy credits or publish posts.',activate:'Enable / update AI admission',deactivate:'Stop paid inference',stopCheck:'I confirm stopping new inference. Already authorized in-flight calls may finish; no retry will be initiated automatically.',refresh:'Refresh',saved:'Saved. Refresh readiness before creating a draft.',failed:'Action not confirmed. Refresh and check current state.',credential_missing:'Dedicated key missing',catalog_unavailable:'Inspect the authenticated provider catalog (valid for 24 hours)',model_pair_unavailable:'Enable two distinct chat models with current positive prices and writer/editor roles',maintenance:'Customer maintenance is active',inactiveReason:'Owner activation required',permission_required:'Commercial permission expired or credential changed',budget_exhausted:'Provider-wide cost ceiling exhausted',ready:'All admission checks ready',none:'Not recorded',yes:'Yes',no:'No'},
 fa:{heading:'فعال‌سازی تولید پیش‌نویس هوش مصنوعی تجاری',intro:'فقط تولید پیش‌نویس؛ انتشار خودکار تلگرام فعال نمی‌شود. مجوز مکتوب ارائه‌دهنده، فهرست معتبر و تازه، مدل‌های متنی قیمت‌دار و سقف بودجه مشترک ضروری هستند.',active:'تولید پیش‌نویس فعال است',inactive:'پردازش پولی غیرفعال است',models:'مدل‌های متنی مجاز',catalog:'آخرین بررسی فهرست رسمی',permission:'ثبت مجوز تجاری',expiry:'تاریخ انقضای مجوز (UTC، میلادی)',evidence:'مرجع مجوز مکتوب (شماره قرارداد یا تیکت، نه کلید)',daily:'سقف هزینه روزانه کل سرویس (دلار)',monthly:'سقف هزینه ماهانه کل سرویس (دلار)',usage:'حداکثر هزینه رزروشده محافظه‌کارانه (دلار)',day:'امروز',month:'این ماه',permissionCheck:'مجوز مکتوب ارائه‌دهنده برای این سرویس تجاری را دارم؛ صرفاً داشتن کلید یا سهمیه شخصی کافی نیست.',spendCheck:'درخواست‌های پولی محدود به سقف‌های نمایش‌داده‌شده را تأیید می‌کنم؛ خرید اعتبار یا انتشار انجام نمی‌شود.',activate:'فعال‌سازی / به‌روزرسانی پردازش',deactivate:'توقف پردازش پولی',stopCheck:'توقف درخواست‌های جدید را تأیید می‌کنم. درخواست‌های قبلاً مجاز ممکن است تمام شوند؛ تکرار خودکار انجام نمی‌شود.',refresh:'تازه‌سازی',saved:'ذخیره شد؛ پیش از تولید، وضعیت را دوباره بررسی کنید.',failed:'نتیجه تأیید نشد؛ وضعیت را تازه‌سازی کنید.',credential_missing:'کلید اختصاصی ثبت نشده',catalog_unavailable:'فهرست رسمی با کلید اختصاصی را بررسی کنید (اعتبار ۲۴ ساعت)',model_pair_unavailable:'دو مدل متنی مجزا با قیمت معتبر و نقش نویسنده/ویراستار فعال کنید',maintenance:'حالت تعمیر و نگهداری فعال است',inactiveReason:'تأیید فعال‌سازی مالک لازم است',permission_required:'مجوز تجاری منقضی یا کلید تغییر کرده',budget_exhausted:'سقف هزینه کل ارائه‌دهنده تمام شده',ready:'همه الزامات فعال‌سازی آماده‌اند',none:'ثبت نشده',yes:'بله',no:'خیر'},
 ckb:{heading:'چالاککردنی ڕەشنووسی زیرەکیی دەستکردی بازرگانی',intro:'تەنها دروستکردنی ڕەشنووس؛ بڵاوکردنەوەی خۆکار ناچالاکە. مۆڵەتی نووسراو و لیستی نوێ و نرخی مۆدێل و سنووری خەرجی پێویستن.',active:'دروستکردنی ڕەشنووس چالاکە',inactive:'پرۆسەی پارەدان ناچالاکە',models:'مۆدێلە دەقییە ڕێپێدراوەکان',catalog:'دوایین پشکنینی لیست',permission:'مۆڵەتی بازرگانی تۆمار کراوە',expiry:'بەسەرچوونی مۆڵەت (UTC)',evidence:'سەرچاوەی مۆڵەتی نووسراو (ژمارەی تیکەت یان گرێبەست)',daily:'سنووری خەرجی ڕۆژانە (دۆلار)',monthly:'سنووری خەرجی مانگانە (دۆلار)',usage:'زۆرترین خەرجی تەرخانکراو (دۆلار)',day:'ئەمڕۆ',month:'ئەم مانگە',permissionCheck:'مۆڵەتی نووسراوی دابینکەر بۆ ئەم خزمەتگوزارییە بازرگانییە هەیە.',spendCheck:'خەرجی لە سنوورە دیاریکراوەکاندا پەسەند دەکەم؛ کڕینی اعتبار یان بڵاوکردنەوە نییە.',activate:'چالاککردن / نوێکردنەوە',deactivate:'وەستاندنی پرۆسەی پارەدان',stopCheck:'وەستاندنی داواکاریی نوێ پەسەند دەکەم.',refresh:'نوێکردنەوە',saved:'تۆمار کرا؛ دۆخەکە نوێ بکەرەوە.',failed:'پشتڕاست نەکراوە؛ دۆخەکە نوێ بکەرەوە.',credential_missing:'کلیلی تایبەت نییە',catalog_unavailable:'لیستی فەرمی بپشکنە (٢٤ کاتژمێر)',model_pair_unavailable:'دوو مۆدێلی دەقیی نرخی دروست چالاک بکە',maintenance:'چاککردنەوە چالاکە',inactiveReason:'چالاککردنی خاوەن پێویستە',permission_required:'مۆڵەت بەسەرچووە یان کلیلی گۆڕاوە',budget_exhausted:'سنووری خەرجی تەواو بووە',ready:'هەموو مەرجەکان ئامادەن',none:'تۆمار نەکراوە',yes:'بەڵێ',no:'نەخێر'}
};
const setupText={
 en:{title:'Set up AI in three steps',credential:'1. Dedicated provider key',catalog:'2. Inspect the official catalog',models:'3. Configure eligible writer and editor',ready:'Ready',pending:'Needs configuration',open:'Open settings',reference:'Enter the written permission reference (6–200 characters).',date:'Enter the permission expiry date (YYYY-MM-DD).',budget:'Enter positive daily and monthly USD ceilings, with no more than six decimal places. Monthly must be at least daily.',confirm:'Confirm both permission and the spending ceilings.',stop:'Confirm stopping new paid requests.'},
 fa:{title:'راه‌اندازی هوش مصنوعی در سه گام',credential:'۱. کلید اختصاصی ارائه‌دهنده',catalog:'۲. بررسی فهرست رسمی مدل‌ها',models:'۳. تنظیم مدل نویسنده و ویراستار',ready:'آماده',pending:'نیاز به تنظیم',open:'بازکردن تنظیمات',reference:'مرجع مجوز مکتوب را وارد کنید (۶ تا ۲۰۰ کاراکتر).',date:'تاریخ انقضای مجوز را به میلادی تعیین کنید.',budget:'سقف روزانه و ماهانه را به دلار، بیشتر از صفر و حداکثر با شش رقم اعشار وارد کنید. سقف ماهانه نباید کمتر از روزانه باشد.',confirm:'هر دو گزینهٔ تأیید مجوز و سقف هزینه را انتخاب کنید.',stop:'توقف درخواست‌های پولی جدید را تأیید کنید.'},
 ckb:{title:'ڕێکخستنی زیرەکی دەستکرد لە سێ هەنگاودا',credential:'١. کلیلی تایبەتی دابینکەر',catalog:'٢. پشکنینی لیستی فەرمی مۆدێلەکان',models:'٣. ڕێکخستنی مۆدێلی نووسەر و دەستکاریکەر',ready:'ئامادە',pending:'ڕێکخستن پێویستە',open:'کردنەوەی ڕێکخستنەکان',reference:'سەرچاوەی مۆڵەتی نووسراو بنووسە (٦ تا ٢٠٠ پیت).',date:'بەرواری بەسەرچوونی مۆڵەت بە زایینی دیاری بکە.',budget:'سنووری ڕۆژانە و مانگانە بە دۆلار، زیاتر لە سفر و تا شەش پلەی دەهەمی بنووسە. سنووری مانگانە کەمتر لە ڕۆژانە نەبێت.',confirm:'هەردوو پشتڕاستکردنەوەی مۆڵەت و سنووری خەرجی هەڵبژێرە.',stop:'وەستاندنی داواکاریی نوێ پشتڕاست بکەرەوە.'}
};
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const int=(x,min=0,max=1000000000000)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
export function usdToMicro(value){
 if(typeof value!=='string')return null;
 value=value.replace(/[۰-۹]/g,d=>String(d.charCodeAt(0)-0x06f0)).replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-0x0660)).replace(/٫/g,'.');
 if(!/^\d{1,7}(?:\.\d{1,6})?$/.test(value))return null;
 const [whole,fraction='']=value.split('.'),n=BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,'0'));
 return n>0n&&n<=1000000000000n?Number(n):null;
}
const microToUSD=value=>{
 const str=value==null?'':String(value);if(!/^\d{1,18}$/.test(str))return '';
 const n=BigInt(str),tail=(n%1000000n).toString().padStart(6,'0').replace(/0+$/,'');return String(n/1000000n)+(tail?'.'+tail:'');
};
const statusCodes=['credential_missing','catalog_unavailable','model_pair_unavailable','maintenance','inactive','permission_required','budget_exhausted','ready'];
export function renderAIRuntime(raw,{lang='fa',identity,send,reload,navigate,fresh=()=>true,env=globalThis}={}){
 const c=text[lang]??text.en,flow=setupText[lang]??setupText.en,doc=env.document,e=(tag,cls='',value='')=>{const n=doc.createElement(tag);n.className=cls;n.textContent=value;return n};
 const root=e('section','bluepal-workspace');
 const allowed=()=>fresh()&&['super_admin','super admin','super-admin'].includes(identity?.user?.role)&&typeof identity?.csrfToken==='string'&&!!identity.csrfToken;
 if(!allowed()||!int(raw?.revision,0,2147483646)||!int(raw?.credentialRevision,0,2147483647))return root;
 const active=raw.enabled===true,reason=statusCodes.includes(raw.reason)?raw.reason:'inactive';
 const main=e('article','overview-card bluepal-intro');main.append(e('h2','',c.heading),e('p','form-note',c.intro),e('strong','record-status',c[active?'active':'inactive']),e('p','form-note',c[reason==='inactive'?'inactiveReason':reason]));
 const date=typeof raw.catalogObservedAt==='string'&&Number.isFinite(Date.parse(raw.catalogObservedAt))?new Date(raw.catalogObservedAt).toLocaleString(lang==='fa'?'fa-IR':lang):c.none;
 const models=(Array.isArray(raw.eligibleModels)?raw.eligibleModels:[]).filter(x=>safeId(x?.id)).slice(0,200).map(x=>x.id).join(', ');
 main.append(e('p','',c.catalog+': '+date),e('p','',c.models+': '+(models||c.none)),e('p','',c.permission+': '+c[raw.permissionRecorded===true?'yes':'no']),
  e('p','',c.usage+' · '+c.day+': '+(microToUSD(raw.dailyBoundMicrousd)||'0')+' · '+c.month+': '+(microToUSD(raw.monthlyBoundMicrousd)||'0')));
 root.append(main);
 const setup=e('section','overview-card owner-setup-guide');setup.append(e('h2','',flow.title));
 const grid=e('div','owner-steps');
 for(const [key,name,id,ready] of [
  ['credential','openProviderCredential','admin-provider-credential',raw.configured===true],
  ['catalog','openProviderCatalog','admin-provider-catalog',raw.catalogReady===true],
  ['models','openProviderModels','admin-providers',raw.modelPairReady===true]
 ]){
  const step=e('article','owner-step'),badge=e('span','record-status',flow[ready?'ready':'pending']);
  badge.setAttribute('data-value',ready?'ready':'missing');step.append(e('h3','',flow[key]),badge);
  if(typeof navigate==='function'){
   const link=e('button','secondary compact',flow.open+' ↗');link.name=name;link.type='button';
   link.setAttribute('aria-label',flow[key]+' · '+flow.open);
   link.addEventListener('click',()=>{if(allowed())navigate(id)});step.append(link);
  }
  grid.append(step);
 }
 setup.append(grid);root.append(setup);
 const card=e('article','overview-card bluepal-section');root.append(card);
 const field=(name,label,type='text',value='')=>{const wrap=e('label','field');wrap.append(e('span','',label));const input=e('input');input.name=name;input.type=type;if(type!=='checkbox')input.value=value;wrap.append(input);card.append(wrap);return input;};
 const out=e('p','action-response');out.setAttribute('role','status');out.setAttribute('aria-live','polite');
 const action=(body,button)=>{if(!allowed()||button.disabled)return;button.disabled=true;out.textContent='';return Promise.resolve().then(()=>send(body)).then(r=>{if(allowed())out.textContent=r?.revision!==raw.revision&&int(r?.revision,1,2147483647)?c.saved:c.failed}).catch(()=>{if(allowed())out.textContent=c.failed});};
 const button=(name,label,fn)=>{const b=e('button','primary',label);b.type='button';b.name=name;b.addEventListener('click',()=>fn(b));card.append(b);return b;};
 if(raw.configured===true&&raw.catalogReady===true&&raw.modelPairReady===true){
  const evidence=field('permissionReference',c.evidence);evidence.maxLength=200;evidence.autocomplete='off';
  const expiry=field('permissionExpiresOn',c.expiry,'date',/^\d{4}-\d{2}-\d{2}$/.test(raw.permissionExpiresOn??'')?raw.permissionExpiresOn:'');
  const daily=field('dailyUsd',c.daily,'text',microToUSD(raw.dailyMicrousd));daily.inputMode='decimal';daily.dir='ltr';
  const monthly=field('monthlyUsd',c.monthly,'text',microToUSD(raw.monthlyMicrousd));monthly.inputMode='decimal';monthly.dir='ltr';
  const permission=field('confirmPermission',c.permissionCheck,'checkbox'),spend=field('confirmSpend',c.spendCheck,'checkbox');
  const clear=()=>{permission.checked=false;spend.checked=false};for(const f of [evidence,expiry,daily,monthly])f.addEventListener('input',clear);
  button('activate',c.activate,b=>{const d=usdToMicro(daily.value),m=usdToMicro(monthly.value),reference=evidence.value.trim();if(reference.length<6||reference.length>200){out.textContent=flow.reference;return;}if(!/^\d{4}-\d{2}-\d{2}$/.test(expiry.value)){out.textContent=flow.date;return;}if(d===null||m===null||m<d){out.textContent=flow.budget;return;}if(!permission.checked||!spend.checked){out.textContent=flow.confirm;return;}
   clear();return action({action:'activate',expectedRevision:raw.revision,expectedCredentialRevision:raw.credentialRevision,permissionReference:reference,permissionExpiresOn:expiry.value,dailyMicrousd:d,monthlyMicrousd:m,confirmPermission:true,confirmSpend:true},b)});
 }
 if(raw.requestedActive===true){
  const confirm=field('confirmStop',c.stopCheck,'checkbox');button('deactivate',c.deactivate,b=>{if(!confirm.checked){out.textContent=flow.stop;return}confirm.checked=false;return action({action:'deactivate',expectedRevision:raw.revision,confirm:true},b)});
 }
 card.append(out);button('refresh',c.refresh,()=>{if(allowed())reload()});return root;
}
