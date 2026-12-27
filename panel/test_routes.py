import os,tempfile,hashlib,unittest
from unittest.mock import patch
from aiohttp.test_utils import TestClient,TestServer
import panel
from pathlib import Path
from types import SimpleNamespace
class Response:
 status=200
 def __init__(self,data=None):self.data=data
 async def json(self):return self.data or {"ok":True,"editor_active":True,"editor_id":"987654","counts":{"sent":12},"settings":{}}
 async def __aenter__(self):return self
 async def __aexit__(self,*args):pass
class SnapshotResponse:
 status=200
 def __init__(self):
  import sqlite3,json,time
  db=sqlite3.connect(":memory:");db.row_factory=sqlite3.Row;db.executescript(panel.REPLICA_SCHEMA)
  db.execute("INSERT INTO settings(id,paused,auto_publish,auto_image) VALUES(1,0,1,1)")
  tables={t:{"columns":[r[1] for r in db.execute('PRAGMA table_info("'+t+'")')],"rows":[dict(r) for r in db.execute('SELECT * FROM "'+t+'"')]} for t in panel.REPLICA_TABLES}
  self.raw=json.dumps({"ok":True,"schema_rev":"0011","snapshot_at":int(time.time()*1000),"row_count":1,"sequences":[],"tables":tables}).encode();db.close()
  self.headers={"X-SendPost-Snapshot-SHA256":hashlib.sha256(self.raw).hexdigest()}
  self.content=self
 async def iter_chunked(self,n):yield self.raw
 async def __aenter__(self):return self
 async def __aexit__(self,*args):pass
class Worker:
 ingested=[]
 def __init__(self,*args,**kwargs):pass
 async def __aenter__(self):return self
 async def __aexit__(self,*args):pass
 def request(self,*args,**kwargs):
  if args[1].endswith("/style-patch"):return Response({"ok":True,"patch":"diff --git a/src/style-policy.js b/src/style-policy.js"})
  if args[1].endswith("/db-snapshot"):return SnapshotResponse()
  if args[1].endswith("/analytics/targets"):return Response({"ok":True,"channel_id":"-1001234567890","targets":[{"message_id":7}]})
  if args[1].endswith("/analytics/ingest"):
   Worker.ingested.append(kwargs.get("json"));return Response({"ok":True,"accepted":1})
  return Response()
class FakeTelegram:
 def __init__(self,*args,**kwargs):self.connected=False
 async def connect(self):self.connected=True
 async def qr_login(self):
  import asyncio
  async def wait():await asyncio.sleep(.1)
  return SimpleNamespace(url="tg://login?token=test",wait=wait)
 async def get_me(self):return SimpleNamespace(id=987654)
 async def get_entity(self,handle):
  from telethon.tl.types import Channel,ChatPhotoEmpty
  from datetime import datetime,timezone
  assert handle=="AweneyJiyan"
  return Channel(id=1234567890,title="Test",photo=ChatPhotoEmpty(),date=datetime.now(timezone.utc),broadcast=True,username=handle)
 async def get_messages(self,entity,ids):
  from datetime import datetime,timezone
  assert ids==[7]
  return [SimpleNamespace(id=7,post=True,date=datetime.now(timezone.utc),views=10,forwards=0,reactions=None,message="DO NOT SEND",media=object())]
 async def log_out(self):self.connected=False
 async def disconnect(self):pass
 async def set_receive_updates(self,enabled):pass
class Routes(unittest.IsolatedAsyncioTestCase):
 async def test_full_auth_and_telegram_mock(self):
  with tempfile.TemporaryDirectory() as tmp, patch("panel.D",Path(tmp)),patch.dict(os.environ,{"BOOTSTRAP_SHA256":hashlib.sha256(b"test-token").hexdigest(),"PANEL_TOKEN":"test-secret"}),patch("aiohttp.ClientSession",Worker),patch("telethon.TelegramClient",FakeTelegram):
   import asyncio
   app=panel.build()
   async with TestClient(TestServer(app)) as c:
    self.assertEqual((await c.get("/api/status")).status,401)
    self.assertEqual((await c.get("/api/style-patch")).status,401)
    self.assertEqual((await c.post("/api/replica/refresh",json={})).status,401)
    self.assertEqual((await c.post("/internal/brand",data=b"")).status,403)
    import time,io
    from PIL import Image
    buf=io.BytesIO();Image.new("RGB",(256,256),(100,130,140)).save(buf,format="PNG");raw=buf.getvalue()
    stamp=str(int(time.time()*1000))
    headers={"X-Brand-Time":stamp,"X-Brand-Digest":hashlib.sha256(raw).hexdigest(),"X-Brand-Signature":panel.brand_signature(raw,stamp,"test-secret")}
    self.assertEqual((await c.post("/internal/brand",data=raw+b"wrong",headers=headers)).status,403)
    branded=await c.post("/internal/brand",data=raw,headers=headers)
    self.assertEqual(branded.status,200);self.assertEqual(branded.content_type,"image/jpeg")

    self.assertEqual((await c.post("/api/analytics/refresh",json={})).status,401)
    r=await c.post("/login",json={"token":"wrong","password":"A test password 123"});self.assertEqual(r.status,401)
    r=await c.post("/login",json={"token":"test-token","password":"A test password 123"});self.assertEqual(r.status,200)
    cookie=r.cookies[panel.COOKIE]
    self.assertTrue(cookie["secure"]);self.assertTrue(cookie["httponly"]);self.assertEqual(cookie["samesite"],"Strict")
    h={"Cookie":f"{panel.COOKIE}={cookie.value}"}
    ses=await (await c.get("/session",headers=h)).json();self.assertTrue(ses["authenticated"]);self.assertFalse(ses["setup"])
    result=await (await c.get("/api/status",headers=h)).json();self.assertEqual(result["counts"]["sent"],12);self.assertNotIn("editor_id",result)
    patch_response=await c.get("/api/style-patch",headers=h)
    self.assertEqual(patch_response.status,200)
    self.assertIn("attachment",patch_response.headers["Content-Disposition"])
    self.assertEqual(patch_response.headers["Cache-Control"],"no-store")
    r=await c.post("/api/action",headers=h,json={"action":"pause"});self.assertEqual(r.status,403)
    self.assertEqual((await c.post("/api/replica/refresh",headers=h,json={})).status,403)
    h["X-CSRF-Token"]=ses["csrf"]
    await asyncio.sleep(.1)
    rep=await (await c.post("/api/replica/refresh",headers=h,json={})).json();self.assertEqual(rep["replica"]["status"],"ready");self.assertTrue((Path(tmp)/"replica.sqlite3").exists())
    self.assertEqual((await c.post("/api/action",headers=h,json={"action":"pause"})).status,200)
    self.assertEqual((await c.post("/api/action",headers=h,json={"action":"invalid"})).status,400)
    self.assertEqual((await c.post("/api/telegram/setup",headers=h,json={"api_id":"12345","api_hash":"a"*32})).status,200)
    self.assertEqual((await c.get("/api/telegram/qr",headers=h)).status,200)
    await asyncio.sleep(.2)
    r=await (await c.get("/api/telegram",headers=h)).json();self.assertEqual(r["status"],"connected")
    Worker.ingested.clear()
    self.assertEqual((await c.post("/api/analytics/refresh",headers={"Cookie":h["Cookie"]},json={})).status,403)
    r=await (await c.post("/api/analytics/refresh",headers=h,json={})).json();self.assertEqual(r["status"],"ok")
    self.assertEqual(len(Worker.ingested),1)
    self.assertEqual(Worker.ingested[0]["rows"][0]["views"],10)
    self.assertNotIn("DO NOT SEND",str(Worker.ingested))
    self.assertIsNone(Worker.ingested[0]["rows"][0]["reactions"])
    poll=await (await c.post("/api/analytics/refresh",headers=h,json={})).json()
    self.assertTrue(poll["cached"])
    self.assertEqual(len(Worker.ingested),1)

    self.assertEqual((await c.post("/api/telegram/view",headers=h,json={"link":"https://t.me/c/1/2","authorized":"on"})).status,400)
    self.assertEqual((await c.post("/api/telegram/disconnect",headers=h,json={})).status,200)
    self.assertFalse((Path(tmp)/"telegram.json").exists())
    self.assertEqual((await c.post("/logout",headers=h,json={})).status,200)
    self.assertEqual((await c.get("/api/status",headers=h)).status,401)
class LocalEngine(unittest.IsolatedAsyncioTestCase):
 async def test_vps_mode_never_falls_back_to_cloud(self):
  with tempfile.TemporaryDirectory() as tmp,patch('panel.D',Path(tmp)):
   d=Path(tmp);(d/'engine').mkdir()
   self.assertEqual(panel.backend_mode(),'vps')
   (d/'backend.mode').write_text('cloud')
   self.assertEqual(panel.backend_mode(),'draining')
   (d/'backend.mode').write_text('draining')
   self.assertEqual(panel.backend_mode(),'draining')
   (d/'backend.mode').write_text('vps')
   self.assertEqual(panel.backend_mode(),'vps')
   self.assertFalse((d/'engine'/'engine.sock').exists())
   (d/'backend.mode').write_text('invalid')
   self.assertEqual(panel.backend_mode(),'draining')

 async def test_real_socket_and_unavailable_local_engine(self):
  from aiohttp import web
  with tempfile.TemporaryDirectory() as tmp,patch('panel.D',Path(tmp)),patch.dict(os.environ,{"BOOTSTRAP_SHA256":hashlib.sha256(b"test-token").hexdigest(),"PANEL_TOKEN":"dummy-token"}):
   d=Path(tmp);(d/'engine').mkdir();(d/'backend.mode').write_text('vps')
   seen=[]
   async def stub(req):
    self.assertEqual(req.headers.get('Authorization'),'Bearer dummy-token')
    seen.append(req.path)
    if req.path.endswith('/db-snapshot'):return web.Response(status=503)
    return web.json_response({"ok":True,"settings":{},"counts":{"sent":1}})
   local=web.Application()
   local.router.add_route('*','/panel-api/{tail:.*}',stub)
   runner=web.AppRunner(local);await runner.setup()
   site=web.UnixSite(runner,str(d/'engine'/'engine.sock'));await site.start()
   try:
    async with TestClient(TestServer(panel.build())) as client:
     r=await client.post('/login',json={'token':'test-token','password':'correct-test-only'})
     self.assertEqual(r.status,200)
     cookie={panel.COOKIE:r.cookies[panel.COOKIE].value}
     response=await client.get('/api/status',cookies=cookie)
     self.assertEqual(response.status,200)
     self.assertEqual((await response.json())['replica']['primary'],'vps')
     self.assertIn('/panel-api/status',seen)
     await site.stop()
     self.assertEqual((await client.get('/api/status',cookies=cookie)).status,502)
     (d/'backend.mode').write_text('draining')
     self.assertEqual((await client.get('/api/status',cookies=cookie)).status,503)
   finally:await runner.cleanup()

if __name__=="__main__":unittest.main()
