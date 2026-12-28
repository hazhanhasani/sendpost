import test from 'node:test';
import assert from 'node:assert/strict';
import { viewsForRole, getView, normalizePayload, safeHref, api, telegramLogin, toCell, languageDirection, isValidLanguage } from '../web/dashboard.js';

test('customer navigation cannot resolve admin sections and unknown roles fail closed', () => {
  assert.ok(viewsForRole('Customer').some(v => v.id === 'channels'));
  assert.ok(viewsForRole('Channel Manager').some(v => v.id === 'drafts'));
  assert.equal(getView('Customer', 'admin-users'), undefined);
  assert.deepEqual(viewsForRole('guest'), []);
});
test('role menus grant only role-specific admin views', () => {
  assert.ok(getView('Super Admin','admin-providers'));
  assert.ok(getView('Finance Manager','admin-financial'));
  assert.equal(getView('Finance Manager','admin-providers'), undefined);
  assert.ok(getView('Support Agent','admin-support'));
  assert.equal(getView('Support Agent','admin-financial'), undefined);
});
test('all endpoints are static same-origin API paths', () => {
  for (const role of ['Customer','Super Admin','Finance Manager','Support Agent','Content Moderator']) {
    for (const view of viewsForRole(role)) assert.match(view.endpoint, /^\/subscription\/api\/(?:[a-z-]+\/)*[a-z-]+$/);
  }
  assert.equal(safeHref('javascript:alert(1)'), null);
  assert.equal(safeHref('//example.com'), null);
});
test('server metrics preserve real zero and missing fields remain missing', () => {
  const data = normalizePayload({metrics:[{ key:'posts',value:0 },{key:'missing',value:null}],columns:[{key:'name'}],items:[{name:'<script>alert(1)</script>',private:'not displayed'}]});
  assert.equal(data.metrics[0].value, 0);
  assert.equal(data.metrics[1].value, null);
  assert.equal(data.columns.length,1);
  assert.equal(toCell(data.items[0].name), '<script>alert(1)</script>');
  assert.equal(toCell(data.items[0].none), '—');
  assert.deepEqual(normalizePayload(null), {metrics:[],columns:[],items:[]});
});
test('language direction follows explicitly selected supported languages', () => {
  assert.equal(languageDirection('fa'),'rtl');
  assert.equal(languageDirection('ckb'),'rtl');
  assert.equal(languageDirection('en'),'ltr');
  assert.equal(isValidLanguage('xx'),false);
});
test('API fetch forwards same-origin credentials, never requests arbitrary URL', async () => {
  let n=0;
  const fetcher = async (url, opts) => {n++; assert.equal(url,'/subscription/api/session'); assert.equal(opts.credentials,'same-origin'); return new Response(JSON.stringify({user:{role:'Customer'}}),{status:200});};
  assert.equal((await api('/subscription/api/session',{},fetcher)).user.role,'Customer');
  await assert.rejects(api('https://outside.test/api',{},fetcher));
  assert.equal(n,1);
});
test('server unauthorized and not implemented statuses stay explicit',async () => {
  for(const s of [401,403,501,503]) {
    const fetcher=async()=>new Response('{}',{status:s});
    await assert.rejects(api('/subscription/api/dashboard',{},fetcher),e=>e.status===s);
  }
});
test('Telegram login sends signed initialization data only through fixed login route', async () => {
  let body;
  const fetcher = async (url,opts) => {assert.equal(url,'/subscription/api/auth/telegram');assert.equal(opts.method,'POST');body=JSON.parse(opts.body);return new Response('{}',{status:200})};
  await telegramLogin('query_id=x&hash=verified-by-server',fetcher);
  assert.deepEqual(body,{initData:'query_id=x&hash=verified-by-server'});
  await assert.rejects(telegramLogin('',fetcher));
});

test('backend admin role resolves to administrator but cannot mutate tenant records',()=>{
 assert.ok(getView('admin','admin-users'));
 assert.equal(getView('admin','channels'),undefined);
});
test('dashboard renders verified channel rows using only a fixed set of public columns',()=>{
 const result=normalizePayload({metrics:[{key:'channels',value:1}],channels:[{id:'-1001',title:'Real',verified:true,paused:true,publication_mode:'draft',time_zone:'Asia/Tehran',private_key:'never display'}]});
 assert.equal(result.items.length,1);
 assert.ok(result.columns.some(c=>c.key==='title'));
 assert.ok(!result.columns.some(c=>c.key==='private_key'));
});
test('authenticated customer mutation requires CSRF and rejects external routes and payload fields',async()=>{
 const {submitMutation}=await import('../web/dashboard.js');
 let calls=0;
 const creds={user:{role:'customer'},csrfToken:'test-token'};
 const fetcher=async(url,opts)=>{calls++;assert.equal(url,'/subscription/api/support');assert.equal(opts.headers['X-CSRF-Token'],'test-token');assert.deepEqual(JSON.parse(opts.body),{subject:'Help',text:'Question'});return new Response('{"ok":true}',{status:200})};
 await submitMutation('support',{subject:' Help ',text:'Question'},creds,fetcher);
 await assert.rejects(submitMutation('support',{subject:'Help',text:'Question',tenantId:'wrong'},creds,fetcher));
 await assert.rejects(submitMutation('support',{subject:'Help',text:'Question'},{user:{role:'admin'},csrfToken:'x'},fetcher));
 await assert.rejects(submitMutation('support',{subject:'Help',text:'Question'},{user:{role:'customer'}},fetcher));
 await assert.rejects(submitMutation('other',{subject:'Help',text:'Question'},creds,fetcher));
 assert.equal(calls,1);
});
test('channel settings reject automatic publishing and invalid time zone, sources stay pending',async()=>{
 const {mutationPayload}=await import('../web/dashboard.js');
 const channel={channelId:'-100123',paused:false,timezone:'Asia/Tehran',quietStart:'00:00',quietEnd:'09:00',publicationMode:'approval'};
 assert.deepEqual(mutationPayload('channels',channel),channel);
 for(const invalid of [{publicationMode:'automatic'},{quietEnd:'25:00'},{timezone:'broken'},{paused:'false'}])assert.throws(()=>mutationPayload('channels',{...channel,...invalid}));
 const source={channelId:'-100123',kind:'website',uri:'https://example.org/',permission:'pending'};
 assert.deepEqual(mutationPayload('sources',source),source);
 assert.throws(()=>mutationPayload('sources',{...source,permission:'granted'}));
 assert.throws(()=>mutationPayload('sources',{...source,uri:'javascript:alert(1)'}));
 assert.throws(()=>mutationPayload('drafts',{channelId:'bad',body:'Draft'}));
 assert.deepEqual(mutationPayload('settings',{locale:'ckb'}),{locale:'ckb'});
});
test('mutation only reports confirmed server success and no automatic retry',async()=>{
 const {submitMutation}=await import('../web/dashboard.js');let calls=0;
 const creds={user:{role:'customer'},csrfToken:'test-token'};
 await assert.rejects(submitMutation('support',{subject:'Help',text:'Question'},creds,async()=>{calls++;return new Response('{"ok":false}',{status:200})}));
 assert.equal(calls,1);
});
test('source validation follows server constraints, rejects nonpublic literals & oversized uri',async()=>{
 const {mutationPayload}=await import('../web/dashboard.js');
 const source={channelId:'-100123',kind:'website',uri:'https://example.org/',permission:'pending'};
 for(const uri of ['https://localhost','https://127.0.0.1/','https://host.local/','https://example.org:8080/','https://example.org/'+'x'.repeat(500)])assert.throws(()=>mutationPayload('sources',{...source,uri}));
 assert.throws(()=>mutationPayload('support',{subject:'bad\u0000control'}));
 assert.equal(mutationPayload('support',{subject:'x'.repeat(160),text:'Question'}).subject.length,160);
});
test('admin login sends only credentials to fixed endpoint; server must confirm',async()=>{
 const {adminLogin}=await import('../web/dashboard.js');
 const creds={username:'owner',password:'long-password',otp:'012345'};let calls=0;
 const fetcher=async(url,opts)=>{calls++;assert.equal(url,'/subscription/api/auth/admin');assert.equal(opts.credentials,'same-origin');assert.deepEqual(JSON.parse(opts.body),creds);return new Response('{"ok":true}',{status:200})};
 await adminLogin(creds,fetcher);
 await assert.rejects(adminLogin({...creds,otp:'invalid'},fetcher));
 assert.equal(calls,1);
 await assert.rejects(adminLogin(creds,async()=>new Response('{}',{status:401})),e=>e.status===401);
});
test('logout requires CSRF and confirmed server response',async()=>{
 const {logout}=await import('../web/dashboard.js');
 let calls=0;const fetcher=async(url,opts)=>{calls++;assert.equal(url,'/subscription/api/auth/logout');assert.equal(opts.headers['X-CSRF-Token'],'csrf');return new Response('{"ok":true}',{status:200})};
 await assert.rejects(logout({},fetcher));await logout({csrfToken:'csrf'},fetcher);assert.equal(calls,1);
});
test('admin code accepts Persian and Kurdish digits without altering password or weakening six-digit validation',async()=>{
 const {adminLogin}=await import('../web/dashboard.js');
 const creds={username:'owner',password:'رمز۱۲۳',otp:'012345'};let calls=0;
 const send=async(url,opts)=>{calls++;assert.equal(url,'/subscription/api/auth/admin');assert.deepEqual(JSON.parse(opts.body),creds);return new Response('{"ok":true}')};
 for(const otp of ['۰۱۲۳۴۵','٠١٢٣٤٥','0۱٢3۴٥'])await adminLogin({...creds,otp},send);
 for(const otp of ['۰۱۲۳۴','۰۱۲۳۴۵۶','۰۱۲۳۴۵\n','۰۱۲۳ ۵','０１２３４５','۰۱۲۳۴x'])await assert.rejects(adminLogin({...creds,otp},send));
 assert.equal(calls,3);
});
