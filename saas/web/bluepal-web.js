const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const text=(v,max=128)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v)?v:null;
const integer=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const minPrice=10000,maxPrice=50000000;
const apiCredential=(v,mode)=>typeof v==='string'&&new RegExp('^blu_'+(mode==='live'?'live':'test')+'_[!-~]{1,499}$').test(v);
const stateNames=['requesting','pending','checking','verified','failed','review'];
export function canWebCheckout(identity,env=globalThis){
 if(identity?.authMode!=='web'||identity?.user?.role!=='customer'||typeof identity.webUntil!=='string'||!Number.isFinite(Date.parse(identity.webUntil))||Date.parse(identity.webUntil)<=Date.now()||typeof identity.csrfToken!=='string'||!identity.csrfToken)return false;
 try{
  if(env.Telegram?.WebApp?.initData||env.Telegram?.WebApp?.initDataUnsafe?.user)return false;
  for(const s of [env.location?.hash,env.location?.search])if(typeof s==='string'&&([...new URLSearchParams(s.slice(1)).keys()].some(k=>/^tgwebapp/i.test(k))||/tgwebapp/i.test(s)))return false;
  return true;
 }catch{return false;}
}
const owner=id=>['super_admin','super admin','super-admin'].includes(id?.user?.role)&&typeof id.csrfToken==='string'&&!!id.csrfToken;
export function safeBluePalUrl(value){
 if(typeof value!=='string'||value.length>512||!/^https:\/\/blupal\.top\/payment\/[A-Za-z0-9_-]{1,128}$/.test(value))return null;
 try{const u=new URL(value);return u.href===value?value:null;}catch{return null;}
}
function plan(r){
 if(!r||!uuid(r.planVersionId)||!text(r.planId,64)||!text(r.name)||!integer(r.durationDays,1,3660)||typeof r.active!=='boolean'||!(r.priceId===null||uuid(r.priceId))||!(r.amountToman===null||integer(r.amountToman,1000,214748364))||((r.priceId===null)!==(r.amountToman===null)))return null;
 const limits={};for(const k of ['channels','posts'])if(integer(r.limits?.[k],1))limits[k]=r.limits[k];
 return {planId:r.planId,planVersionId:r.planVersionId,name:r.name,durationDays:r.durationDays,limits,priceId:r.priceId,amountToman:r.amountToman,active:r.active};
}
function order(r){
 if(!r||!uuid(r.orderId)||!uuid(r.planVersionId)||!text(r.name)||!integer(r.amountToman,1000,214748364)||!stateNames.includes(r.state))return null;
 const iso=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?v:null;
 return {orderId:r.orderId,planVersionId:r.planVersionId,name:r.name,amountToman:r.amountToman,provider:r.provider==='blupal.top'?'blupal.top':r.provider==='bluepal.ir'?'bluepal.ir':'unknown',finalAmountRial:integer(r.finalAmountRial,r.amountToman*10,r.amountToman*10+999)?r.finalAmountRial:null,state:r.state,createdAt:iso(r.createdAt),nextCheckAt:iso(r.nextCheckAt),paymentUrl:r.provider==='blupal.top'&&r.state==='pending'?safeBluePalUrl(r.paymentUrl):null};
}
export function normalizeBluePal(data,admin){
 const plans=(Array.isArray(data?.plans)?data.plans:[]).slice(0,200).map(plan).filter(Boolean).filter(r=>admin||r.priceId&&(r.active||['basic','plus','pro','business'].includes(r.planId)));
 const enabled=data?.enabled===true;
 if(!admin)return {enabled,reconcileEnabled:data?.reconcileEnabled===true||enabled,plans,orders:(Array.isArray(data?.orders)?data.orders:[]).slice(0,200).map(order).filter(Boolean)};
 const r=data?.credential,credential=uuid(r?.revision)&&['bluepal.ir','blupal.top'].includes(r.provider)&&['sandbox','live'].includes(r.mode)?{configured:r.provider==='blupal.top'&&r.configured===true,revision:r.revision,provider:r.provider,mode:r.mode}:null;
 const orders=(Array.isArray(data?.orders)?data.orders:[]).slice(0,10).filter(r=>stateNames.includes(r?.state)&&/^\d{1,20}$/.test(String(r.count))).map(r=>({state:r.state,count:String(r.count)}));
 const reviewOrders=(Array.isArray(data?.reviewOrders)?data.reviewOrders:[]).slice(0,100).filter(r=>uuid(r?.orderId)&&text(r.tenantId,128)&&integer(r.amountToman,1000,214748364)&&['pending','review','requesting','checking'].includes(r.state)).map(r=>({orderId:r.orderId,tenantId:r.tenantId,amountToman:r.amountToman,state:r.state,canReconcile:['pending','review','checking'].includes(r.state)&&r.canReconcile===true,lastErrorCode:typeof r.lastErrorCode==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(r.lastErrorCode)?r.lastErrorCode:null}));
 const webhookUrl=typeof data?.webhookUrl==='string'&&/^https:\/\/[A-Za-z0-9.-]+\/subscription\/bluepal\/webhook$/.test(data.webhookUrl)?data.webhookUrl:null;
 return {enabled,reconcileEnabled:data?.reconcileEnabled===true||enabled,sandboxReady:data?.sandboxReady===true,plans,orders,credential,reviewOrders,webhookUrl,revenue:typeof data?.revenue?.grossRial==='string'&&/^\d{1,24}$/.test(data.revenue.grossRial)?{grossRial:data.revenue.grossRial}:null};
}
const copy={
 en:{reconcile:'Reconcile payment',reconcileConfirm:'I authorize a provider verification of this order. This does not start a new payment or publish content.',gateway:'BluePal gateway',purchase:'Web subscriptions',webOnly:'BluePal is available only in the independently authenticated web workspace. Inside Telegram, digital purchases must use Telegram Stars.',unavailable:'Web payments are not enabled. No purchase can be made.',ready:'Web payment admission enabled',config:'Gateway configuration',saved:'Saved. Review the refreshed settings before publishing offers.',credential:'Credential',missing:'Not configured',configured:'Configured',mode:'Mode',sandbox:'Test / sandbox',live:'Live',merchant:'Merchant ID',key:'API key (never displayed again)',confirmConfig:'I confirm this gateway configuration. Saving does not make a purchase or certify payment.',save:'Save configuration',prices:'Web prices',price:'Price (toman)',duration:'days',channels:'channels',daily:'daily posts',inactive:'Inactive draft',active:'Listed',noPrice:'No web price',confirmPrice:'I approve this new price for future purchases only.',savePrice:'Save price',noPlans:'No currently available web offers.',consent:'I confirm the selected plan, its duration, and the total price shown.',start:'Create payment order',orders:'Orders',verify:'Check payment',continue:'Continue to BluePal',pending:'Awaiting payment',requesting:'Creating order',checking:'Checking',verified:'Payment verified',failed:'Payment failed',review:'Requires review',empty:'No orders returned.',failedRequest:'Could not confirm the requested action. Refresh and check the recorded state before retrying.',invalid:'Check the values and confirm explicitly.',receipt:'Confirmed gross receipts (rial)',noRevenue:'Not reported',priceSafety:'Changing a price creates an immutable new price for future orders; past purchases are unchanged. Currency is toman, not Stars.',refresh:'Refresh dashboard'},
 fa:{reconcile:'تطبیق پرداخت',reconcileConfirm:'بررسی این سفارش از طریق درگاه را تأیید می‌کنم؛ پرداخت جدید یا انتشار محتوا انجام نمی‌شود.',gateway:'درگاه بلوپال',purchase:'اشتراک وب',webOnly:'بلوپال فقط در پنل وب با ورود مستقل قابل استفاده است. خرید دیجیتال در تلگرام فقط از طریق Telegram Stars انجام می‌شود.',unavailable:'پرداخت وب هنوز فعال نیست؛ امکان خرید وجود ندارد.',ready:'پذیرش پرداخت وب فعال است',config:'تنظیمات درگاه',saved:'ذخیره شد؛ پیش از عرضه پلن‌ها تنظیمات تازه را بررسی کنید.',credential:'اعتبارنامه',missing:'تنظیم نشده',configured:'تنظیم شده',mode:'حالت',sandbox:'آزمایشی',live:'واقعی',merchant:'شناسه پذیرنده',key:'کلید API (دوباره نمایش داده نمی‌شود)',confirmConfig:'تنظیمات درگاه را تأیید می‌کنم؛ ذخیره به معنی خرید یا تأیید عملیاتی پرداخت نیست.',save:'ذخیره تنظیمات',prices:'تعرفه‌های وب',price:'قیمت (تومان)',duration:'روز',channels:'کانال',daily:'پست روزانه',inactive:'پیش‌نویس غیرفعال',active:'در فهرست',noPrice:'بدون قیمت وب',confirmPrice:'این قیمت را فقط برای خریدهای آینده تأیید می‌کنم.',savePrice:'ذخیره قیمت',noPlans:'هیچ پلن وب قابل خریدی وجود ندارد.',consent:'پلن، مدت و مبلغ کامل نمایش‌داده‌شده را تأیید می‌کنم.',start:'ایجاد سفارش پرداخت',orders:'سفارش‌ها',verify:'بررسی پرداخت',continue:'ادامه در بلوپال',pending:'در انتظار پرداخت',requesting:'در حال ایجاد سفارش',checking:'در حال بررسی',verified:'پرداخت تأیید شد',failed:'پرداخت ناموفق',review:'نیازمند بررسی',empty:'سفارشی دریافت نشد.',failedRequest:'نتیجه درخواست تأیید نشد. پیش از تلاش دوباره وضعیت ثبت‌شده را تازه‌سازی کنید.',invalid:'مقادیر را بررسی و صریحاً تأیید کنید.',receipt:'دریافت ناخالص تأییدشده (ریال)',noRevenue:'گزارش نشده',priceSafety:'تغییر نرخ، نسخه جدیدی برای خریدهای آینده می‌سازد و خریدهای قبلی تغییر نمی‌کنند. واحد قیمت تومان است، نه استارز.',refresh:'تازه‌سازی پنل'},
 ckb:{reconcile:'پشتڕاستکردنەوەی پارەدان',reconcileConfirm:'پشکنینی ئەم داواکارییە لە دەروازە پەسەند دەکەم؛ پارەدانی نوێ یان بڵاوکردنەوەی ناوەڕۆک ئەنجام نادرێت.',gateway:'دەروازەی بلوپاڵ',purchase:'بەشداریکردنی وێب',webOnly:'بلوپاڵ تەنها لە پەڕەی وێبی بە چوونەژوورەوەی سەربەخۆ بەردەستە؛ کڕینی دیجیتاڵ لە تێلێگرام تەنها بە Telegram Stars ـە.',unavailable:'پارەدانی وێب هێشتا چالاک نییە؛ کڕین بەردەست نییە.',ready:'وەرگرتنی پارە لە وێب چالاکە',config:'ڕێکخستنی دەروازە',saved:'تۆمار کرا؛ پێش بڵاوکردنەوەی پلانەکان ڕێکخستنە نوێیەکان بپشکنە.',credential:'زانیاریی چوونەژوورەوە',missing:'ڕێک نەخراوە',configured:'ڕێک خراوە',mode:'دۆخ',sandbox:'تاقیکردنەوە',live:'ڕاستەقینە',merchant:'ناسنامەی وەرگر',key:'کلیلی API (دووبارە پیشان نادرێت)',confirmConfig:'ڕێکخستنەکان پەسەند دەکەم؛ تۆمارکردن کڕین یان پشتڕاستکردنەوەی پارەدان نییە.',save:'تۆمارکردنی ڕێکخستن',prices:'نرخی وێب',price:'نرخ (تمەن)',duration:'ڕۆژ',channels:'کەناڵ',daily:'پۆستی ڕۆژانە',inactive:'ڕەشنووسی ناچالاک',active:'لە لیستدا',noPrice:'نرخی وێبی نییە',confirmPrice:'ئەم نرخە تەنها بۆ کڕینەکانی داهاتوو پەسەند دەکەم.',savePrice:'تۆمارکردنی نرخ',noPlans:'هیچ پلانی وێب بۆ کڕین بەردەست نییە.',consent:'پلان و ماوە و کۆی نرخە پیشاندراوەکە پەسەند دەکەم.',start:'دروستکردنی داواکاریی پارەدان',orders:'داواکارییەکان',verify:'پشکنینی پارەدان',continue:'بەردەوام بە لە بلوپاڵ',pending:'چاوەڕوانی پارەدان',requesting:'دروستکردنی داواکاری',checking:'لە پشکنیندا',verified:'پارەدان پشتڕاست کرایەوە',failed:'پارەدان سەرنەکەوت',review:'پێویستی بە پشکنینە',empty:'هیچ داواکارییەک وەرنەگیرا.',failedRequest:'داواکارییەکە پشتڕاست نەکرایەوە؛ پێش هەوڵی دووبارە دۆخە تۆمارکراوەکە نوێ بکەرەوە.',invalid:'بەهاکان بپشکنە و بە ڕوونی پەسەندیان بکە.',receipt:'کۆی پارەی وەرگیراوی پشتڕاستکراو (ڕیاڵ)',noRevenue:'ڕاپۆرت نەکراوە',priceSafety:'گۆڕینی نرخ، وەشانێکی نوێ بۆ کڕینەکانی داهاتوو دروست دەکات؛ کڕینە پێشووەکان ناگۆڕێن. نرخ بە تمەنە نە ستارز.',refresh:'نوێکردنەوەی پەڕە'}
};
const providerCopy={
 en:{legacy:'Previous, different gateway credential: enter a new blupal.top key.',baseNotice:'The provider adds 0–999 rial to identify the invoice. The exact final payable amount appears below after creation.',finalAmount:'Final payable amount (rial)',sandboxTest:'Test sandbox (no real money)',sandboxConfirm:'I authorize a sandbox invoice simulation only; no customer entitlement or real payment.',sandboxPassed:'Sandbox verified successfully',webhook:'Webhook URL',activate:'Enable live web checkout',deactivate:'Stop new web checkouts',activateConfirm:'I authorize real customer invoice creation after sandbox certification. No payment occurs now.',deactivateConfirm:'Stop new invoices; existing payments can still be reconciled.',sandboxNeeded:'Complete the sandbox test first, then configure the live key and explicitly enable checkout.'},
 fa:{legacy:'اعتبارنامه درگاه قبلی متفاوت است؛ کلید blupal.top را وارد کنید.',baseNotice:'بلوپال برای شناسایی فاکتور، صفر تا ۹۹۹ ریال به مبلغ اضافه می‌کند؛ مبلغ دقیق پس از ایجاد فاکتور نمایش داده می‌شود.',finalAmount:'مبلغ دقیق قابل پرداخت (ریال)',sandboxTest:'تست درگاه آزمایشی (بدون پول واقعی)',sandboxConfirm:'فقط شبیه‌سازی فاکتور آزمایشی را تأیید می‌کنم؛ پرداخت واقعی یا فعال‌سازی اشتراک انجام نمی‌شود.',sandboxPassed:'تست آزمایشی با موفقیت تأیید شد',webhook:'نشانی Webhook',activate:'فعال‌سازی خرید واقعی وب',deactivate:'توقف سفارش‌های جدید وب',activateConfirm:'پس از تأیید تست آزمایشی، ایجاد فاکتور واقعی مشتری را مجاز می‌کنم؛ اکنون پرداختی انجام نمی‌شود.',deactivateConfirm:'سفارش جدید متوقف شود؛ پرداخت‌های قبلی همچنان قابل استعلام‌اند.',sandboxNeeded:'ابتدا تست آزمایشی را تکمیل و سپس کلید واقعی را ثبت و خرید وب را صریحاً فعال کنید.'},
 ckb:{legacy:'کلیلی دەروازەی پێشوو جیاوازە؛ کلیلی نوێی blupal.top بنووسە.',baseNotice:'بۆ ناسینەوەی فاکتۆرەکە صفر تا ٩٩٩ ڕیاڵ زیاد دەکرێت؛ بڕی کۆتایی دوای دروستکردن پیشان دەدرێت.',finalAmount:'بڕی کۆتایی پارەدان (ڕیاڵ)',sandboxTest:'تاقیکردنەوە (بێ پارەی ڕاستەقینە)',sandboxConfirm:'تەنها تاقیکردنەوەی فاکتۆرەکە پەسەند دەکەم؛ پارەدانی ڕاستەقینە نییە.',sandboxPassed:'تاقیکردنەوە سەرکەوتوو بوو',webhook:'ناونیشانی Webhook',activate:'چالاککردنی کڕینی ڕاستەقینەی وێب',deactivate:'وەستاندنی داواکاریی نوێ',activateConfirm:'دروستکردنی فاکتۆری ڕاستەقینە پەسەند دەکەم؛ ئێستا هیچ پارەدانێک ناکرێت.',deactivateConfirm:'داواکاریی نوێ بوەستێنە؛ پارەدانی پێشوو دەتوانرێت بپشکنرێت.',sandboxNeeded:'سەرەتا تاقیکردنەوە تەواو بکە؛ دواتر کلیلی ڕاستەقینە تۆمار و کڕین چالاک بکە.'}
};
export function renderBluePal(raw,{lang='fa',identity,admin=false,env=globalThis,send,reload,fresh=()=>true}){
 const c={...(copy[lang]??copy.en),...(providerCopy[lang]??providerCopy.en)}, doc=env.document, allowed=()=>fresh()&&(admin?owner(identity):canWebCheckout(identity,env));
 const e=(tag,cls='',value='')=>{const n=doc.createElement(tag);n.className=cls;n.textContent=value;return n;};
 const root=e('section','bluepal-workspace');
 if(!allowed())return root;
 const data=normalizeBluePal(raw,admin);
 const head=e('article','overview-card bluepal-intro');head.append(e('h2','',c[admin?'gateway':'purchase']),e('p','form-note',c.webOnly),e('strong','record-status',data.enabled&&(!admin||data.credential?.configured&&data.credential.mode==='live')?c.ready:c.unavailable));root.append(head);
 const card=(title)=>{const a=e('article','overview-card bluepal-section');a.append(e('h2','',title));root.append(a);return a;};
 const field=(p,name,label,type='text',value='')=>{const w=e('label','field');w.append(e('span','',label));const n=e('input');n.name=name;n.type=type;if(type!=='checkbox')n.value=value;w.append(n);p.append(w);return n;};
 const btn=(p,name,label,handler)=>{const b=e('button','primary',label);b.type='button';b.name=name;b.addEventListener('click',handler);p.append(b);return b;};
 const result=p=>{const o=e('p','action-response');o.setAttribute('role','status');o.setAttribute('aria-live','polite');p.append(o);return o;};
 const count=n=>new Intl.NumberFormat(lang).format(n);
 const money=n=>n===null?c.noPrice:count(n)+' '+c.price.slice(c.price.indexOf('(')+1,-1);
 const reset=(check,...fields)=>{for(const f of fields){f.addEventListener('input',()=>{check.checked=false;});f.addEventListener('change',()=>{check.checked=false;});}};
 const sendAction=async(body,out,button,handle)=>{
  if(!allowed()||button.disabled){return;}
  button.disabled=true;out.textContent='';
  try{const response=await send(body);if(!allowed())return;handle(response);}
  catch{if(allowed())out.textContent=c.failedRequest;}
  finally{if(Object.hasOwn(body,'apiKey'))body.apiKey='';}
 };
 const refreshButton=(p)=>btn(p,'bluepal-refresh',c.refresh,()=>{if(allowed())reload();});
 if(admin){
  const cfg=card(c.config);cfg.append(e('p','',data.credential?.configured?c.configured+' · blupal.top · '+c[data.credential.mode]:data.credential?c.legacy:c.missing));
  if(data.webhookUrl){cfg.append(e('p','form-note',c.webhook+': '+data.webhookUrl));}
  const key=field(cfg,'apiKey',c.key,'password');key.autocomplete='new-password';key.maxLength=512;key.dir='ltr';
  const label=e('label','field');label.append(e('span','',c.mode));const mode=e('select');mode.name='mode';
  for(const v of ['sandbox','live']){const op=e('option','',c[v]);op.value=v;mode.append(op);}mode.value=data.credential?.mode??'sandbox';label.append(mode);cfg.append(label);
  const agree=field(cfg,'configure-confirm',c.confirmConfig,'checkbox');reset(agree,key,mode);const out=result(cfg);
  let save;save=btn(cfg,'configure-submit',c.save,async()=>{
   const apiKey=key.value;key.value='';
   if(!agree.checked||!apiCredential(apiKey,mode.value)||!['sandbox','live'].includes(mode.value)){out.textContent=c.invalid;return;}
   agree.checked=false;await sendAction({action:'configure',apiKey,mode:mode.value,expectedRevision:data.credential?.revision??null,confirm:true},out,save,r=>{if(r?.configured!==true||!uuid(r.revision)){out.textContent=c.failedRequest;return;}out.textContent=c.saved;refreshButton(cfg);});
  });
  if(data.credential?.configured&&data.credential.mode==='live'){
   if(!data.sandboxReady&&!data.enabled)cfg.append(e('p','form-note',c.sandboxNeeded));
   if(data.enabled||data.sandboxReady){
    const action=data.enabled?'deactivate':'activate',consent=field(cfg,'admission-confirm',c[action+'Confirm'],'checkbox'),outAdmission=result(cfg);let button;
    button=btn(cfg,'admission-submit',c[action],()=>{if(!consent.checked){outAdmission.textContent=c.invalid;return}consent.checked=false;return sendAction({action,expectedRevision:data.credential.revision,confirm:true},outAdmission,button,r=>{outAdmission.textContent=r?.enabled===(action==='activate')?c.saved:c.failedRequest;refreshButton(cfg);});});
   }
  }
  if(data.credential?.configured&&data.credential.mode==='sandbox'){
   const consent=field(cfg,'sandbox-confirm',c.sandboxConfirm,'checkbox'),outTest=result(cfg);let button;
   button=btn(cfg,'sandbox-test',c.sandboxTest,()=>{if(!consent.checked){outTest.textContent=c.invalid;return}consent.checked=false;return sendAction({action:'sandbox-test',expectedRevision:data.credential.revision,confirm:true},outTest,button,r=>{outTest.textContent=r?.sandboxVerified===true?c.sandboxPassed:c.failedRequest;refreshButton(cfg);});});
  }
 }
 const offers=card(c[admin?'prices':'purchase']);if(admin)offers.append(e('p','form-note',c.priceSafety));else offers.append(e('p','form-note',c.baseNotice));
 const grid=e('div','bluepal-plan-grid');offers.append(grid);
 if(!data.plans.length||!admin&&!data.enabled)offers.append(e('p','form-note',c.noPlans));
 const orderPanel=e('div','bluepal-order-list');
 function showOrder(o,parent){
  if(!o)return;const row=e('article','bluepal-order');row.append(e('strong','',o.name),e('p','',money(o.amountToman)+' · '+c[o.state]),e('small','',o.orderId));parent.append(row);if(o.finalAmountRial!==null)row.append(e('p','',c.finalAmount+': '+count(o.finalAmountRial)));
  if(!data.reconcileEnabled||admin||o.provider!=='blupal.top')return;
  if(o.paymentUrl){const a=e('a','secondary bluepal-checkout-link',c.continue);a.href=o.paymentUrl;a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';a.addEventListener('click',ev=>{if(!allowed())ev.preventDefault();});row.append(a);}
  if(o.state==='pending'&&(!o.nextCheckAt||Date.parse(o.nextCheckAt)<=Date.now())){const out=result(row);let b;b=btn(row,'bluepal-verify',c.verify,()=>sendAction({action:'verify',orderId:o.orderId},out,b,r=>{const verified=order(r);if(!verified||verified.orderId!==o.orderId){out.textContent=c.failedRequest;return;}showOrder(verified,row);refreshButton(row);}));}
 }
 for(const p of data.plans){
  const tile=e('article','bluepal-plan');tile.append(e('h3','',p.name),e('span','record-status',c[p.active&&(admin||data.enabled)?'active':'inactive']),e('strong','bluepal-price',money(p.amountToman)),e('p','',count(p.durationDays)+' '+c.duration+' · '+(p.limits.channels===undefined?'—':count(p.limits.channels))+' '+c.channels+' · '+(p.limits.posts===undefined?'—':count(p.limits.posts))+' '+c.daily));grid.append(tile);
  if(admin){
   const amount=field(tile,'amountToman',c.price,'number',p.amountToman===null?'':String(p.amountToman));amount.min=String(minPrice);amount.max=String(maxPrice);amount.step='1';amount.inputMode='numeric';
   const confirm=field(tile,'price-confirm',c.confirmPrice,'checkbox');reset(confirm,amount);const out=result(tile);let b;b=btn(tile,'price-submit',c.savePrice,()=>{const n=Number(amount.value);if(!confirm.checked||!/^\d+$/.test(amount.value)||!integer(n,minPrice,maxPrice)){out.textContent=c.invalid;return;}confirm.checked=false;return sendAction({action:'set-price',planVersionId:p.planVersionId,amountToman:n,expectedPriceId:p.priceId,confirm:true},out,b,r=>{if(r?.planVersionId!==p.planVersionId||r.amountToman!==n||!uuid(r.priceId)){out.textContent=c.failedRequest;return;}out.textContent=c.saved;refreshButton(tile);});});
  }else if(data.enabled&&p.active&&p.priceId&&integer(p.amountToman,minPrice,maxPrice)&&!data.orders.some(o=>o.provider!=='bluepal.ir'&&['pending','requesting','checking','review'].includes(o.state))){
   const confirm=field(tile,'bluepal-consent',c.consent,'checkbox');const out=result(tile);let b;b=btn(tile,'bluepal-start',c.start,async()=>{if(!confirm.checked||!allowed()){out.textContent=c.invalid;return;}let requestId;try{requestId=env.crypto.randomUUID();if(!uuid(requestId))throw Error();}catch{out.textContent=c.failedRequest;return;}confirm.checked=false;await sendAction({action:'start',planVersionId:p.planVersionId,expectedPriceId:p.priceId,requestId,confirm:true},out,b,r=>{const o=order(r);if(!o||o.planVersionId!==p.planVersionId||o.amountToman!==p.amountToman){out.textContent=c.failedRequest;return;}showOrder(o,orderPanel);refreshButton(tile);});});
  }
 }
 const orders=card(c.orders);if(admin){orders.append(e('p','',c.receipt+': '+(data.revenue?.grossRial??c.noRevenue)));for(const o of data.orders)orders.append(e('p','',c[o.state]+' · '+o.count));for(const o of data.reviewOrders){const row=e('article','bluepal-order');row.append(e('strong','',c[o.state]+' · '+money(o.amountToman)),e('small','',o.orderId),e('small','',o.tenantId));if(o.lastErrorCode)row.append(e('small','',o.lastErrorCode));if(data.reconcileEnabled&&o.canReconcile){const confirm=field(row,'reconcile-confirm',c.reconcileConfirm,'checkbox');const out=result(row);let b;b=btn(row,'reconcile-submit',c.reconcile,()=>{if(!confirm.checked||!allowed()){out.textContent=c.invalid;return;}confirm.checked=false;return sendAction({action:'reconcile',orderId:o.orderId,confirm:true},out,b,r=>{const verified=order(r);if(!verified||verified.orderId!==o.orderId||verified.amountToman!==o.amountToman){out.textContent=c.failedRequest;return;}out.textContent=c[verified.state];refreshButton(row);});});}orders.append(row);}}
 else{orders.append(orderPanel);for(const o of data.orders)showOrder(o,orderPanel);}
 if(!data.orders.length)orders.append(e('p','form-note',c.empty));return root;
}
