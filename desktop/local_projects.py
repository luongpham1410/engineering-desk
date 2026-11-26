"""Local project folders and the per-account index on this workstation."""
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import tempfile
from zipfile import ZipFile


CONTRACTS = Path('01-输入资料/01-合同信息传递表/合同信息传递表')
MARKER = '工作台项目.json'


def io_path(path):
    value = str(path.absolute())
    if os.name != 'nt' or value.startswith('\\\\?\\'):
        return path
    return Path('\\\\?\\UNC\\' + value[2:] if value.startswith('\\\\') else '\\\\?\\' + value)


def safe_name(value):
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', value).strip(' .')[:90].rstrip(' .')
    if not name or name.split('.')[0].upper() in {'CON', 'NUL', 'PRN', 'AUX', *(f'{p}{i}' for p in ('COM', 'LPT') for i in range(1, 10))}:
        name = '_' + name
    return name


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')


class LocalProjects:
    def __init__(self, config_dir, archive, default_root):
        self.archive = archive
        self.default_root = default_root
        config_dir.mkdir(parents=True, exist_ok=True)
        self.index = config_dir / 'local-projects.sqlite3'
        with closing(self.connect()) as db:
            db.executescript('''
                CREATE TABLE IF NOT EXISTS roots(account TEXT PRIMARY KEY, path TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS folders(account TEXT, project TEXT, path TEXT UNIQUE,
                                                    PRIMARY KEY(account, project));''')

    def connect(self):
        return sqlite3.connect(self.index, timeout=30)

    def root(self, account):
        with closing(self.connect()) as db:
            row = db.execute('SELECT path FROM roots WHERE account=?', (account,)).fetchone()
        return Path(row[0]) if row else self.default_root

    def set_root(self, account, path):
        if not path.is_dir():
            raise ValueError('所选文件夹不存在。')
        with closing(self.connect()) as db, db:
            db.execute('INSERT OR REPLACE INTO roots VALUES(?,?)', (account, str(path.resolve())))

    def folders(self, account):
        with closing(self.connect()) as db:
            return dict(db.execute('SELECT project,path FROM folders WHERE account=?', (account,)))

    @staticmethod
    def key(project):
        return f'{project["id"]}@{project["created_at"]}'

    def create(self, account, project, contract=None):
        key = self.key(project)
        root = self.root(account)
        with closing(self.connect()) as db, db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT path FROM folders WHERE account=? AND project=?', (account, key)).fetchone()
            if row:
                raise ValueError('该项目已在本机建档。')
            if not root.is_dir():
                raise ValueError('项目储存位置不可用，请在设置中重新选择。')
            name = safe_name(project['code'] + ' ' + project['name'])
            target = root / name
            if target.exists():
                # Different accounts can work on the same machine without sharing a folder.
                suffix = hashlib.sha256((account + key).encode()).hexdigest()[:8]
                target = root / f'{name} ({suffix})'
            marker = dict(account=account, key=key, code=project['code'], name=project['name'])
            if target.exists():
                raise ValueError('项目目标目录已存在，请选用其他储存位置。')
            with tempfile.TemporaryDirectory(dir=io_path(root), prefix='.desk-create-') as staging:
                tree = Path(staging) / 'project'
                tree.mkdir()
                with ZipFile(self.archive) as template:
                    template.extractall(tree)
                dump(tree / MARKER, marker)
                if contract:
                    self.save_contract(tree, contract)
                db.execute('INSERT INTO folders VALUES(?,?,?)', (account, key, str(target)))
                tree.rename(io_path(target))
        return target

    def folder(self, account, project):
        key = self.key(project)
        path = self.folders(account).get(key)
        if not path or not (io_path(Path(path)) / MARKER).is_file():
            raise ValueError('本地项目目录未找到，请确认原储存位置可用。')
        marker = json.loads((io_path(Path(path)) / MARKER).read_text('utf-8'))
        if marker.get('account') != account or marker.get('key') != key:
            raise ValueError('目录中的项目信息与当前账号、项目不匹配。')
        return Path(path)

    @staticmethod
    def save_contract(folder, contract):
        filename, content, parsed = contract
        digest = hashlib.sha256(content).hexdigest()
        base = io_path(folder) / CONTRACTS
        base.mkdir(parents=True, exist_ok=True)
        target = base / digest[:16]
        if target.exists():
            raise ValueError('这份合同已经导入。')
        with tempfile.TemporaryDirectory(dir=base, prefix='.desk-import-') as temp:
            ready = Path(temp) / 'ready'
            ready.mkdir()
            (ready / (safe_name(Path(filename).stem) + '.pdf')).write_bytes(content)
            dump(ready / '合同数据.json', dict(parsed, filename=filename, sha256=digest))
            ready.rename(target)

    @staticmethod
    def contracts(folder):
        files = sorted((io_path(folder) / CONTRACTS).glob('*/合同数据.json'))
        return [json.loads(file.read_text('utf-8')) for file in files if re.fullmatch('[a-f0-9]{16}', file.parent.name)]
