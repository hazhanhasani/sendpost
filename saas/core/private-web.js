import {randomBytes,randomUUID,createHmac,createCipheriv,createDecipheriv,scrypt,timingSafeEqual} from 'node:crypto';
import {transaction,tenantTransaction} from './store.js';
import {canAdmin} from '../admin/auth.js';

const derive=(password,salt,length,options)=>new Promise((resolve,reject)=>{
 scrypt(password,salt,length,options,(err,bytes)=>err?reject(err):resolve(bytes));
});
const exact = (x,fields) => x && typeof x==='object' && !Array.isArray(x) &&
 Object.keys(x).length===fields.length && fields.every(f=>Object.hasOwn(x,f));
const uuid = x=>typeof x==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const opaque = ()=>randomBytes(32).toString('base64url');
const validToken = x=>typeof x==='string' && /^[A-Za-z0-9_-]{43}$/.test(x);
const one = async(c,sql,p=[]) => (await c.query(sql,p)).rows[0];
const denied = {status:403,body:{error:'permission_denied'}};
const invalid = {status:400,body:{error:'invalid_request'}};
const conflict = {status:409,body:{error:'revision_conflict'}};
const ok = body=>({status:200,body});
const clean = (x,n)=>typeof x==='string' && x.length<=n && !/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(x);
const sizes = {topic:160,language:50,style:120,signature:180,restrictions:1000,references:2000,sample:4000,draft:4096};
const audit = (c,tenant,actor,event,id)=>c.query(
 'INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',
 [tenant,actor,'web.'+event,id]);

// This key is unrelated to the public session cookie and to Telegram login.
export function createPrivateWeb(pool,masterKey) {
 if(!Buffer.isBuffer(masterKey)||masterKey.length!==32)throw Error('private_web_key_unavailable');
 const digest=(domain,value)=>createHmac('sha256',masterKey).update('sendpost.web.'+domain+'\0').update(value).digest('hex');
 const owner = (c,p)=>one(c,"SELECT id FROM saas_admins WHERE id=$1 AND role='super_admin' AND active FOR SHARE",[p.id]);
 async function admin(principal,method,input) {
  if(!canAdmin(principal,'system.write')||principal.role!=='super_admin')return denied;
  return transaction(pool,async c=>{
   if(!await owner(c,principal))return denied;
   if(method==='GET') {
    const rows=await c.query(`SELECT id,label,issued_at,claim_until,valid_until,tenant_id,
      CASE WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN valid_until<=now() OR
      (claimed_at IS NULL AND claim_until<=now()) THEN 'expired'
      WHEN claimed_at IS NULL THEN 'pending' ELSE 'active' END AS state
      FROM saas_web_invites ORDER BY issued_at DESC,id LIMIT 201`);
    return ok({items:rows.rows.slice(0,200),more:rows.rows.length>200});
   }
   if(method!=='POST'||input?.confirm!==true)return invalid;
   if(input.action==='issue'&&exact(input,['action','label','days','confirm']) &&
     clean(input.label,80)&&input.label.trim() && !/[\n\t]/.test(input.label) &&
     Number.isSafeInteger(input.days)&&input.days>=1&&input.days<=366) {
    const token=opaque(),id=randomUUID();
    await c.query(`INSERT INTO saas_web_invites(id,owner_id,label,token_digest,claim_until,valid_until)
      VALUES($1,$2,$3,$4,now()+interval '24 hours',now()+$5*interval '24 hours')`,
      [id,principal.id,input.label.trim(),digest('claim',token),input.days]);
    await audit(c,null,principal.id,'issue',id);
    return ok({ok:true,id,token});
   }
   if(input.action==='revoke'&&exact(input,['action','id','confirm'])&&uuid(input.id)) {
    const row=await one(c,`UPDATE saas_web_invites SET revoked_at=now(),token_digest=NULL,
     session_digest=NULL,session_until=NULL,password_hash=NULL WHERE id=$1 AND revoked_at IS NULL
     RETURNING tenant_id`,[input.id]);
    if(!row)return conflict;
    await audit(c,row.tenant_id,principal.id,'revoke',input.id);
    return ok({ok:true});
   }
   return invalid;
  });
 }

 // Limit memory even if Redis or the proxy is misconfigured. Use the same KDF for missing accounts.
 let busy=0;
 async function passwordHash(password,salt){
  return derive(digest('password',password),salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024});
 }
 async function authenticate(input,claim) {
  if(!exact(input,claim?['token','username','password','locale']:['username','password']) ||
   typeof input.username!=='string'||!/^[a-z0-9_][a-z0-9_.-]{3,47}$/.test(input.username)||
   typeof input.password!=='string'||Array.from(input.password).length<12||Buffer.byteLength(input.password)>512||
   claim&&(!validToken(input.token)||!['fa','ckb','en'].includes(input.locale)))return null;
  if(busy>=2)return null;
  busy++;
  try {
   const record=claim?null:await one(pool,`SELECT id,password_hash FROM saas_web_invites
    WHERE login_name=$1 AND valid_until>now() AND revoked_at IS NULL`,[input.username]);
   const salt=record?.password_hash?.split('.')[0]??opaque();
   const derived=await passwordHash(input.password,salt);
   if(!claim&&(!record||!timingSafeEqual(derived,Buffer.from(record.password_hash.split('.')[1],'hex'))))return null;
   const secret=opaque(),hash=digest('session',secret);
   return await transaction(pool,async c=>{
    let row;
    if(claim) {
     const invitation=await one(c,`SELECT id FROM saas_web_invites WHERE token_digest=$1 AND
       claim_until>now() AND claimed_at IS NULL AND revoked_at IS NULL FOR UPDATE`,[digest('claim',input.token)]);
     if(!invitation)return null;
     const tenant=randomUUID(),user=(await one(c,"SELECT nextval('saas_web_principal_ids')::text AS id")).id;
     await c.query('INSERT INTO saas_users(id,display_name,locale) VALUES($1,$2,$3)',[user,input.username,input.locale]);
     await c.query('INSERT INTO saas_tenants(id,name) VALUES($1,$2)',[tenant,input.username]);
     await c.query("INSERT INTO saas_members(tenant_id,user_id,role) VALUES($1,$2,'customer')",[tenant,user]);
     row=await one(c,`UPDATE saas_web_invites SET claimed_at=now(),token_digest=NULL,user_id=$2,
       tenant_id=$3,login_name=$4,password_hash=$5,session_digest=$6,
       session_until=least(valid_until,now()+interval '12 hours') WHERE id=$1 RETURNING id,tenant_id,user_id`,
       [invitation.id,user,tenant,input.username,salt+'.'+derived.toString('hex'),hash]);
    } else {
     row=await one(c,`UPDATE saas_web_invites i SET session_digest=$2,session_until=least(valid_until,now()+interval '12 hours')
       FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id
       WHERE i.id=$1 AND i.revoked_at IS NULL AND i.valid_until>now() AND i.password_hash=$3
       AND i.user_id=m.user_id AND i.tenant_id=m.tenant_id AND m.role='customer'
       AND NOT u.disabled AND NOT t.disabled RETURNING i.id,i.tenant_id,i.user_id`,[record.id,hash,record.password_hash]);
     if(!row)return null;
    }
    await audit(c,row.tenant_id,row.user_id,claim?'claim':'login',row.id);
    return secret;
   });
  }catch(e){if(e.code==='23505')return null;throw e}finally{busy--}
 }
 async function session(secret) {
  if(!validToken(secret))return null;
  const r=await one(pool,`SELECT i.user_id,i.tenant_id,i.valid_until FROM saas_web_invites i
   JOIN saas_members m ON (i.tenant_id,i.user_id)=(m.tenant_id,m.user_id)
   JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id
   WHERE session_digest=$1 AND revoked_at IS NULL AND session_until>now() AND valid_until>now()
   AND NOT u.disabled AND NOT t.disabled AND m.role='customer'`,[digest('session',secret)]);
  return r?{userId:r.user_id,tenantId:r.tenant_id,csrf:digest('csrf',secret),webUntil:r.valid_until}:null;
 }
 async function logout(secret) {
  if(validToken(secret))await pool.query('UPDATE saas_web_invites SET session_digest=NULL,session_until=NULL WHERE session_digest=$1',[digest('session',secret)]);
 }
 async function brief(secret,method,input){
  const login=await session(secret);if(!login)return denied;
  const {tenantId,userId}=login;
  return tenantTransaction(pool,tenantId,async c=>{
   if(!await one(c,`SELECT id FROM saas_web_invites WHERE tenant_id=$1 AND user_id=$2 AND session_digest=$3
    AND revoked_at IS NULL AND session_until>now() AND valid_until>now() FOR SHARE`,[tenantId,userId,digest('session',secret)]))return denied;
   const key=Buffer.from(digest('brief-key',tenantId),'hex');
   const aad=rev=>Buffer.from(JSON.stringify([tenantId,userId,rev]));
   if(method==='GET'){
    const r=await one(c,'SELECT revision,sealed_content,updated_at FROM saas_channel_briefs WHERE tenant_id=$1',[tenantId]);
    if(!r)return ok({revision:0,fields:{}});
    const bytes=Buffer.from(r.sealed_content,'base64');
    const d=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
    d.setAAD(aad(r.revision));d.setAuthTag(bytes.subarray(12,28));
    return ok({revision:r.revision,updatedAt:r.updated_at,fields:JSON.parse(Buffer.concat([d.update(bytes.subarray(28)),d.final()]).toString())});
   }
   if(method!=='POST'||!exact(input,['revision','fields'])||!Number.isInteger(input.revision) ||
     input.revision<0||input.revision>2147483646||!exact(input.fields,Object.keys(sizes))||
     !Object.entries(sizes).every(([f,n])=>clean(input.fields[f],n)))return invalid;
   const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
   cipher.setAAD(aad(input.revision+1));
   const bytes=Buffer.concat([cipher.update(JSON.stringify(input.fields)),cipher.final()]);
   const sealed=Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64');
   const row=input.revision===0?
    await one(c,'INSERT INTO saas_channel_briefs(tenant_id,revision,sealed_content) VALUES($1,1,$2) ON CONFLICT DO NOTHING RETURNING revision',[tenantId,sealed]):
    await one(c,'UPDATE saas_channel_briefs SET revision=revision+1,sealed_content=$2,updated_at=now() WHERE tenant_id=$1 AND revision=$3 RETURNING revision',[tenantId,sealed,input.revision]);
   if(!row)return conflict;
   await audit(c,tenantId,userId,'brief.save',String(row.revision));
   return ok({ok:true,revision:row.revision});
  });
 }
 return {admin,authenticate,session,logout,brief};
}
