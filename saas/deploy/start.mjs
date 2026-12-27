import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

export function runtimeEnv(mode, read, inherited = {}) {
  const validMode = ['api','worker','migrate'];
  if (!validMode.includes(mode)) throw new Error('Unsupported runtime mode');
  const required = (name, pattern) => {
    const value = read(name).trim();
    if (!pattern.test(value)) throw new Error('Invalid runtime secret');
    return value;
  };
  const secretPattern = /^[a-f0-9]{64}$/;
  const isMigration = mode === 'migrate';
  const env = { ...inherited };
  // Never trust a caller-provided driver URL or ambient customer credentials.
  for (const key of ['DATABASE_URL','REDIS_URL','SESSION_SECRET','CUSTOMER_BOT_TOKEN','CUSTOMER_WEBHOOK_SECRET','SAAS_MASTER_KEY']) delete env[key];
  const password = required(isMigration?'db_migrator_password':'db_app_password',secretPattern);
  env.DATABASE_URL = `postgresql://sendpost_${isMigration?'migrator':'app'}:${password}@postgres:5432/sendpost`;
  if (isMigration) {
    env.SAAS_PUBLISH_ENABLED = 'false';
    env.SAAS_BILLING_ENABLED = 'false';
    return env;
  }
  env.REDIS_URL = `redis://:${required('redis_password',secretPattern)}@redis:6379/0`;
  env.SESSION_SECRET = required('session_secret',secretPattern);
  const optional = (file,key,pattern) => {
    const value = read(file).trim();
    if (value && !pattern.test(value)) throw new Error('Invalid runtime secret');
    if (value) env[key] = value;
  };
  optional('customer_bot_token','CUSTOMER_BOT_TOKEN',/^\d{5,15}:[A-Za-z0-9_-]{16,100}$/);
  optional('customer_webhook_secret','CUSTOMER_WEBHOOK_SECRET',/^[A-Za-z0-9_-]{32,256}$/);
  optional('saas_master_key','SAAS_MASTER_KEY',secretPattern);
  let liveOrigin = false;
  try {
    const origin = new URL(env.SAAS_PUBLIC_ORIGIN);
    liveOrigin = origin.protocol === 'https:' && origin.origin === env.SAAS_PUBLIC_ORIGIN;
  } catch { /* Missing or malformed origin is not eligible for live modes. */ }
  for (const flag of ['SAAS_PUBLISH_ENABLED','SAAS_BILLING_ENABLED']) {
    env[flag] ??= 'false';
    if (!['true','false'].includes(env[flag])) throw new Error('Invalid runtime feature flag');
    if (env[flag] === 'true' && (!env.CUSTOMER_BOT_TOKEN || !env.CUSTOMER_WEBHOOK_SECRET || !liveOrigin)) throw new Error('Incomplete live configuration');
  }
  return env;
}

export function start(mode) {
  const env = runtimeEnv(mode, name => readFileSync('/run/secrets/'+name, 'utf8'), process.env);
  process.umask(0o077);
  const child = spawn(process.execPath,[resolve(mode==='api'?'server.js':mode+'.js')],{env,stdio:'inherit'});
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>child.kill(signal));
  child.once('error',()=>{process.exitCode=1; console.error('SaaS process could not start');});
  child.once('exit',(code,signal)=>{process.exitCode=code??(signal?1:0);});
}
if(process.argv[1] && resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname)) {
  try { start(process.argv[2]??'api'); }
  catch {console.error('SaaS startup refused: check role and private file configuration'); process.exitCode=1;}
}
