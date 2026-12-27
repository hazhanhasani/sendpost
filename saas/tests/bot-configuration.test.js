import test from 'node:test';
import assert from 'node:assert/strict';
import {createBotConfiguration,createBotConfigurationRepository} from '../bot/configuration.js';

const owner='caab0409-c138-4e27-ac95-66a3b91fb829',other='7d467f72-cafc-4612-830a-f67f952d99d8';
const legacy='9088653821',botId='1234567890',token=botId+':'+ 'A'.repeat(35),token2=botId+':'+ 'B'.repeat(35),alt='1234567891:'+ 'C'.repeat(35);
const masterKey=Buffer.alloc(32,7),time=new Date('2026-12-27T09:00:00Z');
const fakeResult=(id=botId,username='IndependentCustomerBot',is_bot=true)=>Response.json({ok:true,result:{is_bot,id:Number(id),username,first_name:'Customer'}});
function fixture(opts={}){
 const state={owner:true,record:null,audit:[],calls:[],metadataReads:0,secretReads:0,lockCalls:0,failAudit:false,fetches:[]};
 const repo={async transaction(fn){
  const before=state.record&&structuredClone(state.record),audits=structuredClone(state.audit);
  const tx={
   async isOwner(principalId){return principalId===owner&&state.owner},
   async lockConfiguration(){state.lockCalls++},
   async getMetadata(){state.metadataReads++;if(!state.record)return null;const {token_ciphertext,...m}=state.record;return structuredClone(m)},
   async getSecret(){state.secretReads++;return state.record&&structuredClone(state.record)},
   async saveConfiguration(row){state.record=structuredClone(row);return true},
   async audit(row){if(state.failAudit)throw new Error('test DB failure '+token);state.audit.push(structuredClone(row))}
  };
  try{return await fn(tx)}catch(e){state.record=before;state.audit=audits;throw e}
 }};
 const fetcher=async(url,init)=>{state.fetches.push({url,init});if(opts.onFetch)return opts.onFetch(state,url,init);return fakeResult()};
 const service=createBotConfiguration(repo,{masterKey,legacyBotId:legacy,fetcher,clock:()=>new Date(time),...opts.config});
 return {state,repo,service};
}

test('owner configures independent bot by fixed getMe only; ciphertext is private and metadata/resolve are separated',async()=>{
 const {service,state}=fixture();
 assert.deepEqual(await service.status({principalId:owner}),{configured:false});
 const config=await service.configure({principalId:owner,token});
 assert.equal(config.configured,true);assert.equal(config.botId,botId);assert.equal(config.username,'IndependentCustomerBot');assert.equal(config.revision,1);
 assert.equal(state.fetches.length,1);assert.equal(state.fetches[0].url,'https://api.telegram.org/bot'+token+'/getMe');
 assert.equal(state.fetches[0].init.redirect,'error');assert.equal(state.fetches[0].init.method,'POST');
 assert.notEqual(state.record.token_ciphertext,token);assert.ok(!JSON.stringify(state.record).includes(token));
 assert.equal(state.audit.length,1);assert.equal(state.audit[0].action,'configured');
 const meta=await service.status({principalId:owner});
 assert.deepEqual(meta,config);assert.equal(state.secretReads,0);assert.ok(!JSON.stringify(meta).includes('ciphertext'));assert.ok(!JSON.stringify(meta).includes(token));
 const resolved=await service.resolve();assert.equal(resolved.token,token);assert.equal(resolved.botId,botId);assert.equal(state.secretReads,1);
});

test('authorization before provider verification and again before commit; unauthorized caller cannot read metadata',async()=>{
 const f=fixture();
 await assert.rejects(f.service.configure({principalId:other,token}),{message:'permission_denied'});
 await assert.rejects(f.service.status({principalId:other}),{message:'permission_denied'});
 assert.equal(f.state.fetches.length,0);assert.equal(f.state.metadataReads,0);assert.equal(f.state.record,null);
 const g=fixture({onFetch(state){state.owner=false;return fakeResult()}});
 await assert.rejects(g.service.configure({principalId:owner,token}),{message:'permission_denied'});
 assert.equal(g.state.record,null);assert.equal(g.state.audit.length,0);
});

test('strict token syntax rejects unsafe input before network and configured legacy ID cannot be submitted',async()=>{
 const f=fixture();
 for(const t of ['not-token',token+'\n',' '+token,token+'/getUpdates',token+'?a=b','0:'+ 'A'.repeat(35),'999999999999999999:'+ 'A'.repeat(35),legacy+':'+ 'A'.repeat(35)]){
  await assert.rejects(f.service.configure({principalId:owner,token:t}),{message:t.startsWith(legacy+':')?'legacy_bot_forbidden':'invalid_bot_token'});
 }
 assert.equal(f.state.fetches.length,0);assert.equal(f.state.record,null);
 const g=fixture({onFetch:()=>fakeResult(botId,'aWenEyJiYanBoT')});
 await assert.rejects(g.service.configure({principalId:owner,token}),{message:'legacy_bot_forbidden'});
 assert.equal(g.state.record,null);
 assert.throws(()=>createBotConfiguration(f.repo,{masterKey}),{message:'invalid_bot_configuration'});
});

test('malformed provider response and thrown errors never reveal token or authorize a bot',async()=>{
 const cases=[
  ()=>fakeResult('1234567891'),()=>fakeResult(botId,'IndependentCustomerBot',false),()=>fakeResult(botId,'invalid name'),
  ()=>Response.json({ok:false,description:token},{status:401}),()=>new Response('x'.repeat(20000),{status:200}),
  ()=>{throw Error('fetch failed at https://api.telegram.org/bot'+token)}
 ];
 for(const mock of cases){
  const f=fixture({onFetch:mock});
  await assert.rejects(f.service.configure({principalId:owner,token}),e=>e.message==='bot_verification_failed'&&!String(e.stack).includes(token));
  assert.equal(f.state.record,null);assert.equal(f.state.audit.length,0);
 }
});

test('same bot token rotation uses new authenticated ciphertext and audit; switching bot identity requires separate cutover',async()=>{
 const f=fixture({onFetch:(_state,url)=>fakeResult(url.includes(alt)?'1234567891':botId)});
 const first=await f.service.configure({principalId:owner,token});const cipher=f.state.record.token_ciphertext;
 const second=await f.service.configure({principalId:owner,token:token2});
 assert.equal(second.revision,2);assert.notEqual(f.state.record.token_ciphertext,cipher);assert.equal((await f.service.resolve()).token,token2);
 assert.deepEqual(f.state.audit.map(a=>a.action),['configured','rotated']);
 await assert.rejects(f.service.configure({principalId:owner,token:alt}),{message:'bot_identity_change_requires_migration'});
 assert.equal((await f.service.status({principalId:owner})).revision,2);assert.equal((await f.service.resolve()).token,token2);
});

test('audit failure rolls back configuration and ciphertext tampering or wrong key fails closed',async()=>{
 const f=fixture();await f.service.configure({principalId:owner,token});const prior=f.state.record.token_ciphertext;
 f.state.failAudit=true;
 await assert.rejects(f.service.configure({principalId:owner,token:token2}),{message:'bot_configuration_unavailable'});
 assert.equal(f.state.record.token_ciphertext,prior);assert.equal(f.state.audit.length,1);
 const wrong=createBotConfiguration(f.repo,{masterKey:Buffer.alloc(32,8),legacyBotId:legacy,fetcher:()=>{throw Error('not called')}});
 await assert.rejects(wrong.resolve(),{message:'bot_configuration_unavailable'});
 const bad=prior.split('.');bad[3]=(bad[3][0]==='A'?'B':'A')+bad[3].slice(1);f.state.record.token_ciphertext=bad.join('.');
 await assert.rejects(f.service.resolve(),{message:'bot_configuration_unavailable'});
 f.state.record.token_ciphertext=prior;f.state.record.bot_id='1234567892';
 await assert.rejects(f.service.resolve(),{message:'bot_configuration_unavailable'});
});

test('Postgres adapter authorizes active owner, metadata query omits ciphertext and write/audit share one transaction',async()=>{
 const queries=[];let released=0;
 const client={async query(sql,params=[]){queries.push({sql,params});if(sql.includes('FROM saas_admins'))return {rows:[{id:owner}]};if(sql.includes('INSERT INTO saas_customer_bot_config'))return {rows:[{singleton:1}],rowCount:1};return {rows:[],rowCount:0}},release(){released++}};
 const repo=createBotConfigurationRepository({connect:async()=>client});
 const service=createBotConfiguration(repo,{masterKey,legacyBotId:legacy,fetcher:async()=>fakeResult(),clock:()=>new Date(time)});
 await service.configure({principalId:owner,token});
 assert.ok(queries.some(x=>x.sql.includes('saas_admins')&&x.sql.includes("role='super_admin'")&&x.sql.includes('active')&&x.params[0]===owner));
 const config=queries.find(x=>x.sql.includes('INSERT INTO saas_customer_bot_config')),audit=queries.find(x=>x.sql.includes('INSERT INTO saas_customer_bot_config_audit'));
 assert.ok(config);assert.ok(audit);assert.ok(!JSON.stringify(queries).includes(token));
 assert.ok(queries.indexOf(config)<queries.indexOf(audit));assert.equal(queries.at(-1).sql,'COMMIT');assert.equal(released,2);
 queries.length=0;await service.status({principalId:owner});
 assert.ok(!queries.some(x=>x.sql.includes('token_ciphertext')));assert.equal(queries.at(-1).sql,'COMMIT');
});
test('encrypting the same token again uses a fresh nonce and keeps the secret out of audit',async()=>{
 const f=fixture();await f.service.configure({principalId:owner,token});const before=f.state.record.token_ciphertext;
 await f.service.configure({principalId:owner,token});assert.notEqual(before.split('.')[1],f.state.record.token_ciphertext.split('.')[1]);
 assert.equal((await f.service.resolve()).token,token);
 assert.ok(!JSON.stringify(f.state.audit).includes(token));assert.ok(!JSON.stringify(f.state.audit).includes(f.state.record.token_ciphertext));
});
