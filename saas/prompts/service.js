import {createHash,randomUUID} from 'node:crypto';
import {canAdmin} from '../admin/auth.js';
export class PromptError extends Error{constructor(code){super(code);this.code=code;this.name='PromptError';}}
const fail=code=>{throw new PromptError(code);};
const roles=new Set(['super_admin','administrator','content_moderator']);
const scopes=new Set(['global','language','topic']);
const promptId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)?id:fail('INVALID_PROMPT_ID');
const versionId=id=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id)?id:fail('INVALID_VERSION_ID');
function validate({language,topic,scope,content}){
 if(typeof language!=='string'||!/^[a-z0-9][a-z0-9_-]{0,23}$/.test(language)||typeof topic!=='string'||!/^[a-z0-9_-]{1,64}$/.test(topic)||!scopes.has(scope))fail('INVALID_PROMPT_TARGET');
 if(typeof content!=='string'||content.length>8000)fail('INVALID_PROMPT_CONTENT');
 const normalized=content.replace(/\r\n/g,'\n'),clean=normalized.trim();
 if(!/[\p{L}\p{N}]/u.test(clean)||Array.from(clean).length>4000||/[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\p{Cs}]/u.test(normalized))fail('INVALID_PROMPT_CONTENT');
 return {id:createHash('sha256').update(JSON.stringify([scope,language,topic])).digest('hex'),scope,language,topic,content:clean};
}
function result(p,v){return {promptId:p.id,versionId:v.id,language:p.language,topic:p.topic,scope:p.scope,content:v.content,version:v.version,active:p.active_version_id===v.id,createdAt:new Date(v.created_at).toISOString()};}
async function actorCheck(tx,principal){const actor=await tx.getAdmin(principal.id);if(!actor?.active||!roles.has(actor.role))fail('ACCESS_DENIED');return actor.id;}
function authCheck(principal){if(!canAdmin(principal,'content.write')||!roles.has(principal.role))fail('ACCESS_DENIED');}
/** Prompt versions are untrusted configuration data, not instructions with system authority. This service never calls inference or publishes content. */
export function createPromptService(repo,{clock=()=>new Date()}={}){
 if(!repo||typeof repo.transaction!=='function')throw Error('INVALID_PROMPT_CONFIG');
 return {
  async list({principal,limit=50}={}){authCheck(principal);if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('INVALID_LIMIT');return repo.transaction(async tx=>{await actorCheck(tx,principal);const rows=await tx.listVersions(limit);return rows.map(r=>result({id:r.prompt_id,language:r.language,topic:r.topic,scope:r.scope,active_version_id:r.active_version_id},{id:r.version_id,version:r.version,content:r.content,created_at:r.created_at}));});},
  async mutate({principal,action,...data}={}){
   authCheck(principal);
   if(action==='create_version'){
    const v=validate(data);return repo.transaction(async tx=>{
     const actor=await actorCheck(tx,principal),now=clock();await tx.upsertPrompt({id:v.id,scope:v.scope,language:v.language,topic:v.topic,created_at:now});
     const p=await tx.lockPrompt(v.id);if(!p||p.scope!==v.scope||p.language!==v.language||p.topic!==v.topic)fail('PROMPT_ID_CONFLICT');
     const next=await tx.nextVersion(p.id);if(!Number.isSafeInteger(next)||next<1||next>10000)fail('VERSION_LIMIT');
     const row={id:randomUUID(),prompt_id:p.id,version:next,content:v.content,created_at:now,created_by:actor};await tx.insertVersion(row);await tx.audit({prompt_id:p.id,version_id:row.id,event:'created_version',admin_id:actor,at:now});return result(p,row);
    });
   }
   if(action==='activate_version'){
    const pid=promptId(data.promptId),vid=versionId(data.versionId);return repo.transaction(async tx=>{
     const actor=await actorCheck(tx,principal),p=await tx.lockPrompt(pid);if(!p)fail('PROMPT_NOT_FOUND');const v=await tx.getVersion(pid,vid);if(!v)fail('VERSION_NOT_FOUND');
     if(p.active_version_id!==vid){await tx.setActive(pid,vid);await tx.audit({prompt_id:pid,version_id:vid,event:'activated_version',admin_id:actor,at:clock()});}
     return result({...p,active_version_id:vid},v);
    });
   }
   fail('INVALID_ACTION');
  }
 };
}
export function createPromptRepository(pool){return {async transaction(fn){const db=await pool.connect();const q=(sql,p=[])=>db.query(sql,p),one=async(...args)=>(await q(...args)).rows[0]??null;try{
 await q('BEGIN');const tx={
  getAdmin:id=>one('SELECT id,role,active FROM saas_admins WHERE id=$1 FOR SHARE',[id]),
  upsertPrompt:p=>q('INSERT INTO saas_prompts(id,scope,language,topic,created_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING',[p.id,p.scope,p.language,p.topic,p.created_at]),
  lockPrompt:id=>one('SELECT * FROM saas_prompts WHERE id=$1 FOR UPDATE',[id]),
  nextVersion:async id=>(await one('SELECT COALESCE(MAX(version),0)+1 AS version FROM saas_prompt_versions WHERE prompt_id=$1',[id])).version,
  insertVersion:v=>q('INSERT INTO saas_prompt_versions(id,prompt_id,version,content,created_at,created_by) VALUES($1,$2,$3,$4,$5,$6)',[v.id,v.prompt_id,v.version,v.content,v.created_at,v.created_by]),
  getVersion:(pid,vid)=>one('SELECT * FROM saas_prompt_versions WHERE prompt_id=$1 AND id=$2',[pid,vid]),
  setActive:(pid,vid)=>q('UPDATE saas_prompts SET active_version_id=$2 WHERE id=$1',[pid,vid]),
  listVersions:async limit=>(await q('SELECT p.id AS prompt_id,p.scope,p.language,p.topic,p.active_version_id,v.id AS version_id,v.version,v.content,v.created_at FROM saas_prompt_versions v JOIN saas_prompts p ON p.id=v.prompt_id ORDER BY v.created_at DESC,v.version DESC,v.id DESC LIMIT $1',[limit])).rows,
  audit:a=>q('INSERT INTO saas_prompt_audit(prompt_id,version_id,event,admin_id,at) VALUES($1,$2,$3,$4,$5)',[a.prompt_id,a.version_id,a.event,a.admin_id,a.at]),
 };const result=await fn(tx);await q('COMMIT');return result;}catch(e){try{await q('ROLLBACK');}catch{}throw e;}finally{db.release();}}};}
