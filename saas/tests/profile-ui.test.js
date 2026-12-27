import test from 'node:test';
import assert from 'node:assert/strict';
import {mutationPayload,submitMutation,canMutate} from '../web/dashboard.js';
const profile={language:'ckb',topic:'شیعر',style:'ادبی',tone:'خۆشەویستی',minChars:20,maxChars:200,emojiPolicy:'minimal',emojis:['🌿'],hashtags:['#شیعر'],signature:'ئاوێنەی ژیان',types:['text','image'],restrictions:['No direct copying']};
const input={channelId:'-100111',expectedRevision:3,profile};
const normalized={...input,profile:{...profile,hashtags:['شیعر']}};
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
test('profile editor is tenant-customer scoped and only posts explicit revision + profile fields',async()=>{
 assert.equal(canMutate('profiles',auth('customer')),true);assert.equal(canMutate('profiles',auth('channel_manager')),true);assert.equal(canMutate('profiles',auth('super_admin')),false);
 assert.deepEqual(mutationPayload('profiles',input),normalized);
 await submitMutation('profiles',input,auth('customer'),async(url,opts)=>{assert.equal(url,'/subscription/api/profiles');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),normalized);return new Response('{"ok":true}',{status:200})});
 assert.throws(()=>mutationPayload('profiles',{...input,tenantId:'other'}));
});
test('profile rejects invalid revision, size, language, unknown types, and non-emoji lists',()=>{
 for(const bad of [{expectedRevision:-1},{expectedRevision:1.5},{channelId:'wrong'}])assert.throws(()=>mutationPayload('profiles',{...input,...bad}));
 for(const patch of [{language:'bad lang'},{minChars:201},{maxChars:3001},{emojiPolicy:'other'},{emojiPolicy:'none'},{emojis:['hello']},{types:['unknown']},{hashtags:['#bad tag']},{restrictions:Array(11).fill('one')},{signature:'x'.repeat(161)},{signature:'https://example.test'},{admin:true}])assert.throws(()=>mutationPayload('profiles',{...input,profile:{...profile,...patch}}));
});
test('profile editor choices use only complete actual row revisions and plan limits',async()=>{
 const {profileChoices,validateProfileLimits}=await import('../web/dashboard.js');
 const rows=[{channelId:'-100111',title:'Real',revision:3,profile,limits:{postTypes:['text','image'],maxChars:200}},{id:'-100222',title:'Incomplete',profile},{channelId:'-100333',revision:0,profile:null,limits:{postTypes:['text'],maxChars:100}}];
 const choices=profileChoices({items:rows});assert.equal(choices.length,2);assert.equal(choices[0].revision,3);assert.equal(choices[1].profile,null);
 assert.equal(validateProfileLimits(profile,choices[0].limits),true);assert.equal(validateProfileLimits({...profile,maxChars:201},choices[0].limits),false);assert.equal(validateProfileLimits({...profile,types:['audio']},choices[0].limits),false);
});
