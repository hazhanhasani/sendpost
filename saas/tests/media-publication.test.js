import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const bot='123456',legacy='654321',channel='-1001',actor='1',aid='00000000-0000-4000-8000-000000000001',bid='00000000-0000-4000-8000-000000000002';
const asset=(id,kind='image',mime='image/jpeg')=>({id,kind,mime,size:5,digest:'a'.repeat(64),filename:'test.jpg'});
test('fixed simulation transport methods, strict membership and exact album receipts',async()=>{
 const {mediaMethod,buildMediaFixtureRequest,classifyMediaReceipt,createMediaTelegramSimulation}=await import('../queue/media-telegram.js');
 const media=[asset(aid),asset(bid)],intent={channelId:channel,actorId:actor,kind:'album',body:'Caption',assets:media};
 assert.equal(mediaMethod('audio'),'sendAudio');assert.equal(mediaMethod('animation'),null);
 for(const [kind,mime,method,field] of [['image','image/png','sendPhoto','photo'],['video','video/mp4','sendVideo','video'],['document','application/pdf','sendDocument','document'],['audio','audio/mpeg','sendAudio','audio']]){
   const single=buildMediaFixtureRequest({...intent,kind,assets:[asset(aid,kind,mime)]});assert.equal(single.method,method);assert.equal(single.payload[field],'attach://asset0');
   assert.equal(buildMediaFixtureRequest({...intent,kind,body:'x'.repeat(1025),assets:[asset(aid,kind,mime)]}),null);
 }
 assert.equal(buildMediaFixtureRequest({...intent,kind:'audio',assets:[asset(aid,'audio','audio/wav')]}),null);
 assert.equal(buildMediaFixtureRequest({...intent,kind:'text',assets:[]}).method,'sendMessage');
 const req=buildMediaFixtureRequest(intent);assert.equal(req.method,'sendMediaGroup');assert.equal(req.payload.media.length,2);assert.equal(req.payload.media[0].caption,'Caption');assert.ok(!req.payload.media[1].caption);
 assert.deepEqual(req.files.map(f=>f.assetId),[aid,bid]);
 assert.equal(buildMediaFixtureRequest({...intent,assets:[media[0],media[0]]}),null);
 const message=(id,ch=channel)=>({message_id:id,chat:{id:Number(ch),type:'channel'},media_group_id:'group'});
 const response=result=>({status:200,data:{ok:true,result}});
 assert.deepEqual(classifyMediaReceipt('album',channel,2,response([message(10),message(11)])),{state:'sent',messageIds:['10','11']});
 for(const rows of [[message(10)],[message(10),message(10)],[message(10),message(11,'-1003')],[message(10),{...message(11),media_group_id:'other'}]])assert.equal(classifyMediaReceipt('album',channel,2,response(rows)).state,'uncertain');
 assert.equal(classifyMediaReceipt('album',channel,2,{status:429,data:{ok:false,error_code:429,parameters:{retry_after:1}}}).state,'rate_limit');
 const calls=[];let denied=false;
 const mock=async(method,payload)=>{calls.push(method);
  if(method==='getMe')return response({id:Number(bot),is_bot:true,username:'DedicatedBot'});
  if(method==='getChat')return response({id:Number(channel),type:'channel'});
  if(method==='getChatMember')return response({status:'administrator',can_post_messages:!denied,user:{id:payload.user_id,is_bot:payload.user_id===Number(bot)}});
  return response([message(10),message(11)]);
 };
 const transport=createMediaTelegramSimulation({botId:bot,legacyBotId:legacy,fixtureCall:mock});
 assert.equal(await transport.verify(channel,actor),true);
 assert.equal((await transport.send(intent,{authorize:async()=>false})).state,'failed');assert.ok(!calls.includes('sendMediaGroup'));
 assert.equal((await transport.send(intent,{authorize:async()=>true})).state,'sent');
 denied=true;assert.equal(await transport.verify(channel,actor),false);
 assert.throws(()=>createMediaTelegramSimulation({botId:legacy,legacyBotId:legacy,fixtureCall:mock}));
});
const engine=process.env.MEDIA_PUBLICATION_TEST_PGLITE_MODULE;
test('real PostgreSQL staged binding: asset rights, tenant isolation, quota, cancellation, revocation, one-shot simulation', {skip:!engine},async()=>{
 const {PGlite}=await import(engine),db=new PGlite(),{createMediaPublicationSubsystem}=await import('../queue/media-publication.js');
 const query=async(sql,params=[])=>{const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows??r.rows.length}};
 const pool={connect:async()=>({query,release(){}})};
 const scope=async(t,fn)=>{await db.exec('BEGIN');try{await db.query("SELECT set_config('app.tenant_id',$1,true)",[t]);const v=await fn();await db.exec('COMMIT');return v}catch(e){await db.exec('ROLLBACK');throw e}};
 let now=Date.parse('2026-12-27T09:00:00Z'),calls=[],change=false;
 const credits=[{assetId:aid,credit:'Author A'},{assetId:bid,credit:'Author B'}],body='Caption\nAuthor A\nAuthor B';
 try{
 for(const p of ['../migrations/0001-core.sql','../billing/001_billing.sql','../queue/migrations/0001-queue.sql','../admin/migrations/0001-admin.sql','../bot/migrations/0001-bot-config.sql','../media/migrations/0001-media.sql','../media/migrations/0002-media-validation.sql','../queue/media-migrations/0001-media-publication.sql'])await db.exec(await readFile(new URL(p,import.meta.url),'utf8'));
 const limits=JSON.stringify({channels:2,posts:2,postTypes:['text','album','image','audio'],media:{maxFileBytes:100,maxTenantAssets:10,maxTenantBytes:1000}});
 await db.exec("INSERT INTO saas_tenants(id,name) VALUES ('a','A'),('b','B'); INSERT INTO saas_users(id,display_name) VALUES ('1','A'),('2','B'); INSERT INTO saas_members(tenant_id,user_id,role) VALUES ('a','1','customer'),('b','2','customer'); INSERT INTO billing_plans(id,name,active) VALUES ('p','Test',true)");
 await db.query("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES('v','p','Test',1,'XTR',30,$1)",[limits]);
 for(const [t,i,ch] of [['a','1',channel],['b','2','-1002']]){
  const o='00000000-0000-4000-8000-00000000000'+i,sub='00000000-0000-4000-9000-00000000000'+i;
  await db.query("INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,'p','v','Test',$4,1,'XTR',30,'paid','2026-12-01','2027-01-01')",[o,t,i,limits]);
  await db.query("INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,1,'XTR','2026-12-01')",['charge-'+i,o,t,i]);
  await db.query("INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,'p','v',$4,'2026-12-01','2027-01-01')",[sub,o,t,limits]);
  await db.query("INSERT INTO saas_channels(tenant_id,id,title,verified,paused,time_zone,quiet_start,quiet_end,publication_mode) VALUES($1,$2,'test',true,false,'UTC','00:00','08:00','approval')",[t,ch]);
  await db.query("INSERT INTO saas_queue_tenants(tenant_id,quota_timezone,created_at) VALUES($1,'UTC','2026-12-26')",[t]);
 }
 const proof={scanner:'fixture',scannerVersion:'1',decoder:'fixture',decoderVersion:'1',definitionsUpdatedAt:'2026-12-27T08:00:00.000Z',validatedAt:'2026-12-27T08:30:00.000Z'};
 for(const id of [aid,bid])await db.query("INSERT INTO saas_media_assets(tenant_id,channel_id,id,filename,mime,kind,size_bytes,digest,rights,consent_evidence,uploaded_by,created_at,validation) VALUES('a',$1,$2,'test.jpg','image/jpeg','image',5,$3,'owner_provided','fixture ownership','1','2026-12-27T08:30:00Z',$4)",[channel,id,(id===aid?'a':'b').repeat(64),JSON.stringify(proof)]);
 for(const id of ['p1','p2','p3','p4'])await db.query("INSERT INTO saas_posts(tenant_id,channel_id,id,body,kind,state,fingerprint) VALUES('a',$1,$2,$3,'album','approved',$4)",[channel,id,body,id]);
 await db.query("INSERT INTO saas_customer_bot_config(singleton,bot_id,username,revision,verified_at,updated_at,token_ciphertext) VALUES(1,$1,'DedicatedBot',1,'2026-12-26','2026-12-26',$2)",[bot,'v1.'+'A'.repeat(16)+'.'+'A'.repeat(48)+'.'+'A'.repeat(22)]);
 await db.exec("CREATE ROLE media_pub_runtime NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO media_pub_runtime; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO media_pub_runtime; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO media_pub_runtime; SET ROLE media_pub_runtime");
 const response=result=>({status:200,data:{ok:true,result}});
 const fixtureCall=async(method,payload)=>{calls.push(method);
  if(method==='getMe')return response({id:Number(bot),is_bot:true,username:'DedicatedBot'});
  if(method==='getChat')return response({id:Number(channel),type:'channel'});
  if(method==='getChatMember'){if(change&&payload.user_id===Number(actor))await scope('a',()=>db.query("DELETE FROM saas_media_assets WHERE id=$1",[bid]));return response({status:'administrator',can_post_messages:true,user:{id:payload.user_id,is_bot:payload.user_id===Number(bot)}})}
  return response([11,12].map(message_id=>({message_id,chat:{id:Number(channel),type:'channel'},media_group_id:'fixture'})));
 };
 const user={tenantId:'a',id:'1',role:'customer'},other={tenantId:'b',id:'2',role:'customer'};
 const dis=createMediaPublicationSubsystem(pool,{now:()=>now,legacyBotId:legacy}),ena=createMediaPublicationSubsystem(pool,{now:()=>now,legacyBotId:legacy,simulationEnabled:true,fixtureCall});
 const req={channelId:channel,postId:'p1',assetIds:[aid,bid],credits,scheduledAt:new Date(now).toISOString(),expiresAt:new Date(now+3600000).toISOString()};
 assert.equal((await dis.customer.prepare(other,req)).ok,false);
 assert.equal((await dis.customer.prepare(user,{...req,credits:[]})).ok,false);
 assert.equal((await dis.customer.prepare(user,{...req,assetIds:[aid,aid]})).ok,false);
 const prepared=await dis.customer.prepare(user,req);assert.ok(prepared.ok);
 assert.equal((await dis.customer.prepare(user,req)).duplicate,true);
 assert.equal((await ena.simulator.run('a',prepared.intentId)).ok,false);assert.equal(calls.length,0);
 const another=await dis.customer.prepare(user,{...req,postId:'p2'});assert.ok(another.ok);
 assert.equal((await dis.customer.prepare(user,{...req,postId:'p3'})).ok,false);
 assert.equal((await dis.customer.cancel(other,{intentId:another.intentId})).ok,false);
 assert.equal((await dis.customer.cancel(user,{intentId:another.intentId})).ok,true);
 await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='media_publication_simulation'");
 await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name='media_publish'");assert.equal((await ena.simulator.run('a',prepared.intentId)).ok,false);assert.equal(calls.length,0);await db.query("UPDATE saas_feature_flags SET enabled=false WHERE name='media_publish'");
 const simulated=await ena.simulator.run('a',prepared.intentId);assert.equal(simulated.state,'simulated');assert.deepEqual(simulated.simulatedMessageIds,['11','12']);
 assert.equal((await ena.simulator.run('a',prepared.intentId)).ok,false);assert.equal(calls.filter(x=>x==='sendMediaGroup').length,1);
 const pending=await dis.customer.prepare(user,{...req,postId:'p3'});assert.ok(pending.ok);
 change=true;
 assert.equal((await ena.simulator.run('a',pending.intentId)).state,'failed');assert.equal(calls.filter(x=>x==='sendMediaGroup').length,1);
 assert.equal((await scope('a',()=>db.query('SELECT count(*)::int AS n FROM saas_jobs'))).rows[0].n,0);
 assert.equal((await scope('a',()=>db.query('SELECT count(*)::int AS n FROM saas_usage'))).rows[0].n,0);
 assert.equal((await scope('a',()=>db.query("SELECT state FROM saas_posts WHERE id='p1'"))).rows[0].state,'approved');
 assert.equal((await db.query('SELECT * FROM saas_media_publication_intents')).rows.length,0);
 }finally{await db.close()}
});
