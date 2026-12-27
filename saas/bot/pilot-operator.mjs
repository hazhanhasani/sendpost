// Run only inside the reviewed staging API container, from the authorized host operator.
// The identify output is piped directly to a private, root-only provisioning process.
// Never log provider body, token, raw URLs, tester ID or secret to the user/console.
import {readFileSync} from 'node:fs';
import {Pool} from 'pg';
import {runtimeEnv} from '../deploy/start.mjs';
import {createBotConfiguration,createBotConfigurationRepository} from './configuration.js';
import {lookupPilot,pilotDigest,selectPilotTester,registerPilotWebhook} from './pilot.js';
const env=runtimeEnv('api',n=>readFileSync('/run/secrets/'+n,'utf8'),process.env),pool=new Pool({connectionString:env.DATABASE_URL});
try{
 const [mode,expectedUsername,...minutes]=process.argv.slice(2);
 if(!['identify','register'].includes(mode)||!/^[a-zA-Z0-9_]{5,32}$/.test(expectedUsername)||env.SAAS_PUBLIC_ORIGIN!=='https://obs.bluepanel.sbs'||!env.CUSTOMER_WEBHOOK_SECRET||env.SAAS_PUBLISH_ENABLED!=='false'||env.SAAS_BILLING_ENABLED!=='false')throw Error('refused');
 const master=Buffer.from(env.SAAS_MASTER_KEY,'hex'),secret=env.CUSTOMER_WEBHOOK_SECRET,configuration=createBotConfiguration(createBotConfigurationRepository(pool),{masterKey:master,legacyBotId:env.SAAS_LEGACY_BOT_ID});
 const c=await configuration.resolve();
 if(!c||c.username!==expectedUsername||c.botId===env.SAAS_LEGACY_BOT_ID||c.username.toLowerCase()==='aweneyjiyanbot')throw Error('refused');
 const call=async(method,body)=>{
  if(!['getMe','getWebhookInfo','getUpdates','setWebhook'].includes(method))throw Error('refused');
  const res=await fetch('https://api.telegram.org/bot'+c.token+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!res.ok||Number(res.headers.get('content-length'))>262144)throw Error('provider');
  const r=await res.json();if(r?.ok!==true)throw Error('provider');return r.result;
 };
 const me=await call('getMe',{});if(me?.is_bot!==true||String(me.id)!==c.botId||me.username!==c.username)throw Error('refused');
 const digest=pilotDigest(master,secret);
 if(mode==='identify'){
  const info=await call('getWebhookInfo',{});if(info?.url!==''||info.has_custom_certificate!==false||info.pending_update_count<3||info.pending_update_count>100)throw Error('refused');
  const tester=selectPilotTester(await call('getUpdates',{limit:100,timeout:0}),minutes);
  if(!tester)throw Error('refused');
  // Caller must capture this output without printing it.
  process.stdout.write(JSON.stringify({tester,bot:c.botId,username:c.username,revision:c.revision,digest}));
 }else{
  if(minutes.length)throw Error('refused');
  const pilot=await lookupPilot(pool,digest)();if(!pilot||pilot.botId!==c.botId||pilot.configRevision!==c.revision||pilot.username!==c.username)throw Error('refused');
  if(!await registerPilotWebhook({call,expected:env.SAAS_PUBLIC_ORIGIN+'/subscription/telegram',secret}))throw Error('refused');
  console.log('pilot_webhook_registered');
 }
}catch{console.error('Pilot operation refused');process.exitCode=1}finally{await pool.end()}
