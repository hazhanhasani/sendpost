import test from 'node:test';
import assert from 'node:assert/strict';
import {createSourceRepository} from '../sources/postgres.js';
const time=Date.parse('2026-12-27T09:00:00Z'),scope={tenantId:'tenant-a',channelId:'-10012345',sourceId:'src-a'},actor='12345',principal='caab0409-c138-4e27-ac95-66a3b91fb829';
const consent={...scope,actorId:actor,consent:true,rights:'license_verified',evidence:'Approved source reference',expiresAt:new Date(time+86400000).toISOString(),maxAgeHours:24,time};
const raw={...scope,kind:'rss',uri:'https://publisher.com/feed',permission:'pending',enabled:false};
const pending={...raw,permission:'consented',rights:'license_verified',reviewState:'pending',revision:1,expiresAt:consent.expiresAt,maxAgeHours:24};
function fixture({owner=true,member=true,permission=pending,current=true,failAudit=false}={}){
 const q=[];let released=0;
 const client={async query(sql,params=[]){q.push({sql,params});let rows=[];
  if(sql.includes('SELECT id FROM saas_admins'))rows=owner?[{id:principal}]:[];
  else if(sql.includes('SELECT u.id FROM saas_tenants'))rows=member?[{id:actor}]:[];
  else if(sql.includes('SELECT tenant_id AS "tenantId"')&&sql.includes('FOR UPDATE'))rows=[raw];
  else if(sql.includes('SELECT channel_id AS "channelId" FROM saas_sources'))rows=[{channelId:scope.channelId}];
  else if(sql.includes('SELECT revision FROM saas_source_permissions'))rows=[];
  else if(sql.includes('SELECT p.tenant_id'))rows=current&&permission?[permission]:[];
  else if(sql.includes('INSERT INTO saas_audit')&&failAudit)throw Error('test fail');
  return {rows,rowCount:rows.length};
 },release(){released++}};
 const repo=createSourceRepository({connect:async()=>client});
 return {repo,q,released:()=>released};
}
test('Postgres consent is parameterized, tenant scoped and leaves source disabled pending independent admin review',async()=>{
 const f=fixture();assert.equal((await f.repo.approve(consent)).enabled,false);
 assert.ok(f.q.some(x=>x.sql==="SELECT set_config('app.tenant_id',$1,true)"&&x.params[0]===scope.tenantId));
 assert.ok(f.q.some(x=>x.sql.includes('saas_members')&&x.sql.includes('u.id=$3')&&x.params[2]===actor&&x.sql.includes('ch.verified')));
 const record=f.q.find(x=>x.sql.includes('INSERT INTO saas_source_permissions'));assert.ok(record);assert.equal(record.params[7],actor);assert.equal(record.params[6],consent.evidence);
 assert.ok(f.q.some(x=>x.sql.includes("permission='consented',enabled=false")));assert.ok(!f.q.some(x=>x.sql.includes("permission='approved',enabled=true")));
 assert.ok(f.q.some(x=>x.sql.includes('INSERT INTO saas_audit')&&x.params[2]==='source.consent'));assert.equal(f.q.at(-1).sql,'COMMIT');assert.equal(f.released(),1);
});
test('Postgres active super-admin review cannot create consent or mutate unconsented source, and failed audit rolls back',async()=>{
 const review={tenantId:scope.tenantId,sourceId:scope.sourceId,principalId:principal,decision:'approve',permissionNote:'Consent reviewed',time};
 const noOwner=fixture({owner:false});assert.equal(await noOwner.repo.review(review),null);assert.ok(!noOwner.q.some(x=>x.sql.includes('UPDATE saas_sources')));
 const noConsent=fixture({current:false});assert.equal(await noConsent.repo.review(review),null);assert.ok(!noConsent.q.some(x=>x.sql.includes('UPDATE saas_sources')));
 const ok=fixture();await ok.repo.review(review);
 assert.ok(ok.q.some(x=>x.sql.includes("role='super_admin'")&&x.params[0]===principal));assert.ok(ok.q.some(x=>x.sql.includes("p.review_state='pending'")&&x.sql.includes("s.permission='consented'")&&x.sql.includes('p.revoked_at IS NULL')));
 const write=ok.q.find(x=>x.sql.includes('UPDATE saas_sources SET permission=$4'));assert.equal(write.params[3],'approved');assert.equal(write.params[4],true);
 const broken=fixture({failAudit:true});await assert.rejects(broken.repo.review(review));assert.equal(broken.q.at(-1).sql,'ROLLBACK');
});
test('Postgres stale version or absent approval cannot commit samples',async()=>{
 const f=fixture({permission:{...pending,enabled:true,permission:'approved',reviewState:'approved',revision:2}});
 assert.equal(await f.repo.commitSamples({...scope,revision:1,actorId:null,time,samples:[]}),null);assert.ok(!f.q.some(x=>x.sql.includes('INSERT INTO saas_source_samples')));
 assert.ok(f.q.some(x=>x.sql.includes("p.review_state='approved'")&&x.sql.includes('p.uri_snapshot=s.uri')&&x.sql.includes('p.expires_at>$4')));
});

test('stale source rights preview cannot delete any samples or replace a newer grant',async()=>{
 for(const expected of [{kind:raw.kind,uri:'https://publisher.com/changed',permission:raw.permission,enabled:false,revision:0},{kind:raw.kind,uri:raw.uri,permission:raw.permission,enabled:false,revision:1}]){
  const f=fixture();assert.equal(await f.repo.approve({...consent,expected}),null);
  assert.ok(!f.q.some(x=>x.sql.includes('DELETE FROM saas_source_samples')||x.sql.includes('INSERT INTO saas_source_permissions')));
 }
});
