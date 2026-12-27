import importlib.util
import pathlib
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('upgrade_guard', pathlib.Path(__file__).with_name('upgrade-guard.py'))
g = importlib.util.module_from_spec(spec); spec.loader.exec_module(g)
A='a'*40
B='b'*40
H='1'*64
J='2'*64
K='3'*64
OLD={'migrations/001.sql':H}
NEW={**OLD,'migrations/002.sql':J}
APPROVAL={'from':A,'to':B,'scope':'additive','oldAppCompatible':True,'migrations':{'migrations/002.sql':J}}

class UpgradeGuardTests(unittest.TestCase):
 def test_no_schema_change_rolls_back_old_app(self):
  p=g.make_plan(OLD,OLD,OLD,A,B)
  self.assertTrue(g.permit_ledger(p,OLD,'rollback'))
 def test_unknown_database_schema_is_blocked(self):
  with self.assertRaises(ValueError): g.make_plan(OLD,NEW,NEW,A,B,APPROVAL)
 def test_removed_or_modified_migration_refused(self):
  for m in ({},{'migrations/001.sql':K}):
   with self.assertRaises(ValueError): g.make_plan(OLD,m,OLD,A,B,APPROVAL)
 def test_new_migration_requires_exact_approval_and_rollback_compatibility(self):
  for approval in (None,{**APPROVAL,'oldAppCompatible':False},{**APPROVAL,'to':A},
                   {**APPROVAL,'migrations':{'migrations/002.sql':K}}):
   with self.assertRaises(ValueError): g.make_plan(OLD,NEW,OLD,A,B,approval)
  p=g.make_plan(OLD,NEW,OLD,A,B,APPROVAL)
  self.assertTrue(g.permit_ledger(p,NEW,'new'))
  self.assertTrue(g.permit_ledger(p,NEW,'rollback'))
  self.assertFalse(g.permit_ledger(p,{**NEW,'migrations/extra.sql':K},'rollback'))
 def test_ledger_parsing(self):
  self.assertEqual(g.parse_ledger('migrations/001.sql\t'+H+'\n'),OLD)
  for raw in ('','migrations/001.sql\tbroken','migrations/001.sql\t'+H+'\n'+'migrations/001.sql\t'+H,
              'migrations/001.sql|'+H):
   with self.assertRaises(ValueError): g.parse_ledger(raw)
 def test_ci_requires_latest_exact_push_of_every_workflow(self):
  runs=[{'path':p,'head_sha':A,'event':'push','status':'completed','conclusion':'success','updated_at':'2026-01-01'} for p in g.WORKFLOWS]
  g.verify_ci({'workflow_runs':runs},A)
  with self.assertRaises(ValueError): g.verify_ci({'workflow_runs':runs[:-1]},A)
  with self.assertRaises(ValueError): g.verify_ci({'workflow_runs':runs},B)
  with self.assertRaises(ValueError): g.verify_ci({'workflow_runs':runs+[{**runs[0],'updated_at':'2026-01-02','conclusion':'failure'}]},A)
 def test_runtime_identity_and_flags_fail_closed(self):
  api={'origin':g.PUBLIC_ORIGIN,'legacy':'123456789','publish':'false','billing':'false'}
  self.assertEqual(g.validate_runtime(api,api),(g.PUBLIC_ORIGIN,'123456789'))
  for v in ({**api,'origin':'https://example.test'},{**api,'legacy':''},{**api,'publish':'true'}):
   with self.assertRaises(ValueError): g.validate_runtime(v,v)
  with self.assertRaises(ValueError): g.validate_runtime(api,{**api,'legacy':'987654321'})
 def test_manifest_matches_exact_bytes_and_blocks_unsafe_dirs(self):
  with tempfile.TemporaryDirectory() as root:
   r=pathlib.Path(root)/'saas'; r.mkdir()
   (r/'migrations').mkdir(); (r/'migrations'/'001.sql').write_bytes(b'SELECT 1;\r\n')
   (r/'migrate.js').write_text("const dirs=['migrations','billing'];")
   self.assertEqual(g.migration_manifest(root),{'migrations/001.sql':g.hashlib.sha256(b'SELECT 1;\r\n').hexdigest()})
   (r/'migrate.js').write_text("const dirs=['migrations','../hidden'];")
   with self.assertRaises(ValueError): g.migration_manifest(root)

 def test_compose_guards_exact_scope(self):
  import copy
  p='/opt/sendpost-subscription-private'; root='/opt/sendpost-subscription-releases/'+A
  legacy='123456789'; origin=g.PUBLIC_ORIGIN
  services={}
  for name in ('api','worker','migrate'):
   env={'PORT':'8080','NODE_ENV':'production','SAAS_PUBLISH_ENABLED':'false','SAAS_BILLING_ENABLED':'false'}
   names=g.APP_SECRETS if name!='migrate' else {'db_migrator_password'}
   if name!='migrate': env.update(SAAS_PUBLIC_ORIGIN=origin,SAAS_LEGACY_BOT_ID=legacy)
   services[name]={'image':'sendpost-subscription:'+A,'read_only':True,'user':'10001:10001','cap_drop':['ALL'],
      'security_opt':['no-new-privileges:true'],'build':{'context':root,'dockerfile':'saas/deploy/Dockerfile'},
      'networks':{'backend':None} if name=='migrate' else {'backend':None,'ingress':None},
      'environment':env,'secrets':[{'source':n,'target':'/run/secrets/'+n} for n in names]}
  services.update(postgres={},redis={})
  services['api']['ports']=[{'host_ip':'127.0.0.1','target':8080,'published':'18768'}]
  c={'name':'sendpost-subscription-staging','services':services,
     'networks':{'backend':{'internal':True,'name':'sendpost-subscription-staging_backend'},'ingress':{'name':'sendpost-subscription-staging_ingress'}},
     'secrets':{n:{'file':p+'/'+n} for n in g.APP_SECRETS|{'db_bootstrap_password','db_migrator_password'}}}
  self.assertTrue(g.validate_compose(c,A,origin,legacy,p,root))
  for change in (
    lambda d:d['services']['api']['ports'][0].update(host_ip='0.0.0.0'),
    lambda d:d['services']['api']['environment'].update(SAAS_LEGACY_BOT_ID='123456780'),
    lambda d:d['services']['worker'].update(privileged=True),
    lambda d:d['services']['migrate']['secrets'][0].update(target='/config/secret'),
    lambda d:d['services']['api']['build'].update(context='/'),
    lambda d:d['networks']['backend'].update(internal=False),
  ):
   changed=copy.deepcopy(c); change(changed)
   with self.assertRaises(ValueError):g.validate_compose(changed,A,origin,legacy,p,root)

if __name__=='__main__': unittest.main()
