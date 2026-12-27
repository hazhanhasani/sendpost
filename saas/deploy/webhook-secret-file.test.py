import importlib.util, pathlib, os, tempfile, unittest, stat
p=pathlib.Path(__file__).with_name("webhook-secret-file.py")
s=importlib.util.spec_from_file_location("webhook_secret_file",p); g=importlib.util.module_from_spec(s);s.loader.exec_module(g)
class Files(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
  self.root=pathlib.Path(self.temp.name);self.root.chmod(0o700)
  self.token=self.root/g.TOKEN;self.webhook=self.root/g.WEBHOOK
  for f in (self.token,self.webhook): f.write_bytes(b"");f.chmod(0o600)
 def op(self,mode):return g.operation(mode,str(self.root),os.getuid(),0o600)
 def test_preserve_inode_random_prepare_and_empty_rollback(self):
  before=self.webhook.stat()
  self.assertEqual(self.op("check"),"empty");self.assertEqual(self.op("prepare"),"dedicated_secret_prepared")
  secret=self.webhook.read_bytes();self.assertRegex(secret,g.HEX);self.assertEqual(self.webhook.stat().st_ino,before.st_ino)
  receipt=self.root/g.RECEIPT;self.assertEqual(stat.S_IMODE(receipt.stat().st_mode),0o600);self.assertNotIn(secret.strip(),receipt.read_bytes())
  self.assertEqual(self.op("check"),"dedicated_secret_prepared")
  with self.assertRaises((ValueError,FileExistsError)): self.op("prepare")
  self.assertEqual(self.op("rollback"),"dedicated_secret_rolled_back");self.assertEqual(self.webhook.read_bytes(),b"");self.assertEqual(self.token.read_bytes(),b"")
  self.assertEqual(self.op("rollback"),"already_empty");self.assertEqual(self.webhook.stat().st_ino,before.st_ino)
  with self.assertRaises(FileExistsError): self.op("prepare")
 def test_nonempty_token_unknown_secret_and_tamper_refused(self):
  self.token.write_bytes(b"not empty")
  for mode in ("prepare","check","rollback"):
   with self.assertRaises(ValueError): self.op(mode)
  self.token.write_bytes(b"");self.webhook.write_bytes(b"f"*64+b"\n")
  with self.assertRaises((ValueError,FileNotFoundError)): self.op("check")
  with self.assertRaises(ValueError): self.op("prepare")
  self.webhook.write_bytes(b"");self.op("prepare");self.webhook.write_bytes(b"0"*64+b"\n")
  with self.assertRaises(ValueError): self.op("rollback")
  self.assertEqual(self.webhook.read_bytes(),b"0"*64+b"\n")
 def test_unsafe_parent_mode_file_mode_symlink_hardlink_refused(self):
  self.root.chmod(0o755)
  with self.assertRaises(ValueError): self.op("check")
  self.root.chmod(0o700);self.webhook.chmod(0o644)
  with self.assertRaises(ValueError): self.op("check")
  self.webhook.chmod(0o600);alias=self.root/"alias";os.link(self.webhook,alias)
  with self.assertRaises(ValueError): self.op("check")
  alias.unlink();self.webhook.unlink();self.webhook.symlink_to(self.token)
  with self.assertRaises(OSError): self.op("prepare")
if __name__=="__main__":unittest.main()
