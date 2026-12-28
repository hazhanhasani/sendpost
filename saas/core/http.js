import {manualDraftPredicate} from './customer-actions.js';
import {createHash,timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {readFileSync,readdirSync} from 'node:fs';
import {isMediaBridgeRoute} from './media-http.js';
import {exactQuery,financeQuery} from './query.js';
import {validateInitData,createSession,readSession,requireCsrf} from './auth.js';
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const send=(res,status,value,extra={})=>{res.writeHead(status,{...headers,...extra});res.end(JSON.stringify(value))};
const sendCsv=(res,r)=>{
 if(!r||typeof r.csv!=='string'||Buffer.byteLength(r.csv)>1048576||r.contentType!=='text/csv; charset=utf-8'||typeof r.filename!=='string'||!/^sendpost-xtr-ledger-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv$/.test(r.filename))return send(res,503,{error:'export_unavailable'});
 res.writeHead(200,{...headers,'Content-Type':r.contentType,'Content-Disposition':'attachment; filename="'+r.filename+'"'});res.end(r.csv)
};
const safeBluePalCodes=new Set(['permission_denied','invalid_request','invalid_order','invalid_price','invalid_config','invalid_credential','revision_conflict','price_changed','bluepal_disabled','bluepal_unavailable','order_conflict','request_conflict','payment_pending','payment_review','payment_unavailable','not_found','invalid_state','payment_mismatch','confirmation_required','plan_not_found','invalid_action','checkout_outstanding','bluepal_not_configured','plan_not_available','order_not_found','credential_unavailable','provider_permission_unconfirmed']);
function bluepalError(res,e){const code=safeBluePalCodes.has(e?.code)?e.code:'bluepal_unavailable';return send(res,code==='permission_denied'?403:code==='bluepal_unavailable'||code==='bluepal_disabled'?503:409,{error:code})}
function equal(a,b){if(typeof a!=='string'||typeof b!=='string')return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}
async function body(req,max=128*1024){if(!String(req.headers['content-type']||'').startsWith('application/json'))throw Error('invalid_content_type');const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>max)throw Error('body_too_large');chunks.push(c)}return JSON.parse(Buffer.concat(chunks).toString())}
const adminCookie=(req)=>String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-sp_admin='))?.slice(16);
const cookie=(req)=>String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('sp_session='))?.slice(11);
export {scheduleListSql} from '../queue/calendar.js';
import {scheduleListSql} from '../queue/calendar.js';
const sectionQueries={
 'channel-requests':["SELECT r.channel_id,r.title,r.preferences->>'topic' AS topic,r.preferences->>'language' AS language,r.preferences->>'style' AS style,r.checked_at FROM saas_channel_requests r WHERE r.tenant_id=$1 AND NOT EXISTS(SELECT 1 FROM saas_channels c WHERE c.tenant_id=$1 AND c.id=r.channel_id) ORDER BY checked_at DESC LIMIT 20",['channel_id','title','topic','language','style','checked_at']],
 payments:["SELECT id,name,amount,currency,state,created_at FROM billing_orders WHERE tenant_id=$1 AND currency='XTR' ORDER BY created_at DESC LIMIT 100",['id','name','amount','currency','state','created_at']],
 wallet:["SELECT o.name,p.amount,p.currency,p.paid_at,p.refunded_at FROM billing_payments p JOIN billing_orders o ON o.id=p.order_id AND o.tenant_id=p.tenant_id WHERE p.tenant_id=$1 AND p.currency='XTR' ORDER BY paid_at DESC LIMIT 100",['name','amount','currency','paid_at','refunded_at']],
 ai:["SELECT starts_at,ends_at,limits->'ai'->'tenant'->>'monthlyTokens' AS monthly_tokens,limits->'ai'->'tenant'->>'monthlyMicrousd' AS monthly_microusd FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL AND starts_at<=now() AND ends_at>now() ORDER BY starts_at DESC LIMIT 1",['starts_at','ends_at','monthly_tokens','monthly_microusd']],
 channels:['SELECT id,title,verified,paused,publication_mode,time_zone,quiet_start,quiet_end FROM saas_channels WHERE tenant_id=$1 ORDER BY created_at LIMIT 100',['id','title','verified','paused','publication_mode','time_zone','quiet_start','quiet_end']],
 drafts:[`SELECT p.id,p.channel_id,p.kind,p.body,p.state,p.created_at,(${manualDraftPredicate}) AS editable FROM saas_posts p WHERE p.tenant_id=$1 AND p.state IN ('draft','approved') ORDER BY p.created_at DESC LIMIT 100`,['id','channel_id','kind','body','state','created_at']],
 posts:["SELECT id,channel_id,kind,body,state,created_at FROM saas_posts WHERE tenant_id=$1 AND state='sent' ORDER BY created_at DESC LIMIT 100",['id','channel_id','kind','body','state','created_at']],
 sources:["SELECT s.id,s.channel_id,s.kind,s.uri,s.permission,s.enabled,COALESCE(p.review_state,'unconsented') AS review_state,p.rights,p.expires_at FROM saas_sources s LEFT JOIN saas_source_permissions p ON p.tenant_id=s.tenant_id AND p.channel_id=s.channel_id AND p.source_id=s.id WHERE s.tenant_id=$1 ORDER BY s.created_at LIMIT 100",['id','channel_id','kind','uri','permission','enabled','review_state','rights','expires_at']],
 schedule:[scheduleListSql,['title','channel_id','post_id','scheduled_at','state','mode']],
 usage:['SELECT day,published,pending,uncertain,spent_microusd FROM saas_usage WHERE tenant_id=$1 ORDER BY day DESC LIMIT 31',['day','published','pending','uncertain','spent_microusd']],
 support:['SELECT id,subject,state,created_at FROM saas_support_tickets WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 100',['id','subject','state','created_at']],
 profiles:['SELECT id,title,profile FROM saas_channels WHERE tenant_id=$1 LIMIT 100',['id','title','profile']]
};
const webCookie=req=>String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-sp_web='))?.slice('__Host-sp_web='.length);
const accountCookie=req=>String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-sp_account='))?.slice('__Host-sp_account='.length);
const accountHeader=(value,ttl)=>({'Set-Cookie':'__Host-sp_account='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+ttl});
const webHeader=(value,ttl)=>({'Set-Cookie':'__Host-sp_web='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+ttl});
const files={'/subscription/otp-input.js':['otp-input.js','text/javascript; charset=utf-8'],'/subscription/fa-localization.js':['fa-localization.js','text/javascript; charset=utf-8'],'/subscription/media-web.js':['media-web.js','text/javascript; charset=utf-8'],'/subscription/ai-runtime-web.js':['ai-runtime-web.js','text/javascript; charset=utf-8'],'/subscription/economics.js':['economics.js','text/javascript; charset=utf-8'],'/subscription/bluepal-web.js':['bluepal-web.js','text/javascript; charset=utf-8'],'/subscription/private-web.js':['private-web.js','text/javascript; charset=utf-8'],'/subscription/setup/':['setup.html','text/html; charset=utf-8'],'/subscription/setup.js':['setup.js','text/javascript; charset=utf-8'],'/subscription/setup.css':['setup.css','text/css; charset=utf-8'],'/subscription/':['index.html','text/html; charset=utf-8'],'/subscription/miniapp/':['index.html','text/html; charset=utf-8'],'/subscription/index.html':['index.html','text/html; charset=utf-8'],'/subscription/dashboard.js':['dashboard.js','text/javascript; charset=utf-8'],'/subscription/app.js':['app.js','text/javascript; charset=utf-8'],'/subscription/style.css':['style.css','text/css; charset=utf-8'],'/subscription/styles.css':['styles.css','text/css; charset=utf-8']};
// Immutable per-process revision of shipped public assets and package release.
const packageBytes=readFileSync(new URL('../package.json',import.meta.url));
const releaseNotes=JSON.parse(readFileSync(new URL('../web/release.json',import.meta.url),'utf8'));
const packageVersion=JSON.parse(packageBytes).version;
if(releaseNotes.version!==packageVersion||!/^\d+\.\d+\.\d+(?:[-.][a-zA-Z0-9.-]+)?$/.test(packageVersion)||!['fa','ckb','en'].every(lang=>Array.isArray(releaseNotes.changes?.[lang])&&releaseNotes.changes[lang].length>=1&&releaseNotes.changes[lang].length<=8&&releaseNotes.changes[lang].every(x=>typeof x==='string'&&x.trim().length>0&&x.length<=240)))throw Error('Missing or invalid current release notes');
const releaseHash=createHash('sha256').update(packageBytes);
for(const name of readdirSync(new URL('../web/',import.meta.url)).filter(n=>/\.(?:js|css|html|json)$/.test(n)).sort()){
 releaseHash.update(name).update(readFileSync(new URL('../web/'+name,import.meta.url)));
}
const webRevision=releaseHash.digest('hex');
export function createHandler({starsRuntime,mediaRuntime,aiAdmission,publicationAdmission,economics,accountWeb,operations,privateWeb,store,ready,redis,bot,sessionKey,botToken,webhookSecret,origin,billing,customerActions,adminAuth,adminApi,adminEnrollment,refundService,receiptRecovery,profileService,supportService,draftSubsystem,sourceRefresh,analytics,memberAnalytics,memberSampling,financeReporting,scheduleSubsystem,notificationService,mediaBridge,bluepalService}){
 return async function(req,res){
  try{
   const url=new URL(req.url,'http://localhost'),path=url.pathname,method=req.method;
   if(method==='GET'&&path==='/healthz'){try{await ready();return send(res,200,{status:'ready',customerBot:bot?.canReceive?await bot.canReceive():!!bot,livePublish:publicationAdmission?(await publicationAdmission.status()).active:false})}catch{return send(res,503,{status:'unready'})}}
   if(method==='GET'&&path==='/subscription/setup'){res.writeHead(308,{Location:'/subscription/setup/'});return res.end()}
   if(method==='GET'&&path==='/subscription/miniapp'){res.writeHead(308,{Location:'/subscription/miniapp/'});return res.end()}
   if(method==='GET'&&path==='/subscription'){res.writeHead(308,{Location:'/subscription/'});return res.end()}
   if(method==='GET'&&path==='/subscription/version.json')return send(res,200,{revision:webRevision,version:packageVersion,changes:{fa:releaseNotes.changes.fa,ckb:releaseNotes.changes.ckb,en:releaseNotes.changes.en}});
   if(method==='GET'&&files[path]){
    const [file,type]=files[path];let data;try{data=await readFile(new URL('../web/'+file,import.meta.url))}catch{return send(res,404,{error:'asset_unavailable'})}
    const isSetup=path.startsWith('/subscription/setup'),isMiniApp=path==='/subscription/miniapp/';
    if(file==='index.html')data=Buffer.from(data.toString('utf8').replace('name="sendpost-release" content=""','name="sendpost-release" content="'+webRevision+'"'));
    // The provider SDK is enabled only on the customer Mini App document, never on the standalone manager sign-in page.
    if(isMiniApp)data=Buffer.from(data.toString('utf8').replace('<script type="module"', '<script src="https://telegram.org/js/telegram-web-app.js?65"></script>\n<script type="module"'));
    const script=isMiniApp?"'self' https://telegram.org/js/telegram-web-app.js":"'self'",frame=isSetup?"'none'":"https://web.telegram.org https://*.telegram.org";
    res.writeHead(200,{...headers,'Content-Type':type,'Content-Security-Policy':"default-src 'self'; script-src "+script+"; style-src 'self'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; frame-ancestors "+frame+"; base-uri 'none'; form-action 'self'; object-src 'none'"});return res.end(data)
   }
   // blupal.top does not document a webhook signature. It is an untrusted
   // notification only: a matching durable invoice is polled with its sealed key.
   if(method==='POST'&&path==='/subscription/bluepal/webhook'){
    if(url.search||!bluepalService?.webhook)return send(res,503,{error:'webhook_unavailable'});
    const n=await redis.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",{keys:['saas:blupal:webhook'],arguments:[]});
    if(!Number.isSafeInteger(n)||n>120)return send(res,429,{error:'rate_limit'});
    let payload;try{payload=await body(req,8192);}catch{return send(res,400,{error:'invalid_webhook'})}
    const result=await bluepalService.webhook(payload);
    return result?.received===true?send(res,200,{received:true}):send(res,400,{error:'invalid_webhook'});
   }
   if(method==='POST'&&path==='/subscription/telegram'){
    if(!bot||!webhookSecret)return send(res,503,{error:'bot_disabled'});
    if(!equal(req.headers['x-telegram-bot-api-secret-token'],webhookSecret))return send(res,401,{error:'invalid_webhook'});
    const update=await body(req),secret=req.headers['x-telegram-bot-api-secret-token'];if(update?.message?.refunded_payment){if(!receiptRecovery)return send(res,503,{error:'refund_reconciliation_unavailable'});const outcome=await receiptRecovery.acceptRefund({update,secret});if(!['applied','duplicate','review'].includes(outcome?.status))return send(res,503,{error:'refund_reconciliation_pending'});return send(res,200,{ok:true})}if(update?.message?.successful_payment&&!receiptRecovery)return send(res,503,{error:'receipt_recovery_unavailable'});const outcome=await bot.handleUpdate(update,{webhookSecret:secret});if(update?.message?.successful_payment&&!['payment_recorded','payment_review','duplicate'].includes(outcome?.status))return send(res,503,{error:'payment_reconciliation_pending'});return send(res,200,{ok:true})
   }
   if(!path.startsWith('/subscription/api/'))return send(res,404,{error:'not_found'});
   // This is a workspace selector, not authentication. A Telegram workspace must present its own signed session.
   const telegramWorkspace=req.headers['x-sendpost-workspace']==='telegram';
   if(telegramWorkspace&&(path.startsWith('/subscription/api/admin/')||['/subscription/api/auth/admin','/subscription/api/auth/enroll','/subscription/api/auth/web-login','/subscription/api/auth/web-claim','/subscription/api/auth/account'].includes(path)))return send(res,403,{error:'permission_denied'});
   if(method==='POST'&&(!origin||req.headers.origin!==origin))return send(res,403,{error:'invalid_origin'});
   if(method==='POST'&&['/subscription/api/auth/web-login','/subscription/api/auth/web-claim'].includes(path)){
    if(await operations?.maintenance())return send(res,503,{error:'maintenance'});
    if(!privateWeb)return send(res,503,{error:'web_unavailable'});
    if(url.search)return send(res,400,{error:'invalid_request'});
    if(adminCookie(req)&&await adminAuth?.authenticate(adminCookie(req)))return send(res,409,{error:'sign_out_first'});
    const input=await body(req);
    const key=createHash('sha256').update(String(typeof input?.username==='string'?input.username:'').slice(0,48)).digest('hex');
    // Shared hard ceiling protects the memory-limited API behind the reverse proxy.
    for(const [name,max] of [['all',60],[key,6]]){
     const n=await redis.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",{keys:['saas:web-auth:'+name],arguments:[]});
     if(!Number.isSafeInteger(n)||n>max)return send(res,429,{error:'rate_limit'});
    }
    const token=await privateWeb.authenticate(input,path.endsWith('/web-claim'));
    return token?send(res,200,{ok:true},webHeader(token,43200)):send(res,401,{error:'invalid_credentials'});
   }
   if(method==='POST'&&path==='/subscription/api/auth/account'){
    if(!accountWeb||!await bot?.canReceive()||await operations?.maintenance())return send(res,503,{error:'account_unavailable'});
    if(url.search||webCookie(req)||adminCookie(req)||cookie(req)||req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')return send(res,403,{error:'standalone_web_only'});
    const n=await redis.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",{keys:['saas:account:login'],arguments:[]});
    if(!Number.isSafeInteger(n)||n>100)return send(res,429,{error:'rate_limit'});
    const input=await body(req);
    const token=await accountWeb.exchange(input?.code);
    return token?send(res,200,{ok:true},accountHeader(token,3600)):send(res,401,{error:'invalid_credentials'});
   }
   if(method==='POST'&&path==='/subscription/api/auth/telegram'){
    if(await operations?.maintenance())return send(res,503,{error:'maintenance'});
    const token=typeof botToken==='function'?await botToken():botToken;
    if(!token)return send(res,503,{error:'bot_disabled'});
    if(!telegramWorkspace&&(adminCookie(req)||webCookie(req)||accountCookie(req)))return send(res,409,{error:'sign_out_first'});
    const n=await redis.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",{keys:['saas:tg:auth'],arguments:[]});
    if(!Number.isSafeInteger(n)||n>180)return send(res,429,{error:'rate_limit'});
    const b=await body(req);let identity;
    try{identity=validateInitData(b.initData,token)}catch{return send(res,401,{error:'invalid_telegram_proof'})}
    const u=await store.getCustomer(identity.id);if(!u||!['customer','channel_manager'].includes(u.role))return send(res,403,{error:'account_disabled'});
    const proof=new URLSearchParams(b.initData).get('hash');
    const fresh=await store.query('INSERT INTO saas_login_proofs(proof,expires_at) VALUES($1,now()+interval \'15 minutes\') ON CONFLICT DO NOTHING',[createHash('sha256').update(proof).digest('hex')]);
    if(fresh.rowCount!==1){const existing=readSession(cookie(req),sessionKey);if(existing?.userId!==identity.id)return send(res,409,{error:'proof_already_used'})}
    const s=createSession(u.id,sessionKey);return send(res,200,{ok:true},{'Set-Cookie':'sp_session='+s+'; Path=/subscription/; Secure; HttpOnly; SameSite=None; Partitioned; Max-Age=86400'})
   }
   if(method==='POST'&&path==='/subscription/api/auth/enroll'){
    if(!adminEnrollment)return send(res,503,{error:'enrollment_unavailable'});
    const b=await body(req);
    const result=await adminEnrollment.enroll({token:b.token,username:b.username,password:b.password,seed:b.seed,otp:b.otp,clientKey:req.socket.remoteAddress||'unknown'});
    return result?send(res,200,{ok:true}):send(res,401,{error:'enrollment_denied'})
   }
   if(method==='POST'&&path==='/subscription/api/auth/admin'){
    if(!adminAuth)return send(res,503,{error:'admin_not_configured'});
    const b=await body(req);
    const auth=await adminAuth.login({username:b.username,password:b.password,otp:b.otp,clientKey:req.socket.remoteAddress||'unknown'});
    if(!auth)return send(res,401,{error:'invalid_credentials'});
    return send(res,200,{ok:true},{'Set-Cookie':'__Host-sp_admin='+auth.token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=1800'})
   }
   const at=telegramWorkspace?null:adminCookie(req),principal=adminAuth&&at?await adminAuth.authenticate(at):null;
   if(principal){
    if(method==='GET'&&path==='/subscription/api/session')return send(res,200,{user:{displayName:principal.username,role:principal.role},tenant:{name:'SendPost Administration'},csrfToken:adminAuth.csrfForToken(at)});
    if(method==='POST'&&!adminAuth.validCsrf(at,req.headers['x-csrf-token']))return send(res,403,{error:'csrf_failed'});
    if(method==='POST'&&path==='/subscription/api/auth/logout'){await adminAuth.logout(at);return send(res,200,{ok:true},{'Set-Cookie':'__Host-sp_admin=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0'})}
    if(!path.startsWith('/subscription/api/admin/')||!adminApi)return send(res,403,{error:'permission_denied'});
    if(!['GET','POST'].includes(method))return send(res,405,{error:'method_not_allowed'});
    if(method==='POST'&&['/subscription/api/admin/bot-health','/subscription/api/admin/provider-catalog'].includes(path)){
     const catalog=path.endsWith('/provider-catalog');const k='saas:'+(catalog?'provider-catalog':'bot-health')+':'+principal.id;const n=await redis.incr(k);if(n===1)await redis.expire(k,60);if(n>(catalog?2:3))return send(res,429,{error:'rate_limit'});
    }
    if(path==='/subscription/api/admin/ai-runtime'){
     if(principal.role!=='super_admin')return send(res,403,{error:'permission_denied'});
     if(url.search)return send(res,400,{error:'invalid_request'});
     if(!aiAdmission)return send(res,503,{error:'ai_runtime_unavailable'});
     if(method==='POST'){const k='saas:ai-runtime-admin:'+principal.id,n=await redis.incr(k);if(n===1)await redis.expire(k,60);if(n>8)return send(res,429,{error:'rate_limit'})}
     try{const r=method==='GET'?await aiAdmission.status(principal):await aiAdmission.mutate(principal,await body(req));return send(res,200,r)}
     catch(e){const safe=['permission_denied','revision_conflict','explicit_confirmation_required','invalid_runtime_configuration','credential_missing','catalog_unavailable','model_pair_unavailable','maintenance','budget_exhausted'];const code=safe.includes(e?.code)?e.code:'ai_runtime_unavailable';return send(res,code==='permission_denied'?403:code==='ai_runtime_unavailable'?503:409,{error:code})}
    }
    if(path==='/subscription/api/admin/economics'){
     if(!economics||principal.role!=='super_admin')return send(res,403,{error:'permission_denied'});
     if(url.search)return send(res,400,{error:'invalid_request'});
     const result=await economics(principal,method==='POST'?await body(req):undefined);
     return send(res,result.status,result.body);
    }
    if(path==='/subscription/api/admin/stars'){
     if(url.search)return send(res,400,{error:'invalid_request'});
     if(!starsRuntime)return send(res,503,{error:'stars_unavailable'});
     const r=await starsRuntime.admin(principal,method,method==='POST'?await body(req):undefined);return send(res,r.status,r.body);
    }
    if(path==='/subscription/api/admin/bluepal'){
     if(principal.role!=='super_admin')return send(res,403,{error:'permission_denied'});
     if(url.search)return send(res,400,{error:'invalid_request'});
     if(!bluepalService)return send(res,503,{error:'bluepal_unavailable'});
     if(method==='POST'){const k='saas:bluepal-admin:'+principal.id;const n=await redis.incr(k);if(n===1)await redis.expire(k,60);if(n>12)return send(res,429,{error:'rate_limit'})}
     try{const r=await bluepalService.admin(principal,method==='POST'?await body(req):undefined);return send(res,200,r)}catch(e){return bluepalError(res,e)}
    }
    if(path==='/subscription/api/admin/media-storage'){
     if(principal.role!=='super_admin')return send(res,403,{error:'permission_denied'});
     if(url.search)return send(res,400,{error:'invalid_request'});
     if(!mediaRuntime)return send(res,503,{error:'media_unavailable'});
     const input=method==='POST'?await body(req,1024):undefined;
     if(input?.action==='verify'){const k='saas:media-certify:'+principal.id,n=await redis.incr(k);if(n===1)await redis.expire(k,60);if(n>2)return send(res,429,{error:'rate_limit'})}
     const r=await mediaRuntime.admin(principal,method,input);return send(res,r.status,r.body);
    }
    if(operations&&['/subscription/api/admin/operations','/subscription/api/admin/plan-templates'].includes(path)){
     if(url.search)return send(res,400,{error:'invalid_request'});
     const r=await operations.handle(principal,path.split('/').at(-1),method,method==='POST'?await body(req):null);
     return send(res,r.status,r.body);
    }
    if(path==='/subscription/api/admin/web-invites'&&privateWeb){
     if(url.search)return send(res,400,{error:'invalid_request'});
     if(method==='POST'){
      const k='saas:invite:'+principal.id;const n=await redis.incr(k);if(n===1)await redis.expire(k,60);
      if(n>12)return send(res,429,{error:'rate_limit'});
     }
     const result=await privateWeb.admin(principal,method,method==='POST'?await body(req):null);
     return send(res,result.status,result.body);
    }
    const result=await adminApi({principal,section:path.slice('/subscription/api/admin/'.length),method,body:method==='POST'?await body(req):undefined,query:url.searchParams});
    return result.status===200&&result.attachment?sendCsv(res,result.attachment):send(res,result.status,result.body)
   }
   const webToken=telegramWorkspace?null:webCookie(req),accountToken=telegramWorkspace?null:accountCookie(req);
   if(accountToken&&(webToken||cookie(req)))return send(res,409,{error:'sign_out_first'});
   const session=webToken?await privateWeb?.session(webToken):accountToken?await accountWeb?.session(accountToken):readSession(cookie(req),sessionKey);if(!session)return send(res,401,{error:'authentication_required'});
   if(path!=='/subscription/api/member-sampling'&&!webToken&&bot?.canReceive&&!await bot.canReceive())return send(res,503,{error:'bot_disabled'});
   const u=await store.getCustomer(session.userId);if(!u)return send(res,403,{error:'account_disabled'});
   // Admin requires separate enrolled MFA; Telegram login alone is not sufficient.
   if(path.startsWith('/subscription/api/admin/')||!['customer','channel_manager'].includes(u.role))return send(res,403,{error:'privileged_mfa_required'});
   const key='saas:api:'+u.id;const count=await redis.incr(key);if(count===1)await redis.expire(key,60);if(count>120)return send(res,429,{error:'rate_limit'});
   const bridgeSection=path.slice('/subscription/api/'.length);
   if(!['session','auth/logout','support','support-messages','support-reply','notifications','notification-read','schedule-cancel','member-sampling'].includes(bridgeSection)&&!(method==='GET'&&bridgeSection==='schedule')&&await operations?.maintenance())return send(res,503,{error:'maintenance'});
   if(webToken||accountToken){
    if(session.tenantId!==u.tenantId||u.role!=='customer')return send(res,403,{error:'permission_denied'});
    if(method==='POST'){
     requireCsrf(session.csrf,req.headers['x-csrf-token']);
     if(bridgeSection==='auth/logout'){
      if(accountToken){await accountWeb.logout(accountToken);return send(res,200,{ok:true},accountHeader('',0))}
      await privateWeb.logout(webToken);return send(res,200,{ok:true},webHeader('',0));
     }
    }
    if(bridgeSection==='bluepal'){
     if(!['GET','POST'].includes(method))return send(res,405,{error:'method_not_allowed'});
     if(url.search)return send(res,400,{error:'invalid_request'});
     if(!bluepalService)return send(res,503,{error:'bluepal_unavailable'});
     if(method==='POST'){const k='saas:bluepal-customer:'+u.id;const n=await redis.incr(k);if(n===1)await redis.expire(k,60);if(n>6)return send(res,429,{error:'rate_limit'})}
     try{const r=await bluepalService.customer({userId:u.id,tenantId:u.tenantId,authMode:accountToken?'account':'web'},method==='POST'?await body(req):undefined);return send(res,200,r)}catch(e){return bluepalError(res,e)}
    }
    if(webToken&&bridgeSection==='web-brief'&&['GET','POST'].includes(method)&&!url.search){
     const r=await privateWeb.brief(webToken,method,method==='POST'?await body(req):null);
     return send(res,r.status,r.body);
    }
    const sections=method==='POST'?['support','support-reply','notification-preferences','notification-read','settings']:
     ['session','dashboard','notifications','notification-preferences','support','support-messages','settings'];
    if(webToken&&!sections.includes(bridgeSection))return send(res,403,{error:'private_workspace_only'});
   }
   if(bridgeSection==='bluepal')return send(res,403,{error:'standalone_web_only'});
   if(bridgeSection==='member-sampling'){
    if(!['GET','POST'].includes(method))return send(res,405,{error:'method_not_allowed'});
    if(!memberSampling)return send(res,503,{error:'member_count_unavailable'});
    let r;
    if(method==='GET'){const query=exactQuery(url.searchParams,['channelId']);r=query.channelId?await memberSampling.status(u,query):await memberSampling.list(u);}
    else{
     requireCsrf(session.csrf,req.headers['x-csrf-token']);exactQuery(url.searchParams,[]);
     const input=await body(req,1024);
     if(input?.enabled===true&&await operations?.maintenance())return send(res,503,{error:'maintenance'});
     r=await memberSampling.set(u,input);
    }
    return send(res,r.ok?200:r.code==='permission_denied'?403:r.code==='rate_limit'?429:r.code==='invalid_request'?400:r.code==='sampling_not_changed'?409:503,r);
   }
   if(bridgeSection==='channel-members'){
    if(method!=='POST')return send(res,405,{error:'method_not_allowed'});
    requireCsrf(session.csrf,req.headers['x-csrf-token']);exactQuery(url.searchParams,[]);
    if(!memberAnalytics)return send(res,503,{error:'member_count_unavailable'});
    const r=await memberAnalytics.observe(u,await body(req,1024));
    return send(res,r.ok?200:r.code==='permission_denied'?403:r.code==='rate_limit'?429:r.code==='invalid_request'?400:503,r);
   }
   if(isMediaBridgeRoute(bridgeSection)){
    if(method==='POST')requireCsrf(session.csrf,req.headers['x-csrf-token']);
    if(!mediaBridge&&!mediaRuntime)return send(res,503,{error:'media_unavailable'});
    if(['media-upload','media-download'].includes(bridgeSection)){
     const mk='saas:'+bridgeSection+':'+u.id;const n=await redis.incr(mk);if(n===1)await redis.expire(mk,60);if(n>(bridgeSection==='media-upload'?2:12))return send(res,429,{error:'rate_limit'});
    }
    const r=await (mediaRuntime?mediaRuntime.bridge({section:bridgeSection,method,req,url,user:u}):mediaBridge({section:bridgeSection,method,req,url,user:u}));
    if(r.bytes){res.writeHead(r.status,{...headers,...r.headers});return res.end(r.bytes)}
    return send(res,r.status,r.body);
   }
   if(method==='POST'){requireCsrf(session.csrf,req.headers['x-csrf-token']);if(path==='/subscription/api/auth/logout')return send(res,200,{ok:true},{'Set-Cookie':'sp_session=; Path=/subscription/; Secure; HttpOnly; SameSite=None; Partitioned; Max-Age=0'});const section=path.slice('/subscription/api/'.length);if(['notification-preferences','notification-read'].includes(section)){
    if(!notificationService)return send(res,503,{error:'notification_unavailable'});
    const b=await body(req),field=section==='notification-preferences'?'preferences':'notificationId';
    if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==1||!Object.hasOwn(b,field))return send(res,400,{error:'invalid_notification_request'});
    try{const scope={tenantId:u.tenantId,actorId:u.id};const r=section==='notification-preferences'?{ok:true,preferences:await notificationService.updatePreferences({...scope,preferences:b.preferences})}:await notificationService.acknowledge({...scope,notificationId:b.notificationId});return send(res,200,r)}
    catch(e){return send(res,e?.code==='ACCESS_DENIED'?403:400,{error:'notification_operation_denied'})}
   }if(section==='automatic-publication'){if(!scheduleSubsystem?.automatic)return send(res,503,{error:'automatic_unavailable'});exactQuery(url.searchParams,[]);const r=await scheduleSubsystem.automatic.consent(u,await body(req));return send(res,r.ok?200:r.code==='permission_denied'?403:409,r)}if(section==='scheduled-drafts'){if(!scheduleSubsystem?.scheduled)return send(res,503,{error:'scheduled_draft_unavailable'});exactQuery(url.searchParams,[]);const r=await scheduleSubsystem.scheduled.customer.consent(u,await body(req));return send(res,r.ok?200:r.code==='permission_denied'?403:409,r)}if(section==='schedule-config'){if(!scheduleSubsystem)return send(res,503,{error:'schedule_unavailable'});const r=await scheduleSubsystem.customer.configure(u,await body(req));return send(res,r.ok?200:409,r)}if(section==='source-supplied'){if(!sourceRefresh)return send(res,503,{error:'source_ingestion_unavailable'});const r=await sourceRefresh.customer.ingestSupplied(u,await body(req));return send(res,r.ok?200:409,r)}if(section==='draft-generate'){if(!draftSubsystem)return send(res,503,{error:'ai_disabled'});const r=await draftSubsystem.customer.prepare(u,await body(req));return send(res,r.ok?200:409,r)}if(!customerActions||!['settings','support','drafts','draft-manage','channels','sources','schedule','schedule-cancel','source-consent','source-revoke','profiles','profile-samples','profile-sample-revoke','support-reply'].includes(section))return send(res,501,{error:'operation_not_enabled'});if(section==='schedule-cancel')exactQuery(url.searchParams,[]);const r=await customerActions(u,section,await body(req));return send(res,r.ok?200:section==='schedule-cancel'&&r.code==='permission_denied'?403:409,r)}
   if(method!=='GET')return send(res,405,{error:'method_not_allowed'});
   if(path==='/subscription/api/session')return send(res,200,{user:{displayName:u.displayName,role:u.role,locale:u.locale},tenant:{name:u.tenantName},csrfToken:session.csrf,authMode:webToken||accountToken?'web':'telegram',...(webToken||accountToken?{webUntil:session.webUntil}:{}),...(accountToken?{linkedAccount:true}:{})});
   const section=path.slice('/subscription/api/'.length);
   if(section==='dashboard'){
    const [channels,posts]=await Promise.all([store.listChannels(u.id),store.tenantQuery(u.tenantId,"SELECT count(*)::int AS count FROM saas_posts WHERE tenant_id=$1 AND state='sent'",[u.tenantId])]);
    return send(res,200,{metrics:[{key:'channels',value:channels.length},{key:'published',value:posts.rows[0].count}],channels,entitlement:billing?await billing.entitlement(u.tenantId):null})
   }
   if(section==='publication-status'){const status=publicationAdmission?await publicationAdmission.status():null;return send(res,200,{enabled:status?.active===true,revision:status?.active===true?status.revision:null})}
   if(section==='analytics'){
    if(!analytics)return send(res,503,{error:'analytics_unavailable'});
    const x=exactQuery(url.searchParams,['channelId','from','to','timezone']);const r=await analytics.report(u,x);return send(res,r.ok?200:409,r);
   }
   if(['finance-report','finance-report-csv'].includes(section)){
    if(u.role!=='customer')return send(res,403,{error:'permission_denied'});
    if(!financeReporting)return send(res,503,{error:'finance_unavailable'});
    try{const x=financeQuery(url.searchParams);const r=await financeReporting[section==='finance-report'?'customerReport':'customerCsv']({tenantId:u.tenantId,userId:u.id,...x});return section==='finance-report'?send(res,200,r):sendCsv(res,r)}catch(e){const code=['ACCESS_DENIED','EXPORT_ROW_LIMIT'].includes(e?.code)?e.code:'invalid_finance_request';return send(res,code==='ACCESS_DENIED'?403:400,{error:code})}
   }
   if(section==='automatic-publication'){if(!scheduleSubsystem?.automatic)return send(res,503,{error:'automatic_unavailable'});exactQuery(url.searchParams,[]);const r=await scheduleSubsystem.automatic.list(u);return send(res,r.ok?200:r.code==='permission_denied'?403:409,r)}
   if(section==='scheduled-drafts'){if(!scheduleSubsystem?.scheduled)return send(res,503,{error:'scheduled_draft_unavailable'});exactQuery(url.searchParams,[]);const r=await scheduleSubsystem.scheduled.customer.list(u);return send(res,r.ok?200:r.code==='permission_denied'?403:409,r)}
   if(['schedule-config','schedule-preview'].includes(section)){
    if(!scheduleSubsystem)return send(res,503,{error:'schedule_unavailable'});
    const x=exactQuery(url.searchParams,section==='schedule-preview'?['day']:[]);if(section==='schedule-preview'&&!x.day)return send(res,400,{error:'invalid_request'});
    const r=section==='schedule-preview'?await scheduleSubsystem.customer.preview(u,x):await scheduleSubsystem.customer.listConfig(u);return send(res,r.ok?200:409,r);
   }
   if(section==='source-quality'){
    if(!sourceRefresh)return send(res,503,{error:'source_quality_unavailable'});
    const channelId=url.searchParams.get('channelId');if(typeof channelId!=='string'||! /^-100\d{1,13}$/.test(channelId))return send(res,400,{error:'invalid_channel'});
    const r=await sourceRefresh.customer.quality(u,{channelId});return send(res,r.ok?200:409,{...r,networkEnabled:r.networkEnabled===true});
   }
   if(section==='plans'){
    const rows=await store.query("SELECT v.name,v.duration_days,v.limits->>'channels' AS channels,v.limits->>'posts' AS posts FROM billing_plan_versions v JOIN billing_plans p ON p.current_version_id=v.id AND p.id=v.plan_id WHERE p.id IN ('basic','plus','pro','business') OR (p.active AND v.stars_enabled) ORDER BY (v.limits->>'channels')::int LIMIT 20");
    return send(res,200,{items:rows.rows,columns:['name','duration_days','channels','posts'].map(key=>({key}))});
   }
   if(section==='media'){if(url.search)return send(res,400,{error:'invalid_request'});return send(res,200,mediaRuntime?await mediaRuntime.customerStatus(u):{enabled:false,items:[],code:'media_storage_unavailable'});}
   if(section==='draft-generation'){
    const requestId=url.searchParams.get('requestId');
    if(!draftSubsystem)return send(res,200,{enabled:false,items:[],code:'ai_disabled'});
    const available=await draftSubsystem.customer.availability?.(u)??{enabled:false,code:'ai_disabled'};
    if(requestId===null)return send(res,200,{...available,items:[]});
    const r=await draftSubsystem.customer.status(u,{requestId});return send(res,200,{enabled:available.enabled===true,...r});
   }
   if(['notification-preferences','notifications'].includes(section)){
    if(!notificationService)return send(res,503,{error:'notification_unavailable'});
    const scope={tenantId:u.tenantId,actorId:u.id};try{exactQuery(url.searchParams,[]);const r=section==='notification-preferences'?await notificationService.preferences(scope):await notificationService.list(scope);return send(res,200,r)}catch(e){return send(res,e?.code==='ACCESS_DENIED'?403:400,{error:'notification_operation_denied'})}
   }
   if(['support','support-messages'].includes(section)){
    if(!supportService)return send(res,503,{error:'support_unavailable'});
    const scope={tenantId:u.tenantId,actorId:u.id};let r;
    if(section==='support-messages'){const ticketId=url.searchParams.get('ticketId');if(typeof ticketId!=='string'||! /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(ticketId))return send(res,400,{error:'invalid_ticket'});r=await supportService.messages({...scope,ticketId})}
    else r=await supportService.tickets(scope);
    const cols=section==='support'?['id','subject','state','created_at','updated_at','closed_at']:['id','author_kind','body','created_at'];
    return send(res,r.ok?200:403,{...r,columns:cols.map(key=>({key}))});
   }
   if(section==='profiles'){
    if(!profileService)return send(res,503,{error:'profile_unavailable'});
    const items=await profileService.list({tenantId:u.tenantId,actorId:u.id});return send(res,200,{items,columns:['channelId','title','revision','profile','limits'].map(key=>({key}))});
   }
   if(section==='profile-samples'){
    if(!profileService)return send(res,503,{error:'profile_unavailable'});
    const channelId=url.searchParams.get('channelId');if(typeof channelId!=='string'||!/^\-100\d{1,13}$/.test(channelId))return send(res,400,{error:'invalid_channel'});
    const items=await profileService.listSamples({tenantId:u.tenantId,actorId:u.id,channelId});return items===null?send(res,403,{error:'permission_denied'}):send(res,200,{items});
   }
   if(section==='settings')return send(res,200,{items:[{displayName:u.displayName,locale:u.locale}],columns:[{key:'displayName'},{key:'locale'}]});
   if(section==='subscription'&&billing){
    const active=await billing.entitlement(u.tenantId);
    const items=active?[{plan_id:active.plan_id,starts_at:active.starts_at,ends_at:active.ends_at,channels:active.limits?.channels,posts:active.limits?.posts,source:active.source}]:[];
    return send(res,200,{items,columns:['plan_id','starts_at','ends_at','channels','posts','source'].map(key=>({key}))});
   }
   if(sectionQueries[section]){if(section==='schedule')exactQuery(url.searchParams,[]);const [sql,columns]=sectionQueries[section];const r=await store.tenantQuery(u.tenantId,sql,[u.tenantId]);return send(res,200,{items:r.rows,columns:columns.map(key=>({key}))})}
   return send(res,501,{error:'section_not_enabled'})
  }catch(e){if(!res.headersSent)send(res,['invalid_content_type','body_too_large','csrf_failed','invalid_action','invalid_query'].includes(e.message)?400:503,{error:'request_failed'});else res.end()}
 }
}
