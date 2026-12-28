import test from 'node:test';
import assert from 'node:assert/strict';
import { base32, generateSeed, consumeToken, enrollmentPayload, enroll } from '../web/setup.js';
const token='A'.repeat(43), seed='A'.repeat(32);
const input={token,username:'owner',password:'long-secure-password',confirmation:'long-secure-password',seed,otp:'012345'};
test('RFC 4648 base32 encoding and cryptographic seed length',()=>{
 assert.equal(base32(new TextEncoder().encode('foobar')),'MZXW6YTBOI');
 let calls=0;
 const actual=generateSeed({getRandomValues(bytes){calls++;assert.equal(bytes.length,20);bytes.fill(255);return bytes;}});
 assert.equal(actual,'7'.repeat(32));assert.equal(calls,1);
 assert.throws(()=>generateSeed({}));
});
test('token only comes from one exact URL fragment, cleared synchronously',()=>{
 let called=0;
 const h={replaceState(state,title,path){called++;assert.equal(path,'/subscription/setup/');assert.equal(state,null);}};
 assert.equal(consumeToken({hash:'#token='+token,search:'',pathname:'/subscription/setup/'},h),token);
 assert.equal(consumeToken({hash:'',search:'?token='+token,pathname:'/subscription/setup/'},h),null);
 assert.equal(consumeToken({hash:'#token='+token+'&token='+token,search:'',pathname:'/subscription/setup/'},h),null);
 assert.equal(consumeToken({hash:'#token='+token,search:'?another=value',pathname:'/subscription/setup/'},h),null);
 assert.equal(called,4);
 assert.equal(consumeToken({hash:'#token='+token,search:'',pathname:'/subscription/setup/'},{replaceState(){throw Error('blocked')}}),null);
});
test('payload includes valid fields only; confirmation never transmitted',()=>{
 const {confirmation,...expected}=input;
 assert.deepEqual(enrollmentPayload(input),expected);
 for(const bad of [{token:'short'},{username:'owner@example'},{password:'short',confirmation:'short'},{confirmation:'wrong'},{seed:'A'.repeat(31)},{otp:'34567'},{otp:'abcdef'},{tenantId:'other'},{password:'é'.repeat(513),confirmation:'é'.repeat(513)}])assert.throws(()=>enrollmentPayload({...input,...bad}));
});
test('enrollment uses fixed same-origin POST; no credential in URL; confirmed response required',async()=>{
 let called=0;
 const transport=async(url,opts)=>{called++;assert.equal(url,'/subscription/api/auth/enroll');assert.equal(opts.credentials,'same-origin');assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.method,'POST');assert.deepEqual(JSON.parse(opts.body),enrollmentPayload(input));return new Response('{"ok":true}',{status:200});};
 assert.deepEqual(await enroll(input,transport),{ok:true});assert.equal(called,1);
 await assert.rejects(enroll({...input,otp:'no'},transport));assert.equal(called,1);
 await assert.rejects(enroll(input,async()=>new Response('{"ok":false}',{status:200})));
 await assert.rejects(enroll(input,async()=>new Response('{}',{status:410})),e=>e.status===410);
});
test('enrollment accepts Persian and Kurdish codes as the same six digits',()=>{
 for(const otp of ['۰۱۲۳۴۵','٠١٢٣٤٥','0۱٢3۴٥'])assert.equal(enrollmentPayload({...input,otp}).otp,'012345');
 for(const otp of ['۰۱۲۳۴','۰۱۲۳۴۵۶','۰۱۲۳۴۵\n','۰۱۲۳ ۵','０１２３４５'])assert.throws(()=>enrollmentPayload({...input,otp}));
});
