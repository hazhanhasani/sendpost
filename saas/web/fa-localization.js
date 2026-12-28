// Display-only localization. Raw identifiers, payloads, user content and API keys
// remain unchanged; Persian labels must never become values submitted to the API.
const snake=k=>String(k??'').replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/[- ]/g,'_').toLowerCase();
const fields={
 id:'شناسه',name:'نام',title:'عنوان',display_name:'نام نمایشی',username:'نام کاربری',role:'نقش',roles:'نقش‌ها',locale:'زبان رابط',language:'زبان',topic:'موضوع',style:'سبک نگارش',kind:'نوع',state:'وضعیت',status:'وضعیت',verification:'وضعیت بررسی',permission:'مجوز',review_state:'وضعیت بازبینی',rights:'حق استفاده',source:'منشأ',uri:'نشانی منبع',body:'متن',subject:'موضوع تیکت',reason:'دلیل',code:'کد نتیجه',action:'عملیات',
 active:'فعال',enabled:'فعال',verified:'تأییدشده',paused:'متوقف',disabled:'غیرفعال',configured:'تنظیم‌شده',current:'نسخهٔ فعلی',duplicate:'تکراری',execution_enabled:'اجرای فعال',first_purchase_only:'فقط خرید اول',stars_enabled:'فروش با استارز',
 tenant_id:'شناسه مشتری',customer_id:'شناسه مشتری',channel_id:'شناسه کانال',bot_id:'شناسه ربات',actor_id:'شناسه عامل',target_id:'شناسه هدف',request_id:'شناسه درخواست',order_id:'شناسه سفارش',post_id:'شناسه پست',plan_id:'شناسه پلن',plan_version_id:'شناسه نسخه پلن',subscription_id:'شناسه اشتراک',target_subscription_id:'شناسه اشتراک هدف',proposal_id:'شناسه پیشنهاد',promotion_id:'شناسه تخفیف',provider_id:'ارائه‌دهنده',version_id:'شناسه نسخه',revision:'شماره بازبینی',profile:'شخصیت محتوایی',types:'انواع پست',post_types:'انواع پست',
 amount:'مبلغ',paid_amount:'مبلغ پرداخت‌شده',amount_toman:'مبلغ به تومان',amount_xtr:'مبلغ استارز',currency:'واحد پول',discount_type:'نوع تخفیف',discount_value:'مقدار تخفیف',max_redemptions:'سقف استفاده از تخفیف',duration_days:'مدت اعتبار (روز)',proposed_duration_days:'مدت پیشنهادی (روز)',channels:'کانال‌ها',channels_limit:'سقف کانال‌ها',posts:'پست‌ها',posts_limit:'سقف پست‌ها',limits:'سهمیه‌ها',limit:'سقف',cap:'سقف مصرف',used:'مصرف‌شده',published:'منتشرشده',pending:'در انتظار',uncertain:'نامشخص',attempts:'تعداد تلاش‌ها',last_error_code:'آخرین خطا',
 priority:'اولویت',input_microusd_per_million_tokens:'هزینه ورودی هر میلیون توکن (میکرودلار)',output_microusd_per_million_tokens:'هزینه خروجی هر میلیون توکن (میکرودلار)',timeout_ms:'مهلت پاسخ (میلی‌ثانیه)',min_chars:'کمینه نویسه‌ها',max_chars:'بیشینه نویسه‌ها',emoji_policy:'سیاست ایموجی',publication_mode:'حالت انتشار',mode:'حالت انتشار',time_zone:'منطقه زمانی',timezone:'منطقه زمانی',quiet_start:'آغاز ساعات سکوت',quiet_end:'پایان ساعات سکوت',
 configured_at:'زمان تنظیم',created_at:'زمان ایجاد',updated_at:'آخرین تغییر',starts_at:'آغاز اعتبار',ends_at:'پایان اعتبار',expires_at:'انقضا',scheduled_at:'زمان‌بندی انتشار',paid_at:'زمان پرداخت',refunded_at:'زمان بازپرداخت',refund_state:'وضعیت بازپرداخت',refund_requested_at:'زمان درخواست بازپرداخت',revoked_at:'زمان لغو',read_at:'زمان خواندن',event_at:'زمان رویداد',event_type:'نوع رویداد',plan_name:'نام پلن',local_day:'روز محلی',wall_time:'ساعت محلی',reviewed_at:'زمان بررسی',granted_at:'زمان تخصیص',granted_by:'مدیر تخصیص‌دهنده',proposed_start_at:'آغاز پیشنهادی',proposed_end_at:'پایان پیشنهادی',quota_day:'روز سهمیه',from:'از تاریخ',to:'تا تاریخ',
 day:'روز',spent_microusd:'هزینه مصرف‌شده (میکرودلار)',video:'ویدئو',image:'تصویر',audio:'صدا',file:'فایل',model_id:'شناسه مدل',context_window:'پنجره زمینه',capabilities:'قابلیت‌ها',error:'خطا',last_success_at:'آخرین موفقیت'
};
const states={
 ready:'آماده',active:'فعال',inactive:'غیرفعال',enabled:'فعال',disabled:'غیرفعال',unconfigured:'تنظیم نشده',not_configured:'تنظیم نشده',configured:'تنظیم‌شده',configured_unverified:'تنظیم‌شده ولی بررسی نشده',pending:'در انتظار',pending_activation:'در انتظار فعال‌سازی',pending_verification:'در انتظار بررسی',not_verified:'تأیید نشده',unverified:'تأیید نشده',verified:'تأییدشده',not_attempted:'بررسی نشده',not_applicable:'قابل اعمال نیست',approved:'تأییدشده',rejected:'رد شده',draft:'پیش‌نویس',queued:'در صف',sending:'در حال ارسال',sent:'ارسال‌شده',published:'منتشرشده',completed:'تکمیل‌شده',processing:'در حال پردازش',running:'در حال اجرا',failed:'ناموفق',error:'خطا',uncertain:'نامشخص',unknown:'نامشخص',staged:'آماده آزمایش',blocked:'مسدود',missing:'موجود نیست',unavailable:'در دسترس نیست',not_ready:'آماده نیست',stale:'قدیمی',invalid:'نامعتبر',revoked:'لغوشده',expired:'منقضی',scheduled:'زمان‌بندی‌شده',paid:'پرداخت‌شده',refunded:'بازپرداخت‌شده',canceled:'لغوشده',cancelled:'لغوشده',open:'باز',closed:'بسته',resolved:'حل‌شده',review:'نیازمند بررسی',checking:'در حال بررسی',requesting:'در حال ثبت درخواست',requested:'درخواست‌شده',reconciling:'در حال تطبیق',applied:'اعمال‌شده',granted:'اعطا‌شده',denied:'رد شده',confirmed:'تأییدشده',success:'موفق',suspended:'معلق',secret_missing:'رمز وب‌هوک موجود نیست',
 credential_missing:'کلید اختصاصی موجود نیست',catalog_unavailable:'فهرست مدل‌ها در دسترس نیست یا نیاز به تازه‌سازی دارد',model_pair_unavailable:'دو مدل مناسب نگارش و بازبینی فعال نیستند',permission_required:'اطلاعات مجوز ثبت نشده یا اعتبار آن پایان یافته',maintenance:'حالت نگهداری فعال است',budget_exhausted:'سقف بودجه تمام شده',ai_disabled:'هوش مصنوعی غیرفعال است',media_storage_unavailable:'ذخیره‌سازی رسانه در دسترس نیست',payment_review:'پرداخت نیازمند بررسی است',public_reference:'مرجع عمومی',owner_provided:'ارائه‌شده توسط مالک',license_verified:'مجوز معتبر',permission_denied:'دسترسی رد شده',queue_capacity_unavailable:'ظرفیت صف در دسترس نیست',rate_limited:'محدودیت تعداد درخواست',not_found:'یافت نشد'
};
const roles={super_admin:'مدیر ارشد',administrator:'مدیر اجرایی',admin:'مدیر',finance_manager:'مدیر مالی',support_agent:'کارشناس پشتیبانی',content_moderator:'ناظر محتوا',customer:'مشتری',channel_manager:'مدیر کانال',writer:'نویسنده',editor:'ویراستار'};
const types={text:'متن',image:'تصویر',photo:'عکس',album:'آلبوم',mixed:'ترکیبی',video:'ویدئو',poll:'نظرسنجی',file:'فایل',audio:'صدا',music:'موسیقی',morning:'تقویم صبحگاهی',website:'وب‌سایت',rss:'خبرخوان',telegram:'تلگرام',api:'رابط برنامه‌نویسی',custom:'اختصاصی',coupon:'کد تخفیف',referral:'معرفی دوستان',extension:'تمدید',upgrade:'ارتقا',downgrade:'کاهش پلن'};
const values={
 draft:'فقط پیش‌نویس',approval:'پس از تأیید',automatic:'خودکار',manual:'دستی',paid:'پرداخت‌شده',basis_points:'درصدی',fixed_xtr:'مبلغ ثابت استارز',fa:'فارسی',ckb:'کردی سورانی',ku:'کردی',kmr:'کردی کرمانجی',en:'انگلیسی',ar:'عربی',tr:'ترکی',de:'آلمانی',formal:'رسمی',friendly:'دوستانه',news:'خبری',literary:'ادبی',humor:'طنز',educational:'آموزشی',promotional:'تبلیغاتی',minimal:'مینیمال',professional:'حرفه‌ای',nature:'طبیعت',life:'زندگی',technology:'فناوری',ai:'هوش مصنوعی',sports:'ورزش',culture:'فرهنگ',literature:'ادبیات',religion:'مذهبی',education:'آموزش',economy:'اقتصاد',tourism:'گردشگری',music:'موسیقی',entertainment:'سرگرمی',shopping:'فروشگاهی',business:'کسب‌وکار',health:'سلامت',lifestyle:'سبک زندگی',custom:'اختصاصی',irr:'ریال',xtr:'استارز',usd:'دلار',toman:'تومان',customer_support:'پشتیبانی مشتری',duplicate_purchase:'خرید تکراری',service_issue:'مشکل سرویس',other:'سایر',none:'بدون ایموجی',light:'کم',balanced:'متوسط',frequent:'زیاد'
};
const planNames={basic:'پایه',plus:'پلاس',pro:'حرفه‌ای',business:'تجاری'};
export const faPlanName=name=>own(planNames,snake(name))??name;
const numericFields=new Set(['amount','paid_amount','amount_toman','amount_xtr','discount_value','max_redemptions','duration_days','proposed_duration_days','channels','channels_limit','posts','posts_limit','limit','cap','used','published','pending','uncertain','attempts','priority','input_microusd_per_million_tokens','output_microusd_per_million_tokens','timeout_ms','min_chars','max_chars','revision','spent_microusd']);
const flags={customer_publish:'انتشار دستی مشتری',live_billing:'پرداخت واقعی',ai_inference:'پردازش هوش مصنوعی',source_refresh:'تازه‌سازی منابع',schedule_planning:'برنامه‌ریزی تقویم',scheduled_draft_generation:'تولید زمان‌بندی‌شده پیش‌نویس',customer_auto_publish:'انتشار خودکار مشتری',customer_maintenance:'نگهداری سرویس مشتریان',media_storage:'ذخیره‌سازی رسانه'};
const actions={admin_operator_provision:'ساخت حساب عملیاتی',admin_operator_revoke:'لغو حساب عملیاتی',schedule_configure:'تنظیم تقویم',admin_ai_model_update:'ویرایش مدل هوش مصنوعی',admin_bluepal_sandbox_verified:'تأیید محیط آزمایشی بلوپال',admin_bluepal_sandbox_test:'آزمایش درگاه بلوپال',login_success:'ورود موفق',login_denied:'ورود ناموفق'};
const own=(obj,key)=>Object.hasOwn(obj,key)?obj[key]:null;
export const faField=key=>own(fields,snake(key));
export const faRole=role=>own(roles,snake(role))??'نقش نامشخص';
const lookup=(obj,value)=>own(obj,snake(value));
function faDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)||!Number.isFinite(Date.parse(value)))return null;
 try{return new Intl.DateTimeFormat('fa-IR',{calendar:'persian',dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Tehran'}).format(new Date(value))+' (تهران)'}catch{return null;}
}
export function faValue(key,value,context){
 if(typeof value!=='string')return null;
 const k=snake(key);
 if(numericFields.has(k)&&/^-?\d{1,40}$/.test(value)){try{return new Intl.NumberFormat('fa-IR').format(BigInt(value))}catch{}}
 if(k==='role')return faRole(value);
 if(k==='roles')return value.split(',').map(x=>faRole(x)).join('، ');
 if(k==='kind')return lookup(types,value);
 if(k==='post_types'||k==='types')return value.split(',').map(x=>lookup(types,x)??x).join('، ');
 if(['state','status','permission','verification','review_state','refund_state','rights','code','last_error_code'].includes(k))return lookup(states,value)??lookup(values,value)??null;
 if(['publication_mode','mode','source','discount_type','locale','language','topic','style','currency','reason','emoji_policy'].includes(k))return lookup(values,value)??lookup(types,value)??lookup(states,value);
 if(k==='name'&&context==='admin-system')return own(flags,snake(value));
 if(k==='name'&&['admin-plans','plans','admin-plan-versions'].includes(context)||k==='plan_name')return own(planNames,snake(value));
 if(['timezone','time_zone','quota_timezone'].includes(k))return {'Asia/Tehran':'تهران','UTC':'زمان جهانی (UTC)'}[value]??null;
 if(k==='action')return own(actions,value.replace(/[^a-zA-Z0-9]+/g,'_').toLowerCase());
 if(k.endsWith('_at')||k==='event_at'||k==='from'||k==='to')return faDate(value);
 return null;
}
const readiness={
 'Database, Redis and worker heartbeat ready':'پایگاه داده، ردیس و سرویس پردازش آماده‌اند.',
 'One or more service checks are unavailable or unhealthy':'یک یا چند سرویس در دسترس نیستند یا وضعیت سالم ندارند.',
 'Authenticated active owner':'مالک فعال و احراز هویت شده است.',
 'Public registration enabled':'ثبت‌نام عمومی فعال است.',
 'Dedicated bot configured; admission not certified':'ربات اختصاصی تنظیم شده؛ پذیرش هنوز تأیید نشده است.',
 'Dedicated bot credential is not configured':'کلید ربات اختصاصی تنظیم نشده است.',
 'HTTPS webhook registered':'وب‌هوک امن ثبت شده است.',
 'Separate secret present; ingress certification pending':'رمز مستقل ثبت شده؛ تأیید دریافت پیام در انتظار است.',
 'Dedicated webhook secret unavailable or missing':'رمز اختصاصی وب‌هوک موجود نیست یا در دسترس نیست.',
 'Encrypted dedicated credential; provider not certified':'کلید اختصاصی رمزنگاری شده؛ اتصال ارائه‌دهنده هنوز تأیید نشده است.',
 'No dedicated commercial credential configured':'کلید اختصاصی تجاری تنظیم نشده است.',
 'Enabled models configured; pricing/capability test pending':'مدل‌های فعال تنظیم شده‌اند؛ بررسی قیمت و قابلیت باقی مانده.',
 'No enabled commercial model configured':'هیچ مدل تجاری فعالی تنظیم نشده است.',
 'Active priced plan offers; eligible checkout enabled':'پلن قیمت‌دار فعال و مسیر خرید مجاز روشن است.',
 'Active plan offers configured; checkout not enabled':'پلن فعال تنظیم شده؛ پرداخت هنوز روشن نشده است.',
 'No active priced plan configured':'هیچ پلن قیمت‌دار فعالی تنظیم نشده است.',
 'Volume, decoder/scanner and recovery certification pending':'تأیید فضای ذخیره‌سازی، اسکنر، رمزگشا و بازیابی در انتظار است.',
 'Unexpected live flag; payment approval pending':'وضعیت پرداخت نیازمند بررسی و تأیید است.',
 'Explicit owner certification and priced offer required':'تأیید مالک و پلن قیمت‌دار لازم است.',
 'Owner permission, fresh priced catalog and bounded draft-only inference enabled':'مجوز مالک، فهرست تازه و پردازش محدود پیش‌نویس فعال است.',
 'Unexpected live flag; staging remains locked':'وضعیت فعال‌سازی غیرمنتظره؛ مرحله آزمایشی همچنان بسته است.',
 'Real provider and budget verification pending':'بررسی ارائه‌دهنده و بودجه باقی مانده است.',
 'Explicitly approved customer text only; automatic posting remains disabled':'فقط متن مشتری که صریحاً تأیید شده منتشر می‌شود؛ انتشار خودکار غیرفعال است.',
 'Admission stale or unavailable; publication is blocked':'تأیید انتشار قدیمی یا در دسترس نیست؛ انتشار مسدود است.',
 'Disabled until explicit owner activation':'تا فعال‌سازی صریح مالک غیرفعال است.',
 'Approved source network collection disabled or certification expired':'دریافت منابع مجاز غیرفعال شده یا اعتبار آن پایان یافته است.',
 'Owner-enabled calendar proposal worker; automatic draft and publication pipeline is not certified':'سرویس پیشنهاد تقویم فعال است؛ تولید و انتشار خودکار هنوز تأیید نشده است.',
 'Planning admission or maintenance blocks worker':'تنظیمات برنامه‌ریزی یا نگهداری، سرویس پردازش را متوقف کرده است.',
 'Calendar preview available; durable planning is off; no publishing jobs are created':'پیش‌نمایش تقویم در دسترس است؛ برنامه‌ریزی پایدار غیرفعال است و وظیفه انتشار ایجاد نمی‌شود.'
};
export function faReadinessDetail(detail){
 if(!detail)return null;
 if(Object.hasOwn(readiness,detail))return readiness[detail];
 let m=/^Stars: (enabled|disabled); standalone BluePal: (enabled|disabled); outbound refunds not certified$/.exec(detail);
 if(m)return 'استارز: '+states[m[1]]+'؛ بلوپال وب: '+states[m[2]]+'؛ بازپرداخت مستقیم تأیید نشده است.';
 m=/^Volume: ([a-z_]+); scanner: ([a-z_]+); decoder: ([a-z_]+); recovery: ([a-z_]+)$/.exec(detail);
 if(m)return ['فضای ذخیره‌سازی','اسکنر','رمزگشا','بازیابی'].map((x,i)=>x+': '+(own(states,m[i+1])??'نامشخص')).join('؛ ')+'.';
 m=/^Owner AI gate: ([a-z_]+)$/.exec(detail);
 if(m)return 'موتور هوش مصنوعی: '+(own(states,m[1])??'وضعیت نامشخص')+'.';
 m=/^Owner-certified public text collection enabled; last fresh retrieval: (.+)$/.exec(detail);
 if(m)return 'دریافت متن از منابع مجاز فعال است؛ آخرین دریافت: '+(faDate(m[1])??'ثبت نشده')+'.';
 return null;
}
