"""任务状态规则的检查：谁能改状态、子任务带动上级任务。在一个全新的演示库上运行（不涉及 PDF）。

Checks of the task status rules against a fresh demo database (no PDF work involved).
"""
import sys, tempfile
from pathlib import Path
sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parent))
import workflow as wf

path = Path(tempfile.mkdtemp(prefix='taskflow-')) / 'demo.sqlite3'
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
    # 演示库里：任务 2「机械结构出图」由王总派给李组长（3）；任务 4 是它的子任务，由李组长派给李四（5），待开始。
    parent, child = wf.one(db, 'tasks', 2), wf.one(db, 'tasks', 4)
    lead, worker, stranger = m(parent['assignee_id']), m(child['assignee_id']), m(7)
    db.execute("UPDATE tasks SET status='pending' WHERE id IN (2,4)")
    view = lambda user, tid: next(t for t in wf.state(db, user)['tasks'] if t['id'] == tid)
    check('the assignee can update the task', view(worker, 4)['can_update'])
    check('the assigner cannot update a task assigned to someone else', not view(lead, 4)['can_update'])
    fails('the assigner cannot complete it for the assignee', lambda: wf.update_task(db, lead, 4, {'status': 'done'}), 403)
    wf.update_task(db, worker, 4, {'status': 'progress', 'progress': 0})
    check('starting a subtask starts a parent that had not started', wf.one(db, 'tasks', 2)['status'] == 'progress')
    wf.update_task(db, worker, 4, {'status': 'done'})
    check('the assigner may reopen a completed task', view(lead, 4)['can_reopen'])
    fails('someone unrelated cannot reopen it', lambda: wf.update_task(db, stranger, 4, {'status': 'progress', 'progress': 0}))
    fails('the assigner cannot move it back to not started', lambda: wf.update_task(db, lead, 4, {'status': 'pending'}), 403)
    wf.update_task(db, lead, 4, {'status': 'progress', 'progress': 0})
    check('the assigner sends a completed task back for rework', wf.one(db, 'tasks', 4)['status'] == 'progress')
    check('a task that is not done cannot be reopened', not view(lead, 4)['can_reopen'])
    fails('a parent cannot be completed while a subtask is open', lambda: wf.update_task(db, lead, 2, {'status': 'done'}), 409)
    # 项目概览页用的汇总数和审签动态
    projects = wf.state(db, m(1))['projects']
    check('project stats carry eight weeks of history', all(len(p['stats']['weeks']) == wf.HISTORY_WEEKS for p in projects))
    check('weekly assigned counts add up to the task total', all(p['stats']['base']['created'] + sum(w['created'] for w in p['stats']['weeks']) == p['stats']['tasks'] for p in projects))
    check('weekly done counts add up to the done total', all(p['stats']['base']['done'] + sum(w['done'] for w in p['stats']['weeks']) == p['stats']['tasks_done'] for p in projects))
    check('the status split adds up to the task total', all(sum(p['stats']['by_status'].values()) == p['stats']['tasks'] for p in projects))
    check('workload rows add up to the task total', all(sum(r['open'] + r['done'] for r in p['stats']['load']) == p['stats']['tasks'] for p in projects))
    check('overdue counts in the workload match the project total', all(sum(r['late'] for r in p['stats']['load']) == p['stats']['tasks_late'] for p in projects))
    check('a member only sees activity on drawings they author or sign', all(e['mine'] for e in wf.state(db, worker)['feed']))
    check('the activity feed is capped', len(wf.state(db, m(1))['feed']) <= wf.FEED_LIMIT)
    db.rollback()

print(f'{sum(ok)}/{len(ok)} checks passed')
sys.exit(0 if all(ok) else 1)
