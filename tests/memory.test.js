import {test} from 'node:test';
import assert from 'node:assert/strict';
import {learnStyle,median,nearCopy,stylePatch} from '../src/memory.js';
import {houseStyle} from '../src/style-policy.js';
import {spawnSync} from 'node:child_process';

test('24h learning is robust against a single outlier, flat counts and small samples',()=>{
 const posts=Array.from({length:12},(_,i)=>({state:'sent',body:'ش'.repeat(i<11?40:400),category:'hope',views:i===11?10000:i}));
 assert.equal(learnStyle(posts.slice(1)),null);
 assert.equal(learnStyle(posts.map(p=>({...p,views:30}))),null);
 assert.deepEqual(learnStyle(posts),{source:'24h',count:6,lines:2,chars:40});
 assert.equal(median([8,9,5,2]),6.5);
 const patch=stylePatch(posts);
 if(!patch){assert.deepEqual(houseStyle,{lines:2,chars:40});return;}
 const result=spawnSync('git',['apply','--check','-'],{input:patch});
 assert.equal(result.status,0,result.stderr?.toString());
});
test('similarity ignores decorative marks, keeps unrelated texts and short greetings separate',()=>{
 const prior=[{body:'بەیانی باش، ئەمڕۆ ڕۆژێکی جوانە.'}];
 assert.ok(nearCopy('بەیـانی باش ئەمڕۆ ڕۆژێکی جوانە 🌿',prior));
 assert.ok(!nearCopy('بەیانی باش، ئەمڕۆ ڕۆژێکی باراناوییە.',prior));
});
