import test from 'node:test';
import assert from 'node:assert/strict';
import {metricGroups} from '../web/dashboard.js';
test('receipt journal metrics are finance counts, not revenue or invented numbers',()=>{
 const data=[{key:'receipt_pending',value:'2'},{key:'receipt_review',value:'0'},{key:'receipt_applied',value:'1'},{key:'receipt_processing',value:'0'}];
 for(const locale of ['en','fa','ckb']){const groups=metricGroups(data,locale);assert.equal(groups.length,1);assert.equal(groups[0].key,'finance');assert.equal(groups[0].items.length,4);assert.deepEqual(groups[0].items.map(x=>x.value),['2','0','1','0']);assert.ok(groups[0].items.every(x=>x.label!==x.key));}
});
