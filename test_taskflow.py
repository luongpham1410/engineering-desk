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
    # 把图纸挂到任务名下、换任务、取消关联
    db.execute("UPDATE tasks SET status='pending' WHERE id=4")
    db.execute("UPDATE drawings SET task_id=NULL,status='reviewing' WHERE id=?", (sheet,))
    row = wf.one(db, 'drawings', sheet)
    author, pid = m(row['author_id']), row['project_id']
    db.execute('UPDATE tasks SET project_id=? WHERE id IN (2,4)', (pid,))
    fails('someone unrelated cannot link a drawing to a task', lambda: wf.relink_task(db, stranger, 'drawings', sheet, 4))
    check('the designer can link a drawing to a task', wf.relink_task(db, author, 'drawings', sheet, 4)['task_id'] == 4)
    check('linking a drawing starts a task that had not started', wf.one(db, 'tasks', 4)['status'] == 'progress')
    check('the link shows in the state', next(d for d in wf.state(db, author)['drawings'] if d['id'] == sheet)['task_id'] == 4)
    check('the designer can unlink it', wf.relink_task(db, author, 'drawings', sheet, '')['task_id'] is None)
    db.execute("UPDATE drawings SET status='stamped' WHERE id=?", (sheet,))
    wf.relink_task(db, author, 'drawings', sheet, 4)
    check('linking a drawing that is already sealed completes the task', wf.one(db, 'tasks', 4)['status'] == 'done')
    fails('a drawing cannot be linked to a completed task', lambda: wf.relink_task(db, author, 'drawings', sheet, 4), 409)
    # 修改任务的名称、说明、截止日期：派发人和管理员可以，负责人不行
    db.execute("UPDATE tasks SET status='progress' WHERE id IN (2,4)")
    parent_due = wf.one(db, 'tasks', 2)['due_at'][:10]
    check('the assigner sees that they may edit', view(lead, 4)['can_edit'] and not view(worker, 4)['can_edit'])
    fails('the assignee cannot change the due date', lambda: wf.update_task(db, worker, 4, {'due_at': parent_due}), 403)
    wf.update_task(db, lead, 4, {'title': '完善工位机架钣金图（改）'})
    check('the assigner can rename a task without touching the rest', wf.one(db, 'tasks', 4)['title'] == '完善工位机架钣金图（改）' and wf.one(db, 'tasks', 4)['status'] == 'progress')
    wf.update_task(db, lead, 4, {'due_at': parent_due})
    check('the assigner can move the due date', wf.one(db, 'tasks', 4)['due_at'][:10] == parent_due)
    fails('a subtask cannot be due after its parent', lambda: wf.update_task(db, lead, 4, {'due_at': '2099-01-01'}), 409)
    fails('a parent cannot be due before its subtask', lambda: wf.update_task(db, m(1), 2, {'due_at': '2000-01-01'}), 409)
    fails('other fields cannot be changed this way', lambda: wf.update_task(db, lead, 4, {'assignee_id': 7}))
    db.execute("UPDATE tasks SET status='done' WHERE id=4")
    fails('a completed task cannot be edited', lambda: wf.update_task(db, lead, 4, {'title': 'x'}), 409)
    # 谁可以加子任务：任务的负责人（组长及以上），以及管理员；别的组长和普通成员不行
    check('an administrator may add a subtask under a task assigned to someone else', view(m(1), 2)['can_delegate'] and view(lead, 2)['can_delegate'])
    made = wf.create_tasks(db, m(1), {'project_id': parent['project_id'], 'parent_id': 2, 'title': '补充吊装计算', 'description': '', 'due_at': parent_due, 'assignee_ids': [worker['id']]})
    check('the subtask an administrator adds lands under that parent', len(made['ids']) == 1 and wf.one(db, 'tasks', made['ids'][0])['parent_id'] == 2)
    other_lead = db.execute("SELECT * FROM members WHERE role='lead' AND active=1 AND id<>?", (lead['id'],)).fetchone()
    fails('a team lead who is not the assignee cannot add a subtask', lambda: wf.create_tasks(db, other_lead, {'project_id': parent['project_id'], 'parent_id': 2, 'title': 'x', 'description': '', 'due_at': parent_due, 'assignee_ids': [other_lead['id']]}), 403)
    own = made['ids'][0]
    check('an ordinary member may split their own task', view(worker, own)['can_delegate'] and wf.state(db, worker)['dispatch_routes'] == {worker['id']: {'cross': False}})
    step = wf.create_tasks(db, worker, {'project_id': parent['project_id'], 'parent_id': own, 'title': '核对吊点受力', 'description': '', 'due_at': parent_due, 'assignee_ids': [worker['id']]})
    row = wf.one(db, 'tasks', step['ids'][0])
    check('the step a member adds is theirs, sits under their task and needs no acknowledgement', row['assignee_id'] == worker['id'] and row['parent_id'] == own and row['received_at'] and not step['request_ids'])
    fails('a member cannot give a subtask to someone else', lambda: wf.create_tasks(db, worker, {'project_id': parent['project_id'], 'parent_id': own, 'title': 'x', 'description': '', 'due_at': parent_due, 'assignee_ids': [stranger['id']]}), 403)
    fails('a member cannot add a subtask to a task that is not theirs', lambda: wf.create_tasks(db, worker, {'project_id': parent['project_id'], 'parent_id': 2, 'title': 'x', 'description': '', 'due_at': parent_due, 'assignee_ids': [worker['id']]}), 403)
    fails('a member still cannot create a top-level task', lambda: wf.create_tasks(db, worker, {'project_id': parent['project_id'], 'title': 'x', 'description': '', 'due_at': parent_due, 'assignee_ids': [worker['id']]}), 403)
    fails('the member cannot complete their task while their own step is open', lambda: wf.update_task(db, worker, own, {'status': 'done'}), 409)
    fails('a subtask cannot be added under a completed task', lambda: wf.create_tasks(db, m(1), {'project_id': parent['project_id'], 'parent_id': 4, 'title': 'x', 'description': '', 'due_at': parent_due, 'assignee_ids': [worker['id']]}), 403)
    # 项目封面：图库、上传、清除；谁可以换
    import base64
    png = base64.b64encode(bytes.fromhex('89504e470d0a1a0a') + b'\x00' * 64).decode()
    fails('an ordinary member cannot change a project cover', lambda: wf.set_project_cover(db, worker, pid, {'gallery': 'blueprint'}), 403)
    check('an administrator picks a gallery cover', wf.set_project_cover(db, m(1), pid, {'gallery': 'blueprint'})['cover'] == 'g:blueprint')
    wf.set_project_cover(db, m(1), pid, {'image': 'data:image/png;base64,' + png})
    check('an uploaded cover is stored and served to project members', wf.one(db, 'projects', pid)['cover'] == 'upload' and wf.project_cover(db, m(1), pid)[0] == 'image/png')
    fails('a file that is not the image it claims to be is refused', lambda: wf.set_project_cover(db, m(1), pid, {'image': 'data:image/jpeg;base64,' + png}))
    check('an uploaded cover can be moved up or down without sending the picture again', wf.set_project_cover(db, m(1), pid, {'pos': 20})['cover_pos'] == 20 and wf.project_cover(db, m(1), pid)[0] == 'image/png')
    fails('a request that picks nothing is refused', lambda: wf.set_project_cover(db, m(1), pid, {}))
    before = wf.one(db, 'projects', pid)['cover_rev']
    wf.set_project_cover(db, m(1), pid, {'reset': True})
    check('clearing the cover removes the upload and bumps the version', wf.one(db, 'projects', pid)['cover'] == '' and wf.one(db, 'projects', pid)['cover_rev'] == before + 1)
    fails('a cleared cover is no longer served', lambda: wf.project_cover(db, m(1), pid), 404)
    # 标准资料：随包的项目资料模板，只读
    import library
    shelf = library.listing()
    if shelf['available']:
        check('the standard documents list has files with a path and a size', bool(shelf['files']) and all(f['path'] and f['size'] >= 0 for f in shelf['files']))
        first = next(f for f in shelf['files'] if f['path'].lower().endswith('.pdf'))
        data, name, kind, inline = library.read(first['path'])
        check('a listed PDF is served as a PDF that opens in the browser', data[:5] == b'%PDF-' and kind == 'application/pdf' and inline and name == first['path'].rsplit('/', 1)[-1])
        fails('a path outside the list is refused', lambda: library.read('../server.py'), 404)
    else:
        print('SKIP standard documents: the template archive is not on this machine')
    db.rollback()

print(f'{sum(ok)}/{len(ok)} checks passed')
sys.exit(0 if all(ok) else 1)
