import {createServer} from 'node:http';
import {readFileSync,existsSync,unlinkSync,chmodSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createWorker} from '../src/index.js';
import {openData,lease} from './data.js';
import {schedule} from './scheduler.js';

function credentials(dir){
 const file=join(dir,'runtime.json');
 if(!existsSync(file))return null;
 const e=JSON.parse(readFileSync(file,'utf8'));
 for(const [key,expr] of Object.entries({
  TELEGRAM_BOT_TOKEN:/^\d{5,15}:[A-Za-z0-9_-]{16,100}$/,TELEGRAM_WEBHOOK_SECRET:/^[A-Za-z0-9_-]{32,256}$/,
  TELEGRAM_OWNER_ID:/^[1-9]\d{0,15}$/,TELEGRAM_CHANNEL_ID:/^-100\d{7,13}$/,FREEMODEL_API_KEY:/^[!-~]{12,500}$/
 }))if(typeof e[key]!=='string'||!expr.test(e[key]))throw Error('invalid runtime configuration');
 return e;
}
const down=()=>Response.json({ok:false},{status:503});
const listen=(server,...args)=>new Promise((resolve,reject)=>{
 server.once('error',reject);server.listen(...args,()=>{server.off('error',reject);resolve()});
});
const end=server=>server?.listening?new Promise(r=>server.close(r)):Promise.resolve();
export async function start({data='/data',config='/config',socket='/run/editorial/engine.sock',host='0.0.0.0',port=8080,transport=fetch,now=Date.now,scheduled}={}){
 const hash=readFileSync(join(config,'panel.sha256'),'utf8').trim();
 if(!/^[a-f0-9]{64}$/.test(hash))throw Error('panel configuration');
 const secrets=credentials(config);
 const liveFile=join(config,'enabled');
 const release=lease(join(data,'exclusive.lock'));
 let db,scheduler,local,web,timer,ending=false,pending=0,stopped=false;
 const live=()=>!ending&&!!secrets&&existsSync(liveFile)&&readFileSync(liveFile,'utf8').trim()==='live';
 const active=new Set();
 const track=task=>{active.add(task);task.finally(()=>active.delete(task)).catch(()=>{});return task};
 async function stop(){
  if(stopped)return;
  ending=true;stopped=true;clearInterval(timer);
  await Promise.all([end(web),end(local)]);
  await Promise.allSettled([...active]);scheduler?.close();db?.close();release();
 }
 try{
  db=openData(join(data,'editorial.sqlite3'));
  const editorial=createWorker({now,fetcher:(u,o)=>{
   if(!live())throw Error('transport disabled');
   return transport(u,o);
  }});
  const env={...secrets,PANEL_TOKEN_SHA256:hash,DB:db};
  scheduler=schedule({path:join(data,'jobs.sqlite3'),now,live,scheduled:scheduled??(event=>editorial.scheduled(event,env)),manual:job=>editorial.manual(job,env)});
  env.SCHEDULER=scheduler.api;
  async function route(req,internal){
   const path=req.url;
   if(internal&&path==='/health'&&req.method==='GET'){
    return Response.json({ok:true,active:live(),configured:!!secrets,pending:pending-1,...scheduler.inspect()});
   }
   if(internal?!/^\/panel-api\/[a-z\/-]+$/.test(path):path!=='/telegram')return Response.json({ok:false},{status:404});
   if(!live()&&(!internal||req.method!=='GET'||!['/panel-api/status','/panel-api/db-snapshot','/panel-api/editor','/panel-api/analytics/targets','/panel-api/style-patch'].includes(path)))return down();
   if(!['GET','POST'].includes(req.method))return new Response(null,{status:405});
   const parts=[];let size=0;
   for await (const part of req){size+=part.length;if(size>16384)return new Response(null,{status:413});parts.push(part)}
   const headers=new Headers();
   for(const name of ['authorization','x-telegram-bot-api-secret-token','content-type'])if(req.headers[name])headers.set(name,req.headers[name]);
   const request=new Request('http://localhost'+path,{method:req.method,headers,body:req.method==='POST'?Buffer.concat(parts):undefined});
   if(!live()&&req.method==='POST')return down();
   return editorial.fetch(request,env);
  }
  const listenFor=internal=>createServer({requestTimeout:30000,headersTimeout:12000},(req,res)=>{
   pending++;
   track((async()=>{
    try{
     const result=await route(req,internal),body=Buffer.from(await result.arrayBuffer());
     res.writeHead(result.status,Object.fromEntries(result.headers));res.end(body);
    }catch{if(!res.headersSent)res.writeHead(503);res.end()}
    finally{pending--}
   })());
  });
  if(existsSync(socket)){if(!lstatSync(socket).isSocket())throw Error('unsafe socket');unlinkSync(socket)}
  local=listenFor(true);await listen(local,socket);chmodSync(socket,0o600);
  web=listenFor(false);await listen(web,port,host);
  const tick=()=>track(scheduler.tick());
  timer=setInterval(()=>tick().catch(()=>console.error('scheduler error; no automatic replay')),1000);
  return {stop,tick,url:'http://127.0.0.1:'+web.address().port};
 }catch(err){await stop();throw err}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 process.umask(0o077);
 try{
  const server=await start();
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.stop().catch(()=>{process.exitCode=1}));
 }catch{console.error('Engine startup failed; check mount, state and lock');process.exitCode=1}
}
