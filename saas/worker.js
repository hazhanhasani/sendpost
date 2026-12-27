import {createNotificationService,createNotificationRepository} from './notifications/service.js';
import {createWorkerHeartbeat} from './monitoring/index.js';
import {createSourceRefreshSubsystem} from './sources/refresh.js';
import {createCommercialDraftSubsystem} from './ai/draft-worker.js';
import {Pool} from 'pg';
import {createClient} from 'redis';
import {writeFile,rename} from 'node:fs/promises';
import {createQueueRepository} from './queue/postgres.js';
import {createQueueRunner} from './queue/runner.js';
import {createPublisher} from './core/publisher.js';
const env=process.env;
if(env.SAAS_PUBLISH_ENABLED==='true'||env.SAAS_AI_ENABLED==='true'||env.SAAS_SOURCE_REFRESH_ENABLED==='true'||env.SAAS_MEDIA_ENABLED==='true'||env.SAAS_MEDIA_UPLOAD_ENABLED==='true'||env.SAAS_MEDIA_DOWNLOAD_ENABLED==='true'||env.SAAS_BLUEPAL_ENABLED==='true')throw Error('live_processing_not_certified');
const pool=new Pool({connectionString:env.DATABASE_URL,max:2,connectionTimeoutMillis:4000});
const redis=createClient({url:env.REDIS_URL,socket:{connectTimeout:4000}});redis.on('error',()=>console.error('worker_redis_error'));pool.on('error',()=>console.error('worker_database_error'));
await redis.connect();
const queue=createQueueRepository(pool);
const publisher=createPublisher({enabled:false,repo:queue,telegram:null});
const runner=createQueueRunner({enabled:false,repo:queue,publisher,tenantPage:async(after,limit)=>(await pool.query("SELECT id FROM saas_tenants WHERE ($1::text IS NULL OR id>$1) ORDER BY id LIMIT $2",[after,limit])).rows.map(x=>x.id),onError:code=>console.error(code)});
const drafts=createCommercialDraftSubsystem(pool,{enabled:false,onError:code=>console.error(code)});
const heartbeat=createWorkerHeartbeat(redis);
const sources=createSourceRefreshSubsystem(pool,{networkEnabled:false,onError:code=>console.error(code)});
const notifications=createNotificationService(createNotificationRepository(pool),{sweepEnabled:true});
let done=false,draftTick=null,sourceTick=null,noticeTick=null;const draftTimer=setInterval(()=>{if(!done&&!draftTick)draftTick=drafts.worker.tick().catch(()=>console.error('draft_reconcile_failed')).finally(()=>{draftTick=null})},15000).unref();
const sourceTimer=setInterval(()=>{if(!done&&!sourceTick)sourceTick=sources.worker.tick().catch(()=>console.error('source_reconcile_failed')).finally(()=>{sourceTick=null})},30000).unref();
const noticeTimer=setInterval(()=>{if(!done&&!noticeTick)noticeTick=notifications.tick().then(r=>{if(r.failed)console.error('notification_sweep_partial_failure')}).catch(()=>console.error('notification_sweep_failed')).finally(()=>{noticeTick=null})},60000).unref();
const hb=env.SAAS_WORKER_HEARTBEAT||'/tmp/worker-heartbeat';
async function pulse(){await pool.query('SELECT 1 FROM saas_migrations LIMIT 1');await redis.ping();await runner.tick();await writeFile(hb+'.tmp',String(Date.now()),{mode:0o600});await rename(hb+'.tmp',hb);await heartbeat.beat()}
async function stop(){if(done)return;done=true;clearInterval(draftTimer);clearInterval(sourceTimer);clearInterval(noticeTimer);await Promise.allSettled([draftTick,sourceTick,noticeTick].filter(Boolean));await Promise.allSettled([pool.end(),redis.quit()])}
process.once('SIGTERM',stop);process.once('SIGINT',stop);
while(!done){try{await pulse()}catch{console.error('worker_readiness_failed')}await new Promise(r=>setTimeout(r,10000))}
