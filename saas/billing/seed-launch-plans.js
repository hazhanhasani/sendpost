import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {Pool} from 'pg';
import {launchPlanProposals} from './launch-plans.js';

// Operator-only bootstrap for a new empty catalog. Uses migration-owner credentials,
// never an impersonated administrator or customer. Do not expose through HTTP.
export async function seedEmptyLaunchCatalog(pool,{confirm=false}={}){
 if(confirm!==true)throw Error('explicit_confirmation_required');
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  const tables=['saas_feature_flags','saas_users','saas_tenants','billing_plans','billing_plan_versions','billing_bluepal_prices','billing_bluepal_current_prices','billing_orders','billing_payments','billing_subscriptions','billing_receipt_inbox','billing_bluepal_attempts'];
  await db.query('LOCK TABLE '+tables.join(',')+' IN SHARE ROW EXCLUSIVE MODE');
  const flags=await db.query("SELECT name FROM saas_feature_flags WHERE enabled");
  if(flags.rowCount)throw Error('commercial_flags_must_be_disabled');
  for(const table of tables.slice(1)){
   if((await db.query('SELECT 1 FROM '+table+' LIMIT 1')).rowCount)throw Error('catalog_or_customer_data_not_empty');
  }
  // These are advertised candidates, not verified or activated provider routes.
  await db.query('LOCK TABLE saas_ai_models IN SHARE ROW EXCLUSIVE MODE');
  if(!(await db.query('SELECT 1 FROM saas_ai_models LIMIT 1')).rowCount){
   for(const [id,priority,input,output] of [['gpt-6-luna',10,49700,199000],['claude-haiku-5.5',20,74500,74500],['gpt-6.2-astra',30,199000,993000]]){
    await db.query("INSERT INTO saas_ai_models(id,provider_id,enabled,roles,priority,input_microusd_per_million_tokens,output_microusd_per_million_tokens,timeout_ms) VALUES($1,'freemodel',false,ARRAY['writer','editor']::text[],$2,$3,$4,60000)",[id,priority,input,output]);
    await db.query("INSERT INTO saas_audit(actor_id,action,target_id) VALUES('system:owner-authorized-launch-seed','system.ai.disabled_candidate_seeded',$1)",[id]);
   }
  }
  const created=[];
  for(const p of launchPlanProposals()){
   const plan=p.plan,ver=randomUUID(),price=randomUUID();
   await db.query('INSERT INTO billing_plans(id,name,active) VALUES($1,$2,false)',[plan.planId,plan.name]);
   await db.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,stars_enabled,duration_days,limits) VALUES($1,$2,$3,NULL,NULL,false,$4,$5::jsonb)",[ver,plan.planId,plan.name,plan.durationDays,JSON.stringify(plan.limits)]);
   await db.query('UPDATE billing_plans SET current_version_id=$2 WHERE id=$1',[plan.planId,ver]);
   await db.query('INSERT INTO billing_bluepal_prices(id,plan_version_id,amount_toman) VALUES($1,$2,$3)',[price,ver,p.amountToman]);
   await db.query('INSERT INTO billing_bluepal_current_prices(plan_version_id,price_id) VALUES($1,$2)',[ver,price]);
   await db.query("INSERT INTO saas_audit(actor_id,action,target_id) VALUES('system:owner-authorized-launch-seed','system.billing.launch_draft_created',$1),('system:owner-authorized-launch-seed','system.billing.bluepal_price_seeded',$2)",[plan.planId,price]);
   created.push({planId:plan.planId,planVersionId:ver,priceId:price,amountToman:p.amountToman,active:false});
  }
  await db.query('COMMIT');return created;
 }catch(e){try{await db.query('ROLLBACK')}catch{}throw e}finally{db.release()}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv.length!==3||process.argv[2]!=='--confirm-empty-catalog'||!process.env.DATABASE_URL){
  console.error('Requires DATABASE_URL and --confirm-empty-catalog');process.exitCode=2;
 }else{
  const pool=new Pool({connectionString:process.env.DATABASE_URL});
  try{const rows=await seedEmptyLaunchCatalog(pool,{confirm:true});console.log(JSON.stringify(rows))}
  catch(e){console.error('Seed refused or failed:', ['catalog_or_customer_data_not_empty','commercial_flags_must_be_disabled'].includes(e?.message)?e.message:'seed_failed');process.exitCode=1}
  finally{await pool.end()}
 }
}
