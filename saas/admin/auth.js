import {randomBytes,scrypt as scryptCallback,timingSafeEqual,createHmac,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
const scrypt=(password,salt,length,options)=>new Promise((resolve,reject)=>{
 scryptCallback(password,salt,length,options,(err,bytes)=>err?reject(err):resolve(bytes));
});
const KDF={N:32768,r:8,p:1,maxmem:64*1024*1024};
const b64=x=>Buffer.from(x).toString('base64url');
function strictB64(v,len){if(typeof v!=='string'||!/^[A-Za-z0-9_-]+$/.test(v))throw Error('INVALID_ENCODING');const b=Buffer.from(v,'base64url');if(b64(b)!==v||(len!==undefined&&b.length!==len))throw Error('INVALID_ENCODING');return b;}
const validPassword=p=>typeof p==='string'&&Buffer.byteLength(p)>=12&&Buffer.byteLength(p)<=1024;
export async function hashPassword(password){if(!validPassword(password))throw Error('INVALID_PASSWORD');const salt=randomBytes(16),hash=await scrypt(password,salt,64,KDF);return `scrypt-v1:${b64(salt)}:${b64(hash)}`;}
export async function verifyPassword(password,encoded){try{if(!validPassword(password))return false;const [v,s,h,...extra]=encoded.split(':');if(v!=='scrypt-v1'||extra.length)return false;const salt=strictB64(s,16),expected=strictB64(h,64),actual=await scrypt(password,salt,64,KDF);return timingSafeEqual(actual,expected);}catch{return false;}}
const master=k=>{if(!Buffer.isBuffer(k)||k.length!==32)throw Error('ADMIN_MASTER_KEY_REQUIRED');return Buffer.from(k);};
const aad=id=>Buffer.from(`sendpost:admin:totp:v1:${id}`);
export function encryptTotpSeed(seed,key,id){if(!Buffer.isBuffer(seed)||seed.length<20||seed.length>64||typeof id!=='string'||!id)throw Error('INVALID_TOTP_SEED');const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',master(key),nonce);cipher.setAAD(aad(id));const ct=Buffer.concat([cipher.update(seed),cipher.final()]);return `v1:${b64(nonce)}:${b64(ct)}:${b64(cipher.getAuthTag())}`;}
export function decryptTotpSeed(value,key,id){const [v,n,c,t,...extra]=value.split(':');if(v!=='v1'||extra.length)throw Error('INVALID_CIPHERTEXT');const decipher=createDecipheriv('aes-256-gcm',master(key),strictB64(n,12));decipher.setAAD(aad(id));decipher.setAuthTag(strictB64(t,16));const ct=strictB64(c);if(ct.length<20||ct.length>64)throw Error('INVALID_CIPHERTEXT');return Buffer.concat([decipher.update(ct),decipher.final()]);}
export function generateTotp(seed,time){const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Number(time)/30000)));const mac=createHmac('sha1',seed).update(counter).digest(),offset=mac.at(-1)&15;return String((mac.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');}
function matchedStep(seed,otp,now){if(typeof otp!=='string'||!/^\d{6}$/.test(otp))return null;const start=Math.floor(now/30000);let step=null;for(const candidate of [start-1,start,start+1])if(candidate>=0&&timingSafeEqual(Buffer.from(generateTotp(seed,candidate*30000)),Buffer.from(otp)))step=candidate;return step;}
const perms={super_admin:['dashboard.read','billing.read','billing.write','users.read','users.write','channels.read','channels.write','support.read','support.write','content.read','content.write','system.read','system.write','admins.write','audit.read'],administrator:['dashboard.read','billing.read','users.read','users.write','channels.read','channels.write','support.read','support.write','content.read','content.write','system.read','audit.read'],finance_manager:['dashboard.read','billing.read','billing.write'],support_agent:['dashboard.read','support.read','support.write'],content_moderator:['dashboard.read','content.read','content.write']};
const authenticated=new WeakSet();
const knownRole=role=>Object.hasOwn(perms,role);
function principal(row){if(!row||!knownRole(row.role))return null;const p=Object.freeze({id:row.admin_id??row.id,username:row.username,role:row.role});authenticated.add(p);return p;}
export function canAdmin(p,permission){return !!p&&typeof p==='object'&&authenticated.has(p)&&knownRole(p.role)&&perms[p.role].includes(permission);}
const tokenHash=token=>createHash('sha256').update(token).digest('hex');
const validToken=t=>typeof t==='string'&&/^[A-Za-z0-9_-]{43}$/.test(t);
const keyed=(key,value)=>createHmac('sha256',key).update(value).digest('hex');
const norm=name=>typeof name==='string'&&/^[A-Za-z0-9_.-]{1,64}$/.test(name)?name.toLowerCase():null;
/** Call clientKey only with a server-trusted peer identity, not user-supplied headers. No customer auth input is accepted. */
/** @param {object & {transaction:Function}} repo
 * @param {{masterKey?:Buffer,clock?:()=>Date,sessionTtlMs?:number,maxAttempts?:number,rateWindowMs?:number}} options */
export function createAdminAuth(repo,{masterKey,clock=()=>new Date(),sessionTtlMs=1800000,maxAttempts=5,rateWindowMs=900000}={}){
 const key=master(masterKey);if(!repo||typeof repo.transaction!=='function'||!Number.isSafeInteger(sessionTtlMs)||sessionTtlMs<1000||sessionTtlMs>28800000||!Number.isSafeInteger(maxAttempts)||maxAttempts<1||maxAttempts>20||!Number.isSafeInteger(rateWindowMs)||rateWindowMs<60000)throw Error('INVALID_ADMIN_CONFIG');
 // Unknown names get equivalent expensive verification; random inaccessible password, no static creds.
 const dummyHash=hashPassword(b64(randomBytes(32)));
 const audit=(tx,action,when,adminId=null)=>tx.audit({action,at:when,admin_id:adminId});
 return {
  /** @param {{username?:string,password?:string,otp?:string,clientKey?:string}} input */
  async login({username,password,otp,clientKey}={}){
   const name=norm(username),when=clock();if(typeof clientKey!=='string'||!clientKey||clientKey.length>256)return null;
   const bucket=Math.floor(when.getTime()/rateWindowMs),until=new Date((bucket+1)*rateWindowMs);
   const rate=await repo.transaction(async tx=>{const ip=await tx.rateLimit(keyed(key,`ip:${clientKey}:${bucket}`),maxAttempts,bucket,until),account=await tx.rateLimit(keyed(key,`account:${name??'invalid'}:${bucket}`),maxAttempts,bucket,until);if(!ip||!account)await audit(tx,'login_rate_limited',when);return ip&&account;});
   if(!rate)return null;
   const admin=name?await repo.transaction(tx=>tx.getAdmin(name)):null;
   const hash=admin?.password_hash??await dummyHash;
   // Invalid lengths still incur dummy derivation to avoid existence oracle.
   const pwOk=await verifyPassword(validPassword(password)?password:b64(randomBytes(32)),hash);
   let step=null;
   if(admin&&pwOk&&validPassword(password)&&admin.active&&knownRole(admin.role)){
    try{const seed=decryptTotpSeed(admin.totp_ciphertext,key,admin.id);try{step=matchedStep(seed,otp,when.getTime());}finally{seed.fill(0);}}catch{}
   }
   if(step===null){await repo.transaction(tx=>audit(tx,'login_denied',when,admin?.id??null));return null;}
   return repo.transaction(async tx=>{
    if(!await tx.consumeOtp(admin.id,step,admin.password_hash,admin.totp_ciphertext,admin.role)){await audit(tx,'login_denied',when,admin.id);return null;}
    const token=b64(randomBytes(32)),expiresAt=new Date(when.getTime()+sessionTtlMs);
    await tx.insertSession({token_hash:tokenHash(token),admin_id:admin.id,created_at:when,expires_at:expiresAt});await audit(tx,'login_success',when,admin.id);
    return {token,csrfToken:keyed(key,`csrf:${token}`),expiresAt,principal:principal(admin)};
   });
  },
  async authenticate(token){if(!validToken(token))return null;return principal(await repo.transaction(tx=>tx.getSession(tokenHash(token),clock())));},
  csrfForToken(token){return validToken(token)?keyed(key,`csrf:${token}`):null;},
  validCsrf(token,csrf){return validToken(token)&&typeof csrf==='string'&&/^[a-f0-9]{64}$/.test(csrf)&&timingSafeEqual(Buffer.from(csrf),Buffer.from(keyed(key,`csrf:${token}`)));},
  async logout(token){if(validToken(token))await repo.transaction(tx=>tx.deleteSession(tokenHash(token)));}
 };
}
