import test from 'node:test';
import assert from 'node:assert/strict';
import {createAnalyticsService} from '../analytics/index.js';
import {createLaunchReadiness} from '../admin/readiness.js';
test('analytics scope from authenticated user; bounded window and unavailable engagement',async()=>{
 const seen=[];const service=createAnalyticsService({report:async x=>{seen.push(x);return {totals:{sent:0,failed:0,uncertain:0,rateLimited:0,avgSentLatencyMs:null},byHour:[],byKind:[]}}},{clock:()=>Date.parse('2026-12-27T10:00:00Z')});
 const user={tenantId:'tenant-a',id:'42',role:'customer'};
 const r=await service.report(user,{timezone:'Asia/Tehran',channelId:'-100123'});assert.equal(r.ok,true);assert.equal(r.engagementAvailable,false);assert.equal(seen[0].tenantId,'tenant-a');assert.equal(seen[0].actorId,'42');
 assert.equal((await service.report(user,{tenantId:'foreign'})).ok,false);
 assert.equal((await service.report(user,{from:'2025-01-01T00:00:00Z',to:'2026-12-27T10:00:00Z'})).ok,false);
});
test('launch readiness owner-only and no invented ready flags',async()=>{
 const service=createLaunchReadiness({snapshot:async()=>{throw Error('must not call')},monitoring:{sample:async()=>{throw Error('must not call')}}});
 await assert.rejects(service.status({role:'super_admin',id:'fake'}),/permission_denied/);
});
test('actual PostgreSQL WASM tenant delivery aggregation and owner launch snapshot',{skip:!process.env.AI_TEST_PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.AI_TEST_PGLITE_MODULE);const {readFile,readdir}=await import('node:fs/promises');
 const {createAdminAuth}=await import('../admin/auth.js');const {createReadinessSnapshot}=await import('../admin/readiness.js');const {createAnalyticsRepository}=await import('../analytics/index.js');
 const db=new PGlite(),pool={async connect(){return {async query(sql,params=[]){const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}},release(){}}}};
 try{
  for(const dir of ['migrations','billing','ai/migrations','admin/migrations','bot/migrations','queue/migrations','billing/refund-migrations','prompts/migrations','sources/migrations','ai/draft-migrations','profiles/migrations','billing/promo-migrations','ai/credential-migrations','support/migrations','media/migrations','sources/refresh-migrations','billing/lifecycle-migrations','scheduling/migrations'])for(const f of (await readdir(new URL('../'+dir+'/',import.meta.url))).filter(x=>x.endsWith('.sql')).sort())await db.exec(await readFile(new URL('../'+dir+'/'+f,import.meta.url),'utf8'));
  const principalId='11111111-1111-4111-8111-111111111111';
  await db.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,'owner','super_admin','fixture','fixture',true)",[principalId]);
  await db.exec("INSERT INTO saas_tenants(id,name) VALUES('a','A'),('b','B'); INSERT INTO saas_users(id,display_name) VALUES('42','A'),('43','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES('a','42','customer'),('b','43','customer'); INSERT INTO saas_channels(tenant_id,id,title,verified) VALUES('a','-100123','a',true),('b','-100124','b',true)");
  for(const [t,ch,actor,outcome,idx] of [['a','-100123','42','sent',1],['a','-100123','42','uncertain',2],['b','-100124','43','sent',3]]){
   const id='post'+idx,j='job'+idx,lease='00000000-0000-4000-8000-00000000000'+idx;
   await db.query("INSERT INTO saas_posts(tenant_id,channel_id,id,body,kind,state,fingerprint) VALUES($1,$2,$3,'Fixture','text',$4,$3)",[t,ch,id,outcome]);
   await db.query("INSERT INTO saas_jobs(tenant_id,post_id,id,scheduled_at,state) VALUES($1,$2,$3,'2026-12-27T09:00:00Z',$4)",[t,id,j,outcome]);
   await db.query("INSERT INTO saas_queue_jobs(tenant_id,job_id,mode,approved_by,body_sha256,original_scheduled_at,expires_at,created_at) VALUES($1,$2,'manual',$3,$4,'2026-12-27T09:00:00Z','2026-12-28T00:00:00Z','2026-12-27T08:00:00Z')",[t,j,actor,'0'.repeat(64)]);
   await db.query("INSERT INTO saas_queue_attempts(tenant_id,job_id,lease_token,quota_day,claimed_at,lease_until,outcome,message_id,settled_at,send_authorized_at,verified_actor_id) VALUES($1,$2,$3,'2026-12-27','2026-12-27T09:00:00Z','2026-12-27T09:02:00Z',$4,$5,'2026-12-27T09:00:02Z','2026-12-27T09:00:01Z',$6)",[t,j,lease,outcome,outcome==='sent'?'100':null,actor]);
  }
  await db.exec("CREATE ROLE analytics_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO analytics_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO analytics_runtime; GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO analytics_runtime; SET ROLE analytics_runtime");
  const analytics=createAnalyticsService(createAnalyticsRepository(pool),{clock:()=>Date.parse('2026-12-27T10:00:00Z')});
  const u={tenantId:'a',id:'42',role:'customer'};const direct=await createAnalyticsRepository(pool).report({tenantId:'a',actorId:'42',channelId:null,from:'2026-12-20T10:00:00Z',to:'2026-12-27T10:00:00Z',timezone:'Asia/Tehran'});assert.equal(direct.totals.sent,1);const a=await analytics.report(u,{timezone:'Asia/Tehran'});
  assert.equal(a.ok,true);assert.equal(a.totals.sent,1);assert.equal(a.totals.uncertain,1);assert.equal(a.totals.avgSentLatencyMs,2000);assert.equal(a.byHour[0].hour,12);assert.equal(a.engagementAvailable,false);
  assert.equal((await analytics.report(u,{channelId:'-100124'})).ok,false);
  assert.equal((await analytics.report({...u,tenantId:'b'})).ok,false);
  const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:principalId,username:'owner',role:'super_admin'})})},{masterKey:Buffer.alloc(32,7)});
  const principal=await auth.authenticate('a'.repeat(43));
  const service=createLaunchReadiness({snapshot:createReadinessSnapshot(pool),monitoring:{sample:async()=>({services:{database:{state:'ready'},redis:{state:'ready'},worker:{state:'ready'}}})},botLifecycle:{status:async()=>({secretConfigured:false})}});
  const r=await service.status(principal);assert.equal(r.productionReady,false);assert.equal(r.liveEnabled,false);
  assert.equal(r.items.find(x=>x.key==='schedule_planning').state,'staged');assert.equal(r.items.find(x=>x.key==='customer_bot').state,'missing');assert.equal(r.items.find(x=>x.key==='infrastructure').state,'ready');assert.equal(r.items.find(x=>x.key==='plans').state,'missing');
  const {createScheduleSubsystem}=await import('../scheduling/service.js');const calendar=createScheduleSubsystem(pool,{planningEnabled:true});assert.equal((await calendar.admin.setRuntime(principal,{enabled:true,expectedRevision:0,confirm:true})).enabled,true);
  const active=await service.status(principal);assert.equal(active.items.find(x=>x.key==='schedule_planning').state,'ready');assert.match(active.items.find(x=>x.key==='schedule_planning').detail,/not certified/);assert.equal(active.productionReady,false);
  const paymentService=createLaunchReadiness({snapshot:createReadinessSnapshot(pool),paymentReadiness:async()=>({stars:false,bluepal:true,webPriced:true})});
  const paymentReady=await paymentService.status(principal);assert.equal(paymentReady.items.find(x=>x.key==='payment_certification').state,'ready');assert.match(paymentReady.items.find(x=>x.key==='payment_certification').detail,/BluePal: enabled/);assert.equal(paymentReady.items.find(x=>x.key==='plans').state,'ready');assert.equal(paymentReady.productionReady,false);
  assert.equal((await db.query('SELECT * FROM saas_queue_attempts')).rows.length,0);
 }finally{await db.close()}
});
