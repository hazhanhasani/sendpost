import {randomBytes,randomUUID,createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {hashPassword,encryptTotpSeed,generateTotp} from './auth.js';
const tokenHash=token=>createHash('sha256').update(token).digest('hex');
const tokenValid=t=>typeof t==='string'&&/^[A-Za-z0-9_-]{43}$/.test(t)&&Buffer.from(t,'base64url').toString('base64url')===t;
const norm=name=>typeof name==='string'&&/^[A-Za-z0-9_.-]{1,64}$/.test(name)?name.toLowerCase():null;
const validPassword=p=>typeof p==='string'&&Buffer.byteLength(p)>=12&&Buffer.byteLength(p)<=1024;
const validOtp=o=>typeof o==='string'&&/^\d{6}$/.test(o);
function decodeSeed(value){if(typeof value!=='string'||value.length>104)return null;const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',s=value.toUpperCase().replace(/=+$/,'');if(!/^[A-Z2-7]+$/.test(s)||![0,2,4,5,7].includes(s.length%8))return null;let bits=0,buf=0,out=[];for(const c of s){buf=(buf<<5)|alphabet.indexOf(c);bits+=5;if(bits>=8){bits-=8;out.push((buf>>bits)&255);buf&=(1<<bits)-1;}}if(buf!==0||out.length<20||out.length>64)return null;return Buffer.from(out);}
function matchedStep(seed,otp,when){if(!validOtp(otp))return null;const now=Math.floor(when.getTime()/30000);let step=null;for(const n of [now-1,now,now+1])if(n>=0&&timingSafeEqual(Buffer.from(generateTotp(seed,n*30000)),Buffer.from(otp)))step=n;return step;}
const live=(row,now)=>!!row&&!row.consumed_at&&new Date(row.expires_at)>now;
/** The token issuer is strictly server/operator-only. Never mount as a public HTTP route. */
export function createAdminEnrollment(repo,{masterKey,clock=()=>new Date(),ttlMs=900000,maxAttempts=5,rateWindowMs=900000}={}){
 if(!repo||typeof repo.transaction!=='function'||!Buffer.isBuffer(masterKey)||masterKey.length!==32||!Number.isSafeInteger(ttlMs)||ttlMs<60000||ttlMs>1800000||!Number.isSafeInteger(maxAttempts)||maxAttempts<1||maxAttempts>10||!Number.isSafeInteger(rateWindowMs)||rateWindowMs<60000||rateWindowMs>3600000)throw Error('INVALID_ADMIN_ENROLLMENT_CONFIG');
 const key=Buffer.from(masterKey),rateKey=(kind,value,bucket)=>createHmac('sha256',key).update(`admin-enroll:${kind}:${value}:${bucket}`).digest('hex');
 const audit=(tx,action,when,adminId=null)=>tx.audit({action,at:when,admin_id:adminId});
 return {
  // Return once, never persist or log the clear token. Existing admins including disabled admins block setup.
  async issueToken(){return repo.transaction(async tx=>{await tx.lockAdmins();if(await tx.hasAdmins())return null;const now=clock(),token=randomBytes(32).toString('base64url'),expiresAt=new Date(now.getTime()+ttlMs);await tx.invalidateTokens(now);await tx.insertToken({token_hash:tokenHash(token),created_at:now,expires_at:expiresAt});await audit(tx,'enrollment_token_issued',now);return {token,expiresAt};});},
  async enroll({token,username,password,seed,otp,clientKey}={}){
   if(typeof clientKey!=='string'||!clientKey||clientKey.length>256)return null;
   const time=clock(),bucket=Math.floor(time.getTime()/rateWindowMs),until=new Date((bucket+1)*rateWindowMs),hash=tokenValid(token)?tokenHash(token):null;
   const eligible=await repo.transaction(async tx=>{
    const ipOk=await tx.rateLimit(rateKey('ip',clientKey,bucket),maxAttempts,bucket,until);
    if(!ipOk){await audit(tx,'enrollment_rate_limited',time);return false;}
    if(!hash||await tx.hasAdmins()||!live(await tx.findToken(hash),time)){await audit(tx,'enrollment_denied',time);return false;}
    const tokenOk=await tx.rateLimit(rateKey('token',hash,bucket),maxAttempts,bucket,until);
    if(!tokenOk)await audit(tx,'enrollment_rate_limited',time);return tokenOk;
   });
   if(!eligible)return null;
   const name=norm(username),raw=decodeSeed(seed);
   try{
    if(!name||!validPassword(password)||!raw||matchedStep(raw,otp,time)===null){await repo.transaction(tx=>audit(tx,'enrollment_denied',time));return null;}
    // Never hold the admin table lock while running scrypt.
    const passwordHash=await hashPassword(password),adminId=randomUUID(),cipher=encryptTotpSeed(raw,key,adminId);
    return await repo.transaction(async tx=>{
      // Same lock as the interactive CLI bootstrap, serializing both setup paths.
      await tx.lockAdmins();const now=clock();
      if(await tx.hasAdmins()||!live(await tx.findToken(hash,true),now)){await audit(tx,'enrollment_denied',now);return null;}
      const step=matchedStep(raw,otp,now);if(step===null){await audit(tx,'enrollment_denied',now);return null;}
      if(!await tx.consumeToken(hash,now))throw Error('TOKEN_STATE_CHANGED');
      await tx.insertAdmin({id:adminId,username:name,role:'super_admin',password_hash:passwordHash,totp_ciphertext:cipher,last_totp_step:step,active:true});
      // Also invalidate every other token. The insert/consumption/audit commit together.
      await tx.invalidateTokens(now);await audit(tx,'bootstrap',now,adminId);return {adminId};
    });
   }finally{if(raw)raw.fill(0);}
  }
 };
}
/** Parameterized PostgreSQL adapter; apply 0002-enrollment.sql after admin migration. */
export function createEnrollmentRepository(pool){return {async transaction(fn){const db=await pool.connect();const q=(sql,p=[])=>db.query(sql,p),one=async(...args)=>(await q(...args)).rows[0]??null;try{
 await q('BEGIN');const tx={
  lockAdmins:()=>q('LOCK TABLE saas_admins IN ACCESS EXCLUSIVE MODE'),
  hasAdmins:async()=>!!await one('SELECT 1 FROM saas_admins LIMIT 1'),
  invalidateTokens:when=>q('UPDATE saas_admin_enrollment_tokens SET consumed_at=$1 WHERE consumed_at IS NULL',[when]),
  insertToken:t=>q('INSERT INTO saas_admin_enrollment_tokens(token_hash,created_at,expires_at) VALUES($1,$2,$3)',[t.token_hash,t.created_at,t.expires_at]),
  findToken:(hash,locked=false)=>one(locked?'SELECT expires_at,consumed_at FROM saas_admin_enrollment_tokens WHERE token_hash=$1 FOR UPDATE':'SELECT expires_at,consumed_at FROM saas_admin_enrollment_tokens WHERE token_hash=$1',[hash]),
  rateLimit:async(key,limit,bucket,until)=>{const r=await one('INSERT INTO saas_admin_auth_rates(rate_key,attempts,expires_at) VALUES($1,1,$3) ON CONFLICT(rate_key) DO UPDATE SET attempts=LEAST(saas_admin_auth_rates.attempts+1,$2+1) RETURNING attempts',[key,limit,until]);return r.attempts<=limit;},
  consumeToken:async(hash,now)=>!!await one('UPDATE saas_admin_enrollment_tokens SET consumed_at=$2 WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>$2 RETURNING token_hash',[hash,now]),
  insertAdmin:a=>q('INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,last_totp_step,active) VALUES($1,$2,$3,$4,$5,$6,$7)',[a.id,a.username,a.role,a.password_hash,a.totp_ciphertext,a.last_totp_step,a.active]),
  audit:a=>q('INSERT INTO saas_admin_auth_audit(action,at,admin_id) VALUES($1,$2,$3)',[a.action,a.at,a.admin_id]),
 };const result=await fn(tx);await q('COMMIT');return result;}catch(e){try{await q('ROLLBACK');}catch{}throw e;}finally{db.release();}}};}
