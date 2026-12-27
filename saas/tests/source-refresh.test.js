import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const engine=process.env.SOURCE_REFRESH_TEST_PGLITE_MODULE;
test('staged refresh: tenant fairness, RLS, revision fencing, expiry, no network by default', {skip:!engine},async()=>{
 const {PGlite}=await import(engine),db=new PGlite();
 const {createSourceRefreshSubsystem}=await import('../sources/refresh.js');
 let now=Date.parse('2026-12-27T09:00:00Z');
 const scope=async(tenant,fn)=>{await db.exec('BEGIN');try{await db.query("SELECT set_config('app.tenant_id',$1,true)",[tenant]);const r=await fn();await db.exec('COMMIT');return r}catch(e){await db.exec('ROLLBACK');throw e}};
 const query=async(sql,params=[])=>{const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}};
 const pool={connect:async()=>({query,release(){}})};
 const admin='00000000-0000-4000-8000-111111111111';
 try{
 for(const p of ['../migrations/0001-core.sql','../billing/001_billing.sql','../admin/migrations/0001-admin.sql','../sources/migrations/0001-sources.sql','../sources/refresh-migrations/0001-refresh.sql'])await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
 await db.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','fixture','fixture',true)",[admin]);
 await db.exec("INSERT INTO saas_tenants(id,name) VALUES ('a','A'),('b','B'); INSERT INTO saas_users(id,display_name) VALUES ('1','A'),('2','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('a','1','customer'),('b','2','customer'); INSERT INTO billing_plans(id,name,active) VALUES ('plan','Test',true); INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES ('v','plan','Test',1,'XTR',30,'{}')");
 for(const [t,i,ch] of [['a','1','-10001'],['b','2','-10002']]){
  const o='00000000-0000-4000-8000-00000000000'+i,sub='00000000-0000-4000-9000-00000000000'+i;
  await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'plan','v','Test','{}',1,'XTR',30,'paid','2026-12-01','2027-01-01')",[o,t,i]);
  await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,1,'XTR','2026-12-01')",['charge-'+i,o,t,i]);
  await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'plan','v','{}','2026-12-01','2027-01-01')",[sub,o,t]);
  await db.query("INSERT INTO saas_channels(tenant_id,id,title,verified) VALUES($1,$2,'test',true)",[t,ch]);
  for(const [id,kind,uri] of [['rss','rss','https://'+t+'.publisher.com/feed'],['direct','custom','direct file'],['pending','website','https://'+t+'.publisher.com/pending']]){
   const approved=id!=='pending';await db.query("INSERT INTO saas_sources(tenant_id,channel_id,id,kind,uri,permission,enabled) VALUES($1,$2,$3,$4,$5,$6,$7)",[t,ch,id,kind,uri,approved?'approved':'pending',approved]);
   if(approved)await db.query("INSERT INTO saas_source_permissions(tenant_id,channel_id,source_id,kind,uri_snapshot,rights,consent_evidence,consented_by,consented_at,expires_at,max_age_hours,revision,review_state,reviewed_by,reviewed_at,review_note) VALUES($1,$2,$3,$4,$5,'license_verified','fixture rights',$6,'2026-12-26','2026-12-29',24,1,'approved',$7,'2026-12-26','reviewed')",[t,ch,id,kind,uri,i,admin]);
  }
 }
 await db.exec("CREATE ROLE source_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO source_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO source_runtime; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO source_runtime; SET ROLE source_runtime");
 const calls=[];let revokeDuringIO=false;
 const pinned={resolve:async()=>[{address:'8.8.8.8',family:4}],connect:async({hostname,address})=>{calls.push(hostname);if(revokeDuringIO)await scope('a',()=>db.query("UPDATE saas_source_permissions SET revision=revision+1,revoked_at=$1 WHERE tenant_id='a' AND source_id='rss'",[new Date(now)]));return {status:200,remoteAddress:address,headers:{'content-type':'application/rss+xml'},body:'<rss><channel><item><title>News '+hostname+'</title><description>Synthetic report</description><pubDate>Sun, 27 Dec 2026 08:00:00 GMT</pubDate><author>Author</author></item></channel></rss>'}}};
 const a={id:'1',tenantId:'a',role:'customer'},b={id:'2',tenantId:'b',role:'customer'};
 const disabled=createSourceRefreshSubsystem(pool,{clock:()=>now,pinned});
 const enabled=createSourceRefreshSubsystem(pool,{clock:()=>now,networkEnabled:true,pinned,maxFetchesPerTick:1});
 assert.equal((await disabled.worker.tick()).attempted,0);assert.equal(calls.length,0);
 assert.equal((await enabled.worker.tick()).attempted,0);assert.equal(calls.length,0);
 await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='source_refresh'");
 for(let i=0;i<4&&calls.length<2;i++)await enabled.worker.tick();
 assert.deepEqual(calls,['a.publisher.com','b.publisher.com']);
 const supplied={channelId:'-10001',sourceId:'direct',revision:1,consent:true,text:'Synthetic supplied excerpt.',publishedAt:'2026-12-27T08:30:00Z',attribution:'Author'};
 assert.equal((await enabled.customer.ingestSupplied(b,supplied)).ok,false);
 assert.equal((await enabled.customer.ingestSupplied(a,{...supplied,revision:2})).ok,false);
 assert.equal((await enabled.customer.ingestSupplied(a,{...supplied,tenantId:'b'})).ok,false);
 assert.equal((await enabled.customer.ingestSupplied(a,{...supplied,consent:false})).ok,false);
 assert.equal((await enabled.customer.ingestSupplied(a,supplied)).inserted,1);
 assert.equal((await enabled.customer.ingestSupplied(a,supplied)).duplicates,1);
 const ranked=await enabled.customer.quality(a,{channelId:'-10001'});
 assert.ok(ranked.ok);assert.equal(ranked.sources.length,2);assert.ok(ranked.sources.every(x=>x.freshCount===1));assert.ok(!JSON.stringify(ranked).includes('Synthetic'));
 now+=26*3600000;
 await disabled.worker.tick();await disabled.worker.tick();
 assert.equal((await scope('a',()=>db.query("SELECT count(*)::int AS n FROM saas_source_samples"))).rows[0].n,0);
 // Restore time only for a deterministic race, never in the real worker.
 now-=25*3600000;revokeDuringIO=true;
 for(let i=0;i<5;i++){await enabled.worker.tick();if((await scope('a',()=>db.query("SELECT revoked_at FROM saas_source_permissions WHERE source_id='rss'"))).rows[0].revoked_at)break}
 assert.equal((await scope('a',()=>db.query("SELECT count(*)::int AS n FROM saas_source_samples WHERE source_id='rss'"))).rows[0].n,0);
 }finally{await db.close()}
});
