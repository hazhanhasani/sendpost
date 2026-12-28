import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const web=name=>readFile(new URL('../web/'+name,import.meta.url),'utf8');
test('unverified startup never displays dashboard shell, login has separate centered layout',async()=>{
 const html=await web('index.html');
 assert.match(html,/<section id="public-login"[^>]+hidden[^>]*aria-labelledby="public-title"/);
 assert.match(html,/<div class="shell" id="shell" hidden>/);
 assert.match(html,/id="public-form"/);
 assert.match(html,/id="public-language"/);
 assert.match(html,/id="public-theme"/);
 assert.match(html,/href="#public-title"/);
 assert.match(html,/id="landscape"/);
 const css=await web('style.css');
 assert.match(css,/\.public-login\{[^}]*min-height:100dvh/);
 assert.match(css,/\.public-card\{[^}]*grid-template-columns:1fr 1\.05fr/);
 assert.match(css,/\.public-art\{[^}]*background:linear-gradient/);
});
test('public state is fail-closed and only 401 enables admin login form',async()=>{
 const {publicStateForStatus}=await import('../web/dashboard.js');
 assert.equal(publicStateForStatus(401),'signin');
 assert.equal(publicStateForStatus(403),'forbidden');
 assert.equal(publicStateForStatus(503),'unavailable');
 assert.equal(publicStateForStatus(undefined),'checking');
 assert.equal(publicStateForStatus(200),'unavailable');
});
test('native six-digit form constraints accept the same alphabets at login and enrollment',async()=>{
 const {otpInputPattern,normalizeOtp}=await import('../web/otp-input.js');
 const html=await web('setup.html'),match=html.match(/<input id="otp"[^>]+pattern="([^"]+)"/);
 assert.equal(match?.[1],otpInputPattern);
 assert.match(await web('dashboard.js'),/pattern:otpInputPattern/);
 const pattern=new RegExp('^(?:'+otpInputPattern+')$','u');
 for(const code of ['012345','۰۱۲۳۴۵','٠١٢٣٤٥','0۱٢3۴٥']){assert.ok(pattern.test(code));assert.equal(normalizeOtp(code),'012345');}
 for(const code of ['01234','01234x','۰۱۲۳۴۵۶','０１２３４５','0123 5']){assert.equal(pattern.test(code),false);assert.equal(normalizeOtp(code),null);}
});
test('shared localized code module is served at the same origin before authentication',async()=>{
 const {createServer}=await import('node:http'),{createHandler}=await import('../core/http.js');
 const server=createServer(createHandler({store:{},ready:async()=>{},redis:{}}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const result=await fetch('http://127.0.0.1:'+server.address().port+'/subscription/otp-input.js');
  assert.equal(result.status,200);assert.match(result.headers.get('content-type'),/^text\/javascript/);
  assert.equal(await result.text(),await web('otp-input.js'));
 }finally{await new Promise(resolve=>server.close(resolve));}
});
