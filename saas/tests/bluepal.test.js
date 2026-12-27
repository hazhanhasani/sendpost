import test from 'node:test';
import {createEconomics} from '../billing/economics.js';
import assert from 'node:assert/strict';
import {createBluePalClient} from '../billing/bluepal.js';
const track='TRK-8841203991', goodUrl=`https://www.bluepal.ir/pay/${track}`;
const config={merchantId:'merchant-fixture',apiKey:'synthetic-api-key'};
test('provider uses exact documented toman contract and never follows redirects',async()=>{
 const calls=[];const client=createBluePalClient({fetchImpl:async(url,options)=>{calls.push({url,options});return Response.json(calls.length===1?{result:100,track_id:track,payment_url:goodUrl}:{result:100,status:'success',amount:199000});}});
 assert.deepEqual(await client.request(config,{amountToman:199000,callbackUrl:'https://obs.bluepanel.sbs/subscription/',description:'SendPost subscription'}),{trackId:track,paymentUrl:goodUrl});
 assert.equal(calls[0].url,'https://www.bluepal.ir/api/v1/payments/request');assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].options.headers.Authorization,'Bearer synthetic-api-key');assert.equal(JSON.parse(calls[0].options.body).amount,199000);
 assert.deepEqual(await client.verify(config,track,199000),{state:'verified'});assert.equal(calls[1].url,`https://www.bluepal.ir/api/v1/payments/verify/${track}`);
});
test('reject malicious URLs, mismatched amounts, malformed or ambiguous provider responses',async()=>{
 for(const body of [{result:100,track_id:track,payment_url:`https://www.bluepal.ir.evil.test/pay/${track}`},{result:100,track_id:track,payment_url:`https://www.bluepal.ir/pay/${track}?next=evil`},{result:100,track_id:track,payment_url:'https://www.bluepal.ir/pay/TRK-000'}]){
  const client=createBluePalClient({fetchImpl:async()=>Response.json(body)});await assert.rejects(client.request(config,{amountToman:199000,callbackUrl:'https://obs.bluepanel.sbs/subscription/',description:'SendPost subscription'}));
 }
 for(const [body,state] of [[{result:100,status:'success',amount:199001},'review'],[{result:100,status:'success',amount:'199000'},'review'],[{result:201},'review'],[{result:202},'failed'],[{result:404},'review'],[{result:429},'retry']]){
  const client=createBluePalClient({fetchImpl:async()=>Response.json(body)});assert.equal((await client.verify(config,track,199000)).state,state);
 }
});
import {createBluePalService} from '../billing/bluepal.js';
import {createAdminAuth} from '../admin/auth.js';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
test('real PostgreSQL ledger, tenant checks, immutable price, credentials, duplicate and mismatch protection',async()=>{
 const db=new PGlite();let at=Date.now();const clock=()=>new Date(at),ownerId=randomUUID(),inviteId=randomUUID(),userId='8000000000000001',tenantId='t1',session={userId,tenantId,authMode:'web'},masterKey=Buffer.alloc(32,23);
 try{
  for(const path of ['../migrations/0001-core.sql','../admin/migrations/0001-admin.sql','../admin/migrations/0003-private-web.sql','../billing/001_billing.sql','../billing/refund-migrations/0001-refunds.sql','../billing/promo-migrations/0001-promotions.sql','../billing/promo-migrations/0002-discounted-orders.sql','../billing/bluepal-migrations/0001-bluepal.sql','../billing/bluepal-migrations/0003-cost-assumptions.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
  const query=async(sql,params=[])=>{const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length};};const pool={query,connect:async()=>({query,release(){}})};
  await query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','unused','unused',true)",[ownerId]);
  await query("INSERT INTO saas_users(id,display_name) VALUES($1,'test')",[userId]);await query("INSERT INTO saas_tenants(id,name) VALUES($1,'test')",[tenantId]);await query("INSERT INTO saas_members(tenant_id,user_id,role) VALUES($1,$2,'customer')",[tenantId,userId]);
  await query("INSERT INTO saas_web_invites(id,owner_id,label,issued_at,claim_until,valid_until,claimed_at,user_id,tenant_id,login_name) VALUES($1,$2,'test',now()-interval '1 hour',now()+interval '1 hour',now()+interval '2 hours',now(),$3,$4,'tester')",[inviteId,ownerId,userId,tenantId]);
  await db.exec("INSERT INTO billing_plans(id,name,active) VALUES('p','Basic',true); INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('v','p','Basic',100,'XTR',30,'{}'); UPDATE billing_plans SET current_version_id='v' WHERE id='p';");
  const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({id:ownerId,role:'super_admin',username:'owner'})})},{masterKey});const principal=await auth.authenticate('a'.repeat(43));
  let requests=0,verifies=0,amount=199000,mismatch=false;const fetchImpl=async(url,options)=>{
   if(url.endsWith('/request')){requests++;amount=JSON.parse(options.body).amount;const track='TRK-'+requests;return Response.json({result:100,track_id:track,payment_url:'https://www.bluepal.ir/pay/'+track})}
   verifies++;return Response.json({result:100,status:'success',amount:mismatch?amount+1:amount});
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
  const config=await service.admin(principal,{action:'configure',merchantId:'merchant-fixture',apiKey:'synthetic-key-123',mode:'live',expectedRevision:null,confirm:true});assert.equal(config.apiKey,undefined);
  const p1=await service.admin(principal,{action:'set-price',planVersionId:'v',amountToman:199000,expectedPriceId:null,confirm:true});
  await assert.rejects(service.admin(principal,{action:'set-price',planVersionId:'v',amountToman:199001,expectedPriceId:null,confirm:true}),{code:'revision_conflict'});
  const requestId=randomUUID(),start={action:'start',planVersionId:'v',expectedPriceId:p1.priceId,requestId,confirm:true};await assert.rejects(make(false).customer(session,start),{code:'bluepal_disabled'});
  const o=await service.customer(session,start);assert.equal(o.amountToman,199000);assert.equal(o.state,'pending');assert.equal(requests,1);
  assert.equal((await make(false).customer(session)).orders[0].paymentUrl,null);
  at+=1800001;assert.equal((await service.customer(session)).orders[0].paymentUrl,null);
  const p2=await service.admin(principal,{action:'set-price',planVersionId:'v',amountToman:299000,expectedPriceId:p1.priceId,confirm:true});assert.equal((await service.customer(session,start)).orderId,o.orderId);assert.equal(requests,1);
  const verified=await service.customer(session,{action:'verify',orderId:o.orderId});assert.equal(verified.state,'verified');assert.equal(verifies,1);
  assert.equal((await make(true).customer(session,{action:'verify',orderId:o.orderId})).state,'verified');assert.equal(verifies,1);
  const payment=(await query('SELECT amount,currency FROM billing_payments')).rows[0];assert.deepEqual(payment,{amount:1990000,currency:'IRR'});assert.equal((await query('SELECT count(*)::int AS n FROM billing_subscriptions')).rows[0].n,1);
  await assert.rejects(service.customer(session,{...start,requestId:randomUUID()}),{code:'price_changed'});
  const afterExpiry=await service.customer(session,{...start,expectedPriceId:p2.priceId,requestId:randomUUID()});
  const rotated=await service.admin(principal,{action:'configure',merchantId:'merchant-next',apiKey:'synthetic-rotated-999',mode:'sandbox',expectedRevision:config.revision,confirm:true});
  assert.equal((await service.customer(session)).orders[0].paymentUrl,null);
  await query("UPDATE saas_web_invites SET revoked_at=now() WHERE id=$1",[inviteId]);await assert.rejects(service.customer(session,{action:'verify',orderId:afterExpiry.orderId}),{code:'permission_denied'});
  await assert.rejects(service.admin({id:ownerId,role:'super_admin'},{action:'reconcile',orderId:afterExpiry.orderId,confirm:true}),{code:'permission_denied'});
  assert.equal((await service.admin(principal,{action:'reconcile',orderId:afterExpiry.orderId,confirm:true})).state,'verified');
  assert.equal((await service.admin(principal,{action:'reconcile',orderId:afterExpiry.orderId,confirm:true})).state,'verified');
  assert.equal((await query('SELECT count(*)::int AS n FROM billing_subscriptions')).rows[0].n,2);
  await query("UPDATE saas_web_invites SET revoked_at=NULL WHERE id=$1",[inviteId]);
  await service.admin(principal,{action:'configure',merchantId:'merchant-next',apiKey:'synthetic-rotated-999',mode:'live',expectedRevision:rotated.revision,confirm:true});
  mismatch=true;const bad=await service.customer(session,{...start,expectedPriceId:p2.priceId,requestId:randomUUID()});assert.equal((await service.customer(session,{action:'verify',orderId:bad.orderId})).state,'review');assert.equal((await query('SELECT count(*)::int AS n FROM billing_subscriptions')).rows[0].n,2);
  const status=await service.admin(principal);assert.equal(status.revenue.grossrial??status.revenue.grossRial,'4980000');assert.ok(!JSON.stringify(status).includes('synthetic-key'));
  const sealed=(await query('SELECT sealed_key FROM billing_bluepal_credentials')).rows[0].sealed_key;assert.ok(!sealed.includes('synthetic-key'));
 }finally{await db.close()}
});
