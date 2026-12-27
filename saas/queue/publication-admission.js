const one=async(db,sql,params=[])=>(await db.query(sql,params)).rows[0]??null;
const integer=(n,min=0)=>Number.isSafeInteger(n)&&n>=min&&n<2147483647;
const validBinding=(b,at=Date.now())=>Number.isFinite(new Date(b?.checked_at).getTime())&&new Date(b.checked_at).getTime()<=at+30000&&at-new Date(b.checked_at).getTime()<600000&&typeof b?.bot_id==='string'&&/^[1-9]\d{4,15}$/.test(b.bot_id)&&integer(b.config_revision,1)&&typeof b.release_epoch==='string'&&/^[0-9]+(?:\.\d+)?$/.test(b.release_epoch);
const matched=(row,b)=>validBinding(b)&&row?.bot_id===b.bot_id&&row.bot_revision===b.config_revision&&row.bot_epoch===b.release_epoch;

/** Owner-controlled global generation. No caller-supplied bot token, no network in admission. */
export function createManualPublicationAdmission({pool,connection,automatic=false}){
 const table=automatic?'saas_auto_publication_admission':'saas_manual_publication_admission';
 const feature=automatic?'customer_auto_publish':'customer_publish';
 const row=(db,lock='')=>one(db,`SELECT revision,enabled,bot_id,bot_revision,bot_epoch FROM ${table} WHERE singleton=1`+lock);
 const flag=db=>one(db,"SELECT enabled FROM saas_feature_flags WHERE name=$1",[feature]);
 const binding=async db=>{const b=await connection?.current(db);return validBinding(b)?b:null};
 async function status(db=pool,lock=false){
  const r=await row(db,lock?' FOR SHARE':'');if(!r||!integer(r.revision))throw Error('publication_admission_unavailable');
  const b=await binding(db),f=await flag(db);
  return {available:!!b&&!!f&&r.revision<2147483646,active:r.enabled===true&&f?.enabled===true&&matched(r,b),revision:r.revision,botRevision:b?.config_revision??null,botEpoch:b?.release_epoch??null};
 }
 async function current(db=pool,lock=false){
  const r=await row(db,lock?' FOR SHARE':'');if(!r?.enabled||!integer(r.revision,1))return null;
  const b=await binding(db),f=await flag(db);if(f?.enabled!==true||!matched(r,b))return null;
  return {revision:r.revision,botId:r.bot_id,botRevision:r.bot_revision,botEpoch:r.bot_epoch};
 }
 return {status,current,
  async enable(db,{expectedRevision,botRevision,botEpoch}){
   if(!integer(expectedRevision)||expectedRevision>=2147483646||!integer(botRevision,1)||typeof botEpoch!=='string'||!/^[0-9]+(?:\.\d+)?$/.test(botEpoch)||botEpoch.length>40)return false;
   const r=await row(db,' FOR UPDATE'),b=await binding(db),f=await flag(db);
   if(r?.revision!==expectedRevision||!b||!f||b.config_revision!==botRevision||b.release_epoch!==botEpoch||r.enabled&&f.enabled&&matched(r,b))return false;
   await db.query(`UPDATE ${table} SET revision=revision+1,enabled=true,bot_id=$1,bot_revision=$2,bot_epoch=$3 WHERE singleton=1`,[b.bot_id,b.config_revision,b.release_epoch]);
   const changed=await db.query("UPDATE saas_feature_flags SET enabled=true WHERE name=$1 RETURNING enabled",[feature]);
   if(changed.rows.length!==1)throw Error('publication_admission_unavailable');
   return true;
  },
  async stop(db){
   const r=await row(db,' FOR UPDATE');if(!r)return;
   await db.query(`UPDATE ${table} SET revision=LEAST(revision::bigint+1,2147483646)::int,enabled=false,bot_id=NULL,bot_revision=NULL,bot_epoch=NULL WHERE singleton=1`);
  }
 };
}
