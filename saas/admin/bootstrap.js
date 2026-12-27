import {randomUUID,timingSafeEqual} from 'node:crypto';
import {hashPassword,encryptTotpSeed,generateTotp} from './auth.js';

// Operator-only, interactive TTY; no argv passwords, OTP seeds, environment fallback or echo.
function hidden(prompt){return new Promise((resolve,reject)=>{
 const input=process.stdin;let value='';process.stderr.write(prompt);input.setEncoding('utf8');input.setRawMode(true);input.resume();
 const finish=(error)=>{input.off('data',onData);input.setRawMode(false);input.pause();process.stderr.write('\n');error?reject(error):resolve(value);};
 const onData=chunk=>{for(const char of chunk){if(char==='\r'||char==='\n'){finish();return;}if(char==='\u0003'||char==='\u0004'){finish(Error('cancelled'));return;}if(char==='\u007f'||char==='\b')value=value.slice(0,-1);else if(char>=' '&&value.length<1024)value+=char;}};
 input.on('data',onData);
 });}
function decodeBase32(value){const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',s=value.toUpperCase().replace(/=+$/,'');if(!/^[A-Z2-7]+$/.test(s)||s.length>103)throw Error('INVALID_SEED');let bits=0,buf=0,out=[];for(const c of s){buf=(buf<<5)|alphabet.indexOf(c);bits+=5;if(bits>=8){bits-=8;out.push((buf>>bits)&255);buf&=(1<<bits)-1;}}if(buf!==0||out.length<20||out.length>64)throw Error('INVALID_SEED');return Buffer.from(out);}
async function main(){
 if(process.env.SENDPOST_ADMIN_BOOTSTRAP!=='1'||!process.stdin.isTTY||!process.stderr.isTTY||process.argv.length!==2)throw Error('OPERATOR_REQUIRED');
 const keyHex=process.env.SENDPOST_ADMIN_MASTER_KEY??'';if(!/^[0-9a-fA-F]{64}$/.test(keyHex)||!process.env.DATABASE_URL)throw Error('BOOTSTRAP_CONFIG');
 const username=(await hidden('Admin username: ')).toLowerCase();if(!/^[a-z0-9_.-]{1,64}$/.test(username))throw Error('INVALID_USERNAME');
 const password=await hidden('Password (minimum 12 characters): '),confirm=await hidden('Repeat password: ');if(password!==confirm)throw Error('PASSWORD_MISMATCH');
 const seed=decodeBase32(await hidden('Base32 authenticator seed from password manager: '));
 let cipher,hash;const id=randomUUID();
 try{const otp=await hidden('Current six-digit authenticator code: ');if(!/^\d{6}$/.test(otp)||![-1,0,1].some(offset=>timingSafeEqual(Buffer.from(otp),Buffer.from(generateTotp(seed,Date.now()+offset*30000)))))throw Error('INVALID_OTP');hash=await hashPassword(password);cipher=encryptTotpSeed(seed,Buffer.from(keyHex,'hex'),id);}finally{seed.fill(0);}
 const {Pool}=await import('pg');const pool=new Pool({connectionString:process.env.DATABASE_URL,max:1});const db=await pool.connect();try{
  await db.query('BEGIN');await db.query('LOCK TABLE saas_admins IN ACCESS EXCLUSIVE MODE');const existing=await db.query('SELECT 1 FROM saas_admins LIMIT 1');if(existing.rowCount)throw Error('ADMIN_EXISTS');
  await db.query("INSERT INTO saas_admins(id,username,role,password_hash,totp_ciphertext,active) VALUES($1,$2,'super_admin',$3,$4,true)",[id,username,hash,cipher]);
  await db.query("INSERT INTO saas_admin_auth_audit(action,at,admin_id) VALUES('bootstrap',now(),$1)",[id]);await db.query('COMMIT');process.stderr.write('Admin created. Sign in using password and authenticator.\n');
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();await pool.end();}
}
main().catch(()=>{process.stderr.write('Admin bootstrap failed or cancelled. No credentials were displayed. Check operator prerequisites and whether an admin exists.\n');process.exitCode=1;});
