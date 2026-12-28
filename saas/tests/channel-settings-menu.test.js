import test from 'node:test';
import assert from 'node:assert/strict';
import {parseQuietWindow,channelSettingsPanel,channelSettingsText} from '../bot/channel-settings-menu.js';
import {channelSettingsZone,validChannelSettings} from '../core/channel-settings.js';
test('quiet hours accept Persian, Arabic and ASCII digits, but reject malformed time or injected fields',()=>{
 for(const s of ['۲۳:۰۰ ۰۸:۰۰','٢٣:٠٠ ٠٨:٠٠','23:00 08:00'])assert.deepEqual(parseQuietWindow(s),{quietStart:'23:00',quietEnd:'08:00'});
 assert.deepEqual(parseQuietWindow('00:00 00:00'),{quietStart:'00:00',quietEnd:'00:00'});
 for(const s of ['24:00 08:00','23:61 08:00','1:00 09:00','23:00 08:00 extra','23:00\n08:00','23:00 08:00\u202e',null])assert.equal(parseQuietWindow(s),null);
 for(const z of ['Asia/Tehran','Asia/Baghdad','UTC','America/Argentina/Buenos_Aires','Etc/GMT+3','+0330','+03:30'])assert.equal(channelSettingsZone(z),true);
 for(const z of ['invalid/zone','UTC\n','../../password','+29:00',null])assert.equal(channelSettingsZone(z),false);
});
test('channel settings panels distinguish paused, unverified and automatic state without exposing resume actions',()=>{
 const r={channelId:'-100123456',verified:true,paused:false,publicationMode:'automatic',timezone:'Asia/Tehran',quietStart:'00:00',quietEnd:'09:00',title:'Channel'};
 assert.equal(validChannelSettings(r),true);
 const b=(action,label)=>({action,label});
 for(const locale of ['fa','ckb','en','ar']){
  const s={locale,stage:'chDetail',chSelected:r};
  const page=channelSettingsPanel(s,b);
  assert.ok(page.extra.includes(channelSettingsText(s,'chAutomatic')));
  assert.deepEqual(page.a.flat().map(x=>x.action),['ch-zone','ch-quiet','ch-pause','ch-detail-refresh']);
  s.chSelected={...r,paused:true,verified:false};
  assert.deepEqual(channelSettingsPanel(s,b).a.flat().map(x=>x.action),['ch-detail-refresh']);
  s.chSelected={...r,verified:false};
  assert.deepEqual(channelSettingsPanel(s,b).a.flat().map(x=>x.action),['ch-pause','ch-detail-refresh']);
  for(const key of ['chList','chEmpty','chDetail','chZone','chQuiet','chZoneInput','chQuietInput','chPause','chPauseReview','chConfirmPause','chSaved','chStopped','chConflict'])assert.ok(channelSettingsText(s,key),key);
 }
});
