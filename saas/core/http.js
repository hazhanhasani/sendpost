import {createHash,timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {validateInitData,createSession,readSession,requireCsrf} from './auth.js';
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const send=(res,status,value,extra={})=>{res.writeHead(status,{...headers,...extra});res.end(JSON.stringify(value))};
function equal(a,b){if(typeof a!=='string'||typeof b!=='string')return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}
async function body(req){if(!String(req.headers['content-type']||'').startsWith('application/json'))throw Error('invalid_content_type');const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>128*1024)throw Error('body_too_large');chunks.push(c)}return JSON.parse(Buffer.concat(chunks).toString())}
const cookie=(req)=>String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('sp_session='))?.slice(11);
const sectionQueries={
 channels:['SELECT id,title,verified,paused,publication_mode,time_zone FROM saas_channels WHERE tenant_id=$1 ORDER BY created_at LIMIT 100',['id','title','verified','paused','publication_mode','time_zone']],
 drafts:["SELECT id,channel_id,body,state,created_at FROM saas_posts WHERE tenant_id=$1 AND state IN ('draft','approved') ORDER BY created_at DESC LIMIT 100",['id','channel_id','body','state','created_at']],
 posts:["SELECT id,channel_id,body,state,created_at FROM saas_posts WHERE tenant_id=$1 AND state='sent' ORDER BY created_at DESC LIMIT 100",['id','channel_id','body','state','created_at']],
 sources:['SELECT id,channel_id,kind,uri,enabled FROM saas_sources WHERE tenant_id=$1 ORDER BY created_at LIMIT 100',['id','channel_id','kind','uri','enabled']],
 schedule:['SELECT id,post_id,scheduled_at,state FROM saas_jobs WHERE tenant_id=$1 ORDER BY scheduled_at DESC LIMIT 100',['id','post_id','scheduled_at','state']],
 usage:['SELECT day,published,pending,spent_microusd FROM saas_usage WHERE tenant_id=$1 ORDER BY day DESC LIMIT 31',['day','published','pending','spent_microusd']],
 support:['SELECT id,subject,state,created_at FROM saas_support_tickets WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 100',['id','subject','state','created_at']],
 profiles:['SELECT id,title,profile FROM saas_channels WHERE tenant_id=$1 LIMIT 100',['id','title','profile']]
};
const files={'/subscription/':['index.html','text/html; charset=utf-8'],'/subscription/index.html':['index.html','text/html; charset=utf-8'],'/subscription/dashboard.js':['dashboard.js','text/javascript; charset=utf-8'],'/subscription/app.js':['app.js','text/javascript; charset=utf-8'],'/subscription/style.css':['style.css','text/css; charset=utf-8'],'/subscription/styles.css':['styles.css','text/css; charset=utf-8']};
export function createHandler({store,ready,redis,bot,sessionKey,botToken,webhookSecret,origin,billing}){
 return async function(req,res){
  try{
   const url=new URL(req.url,'http://localhost'),path=url.pathname,method=req.method;
   if(method==='GET'&&path==='/healthz'){try{await ready();return send(res,200,{status:'ready',customerBot:!!bot,livePublish:false})}catch{return send(res,503,{status:'unready'})}}
   if(method==='GET'&&path==='/subscription'){res.writeHead(308,{Location:'/subscription/'});return res.end()}
   if(method==='GET'&&files[path]){
    const [file,type]=files[path];let data;try{data=await readFile(new URL('../web/'+file,import.meta.url))}catch{return send(res,404,{error:'asset_unavailable'})}
    res.writeHead(200,{...headers,'Content-Type':type,'Content-Security-Policy':"default-src 'self'; script-src 'self' https://telegram.org; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors https://web.telegram.org https://*.telegram.org; base-uri 'none'; form-action 'self'; object-src 'none'"});return res.end(data)
   }
   if(method==='POST'&&path==='/subscription/telegram'){
    if(!bot||!webhookSecret)return send(res,503,{error:'bot_disabled'});
    if(!equal(req.headers['x-telegram-bot-api-secret-token'],webhookSecret))return send(res,401,{error:'invalid_webhook'});
    const update=await body(req);await bot.handleUpdate(update);return send(res,200,{ok:true})
   }
   if(!path.startsWith('/subscription/api/'))return send(res,404,{error:'not_found'});
   if(method==='POST'&&(!origin||req.headers.origin!==origin))return send(res,403,{error:'invalid_origin'});
   if(method==='POST'&&path==='/subscription/api/auth/telegram'){
    if(!botToken)return send(res,503,{error:'bot_disabled'});
    const b=await body(req);let identity;
    try{identity=validateInitData(b.initData,botToken)}catch{return send(res,401,{error:'invalid_telegram_proof'})}
    const proof=new URLSearchParams(b.initData).get('hash');
    const fresh=await store.query('INSERT INTO saas_login_proofs(proof,expires_at) VALUES($1,now()+interval \'15 minutes\') ON CONFLICT DO NOTHING',[createHash('sha256').update(proof).digest('hex')]);
    if(fresh.rowCount!==1){const existing=readSession(cookie(req),sessionKey);if(existing?.userId!==identity.id)return send(res,409,{error:'proof_already_used'})}
    const u=await store.upsertCustomer({userId:identity.id,displayName:identity.displayName});if(!u)return send(res,403,{error:'account_disabled'});
    const s=createSession(u.id,sessionKey);return send(res,200,{ok:true},{'Set-Cookie':'sp_session='+s+'; Path=/subscription/; Secure; HttpOnly; SameSite=Lax; Max-Age=86400'})
   }
   const session=readSession(cookie(req),sessionKey);if(!session)return send(res,401,{error:'authentication_required'});
   const u=await store.getCustomer(session.userId);if(!u)return send(res,403,{error:'account_disabled'});
   // Admin requires separate enrolled MFA; Telegram login alone is not sufficient.
   if(path.startsWith('/subscription/api/admin/')||!['customer','channel_manager'].includes(u.role))return send(res,403,{error:'privileged_mfa_required'});
   const key='saas:api:'+u.id;const count=await redis.incr(key);if(count===1)await redis.expire(key,60);if(count>120)return send(res,429,{error:'rate_limit'});
   if(method==='POST'){requireCsrf(session.csrf,req.headers['x-csrf-token']);return send(res,501,{error:'operation_not_enabled'})}
   if(method!=='GET')return send(res,405,{error:'method_not_allowed'});
   if(path==='/subscription/api/session')return send(res,200,{user:{displayName:u.displayName,role:u.role,locale:u.locale},tenant:{name:u.tenantName},csrfToken:session.csrf});
   const section=path.slice('/subscription/api/'.length);
   if(section==='dashboard'){
    const [channels,posts]=await Promise.all([store.listChannels(u.id),store.tenantQuery(u.tenantId,"SELECT count(*)::int AS count FROM saas_posts WHERE tenant_id=$1 AND state='sent'",[u.tenantId])]);
    return send(res,200,{metrics:[{key:'channels',value:channels.length},{key:'published',value:posts.rows[0].count}],channels,entitlement:billing?await billing.entitlement(u.tenantId):null})
   }
   if(section==='subscription'&&billing)return send(res,200,{items:[await billing.entitlement(u.tenantId)].filter(Boolean)});
   if(sectionQueries[section]){const [sql,columns]=sectionQueries[section];const r=await store.tenantQuery(u.tenantId,sql,[u.tenantId]);return send(res,200,{items:r.rows,columns:columns.map(key=>({key}))})}
   return send(res,501,{error:'section_not_enabled'})
  }catch(e){if(!res.headersSent)send(res,['invalid_content_type','body_too_large','csrf_failed'].includes(e.message)?400:503,{error:'request_failed'});else res.end()}
 }
}
