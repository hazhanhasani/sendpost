import test from 'node:test';
import assert from 'node:assert/strict';
import {clipUtf16,validManualBody,validManualOffset,manualDraftPanel,manualText,openManualDrafts,handleManualDraftAction} from '../bot/manual-draft-menu.js';
const r={postId:'a',channelId:'-1001',title:'Channel',body:'first '+('🌿'.repeat(1400))+' end'};
const button=(action,label)=>({action,label});
test('Unicode clipping and exact manual draft text preserve emoji boundaries',()=>{
 assert.equal(clipUtf16('ab🌿z',3),'ab');assert.equal(clipUtf16('ab🌿z',4),'ab🌿');
 assert.equal(validManualBody(r.body),true);
 assert.equal(validManualBody('broken\ud83c'),false);
 assert.equal(validManualBody('unsafe\u202e'),false);
 const first=manualDraftPanel({locale:'fa',stage:'manualReview',manualSelected:r,manualTextPage:0},button);
 const second=manualDraftPanel({locale:'fa',stage:'manualReview',manualSelected:r,manualTextPage:1},button);
 assert.match(first.extra,/first/);assert.match(second.extra,/ end$/);
 assert.ok(!/[\uD800-\uDFFF]/u.test(first.extra));assert.ok(!/[\uD800-\uDFFF]/u.test(second.extra));
 assert.ok(first.a.flat().some(x=>x.action==='manual-next-text'));
});
test('manual draft UI works in all four languages and paginates without leaking raw IDs into callbacks',async()=>{
 const items=Array.from({length:8},(_,i)=>({...r,postId:'p'+i,preview:'snippet',body:undefined}));
 const seen=[],store={manualDraftPage:async(id,offset)=>{seen.push([id,offset]);return {items,hasNext:offset===0}},manualDraftReview:async()=>r,mutateManualDraft:async()=>{throw Error('must not write')}};
 for(const locale of ['fa','ckb','ar','en']){
  const s={locale};await openManualDrafts(s,store,'42');const panel=manualDraftPanel(s,button);
  assert.equal(panel.a.flat().filter(x=>x.action.startsWith('manual-review:')).length,8);
  assert.ok(panel.a.flat().some(x=>x.action==='manual-next'));assert.notEqual(manualText(s,'manualList'),'manualList');
  await handleManualDraftAction({s,store,id:'42',action:'manual-next'});
  assert.equal(s.manualOffset,8);assert.ok(!manualDraftPanel(s,button).a.flat().some(x=>x.action==='manual-next'));
  await handleManualDraftAction({s,store,id:'42',action:'manual-review:0'});
  assert.equal(s.stage,'manualList'); // returned different post id, no editor opens
 }
 assert.equal(validManualOffset(97),false);
});
