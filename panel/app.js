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
const paths={
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM8 3v4m8-4v4M3 10h18M8 14h1m3 0h1m3 0h1m-9 3h1m3 0h1',
 chart:'M4 20V10m5 10V4m6 16v-7m5 7V7',
 brain:'M12 5a4 4 0 0 0-8 1 5 5 0 0 0-1 8 4 4 0 0 0 2 5 4 4 0 0 0 7 0V5a4 4 0 0 1 8 1 5 5 0 0 1 1 8 4 4 0 0 1-2 5 4 4 0 0 1-7 0M4 6q4 0 4 4m12-4q-4 0-4 4M7 16q0-3 5-3m5 3q0-3-5-3',
 link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
 lock:'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM7 10V8a5 5 0 0 1 10 0v2m-5 4v3',
 logout:'M14 4h5q2 0 2 2v12q0 2-2 2h-5M3 12h13M8 7l-5 5 5 5',
 moon:'M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4',
 refresh:'M20 5v6h-6m6 0a8 8 0 0 0-15-3M4 19v-6h6m-6 0a8 8 0 0 0 15 3',
 left:'M20 12H4m7-7-7 7 7 7',external:'M7 17 18 6H8m10 0v10',
 plane:'M3 10 21 3l-6 18-5-7-7-4ZM10 14 21 3',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
 history:'M3 5v6h6m-6 0a9 9 0 1 1 2 7m7-11v5l3 2',
 sliders:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
 text:'m15 5 4 4M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 20h7',
 photo:'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3ZM3 17l5-5 4 4 4-5 5 6M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
 music:'M9 17V6L20 3v12M9 10l11-3M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
 album:'M5 7h12v14H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM7 3h13q1 0 1 1v13M3 17l4-4 4 4 3-3 3 3',
 spark:'M10 3Q9 11 2 12q7 1 8 9 1-8 8-9-7-1-8-9ZM19 2v6m-3-3h6m-3 11v5m-2.5-2.5h5',
 book:'M12 6q-5-3-10-1v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
 database:'M21 6c0 4-18 4-18 0s18-4 18 0v12c0 4-18 4-18 0V6m0 6c0 4 18 4 18 0'
};
function icon(name){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','icon');svg.setAttribute('aria-hidden','true');
 p.setAttribute('d',paths[name]||paths.text);svg.append(p);return svg;
}
for(const i of document.querySelectorAll('[data-icon]'))i.replaceWith(icon(i.dataset.icon));
function theme(dark){
 document.documentElement.dataset.theme=dark?'dark':'light';
 $('theme').setAttribute('aria-pressed',String(dark));
 $('theme').replaceChildren(icon(dark?'sun':'moon'));
}
try{theme(localStorage.getItem('sendpostTheme')==='dark');}catch{theme(false);}
$('theme').onclick=()=>{
 const dark=document.documentElement.dataset.theme!=='dark';
 theme(dark);
 try{localStorage.setItem('sendpostTheme',dark?'dark':'light');}catch{}
};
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
 $('pageTitle').textContent=titles[name];
 $('pageTitle').focus({preventScroll:true});
 for(const section of document.querySelectorAll('[data-screen]'))section.hidden=section.id!==current;
 for(const button of $('nav').querySelectorAll('button[data-view]')){
  if(button.dataset.view===name)button.setAttribute('aria-current','page');
  else button.removeAttribute('aria-current');
 }
 if(name==='connections')telegram();
 window.scrollTo(0,0);
}
for(const b of $('nav').querySelectorAll('button[data-view]'))b.onclick=()=>screen(b.dataset.view);
async function init(){
 const session=await api('/session');
 $('sessionWait').hidden=true;
 csrf=session.csrf||'';
 $('login').hidden=session.authenticated;
 $('dashboard').hidden=!session.authenticated;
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
 $('today').textContent=fullDate.format(Date.now())+'  ·  تهران';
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
let state,dayIndex=0,clockDrift=0,clockTimer;
const dayMs=86400000;
const dayStart=stamp=>Math.floor((stamp+12600000)/dayMs)*dayMs-12600000;
const dayName=formatDate({weekday:'short'});
const titles={overview:'نمای کلی',calendar:'برنامهٔ انتشار',performance:'عملکرد کانال',editorial:'حافظه و یادگیری',connections:'اتصال‌ها'};
const nowTehran=()=>Date.now()+clockDrift;
function titleFor(slot){
 if(!slot)return 'در انتظار برنامه';
 if(slot.kind==='morning')return 'تقویم و صبح‌بخیر';
 if(slot.kind==='music')return 'موسیقی';
 if(slot.kind==='album')return 'آلبوم دو عکسی';
 if(slot.kind==='photo')return 'عکس و کپشن';
 return slot.category==='night'?'شب‌بخیر':topics[slot.category]||'متن سورانی';
}
function renderNext(){
 const s=state;
 if(!s)return;
 const paused=s.settings?.paused,at=s.next_slot;
 const item=[...(s.schedule||[]),...(s.tomorrow||[])].find(x=>x.at===at);
 const left=Math.ceil((at-nowTehran())/60000);
 const remaining=left>0?[(left>=60?fmt(Math.floor(left/60))+' ساعت':''),left%60?fmt(left%60)+' دقیقه':''].filter(Boolean).join(' و ')+' دیگر':'در حال بررسی نوبت';
 $('nextSlot').textContent=paused||!at?'':clock.format(at);
 $('nextTitle').textContent=paused?'انتشار متوقف است':!at?'در انتظار برنامه':at>=dayStart(s.as_of||nowTehran())+dayMs?'فردا، ساعت':'نوبت بعدی';
 const description=item?.kind==='music'&&item.category&&!s.music_queued&&s.settings?.auto_publish?'متن جایگزین موسیقی':titleFor(item);
 $('nextType').textContent=paused?'برای ادامه، کنترل انتشار را بررسی کنید.':at?description+'  ·  '+remaining:'';
}
function badge(key,tone=key){
 const b=node('span','','badge '+tone);b.append(icon(key==='morning'?'sun':key));return b;
}
function renderChart(week,now){
 const chart=empty('chart');
 $('chartNote').textContent='';
 if(!Array.isArray(week)){chart.append(node('p','دادهٔ هفتگی در دسترس نیست.'));return;}
 const days=Array.from({length:7},(_,i)=>{
  const at=dayStart(now)-(6-i)*dayMs;
  return {at,n:week.find(d=>d.at===at)?.n||0};
 });
 const total=days.reduce((a,b)=>a+b.n,0),max=Math.max(1,...days.map(r=>r.n));
 $('chartNote').append(node('b',fmt(total)),node('span',' پست منتشر شده'));
 for(const {at,n} of days){
  const column=node('div','','column'),bar=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const label=fullDate.format(at)+'، '+fmt(n)+' پست';
  column.title=label;column.setAttribute('aria-label',label);column.setAttribute('role','img');
  bar.setAttribute('viewBox','0 0 30 88');bar.setAttribute('aria-hidden','true');
  const h=n?Math.max(6,84*n/max):2;
  const rect=document.createElementNS(bar.namespaceURI,'rect');
  for(const [k,v] of Object.entries({x:1,y:88-h,width:28,height:h,rx:Math.min(6,h/2)}))rect.setAttribute(k,v);
  bar.append(rect);column.append(node('b',fmt(n)),bar,node('small',at===dayStart(now)?'امروز':dayName.format(at)));chart.append(column);
 }
}
function renderSchedule(){
 if(!state)return;
 const s=state,now=s.as_of||nowTehran(),tomorrow=dayIndex===1;
 const plan=(tomorrow?s.tomorrow:s.schedule)||[];
 const at=dayStart(now)+(tomorrow?dayMs:0);
 const index=plan.findIndex(x=>x.at>now);
 const from=Math.max(0,Math.min(index<0?plan.length:index-1,plan.length-5));
 for(const id of ['previewDays','fullDays']){
  [...$(id).children].forEach((btn,i)=>btn.setAttribute('aria-pressed',String(dayIndex===i)));
 }
 $('planInfo').textContent=fullDate.format(at)+'  ·  '+fmt(plan.length)+' نوبت به وقت تهران';
 const all=empty('fullSchedule'),preview=empty('schedule');
 for(const [i,item] of plan.entries()){
  const next=item.at===s.next_slot&&!s.settings?.paused,past=item.at<=now;
  const cls=next?'next':past?'past':'future';
  const li=node('li','',cls);
  if(next)li.setAttribute('aria-current','time');
  const slot=node('time',clock.format(item.at));slot.dateTime=new Date(item.at).toISOString();
  const copy=node('div','','slotText');
  const topic=topics[item.category];
  let sub=item.kind==='music'?(item.category?'متن جایگزین دربارهٔ '+topic:'فقط از صف تأییدشده'):
   item.kind==='morning'?'تاریخ کردی، شمسی و میلادی':item.kind==='text'?'متن سورانی':topic;
  if(item.category==='poetry')sub='سرودهٔ تازهٔ سورانی';
  copy.append(node('b',titleFor(item)));
  if(sub&&sub!==titleFor(item))copy.append(node('small',sub));
  const tag=next?'بعدی':past?'گذشته':s.settings?.paused?'متوقف':'برنامه‌ریزی';
  li.append(slot,badge(item.kind),copy,node('span',tag,'slotState'));
  all.append(li);
  if(i>=from&&i<from+5)preview.append(li.cloneNode(true));
 }
 if(!plan.length)for(const e of [preview,all])e.append(node('li','برنامه هنوز دریافت نشده است.'));
 $('allSlots').replaceChildren(node('span',plan.length?'مشاهدهٔ هر '+fmt(plan.length)+' نوبت':'مشاهدهٔ برنامه'),icon('left'));
 const phase=empty('growth'),n=(s.growth_day||0)+dayIndex;
 line(phase,'مرحله',n<1?'پیش از شروع':n<=30?'ماه اول':n<=60?'ماه دوم':n<=90?'ماه سوم':'تنظیم بر اساس عملکرد');
 if(n>0)line(phase,'روز فعالیت برنامه',fmt(n));
 line(phase,'نوبت‌های روز',fmt(plan.length));
 line(phase,'موسیقی',fmt(plan.filter(x=>x.kind==='music').length)+' نوبت');
 line(phase,'عکس‌های برنامه',fmt(plan.reduce((sum,x)=>sum+({album:2,photo:1,morning:1}[x.kind]||0),0)));
 $('musicHint').textContent=n>0?'اگر صف تأییدشده خالی باشد، ربات به‌جای موسیقی متن کوتاه سورانی منتشر می‌کند.':'فقط فایل تأییدشده منتشر می‌شود. از فردا در صورت خالی بودن صف، متن کوتاه جای موسیقی را می‌گیرد.';
}
for(const id of ['previewDays','fullDays']){
 [...$(id).children].forEach((btn,i)=>btn.onclick=()=>{dayIndex=i;renderSchedule();});
}
$('allSlots').onclick=()=>screen('calendar');
$('openSchedule').onclick=()=>{
 dayIndex=state?.next_slot>=dayStart(state?.as_of||nowTehran())+dayMs?1:0;renderSchedule();screen('calendar');
};
function overview(s){
 state=s;
 const settings=s.settings||{},counts=s.counts||{},now=s.as_of||Date.now(),i=s.images||{};
 clockDrift=now-Date.now();
 $('today').textContent=fullDate.format(now)+'  ·  تهران';
 $('headline').textContent=settings.paused?'متوقف':settings.auto_publish?'انتشار خودکار فعال':'تأیید مدیر فعال';
 $('headline').parentNode.classList.toggle('hold',!!settings.paused||!settings.auto_publish);
 $('slotCount').textContent=fmt(s.schedule?.length);
 renderNext();clearInterval(clockTimer);clockTimer=setInterval(renderNext,30000);
 $('alerts').hidden=!(counts.uncertain||counts.sending);
 $('alerts').textContent=fmt(counts.uncertain)+' ارسال نامشخص و '+fmt(counts.sending)+' ارسال در جریان است. پیش از هر اقدام، کانال را بررسی کنید.';
 const metrics=empty('metrics'),published=s.weekly?.find(x=>x.at===dayStart(now))?.n||0;
 for(const [key,label,value,note] of [
  ['plane','انتشار امروز',s.weekly?fmt(published):'—',fmt(counts.sent)+' پست در مجموع'],
  ['text','پیش‌نویس‌ها',fmt(counts.draft),counts.draft?'منتظر بررسی مدیر':'صف خالی است'],
  ['photo','سهمیهٔ تصویر',fmt(i.today_auto_attempts??i.today_attempts)+' از ۴','تلاش خودکار امروز'],
  ['music','موسیقی آماده',s.music_queued==null?'—':fmt(s.music_queued),'در صف تأییدشده']
 ]){
  const item=node('div','','metric'),copy=node('div');
  copy.append(node('span',label),node('strong',value),node('small',note));
  item.append(badge(key),copy);metrics.append(item);
 }
 renderChart(s.weekly,now);renderSchedule();renderControls(settings);
 const audio=empty('audioStats');
 line(audio,'فایل تأییدشده',s.music_queued==null?'—':fmt(s.music_queued));
 const box=empty('images');
 line(box,'سهمیهٔ خودکار رزروشده',fmt(i.today_auto_attempts??i.today_attempts)+' از ۴');
 line(box,'تلاش دستی',fmt(i.today_manual_attempts));line(box,'تصاویر ارسال‌شده',fmt(i.today_sent));
 line(box,'هزینهٔ ثبت‌شدهٔ امروز',(Number(i.today_cost_microusd||0)/1e6).toFixed(4)+' دلار');
 line(box,'کل تصاویر و هزینه',fmt(i.total_sent)+' عکس · '+(Number(i.total_cost_microusd||0)/1e6).toFixed(4)+' دلار');
 recent=s.recent||[];renderRecent();
}
function renderControls(s){
 const box=empty('controls');
 for(const [label,on,enable,disable] of [['عملیات انتشار',!s.paused,'resume','pause'],['انتشار خودکار',s.auto_publish,'auto_on','auto_off'],['تصاویر خودکار',s.auto_image,'image_on','image_off']]){
  const row=node('div','','statline'),b=node('button','','toggle');
  b.setAttribute('role','switch');b.setAttribute('aria-checked',String(!!on));b.setAttribute('aria-label',label);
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
  const copy=node('span',label);
  copy.append(node('small',on?'فعال':'خاموش'));
  row.append(copy,b);box.append(row);
 }
}
function renderRecent(){
 const box=empty('recent'),filter=$('filter').value;
 const list=recent.filter(r=>!filter||r.state===filter);
 if(!list.length)box.append(node('p','در ۲۰ فعالیت اخیر موردی با این وضعیت وجود ندارد.'));
 for(const r of list){
  const row=node('div','','entry');
  row.append(node('bdi','#'+fmt(r.id)),node('span',topics[r.category]||r.category),node('span',labels[r.state]||'—','pill '+r.state),node('span',(r.updated||r.created)?shortDate.format(r.updated||r.created):'—'));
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
   if(r.forwards!=null)details.push(fmt(r.forwards)+' بازنشر');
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
  line(box,link,fmt(p.views)+' بازدید · '+(p.reactions==null?'—':fmt(p.reactions))+' واکنش · '+(p.forwards==null?'—':fmt(p.forwards))+' بازنشر · '+shortDate.format(p.posted_at));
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
 $('primaryStorage').textContent=r.primary==='vps'?'پایگاه اصلی و نسخهٔ پشتیبان SQLite در دو مسیر مجزا روی سرور نگه‌داری می‌شوند.':'سرویس انتشار در حال بررسی است.';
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
  overview(s);analyticsView(s);learningView(s);replicaView(s);$('offline').hidden=true;
  $('workerLight').classList.add('ok');$('workerState').textContent=s.replica?.primary==='vps'?'ربات روی سرور متصل است':'ربات متصل';
  $('checked').textContent='آخرین بررسی '+clock.format(Date.now());
 }catch{
  if(request!==sequence)return;
  $('workerLight').classList.remove('ok');$('workerState').textContent='ارتباط قطع است';
  $('offline').hidden=false;clearInterval(clockTimer);
  $('headline').textContent='قطع ارتباط';$('headline').parentNode.classList.add('hold');
  $('nextTitle').textContent='اطلاعات به‌روز نیست';$('nextSlot').textContent='';$('nextType').textContent='';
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
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden&&!$('dashboard').hidden&&!saving&&!$('refresh').disabled)refresh();
});
init().catch(()=>{
 $('sessionWait').replaceChildren(node('span','اتصال به پنل برقرار نشد.'));
 const retry=node('button','تلاش دوباره','primary');
 retry.onclick=()=>location.reload();$('sessionWait').append(retry);
});
