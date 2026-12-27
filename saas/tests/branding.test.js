import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const web=name=>readFile(new URL('../web/'+name,import.meta.url),'utf8');
test('subscription and setup reuse editorial panel plane artwork and default light surface',async()=>{
 for(const page of ['index.html','setup.html']){
  const html=await web(page);
  assert.match(html,/<html[^>]+data-theme="light"/);
  assert.match(html,/M8 22q-2 1 0 2l9 3 16-12-13 14/);
  assert.match(html,/#b39fff/);
  assert.match(html,/#5946df/);
 }
 for(const cssfile of ['style.css','setup.css']){
  const css=await web(cssfile);assert.match(css,/#f4f6fb/);assert.match(css,/#6552df/);assert.match(css,/#101322/);assert.match(css,/Vazirmatn/);
 }
});
test('subscription rail matches legacy color, width, cards and main-panel link',async()=>{
 const css=await web('style.css'),html=await web('index.html');
 assert.match(css,/246px/);assert.match(css,/#1c203c/);assert.match(css,/#15182f/);assert.match(css,/border-radius:20px/);
 assert.match(html,/id="main-panel"[^>]+href="\/"[^>]+hidden/);
 const {canOpenMainPanel}=await import('../web/dashboard.js');
 assert.equal(canOpenMainPanel('customer'),false);
 assert.equal(canOpenMainPanel('finance_manager'),false);
 assert.equal(canOpenMainPanel('admin'),true);
 assert.equal(canOpenMainPanel('super_admin'),true);
});
test('shared theme preference matches legacy panel and account data is not persisted',async()=>{
 const {preferenceKey}=await import('../web/dashboard.js');
 assert.equal(preferenceKey('theme'),'sendpostTheme');
 assert.equal(preferenceKey('lang'),'sendpost_lang');
 assert.equal(preferenceKey('password'),null);
});
