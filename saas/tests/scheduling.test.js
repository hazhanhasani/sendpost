import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('local calendar DST gaps, repeated minutes, quiet wrapping, deterministic jitter',async()=>{
 const {calendarMinutes,channelSlots,allocateSlots,dayWindow}=await import('../scheduling/planner.js');
 const spring=calendarMinutes('2026-03-08','America/New_York'),fall=calendarMinutes('2026-11-01','America/New_York');
 assert.equal(dayWindow('2026-03-08','America/New_York').end-dayWindow('2026-03-08','America/New_York').start,23*3600000);assert.equal(dayWindow('2026-11-01','America/New_York').end-dayWindow('2026-11-01','America/New_York').start,25*3600000);assert.equal(dayWindow('2026-12-27','Asia/Tehran').start,Date.parse('2026-12-26T20:30:00Z'));assert.equal(spring.length,1380);assert.equal(fall.length,1440); // repeated wall minute once
 assert.ok(!spring.some(x=>x.wallTime.startsWith('02:')));
 assert.equal(fall.filter(x=>x.wallTime==='01:30').length,1);
 const cfg={tenantId:'a',channelId:'-1001',localDay:'2026-11-01',timezone:'America/New_York',quietStart:'22:00',quietEnd:'09:00',cadence:8,jitterMinutes:20,revision:1};
 const list=channelSlots(cfg);assert.equal(list.length,8);assert.deepEqual(list,channelSlots(cfg));
 assert.ok(list.every(x=>x.wallTime>='09:00'&&x.wallTime<'22:00'));
 const noJitter=channelSlots({...cfg,jitterMinutes:0});assert.notDeepEqual(list,noJitter);
 const unique=allocateSlots([{channelId:'-1001',slots:list},{channelId:'-1002',slots:list.map(x=>({...x,channelId:'-1002'}) )}],{capacity:5,day:cfg.localDay,tenantId:'a'});
 assert.equal(unique.length,5);assert.equal(new Set(unique.map(x=>x.scheduledAt)).size,5);assert.ok(new Set(unique.map(x=>x.channelId)).size===2);
 assert.equal(calendarMinutes('2026-02-30','UTC').length,0);
});
const engine=process.env.SCHEDULE_TEST_PGLITE_MODULE;
test('real PostgreSQL staging plan uses quota day, excludes expiry, respects RLS and never creates jobs',{skip:!engine},async()=>{
 const {PGlite}=await import(engine),db=new PGlite(),{createScheduleSubsystem}=await import('../scheduling/service.js');
 const query=async(sql,params=[])=>{const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}};
 const pool={connect:async()=>({query,release(){}})};
 const scope=async(t,fn)=>{await db.exec('BEGIN');try{await db.query("SELECT set_config('app.tenant_id',$1,true)",[t]);const v=await fn();await db.exec('COMMIT');return v}catch(e){await db.exec('ROLLBACK');throw e}};
 let now=Date.parse('2026-12-27T00:00:00Z');
 try{
 for(const p of ['../migrations/0001-core.sql','../billing/001_billing.sql','../queue/migrations/0001-queue.sql','../admin/migrations/0001-admin.sql','../scheduling/migrations/0001-scheduling.sql'])await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
 await db.exec("INSERT INTO saas_tenants(id,name) VALUES ('a','A'),('b','B'); INSERT INTO saas_users(id,display_name) VALUES ('1','A'),('2','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('a','1','customer'),('b','2','customer'); INSERT INTO billing_plans(id,name,active) VALUES ('p','Test',true); INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES ('v','p','Test',1,'XTR',30,'{\"posts\":4,\"channels\":2,\"postTypes\":[\"text\"]}')");
 const plan=JSON.stringify({posts:4,channels:2,postTypes:['text']});
 for(const [t,i,ch] of [['a','1','-1001'],['b','2','-1002']]){
  const o='00000000-0000-4000-8000-00000000000'+i,sub='00000000-0000-4000-9000-00000000000'+i;
  await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'p','v','Test',$4,1,'XTR',30,'paid','2026-12-01','2027-01-01')",[o,t,i,plan]);
  await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,1,'XTR','2026-12-01')",['charge-'+i,o,t,i]);
  await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'p','v',$4,'2026-12-01','2026-12-27T16:00:00Z')",[sub,o,t,plan]);
  await db.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,time_zone,quiet_start,quiet_end,publication_mode) VALUES($1,$2,'test',true,false,'Asia/Tehran','00:00','09:00','draft')",[t,ch]);
 }
 await db.exec("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,time_zone,quiet_start,quiet_end) VALUES('a','-1003','second',true,false,'UTC','22:00','08:00'); CREATE ROLE schedule_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO schedule_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO schedule_runtime; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO schedule_runtime; SET ROLE schedule_runtime");
 const a={id:'1',tenantId:'a',role:'customer'},b={id:'2',tenantId:'b',role:'customer'};
 const dis=createScheduleSubsystem(pool,{now:()=>now}),ena=createScheduleSubsystem(pool,{now:()=>now,planningEnabled:true});
 const request={channelId:'-1001',cadence:3,jitterMinutes:10,enabled:true,expectedRevision:0,quotaTimezone:'Asia/Tehran'};
 assert.equal((await dis.customer.preview(a,{day:'2026-12-27'})).ok,false);assert.equal((await dis.admin.configure({role:'super_admin',id:'00000000-0000-4000-8000-111111111111'},'a',request)).ok,false);
 assert.equal((await dis.customer.configure(b,request)).ok,false);
 assert.equal((await dis.customer.configure(a,{...request,cadence:5})).ok,false);
 assert.equal((await dis.customer.configure(a,request)).ok,true);
 assert.equal((await dis.customer.configure(a,request)).ok,false);
 assert.equal((await dis.customer.configure(a,{...request,channelId:'-1003',quotaTimezone:'UTC'})).ok,false);
 assert.equal((await dis.customer.configure(a,{...request,channelId:'-1003'})).ok,true);
 await scope('a',()=>db.query("INSERT INTO saas_usage(tenant_id,day,published,pending,uncertain) VALUES('a','2026-12-27',1,0,1)"));
 const p=await dis.customer.preview(a,{day:'2026-12-27'});assert.equal(p.ok,true);assert.ok(p.slots.length>0&&p.slots.length<=2);
 assert.ok(p.slots.every(x=>Date.parse(x.scheduledAt)<Date.parse('2026-12-27T16:00:00Z')));
 assert.equal((await dis.planner.planDay('a',{day:'2026-12-27'})).ok,false);
 assert.equal((await ena.planner.planDay('a',{day:'2026-12-27'})).ok,false);
 await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='schedule_planning'");
 const saved=await ena.planner.planDay('a',{day:'2026-12-27'});assert.ok(saved.ok&&!saved.duplicate);assert.deepEqual(saved.slots,p.slots);
 assert.equal((await ena.planner.planDay('a',{day:'2026-12-27'})).duplicate,true);
 assert.equal((await db.query('SELECT * FROM saas_schedule_slots')).rows.length,0);
 assert.equal((await scope('b',()=>db.query('SELECT * FROM saas_schedule_slots'))).rows.length,0);
 assert.equal((await scope('a',()=>db.query('SELECT * FROM saas_jobs'))).rows.length,0);
 assert.equal((await dis.customer.configure(a,{...request,expectedRevision:1,cadence:2})).ok,true);
 assert.equal((await ena.planner.planDay('a',{day:'2026-12-27'})).ok,false);
 now=Date.parse('2026-12-27T16:00:00Z');assert.equal((await dis.customer.preview(a,{day:'2026-12-27'})).ok,false);
 }finally{await db.close()}
});
