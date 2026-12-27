import test from 'node:test';
import assert from 'node:assert/strict';
import {createBotLifecycle} from '../bot/lifecycle.js';

const owner='caab0409-c138-4e27-ac95-66a3b91fb829',other='7d467f72-cafc-4612-830a-f67f952d99d8',principal={id:owner,role:'super_admin',mfa:true};
const legacy='9088653821',botId='1234567890',token=botId+':'+ 'A'.repeat(35),secret='Synthetic_private_webhook_A1b2C3d4E5f6G7h8',masterKey=Buffer.alloc(32,7);
const origin='https://obs.bluepanel.sbs',expected=origin+'/subscription/telegram',baseTime=Date.parse('2026-12-27T09:00:00Z');
const me=(id=botId,username='IndependentCustomerBot',is_bot=true)=>Response.json({ok:true,result:{is_bot,id:Number(id),username}});
const hook=(url='',overrides={})=>Response.json({ok:true,result:{url,has_custom_certificate:false,pending_update_count:0,...overrides}});
function fixture({fetcher,secretValue=secret,config,authorization,configured=true}={}){
 const state={owner:true,time:baseTime,config:configured?{botId,username:'IndependentCustomerBot',revision:1,token,...config}:null,row:null,audit:[],calls:[],resolveCount:0};
 const repo={async transaction(fn){
  const before=state.row&&structuredClone(state.row),aud=structuredClone(state.audit);
  const tx={async isOwner(id){return state.owner&&id===owner},async lock(){},async getConfiguration(){if(!state.config)return null;const {token,...meta}=state.config;return structuredClone(meta)},async getLifecycle(){return state.row&&structuredClone(state.row)},
   async saveLifecycle(row,revision){if((state.row?.revision??0)!==revision)return false;state.row=structuredClone(row);return true},
   async audit(row){state.audit.push(structuredClone(row))}
  };
  try{return await fn(tx)}catch(e){state.row=before;state.audit=aud;throw e}
 }};
 const configuration={async resolve(){state.resolveCount++;return state.config&&structuredClone(state.config)}};
 const f=async(url,init)=>{state.calls.push({url,init});return fetcher?fetcher(state,url,init):url.endsWith('/getMe')?me():hook()};
 const opts={masterKey,legacyBotId:legacy,publicOrigin:origin,webhookSecret:secretValue,fetcher:f,clock:()=>new Date(state.time),authorizeMfa:authorization??(p=>p?.mfa===true)};
 const service=createBotLifecycle(repo,{configuration,...opts});
 return {state,repo,configuration,service,opts};
}
test('owner MFA explicit preflight uses encrypted-config resolver and getMe/getWebhookInfo only; no admission or registration',async()=>{
 const f=fixture();
 assert.equal((await f.service.status({principal})).state,'configured_unverified');assert.equal(f.state.resolveCount,0);
 const result=await f.service.verify({principal,confirm:true});
 assert.equal(result.state,'webhook_unregistered');assert.equal(result.botId,botId);assert.equal(result.expectedWebhook,expected);assert.equal(result.pendingUpdates,0);
 assert.equal(result.admissionEnabled,false);assert.equal(result.webhookRegistrationEnabled,false);assert.equal(f.service.admissionAllowed(),false);assert.equal(f.service.authorizeIngress(secret),false);
 assert.deepEqual(f.state.calls.map(c=>c.url),['https://api.telegram.org/bot'+token+'/getMe','https://api.telegram.org/bot'+token+'/getWebhookInfo']);
 assert.ok(f.state.calls.every(c=>c.init.method==='POST'&&c.init.redirect==='error'&&c.init.cache==='no-store'));
 assert.equal(f.state.audit.length,2);assert.ok(!JSON.stringify(f.state.row).includes(token));assert.ok(!JSON.stringify(f.state.row).includes(secret));assert.ok(!JSON.stringify(result).includes('secret_digest'));assert.ok(!JSON.stringify(result).includes(token));
 assert.equal((await f.service.status({principal})).state,'webhook_unregistered');
});
test('MFA, explicit confirmation and active owner are necessary before token resolution or network',async()=>{
 const f=fixture();
 for(const p of [{id:owner,role:'super_admin',mfa:false},{id:other,role:'super_admin',mfa:true},{id:owner,role:'administrator',mfa:true}])await assert.rejects(f.service.verify({principal:p,confirm:true}),{message:'permission_denied'});
 await assert.rejects(f.service.verify({principal,confirm:false}),{message:'explicit_confirmation_required'});
 f.state.owner=false;await assert.rejects(f.service.verify({principal,confirm:true}),{message:'permission_denied'});
 assert.equal(f.state.resolveCount,0);assert.equal(f.state.calls.length,0);
 const strict=createBotLifecycle(f.repo,{configuration:f.configuration,...f.opts,authorizeMfa:undefined});
 await assert.rejects(strict.verify({principal:{id:owner,role:'super_admin',mfa:true},confirm:true}),{message:'permission_denied'});
});
test('only exact configured HTTPS same-origin path can become ready_for_certification, never admission',async()=>{
 const healthy=fixture({fetcher:(_s,url)=>url.endsWith('/getMe')?me():hook(expected)});
 const result=await healthy.service.verify({principal,confirm:true});assert.equal(result.state,'ready_for_certification');assert.equal(result.admissionEnabled,false);assert.equal(result.certified,false);
 for(const url of [origin+'/subscription/telegram/',origin+'/subscription/telegram?secret=hidden',origin+'/telegram',origin+'/subscription/%74elegram','https://obs.bluepanel.sbs.evil.example/subscription/telegram','http://obs.bluepanel.sbs/subscription/telegram','https://user:pass@obs.bluepanel.sbs/subscription/telegram',expected+'#x']){
  const f=fixture({fetcher:(_s,path)=>path.endsWith('/getMe')?me():hook(url)});
  const status=await f.service.verify({principal,confirm:true});assert.equal(status.state,'webhook_conflict');assert.equal(status.observedWebhook,'different');assert.ok(!JSON.stringify(status).includes('secret=hidden'));assert.equal(status.admissionEnabled,false);
 }
});
test('identity mismatch or legacy ID/name never makes webhook request; malformed transport errors sanitized',async()=>{
 for(const wrong of [()=>me('1234567891'),()=>me(botId,'DifferentBot'),()=>me(botId,'IndependentCustomerBot',false),()=>me(botId,'AweneyJiyanBot')]){
  const f=fixture({fetcher:()=>wrong()});const result=await f.service.verify({principal,confirm:true});assert.equal(result.state,'identity_mismatch');assert.equal(f.state.calls.length,1);assert.equal(result.admissionEnabled,false);
 }
 const old=fixture({config:{botId:legacy,username:'OldBot',token:legacy+':'+ 'A'.repeat(35)}});
 await assert.rejects(old.service.verify({principal,confirm:true}),{message:'legacy_bot_forbidden'});assert.equal(old.state.calls.length,0);
 const err=fixture({fetcher:()=>{throw Error('network error '+token+' '+secret)}});
 const status=await err.service.verify({principal,confirm:true});assert.equal(status.state,'provider_unavailable');assert.equal(err.state.calls.length,1);assert.ok(!JSON.stringify(status).includes(token));assert.ok(!JSON.stringify(err.state.audit).includes(secret));
});
test('backlog, custom certificate or recent error are not ready; raw provider URLs/errors not retained',async()=>{
 for(const [changes,state] of [[{pending_update_count:7},'webhook_backlog'],[{has_custom_certificate:true},'webhook_error'],[{last_error_date:Math.floor(baseTime/1000)-10,last_error_message:token+' '+secret},'webhook_error'],[{pending_update_count:-1},'provider_unavailable']]){
  const f=fixture({fetcher:(_s,url)=>url.endsWith('/getMe')?me():hook(expected,changes)});
  const r=await f.service.verify({principal,confirm:true});assert.equal(r.state,state);assert.ok(!JSON.stringify(r).includes(token));assert.ok(!JSON.stringify(f.state.row).includes(secret));assert.equal(r.admissionEnabled,false);
 }
});
test('credential rotation during provider check cannot publish stale readiness',async()=>{
 const f=fixture({fetcher:(state,url)=>{if(url.endsWith('/getMe')){state.config.revision++;return me()}return hook(expected)}});
 const r=await f.service.verify({principal,confirm:true});assert.equal(r.state,'verification_stale');assert.equal((await f.service.status({principal})).state,'configured_unverified');
});
test('concurrent preflight claim and explicit suspend prevent further verification and stale result',async()=>{
 let release,start;const ready=new Promise(r=>start=r);
 const f=fixture({fetcher:async(_s,url)=>{if(url.endsWith('/getMe')){start();await new Promise(r=>release=r);return me()}return hook(expected)}});
 const checking=f.service.verify({principal,confirm:true});await ready;
 await assert.rejects(f.service.verify({principal,confirm:true}),{message:'verification_in_progress'});
 const stop=await f.service.suspend({principal,confirm:true});assert.equal(stop.state,'suspended');
 release();const r=await checking;assert.equal(r.state,'verification_stale');assert.equal((await f.service.status({principal})).state,'suspended');
 await assert.rejects(f.service.verify({principal,confirm:true}),{message:'bot_lifecycle_suspended'});
 assert.equal(f.service.authorizeIngress(secret),false);
});
test('missing dedicated secret or configuration fail closed; health status expires and secret rotation invalidates readiness',async()=>{
 const empty=fixture({configured:false});assert.equal((await empty.service.status({principal})).state,'unconfigured');await assert.rejects(empty.service.verify({principal,confirm:true}),{message:'bot_not_configured'});assert.equal(empty.state.calls.length,0);
 const noSecret=fixture({secretValue:''});assert.equal((await noSecret.service.status({principal})).state,'secret_missing');await assert.rejects(noSecret.service.verify({principal,confirm:true}),{message:'dedicated_secret_required'});assert.equal(noSecret.state.resolveCount,0);
 const f=fixture({fetcher:(_s,url)=>url.endsWith('/getMe')?me():hook(expected)});await f.service.verify({principal,confirm:true});
 const changed=createBotLifecycle(f.repo,{configuration:f.configuration,...f.opts,webhookSecret:'Changed_private_webhook_Z9y8X7w6V5u4T3s2'});
 assert.equal((await changed.status({principal})).state,'configured_unverified');
 f.state.time+=16*60000;assert.equal((await f.service.status({principal})).state,'verification_stale');
 for(const publicOrigin of ['http://obs.bluepanel.sbs','https://obs.bluepanel.sbs/path','https://user:pass@obs.bluepanel.sbs','https://127.0.0.1','https://obs.bluepanel.sbs?x=1'])assert.throws(()=>createBotLifecycle(f.repo,{configuration:f.configuration,...f.opts,publicOrigin}),{message:'invalid_bot_lifecycle_configuration'});
});
