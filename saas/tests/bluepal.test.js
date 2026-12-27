import test from 'node:test';
import {createEconomics} from '../billing/economics.js';
import assert from 'node:assert/strict';
import {createBluePalClient} from '../billing/bluepal.js';
const invoiceId='123', goodUrl='https://blupal.top/payment/01ARZ3NDEKTSV4RRFFQ69G5FAV';
const config={mode:'live',apiKey:'blu_live_fixture'};
const invoice={success:true,invoice_id:123,amount:1990000,final_amount:1990123,status:'PENDING',mode:'live',payment_link:goodUrl,expires_at:null};
test('provider uses exact blupal.top invoice contract in integer rial and never follows redirects',async()=>{
 const calls=[];const client=createBluePalClient({fetchImpl:async(url,options)=>{calls.push({url,options});return Response.json(calls.length===1?invoice:{...invoice,status:'PAID',transaction_id:456});}});
 assert.deepEqual(await client.request(config,{amountRial:1990000}),{invoiceId,paymentUrl:goodUrl,finalAmountRial:1990123,expiresAt:null});
 assert.equal(calls[0].url,'https://blupal.top/api/v1/invoices/create');assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].options.headers['X-API-Key'],'blu_live_fixture');assert.equal(calls[0].options.headers.Authorization,undefined);assert.deepEqual(JSON.parse(calls[0].options.body),{amount:1990000});
 assert.deepEqual(await client.verify(config,invoiceId,1990000,1990123),{state:'verified',transactionId:'456'});assert.equal(calls[1].url,'https://blupal.top/api/v1/invoices/123');
});
test('reject malicious URLs, mismatched amounts, malformed or ambiguous provider responses',async()=>{
 for(const data of [{...invoice,payment_link:'https://blupal.top.evil.test/payment/abc'},{...invoice,payment_link:goodUrl+'?next=evil'},{...invoice,payment_link:'https://www.bluepal.ir/pay/TRK-000'},{...invoice,mode:'sandbox'},{...invoice,final_amount:1991000},{...invoice,invoice_id:'123'}]){
  const client=createBluePalClient({fetchImpl:async()=>Response.json(data)});await assert.rejects(client.request(config,{amountRial:1990000}));
 }
 const paid={...invoice,status:'PAID',transaction_id:456};
 for(const [data,state] of [[{...paid,amount:1990001},'review'],[{...paid,amount:'1990000'},'review'],[{...paid,final_amount:1990124},'review'],[{...paid,invoice_id:124},'review'],[{...paid,transaction_id:undefined},'review'],[{...paid,mode:'sandbox'},'review'],[{...paid,status:'PENDING'},'pending'],[{...paid,status:'CANCELED'},'failed'],[{...paid,status:'EXPIRED'},'failed']]){
  const client=createBluePalClient({fetchImpl:async()=>Response.json(data)});assert.equal((await client.verify(config,invoiceId,1990000,1990123)).state,state);
 }
});
test('sandbox simulation is confined to sandbox keys and cannot use a live customer key',async()=>{
 const calls=[];const client=createBluePalClient({fetchImpl:async(url,options)=>{calls.push({url,options});return Response.json({success:true,status:'PAID',invoice_id:123,transaction_id:456});}});
 await assert.rejects(client.simulate(config,invoiceId));assert.equal(calls.length,0);
 assert.deepEqual(await client.simulate({mode:'sandbox',apiKey:'blu_test_fixture'},invoiceId),{transactionId:'456'});
 assert.equal(calls[0].url,'https://blupal.top/api/v1/sandbox/invoices/123/simulate');
 assert.deepEqual(JSON.parse(calls[0].options.body),{scenario:'success'});
});
import {createBluePalService} from '../billing/bluepal.js';
import {createAdminAuth} from '../admin/auth.js';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
test('real PostgreSQL ledger, tenant checks, immutable price, credentials, duplicate and mismatch protection',async()=>{
 const db=new PGlite();let at=Date.now();const clock=()=>new Date(at),ownerId=randomUUID(),inviteId=randomUUID(),userId='8000000000000001',tenantId='t1',session={userId,tenantId,authMode:'web'},masterKey=Buffer.alloc(32,23);
 try{
  for(const path of ['../migrations/0001-core.sql','../admin/migrations/0001-admin.sql','../admin/migrations/0003-private-web.sql','../billing/001_billing.sql','../billing/refund-migrations/0001-refunds.sql','../billing/promo-migrations/0001-promotions.sql','../billing/promo-migrations/0002-discounted-orders.sql','../billing/bluepal-migrations/0001-bluepal.sql','../billing/bluepal-migrations/0003-cost-assumptions.sql','../billing/bluepal-migrations/0004-blupal-provider.sql','../billing/bluepal-migrations/0005-blupal-recovery.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
  const query=async(sql,params=[])=>{const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length};};const pool={query,connect:async()=>({query,release(){}})};
  await query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','unused','unused',true)",[ownerId]);
  await query("INSERT INTO saas_users(id,display_name) VALUES($1,'test')",[userId]);await query("INSERT INTO saas_tenants(id,name) VALUES($1,'test')",[tenantId]);await query("INSERT INTO saas_members(tenant_id,user_id,role) VALUES($1,$2,'customer')",[tenantId,userId]);
  await query("INSERT INTO saas_web_invites(id,owner_id,label,issued_at,claim_until,valid_until,claimed_at,user_id,tenant_id,login_name) VALUES($1,$2,'test',now()-interval '1 hour',now()+interval '1 hour',now()+interval '2 hours',now(),$3,$4,'tester')",[inviteId,ownerId,userId,tenantId]);
  await db.exec("INSERT INTO billing_plans(id,name,active) VALUES('p','Basic',true); INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('v','p','Basic',100,'XTR',30,'{}'); UPDATE billing_plans SET current_version_id='v' WHERE id='p';");
  const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({id:ownerId,role:'super_admin',username:'owner'})})},{masterKey});const principal=await auth.authenticate('a'.repeat(43));
  let requests=0,verifies=0,amount=1990000,mismatch=false,paid=true,transactionOverride=null,uncertainCreate=false;const invoices=new Map();const fetchImpl=async(url,options)=>{
   if(options.headers['X-API-Key'].startsWith('blu_test_')){
    if(url.endsWith('/create'))return Response.json({...invoice,invoice_id:900,amount:100000,final_amount:100123,mode:'sandbox',payment_link:'https://blupal.top/sandbox/payment/TEST900'});
    if(url.endsWith('/simulate'))return Response.json({success:true,status:'PAID',invoice_id:900,transaction_id:901});
    return Response.json({...invoice,invoice_id:900,amount:100000,final_amount:100123,mode:'sandbox',status:'PAID',transaction_id:901});
   }
   if(url.endsWith('/create')){requests++;if(uncertainCreate)throw Error('network timeout fixture');amount=JSON.parse(options.body).amount;invoices.set(requests,amount);return Response.json({...invoice,invoice_id:requests,amount,final_amount:amount+123,payment_link:'https://blupal.top/payment/TEST'+requests})}
   verifies++;const id=Number(url.split('/').at(-1)),a=invoices.get(id);return Response.json({...invoice,invoice_id:id,status:paid?'PAID':'PENDING',transaction_id:transactionOverride??id+100,amount:mismatch?a+1:a,final_amount:a+123});
  };
  const make=enabled=>createBluePalService(pool,{enabled,masterKey,publicOrigin:'https://obs.bluepanel.sbs',fetchImpl,clock});const service=make(true);
  await query("INSERT INTO saas_users(id,display_name) VALUES('700','member')");
  await query("INSERT INTO saas_tenants(id,name) VALUES('t-linked','linked')");
  await query("INSERT INTO saas_members(tenant_id,user_id,role) VALUES('t-linked','700','customer')");
  const standalone={tenantId:'t-linked',userId:'700',authMode:'account'};
  assert.equal((await make(false).customer(standalone)).enabled,false);
  await assert.rejects(make(false).customer({...standalone,tenantId}),{code:'permission_denied'});
  await assert.rejects(make(true).customer({...standalone,authMode:'telegram'}),{code:'permission_denied'});
  const costs=createEconomics(pool);
  const assumptions={revision:0,hourly_toman:1000,server_percent:60,usd_toman:300000,reserve_percent:3,support_toman:0,minimum_ai_cents:149};
  assert.equal((await costs(principal)).body.inputs,null);
  assert.equal((await costs(principal,assumptions)).status,200);
  assert.equal((await costs(principal,assumptions)).status,409);
  assert.deepEqual((await costs(principal)).body.inputs,{...assumptions,revision:1});
  await assert.rejects(service.admin({id:ownerId,role:'super_admin'}),{code:'permission_denied'});
  await assert.rejects(service.customer({...session,userId:'8000000000000002'}),{code:'permission_denied'});
  const legacyRevision=randomUUID();
  await query("INSERT INTO billing_bluepal_credentials(revision,merchant_id,mode,sealed_key) VALUES($1,'old-merchant','live','legacy-ciphertext')",[legacyRevision]);
  await query("INSERT INTO billing_bluepal_current_credential(singleton,revision) VALUES(true,$1)",[legacyRevision]);
  assert.equal((await service.admin(principal)).credential.configured,false);
  assert.equal((await service.customer(session)).enabled,false);
  await assert.rejects(service.admin(principal,{action:'configure',apiKey:'blu_test_fixture',mode:'live',expectedRevision:legacyRevision,confirm:true}),{code:'invalid_credential'});
  const config=await service.admin(principal,{action:'configure',apiKey:'blu_live_fixture123',mode:'live',expectedRevision:legacyRevision,confirm:true});assert.equal(config.apiKey,undefined);
  assert.equal((await service.customer(session)).enabled,false);
  await assert.rejects(service.admin(principal,{action:'activate',expectedRevision:config.revision,confirm:true}),{code:'payment_review'});
  const sandbox=await service.admin(principal,{action:'configure',apiKey:'blu_test_fixture',mode:'sandbox',expectedRevision:config.revision,confirm:true});
  assert.deepEqual(await service.admin(principal,{action:'sandbox-test',expectedRevision:sandbox.revision,confirm:true}),{sandboxVerified:true});
  assert.equal((await query('SELECT count(*)::int AS n FROM billing_payments')).rows[0].n,0);
  const live=await service.admin(principal,{action:'configure',apiKey:'blu_live_fixture123',mode:'live',expectedRevision:sandbox.revision,confirm:true});
  assert.equal((await service.customer(session)).enabled,false);
  await assert.rejects(service.admin(principal,{action:'activate',expectedRevision:live.revision}),{code:'confirmation_required'});
  assert.equal((await service.admin(principal,{action:'activate',expectedRevision:live.revision,confirm:true})).enabled,true);
  assert.equal((await service.customer(session)).enabled,true);

  const p1=await service.admin(principal,{action:'set-price',planVersionId:'v',amountToman:199000,expectedPriceId:null,confirm:true});
  await assert.rejects(service.admin(principal,{action:'set-price',planVersionId:'v',amountToman:199001,expectedPriceId:null,confirm:true}),{code:'revision_conflict'});
  const requestId=randomUUID(),start={action:'start',planVersionId:'v',expectedPriceId:p1.priceId,requestId,confirm:true};await assert.rejects(make(false).customer(session,start),{code:'bluepal_disabled'});
  const o=await service.customer(session,start);assert.equal(o.amountToman,199000);assert.equal(o.finalAmountRial,1990123);assert.equal(o.state,'pending');assert.equal(requests,1);
  assert.equal((await make(false).customer(session)).orders[0].paymentUrl,null);
  at+=1800001;assert.equal((await service.customer(session)).orders[0].paymentUrl,'https://blupal.top/payment/TEST1');
  const p2=await service.admin(principal,{action:'set-price',planVersionId:'v',amountToman:299000,expectedPriceId:p1.priceId,confirm:true});assert.equal((await service.customer(session,start)).orderId,o.orderId);assert.equal(requests,1);
  paid=false;
  await service.webhook({success:true,event:'payment.completed',invoice_id:1,status:'PAID',mode:'live',amount:1990000,final_amount:1990123,payer_card:'do-not-store'});
  assert.equal((await query('SELECT count(*)::int AS n FROM billing_subscriptions')).rows[0].n,0);
  assert.equal((await service.reconcileDue()).checked,1);
  assert.equal((await query('SELECT count(*)::int AS n FROM billing_subscriptions')).rows[0].n,0);
  paid=true;at+=60001;
  const verified=await service.customer(session,{action:'verify',orderId:o.orderId});assert.equal(verified.state,'verified');assert.equal(verifies,2);
  assert.equal((await make(true).customer(session,{action:'verify',orderId:o.orderId})).state,'verified');assert.equal(verifies,2);
  const payment=(await query('SELECT amount,currency FROM billing_payments')).rows[0];
  const receipt=(await query('SELECT invoice_id,final_amount_rial,provider_transaction_id FROM billing_bluepal_attempts WHERE order_id=$1',[o.orderId])).rows[0];
  assert.deepEqual(receipt,{invoice_id:'1',final_amount_rial:1990123,provider_transaction_id:'101'});
  await assert.rejects(query('UPDATE billing_bluepal_attempts SET final_amount_rial=1990124 WHERE order_id=$1',[o.orderId]),/immutable_blupal_receipt/);
assert.deepEqual(payment,{amount:1990000,currency:'IRR'});assert.equal((await query('SELECT count(*)::int AS n FROM billing_subscriptions')).rows[0].n,1);
  await assert.rejects(service.customer(session,{...start,requestId:randomUUID()}),{code:'price_changed'});
  const afterExpiry=await service.customer(session,{...start,expectedPriceId:p2.priceId,requestId:randomUUID()});
  const rotated=await service.admin(principal,{action:'configure',apiKey:'blu_test_rotated999',mode:'sandbox',expectedRevision:live.revision,confirm:true});
  assert.equal((await service.customer(session)).orders[0].paymentUrl,null);
  await query("UPDATE saas_web_invites SET revoked_at=now() WHERE id=$1",[inviteId]);await assert.rejects(service.customer(session,{action:'verify',orderId:afterExpiry.orderId}),{code:'permission_denied'});
  await assert.rejects(service.admin({id:ownerId,role:'super_admin'},{action:'reconcile',orderId:afterExpiry.orderId,confirm:true}),{code:'permission_denied'});
  assert.equal((await service.admin(principal,{action:'reconcile',orderId:afterExpiry.orderId,confirm:true})).state,'verified');
  assert.equal((await service.admin(principal,{action:'reconcile',orderId:afterExpiry.orderId,confirm:true})).state,'verified');
  assert.equal((await query('SELECT count(*)::int AS n FROM billing_subscriptions')).rows[0].n,2);
  await query("UPDATE saas_web_invites SET revoked_at=NULL WHERE id=$1",[inviteId]);
  const newLive=await service.admin(principal,{action:'configure',apiKey:'blu_live_rotated999',mode:'live',expectedRevision:rotated.revision,confirm:true});
  await service.admin(principal,{action:'activate',expectedRevision:newLive.revision,confirm:true});
  mismatch=true;const bad=await service.customer(session,{...start,expectedPriceId:p2.priceId,requestId:randomUUID()});assert.equal((await service.customer(session,{action:'verify',orderId:bad.orderId})).state,'review');assert.equal((await query('SELECT count(*)::int AS n FROM billing_subscriptions')).rows[0].n,2);
  mismatch=false;transactionOverride=101;
  assert.equal((await service.admin(principal,{action:'reconcile',orderId:bad.orderId,confirm:true})).state,'review');
  assert.equal((await query('SELECT count(*)::int AS n FROM billing_subscriptions')).rows[0].n,2);
  assert.equal((await service.admin(principal,{action:'deactivate',expectedRevision:newLive.revision,confirm:true})).enabled,false);
  assert.equal((await service.customer(session)).enabled,false);
await service.admin(principal,{action:'activate',expectedRevision:newLive.revision,confirm:true});
  transactionOverride=null;uncertainCreate=true;
  const uncertain=await service.customer(standalone,{...start,expectedPriceId:p2.priceId,requestId:randomUUID()});
  assert.equal(uncertain.state,'review');
  await assert.rejects(service.customer(standalone,{...start,expectedPriceId:p2.priceId,requestId:randomUUID()}),{code:'checkout_outstanding'});
  await assert.rejects(service.admin(principal,{action:'resolve-no-invoice',orderId:uncertain.orderId,confirm:true}),{code:'confirmation_required'});
  assert.equal((await service.admin(principal,{action:'resolve-no-invoice',orderId:uncertain.orderId,providerDashboardChecked:true,confirm:true})).state,'failed');
  uncertainCreate=false;paid=false;
  const aged=await service.customer(standalone,{...start,expectedPriceId:p2.priceId,requestId:randomUUID()});
  at+=86400001;
  assert.equal((await service.customer(standalone,{action:'verify',orderId:aged.orderId})).state,'review');
  assert.equal((await service.customer(standalone)).orders.find(x=>x.orderId===aged.orderId).paymentUrl,aged.paymentUrl);
  await assert.rejects(service.customer(standalone,{...start,expectedPriceId:p2.priceId,requestId:randomUUID()}),{code:'checkout_outstanding'});
  await assert.rejects(service.admin(principal,{action:'resolve-no-invoice',orderId:aged.orderId,providerDashboardChecked:true,confirm:true}),{code:'order_conflict'});
  paid=true;at+=300001;
  assert.equal((await service.customer(standalone,{action:'verify',orderId:aged.orderId})).state,'verified');
  assert.equal((await query('SELECT count(*)::int AS n FROM billing_subscriptions')).rows[0].n,3);
  const status=await service.admin(principal);assert.equal(status.revenue.grossrial??status.revenue.grossRial,'7970369');assert.ok(!JSON.stringify(status).includes('blu_live_fixture123'));
  const sealed=(await query("SELECT sealed_key FROM billing_bluepal_credentials WHERE provider='blupal.top'")).rows[0].sealed_key;assert.ok(!sealed.includes('blu_live_fixture123'));
 }finally{await db.close()}
});
