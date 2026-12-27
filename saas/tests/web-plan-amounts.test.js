import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {createBillingRepository} from '../billing/postgres.js';
import {validatePlan} from '../core/admin-api.js';
const web={planId:'web-basic',name:'Basic',amount:null,starsEnabled:false,durationDays:30,active:false,limits:{channels:1,posts:3,postTypes:['text']}};
test('explicit web-only pricing validates without invented Stars amount',()=>{
 assert.deepEqual(validatePlan(web),web);
 for(const invalid of [{...web,starsEnabled:true},{...web,amount:10},{...web,starsEnabled:undefined}])assert.equal(validatePlan(invalid),null);
});
test('migration preserves old Stars terms and excludes web-only plans from Stars even when active',async()=>{
 const db=new PGlite(),pool={connect:async()=>({query:db.query.bind(db),release(){}})},repo=createBillingRepository(pool);
 try{
 for(const path of ['../migrations/0001-core.sql','../billing/001_billing.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
 const old=await repo.transaction(tx=>tx.publishPlanVersion({...web,planId:'stars',amount:100,starsEnabled:true,active:true}));
 await db.exec(await readFile(new URL('../billing/bluepal-migrations/0002-web-plan-amounts.sql',import.meta.url),'utf8'));
 const newer=await repo.transaction(tx=>tx.publishPlanVersion({...web,active:true}));
 const list=await repo.transaction(tx=>tx.listPlans());assert.deepEqual(list.map(x=>x.id),['stars']);assert.equal(list[0].version_id,old.current_version_id);assert.equal(list[0].amount,100);
 assert.equal(await repo.transaction(tx=>tx.getPlan(newer.id)),null);
 assert.equal(await repo.transaction(tx=>tx.currentVersion(newer.current_version_id)),null);
 const raw=(await db.query('SELECT amount,currency,stars_enabled FROM billing_plan_versions WHERE id=$1',[newer.current_version_id])).rows[0];assert.deepEqual(raw,{amount:null,currency:null,stars_enabled:false});
 // invalid combinations rejected at the DB boundary
 for(const [a,c,en] of [[100,null,true],[null,'XTR',true],[100,'XTR',false],[null,null,true]])await assert.rejects(db.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,stars_enabled,duration_days,limits) VALUES('bad','stars','bad',$1,$2,$3,30,'{}')",[a,c,en]));
 }finally{await db.close()}
});
test('launch proposals are editable bounded inactive drafts, missing prices are not invented',async()=>{
 const {launchPlanProposals,createLaunchPlanSetup}=await import('../billing/launch-plans.js');
 const rows=launchPlanProposals();assert.deepEqual(rows.map(x=>x.amountToman),[119000,249000,579000,1099000]);
 assert.ok(rows.every(x=>x.plan.active===false&&x.plan.amount===null&&validatePlan(x.plan)&&x.estimatedContributionToman>0));
 const db=new PGlite(),pool={connect:async()=>({query:db.query.bind(db),release(){}})},repo=createBillingRepository(pool);
 const {createAdminAuth}=await import('../admin/auth.js'),id='10000000-0000-4000-8000-000000000001';
 const make=role=>createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:id,username:'test',role})})},{masterKey:Buffer.alloc(32,7)}).authenticate('a'.repeat(43));
 const principal=await make('super_admin'),other=await make('finance_manager'),prices=[];
 try{
 for(const path of ['../migrations/0001-core.sql','../admin/migrations/0001-admin.sql','../billing/001_billing.sql','../billing/bluepal-migrations/0002-web-plan-amounts.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
 await db.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','test','test',true)",[id]);
 const setup=createLaunchPlanSetup(repo,{admin:async(p,input)=>{assert.equal(p,principal);prices.push(input);return {priceId:'fixture',planVersionId:input.planVersionId,amountToman:input.amountToman}}});
 await assert.rejects(setup.seed(other,{confirm:true}),{message:'permission_denied'});
 await assert.rejects(setup.seed(principal,{confirm:false}),{message:'explicit_confirmation_required'});
 await repo.transaction(tx=>tx.publishPlanVersion({planId:'basic',name:'Existing',amount:20,durationDays:7,limits:{channels:1,posts:1},active:true}));
 let r=await setup.seed(principal,{confirm:true});assert.equal(r.created.length,3);assert.deepEqual(r.skipped,['basic']);assert.equal(prices.length,3);
 r=await setup.seed(principal,{confirm:true});assert.deepEqual(r.created,[]);assert.equal(r.skipped.length,4);assert.equal(prices.length,3);
 const plans=(await db.query('SELECT id,name,active FROM billing_plans ORDER BY id')).rows;assert.equal(plans.length,4);assert.equal(plans.find(x=>x.id==='basic').name,'Existing');assert.ok(plans.filter(x=>x.id!=='basic').every(x=>!x.active));
 await db.query('UPDATE saas_admins SET active=false WHERE id=$1',[id]);await assert.rejects(setup.seed(principal,{confirm:true}),{message:'permission_denied'});
 }finally{await db.close()}
});
test('operator empty-catalog seed atomically installs four inactive price versions and refuses rerun',async()=>{
 const {seedEmptyLaunchCatalog}=await import('../billing/seed-launch-plans.js');
 const db=new PGlite(),pool={connect:async()=>({query:db.query.bind(db),release(){}})};
 try{
 for(const path of ['../migrations/0001-core.sql','../billing/001_billing.sql','../ai/migrations/0001-ai.sql','../billing/receipt-migrations/0001-receipt-inbox.sql','../billing/bluepal-migrations/0001-bluepal.sql','../billing/bluepal-migrations/0002-web-plan-amounts.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
 await assert.rejects(seedEmptyLaunchCatalog(pool),{message:'explicit_confirmation_required'});
 await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='ai_inference'");
 await assert.rejects(seedEmptyLaunchCatalog(pool,{confirm:true}),{message:'commercial_flags_must_be_disabled'});
 await db.query("UPDATE saas_feature_flags SET enabled=false WHERE name='ai_inference'");
 const created=await seedEmptyLaunchCatalog(pool,{confirm:true});assert.equal(created.length,4);assert.ok(created.every(x=>!x.active));
 assert.deepEqual((await db.query('SELECT amount_toman FROM billing_bluepal_prices ORDER BY amount_toman')).rows.map(x=>x.amount_toman),[119000,249000,579000,1099000]);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM saas_audit')).rows[0].n,11);
 assert.deepEqual((await db.query("SELECT id,enabled FROM saas_ai_models ORDER BY priority")).rows,[{id:"gpt-6-luna",enabled:false},{id:"claude-haiku-5.5",enabled:false},{id:"gpt-6.2-astra",enabled:false}]);
 await assert.rejects(seedEmptyLaunchCatalog(pool,{confirm:true}),{message:'catalog_or_customer_data_not_empty'});
 assert.equal((await db.query('SELECT count(*)::int AS n FROM billing_plan_versions')).rows[0].n,4);
 }finally{await db.close()}
});
