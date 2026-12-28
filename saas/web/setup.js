import {normalizeOtp} from './otp-input.js';
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const USERNAME=/^[A-Za-z0-9_.-]{1,64}$/;
const SEED=/^[A-Z2-7]{32}$/;
const ALPHABET='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes){
 if(!(bytes instanceof Uint8Array))throw Error('invalid_bytes');
 let value=0,bits=0,result='';
 for(const byte of bytes){
  value=(value<<8)|byte;bits+=8;
  while(bits>=5){result+=ALPHABET[(value>>>(bits-5))&31];bits-=5;}
 }
 if(bits)result+=ALPHABET[(value<<(5-bits))&31];
 return result;
}
export function generateSeed(random=globalThis.crypto){
 if(typeof random?.getRandomValues!=='function')throw Error('random_unavailable');
 const bytes=new Uint8Array(20);
 random.getRandomValues(bytes);
 const result=base32(bytes);
 bytes.fill(0);
 return result;
}
export function consumeToken(location,history){
 // Never use query data or transmit the fragment. Clear the URL even when
 // malformed. If history replacement fails, no enrollment can proceed.
 const hash=typeof location?.hash==='string'?location.hash:'';
 const match=/^#token=([A-Za-z0-9_-]{43})$/.exec(hash);
 const accepted=(location?.pathname==='/subscription/setup/'||location?.pathname==='/subscription/setup')&&location?.search===''&&match;
 try{history.replaceState(null,'','/subscription/setup/');}catch{return null;}
 return accepted?match[1]:null;
}
export function enrollmentPayload(input){
 const keys=['token','username','password','confirmation','seed','otp'];
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!keys.includes(k))||!keys.every(k=>Object.hasOwn(input,k)&&typeof input[k]==='string'))throw Error('invalid_fields');
 const otp=normalizeOtp(input.otp);
 if(!TOKEN.test(input.token)||!USERNAME.test(input.username)||!SEED.test(input.seed)||!otp||input.password!==input.confirmation)throw Error('invalid_fields');
 const n=new TextEncoder().encode(input.password).length;
 if(n<12||n>1024)throw Error('invalid_password');
 return {token:input.token,username:input.username,password:input.password,seed:input.seed,otp};
}
export async function enroll(input,fetcher=globalThis.fetch){
 const body=enrollmentPayload(input);
 const response=await fetcher('/subscription/api/auth/enroll',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify(body)});
 if(!response.ok){const error=Error('enrollment_failed');error.status=response.status;throw error;}
 const result=await response.json();
 if(result?.ok!==true)throw Error('enrollment_unconfirmed');
 return {ok:true};
}
const copy={
 fa:{
  eyebrow:'راه‌اندازی اولیه · دسترسی خصوصی',title:'ایجاد حساب مدیر SendPost',intro:'این مرحله فقط یک بار انجام می‌شود. حساب مدیریتی شخصی خود را با رمز قوی و احراز هویت دومرحله‌ای فعال کنید.',
  account:'۱. اطلاعات حساب',username:'نام کاربری مدیر',usernameHelp:'حروف لاتین، عدد، نقطه، خط تیره و زیرخط (حداکثر ۶۴ کاراکتر).',
  password:'رمز عبور جدید',passwordHelp:'حداقل ۱۲ بایت UTF‑8؛ رمز طولانی و منحصربه‌فرد انتخاب کنید.',confirm:'تکرار رمز عبور',
  auth:'۲. فعال‌سازی احراز هویت دومرحله‌ای',authHelp:'در برنامهٔ Authenticator خود، یک حساب جدید از نوع مبتنی بر زمان (TOTP) بسازید. کلید زیر را به‌عنوان کلید تنظیم وارد کنید. نام حساب را SendPost بگذارید، ۶ رقم، دورهٔ ۳۰ ثانیه و SHA‑1 را انتخاب کنید.',
  manual:'کلید تنظیم Authenticator (محرمانه)',manualNote:'کلید را در برنامهٔ احراز هویت خود ذخیره کنید و آن را برای هیچ‌کس ارسال نکنید.',otp:'کد ۶ رقمی فعلی',otpHelp:'کد را از همان حساب تازه ایجادشده در برنامه دریافت کنید.',
  submit:'ایجاد امن حساب مدیر',busy:'در حال ثبت و تأیید…',invalid:'اطلاعات واردشده صحیح نیست. نام کاربری، رمز و تأیید رمز و کد ۶ رقمی را بررسی کنید.',
  invalidServer:'سرور اطلاعات را نپذیرفت. رمز و کد جاری را دوباره بررسی کنید.',invalidToken:'این پیوند خصوصی معتبر نیست، منقضی شده یا قبلاً استفاده شده است.',missing:'پیوند یک‌بارمصرف معتبر لازم است. برای راه‌اندازی، پیوند جدید از مالک سرویس دریافت کنید.',
  insecure:'امکان راه‌اندازی امن در این صفحه وجود ندارد. از پیوند HTTPS معتبر استفاده کنید.',
  uncertain:'نتیجهٔ ثبت تأیید نشد. برای جلوگیری از ثبت تکراری، ابتدا ورود به پنل را امتحان کنید؛ اگر حساب ساخته نشده، پیوند جدید درخواست کنید.',
  success:'حساب مدیر ایجاد شد و احراز هویت دومرحله‌ای ثبت شد.',next:'منتظر بمانید کد جدیدی در Authenticator نمایش داده شود (کد فعلی مصرف شده است)، سپس وارد پنل شوید.',open:'ورود به پنل مدیریت',
  privacy:'این صفحه کلید و رمز شما را فقط برای ثبت حساب به سرور SendPost می‌فرستد؛ هیچ سرویس جانبی یا ذخیرهٔ محلی وجود ندارد.',secure:'احراز هویت امن'
 },
 en:{
  eyebrow:'FIRST-RUN SETUP · PRIVATE ACCESS',title:'Create your SendPost administrator',intro:'This is a one-time setup. Activate your personal administrator account with a strong password and two-factor authentication.',
  account:'1. Account details',username:'Administrator username',usernameHelp:'Latin letters, digits, dot, hyphen or underscore (up to 64 characters).',
  password:'New password',passwordHelp:'At least 12 UTF-8 bytes. Choose a long, unique password.',confirm:'Confirm password',
  auth:'2. Enable two-factor authentication',authHelp:'In your authenticator app, add a new time-based (TOTP) account. Enter the key below as its setup key. Name the account SendPost and select 6 digits, a 30-second period and SHA‑1.',
  manual:'Authenticator setup key (private)',manualNote:'Keep this key in your own authenticator. Never share it.',otp:'Current 6-digit code',otpHelp:'Use the current code from your new authenticator entry.',
  submit:'Create secure admin account',busy:'Verifying and creating account…',invalid:'Check the username, password, password confirmation and 6-digit code.',
  invalidServer:'The server rejected these values. Check the password and current authenticator code.',invalidToken:'This private link is invalid, expired or has already been used.',missing:'A valid one-time link is required. Ask the service owner for a new enrollment link.',
  insecure:'Secure enrollment is not available here. Open a valid HTTPS setup link.',uncertain:'Enrollment was not confirmed. Try signing in first to avoid duplicate attempts. If the account does not exist, obtain a new link.',
  success:'The administrator account and two-factor authentication were registered.',next:'Wait for the next authenticator code before signing in. The enrollment code has been consumed.',open:'Open management panel',
  privacy:'Your password and authenticator key are sent only to SendPost for enrollment. No third-party service or local storage is used.',secure:'Secure authentication'
 },
 ckb:{
  eyebrow:'دەستپێکی یەکەم · دەستگەیشتنی تایبەت',title:'دروستکردنی هەژماری بەڕێوەبەری SendPost',intro:'ئەم هەنگاوە تەنها جارێک ئەنجام دەدرێت. هەژماری بەڕێوەبەر بە وشەی نهێنی بەهێز و پشتڕاستکردنەوەی دوو هەنگاوی چالاک بکە.',
  account:'١. زانیارییەکانی هەژمار',username:'ناوی بەکارهێنەری بەڕێوەبەر',usernameHelp:'پیتە لاتینییەکان، ژمارە، خاڵ، هێڵ یان ژێرهێڵ (تا ٦٤ کاراکتەر).',
  password:'وشەی نهێنیی نوێ',passwordHelp:'لانی کەم ١٢ بایتی UTF‑8. وشەی نهێنییەکی درێژ و تایبەت هەڵبژێرە.',confirm:'دووبارەکردنەوەی وشەی نهێنی',
  auth:'٢. چالاککردنی پشتڕاستکردنەوەی دوو هەنگاوی',authHelp:'لە بەرنامەی Authenticator هەژمارێکی نوێی TOTP دروست بکە. کلیلی خوارەوە تێبکە. ناوی SendPost، ٦ ژمارە، ٣٠ چرکە و SHA‑1 هەڵبژێرە.',
  manual:'کلیلی ڕێکخستنی Authenticator (نهێنی)',manualNote:'کلیلەکە تەنها لە بەرنامەی پشتڕاستکردنەوەکەت هەڵبگرە و بۆ کەس مەینێرە.',otp:'کۆدی ٦ ژمارەیی ئێستا',otpHelp:'کۆدەکە لە هەژمارە نوێیەکەی بەرنامەکە وەربگرە.',
  submit:'دروستکردنی هەژماری پارێزراوی بەڕێوەبەر',busy:'خەریکی پشتڕاستکردنەوە و تۆمارکردنە…',invalid:'ناوی بەکارهێنەر، وشەی نهێنی و دووبارەکردنەوەی وشەی نهێنی و کۆدەکە بپشکنە.',
  invalidServer:'سێرڤەر زانیارییەکانی قبووڵ نەکرد. وشەی نهێنی و کۆدی ئێستا بپشکنە.',invalidToken:'ئەم بەستەرە تایبەتە بەسەرچووە، دروست نییە یان پێشتر بەکارهێنراوە.',missing:'پێویستە بەستەرێکی یەکجارەی دروست هەبێت. داوای بەستەرێکی نوێ لە خاوەنی خزمەتگوزارییەکە بکە.',
  insecure:'دەستپێکردنی پارێزراو لێرە بەردەست نییە. بەستەرێکی HTTPS بکەرەوە.',uncertain:'تۆمارکردن پشتڕاست نەکرایەوە. سەرەتا هەوڵی چوونەژوورەوە بدە؛ ئەگەر هەژمار دروست نەکراوە، بەستەرێکی نوێ وەربگرە.',
  success:'هەژماری بەڕێوەبەر و پشتڕاستکردنەوەی دوو هەنگاوی تۆمار کران.',next:'چاوەڕێی کۆدی نوێی Authenticator بکە، پاشان بچۆ ژوورەوە. کۆدی ئێستا بەکارهێنراوە.',open:'چوونەژوورەوەی پانێڵی بەڕێوەبردن',
  privacy:'وشەی نهێنی و کلیل تەنها بۆ تۆمارکردن بۆ SendPost دەنێردرێن. هیچ خزمەتگوزارییەکی دەرەکی یان هەڵگرتنی ناوخۆیی بەکارناهێنرێت.',secure:'پشتڕاستکردنەوەی پارێزراو'
 }
};
if(typeof document!=='undefined'){
 // The fragment is cleared during module evaluation, before any async task.
 let privateToken=consumeToken(window.location,window.history), privateSeed=null, language='fa', terminal='missing', pending=false;
 const by=id=>document.getElementById(id);
 const t=key=>copy[language][key];
 const setStatus=(key,kind='error')=>{terminal=key;by('status').textContent=t(key);by('status').dataset.kind=kind;};
 function translate(){
  const selected=by('language').value;language=Object.hasOwn(copy,selected)?selected:'fa';document.documentElement.lang=language;document.documentElement.dir=language==='en'?'ltr':'rtl';
  for(const node of document.querySelectorAll('[data-copy]'))node.textContent=t(node.dataset.copy);
  if(terminal)by('status').textContent=t(terminal);
 }
 function clearSecrets(){
  privateToken=null;privateSeed=null;by('seed').textContent='';by('password').value='';by('confirmation').value='';by('otp').value='';by('username').value='';
 }
 function endState(key,kind='error'){
  clearSecrets();by('setup-form').hidden=true;by('done').hidden=false;by('next').hidden=kind!=='success';setStatus(key,kind);
 }
 function boot(){
  by('language').addEventListener('change',translate);translate();
  if(!window.isSecureContext){endState('insecure');return;}
  if(!privateToken){endState('missing');return;}
  try{privateSeed=generateSeed();}catch{endState('insecure');return;}
  by('seed').textContent=privateSeed;terminal='';by('status').textContent='';by('setup-form').hidden=false;by('submit').disabled=false;
  by('setup-form').addEventListener('submit',async e=>{
   e.preventDefault();if(pending||!privateToken||!privateSeed)return;
   const input={token:privateToken,seed:privateSeed,username:by('username').value,password:by('password').value,confirmation:by('confirmation').value,otp:by('otp').value};
   try{enrollmentPayload(input);}catch{input.password='';input.confirmation='';input.otp='';input.seed='';input.token='';setStatus('invalid');return;}
   pending=true;by('submit').disabled=true;by('password').value='';by('confirmation').value='';by('otp').value='';setStatus('busy','busy');
   try{
    await enroll(input);
    endState('success','success');
   }catch(error){
    if([400,422].includes(error.status)){setStatus('invalidServer');by('submit').disabled=false;}
    else if([401,403,404,409,410].includes(error.status)){endState('invalidToken');}
    else {endState('uncertain');}
   }finally{
    input.token='';input.password='';input.confirmation='';input.otp='';input.seed='';input.username='';pending=false;
   }
  });
  // A restored page must never contain a usable prior secret or enrollment token.
  window.addEventListener('pagehide',clearSecrets);
  window.addEventListener('pageshow',event=>{if(event.persisted){endState('missing');}});
 }
 document.addEventListener('DOMContentLoaded',boot,{once:true});
}
