
import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,api,normalizeDeliveryAnalytics,analyticsEndpoint} from '../web/dashboard.js';
const from=new Date(Date.now()-86400000).toISOString(),to=new Date().toISOString();
const sample={ok:true,scope:'confirmed_delivery_records',timezone:'UTC',from,to,totals:{sent:1,failed:0,uncertain:2,rateLimited:0,avgSentLatencyMs:null},byHour:[{hour:9,sent:1,failed:0,uncertain:2,rateLimited:0}],byKind:[{kind:'text',sent:1,failed:0,uncertain:2,rateLimited:0}],engagementAvailable:false};
test('analytics filter bounds, dates, actual fixed query names and GET only',async()=>{
 const endpoint=analyticsEndpoint({from,to,timezone:'Asia/Tehran',channelId:'-100111'});
 assert.match(endpoint,/^\/subscription\/api\/analytics\?/);assert.match(endpoint,/channelId=-100111/);
 await api(endpoint,{},async(url,opts)=>{assert.equal(url,endpoint);assert.equal(opts.method,'GET');return new Response('{}');});
 await assert.rejects(api(endpoint,{method:'POST'},()=>{throw Error('must not fetch')}));
 await assert.rejects(api(endpoint+'&tenantId=other',{},()=>{throw Error('must not fetch')}));
 for(const patch of [{channelId:'-100111&x'},{timezone:'invalid-zone'},{from:new Date(Date.now()-91*86400000).toISOString()},{to:from},{to:new Date(Date.now()+360000).toISOString()},{tenantId:'other'}])assert.throws(()=>analyticsEndpoint({from,to,timezone:'UTC',...patch}));
});
test('analytics uses confirmed delivery scope, exact real zero/missing, no engagement/raw data',()=>{
 const d=normalizeDeliveryAnalytics({...sample,views:123,reactions:4,rawBody:'never-show'});
 assert.equal(d.confirmed,true);assert.equal(d.totals.sent,1);assert.equal(d.totals.failed,0);assert.equal(d.totals.uncertain,2);assert.equal(d.totals.avgSentLatencyMs,null);assert.equal(Object.hasOwn(d,'views'),false);assert.equal(JSON.stringify(d).includes('never-show'),false);assert.equal(d.byHour.length,1);
 assert.equal(normalizeDeliveryAnalytics({...sample,scope:'engagement'}).confirmed,false);assert.equal(normalizeDeliveryAnalytics({...sample,engagementAvailable:true}).confirmed,false);
 const malformed=normalizeDeliveryAnalytics({...sample,totals:{sent:-1,failed:'0'},byHour:[{hour:24,sent:123},{hour:9,sent:0},{hour:9,sent:100}]});
 assert.equal(malformed.totals.sent,null);assert.equal(malformed.totals.failed,null);assert.equal(malformed.byHour.length,1);assert.equal(malformed.byHour[0].sent,0);assert.equal(malformed.byHour[0].failed,null);
});