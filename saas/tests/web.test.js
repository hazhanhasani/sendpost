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
