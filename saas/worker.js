import {Pool} from 'pg';
import {createClient} from 'redis';
import {writeFile,rename} from 'node:fs/promises';
const env=process.env;
if(env.SAAS_PUBLISH_ENABLED==='true')throw Error('live_processing_not_certified');
const pool=new Pool({connectionString:env.DATABASE_URL,max:2,connectionTimeoutMillis:4000});
const redis=createClient({url:env.REDIS_URL,socket:{connectTimeout:4000}});redis.on('error',()=>console.error('worker_redis_error'));pool.on('error',()=>console.error('worker_database_error'));
await redis.connect();
let done=false;const hb=env.SAAS_WORKER_HEARTBEAT||'/tmp/worker-heartbeat';
async function pulse(){await pool.query('SELECT 1 FROM saas_migrations LIMIT 1');await redis.ping();await writeFile(hb+'.tmp',String(Date.now()),{mode:0o600});await rename(hb+'.tmp',hb)}
async function stop(){done=true;await Promise.allSettled([pool.end(),redis.quit()])}
process.once('SIGTERM',stop);process.once('SIGINT',stop);
while(!done){try{await pulse()}catch{console.error('worker_readiness_failed')}await new Promise(r=>setTimeout(r,10000))}
