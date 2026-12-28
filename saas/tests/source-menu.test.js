import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceInput,displaySourceReference,sourcePanel,sourceText,validSourceOffset,clearSources} from '../bot/source-menu.js';
test('Telegram source references accept only supported public address forms and never reveal query credentials',()=>{
 assert.equal(sourceInput('website','https://news.example.org'),'https://news.example.org/');
 assert.equal(sourceInput('rss','https://news.example.org/feed.xml'),'https://news.example.org/feed.xml');
 assert.equal(sourceInput('api','https://news.example.org/feed.json'),'https://news.example.org/feed.json');
 assert.equal(sourceInput('telegram','@public_news'),'@public_news');
 assert.equal(sourceInput('telegram','https://t.me/public_news/123'),'https://t.me/public_news/123');
 for(const [kind,value] of [['telegram','https://t.me/+PrivateInvite'],['telegram','https://t.me/joinchat/private'],['rss','https://news.example.org/feed?x=1'],['website','https://user:pass@news.example.org/'],['website','https://127.0.0.1/'],['website','https://news.example.org/song.mp3'],['website','https://news.example.org/\u202eabc'],['file','song.mp3'],['website','https://news.example.org/\ud800']])assert.equal(sourceInput(kind,value),null,value);
 assert.equal(displaySourceReference('website','https://news.example.org/?subject=private'),'https://news.example.org/');
 assert.equal(displaySourceReference('website','https://news.example.org/?token=credential'),'');
 assert.equal(displaySourceReference('telegram','https://t.me/+private'),'');
});
test('source menu has localized labels, bounded pagination and does not offer stopping an already stopped source',()=>{
 const b=(action,label)=>({action,label});
 for(const locale of ['fa','ckb','en','ar']){
  const s={locale,stage:'srcList',sourceOffset:8,sourceHasNext:true,sourceOptions:[{sourceId:'src',channelId:'-100123456',title:'Channel',kind:'rss',reference:'https://news.example.org/',state:'pending'}]};
  const a=sourcePanel(s,b).a.flat();
  assert.ok(a.some(x=>x.action==='src-prev'));assert.ok(a.some(x=>x.action==='src-next'));
  for(const key of ['srcList','srcAdd','srcChannel','srcKind','srcInput','srcPreview','srcHint','srcSave','srcSaved','srcConflict','srcEmpty','srcDetail','srcUnavailable','srcRevoke','srcRevokeReview','srcConfirmRevoke','srcRevoked','pending','consented','approved','revoked','rejected','inactive'])assert.ok(sourceText(s,key),key);
  s.stage='srcDetail';s.sourceSelected={...s.sourceOptions[0],state:'revoked'};
  assert.deepEqual(sourcePanel(s,b).a,[]);
  clearSources(s);assert.equal(s.sourceSelected,undefined);assert.equal(s.sourceOptions,undefined);
 }
 for(const v of [-1,1,100,104,NaN])assert.equal(validSourceOffset(v),false);
 assert.equal(validSourceOffset(96),true);
});
test('source consent displays exact public reference and forbids credential evidence and public-reference Telegram consent',async()=>{
 const {sourceConsentEvidence,sourceConsentRights,sourceConsentSnapshot}=await import('../bot/source-menu.js');
 assert.equal(sourceConsentEvidence('  Publisher approval reference 123 '),'Publisher approval reference 123');
 for(const unsafe of ['','secret=fixture-secret','api_key=abcde','Bearer abcdefgh','https://user:pass@example.com/','https://example.com/?token=abc','a\u202eb','\ud800'])assert.equal(sourceConsentEvidence(unsafe),null);
 assert.ok(sourceConsentRights('rss').includes('public_reference'));
 assert.ok(!sourceConsentRights('telegram').includes('public_reference'));
 assert.equal(sourceConsentSnapshot({kind:'website',uri:'https://example.org/?q=abc',permission:'pending',enabled:false,revision:0}),null);
 assert.equal(sourceConsentSnapshot({kind:'telegram',uri:'https://t.me/+PrivateInvite',permission:'pending',enabled:false,revision:0}),null);
 const snapshot=sourceConsentSnapshot({kind:'rss',uri:'https://example.org/feed',permission:'approved',enabled:true,revision:2});
 assert.deepEqual(snapshot,{kind:'rss',uri:'https://example.org/feed',permission:'approved',enabled:true,revision:2});
 for(const locale of ['fa','ckb','en','ar']){
  const s={locale,stage:'srcDetail',sourceSelected:{sourceId:'src',channelId:'-100123456',title:'Channel',kind:'rss',reference:snapshot.uri,state:'approved',consentSnapshot:snapshot,rights:'license_verified',expiresAt:'2027-01-03T00:00:00.000Z',maxAgeHours:24}};
  assert.ok(sourcePanel(s,(action,label)=>({action,label})).a.flat().some(x=>x.action==='src-consent-start'));
  for(const key of ['srcConsentStart','srcRights','srcEvidence','srcDays','srcAge','srcConsentReview','srcConfirmConsent','srcConsentSaved','srcConsentWarning'])assert.ok(sourceText(s,key),key);
  s.sourceConsent={evidence:'Fixture',rights:'license_verified'};clearSources(s);assert.equal(s.sourceConsent,undefined);
 }
});
