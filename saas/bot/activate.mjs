// Run only after CI and the upgraded API's ingress checks, inside the API container.
import {readFileSync} from 'node:fs';
import {Pool} from 'pg';
import {runtimeEnv} from '../deploy/start.mjs';
import {createBotConfiguration,createBotConfigurationRepository} from './configuration.js';
import {createConnection} from './connection.js';
const env=runtimeEnv('api',name=>readFileSync('/run/secrets/'+name,'utf8'),process.env);
const pool=new Pool({connectionString:env.DATABASE_URL});
try{
 const [action,revision,life]=process.argv.slice(2);
 if(action!=='--enable-post-airbot'||env.SAAS_PUBLIC_ORIGIN!=='https://obs.bluepanel.sbs')throw Error();
 const options={legacyBotId:env.SAAS_LEGACY_BOT_ID,masterKey:Buffer.from(env.SAAS_MASTER_KEY,'hex')};
 const configuration=createBotConfiguration(createBotConfigurationRepository(pool),options);
 const conn=createConnection({pool,configuration,...options,origin:env.SAAS_PUBLIC_ORIGIN,webhookSecret:env.CUSTOMER_WEBHOOK_SECRET});
 await conn.sync({activate:true,expectedRevision:Number(revision),expectedLifecycle:Number(life)});
 if(!await conn.active())throw Error();
 console.log('Verified public webhook for @post_airbot. Pending updates retained.');
}catch{console.error('Activation not confirmed. Inspect bot health and revisions.');process.exitCode=1}
finally{await pool.end()}
