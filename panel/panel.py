import os, re, secrets, hashlib, hmac, json, time, asyncio, io
from pathlib import Path
import sqlite3, tempfile

ACTIONS={"pause","resume","auto_on","auto_off","image_on","image_off"}
D=Path(os.environ.get("DATA_DIR","/data"))
WORKER="https://sendpost.hazhanhasani4268.workers.dev/panel-api"
COOKIE="__Host-sendpost"
def backend_mode():
 # A missing Unix socket in VPS mode must never trigger a write to the old Worker.
 try:mode=(D/"backend.mode").read_text().strip()
 except FileNotFoundError:return "cloud"
 return mode if mode in {"cloud","vps"} else "draining"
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

REPLICA_TABLES=('settings', 'posts', 'updates', 'generation', 'sources', 'source_examples', 'image_generation', 'editor_access', 'audio_repairs', 'learning_target', 'learning_control', 'learning_group', 'learning_consent', 'learning_sample', 'post_metrics', 'model_stats')
REPLICA_SCHEMA=r'''
CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL DEFAULT 0, auto_publish INTEGER NOT NULL DEFAULT 0 CHECK(auto_publish IN (0,1)), auto_image INTEGER NOT NULL DEFAULT 0 CHECK(auto_image IN (0,1)));
CREATE TABLE posts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 body TEXT NOT NULL, fingerprint TEXT NOT NULL UNIQUE,
 category TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('draft','sending','sent','rejected','uncertain')),
 created INTEGER NOT NULL, updated INTEGER NOT NULL, message_id INTEGER
, photo_file_id TEXT, audio_json TEXT, audio_scheduled INTEGER NOT NULL DEFAULT 0 CHECK(audio_scheduled IN (0,1)), manual_image INTEGER NOT NULL DEFAULT 0 CHECK(manual_image IN (0,1)), photo_branded INTEGER NOT NULL DEFAULT 0 CHECK(photo_branded IN (0,1)), model_id TEXT);
CREATE TABLE updates (id INTEGER PRIMARY KEY, created INTEGER NOT NULL);
CREATE TABLE generation (slot TEXT PRIMARY KEY, day TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE sources (
 handle TEXT PRIMARY KEY, created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE TABLE source_examples (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 handle TEXT NOT NULL REFERENCES sources(handle),
 original_message_id INTEGER NOT NULL,
 body TEXT NOT NULL,
 photo_file_id TEXT,
 created INTEGER NOT NULL,
 UNIQUE(handle,original_message_id)
);
CREATE TABLE image_generation (
 slot TEXT PRIMARY KEY, local_day TEXT NOT NULL, post_id INTEGER NOT NULL UNIQUE,
 state TEXT NOT NULL CHECK(state IN ('reserved','generated','sent','failed','uncertain','unused')),
 created INTEGER NOT NULL, cost_microusd INTEGER
);
CREATE TABLE editor_access (
 id INTEGER PRIMARY KEY CHECK(id=1),
 handle TEXT,
 pending_id TEXT,
 active_id TEXT
);
CREATE TABLE audio_repairs (
 post_id INTEGER PRIMARY KEY,
 body TEXT NOT NULL,
 audio_json TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','sending','done','uncertain')),
 updated INTEGER NOT NULL
);
CREATE TABLE learning_target (
 id INTEGER PRIMARY KEY CHECK(id=1),
 handle TEXT NOT NULL
);
CREATE TABLE learning_control (
 id INTEGER PRIMARY KEY,
 created INTEGER NOT NULL
);
CREATE TABLE learning_group (
 id INTEGER PRIMARY KEY CHECK(id=1),
 chat_id TEXT NOT NULL UNIQUE,
 enabled_at INTEGER NOT NULL
);
CREATE TABLE learning_consent (
 chat_id TEXT NOT NULL,
 contributor TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','active')),
 expires INTEGER NOT NULL,
 last_message_id INTEGER NOT NULL,
 PRIMARY KEY(chat_id,contributor),
 FOREIGN KEY(chat_id) REFERENCES learning_group(chat_id) ON DELETE CASCADE
);
CREATE TABLE learning_sample (
 chat_id TEXT NOT NULL,
 contributor TEXT NOT NULL,
 sample_key TEXT NOT NULL,
 created INTEGER NOT NULL,
 lines INTEGER NOT NULL CHECK(lines BETWEEN 2 AND 5),
 chars INTEGER NOT NULL CHECK(chars BETWEEN 30 AND 400),
 emojis INTEGER NOT NULL CHECK(emojis BETWEEN 0 AND 5),
 formatted INTEGER NOT NULL CHECK(formatted IN (0,1)),
 photo INTEGER NOT NULL CHECK(photo IN (0,1)),
 PRIMARY KEY(chat_id,sample_key),
 FOREIGN KEY(chat_id,contributor) REFERENCES learning_consent(chat_id,contributor) ON DELETE CASCADE
);
CREATE TABLE post_metrics (
 post_id INTEGER NOT NULL,
 horizon TEXT NOT NULL CHECK(horizon IN ('latest','24h')),
 posted_at INTEGER NOT NULL,
 observed_at INTEGER NOT NULL,
 views INTEGER NOT NULL CHECK(views>=0),
 reactions INTEGER CHECK(reactions>=0),
 forwards INTEGER CHECK(forwards>=0),
 kind TEXT NOT NULL CHECK(kind IN ('text','photo','music')),
 PRIMARY KEY(post_id,horizon),
 FOREIGN KEY(post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE TABLE model_stats (
 model_id TEXT PRIMARY KEY,
 attempts INTEGER NOT NULL DEFAULT 0,
 valid INTEGER NOT NULL DEFAULT 0,
 failed INTEGER NOT NULL DEFAULT 0,
 last_attempt INTEGER NOT NULL DEFAULT 0,
 last_latency_ms INTEGER NOT NULL DEFAULT 0,
 last_state TEXT NOT NULL DEFAULT 'new',
 cooldown_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX generation_created ON generation(created);
CREATE INDEX generation_day ON generation(day);
CREATE INDEX image_generation_day ON image_generation(local_day);
CREATE INDEX learning_consent_expiry ON learning_consent(expires);
CREATE INDEX learning_sample_contributor ON learning_sample(chat_id,contributor,created);
CREATE INDEX post_metrics_horizon_date ON post_metrics(horizon,posted_at);
CREATE INDEX posts_audio_schedule ON posts(audio_scheduled,state,id);
CREATE INDEX posts_state_id ON posts(state,id);
CREATE INDEX source_examples_handle_id ON source_examples(handle,id);
CREATE INDEX updates_created ON updates(created);
'''

REPLICA_REV="0011"
REPLICA_MAX_BYTES=12*1024*1024
REPLICA_MAX_ROWS=30000

def _file_digest(path):
 with path.open("rb") as f:
  digest=hashlib.sha256()
  for part in iter(lambda:f.read(65536),b""):digest.update(part)
  return digest.hexdigest()

def _read_replica_meta(directory):
 try:
  meta=json.loads((directory/"replica-meta.json").read_text())
  return meta if isinstance(meta,dict) else None
 except (OSError,ValueError):return None

def _atomic_replica_meta(directory,metadata):
 fd,tmp=tempfile.mkstemp(prefix=".replica-meta-",dir=directory)
 try:
  with os.fdopen(fd,"w") as f:json.dump(metadata,f,separators=(",",":"));f.flush();os.fsync(f.fileno())
  os.replace(tmp,directory/"replica-meta.json")
 finally:
  Path(tmp).unlink(missing_ok=True)

def _fsync_dir(directory):
 fd=os.open(directory,os.O_RDONLY)
 try:os.fsync(fd)
 finally:os.close(fd)

def install_replica(raw,digest,directory):
 """Verify an authenticated snapshot, atomically replace a private read-only SQLite replica."""
 if not isinstance(raw,bytes) or not 0<len(raw)<=REPLICA_MAX_BYTES or not isinstance(digest,str) or not hmac.compare_digest(hashlib.sha256(raw).hexdigest(),digest):raise ValueError("snapshot checksum")
 payload=json.loads(raw)
 if not isinstance(payload,dict) or payload.get("ok") is not True or payload.get("schema_rev")!=REPLICA_REV:raise ValueError("schema revision")
 tables=payload.get("tables");seq=payload.get("sequences");stamp=payload.get("snapshot_at")
 if not isinstance(tables,dict) or set(tables)!=set(REPLICA_TABLES) or not isinstance(seq,list) or type(stamp) is not int or not 0<stamp<=int(time.time()*1000)+120000:raise ValueError("snapshot fields")
 counts={};total=0
 for name in REPLICA_TABLES:
  t=tables[name]
  if not isinstance(t,dict) or not isinstance(t.get("columns"),list) or not isinstance(t.get("rows"),list):raise ValueError("table shape")
  total+=len(t["rows"]);counts[name]=len(t["rows"])
 if total>REPLICA_MAX_ROWS or type(payload.get("row_count")) is not int or payload["row_count"]!=total:raise ValueError("snapshot count")
 seqmap={}
 for item in seq:
  if not isinstance(item,dict) or set(item)!={"name","seq"} or item["name"] not in ("posts","source_examples") or item["name"] in seqmap or type(item["seq"]) is not int or item["seq"]<0:raise ValueError("sequence")
  seqmap[item["name"]]=item["seq"]
 content_hash=hashlib.sha256(json.dumps({"tables":tables,"sequences":seq},sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()
 current=directory/"replica.sqlite3";old_meta=_read_replica_meta(directory)
 metadata={"schema_rev":REPLICA_REV,"snapshot_at":stamp,"row_count":total,"table_counts":counts,"snapshot_sha256":digest,"data_sha256":content_hash,"last_pull_at":int(time.time()*1000)}
 # Skip identical data only if file bytes still match the previously verified replica.
 if old_meta and old_meta.get("data_sha256")==content_hash and old_meta.get("schema_rev")==REPLICA_REV and current.is_file() and _file_digest(current)==old_meta.get("sqlite_sha256"):
  metadata["sqlite_sha256"]=old_meta["sqlite_sha256"]
  _atomic_replica_meta(directory,metadata);return metadata
 fd,tmpname=tempfile.mkstemp(prefix=".replica-",suffix=".sqlite3",dir=directory);os.close(fd)
 tmp=Path(tmpname);db=None
 try:
  db=sqlite3.connect(tmp)
  db.execute("PRAGMA foreign_keys=ON")
  db.execute("PRAGMA synchronous=FULL")
  db.executescript(REPLICA_SCHEMA)
  db.execute("BEGIN IMMEDIATE")
  for name in REPLICA_TABLES:
   cols=[r[1] for r in db.execute('PRAGMA table_info("'+name+'")')]
   t=tables[name]
   if cols!=t["columns"]:raise ValueError("column mismatch")
   values=[]
   for row in t["rows"]:
    if not isinstance(row,dict) or set(row)!=set(cols) or any(v is not None and type(v) not in (str,int,float) for v in row.values()):raise ValueError("row shape")
    values.append(tuple(row[c] for c in cols))
   if values:
    db.executemany('INSERT INTO "'+name+'" ('+','.join('"'+c+'"' for c in cols)+') VALUES ('+','.join('?' for _ in cols)+')',values)
  for name in ("posts","source_examples"):
   maximum=db.execute('SELECT COALESCE(MAX(id),0) FROM "'+name+'"').fetchone()[0]
   if maximum>seqmap.get(name,0):raise ValueError("sequence behind primary key")
  db.execute("DELETE FROM sqlite_sequence")
  db.executemany("INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)",seqmap.items())
  if db.execute("SELECT COUNT(*) FROM settings WHERE id=1").fetchone()[0]!=1:raise ValueError("missing settings")
  db.commit()
  for name,count in counts.items():
   if db.execute('SELECT COUNT(*) FROM "'+name+'"').fetchone()[0]!=count:raise ValueError("replica count mismatch")
  if db.execute("PRAGMA integrity_check").fetchone()[0]!="ok" or db.execute("PRAGMA foreign_key_check").fetchone() is not None:raise ValueError("sqlite integrity")
  db.close();db=None
  with tmp.open("rb") as f:os.fsync(f.fileno())
  os.chmod(tmp,0o400)
  metadata["sqlite_sha256"]=_file_digest(tmp)
  if current.is_file() and old_meta and _file_digest(current)==old_meta.get("sqlite_sha256"):
   # A same-filesystem hardlink preserves the prior known file before replacement.
   prior_tmp=directory/(".replica-prior-"+secrets.token_hex(8))
   try:os.link(current,prior_tmp);os.replace(prior_tmp,directory/"replica.previous.sqlite3")
   finally:prior_tmp.unlink(missing_ok=True)
  os.replace(tmp,current);_fsync_dir(directory)
  _atomic_replica_meta(directory,metadata);_fsync_dir(directory)
  return metadata
 finally:
  if db is not None:db.close()
  tmp.unlink(missing_ok=True)

def replica_interval(rows):
 return 300 if rows<=2000 else 900 if rows<=10000 else 1800

def message_metrics(messages,allowed):
 """Extract only counts/time for known own-channel posts. Never access text or media."""
 rows=[]
 for m in messages:
  ident=getattr(m,"id",None); views=getattr(m,"views",None); date=getattr(m,"date",None)
  if ident not in allowed or getattr(m,"post",False) is not True or type(views) is not int or not 0<=views<=10**9 or not date:continue
  forwards=getattr(m,"forwards",None)
  if type(forwards) is not int or not 0<=forwards<=10**9:forwards=None
  values=getattr(getattr(m,"reactions",None),"results",None)
  counts=[getattr(x,"count",None) for x in values or []]
  reactions=sum(counts) if values is not None and all(type(x) is int and 0<=x<=10**9 for x in counts) and sum(counts)<=10**9 else None
  rows.append({"message_id":ident,"posted_at":int(date.timestamp()*1000),"views":views,"forwards":forwards,"reactions":reactions})
 return rows

def public_status(raw):
 return {k:raw.get(k) for k in ("ok","settings","counts","sources","examples","images","recent","learning","analytics","editorial","schedule","tomorrow","weekly","as_of","growth_day","music_queued","editor_active","next_slot")}
def read(name):
 try:return json.loads((D/name).read_text())
 except FileNotFoundError:return None
def write(name,value):
 tmp=D/(name+".tmp")
 fd=os.open(tmp,os.O_CREAT|os.O_TRUNC|os.O_WRONLY,0o600)
 with os.fdopen(fd,"w") as f:json.dump(value,f);f.flush();os.fsync(f.fileno())
 os.replace(tmp,D/name)
def build():
 from aiohttp import web, ClientSession, ClientTimeout, UnixConnector
 from telethon import TelegramClient
 from telethon.errors import SessionPasswordNeededError
 import qrcode
 sessions={}; failure=[]; tg={"status":"disconnected","client":None,"qr":None,"task":None}; tg_lock=asyncio.Lock(); analytics={"status":"waiting","last":None,"task":None,"attempt":0}; brand_gate=asyncio.Lock(); replica_gate=asyncio.Lock();replica={"status":"waiting","meta":_read_replica_meta(D),"task":None,"attempt":0}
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
  resp.headers.update({"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"})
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
 async def health(req):return web.json_response({"ok":True,"version":"0.3.1"})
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
 def engine():
  mode=backend_mode()
  if mode=="draining":raise web.HTTPServiceUnavailable(text="انتقال در حال انجام است.")
  if mode=="vps":return "http://localhost/panel-api",UnixConnector(path=str(D/"engine"/"engine.sock"))
  return WORKER,None
 async def worker(path,action=None,payload=None):
  try:
   base,connector=engine()
   async with ClientSession(connector=connector,timeout=ClientTimeout(total=12),headers={"Authorization":"Bearer "+os.environ["PANEL_TOKEN"]}) as cs:
    async with cs.request("POST" if action or payload is not None else "GET",base+path,json={"action":action} if action else payload,allow_redirects=False) as r:
     if r.status!=200:raise ValueError
     data=await r.json()
     if data.get("ok") is not True:raise ValueError
     return data
  except web.HTTPServiceUnavailable:raise
  except Exception:raise web.HTTPBadGateway(text="ارتباط با سرویس انتشار برقرار نیست.")
 async def status(req):
  auth(req); data=public_status(await worker("/status"));data["collector"]={key:analytics.get(key) for key in ("status","last","accepted","received")};data["replica"]=replica_status();return web.json_response(data)
 async def style_patch(req):
  auth(req)
  result=await worker("/style-patch")
  patch=result.get("patch")
  if not isinstance(patch,str) or len(patch)>2048:raise web.HTTPNotFound()
  return web.Response(text=patch,content_type="text/plain",headers={"Content-Disposition":'attachment; filename="sendpost-style.patch"'})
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
 async def editor_identity():
  try:return await worker("/editor")
  except web.HTTPBadGateway:return await worker("/status") # during rolling Worker upgrade
 async def identity(client):
  w=await editor_identity()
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
   w=await editor_identity()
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
   analytics.update(attempt=time.monotonic(),status="checking",accepted=None,received=None)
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
    # Only numbers/time for known IDs go back to the editorial service; no views-increment method.
    ingest=await worker("/analytics/ingest",payload={"rows":rows})
    accepted=ingest.get("accepted")
    if type(accepted) is not int or not 0<=accepted<=len(rows):raise ValueError("invalid receipt")
    analytics.update(status="ok" if accepted==len(rows) else "partial" if accepted else "no_metrics",
                     accepted=accepted,received=len(rows),last=int(time.time()*1000))
   except asyncio.CancelledError:raise
   except Exception:analytics["status"]="unavailable"
 async def analytics_loop():
  while True:
   await collect_performance()
   await asyncio.sleep(1800)
 async def refresh_analytics(req):
  s=auth(req);csrf(req,s)
  before=analytics["attempt"]
  await collect_performance()
  return web.json_response({"ok":True,"status":analytics["status"],"last":analytics["last"],
                            "cached":before==analytics["attempt"] and analytics["status"] not in ("disconnected","checking")})
 def replica_status():
  m=replica["meta"] or {}
  return {"primary":backend_mode(),"status":replica["status"],"snapshot_at":m.get("snapshot_at"),"last_pull_at":m.get("last_pull_at"),"rows":m.get("row_count",0),
          "tables":len(m.get("table_counts",{})),"interval_seconds":replica_interval(m.get("row_count",0)),"schema_rev":m.get("schema_rev"),"read_only":True}
 async def sync_replica():
  if replica_gate.locked():return
  async with replica_gate:
   if replica["attempt"] and time.monotonic()-replica["attempt"]<60:return
   replica.update(status="checking",attempt=time.monotonic())
   try:
    base,connector=engine()
    async with ClientSession(connector=connector,timeout=ClientTimeout(total=45),headers={"Authorization":"Bearer "+os.environ["PANEL_TOKEN"]}) as cs:
     async with cs.request("GET",base+"/db-snapshot",allow_redirects=False) as r:
      if r.status!=200:raise ValueError("snapshot unavailable")
      digest=r.headers.get("X-SendPost-Snapshot-SHA256","")
      if not re.fullmatch(r"[a-f0-9]{64}",digest):raise ValueError("missing checksum")
      chunks=[];size=0
      async for chunk in r.content.iter_chunked(65536):
       size+=len(chunk)
       if size>REPLICA_MAX_BYTES:raise ValueError("snapshot too large")
       chunks.append(chunk)
    meta=await asyncio.to_thread(install_replica,b"".join(chunks),digest,D)
    replica.update(status="ready",meta=meta)
   except asyncio.CancelledError:raise
   except Exception:replica["status"]="unavailable" # Preserve the last verified local replica; never log payloads.
 async def replica_loop():
  while True:
   await sync_replica()
   await asyncio.sleep(replica_interval((replica["meta"] or {}).get("row_count",0)))
 async def refresh_replica(req):
  s=auth(req);csrf(req,s);await sync_replica()
  return web.json_response({"ok":True,"replica":replica_status()})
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
  replica["task"]=asyncio.create_task(replica_loop())
 async def cleanup(app):
  for task in (analytics["task"],replica["task"]):
   if task:task.cancel()
  for task in (analytics["task"],replica["task"]):
   if task:
    try:await task
    except asyncio.CancelledError:pass
  await close_tg(False)
 app=web.Application(client_max_size=16384,middlewares=[headers])
 app.on_startup.append(startup);app.on_cleanup.append(cleanup)
 app.add_routes([web.get("/",index),web.get("/assets/{name}",asset),web.get("/health",health),web.post("/internal/brand",brand),web.get("/session",session),web.post("/login",login),web.post("/logout",logout),web.get("/api/status",status),web.get("/api/style-patch",style_patch),web.post("/api/action",action),web.post("/api/analytics/refresh",refresh_analytics),web.post("/api/replica/refresh",refresh_replica),web.get("/api/telegram",telegram_state),web.post("/api/telegram/setup",setup_tg),web.get("/api/telegram/qr",qr),web.post("/api/telegram/password",password),web.post("/api/telegram/disconnect",disconnect),web.post("/api/telegram/view",view)])
 return app
if __name__=="__main__":
 os.umask(0o077)
 from aiohttp import web
 web.run_app(build(),host="0.0.0.0",port=8080,access_log=None,print=None)