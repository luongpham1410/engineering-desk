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
    # 第五十九版：已经签收的任务，派发人可以要求再签收一次；签收时间清掉，当天提醒过也照样能发。
    wf.delivery_action(db, worker, 'tasks', 4, 'receive', {})
    check('the assignee acknowledges the task', wf.one(db, 'tasks', 4)['received_at'])
    fails('someone unrelated cannot ask for a new acknowledgment', lambda: wf.delivery_action(db, stranger, 'tasks', 4, 'nudge', {'acknowledgment': True}))
    again = wf.delivery_action(db, lead, 'tasks', 4, 'nudge', {'acknowledgment': True})
    check('the assigner asks for a new acknowledgment on the same day', again['renewed'] and again['to'] == [worker['id']] and wf.one(db, 'tasks', 4)['received_at'] is None)
    fails('once cleared, a further request that day is an ordinary reminder', lambda: wf.delivery_action(db, lead, 'tasks', 4, 'nudge', {'acknowledgment': True}), 409)
    db.execute("UPDATE tasks SET status='done',received_at=? WHERE id=4", (wf.now(),))
    fails('a completed task cannot be sent back for acknowledgment', lambda: wf.delivery_action(db, lead, 'tasks', 4, 'nudge', {'acknowledgment': True}), 409)
    check('and it stays acknowledged', wf.one(db, 'tasks', 4)['received_at'])
    db.execute("UPDATE tasks SET status='pending',received_at=NULL WHERE id=4")
    # 第五十九版：个人任务有「待开始」。新建的默认待开始，可以直接建成进行中，不能直接建成已完成。
    mine = wf.save_personal_task(db, worker, {'title': 'Read the standard', 'description': '', 'due_at': ''})
    personal = lambda: db.execute('SELECT status FROM personal_tasks WHERE id=?', (mine,)).fetchone()[0]
    check('a new personal task is not started', personal() == 'pending')
    wf.save_personal_task(db, worker, {'status': 'progress'}, mine)
    check('a personal task can be started', personal() == 'progress')
    wf.save_personal_task(db, worker, {'status': 'pending'}, mine)
    check('and moved back to not started', personal() == 'pending')
    fails('a personal task cannot be created as done', lambda: wf.save_personal_task(db, worker, {'title': 'x', 'description': '', 'due_at': '', 'status': 'done'}))
    check('a personal task can be created in progress', db.execute('SELECT status FROM personal_tasks WHERE id=?', (wf.save_personal_task(db, worker, {'title': 'y', 'description': '', 'due_at': '', 'status': 'progress'}),)).fetchone()[0] == 'progress')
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
    # 删除任务、换负责人：派发人和管理员可以；有子任务、已完成的不能删；跨组不能直接换
    step_id = step['ids'][0]
    check('the assignee of a task sees a subtask an administrator added under it', any(k['id'] == own for k in wf.state(db, lead)['tasks']))
    check('the assigner and administrators see that they may delete', view(m(1), own)['can_delete'] and not view(lead, own)['can_delete'] and view(worker, step_id)['can_delete'])
    fails('a task that still has subtasks cannot be deleted', lambda: wf.delete_task(db, m(1), own), 409)
    fails('someone who did not assign the task cannot delete it', lambda: wf.delete_task(db, lead, own), 403)
    fails('a completed task cannot be deleted', lambda: wf.delete_task(db, lead, 4), 409)
    wf.nudge(db, m(1), 'tasks', own)
    wf.delete_task(db, worker, step_id)
    check('a member deletes the step they added for themselves', db.execute('SELECT 1 FROM tasks WHERE id=?', (step_id,)).fetchone() is None)
    moved = wf.update_task(db, m(1), own, {'assignee_id': stranger['id']})
    row = wf.one(db, 'tasks', own)
    check('the assigner can hand a task to someone else, who must acknowledge it again', moved['assignee_id'] == stranger['id'] and row['assignee_id'] == stranger['id'] and row['received_at'] is None)
    fails('the assignee cannot hand their task to someone else', lambda: wf.update_task(db, stranger, own, {'assignee_id': worker['id']}), 403)
    mine = wf.create_tasks(db, lead, {'project_id': parent['project_id'], 'parent_id': 2, 'title': '核对门板开孔', 'description': '', 'due_at': parent_due, 'assignee_ids': [worker['id']]})['ids'][0]
    across = next(i for i, r in wf.dispatch_directory(db, lead).items() if r.get('cross'))
    fails('a task cannot be handed to another team without their manager', lambda: wf.update_task(db, lead, mine, {'assignee_id': across}), 409)
    wf.delete_task(db, m(1), own)
    check('deleting a task removes it and its reminders', db.execute('SELECT 1 FROM tasks WHERE id=?', (own,)).fetchone() is None and not db.execute("SELECT 1 FROM nudges WHERE kind='task' AND ref_id=?", (own,)).fetchone())
    wf.delete_task(db, lead, mine)
    # 跨组派发：直属下级不用审批；在我下面但属于别的小组的人，要经他的直属上级
    # 演示库里没有一级管理员：临时让周八（10）当一级管理员，两位组长向他汇报，检查完再改回去。
    db.execute('SAVEPOINT cross_team')
    db.execute("UPDATE members SET role='admin',manager_id=1 WHERE id=10")
    db.execute('UPDATE members SET manager_id=10 WHERE id IN (2,3)')
    admin, below = m(10), m(5)                      # 李四（5）在机械组，直属上级是李组长（3），李组长向周八汇报
    for boss in (admin, m(2), m(3)):
        routes = wf.dispatch_directory(db, boss)
        reports = [r['id'] for r in db.execute('SELECT id FROM members WHERE active=1 AND manager_id=?', (boss['id'],))]
        check(f"{boss['name']} assigns to direct reports without approval and never approves their own request", bool(reports) and all(not routes[i]['cross'] for i in reports) and all(r.get('approver_id') != boss['id'] for r in routes.values() if r.get('cross')))
    route = wf.dispatch_directory(db, admin)[below['id']]
    check('someone two levels below, in a sub-team, goes through their line manager', route['cross'] and route['approver_id'] == 3 and not route.get('blocked'))
    wf.create_tasks(db, m(1), {'project_id': parent['project_id'], 'title': '统筹接口核对', 'description': '', 'due_at': parent_due, 'assignee_ids': [10]})   # 让周八看得到这个项目
    asked = wf.create_tasks(db, admin, {'project_id': parent['project_id'], 'title': '跨组核对接口', 'description': '', 'due_at': parent_due, 'assignee_ids': [below['id']]})
    check('the assignment waits as a request and no task exists yet', not asked['ids'] and len(asked['request_ids']) == 1)
    check('the line manager sees the request to approve', any(r['id'] == asked['request_ids'][0] and r['status'] == 'pending' and r['approver_id'] == 3 for r in wf.state(db, m(3))['dispatch_requests']))
    fails('the requester cannot approve their own request', lambda: wf.decide_dispatch(db, admin, asked['request_ids'][0], {'decision': 'approve', 'note': ''}), 403)
    wf.decide_dispatch(db, m(3), asked['request_ids'][0], {'decision': 'approve', 'note': ''})
    made_task = db.execute('SELECT t.* FROM tasks t JOIN dispatch_requests r ON r.task_id=t.id WHERE r.id=?', (asked['request_ids'][0],)).fetchone()
    check('after approval the task belongs to the assignee and names the requester as assigner', made_task is not None and made_task['assignee_id'] == below['id'] and made_task['created_by'] == admin['id'])
    check('the requester sees the decision', any(r['id'] == asked['request_ids'][0] and r['status'] == 'approved' and r['decided_at'] for r in wf.state(db, admin)['dispatch_requests']))
    db.execute('ROLLBACK TO cross_team')
    db.execute('RELEASE cross_team')
    # 任务里的评论、@ 和附件：看得到任务的人可以用；@ 只能点看得到任务的人；本人或管理员删除
    db.execute("UPDATE tasks SET status='progress' WHERE id=4")
    thread = wf.task_thread(db, worker, 4)
    check('someone on the task sees its thread and who can be mentioned', thread['comments'] == [] and {worker['id'], lead['id'], 1} <= set(thread['people']) and stranger['id'] not in thread['people'])
    fails('someone who cannot see the task cannot read its thread', lambda: wf.task_thread(db, stranger, 4), 404)
    fails('nor comment on it', lambda: wf.add_task_comment(db, stranger, 4, {'body': 'x'}), 404)
    fails('an empty comment is refused', lambda: wf.add_task_comment(db, worker, 4, {'body': '   '}))
    fails('mentioning someone who cannot see the task is refused', lambda: wf.add_task_comment(db, worker, 4, {'body': '@赵五 看一下', 'mentions': [stranger['id']]}), 409)
    said = wf.add_task_comment(db, worker, 4, {'body': '@李组长 钣金厚度按 2.0 还是 2.5？', 'mentions': [lead['id'], worker['id']]})
    check('a comment records who was mentioned, without the author', said['mentions'] == [lead['id']])
    notice = [n for n in wf.state(db, lead)['comment_notices'] if n['id'] == said['id']]
    check('the mentioned person is notified', len(notice) == 1 and notice[0]['mentioned'] == 1 and notice[0]['task_id'] == 4)
    check('the author is not notified of their own comment', not any(n['id'] == said['id'] for n in wf.state(db, worker)['comment_notices']))
    reply = wf.add_task_comment(db, lead, 4, {'body': '按 2.0。'})
    check('the assignee is notified of a comment on their task without a mention', any(n['id'] == reply['id'] and not n['mentioned'] for n in wf.state(db, worker)['comment_notices']))
    check('the task carries its comment count', view(worker, 4)['comments'] == 2 and view(worker, 4)['files'] == 0)
    fails('one person cannot delete another person\'s comment', lambda: wf.delete_task_comment(db, worker, 4, reply['id']), 403)
    wf.delete_task_comment(db, m(1), 4, reply['id'])
    check('an administrator can delete a comment', len(wf.task_thread(db, worker, 4)['comments']) == 1)
    up = wf.add_task_file(db, worker, 4, 'C:\\\\temp\\\\计算书 v2.xlsx', b'PK\x03\x04 data')
    check('a file keeps only its own name, not the folder it came from', up['filename'] == '计算书 v2.xlsx' and up['size'] == 9)
    check('the file comes back as it was sent', wf.task_file(db, lead, 4, up['id']) == ('计算书 v2.xlsx', b'PK\x03\x04 data'))
    fails('someone who cannot see the task cannot download its file', lambda: wf.task_file(db, stranger, 4, up['id']), 404)
    fails('an empty file is refused', lambda: wf.add_task_file(db, worker, 4, 'empty.txt', b''), 413)
    fails('someone else cannot delete the file', lambda: wf.delete_task_file(db, lead, 4, up['id']), 403)
    wf.delete_task_file(db, worker, 4, up['id'])
    check('the uploader can delete their file', wf.task_thread(db, worker, 4)['files'] == [])
    keep = wf.add_task_file(db, worker, 4, 'note.txt', b'abc')
    before_rev = wf.state(db, lead)['revision']
    wf.add_task_comment(db, worker, 4, {'body': '附件已更新。'})
    check('a new comment changes the revision so other people are refreshed', wf.state(db, lead)['revision'] != before_rev)
    db.execute("UPDATE projects SET status='closed' WHERE id=?", (parent['project_id'],))
    fails('an archived project is read-only for comments', lambda: wf.add_task_comment(db, worker, 4, {'body': 'x'}), 409)
    fails('and for files', lambda: wf.add_task_file(db, worker, 4, 'a.txt', b'a'), 409)
    check('but the thread can still be read', len(wf.task_thread(db, worker, 4)['comments']) == 2 and not wf.task_thread(db, worker, 4)['can_write'])
    db.execute("UPDATE projects SET status='active' WHERE id=?", (parent['project_id'],))
    db.execute("UPDATE tasks SET status='done' WHERE id=4")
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
    # 第三十七版：任务类型、按子任务算的进度、各小组的工作、跟着账号走的界面设置
    P = wf.task_portions
    check('a task without subtasks counts as done or not done', P([(1, None, 'done'), (2, None, 'progress')]) == {1: 1.0, 2: 0.0})
    check('a task with subtasks counts by the share of subtasks done, plus one share for itself', abs(P([(1, None, 'progress'), (2, 1, 'done'), (3, 1, 'pending')])[1] - 1/3) < 1e-9)
    check('a subtask with its own subtasks passes its share up', abs(P([(1, None, 'progress'), (2, 1, 'progress'), (3, 2, 'done')])[1] - 0.25) < 1e-9)
    check('a completed task counts in full whatever is below it', P([(1, None, 'done'), (2, 1, 'done')]) == {1: 1.0})
    db.execute("INSERT INTO projects(code,name,description,status,due_at,reviewer_id,approver_id,stamper_id,created_by,created_at,updated_at) SELECT 'T37-1','类型与进度','',status,'',reviewer_id,approver_id,stamper_id,created_by,created_at,updated_at FROM projects WHERE id=?", (parent['project_id'],))
    pid = db.execute("SELECT id FROM projects WHERE code='T37-1'").fetchone()[0]
    soon = (wf.datetime.now() + wf.timedelta(days=20)).date().isoformat()
    new = lambda user, title, who, parent_id=None, **extra: wf.create_tasks(db, user, {'project_id': pid, 'parent_id': parent_id, 'title': title, 'description': '', 'due_at': soon, 'assignee_ids': [who], **extra})['ids'][0]
    root = new(m(1), '结构出图', lead['id'], task_type='drawing')
    check('a task is created with the type that was chosen', wf.one(db, 'tasks', root)['task_type'] == 'drawing')
    kid = new(lead, '底架图', worker['id'], root)
    check('a subtask takes the type of its parent unless another is chosen', wf.one(db, 'tasks', kid)['task_type'] == 'drawing')
    kid2 = new(lead, '材料表', worker['id'], root, task_type='bill_of_materials')
    check('a subtask can have its own type', wf.one(db, 'tasks', kid2)['task_type'] == 'bill_of_materials')
    fails('a type outside the five is refused', lambda: new(m(1), 'x', lead['id'], task_type='misc'))
    plain = new(m(1), '现场配合', lead['id'])
    check('a task created without a type is uncategorized', wf.one(db, 'tasks', plain)['task_type'] == '')
    fails('the assignee cannot change the type of a task given to them', lambda: wf.update_task(db, worker, kid, {'task_type': 'output'}), 403)
    wf.update_task(db, lead, kid, {'task_type': 'output'})
    check('the assigner can change the type', wf.one(db, 'tasks', kid)['task_type'] == 'output' and view(lead, kid)['can_set_type'] and not view(worker, kid)['can_set_type'])
    wf.update_task(db, lead, kid, {'task_type': 'drawing'})
    stats = lambda user: next(p for p in wf.state(db, user)['projects'] if p['id'] == pid)['stats']
    check('a new project starts at 0 percent', stats(m(1))['progress'] == {'percent': 0, 'roots': 2, 'roots_done': 0})
    wf.update_task(db, worker, kid, {'status': 'done'})
    st = stats(m(1))
    # 两个一级任务：一个有两个子任务，做完一个，自己算三分之一；另一个没动。平均是六分之一。
    check('finishing a subtask moves the project forward', st['progress']['percent'] == 16)
    team = st['teams'][0]
    check('the work is grouped by the team of the top-level assignee', len(st['teams']) == 1 and team['team'] == lead['team'] and team['owners'] == [lead['id']] and team['roots'] == 2 and team['percent'] == 16)
    check('each type shows how many tasks it has and how many are done', team['types']['drawing'] == {'n': 2, 'done': 1, 'late': 0} and team['types']['bill_of_materials']['n'] == 1 and team['types']['']['n'] == 1)
    check('a member of the project sees the same progress as the owner', stats(worker)['progress'] == st['progress'] and stats(worker)['teams'] == st['teams'])
    wf.update_task(db, worker, kid2, {'status': 'done'})
    wf.update_task(db, lead, root, {'status': 'done'})
    wf.update_task(db, lead, plain, {'status': 'done'})
    check('a project with every task done is at 100 percent', stats(m(1))['progress'] == {'percent': 100, 'roots': 2, 'roots_done': 2})
    saved = wf.save_overview_prefs(db, m(1), {'ui': {'accent': 'teal', 'home': {'order': ['work', 'projects'], 'hidden': ['calendar']}}})
    check('interface settings are stored with the account', saved['ui']['accent'] == 'teal' and wf.state(db, m(1))['overview_prefs']['ui']['home']['hidden'] == ['calendar'])
    check('saving interface settings keeps the other preferences', 'ui' in wf.save_overview_prefs(db, m(1), {'shortcuts': []}))
    check('the colour scheme, skin and project layout are accepted as interface settings', set(wf.save_overview_prefs(db, m(1), {'ui': {'accent': {'main': '#6D4AD6'}, 'skin': 'paper', 'fun': {'found': ['stamp']}, 'project': {'all': {'order': ['board'], 'hidden': []}}}})['ui']) == {'accent', 'skin', 'fun', 'project'})
    fails('an unknown interface setting is refused', lambda: wf.save_overview_prefs(db, m(1), {'ui': {'script': 'x'}}))
    fails('an oversized interface setting is refused', lambda: wf.save_overview_prefs(db, m(1), {'ui': {'home': {'order': ['x' * 9000]}}}))
    db.rollback()

# 第五十九版：旧库的个人任务表只认「进行中、已完成」，启动时重建成三种状态，记录原样保留。
import sqlite3
old = Path(tempfile.mkdtemp(prefix='taskflow-old-')) / 'old.sqlite3'
wf.initialize(old, True)
raw = sqlite3.connect(old)
raw.executescript('''DROP TABLE personal_tasks;
CREATE TABLE personal_tasks (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES members(id),
    title TEXT NOT NULL, description TEXT NOT NULL, due_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('progress','done')), updated_at TEXT NOT NULL);
CREATE INDEX personal_by_owner ON personal_tasks(owner_id,status,due_at);
INSERT INTO personal_tasks(owner_id,title,description,due_at,status,updated_at) VALUES (5,'kept','','','done','2026-12-01T08:00:00');''')
raw.commit(); raw.close()
wf.initialize(old, True)
with wf.database(old, write=True) as db:
    check('an older database keeps its personal tasks', [tuple(r) for r in db.execute('SELECT title,status FROM personal_tasks')] == [('kept', 'done')])
    check('and accepts the not started status afterwards', wf.save_personal_task(db, wf.one(db, 'members', 5), {'title': 'new', 'description': '', 'due_at': ''}))
    check('the index on personal tasks is still there', db.execute("SELECT 1 FROM sqlite_master WHERE type='index' AND name='personal_by_owner'").fetchone())
    db.rollback()

print(f'{sum(ok)}/{len(ok)} checks passed')
sys.exit(0 if all(ok) else 1)
