import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewDigest, matchesReviewedContent, autoExpiry} from '../queue/automatic-publication.js';
test('automatic proof hashes exact text and stable JSON, not normalized text',()=>{
 const body='Ａ  text',sources=[{id:'one',required:true}];const proof=reviewDigest(body,sources);
 assert.equal(matchesReviewedContent(proof,body,[{required:true,id:'one'}]),true);
 assert.equal(matchesReviewedContent(proof,'A  text',sources),false);
 assert.equal(matchesReviewedContent(proof,body+' ',sources),false);
 assert.equal(matchesReviewedContent(proof,body,[{id:'other',required:true}]),false);
 assert.equal(matchesReviewedContent(null,body,sources),false);
});
test('automatic slots have bounded expiry, never catch up hours later',()=>{
 const t=Date.parse('2026-12-27T18:00:00Z');
 assert.equal(autoExpiry(t,t+3600000),t+120000);
 assert.equal(autoExpiry(t,t+30000),t+30000);
 assert.equal(autoExpiry(t,t),null);
});
