#!/usr/bin/env python3
"""Offline media staging guard; no Docker calls, no provisioning, no secrets read."""
import json,re,sys
ROOT="/opt/sendpost-subscription-media"
DATA=ROOT+"/objects"
VOLUME="sendpost-subscription-stage-media"
TARGET="/var/lib/sendpost/media"
GIB=1024**3
CAP=4*GIB
RESERVE=8*GIB
BACKUP_MARGIN=GIB
CONFIG={"version":1,"maxDiskBytes":CAP,"minFreeBytes":RESERVE,"maxFileBytes":32*1024**2,"maxTenantBytes":512*1024**2,"maxTenantAssets":1000,"admissionEnabled":False}
def require(ok):
    if not ok: raise ValueError("Media staging guard refused")
def capacity(free,total):
    require(type(free) is int and type(total) is int and 0<=free<=total)
    require(free>=CAP+RESERVE+BACKUP_MARGIN)
    return True
def volume_info(raw):
    require(isinstance(raw,list) and len(raw)==1 and isinstance(raw[0],dict))
    v=raw[0]
    require(v.get("Name")==VOLUME and v.get("Driver")=="local" and v.get("Scope")=="local")
    opt=v.get("Options") or {}
    require(set(opt)=={"type","o","device"} and opt["type"]=="none" and opt["device"]==DATA)
    require(set(opt["o"].split(","))=={"bind","nodev","nosuid","noexec"})
    require((v.get("Labels") or {}).get("sendpost.scope")=="subscription-stage-media")
    return True
def overlay(base, candidate):
    """Compare rendered base and candidate, allowing exactly the added API mount/secrets.
    New network, image/env/command/ports/flags, dependency, role or legacy changes refused.
    Designed for this storage-only overlay, not sidecar-combined configuration."""
    require(isinstance(base,dict) and isinstance(candidate,dict))
    import copy
    a=copy.deepcopy(base);b=copy.deepcopy(candidate)
    require(a.get("name")==b.get("name")=="sendpost-subscription-staging")
    sa=a.get("services",{});sb=b.get("services",{})
    require(set(sa)==set(sb)=={"api","worker","postgres","redis","migrate"})
    api=sb["api"];old=sa["api"]
    require(api.get("user")=="10001:10001" and api.get("read_only") is True)
    e=api.get("environment",{})
    require(e.get("SAAS_PUBLISH_ENABLED")==e.get("SAAS_BILLING_ENABLED")=="false")
    require(all(e.get(k,"false")=="false" for k in ("SAAS_AI_ENABLED","SAAS_SOURCE_REFRESH_ENABLED","SAAS_SCHEDULE_PLANNING_ENABLED","SAAS_MEDIA_ENABLED")))
    volumes=api.get("volumes",[]);oldvol=old.get("volumes",[])
    require(len(volumes)==len(oldvol)+1)
    add=[v for v in volumes if v.get("target")==TARGET]
    require(len(add)==1 and not any(v.get("target")==TARGET for v in oldvol))
    expected=add[0]
    require(expected.get("type")=="volume" and expected.get("source")=="commercial_media" and not expected.get("read_only",False) and expected.get("volume")=={"nocopy":True})
    require(set(expected)<= {"type","source","target","read_only","volume"})
    api["volumes"]=[v for v in volumes if v.get("target")!=TARGET]
    if "volumes" not in old: api.pop("volumes")
    secrets=api.get("secrets",[]);oldsec=old.get("secrets",[])
    expected_secrets={"commercial_media_key":"/run/secrets/commercial_media_key","commercial_media_config":"/run/secrets/commercial_media_config"}
    require(len(secrets)==len(oldsec)+2)
    for name,target in expected_secrets.items():
        found=[x for x in secrets if x.get("source")==name]
        require(len(found)==1 and found[0]=={"source":name,"target":target})
    api["secrets"]=[x for x in secrets if x.get("source") not in expected_secrets]
    vd=b.get("volumes",{});require(vd.pop("commercial_media",None)=={"name":VOLUME,"external":True})
    sd=b.get("secrets",{})
    require(sd.pop("commercial_media_key",None)=={"file":ROOT+"/media_master_key"})
    require(sd.pop("commercial_media_config",None)=={"file":ROOT+"/config.json"})
    require(a==b)
    return True
if __name__=="__main__":
    try:
        mode,*args=sys.argv[1:]
        if mode=="capacity" and len(args)==2:capacity(int(args[0]),int(args[1]))
        elif mode=="volume" and len(args)==1:
            with open(args[0],encoding="utf-8") as f:volume_info(json.load(f))
        elif mode=="overlay" and len(args)==2:
            with open(args[0],encoding="utf-8") as f,open(args[1],encoding="utf-8") as g: overlay(json.load(f),json.load(g))
        elif mode=="config" and not args:
            print(json.dumps(CONFIG,separators=(",",":")))
        else: raise ValueError()
    except Exception:
        print("Media staging guard refused",file=sys.stderr);sys.exit(1)
