const text={
 en:['VPS per hour · toman','Server share %','Toman per USD','Fees and buffer %','Support per order · toman','Minimum AI package · US cents / 30 days','Save assumptions','Check inputs or refresh the report.','Break-even customers','Server allocation','Text AI budget','Fees and buffer','Contribution per order','Monthly budget ceiling enforced across the term. Each estimate assumes one plan, a shared provider minimum and the current web price. Excludes media, refunds, taxes and unused package capacity. All amounts in toman.','days','No break-even'],
 fa:['هزینهٔ ساعتی سرور به تومان','سهم اشتراک از سرور ٪','قیمت دلار به تومان','کارمزد و ذخیره ٪','پشتیبانی هر سفارش به تومان','حداقل بستهٔ هوش مصنوعی به سنت در ۳۰ روز','ذخیرهٔ فرض‌ها','مقادیر را بررسی کنید یا صفحه را تازه کنید.','تعداد مشتری برای سربه‌سر شدن','سهم هزینهٔ سرور','سقف هزینهٔ متن','کارمزد و ذخیره','سهم هر فروش برای پوشش هزینهٔ ثابت','هر پلن جداگانه با قیمت فعلی وب و حداقل یک بستهٔ مشترک محاسبه می‌شود. سقف ماهانه برای کل دوره هم اعمال می‌شود. هزینهٔ رسانه، مالیات، بازپرداخت و ظرفیت استفاده‌نشدهٔ بسته در برآورد نیامده است. همهٔ مبلغ‌ها به تومان است.','روز','سربه‌سر نمی‌شود'],
 ckb:['تێچووی کاتژمێری سێرڤەر بە تمەن','بەشی سێرڤەر ٪','نرخی دۆلار بە تمەن','کرێ و پاشەکەوت ٪','پشتگیریی هەر داواکارییەک بە تمەن','کەمترین پاکێجی زیرەکیی دەستکرد بە سەنت بۆ ٣٠ ڕۆژ','پاشەکەوتکردن','ژمارەکان بپشکنە یان پەڕەکە نوێ بکەرەوە.','ژمارەی کڕیار بۆ داپۆشینی تێچوو','بەشی سێرڤەر','بودجەی دەق','کرێ و پاشەکەوت','بەشی هەر فرۆشتنێک','هەر پلانێک جیاواز بە نرخی وێب و یەک پاکێجی هاوبەش هەژمار دەکرێت. میدیا و باج و گەڕاندنەوەی پارە و بەشی بەکارنەهاتوو لە هەژماردا نین. هەموو بڕەکان بە تمەنن.','ڕۆژ','تێچوو داپۆشرێت نا']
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
 const grid=make('div','plan-grid');root.append(grid);
 for(const p of data.plans??[]){
  const card=make('article','overview-card plan-cost'),head=make('header','');
  head.append(make('h2','',p.name),make('span','record-status',format(p.days)+' '+w[14]));
  card.append(head,make('strong','metric-value',format(p.price)));
  for(const [key,i] of [['ai',10],['reserve',11],['contribution',12],['server',9],['minimumCustomers',8]]){
   const line=make('div','plan-line');line.append(make('span','',w[i]),make('b','',p[key]==null?w[15]:format(p[key])));card.append(line);
  }grid.append(card);
 }
 return root;
}
