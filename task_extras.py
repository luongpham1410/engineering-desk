"""Task extras: comments, files, a link to a plan node, reference drawings, a formatted description and a history.

V2 keeps a task as one row (tasks: title, description, assignee, due date, status, received_at) with no comments,
no files of its own and no link to the design steps. Version 59 had all of these. This module adds them beside V2's
tables and never changes V2's rules: a status change still goes through V2's own functions (update_task,
delivery_action 'receive'), so its rights and its checks stay exactly as they were.

A record is addressed by (kind, id):
  task       a project task (V2 tasks)
  personal   a personal task (V2 personal_tasks); only its owner sees it, and its files need no approval
  request    a cross-team request (V2 dispatch_requests) before it is approved; once approved, what was stored on the
             request shows on the task it became (dispatch_requests.task_id)

Rights (V2's own rules where V2 has one):
  see        a task: its assignee, its assigner, and owners or administrators who see the project (task_viewers in
             version 59); a personal task: its owner; a request: requester, approver, copied person and assignee
  write      comments and files: whoever sees it, while the project is open
  arrange    link, reference drawings, formatted description: assigner, assignee, owners and administrators
  edit       title, due date, description: assigner, owners and administrators (V2 has no edit; WBS design tasks
             stay as the WBS allocation made them)
  decide     approve or return a submitted file: assigner, owners and administrators, never the uploader
  status     V2's permissions_task can_update (assignee, owners and administrators)

Routes (all under /api/taskx/, one block in server.py):
  GET    summary                                   links and counts of every record the viewer sees
  GET    <kind>/<id>                               the whole record: link, refs, description, files, comments, history
  GET    <kind>/<id>/files/<fid>/<version>         the file (attachment); ?inline=1 shows images and PDF in place
  PATCH  <kind>/<id>                               {title, due_at, description, description_html}
  POST   <kind>/<id>/status                        {status: pending|progress|done} or {status:'receive'}
  POST   <kind>/<id>/reack                         ask the assignee to acknowledge again
  POST   <kind>/<id>/link                          {project_id, step_key, designer_id, flow_id} or {} to clear
  POST   <kind>/<id>/refs                          {ref_kind: card|drawing, ref_id, version, label, project_id}
  DELETE <kind>/<id>/refs/<rid>
  POST   <kind>/<id>/files[?attach=1]              raw upload (X-Filename). The assignee's file is a draft (the same name
                                                   is a new version) until submitted; a file from the assigner or a
                                                   manager is part of the brief and needs no approval; a personal
                                                   task's file is simply attached; attach=1 keeps it for the next comment
  POST   <kind>/<id>/files/<fid>/<submit|approve|return>   {note}
  DELETE <kind>/<id>/files/<fid>
  POST   <kind>/<id>/comments                      {body, mentions:[ids], files:[ids]}
  DELETE <kind>/<id>/comments/<cid>
"""
import json
from datetime import datetime, timedelta
import re
from html import escape as html_escape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import workflow as wf


SCHEMA = '''
CREATE TABLE IF NOT EXISTS taskx_meta (
 kind TEXT NOT NULL, task_id INTEGER NOT NULL, description_html TEXT NOT NULL DEFAULT '', PRIMARY KEY(kind,task_id));
CREATE TABLE IF NOT EXISTS taskx_links (
 kind TEXT NOT NULL, task_id INTEGER NOT NULL, project_id INTEGER NOT NULL, step_key TEXT NOT NULL DEFAULT '',
 designer_id INTEGER, flow_id INTEGER, set_by INTEGER NOT NULL, set_at TEXT NOT NULL, PRIMARY KEY(kind,task_id));
CREATE INDEX IF NOT EXISTS taskx_links_project ON taskx_links(project_id,step_key);
CREATE TABLE IF NOT EXISTS taskx_refs (
 id INTEGER PRIMARY KEY, kind TEXT NOT NULL, task_id INTEGER NOT NULL, ref_kind TEXT NOT NULL CHECK(ref_kind IN ('card','drawing')),
 ref_id INTEGER NOT NULL, version INTEGER, project_id INTEGER NOT NULL, label TEXT NOT NULL, added_by INTEGER NOT NULL,
 added_at TEXT NOT NULL, UNIQUE(kind,task_id,ref_kind,ref_id));
CREATE TABLE IF NOT EXISTS taskx_comments (
 id INTEGER PRIMARY KEY, kind TEXT NOT NULL, task_id INTEGER NOT NULL, author_id INTEGER NOT NULL, body TEXT NOT NULL,
 created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS taskx_comments_task ON taskx_comments(kind,task_id,id);
CREATE TABLE IF NOT EXISTS taskx_mentions (comment_id INTEGER NOT NULL, member_id INTEGER NOT NULL, PRIMARY KEY(comment_id,member_id));
CREATE TABLE IF NOT EXISTS taskx_files (
 id INTEGER PRIMARY KEY, kind TEXT NOT NULL, task_id INTEGER NOT NULL, name TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('draft','submitted','approved','returned','attached','brief')), comment_id INTEGER,
 created_by INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, submitted_at TEXT,
 decided_by INTEGER, decided_at TEXT, note TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS taskx_files_task ON taskx_files(kind,task_id,id);
CREATE TABLE IF NOT EXISTS taskx_versions (
 file_id INTEGER NOT NULL, version INTEGER NOT NULL, filename TEXT NOT NULL, size INTEGER NOT NULL, contents BLOB NOT NULL,
 uploader_id INTEGER NOT NULL, uploaded_at TEXT NOT NULL, PRIMARY KEY(file_id,version));
CREATE TABLE IF NOT EXISTS taskx_events (
 id INTEGER PRIMARY KEY, kind TEXT NOT NULL, task_id INTEGER NOT NULL, actor_id INTEGER NOT NULL, what TEXT NOT NULL,
 detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS taskx_events_task ON taskx_events(kind,task_id,id);
'''
KINDS = ('task', 'personal', 'request')
STEPS = ('brief', 'dfmea', 'cost', 'longlead', 'interface', 'purchase', 'drawings', 'bom', 'output')
FILE_LIMIT = 50 * 1024 * 1024
FILES_MAX = 60
COMMENT_MAX = 2000
INLINE = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
          '.pdf': 'application/pdf'}
ROUTE = re.compile(r'/api/taskx/(?:summary|(task|personal|request)/([1-9][0-9]{0,14})((?:/[a-z0-9]+)*))')
WBS_NOTE = '具体分工见 WBS 分配矩阵。'


# ---------- the record and who may do what ----------

class Record:
    """One task, personal task or request with the viewer's rights on it."""

    def __init__(self, db, user, kind, item):
        wf.require(kind in KINDS, '记录不存在或不可访问。', 404)
        self.kind, self.id, self.uid = kind, item, user['id']
        boss = wf.manages(user)
        if kind == 'personal':
            row = db.execute('SELECT * FROM personal_tasks WHERE id=? AND owner_id=?', (item, self.uid)).fetchone()
            wf.require(row is not None, '临时任务不存在或不可访问。', 404)
            self.row, self.project = dict(row), None
            self.people = {self.uid}
            self.arrange = self.edit = self.status = True
            self.decide = False
            self.open = True
        elif kind == 'request':
            row = wf.one(db, 'dispatch_requests', item)
            self.row, self.project = row, wf.one(db, 'projects', row['project_id'])
            self.people = {row['requester_id'], row['approver_id'], row['cc_id'], row['assignee_id']}
            wf.require(self.uid in self.people, '记录不存在或不可访问。', 404)
            self.open = self.project['status'] != 'closed' and row['status'] == 'pending'
            self.arrange = self.edit = self.open and self.uid == row['requester_id']
            self.decide = self.status = False
        else:
            row = wf.one(db, 'tasks', item)
            self.row, self.project = row, wf.one(db, 'projects', row['project_id'])
            pid = row['project_id']
            self.people = {row['assignee_id'], row['created_by']}
            for m in db.execute("SELECT * FROM members WHERE active=1 AND role IN ('owner','admin')"):
                if wf.can_view_project(db, dict(m), pid):
                    self.people.add(m['id'])
            active = {r[0] for r in db.execute('SELECT id FROM members WHERE active=1')}
            self.people &= active
            wf.require(self.uid in self.people or (boss and wf.can_view_project(db, user, pid)), '记录不存在或不可访问。', 404)
            self.open = self.project['status'] != 'closed'
            mine = self.uid in (row['assignee_id'], row['created_by'])
            self.arrange = self.open and (mine or boss)
            wbs_task = row['parent_id'] is None and row['description'] == WBS_NOTE and row['title'].endswith(' · WBS 设计')
            self.edit = self.open and (self.uid == row['created_by'] or boss) and not wbs_task
            self.decide = self.open and (self.uid == row['created_by'] or boss)
            self.status = wf.permissions_task(row, user, self.project)['can_update']
        self.owners = [(kind, item)]
        if kind == 'task':
            # What was stored on a cross-team request shows on the task it became.
            self.owners += [('request', r[0]) for r in db.execute('SELECT id FROM dispatch_requests WHERE task_id=?', (item,))]
        self.write = self.open

    def where(self, alias=''):
        a = f'{alias}.' if alias else ''
        return '(' + ' OR '.join(f'({a}kind=? AND {a}task_id=?)' for _ in self.owners) + ')', [v for o in self.owners for v in o]


def event(db, rec, user, what, detail=''):
    db.execute('INSERT INTO taskx_events(kind,task_id,actor_id,what,detail,created_at) VALUES (?,?,?,?,?,?)',
               (rec.kind, rec.id, user['id'], what, detail[:300], wf.now()))


# ---------- formatted description (version 59 clean_html) ----------

class _Sanitizer(HTMLParser):
    """Keep basic formatting only: bold, italic, underline, strike, lists, links, code, quote."""
    ALLOWED = {'b': 'strong', 'strong': 'strong', 'i': 'em', 'em': 'em', 'u': 'u', 's': 's', 'strike': 's', 'del': 's',
               'p': 'p', 'div': 'p', 'br': 'br', 'ul': 'ul', 'ol': 'ol', 'li': 'li', 'a': 'a', 'code': 'code',
               'blockquote': 'blockquote', 'h3': 'h3', 'h4': 'h3'}
    DROP = {'script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript', 'svg', 'math', 'head', 'title'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.open, self.skip = [], [], 0

    def handle_starttag(self, tag, attrs):
        if tag in self.DROP:
            self.skip += 1
            return
        name = self.ALLOWED.get(tag)
        if self.skip or not name:
            return
        if name == 'br':
            self.out.append('<br>')
            return
        if name == 'a':
            href = next((v for k, v in attrs if k == 'href' and isinstance(v, str)), '').strip()
            if not re.match(r'(?i)^(https?://|mailto:)', href) or len(href) > 500:
                return
            self.out.append(f'<a href="{html_escape(href, quote=True)}" target="_blank" rel="noopener noreferrer">')
        else:
            self.out.append(f'<{name}>')
        self.open.append(name)

    def handle_startendtag(self, tag, attrs):
        if tag == 'br' and not self.skip:
            self.out.append('<br>')

    def handle_endtag(self, tag):
        if tag in self.DROP:
            self.skip = max(0, self.skip - 1)
            return
        name = self.ALLOWED.get(tag)
        if self.skip or not name or name == 'br' or name not in self.open:
            return
        while self.open:
            last = self.open.pop()
            self.out.append(f'</{last}>')
            if last == name:
                break

    def handle_data(self, data):
        if not self.skip:
            self.out.append(html_escape(data, quote=False))

    def result(self):
        while self.open:
            self.out.append(f'</{self.open.pop()}>')
        return ''.join(self.out)


def clean_html(value):
    wf.require(value is None or isinstance(value, str), '任务说明格式不正确。')
    value = (value or '').replace('\x00', '')
    wf.require(len(value) <= 40000, '任务说明太长了。')
    parser = _Sanitizer()
    parser.feed(value)
    parser.close()
    result = parser.result()
    plain = re.sub(r'<[^>]+>', '', result).replace('&nbsp;', ' ').strip()
    return result if plain else ''


def html_text(value):
    value = re.sub(r'(?i)<br>|</p>|</li>|</h3>|</blockquote>', '\n', value or '')
    value = re.sub(r'<[^>]+>', '', value)
    for entity, char in (('&lt;', '<'), ('&gt;', '>'), ('&quot;', '"'), ('&#x27;', "'"), ('&amp;', '&')):
        value = value.replace(entity, char)
    return re.sub(r'\n{3,}', '\n\n', value).strip()


# ---------- reading ----------

def visible_tasks(db, user):
    uid = user['id']
    if wf.manages(user):
        ids = [r[0] for r in db.execute(f'SELECT id FROM tasks WHERE project_id IN ({wf.project_scope_sql(user)})', {'uid': uid})]
    else:
        ids = [r[0] for r in db.execute('SELECT id FROM tasks WHERE ? IN (created_by,assignee_id)', (uid,))]
    return set(ids)


def summary(db, user):
    """Every link and the comment and file counts of the records the viewer sees, in one call."""
    uid = user['id']
    tasks = visible_tasks(db, user)
    personal = {r[0] for r in db.execute('SELECT id FROM personal_tasks WHERE owner_id=?', (uid,))}
    became = {r[0]: r[1] for r in db.execute('SELECT id,task_id FROM dispatch_requests WHERE task_id IS NOT NULL')}

    def key(kind, item):
        if kind == 'request' and item in became:
            kind, item = 'task', became[item]
        if (kind == 'task' and item in tasks) or (kind == 'personal' and item in personal):
            return f'{kind}:{item}'
        return None

    links = []
    for r in wf.rows(db, 'SELECT kind,task_id,project_id,step_key,designer_id,flow_id FROM taskx_links'):
        k = key(r['kind'], r['task_id'])
        if k:
            links.append({'key': k, 'project_id': r['project_id'], 'step_key': r['step_key'],
                          'designer_id': r['designer_id'], 'flow_id': r['flow_id']})
    counts = {}
    for kind, item, n in db.execute('SELECT kind,task_id,COUNT(*) FROM taskx_comments GROUP BY kind,task_id'):
        k = key(kind, item)
        if k:
            counts.setdefault(k, {'comments': 0, 'files': 0, 'waiting': 0})['comments'] += n
    for kind, item, state, owner, n in db.execute('''SELECT kind,task_id,state,created_by,COUNT(*) FROM taskx_files
                                                    WHERE state<>'attached' GROUP BY kind,task_id,state,created_by'''):
        k = key(kind, item)
        if not k or (state == 'draft' and owner != uid):
            continue
        c = counts.setdefault(k, {'comments': 0, 'files': 0, 'waiting': 0})
        c['files'] += n
        if state == 'submitted' and owner != uid:
            c['waiting'] += n
    # A file waits for me only when I may decide on it: the assigner, or an owner or administrator.
    ids = [int(k.split(':')[1]) for k in counts if k.startswith('task:')]
    mine = set() if wf.manages(user) else {r[0] for r in db.execute(
        'SELECT id FROM tasks WHERE created_by=? AND id IN (%s)' % ','.join('?' * len(ids)), (uid, *ids))} if ids else set()
    for k, c in counts.items():
        if not k.startswith('task:') or not (wf.manages(user) or int(k.split(':')[1]) in mine):
            c['waiting'] = 0
    # Comments of the last 30 days for the bell: on a task I assigned or was given, or where someone @ mentioned me.
    since = (datetime.now() - timedelta(days=30)).isoformat(timespec='seconds')
    named = {r[0] for r in db.execute('''SELECT m.comment_id FROM taskx_mentions m JOIN taskx_comments c ON c.id=m.comment_id
                                         WHERE m.member_id=? AND c.created_at>=?''', (uid, since))}
    people = {r[0]: (r[1], r[2]) for r in db.execute('SELECT id,created_by,assignee_id FROM tasks')}
    activity = []
    for r in wf.rows(db, '''SELECT c.id,c.kind,c.task_id,c.author_id,c.body,c.created_at,
                            (SELECT COUNT(*) FROM taskx_files f WHERE f.comment_id=c.id) AS files
                            FROM taskx_comments c WHERE c.created_at>=? AND c.author_id<>? ORDER BY c.id DESC LIMIT 200''', (since, uid)):
        k = key(r['kind'], r['task_id'])
        if not k or not k.startswith('task:'):
            continue
        mention = r['id'] in named
        pair = people.get(int(k.split(':')[1]))
        if not mention and not (pair and uid in pair):
            continue
        activity.append({'key': k, 'comment_id': r['id'], 'author_id': r['author_id'], 'at': r['created_at'],
                         'excerpt': html_text(r['body'])[:120], 'files': r['files'], 'mention': mention})
    return {'links': links, 'counts': counts, 'activity': activity[:60]}


def detail(db, user, kind, item):
    rec = Record(db, user, kind, item)
    uid = user['id']
    where, params = rec.where()
    link = None
    for r in wf.rows(db, f'SELECT * FROM taskx_links WHERE {where} ORDER BY kind=\'request\'', params):
        link = {k: r[k] for k in ('project_id', 'step_key', 'designer_id', 'flow_id', 'set_by', 'set_at')}
        break
    meta = db.execute(f'SELECT description_html FROM taskx_meta WHERE {where} ORDER BY kind=\'request\' LIMIT 1', params).fetchone()
    refs = wf.rows(db, f'SELECT id,ref_kind,ref_id,version,project_id,label,added_by,added_at FROM taskx_refs WHERE {where} ORDER BY id', params)
    mentions = {}
    for c_id, m_id in db.execute(f'SELECT m.comment_id,m.member_id FROM taskx_mentions m JOIN taskx_comments c ON c.id=m.comment_id WHERE {rec.where("c")[0]}', params):
        mentions.setdefault(c_id, []).append(m_id)
    files = []
    for f in wf.rows(db, f'SELECT * FROM taskx_files WHERE {where} ORDER BY id', params):
        if f['state'] == 'draft' and f['created_by'] != uid:
            continue
        if f['state'] == 'attached' and f['comment_id'] is None and f['created_by'] != uid:
            continue
        versions = wf.rows(db, 'SELECT version,filename,size,uploader_id,uploaded_at FROM taskx_versions WHERE file_id=? ORDER BY version DESC', (f['id'],))
        mine = f['created_by'] == uid
        f.update(versions=versions, version=versions[0]['version'] if versions else 0,
                 can_delete=rec.write and (mine or wf.manages(user)) and f['state'] in ('draft', 'returned', 'attached', 'brief'),
                 can_submit=rec.write and rec.kind != 'personal' and f['state'] in ('draft', 'returned') and (mine or (rec.kind == 'task' and uid == rec.row['assignee_id'])),
                 can_decide=rec.decide and f['state'] == 'submitted' and f['created_by'] != uid)
        files.append(f)
    comments = []
    for c in wf.rows(db, f'SELECT id,author_id,body,created_at FROM taskx_comments WHERE {where} ORDER BY id', params):
        c.update(mentions=mentions.get(c['id'], []), can_delete=rec.write and (c['author_id'] == uid or wf.manages(user)),
                 files=[f['id'] for f in files if f['comment_id'] == c['id']])
        comments.append(c)
    events = wf.rows(db, f'SELECT id,actor_id,what,detail,created_at FROM taskx_events WHERE {where} ORDER BY id', params)
    return {'kind': kind, 'id': item, 'link': link, 'description_html': meta[0] if meta else '', 'refs': refs,
            'files': files, 'comments': comments, 'events': events, 'people': sorted(rec.people),
            'can_write': rec.write, 'can_arrange': rec.arrange, 'can_edit': rec.edit, 'can_decide': rec.decide,
            'can_status': rec.status, 'file_limit': FILE_LIMIT}


def file_blob(db, user, kind, item, file_id, version):
    rec = Record(db, user, kind, item)
    where, params = rec.where('f')
    row = db.execute(f'''SELECT v.filename,v.contents,f.state,f.created_by FROM taskx_files f JOIN taskx_versions v ON v.file_id=f.id
                         WHERE f.id=? AND v.version=? AND {where}''', (file_id, version, *params)).fetchone()
    wf.require(row is not None and (row['state'] != 'draft' or row['created_by'] == user['id']), '这个文件已经不在了。', 404)
    return row['filename'], bytes(row['contents'])


# ---------- writing ----------

def check_write(rec, what='修改'):
    wf.require(rec.write, '项目已归档或申请已处理，不能再' + what + '。', 409)


def set_status(db, user, rec, data):
    """Map one status change onto V2's own calls: 'receive' is V2's acknowledge, the three statuses are update_task."""
    wf.require(rec.kind in ('task', 'personal'), '该操作不存在。', 404)
    status = wf.choice(data, 'status', '任务状态', ('receive', 'pending', 'progress', 'done'))
    names = {'pending': '待开始', 'progress': '进行中', 'done': '已完成'}
    if rec.kind == 'personal':
        wf.require(status != 'receive', '临时任务不需要签收。')
        old = rec.row['status']
        if old == status:
            return {'ok': True, 'status': status}
        wf.save_personal_task(db, user, {'status': status, **({'progress': 0} if status == 'pending' else {})}, rec.id)
        event(db, rec, user, 'status', f'{names[old]} 改为 {names[status]}')
        return {'ok': True, 'status': status}
    task = rec.row
    if status == 'receive' or (status != 'pending' and not task['received_at'] and task['assignee_id'] == user['id']):
        # Starting or finishing my own task that I have not acknowledged acknowledges it first (V2's receive).
        if not task['received_at']:
            wf.delivery_action(db, user, 'tasks', rec.id, 'receive', {})
            event(db, rec, user, 'receive')
        if status == 'receive':
            return {'ok': True, 'status': task['status']}
    if task['status'] != status:
        body = {'status': status}
        if status == 'progress' and task['status'] == 'progress':
            body['progress'] = task['progress']
        wf.update_task(db, user, rec.id, body)
        event(db, rec, user, 'status', f'{names[task["status"]]} 改为 {names[status]}')
    return {'ok': True, 'status': status}


def reack(db, user, rec):
    wf.require(rec.kind == 'task', '该操作不存在。', 404)
    task = rec.row
    wf.require(rec.open and (user['id'] == task['created_by'] or wf.manages(user)), '只有派发人或管理员可以要求重新签收。', 403)
    wf.require(task['status'] != 'done', '任务已完成，不需要重新签收。', 409)
    wf.require(task['received_at'], '负责人还没有签收。', 409)
    db.execute('UPDATE tasks SET received_at=NULL,updated_at=? WHERE id=?', (wf.now(), rec.id))
    event(db, rec, user, 'reack')
    return {'ok': True}


def edit(db, user, rec, data):
    wf.require(isinstance(data, dict) and set(data) <= {'title', 'due_at', 'description', 'description_html'}, '无效的任务字段。')
    html = clean_html(data['description_html']) if 'description_html' in data else None
    if rec.kind == 'personal':
        body = {k: data[k] for k in ('title', 'due_at', 'description') if k in data}
        if html is not None:
            body['description'] = html_text(html)[:2000]
        if body:
            wf.save_personal_task(db, user, body, rec.id)
    else:
        wf.require(rec.edit, '只有派发人或管理员可以修改任务内容。' if rec.kind == 'task' else '只有发起人可以修改。', 403)
        row = rec.row
        title = wf.text(data, 'title', '任务标题', 160, True, row['title']) if 'title' in data else row['title']
        due = wf.text(data, 'due_at', '截止日期', 19, True) if 'due_at' in data else row['due_at']
        if 'due_at' in data:
            wf.validate_deadline(due)
        description = wf.text(data, 'description', '任务内容', 4000) if 'description' in data else row['description']
        if html is not None:
            description = html_text(html)[:4000]
        table = 'tasks' if rec.kind == 'task' else 'dispatch_requests'
        changed = [n for n, a, b in (('名称', title, row['title']), ('截止日期', due, row['due_at']), ('说明', description, row['description'])) if a != b]
        if rec.kind == 'task':
            db.execute('UPDATE tasks SET title=?,due_at=?,description=?,updated_at=? WHERE id=?', (title, due, description, wf.now(), rec.id))
        else:
            db.execute(f'UPDATE {table} SET title=?,due_at=?,description=? WHERE id=?', (title, due, description, rec.id))
        if changed or html is not None:
            event(db, rec, user, 'edit', '、'.join(changed) or '说明')
    if html is not None:
        db.execute('''INSERT INTO taskx_meta(kind,task_id,description_html) VALUES (?,?,?)
                      ON CONFLICT(kind,task_id) DO UPDATE SET description_html=excluded.description_html''', (rec.kind, rec.id, html))
    return {'ok': True}


def set_link(db, user, rec, data):
    wf.require(rec.arrange, '只有派发人、负责人或管理员可以关联节点。', 403)
    check_write(rec)
    if not data or data.get('project_id') in (None, ''):
        db.execute('DELETE FROM taskx_links WHERE kind=? AND task_id=?', (rec.kind, rec.id))
        event(db, rec, user, 'unlink')
        return {'ok': True, 'link': None}
    pid = wf.ident(data.get('project_id'), '项目')
    if rec.kind != 'personal':
        wf.require(pid == rec.row['project_id'], '只能关联本任务所属项目里的节点。')
    else:
        wf.require(wf.can_view_project(db, user, pid, True), '项目不存在或不可访问。', 404)
    step = data.get('step_key') or ''
    wf.require(step == '' or step in STEPS, '请选择有效的步骤。')
    designer = wf.ident(data.get('designer_id'), '设计人', optional=True)
    flow = wf.ident(data.get('flow_id'), 'WBS 流程', optional=True)
    if designer is not None:
        wf.one(db, 'members', designer)
    if flow is not None:
        wf.require(step, '选 WBS 流程之前先选步骤。')
        has = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='wbs_flows'").fetchone()
        if has:
            wf.require(db.execute('SELECT 1 FROM wbs_flows WHERE id=? AND project_id=?', (flow, pid)).fetchone(), 'WBS 流程不存在。', 404)
    db.execute('''INSERT INTO taskx_links(kind,task_id,project_id,step_key,designer_id,flow_id,set_by,set_at) VALUES (?,?,?,?,?,?,?,?)
                  ON CONFLICT(kind,task_id) DO UPDATE SET project_id=excluded.project_id,step_key=excluded.step_key,
                  designer_id=excluded.designer_id,flow_id=excluded.flow_id,set_by=excluded.set_by,set_at=excluded.set_at''',
               (rec.kind, rec.id, pid, step, designer, flow, user['id'], wf.now()))
    event(db, rec, user, 'link', step)
    return {'ok': True}


def add_ref(db, user, rec, data):
    wf.require(rec.arrange, '只有派发人、负责人或管理员可以添加参考图纸。', 403)
    check_write(rec)
    kind = wf.choice(data, 'ref_kind', '参考类型', ('card', 'drawing'))
    ref = wf.ident(data.get('ref_id'), '参考图纸')
    version = wf.ident(data.get('version'), '版本', optional=True)
    pid = wf.ident(data.get('project_id'), '项目')
    wf.require(wf.can_view_project(db, user, pid, True), '项目不存在或不可访问。', 404)
    if kind == 'drawing':
        row = db.execute('SELECT project_id,code,title FROM drawings WHERE id=?', (ref,)).fetchone()
        wf.require(row and row['project_id'] == pid, '图纸不存在。', 404)
        label = ' '.join(x for x in (row['code'], row['title']) if x)
    else:
        row = db.execute('SELECT project_id,name FROM project_files WHERE id=?', (ref,)).fetchone()
        wf.require(row and row['project_id'] == pid, '文件不存在。', 404)
        label = row['name']
    count = db.execute('SELECT COUNT(*) FROM taskx_refs WHERE kind=? AND task_id=?', (rec.kind, rec.id)).fetchone()[0]
    wf.require(count < 40, '一条任务最多 40 份参考图纸。', 409)
    db.execute('''INSERT OR IGNORE INTO taskx_refs(kind,task_id,ref_kind,ref_id,version,project_id,label,added_by,added_at)
                  VALUES (?,?,?,?,?,?,?,?,?)''', (rec.kind, rec.id, kind, ref, version, pid, label[:200], user['id'], wf.now()))
    event(db, rec, user, 'ref', label[:200])
    return {'ok': True}


def drop_ref(db, user, rec, ref_id):
    wf.require(rec.arrange, '只有派发人、负责人或管理员可以移除参考图纸。', 403)
    check_write(rec)
    where, params = rec.where()
    row = db.execute(f'SELECT label FROM taskx_refs WHERE id=? AND {where}', (ref_id, *params)).fetchone()
    wf.require(row is not None, '这份参考图纸已经不在了。', 404)
    db.execute('DELETE FROM taskx_refs WHERE id=?', (ref_id,))
    event(db, rec, user, 'unref', row[0])
    return {'ok': True}


def upload(db, user, rec, filename, contents, attach):
    check_write(rec, '上传文件')
    name = Path(str(filename).replace(chr(92), '/')).name.strip()[:160]
    wf.require(name and name not in ('.', '..'), '文件名无效。')
    wf.require(0 < len(contents) <= FILE_LIMIT, f'单个文件不能超过 {FILE_LIMIT // 1048576} MB。', 413)
    count = db.execute('SELECT COUNT(*) FROM taskx_files WHERE kind=? AND task_id=?', (rec.kind, rec.id)).fetchone()[0]
    wf.require(count < FILES_MAX, f'一条任务最多 {FILES_MAX} 个文件。', 409)
    t = wf.now()
    if attach or rec.kind == 'personal':
        state = 'attached'
    elif rec.kind == 'request' or user['id'] != rec.row['assignee_id']:
        state = 'brief'     # the assigner's or a manager's file: part of what the task asks for
    else:
        state = 'draft'
    kinds = ('brief',) if state == 'brief' else ('draft', 'submitted', 'approved', 'returned')
    same = None if state == 'attached' else db.execute(
        f"SELECT * FROM taskx_files WHERE kind=? AND task_id=? AND name=? AND state IN ({','.join('?' * len(kinds))}) ORDER BY id DESC LIMIT 1",
        (rec.kind, rec.id, name, *kinds)).fetchone()
    if same:
        wf.require(same['state'] != 'submitted', '这个文件正在审批，等审批人通过或退回以后再传新版本。', 409)
        file_id = same['id']
        version = db.execute('SELECT MAX(version) FROM taskx_versions WHERE file_id=?', (file_id,)).fetchone()[0] + 1
        db.execute("UPDATE taskx_files SET state=?,updated_at=?,created_by=?,note='',decided_by=NULL,decided_at=NULL WHERE id=?", (state, t, user['id'], file_id))
        event(db, rec, user, 'version', f'{name} v{version}')
    else:
        file_id = db.execute('''INSERT INTO taskx_files(kind,task_id,name,state,created_by,created_at,updated_at)
                                VALUES (?,?,?,?,?,?,?)''', (rec.kind, rec.id, name, state, user['id'], t, t)).lastrowid
        version = 1
        if state != 'attached':
            event(db, rec, user, 'upload', name)
    db.execute('INSERT INTO taskx_versions(file_id,version,filename,size,contents,uploader_id,uploaded_at) VALUES (?,?,?,?,?,?,?)',
               (file_id, version, name, len(contents), contents, user['id'], t))
    return {'id': file_id, 'version': version, 'name': name, 'state': state}


def file_row(db, rec, file_id):
    where, params = rec.where()
    row = db.execute(f'SELECT * FROM taskx_files WHERE id=? AND {where}', (file_id, *params)).fetchone()
    wf.require(row is not None, '这个文件已经不在了。', 404)
    return dict(row)


def file_step(db, user, rec, file_id, step, data):
    check_write(rec)
    f = file_row(db, rec, file_id)
    note = wf.text(data, 'note', '说明', 1000, mandatory=step == 'return')
    t = wf.now()
    if step == 'submit':
        wf.require(rec.kind != 'personal', '临时任务的文件不需要审批。', 409)
        wf.require(f['state'] in ('draft', 'returned'), '这个文件已经提交。', 409)
        wf.require(f['created_by'] == user['id'] or (rec.kind == 'task' and user['id'] == rec.row['assignee_id']), '只能提交自己上传的文件。', 403)
        db.execute("UPDATE taskx_files SET state='submitted',submitted_at=?,updated_at=?,note=? WHERE id=?", (t, t, note, file_id))
        event(db, rec, user, 'submit', f['name'])
    else:
        wf.require(rec.decide, '只有派发人或管理员可以审批文件。', 403)
        wf.require(f['state'] == 'submitted', '这个文件不在审批中。', 409)
        wf.require(f['created_by'] != user['id'], '不能审批自己上传的文件。', 403)
        state = 'approved' if step == 'approve' else 'returned'
        db.execute('UPDATE taskx_files SET state=?,decided_by=?,decided_at=?,updated_at=?,note=? WHERE id=?', (state, user['id'], t, t, note, file_id))
        event(db, rec, user, state, f['name'] + (f'：{note}' if note else ''))
    return {'ok': True}


def drop_file(db, user, rec, file_id):
    check_write(rec)
    f = file_row(db, rec, file_id)
    wf.require(f['created_by'] == user['id'] or wf.manages(user), '只能删除自己上传的文件。', 403)
    wf.require(f['state'] in ('draft', 'returned', 'attached', 'brief'), '已提交或已通过的文件不能删除。', 409)
    db.execute('DELETE FROM taskx_versions WHERE file_id=?', (file_id,))
    db.execute('DELETE FROM taskx_files WHERE id=?', (file_id,))
    if f['state'] != 'attached':
        event(db, rec, user, 'delete', f['name'])
    return {'ok': True}


def comment(db, user, rec, data):
    check_write(rec, '评论')
    body = wf.text(data, 'body', '评论', COMMENT_MAX)
    picked = data.get('files') or []
    wf.require(isinstance(picked, list) and len(picked) <= 10, '一条评论最多 10 个附件。')
    files = []
    for value in picked:
        fid = wf.ident(value, '附件')
        f = file_row(db, rec, fid)
        wf.require(f['state'] == 'attached' and f['comment_id'] is None and f['created_by'] == user['id'], '附件无效，请重新添加。', 409)
        files.append(fid)
    wf.require(body or files, '请先写点内容。')
    mentions = data.get('mentions') or []
    wf.require(isinstance(mentions, list) and len(mentions) <= 20, '一条评论最多 @ 20 人。')
    ids = []
    for value in mentions:
        mid = wf.ident(value, '成员')
        wf.require(mid in rec.people, '只能 @ 看得到这条任务的人。', 409)
        if mid != user['id'] and mid not in ids:
            ids.append(mid)
    cid = db.execute('INSERT INTO taskx_comments(kind,task_id,author_id,body,created_at) VALUES (?,?,?,?,?)',
                     (rec.kind, rec.id, user['id'], body, wf.now())).lastrowid
    db.executemany('INSERT INTO taskx_mentions(comment_id,member_id) VALUES (?,?)', [(cid, m) for m in ids])
    for fid in files:
        db.execute('UPDATE taskx_files SET comment_id=? WHERE id=?', (cid, fid))
    return {'id': cid, 'mentions': ids}


def drop_comment(db, user, rec, cid):
    check_write(rec)
    where, params = rec.where()
    row = db.execute(f'SELECT author_id FROM taskx_comments WHERE id=? AND {where}', (cid, *params)).fetchone()
    wf.require(row is not None, '这条评论已经不在了。', 404)
    wf.require(row[0] == user['id'] or wf.manages(user), '只能删除自己的评论。', 403)
    for (fid,) in db.execute('SELECT id FROM taskx_files WHERE comment_id=?', (cid,)).fetchall():
        db.execute('DELETE FROM taskx_versions WHERE file_id=?', (fid,))
        db.execute('DELETE FROM taskx_files WHERE id=?', (fid,))
    db.execute('DELETE FROM taskx_mentions WHERE comment_id=?', (cid,))
    db.execute('DELETE FROM taskx_comments WHERE id=?', (cid,))
    return {'ok': True}


# ---------- the route block ----------

def handle(handler, method, path, user, location):
    """Answer every /api/taskx/ request; server.py calls this once, before its own dispatch."""
    wf.require(user, '请先登录。', 401)
    match = ROUTE.fullmatch(path)
    wf.require(match, '该操作不存在。', 404)
    kind, item, rest = match[1], int(match[2]) if match[2] else None, (match[3] or '').strip('/').split('/') if match[3] else []
    if method == 'GET':
        query = parse_qs(urlsplit(handler.path).query)
        with wf.database(location) as db:
            if kind is None:
                return handler.respond(summary(db, user))
            if not rest:
                return handler.respond(detail(db, user, kind, item))
            wf.require(len(rest) == 3 and rest[0] == 'files' and rest[1].isdigit() and rest[2].isdigit(), '该地址不存在。', 404)
            name, blob = file_blob(db, user, kind, item, int(rest[1]), int(rest[2]))
        mime = INLINE.get(Path(name).suffix.lower())
        if query.get('inline') == ['1'] and mime:
            return handler.reply(200, blob, mime, [('Content-Disposition', handler.disposition('inline', name))])
        return handler.reply(200, blob, 'application/octet-stream', [('Content-Disposition', handler.disposition('attachment', name))])
    wf.require(kind is not None, '该操作不存在。', 404)
    if method == 'POST' and rest == ['files']:
        attach = parse_qs(urlsplit(handler.path).query).get('attach') == ['1']
        with wf.database(location) as db:
            check_write(Record(db, user, kind, item), '上传文件')
        with handler.uploaded() as (filename, contents, _note, _path):
            with wf.database(location, write=True) as db:
                return handler.respond(upload(db, user, Record(db, user, kind, item), filename, contents, attach))
    data = {} if method == 'DELETE' else handler.read_json()
    with wf.database(location, write=True) as db:
        actor = wf.one(db, 'members', user['id'])
        wf.require(actor['active'], '账号已停用。', 403)
        rec = Record(db, actor, kind, item)
        if method == 'PATCH' and not rest:
            result = edit(db, actor, rec, data)
        elif method == 'POST' and rest == ['status']:
            result = set_status(db, actor, rec, data)
        elif method == 'POST' and rest == ['reack']:
            result = reack(db, actor, rec)
        elif method == 'POST' and rest == ['link']:
            result = set_link(db, actor, rec, data)
        elif method == 'POST' and rest == ['refs']:
            result = add_ref(db, actor, rec, data)
        elif method == 'DELETE' and len(rest) == 2 and rest[0] == 'refs' and rest[1].isdigit():
            result = drop_ref(db, actor, rec, int(rest[1]))
        elif method == 'POST' and len(rest) == 3 and rest[0] == 'files' and rest[1].isdigit() and rest[2] in ('submit', 'approve', 'return'):
            result = file_step(db, actor, rec, int(rest[1]), rest[2], data)
        elif method == 'DELETE' and len(rest) == 2 and rest[0] == 'files' and rest[1].isdigit():
            result = drop_file(db, actor, rec, int(rest[1]))
        elif method == 'POST' and rest == ['comments']:
            result = comment(db, actor, rec, data)
        elif method == 'DELETE' and len(rest) == 2 and rest[0] == 'comments' and rest[1].isdigit():
            result = drop_comment(db, actor, rec, int(rest[1]))
        else:
            raise wf.Problem('该操作不存在。', 404)
    return handler.respond(result)
