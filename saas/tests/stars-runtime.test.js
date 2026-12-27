import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createAdminAuth} from '../admin/auth.js';
import {createStore} from '../core/store.js';
import {createBillingRepository} from '../billing/postgres.js';
import {createBillingService} from '../billing/service.js';
import {createRefundService,createRefundRepository} from '../billing/refunds.js';
import {createStarsRuntime} from '../billing/stars-runtime.js';
import {createPublicBot} from '../bot/public.js';

test('owner gated live Stars from private bot through durable invoice, checkout and receipt across disable',async t=>{
 const db=new PGlite(); t.after(()=>db.close());
 await db.exec('CREATE ROLE sendpost_app');
 for(const dir of ['migrations/0001-core','admin/migrations/0001-admin','billing/001_billing','billing/bluepal-migrations/0002-web-plan-amounts','billing/promo-migrations/0001-promotions','billing/promo-migrations/0002-discounted-orders','billing/refund-migrations/0001-refunds','billing/receipt-migrations/0001-receipt-inbox','billing/receipt-migrations/0002-invoice-intents','billing/receipt-migrations/0003-stars-admission','bot/migrations/0001-bot-config','bot/migrations/0002-bot-lifecycle','bot/migrations/0003-public-bot','support/migrations/0001-support'])await db.exec(await readFile(new URL('../'+dir+'.sql',import.meta.url),'utf8'));
 const query=async(sql,p=[])=>{const r=await db.query(sql,p);return {...r,rowCount:r.rows.length||r.affectedRows||0}};
 const pool={query,connect:async()=>({query,release(){}})},owner=randomUUID();
 const privileges=(await query(`SELECT has_table_privilege('sendpost_app','billing_stars_invoices','INSERT') AS ins,
  has_column_privilege('sendpost_app','billing_stars_invoices','state','UPDATE') AS update_state,
  has_column_privilege('sendpost_app','billing_stars_invoices','bot_id','UPDATE') AS update_bot,
  has_table_privilege('sendpost_app','billing_stars_invoices','DELETE') AS del`)).rows[0];
 assert.deepEqual(privileges,{ins:true,update_state:true,update_bot:false,del:false});
 const store=createStore(pool),repo=createBillingRepository(pool),userId='700',uid=Number(userId),secret='synthetic_private_abcdef0123456789_XYZ';
 await query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','unused','unused',true)",[owner]);
 const principal=await createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:owner,username:'fixture',role:'super_admin'})})},{masterKey:Buffer.alloc(32,7)}).authenticate('a'.repeat(43));
 const u=await store.upsertCustomer({userId,locale:'fa'});
 const plan={name:'Trial fixture',planId:'custom',amount:3,active:true,durationDays:7,limits:{channels:1,posts:3,postTypes:['text']}};
 const billing=createBillingService(repo,{enabled:false});
 const refundService=createRefundService(createRefundRepository(pool),{enabled:true,webhookSecret:secret});
 let cfgRev=1,posts=[],answers=[],invoice,failInvoice=false,invoiceSends=0;
 const cfg={botId:'123456789',get revision(){return cfgRev},username:'post_airbot',call:async(method,body)=>{
  if(method==='getChat')return {id:-100987123,title:'Channel',type:'channel'};
  if(method==='getChatMember')return {status:'administrator',can_post_messages:true,user:{id:body.user_id}};
  if(method==='sendInvoice'){invoiceSends++;if(failInvoice)throw Error('ambiguous_transport');invoice=body;return {message_id:100};}
  if(method==='answerPreCheckoutQuery'){answers.push(body);return true;}
  if(['sendMessage','editMessageText'].includes(method)){posts.push(body);return {message_id:99};}
  if(method==='answerCallbackQuery')return true;
  throw Error('unexpected '+method);
 }};
 const connection={current:async()=>({bot_id:cfg.botId,config_revision:cfg.revision}),active:async()=>cfg,origin:'https://example.com'};
 const starsRuntime=createStarsRuntime({pool,connection,billing,refundService});
 const admin=(action,generation,configurationRevision=cfgRev)=>starsRuntime.admin(principal,'POST',{action,generation,configurationRevision,confirm:true});
 assert.equal((await starsRuntime.admin({id:owner,role:'super_admin'},'GET')).status,403);
 assert.equal((await starsRuntime.admin(principal,'GET')).body.enabled,false);
 assert.equal((await admin('enable',0)).status,409);
 const v=await repo.transaction(tx=>tx.publishPlanVersion(plan));
 assert.equal((await admin('enable',0,2)).status,409);
 assert.equal((await admin('enable',0)).body.enabled,true);
 cfgRev=2;assert.equal((await starsRuntime.admin(principal,'GET')).body.enabled,false);
 cfgRev=1;
 const bot=createPublicBot({pool,redis:{eval:async()=>1},connection,webhookSecret:secret,repo,billing,refundService,starsRuntime});
 const session={stage:'payment',locale:'fa',revision:1,draft:{mode:'draft',channelId:'-100987123',channelTitle:'Channel',planId:v.current_version_id,planName:'Trial fixture',checkoutOnly:true}};
 assert.equal(await store.saveSession(userId,session,0),true);
 const callback={update_id:111,callback_query:{id:'query1',from:{id:uid,is_bot:false},message:{message_id:92,chat:{id:uid,type:'private'},from:{id:Number(cfg.botId),is_bot:true}},data:'sp:1:pay'}};
 const send=update=>bot.handleUpdate(update,{webhookSecret:secret});
 await assert.rejects(bot.handleUpdate(callback,{webhookSecret:'invalid'}));
 assert.equal((await send(callback)).status,'handled');
 assert.equal(invoice,undefined); // ingress has not performed any financial outbound request
 assert.equal((await query("SELECT count(*)::int AS n FROM billing_orders")).rows[0].n,1);
 assert.equal((await send(callback)).status,'duplicate');
 await bot.drain();assert.equal(invoice.currency,'XTR');assert.equal(invoice.provider_token,'');assert.equal(invoice.prices[0].amount,3);
 assert.equal((await query('SELECT state FROM billing_stars_invoices')).rows[0].state,'sent');
 const q={id:'checkout1',from:{id:uid,is_bot:false},currency:'XTR',invoice_payload:invoice.payload,total_amount:3};
 assert.equal((await send({update_id:112,pre_checkout_query:{...q,total_amount:5}})).status,'rejected');
 assert.equal((await send({update_id:113,pre_checkout_query:{...q,from:{id:701,is_bot:false}}})).status,'rejected');
 cfgRev=2;assert.equal((await send({update_id:114,pre_checkout_query:q})).status,'rejected');cfgRev=1;
 const changed=await repo.transaction(tx=>tx.publishPlanVersion({...plan,amount:6}));
 assert.equal((await send({update_id:114,pre_checkout_query:q})).status,'rejected');
 await query("UPDATE billing_plans SET current_version_id=$1 WHERE id='custom'",[v.current_version_id]);
 assert.ok(changed.current_version_id!==v.current_version_id);
 assert.equal((await send({update_id:114,pre_checkout_query:q})).status,'approved');
 assert.equal((await admin('disable',1)).body.enabled,false);
 assert.equal((await send({update_id:115,pre_checkout_query:q})).status,'rejected');
 const payment={...q,telegram_payment_charge_id:'fixture-charge'};
 const event={update_id:116,message:{from:{id:uid,is_bot:false},chat:{id:uid,type:'private'},successful_payment:payment}};
 await assert.rejects(starsRuntime.receiptBilling({botId:'987654321'}).successfulPayment(event.message),{code:'PAYMENT_MISMATCH'});
 assert.equal((await send(event)).status,'payment_recorded');
 assert.equal((await send(event)).status,'duplicate');
 assert.equal((await billing.entitlement(u.tenantId)).plan_version_id,v.current_version_id);
 assert.equal((await query('SELECT count(*)::int AS n FROM billing_payments')).rows[0].n,1);
 const pending=await starsRuntime.admin(principal,'POST',{action:'requestRefund',orderId:invoice.payload.slice(3),reason:'customer_support',confirm:true});
 assert.equal(pending.body.refundRequested,true);assert.equal(pending.body.refundState,'pending');assert.equal(pending.body.refundExecution,false);
 assert.ok(await billing.entitlement(u.tenantId));
 const refund=await bot.receipts.acceptRefund({update:{update_id:117,message:{refunded_payment:payment}},secret});
 assert.equal(refund.status,'applied');assert.equal(await billing.entitlement(u.tenantId),null);
 assert.equal((await query('SELECT count(*)::int AS n FROM saas_jobs')).rows[0].n,0);
 assert.deepEqual(answers.map(x=>x.ok),[false,false,false,false,true,false]);
 assert.equal((await admin('enable',2)).body.enabled,true);
 assert.equal((await send({update_id:118,pre_checkout_query:q})).status,'rejected'); // old generation cannot reopen
 const next=await store.getSession(userId);assert.ok(next.revision>0);
 const reset={...session,revision:next.revision+1};
 assert.equal(await store.saveSession(userId,reset,next.revision),true);
 failInvoice=true;
 const callback2={...callback,update_id:119,callback_query:{...callback.callback_query,data:'sp:'+reset.revision+':pay'}};
 assert.equal((await send(callback2)).status,'handled');
 await bot.drain();await bot.drain();
 assert.equal(invoiceSends,2);
 assert.equal((await query("SELECT count(*)::int AS n FROM billing_stars_invoices WHERE state='uncertain'")).rows[0].n,1);
 const latest=await store.getSession(userId);
 const callback3={...callback,update_id:120,callback_query:{...callback.callback_query,data:'sp:'+latest.revision+':pay'}};
 assert.equal((await send(callback3)).status,'handled');await bot.drain();assert.equal(invoiceSends,2);
 assert.equal((await query('SELECT count(*)::int AS n FROM billing_orders')).rows[0].n,2);
});
