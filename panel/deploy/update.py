#!/usr/bin/env python3
"""Install the tested panel runtime from a pinned public GitHub commit."""
import hashlib, json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
API='https://api.github.com/repos/hazhanhasani/sendpost'
RAW='https://raw.githubusercontent.com/hazhanhasani/sendpost'
ROOT=Path('/opt/sendpost')
STATE=Path('/opt/sendpost-updater')
FILES=('Dockerfile','panel.py','index.html','app.js','style.css','test_panel.py','test_routes.py')
CONTAINER='sendpost-panel'
ROLLBACK='sendpost-panel-rollback'
def run(*args, quiet=False):
    return subprocess.run(args,check=True,stdout=subprocess.PIPE if quiet else None,text=True,timeout=600)
def get(url,limit=4*1024*1024):
    req=urllib.request.Request(url,headers={'User-Agent':'SendPost-VPS-updater/1.0','Accept':'application/json' if url.startswith(API) else '*/*'})
    with urllib.request.urlopen(req,timeout=20) as response:
        if response.geturl()!=url: raise RuntimeError('unexpected redirect')
        data=response.read(limit+1)
    if len(data)>limit: raise RuntimeError('response too large')
    return data
def api(path):
    return json.loads(get(API+path))
def blob(data):
    return hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()
def file_hashes(root):
    return {n:blob((root/n).read_bytes()) for n in FILES}
def ready():
    try:
        with urllib.request.urlopen('http://127.0.0.1:18765/health',timeout=3) as r:
            return json.load(r).get('ok') is True
    except Exception:return False
def verified_main():
    head=api('/commits/main')['sha']
    if not re.fullmatch('[0-9a-f]{40}',head):raise RuntimeError('invalid commit')
    data=api('/git/trees/'+head+'?recursive=1')
    if data.get('truncated'):raise RuntimeError('truncated tree')
    tree={x['path']:x for x in data['tree']}
    wanted={}
    for n in FILES:
        x=tree['panel/'+n]
        if x['type']!='blob' or x['mode']!='100644' or not re.fullmatch('[0-9a-f]{40}',x['sha']):
            raise RuntimeError('unexpected panel file')
        wanted[n]=x['sha']
    return head,wanted
def ci_passed(head):
    runs=api('/actions/runs?head_sha='+head+'&event=push&per_page=20')['workflow_runs']
    return all(any(x['name']==name and x['head_sha']==head and x['conclusion']=='success' and x['status']=='completed' for x in runs) for name in ('Panel checks','Local editorial checks'))
def start(tag):
    run('docker','run','-d','--name',CONTAINER,'--restart','unless-stopped','--env-file',str(ROOT/'.env'),'-v',str(ROOT/'data')+':/data','-p','127.0.0.1:18765:8080','--memory','256m','--memory-swap','512m','--cpus','0.8','--read-only','--tmpfs','/tmp:size=16m','--cap-drop','ALL','--security-opt','no-new-privileges',tag)
def deploy(stage,head):
    tag='sendpost-panel:'+head[:12]
    run('docker','build','--pull','-t',tag,str(stage))
    run('docker','run','--rm','--network','none','--memory','256m','--cpus','0.8',tag,'python','-m','unittest','discover','-p','test_*.py','-v')
    if not ready():raise RuntimeError('current panel unhealthy; no cutover')
    # Only one running Telegram session. Retain the exact original container for rollback until healthy.
    if subprocess.run(['docker','inspect',ROLLBACK],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:
        raise RuntimeError('unresolved previous rollback container')
    run('docker','stop',CONTAINER)
    try:run('docker','rename',CONTAINER,ROLLBACK)
    except BaseException:
        run('docker','start',CONTAINER);raise
    try:
        start(tag)
        for _ in range(30):
            if ready():break
            time.sleep(1)
        else:raise RuntimeError('new panel failed health probe')
        # Keep previous runtime files in staging for failure recovery.
        prior=stage/'prior';prior.mkdir()
        for name in FILES:shutil.copyfile(ROOT/name,prior/name)
        try:
            for name in FILES:
                tmp=ROOT/(name+'.new')
                shutil.copyfile(stage/name,tmp);os.replace(tmp,ROOT/name)
            run('docker','rm',ROLLBACK)
        except BaseException:
            for name in FILES:shutil.copyfile(prior/name,ROOT/name)
            raise
    except BaseException:
        subprocess.run(['docker','rm','-f',CONTAINER],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        run('docker','rename',ROLLBACK,CONTAINER)
        run('docker','start',CONTAINER)
        raise
def main():
    head,wanted=verified_main()
    if wanted==file_hashes(ROOT):
        print('Panel already matches verified main runtime; no rebuild:',head[:12]);return
    if '--check' in sys.argv:
        print('Panel runtime differs; no changes in check mode:',head[:12]);return
    if not ci_passed(head):
        print('Waiting for successful checks at',head[:12]);return
    with tempfile.TemporaryDirectory(prefix='stage-',dir=STATE) as folder:
        stage=Path(folder)
        for n,h in wanted.items():
            data=get(RAW+'/'+head+'/panel/'+n,1024*1024)
            if blob(data)!=h:raise RuntimeError('blob digest mismatch')
            (stage/n).write_bytes(data)
        deploy(stage,head)
    print('Panel deployed:',head[:12])
if __name__=='__main__':
    try:main()
    except Exception as exc:
        print('Update refused or rolled back:',type(exc).__name__,file=sys.stderr);sys.exit(1)
