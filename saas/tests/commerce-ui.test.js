import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,canMutate,mutationPayload,submitMutation,normalizeCredentialPayload,normalizePromotionPayload,metricGroups} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const credential={action:'configure',providerId:'freemodel',secret:'fixture-only-not-real',expectedRevision:0,confirmDedicated:true};
const promo={action:'create',code:'FIXTURE_01',kind:'coupon',discountType:'basis_points',discountValue:100,planId:'basic',startsAt:new Date(Date.now()+3600000).toISOString(),expiresAt:new Date(Date.now()+7200000).toISOString(),maxRedemptions:5,firstPurchaseOnly:false};
test('credential is owner-only and promotions financial roles only',()=>{
 for(const r of ['customer','administrator','content_moderator','support_agent','finance_manager']){assert.equal(canMutate('admin-provider-credential',auth(r)),false);assert.equal(getView(r,'admin-provider-credential'),undefined);}
 for(const r of ['customer','administrator','content_moderator','support_agent'])assert.equal(canMutate('admin-promotions',auth(r)),false);
 for(const r of ['super_admin','finance_manager'])assert.equal(canMutate('admin-promotions',auth(r)),true);
 assert.equal(canMutate('admin-provider-credential',auth('super_admin')),true);
});
test('dedicated credential validated and secrets never returned or rendered',async()=>{
 assert.deepEqual(mutationPayload('admin-provider-credential',credential),credential);
 for(const patch of [{confirmDedicated:false},{secret:'bad secret'},{expectedRevision:-1},{activate:true},{providerId:'other'}])assert.throws(()=>mutationPayload('admin-provider-credential',{...credential,...patch}));
 const revoke={action:'revoke',providerId:'freemodel',expectedRevision:2};
 assert.deepEqual(mutationPayload('admin-provider-credential',revoke),revoke);
 const payload=normalizeCredentialPayload({columns:[{key:'secret'}],items:[{...credential,revision:0,configured:false,state:'unconfigured',verification:credential.secret}]});
 assert.equal(payload.items[0].verification,null);assert.equal(JSON.stringify(payload).includes(credential.secret),false);
 const result=await submitMutation('admin-provider-credential',credential,auth('super_admin'),async(url,opts)=>{assert.equal(url,'/subscription/api/admin/provider-credential');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),credential);return new Response(JSON.stringify({ok:true,secret:credential.secret}));});
 assert.deepEqual(result,{ok:true});
});
test('promotion bounded explicit scope and expiry, referral first purchase',async()=>{
 assert.deepEqual(mutationPayload('admin-promotions',promo),promo);
 for(const patch of [{code:'bad'},{discountValue:10000},{maxRedemptions:0},{expiresAt:promo.startsAt},{kind:'referral'},{unknown:true},{eligibleTenantId:'../wrong'}])assert.throws(()=>mutationPayload('admin-promotions',{...promo,...patch}));
 const referral={...promo,kind:'referral',referrerTenantId:'tenant-fixture',firstPurchaseOnly:true};
 assert.deepEqual(mutationPayload('admin-promotions',referral),referral);
 assert.throws(()=>mutationPayload('admin-promotions',{...referral,firstPurchaseOnly:false}));
 const disabled={action:'disable',promotionId:'fixture-promo'};
 assert.deepEqual(mutationPayload('admin-promotions',disabled),disabled);
 const normalized=normalizePromotionPayload({items:[{promotionId:'fixture-promo',...promo,active:true,secret:'fixture-secret'}],columns:[{key:'secret'}]});
 assert.equal(JSON.stringify(normalized).includes('fixture-secret'),false);assert.equal(normalized.items[0].active,true);
 await submitMutation('admin-promotions',promo,auth('finance_manager'),async(url,opts)=>{assert.equal(url,'/subscription/api/admin/promotions');assert.deepEqual(JSON.parse(opts.body),promo);return new Response('{"ok":true}');});
});
test('metrics preserve reported units and values and omit missing metrics',()=>{
 const groups=metricGroups([{key:'revenue_today_xtr',value:42},{key:'ai_charged_microusd',value:123}], 'fa');
 assert.equal(groups[0].items[0].value,42);assert.match(groups[0].items[0].label,/XTR Stars/);
 assert.equal(groups[1].items[0].value,123);assert.match(groups[1].items[0].label,/microUSD/);assert.equal(groups.length,2);
});
test('source labels and public URL policy reject secrets and private invite paths',()=>{
 const s={channelId:'-100111',kind:'website',uri:'https://example.com/',permission:'pending'};
 for(const uri of ['https://example.com/?token=oops','https://example.com/#test','https://example.test/'])assert.throws(()=>mutationPayload('sources',{...s,uri}));
 assert.throws(()=>mutationPayload('sources',{...s,kind:'telegram',uri:'https://t.me/+invite'}));
 assert.deepEqual(mutationPayload('sources',{...s,kind:'telegram',uri:'@public_channel'}),{...s,kind:'telegram',uri:'@public_channel'});
 assert.deepEqual(mutationPayload('sources',{...s,kind:'file',uri:'Owner supplied material'}),{...s,kind:'file',uri:'Owner supplied material'});
});
