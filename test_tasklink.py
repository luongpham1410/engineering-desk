"""图纸关联任务的检查：在一个全新的演示库上建图纸、建图纸包并关联到任务（不涉及 PDF）。

Checks of filing drawings and packages under a task, against a fresh demo database (no PDF work involved).
"""
import sys, tempfile
from pathlib import Path
# 直接运行：python test_tasklink.py（在源码目录里）。也可以把源码目录作为第一个参数传入。
sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parent))
import workflow as wf

path = Path(tempfile.mkdtemp(prefix='tasklink-')) / 'demo.sqlite3'
wf.initialize(path, True)
ok = []
def check(label, cond):
    ok.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + label)
def fails(label, fn, status=None):
    try:
        fn(); check(label + ' (expected an error)', False)
    except wf.Problem as exc:
        check(f'{label}: {exc}', status is None or getattr(exc, 'status', None) == status)

with wf.database(path, write=True) as db:
    m = lambda i: wf.one(db, 'members', i)
    # 找一个待开始的任务，由它的负责人来建图纸。
    task = dict(db.execute("SELECT t.* FROM tasks t JOIN projects p ON p.id=t.project_id WHERE p.status='active' AND p.reviewer_id IS NOT NULL ORDER BY t.id LIMIT 1").fetchone())
    db.execute("UPDATE tasks SET status='pending' WHERE id=?", (task['id'],))
    pid, author = task['project_id'], m(task['assignee_id'])
    proj = wf.one(db, 'projects', pid)
    taken = {author['id'], proj['reviewer_id'], proj['approver_id'], proj['stamper_id']}
    checker = next(r[0] for r in db.execute('SELECT id FROM members WHERE active=1 ORDER BY id') if r[0] not in taken)
    other = dict(db.execute('SELECT * FROM tasks WHERE project_id<>? LIMIT 1', (pid,)).fetchone())
    stranger = next(m(r[0]) for r in db.execute("SELECT id FROM members WHERE active=1 AND role='member' ORDER BY id") if r[0] not in (task['assignee_id'], task['created_by']))
    base = {'project_id': pid, 'title': '关联检查图', 'description': '', 'checker_id': checker}
    fails('a task of another project cannot be linked', lambda: wf.create_drawing(db, author, {**base, 'code': 'TL-001', 'task_id': other['id']}), 409)
    fails('a task that is neither mine nor assigned by me cannot be linked', lambda: wf.link_task(db, stranger, pid, task['id']), 403)
    check('the refused links did not start the task', wf.one(db, 'tasks', task['id'])['status'] == 'pending')
    plain = wf.create_drawing(db, author, {**base, 'code': 'TL-002'})
    check('a drawing without a task has no link', wf.one(db, 'drawings', plain)['task_id'] is None)
    check('and leaves the task as it was', wf.one(db, 'tasks', task['id'])['status'] == 'pending')
    linked = wf.create_drawing(db, author, {**base, 'code': 'TL-003', 'task_id': task['id']})
    check('a drawing is filed under its task', wf.one(db, 'drawings', linked)['task_id'] == task['id'])
    check('filing the first drawing moves the task to in progress', wf.one(db, 'tasks', task['id'])['status'] == 'progress')
    st = wf.state(db, author)
    check('the state lists the link on the drawing', next(d for d in st['drawings'] if d['id'] == linked)['task_id'] == task['id'])
    pack = wf.open_set(db, author, pid, '关联检查包', {'checker_id': checker, 'task_id': task['id']})
    check('a package is filed under its task', pack['task_id'] == task['id'])
    again = wf.open_set(db, author, pid, '关联检查包', {'checker_id': checker})
    check('re-opening the package without a task keeps the link', again['task_id'] == task['id'])
    bare = wf.open_set(db, author, pid, '未关联的包', {'checker_id': checker})
    check('a package without a task has no link', bare['task_id'] is None)
    later = wf.open_set(db, author, pid, '未关联的包', {'checker_id': checker, 'task_id': task['id']})
    check('a later upload can add the link', later['task_id'] == task['id'])
    st = wf.state(db, author)
    check('the state lists the link on the package', next(s for s in st['sets'] if s['id'] == pack['id'])['task_id'] == task['id'])
    db.rollback()

print(f'{sum(ok)}/{len(ok)} checks passed')
sys.exit(0 if all(ok) else 1)
