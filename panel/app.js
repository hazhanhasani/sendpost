"use strict";
const $=id=>document.getElementById(id);
const fmt=x=>Number(x??0).toLocaleString('fa-IR');
const formatDate=options=>new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',...options});
const shortDate=formatDate({month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const fullDate=formatDate({weekday:'long',month:'long',day:'numeric',year:'numeric'});
const clock=formatDate({hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const labels={draft:'پیش‌نویس',sent:'منتشر شده',rejected:'رد شده',uncertain:'نامشخص',sending:'در حال ارسال'};
const topics={nature:'طبیعت',life:'زندگی',reflection:'تأمل',culture:'فرهنگ',love:'عشق',longing:'دلتنگی',friendship:'دوستی',family:'خانواده',memories:'خاطرات',poetry:'شعر',hope:'امید',night:'شب',reuse:'بازنشر مجاز',audio:'موسیقی',rewrite:'بازنویسی',morning:'تقویم صبح',edited:'ویرایش مدیر',announcement:'اطلاعیه'};
const kinds={text:'متن',photo:'عکس',music:'موسیقی',album:'آلبوم',morning:'تقویم'};
const collectors={waiting:'در انتظار',disconnected:'اتصال حساب دوم لازم است',checking:'در حال دریافت',ok:'دریافت موفق',partial:'دریافت ناقص',unavailable:'آمار قابل دریافت نبود',identity_mismatch:'هویت اتصال تأیید نشد',no_posts:'هنوز پستی ثبت نشده',no_metrics:'شمارندهٔ واقعی در دسترس نیست'};
const tgStates={disconnected:'قطع',scan:'منتظر اسکن',connected:'متصل و تأییدشده',password_required:'نیاز به رمز دومرحله‌ای',wrong_account:'حساب نادرست',expired:'کد منقضی شد',unverified:'تأیید نشده'};
let csrf='',recent=[],current='overview',poll,telegramTimer,noticeTimer,sequence=0,tgBusy=false,saving=false;
function notice(message){
 clearTimeout(noticeTimer);
 $('notice').textContent=message;
 noticeTimer=setTimeout(()=>$('notice').textContent='',5000);
}
async function api(path,data){
 const init={method:data===undefined?'GET':'POST',credentials:'same-origin',headers:{'X-CSRF-Token':csrf},
  signal:AbortSignal.timeout(path.includes('refresh')?75000:20000)};
 if(data!==undefined){init.headers['Content-Type']='application/json';init.body=JSON.stringify(data);}
 const r=await fetch(path,init);
 if(r.status===401&&path!=='/login'&&path!=='/api/telegram/password'){location.reload();throw Error('نشست به پایان رسید.');}
 if(!r.ok)throw Error(r.status===429?'تعداد درخواست‌ها زیاد است. کمی صبر کنید.':'درخواست انجام نشد. اتصال یا ورودی را بررسی کنید.');
 return r.json();
}
function node(tag,text,cls){
 const e=document.createElement(tag);
 e.textContent=text??'';
 if(cls)e.className=cls;
 return e;
}
function line(box,label,value){
 const row=node('div','','statline');
 row.append(typeof label==='string'?node('span',label):label,node('strong',value));
 box.append(row);
}
function empty(id){const e=$(id);e.replaceChildren();return e;}
function screen(name){
 current=name;
 for(const section of document.querySelectorAll('[data-screen]'))section.hidden=section.id!==current;
 for(const button of $('nav').children){
  if(button.dataset.view===name)button.setAttribute('aria-current','page');
  else button.removeAttribute('aria-current');
 }
 if(name==='connections')telegram();
 window.scrollTo(0,0);
}
for(const b of $('nav').children)b.onclick=()=>screen(b.dataset.view);
async function init(){
 const session=await api('/session');
 csrf=session.csrf||'';
 $('login').hidden=session.authenticated;
 for(const key of ['dashboard','logout','nav'])$(key).hidden=!session.authenticated;
 $('tokenLabel').hidden=!session.setup;
 $('loginForm').elements.token.required=session.setup;
 $('loginForm').elements.password.autocomplete=session.setup?'new-password':'current-password';
 if(location.hash){
  const t=location.hash.slice(1);
  history.replaceState(null,'',location.pathname);
  if(session.setup)$('loginForm').elements.token.value=decodeURIComponent(t);
 }
 clearInterval(poll);clearInterval(telegramTimer);
 if(!session.authenticated)return;
 await refresh();
 poll=setInterval(()=>{if(!document.hidden&&!saving&&!$('refresh').disabled)refresh();},45000);
 telegramTimer=setInterval(()=>{if(current==='connections'&&!document.hidden)telegram();},5000);
}
function bindForm(id,path,success){
 $(id).onsubmit=async e=>{
  e.preventDefault();
  const form=e.currentTarget,b=form.querySelector('button');
  if(b.disabled)return;
  b.disabled=true;
  try{const data=await api(path,Object.fromEntries(new FormData(form)));form.reset();await success(data);}
  catch(err){notice(id==='loginForm'?'ورود انجام نشد. رمز را بررسی کنید.':err.message);}
  finally{b.disabled=false;}
 };
}
bindForm('loginForm','/login',init);
$('logout').onclick=async()=>{try{await api('/logout',{});location.reload();}catch{notice('خروج انجام نشد.');}};
function overview(s){
 const settings=s.settings||{},counts=s.counts||{},now=Date.now();
 $('today').textContent=fullDate.format(now)+'  ·  تهران';
 $('headline').textContent=settings.paused?'انتشار متوقف است':settings.auto_publish?'انتشار خودکار فعال است':'تأیید مدیر فعال است';
 $('nextSlot').textContent=settings.paused?'برای ادامه از کنترل انتشار استفاده کنید.':
  s.next_slot?'نوبت بعدی  ·  '+shortDate.format(s.next_slot):'نوبت بعدی مشخص نیست';
 $('alerts').hidden=!(counts.uncertain||counts.sending);
 $('alerts').textContent=fmt(counts.uncertain)+' ارسال نامشخص و '+fmt(counts.sending)+' ارسال در جریان است. پیش از هر اقدام، کانال را بررسی کنید.';
 const metrics=empty('metrics');
 for(const [key,label] of Object.entries({sent:'منتشر شده',draft:'پیش‌نویس',sending:'در حال ارسال',uncertain:'نامشخص'})){
  const item=node('div','','metric');item.append(node('small',label),node('b',fmt(counts[key])));metrics.append(item);
 }
 const schedule=empty('schedule');
 if(!s.schedule?.length)schedule.append(node('li','در انتظار برنامه'));
 for(const item of s.schedule||[]){
  const next=!settings.paused&&item.at===s.next_slot;
  const cls=next?'next':item.at<=now?'past':item.kind==='music'?'music':item.kind==='text'?'':'media';
  const li=node('li','',cls);
  if(next)li.setAttribute('aria-current','time');
  li.append(node('b',clock.format(item.at)),node('small',kinds[item.kind]||'—'));
  schedule.append(li);
 }
 renderControls(settings);
 const box=empty('images'),i=s.images||{};
 line(box,'سهمیهٔ خودکار رزروشده',fmt(i.today_auto_attempts??i.today_attempts)+' از ۴');
 line(box,'تلاش دستی',fmt(i.today_manual_attempts));line(box,'تصاویر ارسال‌شده',fmt(i.today_sent));
 line(box,'هزینهٔ ثبت‌شدهٔ امروز',(Number(i.today_cost_microusd||0)/1e6).toFixed(4)+' دلار');
 line(box,'کل تصاویر و هزینه',fmt(i.total_sent)+' عکس · '+(Number(i.total_cost_microusd||0)/1e6).toFixed(4)+' دلار');
 recent=s.recent||[];
 renderRecent();
}
function renderControls(s){
 const box=empty('controls');
 for(const [label,on,enable,disable] of [['عملیات انتشار',!s.paused,'resume','pause'],['انتشار خودکار',s.auto_publish,'auto_on','auto_off'],['تصاویر خودکار',s.auto_image,'image_on','image_off']]){
  const row=node('div','','statline'),b=node('button',on?'فعال · توقف':'غیرفعال · فعال‌سازی');
  b.setAttribute('aria-pressed',String(!!on));b.setAttribute('aria-label',label);
  b.onclick=async()=>{
   if(saving)return;
   const action=on?disable:enable;
   if(!on&&!confirm('«'+label+'» فعال شود؟ این تغییر روی ربات زنده اعمال می‌شود.'))return;
   saving=true;sequence++;
   for(const button of box.querySelectorAll('button'))button.disabled=true;
   try{await api('/api/action',{action});notice('تنظیمات ذخیره شد.');}
   catch{notice('پاسخ قطعی دریافت نشد. وضعیت را بررسی کنید.');}
   finally{saving=false;await refresh();}
  };
  row.append(node('span',label),b);box.append(row);
 }
}
function renderRecent(){
 const box=empty('recent'),filter=$('filter').value;
 const list=recent.filter(r=>!filter||r.state===filter);
 if(!list.length)box.append(node('p','در ۲۰ فعالیت اخیر موردی با این وضعیت وجود ندارد.'));
 for(const r of list){
  const row=node('div','','entry');
  row.append(node('bdi','#'+fmt(r.id)),node('span',topics[r.category]||r.category),node('span',labels[r.state]||'—','pill '+r.state),node('span',r.created?shortDate.format(r.created):'—'));
  box.append(row);
 }
}
$('filter').onchange=renderRecent;
function analyticsView(s){
 const a=s.analytics||{},c=s.collector||{};
 $('analyticsState').textContent=(collectors[c.status]||'در انتظار')+(c.received?' · '+fmt(c.accepted)+' از '+fmt(c.received)+' رکورد':'')+' · '+fmt(a.comparable)+' پست قابل مقایسه'+(a.last_checked?' · آخرین دریافت '+shortDate.format(a.last_checked):'');
 function ranking(id,rows,label){
  const box=empty(id);
  if(!rows?.length)box.append(node('p','هنوز دادهٔ هم‌سن کافی نیست.'));
  for(const r of rows||[]){
   const details=[fmt(r.n)+' نمونه',fmt(r.views)+' بازدید'];
   if(r.reaction_rate!=null)details.push(fmt(r.reaction_rate)+'٪ واکنش');
   if(r.n<3)details.push('مقدماتی');
   line(box,label(r.key),details.join(' · '));
  }
 }
 ranking('analyticsTopics',a.topics,k=>topics[k]||k);
 ranking('analyticsHours',a.hours,k=>fmt(k)+':۰۰');
 ranking('analyticsKinds',a.kinds,k=>kinds[k]||k);
 ranking('analyticsModels',a.models,k=>node('bdi',k));
 const box=empty('analyticsPosts');
 if(!a.latest?.length)box.append(node('p','هنوز آماری دریافت نشده است.'));
 for(const p of a.latest||[]){
  const link=node('a','#'+fmt(p.message_id)+' · '+(topics[p.category]||p.category));
  link.href='https://t.me/AweneyJiyan/'+Number(p.message_id);link.target='_blank';link.rel='noopener noreferrer';
  line(box,link,fmt(p.views)+' بازدید · '+(p.reactions==null?'—':fmt(p.reactions))+' واکنش · '+shortDate.format(p.posted_at));
 }
}
function learningView(s){
 const e=s.editorial||{},p=e.learned,g=s.learning||{};
 const memory=empty('memory'),group=empty('learningStatus'),models=empty('modelHealth');
 line(memory,'حافظهٔ ۳۰ روز اخیر',e.limit?fmt(e.remembered)+' از '+fmt(e.limit):'—');
 line(memory,'مبنای نگارش',p?(p.source==='edits'?'ویرایش مدیر':'بازدید ۲۴ ساعته')+' · '+fmt(p.count)+' نمونه':'در انتظار دادهٔ کافی');
 if(p)line(memory,'الگوی پیشنهادی',fmt(p.lines)+' سطر · '+fmt(p.chars)+' نویسه');
 $('patch').hidden=!e.patch_ready;
 line(group,'منابع ثبت‌شده',fmt(s.sources));line(group,'نمونه‌های مرجع',fmt(s.examples));
 line(group,g.enabled?'نمونه‌گیری فعال':'نمونه‌گیری غیرفعال',fmt(g.samples)+' نمونهٔ رضایت‌دار');
 const health={valid:'معتبر',pending:'در حال پردازش',invalid:'رد ویراستاری',uncertain:'نامشخص',rate_limited:'محدودیت درخواست',unavailable:'خارج از دسترس'};
 if(!e.models?.length)models.append(node('p','هنوز تلاشی ثبت نشده است.'));
 for(const m of e.models||[]){
  line(models,node('bdi',m.model_id),fmt(m.valid)+' از '+fmt(m.attempts)+' · '+(health[m.last_state]||m.last_state)+' · '+
   (m.last_latency_ms&&m.last_state!=='pending'?fmt(Math.round(m.last_latency_ms/100)/10)+' ثانیه':'—'));
 }
}
function replicaView(s){
 const r=s.replica||{},box=empty('replicaStatus');
 const state={waiting:'در انتظار',checking:'در حال همگام‌سازی',ready:'نسخهٔ معتبر',unavailable:'ارتباط ناموفق، آخرین نسخهٔ معتبر حفظ شد'};
 line(box,'وضعیت',state[r.status]||'نامشخص');line(box,'جدول‌ها',fmt(r.tables));line(box,'رکوردها',fmt(r.rows));
 line(box,'آخرین نسخهٔ معتبر',r.snapshot_at?shortDate.format(r.snapshot_at):'هنوز ثبت نشده');
 line(box,'فاصلهٔ بررسی',r.interval_seconds?fmt(r.interval_seconds/60)+' دقیقه':'—');
}
async function refresh(){
 if(saving)return;
 const request=++sequence;
 $('refresh').disabled=true;
 try{
  const s=await api('/api/status');
  if(request!==sequence)return;
  overview(s);analyticsView(s);learningView(s);replicaView(s);
  $('workerLight').classList.add('ok');$('workerState').textContent='ربات متصل';
  $('checked').textContent='آخرین بررسی '+clock.format(Date.now());
 }catch{
  if(request!==sequence)return;
  $('workerLight').classList.remove('ok');$('workerState').textContent='ارتباط قطع است';
  $('headline').textContent='اتصال به ربات برقرار نیست';$('nextSlot').textContent='اطلاعات قبلی ممکن است قدیمی باشد.';
  empty('controls');$('patch').hidden=true;
 }finally{if(request===sequence)$('refresh').disabled=false;}
}
$('refresh').onclick=refresh;
function action(id,path,done){
 $(id).onclick=async()=>{
  $(id).disabled=true;
  try{await done(await api(path,{}));}
  catch{notice('ارتباط برقرار نشد. نتیجه را از وضعیت بخش بررسی کنید.');}
  finally{$(id).disabled=false;}
 };
}
action('analyticsRefresh','/api/analytics/refresh',async d=>{
 await refresh();notice(d.cached?'نتیجهٔ قبلی نمایش داده شد. فاصلهٔ دریافت ده دقیقه است.':collectors[d.status]||'وضعیت بررسی شد.');
});
action('replicaRefresh','/api/replica/refresh',d=>{replicaView(d);notice(d.replica?.status==='ready'?'نسخهٔ معتبر در دسترس است.':'وضعیت همگام‌سازی را بررسی کنید.');});
async function telegram(){
 if(tgBusy)return;
 tgBusy=true;
 try{
  const s=await api('/api/telegram');$('tgState').textContent=tgStates[s.status]||'نامشخص';
  $('qrBox').hidden=!s.qr;
  if(s.qr&&!$('qr').getAttribute('src'))$('qr').src='/api/telegram/qr';
  if(!s.qr)$('qr').removeAttribute('src');
  $('tgPassword').hidden=s.status!=='password_required';$('viewForm').hidden=s.status!=='connected';
  $('disconnect').hidden=s.status==='disconnected'&&!s.configured;
  $('tgForm').hidden=['connected','scan','password_required'].includes(s.status);
  if(s.status!=='connected'){$('post').hidden=true;$('post').textContent='';}
 }catch{$('tgState').textContent='ارتباط ناموفق';}finally{tgBusy=false;}
}
bindForm('tgForm','/api/telegram/setup',telegram);
bindForm('tgPassword','/api/telegram/password',telegram);
bindForm('viewForm','/api/telegram/view',d=>{$('post').hidden=false;$('post').textContent=d.text+(d.has_media?'\n[پست دارای رسانه است]':'');});
$('disconnect').onclick=async()=>{
 if(!confirm('اتصال حساب دوم قطع شود؟ دریافت آمار تازه متوقف می‌شود.'))return;
 try{await api('/api/telegram/disconnect',{});$('post').hidden=true;$('post').textContent='';await telegram();}
 catch{notice('قطع اتصال تأیید نشد.');}
};
init().catch(()=>notice('اتصال به پنل برقرار نیست.'));
