import test from 'node:test';
import assert from 'node:assert/strict';
import {createNotificationService} from '../notifications/service.js';
const now=new Date('2026-01-03T00:00:00Z'),owner={tenantId:'t1',actorId:'1000'},manager={tenantId:'t1',actorId:'1001'},other={tenantId:'t2',actorId:'2000'};
const sub='10000000-0000-4000-8000-000000000001',order='20000000-0000-4000-8000-000000000001',support='30000000-0000-4000-8000-000000000001';
function fixture(opts={}){
 const tenants=['t1','t2'],members=[{tenant:'t1',id:'1000',role:'customer',active:true},{tenant:'t1',id:'1001',role:'channel_manager',active:true},{tenant:'t2',id:'2000',role:'customer',active:true}],prefs=new Map(),notices=[{tenant_id:'t1',recipient_id:'1001',id:support,kind:'support_reply',target_id:'ticket1',details:{},created_at:now,read_at:null,dedup_key:null}],visited=[];let cursor=0;
 const repo={claimTenants:async n=>{const out=[];for(let i=0;i<Math.min(n,tenants.length);i++)out.push(tenants[(cursor++)%tenants.length]);return out;},tenant:async(t,fn)=>fn({
  member:async u=>members.find(m=>m.tenant===t&&m.id===u&&m.active),
  readPreferences:async u=>prefs.get(t+':'+u),
  savePreferences:async(u,p)=>{prefs.set(t+':'+u,p);return p;},
  listNotifications:async(u,kinds,limit)=>notices.filter(n=>n.tenant_id===t&&n.recipient_id===u&&kinds.includes(n.kind)).slice().reverse().slice(0,limit),
  unreadCount:async(u,kinds)=>String(notices.filter(n=>n.tenant_id===t&&n.recipient_id===u&&kinds.includes(n.kind)&&!n.read_at).length),
  acknowledge:async(u,id,kinds,at)=>{const n=notices.find(n=>n.tenant_id===t&&n.recipient_id===u&&n.id===id&&kinds.includes(n.kind));if(!n)return false;n.read_at??=at;return true;},
  claimRecipients:async n=>{visited.push(t);return members.filter(m=>m.tenant===t&&m.active).slice(0,n).map(m=>m.id);},
  subscriptionEvents:async()=>t==='t1'?[{kind:'subscription_expiring',target_id:sub,ends_at:new Date('2026-01-05')}]:[],
  quotaState:async()=>t==='t1'?{quota_day:'2026-01-03',cap:10,published:'3',uncertain:'2',pending:'3'}:null,
  paymentEvents:async()=>t==='t1'?[{kind:'payment_confirmed',target_id:order,amount_value:'80',currency:'XTR',event_at:new Date('2026-01-02')}]:[],
  insertNotice:async n=>{if(notices.some(x=>x.tenant_id===t&&x.recipient_id===n.recipient_id&&x.dedup_key===n.dedup_key))return false;notices.push({...n,tenant_id:t});return true;}
 })};
 return {service:createNotificationService(repo,{sweepEnabled:true,clock:()=>now,...opts}),members,prefs,notices,visited};
}
test('owner and manager preferences distinct, support remains enabled, no external delivery',async()=>{const {service}=fixture();assert.deepEqual((await service.preferences(owner)).editable,{subscriptionExpiry:true,quotaUsage:true,paymentEvents:true});const m=await service.preferences(manager);assert.equal(m.subscriptionExpiry,false);assert.equal(m.paymentEvents,false);assert.equal(m.quotaUsage,true);assert.equal(m.support,true);assert.equal(m.externalDelivery,false);await assert.rejects(service.updatePreferences({...manager,preferences:{paymentEvents:true}}),{code:'ACCESS_DENIED'});await assert.rejects(service.updatePreferences({...owner,preferences:{support:false}}),{code:'INVALID_PREFERENCES'});});
test('deduplicated real expiry, quota and paid notices; manager never receives financial notices; old support preserved',async()=>{const {service,notices}=fixture();const first=await service.tick();assert.equal(first.created,4);assert.equal((await service.tick()).created,0);const a=await service.list(owner);assert.deepEqual(a.items.map(x=>x.kind).sort(),['payment_confirmed','quota_near','subscription_expiring']);const q=a.items.find(x=>x.kind==='quota_near');assert.deepEqual(q.details,{quotaDay:'2026-01-03',cap:'10',published:'3',uncertain:'2',pending:'3',used:'8'});const b=await service.list(manager);assert.deepEqual(b.items.map(x=>x.kind).sort(),['quota_near','support_reply']);assert.equal(notices.filter(x=>x.kind==='support_reply').length,1);});
test('explicit opt-out suppresses new category notices, no fake events for tenant without ledger',async()=>{const {service}=fixture();await service.updatePreferences({...owner,preferences:{paymentEvents:false,quotaUsage:false}});await service.tick();assert.deepEqual((await service.list(owner)).items.map(x=>x.kind),['subscription_expiring']);assert.equal((await service.list(other)).items.length,0);});
test('current membership and role enforce read/ack; demoted owner cannot read old financial notices',async()=>{const {service,members}=fixture();await service.tick();const paid=(await service.list(owner)).items.find(x=>x.kind==='payment_confirmed');await assert.rejects(service.acknowledge({...manager,notificationId:paid.id}),{code:'NOTIFICATION_NOT_FOUND'});await service.acknowledge({...owner,notificationId:paid.id});assert.ok((await service.list(owner)).items.find(x=>x.id===paid.id).readAt);members[0].role='channel_manager';assert.ok(!(await service.list(owner)).items.some(x=>x.kind==='payment_confirmed'));members[0].active=false;await assert.rejects(service.list(owner),{code:'ACCESS_DENIED'});});
test('bounded round robin worker and default disabled',async()=>{const {service,visited}=fixture({tenantBatch:1});await service.tick();await service.tick();assert.deepEqual(visited,['t1','t2']);const disabled=fixture({sweepEnabled:false});assert.equal((await disabled.service.tick()).created,0);assert.equal(disabled.visited.length,0);});

test('temporary manager role does not silently rewrite owner financial preferences',async()=>{const {service,members}=fixture();await service.updatePreferences({...owner,preferences:{subscriptionExpiry:false,paymentEvents:true}});members[0].role='channel_manager';await service.updatePreferences({...owner,preferences:{quotaUsage:false}});members[0].role='customer';const p=await service.preferences(owner);assert.equal(p.subscriptionExpiry,false);assert.equal(p.paymentEvents,true);assert.equal(p.quotaUsage,false);});

test('inbox admits only allocated web ID range or Telegram IDs and requires membership',async()=>{
 const {service,members}=fixture();
 for(const actorId of ['8000000000000000','8999999999999999']){
  const scope={tenantId:'t1',actorId};
  await assert.rejects(service.list(scope),{code:'ACCESS_DENIED'});
  members.push({tenant:'t1',id:actorId,role:'customer',active:true});
  assert.equal((await service.list(scope)).unreadCount,'0');
  assert.equal((await service.preferences(scope)).externalDelivery,false);
  await assert.rejects(service.preferences({...scope,tenantId:'t2'}),{code:'ACCESS_DENIED'});
 }
 for(const actorId of ['4503599627370496','7999999999999999','9000000000000000','08000000000000000','8000000000000000\n',8000000000000000]){
  await assert.rejects(service.list({tenantId:'t1',actorId}),{code:'INVALID_SCOPE'});
 }
});
