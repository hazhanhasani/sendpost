import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceSampleText,sourceSampleDate,sourceSampleGrant,sourceSampleRequest,sampleText} from '../bot/source-sample-menu.js';

const now=Date.parse('2026-12-28T15:00:30.000Z');
const grant={kind:'telegram',uri:'@source_fixture',rights:'owner_provided',revision:4,expiresAt:'2026-12-30T00:00:00.000Z',maxAgeHours:24};
const selected={channelId:'-1001234',sourceId:'source1',state:'approved',kind:grant.kind,reference:grant.uri,sampleGrant:grant};
const draft={text:'Licensed sample 🌿',attribution:'Original creator',publishedAt:'2026-12-28T14:59:00.000Z'};
test('text samples accept only bounded plain content, excluding obvious secret-bearing or markup inputs',()=>{
 assert.equal(sourceSampleText('  typed\n sample 🌿  '),'typed sample 🌿');
 for(const bad of ['','<script>unsafe</script>','&#60;script&#62;','token=private','https://example.test/?api_key=secret','https://user:pass@example.test/','\uD800','\u202e','x'.repeat(1201)])assert.equal(sourceSampleText(bad),null);
 assert.equal(sourceSampleText('x'.repeat(201),200),null);
});
test('UTC minute input is exact, localized and fresh without substituting current time',()=>{
 assert.equal(sourceSampleDate('۲۰۲۶-۱۲-۲۸ ۱۴:۵۹',24,now),draft.publishedAt);
 for(const bad of ['2026-02-30 14:59','2026-12-28 24:00','2026-12-28 15:01','2026-12-27 14:59','2026-12-28T14:59','now'])assert.equal(sourceSampleDate(bad,24,now),null);
});
test('sample grant rejects network sources, stale rights and changed references',()=>{
 assert.deepEqual(sourceSampleGrant({...grant,enabled:true,state:'approved'},now),grant);
 for(const patch of [{enabled:false},{state:'pending'},{rights:'public_reference'},{kind:'website',uri:'https://example.org/'},{uri:'https://t.me/+private'},{expiresAt:'2026-12-28T14:00:00Z'}])assert.equal(sourceSampleGrant({...grant,enabled:true,state:'approved',...patch},now),null);
 for(const kind of ['file','custom'])assert.equal(sourceSampleGrant({...grant,kind,uri:'My own material',enabled:true,state:'approved'},now).kind,kind);
 const request=sourceSampleRequest(selected,draft,now);
 assert.deepEqual(request,{channelId:selected.channelId,sourceId:selected.sourceId,...draft,contentType:'text/plain',expectedRevision:4,expectedGrant:grant,requireSubscription:true,requireFresh:true});
 for(const change of [{reference:'@different'},{state:'inactive'},{channelId:'abc'},{kind:'website'}])assert.equal(sourceSampleRequest({...selected,...change},draft,now),null);
 assert.equal(sourceSampleRequest(selected,{...draft,attribution:''},now),null);
 assert.equal(sourceSampleRequest(selected,{...draft,publishedAt:'2026-12-27T14:00:00.000Z'},now),null);
 for(const locale of ['fa','ckb','en','ar'])for(const k of ['srcSampleStart','srcSampleText','srcSampleDate','srcSampleCredit','srcSampleReview','srcSampleConfirm','srcSampleHint','srcSampleSaved','srcSampleDuplicate','srcSampleFull'])assert.ok(sampleText({locale},k));
});
