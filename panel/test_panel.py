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

if __name__=="__main__": unittest.main()
