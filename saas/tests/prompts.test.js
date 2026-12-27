import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdminAuth} from '../admin/auth.js';
import {createPromptService} from '../prompts/service.js';
const admin={id:'moderator',role:'content_moderator',active:true};
const auth=createAdminAuth({transaction:fn=>fn({getSession:async()=>({admin_id:'moderator',username:'moderator',role:'content_moderator'})})},{masterKey:Buffer.alloc(32,7)});
const principal=await auth.authenticate('a'.repeat(43));
const now=new Date('2026-01-03T00:00:00Z');
const args={principal,action:'create_version',language:'ckb',topic:'poetry',scope:'topic',content:'Write in natural Kurdish.\nUse clear imagery.'};
function fixture(){
 const prompts=new Map(),versions=[],audit=[],actor={...admin};let queue=Promise.resolve();
 const repo={transaction(fn){const run=queue.then(()=>fn({
  getAdmin:async id=>id===actor.id?actor:null,
  upsertPrompt:async p=>{if(!prompts.has(p.id))prompts.set(p.id,{...p,active_version_id:null});},
  lockPrompt:async id=>prompts.get(id),
  nextVersion:async id=>versions.filter(v=>v.prompt_id===id).length+1,
  insertVersion:async v=>{versions.push({...v});return v;},
  getVersion:async (promptId,versionId)=>versions.find(v=>v.prompt_id===promptId&&v.id===versionId),
  setActive:async (promptId,versionId)=>{prompts.get(promptId).active_version_id=versionId;},
  listVersions:async limit=>versions.slice().reverse().slice(0,limit).map(v=>({ ...v,...prompts.get(v.prompt_id),id:v.id,version_id:v.id,created_at:v.created_at})),
  audit:async a=>audit.push(a)
 }));queue=run.catch(()=>{});return run;}};
 return {service:createPromptService(repo,{clock:()=>now}),prompts,versions,audit,actor};
}
const create=(service,changes={})=>service.mutate({...args,...changes});
const activate=(service,version)=>service.mutate({principal,action:'activate_version',promptId:version.promptId,versionId:version.versionId});
test('unverified principal and inactive or demoted admin denied',async()=>{const {service,actor}=fixture();await assert.rejects(create(service,{principal:{id:'moderator',role:'content_moderator'}}),{code:'ACCESS_DENIED'});actor.active=false;await assert.rejects(service.list({principal}),{code:'ACCESS_DENIED'});actor.active=true;actor.role='finance_manager';await assert.rejects(create(service),{code:'ACCESS_DENIED'});});
test('create returns stable identity and sequential immutable inactive versions',async()=>{const {service,versions,audit}=fixture();const first=await create(service),second=await create(service,{content:'New untrusted preference'});assert.equal(first.promptId,second.promptId);assert.notEqual(first.versionId,second.versionId);assert.equal(first.version,1);assert.equal(second.version,2);assert.equal(first.active,false);assert.equal(second.active,false);assert.equal(versions[0].content,args.content);assert.equal(audit.length,2);assert.ok(!JSON.stringify(audit).includes(args.content));});
test('activation explicit, rollback activates historical version, no duplicate audit',async()=>{const {service,audit,versions}=fixture();const v1=await create(service),v2=await create(service,{content:'Another prompt'});assert.equal((await activate(service,v2)).active,true);assert.equal((await activate(service,v1)).active,true);await activate(service,v1);const list=await service.list({principal});assert.equal(list.find(x=>x.versionId===v1.versionId).active,true);assert.equal(list.find(x=>x.versionId===v2.versionId).active,false);assert.equal(versions[1].content,'Another prompt');assert.equal(audit.length,4);});
test('cross-prompt version activation denied',async()=>{const {service}=fixture();const first=await create(service),second=await create(service,{topic:'nature'});await assert.rejects(service.mutate({principal,action:'activate_version',promptId:first.promptId,versionId:second.versionId}),{code:'VERSION_NOT_FOUND'});});
test('invalid input denied: unsupported scope, slugs, controls, empty, long text and unsupported action',async()=>{const {service,versions}=fixture();for(const change of [{scope:'tenant'},{language:'ab/evil'},{language:'x'.repeat(25)},{topic:'Bad topic'},{topic:'x'.repeat(65)},{content:'\u0000bad'},{content:'   '},{content:'...!!!'},{content:'a'.repeat(4001)},{action:'delete_version'}])await assert.rejects(create(service,change));assert.equal(versions.length,0);});
test('concurrent creates allocate distinct sequential versions, list capped',async()=>{const {service}=fixture();const values=await Promise.all([create(service),create(service),create(service)]);assert.deepEqual(values.map(x=>x.version),[1,2,3]);assert.equal((await service.list({principal,limit:2})).length,2);await assert.rejects(service.list({principal,limit:101}),{code:'INVALID_LIMIT'});});
