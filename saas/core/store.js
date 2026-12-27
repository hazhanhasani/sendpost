import {randomUUID} from 'node:crypto';
export async function transaction(pool,fn){if(pool.scoped)return fn(pool.scoped);const c=await pool.connect();try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}}
export async function tenantTransaction(pool,tenantId,fn){if(typeof tenantId!=='string'||!tenantId)throw Error('missing_tenant');return transaction(pool,async c=>{await c.query("SELECT set_config('app.tenant_id',$1,true)",[tenantId]);return fn(c)})}
export function createStore(pool){
 const query=(sql,params=[])=>pool.query(sql,params);
 const getCustomer=async userId=>{const r=await query('SELECT u.id,u.display_name AS "displayName",u.locale,m.role,m.tenant_id AS "tenantId",t.name AS "tenantName" FROM saas_users u JOIN saas_members m ON m.user_id=u.id JOIN saas_tenants t ON t.id=m.tenant_id WHERE u.id=$1 AND NOT u.disabled AND NOT t.disabled',[userId]);return r.rows[0]??null};
 async function upsertCustomer({userId,displayName='',locale='fa'}){
  if(!/^[1-9][0-9]{0,15}$/.test(userId)||Number(userId)>4503599627370495)throw Error('invalid_telegram_user');
  await transaction(pool,async c=>{await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[userId]);await c.query("INSERT INTO saas_users(id,display_name,locale) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET locale=EXCLUDED.locale,display_name=CASE WHEN EXCLUDED.display_name<>'' THEN EXCLUDED.display_name ELSE saas_users.display_name END",[userId,displayName,locale]);const m=await c.query('SELECT 1 FROM saas_members WHERE user_id=$1',[userId]);if(!m.rowCount){const tid=randomUUID();await c.query('INSERT INTO saas_tenants(id,name) VALUES($1,$2)',[tid,'SendPost']);await c.query("INSERT INTO saas_members(tenant_id,user_id,role) VALUES($1,$2,'customer')",[tid,userId])}});
  return getCustomer(userId)
 }
 async function listChannels(userId){const u=await getCustomer(userId);if(!u)return [];return (await tenantTransaction(pool,u.tenantId,c=>c.query('SELECT id,id AS "telegramChatId",title,verified,paused,publication_mode,time_zone FROM saas_channels WHERE tenant_id=$1 ORDER BY created_at',[u.tenantId]))).rows}
 return {query,tenantQuery:(tenantId,sql,params=[])=>tenantTransaction(pool,tenantId,c=>c.query(sql,params)),getCustomer,upsertCustomer,listChannels,getAccount:getCustomer,
  async claimUpdate(updateId){return (await query('INSERT INTO saas_telegram_updates(update_id) VALUES($1) ON CONFLICT DO NOTHING',[String(updateId)])).rowCount===1},
  async getSession(userId){const r=await query('SELECT revision,state FROM saas_bot_sessions WHERE user_id=$1',[userId]);return r.rows.length?{...r.rows[0].state,revision:r.rows[0].revision}:null},
  async saveSession(userId,session,expectedRevision){if(!Number.isSafeInteger(expectedRevision)||session.revision!==expectedRevision+1)return false;const r=expectedRevision===0?await query('INSERT INTO saas_bot_sessions(user_id,revision,state) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING revision',[userId,session.revision,JSON.stringify(session)]):await query('UPDATE saas_bot_sessions SET revision=$2,state=$3 WHERE user_id=$1 AND revision=$4 RETURNING revision',[userId,session.revision,JSON.stringify(session),expectedRevision]);return r.rowCount===1}
 }
}
