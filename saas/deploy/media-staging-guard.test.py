import copy, importlib.util, pathlib, unittest
p=pathlib.Path(__file__).with_name("media-staging-guard.py")
s=importlib.util.spec_from_file_location("media_staging_guard",p);g=importlib.util.module_from_spec(s);s.loader.exec_module(g)
def base():
 return {"name":"sendpost-subscription-staging","services":{"api":{"user":"10001:10001","read_only":True,"environment":{"SAAS_PUBLISH_ENABLED":"false","SAAS_BILLING_ENABLED":"false"},"secrets":[{"source":"existing","target":"/run/secrets/existing"}]},"worker":{},"postgres":{},"redis":{},"migrate":{}},"volumes":{"pgdata":{"name":"existing"}},"secrets":{"existing":{"file":"/private/existing"}}}
def rendered():
 x=base();a=x["services"]["api"]
 a["volumes"]=[{"type":"volume","source":"commercial_media","target":g.TARGET,"volume":{"nocopy":True}}]
 a["secrets"] += [{"source":n,"target":"/run/secrets/"+n} for n in ("commercial_media_key","commercial_media_config")]
 x["volumes"]["commercial_media"]={"external":True,"name":g.VOLUME}
 x["secrets"].update(commercial_media_key={"file":g.ROOT+"/media_master_key"},commercial_media_config={"file":g.ROOT+"/config.json"})
 return x
class Guard(unittest.TestCase):
 def test_capacity(self):
  self.assertTrue(g.capacity(13*g.GIB,30*g.GIB))
  for f,t in [(12*g.GIB,30*g.GIB),(14*g.GIB,13*g.GIB),(-1,30*g.GIB),(True,1)]:
   with self.assertRaises(ValueError):g.capacity(f,t)
 def test_volume_match(self):
  v={"Name":g.VOLUME,"Driver":"local","Scope":"local","Options":{"type":"none","device":g.DATA,"o":"bind,nodev,nosuid,noexec"},"Labels":{"sendpost.scope":"subscription-stage-media"}}
  self.assertTrue(g.volume_info([v]))
  for k,val in [("Name","legacy"),("Driver","other"),("Options",{"type":"none","device":"/opt/sendpost","o":"bind"}),("Labels",{})]:
   with self.assertRaises(ValueError):g.volume_info([{**v,k:val}])
 def test_exact_overlay(self):
  self.assertTrue(g.overlay(base(),rendered()))
  for change in (
   lambda a:a["services"]["api"]["environment"].update(SAAS_MEDIA_ENABLED="true"),
   lambda a:a["services"]["api"].update(privileged=True),
   lambda a:a["services"]["api"]["volumes"][0].update(source="pgdata"),
   lambda a:a["services"]["api"]["volumes"][0].update(read_only=True),
   lambda a:a["services"]["api"]["volumes"][0].update(bind={"propagation":"shared"}),
   lambda a:a["services"]["worker"].update(volumes=[{"target":g.TARGET}]),
   lambda a:a["secrets"]["commercial_media_key"].update(file="/opt/sendpost/token"),
   lambda a:a["volumes"]["commercial_media"].update(name="legacy"),
   lambda a:a["services"]["redis"].update(image="new"),
   lambda a:a["services"]["api"].update(ports=[{"published":8080}]),
  ):
   a=rendered();change(a)
   with self.assertRaises(ValueError):g.overlay(base(),a)
 def test_admission_config_false(self):
  self.assertFalse(g.CONFIG["admissionEnabled"])
  self.assertEqual(g.CONFIG["minFreeBytes"],8*g.GIB)
if __name__=="__main__": unittest.main()
