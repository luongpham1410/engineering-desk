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
    # 提醒：派发人提醒负责人签收，一天一次
    db.execute("UPDATE tasks SET status='pending',received_at=NULL WHERE id=4")
    check('the assigner can remind the assignee', wf.nudge(db, lead, 'tasks', 4)['to'] == [worker['id']])
    fails('a second reminder on the same day is refused', lambda: wf.nudge(db, lead, 'tasks', 4), 409)
    fails('the assignee cannot remind themself', lambda: wf.nudge(db, worker, 'tasks', 4))
    check('the reminder reaches the assignee', any(n['kind'] == 'task' and n['ref_id'] == 4 and n['to_id'] == worker['id'] for n in wf.state(db, worker)['nudges']))
    check('the sender sees the reminder sent today', any(n['from_id'] == lead['id'] and n['ref_id'] == 4 for n in wf.state(db, lead)['nudges']))
    # 任务名下的图纸全部盖章后，任务自动完成
    sheet = db.execute('SELECT id FROM drawings WHERE set_id IS NULL ORDER BY id LIMIT 1').fetchone()['id']
    db.execute("UPDATE tasks SET status='progress' WHERE id=4")
    db.execute("UPDATE drawings SET task_id=4,status='reviewing' WHERE id=?", (sheet,))
    check('a task stays open while a linked drawing is in sign-off', not wf.complete_sealed_task(db, 4) and wf.one(db, 'tasks', 4)['status'] == 'progress')
    db.execute("UPDATE drawings SET status='stamped' WHERE id=?", (sheet,))
    check('sealing the last linked drawing completes the task', wf.complete_sealed_task(db, 4) and wf.one(db, 'tasks', 4)['status'] == 'done')
    check('a task without linked drawings is left alone', not wf.complete_sealed_task(db, 2))
    db.rollback()

print(f'{sum(ok)}/{len(ok)} checks passed')
sys.exit(0 if all(ok) else 1)
