import {createHmac,timingSafeEqual,randomBytes} from 'node:crypto';
const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string')return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)};
const hmac=(key,value)=>createHmac('sha256',key).update(value).digest('hex');
export function validateInitData(data,token,now=Math.floor(Date.now()/1000)){
  if(typeof data!=='string'||data.length>12000||!token)throw Error('invalid_init_data');
  const p=new URLSearchParams(data),keys=[...p.keys()];
  if(new Set(keys).size!==keys.length)throw Error('duplicate_init_field');
  const hash=p.get('hash');p.delete('hash');
  const checked=[...p].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+'='+v).join('\n');
  const secret=createHmac('sha256','WebAppData').update(token).digest();
  if(!equal(hash,hmac(secret,checked)))throw Error('invalid_signature');
  const date=Number(p.get('auth_date'));
  if(!Number.isSafeInteger(date)||date<now-600||date>now+30)throw Error('expired_init_data');
  const u=JSON.parse(p.get('user')||'null');
  if(!u||!Number.isSafeInteger(u.id)||u.id<=0||u.id>4503599627370495)throw Error('invalid_user');
  return {id:String(u.id),displayName:[u.first_name,u.last_name].filter(x=>typeof x==='string').join(' ').slice(0,200)};
}
export function createSession(userId,key,now=Math.floor(Date.now()/1000)){
  if(typeof key!=='string'||key.length<32||!/^\d+$/.test(userId)||Number(userId)>4503599627370495)throw Error('invalid_session_config');
  const body=Buffer.from(JSON.stringify({userId,iat:now,exp:now+86400,csrf:randomBytes(24).toString('hex')})).toString('base64url');
  return body+'.'+hmac(key,body);
}
export function readSession(s,key,now=Math.floor(Date.now()/1000)){
  if(!s||typeof s!=='string'||s.length>2048||!key||key.length<32)return null;
  try {const [body,signature,...extra]=s.split('.');if(extra.length||!equal(signature,hmac(key,body)))return null;const p=JSON.parse(Buffer.from(body,'base64url'));if(p.exp<=now||p.iat>now+30||!/^\d+$/.test(p.userId)||Number(p.userId)>4503599627370495||typeof p.csrf!=='string')return null;return p}catch{return null}
}
export const authorize=(user,tenant,roles)=>!!user&&user.tenantId===tenant&&roles.includes(user.role);
export function requireCsrf(expected,provided){if(!expected||!equal(expected,provided))throw Error('csrf_failed')}
