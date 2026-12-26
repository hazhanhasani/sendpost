import unittest
from panel import parse_link, password_hash, password_ok, public_status, ACTIONS
class Tests(unittest.TestCase):
 def test_link(self):
  self.assertEqual(parse_link("https://t.me/example_chan/35"),("example_chan",35))
  for x in ("https://t.me/c/1/2","https://t.me/example_chan","https://t.me/example_chan/2?x=3","https://evil.example/example_chan/2","https://t.me/example_chan/2/3"):
   with self.assertRaises(ValueError): parse_link(x)
 def test_password(self):
  h=password_hash("a suitable long password")
  self.assertTrue(password_ok("a suitable long password",h))
  self.assertFalse(password_ok("other password",h))
 def test_private_identity(self):
  self.assertNotIn("editor_id",public_status({"editor_id":"123","editor_active":True,"counts":{}}))
  self.assertEqual(len(ACTIONS),6)

 def test_schedule_and_aggregates_survive_status_filter(self):
  fields={"schedule":[{"at":123,"kind":"morning"}],"tomorrow":[{"at":456,"kind":"music"}],
   "growth_day":7,"music_queued":1,"as_of":111,"weekly":[{"at":100,"n":3}],"next_slot":123}
  data=public_status(dict(fields,editor_id=987654,token="private"))
  for k,v in fields.items():self.assertEqual(data[k],v)
  self.assertNotIn("editor_id",data)
  self.assertNotIn("token",data)

class PerformanceTests(unittest.TestCase):
 def test_metrics_are_numeric_only_and_restricted_to_known_ids(self):
  from types import SimpleNamespace as S
  from datetime import datetime,timezone
  from panel import message_metrics
  known=S(id=7,post=True,date=datetime(2026,12,25,tzinfo=timezone.utc),views=120,forwards=2,reactions=S(results=[S(count=3),S(count=4)]),message="PRIVATE",media=object())
  unknown=S(id=8,post=True,date=known.date,views=999,forwards=0,reactions=None)
  bad=S(id=9,post=True,date=known.date,views=None,forwards=0,reactions=None)
  rows=message_metrics([known,unknown,bad],{7,9})
  self.assertEqual(rows,[{"message_id":7,"posted_at":1798156800000,"views":120,"forwards":2,"reactions":7}])
  self.assertNotIn("PRIVATE",str(rows))



class BrandTests(unittest.TestCase):
 def test_subtle_brand_preserves_dimensions_and_changes_only_small_corner(self):
  import io
  from PIL import Image,ImageChops
  from panel import brand_image
  base=Image.new("RGB",(1024,1024),(120,140,160))
  source=io.BytesIO();base.save(source,format="PNG")
  result=Image.open(io.BytesIO(brand_image(source.getvalue()))).convert("RGB")
  self.assertEqual(result.size,base.size)
  diff=ImageChops.difference(base,result).convert("L").point(lambda p:255 if p>12 else 0)
  rect=diff.getbbox()
  self.assertIsNotNone(rect)
  self.assertGreater(rect[0],780);self.assertGreater(rect[1],950)
  self.assertLess((rect[2]-rect[0])*(rect[3]-rect[1]),1024*1024*.012)



class ReplicaTests(unittest.TestCase):
 def test_atomic_verified_replica_and_schema_sequences(self):
  import sqlite3,tempfile,json,hashlib,time,os
  from pathlib import Path
  from panel import REPLICA_SCHEMA,REPLICA_TABLES,install_replica
  source=sqlite3.connect(":memory:");source.row_factory=sqlite3.Row;source.executescript(REPLICA_SCHEMA)
  source.execute("INSERT INTO settings(id,paused,auto_publish,auto_image) VALUES(1,0,1,1)")
  source.execute("INSERT INTO posts (id,body,fingerprint,category,state,created,updated,message_id) VALUES(21,'private','sig','life','sent',1,2,42)")
  source.execute("UPDATE sqlite_sequence SET seq=100 WHERE name='posts'")
  source.execute("INSERT INTO generation VALUES('cron:test','2026-12-25',1)")
  source.execute("INSERT INTO updates VALUES(123,1)")
  source.commit()
  def snapshot():
   tables={t:{"columns":[r[1] for r in source.execute('PRAGMA table_info("'+t+'")')],"rows":[dict(r) for r in source.execute('SELECT * FROM "'+t+'"')]} for t in REPLICA_TABLES}
   payload={"ok":True,"schema_rev":"0011","snapshot_at":int(time.time()*1000),"row_count":sum(len(x["rows"]) for x in tables.values()),"sequences":[dict(r) for r in source.execute("SELECT * FROM sqlite_sequence")],"tables":tables}
   raw=json.dumps(payload).encode();return raw,hashlib.sha256(raw).hexdigest()
  with tempfile.TemporaryDirectory() as tmp:
   d=Path(tmp);raw,digest=snapshot();meta=install_replica(raw,digest,d)
   path=d/"replica.sqlite3"
   self.assertEqual(meta["table_counts"]["posts"],1)
   self.assertEqual(path.stat().st_mode&0o777,0o400)
   with sqlite3.connect("file:"+str(path)+"?mode=ro",uri=True) as target:
    self.assertEqual(target.execute("SELECT state,message_id FROM posts").fetchone(),("sent",42))
    self.assertEqual(target.execute("SELECT seq FROM sqlite_sequence WHERE name='posts'").fetchone()[0],100)
    self.assertEqual(target.execute("PRAGMA integrity_check").fetchone()[0],"ok")
   previous=path.read_bytes()
   with self.assertRaises(ValueError):install_replica(raw,"0"*64,d)
   self.assertEqual(path.read_bytes(),previous)
   bad=json.loads(raw);bad["tables"].pop("updates");badraw=json.dumps(bad).encode()
   with self.assertRaises(ValueError):install_replica(badraw,hashlib.sha256(badraw).hexdigest(),d)
   self.assertEqual(path.read_bytes(),previous)
   bad=json.loads(raw);bad["tables"]["post_metrics"]["rows"].append({"post_id":999,"horizon":"latest","posted_at":1,"observed_at":2,"views":1,"reactions":0,"forwards":0,"kind":"text"});bad["row_count"]+=1
   badraw=json.dumps(bad).encode()
   with self.assertRaises(sqlite3.IntegrityError):install_replica(badraw,hashlib.sha256(badraw).hexdigest(),d)
   self.assertEqual(path.read_bytes(),previous)
   source.execute("UPDATE settings SET paused=1");source.commit()
   raw2,digest2=snapshot();install_replica(raw2,digest2,d)
   self.assertEqual((d/"replica.previous.sqlite3").read_bytes(),previous)
   with sqlite3.connect("file:"+str(path)+"?mode=ro",uri=True) as target:self.assertEqual(target.execute("SELECT paused FROM settings").fetchone()[0],1)

class ReplicaSchemaParity(unittest.TestCase):
 def test_schema_matches_all_pinned_migrations_if_repository_present(self):
  import sqlite3
  from pathlib import Path
  from panel import REPLICA_SCHEMA,REPLICA_TABLES
  root=Path(__file__).resolve().parent.parent/"migrations"
  if not root.exists():self.skipTest("runtime image has embedded verified schema only")
  source=sqlite3.connect(":memory:");target=sqlite3.connect(":memory:")
  for f in sorted(root.glob("*.sql")):source.executescript(f.read_text())
  target.executescript(REPLICA_SCHEMA)
  for db in (source,target):
   self.assertEqual(set(x[0] for x in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")),set(REPLICA_TABLES))
  for name in REPLICA_TABLES:
   self.assertEqual(source.execute('PRAGMA table_info("'+name+'")').fetchall(),target.execute('PRAGMA table_info("'+name+'")').fetchall())
   self.assertEqual(source.execute('PRAGMA foreign_key_list("'+name+'")').fetchall(),target.execute('PRAGMA foreign_key_list("'+name+'")').fetchall())
  self.assertEqual(source.execute("SELECT name,sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name").fetchall(),target.execute("SELECT name,sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name").fetchall())
if __name__=="__main__": unittest.main()
