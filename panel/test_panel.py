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
if __name__=="__main__": unittest.main()