import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createOperations} from '../admin/operations.js';
import {createAdminAuth} from '../admin/auth.js';
import {createSourceRefreshSubsystem} from '../sources/refresh.js';

test('runtime requires owner certification, approved rights, public text and current epoch through commit',async t=>{
 const db=new PGlite(); t.after(()=>db.close());
 for(const dir of ['migrations/0001-core','admin/migrations/0001-admin','billing/001_billing','admin/migrations/0004-operations','sources/migrations/0001-sources','sources/refresh-migrations/0001-refresh'])await db.exec(await readFile(new URL('../'+dir+'.sql',import.meta.url),'utf8'));
 // Assert safe missing migration too: prior flag alone is never permission.
 const q=async(sql,p=[])=>{const r=await db.query(sql,p);return {...r,rowCount:r.affectedRows??r.rows.length}};
 const pool={query:q,connect:async()=>({query:q,release(){}})};
 const issue=async role=>{
  const id=randomUUID();await q("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,$2,$2,'x','x',true)",[id,role]);
  const auth=createAdminAuth({transaction:f=>f({getSession:async()=>({admin_id:id,username:role,role})})},{masterKey:randomBytes(32)});
  return auth.authenticate('x'.repeat(43));
 };
 const owner=await issue('super_admin'),finance=await issue('finance_manager');
 let now=Date.now();
 await db.exec(`INSERT INTO saas_tenants(id,name) VALUES ('a','A'),('b','B'); INSERT INTO saas_users(id,display_name) VALUES ('1','A'),('2','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('a','1','customer'),('b','2','customer'); INSERT INTO billing_plans(id,name,active) VALUES ('plan','Test',true); INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES ('v','plan','Test',1,'XTR',30,'{}')`);
 for(const [tenant,actor,ch] of [['a','1','-10001'],['b','2','-10002']]){
  const o=randomUUID(),sub=randomUUID();
  await q("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'plan','v','Test','{}',1,'XTR',30,'paid',$4,$5)",[o,tenant,actor,new Date(now-86400000),new Date(now+86400000)]);
  await q("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,1,'XTR',$5)",['charge-'+actor,o,tenant,actor,new Date(now-86400000)]);
  await q("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'plan','v','{}',$4,$5)",[sub,o,tenant,new Date(now-86400000),new Date(now+86400000)]);
  await q("INSERT INTO saas_channels(tenant_id,id,title,verified) VALUES($1,$2,'test',true)",[tenant,ch]);
  for(const [id,kind,rights,uri] of [
   ['approved','rss','license_verified','https://'+tenant+'.publisher.com/feed'],
   ['reference','rss','public_reference','https://'+tenant+'.publisher.com/reference'],
   ['api','api','license_verified','https://'+tenant+'.publisher.com/api'],
   ['query','website','permission_granted','https://'+tenant+'.publisher.com/page?session=abc'],
   ['telegram','telegram','permission_granted','https://t.me/sample_public']
  ]){
   await q("INSERT INTO saas_sources(tenant_id,channel_id,id,kind,uri,permission,enabled) VALUES($1,$2,$3,$4,$5,'approved',true)",[tenant,ch,id,kind,uri]);
   await q("INSERT INTO saas_source_permissions(tenant_id,channel_id,source_id,kind,uri_snapshot,rights,consent_evidence,consented_by,consented_at,expires_at,max_age_hours,revision,review_state,reviewed_by,reviewed_at,review_note) VALUES($1,$2,$3,$4,$5,$6,'fixture rights',$7,$8,$9,24,1,'approved',$10,$8,'reviewed')",[tenant,ch,id,kind,uri,rights,actor,new Date(now-86400000),new Date(now+86400000),owner.id]);
  }
 }
 await db.exec("CREATE ROLE sendpost_app NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO sendpost_app; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sendpost_app; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO sendpost_app; SET ROLE sendpost_app");
 const scope=async(tenant,fn)=>{await db.exec('BEGIN');try{await q("SELECT set_config('app.tenant_id',$1,true)",[tenant]);const r=await fn();await db.exec('COMMIT');return r}catch(e){await db.exec('ROLLBACK');throw e}};
 const sampleRows=async()=>[...(await scope('a',()=>q("SELECT summary,freshness FROM saas_source_samples"))).rows,...(await scope('b',()=>q("SELECT summary,freshness FROM saas_source_samples"))).rows];
 const calls=[];let flipEpoch=false;const ops=createOperations(pool,{sourceRuntime:true});
 const change=(principal,action,expectedRevision,confirmLicensed=true)=>ops.handle(principal,'operations','POST',{action,expectedRevision,confirm:true,confirmLicensed});
 const pinned={resolve:async()=>[{address:'8.8.8.8',family:4}],connect:async({hostname,address,url})=>{
  calls.push(url);
  if(flipEpoch){const state=(await ops.handle(owner,'operations','GET')).body.sourceRuntime;await change(owner,'source_refresh_off',state.revision);const changed=(await ops.handle(owner,'operations','GET')).body.sourceRuntime;await change(owner,'source_refresh_on',changed.revision);}
  return {status:200,remoteAddress:address,headers:{'content-type':'application/rss+xml'},body:'<rss><channel><item><title>Licensed fixture '+hostname+'</title><description>'+ 'Licensed synthetic sample '.repeat(30)+'</description><pubDate>'+new Date(now-3600000).toUTCString()+'</pubDate><author>Author</author></item><item><title>Unknown date</title><description>Do not retain</description></item></channel></rss>'};
 }};
 const runtime=createSourceRefreshSubsystem(pool,{clock:()=>now,networkEnabled:true,certifiedOnly:true,pinned,maxFetchesPerTick:2});
 await q("UPDATE saas_feature_flags SET enabled=true WHERE name='source_refresh'");
 await runtime.worker.tick();
 assert.deepEqual(calls,[],'legacy flag without owner certification must never fetch');
 await db.exec('RESET ROLE');
 await db.exec(await readFile(new URL('../sources/refresh-migrations/0002-source-runtime.sql',import.meta.url),'utf8'));
 await db.exec('SET ROLE sendpost_app');
 assert.equal((await change(finance,'source_refresh_on',1)).status,403);
 assert.equal((await change({...owner},'source_refresh_on',1)).status,403);
 assert.equal((await change(owner,'source_refresh_on',1,false)).status,400);
 assert.equal((await change(owner,'source_refresh_on',1)).status,200);
 assert.equal((await change(owner,'source_refresh_on',1)).status,409);
 for(let i=0;i<4&&calls.length<2;i++)await runtime.worker.tick();
 assert.deepEqual(calls.sort(),['https://a.publisher.com/feed','https://b.publisher.com/feed']);
 const saved=await sampleRows();assert.equal(saved.length,2);
 assert.ok(saved.every(x=>x.freshness==='fresh'&&Array.from(x.summary).length<=240));
 assert.equal((await q('SELECT * FROM saas_source_samples')).rows.length,0);
 const lastSuccess=(await ops.handle(owner,'operations','GET')).body.sourceRuntime.lastSuccessfulAt;assert.ok(lastSuccess);
 assert.equal((await runtime.customer.quality({tenantId:'a',id:'1',role:'customer'},{channelId:'-10001'})).networkEnabled,true);
 assert.equal((await runtime.customer.quality({tenantId:'b',id:'2',role:'customer'},{channelId:'-10001'})).ok,false);
 assert.equal((await q('SELECT fetch_window_count FROM saas_source_runtime')).rows[0].fetch_window_count,2);
 await q("UPDATE saas_feature_flags SET enabled=true WHERE name='customer_maintenance'");now+=310000;
 for(let i=0;i<3;i++)await runtime.worker.tick();assert.equal(calls.length,2);
 await q("UPDATE saas_feature_flags SET enabled=false WHERE name='customer_maintenance'");
 await scope('a',()=>q('DELETE FROM saas_source_samples'));await scope('b',()=>q('DELETE FROM saas_source_samples'));
 flipEpoch=true;
 for(let i=0;i<5&&calls.length===2;i++)await runtime.worker.tick();
 assert.ok(calls.length>2);
 assert.equal((await sampleRows()).length,0,'in-flight results after disable/re-enable must not commit');
 assert.deepEqual((await ops.handle(owner,'operations','GET')).body.sourceRuntime.lastSuccessfulAt,lastSuccess);
 // A different worker cannot bypass a globally exhausted bucket.
 await q("UPDATE saas_source_runtime SET fetch_window_at=now()+interval '1 hour',fetch_window_count=4");
 flipEpoch=false;now+=310000;const beforeBudget=calls.length;
 const secondWorker=createSourceRefreshSubsystem(pool,{clock:()=>now,networkEnabled:true,certifiedOnly:true,pinned,maxFetchesPerTick:2});
 for(let i=0;i<3;i++)await secondWorker.worker.tick();assert.equal(calls.length,beforeBudget);
 // A raw legacy flag must not revive an expired owner certification.
 await q("UPDATE saas_source_runtime SET certified_at=now()-interval '31 days',certified_until=now()-interval '1 day',fetch_window_at=now()-interval '1 hour',fetch_window_count=0");
 for(let i=0;i<3;i++)await secondWorker.worker.tick();assert.equal(calls.length,beforeBudget);
 assert.equal((await runtime.customer.quality({tenantId:'a',id:'1',role:'customer'},{channelId:'-10001'})).networkEnabled,false);
 const state=(await ops.handle(owner,'operations','GET')).body.sourceRuntime;assert.equal(state.enabled,false);assert.equal((await change(owner,'source_refresh_off',state.revision)).status,200);
 const previous=calls.length;now+=360000;
 for(let i=0;i<3;i++)await runtime.worker.tick();
 assert.equal(calls.length,previous);
});

test('owner system drawer displays observed source state and sends only a confirmed revision',async()=>{
 const {renderSafety}=await import('../web/private-web.js');
 const originalDoc=globalThis.document,originalConfirm=globalThis.confirm;
 class Node{constructor(tag){this.tagName=tag;this.children=[];this.textContent='';}append(...children){this.children.push(...children);}setAttribute(){}}
 globalThis.document={createElement:tag=>new Node(tag)};
 let allowed=false,submitted=[],readCount=0,reloaded=0;
 globalThis.confirm=()=>allowed;
 try{
  const owner=renderSafety({items:[{name:'customer_maintenance',enabled:false}]},{lang:'fa',read:async()=>{readCount++;return {backup:{state:'pending'},sourceRuntime:{enabled:false,revision:7,certifiedUntil:null,lastSuccessfulAt:null}}},send:async input=>{submitted.push(input);return {ok:true}},reload:()=>{reloaded++}});
  await Promise.resolve();
  const descend=(x)=>[x,...x.children.flatMap(descend)];
  const toggle=descend(owner).find(x=>x.tagName==='button'&&x.textContent.includes('فعال‌سازی ۳۰ روزه'));
  assert.ok(toggle);assert.equal(toggle.disabled,false);assert.ok(readCount>=1);
  await toggle.onclick();assert.deepEqual(submitted,[]);
  allowed=true;await toggle.onclick();
  assert.deepEqual(submitted,[{action:'source_refresh_on',expectedRevision:7,confirm:true,confirmLicensed:true}]);assert.equal(reloaded,1);
 }finally{if(originalDoc===undefined)delete globalThis.document;else globalThis.document=originalDoc;if(originalConfirm===undefined)delete globalThis.confirm;else globalThis.confirm=originalConfirm}
});
