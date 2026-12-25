"use strict";
const $=id=>document.getElementById(id), fmt=x=>Number(x||0).toLocaleString("fa-IR"),labels={draft:"پیش‌نویس",sent:"منتشر شده",rejected:"رد شده",uncertain:"نامشخص",sending:"در حال ارسال"};
let csrf="",session={},statsTimer,tgTimer;
function notice(x){$("notice").textContent=x;setTimeout(()=>{if($("notice").textContent===x)$("notice").textContent=""},5000)}
async function api(path,data){const options={method:data===undefined?"GET":"POST",credentials:"same-origin",headers:{"X-CSRF-Token":csrf}};if(data!==undefined){options.headers["Content-Type"]="application/json";options.body=JSON.stringify(data)}const r=await fetch(path,options);if(!r.ok){throw new Error((await r.text()).slice(0,120))}return r.json()}
function node(tag,text,cls){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n}
function line(box,a,b){const n=node("div","","statline");n.append(node("span",a),node("strong",b));box.append(n)}
async function init(){session=await api("/session");csrf=session.csrf||"";$("login").hidden=session.authenticated;$("dashboard").hidden=!session.authenticated;$("logout").hidden=!session.authenticated;$("tokenLabel").hidden=!session.setup;if(session.setup){const t=location.hash.slice(1);if(t){$("loginForm").elements.token.value=decodeURIComponent(t);history.replaceState(null,"",location.pathname)}}if(session.authenticated){await Promise.allSettled([refresh(),telegram()]);clearInterval(statsTimer);clearInterval(tgTimer);statsTimer=setInterval(()=>{if(!document.hidden)refresh()},30000);tgTimer=setInterval(()=>{if(!document.hidden)telegram()},5000)}}
$("loginForm").onsubmit=async e=>{e.preventDefault();try{await api("/login",Object.fromEntries(new FormData(e.target)));e.target.reset();await init()}catch(e){notice("ورود ناموفق بود. رمز را بررسی کنید.")}};
$("logout").onclick=async()=>{try{await api("/logout",{});location.reload()}catch(e){notice("خروج ناموفق بود")}};
const themeLabels={nature:"طبیعت",life:"زندگی",reflection:"تأمل",culture:"فرهنگ",love:"عشق",longing:"دلتنگی",friendship:"دوستی",family:"خانواده",memories:"خاطرات",poetry:"شعر",hope:"امید",night:"شب",reuse:"بازنشر مجاز",audio:"موسیقی"};
const kindLabels={text:"متن",photo:"عکس",music:"موسیقی"};
const collectorLabels={waiting:"در انتظار",disconnected:"اتصال حساب دوم لازم است",checking:"در حال دریافت",ok:"جمع‌آوری موفق",unavailable:"آمار قابل دریافت نبود",identity_mismatch:"هویت اتصال تأیید نشد",no_posts:"هنوز پستی ثبت نشده",no_metrics:"شمارندهٔ واقعی در دسترس نیست"};
function analyticsView(s){
 const a=s.analytics||{}, c=s.collector||{};
 $("analyticsState").textContent=(collectorLabels[c.status]||"در انتظار داده")+" · "+fmt(a.comparable)+" پست قابل مقایسه"+(a.last_checked?" · آخرین دریافت: "+new Date(a.last_checked).toLocaleString("fa-IR"):"");
 function ranking(id,rows,label){
  const box=$(id);box.replaceChildren();if(!rows?.length){box.append(node("p","هنوز دادهٔ هم‌سن کافی نیست."));return}
  for(const x of rows){const subtitle=fmt(x.n)+" نمونه · "+fmt(x.views)+" بازدید"+(x.reaction_rate==null?"":" · "+fmt(x.reaction_rate)+"٪ واکنش")+(x.n<3?" · مقدماتی":"");line(box,label(x.key),subtitle)}
 }
 ranking("analyticsTopics",a.topics,k=>themeLabels[k]||k);ranking("analyticsHours",a.hours,k=>fmt(k)+":۰۰");ranking("analyticsKinds",a.kinds,k=>kindLabels[k]||k);
 const posts=$("analyticsPosts");posts.replaceChildren();if(!a.latest?.length)posts.append(node("p","هنوز آمار واقعی دریافت نشده."));
 for(const p of a.latest||[]){const item=node("div","","statline"),link=node("a","#"+p.message_id+" · "+(themeLabels[p.category]||p.category));link.href="https://t.me/AweneyJiyan/"+Number(p.message_id);link.target="_blank";link.rel="noopener noreferrer";item.append(link,node("strong",fmt(p.views)+" بازدید · "+(p.reactions==null?"—":fmt(p.reactions))+" واکنش · "+new Date(p.posted_at).toLocaleString("fa-IR")));posts.append(item)}
 const g=s.learning||{};$("learningStatus").replaceChildren();line($("learningStatus"),g.enabled?"نمونه‌گیری فعال":"نمونه‌گیری غیرفعال",fmt(g.samples)+" نمونهٔ رضایت‌دار");
}
$("analyticsRefresh").onclick=async()=>{const b=$("analyticsRefresh");b.disabled=true;try{await api("/api/analytics/refresh",{});await refresh();notice("وضعیت دریافت آمار به‌روز شد")}catch(e){notice("دریافت آمار ممکن نبود")}finally{b.disabled=false}};
function replicaView(s){
 const r=s.replica||{},box=$("replicaStatus");box.replaceChildren();
 const state={waiting:"در انتظار",checking:"در حال همگام‌سازی",ready:"نسخهٔ معتبر",unavailable:"ارتباط ناموفق؛ آخرین نسخهٔ معتبر حفظ شد"};
 line(box,"وضعیت",state[r.status]||"نامشخص");line(box,"جدول‌ها",fmt(r.tables));line(box,"رکوردها",fmt(r.rows));
 line(box,"آخرین نسخهٔ معتبر",r.snapshot_at?new Date(r.snapshot_at).toLocaleString("fa-IR"):"هنوز ثبت نشده");
 line(box,"فاصلهٔ بررسی",r.interval_seconds?fmt(r.interval_seconds/60)+" دقیقه":"—");
}
$("replicaRefresh").onclick=async()=>{const b=$("replicaRefresh");b.disabled=true;try{const d=await api("/api/replica/refresh",{});replicaView(d);notice("وضعیت نسخهٔ محلی بررسی شد")}catch(e){notice("همگام‌سازی ممکن نبود")}finally{b.disabled=false}};
async function refresh(){try{const s=await api("/api/status");$("workerLight").classList.add("ok");$("workerState").textContent="ورکر متصل";analyticsView(s);replicaView(s);$("metrics").replaceChildren();for(const [a,b] of [["منتشر شده",s.counts?.sent],["پیش‌نویس",s.counts?.draft],["منابع",s.sources],["نمونه‌ها",s.examples]]){const n=node("div","","metric");n.append(node("small",a),node("b",fmt(b)));$("metrics").append(n)}
$("controls").replaceChildren();for(const [label,on,enable,disable] of [["عملیات انتشار",!s.settings?.paused,"resume","pause"],["انتشار خودکار",s.settings?.auto_publish,"auto_on","auto_off"],["تصاویر خودکار",s.settings?.auto_image,"image_on","image_off"]]){const n=node("div","","statline"),b=node("button",on?"فعال · توقف":"غیرفعال · فعال‌سازی");b.onclick=async()=>{b.disabled=true;try{await api("/api/action",{action:on?disable:enable});await refresh();notice("تنظیمات ذخیره شد")}catch(e){notice("تغییر انجام نشد")}finally{b.disabled=false}};n.append(node("span",label),b);$("controls").append(n)}$("nextSlot").textContent=s.next_slot?"نوبت بعدی: "+new Date(s.next_slot<1e12?s.next_slot*1000:s.next_slot).toLocaleString("fa-IR"):"نوبت بعدی مشخص نیست";
$("images").replaceChildren();const i=s.images||{};line($("images"),"تلاش خودکار امروز",fmt(i.today_auto_attempts??i.today_attempts));line($("images"),"تلاش دستی امروز",fmt(i.today_manual_attempts));line($("images"),"تصاویر امروز",fmt(i.today_sent));line($("images"),"هزینه امروز","$"+(Number(i.today_cost_microusd||0)/1e6).toFixed(4));line($("images"),"کل تصاویر",fmt(i.total_sent));line($("images"),"کل هزینه","$"+(Number(i.total_cost_microusd||0)/1e6).toFixed(4));$("recent").replaceChildren();if(!s.recent?.length)$("recent").append(node("p","فعالیتی ثبت نشده."));for(const e of s.recent||[]){const n=node("div","","entry");n.append(node("span","#"+e.id),node("span",e.category||"—"),node("span",labels[e.state]||e.state),node("span",String(e.created||"—")));$("recent").append(n)}
}catch(e){$("workerLight").classList.remove("ok");$("workerState").textContent="ارتباط با ورکر برقرار نیست";$("controls").replaceChildren();}}
$("refresh").onclick=refresh;
const states={disconnected:"قطع",scan:"منتظر اسکن",connected:"متصل و تأییدشده",password_required:"نیاز به رمز دومرحله‌ای",wrong_account:"حساب نادرست",expired:"کد منقضی شد",unverified:"تأیید نشده"};
async function telegram(){try{const s=await api("/api/telegram");$("tgState").textContent=states[s.status]||"نامشخص";$("qrBox").hidden=!s.qr;if(s.qr&&!$("qr").getAttribute("src"))$("qr").src="/api/telegram/qr";if(!s.qr)$("qr").removeAttribute("src");$("tgPassword").hidden=s.status!=="password_required";$("viewForm").hidden=s.status!=="connected";$("disconnect").hidden=s.status==="disconnected"&&!s.configured;$("tgForm").hidden=["connected","scan","password_required"].includes(s.status)}catch(e){$("tgState").textContent="ارتباط ناموفق"}}
async function form(id,path,success){$(id).onsubmit=async e=>{e.preventDefault();try{const d=await api(path,Object.fromEntries(new FormData(e.target)));e.target.reset();await success(d)}catch(e){notice(e.message||"عملیات ناموفق بود")}}}
form("tgForm","/api/telegram/setup",telegram);form("tgPassword","/api/telegram/password",telegram);form("viewForm","/api/telegram/view",d=>{$("post").hidden=false;$("post").textContent=d.text+(d.has_media?"\n[پست دارای رسانه است؛ دانلود نمی‌شود]":"")});
$("disconnect").onclick=async()=>{try{await api("/api/telegram/disconnect",{});$("post").hidden=true;await telegram()}catch(e){notice("قطع اتصال ناموفق")}};
init().catch(()=>notice("اتصال به پنل برقرار نیست"));