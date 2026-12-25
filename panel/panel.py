import os, re, secrets, hashlib, hmac, json, time, asyncio, io
from pathlib import Path

ACTIONS={"pause","resume","auto_on","auto_off","image_on","image_off"}
D=Path(os.environ.get("DATA_DIR","/data"))
WORKER="https://sendpost.hazhanhasani4268.workers.dev/panel-api"
COOKIE="__Host-sendpost"
def parse_link(link):
 m=re.fullmatch(r"https://t\.me/([A-Za-z][A-Za-z0-9_]{4,31})/([1-9][0-9]{0,9})",link.strip())
 if not m: raise ValueError("invalid link")
 return m[1],int(m[2])
def password_hash(p):
 salt=secrets.token_hex(16)
 return salt+":"+hashlib.scrypt(p.encode(),salt=bytes.fromhex(salt),n=16384,r=8,p=1).hex()
def password_ok(p,stored):
 try:
  salt,digest=stored.split(":")
  return hmac.compare_digest(hashlib.scrypt(p.encode(),salt=bytes.fromhex(salt),n=16384,r=8,p=1).hex(),digest)
 except (ValueError,TypeError): return False
BRAND_LIMIT=8*1024*1024
BRAND_HANDLE="@AweneyJiyan"
def brand_image(raw):
 from PIL import Image,ImageDraw,ImageFont,ImageOps
 if not 0<len(raw)<=BRAND_LIMIT:raise ValueError("size")
 with Image.open(io.BytesIO(raw)) as original:
  if original.format not in ("JPEG","PNG","WEBP") or original.width*original.height>16000000 or min(original.size)<64:raise ValueError("image")
  image=ImageOps.exif_transpose(original).convert("RGB")
 image.thumbnail((2048,2048),Image.Resampling.LANCZOS)
 w,h=image.size;unit=min(w,h)
 font=ImageFont.load_default(size=max(9,round(unit*.019)))
 overlay=Image.new("RGBA",image.size);draw=ImageDraw.Draw(overlay)
 bbox=draw.textbbox((0,0),BRAND_HANDLE,font=font)
 tw,th=bbox[2]-bbox[0],bbox[3]-bbox[1]; gap=max(3,round(unit*.004)); mark=max(8,round(unit*.013))
 margin=max(7,round(unit*.016));pad=max(4,round(unit*.005))
 bw=tw+mark+gap+pad*2; bh=max(th,mark)+pad*2
 x=w-margin-bw;y=h-margin-bh
 draw.rounded_rectangle((x,y,x+bw,y+bh),radius=max(3,pad),fill=(6,20,18,40))
 cy=y+bh/2;mx=x+pad;stroke=max(1,round(unit*.0014))
 draw.line((mx,cy+mark*.26,mx+mark*.42,cy-mark*.28,mx+mark*.7,cy+mark*.06,mx+mark,cy-mark*.2),fill=(237,250,241,145),width=stroke,joint="curve")
 tx=mx+mark+gap;ty=y+(bh-th)/2-bbox[1]
 draw.text((tx+1,ty+1),BRAND_HANDLE,font=font,fill=(0,0,0,115))
 draw.text((tx,ty),BRAND_HANDLE,font=font,fill=(249,250,243,145))
 out=io.BytesIO();Image.alpha_composite(image.convert("RGBA"),overlay).convert("RGB").save(out,format="JPEG",quality=92,optimize=True,subsampling=0)
 return out.getvalue()
def brand_signature_digest(digest,stamp,token):
 key=hashlib.sha256(token.encode()).hexdigest().encode()
 return hmac.new(key,("sendpost-brand-v1:"+stamp+":"+digest).encode(),hashlib.sha256).hexdigest()
def brand_signature(raw,stamp,token):
 return brand_signature_digest(hashlib.sha256(raw).hexdigest(),stamp,token)

def message_metrics(messages,allowed):
 """Extract only counts/time for known own-channel posts. Never access text or media."""
 rows=[]
 for m in messages:
  ident=getattr(m,"id",None); views=getattr(m,"views",None); date=getattr(m,"date",None)
  if ident not in allowed or getattr(m,"post",False) is not True or type(views) is not int or not 0<=views<=10**9 or not date:continue
  forwards=getattr(m,"forwards",None)
  if type(forwards) is not int or not 0<=forwards<=10**9:forwards=None
  reactions_obj=getattr(m,"reactions",None)
  counts=[getattr(x,"count",None) for x in (getattr(reactions_obj,"results",None) or [])]
  reactions=sum(counts) if all(type(x) is int and 0<=x<=10**9 for x in counts) and sum(counts)<=10**9 else None
  rows.append({"message_id":ident,"posted_at":int(date.timestamp()*1000),"views":views,"forwards":forwards,"reactions":reactions})
 return rows

def public_status(raw):
 return {k:raw.get(k) for k in ("ok","settings","counts","sources","examples","images","recent","learning","analytics","editor_active","next_slot")}
def read(name):
 try:return json.loads((D/name).read_text())
 except FileNotFoundError:return None
def write(name,value):
 tmp=D/(name+".tmp")
 fd=os.open(tmp,os.O_CREAT|os.O_TRUNC|os.O_WRONLY,0o600)
 with os.fdopen(fd,"w") as f:json.dump(value,f);f.flush();os.fsync(f.fileno())
 os.replace(tmp,D/name)
def build():
 from aiohttp import web, ClientSession, ClientTimeout
 from telethon import TelegramClient
 from telethon.errors import SessionPasswordNeededError
 import qrcode
 sessions={}; failure=[]; tg={"status":"disconnected","client":None,"qr":None,"task":None}; tg_lock=asyncio.Lock(); analytics={"status":"waiting","last":None,"task":None,"attempt":0}; brand_gate=asyncio.Lock()
 def valid(req):
  sid=req.cookies.get(COOKIE,"")
  s=sessions.get(sid)
  if not s or s["expires"]<time.time():return None
  return s
 def auth(req):
  s=valid(req)
  if not s:raise web.HTTPUnauthorized()
  return s
 def csrf(req,s):
  if not hmac.compare_digest(req.headers.get("X-CSRF-Token",""),s["csrf"]):raise web.HTTPForbidden()
 async def body(req):
  try:
   d=await req.json()
   if not isinstance(d,dict):raise ValueError
   return d
  except Exception:raise web.HTTPBadRequest()
 def new_session():
  now=time.time()
  for k in list(sessions):
   if sessions[k]["expires"]<now: sessions.pop(k)
  if len(sessions)>100: sessions.pop(next(iter(sessions)))
  sid=secrets.token_urlsafe(32); s={"csrf":secrets.token_urlsafe(32),"expires":now+86400}
  sessions[sid]=s
  resp=web.json_response({"ok":True})
  resp.set_cookie(COOKIE,sid,secure=True,httponly=True,samesite="Strict",path="/",max_age=86400)
  return resp
 @web.middleware
 async def headers(req,handler):
  try: resp=await handler(req)
  except web.HTTPException as exc:resp=web.Response(status=exc.status,text=exc.text,headers=exc.headers)
  resp.headers.update({"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"})
  return resp
 async def login(req):
  d=await body(req); p=d.get("password","")
  if not isinstance(p,str) or not 12<=len(p)<=256:raise web.HTTPBadRequest(text="حداقل ۱۲ نویسه")
  now=time.time()
  failure[:]=[t for t in failure if t>now-600]
  if len(failure)>=8:raise web.HTTPTooManyRequests()
  stored=read("owner.json")
  if stored:
   good=password_ok(p,stored["hash"])
  else:
   t=d.get("token","")
   good=isinstance(t,str) and hmac.compare_digest(hashlib.sha256(t.encode()).hexdigest(),os.environ["BOOTSTRAP_SHA256"])
  if not good:failure.append(now);raise web.HTTPUnauthorized()
  if not stored:write("owner.json",{"hash":password_hash(p)})
  failure.clear();return new_session()
 async def brand(req):
  stamp=req.headers.get("X-Brand-Time","");signature=req.headers.get("X-Brand-Signature","");digest=req.headers.get("X-Brand-Digest","")
  if not re.fullmatch(r"\d{13}",stamp) or abs(int(time.time()*1000)-int(stamp))>90000 or not re.fullmatch(r"[a-f0-9]{64}",signature) or not re.fullmatch(r"[a-f0-9]{64}",digest):raise web.HTTPForbidden()
  expected=brand_signature_digest(digest,stamp,os.environ["PANEL_TOKEN"])
  if not hmac.compare_digest(signature,expected):raise web.HTTPForbidden()
  n=req.content_length
  if n is not None and (n<0 or n>BRAND_LIMIT):raise web.HTTPRequestEntityTooLarge(max_size=BRAND_LIMIT,actual_size=n)
  if brand_gate.locked():raise web.HTTPTooManyRequests()
  async with brand_gate:
   async def read_image():
    parts=[];size=0
    async for chunk in req.content.iter_chunked(65536):
     size+=len(chunk)
     if size>BRAND_LIMIT:raise web.HTTPRequestEntityTooLarge(max_size=BRAND_LIMIT,actual_size=size)
     parts.append(chunk)
    return b"".join(parts)
   try:raw=await asyncio.wait_for(read_image(),12)
   except (asyncio.IncompleteReadError,asyncio.TimeoutError):raise web.HTTPBadRequest()
   if not hmac.compare_digest(hashlib.sha256(raw).hexdigest(),digest):raise web.HTTPForbidden()
   if not raw:return web.json_response({"ok":True})
   try:result=await asyncio.to_thread(brand_image,raw)
   except Exception:raise web.HTTPBadRequest(text="Unable to process photo")
   return web.Response(body=result,content_type="image/jpeg",headers={"Cache-Control":"no-store"})
 async def health(req):return web.json_response({"ok":True})
 async def index(req):
  return web.FileResponse(Path(__file__).parent/"index.html")
 async def asset(req):
  name=req.match_info["name"]
  if name not in {"app.js","style.css"}:raise web.HTTPNotFound()
  return web.FileResponse(Path(__file__).parent/name)
 async def session(req):
  s=valid(req)
  return web.json_response({"authenticated":bool(s),"setup":not bool(read("owner.json")),"csrf":s["csrf"] if s else None})
 async def logout(req):
  s=auth(req);csrf(req,s);sessions.pop(req.cookies.get(COOKIE),None)
  res=web.json_response({"ok":True});res.del_cookie(COOKIE,path="/");return res
 async def worker(path,action=None,payload=None):
  try:
   async with ClientSession(timeout=ClientTimeout(total=12),headers={"Authorization":"Bearer "+os.environ["PANEL_TOKEN"]}) as cs:
    async with cs.request("POST" if action or payload is not None else "GET",WORKER+path,json={"action":action} if action else payload,allow_redirects=False) as r:
     if r.status!=200:raise ValueError
     data=await r.json()
     if data.get("ok") is not True:raise ValueError
     return data
  except Exception:raise web.HTTPBadGateway(text="ارتباط با ورکر برقرار نیست.")
 async def status(req):
  auth(req); data=public_status(await worker("/status"));data["collector"]={"status":analytics["status"],"last":analytics["last"]};return web.json_response(data)
 async def action(req):
  s=auth(req);csrf(req,s);d=await body(req)
  if d.get("action") not in ACTIONS:raise web.HTTPBadRequest()
  await worker("/action",d["action"]);return web.json_response({"ok":True})
 async def close_tg(logout=False):
  t=tg["task"]
  if t and t is not asyncio.current_task() and not t.done():t.cancel()
  client=tg["client"]
  if client:
   try:
    if logout:await client.log_out()
    else:await client.disconnect()
   except Exception:pass
  tg.update(status="disconnected",client=None,qr=None,task=None)
  if logout:
   for filename in ("telegram.json","telegram.session","telegram.session-journal","telegram.session-wal","telegram.session-shm"):
    (D/filename).unlink(missing_ok=True)
 async def identity(client):
  w=await worker("/status")
  expected=str(w.get("editor_id") or "")
  me=await client.get_me()
  return bool(expected and w.get("editor_active") and me and str(me.id)==expected)
 async def wait_qr(login):
  try:
   await login.wait()
   if await identity(tg["client"]):
    await tg["client"].set_receive_updates(False)
    tg.update(status="connected",qr=None)
   else:
    await close_tg(True);tg["status"]="wrong_account"
  except SessionPasswordNeededError:tg.update(status="password_required",qr=None)
  except asyncio.CancelledError:raise
  except Exception:tg.update(status="expired",qr=None)
 async def telegram_state(req):
  auth(req)
  return web.json_response({"status":tg["status"],"configured":bool(read("telegram.json")),"qr":bool(tg["qr"])})
 async def setup_tg(req):
  s=auth(req);csrf(req,s);d=await body(req)
  async with tg_lock:
   api_id=d.get("api_id","");api_hash=d.get("api_hash","")
   if not isinstance(api_id,str) or not 1<=len(api_id)<=10 or not api_id.isdigit() or not 0<int(api_id)<2147483648 or not isinstance(api_hash,str) or not re.fullmatch(r"[0-9a-fA-F]{32}",api_hash):raise web.HTTPBadRequest(text="مشخصات API نامعتبر")
   w=await worker("/status")
   if not w.get("editor_id") or not w.get("editor_active"):raise web.HTTPConflict(text="ابتدا مدیر دوم را در ربات فعال کنید.")
   await close_tg(True)
   write("telegram.json",{"id":int(api_id),"hash":api_hash})
   try:
    client=TelegramClient(str(D/"telegram.session"),int(api_id),api_hash,receive_updates=True)
    tg["client"]=client
    await asyncio.wait_for(client.connect(),15)
    login=await client.qr_login()
    out=io.BytesIO();qrcode.make(login.url).save(out,format="PNG")
    tg.update(status="scan",qr=out.getvalue())
    tg["task"]=asyncio.create_task(wait_qr(login))
   except Exception:
    await close_tg(True);raise web.HTTPBadGateway(text="اتصال به تلگرام ناموفق بود.")
  return web.json_response({"ok":True})
 async def qr(req):
  auth(req)
  if not tg["qr"]:raise web.HTTPNotFound()
  return web.Response(body=tg["qr"],content_type="image/png")
 async def password(req):
  s=auth(req);csrf(req,s);d=await body(req)
  if tg["status"]!="password_required" or not isinstance(d.get("password"),str):raise web.HTTPBadRequest()
  try:
   await tg["client"].sign_in(password=d["password"])
   if await identity(tg["client"]):
    await tg["client"].set_receive_updates(False)
    tg.update(status="connected",qr=None)
   else:await close_tg(True);tg["status"]="wrong_account"
  except Exception:raise web.HTTPUnauthorized(text="ورود تأیید نشد.")
  return web.json_response({"status":tg["status"]})
 async def disconnect(req):
  s=auth(req);csrf(req,s)
  async with tg_lock:await close_tg(True)
  return web.json_response({"ok":True})
 async def view(req):
  from telethon.tl.types import Channel
  s=auth(req);csrf(req,s);d=await body(req)
  if d.get("authorized")!="on":raise web.HTTPForbidden(text="تأیید مجوز مشاهده الزامی است.")
  try:channel,num=parse_link(d.get("link",""))
  except (ValueError,TypeError,AttributeError):raise web.HTTPBadRequest(text="فقط پیوند یک پست عمومی t.me/channel/123")
  async with tg_lock:
   if tg["status"]!="connected":raise web.HTTPConflict(text="اکانت دوم هنوز متصل نیست.")
   try:
    client=tg["client"]
    if not await identity(client):
     await close_tg(True);raise web.HTTPForbidden()
    e=await asyncio.wait_for(client.get_entity(channel),10)
    if not isinstance(e,Channel) or not e.broadcast or getattr(e,"noforwards",False) or not getattr(e,"username",None):raise web.HTTPForbidden()
    m=await asyncio.wait_for(client.get_messages(e,ids=num),10)
    if not m or getattr(m,"noforwards",False):raise web.HTTPNotFound()
    return web.json_response({"text":(m.message or "")[:4000],"has_media":bool(m.media),"date":m.date.isoformat() if m.date else ""})
   except web.HTTPException:raise
   except Exception:raise web.HTTPBadGateway(text="خواندن این پست مجاز/ممکن نبود.")
 async def collect_performance():
  from telethon.tl.types import Channel
  from telethon.utils import get_peer_id
  async with tg_lock:
   if tg["status"]!="connected":
    analytics["status"]="disconnected";return
   if time.monotonic()-analytics["attempt"]<600 and analytics["attempt"]>0:return
   analytics.update(attempt=time.monotonic(),status="checking")
   try:
    client=tg["client"]
    if not await identity(client):
     analytics["status"]="identity_mismatch";return
    target=await worker("/analytics/targets")
    expected=target.get("channel_id")
    if not isinstance(expected,str) or not re.fullmatch(r"-100[0-9]{7,13}",expected):raise ValueError("target")
    ids={r["message_id"] for r in target.get("targets",[])[:60] if type(r.get("message_id")) is int and 0<r["message_id"]<=2147483647}
    if not ids:
     analytics.update(status="no_posts",last=int(time.time()*1000));return
    entity=await asyncio.wait_for(client.get_entity("AweneyJiyan"),12)
    if not isinstance(entity,Channel) or not entity.broadcast or str(get_peer_id(entity))!=expected:raise ValueError("channel")
    messages=await asyncio.wait_for(client.get_messages(entity,ids=sorted(ids)),25)
    rows=message_metrics(messages,ids)
    if not rows:
     analytics.update(status="no_metrics",last=int(time.time()*1000));return
    # Only numbers/time for known IDs go back to D1; no views-increment method.
    await worker("/analytics/ingest",payload={"rows":rows})
    analytics.update(status="ok",last=int(time.time()*1000))
   except asyncio.CancelledError:raise
   except Exception:analytics["status"]="unavailable"
 async def analytics_loop():
  while True:
   await collect_performance()
   await asyncio.sleep(1800)
 async def refresh_analytics(req):
  s=auth(req);csrf(req,s)
  await collect_performance()
  return web.json_response({"ok":True,"status":analytics["status"],"last":analytics["last"]})
 async def startup(app):
  credentials=read("telegram.json")
  if credentials and (D/"telegram.session").exists():
   try:
    client=TelegramClient(str(D/"telegram.session"),credentials["id"],credentials["hash"],receive_updates=False)
    tg["client"]=client
    await asyncio.wait_for(client.connect(),12)
    if await client.is_user_authorized() and await identity(client):tg["status"]="connected"
    else:await close_tg(True)
   except Exception:await close_tg(False);tg["status"]="unverified"
  analytics["task"]=asyncio.create_task(analytics_loop())
 async def cleanup(app):
  task=analytics["task"]
  if task:
   task.cancel()
   try:await task
   except asyncio.CancelledError:pass
  await close_tg(False)
 app=web.Application(client_max_size=16384,middlewares=[headers])
 app.on_startup.append(startup);app.on_cleanup.append(cleanup)
 app.add_routes([web.get("/",index),web.get("/assets/{name}",asset),web.get("/health",health),web.post("/internal/brand",brand),web.get("/session",session),web.post("/login",login),web.post("/logout",logout),web.get("/api/status",status),web.post("/api/action",action),web.post("/api/analytics/refresh",refresh_analytics),web.get("/api/telegram",telegram_state),web.post("/api/telegram/setup",setup_tg),web.get("/api/telegram/qr",qr),web.post("/api/telegram/password",password),web.post("/api/telegram/disconnect",disconnect),web.post("/api/telegram/view",view)])
 return app
if __name__=="__main__":
 os.umask(0o077)
 from aiohttp import web
 web.run_app(build(),host="0.0.0.0",port=8080,access_log=None,print=None)