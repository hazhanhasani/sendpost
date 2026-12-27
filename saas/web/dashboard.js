const PATH='/subscription/api/';
const customerRoles=['customer','channel manager'];
const adminRoles=['super admin','administrator','finance manager','support agent','content moderator'];
const roleKey=role=>typeof role==='string'? role.trim().toLowerCase().replace(/[_-]+/g,' '):'';
const V=(id,group,icon,labels,roles,endpoint=id)=>Object.freeze({id,group,icon,labels,roles,endpoint:PATH+endpoint});
const C=(id,group,icon,labels)=>V(id,group,icon,labels,customerRoles);
const A=(id,group,icon,labels,roles)=>V('admin-'+id,group,icon,labels,['super admin','administrator',...roles],'admin/'+id);
const views=Object.freeze([
 C('dashboard','workspace','◈',['Dashboard','داشبورد','داشبۆرد']),
 C('channels','workspace','◉',['My channels','کانال‌های من','کەناڵەکانم']),
 C('subscription','workspace','◇',['Subscription','اشتراک','بەشداریکردن']),
 C('usage','workspace','⌁',['Usage','مصرف منابع','بەکارهێنان']),
 C('schedule','content','▦',['Publishing calendar','تقویم انتشار','ڕۆژژمێری بڵاوکردنەوە']),
 C('drafts','content','▤',['Drafts','پیش‌نویس‌ها','ڕەشنووسەکان']),
 C('posts','content','▧',['Published posts','پست‌های منتشرشده','پۆستە بڵاوکراوەکان']),
 C('sources','content','▱',['Sources','منابع','سەرچاوەکان']),
 C('ai','content','✧',['AI settings','تنظیمات هوش مصنوعی','ڕێکخستنەکانی زیرەکی دەستکرد']),
 C('profiles','content','♧',['Content profiles','سبک محتوا','شێوازی ناوەڕۆک']),
 C('analytics','reports','↗',['Analytics','تحلیل عملکرد','شیکردنەوە']),
 C('payments','reports','▰',['Payments','پرداخت‌ها','پارەدانەکان']),
 C('wallet','reports','◫',['Credits','اعتبار','کرێدیت']),
 C('support','account','◎',['Support','پشتیبانی','پشتگیری']),
 C('settings','account','⚙',['Account settings','تنظیمات حساب','ڕێکخستنەکانی هەژمار']),
 A('dashboard','workspace','◈',['Overview','نمای کلی','پوختە'],[]),
 A('users','workspace','◎',['Customers','مشتریان','کڕیارەکان'],['support agent']),
 A('channels','workspace','◉',['Channels','کانال‌ها','کەناڵەکان'],['content moderator']),
 A('plans','billing','◇',['Plans','پلن‌ها','پلانەکان'],['finance manager']),
 A('financial','billing','▰',['Finance','امور مالی','دارایی'],['finance manager']),
 A('providers','intelligence','✧',['AI providers','ارائه‌دهندگان هوش مصنوعی','دابینکەرانی زیرەکی دەستکرد'],[]),
 A('prompts','intelligence','▤',['Prompt Studio','استودیوی پرامپت','ستۆدیۆی پرۆمپت'],['content moderator']),
 A('queues','system','▦',['Job queues','صف‌های پردازش','ڕیزی کارەکان'],[]),
 A('system','system','⚙',['System health','وضعیت سیستم','تەندروستی سیستەم'],[]),
 A('audit','system','▱',['Audit log','گزارش ممیزی','تۆماری پشکنین'],[]),
 A('support','account','◎',['Customer support','پشتیبانی مشتریان','پشتگیری کڕیاران'],['support agent']),
]);
export function viewsForRole(role) {
 const key=roleKey(role);
 if(![...customerRoles,...adminRoles].includes(key))return [];
 return views.filter(v=>v.roles.includes(key));
}
export const getView=(role,id)=>viewsForRole(role).find(v=>v.id===id);
export const safeHref=u=>typeof u==='string'&&/^\/subscription\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]*$/.test(u)&&!u.split('/').includes('..')?u:null;
export const isValidLanguage=l=>['en','fa','ckb'].includes(l);
export const languageDirection=l=>l==='en'?'ltr':'rtl';
const scalar=v=>v===null||typeof v==='string'||typeof v==='number'&&Number.isFinite(v)||typeof v==='boolean';
const keyAllowed=k=>typeof k==='string'&&/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,80}$/.test(k);
export function normalizePayload(input) {
 const obj=input&&typeof input==='object'&&!Array.isArray(input)?input:{};
 // Rendering is limited to declared columns, never arbitrary keys or server HTML.
 const metrics=Array.isArray(obj.metrics)?obj.metrics.filter(m=>m&&keyAllowed(m.key)&&scalar(m.value)).slice(0,40).map(m=>({key:m.key,value:m.value,label:typeof m.label==='string'?m.label:undefined})): [];
 const columns=Array.isArray(obj.columns)?obj.columns.filter(c=>c&&keyAllowed(c.key)).slice(0,24).map(c=>({key:c.key,label:typeof c.label==='string'?c.label:undefined})):[];
 const items=Array.isArray(obj.items)?obj.items.filter(r=>r&&typeof r==='object'&&!Array.isArray(r)).slice(0,1000):[];
 return {metrics,columns,items};
}
export function toCell(value) {return scalar(value)&&value!==null?String(value):'—';}
export async function api(endpoint, options={}, fetcher=globalThis.fetch) {
 if(typeof endpoint!=='string'||!/^\/subscription\/api\/(?:[a-z-]+\/)*[a-z-]+$/.test(endpoint))throw new Error('Rejected endpoint');
 const method=options.method??'GET';
 if(!['GET','POST'].includes(method))throw new Error('Rejected method');
 const res=await fetcher(endpoint,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(options.body)}:{}),signal:options.signal});
 if(!res.ok){const e=new Error('Request failed');e.status=res.status;throw e;}
 return res.json();
}
export async function telegramLogin(initData,fetcher=globalThis.fetch) {
 if(typeof initData!=='string'||!initData.trim()||initData.length>16_384)throw new Error('Missing or invalid init data');
 return api(PATH+'auth/telegram',{method:'POST',body:{initData}},fetcher);
}
const copy={
 en:{tag:'CHANNEL MANAGEMENT',subtitle:'Your Intelligent Channel Administrator',workspace:'Workspace',content:'Editorial desk',reports:'Reports & billing',account:'Account',billing:'Billing',intelligence:'Intelligence',system:'Operations',refresh:'Refresh',search:'Search this page…',menu:'Menu',overview:'Overview',session:'Checking secure session',loading:'Loading live data…',empty:'No records to display',emptyDetail:'There is no data for this section yet.',unavailable:'This feature is not available yet',unauthorized:'Sign-in required',signInDetail:'Open the official customer bot Mini App or use an authenticated dashboard session.',forbidden:'You do not have permission to access this area.',network:'Unable to load current data',tryAgain:'Try again',connected:'Authenticated session',notConnected:'Not signed in',light:'Light theme',dark:'Dark theme',table:'Records',noMatch:'No matching records',status:'Status',unknown:'Unknown',access:'Secure access',limited:'Access restricted',dataNotice:'Only server-confirmed data is shown.',noMetrics:'No metrics returned',recordCount:'Records',sort:'Sort',results:'results',activeWorkspace:'Current workspace'},
 fa:{tag:'مدیریت هوشمند کانال',subtitle:'دستیار هوشمند مدیریت کانال شما',workspace:'فضای کاری',content:'تحریریه',reports:'گزارش و مالی',account:'حساب کاربری',billing:'امور مالی',intelligence:'هوش مصنوعی',system:'عملیات سیستم',refresh:'به‌روزرسانی',search:'جستجو در این صفحه…',menu:'منو',overview:'نمای کلی',session:'بررسی نشست امن',loading:'دریافت اطلاعات واقعی…',empty:'هیچ رکوردی وجود ندارد',emptyDetail:'هنوز اطلاعاتی برای این بخش ثبت نشده است.',unavailable:'این قابلیت هنوز در دسترس نیست',unauthorized:'ابتدا وارد حساب شوید',signInDetail:'مینی‌اپ رسمی ربات مشتریان را باز کنید یا با نشست احرازشده وارد شوید.',forbidden:'شما مجوز دسترسی به این بخش را ندارید.',network:'دریافت اطلاعات ناموفق بود',tryAgain:'تلاش مجدد',connected:'نشست تأییدشده',notConnected:'وارد نشده‌اید',light:'تم روشن',dark:'تم تاریک',table:'رکوردها',noMatch:'نتیجه‌ای یافت نشد',status:'وضعیت',unknown:'نامشخص',access:'دسترسی امن',limited:'دسترسی محدود',dataNotice:'فقط داده‌های تأییدشده سرور نمایش داده می‌شوند.',noMetrics:'معیاری دریافت نشد',recordCount:'تعداد رکوردها',sort:'مرتب‌سازی',results:'نتیجه',activeWorkspace:'فضای کاری فعلی'},
 ckb:{tag:'بەڕێوەبردنی زیرەکانەی کەناڵ',subtitle:'یاریدەدەری زیرەکی بەڕێوەبردنی کەناڵەکەت',workspace:'شوێنی کار',content:'ناوەڕۆک',reports:'ڕاپۆرت و دارایی',account:'هەژمار',billing:'دارایی',intelligence:'زیرەکی دەستکرد',system:'سیستەم',refresh:'نوێکردنەوە',search:'لەم پەڕەیەدا بگەڕێ…',menu:'مێنیو',overview:'پوختە',session:'پشکنینی دانیشتنی پارێزراو',loading:'زانیارییەکان دەهێنرێن…',empty:'هیچ تۆمارێک نییە',emptyDetail:'هێشتا زانیاری بۆ ئەم بەشە تۆمار نەکراوە.',unavailable:'ئەم تایبەتمەندییە هێشتا بەردەست نییە',unauthorized:'پێویستە بچیتە ژوورەوە',signInDetail:'مینی ئەپی فەرمی بۆتەکە بکەرەوە یان بە دانیشتنێکی پشتڕاستکراو بچۆ ژوورەوە.',forbidden:'مۆڵەتی دەستگەیشتنت بەو بەشە نییە.',network:'زانیارییەکان نەهێنران',tryAgain:'دووبارە هەوڵ بدە',connected:'دانیشتنی پشتڕاستکراو',notConnected:'نەچوویتەتە ژوورەوە',light:'ڕووخساری ڕووناک',dark:'ڕووخساری تاریک',table:'تۆمارەکان',noMatch:'هیچ ئەنجامێک نەدۆزرایەوە',status:'دۆخ',unknown:'نادیار',access:'دەستگەیشتنی پارێزراو',limited:'دەستگەیشتنی سنووردار',dataNotice:'تەنها زانیارییە پشتڕاستکراوەکانی سێرڤەر پیشان دەدرێن.',noMetrics:'هیچ پێوەرێک نەهێنرا',recordCount:'ژمارەی تۆمارەکان',sort:'ڕیزکردن',results:'ئەنجام',activeWorkspace:'شوێنی کاری ئێستا'}
};
const localeIndex={en:0,fa:1,ckb:2};
let lang='fa',theme='dark',session=null,current=null,loadController=null,rendered=null,requestCounter=0,sortKey=null,sortDirection=1;
function T(k){return copy[lang][k]??k;}
const label=v=>v.labels[localeIndex[lang]];
const $=id=>document.getElementById(id);
function el(tag,cls,value) {const node=document.createElement(tag);if(cls)node.className=cls;if(value!==undefined)node.textContent=value;return node;}
function setText(id,value){$(id).textContent=value;}
function titleForColumn(v){return v.label??v.key.replace(/_/g,' ');}
function storeSetting(key,value){try{localStorage.setItem('sendpost_'+key,value);}catch{}}
function readSetting(key){try{return localStorage.getItem('sendpost_'+key);}catch{return null;}}
function applyPreferences(){
 document.documentElement.lang=lang;document.documentElement.dir=languageDirection(lang);document.documentElement.dataset.theme=theme;
 $('language').value=lang;setText('theme',theme==='dark'?'☀':'☾');$('theme').ariaLabel=T(theme==='dark'?'light':'dark');
 setText('brand-tag',T('tag'));setText('subtitle',T('subtitle'));setText('refresh',T('refresh'));$('menu').ariaLabel=T('menu');$('search').placeholder=T('search');$('search').ariaLabel=T('search');setText('footer',T('dataNotice'));setText('workspace-label',T('activeWorkspace'));
}
function showState(kind,title,detail,action) {
 $('panel').replaceChildren();const state=el('div','state '+kind);
 state.append(el('div','state-icon',kind==='error'?'!':kind==='loading'?'·':'◇'),el('h2','',title));
 if(detail)state.append(el('p','',detail));
 if(action){const btn=el('button','primary',T('tryAgain'));btn.addEventListener('click',action);state.append(btn);}
 $('panel').append(state);
}
function setUnauthorized(status=401){
 session=null;current=null;rendered=null;$('nav').replaceChildren();$('search').disabled=true;$('refresh').disabled=true;setText('status',T('notConnected'));$('status').className='status inactive';setText('person',T('access'));setText('role',T('limited'));setText('tenant',T('unknown'));setText('heading',T('access'));setText('path',T('access'));showState('error',status===403?T('forbidden'):T('unauthorized'),T('signInDetail'),connect);
}
function buildNav(){
 const nav=$('nav');nav.replaceChildren();let g;
 for(const view of viewsForRole(session?.user?.role)){
  if(view.group!==g){g=view.group;nav.append(el('div','nav-label',T(g)));}
  const btn=el('button','nav-item');btn.type='button';btn.dataset.view=view.id;
  btn.append(el('span','nav-icon',view.icon),el('span','',label(view)));if(current?.id===view.id){btn.classList.add('selected');btn.setAttribute('aria-current','page');}
  btn.addEventListener('click',()=>select(view.id));nav.append(btn);
 }
}
function select(id){
 const view=getView(session?.user?.role,id);if(!view)return;
 current=view;sortKey=null;sortDirection=1;$('search').value='';$('shell').classList.remove('drawer');$('menu').setAttribute('aria-expanded','false');
 buildNav();setText('heading',label(view));setText('path',T(view.group));loadView();
}
function renderMetrics(metrics){
 const wrap=el('div','metrics');
 for(const m of metrics){const tile=el('article','metric');const title=el('div','metric-label',titleForColumn(m));const marker=el('span','metric-marker','◌');title.append(marker);tile.append(title,el('div','metric-value',toCell(m.value)));wrap.append(tile);}
 return wrap;
}
function renderTable(data){
 const card=el('section','table-card'),head=el('div','table-title');head.append(el('h2','',T('table')),el('span','pill',data.items.length+' '+T('results')));card.append(head);
 if(!data.columns.length){card.append(el('p','hint',T('emptyDetail')));return card;}
 const query=$('search').value.trim().toLocaleLowerCase();
 let rows=data.items.filter(r=>data.columns.some(c=>toCell(r[c.key]).toLocaleLowerCase().includes(query)));
 if(sortKey)rows=[...rows].sort((a,b)=>{const x=a[sortKey],y=b[sortKey];return sortDirection*(typeof x==='number'&&typeof y==='number'?x-y:toCell(x).localeCompare(toCell(y)));});
 const viewport=el('div','table-scroll');const table=el('table');const thead=el('thead'),tr=el('tr');
 for(const c of data.columns){const th=el('th');th.scope='col';const b=el('button','sort-button',titleForColumn(c)+' '+(sortKey===c.key?(sortDirection===1?'↑':'↓'):'↕'));b.addEventListener('click',()=>{sortDirection=sortKey===c.key?-sortDirection:1;sortKey=c.key;renderData(data);});th.append(b);tr.append(th);}
 thead.append(tr);table.append(thead);const tbody=el('tbody');
 for(const r of rows){const row=el('tr');for(const c of data.columns)row.append(el('td','',toCell(r[c.key])));tbody.append(row);}
 table.append(tbody);viewport.append(table);card.append(viewport);
 if(!rows.length)card.append(el('p','hint',query?T('noMatch'):T('empty')));
 return card;
}
function renderData(data){
 $('panel').replaceChildren();rendered=data;
 if(!data.metrics.length&&!data.items.length&&!data.columns.length){showState('empty',T('empty'),T('emptyDetail'));return;}
 if(data.metrics.length)$('panel').append(renderMetrics(data.metrics));
 if(data.columns.length||data.items.length)$('panel').append(renderTable(data));
}
async function loadView(){
 if(!current)return;
 const generation=++requestCounter;loadController?.abort();loadController=new AbortController();rendered=null;
 showState('loading',T('loading'));$('refresh').disabled=true;$('search').disabled=true;
 try{
  const payload=await api(current.endpoint,{signal:loadController.signal});
  if(generation!==requestCounter)return;
  renderData(normalizePayload(payload));$('search').disabled=false;
 }catch(e){
  if(generation!==requestCounter||e.name==='AbortError')return;
  if(e.status===401){setUnauthorized();return;}
  if(e.status===403)showState('error',T('forbidden'));
  else if(e.status===501||e.status===404)showState('empty',T('unavailable'));
  else showState('error',T('network'),null,loadView);
 }finally{if(generation===requestCounter&&current)$('refresh').disabled=false;}
}
async function connect(){
 $('refresh').disabled=true;showState('loading',T('session'));
 try{
  let data;
  try {data=await api(PATH+'session');}
  catch(e) {if(e.status!==401||!globalThis.Telegram?.WebApp?.initData)throw e;await telegramLogin(globalThis.Telegram.WebApp.initData);data=await api(PATH+'session');}
  if(!viewsForRole(data?.user?.role).length){setUnauthorized(403);return;}
  session=data;setText('person',data.user.displayName??T('unknown'));setText('role',data.user.role);setText('tenant',data.tenant?.name??'—');setText('status',T('connected'));$('status').className='status';
  $('refresh').disabled=false;globalThis.Telegram?.WebApp?.ready?.();
  select(viewsForRole(data.user.role)[0].id);
 }catch(e){if(e.status===401||e.status===403)setUnauthorized(e.status);else{showState('error',T('network'),null,connect);}}
}
function boot(){
 lang=isValidLanguage(readSetting('lang'))?readSetting('lang'):'fa';theme=readSetting('theme')==='light'?'light':'dark';applyPreferences();
 $('language').addEventListener('change',()=>{lang=isValidLanguage($('language').value)?$('language').value:'fa';storeSetting('lang',lang);applyPreferences();if(session){buildNav();setText('heading',label(current));setText('path',T(current.group));setText('status',T('connected'));if(rendered)renderData(rendered);else loadView();}else connect();});
 $('theme').addEventListener('click',()=>{theme=theme==='dark'?'light':'dark';storeSetting('theme',theme);applyPreferences();});
 $('menu').addEventListener('click',()=>{$('shell').classList.toggle('drawer');$('menu').setAttribute('aria-expanded',String($('shell').classList.contains('drawer')));});
 $('overlay').addEventListener('click',()=>{$('shell').classList.remove('drawer');$('menu').setAttribute('aria-expanded','false');});
 $('refresh').addEventListener('click',loadView);$('search').addEventListener('input',()=>{if(rendered)renderData(rendered);});
 connect();
}
if(typeof document!=='undefined') document.addEventListener('DOMContentLoaded',boot);
