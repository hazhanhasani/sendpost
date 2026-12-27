const one=async(c,sql,p=[])=>((await c.query(sql,p)).rows[0]??null);
const scopeOK=i=>i&&typeof i.tenantId==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(i.tenantId)&&typeof i.actorId==='string'&&/^[1-9][0-9]{0,15}$/.test(i.actorId)&&typeof i.channelId==='string'&&/^(?:-100[0-9]{5,13}|[A-Za-z0-9][A-Za-z0-9._:-]{0,127})$/.test(i.channelId);
const cols='tenant_id AS "tenantId",channel_id AS "channelId",id,filename,mime,kind,size_bytes AS size,digest,rights,validation,created_at AS "createdAt"';
const proofKeys=['scanner','scannerVersion','decoder','decoderVersion','definitionsUpdatedAt','validatedAt'];
const validProof=p=>p&&Object.keys(p).length===6&&proofKeys.every(k=>Object.hasOwn(p,k))&&proofKeys.slice(0,4).every(k=>typeof p[k]==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(p[k]))&&proofKeys.slice(4).every(k=>typeof p[k]==='string'&&Number.isFinite(Date.parse(p[k]))&&new Date(p[k]).toISOString()===p[k])&&p.definitionsUpdatedAt<=p.validatedAt;
const row=x=>x?{...x,size:Number(x.size),createdAt:new Date(x.createdAt).toISOString()}:null;
/** Trusted server repository. Serializes upload/removal globally across this
 * database and storage volume; never use separate databases for one volume. */
export function createMediaRepository(pool){
 if(!pool?.connect)throw Error('invalid_media_repository');
 return {async scoped(i,mode,fn){
  if(!scopeOK(i)||!['upload','read','remove'].includes(mode))return null;
  const c=await pool.connect();try{
   await c.query('BEGIN');await c.query("SELECT set_config('app.tenant_id',$1,true)",[i.tenantId]);
   // All media methods take the lock before row locks. Shared reads cannot
   // race a local unlink; uploads serialize physical and tenant quota checks.
   await c.query("SELECT "+(mode==='read'?'pg_advisory_xact_lock_shared':'pg_advisory_xact_lock')+"(hashtext('sendpost-media-volume-v1'))");
   const p=[i.tenantId,i.channelId,i.actorId];
   const member=await one(c,"SELECT ch.verified FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id JOIN saas_channels ch ON ch.tenant_id=t.id AND ch.id=$2 WHERE m.tenant_id=$1 AND m.user_id=$3 AND NOT u.disabled AND NOT t.disabled AND m.role IN ('customer','channel_manager') FOR SHARE OF t,m,u,ch",p);
   let result=null,planLimits=null,subscriptionId=null;
   if(member&&(mode!=='upload'||member.verified)){
    if(mode==='upload'){const sub=await one(c,"SELECT id,limits FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL AND starts_at<=clock_timestamp() AND ends_at>clock_timestamp() ORDER BY starts_at DESC,id DESC LIMIT 1 FOR SHARE",[i.tenantId]);planLimits=sub?.limits?.media??null;subscriptionId=sub?.id??null;}
    if(mode!=='upload'||planLimits){
     const scope=[i.tenantId,i.channelId];
     const audit=(action,id)=>c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[i.tenantId,i.actorId,action,id]);
     const api={
      async recheckEntitlement(){if(mode!=='upload')return false;return !!await one(c,"SELECT id FROM billing_subscriptions WHERE id=$1 AND tenant_id=$2 AND revoked_at IS NULL AND starts_at<=clock_timestamp() AND ends_at>clock_timestamp() FOR SHARE",[subscriptionId,i.tenantId])},
      async find(digest){if(mode!=='upload')throw Error('media_mode');return row(await one(c,'SELECT '+cols+' FROM saas_media_assets WHERE tenant_id=$1 AND channel_id=$2 AND digest=$3',[...scope,digest]))},
      async usage(){if(mode!=='upload')throw Error('media_mode');const u=await one(c,'SELECT count(*)::int AS count,COALESCE(sum(size_bytes),0) AS bytes FROM saas_media_assets WHERE tenant_id=$1',[i.tenantId]);return {count:u.count,bytes:Number(u.bytes)}},
      async insert(r){
       if(mode!=='upload'||r.tenantId!==i.tenantId||r.channelId!==i.channelId||r.actorId!==i.actorId||!validProof(r.validation))throw Error('media_mode');
       const a=await one(c,'INSERT INTO saas_media_assets(tenant_id,channel_id,id,filename,mime,kind,size_bytes,digest,rights,consent_evidence,uploaded_by,created_at,validation) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb) RETURNING '+cols,[...scope,r.id,r.filename,r.mime,r.kind,r.size,r.digest,r.rights,r.evidence,i.actorId,r.createdAt,JSON.stringify(r.validation)]);await audit('media.upload',r.id);return row(a);
      },
      async revalidate(r){if(mode!=='upload'||r.tenantId!==i.tenantId||r.channelId!==i.channelId||!validProof(r.validation))throw Error('media_mode');const a=await one(c,'UPDATE saas_media_assets SET validation=$4::jsonb WHERE tenant_id=$1 AND channel_id=$2 AND id=$3 RETURNING '+cols,[...scope,r.id,JSON.stringify(r.validation)]);if(!a)throw Error('media_revalidation_conflict');await audit('media.revalidate',r.id);return row(a)},
      async get(id){return row(await one(c,'SELECT '+cols+' FROM saas_media_assets WHERE tenant_id=$1 AND channel_id=$2 AND id=$3',[...scope,id]))},
      async list(){return (await c.query('SELECT '+cols+' FROM saas_media_assets WHERE tenant_id=$1 AND channel_id=$2 ORDER BY created_at DESC,id LIMIT 1000',scope)).rows.map(row)},
      async remove(id){if(mode!=='remove')throw Error('media_mode');const removed=await one(c,'DELETE FROM saas_media_assets WHERE tenant_id=$1 AND channel_id=$2 AND id=$3 RETURNING id',[...scope,id]);if(!removed)return false;await audit('media.remove',id);return true;}
     };
     result=await fn(api,planLimits);
    }
   }
   await c.query('COMMIT');return result;
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}
 }};
}
