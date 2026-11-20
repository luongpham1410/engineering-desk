"""SQLite persistence and project workflow rules for 工程协同台."""
from contextlib import closing, contextmanager
from datetime import datetime, timedelta
import hashlib
import re
import secrets
import sqlite3
import threading
from pathlib import PurePath

PROJECT_STATES = ('active', 'closed')
# Fixed ladder: a project is reported in 20% steps, not a free slider.
PROGRESS_STEPS = (0, 20, 40, 60, 80, 100)
TASK_STATES = ('pending', 'progress', 'done')
ROLES = ('admin', 'lead', 'member')
REVIEWERS = {'checking': 'checker_id', 'reviewing': 'reviewer_id', 'approving': 'approver_id'}
# 审签节点对应的标题栏签字栏。图纸上没有「标准化」这一栏，标准化就是它。
SIGN_BY_STAGE = {'checking': 'check', 'reviewing': 'review', 'approving': 'approve'}
SIGN_ROLES = ('design', 'check', 'review', 'approve')
SIGN_ROLE_NAMES = {'design': '设计', 'check': '标准化', 'review': '审核', 'approve': '批准'}
# Assemblies and xref-heavy sheets easily pass 25 MB; the ceiling is about
# keeping one upload from exhausting the server, not about drawing complexity.
MAX_FILE = 200 * 1024 * 1024
MAX_BATCH = 300
FILE_TYPES = {'.pdf', '.dwg', '.dxf', '.step', '.stp', '.sldprt', '.sldasm', '.slddrw'}
# Formats that the local CAD pipeline turns into a reviewable PDF.
CONVERTIBLE = {'.dwg'}
PDF_READY = {'.pdf'}
SEAL_MIN, SEAL_MAX = 0.04, 0.60
MODULES = [
    {'id': 'attendance', 'name': '考勤', 'enabled': False},
    {'id': 'agreements', 'name': '协议填写', 'enabled': False},
    {'id': 'bom', 'name': 'BOM 清单', 'enabled': False},
]
DEMO_PASSWORD = 'test1234'
DEMO_SEED_VERSION = '2'
SCHEMA = '''
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL, password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin','lead','member')), team TEXT NOT NULL,
    manager_id INTEGER REFERENCES members(id)
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES members(id), expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
    client TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
    progress INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK(status IN ('active','closed')),
    created_by INTEGER NOT NULL REFERENCES members(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id), parent_id INTEGER,
    title TEXT NOT NULL, description TEXT NOT NULL, assignee_id INTEGER NOT NULL REFERENCES members(id),
    created_by INTEGER NOT NULL REFERENCES members(id), due_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending','progress','done')),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE(project_id,id), FOREIGN KEY(project_id,parent_id) REFERENCES tasks(project_id,id)
);
CREATE INDEX IF NOT EXISTS tasks_assignee ON tasks(assignee_id,status);
CREATE INDEX IF NOT EXISTS tasks_parent ON tasks(parent_id);
CREATE TABLE IF NOT EXISTS drawing_sets (
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id),
    name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
    author_id INTEGER NOT NULL REFERENCES members(id), checker_id INTEGER NOT NULL REFERENCES members(id),
    reviewer_id INTEGER NOT NULL REFERENCES members(id), approver_id INTEGER REFERENCES members(id),
    stamper_id INTEGER NOT NULL REFERENCES members(id),
    status TEXT NOT NULL CHECK(status IN ('draft','checking','reviewing','approving','returned','awaiting_stamp','stamped')),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(project_id,name)
);
CREATE TABLE IF NOT EXISTS set_events (
    id INTEGER PRIMARY KEY, set_id INTEGER NOT NULL REFERENCES drawing_sets(id),
    actor_id INTEGER NOT NULL REFERENCES members(id), action TEXT NOT NULL,
    note TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS set_event_order ON set_events(set_id,id);
CREATE TABLE IF NOT EXISTS drawings (
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id),
    set_id INTEGER REFERENCES drawing_sets(id),
    code TEXT NOT NULL COLLATE NOCASE, title TEXT NOT NULL, description TEXT NOT NULL,
    folder TEXT NOT NULL DEFAULT '',
    author_id INTEGER NOT NULL REFERENCES members(id), checker_id INTEGER NOT NULL REFERENCES members(id),
    reviewer_id INTEGER NOT NULL REFERENCES members(id), approver_id INTEGER REFERENCES members(id),
    stamper_id INTEGER NOT NULL REFERENCES members(id),
    status TEXT NOT NULL CHECK(status IN ('draft','checking','reviewing','approving','returned','awaiting_stamp','stamped')),
    version INTEGER NOT NULL DEFAULT 0, stamp_reference TEXT, stamp_provider TEXT,
    stamped_pdf BLOB, stamp_page INTEGER, stamp_x REAL, stamp_y REAL, stamp_size REAL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(project_id,code)
);
CREATE TABLE IF NOT EXISTS drawing_versions (
    id INTEGER PRIMARY KEY, drawing_id INTEGER NOT NULL REFERENCES drawings(id), version INTEGER NOT NULL,
    filename TEXT NOT NULL, size INTEGER NOT NULL, contents BLOB NOT NULL, sha256 TEXT NOT NULL DEFAULT '',
    pdf_state TEXT NOT NULL DEFAULT 'none', pdf_pages INTEGER NOT NULL DEFAULT 0,
    pdf_error TEXT NOT NULL DEFAULT '', pdf BLOB,
    submitted_by INTEGER NOT NULL REFERENCES members(id), submitted_at TEXT NOT NULL,
    UNIQUE(drawing_id,version)
);
CREATE TABLE IF NOT EXISTS drawing_events (
    id INTEGER PRIMARY KEY, drawing_id INTEGER NOT NULL REFERENCES drawings(id), version INTEGER NOT NULL,
    actor_id INTEGER NOT NULL REFERENCES members(id), action TEXT NOT NULL,
    note TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS drawing_event_order ON drawing_events(drawing_id,id);
CREATE TABLE IF NOT EXISTS drawing_signatures (
    id INTEGER PRIMARY KEY, drawing_id INTEGER NOT NULL REFERENCES drawings(id), version INTEGER NOT NULL,
    role TEXT NOT NULL, member_id INTEGER NOT NULL REFERENCES members(id), name TEXT NOT NULL,
    page INTEGER, x REAL, baseline REAL, size REAL, created_at TEXT NOT NULL,
    UNIQUE(drawing_id,version,role)
);
CREATE INDEX IF NOT EXISTS drawing_signature_order ON drawing_signatures(drawing_id,version);
CREATE TABLE IF NOT EXISTS drawing_bundles (
    id INTEGER PRIMARY KEY, set_id INTEGER REFERENCES drawing_sets(id),
    project_id INTEGER NOT NULL REFERENCES projects(id), filename TEXT NOT NULL, path TEXT NOT NULL,
    pages INTEGER NOT NULL DEFAULT 0, size INTEGER NOT NULL DEFAULT 0, sha256 TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES members(id), created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS drawing_bundle_set ON drawing_bundles(set_id,id);
'''


class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def require(condition, message, status=400):
    if not condition:
        raise Problem(message, status)


def now():
    return datetime.now().isoformat(timespec='seconds')


# 实时同步：每次写库成功后版本号 +1，桌宠 / 网页用 /api/changes 长轮询等它变化，
# 一有人改动数据就立刻刷新，不用干等下一轮定时轮询。
_change = {'version': 0}
_change_cond = threading.Condition()


def mark_changed():
    with _change_cond:
        _change['version'] += 1
        _change_cond.notify_all()


def wait_change(since, timeout):
    """版本号和 since 不同就立刻返回；否则最多等 timeout 秒。服务重启后版本号归零，也算「不同」。"""
    with _change_cond:
        _change_cond.wait_for(lambda: _change['version'] != since, timeout=timeout)
        return _change['version']


@contextmanager
def database(path, write=False):
    db = sqlite3.connect(path, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys = ON')
    try:
        if write:
            db.execute('BEGIN IMMEDIATE')
        else:
            db.execute('BEGIN')
        yield db
        db.commit()
        if write:
            mark_changed()
    except BaseException:
        db.rollback()
        raise
    finally:
        db.close()


def initialize(path, demo):
    with closing(sqlite3.connect(path, timeout=10)) as db:
        db.execute('PRAGMA journal_mode = WAL')
        db.executescript(SCHEMA)
        migrate(db)
        db.commit()
    with database(path, write=True) as db:
        mode = db.execute("SELECT value FROM meta WHERE key='mode'").fetchone()
        expected = 'demo' if demo else 'private'
        if mode:
            require(mode['value'] == expected, '演示数据库和正式数据库必须分开。')
        else:
            db.execute("INSERT INTO meta VALUES ('mode',?)", (expected,))
            db.execute("INSERT INTO meta VALUES ('schema_version','1')")
        if demo:
            version = db.execute("SELECT value FROM meta WHERE key='seed_version'").fetchone()
            if not version or version['value'] != DEMO_SEED_VERSION:
                db.execute('DELETE FROM drawing_events')
                db.execute('DELETE FROM drawing_versions')
                db.execute('DELETE FROM drawings')
                db.execute('DELETE FROM set_events')
                db.execute('DELETE FROM drawing_sets')
                db.execute('DELETE FROM tasks WHERE parent_id IS NOT NULL')
                db.execute('DELETE FROM tasks')
                db.execute('DELETE FROM projects')
                db.execute('DELETE FROM sessions')
                db.execute('DELETE FROM members')
                db.execute("DELETE FROM meta WHERE key='seed_version'")
                db.execute("INSERT INTO meta VALUES ('seed_version',?)", (DEMO_SEED_VERSION,))
                seed(db)
            backfill_demo_progress(db)


def migrate(db):
    """Additive migrations so an existing database keeps its records."""
    additions = {
        'projects': [('progress', 'INTEGER NOT NULL DEFAULT 0')],
        'drawing_versions': [('pdf_state', "TEXT NOT NULL DEFAULT 'none'"),
                             ('pdf_pages', 'INTEGER NOT NULL DEFAULT 0'),
                             ('pdf_error', "TEXT NOT NULL DEFAULT ''"),
                             ('sha256', "TEXT NOT NULL DEFAULT ''"),
                             ('pdf', 'BLOB'),
                             ('signed_pdf', 'BLOB'),
                             ('sign_rev', "TEXT NOT NULL DEFAULT ''"),
                             ('sign_placements', "TEXT NOT NULL DEFAULT ''"),
                             ('sign_missing', "TEXT NOT NULL DEFAULT ''")],
        'drawings': [('stamped_pdf', 'BLOB'), ('stamp_page', 'INTEGER'),
                     ('folder', "TEXT NOT NULL DEFAULT ''"),
                     ('set_id', 'INTEGER REFERENCES drawing_sets(id)'),
                     ('stamp_x', 'REAL'), ('stamp_y', 'REAL'), ('stamp_size', 'REAL')],
    }
    for table, columns in additions.items():
        present = {r[1] for r in db.execute(f'PRAGMA table_info({table})')}
        for name, ddl in columns:
            if name not in present:
                db.execute(f'ALTER TABLE {table} ADD COLUMN {name} {ddl}')
    # 项目只有「进行中 / 已关闭」两种状态，历史暂停记录并入进行中。
    db.execute("UPDATE projects SET status='active' WHERE status='on_hold'")


def rows(db, sql, params=()):
    return [dict(r) for r in db.execute(sql, params)]


def one(db, table, ident):
    # Table names are supplied only by server code.
    row = db.execute(f'SELECT * FROM {table} WHERE id=?', (ident,)).fetchone()
    require(row is not None, '记录不存在或不可访问。', 404)
    return dict(row)


def text(data, key, name, limit, mandatory=False, default=''):
    value = data.get(key, default)
    require(isinstance(value, str), f'{name}格式不正确。')
    value = value.strip()
    require(not mandatory or bool(value), f'请填写{name}。')
    require(len(value) <= limit and '\x00' not in value, f'{name}无效或超过 {limit} 字。')
    return value


def ident(value, name, optional=False):
    if optional and value in (None, ''):
        return None
    require(type(value) is int or (isinstance(value, str) and value.isascii() and value.isdecimal() and len(value) <= 15), f'请选择{name}。')
    value = int(value)
    require(0 < value < 10**15, f'{name}无效。')
    return value


def choice(data, key, name, allowed):
    value = data.get(key)
    require(isinstance(value, str) and value in allowed, f'请选择有效的{name}。')
    return value


def admin(user):
    require(user['role'] == 'admin', '只有一级管理员可以执行此操作。', 403)


def public_member(user, with_account=False):
    result = {key: user[key] for key in ('id','name','role','team','manager_id')}
    if with_account:
        result['username'] = user['username']
    return result


def catalog(db, with_accounts=False):
    return [public_member(r, with_accounts) for r in rows(db, 'SELECT * FROM members ORDER BY id')]


def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac('sha256', password.encode(), bytes.fromhex(salt), 310000).hex()
    return f'{salt}:{digest}'


def authenticate(db, username, password):
    require(isinstance(username, str) and isinstance(password, str) and len(username) <= 32 and len(password) <= 128, '账号或密码错误。', 401)
    user = db.execute('SELECT * FROM members WHERE username=?', (username.strip(),)).fetchone()
    stored = user['password_hash'] if user and user['password_hash'] else '0' * 32 + ':' + '0' * 64
    match = secrets.compare_digest(password_hash(password, stored.split(':', 1)[0]), stored)
    require(match and user and user['password_hash'], '账号或密码错误。', 401)
    return dict(user)


def create_member(db, data):
    username = text(data, 'username', '账号', 32, True)
    require(re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_.-]{1,31}', username), '账号须为 2–32 位字母、数字、点、下划线或连字符。')
    password = data.get('password')
    require(isinstance(password, str) and 10 <= len(password) <= 128, '密码长度须为 10–128 个字符。')
    name = text(data, 'name', '姓名', 40, True)
    team = text(data, 'team', '专业或部门', 40, True)
    role = choice(data, 'role', '角色', ROLES)
    manager = ident(data.get('manager_id'), '组长', optional=True)
    if manager:
        leader = one(db, 'members', manager)
        require(role == 'member' and leader['role'] == 'lead' and leader['team'] == team, '只能给普通成员指定同专业组长。')
    require(not db.execute('SELECT 1 FROM members WHERE username=?', (username,)).fetchone(), '此账号已存在。', 409)
    return db.execute('INSERT INTO members(username,name,team,role,manager_id,password_hash) VALUES (?,?,?,?,?,?)',
                      (username, name, team, role, manager, password_hash(password))).lastrowid


def session_user(db, token):
    if not token or not re.fullmatch(r'[A-Za-z0-9_-]{43}', token):
        return None
    user = db.execute('''SELECT m.* FROM sessions s JOIN members m ON m.id=s.user_id
                         WHERE s.token_hash=? AND s.expires_at>?''', (hashlib.sha256(token.encode()).hexdigest(), now())).fetchone()
    return dict(user) if user else None


def end_session(db, token):
    if token and re.fullmatch(r'[A-Za-z0-9_-]{43}', token):
        db.execute('DELETE FROM sessions WHERE token_hash=?', (hashlib.sha256(token.encode()).hexdigest(),))


def start_session(db, user_id, old_token):
    end_session(db, old_token)
    db.execute('DELETE FROM sessions WHERE expires_at<=?', (now(),))
    token = secrets.token_urlsafe(32)
    expires = (datetime.now() + timedelta(hours=12)).isoformat(timespec='seconds')
    db.execute('INSERT INTO sessions VALUES (?,?,?)', (hashlib.sha256(token.encode()).hexdigest(), user_id, expires))
    return token


def involved(drawing, user_id):
    return user_id in [drawing[key] for key in ('author_id', 'checker_id', 'reviewer_id', 'approver_id', 'stamper_id')]


def can_view_project(db, user, project_id):
    if user['role'] == 'admin':
        return True
    u = user['id']
    return db.execute('''SELECT 1 FROM tasks WHERE project_id=? AND ? IN (assignee_id,created_by)
                         UNION ALL SELECT 1 FROM drawings WHERE project_id=? AND
                         ? IN (author_id,checker_id,reviewer_id,approver_id,stamper_id) LIMIT 1''',
                      (project_id, u, project_id, u)).fetchone() is not None


def open_project(db, project_id):
    require(one(db, 'projects', project_id)['status'] != 'closed', '项目已归档，不可修改。', 409)


def save_project(db, user, data, project_id=None):
    admin(user)
    code = text(data, 'code', '项目编号', 40, True)
    name = text(data, 'name', '项目名称', 120, True)
    description = text(data, 'description', '项目说明', 4000)
    status = choice(data, 'status', '项目状态', PROJECT_STATES)
    duplicate = db.execute('SELECT 1 FROM projects WHERE code=? AND id<>?', (code, project_id or 0)).fetchone()
    require(not duplicate, '项目编号已存在。', 409)
    t = now()
    if project_id:
        one(db, 'projects', project_id)
        if status == 'closed':
            unfinished = db.execute('''SELECT 1 FROM tasks WHERE project_id=? AND status<>'done'
                 UNION ALL SELECT 1 FROM drawings WHERE project_id=? AND status<>'stamped' LIMIT 1''',
                 (project_id, project_id)).fetchone()
            require(not unfinished, '请先处理完该项目的任务和图纸，再归档。', 409)
        # 客户信息不再是项目字段，顺带清掉历史库里的旧值。
        db.execute("UPDATE projects SET code=?,name=?,description=?,status=?,client='',updated_at=? WHERE id=?",
                   (code, name, description, status, t, project_id))
        return project_id
    return db.execute('INSERT INTO projects(code,name,description,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
                      (code, name, description, status, user['id'], t, t)).lastrowid


def set_project_progress(db, user, project_id, data):
    """Anyone who can see the project may report its progress in 20% steps."""
    project = one(db, 'projects', project_id)
    require(can_view_project(db, user, project_id), '记录不存在或不可访问。', 404)
    require(project['status'] != 'closed', '项目已归档，不可调整进度。', 409)
    value = data.get('progress')
    if isinstance(value, str) and value.isascii() and value.isdecimal():
        value = int(value)
    require(type(value) is int and value in PROGRESS_STEPS, '进度只能选择 0%、20%、40%、60%、80% 或 100%。')
    db.execute('UPDATE projects SET progress=?,updated_at=? WHERE id=?', (value, now(), project_id))
    return value


def permissions_task(task, user, project):
    active = project['status'] != 'closed'
    owner = task['assignee_id'] == user['id']
    return {**task, 'can_delegate': active and task['status'] != 'done' and owner and user['role'] == 'lead',
            'can_update': active and (user['role'] == 'admin' or owner)}


def create_tasks(db, user, data):
    project_id = ident(data.get('project_id'), '项目')
    parent_id = ident(data.get('parent_id'), '上级任务', optional=True)
    values = data.get('assignee_ids')
    require(isinstance(values, list) and 1 <= len(values) <= 100, '请选择 1–100 名负责人。')
    assignees = list(dict.fromkeys(ident(value, '负责人') for value in values))
    title = text(data, 'title', '任务标题', 160, True)
    description = text(data, 'description', '任务内容', 4000)
    due = text(data, 'due_at', '截止时间', 16, True)
    try:
        require(bool(re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}', due)), '请填写有效的截止时间。')
        datetime.strptime(due, '%Y-%m-%dT%H:%M')
    except ValueError as exc:
        raise Problem('请填写有效的截止时间。') from exc
    project = one(db, 'projects', project_id)
    open_project(db, project_id)
    for assignee in assignees:
        one(db, 'members', assignee)
    if parent_id is None:
        admin(user)
    else:
        parent = one(db, 'tasks', parent_id)
        require(parent['project_id'] == project_id, '下派任务须与上级任务属于同一项目。')
        require(permissions_task(parent, user, project)['can_delegate'], '只有该未完成任务的组长本人可以下派。', 403)
        require(due <= parent['due_at'], '子任务截止时间不得晚于上级任务。')
    t = now()
    return [db.execute('''INSERT INTO tasks(project_id,parent_id,title,description,assignee_id,created_by,due_at,status,created_at,updated_at)
                          VALUES (?,?,?,?,?,?,?,'pending',?,?)''',
                       (project_id, parent_id, title, description, assignee, user['id'], due, t, t)).lastrowid
            for assignee in assignees]


def update_task(db, user, task_id, data):
    task = one(db, 'tasks', task_id)
    project = one(db, 'projects', task['project_id'])
    require(can_view_project(db, user, project['id']), '记录不存在或不可访问。', 404)
    require(permissions_task(task, user, project)['can_update'], '只能处理自己负责的任务。', 403)
    status = choice(data, 'status', '任务状态', TASK_STATES)
    if status == 'done':
        require(not db.execute("SELECT 1 FROM tasks WHERE parent_id=? AND status<>'done'", (task_id,)).fetchone(),
                '请先完成该任务已下派的全部子任务。', 409)
    elif task['parent_id']:
        require(one(db, 'tasks', task['parent_id'])['status'] != 'done', '请先由组长或管理员重新打开上级任务。', 409)
    db.execute('UPDATE tasks SET status=?,updated_at=? WHERE id=?', (status, now(), task_id))


def current_drawing_user(drawing):
    field = {**REVIEWERS, 'draft': 'author_id', 'returned': 'author_id', 'awaiting_stamp': 'stamper_id'}.get(drawing['status'])
    return drawing[field] if field else None


def permissions_drawing(drawing, user, project):
    active = project['status'] != 'closed' and user['id'] == current_drawing_user(drawing)
    status = drawing['status']
    # The author keeps a visible upload entry while the sheet is in review; a new
    # version restarts the flow from checking, which is what the confirm dialog warns about.
    author_active = project['status'] != 'closed' and drawing['author_id'] == user['id']
    # Never leak the stamped PDF through list/detail JSON; expose a flag instead.
    record = {k: v for k, v in drawing.items() if k != 'stamped_pdf'}
    record['has_stamped_pdf'] = bool(drawing.get('stamped_pdf'))
    return {**record, 'current_assignee_id': current_drawing_user(drawing),
            'can_submit': active and status in ('draft', 'returned'),
            'can_reupload': author_active and status in ('checking', 'reviewing', 'approving', 'awaiting_stamp'),
            # A package is reviewed as one deliverable, so a member sheet has no
            # review buttons of its own — the chief engineer signs off the set.
            'can_decide': active and status in REVIEWERS and not drawing.get('set_id'),
            'can_edit': project['status'] != 'closed' and status != 'stamped'
                        and (user['role'] == 'admin' or drawing['author_id'] == user['id']),
            'can_stamp': active and status == 'awaiting_stamp'}


def drawing_event(db, drawing_id, version, actor, action, note):
    db.execute('INSERT INTO drawing_events(drawing_id,version,actor_id,action,note,created_at) VALUES (?,?,?,?,?,?)',
               (drawing_id, version, actor, action, note, now()))


# ---------- 图纸包：一次文件夹上传＝一套图，整包审签、整包盖章 ----------
def current_set_user(s):
    field = {**REVIEWERS, 'draft': 'author_id', 'returned': 'author_id',
             'awaiting_stamp': 'stamper_id'}.get(s['status'])
    return s[field] if field else None


def set_event(db, set_id, actor, action, note):
    db.execute('INSERT INTO set_events(set_id,actor_id,action,note,created_at) VALUES (?,?,?,?,?)',
               (set_id, actor, action, note, now()))


def set_members(db, set_id):
    return rows(db, 'SELECT d.*,v.pdf_state,v.pdf IS NOT NULL AS has_pdf,v.submitted_at AS preview_since '
                    'FROM drawings d LEFT JOIN drawing_versions v ON v.drawing_id=d.id AND v.version=d.version '
                    'WHERE d.set_id=? ORDER BY d.code COLLATE NOCASE,d.id', (set_id,))


def permissions_set(s, user, project, drawings=None):
    """Package permissions. ``drawings`` is optional so the list view can reuse this."""
    if drawings is None:
        count = int(s.get('count') or 0)
        stamped = int(s.get('stamped_count') or 0)
        own = int(s.get('mine') or 0) > 0
        converting = int(s.get('converting_count') or 0)
    else:
        count = len(drawings)
        stamped = sum(1 for d in drawings if d['status'] == 'stamped')
        own = any(d['author_id'] == user['id'] for d in drawings)
        converting = sum(1 for d in drawings if d['status'] == 'awaiting_stamp' and still_converting(d))
    record = dict(s)
    record['count'] = count
    record['stamped_count'] = stamped
    record['converting_count'] = converting
    record['current_assignee_id'] = current_set_user(s)
    author = project['status'] != 'closed' and (s['author_id'] == user['id'] or own)
    waiting = project['status'] != 'closed' and record['current_assignee_id'] == user['id']
    record.update({'can_submit': author and s['status'] in ('draft', 'returned'),
                   'can_decide': waiting and s['status'] in REVIEWERS,
                   'can_stamp': waiting and s['status'] == 'awaiting_stamp',
                   'can_stamp_now': waiting and s['status'] == 'awaiting_stamp' and converting == 0,
                   'can_upload': author and s['status'] != 'stamped',
                   'drawing_ids': [d['id'] for d in drawings] if drawings is not None else []})
    return record


def open_set(db, user, project_id, name, people):
    """A folder drop is one review package; re-uploading the folder reuses it."""
    name = clean_folder(name)[:120]
    require(bool(name), '图纸包名称无效。')
    row = db.execute('SELECT * FROM drawing_sets WHERE project_id=? AND name=?', (project_id, name)).fetchone()
    if row:
        return dict(row)
    checker = ident(people.get('checker_id'), '标准化员')
    reviewer = ident(people.get('reviewer_id'), '审核人')
    approver = ident(people.get('approver_id'), '批准人', optional=True)
    stamper = ident(people.get('stamper_id'), '盖章人')
    stages = [user['id'], checker, reviewer] + ([approver] if approver else [])
    require(len(set(stages)) == len(stages), '设计、标准化、审核和批准人必须各不相同。')
    for person in set(stages + [stamper]):
        one(db, 'members', person)
    t = now()
    set_id = db.execute('''INSERT INTO drawing_sets(project_id,name,author_id,checker_id,reviewer_id,approver_id,stamper_id,status,created_at,updated_at)
                           VALUES (?,?,?,?,?,?,?,'draft',?,?)''',
                        (project_id, name, user['id'], checker, reviewer, approver, stamper, t, t)).lastrowid
    set_event(db, set_id, user['id'], 'created', '')
    return one(db, 'drawing_sets', set_id)


def restart_set(db, user, set_id, note):
    """Re-uploading any sheet sends the whole package back to checking."""
    s = one(db, 'drawing_sets', set_id)
    if s['status'] == 'stamped':
        return False
    t = now()
    db.execute('UPDATE drawing_sets SET status=?,updated_at=? WHERE id=?', ('checking', t, set_id))
    db.execute("UPDATE drawings SET status='checking',updated_at=? WHERE set_id=? AND status<>'checking'", (t, set_id))
    if s['status'] != 'checking':
        set_event(db, set_id, user['id'], 'restarted', note)
    return s['status'] != 'checking'


def submit_set(db, user, set_id, note=''):
    """Hand the finished package to the checker in one action."""
    s = one(db, 'drawing_sets', set_id)
    project = one(db, 'projects', s['project_id'])
    open_project(db, s['project_id'])
    drawings = set_members(db, set_id)
    require(bool(drawings), '这个图纸包还没有图纸。', 409)
    allowed = permissions_set(s, user, project, drawings)
    require(allowed['can_submit'] or (allowed['can_upload'] and s['status'] == 'checking'),
            '只有图纸包的设计人可以提交审校。', 403)
    require(all(d['version'] > 0 for d in drawings), '还有图纸没有上传文件。', 409)
    # 已经在审校中的包不重复记流水：重新上传时服务端已把它退回标准化。
    if s['status'] == 'checking' and all(d['status'] == 'checking' for d in drawings):
        return len(drawings)
    t = now()
    db.execute("UPDATE drawing_sets SET status='checking',updated_at=? WHERE id=?", (t, set_id))
    db.execute("UPDATE drawings SET status='checking',updated_at=? WHERE set_id=?", (t, set_id))
    for d in drawings:
        drawing_event(db, d['id'], d['version'], user['id'], 'submitted', note or '随图纸包提交')
    set_event(db, set_id, user['id'], 'submitted', note)
    return len(drawings)


def decide_set(db, user, set_id, data):
    """One signature covers every sheet in the package."""
    s = one(db, 'drawing_sets', set_id)
    project = one(db, 'projects', s['project_id'])
    open_project(db, s['project_id'])
    drawings = set_members(db, set_id)
    require(bool(drawings), '这个图纸包还没有图纸。', 409)
    allowed = permissions_set(s, user, project, drawings)
    decision = choice(data, 'decision', '审批结果', ('approve', 'return'))
    stage = choice(data, 'stage', '审批节点', REVIEWERS)
    require(s['status'] == stage, '图纸包状态已变化，请刷新。', 409)
    require(allowed['can_decide'], '只有当前节点的指定审批人可以审批。', 403)
    note = text(data, 'note', '审批意见', 2000, decision == 'return')
    if decision == 'return':
        status, event = 'returned', 'returned'
    else:
        status, event = {'checking': ('reviewing', 'checked'),
                         'reviewing': ('approving' if s['approver_id'] else 'awaiting_stamp', 'reviewed'),
                         'approving': ('awaiting_stamp', 'approved')}[stage]
    t = now()
    db.execute('UPDATE drawing_sets SET status=?,updated_at=? WHERE id=?', (status, t, set_id))
    db.execute('UPDATE drawings SET status=?,updated_at=? WHERE set_id=?', (status, t, set_id))
    for d in drawings:
        drawing_event(db, d['id'], d['version'], user['id'], event, note)
        # 主任工程师在包上签一次，包内每张图纸的同一栏都落上他的名字。
        if decision == 'approve':
            sign_signature(db, d['id'], d['version'], SIGN_BY_STAGE[stage], user['id'])
    set_event(db, set_id, user['id'], event, note)
    return {'status': status, 'count': len(drawings)}


def set_detail(db, user, set_id):
    s = one(db, 'drawing_sets', set_id)
    project = one(db, 'projects', s['project_id'])
    drawings = set_members(db, set_id)
    roles = ('author_id', 'checker_id', 'reviewer_id', 'approver_id', 'stamper_id')
    visible = drawings if user['role'] == 'admin' or user['id'] in (s[k] for k in roles) \
        else [d for d in drawings if involved(d, user['id'])]
    require(bool(visible) or user['role'] == 'admin', '记录不存在或不可访问。', 404)
    bundle = bundle_for_set(db, set_id)
    if bundle:
        bundle = {key: bundle[key] for key in ('id', 'filename', 'pages', 'size', 'created_at')}
    return {'set': permissions_set(s, user, project, drawings),
            'drawings': [permissions_drawing(d, user, project) for d in visible],
            'bundle': bundle,
            'events': rows(db, 'SELECT * FROM set_events WHERE set_id=? ORDER BY id', (set_id,))}


STAMP_WAIT_MINUTES = 30


def stamp_targets(db, set_id=None, project_id=None):
    """Sheets that are cleared for sealing — the whole point of a package.

    Carries the current version's preview state so the caller can tell a sheet
    that simply has no PDF apart from one that is still being converted: sealing
    a half-converted package would silently hand back unsealed files.
    """
    scope = 'd.set_id=?' if set_id is not None else 'd.project_id=?'
    args = ((set_id,) if set_id is not None else (project_id,))
    return rows(db, f"SELECT d.*,v.pdf_state,v.pdf IS NOT NULL AS has_pdf,v.submitted_at AS preview_since "
                    f"FROM drawings d "
                    f"LEFT JOIN drawing_versions v ON v.drawing_id=d.id AND v.version=d.version "
                    f"WHERE {scope} AND d.status='awaiting_stamp' ORDER BY d.id", args)


def still_converting(record, within=STAMP_WAIT_MINUTES):
    """A preview counts as 'coming' only while it is plausibly progressing.

    Anything stuck in pending for hours means the worker died; blocking the
    stamp forever would be worse than sealing the rest and reporting the gap.
    """
    state = record.get('pdf_state')
    if state == 'running':
        return True
    if state != 'pending':
        return False
    since = record.get('preview_since')
    if not since:
        return False
    try:
        age = datetime.now() - datetime.fromisoformat(since)
    except ValueError:
        return False
    return age.total_seconds() < within * 60


def stamp_readiness(targets):
    """Split the package into ready / converting / seal-less sheets."""
    converting = [d for d in targets if still_converting(d)]
    converting_ids = {d['id'] for d in converting}
    return {'ready': [d for d in targets if d.get('has_pdf')], 'converting': converting,
            'without_pdf': [d for d in targets if not d.get('has_pdf') and d['id'] not in converting_ids]}



def create_drawing(db, user, data, folder='', set_id=None):
    project_id = ident(data.get('project_id'), '项目')
    open_project(db, project_id)
    require(can_view_project(db, user, project_id), '无权在此项目创建图纸。', 403)
    code = text(data, 'code', '图号', 64, True)
    title = text(data, 'title', '图纸名称', 120, True)
    description = text(data, 'description', '图纸说明', 4000)
    checker = ident(data.get('checker_id'), '标准化员')
    reviewer = ident(data.get('reviewer_id'), '审核人')
    approver = ident(data.get('approver_id'), '批准人', optional=True)
    stamper = ident(data.get('stamper_id'), '盖章人')
    stages = [user['id'], checker, reviewer] + ([approver] if approver else [])
    require(len(set(stages)) == len(stages), '设计、标准化、审核和批准人必须各不相同。')
    for person in set(stages + [stamper]):
        one(db, 'members', person)
    require(not db.execute('SELECT 1 FROM drawings WHERE project_id=? AND code=?', (project_id, code)).fetchone(), '此项目已存在该图号。', 409)
    t = now()
    drawing_id = db.execute('''INSERT INTO drawings(project_id,set_id,code,title,description,folder,author_id,checker_id,reviewer_id,approver_id,stamper_id,status,created_at,updated_at)
                               VALUES (?,?,?,?,?,?,?,?,?,?,?,'draft',?,?)''',
                            (project_id, set_id, code, title, description, folder[:180], user['id'],
                             checker, reviewer, approver, stamper, t, t)).lastrowid
    drawing_event(db, drawing_id, 0, user['id'], 'created', '')
    return drawing_id


def update_drawing(db, user, drawing_id, data):
    """Rename a sheet — batch upload derives the code from the file name."""
    drawing = view_drawing(db, user, drawing_id)
    require(drawing['can_edit'], '只有设计人或管理员可以改图号与名称，已盖章的图纸不可修改。', 403)
    code = text(data, 'code', '图号', 64, True)
    title = text(data, 'title', '图纸名称', 120, True)
    description = text(data, 'description', '图纸说明', 4000)
    duplicate = db.execute('SELECT 1 FROM drawings WHERE project_id=? AND code=? AND id<>?',
                           (drawing['project_id'], code, drawing_id)).fetchone()
    require(not duplicate, '此项目已存在该图号。', 409)
    db.execute('UPDATE drawings SET code=?,title=?,description=?,updated_at=? WHERE id=?',
               (code, title, description, now(), drawing_id))
    return drawing_id


def view_drawing(db, user, drawing_id):
    drawing = one(db, 'drawings', drawing_id)
    require(user['role'] == 'admin' or involved(drawing, user['id']), '记录不存在或不可访问。', 404)
    return permissions_drawing(drawing, user, one(db, 'projects', drawing['project_id']))


def drawing_detail(db, user, drawing_id):
    drawing = view_drawing(db, user, drawing_id)
    package = None
    if drawing.get('set_id'):
        package = db.execute('SELECT id,name,status FROM drawing_sets WHERE id=?', (drawing['set_id'],)).fetchone()
        package = dict(package) if package else None
    versions = rows(db, 'SELECT version,filename,size,submitted_at,submitted_by,pdf_state,pdf_pages,pdf_error,sign_rev,'
                        'pdf IS NOT NULL AS has_pdf FROM drawing_versions WHERE drawing_id=? ORDER BY version DESC',
                    (drawing_id,))
    for version in versions:
        version['has_pdf'] = bool(version['has_pdf'])
    current = next((v for v in versions if v['version'] == drawing['version']), None)
    preview = None
    if current is not None and current['pdf_state'] == 'ready' and current['has_pdf']:
        preview = {'version': current['version'], 'pages': current['pdf_pages'],
                   'signRev': current['sign_rev'] or '', 'stamped': bool(drawing.get('has_stamped_pdf'))}
    return {'drawing': drawing, 'package': package,
            'events': rows(db, 'SELECT * FROM drawing_events WHERE drawing_id=? ORDER BY id', (drawing_id,)),
            'versions': versions, 'preview': preview,
            'signatures': [{'role': row['role'], 'label': SIGN_ROLE_NAMES.get(row['role'], row['role']),
                            'name': row['name'], 'member_id': row['member_id'], 'page': row['page'],
                            'created_at': row['created_at']}
                           for row in signatures(db, drawing_id, drawing['version'])],
            'preview_state': {'state': current['pdf_state'] if current else 'none',
                              'error': current['pdf_error'] if current else '',
                              'version': current['version'] if current else 0,
                              'pages': current['pdf_pages'] if current else 0}}


def clean_upload_name(filename):
    """Keep only the base name and reject control characters from odd file names."""
    name = PurePath(str(filename).replace('\\', '/')).name.strip()
    require(0 < len(name) <= 180 and not any(ord(c) < 32 or ord(c) == 127 for c in name), '图纸文件名无效。')
    return name


def clean_folder(folder):
    """Relative sub-folder of a dropped folder, kept for grouping only."""
    parts = [part for part in str(folder or '').replace('\\', '/').split('/') if part not in ('', '.', '..')]
    return '/'.join(parts)[:180]


def submit_drawing(db, user, drawing_id, filename, content, note, advance=True):
    drawing = view_drawing(db, user, drawing_id)
    require(drawing['can_submit'] or drawing['can_reupload'], '仅设计人员可提交或上传新版本。', 403)
    filename = clean_upload_name(filename)
    extension = PurePath(filename).suffix.lower()
    require(extension in FILE_TYPES, '仅支持 PDF、DWG、DXF、STEP/STP 和 SolidWorks 文件。')
    require(0 < len(content) <= MAX_FILE, '图纸附件不能为空且不得超过 200 MB。', 413)
    version = drawing['version'] + 1
    t = now()
    # A new version always invalidates the previous preview, so reset the state here.
    state = 'pending' if extension in CONVERTIBLE | PDF_READY else 'none'
    db.execute('INSERT INTO drawing_versions(drawing_id,version,filename,size,contents,sha256,submitted_by,submitted_at,pdf_state) '
               'VALUES (?,?,?,?,?,?,?,?,?)',
               (drawing_id, version, filename, len(content), content,
                hashlib.sha256(content).hexdigest(), user['id'], t, state))
    if advance:
        # A sheet that belongs to a package lifts the whole package back to checking;
        # while a folder is still being uploaded the package stays a draft.
        db.execute("UPDATE drawings SET status='checking',version=?,updated_at=? WHERE id=?", (version, t, drawing_id))
        if drawing.get('set_id'):
            package = one(db, 'drawing_sets', drawing['set_id'])
            if package['status'] != 'draft':
                restart_set(db, user, drawing['set_id'], '上传新版本，整包从标准化重新开始')
    else:
        db.execute('UPDATE drawings SET version=?,updated_at=? WHERE id=?', (version, t, drawing_id))
    drawing_event(db, drawing_id, version, user['id'], 'submitted', note)
    # 设计人提交即在自己的格子里签字；PDF 落地后由服务层把名字画进标题栏。
    sign_signature(db, drawing_id, version, 'design', user['id'])
    return version


def drawing_code(title):
    """A file name is the only naming hint a folder drop gives us."""
    cleaned = re.sub(r'\s+', ' ', str(title)).strip()
    return (cleaned or 'DWG')[:64]


def unique_code(db, project_id, base):
    """Same file name in two sub-folders means two different sheets."""
    candidate, index = base[:64], 2
    while db.execute('SELECT 1 FROM drawings WHERE project_id=? AND code=?', (project_id, candidate)).fetchone():
        suffix = f' ({index})'
        candidate = base[:64 - len(suffix)] + suffix
        index += 1
        if index > 99:
            break
    return candidate


def batch_upload(db, user, project_id, filename, content, note, folder, people, root=''):
    """One file out of a dropped folder: create the sheet, or add a version.

    Re-uploading the same folder is the normal way to send revisions, so the file
    name doubles as the drawing code and identical content is skipped. Every file
    of one folder drop lands in the same 图纸包, which is reviewed and stamped as
    a whole instead of sheet by sheet.
    """
    project_id = ident(project_id, '项目')
    open_project(db, project_id)
    require(can_view_project(db, user, project_id), '无权在此项目上传图纸。', 403)
    filename = clean_upload_name(filename)
    extension = PurePath(filename).suffix.lower()
    require(extension in FILE_TYPES, '仅支持 PDF、DWG、DXF、STEP/STP 和 SolidWorks 文件。')
    require(0 < len(content) <= MAX_FILE, '图纸附件不能为空且不得超过 200 MB。', 413)
    folder = clean_folder(folder)
    root = clean_folder(root)[:120]
    package = open_set(db, user, project_id, root, people) if root else None
    if package:
        if package['status'] == 'stamped':
            return {'action': 'skipped', 'set_id': package['id'], 'set_name': package['name'],
                    'reason': '这个图纸包已盖章，未覆盖'}
        # One package, one set of sign-off people: later uploads cannot reshuffle them.
        people = {key: package[key] for key in ('checker_id', 'reviewer_id', 'approver_id', 'stamper_id')}
    digest = hashlib.sha256(content).hexdigest()
    code = drawing_code(PurePath(filename).stem)
    scope = 'set_id=?' if package else 'set_id IS NULL'
    params = ((project_id, code, package['id']) if package else (project_id, code))
    existing = db.execute(f'SELECT * FROM drawings WHERE project_id=? AND code=? AND {scope}', params).fetchone()
    if package and not existing:
        # 旧版把文件夹拆成了单张图：重新上传同一文件夹时把原图并进包里，
        # 既不丢历史版本，也不会撞「此项目已存在该图号」。
        legacy = db.execute('SELECT * FROM drawings WHERE project_id=? AND code=? AND set_id IS NULL',
                            (project_id, code)).fetchone()
        if legacy:
            base = {'action': 'skipped', 'drawing_id': legacy['id'], 'version': legacy['version'],
                    'code': legacy['code'], 'set_id': package['id'], 'set_name': package['name']}
            if legacy['author_id'] != user['id'] and user['role'] != 'admin':
                return {**base, 'reason': '这个图号不是你建立的，未并入图纸包'}
            if legacy['status'] == 'stamped':
                return {**base, 'reason': '这个图号已盖章，未并入图纸包'}
            db.execute('UPDATE drawings SET set_id=?,checker_id=?,reviewer_id=?,approver_id=?,stamper_id=? WHERE id=?',
                       (package['id'], package['checker_id'], package['reviewer_id'], package['approver_id'],
                        package['stamper_id'], legacy['id']))
            drawing_event(db, legacy['id'], legacy['version'], user['id'], 'adopted', package['name'])
            existing = db.execute('SELECT * FROM drawings WHERE id=?', (legacy['id'],)).fetchone()
    if existing:
        existing = dict(existing)
        # 同名不同目录是两张图，不能当成同一张的改版
        if folder and existing.get('folder') and folder != existing['folder']:
            code = unique_code(db, project_id, code)
            existing = None
    if existing:
        existing = dict(existing)
        last = db.execute('SELECT sha256,size FROM drawing_versions WHERE drawing_id=? '
                          'ORDER BY version DESC LIMIT 1', (existing['id'],)).fetchone()
        unchanged = bool(last) and ((last['sha256'] == digest) if last['sha256'] else last['size'] == len(content))
        if unchanged:
            return {'action': 'unchanged', 'drawing_id': existing['id'], 'version': existing['version'],
                    'code': existing['code'], 'set_id': existing.get('set_id'), 'set_name': package['name'] if package else ''}
        # Bulk re-upload must not touch other people's sheets, and a stamped one
        # cannot be replaced at all; everything else is the author sending a revision.
        allowed = permissions_drawing(existing, user, one(db, 'projects', project_id))
        if existing['author_id'] != user['id']:
            reason = '这个图号不是你建立的，未覆盖'
        elif existing['status'] == 'stamped':
            reason = '这个图号已盖章，未覆盖'
        elif not (allowed['can_submit'] or allowed['can_reupload']):
            reason = '这个图号当前不可修改，未覆盖'
        else:
            reason = ''
        if reason:
            return {'action': 'skipped', 'drawing_id': existing['id'], 'version': existing['version'],
                    'code': existing['code'], 'reason': reason,
                    'set_id': existing.get('set_id'), 'set_name': package['name'] if package else ''}
        restarted = existing['status'] in ('checking', 'reviewing', 'approving')
        version = submit_drawing(db, user, existing['id'], filename, content, note, advance=not package)
        if folder and folder != existing.get('folder'):
            db.execute('UPDATE drawings SET folder=? WHERE id=?', (folder, existing['id']))
        if package and package['status'] != 'draft':
            restart_set(db, user, package['id'], '重新上传，整包从标准化重新开始')
        return {'action': 'versioned', 'drawing_id': existing['id'], 'version': version,
                'code': existing['code'], 'restarted': restarted,
                'set_id': package['id'] if package else existing.get('set_id'),
                'set_name': package['name'] if package else ''}
    # 图号在项目内唯一：撞上历史单张图或别人的图时另起「(2)」，不让整批卡住。
    if db.execute('SELECT 1 FROM drawings WHERE project_id=? AND code=?', (project_id, code)).fetchone():
        code = unique_code(db, project_id, code)
    drawing_id = create_drawing(db, user, {**people, 'project_id': project_id, 'code': code,
                                           'title': code[:120], 'description': ''}, folder,
                                set_id=package['id'] if package else None)
    version = submit_drawing(db, user, drawing_id, filename, content, note, advance=not package)
    if package and package['status'] != 'draft':
        db.execute("UPDATE drawings SET status='checking' WHERE id=?", (drawing_id,))
        restart_set(db, user, package['id'], '新增图纸，整包重开审签')
    return {'action': 'created', 'drawing_id': drawing_id, 'version': version, 'code': code,
            'set_id': package['id'] if package else None, 'set_name': package['name'] if package else '',
            'set_status': one(db, 'drawing_sets', package['id'])['status'] if package else ''}


KEEP_PDF = object()


def set_version_pdf(db, drawing_id, version, state, pdf=KEEP_PDF, pages=None, error=''):
    """Update preview state without discarding an already stored PDF."""
    require(state in ('none', 'pending', 'running', 'ready', 'failed'), '预览状态无效。')
    current = db.execute('SELECT id FROM drawing_versions WHERE drawing_id=? AND version=?',
                         (drawing_id, version)).fetchone()
    require(current, '图纸版本不存在。', 404)
    count = None if pages is None else max(0, int(pages))
    if pdf is KEEP_PDF:
        db.execute('UPDATE drawing_versions SET pdf_state=?,pdf_pages=COALESCE(?,pdf_pages),pdf_error=? WHERE id=?',
                   (state, count, error[:400], current['id']))
    else:
        db.execute('UPDATE drawing_versions SET pdf_state=?,pdf_pages=COALESCE(?,0),pdf_error=?,pdf=? WHERE id=?',
                   (state, count, error[:400], pdf, current['id']))


def version_pdf(db, user, drawing_id, version, stamped=False):
    """Return (bytes, download name) for the reviewable PDF of a version."""
    drawing = view_drawing(db, user, drawing_id)
    if stamped:
        row = db.execute('SELECT stamped_pdf,version FROM drawings WHERE id=?', (drawing_id,)).fetchone()
        require(row and row['stamped_pdf'], '此图纸还没有带章 PDF。', 404)
        require(row['version'] == version, '带章 PDF 只对应已盖章的版本。', 409)
        return bytes(row['stamped_pdf']), f"{drawing['code']}-V{version}-盖章.pdf"
    row = db.execute('SELECT filename,pdf FROM drawing_versions WHERE drawing_id=? AND version=?',
                     (drawing_id, version)).fetchone()
    require(row and row['pdf'], '此版本还没有可审阅的 PDF。', 404)
    return bytes(row['pdf']), PurePath(row['filename']).stem + '.pdf'


def decide_drawing(db, user, drawing_id, data):
    drawing = view_drawing(db, user, drawing_id)
    decision = choice(data, 'decision', '审批结果', ('approve', 'return'))
    stage = choice(data, 'stage', '审批节点', REVIEWERS)
    version = ident(data.get('version'), '图纸版本')
    require(drawing['version'] == version and drawing['status'] == stage, '版本或审批节点已变化，请刷新。', 409)
    require(drawing['can_decide'], '只有当前节点的指定审批人可以审批。', 403)
    note = text(data, 'note', '审批意见', 2000, decision == 'return')
    if decision == 'return':
        status, event = 'returned', 'returned'
    else:
        status, event = {'checking': ('reviewing', 'checked'),
                         'reviewing': ('approving' if drawing['approver_id'] else 'awaiting_stamp', 'reviewed'),
                         'approving': ('awaiting_stamp', 'approved')}[stage]
    db.execute('UPDATE drawings SET status=?,updated_at=? WHERE id=?', (status, now(), drawing_id))
    drawing_event(db, drawing_id, version, user['id'], event, note)
    if decision == 'approve':
        sign_signature(db, drawing_id, version, SIGN_BY_STAGE[stage], user['id'])


def record_stamp(db, user, drawing_id, data, stamped_pdf=None, geometry=None):
    drawing = view_drawing(db, user, drawing_id)
    version = ident(data.get('version'), '图纸版本')
    require(drawing['version'] == version, '版本已变化，请刷新。', 409)
    require(drawing['can_stamp'], '仅待盖章状态的指定盖章人可以登记。', 403)
    reference = text(data, 'reference', '盖章凭证编号', 120, True)
    note = text(data, 'note', '盖章备注', 2000)
    page = x = y = size = None
    if stamped_pdf is not None:
        raw_page = (geometry or {}).get('page')
        require(isinstance(raw_page, int) and not isinstance(raw_page, bool) and raw_page >= 0, '请选择盖章页码。')
        page = raw_page
        try:
            x, y = float(geometry.get('x')), float(geometry.get('y'))
            size = float(geometry.get('size'))
        except (TypeError, ValueError):
            raise Problem('印章位置无效，请重新放置。')
        require(0 <= x <= 1 and 0 <= y <= 1, '印章位置无效，请重新放置。')
        require(SEAL_MIN <= size <= SEAL_MAX, '印章大小超出允许范围。')
    # Keep the provider separate so a verified electronic-stamp receipt can be added later.
    db.execute("UPDATE drawings SET status='stamped',stamp_provider='manual',stamp_reference=?,stamped_pdf=?,"
               "stamp_page=?,stamp_x=?,stamp_y=?,stamp_size=?,updated_at=? WHERE id=?",
               (reference, stamped_pdf, page, x, y, size, now(), drawing_id))
    drawing_event(db, drawing_id, version, user['id'], 'stamped',
                  note + (f'（印章已嵌入第 {page + 1} 页）' if page is not None else ''))
    if drawing.get('set_id'):
        # The package is done only when every sheet carries the seal.
        left = db.execute("SELECT COUNT(*) AS n FROM drawings WHERE set_id=? AND status<>'stamped'",
                          (drawing['set_id'],)).fetchone()['n']
        if not left:
            db.execute("UPDATE drawing_sets SET status='stamped',updated_at=? WHERE id=?", (now(), drawing['set_id']))
            set_event(db, drawing['set_id'], user['id'], 'stamped', reference)
        else:
            db.execute('UPDATE drawing_sets SET updated_at=? WHERE id=?', (now(), drawing['set_id']))


def sign_signature(db, drawing_id, version, role, member_id):
    """记下某人在某一版图纸上签了哪一栏。

    PDF 上的落笔由服务层按需重绘（同一版重复签名只保留最新一次），这样
    审核动作本身不会被 PDF 处理拖慢。
    """
    require(role in SIGN_ROLES, '签字栏无效。')
    person = one(db, 'members', member_id)
    db.execute('''INSERT INTO drawing_signatures(drawing_id,version,role,member_id,name,created_at)
                  VALUES (?,?,?,?,?,?)
                  ON CONFLICT(drawing_id,version,role) DO UPDATE SET member_id=excluded.member_id,
                  name=excluded.name,created_at=excluded.created_at''',
               (drawing_id, version, role, member_id, person['name'], now()))
    return person['name']


def signatures(db, drawing_id, version):
    return rows(db, 'SELECT role,member_id,name,page,x,baseline,size,created_at FROM drawing_signatures '
                    'WHERE drawing_id=? AND version=? ORDER BY id', (drawing_id, version))


def signature_entries(db, drawing_id, version):
    return [{'role': row['role'], 'name': row['name'], 'member_id': row['member_id']}
            for row in signatures(db, drawing_id, version)]


def signature_revision(db, drawing_id, version):
    """签名台账的指纹：变了就说明 PDF 需要重画一次。"""
    entries = signature_entries(db, drawing_id, version)
    if not entries:
        return ''
    token = '|'.join(f"{e['role']}:{e['member_id']}:{e['name']}" for e in entries)
    return hashlib.sha1(token.encode('utf-8')).hexdigest()[:10]


def set_signed_pdf(db, drawing_id, version, pdf, rev, placements='', missing=''):
    db.execute('UPDATE drawing_versions SET signed_pdf=?,sign_rev=?,sign_placements=?,sign_missing=? '
               'WHERE drawing_id=? AND version=?', (pdf, rev, placements, missing, drawing_id, version))


def apply_signature_places(db, drawing_id, version, placed):
    """把检测到的落笔位置记回台账，方便在详情里核对签在哪一页。"""
    for item in placed or []:
        role = item.get('role')
        if role not in SIGN_ROLES:
            continue
        db.execute('UPDATE drawing_signatures SET page=?,x=?,baseline=?,size=? '
                   'WHERE drawing_id=? AND version=? AND role=?',
                   (item.get('page'), item.get('x'), item.get('baseline'), item.get('size'),
                    drawing_id, version, role))


def bundle_for_set(db, set_id):
    row = db.execute('SELECT * FROM drawing_bundles WHERE set_id=? ORDER BY id DESC LIMIT 1',
                     (set_id,)).fetchone()
    return dict(row) if row else None


def record_bundle(db, set_id, project_id, filename, path, pages, size, digest, member_id):
    """一个图纸包只保留最新一份整包 PDF，旧记录连带文件一起换掉。"""
    db.execute('DELETE FROM drawing_bundles WHERE set_id=?', (set_id,))
    return db.execute('INSERT INTO drawing_bundles(set_id,project_id,filename,path,pages,size,sha256,'
                      'created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
                      (set_id, project_id, filename, path, pages, size, digest, member_id,
                       now())).lastrowid


def stamped_members(db, set_id):
    """整包里已经盖上章的图纸（只取编号，PDF 大文件按需单独读，避免一次占满内存）。"""
    return rows(db, "SELECT id,code,version FROM drawings "
                    "WHERE set_id=? AND stamped_pdf IS NOT NULL AND status='stamped' ORDER BY id", (set_id,))


def stamped_blob(db, drawing_id):
    row = db.execute('SELECT stamped_pdf FROM drawings WHERE id=?', (drawing_id,)).fetchone()
    return bytes(row['stamped_pdf']) if row and row['stamped_pdf'] else b''


def state(db, user):
    is_admin = user['role'] == 'admin'
    uid = user['id']
    projects = rows(db, 'SELECT * FROM projects ORDER BY updated_at DESC,id DESC')
    joined = ('SELECT d.*, v.size AS file_size, v.pdf_state AS pdf_state, v.pdf_pages AS pdf_pages, v.sign_rev AS sign_rev '
              'FROM drawings d LEFT JOIN drawing_versions v ON v.drawing_id=d.id AND v.version=d.version ')
    if is_admin:
        tasks = rows(db, 'SELECT * FROM tasks ORDER BY id DESC')
        drawings = rows(db, joined + 'ORDER BY d.id DESC')
    else:
        tasks = rows(db, '''WITH RECURSIVE scope(id) AS (
                    SELECT id FROM tasks WHERE ? IN (created_by,assignee_id)
                    UNION SELECT t.parent_id FROM tasks t JOIN scope s ON s.id=t.id WHERE t.parent_id IS NOT NULL
                    ) SELECT t.* FROM tasks t JOIN scope s ON s.id=t.id ORDER BY t.id DESC''', (uid,))
        drawings = rows(db, joined + 'WHERE ? IN (d.author_id,d.checker_id,d.reviewer_id,d.approver_id,d.stamper_id) '
                                    'ORDER BY d.id DESC', (uid,))
        project_ids = {r['project_id'] for r in tasks + drawings}
        projects = [p for p in projects if p['id'] in project_ids]
    index = {p['id']: p for p in projects}
    cutoff = (datetime.now() - timedelta(minutes=STAMP_WAIT_MINUTES)).isoformat(timespec='seconds')
    packages = rows(db, '''SELECT s.*,
                             (SELECT COUNT(*) FROM drawings d WHERE d.set_id=s.id) AS count,
                             (SELECT COUNT(*) FROM drawings d WHERE d.set_id=s.id AND d.status='stamped') AS stamped_count,
                             (SELECT COUNT(*) FROM drawings d JOIN drawing_versions v
                                     ON v.drawing_id=d.id AND v.version=d.version
                                     WHERE d.set_id=s.id AND d.status='awaiting_stamp'
                                       AND (v.pdf_state='running'
                                            OR (v.pdf_state='pending' AND v.submitted_at>=?))) AS converting_count,
                             (SELECT COUNT(*) FROM drawings d WHERE d.set_id=s.id AND d.author_id=?) AS mine
                           FROM drawing_sets s ORDER BY s.updated_at DESC,s.id DESC''', (cutoff, uid))
    if not is_admin:
        packages = [s for s in packages
                    if uid in (s['author_id'], s['checker_id'], s['reviewer_id'], s['approver_id'], s['stamper_id'])
                    or s['mine']]
    packages = [permissions_set(s, user, index[s['project_id']]) for s in packages if s['project_id'] in index]
    counts = {r['pdf_state']: r['n'] for r in db.execute('SELECT pdf_state,COUNT(*) AS n FROM drawing_versions GROUP BY pdf_state')}
    return {'user': public_member(user, True), 'members': catalog(db, is_admin), 'projects': projects,
            'tasks': [permissions_task(t, user, index[t['project_id']]) for t in tasks],
            'drawings': [permissions_drawing(d, user, index[d['project_id']]) for d in drawings],
            'sets': packages, 'modules': MODULES,
            'conversion': {'pending': counts.get('pending', 0), 'running': counts.get('running', 0),
                           'failed': counts.get('failed', 0), 'ready': counts.get('ready', 0)}}


def member_detail(db, user, member_id):
    admin(user)
    member = one(db, 'members', member_id)
    tasks = rows(db, "SELECT * FROM tasks WHERE assignee_id=? AND status<>'done' ORDER BY due_at,id", (member_id,))
    drawings = [d for d in rows(db, "SELECT * FROM drawings WHERE status<>'stamped' ORDER BY updated_at DESC,id DESC")
                if current_drawing_user(d) == member_id]
    project_ids = {r['project_id'] for r in tasks + drawings}
    projects = [p for p in rows(db, 'SELECT * FROM projects ORDER BY updated_at DESC,id DESC') if p['id'] in project_ids]
    index = {p['id']: p for p in projects}
    for project in projects:
        project['open_tasks'] = sum(t['project_id'] == project['id'] for t in tasks)
        project['open_drawings'] = sum(d['project_id'] == project['id'] for d in drawings)
    return {'member': public_member(member, True), 'projects': projects,
            'tasks': [permissions_task(t, user, index[t['project_id']]) for t in tasks],
            'drawings': [permissions_drawing(d, user, index[d['project_id']]) for d in drawings]}


def backfill_demo_progress(db):
    """Give an older demo database a starting ladder once; real databases are untouched."""
    if db.execute("SELECT 1 FROM meta WHERE key='demo_progress'").fetchone():
        return
    db.execute("UPDATE projects SET progress=CASE status WHEN 'closed' THEN 100 "
               "ELSE 40 END WHERE progress=0")
    db.execute("INSERT OR IGNORE INTO meta VALUES ('demo_progress','1')")


def seed(db):
    people = [
        (1, 'wang', '王总', 'admin', '管理', None), (2, 'yuan', '袁组长', 'lead', '电气', None),
        (3, 'li-lead', '李组长', 'lead', '机械', None), (4, 'zhangsan', '张三', 'member', '电气', 2),
        (5, 'lisi', '李四', 'member', '机械', 3), (6, 'chen', '陈员工', 'member', '电气', None),
        (7, 'zhaowu', '赵五', 'member', '机械', None), (8, 'wangliu', '王六', 'member', '机械', None),
        (9, 'sunqi', '孙七', 'member', '文控', None), (10, 'zhouba', '周八', 'lead', '技术', None),
    ]
    password = password_hash(DEMO_PASSWORD)
    db.executemany('INSERT INTO members(id,username,name,role,team,manager_id,password_hash) VALUES (?,?,?,?,?,?,?)',
                   [(*person, password) for person in people])
    t = now()
    projects = [
        ('PRJ-2026-001', '智能装配线改造', '装配线改造，包含电气控制更新、机架设计及图纸会签。', 40, 'active'),
        ('PRJ-2026-002', '高精度检测工站', '检测工站电气布置与机械设计，直接派至各专业成员。', 20, 'active'),
        ('PRJ-2026-003', '机柜冷却系统升级', '机柜布局及散热需求复核，等待资料补充。', 20, 'active'),
        ('PRJ-2026-004', '工装夹具标准化', '历史归档项目。', 100, 'closed'),
    ]
    db.executemany('INSERT INTO projects(code,name,description,progress,status,created_by,created_at,updated_at) '
                   'VALUES (?,?,?,?,?,1,?,?)', [(*p, t, t) for p in projects])
    def due(days):
        return (datetime.now() + timedelta(days=days)).replace(hour=17, minute=0).isoformat(timespec='minutes')
    task_rows = [
        (1, 1, None, '电气方案设计与验证', 2, 1, due(7), 'progress'),
        (2, 1, None, '机械结构出图', 3, 1, due(9), 'progress'),
        (3, 1, 1, '绘制控制柜接线图', 4, 2, due(4), 'progress'),
        (4, 1, 2, '完善工位机架钣金图', 5, 3, due(5), 'pending'),
        (5, 2, None, '编制工站 I/O 点表', 6, 1, due(3), 'progress'),
        (6, 2, None, '校核工站机械安装尺寸', 7, 1, due(-1), 'pending'),
        (7, 2, None, '校核工站机械安装尺寸', 8, 1, due(2), 'pending'),
        (8, 3, None, '确认机柜散热边界条件', 1, 1, due(1), 'progress'),
        (9, 4, None, '完成夹具标准件清单', 5, 1, due(-4), 'done'),
    ]
    db.executemany('''INSERT INTO tasks(id,project_id,parent_id,title,assignee_id,created_by,due_at,status,description,created_at,updated_at)
                       VALUES (?,?,?,?,?,?,?,?,'按项目要求提交交付物，有变更及时备注。',?,?)''', [(*r, t, t) for r in task_rows])
    dxf = b'0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0.0\n20\n0.0\n30\n0.0\n11\n100.0\n21\n50.0\n31\n0.0\n0\nENDSEC\n0\nEOF\n'
    samples = [
        (1, 4, 'EL-001', '控制柜接线原理图', 2, 6, None, 9, 'stamped'),
        (1, 5, 'ME-002', '工位机架总装图', 3, 7, 10, 3, 'approving'),
        (2, 6, 'EL-016', '检测工站电气布置图', 2, 4, 10, 9, 'draft'),
        (1, 5, 'ME-003', '工位防护罩展开图', 3, 7, None, 9, 'checking'),
    ]
    for project, user_id, code, title, checker, reviewer, approver, stamper, target in samples:
        user = one(db, 'members', user_id)
        drawing_id = create_drawing(db, user, dict(project_id=project, code=code, title=title,
                                                  checker_id=checker, reviewer_id=reviewer,
                                                  approver_id=approver, stamper_id=stamper,
                                                  description='示例图纸流程，非实际生产资料。'))
        if target == 'draft':
            continue
        submit_drawing(db, user, drawing_id, f'{code}-sample.dxf', dxf, '演示用 DXF 样件。')
        if target == 'checking':
            continue
        decide_drawing(db, one(db, 'members', checker), drawing_id,
                       {'decision': 'approve', 'note': '标准化通过。', 'version': 1, 'stage': 'checking'})
        if target == 'reviewing':
            continue
        decide_drawing(db, one(db, 'members', reviewer), drawing_id,
                       {'decision': 'approve', 'note': '审核通过。', 'version': 1, 'stage': 'reviewing'})
        if target == 'approving':
            continue
        if approver:
            decide_drawing(db, one(db, 'members', approver), drawing_id,
                           {'decision': 'approve', 'note': '批准通过。', 'version': 1, 'stage': 'approving'})
        if target == 'awaiting_stamp':
            continue
        record_stamp(db, one(db, 'members', stamper), drawing_id,
                     {'reference': f'SEAL-2026-{code}', 'note': '演示盖章登记，非实际签章。', 'version': 1})
