import os,tempfile,hashlib,unittest
from unittest.mock import patch
from aiohttp.test_utils import TestClient,TestServer
import panel
from pathlib import Path
from types import SimpleNamespace
class Response:
 status=200
 async def json(self):return {"ok":True,"editor_active":True,"editor_id":"987654","counts":{"sent":12},"settings":{}}
 async def __aenter__(self):return self
 async def __aexit__(self,*args):pass
class Worker:
 def __init__(self,*args,**kwargs):pass
 async def __aenter__(self):return self
 async def __aexit__(self,*args):pass
 def request(self,*args,**kwargs):return Response()
class FakeTelegram:
 def __init__(self,*args,**kwargs):self.connected=False
 async def connect(self):self.connected=True
 async def qr_login(self):
  import asyncio
  async def wait():await asyncio.sleep(.1)
  return SimpleNamespace(url="tg://login?token=test",wait=wait)
 async def get_me(self):return SimpleNamespace(id=987654)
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
    r=await c.post("/login",json={"token":"wrong","password":"A test password 123"});self.assertEqual(r.status,401)
    r=await c.post("/login",json={"token":"test-token","password":"A test password 123"});self.assertEqual(r.status,200)
    cookie=r.cookies[panel.COOKIE]
    self.assertTrue(cookie["secure"]);self.assertTrue(cookie["httponly"]);self.assertEqual(cookie["samesite"],"Strict")
    h={"Cookie":f"{panel.COOKIE}={cookie.value}"}
    ses=await (await c.get("/session",headers=h)).json();self.assertTrue(ses["authenticated"]);self.assertFalse(ses["setup"])
    result=await (await c.get("/api/status",headers=h)).json();self.assertEqual(result["counts"]["sent"],12);self.assertNotIn("editor_id",result)
    r=await c.post("/api/action",headers=h,json={"action":"pause"});self.assertEqual(r.status,403)
    h["X-CSRF-Token"]=ses["csrf"]
    self.assertEqual((await c.post("/api/action",headers=h,json={"action":"pause"})).status,200)
    self.assertEqual((await c.post("/api/action",headers=h,json={"action":"invalid"})).status,400)
    self.assertEqual((await c.post("/api/telegram/setup",headers=h,json={"api_id":"12345","api_hash":"a"*32})).status,200)
    self.assertEqual((await c.get("/api/telegram/qr",headers=h)).status,200)
    await asyncio.sleep(.2)
    r=await (await c.get("/api/telegram",headers=h)).json();self.assertEqual(r["status"],"connected")
    self.assertEqual((await c.post("/api/telegram/view",headers=h,json={"link":"https://t.me/c/1/2","authorized":"on"})).status,400)
    self.assertEqual((await c.post("/api/telegram/disconnect",headers=h,json={})).status,200)
    self.assertFalse((Path(tmp)/"telegram.json").exists())
    self.assertEqual((await c.post("/logout",headers=h,json={})).status,200)
    self.assertEqual((await c.get("/api/status",headers=h)).status,401)
if __name__=="__main__":unittest.main()