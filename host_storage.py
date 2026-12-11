"""Project-first filesystem view of the host database, for the native console only."""
from contextlib import closing, contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import tempfile

from project_files import RELEASES, label


CARDS = {'brief':'准备01 方案交底','dfmea':'准备02 DFMEA','cost':'准备03 项目物料成本分析',
         'longlead':'准备04 长周期物料请购','interface':'准备05 提资图纸设计',
         'purchase':'02 预请购文件', 'drawings':'03 项目图纸','bom':'04 项目BOM',
         'output':'05 项目输出文件','input':'01 项目输入文件'}
STAGES = {'draft':'草稿','returned':'已退回','checking':'待标准化','reviewing':'待审核',
          'approving':'待批准','awaiting_stamp':'待受控盖章','completed':'已闭环','historical':'历史版本',
          'stamped':'已盖章'}


def storage_root(database):
    db=Path(database).resolve()
    return db.parent / ('项目文件存储' if db.name.lower()=='engineering.sqlite3' else f'{db.stem}-项目文件存储')


def safe_name(value,limit=32):
    name=re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_',value).strip()[:limit].strip(' .')
    if not name or name.split('.')[0].upper() in {'CON','NUL','AUX','PRN',*(f'COM{i}' for i in range(10)),*(f'LPT{i}' for i in range(10))}:
        name='_'+name
    return name


def checked_path(root,relative):
    relative=Path(relative)
    if relative.anchor or '..' in relative.parts:
        raise ValueError('存储目录超出项目根目录。')
    path=root
    for part in ('',*relative.parts):
        path=path/part
        try:
            info=path.lstat()
        except FileNotFoundError:
            continue
        if stat.S_ISLNK(info.st_mode) or getattr(info,'st_file_attributes',0)&0x400:
            raise ValueError(f'存储目录包含重定向路径：{path.name}')
    return path


def write_json(path,value):
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False,suffix='.tmp',mode='w',encoding='utf-8') as output:
        tmp=Path(output.name)
        try:
            json.dump(value,output,ensure_ascii=False)
            output.close()
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)


def versions(db):
    cards=f'''SELECT c.project_id,c.owner_id AS uid,c.category,c.id,c.version,c.filename,c.size,c.stage,
        c.uploaded_at AS time,v.rowid AS source,c.drawing_id AS drawing,
        CASE WHEN c.stage='completed' THEN length(d.stamped_pdf) END AS sealed,d.stamp_reference,
        c.group_id,g.name AS group_name,f.name AS title,{RELEASES} AS prior,
        x.source_name,x.base_version,x.manifest FROM project_card_versions c
        JOIN project_files f ON f.id=c.id JOIN project_file_versions v ON v.file_id=c.id AND v.version=c.version
        LEFT JOIN drawings d ON d.id=c.drawing_id LEFT JOIN project_file_groups g ON g.id=c.group_id
        LEFT JOIN project_page_changes x ON x.file_id=c.id AND x.version=c.version
        ORDER BY c.id,c.version'''
    for row in db.execute(cards):
        yield 'F','project_file_versions',row
    # Historical direct uploads share the drawing card. Card-originated versions are already listed above.
    old='''SELECT d.project_id,v.submitted_by AS uid,'drawings' AS category,d.id,v.version,v.filename,v.size,
        CASE WHEN d.version<>v.version THEN 'historical'
             WHEN d.status='stamped' AND d.stamp_provider='controlled' AND d.stamped_pdf IS NOT NULL
             AND (d.set_id IS NULL OR s.status='stamped') THEN 'completed' ELSE d.status END AS stage,
        v.submitted_at AS time,v.id AS source,d.id AS drawing,
        CASE WHEN d.version=v.version AND d.status='stamped' AND d.stamp_provider='controlled'
             AND (d.set_id IS NULL OR s.status='stamped') THEN length(d.stamped_pdf) END AS sealed,d.stamp_reference,
        NULL AS group_id,NULL AS group_name,d.title,0 AS prior,NULL AS source_name,NULL AS base_version,NULL AS manifest
        FROM drawing_versions v JOIN drawings d ON d.id=v.drawing_id LEFT JOIN drawing_sets s ON s.id=d.set_id
        WHERE NOT EXISTS (SELECT 1 FROM project_file_reviews r WHERE r.drawing_id=d.id AND r.drawing_version=v.version)
        ORDER BY d.id,v.version'''
    for row in db.execute(old):
        yield 'D','drawing_versions',row


def inventory(db):
    members=dict(db.execute('SELECT id,name FROM members'))
    projects={}
    directories=set()
    legacy_inputs={r[0] for r in db.execute("SELECT DISTINCT project_id FROM project_files WHERE category='input'")}
    for pid,code,name in db.execute('SELECT id,code,name FROM projects ORDER BY code,id'):
        title=f'{code} {name}'.strip()
        folder=Path(f'P{pid} {safe_name(title,44)}')
        projects[pid]={'name':title,'path':str(folder),'cards':{},'assigned':[]}
        for key,caption in CARDS.items():
            if key=='input' and pid not in legacy_inputs:continue
            directory=folder/caption
            directories.add(str(directory));projects[pid]['cards'][key]={'path':str(directory),'people':{}}
    for pid,uid in db.execute('SELECT DISTINCT project_id,assignee_id FROM tasks'):
        projects[pid]['assigned'].append(uid)
    entries={}
    histories={}
    for prefix,table,r in versions(db):
        p=projects[r['project_id']]
        uid=r['uid'];card=p['cards'][r['category']]
        people=card['people']
        if uid not in people:
            folder=Path(card['path'])/f'{safe_name(members[uid],20)} [U{uid}]'
            people[uid]=dict(path=str(folder),files=0,versions=0,size=0,seals=0,updated='')
        person=people[uid];folder=Path(person['path'])
        if r['group_id']:
            folder/=f"{safe_name(r['group_name'],22)} [G{r['group_id']}]"
        folder/=f"{prefix}{r['id']} {safe_name(Path(r['title']).stem,28)}"
        edition=label(r['version'],r['stage'],r['prior'])
        stem=f"R{r['version']:03d}-{edition}"
        original=Path(r['filename'])
        extension='.'+safe_name(original.suffix[1:],11) if original.suffix else ''
        name=f'{stem}-原件-{safe_name(original.stem,38)}{extension}'
        identity=f"{table}:{r['source']}:{r['time']}:{r['size']}"
        entries[str(folder/name)]=(identity,(table,'contents',r['source']))
        record={'版本':edition,'状态':STAGES.get(r['stage'],r['stage']),'上传人':members[uid],'上传时间':r['time'],
                '原文件名':r['filename'],'文件字节数':r['size'],'原件':name}
        if r['sealed']:
            sealed=f'{stem}-受控.pdf'
            entries[str(folder/sealed)]=(f"{identity}:{r['stamp_reference']}:{r['sealed']}",('drawings','stamped_pdf',r['drawing']))
            record['受控文件']=sealed
            person['seals']+=1
        if r['manifest']:
            record.update({'变更来源':r['source_name'],'基于修订序号':r['base_version'],'变更明细':json.loads(r['manifest'])})
        history=str(folder/'版本记录.json')
        if history not in histories:
            histories[history]=[];person['files']+=1
        histories[history].append(record)
        person['versions']+=1
        person['size']+=r['size']+(r['sealed'] or 0)
        person['updated']=max(person['updated'],r['time'])
    for path,records in histories.items():
        content=json.dumps(records,ensure_ascii=False,indent=2).encode('utf-8')
        entries[path]=(hashlib.sha256(content).hexdigest(),content)
    involved={r[0] for r in db.execute("SELECT id FROM members WHERE active=1 AND role IN ('member','lead')")}
    involved.update(uid for p in projects.values() for uid in p['assigned'])
    involved.update(uid for p in projects.values() for c in p['cards'].values() for uid in c['people'])
    return entries,directories,{'projects':projects,'members':{u:members[u] for u in sorted(involved,key=lambda u:(members[u],u))}}


def stamp(path):
    s=path.stat()
    return [s.st_size,s.st_mtime_ns]


class Mirror:
    def __init__(self,database):
        self.db=Path(database).resolve()
        self.root=storage_root(self.db)
        self.index=self.root/'.storage-index.json'
        self.cache=None
        self.problems=[]

    def sync(self,stop=None):
        checked_path(self.root,'.').mkdir(exist_ok=True)
        checked_path(self.root,self.index.name)
        if self.cache is None:
            self.cache=json.loads(self.index.read_text('utf-8')) if self.index.exists() else {'files':{},'dirs':[]}
        old=self.cache['files']
        self.problems=[]
        with closing(sqlite3.connect(self.db.as_uri()+'?mode=ro',uri=True,timeout=2)) as db:
            db.row_factory=sqlite3.Row
            db.execute('BEGIN')
            entries,dirs,tree=inventory(db)
            new={}
            for rel in entries:
                dirs.update(str(p) for p in Path(rel).parents if p!=Path('.'))
            for rel in sorted(dirs):
                checked_path(self.root,rel).mkdir(exist_ok=True,parents=True)
            for rel,(identity,source) in entries.items():
                if stop and stop.is_set():return
                path=checked_path(self.root,rel)
                previous=old.get(rel)
                if previous and previous[0]==identity and path.is_file() and stamp(path)==previous[1]:
                    new[rel]=previous
                    continue
                with tempfile.NamedTemporaryFile(dir=path.parent,delete=False,suffix='.tmp') as output:
                    temp=Path(output.name)
                    try:
                        if isinstance(source,bytes):
                            output.write(source)
                        else:
                            with db.blobopen(*source,readonly=True) as blob:
                                while block:=blob.read(512*1024):
                                    if stop and stop.is_set():return
                                    output.write(block)
                        output.close()
                        digest=file_hash(temp)
                        if path.exists():
                            existing=file_hash(path)
                            if existing==digest:
                                new[rel]=[identity,stamp(path),digest]
                                continue
                            if not previous or previous[2]!=existing:
                                if previous:new[rel]=previous
                                self.problems.append(rel)
                                continue
                        temp.replace(path)
                        new[rel]=[identity,stamp(path),digest]
                    finally:
                        output.close();temp.unlink(missing_ok=True)
        # Delete only our own superseded copies. Other files in the folders belong to the host user.
        for rel in old.keys()-new.keys():
            path=checked_path(self.root,rel)
            if path.is_file() and file_hash(path)==old[rel][2]:
                path.unlink()
        for rel in sorted(set(self.cache['dirs'])-dirs,key=lambda p:len(Path(p).parts),reverse=True):
            path=checked_path(self.root,rel)
            if path.is_dir() and not any(path.iterdir()):
                path.rmdir()
        index={'files':new,'dirs':sorted(dirs),'tree':tree}
        if not self.index.exists() or index!=self.cache:
            write_json(self.index,index)
        self.cache=index
        return tree


def file_hash(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


@contextmanager
def writer_lock(database):
    """Two host ports can refer to the same database and mirror."""
    path=Path(database).with_suffix('.storage.lock')
    with path.open('a+b') as f:
        f.seek(0)
        if os.name=='nt':
            import msvcrt
            msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1)
        else:
            import fcntl
            fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        yield
