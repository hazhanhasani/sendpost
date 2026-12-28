import test from 'node:test';
import assert from 'node:assert/strict';
import * as analytics from '../analytics/index.js';
import {telegramClient} from '../bot/connection.js';
import * as dashboard from '../web/dashboard.js';

const user={id:'42',tenantId:'tenant-a',role:'customer'},channelId='-100123';
const now=Date.parse('2026-12-28T09:00:00Z');
function fixture({scope=true,actorStatus='creator',botStatus='administrator',count=0,stale=false,botAllowed=true,rate=true}={}){
 const calls=[],keys=[],recorded=[];let checks=0;
 const binding={bot_id:'12345',config_revision:1,release_epoch:'1'};
 const conn={current:async()=>stale?{...binding,config_revision:2}:binding,active:async()=>({botId:binding.bot_id,revision:1,releaseEpoch:'1',call:async(method,p)=>{
  calls.push([method,p]);
  if(method==='getChat')return {id:Number(channelId),type:'channel'};
  if(method==='getChatMember')return p.user_id===12345?{status:botStatus,user:{id:12345,is_bot:true},can_post_messages:botAllowed}:{status:actorStatus,user:{id:42,is_bot:false}};
  if(method==='getChatMemberCount')return count;
  throw Error('unexpected method');
 }})};
 const service=analytics.createMemberAnalyticsService({repository:{authorized:async s=>{checks++;assert.deepEqual(s,{tenantId:'tenant-a',actorId:'42',channelId});return scope},record:async (s,x)=>{recorded.push([s,x]);return [{day:x.observedAt.slice(0,10),count:x.count,observedAt:x.observedAt}]}},connection:conn,redis:{set:async(k,v,o)=>{keys.push([k,v,o]);return rate?'OK':null}},clock:()=>now});
 return {service,calls,keys,recorded,get checks(){return checks}};
}
test('real member count including zero is separate from view and reaction metrics',async()=>{
 const f=fixture();assert.deepEqual(await f.service.observe(user,{channelId}),{ok:true,scope:'telegram_member_count',channelId,count:0,observedAt:new Date(now).toISOString(),history:[{day:'2026-12-28',count:0,observedAt:new Date(now).toISOString()}]});
 assert.deepEqual(f.calls.map(x=>x[0]),['getChat','getChatMember','getChatMember','getChatMemberCount']);assert.equal(f.checks,2);assert.equal(f.recorded.length,1);assert.equal(f.keys[0][2].NX,true);assert.ok(f.keys[0][2].EX>=30);
 assert.ok(f.calls.every(([,p])=>p.chat_id===Number(channelId)));
});
test('unverified or foreign scope, extra input, tenant or role cannot access Telegram',async()=>{
 const f=fixture({scope:false});
 assert.equal((await f.service.observe(user,{channelId})).code,'permission_denied');
 assert.equal((await f.service.observe(user,{channelId,tenantId:'foreign'})).code,'invalid_request');
 assert.equal((await f.service.observe({...user,role:'administrator'},{channelId})).code,'invalid_request');
 assert.equal((await f.service.observe(user,{channelId:'@some_channel'})).code,'invalid_request');
 assert.equal(f.calls.length,0);assert.equal(f.keys.length,0);assert.equal(f.recorded.length,0);
});
test('revoked remote bot or actor privileges, stale connection, and rate limit cannot read count',async()=>{
 for(const patch of [{actorStatus:'member'},{botStatus:'left'},{botAllowed:false},{stale:true},{rate:false}]){
  const f=fixture(patch),r=await f.service.observe(user,{channelId});assert.equal(r.ok,false);assert.equal(f.calls.some(x=>x[0]==='getChatMemberCount'),false);assert.equal(f.recorded.length,0);
 }
});
test('invalid Telegram response is unavailable rather than a made-up zero',async()=>{
 for(const count of [-1,'8',Infinity,null,1.5]){const f=fixture({count});const r=await f.service.observe(user,{channelId});assert.equal(r.code,'member_count_unavailable');assert.equal(Object.hasOwn(r,'count'),false);assert.equal(f.recorded.length,0);}
});
test('dedicated Telegram client permits only the new read method and strict API response',async()=>{
 const seen=[];const call=telegramClient('12345:'+'a'.repeat(35),async(url,options)=>{seen.push([url,options]);return new Response(JSON.stringify({ok:true,result:12}));});
 assert.equal(await call('getChatMemberCount',{chat_id:-100123}),12);
 assert.match(seen[0][0],/\/getChatMemberCount$/);assert.equal(JSON.parse(seen[0][1].body).chat_id,-100123);
 await assert.rejects(call('getChatAdministrators'));assert.equal(seen.length,1);
});
test('customer dashboard member metric uses fixed scoped CSRF POST and validates actual response',async()=>{
 const identity={user:{role:'customer'},csrfToken:'fixture'},seen=[];
 const result=await dashboard.fetchMemberCount(channelId,identity,async(url,o)=>{seen.push([url,o]);return new Response(JSON.stringify({ok:true,scope:'telegram_member_count',channelId,count:0,observedAt:new Date(now).toISOString(),members:['private']}));});
 assert.deepEqual(result,{channelId,count:0,observedAt:new Date(now).toISOString()});
 assert.equal(seen[0][0],'/subscription/api/channel-members');assert.equal(seen[0][1].method,'POST');assert.equal(seen[0][1].headers['X-CSRF-Token'],'fixture');assert.deepEqual(JSON.parse(seen[0][1].body),{channelId});
 await assert.rejects(dashboard.fetchMemberCount(channelId,{user:{role:'administrator'},csrfToken:'fixture'},()=>{throw Error('must not fetch')}));
 await assert.rejects(dashboard.fetchMemberCount(channelId,identity,async()=>new Response(JSON.stringify({ok:true,scope:'telegram_member_count',channelId:'-100124',count:0,observedAt:new Date(now).toISOString()}))));
});
test('actual PostgreSQL tenant scope, disabled users and unverified channels',{skip:!process.env.AI_TEST_PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.AI_TEST_PGLITE_MODULE);const {readFile}=await import('node:fs/promises');
 const db=new PGlite(),pool={async connect(){return {async query(sql,params=[]){const r=await db.query(sql,params);return {...r,rowCount:r.rows.length||r.affectedRows||0}},release(){}}}};
 try{
  await db.exec(await readFile(new URL('../migrations/0001-core.sql',import.meta.url),'utf8'));
  await db.exec("INSERT INTO saas_tenants(id,name) VALUES('tenant-a','A'),('tenant-b','B'); INSERT INTO saas_users(id,display_name) VALUES('42','A'),('43','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES('tenant-a','42','customer'),('tenant-b','43','customer'); INSERT INTO saas_channels(tenant_id,id,title,verified) VALUES('tenant-a','-100123','a',true),('tenant-a','-100125','unverified',false),('tenant-b','-100124','b',true); CREATE ROLE member_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO member_runtime; GRANT SELECT,UPDATE ON ALL TABLES IN SCHEMA public TO member_runtime; SET ROLE member_runtime");
  const repo=analytics.createMemberAnalyticsRepository(pool),s={tenantId:'tenant-a',actorId:'42',channelId};
  assert.equal(await repo.authorized(s),true);assert.equal(await repo.authorized({...s,channelId:'-100124'}),false);assert.equal(await repo.authorized({...s,channelId:'-100125'}),false);assert.equal(await repo.authorized({...s,actorId:'43'}),false);
  await db.exec("UPDATE saas_users SET disabled=true WHERE id='42'");assert.equal(await repo.authorized(s),false);
 }finally{await db.close()}
});

test('member history reports only distinct actual observation dates and signed growth',async()=>{
 const observation={ok:true,scope:'telegram_member_count',channelId,count:8,observedAt:new Date(now).toISOString(),history:[
  {day:'2026-12-24',count:10,observedAt:'2026-12-24T11:00:00.000Z'},
  {day:'2026-12-28',count:8,observedAt:new Date(now).toISOString(),members:['private']} ]};
 const result=await dashboard.fetchMemberCount(channelId,{user:{role:'customer'},csrfToken:'fixture'},async()=>new Response(JSON.stringify(observation)));
 assert.deepEqual(result.history,[{day:'2026-12-24',count:10,observedAt:'2026-12-24T11:00:00.000Z'},{day:'2026-12-28',count:8,observedAt:new Date(now).toISOString()}]);
 assert.equal(result.growth,-2);
 const single=dashboard.normalizeMemberHistory([observation.history[1]],observation.observedAt);assert.equal(single.growth,null);
 const invalid=dashboard.normalizeMemberHistory([observation.history[0],{...observation.history[1],day:'2026-12-24'}],observation.observedAt);assert.equal(invalid.history,null);
 const missing=dashboard.normalizeMemberHistory(undefined,observation.observedAt);assert.equal(missing.history,null);
});
test('daily samples persist under forced RLS, same-day latest wins, sparse history is never padded, 90-day retention',{skip:!process.env.AI_TEST_PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.AI_TEST_PGLITE_MODULE);const {readFile}=await import('node:fs/promises');
 const db=new PGlite(),pool={async connect(){return {async query(sql,params=[]){const r=await db.query(sql,params);return {...r,rowCount:r.rows.length||r.affectedRows||0}},release(){}}}};
 try{
  await db.exec(await readFile(new URL('../migrations/0001-core.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../migrations/0002-member-observations.sql',import.meta.url),'utf8'));
  await db.exec("INSERT INTO saas_tenants(id,name) VALUES('tenant-a','A'),('tenant-b','B'); INSERT INTO saas_users(id,display_name) VALUES('42','A'),('43','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES('tenant-a','42','customer'),('tenant-b','43','customer'); INSERT INTO saas_channels(tenant_id,id,title,verified) VALUES('tenant-a','-100123','a',true),('tenant-a','-100125','unverified',false),('tenant-b','-100124','b',true); CREATE ROLE observations_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO observations_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO observations_runtime; SET ROLE observations_runtime");
  const repo=analytics.createMemberAnalyticsRepository(pool),s={tenantId:'tenant-a',actorId:'42',channelId},other={tenantId:'tenant-b',actorId:'43',channelId:'-100124'};
  const snap=(scope,count,observedAt)=>repo.record(scope,{count,observedAt});
  await snap(s,90,'2026-09-01T10:00:00.000Z');await snap(s,10,'2026-12-24T09:00:00.000Z');await snap(other,777,'2026-12-28T08:00:00.000Z');
  await snap(s,8,'2026-12-28T09:00:00.000Z');await snap(s,9,'2026-12-28T08:00:00.000Z');
  const h=await snap(s,7,'2026-12-28T12:00:00.000Z');
  assert.deepEqual(h,[{day:'2026-12-24',count:10,observedAt:'2026-12-24T09:00:00.000Z'},{day:'2026-12-28',count:7,observedAt:'2026-12-28T12:00:00.000Z'}]);
  assert.deepEqual(await repo.history(s),h);assert.equal(await repo.history({...s,channelId:'-100124'}),null);assert.equal(await repo.history({...s,channelId:'-100125'}),null);assert.equal(await repo.history({...s,actorId:'43'}),null);
  assert.equal(await snap({...s,channelId:'-100124'},1,'2026-12-28T12:00:00.000Z'),null);
  assert.equal(await snap({...s,channelId:'-100125'},1,'2026-12-28T12:00:00.000Z'),null);
  await db.exec("SELECT set_config('app.tenant_id','tenant-a',false)");
  assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM saas_channel_member_observations')).rows,[{n:2}]);
  await assert.rejects(db.query("INSERT INTO saas_channel_member_observations(tenant_id,channel_id,day,observed_at,member_count) VALUES('tenant-b','-100124','2026-12-29','2026-12-29T00:00:00Z',42)"));
  await db.exec("UPDATE saas_users SET disabled=true WHERE id='42'");assert.equal(await snap(s,1,'2026-12-29T12:00:00.000Z'),null);assert.equal(await repo.history(s),null);
 }finally{await db.close()}
});
