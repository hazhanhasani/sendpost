import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';

const scope='sendpost-saas:customer-bot:v1';
const legacyName='aweneyjiyanbot';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const isId=value=>typeof value==='string'&&value===value.trim()&&/^[1-9]\d{4,15}$/.test(value)&&Number.isSafeInteger(Number(value));
const isUsername=value=>typeof value==='string'&&value===value.trim()&&value.length>=5&&value.length<=32&&/^[A-Za-z0-9_]+$/.test(value);
const principalValid=value=>typeof value==='string'&&value.length===36&&uuid.test(value);
function tokenId(token){
 if(typeof token!=='string'||token!==token.trim()||token.length>117)return null;
 const parts=token.split(':');
 return parts.length===2&&isId(parts[0])&&/^[A-Za-z0-9_-]{30,100}$/.test(parts[1])?parts[0]:null;
}
class ConfigurationError extends Error{
 constructor(code){super(code);this.code=code;}
}
const deny=code=>{throw new ConfigurationError(code)};
const sanitize=error=>error instanceof ConfigurationError?error:new ConfigurationError('bot_configuration_unavailable');
function properRow(row){
 return !!row&&isId(row.bot_id)&&isUsername(row.username)&&Number.isSafeInteger(row.revision)&&row.revision>0&&
  row.verified_at!=null&&row.updated_at!=null&&Number.isFinite(new Date(row.verified_at).getTime())&&Number.isFinite(new Date(row.updated_at).getTime());
}
function metadata(row){
 if(!row)return {configured:false};
 if(!properRow(row))deny('bot_configuration_unavailable');
 return {configured:true,botId:row.bot_id,username:row.username,revision:row.revision,verifiedAt:new Date(row.verified_at).toISOString(),updatedAt:new Date(row.updated_at).toISOString()};
}
const aad=row=>Buffer.from(JSON.stringify([scope,row.bot_id,row.username,row.revision]),'utf8');
function encrypt(key,token,row){
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);
 cipher.setAAD(aad(row));
 const encrypted=Buffer.concat([cipher.update(token,'utf8'),cipher.final()]);
 return ['v1',nonce.toString('base64url'),encrypted.toString('base64url'),cipher.getAuthTag().toString('base64url')].join('.');
}
function decoded(value,length=null){
 if(typeof value!=='string'||!value||!/^[A-Za-z0-9_-]+$/.test(value))throw Error('cipher');
 const buf=Buffer.from(value,'base64url');
 if(buf.toString('base64url')!==value||(length!==null&&buf.length!==length))throw Error('cipher');
 return buf;
}
function decrypt(key,row){
 if(!properRow(row)||typeof row.token_ciphertext!=='string'||row.token_ciphertext.length>256)throw Error('cipher');
 const chunks=row.token_ciphertext.split('.');
 if(chunks.length!==4||chunks[0]!=='v1')throw Error('cipher');
 const [,nonce,encrypted,tag]=chunks,bytes=decoded(encrypted);
 if(bytes.length<36||bytes.length>117)throw Error('cipher');
 const decipher=createDecipheriv('aes-256-gcm',key,decoded(nonce,12));
 decipher.setAAD(aad(row));decipher.setAuthTag(decoded(tag,16));
 const plaintext=Buffer.concat([decipher.update(bytes),decipher.final()]);
 try{
  const result=plaintext.toString('utf8');
  if(tokenId(result)!==row.bot_id)throw Error('cipher');
  return result;
 }finally{plaintext.fill(0)}
}
async function boundedJSON(response,max=16384){
 if(!response?.ok||!response.body||Number(response.headers.get('content-length'))>max)throw Error('response');
 const reader=response.body.getReader(),chunks=[];let total=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max)throw Error('response');chunks.push(Buffer.from(value))}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
/**
 * Server-side capability. Only configure/status belong behind the owner
 * RBAC+CSRF API. Resolve returns a credential and MUST remain runtime-only.
 */
export function createBotConfiguration(repo,{masterKey,legacyBotId,legacyUsername='AweneyJiyanBot',fetcher=globalThis.fetch,clock=()=>new Date()}={}){
 const legacy=typeof legacyBotId==='number'?String(legacyBotId):legacyBotId;
 const legacyAlias=typeof legacyUsername==='string'?legacyUsername.replace(/^@/,''):null;
 if(typeof repo?.transaction!=='function'||!Buffer.isBuffer(masterKey)||masterKey.length!==32||
    !isId(legacy)||!isUsername(legacyAlias)||typeof fetcher!=='function'||typeof clock!=='function')deny('invalid_bot_configuration');
 const key=Buffer.from(hkdfSync('sha256',masterKey,Buffer.alloc(0),Buffer.from(scope),32));
 const forbidden=(id,username)=>id===legacy||username?.toLowerCase()===legacyName||username?.toLowerCase()===legacyAlias.toLowerCase();
 async function requireOwner(tx,principalId){
  if(!principalValid(principalId)||await tx.isOwner(principalId)!==true)deny('permission_denied');
 }
 async function verifyBot(token,id){
  let identity;
  try{
   // Token is only transmitted to Telegram over its official fixed HTTPS endpoint.
   // Do not log request URLs or attach transport exceptions as error causes.
   const response=await fetcher('https://api.telegram.org/bot'+token+'/getMe',{
    method:'POST',headers:{'content-type':'application/json'},body:'{}',
    redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)
   });
   const data=await boundedJSON(response);
   const b=data?.result;
   if(data?.ok!==true||b?.is_bot!==true||!Number.isSafeInteger(b.id)||String(b.id)!==id||!isUsername(b.username))throw Error('identity');
   identity={bot_id:id,username:b.username};
  }catch{deny('bot_verification_failed')}
  if(forbidden(identity.bot_id,identity.username))deny('legacy_bot_forbidden');
  return identity;
 }
 return {
  async configure({token,principalId}={}){
   try{
    // Reject non-owners before sending anything externally. Recheck inside the
    // write transaction because access could be revoked during getMe.
    if(!principalValid(principalId))deny('permission_denied');
    await repo.transaction(tx=>requireOwner(tx,principalId));
    const id=tokenId(token);if(!id)deny('invalid_bot_token');
    if(forbidden(id,null))deny('legacy_bot_forbidden');
    const identity=await verifyBot(token,id);
    return await repo.transaction(async tx=>{
     await tx.lockConfiguration();await requireOwner(tx,principalId);
     const previous=await tx.getMetadata();
     if(previous&&!properRow(previous))deny('bot_configuration_unavailable');
     // A different bot would have a different update-id namespace and customer
     // chat relationship. It requires a separate controlled migration/cutover.
     if(previous&&previous.bot_id!==id)deny('bot_identity_change_requires_migration');
     const at=clock();if(!(at instanceof Date)||!Number.isFinite(at.getTime()))deny('bot_configuration_unavailable');
     const row={...identity,revision:(previous?.revision??0)+1,verified_at:at,updated_at:at,configured_by:principalId};
     const ciphertext=encrypt(key,token,row);
     if(await tx.saveConfiguration({...row,token_ciphertext:ciphertext})!==true)deny('bot_configuration_unavailable');
     await tx.audit({actor_id:principalId,action:previous?'rotated':'configured',bot_id:id,revision:row.revision,created_at:at});
     return metadata(row);
    });
   }catch(error){throw sanitize(error)}
  },
  async status({principalId}={}){
   try{
    if(!principalValid(principalId))deny('permission_denied');
    return await repo.transaction(async tx=>{await requireOwner(tx,principalId);return metadata(await tx.getMetadata())});
   }catch(error){throw sanitize(error)}
  },
  async resolve(){
   try{
    const row=await repo.transaction(tx=>tx.getSecret());
    if(!row)return null;
    if(forbidden(row.bot_id,row.username))deny('legacy_bot_forbidden');
    return {...metadata(row),token:decrypt(key,row)};
   }catch(error){throw sanitize(error)}
  }
 };
}
const metadataColumns='bot_id,username,revision,verified_at,updated_at';
/** A single parameterized PostgreSQL write transaction stores the credential and audit record. */
export function createBotConfigurationRepository(pool){
 if(typeof pool?.connect!=='function')deny('invalid_bot_configuration');
 return {async transaction(fn){
  const db=await pool.connect();const q=(sql,p=[])=>db.query(sql,p),one=async(...args)=>(await q(...args)).rows[0]??null;
  try{
   await q('BEGIN');
   const tx={
    async isOwner(id){return !!await one("SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role='super_admin' FOR SHARE",[id])},
    lockConfiguration:()=>q("SELECT pg_advisory_xact_lock(hashtext('sendpost.saas.customer-bot.configuration'))"),
    getMetadata:()=>one('SELECT '+metadataColumns+' FROM saas_customer_bot_config WHERE singleton=1'),
    getSecret:()=>one('SELECT '+metadataColumns+',token_ciphertext FROM saas_customer_bot_config WHERE singleton=1'),
    async saveConfiguration(row){
     const result=await q(
      'INSERT INTO saas_customer_bot_config(singleton,bot_id,username,revision,verified_at,updated_at,configured_by,token_ciphertext) VALUES(1,$1,$2,$3,$4,$5,$6,$7) '+
      'ON CONFLICT(singleton) DO UPDATE SET username=EXCLUDED.username,revision=EXCLUDED.revision,verified_at=EXCLUDED.verified_at,updated_at=EXCLUDED.updated_at,configured_by=EXCLUDED.configured_by,token_ciphertext=EXCLUDED.token_ciphertext '+
      'WHERE saas_customer_bot_config.bot_id=EXCLUDED.bot_id AND saas_customer_bot_config.revision+1=EXCLUDED.revision RETURNING singleton',
      [row.bot_id,row.username,row.revision,row.verified_at,row.updated_at,row.configured_by,row.token_ciphertext]
     );
     return result.rowCount===1;
    },
    audit:row=>q('INSERT INTO saas_customer_bot_config_audit(actor_id,action,bot_id,revision,created_at) VALUES($1,$2,$3,$4,$5)',[row.actor_id,row.action,row.bot_id,row.revision,row.created_at])
   };
   const value=await fn(tx);await q('COMMIT');return value;
  }catch(error){try{await q('ROLLBACK')}catch{}throw error}finally{db.release()}
 }};
}
