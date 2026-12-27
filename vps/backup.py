"""Rotate seven daily, verified primary DB backups on the local host."""
import os
import sqlite3
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from contextlib import closing

def backup(home):
    source = home / 'live/data/editorial.sqlite3'
    directory = home / 'daily'
    directory.mkdir(mode=0o700, exist_ok=True)
    date = datetime.now(timezone.utc).date().isoformat()
    dest = directory / ('editorial-' + date + '.sqlite3')
    fd, name = tempfile.mkstemp(dir=directory, prefix='.copy-')
    os.close(fd)
    tmp = Path(name)
    try:
        with closing(sqlite3.connect(source.as_uri()+'?mode=ro', uri=True, timeout=15)) as src:
            with closing(sqlite3.connect(tmp)) as db:
                src.backup(db)
                if db.execute('pragma integrity_check').fetchall() != [('ok',)] or db.execute('pragma foreign_key_check').fetchone():
                    raise ValueError('bad backup')
                if db.execute('select count(*) from settings where id=1').fetchone()[0] != 1:
                    raise ValueError('missing configuration')
                if db.execute("select count(*) from sqlite_master where type='table' and name not like 'sqlite_%'").fetchone()[0] != 16:
                    raise ValueError('schema changed')
                db.execute('select id, state, message_id from posts limit 1')
        tmp.chmod(0o400)
        os.replace(tmp,dest)
        for file in sorted(directory.glob('editorial-????-??-??.sqlite3'))[:-7]:
            file.unlink()
        fd=os.open(directory,os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    finally:
        tmp.unlink(missing_ok=True)

if __name__ == '__main__':
    os.umask(0o077)
    backup(Path('/opt/sendpost-vps'))
