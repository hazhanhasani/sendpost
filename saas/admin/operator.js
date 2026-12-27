import {randomUUID} from 'node:crypto';
import {hashPassword,encryptTotpSeed} from './auth.js';

// Dedicated non-owner account. Existing owner and role boundaries are immutable.
export const OPERATOR_NAME='sendpost-operator';
async function transaction(pool,fn){
 const client=await pool.connect();
 try{await client.query('BEGIN');await client.query('LOCK TABLE saas_admins IN SHARE ROW EXCLUSIVE MODE');const result=await fn(client);await client.query('COMMIT');return result;}
 catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
const existing=async c=>(await c.query('SELECT id,role,active FROM saas_admins WHERE username=$1 FOR UPDATE',[OPERATOR_NAME])).rows[0];
export async function provisionOperator(pool,key,input){
 if(!Buffer.isBuffer(key)||key.length!==32||!input||Object.keys(input).sort().join(',')!=='password,seedHex'||typeof input.password!=='string'||input.password.length<24||input.password.length>128||typeof input.seedHex!=='string'||!/^[a-f0-9]{40,128}$/.test(input.seedHex)||input.seedHex.length%2)throw Error('invalid_operator_configuration');
 const id=randomUUID(),seed=Buffer.from(input.seedHex,'hex');let hash,cipher;
 try{hash=await hashPassword(input.password);cipher=encryptTotpSeed(seed,key,id);}finally{seed.fill(0);}
 return transaction(pool,async c=>{
  const owner=(await c.query("SELECT id FROM saas_admins WHERE role='super_admin' AND active LIMIT 1")).rows[0];
  if(!owner)throw Error('active_owner_required');
  const current=await existing(c);
  if(current){if(current.role!=='administrator'||!current.active)throw Error('reserved_operator_conflict');return 'already_exists';}
  await c.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,$2,'administrator',$3,$4,true)",[id,OPERATOR_NAME,hash,cipher]);
  await c.query("INSERT INTO saas_audit(actor_id,action,target_id) VALUES($1,'admin.operator.provision',$2)",['server-operator',id]);
  return 'created';
 });
}
export async function revokeOperator(pool){
 return transaction(pool,async c=>{
  const current=await existing(c);if(!current)return 'not_found';
  if(current.role!=='administrator')throw Error('reserved_operator_conflict');
  if(!current.active)return 'already_revoked';
  await c.query("UPDATE saas_admins SET active=false WHERE id=$1 AND username=$2 AND role='administrator'",[current.id,OPERATOR_NAME]);
  await c.query('DELETE FROM saas_admin_sessions WHERE admin_id=$1',[current.id]);
  await c.query("INSERT INTO saas_audit(actor_id,action,target_id) VALUES($1,'admin.operator.revoke',$2)",['server-operator',current.id]);
  return 'revoked';
 });
}
