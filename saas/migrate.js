import {Pool} from 'pg';
import {readdir,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const client=await pool.connect();
try{
 await client.query('BEGIN');
 await client.query("SELECT pg_advisory_xact_lock(hashtext('sendpost-saas-migrations'))");
 await client.query('CREATE TABLE IF NOT EXISTS saas_migrations (name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
 if((await client.query("SELECT 1 FROM pg_roles WHERE rolname='sendpost_app'")).rowCount){await client.query('REVOKE ALL ON saas_migrations FROM sendpost_app');await client.query('GRANT SELECT ON saas_migrations TO sendpost_app')}
 const dirs=['migrations','billing','ai/migrations','admin/migrations','bot/migrations','queue/migrations','billing/refund-migrations','prompts/migrations','sources/migrations','ai/draft-migrations','profiles/migrations','billing/promo-migrations','ai/credential-migrations','support/migrations','media/migrations','sources/refresh-migrations','billing/lifecycle-migrations','scheduling/migrations','queue/media-migrations','notifications/migrations','media/admission-migrations','billing/receipt-migrations','billing/bluepal-migrations'];
 for(const dir of dirs){
  let files;try{files=await readdir(new URL('./'+dir+'/',import.meta.url))}catch(e){if(e.code==='ENOENT')continue;throw e}
  for(const name of files.filter(x=>x.endsWith('.sql')).sort()){
   const file=dir+'/'+name,sql=await readFile(new URL('./'+file,import.meta.url),'utf8'),sha=createHash('sha256').update(sql).digest('hex');
   const prev=await client.query('SELECT sha256 FROM saas_migrations WHERE name=$1',[file]);
   if(prev.rowCount){if(prev.rows[0].sha256!==sha)throw Error('migration_checksum_mismatch');continue}
   await client.query(sql); await client.query('INSERT INTO saas_migrations(name,sha256) VALUES ($1,$2)',[file,sha]);
  }
 }
 await client.query('COMMIT');console.log('SendPost SaaS migrations applied');
}catch(e){await client.query('ROLLBACK');console.error('migration failed',e.code||e.message);process.exitCode=1}finally{client.release();await pool.end()}
