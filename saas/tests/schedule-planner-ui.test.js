
import test from 'node:test';
import assert from 'node:assert/strict';
import {getView,api,canMutate,mutationPayload,submitMutation,normalizeScheduleConfigs,normalizeSchedulePreview,schedulePreviewEndpoint,plannerBounds,fetchSchedulePreview,normalizePlanningRuntime} from '../web/dashboard.js';
const auth=role=>({user:{role},csrfToken:'fixture-csrf'});
const config={channelId:'-100111',cadence:3,jitterMinutes:0,enabled:false,expectedRevision:0,quotaTimezone:'Asia/Tehran'};
const day='2026-12-28',slot={id:'a'.repeat(64),channelId:'-100111',localDay:day,wallTime:'10:00',scheduledAt:day+'T06:30:00.000Z',timezone:'Asia/Tehran',revision:1,quietStart:'00:00',quietEnd:'09:00'};
const preview={ok:true,day,quotaTimezone:'Asia/Tehran',subscriptionId:'fixture-subscription',quotaCap:3,usedCount:2,snapshotHash:'b'.repeat(64),slots:[slot]};
test('planner scoped by role, admin mutations exact role and tenant',()=>{
 for(const r of ['super_admin','administrator'])assert.equal(canMutate('admin-schedule-config',auth(r)),true);
 for(const r of ['customer','channel_manager','support_agent','finance_manager','content_moderator'])assert.equal(canMutate('admin-schedule-config',auth(r)),false);
 for(const r of ['customer','channel_manager'])assert.equal(canMutate('schedule-config',auth(r)),true);
 assert.equal(getView('customer','admin-schedule-config'),undefined);
});
test('planner config exact fields, explicit pinned timezone and bounded cadence/jitter/revision',async()=>{
 assert.deepEqual(mutationPayload('schedule-config',config),config);
 for(const patch of [{cadence:0},{cadence:101},{jitterMinutes:121},{enabled:'true'},{expectedRevision:-1},{quotaTimezone:'invalid-zone'},{tenantId:'other'},{automatic:true}])assert.throws(()=>mutationPayload('schedule-config',{...config,...patch}));
 const adminConfig={tenantId:'tenant-fixture',...config};await submitMutation('admin-schedule-config',adminConfig,auth('administrator'),async(url,opts)=>{assert.equal(url,'/subscription/api/admin/schedule-config');assert.equal(opts.headers['X-CSRF-Token'],'fixture-csrf');assert.deepEqual(JSON.parse(opts.body),adminConfig);return new Response('{"ok":true}');});
});
test('explicit preview day validated and scoped GET only, quota day bounds zone-aware',async()=>{
 assert.equal(schedulePreviewEndpoint(day),'/subscription/api/schedule-preview?day='+day);
 assert.equal(schedulePreviewEndpoint(day,true,'tenant-fixture'),'/subscription/api/admin/schedule-preview?day='+day+'&tenantId=tenant-fixture');
 assert.throws(()=>schedulePreviewEndpoint('2026-02-31'));assert.throws(()=>schedulePreviewEndpoint(day,false,'tenant-fixture'));
 assert.deepEqual(plannerBounds('Asia/Tehran',Date.parse('2026-12-27T22:00:00Z')),{min:'2026-12-28',max:'2027-01-28'});
 const result=await fetchSchedulePreview(day,auth('customer'),false,null,async(url,opts)=>{assert.equal(url,schedulePreviewEndpoint(day));assert.equal(opts.method,'GET');return new Response(JSON.stringify(preview));});assert.equal(result.confirmed,true);
 await assert.rejects(api(schedulePreviewEndpoint(day),{method:'POST'},()=>{throw Error('must not fetch')}));
 await assert.rejects(api(schedulePreviewEndpoint(day)+'&tenantId=other',{},()=>{throw Error('must not fetch')}));
});
test('preview never invents slots or quota; bad/over-cap/missing proposals fail closed',()=>{
 assert.equal(normalizeSchedulePreview(preview).slots.length,1);
 assert.equal(normalizeSchedulePreview({...preview,usedCount:3}).confirmed,false);
 assert.equal(normalizeSchedulePreview({...preview,slots:[{...slot,wallTime:'invalid'}]}).confirmed,false);
 assert.equal(normalizeSchedulePreview({ok:false,code:'schedule_not_configured'}).confirmed,false);
 assert.equal(normalizeSchedulePreview({...preview,slots:[]}).slots.length,0);
 const row=normalizeScheduleConfigs({items:[{channelId:'-100111',verified:true,configured:false,revision:0,enabled:false,cadence:null,jitterMinutes:null,quotaTimezone:null,secret:'never-show'}],planningEnabled:false}).items[0];assert.equal(row.revision,0);assert.equal(row.cadence,null);assert.equal(JSON.stringify(row).includes('never-show'),false);
});
test('owner-only runtime view reports proposals, rejects fabricated state, and exposes persisted history honestly',()=>{
 assert.ok(getView('super_admin','admin-schedule-runtime'));for(const role of ['administrator','customer','channel_manager','finance_manager'])assert.equal(getView(role,'admin-schedule-runtime'),undefined);
 const row={ok:true,proposalOnly:true,enabled:true,runtimeConfigured:true,flagEnabled:true,maintenance:false,revision:1,lastBatchAt:'2026-12-27T00:00:00.000Z'};
 assert.equal(normalizePlanningRuntime(row).enabled,true);assert.equal(normalizePlanningRuntime({...row,maintenance:true}),null);assert.equal(normalizePlanningRuntime({...row,proposalOnly:false}),null);
 assert.equal(normalizeScheduleConfigs({items:[],planningEnabled:true}).planningEnabled,true);
 assert.deepEqual(normalizeSchedulePreview({...preview,persistedPlan:{matchesPreview:false,plannedCount:3,createdAt:row.lastBatchAt}}).persistedPlan,{matchesPreview:false,plannedCount:3,createdAt:row.lastBatchAt});
});

test('scheduled draft controls distinguish customer opt-in from owner admission; no anonymous view',()=>{
 assert.ok(getView('customer','scheduled-drafts'));assert.equal(getView('channel_manager','scheduled-drafts'),undefined);assert.equal(getView('administrator','scheduled-drafts'),undefined);
 assert.ok(getView('super_admin','admin-scheduled-drafts'));assert.equal(getView('administrator','admin-scheduled-drafts'),undefined);assert.equal(getView('customer','admin-scheduled-drafts'),undefined);
});
