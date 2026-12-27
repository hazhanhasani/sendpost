import {createHmac,randomBytes} from 'node:crypto';

// Only the hash of the single-use code reaches Redis. Never include a code in a URL or session record.
const prefix='saas:account:';
const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
export function createAccountWeb({store,redis,key}){
 if(!key||key.length<32)throw Error('account_key_unavailable');
 const digest=(purpose,value)=>createHmac('sha256',key).update('account:'+purpose+'\0'+value).digest('hex');
 const slot=(type,value)=>prefix+type+':'+digest(type,value);
 async function customer(userId){
  if(!/^[1-9]\d{0,15}$/.test(userId)||Number(userId)>4503599627370495)return null;
  const u=await store.getCustomer(userId);
  return u?.role==='customer'&&u.id===userId?u:null;
 }
 return {
  async issue(userId){
   const u=await customer(userId);if(!u)return null;
   const code=randomBytes(16).toString('base64url');
   const method=slot('otp',code);
   await redis.set(method,JSON.stringify({userId,tenantId:u.tenantId}),{EX:180});
   await redis.set(slot('last',userId),method,{EX:180});
   return code;
  },
  async exchange(code){
   if(typeof code!=='string'||!/^[A-Za-z0-9_-]{22}$/.test(code))return null;
   const method=slot('otp',code);
   const encoded=await redis.getDel(method);if(!encoded)return null;
   const {userId,tenantId}=JSON.parse(encoded);
   if(await redis.get(slot('last',userId))!==method)return null;
   const u=await customer(userId);if(!u||tenantId!==u.tenantId)return null;
   const token=randomBytes(32).toString('base64url'),webUntil=new Date(Date.now()+3600000).toISOString();
   await store.query("INSERT INTO saas_audit(tenant_id,actor_id,action) VALUES($1,$2,'customer.web_login')",[tenantId,userId]);
   await redis.set(slot('session',token),JSON.stringify({userId,tenantId,webUntil}),{EX:3600});
   return token;
  },
  async session(token){
   if(!tokenPattern.test(token))return null;
   const data=await redis.get(slot('session',token));if(!data)return null;
   const s=JSON.parse(data);
   if(!(Date.parse(s.webUntil)>Date.now()))return null;
   return {...s,csrf:digest('csrf',token)};
  },
  async logout(token){if(tokenPattern.test(token))await redis.del(slot('session',token))}
 };
}
