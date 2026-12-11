"""Plan milestones: dates of a project that are not design steps (factory test, shipment, client visit).

Version 59 had them (plan_milestones in its workflow.py); V2 has none. The table and the rules follow version 59,
the rights follow V2's own rule for plan dates (load_step_schedules: can_edit_schedule):

  read    everyone who can see the project, review-only viewers included
  write   the super administrator (role owner), in a project that is open and that they see in full

Routes (server.py):
  GET    /api/projects/<id>/milestones            the project's milestones by date
  POST   /api/projects/<id>/milestones            add {title, due_at, note}
  PATCH  /api/projects/<id>/milestones/<mid>      change any of {title, due_at, note, done}
  DELETE /api/projects/<id>/milestones/<mid>      remove
"""
import re
from datetime import date

import workflow as wf


SCHEMA = '''
CREATE TABLE IF NOT EXISTS plan_milestones (
 id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE, title TEXT NOT NULL,
 due_at TEXT NOT NULL, done_at TEXT, note TEXT NOT NULL DEFAULT '', created_by INTEGER REFERENCES members ON DELETE SET NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS plan_milestones_project ON plan_milestones(project_id,due_at);
'''
LIMIT = 60


def can_write(db, user, project):
    return (user['role'] == 'owner' and project['status'] != 'closed'
            and wf.can_view_project(db, user, project['id']))


def project_for(db, user, pid):
    wf.require(wf.can_view_project(db, user, pid, True), '项目不存在或不可访问。', 404)
    return wf.one(db, 'projects', pid)


def day(value, name):
    wf.require(isinstance(value, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', value.strip() or ''), f'请填写{name}。')
    try:
        date.fromisoformat(value.strip())
    except ValueError:
        raise wf.Problem(f'{name}无效。')
    return value.strip()


def listing(db, user, pid):
    project = project_for(db, user, pid)
    items = wf.rows(db, 'SELECT id,project_id,title,due_at,done_at,note,created_by,created_at,updated_at FROM plan_milestones '
                        'WHERE project_id=? ORDER BY due_at,id', (pid,))
    return {'items': items, 'can_edit': can_write(db, user, project)}


def read(db, user, pid, sub):
    wf.require(sub == '', '里程碑地址不存在。', 404)
    return listing(db, user, pid)


def write(db, user, pid, method, sub, data):
    project = project_for(db, user, pid)
    wf.require(can_write(db, user, project), '只有超级管理员可以改项目的里程碑。' if project['status'] != 'closed' else '项目已关闭，不能修改。', 403)
    stamp = wf.now()
    if method == 'POST' and sub == '':
        title = wf.text(data, 'title', '里程碑名称', 60, True)
        due = day(data.get('due_at'), '里程碑日期')
        note = wf.text(data, 'note', '说明', 200)
        count = db.execute('SELECT COUNT(*) FROM plan_milestones WHERE project_id=?', (pid,)).fetchone()[0]
        wf.require(count < LIMIT, f'一个项目最多 {LIMIT} 个里程碑。', 409)
        new = db.execute('INSERT INTO plan_milestones(project_id,title,due_at,done_at,note,created_by,created_at,updated_at) '
                         'VALUES (?,?,?,NULL,?,?,?,?)', (pid, title, due, note, user['id'], stamp, stamp)).lastrowid
        return {**listing(db, user, pid), 'id': new}
    item = re.fullmatch(r'/([1-9][0-9]{0,14})', sub)
    wf.require(item and method in ('PATCH', 'DELETE'), '里程碑操作不存在。', 404)
    old = db.execute('SELECT * FROM plan_milestones WHERE id=? AND project_id=?', (int(item[1]), pid)).fetchone()
    wf.require(old is not None, '这个里程碑已经不在了。', 404)
    if method == 'DELETE':
        db.execute('DELETE FROM plan_milestones WHERE id=?', (old['id'],))
        return listing(db, user, pid)
    title = wf.text(data, 'title', '里程碑名称', 60, True) if 'title' in data else old['title']
    due = day(data.get('due_at'), '里程碑日期') if 'due_at' in data else old['due_at']
    note = wf.text(data, 'note', '说明', 200) if 'note' in data else old['note']
    done = old['done_at']
    if 'done' in data:
        done = (done or stamp) if data.get('done') else None
    db.execute('UPDATE plan_milestones SET title=?,due_at=?,note=?,done_at=?,updated_at=? WHERE id=?',
               (title, due, note, done, stamp, old['id']))
    return listing(db, user, pid)
