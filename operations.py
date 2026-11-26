"""Back up a consistent database snapshot and its immutable release files."""
from contextlib import closing
from datetime import datetime
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
from uuid import uuid4


def digest(path):
    with path.open('rb') as source:
        return hashlib.file_digest(source,'sha256').hexdigest()


def backup(database, destination, data_dir):
    if not database.is_file():
        raise ValueError('数据库不存在')
    destination.mkdir(parents=True,exist_ok=True)
    name=datetime.now().strftime('%Y%m%d-%H%M%S')+'-'+uuid4().hex[:6]
    stage=destination/('.partial-'+name)
    stage.mkdir()
    try:
        target=stage/'engineering.sqlite3'
        with closing(sqlite3.connect(database.resolve().as_uri()+'?mode=ro',uri=True)) as source, closing(sqlite3.connect(target)) as copy:
            source.backup(copy)
            if copy.execute('PRAGMA integrity_check').fetchone()[0]!='ok':
                raise ValueError('数据库完整性检查失败')
            files=copy.execute('SELECT id,path,sha256 FROM drawing_bundles').fetchall()
        for ident, source, expected in files:
            path=stage/'data'/'bundles'/f'{ident}.pdf'
            path.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(source,path)
            if digest(path)!=expected:
                raise ValueError(f'整包 {ident} 摘要不符')
        for item in ('controlled-seal.png','converter.json'):
            source=data_dir/item
            if source.is_file():
                (stage/'data').mkdir(exist_ok=True)
                shutil.copyfile(source,stage/'data'/item)
        manifest={p.relative_to(stage).as_posix():digest(p) for p in stage.rglob('*') if p.is_file()}
        (stage/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
        stage.rename(destination/name)
        return destination/name
    except BaseException:
        shutil.rmtree(stage,ignore_errors=True)
        raise


def restore(snapshot,destination):
    if destination.exists():
        raise ValueError('请选择尚不存在的恢复目录')
    manifest=json.loads((snapshot/'manifest.json').read_text(encoding='utf8'))
    if 'engineering.sqlite3' not in manifest:
        raise ValueError('无效的备份目录')
    for name,expected in manifest.items():
        source=(snapshot/name).resolve()
        if not source.is_relative_to(snapshot.resolve()) or digest(source)!=expected:
            raise ValueError('备份文件校验失败')
    stage=destination.with_name('.restore-'+uuid4().hex)
    stage.mkdir(parents=True)
    try:
        for name in manifest:
            path=stage/name
            path.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(snapshot/name,path)
        with closing(sqlite3.connect(stage/'engineering.sqlite3')) as conn:
            for ident, in conn.execute('SELECT id FROM drawing_bundles').fetchall():
                conn.execute('UPDATE drawing_bundles SET path=? WHERE id=?',(str((destination/'data'/'bundles'/f'{ident}.pdf').resolve()),ident))
            conn.execute('DELETE FROM sessions')
            conn.commit()
            if conn.execute('PRAGMA foreign_key_check').fetchone():
                raise ValueError('恢复后关联校验失败')
        stage.rename(destination)
        return destination
    except BaseException:
        shutil.rmtree(stage,ignore_errors=True)
        raise


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('action',choices=['backup','restore'])
    parser.add_argument('source',type=Path)
    parser.add_argument('destination',type=Path)
    parser.add_argument('--data',type=Path,default=Path(os.environ.get('DESK_DATA') or Path(__file__).parent/'data'))
    args=parser.parse_args()
    print(backup(args.source,args.destination,args.data) if args.action=='backup' else restore(args.source,args.destination))
