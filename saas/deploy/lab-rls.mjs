// Run only with synthetic SAAS_LAB_ID inside the isolated lab service.
import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import assert from 'node:assert/strict';
import { runtimeEnv } from './start.mjs';

const lab = process.env.SAAS_LAB_ID;
const [mode, database='sendpost'] = process.argv.slice(2);
if (!/^[a-f0-9]{12}$/.test(lab||'') || !['seed','verify'].includes(mode)
    || !['sendpost','sendpost_lab_restore'].includes(database)
    || (mode==='seed' && database!=='sendpost')) throw Error('Lab execution refused');
if (process.env.SAAS_PUBLISH_ENABLED!=='false'||process.env.SAAS_BILLING_ENABLED!=='false'
    || process.env.SAAS_PUBLIC_ORIGIN||process.env.SAAS_LEGACY_BOT_ID) throw Error('Lab execution refused');
const runtime = runtimeEnv('api',name=>readFileSync('/run/secrets/'+name,'utf8'),process.env);
if(runtime.CUSTOMER_BOT_TOKEN||runtime.CUSTOMER_WEBHOOK_SECRET)throw Error('Lab execution refused');
const url=new URL(runtime.DATABASE_URL);
assert.equal(url.hostname,'postgres');
url.pathname='/'+database;
const pool=new Pool({connectionString:url.href,max:2,connectionTimeoutMillis:4000});
pool.on('error',()=>{});
const tenantA='lab_'+lab+'_a',tenantB='lab_'+lab+'_b';
const fixtures=[[tenantA,'910001','-100991001'],[tenantB,'910002','-100991002']];
async function scope(tenant,fn){
 const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('app.tenant_id',$1,true)",[tenant]);const result=await fn(c);await c.query('COMMIT');return result}
 catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}
}
const scalar=async(sql,params=[])=>Number((await pool.query(sql,params)).rows[0].n);
async function roleChecks(){
 const r=(await pool.query("SELECT current_user AS role,current_database() AS database,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user")).rows[0];
 assert.deepEqual(r,{role:'sendpost_app',database,rolsuper:false,rolbypassrls:false});
 const grant=(await pool.query("SELECT has_table_privilege(current_user,'saas_migrations','SELECT') AS read,has_table_privilege(current_user,'saas_migrations','UPDATE') AS write")).rows[0];
 assert.deepEqual(grant,{read:true,write:false});
 const rls=['saas_channels','saas_sources','saas_posts','saas_jobs','saas_usage',
  'saas_source_permissions','saas_source_samples','saas_queue_tenants','saas_queue_jobs',
  'saas_queue_attempts','saas_ai_source_versions','saas_ai_draft_requests','saas_profile_samples','saas_commercial_ai_credential_uses','saas_support_messages','saas_customer_notifications','saas_media_assets','saas_schedule_configs','saas_schedule_days','saas_schedule_slots','saas_scheduled_draft_consents','saas_scheduled_draft_handoffs','saas_media_publication_intents','saas_notification_preferences','saas_notification_recipient_cursor','saas_media_upload_requests'];
 const rows=(await pool.query("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=ANY($1::text[])",[rls])).rows;
 assert.equal(rows.length,rls.length);
 assert.ok(rows.every(r=>r.relrowsecurity&&r.relforcerowsecurity));
 assert.equal(await scalar('SELECT count(*)::int AS n FROM saas_feature_flags WHERE enabled'),0);
 assert.equal(await scalar('SELECT count(*)::int AS n FROM saas_admins'),0);
 assert.equal(await scalar('SELECT count(*)::int AS n FROM billing_payments'),0);
}
async function seed(){
 // Refuse to touch any pre-existing customer or administrator data.
 for(const table of ['saas_tenants','saas_users','saas_admins','billing_orders','billing_payments','billing_subscriptions'])
  assert.equal(await scalar('SELECT count(*)::int AS n FROM '+table),0);
 for(const [t,u,ch] of fixtures){
  await pool.query('INSERT INTO saas_tenants(id,name) VALUES($1,$2)',[t,'Synthetic Lab']);
  await pool.query('INSERT INTO saas_users(id,display_name) VALUES($1,$2)',[u,'Synthetic Lab']);
  await pool.query("INSERT INTO saas_members(tenant_id,user_id,role) VALUES($1,$2,'customer')",[t,u]);
  await scope(t,async c=>{
   await c.query('INSERT INTO saas_channels(tenant_id,id,title) VALUES($1,$2,$3)',[t,ch,'Synthetic channel']);
   await c.query("INSERT INTO saas_sources(tenant_id,channel_id,id,kind,uri,permission,enabled) VALUES($1,$2,'fixture-source','rss','https://example.invalid/lab','pending',false)",[t,ch]);
   await c.query("INSERT INTO saas_posts(tenant_id,channel_id,id,body,fingerprint,state) VALUES($1,$2,'fixture-post','synthetic body','synthetic-fingerprint','cancelled')",[t,ch]);
   await c.query("INSERT INTO saas_jobs(tenant_id,post_id,id,scheduled_at,state) VALUES($1,'fixture-post','fixture-job',now(),'cancelled')",[t]);
   await c.query("INSERT INTO saas_usage(tenant_id,day,published,uncertain) VALUES($1,'2026-01-01',0,0)",[t]);
  });
 }
}
async function verify(){
 assert.equal(await scalar('SELECT count(*)::int AS n FROM saas_tenants'),2);
 for(const table of ['saas_channels','saas_sources','saas_posts','saas_jobs','saas_usage']){
  assert.equal(await scalar('SELECT count(*)::int AS n FROM '+table),0);
  for(const [t] of fixtures) await scope(t,async c=>{
   const rows=(await c.query('SELECT tenant_id FROM '+table)).rows;
   assert.deepEqual(rows,[{tenant_id:t}]);
   assert.equal((await c.query('SELECT tenant_id FROM '+table+' WHERE tenant_id=$1',[t===tenantA?tenantB:tenantA])).rowCount,0);
  });
 }
 await assert.rejects(scope(tenantA,c=>c.query(
  "INSERT INTO saas_channels(tenant_id,id,title) VALUES($1,'-100991003','blocked')",[tenantB])),
  e=>e?.code==='42501');
}
try{
 await roleChecks();
 if(mode==='seed')await seed();
 await verify();
 console.log(JSON.stringify({kind:'lab_rls',mode,database,tenants:2,crossTenantReadBlocked:true,crossTenantWriteBlocked:true,migrationLedgerReadOnly:true}));
}catch{console.error('Disposable lab RLS assertion failed');process.exitCode=1}
finally{await pool.end()}
