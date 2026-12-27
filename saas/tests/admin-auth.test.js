import test from 'node:test';
import assert from 'node:assert/strict';
import {hashPassword,verifyPassword,encryptTotpSeed,decryptTotpSeed,generateTotp,createAdminAuth,canAdmin} from '../admin/auth.js';
const key=Buffer.alloc(32,7),seed=Buffer.from('12345678901234567890'),now=Date.parse('2026-01-01T00:00:00Z');
const password='example correct horse battery staple';
const pwHash=await hashPassword(password);
function fixture(opts={}){
 const admin={id:'admin1',username:'owner',role:'super_admin',active:true,password_hash:pwHash,totp_ciphertext:encryptTotpSeed(seed,key,'admin1'),last_totp_step:-1};
 const sessions=new Map(),audits=[],rates=new Map();let at=now;
 const repo={async transaction(fn){return fn({
  rateLimit:async(k,limit)=>{const count=(rates.get(k)||0)+1;rates.set(k,count);return count<=limit;},
  getAdmin:async name=>name===admin.username?admin:null,
  consumeOtp:async(id,step)=>id===admin.id&&admin.active&&step>admin.last_totp_step?(admin.last_totp_step=step,true):false,
  insertSession:async s=>sessions.set(s.token_hash,s),
  getSession:async (h,when)=>{const s=sessions.get(h);return s&&s.expires_at>when&&admin.active?{...s,role:admin.role,username:admin.username}:null;},
  deleteSession:async h=>sessions.delete(h),
  audit:async row=>audits.push(row)
 });}};
 return {service:createAdminAuth(repo,{masterKey:key,clock:()=>new Date(at),...opts}),admin,sessions,audits,setTime:t=>at=t};
}
const input=(changes={})=>({username:'owner',password,otp:generateTotp(seed,now),clientKey:'trusted-client',...changes});
test('password salted and wrong password denied',async()=>{assert.notEqual(pwHash,await hashPassword(password));assert.equal(await verifyPassword(password,pwHash),true);assert.equal(await verifyPassword('wrong',pwHash),false);assert.equal(await verifyPassword(password,'bad'),false);});
test('RFC6238 SHA1 59 seconds 6 digits; encryption binds admin id',()=>{assert.equal(generateTotp(seed,59000),'287082');const cipher=encryptTotpSeed(seed,key,'admin1');assert.notEqual(cipher,encryptTotpSeed(seed,key,'admin1'));assert.deepEqual(decryptTotpSeed(cipher,key,'admin1'),seed);assert.throws(()=>decryptTotpSeed(cipher,key,'other'));});
test('require master key and trust only known admin role',()=>{assert.throws(()=>createAdminAuth({},{}));assert.equal(canAdmin({role:'customer'},'billing.write'),false);assert.equal(canAdmin({role:'super_admin'},'arbitrary'),false);assert.equal(canAdmin({role:'finance_manager'},'billing.write'),false);});
test('wrong password or wrong OTP grants no session and no secret audit',async()=>{const {service,sessions,audits}=fixture();assert.equal(await service.login(input({password:'wrong'})),null);assert.equal(await service.login(input({otp:'000000'})),null);assert.equal(sessions.size,0);assert.ok(!JSON.stringify(audits).includes(password));assert.ok(!JSON.stringify(audits).includes('000000'));});
test('valid MFA issues opaque token; replay denied; tampered token denied',async()=>{const {service,sessions}=fixture();const result=await service.login(input());assert.ok(result.token);assert.equal((await service.authenticate(result.token)).role,'super_admin');assert.equal(await service.login(input()),null);assert.equal(await service.authenticate(result.token+'a'),null);assert.ok(!sessions.has(result.token));});
test('session expiry, role change and disabling enforced per request',async()=>{const {service,admin,setTime}=fixture({sessionTtlMs:60000});const result=await service.login(input());admin.role='finance_manager';assert.equal((await service.authenticate(result.token)).role,'finance_manager');admin.active=false;assert.equal(await service.authenticate(result.token),null);admin.active=true;setTime(now+61000);assert.equal(await service.authenticate(result.token),null);});
test('unknown/admin-disabled/unsupported role never gains access',async()=>{const {service,admin}=fixture();assert.equal(await service.login(input({username:'nobody'})),null);admin.active=false;assert.equal(await service.login(input()),null);admin.active=true;admin.role='customer';assert.equal(await service.login(input()),null);});
test('login rate limit blocks valid OTP after failed attempt',async()=>{const {service}=fixture({maxAttempts:1});assert.equal(await service.login(input({password:'wrong'})),null);assert.equal(await service.login(input()),null);});
test('logout revokes session',async()=>{const {service}=fixture();const result=await service.login(input());await service.logout(result.token);assert.equal(await service.authenticate(result.token),null);});
test('OTP outside allowed 30-second drift denied',async()=>{const {service}=fixture();assert.equal(await service.login(input({otp:generateTotp(seed,now-90000)})),null);});
test('verified finance principal has scoped billing rights but cannot administer accounts or system',async()=>{const {service,admin}=fixture();admin.role='finance_manager';const login=await service.login(input());const verified=await service.authenticate(login.token);assert.equal(canAdmin(verified,'billing.write'),true);assert.equal(canAdmin(verified,'admins.write'),false);assert.equal(canAdmin(verified,'system.write'),false);assert.equal(canAdmin({...verified},'billing.write'),false);});
test('CSRF proof is session-bound',async()=>{const {service}=fixture();const login=await service.login(input());assert.equal(service.validCsrf(login.token,login.csrfToken),true);assert.equal(service.validCsrf(login.token,'0'.repeat(64)),false);assert.equal(service.validCsrf('a'.repeat(43),login.csrfToken),false);});
