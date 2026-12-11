"""Plan branches: pieces of one design step that can run side by side (version 59's branches of a plan card).

V2 has nine fixed steps per designer and no way to split a step. Version 59 let a manager add branches under a step
("Add branch"), open each one and mark it done; the Workflow view draws them in a row under their step. In version
60 a step's designers are already its branches (V2's own data); this table adds the branches a manager names by hand,
for example "Roof" and "Door panels" under "Project drawings".

Rights follow V2's own rule for who manages a project's plan (workflow.state: phase_manager):
  read      everyone who can see the project, review-only viewers included
  manage    add, rename, re-date, give to someone, delete: the super administrator (role owner), or an administrator
            or lead who created the project or holds or gave one of its tasks, in a project that is open
  finish    mark done or not done: a manager, or the person the branch is given to

Routes (server.py):
  GET    /api/projects/<id>/branches            the project's branches by step
  POST   /api/projects/<id>/branches            add {step_key, title, owner_id, due_at}
  PATCH  /api/projects/<id>/branches/<bid>      change any of {title, owner_id, due_at, done}
  DELETE /api/projects/<id>/branches/<bid>      remove
"""
import re
import sqlite3
from contextlib import closing
from datetime import date

import workflow as wf


SCHEMA = '''
CREATE TABLE IF NOT EXISTS plan_branches (
 id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE, step_key TEXT NOT NULL,
 title TEXT NOT NULL, owner_id INTEGER REFERENCES members ON DELETE SET NULL, due_at TEXT, done_at TEXT,
 done_by INTEGER REFERENCES members ON DELETE SET NULL, created_by INTEGER REFERENCES members ON DELETE SET NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS plan_branches_project ON plan_branches(project_id,step_key,id);
'''
STEPS = ('brief', 'dfmea', 'cost', 'longlead', 'interface', 'purchase', 'drawings', 'bom', 'output')
LIMIT = 30          # branches under one step


def initialize(path):
    with closing(sqlite3.connect(path, timeout=10)) as db:
        db.executescript(SCHEMA)
        db.commit()


def can_manage(db, user, project):
    if project['status'] == 'closed' or not wf.can_view_project(db, user, project['id']):
        return False
    if user['role'] == 'owner':
        return True
    if user['role'] not in ('admin', 'lead'):
        return False
    return project['created_by'] == user['id'] or db.execute(
        'SELECT 1 FROM tasks WHERE project_id=? AND ? IN (assignee_id,created_by) LIMIT 1', (project['id'], user['id'])).fetchone() is not None


def project_for(db, user, pid):
    wf.require(wf.can_view_project(db, user, pid, True), '项目不存在或不可访问。', 404)
    return wf.one(db, 'projects', pid)


def day(value, name):
    if value in (None, ''):
        return None
    wf.require(isinstance(value, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', value.strip()), f'{name}要写成 年-月-日。')
    try:
        date.fromisoformat(value.strip())
    except ValueError:
        raise wf.Problem(f'{name}无效。')
    return value.strip()


def owner(db, pid, value):
    if value in (None, '', 0):
        return None
    oid = wf.ident(value, '负责人')
    row = db.execute('SELECT * FROM members WHERE id=?', (int(oid),)).fetchone()
    wf.require(row is not None and row['active'], '负责人不存在或已停用。')
    wf.require(wf.can_view_project(db, dict(row), pid), '负责人看不到这个项目。')
    return int(oid)


def listing(db, user, pid):
    project = project_for(db, user, pid)
    items = wf.rows(db, 'SELECT id,project_id,step_key,title,owner_id,due_at,done_at,done_by,created_by,created_at,updated_at '
                        'FROM plan_branches WHERE project_id=? ORDER BY id', (pid,))
    return {'items': items, 'can_edit': can_manage(db, user, project)}


def read(db, user, pid, sub):
    wf.require(sub == '', '分支地址不存在。', 404)
    return listing(db, user, pid)


def write(db, user, pid, method, sub, data):
    project = project_for(db, user, pid)
    wf.require(project['status'] != 'closed', '项目已关闭，不能修改。', 403)
    manage = can_manage(db, user, project)
    stamp = wf.now()
    if method == 'POST' and sub == '':
        wf.require(manage, '只有项目负责人和超级管理员可以添加分支。', 403)
        step = data.get('step_key')
        wf.require(step in STEPS, '请选择步骤。')
        title = wf.text(data, 'title', '分支名称', 60, True)
        who = owner(db, pid, data.get('owner_id'))
        due = day(data.get('due_at'), '计划完成日期')
        count = db.execute('SELECT COUNT(*) FROM plan_branches WHERE project_id=? AND step_key=?', (pid, step)).fetchone()[0]
        wf.require(count < LIMIT, f'一个步骤最多 {LIMIT} 个分支。', 409)
        new = db.execute('INSERT INTO plan_branches(project_id,step_key,title,owner_id,due_at,done_at,done_by,created_by,created_at,updated_at) '
                         'VALUES (?,?,?,?,?,NULL,NULL,?,?,?)', (pid, step, title, who, due, user['id'], stamp, stamp)).lastrowid
        return {**listing(db, user, pid), 'id': new}
    item = re.fullmatch(r'/([1-9][0-9]{0,14})', sub)
    wf.require(item and method in ('PATCH', 'DELETE'), '分支操作不存在。', 404)
    old = db.execute('SELECT * FROM plan_branches WHERE id=? AND project_id=?', (int(item[1]), pid)).fetchone()
    wf.require(old is not None, '这个分支已经不在了。', 404)
    if method == 'DELETE':
        wf.require(manage, '只有项目负责人和超级管理员可以删除分支。', 403)
        db.execute('DELETE FROM plan_branches WHERE id=?', (old['id'],))
        return listing(db, user, pid)
    edits = {key for key in ('title', 'owner_id', 'due_at') if key in data}
    wf.require(manage or (not edits and old['owner_id'] == user['id']),
               '只有项目负责人、超级管理员和分支负责人可以修改这个分支。' if not edits else '只有项目负责人和超级管理员可以修改分支。', 403)
    title = wf.text(data, 'title', '分支名称', 60, True) if 'title' in data else old['title']
    who = owner(db, pid, data.get('owner_id')) if 'owner_id' in data else old['owner_id']
    due = day(data.get('due_at'), '计划完成日期') if 'due_at' in data else old['due_at']
    done, by = old['done_at'], old['done_by']
    if 'done' in data:
        if data.get('done'):
            done, by = (done, by) if done else (stamp, user['id'])
        else:
            done, by = None, None
    db.execute('UPDATE plan_branches SET title=?,owner_id=?,due_at=?,done_at=?,done_by=?,updated_at=? WHERE id=?',
               (title, who, due, done, by, stamp, old['id']))
    return listing(db, user, pid)
