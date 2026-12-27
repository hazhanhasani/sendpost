import {readFileSync} from 'node:fs';
import {Pool} from 'pg';
import {runtimeEnv} from '../deploy/start.mjs';
import {provisionOperator,revokeOperator,OPERATOR_NAME} from './operator.js';

// Server-operator CLI only; never mounted as a route or run on startup.
async function main(){
 const action=process.argv[2];if(process.argv.length!==3||!['provision','revoke','status'].includes(action))throw Error('invalid_operator_action');
 const env=runtimeEnv('api',name=>readFileSync('/run/secrets/'+name,'utf8'),process.env);
 const pool=new Pool({connectionString:env.DATABASE_URL,max:1});
 try{
  if(action==='provision'){
   const raw=readFileSync(0,'utf8');if(raw.length>1024)throw Error('invalid_operator_input');
   const input=JSON.parse(raw);
   try{console.log(await provisionOperator(pool,Buffer.from(env.SAAS_MASTER_KEY??'','hex'),input));}
   finally{input.password='';input.seedHex='';}
  }else if(action==='revoke'){console.log(await revokeOperator(pool));}
  else{
   const r=(await pool.query('SELECT role,active FROM saas_admins WHERE username=$1',[OPERATOR_NAME])).rows[0];
   console.log(JSON.stringify({configured:!!r,role:r?.role??null,active:r?.active===true}));
  }
 }finally{await pool.end();}
}
main().catch(()=>{console.error('Operator access command refused or failed; no credentials printed.');process.exitCode=1;});
