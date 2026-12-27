import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerBot } from '../bot/index.js';

function fixture(overrides={}) {
  const calls=[], sessions=new Map(), claims=new Set(), accounts=[], activations=[], invoices=[], paymentEvents=[];
  let event=0, permitted=true, entitled=false, botPosts=true, memberStatus='administrator', previewCount=0;
  const store={
    async claimUpdate(id){if(claims.has(id))return false;claims.add(id);return true},
    async getSession(userId){return structuredClone(sessions.get(userId)??null)},
    async saveSession(userId,value,expectedRevision){if((sessions.get(userId)?.revision??0)!==expectedRevision)return false;sessions.set(userId,structuredClone(value));return true},
    async upsertCustomer(a){accounts.push(a)},
    async listPlans(){return [{id:'monthly-v1',name:'Monthly',priceStars:42,durationDays:30}]},
    async listChannels(){return [{title:'My Channel',telegramChatId:'-100123'}]},
    async getAccount(){return {displayName:'Test customer'}},
    async activateChannel(a){activations.push(a);return true},
    async getSection({section}){return 'section:'+section}
  };
  const telegram={async call(method,payload){
    calls.push({method,payload});
    if(method==='getMe')return {id:99,username:'customer_test_bot'};
    if(method==='getChat')return {id:-100123,type:'channel',title:'My Channel'};
    if(method==='getChatMember')return payload.user_id===99?{status:'administrator',can_post_messages:botPosts}:{status:permitted?memberStatus:'member'};
    if(method==='sendInvoice'){invoices.push(payload);return {message_id:22}};
    if(method==='sendMessage'||method==='editMessageText')return {message_id:11};
    return true;
  }};
  const billing={
    async startCheckout(){return {title:'Monthly',description:'30 day subscription',payload:'opaque-order-key',currency:'XTR',prices:[{label:'Monthly',amount:42}]}},
    async isEntitled(){return entitled},
    async preCheckout(q){return q.currency==='XTR'&&q.total_amount===42},
    async successfulPayment(e){if(paymentEvents.some(x=>x.updateId===e.updateId))return {status:'duplicate',notify:false};paymentEvents.push(e);return {status:'applied',notify:true}}
  };
  const content={async preview(){previewCount++;return 'Private draft text'}};
  const bot=createCustomerBot({store,telegram,billing,content,...overrides});
  const message=(text,userId=7,chatType='private',id=++event)=>({update_id:id,message:{message_id:100+id,from:{id:userId,is_bot:false},chat:{id:chatType==='private'?userId:-1000,type:chatType},text}});
  const findButton=(prefix)=>{
    const call=calls.filter(c=>c.method==='sendMessage'||c.method==='editMessageText').at(-1);
    const button=call.payload.reply_markup.inline_keyboard.flat().find(b=>b.callback_data?.endsWith(':'+prefix));
    assert.ok(button,'missing button '+prefix);return button.callback_data;
  };
  const callback=(data,userId=7,id=++event,chatId=userId)=>({update_id:id,callback_query:{id:'cb'+id,from:{id:userId,is_bot:false},message:{message_id:11,from:{id:99,is_bot:true},chat:{id:chatId,type:'private'}},data}});
  const click=async(prefix)=>bot.handleUpdate(callback(findButton(prefix)));
  const say=async(text)=>bot.handleUpdate(message(text));
  const untilVerify=async()=>{await say('/start');await click('locale:en');await click('register');await click('add');await click('topic:technology');await say('@my_test_channel')};
  const untilPayment=async()=>{await untilVerify();await click('verify');await click('lang:ckb');await click('style:professional');await click('nosources');await click('types:text');await click('plan:0')};
  return {bot, store,calls,sessions,accounts,activations,invoices,paymentEvents,message,callback,click,say,untilVerify,untilPayment,findButton,setPermitted(v){permitted=v},setBotPosts(v){botPosts=v},setMember(v){memberStatus=v},setEntitled(v){entitled=v},previewCount:()=>previewCount};
}

test('private customer starts a persisted onboarding and localized home, not an ordinary group or bot message',async()=>{
 const f=fixture();await f.bot.handleUpdate(f.message('/start',7,'supergroup'));assert.equal(f.calls.length,0);
 await f.say('/start');assert.equal(f.sessions.get('7').stage,'locale');
 await f.click('locale:fa');await f.click('register');
 assert.equal(f.sessions.get('7').stage,'home');assert.equal(f.accounts[0].locale,'fa');
 assert.ok(f.calls.some(c=>c.method==='editMessageText'));
 assert.equal(f.calls.filter(c=>c.method==='sendMessage').length,1);
});

test('same update cannot register twice, stale revision and cross-chat callback cannot advance',async()=>{
 const f=fixture();const first=f.message('/start');await f.bot.handleUpdate(first);await f.bot.handleUpdate(first);
 assert.equal(f.calls.filter(c=>c.method==='sendMessage').length,1);
 const id=f.findButton('locale:en');await f.bot.handleUpdate(f.callback(id,8,90,7));assert.equal(f.sessions.has('8'),false);
 await f.bot.handleUpdate(f.callback(id));assert.equal(f.sessions.get('7').stage,'register');
 await f.bot.handleUpdate(f.callback(id));assert.equal(f.sessions.get('7').stage,'register');
});

test('requires channel manager and customer bot with posting rights; fails closed without either',async()=>{
 const f=fixture();await f.untilVerify();f.setPermitted(false);await f.click('verify');assert.equal(f.sessions.get('7').stage,'verify');
 f.setPermitted(true);f.setBotPosts(false);await f.click('verify');assert.equal(f.sessions.get('7').stage,'verify');
 f.setBotPosts(true);f.setMember('creator');await f.click('verify');assert.equal(f.sessions.get('7').stage,'contentLanguage');
});

test('payment invoice is server selected in Stars, and activation only after payment, preview and fresh channel permission',async()=>{
 const f=fixture();await f.untilPayment();assert.equal(f.sessions.get('7').stage,'payment');
 await f.click('checkpayment');assert.equal(f.previewCount(),0);
 await f.click('pay');assert.equal(f.invoices[0].currency,'XTR');assert.equal(f.invoices[0].chat_id,7);assert.equal(f.invoices[0].prices[0].amount,42);
 f.setEntitled(true);await f.click('checkpayment');assert.equal(f.sessions.get('7').stage,'preview');assert.equal(f.previewCount(),1);
 f.setPermitted(false);await f.click('activate');assert.equal(f.activations.length,0);
 f.setPermitted(true);await f.click('activate');assert.equal(f.activations.length,1);assert.equal(f.activations[0].channelId,'-100123');assert.equal(f.activations[0].profile.mode,'draft');
 assert.equal(f.activations[0].userId,'7');
});

test('resume preserves channel details and back navigation never bypasses verification',async()=>{
 const f=fixture();await f.untilVerify();const before=f.sessions.get('7');
 await f.say('/start');assert.equal(f.sessions.get('7').stage,'verify');assert.equal(f.sessions.get('7').draft.channelRef,before.draft.channelRef);
 await f.click('back');assert.equal(f.sessions.get('7').stage,'channel');
 await f.say('@another_channel');assert.equal(f.sessions.get('7').stage,'verify');assert.equal(f.sessions.get('7').draft.channelId,undefined);
});

test('payment pre-checkout is delegated with positive Stars and successful payment does not publish',async()=>{
 const f=fixture();
 await f.bot.handleUpdate({update_id:100,pre_checkout_query:{id:'q',from:{id:7,is_bot:false},currency:'XTR',total_amount:42,invoice_payload:'opaque-order-key'}});
 assert.equal(f.calls.at(-1).method,'answerPreCheckoutQuery');assert.equal(f.calls.at(-1).payload.ok,true);
 await f.bot.handleUpdate({update_id:101,pre_checkout_query:{id:'q2',from:{id:7,is_bot:false},currency:'USD',total_amount:42,invoice_payload:'opaque-order-key'}});
 assert.equal(f.calls.at(-1).payload.ok,false);
 const payment={update_id:102,message:{from:{id:7,is_bot:false},chat:{id:7,type:'private'},successful_payment:{currency:'XTR',total_amount:42,invoice_payload:'opaque-order-key',telegram_payment_charge_id:'fake-charge'}}};
 await f.bot.handleUpdate(payment);await f.bot.handleUpdate(payment);
 assert.equal(f.paymentEvents.length,1);assert.equal(f.activations.length,0);
});

test('invalid inputs do not become channel identifiers, and callback payload remains within Telegram byte limit',async()=>{
 const f=fixture();await f.say('/start');await f.click('locale:ckb');await f.click('register');await f.click('add');await f.click('topic:technology');
 await f.say('https://evil.example/');assert.equal(f.sessions.get('7').stage,'channel');
 assert.ok(f.calls.filter(c=>c.payload?.reply_markup).every(c=>c.payload.reply_markup.inline_keyboard.flat().every(b=>Buffer.byteLength(b.callback_data)<=64)));
});

test('subscription menu renews a verified existing channel without reactivation or unsolicited preview',async()=>{
 const f=fixture();await f.say('/start');await f.click('locale:en');await f.click('register');
 await f.click('subscription');await f.click('section:renew');await f.click('existing:0');
 assert.equal(f.sessions.get('7').stage,'plans');await f.click('plan:0');
 assert.equal(f.sessions.get('7').draft.channelId,'-100123');f.setEntitled(true);
 await f.click('checkpayment');assert.equal(f.sessions.get('7').stage,'home');assert.equal(f.previewCount(),0);assert.equal(f.activations.length,0);
});
test('Telegram payment support command displays existing support route and no external payment link',async()=>{
 const f=fixture();await f.say('/paysupport');assert.equal(f.calls.at(-1).method,'sendMessage');assert.equal(f.calls.at(-1).payload.text,'section:paymentSupport');
});
test('concurrent valid check-payment callbacks acquire only one wizard revision and preview once',async()=>{
 const f=fixture();await f.untilPayment();f.setEntitled(true);const cb=f.findButton('checkpayment');
 await Promise.all([f.bot.handleUpdate(f.callback(cb)),f.bot.handleUpdate(f.callback(cb))]);
 assert.equal(f.previewCount(),1);assert.equal(f.sessions.get('7').stage,'preview');
});
test('false/invalid Stars checkout does not send an invoice or activate',async()=>{
 const f=fixture({billing:{startCheckout:async()=>({currency:'USD',prices:[{amount:42}]}),isEntitled:async()=>false,preCheckout:async()=>false,successfulPayment:async()=>false}});
 await f.untilPayment();await f.click('pay');assert.equal(f.invoices.length,0);assert.equal(f.activations.length,0);
});

test('receipt recovery pending is not acknowledged as recorded or silently rejected',async()=>{const f=fixture({billing:{startCheckout:async()=>null,isEntitled:async()=>false,preCheckout:async()=>false,successfulPayment:async()=>({status:'retry',notify:false})}});const update={update_id:111,message:{from:{id:7,is_bot:false},chat:{id:7,type:'private'},successful_payment:{currency:'XTR',total_amount:42,invoice_payload:'opaque-order-key',telegram_payment_charge_id:'fake-charge'}}};await assert.rejects(f.bot.handleUpdate(update),/payment_reconciliation_pending/);assert.equal(f.calls.length,0);});
test('paysupport fallback gives actionable support without a payment link',async()=>{const f=fixture();delete f.store.getSection;await f.say('/paysupport');assert.match(f.calls.at(-1).payload.text,/dashboard.*Support.*ticket/);assert.match(f.calls.at(-1).payload.text,/Do not pay again/);});
test('unimplemented native recurring invoice is rejected',async()=>{const f=fixture({billing:{startCheckout:async()=>({title:'Monthly',description:'30 day',payload:'opaque-order-key',currency:'XTR',prices:[{amount:42}],subscription_period:2592000}),isEntitled:async()=>false,preCheckout:async()=>false,successfulPayment:async()=>({status:'review',notify:true})}});await f.untilPayment();await f.click('pay');assert.equal(f.invoices.length,0);});

test('precheckout replay answers from order adapter rather than generic claim',async()=>{const f=fixture();const q={update_id:300,pre_checkout_query:{id:'q-repeat',from:{id:7,is_bot:false},currency:'XTR',total_amount:42,invoice_payload:'opaque-order-key'}};await f.bot.handleUpdate(q);await f.bot.handleUpdate(q);assert.equal(f.calls.filter(x=>x.method==='answerPreCheckoutQuery').length,2);});

test('Arabic interface covers account creation and content choices',async()=>{
 const f=fixture();await f.say('/start');await f.click('locale:ar');await f.click('register');
 assert.equal(f.accounts.at(-1).locale,'ar');
 await f.click('add');const prompt=f.calls.at(-1).payload;
 assert.match(prompt.text,/موضوع/);
 assert.ok(prompt.reply_markup.inline_keyboard.flat().some(b=>b.text==='التقنية'));
});
