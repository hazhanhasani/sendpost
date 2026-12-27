import test from 'node:test';
import assert from 'node:assert/strict';
import {generateTotp,verifyPassword,decryptTotpSeed} from '../admin/auth.js';
import {createAdminEnrollment} from '../admin/enrollment.js';
const key=Buffer.alloc(32,7), seed='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', raw=Buffer.from('12345678901234567890'), now=Date.parse('2026-01-01T00:00:00Z'), password='long distinct password for tests';
function fixture(opts={}){
 const tokens=[],admins=[],audit=[],rates=new Map();let at=now;let tail=Promise.resolve();
 const repo={transaction(fn){const run=tail.then(()=>fn({
   lockAdmins:async()=>{},
   hasAdmins:async()=>admins.length>0,
   invalidateTokens:async when=>{for(const t of tokens)if(!t.consumed_at)t.consumed_at=when;},
   insertToken:async t=>tokens.push({...t}),
   findToken:async h=>tokens.find(t=>t.token_hash===h),
   rateLimit:async (h,limit)=>{const count=(rates.get(h)||0)+1;rates.set(h,count);return count<=limit;},
   insertAdmin:async a=>admins.push({...a}),
   consumeToken:async (h,when)=>{const t=tokens.find(x=>x.token_hash===h&&!x.consumed_at);if(!t)return false;t.consumed_at=when;return true;},
   audit:async a=>audit.push(a)
 }));tail=run.catch(()=>{});return run;}};
 return {service:createAdminEnrollment(repo,{masterKey:key,clock:()=>new Date(at),...opts}),tokens,admins,audit,at:t=>at=t,repo};
}
const input=(token,changes={})=>({token,username:'Owner',password,seed,otp:generateTotp(raw,now),clientKey:'trusted-client',...changes});
test('setup disabled by default without master key',()=>assert.throws(()=>createAdminEnrollment({},{})));
test('operator issues a random token with hash only; new token invalidates previous',async()=>{const {service,tokens}=fixture();const one=await service.issueToken(),two=await service.issueToken();assert.notEqual(one.token,two.token);assert.equal(one.token.length,43);assert.ok(!JSON.stringify(tokens).includes(one.token));assert.ok(!JSON.stringify(tokens).includes(two.token));assert.ok(tokens[0].consumed_at);assert.equal(await service.enroll(input(one.token)),null);});
test('expired tokens and wrong OTP denied without creating admin',async()=>{const {service,admins,at}=fixture({ttlMs:60000});const issued=await service.issueToken();assert.equal(await service.enroll(input(issued.token,{otp:'000000'})),null);assert.equal(admins.length,0);at(now+61000);assert.equal(await service.enroll(input(issued.token,{otp:generateTotp(raw,now+61000)})),null);});
test('successful setup encrypts seed, hashes password, consumes OTP and token; replay denied',async()=>{const {service,tokens,admins,audit}=fixture();const issue=await service.issueToken(),r=await service.enroll(input(issue.token));assert.ok(r.adminId);assert.equal(admins.length,1);const a=admins[0];assert.equal(a.username,'owner');assert.equal(a.role,'super_admin');assert.equal(a.last_totp_step,Math.floor(now/30000));assert.equal(await verifyPassword(password,a.password_hash),true);assert.deepEqual(decryptTotpSeed(a.totp_ciphertext,key,a.id),raw);assert.ok(tokens[0].consumed_at);assert.equal(await service.enroll(input(issue.token)),null);assert.equal(await service.issueToken(),null);assert.ok(!JSON.stringify({admins,audit}).includes(password));assert.ok(!JSON.stringify({admins,audit}).includes(seed));});
test('concurrent enrollment only admits one administrator',async()=>{const {service,admins}=fixture();const issue=await service.issueToken();const results=await Promise.all([service.enroll(input(issue.token)),service.enroll(input(issue.token,{username:'Other'}))]);assert.equal(results.filter(Boolean).length,1);assert.equal(admins.length,1);});
test('existing CLI bootstrap blocks issuance and outstanding enrollment token',async()=>{const {service,admins}=fixture();const issue=await service.issueToken();admins.push({id:'cli-bootstrap'});assert.equal(await service.enroll(input(issue.token)),null);assert.equal(await service.issueToken(),null);assert.equal(admins.length,1);});
test('invalid attempts are rate limited even with valid setup token',async()=>{const {service,admins}=fixture({maxAttempts:1});const issue=await service.issueToken();assert.equal(await service.enroll(input(issue.token,{otp:'000000'})),null);assert.equal(await service.enroll(input(issue.token)),null);assert.equal(admins.length,0);});
