#!/usr/bin/env python3
"""Private staging secret file operations. No webhook registration or restart."""
import os, stat, re, secrets, hashlib, json, sys
from contextlib import contextmanager
PRIVATE="/opt/sendpost-subscription-private"
TOKEN="customer_bot_token"
WEBHOOK="customer_webhook_secret"
RECEIPT=".customer-webhook-empty-rollback.json"
HEX=re.compile(rb"[0-9a-f]{64}\n\Z")
def require(ok):
    if not ok: raise ValueError("private secret state refused")
def same(s,t): return (s.st_dev,s.st_ino)==(t.st_dev,t.st_ino)
def fsync_dir(d): os.fsync(d)
@contextmanager
def directory(root,uid):
    d=os.open(root,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        s=os.fstat(d);require(s.st_uid==uid and stat.S_IMODE(s.st_mode)==0o700 and os.path.realpath(root)==root)
        yield d
    finally: os.close(d)
@contextmanager
def private_file(d,name,uid,write=False,receipt=False,file_mode=0o444):
    f=os.open(name,(os.O_RDWR if write else os.O_RDONLY)|os.O_NOFOLLOW,dir_fd=d)
    try:
        s=os.fstat(f);require(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==uid and stat.S_IMODE(s.st_mode)==(0o600 if receipt else file_mode))
        require(same(s,os.stat(name,dir_fd=d,follow_symlinks=False)))
        yield f,s
    finally: os.close(f)
def read_exact(f,max_size):
    s=os.fstat(f);require(0<=s.st_size<=max_size)
    data=os.pread(f,max_size+1,0);require(len(data)==s.st_size)
    return data
def read_receipt(d,uid,s):
    with private_file(d,RECEIPT,uid,receipt=True) as (f,_):
        r=json.loads(read_exact(f,1024))
    require(isinstance(r,dict) and set(r)=={"version","device","inode","originalSize","generatedDigest"})
    require(r["version"]==1 and r["device"]==s.st_dev and r["inode"]==s.st_ino and r["originalSize"]==0 and isinstance(r["generatedDigest"],str) and re.fullmatch(r"[a-f0-9]{64}",r["generatedDigest"]))
    return r
def matches(data,r): return HEX.fullmatch(data) is not None and secrets.compare_digest(hashlib.sha256(data).hexdigest(),r["generatedDigest"])
def operation(mode,root=PRIVATE,uid=0,file_mode=0o444):
    """root/uid injection is for disposable fixture tests only; CLI fixed."""
    require(mode in ("check","prepare","rollback"))
    with directory(root,uid) as d, private_file(d,TOKEN,uid,file_mode=file_mode) as (token,ts):
        require(read_exact(token,0)==b"")
        with private_file(d,WEBHOOK,uid,write=mode!="check",file_mode=file_mode) as (f,s):
            data=read_exact(f,65)
            if mode=="check":
                if data:
                    require(matches(data,read_receipt(d,uid,s)))
                    return "dedicated_secret_prepared"
                # An interrupted or rolled-back receipt may remain; never reuse it.
                return "empty"
            if mode=="prepare":
                require(data==b"")
                value=secrets.token_hex(32).encode()+b"\n"
                r={"version":1,"device":s.st_dev,"inode":s.st_ino,"originalSize":0,"generatedDigest":hashlib.sha256(value).hexdigest()}
                b=os.open(RECEIPT,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=d)
                try:
                    blob=json.dumps(r,separators=(",",":")).encode()
                    require(os.write(b,blob)==len(blob));os.fsync(b)
                finally: os.close(b)
                fsync_dir(d)
                require(read_exact(token,0)==b"" and same(ts,os.stat(TOKEN,dir_fd=d,follow_symlinks=False)))
                require(same(s,os.stat(WEBHOOK,dir_fd=d,follow_symlinks=False)) and read_exact(f,0)==b"")
                require(os.pwrite(f,value,0)==len(value));os.fsync(f);fsync_dir(d)
                require(matches(read_exact(f,65),r))
                return "dedicated_secret_prepared"
            r=read_receipt(d,uid,s)
            if data==b"": return "already_empty"
            require(matches(data,r) and same(s,os.stat(WEBHOOK,dir_fd=d,follow_symlinks=False)))
            os.ftruncate(f,0);os.fsync(f);fsync_dir(d)
            require(read_exact(f,0)==b"")
            return "dedicated_secret_rolled_back"
if __name__=="__main__":
    try:
        require(os.geteuid()==0 and sys.argv[1:]==['check'])
        print(operation(sys.argv[1]))
    except Exception:
        print("Private webhook secret operation refused",file=sys.stderr)
        sys.exit(1)
