"""SQLite persistence and project workflow rules for 工程协同台."""
from contextlib import closing, contextmanager
from datetime import datetime, timedelta
import hashlib
import base64
import json
import io
import os
import re
import secrets
import sqlite3
from department_stamp.app.settings import position_label
from pathlib import Path, PurePath

PROJECT_STATES = ('active', 'closed')
# 测试阶段免密码：输账号或姓名就进。上线前改成 False，再给每个人设一次密码。
PASSWORDLESS = True
# 没有可用密码的哨兵值（不含冒号，校验时不会被当成「盐:摘要」）。
NOT_OPEN = '!'
TASK_STATES = ('pending', 'progress', 'done')
ROLES = ('developer', 'owner', 'admin', 'lead', 'member')
# 开发者通过本机初始化；业务超管由开发者在成员目录中指定。
ASSIGNABLE_ROLES = ('admin', 'lead', 'member')
DESIGN_DISCIPLINES = ('机械设计', '电气设计', '暖通设计')


def team_discipline(team):
    terms = (('机械', 'mechanical'), ('电气', 'electrical'), ('暖通', 'hvac'))
    matches = [label for label, words in zip(DESIGN_DISCIPLINES, terms)
               if any(word in team.casefold() for word in words)]
    return matches[0] if len(matches) == 1 else ''


def directory_category(member):
    return '管理员' if member['role'] in ('owner','admin','lead','developer') else member['discipline']


def can_search_general(member):
    return directory_category(member) in ('机械设计', '管理员')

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
    {'id': 'agreements', 'name': '协议填写', 'enabled': False},
    {'id': 'bom', 'name': 'BOM 清单', 'enabled': False},
]
OVERVIEW_SHORTCUTS = ('bom',)
DEMO_PASSWORD = 'test1234'
DEMO_SEED_VERSION = '2'
SCHEMA = '''
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL, password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('developer','owner','admin','lead','member')), team TEXT NOT NULL,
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
CREATE TABLE IF NOT EXISTS project_file_groups (
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    owner_id INTEGER NOT NULL REFERENCES members(id), name TEXT NOT NULL COLLATE NOCASE,
    category TEXT NOT NULL DEFAULT 'drawings' CHECK(category IN ('drawings','interface')),
    UNIQUE(project_id,owner_id,category,name), UNIQUE(project_id,owner_id,category,id)
);
CREATE TABLE IF NOT EXISTS project_drawing_type_setup (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    owner_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK(category IN ('drawings','interface')),
    PRIMARY KEY(project_id,owner_id,category)
);
CREATE TABLE IF NOT EXISTS project_drawing_type_defaults (
    group_id INTEGER PRIMARY KEY REFERENCES project_file_groups(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS project_files (
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id), owner_id INTEGER NOT NULL REFERENCES members(id),
    category TEXT NOT NULL CHECK(category IN ('input','brief','dfmea','cost','longlead','interface','purchase','drawings','bom','output')), group_id INTEGER,
    name TEXT NOT NULL COLLATE NOCASE, version INTEGER NOT NULL CHECK(version>=1),
    CHECK(group_id IS NULL OR category IN ('drawings','interface')),
    FOREIGN KEY(project_id,owner_id,category,group_id) REFERENCES project_file_groups(project_id,owner_id,category,id)
);
CREATE TABLE IF NOT EXISTS project_dfmea_waivers (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    owner_id INTEGER NOT NULL REFERENCES members(id), skipped_at TEXT NOT NULL,
    PRIMARY KEY(project_id,owner_id)
);
CREATE TABLE IF NOT EXISTS project_step_schedules (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    owner_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    category TEXT NOT NULL, start_at TEXT NOT NULL DEFAULT '', due_at TEXT NOT NULL DEFAULT '',
    revision INTEGER NOT NULL, PRIMARY KEY(project_id,owner_id,category)
);
CREATE UNIQUE INDEX IF NOT EXISTS project_file_identity ON project_files(project_id,owner_id,category,IFNULL(group_id,0),name);
-- Keep retired file/version numbers reserved after the attachment itself is removed.
CREATE TABLE IF NOT EXISTS project_file_retired_ids (
    file_id INTEGER PRIMARY KEY, highest_version INTEGER NOT NULL CHECK(highest_version>=1)
);
CREATE TABLE IF NOT EXISTS project_file_versions (
    file_id INTEGER NOT NULL REFERENCES project_files(id), version INTEGER NOT NULL,
    filename TEXT NOT NULL, size INTEGER NOT NULL, contents BLOB NOT NULL,
    uploaded_by INTEGER NOT NULL REFERENCES members(id), uploaded_at TEXT NOT NULL,
    PRIMARY KEY(file_id,version)
);
CREATE TABLE IF NOT EXISTS project_file_reviews (
    file_id INTEGER NOT NULL, version INTEGER NOT NULL,
    checker_id INTEGER REFERENCES members(id), checked_at TEXT,
    reviewer_id INTEGER NOT NULL REFERENCES members(id), reviewed_at TEXT,
    approver_id INTEGER REFERENCES members(id), approved_at TEXT,
    drawing_id INTEGER REFERENCES drawings(id), drawing_version INTEGER,
    status TEXT NOT NULL CHECK(status IN ('reviewing','approving','completed','returned')), submitted_at TEXT NOT NULL,
    decided_at TEXT, note TEXT NOT NULL DEFAULT '', PRIMARY KEY(file_id,version), UNIQUE(drawing_id,drawing_version),
    FOREIGN KEY(file_id,version) REFERENCES project_file_versions(file_id,version)
);
CREATE TABLE IF NOT EXISTS project_page_changes (
    file_id INTEGER NOT NULL, version INTEGER NOT NULL, base_version INTEGER NOT NULL,
    source_name TEXT NOT NULL, manifest TEXT NOT NULL, PRIMARY KEY(file_id,version),
    FOREIGN KEY(file_id,version) REFERENCES project_file_versions(file_id,version) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS personal_tasks (
    id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES members(id),
    title TEXT NOT NULL, description TEXT NOT NULL, due_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending','progress','done')), updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS personal_by_owner ON personal_tasks(owner_id,status,due_at);
CREATE TABLE IF NOT EXISTS dispatch_requests (
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id),
    parent_id INTEGER REFERENCES tasks(id), title TEXT NOT NULL, description TEXT NOT NULL, due_at TEXT NOT NULL,
    assignee_id INTEGER NOT NULL REFERENCES members(id), requester_id INTEGER NOT NULL REFERENCES members(id),
    approver_id INTEGER NOT NULL REFERENCES members(id), cc_id INTEGER NOT NULL REFERENCES members(id),
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled')),
    created_at TEXT NOT NULL, decided_at TEXT, note TEXT NOT NULL DEFAULT '', task_id INTEGER UNIQUE REFERENCES tasks(id)
);
CREATE INDEX IF NOT EXISTS dispatch_by_approver ON dispatch_requests(approver_id,status);
CREATE INDEX IF NOT EXISTS dispatch_by_cc ON dispatch_requests(cc_id,status);
CREATE INDEX IF NOT EXISTS dispatch_by_sender ON dispatch_requests(requester_id,status);
CREATE TABLE IF NOT EXISTS drawing_sets (
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id),
    name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
    author_id INTEGER NOT NULL REFERENCES members(id), checker_id INTEGER REFERENCES members(id),
    reviewer_id INTEGER REFERENCES members(id), approver_id INTEGER REFERENCES members(id),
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
    author_id INTEGER NOT NULL REFERENCES members(id), checker_id INTEGER REFERENCES members(id),
    reviewer_id INTEGER REFERENCES members(id), approver_id INTEGER REFERENCES members(id),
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
    except BaseException:
        db.rollback()
        raise
    finally:
        db.close()


def initialize(path, demo):
    import wbs
    with closing(sqlite3.connect(path, timeout=10)) as db:
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta'").fetchone():
            mode=db.execute("SELECT value FROM meta WHERE key='mode'").fetchone()
            require(not mode or mode[0]==('demo' if demo else 'private'), '演示数据库和正式数据库必须分开。')
        db.execute('PRAGMA journal_mode = WAL')
        db.executescript(SCHEMA)
        migrate(db)
        db.executescript(wbs.SCHEMA)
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
                if not db.execute('SELECT 1 FROM members LIMIT 1').fetchone():
                    seed(db)
                db.execute("INSERT OR REPLACE INTO meta VALUES ('seed_version',?)", (DEMO_SEED_VERSION,))
            backfill_demo_progress(db)
        ensure_default_drawing_types(db)


def ensure_member_discipline(db):
    if 'discipline' not in {r[1] for r in db.execute('PRAGMA table_info(members)')}:
        db.execute("ALTER TABLE members ADD COLUMN discipline TEXT NOT NULL DEFAULT ''")
        db.executemany('UPDATE members SET discipline=? WHERE id=?',
                       [(team_discipline(team), mid) for mid, team in db.execute('SELECT id,team FROM members')])


def migrate_optional_reviewers(db):
    tables = [table for table in ('drawing_sets','drawings') if any(
        col[1] in ('checker_id','reviewer_id') and col[3] for col in db.execute(f'PRAGMA table_info({table})'))]
    if not tables:
        return
    db.execute('PRAGMA foreign_keys=OFF')
    db.execute('PRAGMA legacy_alter_table=ON')
    try:
        db.execute('BEGIN IMMEDIATE')
        for table in tables:
            ddl = db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()[0]
            replacement = table+'_route_new'
            body = re.sub(r'\b(checker_id|reviewer_id)\s+INTEGER\s+NOT\s+NULL', r'\1 INTEGER', ddl[ddl.index('('):],flags=re.I)
            deps = db.execute("SELECT sql FROM sqlite_master WHERE tbl_name=? AND type IN ('index','trigger') AND sql IS NOT NULL",(table,)).fetchall()
            db.execute(f'CREATE TABLE {replacement} '+body)
            db.execute(f'INSERT INTO {replacement} SELECT * FROM {table}')
            db.execute(f'DROP TABLE {table}')
            db.execute(f'ALTER TABLE {replacement} RENAME TO {table}')
            for (sql,) in deps:
                db.execute(sql)
        require(not db.execute('PRAGMA foreign_key_check').fetchone(),'审签岗位迁移发现无效的记录关联。')
        db.commit()
    except BaseException:
        db.rollback()
        raise
    finally:
        db.execute('PRAGMA legacy_alter_table=OFF')
        db.execute('PRAGMA foreign_keys=ON')


def migrate_project_file_reviews(db):
    """Add approval stages without losing existing file-review history."""
    columns = {row[1] for row in db.execute('PRAGMA table_info(project_file_reviews)')}
    ddl = db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='project_file_reviews'").fetchone()
    if not ddl or ({'checker_id','checked_at','reviewed_at','approver_id','approved_at'} <= columns
                   and "'approving'" in (ddl[0] or '')):
        return
    for view in ('project_card_versions','project_card_signoffs'):
        db.execute(f'DROP VIEW IF EXISTS {view}')
    db.execute('PRAGMA foreign_keys=OFF')
    db.execute('PRAGMA legacy_alter_table=ON')
    try:
        db.execute('''CREATE TABLE project_file_reviews_new (
            file_id INTEGER NOT NULL, version INTEGER NOT NULL,
            checker_id INTEGER REFERENCES members(id), checked_at TEXT,
            reviewer_id INTEGER NOT NULL REFERENCES members(id), reviewed_at TEXT,
            approver_id INTEGER REFERENCES members(id), approved_at TEXT,
            drawing_id INTEGER REFERENCES drawings(id), drawing_version INTEGER,
            status TEXT NOT NULL CHECK(status IN ('reviewing','approving','completed','returned')),
            submitted_at TEXT NOT NULL, decided_at TEXT, note TEXT NOT NULL DEFAULT '',
            PRIMARY KEY(file_id,version), UNIQUE(drawing_id,drawing_version),
            FOREIGN KEY(file_id,version) REFERENCES project_file_versions(file_id,version))''')

        def expression(name, fallback='NULL'):
            return name if name in columns else fallback

        reviewed = expression('reviewed_at', "CASE WHEN status='completed' THEN decided_at END")
        db.execute(f'''INSERT INTO project_file_reviews_new
            (file_id,version,checker_id,checked_at,reviewer_id,reviewed_at,approver_id,approved_at,
             drawing_id,drawing_version,status,submitted_at,decided_at,note)
            SELECT file_id,version,{expression('checker_id')},{expression('checked_at')},reviewer_id,{reviewed},
                   {expression('approver_id')},{expression('approved_at')},drawing_id,drawing_version,
                   status,submitted_at,decided_at,note FROM project_file_reviews''')
        db.execute('DROP TABLE project_file_reviews')
        db.execute('ALTER TABLE project_file_reviews_new RENAME TO project_file_reviews')
        require(not db.execute('PRAGMA foreign_key_check').fetchone(),'项目文件审核记录迁移失败。')
    finally:
        db.execute('PRAGMA legacy_alter_table=OFF')
        db.execute('PRAGMA foreign_keys=ON')


def migrate_design_phases(db):
    if 'category' in {r[1] for r in db.execute('PRAGMA table_info(project_file_groups)')}:
        return
    db.commit()
    db.execute('PRAGMA foreign_keys=OFF')
    db.execute('PRAGMA legacy_alter_table=ON')
    try:
        db.execute('BEGIN IMMEDIATE')
        for table, columns in [
            ('project_file_groups','id,project_id,owner_id,name'),
            ('project_files','id,project_id,owner_id,category,group_id,name,version')
        ]:
            ddl = SCHEMA.split(f'CREATE TABLE IF NOT EXISTS {table} (',1)[1].split(');',1)[0]
            db.execute(f'CREATE TABLE {table}_new ('+ddl+')')
            db.execute(f'INSERT INTO {table}_new ({columns}) SELECT {columns} FROM {table}')
            db.execute(f'DROP TABLE {table}')
            db.execute(f'ALTER TABLE {table}_new RENAME TO {table}')
        db.execute('CREATE UNIQUE INDEX project_file_identity ON project_files(project_id,owner_id,category,IFNULL(group_id,0),name)')
        require(not db.execute('PRAGMA foreign_key_check').fetchone(),'设计阶段迁移发现无效文件关联。')
        db.commit()
    except BaseException:
        db.rollback()
        raise
    finally:
        db.execute('PRAGMA legacy_alter_table=OFF')
        db.execute('PRAGMA foreign_keys=ON')


def migrate_personal_task_status(db):
    """Version 60: a personal task can be "not started". SQLite cannot change a CHECK, so the table is rebuilt and every row copied as it is."""
    schema = db.execute("SELECT sql FROM sqlite_master WHERE name='personal_tasks' AND type='table'").fetchone()
    if not schema or "'pending'" in schema[0]:
        return
    db.execute('SAVEPOINT personal_task_status')
    try:
        db.execute('ALTER TABLE personal_tasks RENAME TO personal_tasks_legacy')
        db.execute("""CREATE TABLE personal_tasks (
            id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES members(id),
            title TEXT NOT NULL, description TEXT NOT NULL, due_at TEXT NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('pending','progress','done')), updated_at TEXT NOT NULL,
            progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100))""")
        db.execute("""INSERT INTO personal_tasks(id,owner_id,title,description,due_at,status,updated_at,progress)
                      SELECT id,owner_id,title,description,due_at,status,updated_at,progress FROM personal_tasks_legacy""")
        db.execute('DROP TABLE personal_tasks_legacy')
        db.execute('CREATE INDEX IF NOT EXISTS personal_by_owner ON personal_tasks(owner_id,status,due_at)')
    except BaseException:
        db.execute('ROLLBACK TO personal_task_status')
        raise
    finally:
        db.execute('RELEASE personal_task_status')


def migrate(db):
    """Additive migrations so an existing database keeps its records."""
    ensure_member_roles(db)
    migrate_optional_reviewers(db)
    ensure_member_discipline(db)
    migrate_project_file_reviews(db)
    migrate_design_phases(db)
    additions = {
        'members': [('active', 'INTEGER NOT NULL DEFAULT 1'), ('pet_slug', "TEXT NOT NULL DEFAULT ''"),
                    ('pet_size', 'INTEGER NOT NULL DEFAULT 100'), ('overview_prefs', "TEXT NOT NULL DEFAULT '{}'")],
        'projects': [('progress', 'INTEGER NOT NULL DEFAULT 0'), ('due_at', "TEXT NOT NULL DEFAULT ''"),
                     *[(key, 'INTEGER REFERENCES members(id)') for key in ('reviewer_id','approver_id','stamper_id')]],
        'drawing_sets': [('revision', 'INTEGER NOT NULL DEFAULT 1')],
        'drawing_signatures': [('seal_key', 'TEXT'), ('ink_key','TEXT'), ('ink_boxes','TEXT')],
        'drawing_bundles': [('revision', 'INTEGER')],
        'tasks': [('received_at', 'TEXT'), ('progress', 'INTEGER NOT NULL DEFAULT 0')],
        'personal_tasks': [('progress', 'INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100)')],
        'dispatch_requests': [('acknowledged_at', 'TEXT'), ('initial_status', "TEXT NOT NULL DEFAULT 'progress'")],
        # One note per review stage; `note` stays the latest one. NULL means the stage has not decided.
        'project_file_reviews': [('checker_note', 'TEXT'), ('reviewer_note', 'TEXT'), ('approver_note', 'TEXT')],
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
    # Records from before the per-stage columns hold one note, written by whoever decided last. File it under
    # that stage once; rows written since then always have a stage note, so this never touches them again.
    db.execute("""UPDATE project_file_reviews SET
        checker_note=CASE WHEN (status='reviewing' AND checked_at IS NOT NULL)
            OR (status='returned' AND reviewed_at IS NULL AND checked_at IS NULL AND checker_id IS NOT NULL) THEN note END,
        reviewer_note=CASE WHEN status='approving' OR (status='completed' AND approved_at IS NULL)
            OR (status='returned' AND reviewed_at IS NULL AND (checked_at IS NOT NULL OR checker_id IS NULL)) THEN note END,
        approver_note=CASE WHEN (status='completed' AND approved_at IS NOT NULL)
            OR (status='returned' AND reviewed_at IS NOT NULL) THEN note END
        WHERE drawing_id IS NULL AND note<>'' AND checker_note IS NULL AND reviewer_note IS NULL AND approver_note IS NULL""")
    # 项目只有「进行中 / 已关闭」两种状态，历史暂停记录并入进行中。
    db.execute("UPDATE projects SET status='active' WHERE status='on_hold'")
    # 截止时间只做到「日」：历史记录里的时分直接截掉，避免同一天被算成逾期。
    db.execute("UPDATE tasks SET due_at=substr(due_at,1,10) WHERE length(due_at)>10")
    db.execute("UPDATE tasks SET progress=100 WHERE status='done' AND progress<>100")
    migrate_personal_task_status(db)
    db.execute("UPDATE personal_tasks SET progress=100 WHERE status='done' AND progress<>100")
    db.executescript('''
        CREATE TABLE IF NOT EXISTS pet_skins(slug TEXT PRIMARY KEY,name TEXT NOT NULL,author TEXT NOT NULL,license TEXT NOT NULL,atlas BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS member_pets(member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            slug TEXT NOT NULL REFERENCES pet_skins(slug),PRIMARY KEY(member_id,slug));
        CREATE INDEX IF NOT EXISTS drawing_set_idx ON drawings(set_id,status);
        CREATE INDEX IF NOT EXISTS card_signoff_actor ON drawing_events(actor_id,drawing_id,version)
            WHERE action IN ('checked','reviewed','approved');
        CREATE INDEX IF NOT EXISTS card_signoff_checker ON project_file_reviews(checker_id)
            WHERE drawing_id IS NULL AND checked_at IS NOT NULL;
        CREATE INDEX IF NOT EXISTS card_signoff_reviewer ON project_file_reviews(reviewer_id)
            WHERE drawing_id IS NULL AND reviewed_at IS NOT NULL;
        CREATE INDEX IF NOT EXISTS card_signoff_approver ON project_file_reviews(approver_id)
            WHERE drawing_id IS NULL AND approved_at IS NOT NULL;
        CREATE VIEW IF NOT EXISTS project_card_signoffs AS
            SELECT f.project_id,f.owner_id,r.file_id,r.version,e.actor_id AS member_id
              FROM drawing_events e JOIN project_file_reviews r ON r.drawing_id=e.drawing_id AND r.drawing_version=e.version
              JOIN project_files f ON f.id=r.file_id WHERE e.action IN ('checked','reviewed','approved')
            UNION ALL
            SELECT f.project_id,f.owner_id,r.file_id,r.version,r.checker_id
              FROM project_file_reviews r JOIN project_files f ON f.id=r.file_id
              WHERE r.drawing_id IS NULL AND r.checked_at IS NOT NULL
            UNION ALL
            SELECT f.project_id,f.owner_id,r.file_id,r.version,r.reviewer_id
              FROM project_file_reviews r JOIN project_files f ON f.id=r.file_id
              WHERE r.drawing_id IS NULL AND r.reviewed_at IS NOT NULL
            UNION ALL
            SELECT f.project_id,f.owner_id,r.file_id,r.version,r.approver_id
              FROM project_file_reviews r JOIN project_files f ON f.id=r.file_id
              WHERE r.drawing_id IS NULL AND r.approved_at IS NOT NULL;
        DROP VIEW IF EXISTS project_card_versions;
        CREATE VIEW project_card_versions AS
            SELECT f.id,f.project_id,f.owner_id,f.category,f.group_id,f.version AS latest,v.version,v.filename,v.size,v.uploaded_at,
                   r.checker_id,r.reviewer_id,r.approver_id,r.drawing_id,r.drawing_version,r.note,r.submitted_at,r.decided_at,
                   r.checker_note,r.reviewer_note,r.approver_note,r.checked_at,r.reviewed_at,r.approved_at,
                   COALESCE(d.updated_at,r.decided_at,r.checked_at,r.submitted_at,v.uploaded_at) AS activity_at,
                   CASE WHEN r.file_id IS NULL THEN 'draft'
                        WHEN d.id IS NULL AND r.status='reviewing' AND r.checker_id IS NOT NULL AND r.checked_at IS NULL THEN 'checking'
                        WHEN d.id IS NULL THEN r.status
                        WHEN d.version<>r.drawing_version THEN 'returned'
                        WHEN d.status='stamped' AND d.stamp_provider='controlled' AND d.stamped_pdf IS NOT NULL THEN 'completed'
                        ELSE d.status END AS stage,
                   CASE WHEN d.id IS NULL AND r.status='reviewing' THEN
                        CASE WHEN r.checked_at IS NULL THEN COALESCE(r.checker_id,r.reviewer_id) ELSE r.reviewer_id END
                        WHEN d.id IS NULL AND r.status='approving' THEN r.approver_id
                        WHEN d.version=r.drawing_version THEN
                        CASE d.status WHEN 'checking' THEN d.checker_id WHEN 'reviewing' THEN d.reviewer_id
                             WHEN 'approving' THEN d.approver_id WHEN 'awaiting_stamp' THEN d.stamper_id END END AS handler_id
              FROM project_files f JOIN project_file_versions v ON f.id=v.file_id
              LEFT JOIN project_file_reviews r ON r.file_id=v.file_id AND r.version=v.version LEFT JOIN drawings d ON d.id=r.drawing_id;
        CREATE TABLE IF NOT EXISTS annotations(id INTEGER PRIMARY KEY, drawing_id INTEGER NOT NULL REFERENCES drawings(id),
            version INTEGER NOT NULL,page INTEGER NOT NULL,x REAL NOT NULL,y REAL NOT NULL,note TEXT NOT NULL,
            actor_id INTEGER NOT NULL REFERENCES members(id),created_at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS annotation_sheet ON annotations(drawing_id,version);
        CREATE TABLE IF NOT EXISTS drawing_markup_layers(
            drawing_id INTEGER NOT NULL REFERENCES drawings(id),version INTEGER NOT NULL,page INTEGER NOT NULL,
            stage TEXT NOT NULL,actor_id INTEGER NOT NULL REFERENCES members(id),revision INTEGER NOT NULL,
            marks TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(drawing_id,version,page,stage,actor_id));
        CREATE TABLE IF NOT EXISTS stamp_jobs(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS role_seals(digest TEXT PRIMARY KEY, png BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS member_signatures(member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
            digest TEXT NOT NULL REFERENCES role_seals(digest));
        CREATE TABLE IF NOT EXISTS replaced_signatures(drawing_id INTEGER,version INTEGER,role TEXT,member_id INTEGER,name TEXT,seal_key TEXT,signed_at TEXT,replaced_at TEXT);
        CREATE TABLE IF NOT EXISTS folder_uploads(set_id INTEGER PRIMARY KEY REFERENCES drawing_sets(id) ON DELETE CASCADE,
            token TEXT NOT NULL, expected TEXT NOT NULL, received TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS issues(id INTEGER PRIMARY KEY,drawing_id INTEGER REFERENCES drawings(id),
            set_id INTEGER REFERENCES drawing_sets(id),version INTEGER NOT NULL,recipient TEXT NOT NULL,copies INTEGER NOT NULL,
            digest TEXT NOT NULL,actor_id INTEGER NOT NULL REFERENCES members(id),created_at TEXT NOT NULL);
        CREATE TRIGGER IF NOT EXISTS package_add AFTER INSERT ON drawings WHEN NEW.set_id IS NOT NULL BEGIN
          UPDATE drawing_sets SET revision=revision+1 WHERE id=NEW.set_id; END;
        CREATE TRIGGER IF NOT EXISTS package_edit AFTER UPDATE OF version,code,title,description,set_id ON drawings BEGIN
          UPDATE drawing_sets SET revision=revision+1 WHERE id=NEW.set_id OR id=OLD.set_id; END;
        CREATE TRIGGER IF NOT EXISTS package_stage AFTER UPDATE OF status ON drawing_sets WHEN NEW.status!=OLD.status BEGIN
          UPDATE drawing_sets SET revision=revision+1 WHERE id=NEW.id; END;
    ''')


    for column in ('ink_key','ink_boxes'):
        if column not in {r[1] for r in db.execute('PRAGMA table_info(replaced_signatures)')}:
            db.execute(f'ALTER TABLE replaced_signatures ADD COLUMN {column} TEXT')
    db.execute("INSERT OR IGNORE INTO meta VALUES ('state_revision','1')")
    import plan_sheet
    db.executescript(plan_sheet.SCHEMA)
    import plan_miles; db.executescript(plan_miles.SCHEMA)
    import task_extras; db.executescript(task_extras.SCHEMA)
    if not db.execute("SELECT 1 FROM meta WHERE key='controlled_migration'").fetchone():
        db.execute('CREATE TABLE IF NOT EXISTS prior_seals(drawing_id INTEGER,version INTEGER,reference TEXT,provider TEXT,pdf BLOB, archived_at TEXT)')
        db.execute("INSERT INTO prior_seals SELECT id,version,stamp_reference,stamp_provider,stamped_pdf,? FROM drawings WHERE status='stamped' AND COALESCE(stamp_provider,'')<>'controlled'",(now(),))
        db.execute("UPDATE drawing_sets SET status='returned' WHERE id IN (SELECT d.set_id FROM drawings d JOIN prior_seals s ON s.drawing_id=d.id)")
        db.execute("UPDATE drawings SET status='returned',stamped_pdf=NULL,stamp_provider=NULL WHERE id IN(SELECT drawing_id FROM prior_seals) OR set_id IN(SELECT set_id FROM drawings WHERE id IN(SELECT drawing_id FROM prior_seals))")
        db.execute("INSERT INTO meta VALUES ('controlled_migration','1')")
    for table in ('projects','tasks','personal_tasks','members','drawing_sets','drawings','drawing_versions','drawing_signatures','dispatch_requests','project_files','project_file_groups','project_file_reviews','project_dfmea_waivers','project_step_schedules'):
        for action in ('INSERT','UPDATE','DELETE'):
            db.execute(f"CREATE TRIGGER IF NOT EXISTS rev_{table}_{action} AFTER {action} ON {table} BEGIN UPDATE meta SET value=CAST(value AS INTEGER)+1 WHERE key='state_revision'; END")


def state_revision(db,user):
    counter = db.execute("SELECT value FROM meta WHERE key='state_revision'").fetchone()[0]
    return f"p4.{user['id']}.{counter}.{now()[:10]}"


def ensure_member_roles(db):
    """Extend the role check atomically before serving a legacy database."""
    row = db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='members'").fetchone()
    if not row or "'developer'" in (row[0] or ''):
        return
    db.execute('PRAGMA foreign_keys = OFF')
    db.execute('PRAGMA legacy_alter_table = ON')
    try:
        db.execute('BEGIN IMMEDIATE')
        if 'active' not in {column[1] for column in db.execute('PRAGMA table_info(members)')}:
            db.execute('ALTER TABLE members ADD COLUMN active INTEGER NOT NULL DEFAULT 1')
        dependent_sql = db.execute("SELECT sql FROM sqlite_master WHERE tbl_name='members' AND type IN ('index','trigger') AND sql IS NOT NULL").fetchall()
        db.execute('''CREATE TABLE members_v2 (
            id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
            name TEXT NOT NULL, password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('developer','owner','admin','lead','member')),
            team TEXT NOT NULL, manager_id INTEGER REFERENCES members(id),
            active INTEGER NOT NULL DEFAULT 1
        )''')
        db.execute('''INSERT INTO members_v2(id,username,name,password_hash,role,team,manager_id,active)
                      SELECT id,username,name,password_hash,role,team,manager_id,active FROM members''')
        db.execute('DROP TABLE members')
        db.execute('ALTER TABLE members_v2 RENAME TO members')
        for (ddl,) in dependent_sql:
            db.execute(ddl)
        require(not db.execute('PRAGMA foreign_key_check').fetchone(), '成员目录迁移时发现无效关联。')
        db.commit()
    except BaseException:
        db.rollback()
        raise
    finally:
        db.execute('PRAGMA legacy_alter_table = OFF')
        db.execute('PRAGMA foreign_keys = ON')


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


def manages(user):
    """一级管理员及以上：能看全员、建项目、改成员。"""
    return user['role'] in ('admin', 'owner')


def admin(user):
    require(manages(user), '只有一级管理员可以执行此操作。', 403)


def manages_directory(user):
    return manages(user) or user['role'] == 'developer'


def directory_admin(user):
    require(manages_directory(user), '需要成员目录管理权限。', 403)


def manages_admin_roles(user):
    return user['role'] in ('developer', 'owner')


def public_member(user, with_account=False):
    result = {key: user[key] for key in ('id','name','role','team','manager_id','discipline')}
    result['category'] = directory_category(user)
    result['active'] = user['active'] if 'active' in user.keys() else 1
    # 免密码阶段不存在「待开通」：只要能选到人就能进。
    hashed = user['password_hash'] if 'password_hash' in user.keys() else ''
    result['pending'] = 0 if PASSWORDLESS or (hashed and ':' in hashed) else 1
    if with_account:
        result['username'] = user['username']
    return result


# 超级管理员、一级管理员排在最前，其余按入职顺序。
ROLE_ORDER = "CASE role WHEN 'developer' THEN -1 WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'lead' THEN 2 ELSE 3 END"


def catalog(db, with_accounts=False, active_only=False):
    sql = 'SELECT * FROM members' + (' WHERE active=1' if active_only else '') + ' ORDER BY ' + ROLE_ORDER + ', id'
    return [public_member(r, with_accounts) for r in rows(db, sql)]


SUBTREE_SQL = '''WITH RECURSIVE branch(id) AS (
    SELECT :uid UNION SELECT m.id FROM members m JOIN branch b ON m.manager_id=b.id
) SELECT id FROM branch'''


def subtree_ids(db, root_id):
    """自己 + 所有下级（含间接下属）。"""
    return [r[0] for r in db.execute(SUBTREE_SQL, {'uid': root_id})]


def directory_personal_scope_sql(user):
    if user['role'] == 'owner':
        return 'SELECT id FROM members'
    if user['role'] in ('admin', 'lead'):
        return SUBTREE_SQL
    return 'SELECT NULL WHERE 0'


def org_tree(db, user):
    """组织架构：管理员看全部，组长看自己这一支，成员只看自己。

    每人带上手头的活儿，用来判断「下面的人现在忙不忙」。
    """
    people = rows(db, 'SELECT * FROM members ORDER BY ' + ROLE_ORDER + ', id')
    if manages_directory(user):
        visible = [r['id'] for r in people]
    elif user['role'] == 'lead':
        visible = subtree_ids(db, user['id'])
    else:
        visible = [user['id']]
    scope = set(visible)
    today = datetime.now().date().isoformat()
    stat = {}
    for row in db.execute(f'''WITH workload AS (
                                 SELECT assignee_id,status,due_at,0 AS personal FROM tasks
                                 UNION ALL
                                 SELECT owner_id,status,due_at,1 FROM personal_tasks
                                 WHERE owner_id IN ({directory_personal_scope_sql(user)})
                             ) SELECT assignee_id,
                                    SUM(CASE WHEN status<>'done' THEN 1 ELSE 0 END) AS open_tasks,
                                    SUM(CASE WHEN personal=1 AND status<>'done' THEN 1 ELSE 0 END) AS open_personal_tasks,
                                    SUM(CASE WHEN status<>'done' AND due_at<>'' AND due_at<:today THEN 1 ELSE 0 END) AS late_tasks,
                                    SUM(CASE WHEN status='done' THEN 1 ELSE 0 END) AS done_tasks
                             FROM workload GROUP BY assignee_id''', {'today': today, 'uid': user['id']}):
        stat[row['assignee_id']] = dict(row)
    for row in db.execute("SELECT * FROM drawings WHERE status<>'stamped'"):
        owner = current_drawing_user(row)
        if owner is not None:
            slot = stat.setdefault(owner, {'open_tasks': 0, 'late_tasks': 0, 'done_tasks': 0})
            slot['open_drawings'] = slot.get('open_drawings', 0) + 1
    project_of = {}
    for row in db.execute('SELECT DISTINCT assignee_id, project_id FROM tasks'):
        project_of.setdefault(row['assignee_id'], set()).add(row['project_id'])
    nodes = []
    for person in people:
        if person['id'] not in scope:
            continue
        counts = stat.get(person['id'], {})
        nodes.append({**public_member(person), 'manager_id': person['manager_id'],
                      'open_tasks': counts.get('open_tasks', 0),
                      'open_personal_tasks': counts.get('open_personal_tasks', 0),
                      'late_tasks': counts.get('late_tasks', 0),
                      'done_tasks': counts.get('done_tasks', 0),
                      'open_drawings': counts.get('open_drawings', 0),
                      'projects': len(project_of.get(person['id'], ()))})
    return {'scope': 'all' if manages_directory(user) else 'subtree',
            'self_id': user['id'], 'nodes': nodes}


def delete_member(db, user, member_id):
    """删除成员：有历史记录就只停用，保证旧任务/图纸的签字人还找得到名字。"""
    directory_admin(user)
    member = one(db, 'members', member_id)
    require(member_id != user['id'], '不能删除当前登录的账号。', 409)
    require(member['role'] not in ('owner', 'developer'), '超级管理员和开发者账号受保护。', 409)
    if member['role'] == 'admin':
        require(manages_admin_roles(user), '需要管理员授权权限。', 403)
        left = db.execute("SELECT COUNT(*) FROM members WHERE role='admin' AND active=1 AND id<>?",
                          (member_id,)).fetchone()[0]
        require(left or user['role'] == 'developer', '至少要保留一个一级管理员。', 409)
    used = db.execute('''SELECT 1 FROM tasks WHERE assignee_id=? OR created_by=?
        UNION ALL SELECT 1 FROM drawings
              WHERE author_id=? OR checker_id=? OR reviewer_id=? OR approver_id=? OR stamper_id=?
        UNION ALL SELECT 1 FROM projects WHERE created_by=?
        UNION ALL SELECT 1 FROM personal_tasks WHERE owner_id=? LIMIT 1''', (member_id,) * 9).fetchone()
    db.execute('DELETE FROM sessions WHERE user_id=?', (member_id,))
    db.execute('UPDATE members SET manager_id=NULL WHERE manager_id=?', (member_id,))
    if used or db.execute('SELECT 1 FROM dispatch_requests WHERE ? IN (assignee_id,requester_id,approver_id,cc_id) LIMIT 1', (member_id,)).fetchone():
        db.execute('UPDATE members SET active=0, manager_id=NULL WHERE id=?', (member_id,))
        return {'ok': True, 'deleted': False, 'name': member['name']}
    db.execute('DELETE FROM members WHERE id=?', (member_id,))
    return {'ok': True, 'deleted': True, 'name': member['name']}


def update_member(db, user, member_id, data):
    """Edit directory fields and business roles, preserving active approval routes."""
    directory_admin(user)
    member = one(db, 'members', member_id)
    require(member['role'] != 'developer', '开发者账号受保护。', 403)
    if member['role'] in ('admin', 'owner') and member_id != user['id']:
        require(manages_admin_roles(user), '需要管理员授权权限。', 403)
    sets, params = [], []

    if 'name' in data:
        sets.append('name=?')
        params.append(text(data, 'name', '姓名', 40, True))
    if 'role' in data:
        developer = user['role'] == 'developer'
        require(member['role'] != 'owner' or developer, '超级管理员的角色只能由开发者修改。', 409)
        role = choice(data, 'role', '角色', ('owner', *ASSIGNABLE_ROLES) if developer else ASSIGNABLE_ROLES)
        if role == 'owner':
            require(not db.execute("SELECT 1 FROM members WHERE role='owner' AND id<>?", (member_id,)).fetchone(), '已有超级管理员，请先调整原任人员的角色。', 409)
            require(data.get('active', member['active']) in (1, True, '1', 'true', 'True'), '超级管理员必须在职。', 409)
        if member['role'] == 'owner' and role != 'owner':
            pending = db.execute('''SELECT 1 FROM projects WHERE approver_id=? AND status='active'
                UNION ALL SELECT 1 FROM drawings WHERE approver_id=? AND status NOT IN ('stamped','awaiting_stamp')
                UNION ALL SELECT 1 FROM drawing_sets WHERE approver_id=? AND status NOT IN ('stamped','awaiting_stamp') LIMIT 1''', (member_id,)*3).fetchone()
            require(not pending, '此人仍负责在办项目或图纸批准，暂不能更换角色。', 409)
        if member_id == user['id']:
            require(role == member['role'], '不能修改自己的角色。', 409)
        if role == 'admin':
            require(manages_admin_roles(user), '需要管理员授权权限。', 403)
        if member['role'] == 'admin' and role != 'admin' and not developer:
            left = db.execute("SELECT COUNT(*) FROM members WHERE role='admin' AND active=1 AND id<>?",
                              (member_id,)).fetchone()[0]
            require(left, '至少要保留一个一级管理员。', 409)
        sets.append('role=?')
        params.append(role)
    if 'team' in data:
        sets.append('team=?')
        params.append(text(data, 'team', '分组', 40, True))
    if 'discipline' in data:
        sets.append('discipline=?')
        params.append(choice(data, 'discipline', '设计专业', ('', *DESIGN_DISCIPLINES)))
    if 'manager_id' in data:
        manager = ident(data.get('manager_id'), '直属上级', optional=True)
        if manager is not None:
            require(manager != member_id, '不能把自己设成自己的上级。')
            require(manager not in subtree_ids(db, member_id), '直属上级不能是本人的下级。', 409)
            boss = one(db, 'members', manager)
            require(boss['role'] in ('owner', 'admin', 'lead') and boss['active'],
                    '直属上级必须是在职的一级或二级管理员。')
        sets.append('manager_id=?')
        params.append(manager)
    if 'active' in data:
        active = 1 if data.get('active') in (1, True, '1', 'true', 'True') else 0
        if not active:
            require(member_id != user['id'], '不能停用自己的账号。', 409)
            require(member['role'] != 'owner', '不能停用超级管理员。', 409)
            if member['role'] == 'admin' and user['role'] != 'developer':
                left = db.execute("SELECT COUNT(*) FROM members WHERE role='admin' AND active=1 AND id<>?",
                                  (member_id,)).fetchone()[0]
                require(left, '至少要保留一个在职的一级管理员。', 409)
            db.execute('DELETE FROM sessions WHERE user_id=?', (member_id,))
        sets.append('active=?')
        params.append(active)
    if 'password' in data:
        password = data.get('password')
        require(isinstance(password, str) and 10 <= len(password) <= 128, '密码长度须为 10–128 个字符。')
        sets.append('password_hash=?')
        params.append(password_hash(password))
        db.execute('DELETE FROM sessions WHERE user_id=?', (member_id,))

    require(sets, '没有需要修改的内容。')
    params.append(member_id)
    db.execute(f"UPDATE members SET {', '.join(sets)} WHERE id=?", params)
    return {'ok': True, 'id': member_id}


def change_password(db, user, data):
    """本人改密码：要验证旧密码。"""
    current = data.get('current')
    require(isinstance(current, str), '请填写当前密码。')
    stored = one(db, 'members', user['id'])['password_hash']
    require(secrets.compare_digest(password_hash(current, stored.split(':', 1)[0]), stored),
            '当前密码不正确。', 403)
    fresh = data.get('password')
    require(isinstance(fresh, str) and 10 <= len(fresh) <= 128, '新密码长度须为 10–128 个字符。')
    require(fresh != current, '新密码不能和当前密码一样。')
    db.execute('UPDATE members SET password_hash=? WHERE id=?',
               (password_hash(fresh), user['id']))
    db.execute('DELETE FROM sessions WHERE user_id=?', (user['id'],))
    return {'ok': True}


def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac('sha256', password.encode(), bytes.fromhex(salt), 310000).hex()
    return f'{salt}:{digest}'


def authenticate(db, username, password=None):
    """登录校验。

    测试阶段（``PASSWORDLESS``）只看账号：填账号或姓名都能进，不校验密码，
    这样主任工程师拿到名单就能直接进去试功能。上线前把 ``PASSWORDLESS``
    改成 False，并给每个人设一次密码，就恢复原来的密码登录。
    """
    require(isinstance(username, str) and 0 < len(username.strip()) <= 40,
            '请填写账号或姓名。', 401)
    key = username.strip()
    user = db.execute('SELECT * FROM members WHERE username=?', (key,)).fetchone()
    if user is None:
        # 测试时记不住英文账号的人可以直接填姓名；重名的不猜，避免进错身份。
        found = db.execute('SELECT * FROM members WHERE name=?', (key,)).fetchall()
        user = found[0] if len(found) == 1 else None
    require(user is not None, '找不到这个账号或姓名。', 401)
    require(user['active'], '这个账号已停用，请联系一级管理员。', 403)
    if PASSWORDLESS:
        return dict(user)
    require(isinstance(password, str) and len(password) <= 128, '请填写密码。', 401)
    # 没设密码（待开通）的账号用不可校验的哨兵值，别让 fromhex 抛异常。
    stored = user['password_hash'] if user['password_hash'] and ':' in user['password_hash'] else '0' * 32 + ':' + '0' * 64
    match = secrets.compare_digest(password_hash(password, stored.split(':', 1)[0]), stored)
    require(match and user['password_hash'], '账号或密码错误。', 401)
    return dict(user)


def create_member(db, data, user=None):
    """新增成员。user 为空只在本机初始化首个超管时用（bootstrap）。"""
    username = text(data, 'username', '账号', 32, True)
    require(re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_.-]{1,31}', username), '账号须为 2–32 位字母、数字、点、下划线或连字符。')
    password = data.get('password')
    if password or not PASSWORDLESS:
        require(isinstance(password, str) and 10 <= len(password) <= 128, '密码长度须为 10–128 个字符。')
    name = text(data, 'name', '姓名', 40, True)
    team = text(data, 'team', '专业或部门', 40, True)
    discipline = choice(data, 'discipline', '设计专业', ('', *DESIGN_DISCIPLINES)) if 'discipline' in data else team_discipline(team)
    if user is None:
        role = choice(data, 'role', '角色', ROLES)
    else:
        directory_admin(user)
        role = choice(data, 'role', '角色', ASSIGNABLE_ROLES)
        if role == 'admin':
            require(manages_admin_roles(user), '需要管理员授权权限。', 403)
    if user is not None and role == 'member' and 'discipline' in data:
        require(discipline, '请为新成员选择设计专业。')
    manager = ident(data.get('manager_id'), '组长', optional=True)
    if manager:
        leader = one(db, 'members', manager)
        require(role == 'member' and leader['role'] == 'lead' and leader['team'] == team, '只能给成员指定同组的二级管理员当上级。')
    require(not db.execute('SELECT 1 FROM members WHERE username=?', (username,)).fetchone(), '此账号已存在。', 409)
    return db.execute('INSERT INTO members(username,name,team,role,manager_id,discipline,password_hash) VALUES (?,?,?,?,?,?,?)',
                      (username, name, team, role, manager, discipline,
                       password_hash(password) if password else NOT_OPEN)).lastrowid


def session_user(db, token):
    if not token or not re.fullmatch(r'[A-Za-z0-9_-]{43}', token):
        return None
    user = db.execute('''SELECT m.* FROM sessions s JOIN members m ON m.id=s.user_id
                         WHERE m.active=1 AND s.token_hash=? AND s.expires_at>?''', (hashlib.sha256(token.encode()).hexdigest(), now())).fetchone()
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


def project_scope_sql(user, card_access=False):
    if user['role'] == 'owner':
        return 'SELECT id FROM projects'
    scope = '''SELECT id FROM projects WHERE :uid IN (created_by,reviewer_id,approver_id,stamper_id)
              UNION SELECT project_id FROM tasks WHERE :uid IN (assignee_id,created_by)
              UNION SELECT project_id FROM drawings WHERE :uid IN (author_id,checker_id,reviewer_id,approver_id,stamper_id)
              UNION SELECT project_id FROM drawing_sets WHERE :uid IN (author_id,checker_id,reviewer_id,approver_id,stamper_id)
              UNION SELECT f.project_id FROM project_file_reviews r JOIN project_files f ON f.id=r.file_id
                    WHERE r.drawing_id IS NULL AND r.status IN ('reviewing','approving')
                    AND :uid=CASE WHEN r.status='approving' THEN r.approver_id
                                  WHEN r.checked_at IS NULL THEN COALESCE(r.checker_id,r.reviewer_id)
                                  ELSE r.reviewer_id END'''
    if card_access:
        scope += ''' UNION SELECT project_id FROM project_card_signoffs WHERE member_id=:uid
                     UNION SELECT f.project_id FROM project_file_reviews r JOIN project_files f ON f.id=r.file_id
                           WHERE r.drawing_id IS NULL AND r.status IN ('reviewing','approving')
                             AND :uid IN (r.reviewer_id,r.approver_id)'''
    return scope


def can_view_project(db, user, project_id, card_access=False):
    return db.execute(f'SELECT :pid IN ({project_scope_sql(user,card_access)})',
                      {'uid':user['id'], 'pid':project_id}).fetchone()[0] == 1


def open_project(db, project_id):
    project = one(db, 'projects', project_id)
    require(project['status'] != 'closed', '项目已归档，不可修改。', 409)
    return project


def save_project(db, user, data, project_id=None):
    admin(user)
    if project_id is not None:
        require(can_view_project(db, user, project_id), '记录不存在或不可访问。', 404)
    code = text(data, 'code', '项目编号', 40, True)
    name = text(data, 'name', '项目名称', 120, True)
    description = text(data, 'description', '项目说明', 4000)
    status = choice(data, 'status', '项目状态', PROJECT_STATES)
    duplicate = db.execute('SELECT 1 FROM projects WHERE code=? AND id<>?', (code, project_id or 0)).fetchone()
    require(not duplicate, '项目编号已存在。', 409)
    t = now()
    old = one(db, 'projects', project_id) if project_id else {}
    due = text(data, 'due_at', '项目截止日期', 10, default=old.get('due_at',''))
    if due:
        validate_deadline(due)
    route = {key: ident(data.get(key, old.get(key)), key, optional=True) for key in ROUTE}
    if any(route.values()):
        check_route(db, route)
    if old and any(old[k] != route[k] for k in ('approver_id','stamper_id')):
        check_route(db,route)
        require(not db.execute("SELECT 1 FROM drawings d JOIN drawing_sets s ON d.set_id=s.id WHERE s.project_id=? AND s.status<>'stamped' AND d.status='stamped' LIMIT 1",(project_id,)).fetchone(),'部分盖章的包需先完成，再更换岗位。',409)
        for d in rows(db, "SELECT id,version,author_id,checker_id,reviewer_id FROM drawings WHERE project_id=? AND status<>'stamped'", (project_id,)):
            people = [v for v in (d['author_id'],d['checker_id'],d['reviewer_id'],route['approver_id'],route['stamper_id']) if v]
            require(len(set(people))==len(people),'新岗位与图纸已有岗位重复。',409)
            archive_review_signatures(db,d['id'],d['version'])
        for table in ('drawings','drawing_sets'):
            db.execute(f"UPDATE {table} SET approver_id=?,stamper_id=?,status=CASE WHEN status IN ('draft','returned') THEN status WHEN checker_id IS NULL THEN 'reviewing' ELSE 'checking' END,updated_at=? WHERE project_id=? AND status<>'stamped'", (route['approver_id'],route['stamper_id'],t,project_id))
        db.execute("UPDATE drawing_sets SET revision=revision+1 WHERE project_id=? AND status<>'stamped'",(project_id,))
    if project_id:
        one(db, 'projects', project_id)
        if status == 'closed':
            require(not db.execute("SELECT 1 FROM project_card_versions WHERE project_id=? AND handler_id IS NOT NULL LIMIT 1",(project_id,)).fetchone(),'请先处理完项目文件审核，再归档。',409)
            require(not db.execute("SELECT 1 FROM dispatch_requests WHERE project_id=? AND status='pending' LIMIT 1", (project_id,)).fetchone(), '项目还有待处理的跨组派工申请。', 409)
            unfinished = db.execute('''SELECT 1 FROM tasks WHERE project_id=? AND status<>'done'
                 UNION ALL SELECT 1 FROM drawings WHERE project_id=? AND status<>'stamped' LIMIT 1''',
                 (project_id, project_id)).fetchone()
            require(not unfinished, '请先处理完该项目的任务和图纸，再归档。', 409)
        # 客户信息不再是项目字段，顺带清掉历史库里的旧值。
        db.execute("UPDATE projects SET code=?,name=?,description=?,status=?,client='',updated_at=? WHERE id=?",
                   (code, name, description, status, t, project_id))
    else:
        project_id = db.execute('INSERT INTO projects(code,name,description,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
                          (code, name, description, status, user['id'], t, t)).lastrowid
    db.execute('UPDATE projects SET reviewer_id=?,approver_id=?,stamper_id=?,due_at=? WHERE id=?',(*route.values(),due,project_id))
    return project_id


ROUTE = ('reviewer_id','approver_id','stamper_id')


def check_route(db, route):
    require(all(route.get(k) for k in ROUTE), '请管理员在项目中设置总负责人、批准人和内勤盖章人。',409)
    people = [one(db,'members',route[k]) for k in ROUTE]
    require(all(p['active'] for p in people) and len({p['id'] for p in people}) == 3, '项目岗位须由三位不同的在职人员担任。',409)
    require(people[1]['role']=='owner', '项目批准人须为超级管理员。',409)


def check_sheet_route(db, drawing):
    project = one(db,'projects',drawing['project_id'])
    require(all(drawing[k]==project[k] for k in ('approver_id','stamper_id')), '图纸批准或盖章岗位与项目不符。',409)
    check_route(db,drawing)
    people = [drawing[k] for k in ('author_id','checker_id',*ROUTE) if drawing[k] is not None]
    require(len(set(people))==len(people),'设计、标准化、审核、批准及内勤须由不同人员担任。')
    require(all(one(db,'members',uid)['active'] for uid in people),'所选人员已停用，请调整岗位。',409)


def selected_reviewers(data):
    reviewer = ident(data.get('reviewer_id'),'审核人')
    checker = ident(data.get('checker_id'),'标准化审核人',optional=True)
    enabled = data.get('standardize',checker is not None)
    require(type(enabled) is bool and enabled==(checker is not None),'请选择标准化审核人或关闭标准化。')
    require(checker!=reviewer,'标准化审核人与审核人须为不同人员。')
    return checker,reviewer


def draft_reviewers(db,project,author,data):
    check_route(db,project)
    if data.get('defer_review') is True:
        return None,None
    checker,reviewer=selected_reviewers({'reviewer_id':project['reviewer_id'],**data})
    check_sheet_route(db,dict(project_id=project['id'],author_id=author,checker_id=checker,
                              reviewer_id=reviewer,approver_id=project['approver_id'],stamper_id=project['stamper_id']))
    return checker,reviewer


def delete_project(db, user, project_id, data=None):
    """删掉建错的项目：连同它的任务、图纸、图纸包、协议数据一起清干净。

    删之前要求前端把项目编号原样抄一遍，避免手滑点掉整个项目。
    """
    admin(user)
    require(can_view_project(db, user, project_id), '记录不存在或不可访问。', 404)
    project = one(db, 'projects', project_id)
    confirm = text(data or {}, 'confirm', '项目编号', 40)
    require(not db.execute('SELECT 1 FROM project_files WHERE project_id=? LIMIT 1',(project_id,)).fetchone(),
            '项目已保存设计文件，请归档以保留文件及版本记录。',409)
    require(not db.execute('SELECT 1 FROM drawings WHERE project_id=? AND version>0 LIMIT 1',(project_id,)).fetchone(),'项目已存在提交记录，请归档以保留图纸与审签历史。',409)
    require(confirm.strip().upper() == project['code'].strip().upper(), '项目编号不一致，未删除。', 409)
    drawings = db.execute('SELECT id FROM drawings WHERE project_id=?', (project_id,)).fetchall()
    require(not db.execute("SELECT 1 FROM dispatch_requests WHERE project_id=? AND status='pending' LIMIT 1", (project_id,)).fetchone(), '请先处理该项目的跨组派工申请。', 409)
    db.execute('DELETE FROM dispatch_requests WHERE project_id=?', (project_id,))
    for row in drawings:
        db.execute('DELETE FROM drawing_signatures WHERE drawing_id=?', (row['id'],))
        db.execute('DELETE FROM drawing_events WHERE drawing_id=?', (row['id'],))
        db.execute('DELETE FROM drawing_versions WHERE drawing_id=?', (row['id'],))
    sets = db.execute('SELECT id FROM drawing_sets WHERE project_id=?', (project_id,)).fetchall()
    for row in sets:
        db.execute('DELETE FROM set_events WHERE set_id=?', (row['id'],))
        db.execute('DELETE FROM drawing_bundles WHERE set_id=?', (row['id'],))
    db.execute('DELETE FROM drawing_bundles WHERE project_id=?', (project_id,))
    db.execute('DELETE FROM drawings WHERE project_id=?', (project_id,))
    db.execute('DELETE FROM drawing_sets WHERE project_id=?', (project_id,))
    db.execute('DELETE FROM tasks WHERE project_id=? AND parent_id IS NOT NULL', (project_id,))
    db.execute('DELETE FROM tasks WHERE project_id=?', (project_id,))
    for table in ('agreement_data', 'agreement_files'):
        if db.execute('SELECT 1 FROM sqlite_master WHERE type=? AND name=?', ('table', table)).fetchone():
            db.execute(f'DELETE FROM {table} WHERE project_id=?', (project_id,))
    db.execute('DELETE FROM projects WHERE id=?', (project_id,))
    return {'ok': True, 'code': project['code'], 'name': project['name']}


def permissions_task(task, user, project):
    active = project['status'] != 'closed'
    owner = task['assignee_id'] == user['id']
    return {**task, 'can_delegate': active and task['status'] != 'done' and owner and user['role'] in ('lead','admin','owner'),
            'can_update': active and (manages(user) or owner)}


def dispatch_directory(db, user):
    if user['role'] not in ('owner', 'admin', 'lead') or not user['active']:
        return {}
    people = {p['id']: p for p in rows(db, 'SELECT id,role,team,manager_id FROM members WHERE active=1 ORDER BY id')}
    ancestors = {}
    for person in people.values():
        chain = []
        boss_id = person['manager_id']
        while boss_id in people and boss_id != person['id'] and boss_id not in chain:
            chain.append(boss_id)
            boss_id = people[boss_id]['manager_id']
        ancestors[person['id']] = chain
    cc_role = 'owner' if user['role'] == 'admin' else 'admin'
    cc_id = next((i for i in ancestors[user['id']] if people[i]['role'] == cc_role), None)
    eligible_cc = [i for i, p in people.items() if p['role'] == cc_role]
    if not cc_id and len(eligible_cc) == 1:
        cc_id = eligible_cc[0]
    routes = {}
    for i, p in people.items():
        # 不同管理分支可能共用同一个专业名称。
        cross = (user['role'] != 'owner' and i != user['id'] and
                 (p['team'] != user['team'] or user['id'] not in ancestors[i]))
        route = {'cross': cross}
        if cross:
            boss = people.get(p['manager_id'])
            route.update(approver_id=p['manager_id'], cc_id=cc_id)
            if not boss or boss['role'] not in ('owner','admin','lead'):
                route['blocked'] = '接收人的直属上级尚未配置或已停用'
            elif not eligible_cc:
                route['blocked'] = '尚无在职的' + ('超级管理员' if cc_role == 'owner' else '一级管理员') + '可接收抄送'
        routes[i] = route
    return routes


def insert_dispatched_task(db, project_id, parent_id, title, description, assignee, sender, due, status='progress'):
    t = now()
    task_id = db.execute('''INSERT INTO tasks(project_id,parent_id,title,description,assignee_id,created_by,due_at,status,created_at,updated_at)
                            VALUES (?,?,?,?,?,?,?,?,?,?)''',
                         (project_id, parent_id, title, description, assignee, sender, due, status, t, t)).lastrowid
    ensure_default_drawing_types(db, project_id, assignee)
    return task_id


MECHANICAL_DRAWING_TYPES = {
    'interface': ('GA图', '结构详图', '辅控详图', '接地线', '基础载荷图', '竣工文件'),
    'drawings': ('底座', '铺板', '门板', '装修', '顶盖', '附件'),
}


def ensure_default_drawing_types(db, project_id=None, owner_id=None):
    """Create mechanical drawing groups once per project and designer."""
    query = '''SELECT DISTINCT t.project_id,t.assignee_id
               FROM tasks t JOIN members m ON m.id=t.assignee_id
               WHERE m.discipline='机械设计' '''
    params = []
    if project_id is not None:
        query += 'AND t.project_id=? '
        params.append(project_id)
    if owner_id is not None:
        query += 'AND t.assignee_id=? '
        params.append(owner_id)
    for pid, owner in db.execute(query, params):
        for category, names in MECHANICAL_DRAWING_TYPES.items():
            setup = (pid, owner, category)
            if db.execute('SELECT 1 FROM project_drawing_type_setup WHERE project_id=? AND owner_id=? AND category=?', setup).fetchone():
                continue
            db.executemany('''INSERT OR IGNORE INTO project_file_groups(project_id,owner_id,category,name)
                              VALUES (?,?,?,?)''', [(pid, owner, category, name) for name in names])
            for name in names:
                group_id=db.execute('''SELECT id FROM project_file_groups
                                       WHERE project_id=? AND owner_id=? AND category=? AND name=?''',
                                    (pid,owner,category,name)).fetchone()[0]
                db.execute('INSERT OR IGNORE INTO project_drawing_type_defaults(group_id) VALUES (?)',(group_id,))
            db.execute('INSERT OR IGNORE INTO project_drawing_type_setup(project_id,owner_id,category) VALUES (?,?,?)', setup)


def dispatch_fields(data, *, wbs_assignment=False):
    title = text(data, 'title', '任务标题', 160, True)
    description = text(data, 'description', '任务内容', 4000)
    due = '' if wbs_assignment else text(data, 'due_at', '截止日期', 19, True)
    if not wbs_assignment:
        validate_deadline(due)
    return title, description, due


def validate_deadline(due):
    try:
        require(bool(re.fullmatch(r'\d{4}-\d{2}-\d{2}', due)), '请填写有效的截止日期。')
        datetime.strptime(due, '%Y-%m-%d')
    except ValueError as exc:
        raise Problem('请填写有效的截止日期。') from exc


def save_personal_task(db, user, data, item_id=None):
    require(set(data) <= {'title','description','due_at','status','progress'}, '临时任务仅限本人，不可指定项目或派发人员。')
    uid = user['id']
    require(one(db,'members',uid)['active'], '账号已停用。', 403)
    old = {}
    if item_id is not None:
        row = db.execute('SELECT * FROM personal_tasks WHERE owner_id=? AND id=?',(uid,item_id)).fetchone()
        require(row is not None, '临时任务不存在或不可访问。', 404)
        old = dict(row)
    fields = {**{'status':'pending'}, **old, **data}
    title = text(fields,'title','任务名称',120,True)
    description = text(fields,'description','任务说明',2000)
    due = text(fields,'due_at','截止日期',10)
    if due:
        validate_deadline(due)
    status = choice(fields,'status','任务状态',('pending','progress','done') if old else ('pending','progress'))
    progress = data.get('progress', 0 if old.get('status')=='done' and status!='done' else old.get('progress',0))
    require(type(progress) is int and 0 <= progress <= 100, '临时任务进度须为 0–100 的整数。')
    if status=='done' or progress==100:
        status,progress = 'done',100
    elif status=='pending' and progress and old.get('status','pending')=='pending':
        # Progress was entered on a task that had not started: it has started.
        status = 'progress'
    elif status=='pending':
        # Set back to "not started": the progress figure goes back to zero.
        progress = 0
    values = (title,description,due,status,progress,now(),uid)
    if old:
        db.execute('UPDATE personal_tasks SET title=?,description=?,due_at=?,status=?,progress=?,updated_at=? WHERE owner_id=? AND id=?',(*values,item_id))
        return item_id
    return db.execute('INSERT INTO personal_tasks(title,description,due_at,status,progress,updated_at,owner_id) VALUES (?,?,?,?,?,?,?)',values).lastrowid


def create_tasks(db, user, data, *, wbs_assignment=False):
    user = one(db, 'members', user['id'])
    require(user['active'] and user['role'] in ('owner','admin','lead'), '需要管理员派工权限。', 403)
    project_id = ident(data.get('project_id'), '项目')
    parent_id = ident(data.get('parent_id'), '上级任务', optional=True)
    project = open_project(db, project_id)
    initial_status = data.get('status', 'progress')
    require(initial_status in ('progress','pending'), '新任务的状态须为进行中或待开始。')
    parent = None
    if parent_id is None:
        # 一级管理员和组长都能自己新建任务往下派；普通成员不行。
        require(user['role'] in ('admin', 'lead', 'owner'), '只有管理员或组长可以新建任务。', 403)
        require(can_view_project(db, user, project_id), '记录不存在或不可访问。', 404)
    else:
        parent = one(db, 'tasks', parent_id)
        require(parent['project_id'] == project_id, '下派任务须与上级任务属于同一项目。')
        require(permissions_task(parent, user, project)['can_delegate'], '只有负责此任务的管理员可以下派未完成的任务。', 403)
    if 'assignments' in data:
        values = data['assignments']
        require('assignee_ids' not in data and isinstance(values, list) and 1 <= len(values) <= 100, '请填写 1–100 名负责人的任务。')
        jobs = {}
        for item in values:
            require(isinstance(item, dict), '每项任务须指定一位负责人。')
            assignee = ident(item.get('assignee_id'), '负责人')
            require(assignee not in jobs, '同次派发中每人只能填写一项任务。')
            jobs[assignee] = dispatch_fields(item)
    else:
        values = data.get('assignee_ids')
        require(isinstance(values, list) and 1 <= len(values) <= 100, '请选择 1–100 名负责人。')
        fields = dispatch_fields(data,wbs_assignment=wbs_assignment)
        jobs = {ident(value, '负责人'): fields for value in values}
    routes = dispatch_directory(db, user)
    ids, requests = [], []
    for assignee, (title, description, due) in jobs.items():
        require(assignee in routes, '负责人不存在或已停用。', 409)
        if parent:
            require(due <= parent['due_at'], '子任务截止日期不得晚于上级任务。')
        route = routes[assignee]
        if not route['cross']:
            ids.append(insert_dispatched_task(db, project_id, parent_id, title, description, assignee, user['id'], due, initial_status))
            continue
        require(not route.get('blocked'), route.get('blocked', ''), 409)
        cc = route['cc_id']
        if cc is None:
            cc = ident(data.get('cc_id'), '抄送管理员')
            copy = one(db, 'members', cc)
            require(copy['active'] and copy['role'] == ('admin' if user['role'] == 'lead' else 'owner'), '抄送管理员无效。', 409)
        requests.append(db.execute('''INSERT INTO dispatch_requests(project_id,parent_id,title,description,due_at,
            assignee_id,requester_id,approver_id,cc_id,created_at,initial_status) VALUES (?,?,?,?,?,?,?,?,?,?,?)''',
            (project_id,parent_id,title,description,due,assignee,user['id'],route['approver_id'],cc,now(),initial_status)).lastrowid)
    return {'id': ids[0] if ids else None, 'ids': ids, 'request_ids': requests}


def decide_dispatch(db, user, request_id, data):
    item = one(db, 'dispatch_requests', request_id)
    decision = choice(data, 'decision', '处理方式', ('approve','reject','cancel'))
    actor = one(db, 'members', user['id'])
    required_actor = item['requester_id'] if decision == 'cancel' else item['approver_id']
    require(actor['active'] and actor['id'] == required_actor, '无权处理此派工申请。', 403)
    require(item['status'] == 'pending', '此申请已处理，请刷新。', 409)
    note = text(data, 'note', '处理意见', 1000, mandatory=decision=='reject')
    task_id = None
    if decision == 'approve':
        sender = one(db, 'members', item['requester_id'])
        route = dispatch_directory(db, sender).get(item['assignee_id'], {})
        copy = one(db, 'members', item['cc_id'])
        require(route.get('cross') and not route.get('blocked') and route['approver_id'] == actor['id']
                and (route['cc_id'] is None or route['cc_id'] == copy['id']) and copy['active']
                and copy['role'] == ('admin' if sender['role']=='lead' else 'owner'), '人员或汇报关系已变更，请退回或撤回后重新派发。', 409)
        project = open_project(db, item['project_id'])
        require(can_view_project(db, sender, item['project_id']), '派发人已失去项目权限，请退回申请。',409)
        if item['parent_id']:
            parent = one(db, 'tasks', item['parent_id'])
            require(permissions_task(parent, sender, project)['can_delegate'] and item['due_at'] <= parent['due_at'], '上级任务已变更，请退回申请。',409)
        task_id = insert_dispatched_task(db, item['project_id'], item['parent_id'], item['title'], item['description'], item['assignee_id'], sender['id'], item['due_at'], item['initial_status'])
    status = {'approve':'approved','reject':'rejected','cancel':'cancelled'}[decision]
    db.execute('UPDATE dispatch_requests SET status=?,task_id=?,decided_at=?,note=? WHERE id=?', (status,task_id,now(),note,request_id))
    import wbs
    wbs.dispatch_decided(db,item,decision)
    return {'ok': True, 'task_id': task_id, 'status': status}


def acknowledge_dispatch(db, user, request_id):
    item = one(db, 'dispatch_requests', request_id)
    require(item['requester_id'] == user['id'], '仅发起人可确认退回消息。', 403)
    require(item['status'] == 'rejected', '只有已退回的派工申请需要确认。', 409)
    db.execute('UPDATE dispatch_requests SET acknowledged_at=? WHERE id=? AND acknowledged_at IS NULL',
               (now(), request_id))
    return {'ok': True}


def update_task(db, user, task_id, data):
    task = one(db, 'tasks', task_id)
    project = one(db, 'projects', task['project_id'])
    require(can_view_project(db, user, project['id']), '记录不存在或不可访问。', 404)
    require(permissions_task(task, user, project)['can_update'], '只能处理自己负责的任务。', 403)
    status = choice(data, 'status', '任务状态', TASK_STATES)
    if status == 'done':
        require(not db.execute("SELECT 1 FROM dispatch_requests WHERE parent_id=? AND status='pending' LIMIT 1", (task_id,)).fetchone(), '请先处理下派的跨组申请。', 409)
        require(not db.execute("SELECT 1 FROM tasks WHERE parent_id=? AND status<>'done'", (task_id,)).fetchone(),
                '请先完成该任务已下派的全部子任务。', 409)
    elif task['parent_id']:
        require(one(db, 'tasks', task['parent_id'])['status'] != 'done', '请先由组长或管理员重新打开上级任务。', 409)
    progress = data.get('progress', task['progress'] if task['status']=='progress' else 0) if status=='progress' else (100 if status=='done' else 0)
    require(type(progress) is int and 0 <= progress <= (99 if status=='progress' else 100), '进行中任务的进度应为 0–99 的整数。')
    db.execute('UPDATE tasks SET status=?,progress=?,updated_at=? WHERE id=?', (status, progress, now(), task_id))


def overview_preferences(member):
    prefs = json.loads(member['overview_prefs'])
    if not isinstance(prefs, dict):
        return {}
    if 'shortcuts' in prefs:
        prefs['shortcuts'] = [key for key in prefs['shortcuts'] if key in OVERVIEW_SHORTCUTS]
    if not isinstance(prefs.get('alarms', []), list):
        prefs['alarms'] = []
    return prefs


# Version 60: interface preferences (colour scheme, look, theme, chosen views) are stored as sent, within a size limit.
UI_PREF_LIMIT = 8000


def save_overview_prefs(db, user, data):
    prefs = overview_preferences(one(db, 'members', user['id']))
    require(set(data) in ({'shortcuts'}, {'weights'}, {'alarms'}, {'ui'}), '无效的概览设置。')
    if 'ui' in data:
        ui = data['ui']
        require(isinstance(ui, dict) and all(isinstance(k, str) and re.fullmatch(r'[A-Za-z][A-Za-z0-9_]{0,31}', k) for k in ui)
                and len(json.dumps(ui, ensure_ascii=False)) <= UI_PREF_LIMIT, '无效的界面设置。')
        prefs['ui'] = ui
    elif 'shortcuts' in data:
        items = data['shortcuts']
        require(isinstance(items,list) and len(items)<=len(OVERVIEW_SHORTCUTS) and all(k in OVERVIEW_SHORTCUTS for k in items), '无效的快捷指令。')
        prefs['shortcuts'] = list(dict.fromkeys(items))
    elif 'alarms' in data:
        items = data['alarms']
        require(isinstance(items, list) and len(items) <= 20, '工作闹钟最多可设置 20 个。')
        alarms, ids = [], set()
        for item in items:
            require(isinstance(item, dict) and set(item) == {'id', 'at', 'label'}, '工作闹钟信息无效。')
            alarm_id, at, label = item['id'], item['at'], item['label']
            require(isinstance(alarm_id, str) and re.fullmatch(r'[a-zA-Z0-9_-]{1,64}', alarm_id) and alarm_id not in ids,
                    '工作闹钟编号无效。')
            require(isinstance(at, str), '请选择工作闹钟时间。')
            try:
                scheduled = datetime.strptime(at, '%Y-%m-%dT%H:%M')
            except ValueError as exc:
                raise Problem('工作闹钟时间无效。') from exc
            require(scheduled > datetime.now(), '工作闹钟时间需要晚于当前时间。')
            require(isinstance(label, str) and 1 <= len(label.strip()) <= 80 and not any(ord(c) < 32 for c in label),
                    '提醒内容需填写且不超过 80 个字符。')
            alarms.append({'id': alarm_id, 'at': at, 'label': label.strip()})
            ids.add(alarm_id)
        prefs['alarms'] = alarms
    else:
        weights = data['weights']
        visible = {str(p[0]) for p in db.execute(project_scope_sql(user,card_access=True), {'uid':user['id']})}
        require(isinstance(weights,dict) and all(k in visible and type(v) in (float,int) and 0 <= v <= 100000000 for k,v in weights.items()), '无效的项目权重。')
        prefs['weights'] = weights
    db.execute('UPDATE members SET overview_prefs=? WHERE id=?', (json.dumps(prefs),user['id']))
    return prefs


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
    record['has_stamped_pdf'] = drawing.get('stamp_provider')=='controlled' and bool(drawing.get('has_stamped_pdf',drawing.get('stamped_pdf')))
    return {**record, 'current_assignee_id': current_drawing_user(drawing),
            'can_submit': active and status in ('draft', 'returned'),
            'can_reupload': author_active and status in ('checking', 'reviewing', 'approving', 'awaiting_stamp'),
            # A package is reviewed as one deliverable, so a member sheet has no
            # review buttons of its own — the chief engineer signs off the set.
            'can_decide': active and status in REVIEWERS and not drawing.get('set_id'),
            'can_annotate': active and status in REVIEWERS,
            'can_edit': project['status'] != 'closed' and status != 'stamped'
                        and (manages(user) or drawing['author_id'] == user['id']),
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
    return rows(db, f'SELECT {DRAWING_LIST},v.pdf_state,v.pdf_pages,v.pdf IS NOT NULL AS has_pdf,v.submitted_at AS preview_since '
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
        require(row['author_id']==user['id'], '仅图纸包设计人可以修改此包。',403)
        return dict(row)
    project = one(db,'projects',project_id)
    checker,reviewer=draft_reviewers(db,project,user['id'],people)
    approver,stamper=project['approver_id'],project['stamper_id']
    t = now()
    set_id = db.execute('''INSERT INTO drawing_sets(project_id,name,author_id,checker_id,reviewer_id,approver_id,stamper_id,status,created_at,updated_at)
                           VALUES (?,?,?,?,?,?,?,'draft',?,?)''',
                        (project_id, name, user['id'], checker, reviewer, approver, stamper, t, t)).lastrowid
    set_event(db, set_id, user['id'], 'created', '')
    return one(db, 'drawing_sets', set_id)


def draft_set(db, user, package):
    set_id = package['id']
    require(package['status'] != 'stamped' and not db.execute("SELECT 1 FROM drawings WHERE set_id=? AND status='stamped' LIMIT 1", (set_id,)).fetchone(), '已开始盖章的图纸包不能重新上传。', 409)
    if package['status'] not in ('returned', 'draft'):
        set_event(db, set_id, user['id'], 'restarted', '重新上传，等待设计人核对后提交输出文件')
    db.execute("UPDATE drawing_sets SET status='draft',revision=revision+1,updated_at=? WHERE id=?", (now(), set_id))
    db.execute("UPDATE drawings SET status='draft',updated_at=? WHERE set_id=? AND status<>'draft'", (now(), set_id))


def prepare_folder(db, user, data):
    project_id = ident(data.get('project_id'), '项目')
    open_project(db, project_id)
    require(can_view_project(db, user, project_id), '无权上传到此项目。', 403)
    files = data.get('files')
    require(isinstance(files, list) and 0 < len(files) <= MAX_BATCH, '文件清单数量无效。')
    expected = {}
    for entry in files:
        require(isinstance(entry, dict), '文件清单无效。')
        name = clean_upload_name(entry.get('name', ''))
        folder = clean_folder(entry.get('folder'))
        key = f'{folder}/{name}'
        size = entry.get('size')
        require(key not in expected and type(size) == int and 0 < size <= MAX_FILE and PurePath(name).suffix.lower() in FILE_TYPES, '清单中有重复或无效的图纸。')
        expected[key] = size
    root = text(data, 'root', '图纸包名称', 120, True)
    package = open_set(db, user, project_id, root, data)
    set_id = package['id']
    prior = db.execute('SELECT * FROM folder_uploads WHERE set_id=?', (set_id,)).fetchone()
    if prior:
        missing = set(json.loads(prior['expected'])) - set(json.loads(prior['received']))
        require(missing <= expected.keys(), '上批还有缺件，请重新选择包含缺件的原文件夹。', 409)
    token = secrets.token_hex(16)
    db.execute("INSERT OR REPLACE INTO folder_uploads VALUES (?,?,?,'{}')", (set_id, token, json.dumps(expected)))
    draft_set(db, user, package)
    return {'set_id': set_id, 'token': token}


def submit_set(db, user, set_id, note='', token=None, revision=None, route=None):
    """Hand the finished package to the checker in one action."""
    s = one(db, 'drawing_sets', set_id)
    project = one(db, 'projects', s['project_id'])
    open_project(db, s['project_id'])
    drawings = set_members(db, set_id)
    require(bool(drawings), '这个图纸包还没有图纸。', 409)
    allowed = permissions_set(s, user, project, drawings)
    require(allowed['can_submit'], '只有待提交图纸包的设计人可以提交审校。', 403)
    require(type(revision) is int and revision == s['revision'], '请重新打开当前图纸包，核对版本后提交输出文件。', 409)
    if route is not None:
        s['checker_id'],s['reviewer_id']=selected_reviewers(route)
    check_sheet_route(db,s)
    plan = db.execute('SELECT * FROM folder_uploads WHERE set_id=?', (set_id,)).fetchone()
    if plan:
        received = json.loads(plan['received'])
        require(token is None or token == plan['token'], '上传批次已变化。', 409)
        require(json.loads(plan['expected']).keys() == received.keys() and len(set(received.values())) == len(received), '文件清单未收齐，请补传后再提交。', 409)
        db.execute('DELETE FROM folder_uploads WHERE set_id=?', (set_id,))
    require(all(d['version'] > 0 for d in drawings), '还有图纸没有上传文件。', 409)
    for d in drawings:
        check_sheet_route(db,{**d,'checker_id':s['checker_id'],'reviewer_id':s['reviewer_id']})
        archive_review_signatures(db,d['id'],d['version'])
        if not db.execute("SELECT 1 FROM drawing_signatures WHERE drawing_id=? AND version=? AND role='design'", (d['id'], d['version'])).fetchone():
            require(d['author_id']==user['id'], '包内有其他设计人尚未确认的版本。',409)
            sign_signature(db, d['id'], d['version'], 'design', user['id'])
    t = now()
    values=(s['checker_id'],s['reviewer_id'],'checking' if s['checker_id'] else 'reviewing',t,set_id)
    db.execute("UPDATE drawing_sets SET checker_id=?,reviewer_id=?,status=?,updated_at=? WHERE id=?", values)
    db.execute("UPDATE drawings SET checker_id=?,reviewer_id=?,status=?,updated_at=? WHERE set_id=?", values)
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
    require(data.get('revision')==s['revision'], '图纸包已更新，请重新打开并审阅当前版本。',409)
    check_sheet_route(db,s)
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
    require(can_view_project(db, user, s['project_id']), '记录不存在或不可访问。', 404)
    project = one(db, 'projects', s['project_id'])
    drawings = set_members(db, set_id)
    roles = ('author_id', 'checker_id', 'reviewer_id', 'approver_id', 'stamper_id')
    visible = drawings if manages(user) or user['id'] in (s[k] for k in roles) \
        else [d for d in drawings if involved(d, user['id'])]
    require(bool(visible) or manages(user), '记录不存在或不可访问。', 404)
    bundle = bundle_for_set(db, set_id)
    if bundle:
        bundle = {key: bundle[key] for key in ('id', 'filename', 'pages', 'size', 'created_at','sha256')}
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
    return rows(db, f"SELECT {DRAWING_LIST},v.pdf_state,v.pdf IS NOT NULL AS has_pdf,v.submitted_at AS preview_since "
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
    project = one(db,'projects',project_id)
    require(can_view_project(db, user, project_id), '无权在此项目创建图纸。', 403)
    code = text(data, 'code', '图号', 64, True)
    title = text(data, 'title', '图纸名称', 120, True)
    description = text(data, 'description', '图纸说明', 4000)
    checker,reviewer=draft_reviewers(db,project,user['id'],data)
    approver,stamper=project['approver_id'],project['stamper_id']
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
    if drawing.get('set_id'):
        require(not db.execute("SELECT 1 FROM drawings WHERE set_id=? AND status='stamped' LIMIT 1", (drawing['set_id'],)).fetchone(), '部分盖章的图纸包已锁定。', 409)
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
    row = db.execute(f'SELECT {DRAWING_LIST} FROM drawings d WHERE d.id=?', (drawing_id,)).fetchone()
    require(row, '记录不存在或不可访问。', 404)
    drawing = dict(row)
    require(involved(drawing, user['id']) or (manages(user) and can_view_project(db, user, drawing['project_id'])),
            '记录不存在或不可访问。', 404)
    return permissions_drawing(drawing, user, one(db, 'projects', drawing['project_id']))


def review_sheets(db, user, drawing_id, version):
    from project_files import drawing_edition
    anchor = view_drawing(db, user, drawing_id)
    params = {'item':drawing_id, 'version':version, 'project':anchor['project_id'], 'uid':user['id'], 'package':anchor['set_id']}
    package = anchor['set_id'] is not None and version == anchor['version']
    scope = ('d.project_id=:project AND d.set_id=:package AND v.version=d.version'
             if package else 'd.id=:item AND v.version=:version')
    if not manages(user):
        scope += ' AND :uid IN (d.author_id,d.checker_id,d.reviewer_id,d.approver_id,d.stamper_id)'
    catalog = rows(db, f'''SELECT d.id, d.code, d.title, v.version, v.pdf_pages AS pages, v.pdf_state,
        CASE WHEN v.version=d.version THEN d.status ELSE 'historical' END AS stage,
        (v.version=d.version AND d.status='stamped' AND d.stamp_provider='controlled' AND d.stamped_pdf IS NOT NULL
         AND (d.set_id IS NULL OR s.status='stamped')) AS controlled
        FROM drawings d JOIN drawing_versions v ON v.drawing_id=d.id LEFT JOIN drawing_sets s ON s.id=d.set_id
        WHERE {scope} AND v.pdf_state IN ('ready','pending','running') ORDER BY d.code COLLATE NOCASE,d.id''', params)
    for sheet in catalog:
        sheet['edition']=drawing_edition(db,sheet['id'],sheet['version'])
    return {'scope':'package' if package else 'file',
            'sheets':[d for d in catalog if d['pdf_state']=='ready' and d['pages']>0],
            'preparing':any(d['pdf_state'] in ('pending','running') for d in catalog)}


def drawing_detail(db, user, drawing_id):
    from project_files import drawing_edition
    drawing = view_drawing(db, user, drawing_id)
    if drawing['author_id']==user['id']:
        link = db.execute('SELECT file_id FROM project_file_reviews WHERE drawing_id=? ORDER BY version DESC LIMIT 1',(drawing_id,)).fetchone()
        if link:
            drawing['card_file_id'] = link[0]
    package = None
    if drawing.get('set_id'):
        package = db.execute('SELECT id,name,status,revision FROM drawing_sets WHERE id=?', (drawing['set_id'],)).fetchone()
        package = dict(package) if package else None
    versions = rows(db, 'SELECT version,filename,size,submitted_at,submitted_by,pdf_state,pdf_pages,pdf_error,sign_rev,sign_missing,'
                        'pdf IS NOT NULL AS has_pdf FROM drawing_versions WHERE drawing_id=? ORDER BY version DESC',
                    (drawing_id,))
    for version in versions:
        version['has_pdf'] = bool(version['has_pdf'])
        edition=drawing_edition(db,drawing_id,version['version'])
        if edition:
            version['edition']=edition['label']
            if version['version']==drawing['version']:
                drawing['edition']=edition['label']
    current = next((v for v in versions if v['version'] == drawing['version']), None)
    preview = None
    if current is not None and current['pdf_state'] == 'ready' and current['has_pdf']:
        preview = {'version': current['version'], 'pages': current['pdf_pages'],
                   'signRev': current['sign_rev'] or '', 'stamped': released_version(db,drawing,current['version'])}
    signature_issues = []
    if current is not None and current['sign_rev'] == signature_revision(db, drawing_id, current['version']):
        try:
            signature_issues = json.loads(current['sign_missing'] or '[]')
        except (TypeError, ValueError):
            signature_issues = []
    design_signature = next((row for row in signatures(db, drawing_id, drawing['version']) if row['role'] == 'design'), None)
    design_boxes = db.execute('SELECT ink_boxes,ink_key FROM drawing_signatures WHERE drawing_id=? AND version=? AND role=\'design\'',
                              (drawing_id, drawing['version'])).fetchone()
    design_manual_ready = bool(design_boxes and design_boxes['ink_key'] and design_boxes['ink_boxes']
                               and len(json.loads(design_boxes['ink_boxes'])) == (current['pdf_pages'] or 0))
    signature_repair = bool(drawing['set_id'] is None and drawing['status'] in REVIEWERS
                            and drawing['author_id'] == user['id'] and design_signature and not design_manual_ready)
    events=rows(db,'SELECT * FROM drawing_events WHERE drawing_id=? ORDER BY id',(drawing_id,))
    edition_by_version={v['version']:v['edition'] for v in versions if 'edition' in v}
    for event in events:
        event['edition']=edition_by_version.get(event['version'])
    return {'drawing': drawing, 'package': package,
            'annotations': rows(db,'SELECT * FROM annotations WHERE drawing_id=? ORDER BY id',(drawing_id,)),
            'issues': rows(db,'SELECT * FROM issues WHERE drawing_id=? ORDER BY id',(drawing_id,)),
            'events': events,
            'versions': versions, 'preview': preview,
            'signatures': [{'role': row['role'], 'label': SIGN_ROLE_NAMES.get(row['role'], row['role']),
                            'name': row['name'], 'member_id': row['member_id'], 'page': row['page'],
                            'created_at': row['created_at']}
                           for row in signatures(db, drawing_id, drawing['version'])],
            'signature_issues': signature_issues,
            'signature_repair': signature_repair,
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


def upload_drawing(db, user, drawing_id, filename, content, note, *, expected_version=None, returned=False, folder_batch=False, from_card=False):
    drawing = view_drawing(db, user, drawing_id)
    if not from_card:
        require(not db.execute('SELECT 1 FROM project_file_reviews WHERE drawing_id=?',(drawing_id,)).fetchone(),'请在项目文件卡片中升版后重新发起流程。',409)
    require(drawing['can_submit'] or drawing['can_reupload'], '仅设计人员可提交或上传新版本。', 403)
    if expected_version is not None:
        require(drawing['version'] == expected_version, '图纸版本已变化，请重新打开核对当前版本。', 409)
    require(not returned or drawing['status'] == 'returned', '图纸已离开退回环节，请刷新。', 409)
    keep_returned = False
    if drawing['set_id'] and not folder_batch:
        package = one(db, 'drawing_sets', drawing['set_id'])
        plan = db.execute('SELECT expected,received FROM folder_uploads WHERE set_id=?', (package['id'],)).fetchone()
        require(not plan or json.loads(plan['expected']).keys() == json.loads(plan['received']).keys(), '请从原文件夹补全本次上传。', 409)
        keep_returned = package['status'] == 'returned'
        if not keep_returned:
            draft_set(db, user, package)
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
    db.execute('UPDATE drawings SET status=?,version=?,updated_at=? WHERE id=?', ('returned' if keep_returned else 'draft', version, t, drawing_id))
    drawing_event(db, drawing_id, version, user['id'], 'revised' if returned else 'uploaded', note)
    return version


def submit_output(db, user, drawing_id, version, note, route=None):
    drawing = view_drawing(db, user, drawing_id)
    require(not drawing['set_id'], '请核对清单后提交整包输出文件。', 409)
    require(drawing['author_id'] == user['id'], '仅设计人可提交输出文件。', 403)
    require(drawing['can_submit'] and drawing['status'] == 'draft' and type(version) is int and version > 0 and version == drawing['version'], '请上传并核对当前草稿版本后提交。', 409)
    if route is not None:
        drawing['checker_id'],drawing['reviewer_id']=selected_reviewers(route)
    check_sheet_route(db, drawing)
    sign_signature(db, drawing_id, version, 'design', user['id'])
    db.execute("UPDATE drawings SET checker_id=?,reviewer_id=?,status=?,updated_at=? WHERE id=?",
               (drawing['checker_id'],drawing['reviewer_id'],'checking' if drawing['checker_id'] else 'reviewing',now(),drawing_id))
    drawing_event(db, drawing_id, version, user['id'], 'submitted', note)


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


def batch_upload(db, user, project_id, filename, content, note, folder, people, root='', token=None):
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
        plan = db.execute('SELECT * FROM folder_uploads WHERE set_id=?', (package['id'],)).fetchone()
        require(plan and plan['token'] == token and package['status']=='draft', '请重新选择文件夹以登记当前上传清单。',409)
        require(json.loads(plan['expected']).get(f'{folder}/{filename}') == len(content), '文件不在本次清单中或大小已变化。',409)
        # One package, one set of sign-off people: later uploads cannot reshuffle them.
        people = {key: package[key] for key in ('checker_id', 'reviewer_id', 'approver_id', 'stamper_id')}
        people['defer_review'] = package['reviewer_id'] is None
    digest = hashlib.sha256(content).hexdigest()
    code = drawing_code(PurePath(filename).stem)
    scope = 'set_id=?' if package else 'set_id IS NULL'
    params = ((project_id, code, package['id']) if package else (project_id, code))
    existing = db.execute(f'SELECT * FROM drawings WHERE project_id=? AND code=? AND {scope}', params).fetchone()
    if package:
        source = db.execute('SELECT d.* FROM drawings d JOIN drawing_versions v ON v.drawing_id=d.id AND v.version=d.version WHERE d.set_id=? AND d.folder=? AND v.filename=?', (package['id'], folder, filename)).fetchone()
        if source:
            existing = source
        elif existing and (existing['folder'] != folder or db.execute('SELECT filename FROM drawing_versions WHERE drawing_id=? AND version=?', (existing['id'],existing['version'])).fetchone()[0] != filename):
            existing = None
    if package and not existing:
        # 旧版把文件夹拆成了单张图：重新上传同一文件夹时把原图并进包里，
        # 既不丢历史版本，也不会撞「此项目已存在该图号」。
        legacy = db.execute('SELECT * FROM drawings WHERE project_id=? AND code=? AND set_id IS NULL',
                            (project_id, code)).fetchone()
        if legacy:
            base = {'action': 'skipped', 'drawing_id': legacy['id'], 'version': legacy['version'],
                    'code': legacy['code'], 'set_id': package['id'], 'set_name': package['name']}
            if legacy['author_id'] != user['id']:
                return {**base, 'reason': '这个图号不是你建立的，未并入图纸包'}
            if legacy['status'] == 'stamped':
                return {**base, 'reason': '这个图号已盖章，未并入图纸包'}
            if db.execute('SELECT 1 FROM project_file_reviews WHERE drawing_id=?',(legacy['id'],)).fetchone():
                return {**base, 'reason': '这份图纸由项目文件卡片管理'}
            db.execute("UPDATE drawings SET status='draft',set_id=?,checker_id=?,reviewer_id=?,approver_id=?,stamper_id=? WHERE id=?",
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
        unchanged = bool(last) and last['sha256'] == digest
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
        version = upload_drawing(db, user, existing['id'], filename, content, note, folder_batch=bool(package))
        if folder and folder != existing.get('folder'):
            db.execute('UPDATE drawings SET folder=? WHERE id=?', (folder, existing['id']))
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
    version = upload_drawing(db, user, drawing_id, filename, content, note, folder_batch=bool(package))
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
        if drawing.get('set_id'):
            stamped_members(db, drawing['set_id'])
        require(drawing.get('has_stamped_pdf'), '此版本尚无已核验的带章 PDF。',409)
        row = db.execute('SELECT stamped_pdf,version FROM drawings WHERE id=?', (drawing_id,)).fetchone()
        require(row and row['stamped_pdf'], '此图纸还没有带章 PDF。', 404)
        require(row['version'] == version, '带章 PDF 只对应已盖章的版本。', 409)
        return bytes(row['stamped_pdf']), f"{drawing['code']}-V{version}-盖章.pdf"
    row = db.execute('SELECT filename,pdf FROM drawing_versions WHERE drawing_id=? AND version=?',
                     (drawing_id, version)).fetchone()
    require(row and row['pdf'], '此版本还没有可审阅的 PDF。', 404)
    return bytes(row['pdf']), PurePath(row['filename']).stem + '.pdf'


def released_version(db, drawing, version):
    if version != drawing['version'] or drawing['status'] != 'stamped' or not drawing['has_stamped_pdf']:
        return False
    return not drawing['set_id'] or one(db, 'drawing_sets', drawing['set_id'])['status'] == 'stamped'


def decide_drawing(db, user, drawing_id, data):
    drawing = view_drawing(db, user, drawing_id)
    check_sheet_route(db,drawing)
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


def record_stamp(db, user, drawing_id, data, stamped_pdf=None, receipt=None):
    drawing = view_drawing(db, user, drawing_id)
    check_sheet_route(db,drawing)
    version = ident(data.get('version'), '图纸版本')
    require(drawing['version'] == version, '版本已变化，请刷新。', 409)
    require(drawing['can_stamp'], '仅待盖章状态的指定盖章人可以登记。', 403)
    require(bool(stamped_pdf and stamped_pdf.startswith(b'%PDF-')), '未生成带章 PDF，图纸保留在待盖章。',409)
    require_complete_signatures(db,drawing_id,version)
    reference = text(data, 'reference', '盖章凭证编号', 120, True)
    note = text(data, 'note', '盖章备注', 2000)
    pages = db.execute('SELECT pdf_pages FROM drawing_versions WHERE drawing_id=? AND version=?',
                       (drawing_id, version)).fetchone()[0]
    require(pages > 0 and receipt and receipt.get('verified_pages') == pages and receipt.get('pages') == pages and receipt.get('seal') and receipt.get('config'),
            '盖章回执与当前图纸页数或印章配置不符。', 409)
    db.execute("UPDATE drawings SET status='stamped',stamp_provider='controlled',stamp_reference=?,stamped_pdf=?,"
               "stamp_page=NULL,stamp_x=NULL,stamp_y=NULL,stamp_size=NULL,updated_at=? WHERE id=?",
               (reference, stamped_pdf, now(), drawing_id))
    audit = (f"{reference} · {receipt['date']} · 已逐页加盖日期章和受控章，共 {pages} 页"
             f"\n盖章位置：{position_label(receipt['position'])}\n章图 SHA-256 {receipt['seal']}\n配置 SHA-256 {receipt['config']}")
    drawing_event(db, drawing_id, version, user['id'], 'stamped', '\n'.join(filter(None, (note, audit))))
    if drawing.get('set_id'):
        # The package is done only when every sheet carries the seal.
        left = db.execute("SELECT COUNT(*) AS n FROM drawings WHERE set_id=? AND status<>'stamped'",
                          (drawing['set_id'],)).fetchone()['n']
        if not left:
            db.execute("UPDATE drawing_sets SET status='stamped',updated_at=? WHERE id=?", (now(), drawing['set_id']))
            set_event(db, drawing['set_id'], user['id'], 'stamped', reference)
        else:
            db.execute('UPDATE drawing_sets SET updated_at=? WHERE id=?', (now(), drawing['set_id']))


def archive_review_signatures(db,drawing_id,version):
    where = " WHERE drawing_id=? AND version=? AND role<>'design'"
    key = (drawing_id,version)
    db.execute('INSERT INTO replaced_signatures(drawing_id,version,role,member_id,name,seal_key,signed_at,replaced_at,ink_key,ink_boxes) SELECT drawing_id,version,role,member_id,name,seal_key,created_at,?,ink_key,ink_boxes FROM drawing_signatures'+where,(now(),*key))
    db.execute('DELETE FROM drawing_signatures'+where,key)


def personal_signature(db, member_id):
    row = db.execute('SELECT digest,png FROM member_signatures JOIN role_seals USING(digest) WHERE member_id=?',(member_id,)).fetchone()
    return {'key':row['digest'], 'png':base64.b64encode(row['png']).decode('ascii')} if row else {'key':None}


def signature_png(data):
    from PIL import Image, ImageChops, ImageOps
    raw = data.get('png')
    require(isinstance(raw,str) and 0 < len(raw) <= 1400000, '请选择有效的签名 PNG。')
    try:
        with Image.open(io.BytesIO(base64.b64decode(raw,validate=True))) as im:
            require(im.format=='PNG' and im.width*im.height<=4000000 and im.n_frames==1,'请使用单帧 PNG，最多 400 万像素。')
            rgba = im.convert('RGBA')
            alpha = ImageChops.multiply(ImageOps.invert(rgba.convert('L')),rgba.getchannel('A'))
            bounds = alpha.point(lambda p: 255 if p>30 else 0).getbbox()
            require(bounds and bounds[2]-bounds[0]>=4 and bounds[3]-bounds[1]>=3,'签名为空，请重新签写。')
            alpha = alpha.crop(bounds)
            alpha.thumbnail((800,320),Image.Resampling.LANCZOS)
            ink = Image.new('RGBA',alpha.size,(26,31,38,255)); ink.putalpha(alpha)
            buf = io.BytesIO(); ink.save(buf,format='PNG')
            return buf.getvalue()
    except (OSError,ValueError,Image.DecompressionBombError) as exc:
        raise Problem('无法读取签名 PNG。') from exc


def save_personal_signature(db, member_id, png):
    require(one(db,'members',member_id)['active'],'账号已停用。',403)
    key = hashlib.sha256(png).hexdigest()
    db.execute('INSERT OR IGNORE INTO role_seals VALUES (?,?)',(key,png))
    db.execute('INSERT INTO member_signatures VALUES (?,?) ON CONFLICT(member_id) DO UPDATE SET digest=excluded.digest',(member_id,key))
    return {'key':key}


def save_signature_positions(db, member_id, sheets, data, role):
    ink = db.execute('SELECT digest FROM member_signatures WHERE member_id=?',(member_id,)).fetchone()
    require(ink,'请先在设置中保存本人的电子签名。',409)
    require(ink[0]==data.get('signature_key'),'个人签名已变化，请重新确认。',409)
    picks = data.get('signature_sheets')
    require(isinstance(picks,dict) and set(picks)=={str(s['id']) for s in sheets}, '请为本次审批的每张图纸选择签名位置。',409)
    for sheet in sheets:
        key = (sheet['id'],sheet['version'])
        row = db.execute("SELECT pdf_pages FROM drawing_versions WHERE drawing_id=? AND version=? AND pdf_state='ready' AND pdf IS NOT NULL",key).fetchone()
        require(row and row[0]>0,'图纸尚无可用 PDF，请先转换或退回补交。',409)
        pick = picks[str(sheet['id'])]
        require(isinstance(pick,dict) and type(pick.get('version')) is int and pick['version']==sheet['version'],'签名所选版本已变化。',409)
        boxes = pick.get('pages')
        require(isinstance(boxes,list) and len(boxes)==row[0],'签名页数不完整，请重新核对。',409)
        for box in boxes:
            require(isinstance(box,list) and len(box)==4 and all(type(v) in (int,float) and 0<=v<=1 for v in box),'请选择有效的签名区域。')
            l,t,r,b = box
            require(r-l>=.008 and b-t>=.003,'签名框过小，请重新选择。')
        changed = db.execute('UPDATE drawing_signatures SET ink_key=?,ink_boxes=? WHERE drawing_id=? AND version=? AND role=? AND member_id=?',
                             (ink[0],json.dumps(boxes),*key,role,member_id)).rowcount
        require(changed == 1, '当前签字记录已变化，请刷新后重试。',409)


def confirm_signature_positions(db, member_id, sheets, data):
    stage = choice(data, 'stage', '审批节点', tuple(SIGN_BY_STAGE))
    save_signature_positions(db, member_id, sheets, data, SIGN_BY_STAGE[stage])


def repair_design_signature_positions(db, user, drawing_id, data):
    drawing = view_drawing(db, user, drawing_id)
    require(drawing['set_id'] is None, '图纸包请由设计人员在整包审签中处理。',409)
    require(drawing['author_id'] == user['id'], '只有设计人员可以补充本人签名位置。',403)
    require(drawing['status'] in REVIEWERS, '当前图纸不在审签流程中。',409)
    version = ident(data.get('version'), '图纸版本')
    require(version == drawing['version'], '图纸版本已变化，请刷新后重试。',409)
    signature = db.execute("SELECT member_id FROM drawing_signatures WHERE drawing_id=? AND version=? AND role='design'",
                           (drawing_id, version)).fetchone()
    require(signature and signature['member_id'] == user['id'], '当前版本没有你的设计签字记录。',409)
    save_signature_positions(db, user['id'], [drawing], data, 'design')
    drawing_event(db, drawing_id, version, user['id'], 'signature_positioned', '设计人员补充本人逐页电子签名位置')
    return {'ok': True, 'version': version}


def sign_signature(db, drawing_id, version, role, member_id):
    """记下某人在某一版图纸上签了哪一栏。

    PDF 上的落笔由服务层按需重绘（同一版重复签名只保留最新一次），这样
    审核动作本身不会被 PDF 处理拖慢。
    """
    require(role in SIGN_ROLES, '签字栏无效。')
    person = one(db, 'members', member_id)
    ink = db.execute('SELECT digest FROM member_signatures WHERE member_id=?',(member_id,)).fetchone()
    seal_key = None
    if role in ('review','approve'):
        seal_dir = os.environ.get('DESK_ROLE_SEALS')
        if seal_dir:
            path = Path(seal_dir) / f'{member_id}-{role}.png'
            require(path.is_file() and 0 < path.stat().st_size <= 1024*1024, '请配置该人员对应岗位的 PNG 章（最大 1 MB）。',409)
            png = path.read_bytes()
            require(png.startswith(b'\x89PNG\r\n\x1a\n'), '岗位章须为 PNG 图片。',409)
            seal_key = hashlib.sha256(png).hexdigest()
            db.execute('INSERT OR IGNORE INTO role_seals VALUES (?,?)',(seal_key,png))
        else:
            require(PASSWORDLESS,'请配置审核人与批准人的岗位章目录。',409)
            seal_key = None if ink else 'TEST'
    db.execute('''INSERT INTO drawing_signatures(drawing_id,version,role,member_id,name,created_at,seal_key,ink_key)
                  VALUES (?,?,?,?,?,?,?,?)
                  ON CONFLICT(drawing_id,version,role) DO UPDATE SET member_id=excluded.member_id,
                  name=excluded.name,created_at=excluded.created_at,seal_key=excluded.seal_key,ink_key=excluded.ink_key,ink_boxes=NULL''',
               (drawing_id, version, role, member_id, person['name'], now(),seal_key,ink[0] if ink else None))
    return person['name']


def require_complete_signatures(db,drawing_id,version):
    d=one(db,'drawings',drawing_id)
    required=dict(zip(SIGN_ROLES,(d['author_id'],d['checker_id'],d['reviewer_id'],d['approver_id'])))
    if d['checker_id'] is None:
        del required['check']
    actual={r['role']:r['member_id'] for r in signatures(db,drawing_id,version)}
    v=db.execute('SELECT pdf_pages,pdf_state,sign_rev,sign_missing,sign_placements FROM drawing_versions WHERE drawing_id=? AND version=?',(drawing_id,version)).fetchone()
    require(actual==required and v and v['pdf_state']=='ready' and v['pdf_pages']>0 and v['sign_rev']==signature_revision(db,drawing_id,version), '当前版本的签审记录或 PDF 不完整。',409)
    placed={(r['role'],r['page']) for r in json.loads(v['sign_placements'] or '[]')}
    marked={(r['role'],r['page']) for r in json.loads(v['sign_placements'] or '[]') if r.get('seal') or r.get('ink')}
    require(all((role,p) in marked for role in ('review','approve') for p in range(v['pdf_pages'])), '审核章或批准章未逐页落齐。',409)
    require(not json.loads(v['sign_missing'] or '[]') and all((role,p) in placed for role in required for p in range(v['pdf_pages'])), '标题栏签名未逐页落齐，请修正图框后重新交图。',409)


def signatures(db, drawing_id, version):
    return rows(db, 'SELECT role,member_id,name,page,x,baseline,size,created_at,seal_key FROM drawing_signatures '
                    'WHERE drawing_id=? AND version=? ORDER BY id', (drawing_id, version))


def signature_entries(db, drawing_id, version, images=False):
    entries = rows(db,'SELECT role,name,member_id,seal_key,ink_key,ink_boxes FROM drawing_signatures WHERE drawing_id=? AND version=? ORDER BY id',(drawing_id,version))
    for entry in entries:
        # Preserve the fingerprint of historical PDFs with automatic title-block signatures.
        boxes = entry.pop('ink_boxes')
        if boxes:
            entry['boxes'] = json.loads(boxes)
        if not entry['ink_key']:
            del entry['ink_key']
        elif images:
            png = db.execute('SELECT png FROM role_seals WHERE digest=?',(entry['ink_key'],)).fetchone()
            require(png,'个人签名快照缺失。',409)
            entry['ink_png'] = base64.b64encode(png[0]).decode('ascii')
    if images:
        for entry in entries:
            if entry['seal_key'] not in (None,'TEST'):
                png = db.execute('SELECT png FROM role_seals WHERE digest=?',(entry['seal_key'],)).fetchone()
                require(png,'岗位章快照缺失。',409)
                entry['png'] = base64.b64encode(png[0]).decode('ascii')
    return entries


def signature_revision(db, drawing_id, version):
    """签名台账的指纹：变了就说明 PDF 需要重画一次。"""
    entries = signature_entries(db, drawing_id, version)
    if not entries:
        return ''
    token = json.dumps(entries,ensure_ascii=False,sort_keys=True)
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
    row = db.execute("SELECT b.* FROM drawing_bundles b JOIN drawing_sets s ON s.id=b.set_id AND s.revision=b.revision WHERE b.set_id=? AND s.status='stamped' ORDER BY b.id DESC LIMIT 1",
                     (set_id,)).fetchone()
    return dict(row) if row else None


def record_bundle(db, set_id, project_id, filename, path, pages, size, digest, member_id, revision):
    require(one(db, 'drawing_sets', set_id)['revision'] == revision, '合并期间图纸包已变化。', 409)
    return db.execute('INSERT INTO drawing_bundles(set_id,project_id,filename,path,pages,size,sha256,'
                      'created_by,created_at,revision) VALUES (?,?,?,?,?,?,?,?,?,?)',
                      (set_id, project_id, filename, path, pages, size, digest, member_id,
                       now(),revision)).lastrowid


def verify_bundle(handle, record):
    require(hashlib.file_digest(handle, 'sha256').hexdigest() == record['sha256'], '整包 PDF 摘要异常，请从已核验备份恢复。', 409)
    handle.seek(0)


def stamped_members(db, set_id):
    """整包里已经盖上章的图纸（只取编号，PDF 大文件按需单独读，避免一次占满内存）。"""
    members=rows(db,"SELECT d.id,d.code,d.version,v.pdf_pages FROM drawings d JOIN drawing_versions v ON v.drawing_id=d.id AND v.version=d.version WHERE d.set_id=? AND d.stamped_pdf IS NOT NULL AND d.stamp_provider='controlled' AND d.status='stamped' ORDER BY d.id",(set_id,))
    total=db.execute('SELECT COUNT(*) FROM drawings WHERE set_id=?',(set_id,)).fetchone()[0]
    require(total and total==len(members) and one(db,'drawing_sets',set_id)['status']=='stamped','图纸包尚有未验证盖章的图纸，禁止下发。',409)
    return members


def stamped_blob(db, drawing_id):
    row = db.execute('SELECT stamped_pdf FROM drawings WHERE id=?', (drawing_id,)).fetchone()
    return bytes(row['stamped_pdf']) if row and row['stamped_pdf'] else b''


def markup_page(db,user,item,version,page,data=None):
    drawing = view_drawing(db,user,item)
    sheet = db.execute('SELECT pdf_pages,pdf_state FROM drawing_versions WHERE drawing_id=? AND version=?',
                       (item,version)).fetchone()
    require(sheet and sheet['pdf_state']=='ready' and 1<=page<=sheet['pdf_pages'],'此版本或页码没有可审阅的 PDF。',404)
    keys = (item,version,page)
    stage = drawing['status']
    if data is None:
        layers = rows(db,'''SELECT l.stage,l.actor_id,l.revision,l.marks,m.name FROM drawing_markup_layers l
            JOIN members m ON m.id=l.actor_id WHERE drawing_id=? AND version=? AND page=? ORDER BY l.rowid''',keys)
        for layer in layers:
            layer['marks'] = json.loads(layer['marks'])
        return {'layers':layers,'pins':rows(db,'SELECT x,y,note FROM annotations WHERE drawing_id=? AND version=? AND page=? ORDER BY id',keys),
                'stage':stage,'actor':user['id'],'editable':version==drawing['version'] and drawing['can_annotate'],
                'pages':sheet['pdf_pages'],'title':drawing['title'],'code':drawing['code'],
                'historical':version!=drawing['version'], 'controlled':released_version(db,drawing,version)}
    require(version==drawing['version'] and data.get('stage')==stage,'图纸版本或审签阶段已变化，请重新打开。',409)
    require(drawing['can_annotate'],'仅当前审签人可修改批注。',403)
    keys += (stage,user['id'])
    row = db.execute('SELECT revision FROM drawing_markup_layers WHERE drawing_id=? AND version=? AND page=? AND stage=? AND actor_id=?',keys).fetchone()
    revision = row[0] if row else 0
    require(type(data.get('revision')) is int and data['revision']==revision,'另一窗口已修改本页批注，请重新载入。',409)
    marks=data.get('marks')
    require(isinstance(marks,list) and len(marks)<=200,'每页每人最多保存 200 个标记。')
    clean=[]
    for m in marks:
        require(isinstance(m,dict) and isinstance(m.get('tool'),str) and m['tool'] in
                ('pen','highlight','rect','ellipse','arrow','line','text','number','mosaic','blur'),'批注工具无效。')
        tool=m['tool']; pts=m.get('points'); color=m.get('color'); width=m.get('width')
        require(isinstance(color,str) and re.fullmatch(r'#[0-9a-fA-F]{6}',color) and type(width) is int and 1<=width<=12,'笔色或线宽无效。')
        require(isinstance(pts,list) and 1<=len(pts)<=800 and all(isinstance(pt,list) and len(pt)==2 and
                all(type(n) in (int,float) and 0<=n<=1 for n in pt) for pt in pts),'笔迹坐标无效。')
        require(tool in ('pen','highlight') or len(pts)==(1 if tool in ('text','number') else 2),'图形顶点无效。')
        entry={'tool':tool,'points':pts,'color':color,'width':width}
        if tool in ('text','number'):
            entry['text']=text(m,'text','标记文字',250,True)
            require(tool!='number' or re.fullmatch(r'[0-9]{1,3}',entry['text']),'序号无效。')
        clean.append(entry)
    db.execute('''INSERT INTO drawing_markup_layers(drawing_id,version,page,stage,actor_id,revision,marks,updated_at)
                  VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(drawing_id,version,page,stage,actor_id) DO UPDATE SET
                  revision=excluded.revision, marks=excluded.marks,updated_at=excluded.updated_at''',
               (*keys,revision+1,json.dumps(clean,ensure_ascii=False,separators=(',',':')),now()))
    if not revision:
        drawing_event(db,item,version,user['id'],'annotated',f'第 {page} 页：图形批注')
    return {'revision':revision+1}


def delivery_action(db,user,kind,item,action,data):
    if kind=='tasks' and action=='receive':
        task=one(db,'tasks',item)
        require(task['assignee_id']==user['id'],'只有任务负责人可签收。',403)
        db.execute('UPDATE tasks SET received_at=COALESCE(received_at,?) WHERE id=?',(now(),item))
        return {'ok':True}
    require(kind in ('drawings','sets'),'操作不存在。',404)
    is_set=kind=='sets'
    obj=set_detail(db,user,item)['set'] if is_set else view_drawing(db,user,item)
    key='revision' if is_set else 'version'
    require(data.get(key)==obj[key],'版本或图纸包已变化，请重新打开。',409)
    if action=='annotations' and not is_set:
        require(obj['can_annotate'],'仅当前审签人可批注。',403)
        require(data.get('stage')==obj['status'],'审签阶段已变化。',409)
        x,y,page=(data.get(k) for k in ('x','y','page'))
        v=db.execute('SELECT pdf_pages FROM drawing_versions WHERE drawing_id=? AND version=?',(item,obj[key])).fetchone()
        require(v and type(page)==int and 1<=page<=v[0] and all(type(n) in (float,int) and 0<=n<=1 for n in (x,y)),'标注位置无效。')
        note=text(data,'note','批注',1000,True)
        db.execute('INSERT INTO annotations(drawing_id,version,page,x,y,note,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?)',(item,obj[key],page,x,y,note,user['id'],now()))
        drawing_event(db,item,obj[key],user['id'],'annotated',f'第 {page} 页：{note}')
        return {'ok':True}
    require(obj['stamper_id']==user['id'],'仅指定内勤可操作。',403)
    if action=='return':
        require(obj['status']=='awaiting_stamp' and (is_set or not obj['set_id']),'仅待盖章单图或整包可退回。',409)
        note=text(data,'note','退回原因',2000,True)
        sheets=set_members(db,item) if is_set else [obj]
        require(all(d['status']=='awaiting_stamp' for d in sheets),'部分图纸已盖章，请先完成本批次。',409)
        if is_set:
            db.execute("UPDATE drawing_sets SET status='returned',updated_at=? WHERE id=?",(now(),item))
            set_event(db,item,user['id'],'returned',note)
        for sheet in sheets:
            db.execute("UPDATE drawings SET status='returned',updated_at=? WHERE id=?",(now(),sheet['id']))
            drawing_event(db,sheet['id'],sheet['version'],user['id'],'returned',note)
        return {'ok':True}
    require(action=='issue','操作不存在。',404)
    require(obj['status']=='stamped','请先完成受控盖章。',409)
    recipient=text(data,'recipient','接收单位或人员',120,True)
    copies=data.get('copies')
    require(type(copies)==int and 1<=copies<=999,'份数无效。')
    if is_set:
        stamped_members(db,item)
        bundle=bundle_for_set(db,item)
        require(bundle and data.get('digest')==bundle['sha256'],'请先下载并核对当前整包文件。',409)
        try:
            with Path(bundle['path']).open('rb') as handle:
                verify_bundle(handle, bundle)
        except OSError:
            raise Problem('当前整包文件无法读取，请恢复。',409)
        digest=bundle['sha256']
        set_event(db,item,user['id'],'issued',f'{recipient} · {copies} 份')
    else:
        if obj.get('set_id'):
            stamped_members(db, obj['set_id'])
        require(obj['has_stamped_pdf'],'缺少受控 PDF。',409)
        digest=hashlib.sha256(stamped_blob(db,item)).hexdigest()
        drawing_event(db,item,obj[key],user['id'],'issued',f'{recipient} · {copies} 份')
    db.execute('INSERT INTO issues(drawing_id,set_id,version,recipient,copies,digest,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?)',(None if is_set else item,item if is_set else None,obj[key],recipient,copies,digest,user['id'],now()))
    return {'ok':True,'digest':digest}


DRAWING_LIST = ','.join('d.'+key for key in ('id','project_id','set_id','code','title','description','folder','author_id','checker_id','reviewer_id','approver_id','stamper_id','status','version','stamp_reference','stamp_provider','stamp_page','stamp_x','stamp_y','stamp_size','created_at','updated_at'))+', d.stamped_pdf IS NOT NULL AS has_stamped_pdf'


def state(db, user):
    import project_files
    import wbs
    is_admin = manages(user)
    uid = user['id']
    scope = project_scope_sql(user)
    params = {'uid': uid}
    card_scope = project_scope_sql(user,card_access=True)
    projects = rows(db, f'''SELECT *,id NOT IN ({scope}) AS review_only FROM projects
                            WHERE id IN ({card_scope}) ORDER BY updated_at DESC,id DESC''', params)
    participants={r[0] for r in db.execute(project_files.PARTICIPANT_SCOPE,params)}
    managed_tasks={r[0] for r in db.execute('SELECT DISTINCT project_id FROM tasks WHERE :uid IN (assignee_id,created_by)',params)}
    for p in projects:
        p['can_share_brief']=p['status']!='closed' and p['id'] in participants
        p['phase_manager']=user['role']=='owner' or (user['role'] in ('admin','lead') and (p['created_by']==uid or p['id'] in managed_tasks))
    project_files.apply_project_progress(db,projects,uid if user['role']=='member' else None)
    joined = (f'SELECT {DRAWING_LIST}, v.size AS file_size, v.pdf_state AS pdf_state, v.pdf_pages AS pdf_pages, v.sign_rev AS sign_rev '
              'FROM drawings d LEFT JOIN drawing_versions v ON v.drawing_id=d.id AND v.version=d.version ')
    if is_admin:
        tasks = rows(db, f'SELECT * FROM tasks WHERE project_id IN ({scope}) ORDER BY id DESC', params)
        drawings = rows(db, joined + f'WHERE d.project_id IN ({scope}) ORDER BY d.id DESC', params)
    else:
        tasks = rows(db, '''WITH RECURSIVE scope(id) AS (
                    SELECT id FROM tasks WHERE ? IN (created_by,assignee_id)
                    UNION SELECT t.parent_id FROM tasks t JOIN scope s ON s.id=t.id WHERE t.parent_id IS NOT NULL
                    ) SELECT t.* FROM tasks t JOIN scope s ON s.id=t.id ORDER BY t.id DESC''', (uid,))
        drawings = rows(db, joined + 'WHERE ? IN (d.author_id,d.checker_id,d.reviewer_id,d.approver_id,d.stamper_id) '
                                    'ORDER BY d.id DESC', (uid,))
    index = {p['id']: p for p in projects}
    project_files.add_list_editions(db,drawings)
    # Share assignment labels, not other participants' task records or actions.
    for p in projects:
        p['assignments'] = []
        p['assignment_flow'] = []
    for task in rows(db, f'''SELECT project_id,id,parent_id,created_by,assignee_id,title,created_at
            FROM tasks WHERE project_id IN ({scope}) ORDER BY id''', params):
        index[task.pop('project_id')]['assignment_flow'].append(task)
    if user['role']=='lead':
        for project in projects:
            visible={str(task['assignee_id']) for task in project['assignment_flow']}
            project['assignee_progress_parts']={owner:parts for owner,parts in project.get('assignee_progress_parts',{}).items()
                                                if owner in visible}
    project_files.load_step_schedules(db,user,projects)
    for pid, title, assignee in db.execute(f'''SELECT DISTINCT project_id,title,assignee_id FROM tasks
            WHERE project_id IN ({scope}) ORDER BY project_id,title,assignee_id''', params):
        index[pid]['assignments'].append({'title':title, 'assignee_id':assignee})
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
    boards=project_files.boards(db,user,projects)
    wbs.attach(db,user,projects,boards)
    wbs.attach_task_deadlines(db, tasks)
    return {'revision':state_revision(db,user),'overview_prefs':overview_preferences(user),'user': {**public_member(user, True), 'pet_slug': user['pet_slug'], 'pet_size': user['pet_size']}, 'members': catalog(db, manages_directory(user)), 'projects': projects,
            'file_boards':boards, 'file_extensions':sorted(project_files.EXTENSIONS),
            'org': org_tree(db, user), 'dispatch_routes': dispatch_directory(db, user),
            'dispatch_requests': rows(db, '''SELECT r.*, p.name AS project_name,
                (r.requester_id=? AND r.status='rejected' AND r.acknowledged_at IS NULL) AS needs_ack
                FROM dispatch_requests r
                JOIN projects p ON p.id=r.project_id WHERE r.requester_id=? OR r.approver_id=? OR r.cc_id=?
                ORDER BY (r.status='pending') DESC, r.id DESC''', (uid, uid, uid, uid)),
            'tasks': [permissions_task(t, user, index[t['project_id']]) for t in tasks],
            'personal_tasks': rows(db, '''SELECT id,title,description,due_at,status,progress,updated_at FROM personal_tasks
                WHERE owner_id=? ORDER BY status='done',due_at='',due_at,id DESC''',(uid,)),
            'drawings': [permissions_drawing(d, user, index[d['project_id']]) for d in drawings],
            'sets': packages, 'modules': MODULES,
            'conversion': {'pending': counts.get('pending', 0), 'running': counts.get('running', 0),
                           'failed': counts.get('failed', 0), 'ready': counts.get('ready', 0)}}


def member_detail(db, user, member_id):
    from project_files import add_list_editions, apply_project_progress
    if user['role'] == 'developer':
        return {'member': public_member(one(db, 'members', member_id), True), 'projects': [], 'tasks': [], 'personal_tasks': [], 'drawings': []}
    if not manages(user):
        require(user['role'] == 'lead' and member_id in subtree_ids(db, user['id']),
                '只能查看自己下属的工作状态。', 403)
    member = one(db, 'members', member_id)
    scope = project_scope_sql(user)
    params = {'uid': user['id'], 'member': member_id}
    personal_tasks = rows(db, f'''SELECT id,title,description,due_at,status,progress FROM personal_tasks
                                  WHERE owner_id=:member AND owner_id IN ({directory_personal_scope_sql(user)})
                                    AND status<>'done' ORDER BY due_at='',due_at,id''', params)
    tasks = rows(db, f"SELECT * FROM tasks WHERE assignee_id=:member AND project_id IN ({scope}) AND status<>'done' ORDER BY due_at,id", params)
    drawings = [d for d in rows(db, f"SELECT {DRAWING_LIST} FROM drawings d WHERE d.status<>'stamped' AND d.project_id IN ({scope}) ORDER BY d.updated_at DESC,d.id DESC", params)
                if current_drawing_user(d) == member_id]
    project_ids = {r['project_id'] for r in tasks + drawings}
    add_list_editions(db,drawings)
    projects = [p for p in rows(db, 'SELECT * FROM projects ORDER BY updated_at DESC,id DESC') if p['id'] in project_ids]
    apply_project_progress(db,projects,member_id)
    index = {p['id']: p for p in projects}
    for project in projects:
        project['open_tasks'] = sum(t['project_id'] == project['id'] for t in tasks)
        project['open_drawings'] = sum(d['project_id'] == project['id'] for d in drawings)
    return {'member': public_member(member, True), 'projects': projects,
            'personal_tasks': personal_tasks,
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
        (1, 'wang', '王总', 'owner', '管理', None), (2, 'yuan', '袁组长', 'lead', '电气', None),
        (3, 'li-lead', '李组长', 'lead', '机械', None), (4, 'zhangsan', '张三', 'member', '电气', 2),
        (5, 'lisi', '李四', 'member', '机械', 3), (6, 'chen', '陈员工', 'member', '电气', None),
        (7, 'zhaowu', '赵五', 'member', '机械', None), (8, 'wangliu', '王六', 'member', '机械', None),
        (9, 'sunqi', '孙七', 'member', '文控', None), (10, 'zhouba', '周八', 'lead', '技术', None),
    ]
    password = password_hash(DEMO_PASSWORD)
    db.executemany('INSERT INTO members(id,username,name,role,team,manager_id,password_hash,discipline) VALUES (?,?,?,?,?,?,?,?)',
                   [(*person, password, team_discipline(person[4])) for person in people])
    t = now()
    projects = [
        ('PRJ-2026-001', '智能装配线改造', '装配线改造，包含电气控制更新、机架设计及图纸会签。', 40, 'active'),
        ('PRJ-2026-002', '高精度检测工站', '检测工站电气布置与机械设计，直接派至各专业成员。', 20, 'active'),
        ('PRJ-2026-003', '机柜冷却系统升级', '机柜布局及散热需求复核，等待资料补充。', 20, 'active'),
        ('PRJ-2026-004', '工装夹具标准化', '历史归档项目。', 100, 'closed'),
    ]
    db.executemany('INSERT INTO projects(code,name,description,progress,status,created_by,created_at,updated_at) '
                   'VALUES (?,?,?,?,?,1,?,?)', [(*p, t, t) for p in projects])
    db.execute('UPDATE projects SET reviewer_id=6,approver_id=1,stamper_id=9')
    db.execute('UPDATE projects SET reviewer_id=4 WHERE id=2')
    def due(days):
        return (datetime.now() + timedelta(days=days)).date().isoformat()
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
    db.execute("UPDATE tasks SET progress=100 WHERE status='done'")
    dxf = b'0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0.0\n20\n0.0\n30\n0.0\n11\n100.0\n21\n50.0\n31\n0.0\n0\nENDSEC\n0\nEOF\n'
    samples = [
        (1, 4, 'EL-001', '控制柜接线原理图', 2, 6, 1, 9, 'awaiting_stamp'),
        (1, 5, 'ME-002', '工位机架总装图', 3, 6, 1, 9, 'approving'),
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
        upload_drawing(db, user, drawing_id, f'{code}-sample.dxf', dxf, '演示用 DXF 样件。')
        submit_output(db, user, drawing_id, 1, '')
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
