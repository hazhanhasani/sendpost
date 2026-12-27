import {randomUUID} from 'node:crypto';
import {normalizeLegacyProfile} from '../profiles/policy.js';
import {normalizeOnboardingReference} from '../sources/references.js';

// Call inside the same tenant transaction as the mutation. Never consult today's plan catalogue.
export async function activeChannels(db,tenantId,lock=false){
 const result=await db.query(`SELECT limits FROM billing_subscriptions WHERE tenant_id=$1
  AND revoked_at IS NULL AND starts_at<=clock_timestamp() AND ends_at>clock_timestamp()
  ORDER BY starts_at DESC,id DESC LIMIT 1`+(lock?' FOR SHARE':''),[tenantId]);
 const limits=result.rows[0]?.limits;
 if(!Number.isSafeInteger(limits?.channels)||limits.channels<1||!Array.isArray(limits.postTypes))return null;
 const rows=(await db.query(`SELECT id,title,verified FROM saas_channels WHERE tenant_id=$1
   ORDER BY created_at,id LIMIT $2`+(lock?' FOR SHARE':''),[tenantId,limits.channels])).rows;
 return {limits,rows};
}

// A request is immutable during confirmation. Global channel uniqueness protects other tenants.
// Inserting a record never unpauses an existing channel, issues a payment or schedules delivery.
export async function acceptRequest(db,u,choice,verified){
 if(u.role!=='customer'||!choice?.id||verified?.id!==choice.id)return 'permission';
 const t=u.tenantId;
 const owner=await db.query(`SELECT t.id FROM saas_tenants t JOIN saas_members m ON m.tenant_id=t.id
  JOIN saas_users u ON u.id=m.user_id WHERE t.id=$1 AND u.id=$2 AND m.role='customer'
  AND NOT t.disabled AND NOT u.disabled FOR UPDATE OF t FOR SHARE OF u,m`,[t,u.id]);
 if(!owner.rows.length)return 'permission';
 const item=(await db.query(`SELECT preferences,checked_at FROM saas_channel_requests
  WHERE tenant_id=$1 AND user_id=$2 AND channel_id=$3 FOR UPDATE`,[t,u.id,verified.id])).rows[0];
 if(!item||item.checked_at.toISOString()!==choice.checkedAt)return 'requestChanged';
 const plan=await activeChannels(db,t,true);
 if(!plan)return 'requiresPlan';
 if(plan.rows.length>=plan.limits.channels)return 'channelLimit';
 const profile=normalizeLegacyProfile(item.preferences,plan.limits);
 if(!profile)return 'unsupportedProfile';
 let refs;
 try{refs=(item.preferences.sources??[]).slice(0,5).map(x=>normalizeOnboardingReference(x.reference))}
 catch{return 'unsupportedProfile'}
 if(refs.length){
  const count=await db.query('SELECT count(*)::int AS n FROM saas_sources WHERE tenant_id=$1',[t]);
  if(count.rows[0].n+refs.length>100)return 'unsupportedProfile';
 }
 const created=await db.query(`INSERT INTO saas_channels(tenant_id,id,title,verified,paused,publication_mode,profile)
  VALUES($1,$2,$3,true,true,'draft',$4) ON CONFLICT DO NOTHING RETURNING id`,[t,verified.id,verified.title,JSON.stringify(profile)]);
 if(!created.rows.length)return 'requestChanged';
 for(const ref of refs)await db.query(`INSERT INTO saas_sources(tenant_id,channel_id,id,kind,uri,permission,enabled)
  VALUES($1,$2,$3,$4,$5,'pending',false)`,[t,verified.id,randomUUID(),ref.kind,ref.reference]);
 await db.query("INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,'channel.draft_connected',$3)",[t,u.id,verified.id]);
 return 'connected';
}
