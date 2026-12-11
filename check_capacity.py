"""Local 60-account acceptance check. Creates its own temporary database and files."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import json
import math
import os
from pathlib import Path
import random
import re
import subprocess
import sys
import tempfile
import threading
import time

from pdf_tools import fitz
from test_workflow import Client
import workflow as wf


@contextmanager
def service(root, database):
    env = {**os.environ, 'DESK_DATA': str(root/'data'), 'PYTHONIOENCODING':'utf-8'}
    with subprocess.Popen([sys.executable, '-B', '-u', 'server.py', '--db', str(database), '--port', '0'],
                          cwd=Path(__file__).parent, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding='utf8') as proc:
        try:
            for line in proc.stdout:
                match = re.search(r'http://127.0.0.1:\d+', line)
                if match:
                    yield match[0]
                    return
            raise RuntimeError('Server did not start')
        finally:
            proc.terminate()
            proc.wait(10)


def call(client, path, data=None, method=None, **kwargs):
    status, value = client.request('/api/'+path, data, method, **kwargs)
    assert status == 200, (path,status,value)
    return value


def wave(label, action, repeats=1, spread=0):
    times, errors = [], []
    with ThreadPoolExecutor(max_workers=60) as pool:
        for _ in range(repeats):
            barrier = threading.Barrier(60)
            def run(i):
                barrier.wait(20)
                if spread: time.sleep(spread*i/60)
                start = time.perf_counter()
                try:
                    action(i)
                    return (time.perf_counter()-start)*1000, None
                except Exception as exc:
                    return 0, repr(exc)
            for ms, error in pool.map(run, range(60)):
                if error: errors.append(error)
                else: times.append(ms)
    times.sort()
    print(json.dumps(dict(wave=label, ok=len(times), failed=len(errors), p95_ms=round(times[math.ceil(.95*len(times))-1]) if times else None, errors=errors[:3])), flush=True)
    assert not errors, (label,errors[:1])


def run(root):
    database = root/'capacity.sqlite3'
    wf.initialize(database, False)
    with wf.database(database, True) as db:
        for i in range(60):
            wf.create_member(db,dict(username=f'qa{i:02}',name=f'QA {i:02}',role='owner' if i==0 else 'member',team='QA'))
    with fitz.open() as doc:
        page=doc.new_page()
        pix = fitz.Pixmap(fitz.csRGB,1000,1000,random.Random(109).randbytes(3000000),False)
        page.insert_image(page.rect,pixmap=pix)
        payload=doc.tobytes()
    with service(root,database) as url:
        clients=[Client(url) for _ in range(60)]
        for i,c in enumerate(clients): call(c,'login',{'username':f'qa{i:02}'})
        project=call(clients[0],'projects',dict(code='TEST',name='Capacity',status='active',reviewer_id=3,approver_id=1,stamper_id=5))['id']
        ids=call(clients[0],'tasks',dict(project_id=project,title='Design',due_at='2099-12-01',assignee_ids=list(range(1,61))))['ids']
        def read(i):
            data=call(clients[i],'state')
            assert data['user']['id']==i+1 and any(t['id']==ids[i] and t['assignee_id']==i+1 for t in data['tasks'])
        wave('stagger',read,2,15)
        wave('sync-read',read,3)
        wave('sync-write',lambda i:call(clients[i],f'tasks/{ids[i]}',{'status':'progress'},'PATCH'))
        sheets={i:call(clients[i],'drawings',dict(project_id=project,code=f'D-{i}',title='test',checker_id=2))['id'] for i in range(10,18)}
        print('pdf_bytes',len(payload),flush=True)
        wave('mixed',lambda i:call(clients[i],f'drawings/{sheets[i]}/upload?version=0',upload=('test.pdf','',payload)) if i in sheets else read(i))
        deadline=time.monotonic()+90
        while time.monotonic()<deadline:
            with wf.database(database) as db:
                if db.execute("SELECT count(*) FROM drawing_versions WHERE pdf_state='ready'").fetchone()[0]==8:break
            time.sleep(.2)
        else:raise AssertionError('PDF conversion incomplete')
        revisions=[call(c,'state')['revision'] for c in clients]
        def poll(i):assert call(clients[i],'state?since='+revisions[i])=={'unchanged':True}
        wave('unchanged',poll,2)
    with wf.database(database) as db:
        assert db.execute("SELECT count(*) FROM tasks WHERE status='progress'").fetchone()[0]==60
        assert db.execute('SELECT count(*) FROM drawing_versions').fetchone()[0]==8
        assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok' and not db.execute('PRAGMA foreign_key_check').fetchall()


if __name__=='__main__':
    for iteration in (1,2):
        print('Round',iteration,flush=True)
        with tempfile.TemporaryDirectory() as scratch:
            run(Path(scratch))
