import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHandler} from '../core/http.js';
import {createHmac} from 'node:crypto';

const origin='https://example.test',secret='s'.repeat(48),token='123456789:'+'a'.repeat(35);
async function withServer(fn,extra={}){
 const server=createServer(createHandler({store:{},redis:{},ready:async()=>{},sessionKey:secret,origin,...extra}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{return await fn('http://127.0.0.1:'+server.address().port)}finally{await new Promise(resolve=>server.close(resolve));}
}

test('dedicated Telegram Mini App delivers the official SDK before dashboard; standalone admin page does not load it',async()=>withServer(async base=>{
 const app=await fetch(base+'/subscription/miniapp/');assert.equal(app.status,200);
 const html=await app.text(),sdk=html.indexOf('https://telegram.org/js/telegram-web-app.js'),dashboard=html.indexOf('/subscription/dashboard.js');
 assert.ok(sdk>=0&&sdk<dashboard);
 assert.match(app.headers.get('content-security-policy'),/script-src 'self' https:\/\/telegram\.org\/js\/telegram-web-app\.js/);
 const web=await fetch(base+'/subscription/');assert.equal(web.status,200);
 assert.doesNotMatch(await web.text(),/https:\/\/telegram\.org\/js\/telegram-web-app\.js/);
 assert.doesNotMatch(web.headers.get('content-security-policy'),/script-src [^;]*telegram\.org/);
}));

test('failed Mini App login by an unregistered customer does not consume their signed proof',async()=>{
 let registered=false,claims=0;
 const proofs=new Set(),store={getCustomer:async()=>registered?{id:'42',role:'customer'}:null,query:async(sql,[id])=>{if(proofs.has(id))return {rowCount:0};proofs.add(id);claims++;return {rowCount:1}}};
 const redis={eval:async()=>1};
 const fields=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:42,first_name:'Fixture'})});
 const key=createHmac('sha256','WebAppData').update(token).digest();
 fields.set('hash',createHmac('sha256',key).update([...fields].map(x=>x.join('=')).join('\n')).digest('hex'));
 await withServer(async base=>{
  const login=()=>fetch(base+'/subscription/api/auth/telegram',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({initData:fields.toString()})});
  assert.equal((await login()).status,403);assert.equal(claims,0);
  registered=true;
  assert.equal((await login()).status,200);assert.equal(claims,1);
  assert.equal((await login()).status,409);
 },{store,redis,botToken:token});
});

test('legacy Telegram launch redirects to the dedicated route without moving signed proof into a query string; refresh remains Telegram-only',async()=>{
 const {telegramLaunch}=await import('../web/dashboard.js');
 const hash='#tgWebAppData='+encodeURIComponent('auth_date=1&hash=fixture')+'&tgWebAppVersion=10.1';
 assert.deepEqual(telegramLaunch({location:{pathname:'/subscription/',hash}}),{inside:true,proof:'auth_date=1&hash=fixture',redirect:'/subscription/miniapp/'+hash});
 assert.deepEqual(telegramLaunch({location:{pathname:'/subscription/miniapp/',hash:''}}),{inside:true,proof:null,redirect:null});
 assert.deepEqual(telegramLaunch({location:{pathname:'/subscription/',hash:''}}),{inside:false,proof:null,redirect:null});
 assert.deepEqual(telegramLaunch({location:{pathname:'/subscription/miniapp/',hash:''},Telegram:{WebApp:{initData:'fixture-only',initDataUnsafe:{id:99}}}}),{inside:true,proof:'fixture-only',redirect:null});
});

test('Mini App and standalone admin sessions coexist without privilege fallback or web checkout',async()=>{
 const proofs=new Set(),store={getCustomer:async()=>({id:'42',displayName:'Fixture',role:'customer',locale:'fa',tenantId:'tenant-fixture',tenantName:'Fixture'}),query:async(sql,[id])=>{if(proofs.has(id))return {rowCount:0};proofs.add(id);return {rowCount:1}}};
 const redis={eval:async()=>1,incr:async()=>1,expire:async()=>1};
 const adminAuth={authenticate:async()=>({username:'fixture-admin',role:'super_admin'}),csrfForToken:()=> 'admin-csrf'};
 const fields=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:42,first_name:'Fixture'})});
 const key=createHmac('sha256','WebAppData').update(token).digest();
 fields.set('hash',createHmac('sha256',key).update([...fields].map(x=>x.join('=')).join('\n')).digest('hex'));
 const adminCookie='__Host-sp_admin=fixture-admin-cookie',webCookie='__Host-sp_web=fixture-web-cookie',workspace='telegram';
 await withServer(async base=>{
  const api=base+'/subscription/api/',headers={'x-sendpost-workspace':workspace,cookie:adminCookie+'; '+webCookie};
  assert.equal((await fetch(api+'session',{headers})).status,401,'Mini App may not fall back to another workspace');
  const result=await fetch(api+'auth/telegram',{method:'POST',headers:{...headers,origin,'content-type':'application/json'},body:JSON.stringify({initData:fields.toString()})});
  assert.equal(result.status,200);const customerCookie=result.headers.get('set-cookie').split(';')[0];
  const allCookies=[adminCookie,webCookie,customerCookie].join('; ');
  const mini=await(await fetch(api+'session',{headers:{...headers,cookie:allCookies}})).json();assert.equal(mini.authMode,'telegram');assert.equal(mini.user.role,'customer');
  const admin=await(await fetch(api+'session',{headers:{cookie:allCookies}})).json();assert.equal(admin.user.role,'super_admin');
  assert.equal((await fetch(api+'admin/users',{headers:{...headers,cookie:allCookies}})).status,403);
  assert.equal((await fetch(api+'bluepal',{headers:{...headers,cookie:allCookies}})).status,403);
  const loggedOut=await fetch(api+'auth/logout',{method:'POST',headers:{...headers,cookie:allCookies,origin,'content-type':'application/json','x-csrf-token':mini.csrfToken},body:'{}'});
  assert.equal(loggedOut.status,200);assert.match(loggedOut.headers.get('set-cookie'),/^sp_session=;/);assert.doesNotMatch(loggedOut.headers.get('set-cookie'),/sp_admin/);
 },{store,redis,botToken:token,adminAuth});
});
