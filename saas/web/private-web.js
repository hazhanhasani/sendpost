// Only the owner sees newly generated invitation codes. No URL, storage or clipboard persistence.
const words={
 account:['کد ربات','کۆدی بۆت','Bot code'],
 access:['ورود به حساب SendPost','چوونەژوورەوەی SendPost','Sign in to SendPost'],
 instructions:['در گفتگوی خصوصی @post_airbot پس از ساخت حساب، دستور ‎/login را بفرستید. کد دریافتی را تا ۳ دقیقه اینجا وارد کنید.','دوای تۆمارکردن لە @post_airbot فەرمانی ‎/login بنێرە. کۆدەکە لە ماوەی ٣ خولەکدا لێرە بنووسە.','After registering in @post_airbot, send /login in your private chat. Enter the code here within 3 minutes.'],
 code:['کد یک‌بارمصرف','کۆدی یەکجاری','One-time code'],
 signin:['ورود به پنل','چوونەژوورەوە','Sign in'],
 invalidCode:['کد نامعتبر یا منقضی است. کد جدید بگیرید.','کۆد نادروستە یان کاتی تەواو بووە. کۆدێکی نوێ وەربگرە.','The code is invalid or expired. Request a new one.'],
 admin:['مدیریت','بەڕێوەبردن','Admin'],login:['ورود مشتری','چوونەژوورەوە','Customer login'],claim:['فعال‌سازی دعوت','چالاککردنی بانگهێشت','Use invitation'],
 title:['فضای خصوصی مشتری','شوێنی تایبەتی کڕیار','Private workspace'],
 about:['با دعوت‌نامه می‌توانید قبل از اتصال تلگرام، متن آماده کنید و با پشتیبانی در تماس باشید.','بە بانگهێشتنامە دەتوانیت پێش بەستنەوەی تێلیگرام ڕەشنووس بنووسیت و پەیوەندی بە پشتگیری بکەیت.','An invitation gives you access to private drafts and support before connecting Telegram.'],
 token:['کد یک‌بارمصرف دعوت','کۆدی یەکجاری بانگهێشت','One-time invitation code'],
 username:['نام کاربری انگلیسی','ناوی بەکارهێنەر بە ئینگلیزی','Username'],
 hint:['۴ تا ۴۸ نویسه، حروف کوچک انگلیسی، عدد، نقطه، خط تیره و زیرخط','٤ تا ٤٨ پیتی بچووکی لاتینی، ژمارە، خاڵ، هێڵ یان ژێرهێڵ','4–48 lowercase letters, digits, dot, dash or underscore'],
 password:['رمز عبور','وشەی نهێنی','Password'],newPassword:['رمز جدید، حداقل ۱۲ نویسه','وشەی نهێنی نوێ، لانیکەم ١٢ پیت','New password, at least 12 characters'],
 failure:['اطلاعات ورود یا اعتبار دعوت را بررسی کنید.','زانیارییەکان یان ماوەی بانگهێشت بپشکنە.','Check your credentials or invitation.'],
 rate:['یک دقیقه دیگر تلاش کنید.','یەک خولەکی دیکە هەوڵ بدەوە.','Try again in one minute.'],
 note:['بدون خرید، اتصال به کانال یا ارسال پیام. کد دعوت تا ۲۴ ساعت و فقط برای یک ثبت‌نام معتبر است.','هیچ کڕین، بەستنەوەی کەناڵ یان ناردنێک ناکرێت. کۆد بۆ ٢٤ کاتژمێر و تەنها یەک تۆمارکردنە.','No purchase, channel connection or messaging. Each invitation can be used once within 24 hours.'],
 issue:['ساخت دعوت‌نامه','دروستکردنی بانگهێشت','Create invitation'],label:['برچسب خصوصی مدیر','ناوی تایبەتی بەڕێوەبەر','Private admin label'],
 days:['مدت دسترسی از امروز، به روز','ماوەی دەستگەیشتن لە ئەمڕۆوە بە ڕۆژ','Days of access from today'],
 shown:['این کد فقط یک بار نمایش داده می‌شود. آن را از مسیر امن به گیرنده بدهید.','تەنها یەک جار کۆد دەبینیت. بە ڕێگایەکی پارێزراو بیگەیەنە.','Shown once. Share the code privately with the intended recipient.'],
 hide:['بستن و پنهان کردن کد','داخستن و شاردنەوەی کۆد','Dismiss and hide code'],
 revoke:['لغو دسترسی','هەڵوەشاندنەوە','Revoke access'],confirm:['دسترسی و نشست فعال این حساب لغو شود؟','دەستگەیشتن و دانیشتنی ئەم هەژمارە هەڵبوەشێتەوە؟','Revoke this invitation and any active session?'],
 active:['فعال','چالاک','Active'],pending:['در انتظار ثبت‌نام','چاوەڕوانی تۆمارکردن','Pending'],revoked:['لغو شده','هەڵوەشاوە','Revoked'],expired:['منقضی','بەسەرچووە','Expired'],
 end:['پایان دسترسی','کۆتایی دەستگەیشتن','Access ends'],until:['مهلت ثبت‌نام','کۆتا کاتی تۆمارکردن','Claim by'],
 empty:['هنوز دعوت‌نامه‌ای نساخته‌اید.','هێشتا بانگهێشتت دروست نەکردووە.','No invitations yet.'],
 more:['۲۰۰ دعوت آخر نمایش داده می‌شود.','٢٠٠ بانگهێشتی کۆتایی پیشان دەدرێن.','Showing the 200 most recent invitations.'],
 error:['ثبت نشد. وضعیت را دوباره بررسی کنید.','تۆمار نەکرا. دۆخەکە بپشکنە.','Could not confirm the change. Refresh to check.'],
 intro:['این صفحه خصوصی است. متن‌ها ذخیره می‌شوند و برای تلگرام یا مدل هوش مصنوعی ارسال نمی‌شوند.','ئەم پەڕەیە تایبەتە. دەقەکان پاشەکەوت دەکرێن و بۆ تێلیگرام یان زیرەکی دەستکرد نانێردرێن.','Private preparation only. Your text stays here and is never sent to Telegram or an AI provider.'],
 topic:['موضوع کانال','بابەتی کەناڵ','Channel topic'],language:['زبان محتوا','زمانی ناوەڕۆک','Content language'],style:['لحن و سبک','شێوازی نووسین','Voice & style'],signature:['امضا','واژۆ','Signature'],
 restrictions:['محدودیت‌های محتوا','سنوورەکانی ناوەڕۆک','Content restrictions'],references:['یادداشت منابع مجاز','تێبینی سەرچاوە ڕێپێدراوەکان','Approved source notes'],sample:['نمونهٔ سبک مورد علاقه','نموونەی شێوازی دڵخواز','Writing sample'],
 draft:['پیش‌نویس شخصی','ڕەشنووسی تایبەتی','Private draft'],preview:['پیش‌نمایش متن','پێشبینینی دەق','Text preview'],
 save:['ذخیرهٔ تغییرات','پاشەکەوتکردن','Save changes'],saved:['ذخیره شد','پاشەکەوت کرا','Saved'],
 conflict:['نسخهٔ جدیدتری وجود دارد. متن را کپی و صفحه را تازه کنید.','وەشانێکی نوێتر هەیە. دەقەکە کۆپی بکە و پەڕەکە نوێ بکەرەوە.','A newer revision exists. Copy your text before refreshing.']
};
export const webText=(lang,k)=>words[k]?.[lang==='fa'?0:lang==='ckb'?1:2]??'';
function box(tag,cls='',value){
 const node=document.createElement(tag);node.className=cls;
 if(value!==undefined)node.textContent=value;
 return node;
}
function field(form,name,label,opts={},multi=false){
 const wrap=box('label','field'),input=box(multi?'textarea':'input');
 wrap.append(box('span','',label),input);Object.assign(input,{name,dir:'auto',...opts});form.append(wrap);return input;
}
function button(label,submit=false,cls='primary'){
 const b=box('button',cls,label);b.type=submit?'submit':'button';return b;
}
function message(){
 const node=box('div','action-response');node.setAttribute('role','status');return node;
}
export function webTabs({lang,parent,mode,change,submit,renderAdmin}){
 const w=k=>webText(lang,k),tabs=box('div','web-tabs');
 for(const id of ['admin','account','login','claim']){
  const choice=button(w(id),false,'web-tab');choice.dataset.mode=id;choice.setAttribute('aria-pressed',String(mode===id));choice.onclick=()=>change(id);tabs.append(choice);
 }
 parent.append(tabs);
 if(mode==='admin'){renderAdmin();return}
 if(mode==='account'){
  const form=box('form','signin-form public-signin web-form');
  form.method='post';form.action='/subscription/api/auth/account';
  const code=field(form,'code',w('code'),{type:'password',required:true,dir:'ltr',minLength:22,maxLength:22,autocomplete:'one-time-code',spellcheck:false});
  const send=button(w('signin'),true),status=message();form.append(send,status);parent.append(form);
  form.onsubmit=async ev=>{
   ev.preventDefault();if(send.disabled)return;send.disabled=true;
   const body={code:code.value.trim()};code.value='';
   try{await submit('account',body)}
   catch(e){status.classList.add('error');status.textContent=w(e.status===429?'rate':'invalidCode')}
   finally{body.code='';send.disabled=false}
  };return;
 }
 const claim=mode==='claim',form=box('form','signin-form public-signin web-form');
 form.method='post';form.action='/subscription/api/auth/'+(claim?'web-claim':'web-login');
 const token=claim?field(form,'token',w('token'),{required:true,type:'password',maxLength:43,minLength:43,dir:'ltr',autocomplete:'off'}):null;
 const user=field(form,'username',w('username'),{required:true,minLength:4,maxLength:48,dir:'ltr',autocomplete:'username',pattern:'[a-z0-9_][a-z0-9_.\\-]{3,47}',title:w('hint')});
 if(claim)form.append(box('small','web-hint',w('hint')));
 const pass=field(form,'password',w(claim?'newPassword':'password'),{required:true,type:'password',minLength:12,maxLength:512,autocomplete:claim?'new-password':'current-password'});
 const send=button(w(mode),true),status=message();form.append(send,status);parent.append(form);
 form.onsubmit=async e=>{
  e.preventDefault();if(send.disabled)return;send.disabled=true;
  const data={username:user.value.trim(),password:pass.value,...(claim?{token:token.value.trim(),locale:lang}:{})};
  pass.value='';if(token)token.value='';
  try{await submit(claim?'web-claim':'web-login',data)}
  catch(e){status.classList.add('error');status.textContent=w(e.status===429?'rate':'failure')}
  finally{data.password='';data.token='';send.disabled=false}
 };
}
export function renderInvites(data,{lang,send,reload}){
 const w=k=>webText(lang,k),wrap=box('div','web-stack');
 const form=box('form','web-box web-invite');form.method='post';form.autocomplete='off';
 form.append(box('p','web-wide',w('note')));
 const label=field(form,'label',w('label'),{required:true,maxLength:80});
 const days=field(form,'days',w('days'),{required:true,type:'number',min:1,max:366});
 const issue=button(w('issue'),true),notice=message();form.append(issue,notice);wrap.append(form);
 form.onsubmit=async e=>{
  e.preventDefault();if(issue.disabled)return;
  issue.disabled=true;notice.replaceChildren();
  try{
   const r=await send({action:'issue',label:label.value.trim(),days:Number(days.value),confirm:true});
   if(!r?.ok||!/^[A-Za-z0-9_-]{43}$/.test(r.token))throw Error();
   const display=field(notice,'invitation',w('shown'),{readOnly:true,dir:'ltr',autocomplete:'off',value:r.token});
   display.onclick=()=>display.select();
   const hide=button(w('hide'),false,'secondary');hide.onclick=()=>{display.value='';reload()};notice.append(hide);
   setTimeout(()=>{if(display.isConnected)hide.click()},120000);
  }catch{notice.textContent=w('error');issue.disabled=false}
 };
 if(!data.items.length)wrap.append(box('p','web-box',w('empty')));
 if(data.more)wrap.append(box('strong','web-box',w('more')));
 for(const row of data.items){
  const card=box('article','web-box web-row'),meta=box('div','web-grow');
  const pending=row.state==='pending';
  meta.append(box('strong','',row.label),box('div','web-hint',w(pending?'until':'end')+' · '+new Date(pending?row.claim_until:row.valid_until).toLocaleString(lang)));
  if(row.tenant_id)meta.append(box('bdi','web-hint',row.tenant_id));
  card.append(meta,box('span','web-badge',w(row.state)));
  if(pending||row.state==='active'){
   const revoke=button(w('revoke'),false,'secondary web-danger');
   revoke.onclick=async()=>{
    if(!globalThis.confirm(w('confirm')))return;
    revoke.disabled=true;
    try{if(!(await send({action:'revoke',id:row.id,confirm:true}))?.ok)throw Error();reload()}
    catch{revoke.disabled=false;meta.append(box('p','error',w('error')))}
   };card.append(revoke);
  }
  wrap.append(card);
 }
 return wrap;
}
export function renderBrief(data,{lang,send,identity}){
 const w=k=>webText(lang,k),form=box('form','web-stack');form.method='post';form.autocomplete='off';
 const intro=box('div','web-box');intro.append(box('strong','',w('intro')),box('p','web-hint',w('end')+' · '+new Date(identity.webUntil).toLocaleString(lang)));form.append(intro);
 const grid=box('section','web-box web-grid'),inputs={};
 for(const [name,maxLength] of Object.entries({topic:160,language:50,style:120,signature:180,restrictions:1000,references:2000,sample:4000,draft:4096})){
  const large=maxLength>=1000;
  inputs[name]=field(grid,name,w(name),{maxLength,value:data.fields[name]??'',...(large?{rows:maxLength>2000?5:3}:{})},large);
 }
 const preview=box('div','web-preview'),body=box('div');body.dir='auto';preview.append(box('strong','',w('preview')),body);
 const update=()=>{body.textContent=[inputs.draft.value,inputs.signature.value].filter(Boolean).join('\n\n')||'…'};
 update();inputs.draft.oninput=inputs.signature.oninput=update;
 const row=box('div','web-row'),save=button(w('save'),true),result=message();row.append(save,result);form.append(grid,preview,row);
 form.oninput=()=>{result.textContent=''};
 form.onsubmit=async e=>{
  e.preventDefault();if(save.disabled)return;save.disabled=true;
  const fields=Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value]));
  try{
   const r=await send({fields,revision:data.revision});if(!r?.ok)throw Error();
   data.revision=r.revision;data.fields=fields;
   if(Object.keys(inputs).every(k=>inputs[k].value===fields[k]))result.textContent=w('saved');
  }catch(e){result.textContent=w(e.status===409?'conflict':'error')}
  finally{save.disabled=false}
 };
 return form;
}

export function renderSafety(data,{lang,send,read,reload}){
 const pick=(fa,ckb,en)=>lang==='fa'?fa:lang==='ckb'?ckb:en;
 const card=box('section','web-box web-stack'),row=box('div','web-row'),note=message();
 const maintenance=data.items.find(x=>x.name==='customer_maintenance');
 const stop=button(pick('توقف اضطراری انتشار','وەستاندنی بەپەلە','Stop publishing'),false,'secondary web-danger');
 const pause=button(maintenance?.enabled?pick('پایان تعمیرات وب','کۆتایی چاکسازی','End web maintenance'):pick('شروع تعمیرات وب','دەستپێکی چاکسازی','Start web maintenance'),false,'secondary');
 pause.disabled=!maintenance;
 const controls=pick('توقف انتشار، برنامه‌ریزی و ارسال‌های جدید مشتریان را می‌بندد. درخواست در حال ارسال ممکن است به مقصد برسد. تعمیرات، ورود و ویرایش در پنل مشتریان را می‌بندد. مدیران و پشتیبانی نشست‌های فعال در دسترس می‌مانند.','وەستاندن ڕێگری لە ناردنی نوێ دەکات. لە چاکسازیدا تەنها بەڕێوەبەر و پشتگیریی دانیشتنی چالاک بەردەستن.','Stopping blocks new customer scheduling and publishing. In-flight deliveries can still complete. Web maintenance blocks customer sign-in and editing. Admins and existing support sessions retain access.');
 for(const [b,action] of [[stop,'stop_publication'],[pause,maintenance?.enabled?'maintenance_off':'maintenance_on']]){
  b.onclick=async()=>{
   if(!globalThis.confirm(b.textContent+'؟'))return;
   stop.disabled=pause.disabled=true;
   try{if(!(await send({action,confirm:true}))?.ok)throw Error();reload()}
   catch{note.textContent=webText(lang,'error');stop.disabled=false;pause.disabled=!maintenance}
  };
  row.append(b);
 }
 card.append(box('p','',controls),row,note);
 const sourceRead=read();
 const sourceRow=box('div','web-row'),sourceLabel=box('div','web-grow'),sourceTitle=box('strong'),sourceDetail=box('div','web-hint');
 const sourceToggle=button(pick('گردآوری منابع مجاز','کۆکردنەوەی سەرچاوە ڕێپێدراوەکان','Authorized source collection'),false,'secondary');
 sourceToggle.disabled=true;sourceRow.hidden=true;sourceLabel.append(sourceTitle,sourceDetail);sourceRow.append(sourceLabel,sourceToggle);card.append(sourceRow);
 sourceRead.then(({sourceRuntime:s})=>{
  if(!s||!Number.isSafeInteger(s.revision)||s.revision<1||typeof s.enabled!=='boolean')return;
  sourceRow.hidden=false;sourceTitle.textContent=s.enabled?pick('گردآوری مجاز روشن','کۆکردنەوە چالاکە','Authorized collection enabled'):pick('گردآوری خاموش','کۆکردنەوە ناچالاکە','Collection disabled');
  const cert=s.certifiedUntil?new Date(s.certifiedUntil).toLocaleString(lang):'—';
  const last=s.lastSuccessfulAt?new Date(s.lastSuccessfulAt).toLocaleString(lang):'—';
  sourceDetail.textContent=pick('اعتبار مجوز تا: ','مۆڵەت تا: ','Certification until: ')+cert+' · '+pick('آخرین دریافت محتوای تازه: ','دوا وەرگرتنی ناوەڕۆکی نوێ: ','Last fresh retrieval: ')+last;
  sourceToggle.textContent=s.enabled?pick('توقف گردآوری','وەستاندنی کۆکردنەوە','Stop collection'):pick('فعال‌سازی ۳۰ روزه منابع مجاز','چالاککردن بۆ ٣٠ ڕۆژ','Certify public sources for 30 days');
  sourceToggle.disabled=false;
  sourceToggle.onclick=async()=>{
   const prompt=s.enabled?pick('گردآوری جدید متوقف شود؟','کۆکردنەوەی نوێ بوەستێت؟','Stop new retrievals?'):pick('تأیید می‌کنید تنها منابع متنی عمومی RSS/وب با مجوز معتبر و رضایت ثبت‌شده و بررسی مدیر گردآوری شوند؟ بدون تلگرام، رسانه، تولید پولی یا انتشار خودکار.','دڵنیایت تەنها سەرچاوە دەقییە گشتییە مۆڵەتپێدراوەکان کۆبکرێنەوە؟ بێ تێلێگرام و میدیا و بڵاوکردنەوە.','Confirm that only reviewed, consented, licensed public RSS/web text may be collected? No Telegram, media, paid generation or publishing.');
   if(!globalThis.confirm(prompt))return;
   sourceToggle.disabled=true;
   try{if(!(await send({action:s.enabled?'source_refresh_off':'source_refresh_on',expectedRevision:s.revision,confirm:true,confirmLicensed:!s.enabled}))?.ok)throw Error();reload()}
   catch{note.textContent=webText(lang,'error');sourceToggle.disabled=false}
  };
 }).catch(()=>{});

 const pub=box('div','web-row'),pubState=box('div','web-hint'),enable=button(pick('فعال‌سازی انتشار دستی متن','چالاککردنی بڵاوکردنەوەی دەقی بە دەست','Enable manual text publishing'),false,'secondary');
 enable.disabled=true;pub.append(pubState,enable);card.append(pub);
 const auto=box('div','web-row'),autoState=box('div','web-hint'),autoToggle=button(pick('انتشار خودکار متن','بڵاوکردنەوەی خۆکاری دەق','Automatic text publication'),false,'secondary');autoToggle.disabled=true;auto.append(autoState,autoToggle);card.append(auto);
 const backup=box('div','web-row'),request=button(pick('درخواست پشتیبان و آزمون بازیابی','داوای پاشەکەوت و تاقیکردنەوە','Request backup and restore check'),false,'secondary');
 const label=box('div','web-grow'),last=box('strong'),state=box('div','web-hint');
 label.append(last,state);backup.append(label,request);request.disabled=true;card.append(backup);
 sourceRead.then(({backup:b,textPublication:g,automaticPublication:a})=>{
  autoState.textContent=a?.active?pick('انتشار خودکار متن فعال است.','بڵاوکردنەوەی خۆکاری دەق چالاکە.','Automatic text publishing enabled.'):pick('انتشار خودکار متن غیرفعال است.','بڵاوکردنەوەی خۆکاری دەق ناچالاکە.','Automatic text publishing disabled.');
  autoToggle.disabled=!(a?.active||a?.available&&Number.isSafeInteger(a.revision)&&a.botRevision>0&&typeof a.botEpoch==='string');
  autoToggle.textContent=a?.active?pick('توقف خودکار','وەستاندنی خۆکار','Stop automatic publication'):pick('فعال‌سازی انتشار خودکار متن','چالاککردنی بڵاوکردنەوەی خۆکاری دەق','Enable automatic text publication');
  autoToggle.onclick=async()=>{if(!globalThis.confirm(pick('انتشار خودکار عمومی فقط برای متن بررسی‌شده و رضایت صریح جدید مشتری مجاز است. ادامه؟','تەنها دەقی پێداچوونەوەکراو و ڕەزامەندیی نوێی کڕیار ڕێپێدراوە. بەردەوام بیت؟','Only newly consented, AI-reviewed scheduled text may be published publicly. Continue?')))return;autoToggle.disabled=true;try{const body=a.active?{action:'stop_automatic_publication',confirm:true}:{action:'enable_automatic_publication',expectedRevision:a.revision,botRevision:a.botRevision,botEpoch:a.botEpoch,confirm:true};if(!(await send(body))?.ok)throw Error();reload()}catch{note.textContent=webText(lang,'error');autoToggle.disabled=false}};
  pubState.textContent=g?.active===true?pick('انتشار دستی متن فعال است.','بڵاوکردنەوەی دەق بە دەست چالاکە.','Manual text publishing enabled.'):pick('انتشار دستی متن غیرفعال است.','بڵاوکردنەوەی دەق بە دەست ناچالاکە.','Manual text publishing disabled.');
  if(g?.available===true&&g.active===false&&Number.isSafeInteger(g.revision)&&g.revision>=0&&Number.isSafeInteger(g.botRevision)&&g.botRevision>0&&typeof g.botEpoch==='string'&&/^[0-9]+(?:\.\d+)?$/.test(g.botEpoch)){
   enable.disabled=false;enable.onclick=async()=>{
    if(!globalThis.confirm(pick('از این پس فقط متن‌هایی که مشتری صریحاً برای انتشار تأیید کند ارسال می‌شوند؛ صف قبلی مجاز نیست. ادامه؟','تەنها ئەو دەقانەی کڕیار بە ڕوونی پەسەندیان دەکات دەنێردرێن؛ ڕیزی پێشوو ڕێپێدراو نییە. بەردەوام بیت؟','Only newly approved customer text can be sent. Older queued jobs cannot publish. Enable?')))return;
    enable.disabled=true;try{if(!(await send({action:'enable_text_publication',expectedRevision:g.revision,botRevision:g.botRevision,botEpoch:g.botEpoch,confirm:true}))?.ok)throw Error();reload()}catch{note.textContent=webText(lang,'error');enable.disabled=false}
   };
  }
  const result=b.last_success?new Date(b.last_success).toLocaleString(lang):'—';
  last.textContent=pick('آخرین بازیابی تأییدشده','دوا گەڕاندنەوەی پشتڕاستکراو','Last verified restore')+' · '+result;
  const labels={checking:pick('در حال آزمایش','لە تاقیکردنەوەدایە','Checking'),failed:pick('آخرین تلاش ناموفق بود','دوا هەوڵ سەرکەوتوو نەبوو','Last check failed'),pending:pick('آزمایش نشده','تاقی نەکراوەتەوە','No verified run'),verified:pick('تأیید شده','پشتڕاست کرا','Verified')};
  state.textContent=b.requested_at?pick('در صف','لە ڕیزدایە','Queued'):labels[b.state];
  request.disabled=!!b.requested_at||b.state==='checking';
 }).catch(()=>{state.textContent=webText(lang,'error');pubState.textContent=webText(lang,'error')});
 request.onclick=async()=>{
  if(!globalThis.confirm(request.textContent+'?'))return;
  request.disabled=true;
  try{if(!(await send({action:'backup',confirm:true}))?.ok)throw Error();reload()}
  catch(e){note.textContent=e.status===409?pick('درخواست تکراری است یا از آخرین اجرا یک ساعت نگذشته است.','داواکە دووبارەیە یان یەک کاتژمێر تێنەپەڕیوە.','Already queued or less than an hour since the last run.'):webText(lang,'error');request.disabled=false}
 };
 return card;
}

export async function planTemplates({view,values,typeInputs,lang,load,save}){
 const pick=(fa,ckb,en)=>lang==='fa'?fa:lang==='ckb'?ckb:en;
 const label=box('label','field'),menu=box('select'),help=message();
 label.append(box('span','',pick('شروع از الگو','دەستپێکردن بە قاڵب','Start from a template')),menu);
 const first=box('option','',pick('پلن سفارشی','پلانی تایبەت','Custom plan'));first.value='';menu.append(first);
 const update=button(pick('ذخیرهٔ تغییرات الگو','پاشەکەوتکردنی قاڵب','Save template changes'),false,'secondary');
 update.hidden=true;menu.disabled=true;
 view.form.insertBefore(label,values.planId.parentElement);
 view.form.insertBefore(update,view.response);view.form.insertBefore(help,view.response);
 let options;
 try{
  options=(await load()).items;
  for(const item of options){
   const option=box('option','',item.name);option.value=item.id;menu.append(option);
  }
  menu.disabled=false;
 }catch{help.textContent=webText(lang,'error');return}
 menu.onchange=()=>{
  const item=options.find(x=>x.id===menu.value);
  update.hidden=!item;
  for(const [key,value] of Object.entries({planId:item?.id,name:item?.name,channelsLimit:item?.channels,postsLimit:item?.posts}))values[key].value=value??'';
  values.active.checked=false;values.amount.value='';values.durationDays.value='';
  for(const input of typeInputs)input.checked=item?.postTypes.includes(input.value)??false;
  help.textContent=pick('الگو فقط نام، تعداد کانال، پست و نوع محتوا را ذخیره می‌کند. قیمت، مدت و بودجه را برای هر پلن بررسی کنید.','قاڵب تەنها ناو، ژمارەی کەناڵ و پۆست و جۆری ناوەڕۆک پاشەکەوت دەکات. نرخ و ماوە و بودجە بپشکنە.','Templates store the name, channel and post limits and formats only. Check price, duration and budgets for each plan.');
 };
 update.onclick=async()=>{
  const item=options.find(x=>x.id===menu.value);if(!item||update.disabled)return;
  if(values.planId.value!==item.id||!values.name.value.trim()||!typeInputs.some(x=>x.checked)){
   help.textContent=webText(lang,'error');return;
  }
  const limits=input=>input.value===''?null:input.valueAsNumber;
  const template={...item,name:values.name.value.trim(),channels:limits(values.channelsLimit),posts:limits(values.postsLimit),postTypes:typeInputs.filter(x=>x.checked).map(x=>x.value)};
  if(!globalThis.confirm(update.textContent+' · '+item.name+'?'))return;
  update.disabled=menu.disabled=true;view.setBusy(true);
  try{
   if(!(await save({template,confirm:true}))?.ok)throw Error();
   Object.assign(item,template,{revision:item.revision+1});menu.selectedOptions[0].textContent=item.name;
   help.textContent=webText(lang,'saved');
  }catch(e){help.textContent=webText(lang,e.status===409?'conflict':'error')}
  finally{update.disabled=menu.disabled=false;view.setBusy(false)}
 };
}
