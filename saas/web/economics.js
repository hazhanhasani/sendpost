const text={
 en:['VPS per hour · toman','Server share %','Toman per USD','Estimated payment/expense buffer %','Support per order · toman','Minimum AI package · US cents / 30 days','Save assumptions','Check inputs or refresh the report.','Break-even customers','Server allocation','Text AI budget','Fees and buffer','Contribution per order','Monthly budget ceiling enforced across the term. Each estimate assumes one plan, a shared provider minimum and the current web price. Excludes media, refunds, taxes and unused package capacity. All amounts in toman.','days','No break-even'],
 fa:['هزینهٔ ساعتی سرور به تومان','سهم اشتراک از سرور ٪','قیمت دلار به تومان','ذخیرهٔ تخمینی پرداخت و هزینه‌ها ٪','پشتیبانی هر سفارش به تومان','حداقل بستهٔ هوش مصنوعی به سنت در ۳۰ روز','ذخیرهٔ فرض‌ها','مقادیر را بررسی کنید یا صفحه را تازه کنید.','تعداد مشتری برای سربه‌سر شدن','سهم هزینهٔ سرور','سقف هزینهٔ متن','کارمزد و ذخیره','سهم هر فروش برای پوشش هزینهٔ ثابت','هر پلن جداگانه با قیمت فعلی وب و حداقل یک بستهٔ مشترک محاسبه می‌شود. سقف ماهانه برای کل دوره هم اعمال می‌شود. هزینهٔ رسانه، مالیات، بازپرداخت و ظرفیت استفاده‌نشدهٔ بسته در برآورد نیامده است. همهٔ مبلغ‌ها به تومان است.','روز','سربه‌سر نمی‌شود'],
 ckb:['تێچووی کاتژمێری سێرڤەر بە تمەن','بەشی سێرڤەر ٪','نرخی دۆلار بە تمەن','پاشەکەوتی خەمڵێنراوی پارەدان و خەرجی ٪','پشتگیریی هەر داواکارییەک بە تمەن','کەمترین پاکێجی زیرەکیی دەستکرد بە سەنت بۆ ٣٠ ڕۆژ','پاشەکەوتکردن','ژمارەکان بپشکنە یان پەڕەکە نوێ بکەرەوە.','ژمارەی کڕیار بۆ داپۆشینی تێچوو','بەشی سێرڤەر','بودجەی دەق','کرێ و پاشەکەوت','بەشی هەر فرۆشتنێک','هەر پلانێک جیاواز بە نرخی وێب و یەک پاکێجی هاوبەش هەژمار دەکرێت. میدیا و باج و گەڕاندنەوەی پارە و بەشی بەکارنەهاتوو لە هەژماردا نین. هەموو بڕەکان بە تمەنن.','ڕۆژ','تێچوو داپۆشرێت نا']
};
// Local planning only: no invoice, ledger write, or API call. Only equal 30-day terms.
const bounded=(n,max,min=0)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const ceil=(n,d)=>(n+d-1n)/d;
export function estimateMix(plans,counts,inputs,reserveFloor){
 if(!Array.isArray(plans)||!plans.length||plans.length>100||!Array.isArray(counts)||counts.length!==plans.length||
    !counts.every(n=>bounded(n,10000))||!bounded(reserveFloor,100000000)||
    !inputs||!bounded(inputs.hourly_toman,10000000)||!bounded(inputs.server_percent,100)||
    !bounded(inputs.usd_toman,10000000,1)||!bounded(inputs.reserve_percent,100)||
    !bounded(inputs.support_toman,100000000)||!bounded(inputs.minimum_ai_cents,100000)||
    !plans.every(p=>p?.days===30&&bounded(p.price,Number.MAX_SAFE_INTEGER,1)&&typeof p.ai==='string'&&/^\d{1,24}$/.test(p.ai)))return null;
 const full=720n*BigInt(inputs.hourly_toman),server=ceil(full*BigInt(inputs.server_percent),100n);
 const minAI=ceil(BigInt(inputs.minimum_ai_cents)*BigInt(inputs.usd_toman),100n);
 let revenue=0n,reserve=0n,ai=0n;
 const customers=counts.reduce((sum,n)=>sum+n,0),support=BigInt(customers)*BigInt(inputs.support_toman);
 for(const [i,p] of plans.entries()){
  const n=BigInt(counts[i]),price=BigInt(p.price),percentage=ceil(price*BigInt(inputs.reserve_percent),100n),floor=BigInt(reserveFloor);
  revenue+=n*price;reserve+=n*(percentage>floor?percentage:floor);ai+=n*BigInt(p.ai);
 }
 if(ai<minAI)ai=minAI;
 return {customers,revenue:String(revenue),reserve:String(reserve),support:String(support),ai:String(ai),fullServer:String(full),server:String(server),balance:String(revenue-reserve-support-ai-server)};
}
const mixText={
 en:['30-day sales mix · scenario only','Enter hypothetical customer counts at current web prices. No purchases or real revenue are recorded. Only 30-day plans are included. Uses saved cost assumptions; save changes above first.','Minimum buffer per order (toman)','The provider’s public tariff page contains conflicting rates (2%, 3% and 9,000 toman). The fee is not verified for your account. The scenario defaults to a 9,000-toman buffer floor, not a charge. Each order uses the larger of this floor and the saved percentage. Taxes, refunds and media are excluded.','Hypothetical customers','Modeled gross sales','Payment/expense buffer','Support','Text AI incl. shared minimum','Full VPS (720 hours)','Allocated VPS','Modeled surplus / shortfall','0–10,000 customers per plan; whole toman only.'],
 fa:['ترکیب فروش ۳۰ روزه · سناریوی فرضی','تعداد فرضی مشتری هر پلن را با قیمت فعلی وب وارد کنید. هیچ خرید یا درآمد واقعی ثبت نمی‌شود. فقط پلن‌های ۳۰ روزه محاسبه می‌شوند؛ ابتدا تغییر فرض‌ها را در بالا ذخیره کنید.','حداقل ذخیرهٔ هر سفارش (تومان)','تعرفه‌های اعلامی بلوپال متناقض‌اند (۲٪، ۳٪ و ۹٬۰۰۰ تومان). کارمزد حساب شما تأیید نشده است. حداقل ذخیرهٔ پیش‌فرض ۹٬۰۰۰ تومان فقط یک فرض است؛ برای هر سفارش عدد بزرگ‌تر از این کف و درصد ذخیره اعمال می‌شود. مالیات، بازپرداخت و رسانه لحاظ نشده‌اند.','تعداد فرضی مشتری','فروش ناخالص فرضی','ذخیرهٔ پرداخت و هزینه‌ها','هزینهٔ پشتیبانی','بودجهٔ متن با حداقل بستهٔ مشترک','کل هزینهٔ سرور (۷۲۰ ساعت)','سهم سرور','مازاد یا کسری تخمینی','۰ تا ۱۰٬۰۰۰ مشتری برای هر پلن؛ فقط مبلغ صحیح به تومان.'],
 ckb:['تێکەڵەی فرۆشتنی ٣٠ ڕۆژە · تەنها خەماڵندن','ژمارەی خەماڵێنراوی کڕیاری هەر پلانێک بە نرخی ئێستای وێب بنووسە. هیچ کڕین یان داهاتێکی ڕاستەقینە تۆمار ناکرێت. تەنها پلانی ٣٠ ڕۆژە؛ سەرەتا گریمانەکان پاشەکەوت بکە.','کەمترین پاشەکەوتی هەر داواکارییەک (تمەن)','نرخە ڕاگەیەندراوەکانی بلوپال جیاوازن (٢٪، ٣٪ و ٩٬٠٠٠ تمەن). کرێی هەژمارەکەت پشتڕاست نەکراوەتەوە. ٩٬٠٠٠ تمەن تەنها گریمانەیە؛ بڕی گەورەتر لە نێوان ئەم سنوورە و ڕێژەی پاشەکەوت بەکار دەهێنرێت. باج و گەڕاندنەوەی پارە و میدیا هەژمار ناکرێن.','ژمارەی خەماڵێنراوی کڕیار','فرۆشتنی خەماڵێنراو','پاشەکەوتی پارەدان','پشتگیری','بودجەی دەق و کەمترین پاکێجی هاوبەش','کۆی تێچووی سێرڤەر (٧٢٠ کاتژمێر)','بەشی سێرڤەر','زیادە یان کەمی خەماڵێنراو','٠ تا ١٠٬٠٠٠ کڕیار بۆ هەر پلانێک؛ بڕی تەواو بە تمەن.']
};
export function renderEconomics(data,{lang,send,reload}){
 const w=text[lang]??text.en,make=(tag,cls,label)=>{const n=document.createElement(tag);n.className=cls;if(label!=null)n.textContent=label;return n};
 const format=v=>new Intl.NumberFormat(lang==='fa'?'fa-IR':lang==='ckb'?'ckb-IQ':'en').format(BigInt(v));
 const root=make('div','web-stack'),form=make('form','web-box plan-inputs');
 const fields=['hourly_toman','server_percent','usd_toman','reserve_percent','support_toman','minimum_ai_cents'].map((key,i)=>{
  const label=make('label','field'),input=make('input','');input.name=key;input.type='number';input.min=key==='usd_toman'?'1':'0';
  if(key.endsWith('_percent'))input.max='100';
  input.step='1';input.required=true;input.dir='ltr';input.value=data.inputs?.[key]??'';
  label.append(make('span','',w[i]),input);form.append(label);return input;
 });
 const save=make('button','primary',w[6]),status=make('p','form-note');save.type='submit';status.setAttribute('role','status');
 form.append(save,status);root.append(form,make('p','form-note',w[13]));
 form.onsubmit=async e=>{
  e.preventDefault();if(save.disabled)return;save.disabled=true;
  const input={revision:data.inputs?.revision??0,...Object.fromEntries(fields.map(x=>[x.name,Number(x.value)]))};
  try{const r=await send(input);if(!r?.ok)throw Error();reload()}catch{status.textContent=w[7];save.disabled=false}
 };
 const tariff=make('p','form-note',(mixText[lang]??mixText.en)[3]);
 const tariffLink=make('a','', 'blupal.top');tariffLink.href='https://blupal.top/landing/';tariffLink.target='_blank';tariffLink.rel='noopener noreferrer';tariff.append(make('span','',' '),tariffLink);
 const grid=make('div','plan-grid');root.append(tariff,grid);
 for(const p of data.plans??[]){
  const card=make('article','overview-card plan-cost'),head=make('header','');
  head.append(make('h2','',p.name),make('span','record-status',format(p.days)+' '+w[14]));
  card.append(head,make('strong','metric-value',format(p.price)));
  for(const [key,i] of [['ai',10],['reserve',11],['contribution',12],['server',9],['minimumCustomers',8]]){
   const line=make('div','plan-line');line.append(make('span','',w[i]),make('b','',p[key]==null?w[15]:format(p[key])));card.append(line);
  }grid.append(card);
 }
 const plans=(data.plans??[]).filter(p=>p.days===30);
 if(data.inputs&&plans.length){
  const t=mixText[lang]??mixText.en,box=make('section','web-box web-stack'),fields=make('div','plan-inputs'),result=make('div','web-stack');
  box.append(make('h2','',t[0]),make('p','form-note',t[1]),fields,result);
  const number=(name,max,value,key)=>{
   const label=make('label','field'),input=make('input','');input.name=key;input.type='number';input.min='0';input.max=String(max);input.step='1';input.required=true;input.dir='ltr';input.value=String(value);
   label.append(make('span','',name),input);fields.append(label);return input;
  };
  const counts=plans.map((p,i)=>number(p.name+' · '+format(p.price),10000,0,'mix-count-'+i)),floor=number(t[2],100000000,9000,'mix-reserve-floor');
  result.setAttribute('role','status');
  const update=()=>{
   const inputs=[...counts,floor];
   const r=inputs.every(x=>x.value.trim()!==''&&x.validity.valid)?estimateMix(plans,counts.map(x=>Number(x.value)),data.inputs,Number(floor.value)):null;
   result.replaceChildren();
   if(!r){result.append(make('p','form-note',t[12]));return}
   for(const [key,i] of [['customers',4],['revenue',5],['reserve',6],['support',7],['ai',8],['fullServer',9],['server',10],['balance',11]]){
    const line=make('div','plan-line');line.append(make('span','',t[i]),make('b','',format(r[key])));result.append(line);
   }
  };
  for(const input of [...counts,floor])input.addEventListener('input',update);
  update();root.append(box);
 }
 return root;
}
