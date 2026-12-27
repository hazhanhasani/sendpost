import test from 'node:test';
import assert from 'node:assert/strict';
import { runtimeEnv } from './start.mjs';

const hex = 'a'.repeat(64);
const example = {
  db_app_password:hex,
  db_migrator_password:'b'.repeat(64),
  redis_password:'c'.repeat(64),
  session_secret:'d'.repeat(64),
  customer_bot_token:'',
  customer_webhook_secret:'',
  saas_master_key:''
};
const read = (name) => {
  assert.ok(name in example, 'unexpected secret read');
  return example[name];
};
test('runtime uses non-owner app role with disabled feature defaults', () => {
  const env = runtimeEnv('api',read,{DATABASE_URL:'dangerous',CUSTOMER_BOT_TOKEN:'ambient'});
  assert.equal(env.DATABASE_URL,`postgresql://sendpost_app:${hex}@postgres:5432/sendpost`);
  assert.equal(env.REDIS_URL,`redis://:${example.redis_password}@redis:6379/0`);
  assert.equal(env.SESSION_SECRET,example.session_secret);
  assert.equal(env.CUSTOMER_BOT_TOKEN,undefined);
  assert.equal(env.SAAS_PUBLISH_ENABLED,'false');
  assert.equal(env.SAAS_BILLING_ENABLED,'false');
});
test('migration only uses migration password and disables all live features', () => {
  const env = runtimeEnv('migrate',name => {
    assert.equal(name,'db_migrator_password');
    return example[name];
  },{SAAS_PUBLISH_ENABLED:'true',SAAS_BILLING_ENABLED:'true',SESSION_SECRET:'ambient'});
  assert.match(env.DATABASE_URL,/^postgresql:\/\/sendpost_migrator:/);
  assert.equal(env.SAAS_PUBLISH_ENABLED,'false');
  assert.equal(env.SAAS_BILLING_ENABLED,'false');
  assert.equal(env.SESSION_SECRET,undefined);
  assert.equal(env.REDIS_URL,undefined);
});
test('invalid mode, malformed secrets and feature flags fail closed', () => {
  assert.throws(()=>runtimeEnv('shell',read),/Unsupported/);
  assert.throws(()=>runtimeEnv('api',name=>name==='session_secret'?'small':read(name)),/Invalid/);
  assert.throws(()=>runtimeEnv('worker',read,{SAAS_PUBLISH_ENABLED:'TRUE'}),/flag/);
});
test('publishing fails closed without credentials and HTTPS origin', () => {
  assert.throws(()=>runtimeEnv('worker',read,{SAAS_PUBLISH_ENABLED:'true'}),/Incomplete/);
  assert.throws(()=>runtimeEnv('worker',read,{SAAS_BILLING_ENABLED:'true'}),/Incomplete/);
});
test('explicit live credentials and origin are accepted as configuration, not verified permissions', () => {
  const secrets={...example,customer_bot_token:'123456789:ExampleTokenForTestOnly',customer_webhook_secret:'w'.repeat(32),saas_master_key:hex};
  const env=runtimeEnv('worker',name=>secrets[name],{SAAS_PUBLISH_ENABLED:'true',SAAS_PUBLIC_ORIGIN:'https://stage.example.test'});
  assert.equal(env.SAAS_PUBLISH_ENABLED,'true');
  assert.equal(env.SAAS_MASTER_KEY,hex);
  assert.equal(env.CUSTOMER_BOT_TOKEN,secrets.customer_bot_token);
});

test('live origin must be a complete HTTPS origin without path or user info', () => {
  const secrets={...example,customer_bot_token:'123456789:ExampleTokenForTestOnly',customer_webhook_secret:'w'.repeat(32)};
  for(const origin of ['https://','https://foo:bar@stage.example.test','https://stage.example.test/private','https://stage.example.test/?a=b']){
    assert.throws(()=>runtimeEnv('worker',name=>secrets[name],{SAAS_PUBLISH_ENABLED:'true',SAAS_PUBLIC_ORIGIN:origin}),/Incomplete/);
  }
});
