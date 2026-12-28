import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCustomerActions} from '../core/customer-actions.js';
import {createHash} from 'node:crypto';
test('manual draft editing is tenant-scoped, concurrent-safe, duplicate-safe and never touches queued or AI-reviewed posts',{skip:!process.env.AI_TEST_PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.AI_TEST_PGLITE_MODULE),db=new PGlite(),pool={async connect(){return {async query(sql,params=[]){const r=await db.query(sql,params);return {...r,rowCount:r.rows.length||r.affectedRows||0}},release(){}}}};
 try{
  for(const path of ['../migrations/0001-core.sql','../billing/001_billing.sql','../ai/migrations/0001-ai.sql','../ai/draft-migrations/0001-drafts.sql'])await db.exec(await readFile(new URL(path,import.meta.url),'utf8'));
  await db.exec(`INSERT INTO saas_tenants(id,name) VALUES('a','A'),('b','B');
   INSERT INTO saas_users(id,display_name) VALUES('42','A'),('43','B');
   INSERT INTO saas_members(tenant_id,user_id,role) VALUES('a','42','customer'),('b','43','customer');
   INSERT INTO saas_channels(tenant_id,id,title,verified) VALUES('a','-100123','A',true),('b','-100124','B',true);
   INSERT INTO billing_plans(id,name) VALUES('basic','Basic');
   INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('v1','basic','Basic',10,'XTR',30,'{"channels":1,"posts":3,"postTypes":["text"]}');
   INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES('11111111-1111-4111-8111-111111111111','a','42','basic','v1','Basic','{"channels":1,"posts":3,"postTypes":["text"]}',10,'XTR',30,'paid',now()-interval '1 day',now()+interval '1 day');
   INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES('fixture-charge','11111111-1111-4111-8111-111111111111','a','42',10,'XTR',now());
   INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','a','basic','v1','{"channels":1,"posts":3,"postTypes":["text"]}',now()-interval '1 day',now()+interval '1 day')`);
  const hash=s=>createHash('sha256').update(s.normalize('NFKC').trim()).digest('hex');
  for(const [t,ch,id,body,state,meta] of [['a','-100123','d1','Original','draft','[]'],['a','-100123','d2','Duplicate','draft','[]'],['a','-100123','d3','Queued','queued','[]'],['a','-100123','d4','Reviewed','draft','[{"sample":"x"}]'],['a','-100123','d5','Reviewed without sources','draft','[]'],['b','-100124','foreign','Foreign','draft','[]']])await db.query("INSERT INTO saas_posts(tenant_id,channel_id,id,body,state,fingerprint,source_metadata) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)",[t,ch,id,body,state,hash(body),meta]);
  await db.query(`INSERT INTO saas_ai_draft_requests(tenant_id,channel_id,actor_id,id,job_id,subscription_id,input_hash,plan_hash,profile_snapshot,policy_snapshot,sources_snapshot,snapshot_hash,prompt_revision,status,post_id,writer_model_id,editor_model_id,created_at,updated_at)
   VALUES('a','-100123','42','ai1','job1','22222222-2222-4222-8222-222222222222',$1,$1,'{}','{}','[]',$1,'r1','completed','d5','writer','editor',now(),now())`,['0'.repeat(64)]);
  await db.exec("CREATE ROLE draft_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO draft_runtime; GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA public TO draft_runtime; GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO draft_runtime; SET ROLE draft_runtime");
  const act=createCustomerActions(pool),u={id:'42',tenantId:'a'},edit={action:'edit',channelId:'-100123',postId:'d1',expectedBody:'Original',body:'Revised'};
  assert.equal((await act(u,'draft-manage',{...edit,body:'Duplicate'})).ok,false);
  assert.equal((await act(u,'draft-manage',{...edit,postId:'foreign',expectedBody:'Foreign'})).ok,false);
  assert.equal((await act(u,'draft-manage',{...edit,postId:'d3',expectedBody:'Queued'})).ok,false);
  assert.equal((await act(u,'draft-manage',{...edit,postId:'d4',expectedBody:'Reviewed'})).ok,false);
  assert.equal((await act(u,'draft-manage',{...edit,postId:'d5',expectedBody:'Reviewed without sources'})).ok,false);
  assert.deepEqual(await act(u,'draft-manage',edit),{ok:true});
  assert.equal((await act(u,'draft-manage',edit)).ok,false);
  assert.equal((await act(u,'draft-manage',{action:'discard',channelId:edit.channelId,postId:'d1',expectedBody:'Revised',confirm:true})).ok,true);
  await db.query("BEGIN");await db.query("SELECT set_config('app.tenant_id','a',true)");
  const p=(await db.query("SELECT body,state,fingerprint FROM saas_posts WHERE id='d1'")).rows[0];assert.deepEqual(p,{body:'Revised',state:'cancelled',fingerprint:hash('Revised')});
  assert.equal((await db.query("SELECT count(*)::int AS n FROM saas_jobs")).rows[0].n,0);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM saas_audit WHERE action LIKE 'customer.draft.%'")).rows[0].n,2);await db.query("COMMIT");
 }finally{await db.close()}
});
