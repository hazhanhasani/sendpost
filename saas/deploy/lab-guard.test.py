import copy
import importlib.util
import pathlib
import unittest

spec=importlib.util.spec_from_file_location('lab_guard',pathlib.Path(__file__).with_name('lab-guard.py'))
g=importlib.util.module_from_spec(spec); spec.loader.exec_module(g)
PROJECT='sendpost-saas-lab-aabbccddeeff'
ROOT='/workspace/reviewed'
WORK='/tmp/disposable-lab'
APP={'db_app_password','redis_password','session_secret','customer_bot_token','customer_webhook_secret','saas_master_key'}
def fixture():
 names=APP|{'db_bootstrap_password','db_migrator_password'}
 s={}
 for service in ('api','worker','migrate'):
  secrets=APP if service!='migrate' else {'db_migrator_password'}
  s[service]={'image':'sendpost-subscription-lab:aabbccddeeff','read_only':True,'user':'10001:10001','cap_drop':['ALL'],
   'security_opt':['no-new-privileges:true'],'build':{'context':ROOT,'dockerfile':'saas/deploy/Dockerfile'},
   'secrets':[{'source':n,'target':'/run/secrets/'+n} for n in secrets],
   'networks':{'backend':None} if service=='migrate' else {'backend':None,'ingress':None},
   'environment':{'SAAS_LAB_ID':'aabbccddeeff','SAAS_PUBLISH_ENABLED':'false','SAAS_BILLING_ENABLED':'false'}}
 for service,volume,target,script,script_target,secrets in [
  ('postgres','pgdata','/var/lib/postgresql/data','init-db.sh','/docker-entrypoint-initdb.d/10-roles.sh',{'db_bootstrap_password','db_migrator_password','db_app_password'}),
  ('redis','redisdata','/data','redis-start.sh','/redis-start.sh',{'redis_password'})]:
  s[service]={'image':'postgres:17-alpine' if service=='postgres' else 'redis:7.4-alpine','networks':{'backend':None},
   'secrets':[{'source':n,'target':'/run/secrets/'+n} for n in secrets],
   'volumes':[{'type':'volume','source':volume,'target':target},{'type':'bind','source':WORK+'/'+script,'target':script_target,'read_only':True}]}
 return {'name':PROJECT,'services':s,'networks':{n:{'name':PROJECT+'_'+n,'internal':True} for n in ('backend','ingress')},
  'volumes':{n:{'name':PROJECT+'_'+n} for n in ('pgdata','redisdata')},
  'secrets':{n:{'file':WORK+'/private/'+n} for n in names}}

class TestLabGuard(unittest.TestCase):
 def test_verified_disposable_config(self):
  self.assertTrue(g.validate(fixture(),PROJECT,ROOT,WORK))
 def test_refuses_staging_project(self):
  with self.assertRaises(ValueError):g.validate(fixture(),'sendpost-subscription-staging',ROOT,WORK)
 def test_refuses_network_data_and_credential_escape(self):
  for change in (
   lambda d:d['services']['api'].update(ports=[{'published':18768}]),
   lambda d:d['services']['api'].update(network_mode='host'),
   lambda d:d['networks']['ingress'].update(internal=False),
   lambda d:d['volumes']['pgdata'].update(name='sendpost-subscription-staging_pgdata'),
   lambda d:d['volumes']['redisdata'].update(external=True),
   lambda d:d['services']['postgres']['volumes'][0].update(source='/opt/sendpost-vps/live/data'),
   lambda d:d['secrets']['customer_bot_token'].update(file='/opt/sendpost-subscription-private/customer_bot_token'),
   lambda d:d['services']['worker']['environment'].update(SAAS_PUBLISH_ENABLED='true'),
   lambda d:d['services']['api']['environment'].update(CUSTOMER_BOT_TOKEN='should-not-be-here'),
   lambda d:d['services']['api']['environment'].update(SAAS_PUBLIC_ORIGIN='https://obs.bluepanel.sbs'),
   lambda d:d['services']['api'].update(container_name='sendpost-engine'),
  ):
   changed=fixture();change(changed)
   with self.assertRaises(ValueError):g.validate(changed,PROJECT,ROOT,WORK)

if __name__=='__main__':unittest.main()
