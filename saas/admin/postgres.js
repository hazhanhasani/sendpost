/** Parameterized PostgreSQL adapter. No customer authentication path. */
export function createAdminRepository(pool){return {async transaction(fn){const db=await pool.connect();const q=(sql,p=[])=>db.query(sql,p),one=async(...args)=>(await q(...args)).rows[0]??null;try{
 await q('BEGIN');const tx={
  rateLimit:async(key,limit,bucket,until)=>{const r=await one(`INSERT INTO saas_admin_auth_rates(rate_key,attempts,expires_at) VALUES($1,1,$3) ON CONFLICT(rate_key) DO UPDATE SET attempts=LEAST(saas_admin_auth_rates.attempts+1,$2+1) RETURNING attempts`,[key,limit,until]);return r.attempts<=limit;},
  getAdmin:name=>one('SELECT id,username,role,active,password_hash,totp_ciphertext,last_totp_step FROM saas_admins WHERE username=$1',[name]),
  consumeOtp:async(id,step,passwordHash,cipher,role)=>!!await one('UPDATE saas_admins SET last_totp_step=$2 WHERE id=$1 AND active AND last_totp_step<$2 AND password_hash=$3 AND totp_ciphertext=$4 AND role=$5 RETURNING id',[id,step,passwordHash,cipher,role]),
  insertSession:s=>q('INSERT INTO saas_admin_sessions(token_hash,admin_id,created_at,expires_at) VALUES($1,$2,$3,$4)',[s.token_hash,s.admin_id,s.created_at,s.expires_at]),
  getSession:(hash,now)=>one('SELECT s.admin_id,a.username,a.role FROM saas_admin_sessions s JOIN saas_admins a ON a.id=s.admin_id WHERE s.token_hash=$1 AND s.expires_at>$2 AND a.active',[hash,now]),
  deleteSession:hash=>q('DELETE FROM saas_admin_sessions WHERE token_hash=$1',[hash]),
  audit:row=>q('INSERT INTO saas_admin_auth_audit(action,at,admin_id) VALUES($1,$2,$3)',[row.action,row.at,row.admin_id]),
  pruneExpired:now=>Promise.all([q('DELETE FROM saas_admin_sessions WHERE expires_at<=$1',[now]),q('DELETE FROM saas_admin_auth_rates WHERE expires_at<=$1',[now])]),
 };const result=await fn(tx);await q('COMMIT');return result;}catch(e){try{await q('ROLLBACK');}catch{}throw e;}finally{db.release();}}};}
