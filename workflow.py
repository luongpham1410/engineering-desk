"""SQLite persistence and project workflow rules for 工程协同台."""
from contextlib import closing, contextmanager
from datetime import datetime, timedelta
import hashlib
from html import escape as html_escape
from html.parser import HTMLParser
import base64
import json
import io
import os
import re
import secrets
import sqlite3
from pathlib import Path, PurePath

PROJECT_STATES = ('active', 'closed')
# 测试阶段免密码：输账号或姓名就进。上线前改成 False，再给每个人设一次密码。
PASSWORDLESS = True
# 没有可用密码的哨兵值（不含冒号，校验时不会被当成「盐:摘要」）。
NOT_OPEN = '!'
# Fixed ladder: a project is reported in 20% steps, not a free slider.
PROGRESS_STEPS = (0, 20, 40, 60, 80, 100)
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
# 审签要在图框里签名、盖章，只有这些图纸格式走得通；其他文件由界面归到步骤或任务的附件里（第五十八版）。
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
# 个人任务有三种状态（第五十九版加上「待开始」）。旧库的表只认两种，见 migrate_personal_task_status。
PERSONAL_TASKS_TABLE = '''CREATE TABLE IF NOT EXISTS personal_tasks (
    id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES members(id),
    title TEXT NOT NULL, description TEXT NOT NULL, due_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending','progress','done')), updated_at TEXT NOT NULL
)'''
SCHEMA = '''
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS nudges (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('task','drawing','set')), ref_id INTEGER NOT NULL,
    from_id INTEGER NOT NULL, to_id INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS nudges_to ON nudges(to_id,created_at);
CREATE TABLE IF NOT EXISTS task_comments (
    id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL, author_id INTEGER NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS task_comments_task ON task_comments(task_id,id);
CREATE TABLE IF NOT EXISTS task_mentions (
    comment_id INTEGER NOT NULL, member_id INTEGER NOT NULL, PRIMARY KEY(comment_id,member_id)
);
CREATE INDEX IF NOT EXISTS task_mentions_member ON task_mentions(member_id,comment_id);
CREATE TABLE IF NOT EXISTS task_files (
    id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL, uploader_id INTEGER NOT NULL, filename TEXT NOT NULL,
    size INTEGER NOT NULL, contents BLOB NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS task_files_task ON task_files(task_id,id);
CREATE TABLE IF NOT EXISTS project_covers (
    project_id INTEGER PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, updated_at TEXT NOT NULL
);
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
'''+PERSONAL_TASKS_TABLE+''';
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
CREATE TABLE IF NOT EXISTS plan_cards (
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id),
    parent_id INTEGER REFERENCES plan_cards(id),
    phase TEXT NOT NULL, kind TEXT NOT NULL,
    title TEXT NOT NULL, unit TEXT NOT NULL DEFAULT '', discipline TEXT NOT NULL DEFAULT '',
    weight INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL,
    mode TEXT NOT NULL DEFAULT 'plain', optional INTEGER NOT NULL DEFAULT 0, guide TEXT NOT NULL DEFAULT '',
    owner_id INTEGER REFERENCES members(id),
    start_at TEXT NOT NULL DEFAULT '', due_at TEXT NOT NULL DEFAULT '',
    actual_start TEXT NOT NULL DEFAULT '', actual_end TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','active','check','review','done','skipped')),
    checker_id INTEGER REFERENCES members(id), reviewer_id INTEGER REFERENCES members(id),
    flow_note TEXT NOT NULL DEFAULT '', skip_note TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '', body_by INTEGER REFERENCES members(id), body_at TEXT NOT NULL DEFAULT '',
    changes INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER NOT NULL REFERENCES members(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS plan_cards_project ON plan_cards(project_id,phase,seq);
CREATE INDEX IF NOT EXISTS plan_cards_owner ON plan_cards(owner_id,status);
CREATE INDEX IF NOT EXISTS plan_cards_parent ON plan_cards(parent_id);
CREATE TABLE IF NOT EXISTS plan_flows (
    project_id INTEGER PRIMARY KEY,
    phases TEXT NOT NULL,
    custom INTEGER NOT NULL DEFAULT 0,
    updated_by INTEGER,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plan_templates (
    key TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    discipline TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    phases TEXT NOT NULL DEFAULT '',
    deleted INTEGER NOT NULL DEFAULT 0,
    seq INTEGER NOT NULL DEFAULT 0,
    updated_by INTEGER,
    updated_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS plan_events (
    id INTEGER PRIMARY KEY, card_id INTEGER NOT NULL, project_id INTEGER NOT NULL,
    actor_id INTEGER NOT NULL REFERENCES members(id), action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS plan_events_card ON plan_events(card_id,id);
CREATE TABLE IF NOT EXISTS plan_files (
    id INTEGER PRIMARY KEY, card_id INTEGER NOT NULL, uploader_id INTEGER NOT NULL REFERENCES members(id),
    filename TEXT NOT NULL, size INTEGER NOT NULL, contents BLOB NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS plan_files_card ON plan_files(card_id,id);
CREATE TABLE IF NOT EXISTS plan_notes (
    id INTEGER PRIMARY KEY, card_id INTEGER NOT NULL, project_id INTEGER NOT NULL,
    author_id INTEGER NOT NULL REFERENCES members(id), body TEXT NOT NULL,
    blocker INTEGER NOT NULL DEFAULT 0, closed_at TEXT, closed_by INTEGER REFERENCES members(id),
    close_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS plan_notes_card ON plan_notes(card_id,id);
CREATE INDEX IF NOT EXISTS plan_notes_open ON plan_notes(project_id,blocker,closed_at);
CREATE TABLE IF NOT EXISTS plan_milestones (
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, title TEXT NOT NULL, due_at TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '', done_at TEXT, created_by INTEGER NOT NULL REFERENCES members(id),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS plan_milestones_project ON plan_milestones(project_id,due_at);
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
    with closing(sqlite3.connect(path, timeout=10)) as db:
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta'").fetchone():
            mode=db.execute("SELECT value FROM meta WHERE key='mode'").fetchone()
            require(not mode or mode[0]==('demo' if demo else 'private'), '演示数据库和正式数据库必须分开。')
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
                if not db.execute('SELECT 1 FROM members LIMIT 1').fetchone():
                    seed(db)
                db.execute("INSERT OR REPLACE INTO meta VALUES ('seed_version',?)", (DEMO_SEED_VERSION,))
            backfill_demo_progress(db)
        plan_tasks_backfill(db)


def plan_tasks_backfill(db, again=False):
    """第五十七版：排了负责人和日期的步骤都在任务页上有一条任务。以前没开自动生成的项目，这里补一次（again 为真时再补一遍）。"""
    if not again and db.execute("SELECT 1 FROM meta WHERE key='plan_tasks_all'").fetchone():
        return 0
    made = 0
    for project in db.execute("SELECT id,created_by FROM projects WHERE status='active'").fetchall():
        pid, creator = project[0], project[1]
        if not db.execute('SELECT 1 FROM plan_flows WHERE project_id=?', (pid,)).fetchone():
            continue
        db.execute('UPDATE plan_flows SET auto_tasks=1 WHERE project_id=?', (pid,))
        for row in db.execute('SELECT id FROM plan_cards WHERE project_id=? ORDER BY seq,id', (pid,)).fetchall():
            if plan_task_sync(db, creator, row[0]):
                made += 1
    db.execute("INSERT OR REPLACE INTO meta VALUES ('plan_tasks_all','1')")
    return made


def ensure_member_discipline(db):
    if 'discipline' not in {r[1] for r in db.execute('PRAGMA table_info(members)')}:
        db.execute("ALTER TABLE members ADD COLUMN discipline TEXT NOT NULL DEFAULT ''")
        db.executemany('UPDATE members SET discipline=? WHERE id=?',
                       [(team_discipline(team), mid) for mid, team in db.execute('SELECT id,team FROM members')])


def migrate_personal_task_status(db):
    """旧库的 personal_tasks 只允许「进行中、已完成」。SQLite 改不了 CHECK，只能重建这张表，记录原样搬过去。"""
    schema = db.execute("SELECT sql FROM sqlite_master WHERE name='personal_tasks' AND type='table'").fetchone()
    if not schema or "'pending'" in schema[0]:
        return
    db.execute('SAVEPOINT personal_task_status')
    try:
        db.execute('ALTER TABLE personal_tasks RENAME TO personal_tasks_legacy')
        db.execute(PERSONAL_TASKS_TABLE)
        db.execute('''INSERT INTO personal_tasks(id,owner_id,title,description,due_at,status,updated_at)
                      SELECT id,owner_id,title,description,due_at,status,updated_at FROM personal_tasks_legacy''')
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
    ensure_member_discipline(db)
    migrate_personal_task_status(db)
    additions = {
        'members': [('active', 'INTEGER NOT NULL DEFAULT 1'), ('pet_slug', "TEXT NOT NULL DEFAULT ''"),
                    ('pet_size', 'INTEGER NOT NULL DEFAULT 100'), ('overview_prefs', "TEXT NOT NULL DEFAULT '{}'")],
        'projects': [('progress', 'INTEGER NOT NULL DEFAULT 0'), ('due_at', "TEXT NOT NULL DEFAULT ''"),
                     ('cover', "TEXT NOT NULL DEFAULT ''"), ('cover_rev', 'INTEGER NOT NULL DEFAULT 0'), ('cover_pos', 'INTEGER NOT NULL DEFAULT 50'),
                     ('kickoff_at', "TEXT NOT NULL DEFAULT ''"), ('hours_basis', "TEXT NOT NULL DEFAULT ''"),
                     *[(key, 'INTEGER REFERENCES members(id)') for key in ('reviewer_id','approver_id','stamper_id')]],
        'drawing_sets': [('revision', 'INTEGER NOT NULL DEFAULT 1'), ('task_id', 'INTEGER'), ('plan_card_id', 'INTEGER')],
        'drawing_signatures': [('seal_key', 'TEXT'), ('ink_key','TEXT'), ('ink_boxes','TEXT')],
        'drawing_bundles': [('revision', 'INTEGER')],
        'tasks': [('received_at', 'TEXT'), ('progress', 'INTEGER NOT NULL DEFAULT 0'), ('task_type', "TEXT NOT NULL DEFAULT ''"),
                  ('plan_card_id', 'INTEGER'), ('auto', 'INTEGER NOT NULL DEFAULT 0'), ('description_html', "TEXT NOT NULL DEFAULT ''"), ('refs', "TEXT NOT NULL DEFAULT ''")],
        'dispatch_requests': [('acknowledged_at', 'TEXT'), ('initial_status', "TEXT NOT NULL DEFAULT 'progress'"), ('task_type', "TEXT NOT NULL DEFAULT ''"),
                              ('plan_card_id', 'INTEGER'), ('description_html', "TEXT NOT NULL DEFAULT ''"), ('refs', "TEXT NOT NULL DEFAULT ''")],
        # 第五十六版：标准工时、修改次数、备注、标准日期；项目用了哪几份模板、要不要自动建任务；交底日期和工时口径。
        'plan_cards': [('hours', 'REAL NOT NULL DEFAULT 0'), ('revisions', 'INTEGER NOT NULL DEFAULT 0'), ('remark', "TEXT NOT NULL DEFAULT ''"),
                       ('offset_days', 'INTEGER'), ('span_days', 'INTEGER'), ('checks', 'TEXT')],
        'plan_flows': [('templates', "TEXT NOT NULL DEFAULT ''"), ('auto_tasks', 'INTEGER NOT NULL DEFAULT 0')],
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
                     ('stamp_x', 'REAL'), ('stamp_y', 'REAL'), ('stamp_size', 'REAL'), ('task_id', 'INTEGER'), ('plan_card_id', 'INTEGER')],
    }
    for table, columns in additions.items():
        present = {r[1] for r in db.execute(f'PRAGMA table_info({table})')}
        for name, ddl in columns:
            if name not in present:
                db.execute(f'ALTER TABLE {table} ADD COLUMN {name} {ddl}')
    # 第五十五版：图纸和图纸包可以记到计划里的一个图纸步骤名下。
    db.execute('CREATE INDEX IF NOT EXISTS drawings_plan_card ON drawings(plan_card_id)')
    db.execute('CREATE INDEX IF NOT EXISTS drawing_sets_plan_card ON drawing_sets(plan_card_id)')
    db.execute('CREATE INDEX IF NOT EXISTS tasks_plan_card ON tasks(plan_card_id)')
    # 项目只有「进行中 / 已关闭」两种状态，历史暂停记录并入进行中。
    db.execute("UPDATE projects SET status='active' WHERE status='on_hold'")
    # 截止时间只做到「日」：历史记录里的时分直接截掉，避免同一天被算成逾期。
    db.execute("UPDATE tasks SET due_at=substr(due_at,1,10) WHERE length(due_at)>10")
    db.execute("UPDATE tasks SET progress=100 WHERE status='done' AND progress<>100")
    db.executescript('''
        CREATE TABLE IF NOT EXISTS pet_skins(slug TEXT PRIMARY KEY,name TEXT NOT NULL,author TEXT NOT NULL,license TEXT NOT NULL,atlas BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS member_pets(member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
            slug TEXT NOT NULL REFERENCES pet_skins(slug),PRIMARY KEY(member_id,slug));
        CREATE INDEX IF NOT EXISTS drawing_set_idx ON drawings(set_id,status);
        CREATE TABLE IF NOT EXISTS annotations(id INTEGER PRIMARY KEY, drawing_id INTEGER NOT NULL REFERENCES drawings(id),
            version INTEGER NOT NULL,page INTEGER NOT NULL,x REAL NOT NULL,y REAL NOT NULL,note TEXT NOT NULL,
            actor_id INTEGER NOT NULL REFERENCES members(id),created_at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS annotation_sheet ON annotations(drawing_id,version);
        CREATE TABLE IF NOT EXISTS drawing_markup_layers(
            drawing_id INTEGER NOT NULL REFERENCES drawings(id),version INTEGER NOT NULL,page INTEGER NOT NULL,
            stage TEXT NOT NULL,actor_id INTEGER NOT NULL REFERENCES members(id),revision INTEGER NOT NULL,
            marks TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(drawing_id,version,page,stage,actor_id));
        CREATE TABLE IF NOT EXISTS stamp_jobs(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS route_cosigners(project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            stage TEXT NOT NULL CHECK(stage IN ('reviewing','approving')),
            member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,PRIMARY KEY(project_id,stage,member_id));
        CREATE TABLE IF NOT EXISTS stage_signoffs(kind TEXT NOT NULL CHECK(kind IN ('drawing','set')),item_id INTEGER NOT NULL,
            stage TEXT NOT NULL,token INTEGER NOT NULL,member_id INTEGER NOT NULL,created_at TEXT NOT NULL,
            PRIMARY KEY(kind,item_id,stage,member_id));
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
    if not db.execute("SELECT 1 FROM meta WHERE key='controlled_migration'").fetchone():
        db.execute('CREATE TABLE IF NOT EXISTS prior_seals(drawing_id INTEGER,version INTEGER,reference TEXT,provider TEXT,pdf BLOB, archived_at TEXT)')
        db.execute("INSERT INTO prior_seals SELECT id,version,stamp_reference,stamp_provider,stamped_pdf,? FROM drawings WHERE status='stamped' AND COALESCE(stamp_provider,'')<>'controlled'",(now(),))
        db.execute("UPDATE drawing_sets SET status='returned' WHERE id IN (SELECT d.set_id FROM drawings d JOIN prior_seals s ON s.drawing_id=d.id)")
        db.execute("UPDATE drawings SET status='returned',stamped_pdf=NULL,stamp_provider=NULL WHERE id IN(SELECT drawing_id FROM prior_seals) OR set_id IN(SELECT set_id FROM drawings WHERE id IN(SELECT drawing_id FROM prior_seals))")
        db.execute("INSERT INTO meta VALUES ('controlled_migration','1')")
    for table in ('projects','tasks','personal_tasks','members','drawing_sets','drawings','drawing_versions','drawing_signatures','dispatch_requests','nudges','task_comments','task_files','plan_cards','plan_files','plan_notes','plan_flows','plan_templates','plan_milestones','annotations','drawing_markup_layers','drawing_events'):
        for action in ('INSERT','UPDATE','DELETE'):
            db.execute(f"CREATE TRIGGER IF NOT EXISTS rev_{table}_{action} AFTER {action} ON {table} BEGIN UPDATE meta SET value=CAST(value AS INTEGER)+1 WHERE key='state_revision'; END")
    # 第五十四版：还在进行的项目各铺一份标准设计计划（九张卡片）。已归档的项目不动，重新打开时再铺。
    if not db.execute("SELECT 1 FROM meta WHERE key='plan_cards_seed'").fetchone():
        for pid, creator in db.execute("SELECT id,created_by FROM projects WHERE status='active'").fetchall():
            plan_seed(db, pid, creator)
        db.execute("INSERT INTO meta VALUES ('plan_cards_seed','1')")


def state_revision(db,user):
    counter = db.execute("SELECT value FROM meta WHERE key='state_revision'").fetchone()[0]
    return f"p3.{user['id']}.{counter}.{now()[:10]}"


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
        UNION ALL SELECT 1 FROM personal_tasks WHERE owner_id=?
        UNION ALL SELECT 1 FROM plan_cards WHERE ? IN (owner_id,checker_id,reviewer_id,body_by,created_by)
        UNION ALL SELECT 1 FROM plan_events WHERE actor_id=?
        UNION ALL SELECT 1 FROM plan_notes WHERE ? IN (author_id,closed_by)
        UNION ALL SELECT 1 FROM plan_files WHERE uploader_id=?
        UNION ALL SELECT 1 FROM plan_milestones WHERE created_by=?
        UNION ALL SELECT 1 FROM task_comments WHERE author_id=?
        UNION ALL SELECT 1 FROM task_files WHERE uploader_id=? LIMIT 1''', (member_id,) * 16).fetchone()
    db.execute('DELETE FROM sessions WHERE user_id=?', (member_id,))
    db.execute('DELETE FROM route_cosigners WHERE member_id=?', (member_id,))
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
            waiting = db.execute('''SELECT COUNT(*) FROM drawings d JOIN projects p ON p.id=d.project_id WHERE p.status<>'closed' AND (
                (d.status='checking' AND d.checker_id=:m) OR (d.status='reviewing' AND d.reviewer_id=:m)
                OR (d.status='approving' AND d.approver_id=:m) OR (d.status='awaiting_stamp' AND d.stamper_id=:m))''', {'m': member_id}).fetchone()[0]
            require(not waiting, f'还有 {waiting} 张图纸等这位成员审签，请先在项目里换人，再停用账号。', 409)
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
    require(':' in (stored or ''), '这个账号还没有设置密码，请联系管理员。', 409)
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


def project_scope_sql(user):
    if user['role'] == 'owner':
        return 'SELECT id FROM projects'
    return '''SELECT id FROM projects WHERE :uid IN (created_by,reviewer_id,approver_id,stamper_id)
              UNION SELECT project_id FROM tasks WHERE :uid IN (assignee_id,created_by)
              UNION SELECT project_id FROM drawings WHERE :uid IN (author_id,checker_id,reviewer_id,approver_id,stamper_id)
              UNION SELECT project_id FROM drawing_sets WHERE :uid IN (author_id,checker_id,reviewer_id,approver_id,stamper_id)
              UNION SELECT project_id FROM route_cosigners WHERE member_id=:uid
              UNION SELECT project_id FROM plan_cards WHERE :uid IN (owner_id,checker_id,reviewer_id)'''


def can_view_project(db, user, project_id):
    return db.execute(f'SELECT :pid IN ({project_scope_sql(user)})',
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
    # 第五十六版：交底日期、工时口径；新建时还有用哪几份模板、各专业先交给谁、要不要自动建任务。
    kickoff = plan_date(data.get('kickoff_at', old.get('kickoff_at', '')), '交底日期')
    require(not (kickoff and due) or kickoff <= due[:10], '项目截止日期不能早于启动日期。')
    basis = data.get('hours_basis', old.get('hours_basis', '')) or ''
    require(basis in ('',) + PLAN_BASIS, '请选择有效的工时口径。')
    templates = plan_template_keys(data.get('templates'), db) if isinstance(data.get('templates'), list) else ['standard']
    # 第五十七版：新建项目时负责人可以直接改每个步骤的日期，键是「阶段:步骤」，值是 [计划开始, 计划完成]。
    step_dates = {}
    if not project_id and isinstance(data.get('plan_dates'), dict):
        for key, pair in list(data['plan_dates'].items())[:300]:
            if not (isinstance(key, str) and isinstance(pair, (list, tuple)) and len(pair) == 2):
                continue
            first, last = plan_date(pair[0], '计划开始'), plan_date(pair[1], '计划完成')
            require(first and last, '步骤的计划开始和计划完成都要填。')
            require(first <= last, '步骤的计划开始不能晚于计划完成。')
            step_dates[key] = (first, last)
    if not project_id:
        gone = {a['key'] for a in plan_areas(db, True) if a['deleted']}
        require(not gone & set(templates), '选的流程已经被删除，请重新选择。', 409)
    owners = data.get('owners') if isinstance(data.get('owners'), dict) else {}
    # 第五十八版：键可以是阶段（这一段的步骤都交给他），也可以是「阶段:步骤」或「阶段:步骤:第几个分支」（一步一个人）。
    owners = {str(key): plan_member(db, value) for key, value in list(owners.items())[:400] if value not in (None, '')}
    route = {key: ident(data.get(key, old.get(key)), key, optional=True) for key in ROUTE}
    if any(route.values()):
        check_route(db, route)
    if old and any(old[k] != route[k] for k in ROUTE):
        check_route(db,route)
        require(not db.execute("SELECT 1 FROM drawings d JOIN drawing_sets s ON d.set_id=s.id WHERE s.project_id=? AND s.status<>'stamped' AND d.status='stamped' LIMIT 1",(project_id,)).fetchone(),'部分盖章的包需先完成，再更换岗位。',409)
        for d in rows(db, "SELECT id,version,author_id,checker_id FROM drawings WHERE project_id=? AND status<>'stamped'", (project_id,)):
            require(len(set([*route.values(),d['author_id'],d['checker_id']])) == 5, '新岗位与在途图纸的设计人或标准化员重复。',409)
            archive_review_signatures(db,d['id'],d['version'])
        for table in ('drawings','drawing_sets'):
            db.execute(f"UPDATE {table} SET reviewer_id=?,approver_id=?,stamper_id=?,status=CASE WHEN status='draft' THEN 'draft' ELSE 'checking' END,updated_at=? WHERE project_id=? AND status<>'stamped'", (*route.values(),t,project_id))
        db.execute("UPDATE drawing_sets SET revision=revision+1 WHERE project_id=? AND status<>'stamped'",(project_id,))
        db.execute("DELETE FROM stage_signoffs WHERE (kind='drawing' AND item_id IN (SELECT id FROM drawings WHERE project_id=?)) "
                   "OR (kind='set' AND item_id IN (SELECT id FROM drawing_sets WHERE project_id=?))", (project_id, project_id))
    if project_id:
        one(db, 'projects', project_id)
        if status == 'closed':
            require(not db.execute("SELECT 1 FROM dispatch_requests WHERE project_id=? AND status='pending' LIMIT 1", (project_id,)).fetchone(), '项目还有待处理的跨组派工申请。', 409)
            unfinished = db.execute('''SELECT 1 FROM tasks WHERE project_id=? AND status<>'done'
                 UNION ALL SELECT 1 FROM drawings WHERE project_id=? AND status<>'stamped' LIMIT 1''',
                 (project_id, project_id)).fetchone()
            require(not unfinished, '请先处理完该项目的任务和图纸，再归档。', 409)
        # 客户信息不再是项目字段，顺带清掉历史库里的旧值。
        db.execute("UPDATE projects SET code=?,name=?,description=?,status=?,client='',updated_at=? WHERE id=?",
                   (code, name, description, status, t, project_id))
        if status == 'active':
            plan_seed(db, project_id, user['id'])
    else:
        project_id = db.execute('INSERT INTO projects(code,name,description,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
                          (code, name, description, status, user['id'], t, t)).lastrowid
        if status == 'active':
            plan_seed(db, project_id, user['id'], templates, kickoff, basis or 'first', owners, step_dates)
            db.execute('UPDATE plan_flows SET auto_tasks=1 WHERE project_id=?', (project_id,))
            for row in db.execute('SELECT id FROM plan_cards WHERE project_id=? ORDER BY seq,id', (project_id,)).fetchall():
                plan_task_sync(db, user['id'], row[0])
    if status == 'active':
        plan_seed(db, project_id, user['id'])
    db.execute('UPDATE projects SET reviewer_id=?,approver_id=?,stamper_id=?,due_at=?,kickoff_at=?,hours_basis=? WHERE id=?',(*route.values(),due,kickoff,basis,project_id))
    save_cosigners(db, project_id, route, data)
    return project_id


ROUTE = ('reviewer_id','approver_id','stamper_id')


def check_route(db, route):
    require(all(route.get(k) for k in ROUTE), '请管理员在项目中设置总负责人、批准人和内勤盖章人。',409)
    people = [one(db,'members',route[k]) for k in ROUTE]
    require(all(p['active'] for p in people) and len({p['id'] for p in people}) == 3, '项目岗位须由三位不同的在职人员担任。',409)
    require(people[1]['role']=='owner', '项目批准人须为超级管理员。',409)


# ---------- 设计计划（2026-12-03，第五十四版） ----------
# 公司要求每个项目都按同一个框架走：两个阶段、九张卡片，各占固定的比重，项目进度按比重算出来。
#   设计准备（占项目 40%）：方案交底 15、DFMEA 分析 15、项目物料成本分析 15、长周期物料请购 15、设计提资图 40
#   设计生产（占项目 60%）：物料请购 15、项目图纸 60、物料清单 15、输出资料 10
# 每张卡片有负责人、计划起止日期、实际起止日期；「设计提资图」和「项目图纸」下面可以再加图纸类型卡片。
# 各卡片的规矩（来自部门的手写要求）：
#   方案交底      不走审批；内容是一份大家共用的草稿，项目里的人都能改。
#   DFMEA 分析    不要求交付物；本项目不需要时，负责人自己就能标成「不需要」，算完成。
#   长周期物料请购 必须上传请购清单，再走 自审 → 组长校对 → 审核，和预请购的审批一致。
#   设计提资图、项目图纸  按图纸类型拆成小卡片，各有负责人和日期；小卡片全做完，这张卡片才算完成。
PLAN_MODES = ('plain', 'shared', 'approval', 'group')
# 第五十七版：普通步骤和图纸集是同一种步骤，下面都可以分出分支（子步骤），名下都可以交图纸。
PLAN_BRANCH = ('plain', 'group')
# 部门的标准流程。管理员可以在「计划」页里改，改过的存在 plan_flows 里 project_id=0 的那一行；没改过就用这一份。
PLAN_STANDARD = (
    {'key': 'prepare', 'title': '设计准备', 'share': 40, 'steps': (
        {'key': 'briefing', 'title': '方案交底', 'weight': 15, 'mode': 'shared', 'optional': 0, 'guide': '预分配设计人员\n方案交底'},
        {'key': 'dfmea', 'title': 'DFMEA 分析', 'weight': 15, 'mode': 'plain', 'optional': 1, 'guide': '组建 DFMEA 团队\n组织 DFMEA 分析'},
        {'key': 'cost', 'title': '项目物料成本分析', 'weight': 15, 'mode': 'plain', 'optional': 0, 'guide': '分析项目物料成本'},
        {'key': 'longlead', 'title': '长周期物料请购', 'weight': 15, 'mode': 'approval', 'optional': 0, 'guide': '准备长周期物料预采购单\n校对审核预请清单'},
        {'key': 'input', 'title': '设计提资图', 'weight': 40, 'mode': 'group', 'optional': 0, 'guide': '与客户确认设计提资图纸'},
    )},
    {'key': 'produce', 'title': '设计生产', 'share': 60, 'steps': (
        {'key': 'requisition', 'title': '物料请购', 'weight': 15, 'mode': 'plain', 'optional': 0, 'guide': '提交物料请购'},
        {'key': 'drawings', 'title': '项目图纸', 'weight': 60, 'mode': 'group', 'optional': 0,
         'guide': '专业设计（结构、电气、暖通并行）\n组织设计评审\n落实改善项并闭环\n校对审核设计图纸\n电子签章与受控下发'},
        {'key': 'bom', 'title': '物料清单', 'weight': 15, 'mode': 'plain', 'optional': 0, 'guide': '在 PLM 建立 BOM 并下发 SAP\n复盘项目物料设计成本'},
        {'key': 'output', 'title': '输出资料', 'weight': 10, 'mode': 'plain', 'optional': 0, 'guide': '准备随货资料清单\n整理交付资料，非标项闭环'},
    )},
)
PLAN_PHASES_MAX = 6
PLAN_STEPS_MAX = 12
PLAN_STATES = ('todo', 'active', 'check', 'review', 'done', 'skipped')
PLAN_OPEN = ('todo', 'active', 'check', 'review')
PLAN_ACTIONS = ('start', 'done', 'skip', 'reopen', 'submit', 'check', 'approve', 'return')
PLAN_FILE_LIMIT = 50 * 1024 * 1024
PLAN_FILES_MAX = 40
PLAN_SHEETS_MAX = 80
PLAN_BODY_LIMIT = 20000


def plan_standard(db):
    """部门现在用的标准流程：[{key,title,share,steps:[{key,title,weight,mode,optional,guide}]}]。"""
    row = db.execute('SELECT phases FROM plan_flows WHERE project_id=0').fetchone()
    if row:
        try:
            return json.loads(row[0])
        except ValueError:
            pass
    return [{**phase, 'steps': [dict(step) for step in phase['steps']]} for phase in PLAN_STANDARD]


def plan_flow(db, project_id):
    """一个项目的阶段：[{key,title,share}]。老数据没有这一行时按标准流程的阶段算。"""
    row = db.execute('SELECT phases FROM plan_flows WHERE project_id=?', (project_id,)).fetchone()
    if row:
        try:
            return json.loads(row[0])
        except ValueError:
            pass
    return [{'key': p['key'], 'title': p['title'], 'share': p['share']} for p in plan_standard(db)]


def plan_manager(user, project):
    """项目层面管计划的人：管理员，以及项目的创建人、总负责人（审核）、批准人。"""
    return manages(user) or user['id'] in (project['created_by'], project.get('reviewer_id'), project.get('approver_id'))


def plan_team(db, user):
    """组长名下的人（含自己）。不是组长返回空集合。"""
    return set(subtree_ids(db, user['id'])) if user['role'] == 'lead' else set()


def plan_rights(user, project, card, team=()):
    """这个人对这张卡片能做什么。组长管本专业的卡片和自己组员名下的卡片。"""
    manager = plan_manager(user, project)
    lead = user['role'] == 'lead' and bool(
        (card['discipline'] and card['discipline'] == (user.get('discipline') or ''))
        or (card['owner_id'] is not None and card['owner_id'] in team))
    owner = card['owner_id'] == user['id']
    return {'manager': manager, 'manage': manager or lead, 'update': manager or lead or owner, 'owner': owner}


def plan_card(db, user, card_id, write=False):
    card = one(db, 'plan_cards', card_id)
    require(can_view_project(db, user, card['project_id']), '记录不存在或不可访问。', 404)
    project = one(db, 'projects', card['project_id'])
    if write:
        require(project['status'] != 'closed', '项目已归档，不可修改。', 409)
    return card, project, plan_rights(user, project, card, plan_team(db, user))


def plan_date(value, name):
    if value in (None, ''):
        return ''
    value = str(value).strip()[:10]
    try:
        require(bool(re.fullmatch(r'\d{4}-\d{2}-\d{2}', value)), f'请填写有效的{name}。')
        datetime.strptime(value, '%Y-%m-%d')
    except ValueError as exc:
        raise Problem(f'请填写有效的{name}。') from exc
    require('2000-01-01' <= value <= '2100-12-31', f'请填写有效的{name}。')
    return value


def plan_member(db, value, name='负责人'):
    member_id = ident(value, name, optional=True)
    if member_id is None:
        return None
    person = one(db, 'members', member_id)
    require(person['active'] and person['role'] != 'developer', f'请选择在职的{name}。', 409)
    return member_id


def plan_name(db, member_id):
    row = db.execute('SELECT name FROM members WHERE id=?', (member_id,)).fetchone() if member_id else None
    return row[0] if row else '未指定'


def plan_log(db, card, actor_id, action, detail=''):
    db.execute('INSERT INTO plan_events(card_id,project_id,actor_id,action,detail,created_at) VALUES (?,?,?,?,?,?)',
               (card['id'], card['project_id'], actor_id, action, detail[:500], now()))


def plan_children(db, card_id):
    return rows(db, 'SELECT * FROM plan_cards WHERE parent_id=? ORDER BY seq,id', (card_id,))


def plan_sync_parent(db, parent_id):
    """图纸类型卡片一动，上面那张卡片的状态和实际日期跟着算：全部做完才算完成。"""
    if not parent_id:
        return
    kids = plan_children(db, parent_id)
    if not kids:
        db.execute("UPDATE plan_cards SET status='todo',actual_start='',actual_end='',updated_at=? WHERE id=? AND status<>'skipped'", (now(), parent_id))
        return
    closed = [k for k in kids if k['status'] in ('done', 'skipped')]
    started = [k['actual_start'] for k in kids if k['actual_start']]
    first = min(started) if started else ''
    if len(closed) == len(kids):
        finished = [k['actual_end'] for k in kids if k['actual_end']]
        last = max(finished) if finished else now()[:10]
        db.execute("UPDATE plan_cards SET status='done',actual_start=?,actual_end=?,updated_at=? WHERE id=?", (first or last, last, now(), parent_id))
    elif closed or started:
        db.execute("UPDATE plan_cards SET status='active',actual_start=?,actual_end='',updated_at=? WHERE id=?", (first or now()[:10], now(), parent_id))
    else:
        db.execute("UPDATE plan_cards SET status='todo',actual_start='',actual_end='',updated_at=? WHERE id=?", (now(), parent_id))
    plan_task_sync(db, None, parent_id)


def plan_update(db, user, card_id, data):
    """改负责人、计划日期；图纸类型卡片还能改名称、单元和专业。

    计划日期随时可以改，不用写原因。卡片已经开始、或者原定的完成日期已经过了再改，
    就算一次「改期」：卡片上的改期次数加一，原来靠表格备注里写「延期 2 次」的事在这里有了记录。
    """
    card, project, rights = plan_card(db, user, card_id, write=True)
    require(rights['update'], '只有这张卡片的负责人、组长或项目负责人可以修改。', 403)
    grouped = card['mode'] in PLAN_BRANCH and bool(db.execute('SELECT 1 FROM plan_cards WHERE parent_id=? LIMIT 1', (card['id'],)).fetchone())
    owner = card['owner_id']
    if 'owner_id' in data:
        owner = plan_member(db, data['owner_id'])
        require(owner == card['owner_id'] or rights['manage'], '只有组长或项目负责人可以更换负责人。', 403)
        require(owner in (None, card['owner_id']) or rights['manager'] or owner in plan_team(db, user), '组长只能把步骤交给本组的人；别的组的人请项目负责人安排。', 403)
    start = plan_date(data['start_at'], '计划开始日期') if 'start_at' in data else card['start_at']
    due = plan_date(data['due_at'], '计划完成日期') if 'due_at' in data else card['due_at']
    moved = start != card['start_at'] or due != card['due_at']
    require(not (moved and grouped), '这张卡片的日期由下面的图纸卡片决定，请改图纸卡片的日期。', 409)
    require(not (start and due) or start <= due, '计划完成日期不能早于计划开始日期。')
    title, unit, discipline = card['title'], card['unit'], card['discipline']
    if card['parent_id']:
        if 'title' in data:
            title = text(data, 'title', '卡片名称', 60, True)
        if 'unit' in data:
            unit = text(data, 'unit', '单元', 60)
        if 'discipline' in data:
            discipline = data.get('discipline') or ''
            require(discipline in ('',) + DESIGN_DISCIPLINES, '请选择有效的专业。')
        require((title, unit, discipline) == (card['title'], card['unit'], card['discipline']) or rights['manage'], '只有组长或项目负责人可以修改卡片名称。', 403)
    reason = text(data, 'reason', '改期原因', 200)
    today = now()[:10]
    replan = bool(card['due_at']) and due != card['due_at'] and (card['status'] != 'todo' or card['due_at'] < today)
    # 第五十八版：改期不再要求写原因（写了照样记下来）；改期次数照记。
    notes = []
    if moved:
        new = f"{start or '未定'} 至 {due or '未定'}"
        notes.append(f"计划 {card['start_at'] or '未定'} 至 {card['due_at'] or '未定'} 改为 {new}" if card['start_at'] or card['due_at'] else f'计划定为 {new}')
    if owner != card['owner_id']:
        notes.append(f"负责人 {plan_name(db, card['owner_id'])} 改为 {plan_name(db, owner)}" if card['owner_id'] is not None else f'负责人定为 {plan_name(db, owner)}')
    if (title, unit) != (card['title'], card['unit']):
        notes.append(f'名称改为 {title}' + (f'（{unit}）' if unit else ''))
    if discipline != card['discipline']:
        notes.append(f"专业改为 {discipline or '不分专业'}")
    if not notes:
        return card['id']
    db.execute('UPDATE plan_cards SET owner_id=?,start_at=?,due_at=?,title=?,unit=?,discipline=?,changes=changes+?,updated_at=? WHERE id=?',
               (owner, start, due, title, unit, discipline, 1 if replan else 0, now(), card['id']))
    plan_log(db, card, user['id'], 'replan' if replan else 'update', '；'.join(notes) + (f'。原因：{reason}' if reason and moved else ''))
    return card['id']


def plan_shift_later(db, user, card, days):
    """一个步骤往后拖了几天，后面还没开始的步骤跟着顺延同样的天数。

    表格里拖一个日期，后面每一格都要手改；这里一次改完，每个被顺延的步骤留一条记录。已经开始的步骤不动：它们的日期由负责人自己改，要写原因。
    """
    project = one(db, 'projects', card['project_id'])
    require(plan_manager(user, project), '只有项目负责人或管理员可以顺延后面的步骤。', 403)
    order = {p['key']: i for i, p in enumerate(plan_flow(db, card['project_id']))}
    rank = lambda c: (order.get(c['phase'], 99), c['seq'], c['id'])  # noqa: E731
    top = one(db, 'plan_cards', card['parent_id']) if card['parent_id'] else card
    move = lambda value: (datetime.strptime(value[:10], '%Y-%m-%d') + timedelta(days=days)).strftime('%Y-%m-%d') if value else ''  # noqa: E731
    count = 0
    # 按专业的计划里各专业是并行的：电气往后拖，只顺延电气后面的步骤，不动机械和暖通。项目启动往后拖，所有专业一起顺延。
    areas = db.execute('SELECT templates FROM plan_flows WHERE project_id=?', (card['project_id'],)).fetchone()
    parallel = bool(areas and areas[0]) and top['phase'] != 'kickoff'
    for step in rows(db, 'SELECT * FROM plan_cards WHERE project_id=? AND parent_id IS NULL', (card['project_id'],)):
        if rank(step) <= rank(top) or (parallel and step['phase'] != top['phase']):
            continue
        for target in [step] + plan_children(db, step['id']):
            if target['status'] != 'todo' or not (target['start_at'] or target['due_at']):
                continue
            start, due = move(target['start_at']), move(target['due_at'])
            db.execute('UPDATE plan_cards SET start_at=?,due_at=?,updated_at=? WHERE id=?', (start, due, now(), target['id']))
            plan_log(db, target, user['id'], 'update', f"随「{card['title']}」顺延 {days} 天：计划改为 {start or '未定'} 至 {due or '未定'}")
            plan_task_sync(db, user['id'], target['id'])
            count += 1
    return count


def plan_update_card(db, user, card_id, data):
    """改一张卡片；带 shift 时，完成日期往后改了几天，后面还没开始的步骤一起顺延。"""
    before = one(db, 'plan_cards', card_id)
    if any(key in data for key in ('owner_id', 'start_at', 'due_at', 'title', 'unit', 'discipline')):
        plan_update(db, user, card_id, data)
    plan_update_extra(db, user, card_id, data)
    plan_task_sync(db, user['id'], card_id)
    after = one(db, 'plan_cards', card_id)
    shifted = 0
    if data.get('shift') and before['due_at'] and after['due_at'] > before['due_at']:
        days = (datetime.strptime(after['due_at'][:10], '%Y-%m-%d') - datetime.strptime(before['due_at'][:10], '%Y-%m-%d')).days
        shifted = plan_shift_later(db, user, after, days)
    return {'id': card_id, 'shifted': shifted, 'updated_at': after['updated_at']}


def plan_setup(db, user, project_id, data):
    """一次排好整个项目：把九张卡片的负责人和日期按一张表提交。"""
    project = open_project(db, project_id)
    require(can_view_project(db, user, project_id), '记录不存在或不可访问。', 404)
    require(plan_manager(user, project), '只有项目负责人或管理员可以排计划。', 403)
    items = data.get('items')
    require(isinstance(items, list) and 0 < len(items) <= 200, '没有要保存的内容。')
    reason = text(data, 'reason', '改期原因', 200)
    for item in items:
        require(isinstance(item, dict), '计划内容格式不正确。')
        card = one(db, 'plan_cards', ident(item.get('id'), '卡片'))
        require(card['project_id'] == project_id, '卡片不属于这个项目。', 409)
        change = {key: item[key] for key in ('owner_id', 'start_at', 'due_at') if key in item}
        plan_update(db, user, card['id'], {**change, 'reason': reason})
        plan_task_sync(db, user['id'], card['id'])
    return {'ok': True}


def plan_action(db, user, card_id, data):
    card, project, rights = plan_card(db, user, card_id, write=True)
    action = choice(data, 'action', '操作', PLAN_ACTIONS)
    note = text(data, 'note', '说明', 300)
    t, today, status = now(), now()[:10], card['status']
    grouped = card['mode'] in PLAN_BRANCH and bool(db.execute('SELECT 1 FROM plan_cards WHERE parent_id=? LIMIT 1', (card['id'],)).fetchone())
    approval, optional = card['mode'] == 'approval', bool(card['optional'])
    on = plan_date(data.get('on'), '日期') or today
    require(on <= today, '实际日期不能晚于今天。')
    label = ''
    if action in ('start', 'done', 'skip', 'reopen'):
        require(rights['update'], '只有这张卡片的负责人、组长或项目负责人可以推进。', 403)
    if action == 'start':
        require(status == 'todo', '这张卡片已经开始或已经结束。', 409)
        require(not grouped, '这张卡片的进度由下面的图纸卡片决定。', 409)
        db.execute("UPDATE plan_cards SET status='active',actual_start=?,updated_at=? WHERE id=?", (on, t, card['id']))
        label = f'开始（{on}）'
    elif action == 'done':
        require(status in ('todo', 'active'), '这张卡片已经完成，或者正在审批。', 409)
        require(not grouped, '请把下面的图纸卡片逐张完成，这张卡片会自动完成。', 409)
        require(not approval, '这张卡片要先上传清单并提交校对，审核通过后才算完成。', 409)
        require(not plan_sheet_stats(db, card['id'])[1], '名下还有图纸没盖章，全部盖章后这个步骤会自动完成。', 409)
        begin = card['actual_start'] or on
        require(begin <= on, '完成日期不能早于开始日期。')
        db.execute("UPDATE plan_cards SET status='done',actual_start=?,actual_end=?,updated_at=? WHERE id=?", (begin, on, t, card['id']))
        label = f'完成（{on}）'
    elif action == 'skip':
        require(status in ('todo', 'active'), '只有还没完成的卡片可以标为不需要。', 409)
        require(not grouped, '下面还有图纸卡片，请先处理或删除它们。', 409)
        require(rights['manage'] or optional, '这张卡片是必做的，只有组长或项目负责人可以标为不需要。', 403)
        require(optional or note, '请写明为什么本项目不需要这张卡片。')
        db.execute("UPDATE plan_cards SET status='skipped',actual_end=?,skip_note=?,updated_at=? WHERE id=?", (today, note, t, card['id']))
        label = '标为本项目不需要' + (f'：{note}' if note else '')
    elif action == 'reopen':
        require(status in ('done', 'skipped'), '只有已完成或标为不需要的卡片可以重新打开。', 409)
        require(not grouped, '这张卡片的进度由下面的图纸卡片决定。', 409)
        require(not (approval and status == 'done') or rights['manager'], '审核通过的请购清单只有项目负责人可以重新打开。', 403)
        back = 'active' if card['actual_start'] and status == 'done' else 'todo'
        db.execute("UPDATE plan_cards SET status=?,actual_end='',skip_note='',flow_note='',updated_at=? WHERE id=?", (back, t, card['id']))
        label = '重新打开' + (f'：{note}' if note else '')
    elif action == 'submit':
        require(approval, '这张卡片不需要审批。', 409)
        require(rights['update'], '只有这张卡片的负责人可以提交。', 403)
        require(status in ('todo', 'active'), '这张卡片已经提交或已经完成。', 409)
        require(db.execute('SELECT 1 FROM plan_files WHERE card_id=? LIMIT 1', (card['id'],)).fetchone(), '请先上传要审批的清单。', 409)
        checker = plan_member(db, data.get('checker_id'), '校对人')
        reviewer = plan_member(db, data.get('reviewer_id'), '审核人')
        require(checker and reviewer, '请选择校对的组长和审核人。')
        require(checker != reviewer and not {checker, reviewer} & {user['id'], card['owner_id']}, '提交人、校对人和审核人须是三位不同的人。', 409)
        db.execute("UPDATE plan_cards SET status='check',checker_id=?,reviewer_id=?,flow_note='',actual_start=CASE WHEN actual_start='' THEN ? ELSE actual_start END,updated_at=? WHERE id=?",
                   (checker, reviewer, today, t, card['id']))
        label = f'自审完成，提交 {plan_name(db, checker)} 校对'
    elif action == 'check':
        require(status == 'check', '这张卡片现在不在校对环节。', 409)
        require(user['id'] == card['checker_id'], '只有指定的校对人可以校对。', 403)
        db.execute("UPDATE plan_cards SET status='review',updated_at=? WHERE id=?", (t, card['id']))
        label = f'校对通过，交 {plan_name(db, card["reviewer_id"])} 审核' + (f'：{note}' if note else '')
    elif action == 'approve':
        require(status == 'review', '这张卡片现在不在审核环节。', 409)
        require(user['id'] == card['reviewer_id'], '只有指定的审核人可以审核。', 403)
        db.execute("UPDATE plan_cards SET status='done',actual_end=?,updated_at=? WHERE id=?", (today, t, card['id']))
        label = '审核通过' + (f'：{note}' if note else '')
    else:
        require(status in ('check', 'review'), '这张卡片现在不在审批中。', 409)
        holder = card['checker_id'] if status == 'check' else card['reviewer_id']
        require(user['id'] == holder, '只有当前环节的处理人可以退回。', 403)
        require(note, '请写明退回的原因。')
        db.execute("UPDATE plan_cards SET status='active',flow_note=?,updated_at=? WHERE id=?", (note, t, card['id']))
        label = f'退回修改：{note}'
    plan_log(db, card, user['id'], action, label)
    plan_sync_parent(db, card['parent_id'])
    plan_task_sync(db, user['id'], card['id'])
    return card['id']


def plan_add(db, user, data):
    """在「设计提资图」或「项目图纸」下面加图纸类型卡片；titles 可以一次加几张。"""
    parent = one(db, 'plan_cards', ident(data.get('parent_id'), '卡片'))
    require(can_view_project(db, user, parent['project_id']), '记录不存在或不可访问。', 404)
    project = open_project(db, parent['project_id'])
    require(parent['mode'] in PLAN_BRANCH and not parent['parent_id'], '要审批的步骤和共用草稿下面不能分出分支。', 409)
    require(parent['status'] != 'skipped', '这张卡片已标为不需要，请先重新打开。', 409)
    titles = data.get('titles') if isinstance(data.get('titles'), list) else [data.get('title')]
    titles = [str(value).strip() for value in titles if isinstance(value, str) and value.strip()]
    require(titles, '请填写分支名称。')
    require(all(len(value) <= 60 for value in titles), '分支名称不能超过 60 字。')
    unit = text(data, 'unit', '单元', 60)
    discipline = data.get('discipline') or ''
    require(discipline in ('',) + DESIGN_DISCIPLINES, '请选择有效的专业。')
    owner = plan_member(db, data.get('owner_id'))
    probe = {'discipline': discipline, 'owner_id': owner}
    rights = plan_rights(user, project, probe, plan_team(db, user))
    require(rights['manage'], '只有项目负责人，或本专业的组长，可以加图纸卡片。', 403)
    require(owner is None or rights['manager'] or owner in plan_team(db, user), '组长只能把步骤交给本组的人；别的组的人请项目负责人安排。', 403)
    start = plan_date(data.get('start_at'), '计划开始日期')
    due = plan_date(data.get('due_at'), '计划完成日期')
    require(not (start and due) or start <= due, '计划完成日期不能早于计划开始日期。')
    count, seq = db.execute('SELECT COUNT(*),COALESCE(MAX(seq),0) FROM plan_cards WHERE parent_id=?', (parent['id'],)).fetchone()
    require(count + len(titles) <= PLAN_SHEETS_MAX, f'一个步骤下面最多 {PLAN_SHEETS_MAX} 个分支。', 409)
    taken = {(r[0], r[1]) for r in db.execute('SELECT title,unit FROM plan_cards WHERE parent_id=?', (parent['id'],))}
    t, ids = now(), []
    for title in dict.fromkeys(titles):
        require((title, unit) not in taken, f'已经有「{title}」这张卡片了。' if not unit else f'「{unit}」下面已经有「{title}」了。', 409)
        seq += 1
        card_id = db.execute('INSERT INTO plan_cards(project_id,parent_id,phase,kind,title,unit,discipline,weight,seq,owner_id,start_at,due_at,created_by,created_at,updated_at) '
                             "VALUES (?,?,?,'sheet',?,?,?,0,?,?,?,?,?,?,?)",
                             (parent['project_id'], parent['id'], parent['phase'], title, unit, discipline, seq, owner, start, due, user['id'], t, t)).lastrowid
        ids.append(card_id)
        plan_task_sync(db, user['id'], card_id)
    plan_log(db, parent, user['id'], 'add', '新增图纸卡片：' + '、'.join(dict.fromkeys(titles)) + (f'（{unit}）' if unit else ''))
    plan_sync_parent(db, parent['id'])
    return {'ids': ids}


def plan_tasks_drop(db, card_ids):
    """步骤删掉了，它带出来的那条任务跟着走：没做完、下面也没挂东西的删掉；其余的留作记录，不再跟着步骤。"""
    marks = ','.join('?' * len(card_ids))
    for row in db.execute(f'SELECT id,status FROM tasks WHERE auto=1 AND plan_card_id IN ({marks})', list(card_ids)).fetchall():
        task_id = row['id']
        kept = (row['status'] == 'done'
                or db.execute('SELECT 1 FROM tasks WHERE parent_id=? LIMIT 1', (task_id,)).fetchone()
                or db.execute('SELECT 1 FROM drawings WHERE task_id=? LIMIT 1', (task_id,)).fetchone()
                or db.execute('SELECT 1 FROM drawing_sets WHERE task_id=? LIMIT 1', (task_id,)).fetchone()
                or db.execute('SELECT 1 FROM dispatch_requests WHERE ? IN (task_id,parent_id) LIMIT 1', (task_id,)).fetchone())
        if kept:
            db.execute('UPDATE tasks SET plan_card_id=NULL,auto=0,updated_at=? WHERE id=?', (now(), task_id))
            continue
        db.execute("DELETE FROM nudges WHERE kind='task' AND ref_id=?", (task_id,))
        db.execute('DELETE FROM task_mentions WHERE comment_id IN (SELECT id FROM task_comments WHERE task_id=?)', (task_id,))
        db.execute('DELETE FROM task_comments WHERE task_id=?', (task_id,))
        db.execute('DELETE FROM task_files WHERE task_id=?', (task_id,))
        db.execute('DELETE FROM tasks WHERE id=?', (task_id,))


def plan_delete(db, user, card_id):
    card, project, rights = plan_card(db, user, card_id, write=True)
    require(card['parent_id'], '流程里的步骤请在「编辑流程」里删除；本项目不需要时可以标为不需要。', 409)
    require(rights['manage'], '只有组长或项目负责人可以删除图纸卡片。', 403)
    require(card['status'] != 'done', '已完成的卡片不能删除。', 409)
    parent = one(db, 'plan_cards', card['parent_id'])
    for table in ('plan_events', 'plan_files', 'plan_notes'):
        db.execute(f'DELETE FROM {table} WHERE card_id=?', (card['id'],))
    for table in ('drawings', 'drawing_sets'):
        db.execute(f'UPDATE {table} SET plan_card_id=NULL WHERE plan_card_id=?', (card['id'],))
    plan_tasks_drop(db, [card['id']])
    db.execute('DELETE FROM plan_cards WHERE id=?', (card['id'],))
    plan_log(db, parent, user['id'], 'remove', f"删除图纸卡片：{card['title']}" + (f"（{card['unit']}）" if card['unit'] else ''))
    plan_sync_parent(db, parent['id'])
    return {'id': card['id']}


def plan_body(db, user, card_id, data):
    """方案交底的共用草稿：项目里的人都能改，不走审批。base 是打开时看到的那一版的时间，别人先改过就不覆盖。"""
    card, project, rights = plan_card(db, user, card_id, write=True)
    require(card['mode'] == 'shared', '这张卡片没有共用草稿。', 409)
    body = data.get('body')
    require(isinstance(body, str) and len(body) <= PLAN_BODY_LIMIT and '\x00' not in body, f'内容不能超过 {PLAN_BODY_LIMIT} 字。')
    require(str(data.get('base') or '') == (card['body_at'] or ''), '别人刚改过这份交底。请先看一下最新内容，再把你的改动加进去。', 409)
    if body.strip() == (card['body'] or '').strip():
        return {'id': card['id'], 'body_at': card['body_at'] or ''}
    t = now()
    db.execute('UPDATE plan_cards SET body=?,body_by=?,body_at=?,updated_at=? WHERE id=?', (body.strip(), user['id'], t, t, card['id']))
    recent = db.execute("SELECT actor_id,created_at FROM plan_events WHERE card_id=? AND action='body' ORDER BY id DESC LIMIT 1", (card['id'],)).fetchone()
    # 同一个人半小时内连着改，记录里只留一条，免得历史被「修改交底内容」刷屏。
    if not (recent and recent[0] == user['id'] and recent[1] >= (datetime.now() - timedelta(minutes=30)).isoformat(timespec='seconds')):
        plan_log(db, card, user['id'], 'body', '修改交底内容')
    return {'id': card['id'], 'body_at': t}


def plan_note_add(db, user, card_id, data):
    """卡片上的进展备注；blocker 表示这件事卡住了这张卡片，要有人解决。"""
    card, project, rights = plan_card(db, user, card_id, write=True)
    body = text(data, 'body', '备注', 500, True)
    blocker = 0  # 第五十七版：卡点功能去掉了，备注就是留言
    note_id = db.execute('INSERT INTO plan_notes(card_id,project_id,author_id,body,blocker,created_at) VALUES (?,?,?,?,?,?)',
                         (card['id'], card['project_id'], user['id'], body, blocker, now())).lastrowid
    db.execute('UPDATE plan_cards SET updated_at=? WHERE id=?', (now(), card['id']))
    return {'id': note_id}


def plan_milestones(db, user, index, scope, params):
    """看得到的项目的里程碑：项目里不是任务的日子（到货、发运、客户验厂），甘特图、表格和概览都要标出来。"""
    items = rows(db, f'''SELECT id,project_id,title,due_at,note,done_at,updated_at FROM plan_milestones
        WHERE project_id IN ({scope}) ORDER BY project_id,due_at,id''', params)
    for item in items:
        project = index.get(item['project_id'])
        item['can_edit'] = bool(project and project['status'] != 'closed' and plan_manager(user, project))
    return items


def plan_milestone_save(db, user, data, project_id=None, milestone_id=None):
    """加一个里程碑，或者改它的名称、日期、说明、到没到。只有项目负责人和管理员可以改；项目里的人都看得到。"""
    old = one(db, 'plan_milestones', milestone_id) if milestone_id is not None else None
    project_id = old['project_id'] if old else project_id
    require(can_view_project(db, user, project_id), '记录不存在或不可访问。', 404)
    project = open_project(db, project_id)
    require(plan_manager(user, project), '只有项目负责人或管理员可以改里程碑。', 403)
    title = text(data, 'title', '里程碑名称', 60, True) if old is None or 'title' in data else old['title']
    due = plan_date(data.get('due_at'), '里程碑日期') if old is None or 'due_at' in data else old['due_at']
    require(due, '请填写里程碑的日期。')
    note = text(data, 'note', '说明', 200) if old is None or 'note' in data else old['note']
    done = old['done_at'] if old else None
    if 'done' in data:
        done = (done or now()) if data.get('done') else None
    stamp = now()
    if old:
        db.execute('UPDATE plan_milestones SET title=?,due_at=?,note=?,done_at=?,updated_at=? WHERE id=?', (title, due, note, done, stamp, old['id']))
        return {'id': old['id']}
    require(db.execute('SELECT COUNT(*) FROM plan_milestones WHERE project_id=?', (project_id,)).fetchone()[0] < 60, '一个项目最多 60 个里程碑。', 409)
    return {'id': db.execute('INSERT INTO plan_milestones(project_id,title,due_at,note,done_at,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
                             (project_id, title, due, note, done, user['id'], stamp, stamp)).lastrowid}


def plan_milestone_delete(db, user, milestone_id):
    old = one(db, 'plan_milestones', milestone_id)
    require(can_view_project(db, user, old['project_id']), '记录不存在或不可访问。', 404)
    project = open_project(db, old['project_id'])
    require(plan_manager(user, project), '只有项目负责人或管理员可以改里程碑。', 403)
    db.execute('DELETE FROM plan_milestones WHERE id=?', (old['id'],))
    return {'id': old['id']}


def plan_note_close(db, user, note_id, data):
    note = one(db, 'plan_notes', note_id)
    card, project, rights = plan_card(db, user, note['card_id'], write=True)
    require(note['blocker'] and not note['closed_at'], '这条卡点已经解决了。', 409)
    require(rights['update'] or note['author_id'] == user['id'], '只有提出人、卡片负责人或项目负责人可以标为已解决。', 403)
    how = text(data, 'note', '解决办法', 300)
    db.execute('UPDATE plan_notes SET closed_at=?,closed_by=?,close_note=? WHERE id=?', (now(), user['id'], how, note['id']))
    db.execute('UPDATE plan_cards SET updated_at=? WHERE id=?', (now(), card['id']))
    return {'id': note['id']}


def plan_note_delete(db, user, note_id):
    note = one(db, 'plan_notes', note_id)
    card, project, rights = plan_card(db, user, note['card_id'], write=True)
    require(note['author_id'] == user['id'] or rights['manager'], '只能删除自己写的备注。', 403)
    db.execute('DELETE FROM plan_notes WHERE id=?', (note['id'],))
    db.execute('UPDATE plan_cards SET updated_at=? WHERE id=?', (now(), card['id']))
    return {'id': note['id']}


def plan_files_locked(card):
    return card['mode'] == 'approval' and card['status'] in ('check', 'review', 'done')


def plan_file_add(db, user, card_id, filename, content):
    card, project, rights = plan_card(db, user, card_id, write=True)
    require(rights['update'] or card['mode'] == 'shared', '只有这张卡片的负责人、组长或项目负责人可以上传文件。', 403)
    require(not plan_files_locked(card), '清单已经提交审批，不能再换文件；需要修改请让审批人退回。', 409)
    name = Path(str(filename).replace(chr(92), '/')).name.strip()[:160]
    require(name and name not in ('.', '..'), '文件名无效。')
    require(0 < len(content) <= PLAN_FILE_LIMIT, f'文件单个不能超过 {PLAN_FILE_LIMIT // 1048576} MB。', 413)
    count = db.execute('SELECT COUNT(*) FROM plan_files WHERE card_id=?', (card['id'],)).fetchone()[0]
    require(count < PLAN_FILES_MAX, f'一张卡片最多 {PLAN_FILES_MAX} 个文件。', 409)
    file_id = db.execute('INSERT INTO plan_files(card_id,uploader_id,filename,size,contents,created_at) VALUES (?,?,?,?,?,?)',
                         (card['id'], user['id'], name, len(content), content, now())).lastrowid
    plan_log(db, card, user['id'], 'file', f'上传文件：{name}')
    db.execute('UPDATE plan_cards SET updated_at=? WHERE id=?', (now(), card['id']))
    return {'id': file_id, 'filename': name, 'size': len(content)}


def plan_file(db, user, card_id, file_id):
    plan_card(db, user, card_id)
    row = db.execute('SELECT filename,contents FROM plan_files WHERE id=? AND card_id=?', (file_id, card_id)).fetchone()
    require(row is not None, '这个文件已经不在了。', 404)
    return row['filename'], bytes(row['contents'])


def plan_file_delete(db, user, card_id, file_id):
    card, project, rights = plan_card(db, user, card_id, write=True)
    row = db.execute('SELECT uploader_id,filename FROM plan_files WHERE id=? AND card_id=?', (file_id, card_id)).fetchone()
    require(row is not None, '这个文件已经不在了。', 404)
    require(row['uploader_id'] == user['id'] or rights['manage'], '只能删除自己上传的文件。', 403)
    require(not plan_files_locked(card), '清单已经提交审批，不能删除文件。', 409)
    db.execute('DELETE FROM plan_files WHERE id=?', (file_id,))
    plan_log(db, card, user['id'], 'file', f"删除文件：{row['filename']}")
    db.execute('UPDATE plan_cards SET updated_at=? WHERE id=?', (now(), card['id']))
    return {'id': file_id}


def plan_flow_clean(data):
    """检查一份流程：阶段比重合计 100，每个阶段里各步骤的比重合计 100，名称不重复。返回整理好的阶段列表。"""
    phases = data.get('phases')
    require(isinstance(phases, list) and 1 <= len(phases) <= PLAN_PHASES_MAX, f'流程要有 1 到 {PLAN_PHASES_MAX} 个阶段。')
    clean, phase_keys, step_keys, names, seen_ids = [], set(), set(), set(), set()
    whole = lambda value: isinstance(value, int) and not isinstance(value, bool)
    for phase in phases:
        require(isinstance(phase, dict), '流程格式不正确。')
        title = text(phase, 'title', '阶段名称', 20, True)
        require(title not in {p['title'] for p in clean}, f'有两个阶段都叫「{title}」，请改一个名称。')
        require(whole(phase.get('share')) and 1 <= phase['share'] <= 100, f'「{title}」占项目的比重要在 1 到 100 之间。')
        key = phase.get('key') if isinstance(phase.get('key'), str) else ''
        if not re.fullmatch(r'[a-z][a-z0-9]{0,15}', key) or key in phase_keys:
            key = 'p' + secrets.token_hex(4)
        phase_keys.add(key)
        steps = phase.get('steps')
        require(isinstance(steps, list) and 1 <= len(steps) <= PLAN_STEPS_MAX, f'「{title}」要有 1 到 {PLAN_STEPS_MAX} 个步骤。')
        out = []
        for step in steps:
            require(isinstance(step, dict), '流程格式不正确。')
            name = text(step, 'title', '步骤名称', 30, True)
            require(name not in names, f'有两个步骤都叫「{name}」，请改一个名称。')
            names.add(name)
            require(whole(step.get('weight')) and 1 <= step['weight'] <= 100, f'「{name}」的比重要在 1 到 100 之间。')
            mode = step.get('mode') or 'plain'
            require(mode in PLAN_MODES, f'「{name}」的类型无效。')
            guide = step.get('guide') if isinstance(step.get('guide'), str) else ''
            guide = '\n'.join(line.strip() for line in guide.replace('\r', '').replace('\x00', '').split('\n') if line.strip())
            require(len(guide) <= 400, f'「{name}」的说明不能超过 400 字。')
            step_key = step.get('key') if isinstance(step.get('key'), str) else ''
            if not re.fullmatch(r'[a-z][a-z0-9]{0,15}', step_key) or step_key == 'sheet' or step_key in step_keys:
                step_key = ''
            if step_key:
                step_keys.add(step_key)
            card_id = step.get('id')
            require(card_id is None or (whole(card_id) and card_id > 0 and card_id not in seen_ids), '流程格式不正确。')
            if card_id:
                seen_ids.add(card_id)
            item = {'id': card_id, 'key': step_key, 'title': name, 'weight': step['weight'], 'mode': mode, 'optional': 1 if step.get('optional') else 0, 'guide': guide}
            # 第五十六版：模板里的标准日期、标准工时和默认的图纸卡片（项目自己的流程不带这些，日期和工时在计划表里填）。
            if 'offset' in step or 'days' in step:
                require(whole(step.get('offset')) and 0 <= step['offset'] <= 400 and whole(step.get('days')) and 1 <= step['days'] <= 200, f'「{name}」的标准日期无效：开始在 0 到 400 个工作日之间，工期 1 到 200 个工作日。')
                item.update(offset=step['offset'], days=step['days'])
            if 'hours' in step:
                item['hours'] = plan_hours_value(step['hours'], f'「{name}」的标准工时')
            if 'kids' in step:
                kids = step['kids']
                require(isinstance(kids, list) and len(kids) <= PLAN_KIDS_MAX and all(isinstance(k, dict) for k in kids), f'「{name}」下面最多 {PLAN_KIDS_MAX} 张默认图纸卡片。')
                item['kids'] = [{'title': text(k, 'title', '图纸类型', 60, True), 'hours': plan_hours_value(k.get('hours', 0))} for k in kids] if mode in PLAN_BRANCH else []
                require(len({k['title'] for k in item['kids']}) == len(item['kids']), f'「{name}」下面有重复的图纸卡片。')
            out.append(item)
        total = sum(step['weight'] for step in out)
        require(total == 100, f'「{title}」各步骤的比重合计要等于 100%，现在是 {total}%。')
        clean.append({'key': key, 'title': title, 'share': phase['share'], 'steps': out})
    total = sum(phase['share'] for phase in clean)
    require(total == 100, f'各阶段占项目的比重合计要等于 100%，现在是 {total}%。')
    return clean


def plan_flow_shape(phases, key='key'):
    """用来比较两份流程是不是一样：阶段名称和比重，各步骤的来源、名称、比重、类型。"""
    return [(p['title'], p['share'], [(s[key], s['title'], s['weight'], s['mode'], 1 if s['optional'] else 0) for s in p['steps']]) for p in phases]


def plan_card_used(db, card):
    """这个步骤是不是已经有内容了：开始了、排了图纸卡片在做、传了文件或者写了备注。有内容的步骤不能从流程里删掉。"""
    if card['status'] != 'todo':
        return True
    ids = [card['id']] + [r[0] for r in db.execute('SELECT id FROM plan_cards WHERE parent_id=?', (card['id'],))]
    marks = ','.join('?' * len(ids))
    return bool(db.execute(f"SELECT 1 FROM plan_cards WHERE parent_id=? AND status<>'todo' LIMIT 1", (card['id'],)).fetchone()
                or db.execute(f'SELECT 1 FROM plan_files WHERE card_id IN ({marks}) LIMIT 1', ids).fetchone()
                or db.execute(f'SELECT 1 FROM plan_notes WHERE card_id IN ({marks}) LIMIT 1', ids).fetchone()
                or db.execute(f'SELECT 1 FROM drawings WHERE plan_card_id IN ({marks}) LIMIT 1', ids).fetchone()
                or db.execute(f'SELECT 1 FROM drawing_sets WHERE plan_card_id IN ({marks}) LIMIT 1', ids).fetchone())


def plan_card_drop(db, card_id):
    ids = [card_id] + [r[0] for r in db.execute('SELECT id FROM plan_cards WHERE parent_id=?', (card_id,))]
    marks = ','.join('?' * len(ids))
    for table in ('plan_events', 'plan_files', 'plan_notes'):
        db.execute(f'DELETE FROM {table} WHERE card_id IN ({marks})', ids)
    for table in ('drawings', 'drawing_sets'):
        db.execute(f'UPDATE {table} SET plan_card_id=NULL WHERE plan_card_id IN ({marks})', ids)
    plan_tasks_drop(db, ids)
    db.execute('DELETE FROM plan_cards WHERE parent_id=?', (card_id,))
    db.execute('DELETE FROM plan_cards WHERE id=?', (card_id,))


def plan_flow_save(db, user, project_id, data):
    """项目负责人调整本项目的流程：增删步骤、改名称和比重、换顺序、换类型，阶段也可以改。

    已经有内容的步骤不能删，也不能换类型（内容会对不上）；名称、比重和顺序随时可以改。
    base 是打开编辑时看到的那一版的时间，别人先改过就不覆盖。
    """
    project = open_project(db, project_id)
    require(can_view_project(db, user, project_id), '记录不存在或不可访问。', 404)
    require(plan_manager(user, project), '只有项目负责人或管理员可以调整流程。', 403)
    current = db.execute('SELECT updated_at FROM plan_flows WHERE project_id=?', (project_id,)).fetchone()
    require(str(data.get('base') or '') == (current[0] if current else ''), '别人刚改过这个项目的流程。请关掉重新打开，再做你的调整。', 409)
    phases = plan_flow_clean(data)
    existing = {c['id']: c for c in rows(db, 'SELECT * FROM plan_cards WHERE project_id=? AND parent_id IS NULL', (project_id,))}
    standard = plan_base(db, project_id)
    standard_keys = {s['key'] for p in standard for s in p['steps']}
    kept = {step['id'] for phase in phases for step in phase['steps'] if step['id']}
    require(kept <= set(existing), '有一个步骤已经被别人删除。请关掉重新打开，再做你的调整。', 409)
    for card_id in set(existing) - kept:
        card = existing[card_id]
        require(not plan_card_used(db, card), f"「{card['title']}」已经开始或已有文件、备注，不能删除。本项目不需要它时，可以在卡片上标为不需要。", 409)
    taken = {existing[i]['kind'] for i in kept if existing[i]['kind']}
    t, seq, notes = now(), 0, []
    for card_id in set(existing) - kept:
        notes.append(f"删除步骤 {existing[card_id]['title']}")
        plan_card_drop(db, card_id)
    for phase in phases:
        for step in phase['steps']:
            seq += 1
            card = existing.get(step['id'])
            if card is None:
                kind = step['key'] if step['key'] in standard_keys and step['key'] not in taken else ''
                taken.add(kind)
                step['kind'] = kind
                db.execute('INSERT INTO plan_cards(project_id,phase,kind,title,weight,seq,mode,optional,guide,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
                           (project_id, phase['key'], kind, step['title'], step['weight'], seq, step['mode'], step['optional'], step['guide'], user['id'], t, t))
                notes.append(f"新增步骤 {step['title']}")
                continue
            step['kind'] = card['kind']
            if step['mode'] != card['mode']:
                require(not plan_card_used(db, card) and not db.execute('SELECT 1 FROM plan_cards WHERE parent_id=? LIMIT 1', (card['id'],)).fetchone(),
                        f"「{card['title']}」已经开始或已有内容，不能再换类型。", 409)
            changed = [label for label, old, new in (('名称', card['title'], step['title']), ('比重', card['weight'], step['weight']), ('类型', card['mode'], step['mode'])) if old != new]
            if changed or (card['phase'], card['seq'], card['optional'], card['guide']) != (phase['key'], seq, step['optional'], step['guide']):
                db.execute('UPDATE plan_cards SET phase=?,title=?,weight=?,seq=?,mode=?,optional=?,guide=?,updated_at=? WHERE id=?',
                           (phase['key'], step['title'], step['weight'], seq, step['mode'], step['optional'], step['guide'], t, card['id']))
                db.execute('UPDATE plan_cards SET phase=? WHERE parent_id=?', (phase['key'], card['id']))
            if changed:
                detail = '；'.join(f"{label} {old} 改为 {new}" for label, old, new in (('名称', card['title'], step['title']), ('比重', f"{card['weight']}%", f"{step['weight']}%")) if old != new)
                plan_log(db, card, user['id'], 'flow', '流程调整' + (f'：{detail}' if detail else '：更换类型'))
                notes.append(f"调整步骤 {step['title']}")
    custom = 0 if plan_flow_shape(phases, 'kind') == plan_flow_shape(standard) else 1
    if current:
        db.execute('UPDATE plan_flows SET phases=?,custom=?,updated_by=?,updated_at=? WHERE project_id=?',
                   (json.dumps([{'key': p['key'], 'title': p['title'], 'share': p['share']} for p in phases], ensure_ascii=False), custom, user['id'], t, project_id))
    else:
        db.execute('INSERT INTO plan_flows(project_id,phases,custom,updated_by,updated_at) VALUES (?,?,?,?,?)',
                   (project_id, json.dumps([{'key': p['key'], 'title': p['title'], 'share': p['share']} for p in phases], ensure_ascii=False), custom, user['id'], t))
    return {'ok': True, 'custom': custom}


def plan_standard_save(db, user, data):
    """管理员修改部门的标准流程。之后新建的项目用新流程；还没排过计划、也没自定义过的进行中项目跟着换成新流程。"""
    require(manages(user) or user['role'] == 'developer', '只有一级管理员可以执行此操作。', 403)
    template = data.get('template') or 'standard'
    require(template == 'standard' or any(a['key'] == template for a in plan_areas(db)), '没有这份流程。', 404)
    if template != 'standard':
        return plan_template_save(db, user, template, data)
    current = db.execute('SELECT updated_at FROM plan_flows WHERE project_id=0').fetchone()
    require(str(data.get('base') or '') == (current[0] if current else ''), '别人刚改过标准流程。请关掉重新打开，再做你的调整。', 409)
    phases = plan_flow_clean(data)
    taken = {step['key'] for phase in phases for step in phase['steps'] if step['key']}
    for phase in phases:
        for step in phase['steps']:
            step.pop('id', None)
            if not step['key']:
                step['key'] = 's' + secrets.token_hex(4)
                while step['key'] in taken:
                    step['key'] = 's' + secrets.token_hex(4)
                taken.add(step['key'])
    t = now()
    db.execute('INSERT OR REPLACE INTO plan_flows(project_id,phases,custom,updated_by,updated_at) VALUES (0,?,0,?,?)', (json.dumps(phases, ensure_ascii=False), user['id'], t))
    moved = 0
    for pid, creator in db.execute("SELECT id,created_by FROM projects WHERE status='active'").fetchall():
        flow = db.execute('SELECT custom,templates FROM plan_flows WHERE project_id=?', (pid,)).fetchone()
        if flow and (flow[0] or flow[1]):
            continue
        touched = db.execute("SELECT 1 FROM plan_cards WHERE project_id=? AND (parent_id IS NOT NULL OR status<>'todo' OR owner_id IS NOT NULL OR start_at<>'' OR due_at<>'' OR body<>'') LIMIT 1", (pid,)).fetchone()
        if touched or db.execute('SELECT 1 FROM plan_files f JOIN plan_cards c ON c.id=f.card_id WHERE c.project_id=? LIMIT 1', (pid,)).fetchone() \
                or db.execute('SELECT 1 FROM plan_notes WHERE project_id=? LIMIT 1', (pid,)).fetchone():
            continue
        db.execute('DELETE FROM plan_events WHERE project_id=?', (pid,))
        db.execute('DELETE FROM plan_cards WHERE project_id=?', (pid,))
        db.execute('DELETE FROM plan_flows WHERE project_id=?', (pid,))
        plan_seed(db, pid, creator)
        moved += 1
    return {'ok': True, 'moved': moved}


def plan_flags(user, project, card, team):
    """列表上要用的权限标记：能不能排期、能不能推进、现在是不是轮到我审批。"""
    rights = plan_rights(user, project, card, team)
    holder = card['checker_id'] if card['status'] == 'check' else card['reviewer_id'] if card['status'] == 'review' else None
    return {'can_manage': rights['manage'], 'can_update': rights['update'], 'can_lead': rights['manager'],
            'can_decide': holder == user['id'], 'holder_id': holder}


def plan_detail(db, user, card_id):
    card, project, rights = plan_card(db, user, card_id)
    team = plan_team(db, user)
    files = rows(db, 'SELECT id,uploader_id,filename,size,created_at FROM plan_files WHERE card_id=? ORDER BY id', (card['id'],))
    locked = plan_files_locked(card) or project['status'] == 'closed'
    for f in files:
        f['can_delete'] = not locked and (f['uploader_id'] == user['id'] or rights['manage'])
    notes = rows(db, 'SELECT * FROM plan_notes WHERE card_id=? ORDER BY id DESC LIMIT 200', (card['id'],))
    for n in notes:
        n['can_close'] = bool(n['blocker'] and not n['closed_at'] and project['status'] != 'closed' and (rights['update'] or n['author_id'] == user['id']))
        n['can_delete'] = project['status'] != 'closed' and (n['author_id'] == user['id'] or rights['manager'])
    events = rows(db, 'SELECT id,actor_id,action,detail,created_at FROM plan_events WHERE card_id=? ORDER BY created_at DESC,id DESC LIMIT 80', (card['id'],))
    writable = project['status'] != 'closed'
    return {'card': {**card, **plan_flags(user, project, card, team)}, 'files': files, 'notes': notes, 'events': events,
            'can_write': writable, 'can_upload': writable and not plan_files_locked(card) and (rights['update'] or card['mode'] == 'shared'),
            'file_limit': PLAN_FILE_LIMIT}


def plan_state(db, user, index, scope, params):
    """全量数据里的计划部分：看得到的项目的全部卡片，加上还没解决的卡点。交底正文不放在这里，打开卡片时再取。"""
    team = plan_team(db, user)
    cards = rows(db, f'''SELECT c.id,c.project_id,c.parent_id,c.phase,c.kind,c.title,c.unit,c.discipline,c.weight,c.seq,c.mode,c.optional,c.guide,c.owner_id,
            c.start_at,c.due_at,c.actual_start,c.actual_end,c.status,c.checker_id,c.reviewer_id,c.flow_note,c.skip_note,c.changes,c.updated_at,c.hours,c.revisions,c.remark,c.checks,
            (SELECT COUNT(*) FROM plan_files f WHERE f.card_id=c.id) AS files,
            0 AS blockers,
            (SELECT n.body FROM plan_notes n WHERE n.card_id=c.id ORDER BY n.id DESC LIMIT 1) AS last_note,
            (SELECT n.created_at FROM plan_notes n WHERE n.card_id=c.id ORDER BY n.id DESC LIMIT 1) AS last_note_at,
            (SELECT COUNT(*) FROM drawings d WHERE d.plan_card_id=c.id OR d.set_id IN (SELECT s.id FROM drawing_sets s WHERE s.plan_card_id=c.id)) AS sheets,
            (SELECT COUNT(*) FROM drawings d WHERE d.status='stamped' AND (d.plan_card_id=c.id OR d.set_id IN (SELECT s.id FROM drawing_sets s WHERE s.plan_card_id=c.id))) AS sheets_done
        FROM plan_cards c WHERE c.project_id IN ({scope})
        ORDER BY c.project_id, COALESCE(c.parent_id,c.id), c.parent_id IS NOT NULL, c.seq, c.id''', params)
    for card in cards:
        if card['project_id'] in index:
            card.update(plan_flags(user, index[card['project_id']], card, team))
    blockers = rows(db, f'''SELECT n.id,n.card_id,n.project_id,n.author_id,n.body,n.created_at FROM plan_notes n
        WHERE n.blocker=1 AND n.closed_at IS NULL AND n.project_id IN ({scope}) ORDER BY n.id DESC LIMIT 300''', params)
    flows = {}
    for row in db.execute(f'SELECT project_id,phases,custom,updated_at,templates,auto_tasks FROM plan_flows WHERE project_id IN ({scope})', params):
        try:
            flows[row[0]] = {'phases': json.loads(row[1]), 'custom': row[2], 'updated_at': row[3], 'templates': plan_template_keys(row[4], db), 'auto_tasks': row[5]}
        except ValueError:
            continue
    stamp = db.execute('SELECT updated_at FROM plan_flows WHERE project_id=0').fetchone()
    # 第五十五版：近 30 天计划里发生的事，给通知用（交给我、送我审批、退回、上一步做完轮到我）。谁该收到由前端按卡片上的人判断。
    since = (datetime.now() - timedelta(days=30)).isoformat(timespec='seconds')
    feed = rows(db, f'''SELECT e.id,e.card_id,e.project_id,e.actor_id,e.action,e.detail,e.created_at FROM plan_events e
        WHERE e.project_id IN ({scope}) AND e.created_at>=:since AND e.action IN ('update','replan','done','submit','check','approve','return')
        ORDER BY e.id DESC LIMIT 400''', {**params, 'since': since})
    return cards, blockers, flows, {'phases': plan_standard(db), 'updated_at': stamp[0] if stamp else '', 'can_edit': manages(user)}, feed


def check_sheet_route(db, drawing):
    project = one(db,'projects',drawing['project_id'])
    check_route(db,project)
    require(all(drawing[k]==project[k] for k in ROUTE), '图纸岗位与项目不符，请重新配置项目。',409)
    require(len({drawing[k] for k in ('author_id','checker_id',*ROUTE)})==5, '五个图纸岗位须由不同人员担任。',409)
    require(all(one(db,'members',drawing[k])['active'] for k in ('author_id','checker_id')), '设计或标准化人员已停用，请调整岗位。',409)


def delete_project(db, user, project_id, data=None):
    """删掉建错的项目：连同它的任务、图纸、图纸包、协议数据一起清干净。

    删之前要求前端把项目编号原样抄一遍，避免手滑点掉整个项目。
    """
    admin(user)
    require(can_view_project(db, user, project_id), '记录不存在或不可访问。', 404)
    project = one(db, 'projects', project_id)
    confirm = text(data or {}, 'confirm', '项目编号', 40)
    require(not db.execute('SELECT 1 FROM drawings WHERE project_id=? AND version>0 LIMIT 1',(project_id,)).fetchone(),'项目已存在提交记录，请归档以保留图纸与审签历史。',409)
    require(confirm.strip().upper() == project['code'].strip().upper(), '项目编号不一致，未删除。', 409)
    drawings = db.execute('SELECT id FROM drawings WHERE project_id=?', (project_id,)).fetchall()
    require(not db.execute("SELECT 1 FROM dispatch_requests WHERE project_id=? AND status='pending' LIMIT 1", (project_id,)).fetchone(), '请先处理该项目的跨组派工申请。', 409)
    db.execute('DELETE FROM dispatch_requests WHERE project_id=?', (project_id,))
    db.execute("DELETE FROM stage_signoffs WHERE (kind='drawing' AND item_id IN (SELECT id FROM drawings WHERE project_id=?)) "
               "OR (kind='set' AND item_id IN (SELECT id FROM drawing_sets WHERE project_id=?))", (project_id, project_id))
    db.execute('DELETE FROM route_cosigners WHERE project_id=?', (project_id,))
    db.execute('DELETE FROM project_covers WHERE project_id=?', (project_id,))
    for table in ('plan_files', 'plan_notes', 'plan_events'):
        db.execute(f'DELETE FROM {table} WHERE card_id IN (SELECT id FROM plan_cards WHERE project_id=?)', (project_id,))
    db.execute('DELETE FROM plan_flows WHERE project_id=?', (project_id,))
    db.execute('DELETE FROM plan_milestones WHERE project_id=?', (project_id,))
    db.execute('DELETE FROM plan_cards WHERE project_id=? AND parent_id IS NOT NULL', (project_id,))
    db.execute('DELETE FROM plan_cards WHERE project_id=?', (project_id,))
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
    db.execute("DELETE FROM nudges WHERE kind='task' AND ref_id IN (SELECT id FROM tasks WHERE project_id=?)", (project_id,))
    db.execute('DELETE FROM task_mentions WHERE comment_id IN (SELECT c.id FROM task_comments c JOIN tasks t ON t.id=c.task_id WHERE t.project_id=?)', (project_id,))
    db.execute('DELETE FROM task_comments WHERE task_id IN (SELECT id FROM tasks WHERE project_id=?)', (project_id,))
    db.execute('DELETE FROM task_files WHERE task_id IN (SELECT id FROM tasks WHERE project_id=?)', (project_id,))
    db.execute('DELETE FROM tasks WHERE project_id=? AND parent_id IS NOT NULL', (project_id,))
    db.execute('DELETE FROM tasks WHERE project_id=?', (project_id,))
    for table in ('agreement_data', 'agreement_files'):
        if db.execute('SELECT 1 FROM sqlite_master WHERE type=? AND name=?', ('table', table)).fetchone():
            db.execute(f'DELETE FROM {table} WHERE project_id=?', (project_id,))
    db.execute('DELETE FROM projects WHERE id=?', (project_id,))
    return {'ok': True, 'code': project['code'], 'name': project['name']}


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
    # 状态由谁改：负责人自己签收、开始、完成；一级管理员可以代为开始和完成。
    # 派发人不能替人完成，但可以把已完成的任务退回重做（重新打开）。
    # 子任务由谁加：这条任务的负责人往下拆（组长及以上可以派给别人，普通成员只能拆给自己，见 create_tasks）；
    # 一级管理员本来就能给任何人派任务，所以也可以在任何一条未完成的任务下面加。
    return {**task, 'can_delegate': active and task['status'] != 'done' and (owner or manages(user)),
            'can_update': active and (manages(user) or owner),
            # 名称、说明、截止日期是派发时定下的约定：由派发人和管理员改，负责人不能自己改期。
            'can_set_type': active and (manages(user) or task['created_by'] == user['id']),
            'can_edit': active and task['status'] != 'done' and (manages(user) or task['created_by'] == user['id']),
            # 删除和改负责人：同样是派发人和管理员的事。删除前还要看它下面有没有子任务、图纸、待审批的申请（见 delete_task）。
            'can_delete': active and task['status'] != 'done' and (manages(user) or task['created_by'] == user['id']),
            'can_reopen': active and task['status'] == 'done' and (manages(user) or owner or task['created_by'] == user['id'])}


def dispatch_directory(db, user):
    if not user['active']:
        return {}
    if user['role'] not in ('owner', 'admin', 'lead'):
        # 普通成员不能给别人派任务，只能把自己的任务拆成几条子任务留给自己。
        return {user['id']: {'cross': False}}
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
        # 直接派发：自己、自己的直属下级（不管小组名称是否相同，他的直属上级就是我，没有别人要问）、本组里在我下面的人。
        # 其余都算跨组，包括在我下面、但属于别的小组的人：要先经他的直属上级同意，免得越过带他的人直接安排工作。
        cross = (user['role'] != 'owner' and i != user['id'] and p['manager_id'] != user['id'] and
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


TASK_TYPES = ('', 'input', 'purchase_requisition', 'drawing', 'bill_of_materials', 'output')


def insert_dispatched_task(db, project_id, parent_id, title, description, assignee, sender, due, status='progress', task_type=''):
    t = now()
    # 自己派给自己的任务不用再点一次签收。
    return db.execute('''INSERT INTO tasks(project_id,parent_id,title,description,assignee_id,created_by,due_at,status,created_at,updated_at,received_at,task_type)
                         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)''',
                      (project_id, parent_id, title, description, assignee, sender, due, status, t, t, t if assignee == sender else None, task_type)).lastrowid


def dispatch_fields(data):
    title = text(data, 'title', '任务标题', 160, True)
    description = text(data, 'description', '任务内容', 4000)
    due = text(data, 'due_at', '截止日期', 19, True)
    validate_deadline(due)
    return title, description, due


def validate_deadline(due):
    try:
        require(bool(re.fullmatch(r'\d{4}-\d{2}-\d{2}', due)), '请填写有效的截止日期。')
        datetime.strptime(due, '%Y-%m-%d')
    except ValueError as exc:
        raise Problem('请填写有效的截止日期。') from exc


def save_personal_task(db, user, data, item_id=None):
    require(set(data) <= {'title','description','due_at','status'}, '临时任务仅限本人，不可指定项目或派发人员。')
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
    values = (title,description,due,status,now(),uid)
    if old:
        db.execute('UPDATE personal_tasks SET title=?,description=?,due_at=?,status=?,updated_at=? WHERE owner_id=? AND id=?',(*values,item_id))
        return item_id
    return db.execute('INSERT INTO personal_tasks(title,description,due_at,status,updated_at,owner_id) VALUES (?,?,?,?,?,?)',values).lastrowid


def create_tasks(db, user, data):
    user = one(db, 'members', user['id'])
    require(user['active'], '账号已停用。', 403)
    leads = user['role'] in ('owner', 'admin', 'lead')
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
        require(permissions_task(parent, user, project)['can_delegate'], '只有这条任务的负责人或管理员可以添加子任务，而且任务不能已经完成。', 403)
    task_type = choice({'task_type': data.get('task_type', parent['task_type'] if parent else '')}, 'task_type', '任务类型', TASK_TYPES)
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
        fields = dispatch_fields(data)
        jobs = {ident(value, '负责人'): fields for value in values}
    require(leads or all(assignee == user['id'] for assignee in jobs), '普通成员只能把自己的任务拆给自己；要派给别人，请找组长或管理员。', 403)
    routes = dispatch_directory(db, user)
    ids, requests = [], []
    links = task_link_fields(db, project_id, data)
    for assignee, (title, description, due) in jobs.items():
        require(assignee in routes, '负责人不存在或已停用。', 409)
        if parent:
            require(due <= parent['due_at'], '子任务截止日期不得晚于上级任务。')
        route = routes[assignee]
        if not route['cross']:
            ids.append(insert_dispatched_task(db, project_id, parent_id, title, description, assignee, user['id'], due, initial_status, task_type))
            db.execute('UPDATE tasks SET plan_card_id=?,refs=?,description_html=? WHERE id=?', (*links, ids[-1]))
            continue
        require(not route.get('blocked'), route.get('blocked', ''), 409)
        cc = route['cc_id']
        if cc is None:
            cc = ident(data.get('cc_id'), '抄送管理员')
            copy = one(db, 'members', cc)
            require(copy['active'] and copy['role'] == ('admin' if user['role'] == 'lead' else 'owner'), '抄送管理员无效。', 409)
        requests.append(db.execute('''INSERT INTO dispatch_requests(project_id,parent_id,title,description,due_at,
            assignee_id,requester_id,approver_id,cc_id,created_at,initial_status,task_type,plan_card_id,refs,description_html) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
            (project_id,parent_id,title,description,due,assignee,user['id'],route['approver_id'],cc,now(),initial_status,task_type,*links)).lastrowid)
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
        task_id = insert_dispatched_task(db, item['project_id'], item['parent_id'], item['title'], item['description'], item['assignee_id'], sender['id'], item['due_at'], item['initial_status'], item['task_type'])
        db.execute('UPDATE tasks SET plan_card_id=?,refs=?,description_html=? WHERE id=?', (item['plan_card_id'], item['refs'], item['description_html'], task_id))
    status = {'approve':'approved','reject':'rejected','cancel':'cancelled'}[decision]
    db.execute('UPDATE dispatch_requests SET status=?,task_id=?,decided_at=?,note=? WHERE id=?', (status,task_id,now(),note,request_id))
    return {'ok': True, 'task_id': task_id, 'status': status}


def acknowledge_dispatch(db, user, request_id):
    item = one(db, 'dispatch_requests', request_id)
    require(item['requester_id'] == user['id'], '仅发起人可确认退回消息。', 403)
    require(item['status'] == 'rejected', '只有已退回的派工申请需要确认。', 409)
    db.execute('UPDATE dispatch_requests SET acknowledged_at=? WHERE id=? AND acknowledged_at IS NULL',
               (now(), request_id))
    return {'ok': True}


COVER_LIMIT = 1200 * 1024
COVER_KINDS = {'image/jpeg': (b'\xff\xd8\xff',), 'image/png': (b'\x89PNG\r\n\x1a\n',), 'image/webp': (b'RIFF',)}


def set_project_cover(db, user, project_id, data):
    """项目封面：从自带的图库里选一张，或者传一张自己的图片，或者清掉回到默认。

    封面只是让项目好认，不是业务数据。管理员和建这个项目的人可以换。
    自己传的图片由浏览器先缩小再传上来，这里限制在 1.2 MB 以内，只收 JPEG、PNG、WebP。
    """
    project = one(db, 'projects', project_id)
    require(can_view_project(db, user, project_id), '记录不存在或不可访问。', 404)
    require(manages(user) or project['created_by'] == user['id'], '只有管理员或建这个项目的人可以更换封面。', 403)
    require(isinstance(data, dict), '请选择一张封面。')
    pos = data.get('pos', 50)
    require(isinstance(pos, int) and not isinstance(pos, bool) and 0 <= pos <= 100, '封面位置不对，请重新调整。')
    if data.get('image'):
        value = data['image']
        require(isinstance(value, str) and value.startswith('data:') and ';base64,' in value[:40], '图片格式不对，请重新选择。')
        mime = value[5:value.index(';')]
        require(mime in COVER_KINDS, '封面只支持 JPEG、PNG 或 WebP 图片。')
        try:
            blob = base64.b64decode(value[value.index(',') + 1:], validate=True)
        except (ValueError, TypeError) as exc:
            raise Problem('图片内容读不出来，请重新选择。') from exc
        require(0 < len(blob) <= COVER_LIMIT, '图片太大了，请换一张小于 1.2 MB 的图片。', 413)
        require(blob.startswith(COVER_KINDS[mime]), '图片内容和格式对不上，请重新选择。')
        db.execute('INSERT OR REPLACE INTO project_covers(project_id,mime,data,updated_at) VALUES (?,?,?,?)', (project_id, mime, blob, now()))
        cover = 'upload'
    elif data.get('gallery'):
        key = data['gallery']
        require(isinstance(key, str) and bool(re.fullmatch(r'[a-z][a-z0-9-]{0,23}', key)), '请选择一张封面。')
        db.execute('DELETE FROM project_covers WHERE project_id=?', (project_id,))
        cover = f'g:{key}'
    elif data.get('reset') is True:
        db.execute('DELETE FROM project_covers WHERE project_id=?', (project_id,))
        cover = ''
    else:
        # 只带位置：上传的图片上下挪一挪，图片本身不动。
        require('pos' in data and project['cover'] == 'upload', '请选择一张封面。')
        cover = 'upload'
    db.execute('UPDATE projects SET cover=?,cover_rev=cover_rev+1,cover_pos=? WHERE id=?', (cover, pos if cover == 'upload' else 50, project_id))
    row = one(db, 'projects', project_id)
    return {'id': project_id, 'cover': row['cover'], 'cover_rev': row['cover_rev'], 'cover_pos': row['cover_pos']}


def project_cover(db, user, project_id):
    require(can_view_project(db, user, project_id), '记录不存在或不可访问。', 404)
    row = db.execute('SELECT mime,data FROM project_covers WHERE project_id=?', (project_id,)).fetchone()
    require(row is not None, '这个项目没有上传封面。', 404)
    return row['mime'], bytes(row['data'])


def edit_task(db, user, task_id, data):
    """改任务的名称、说明或截止日期（可以只改其中一项）。

    谁能改：派发人和管理员。负责人只更新状态（update_task），不能自己改名称和日期。
    已完成的任务和已关闭项目里的任务不能再改。截止日期要和上下级任务对得上：
    子任务不晚于上级任务，上级任务不早于它的子任务。
    """
    task = one(db, 'tasks', task_id)
    project = one(db, 'projects', task['project_id'])
    require(can_view_project(db, user, project['id']), '记录不存在或不可访问。', 404)
    if set(data) == {'task_type'}:
        require(permissions_task(task, user, project)['can_set_type'], '只有派发人或管理员可以修改任务类型。', 403)
        task_type = choice(data, 'task_type', '任务类型', TASK_TYPES)
        db.execute('UPDATE tasks SET task_type=?,updated_at=? WHERE id=?', (task_type, now(), task_id))
        return {'id': task_id, 'task_type': task_type}
    require(isinstance(data, dict) and data and set(data) <= {'title', 'description', 'due_at', 'assignee_id', 'plan_card_id', 'refs', 'description_html'}, '这里只能修改任务的名称、说明、截止日期、负责人、所属步骤和参考图纸。')
    require(project['status'] != 'closed', '项目已关闭，任务不能再修改。', 409)
    require(task['status'] != 'done', '任务已经完成，不能再修改。需要改的话先重新打开任务。', 409)
    # 计划步骤带出来的任务：名称、负责人、日期都跟着步骤走，在这里改会和步骤对不上。
    stepped = task['auto'] and task['plan_card_id'] and db.execute('SELECT 1 FROM plan_cards WHERE id=?', (task['plan_card_id'],)).fetchone()
    require(not (stepped and set(data) & {'title', 'due_at', 'assignee_id', 'plan_card_id'}), '这条任务跟着计划步骤走，名称、负责人和日期请在步骤里改。', 409)
    require(permissions_task(task, user, project)['can_edit'], '只有派发人或管理员可以修改任务的名称、说明和截止日期。', 403)
    title = text(data, 'title', '任务标题', 160, True) if 'title' in data else task['title']
    description = text(data, 'description', '任务内容', 4000) if 'description' in data else task['description']
    due = task['due_at']
    if 'due_at' in data:
        due = text(data, 'due_at', '截止日期', 19, True)
        validate_deadline(due)
        if task['parent_id']:
            parent = one(db, 'tasks', task['parent_id'])
            require(due <= parent['due_at'], f"子任务截止日期不得晚于上级任务（{parent['due_at'][:10]}）。", 409)
        latest = db.execute('SELECT MAX(due_at) FROM tasks WHERE parent_id=?', (task_id,)).fetchone()[0]
        require(not latest or due >= latest[:10], f'截止日期不能早于子任务的截止日期（{(latest or "")[:10]}）。', 409)
    assignee, received = task['assignee_id'], task['received_at']
    if 'assignee_id' in data and ident(data['assignee_id'], '负责人') != assignee:
        # 换负责人：只能换给自己可以直接派发的人。跨组的人要先经对方直属上级审批，那条路是重新派发，不在这里绕过去。
        assignee = ident(data['assignee_id'], '负责人')
        route = dispatch_directory(db, one(db, 'members', user['id'])).get(assignee)
        require(route is not None, '负责人不存在或已停用。', 409)
        require(not route.get('cross'), '这位成员在别的小组，需要对方直属上级审批：请删除这条任务后重新派发。', 409)
        require(not db.execute('SELECT 1 FROM tasks WHERE parent_id=? LIMIT 1', (task_id,)).fetchone(), '这条任务下面已经有子任务，不能换负责人。', 409)
        received = now() if assignee == user['id'] else None     # 新的负责人要重新签收
    card_id, refs, rich = task_link_fields(db, project['id'], data, task)
    if 'description_html' in data and 'description' not in data:
        description = html_text(rich)[:4000]
    elif 'description' in data and 'description_html' not in data:
        rich = ''
    db.execute('UPDATE tasks SET title=?,description=?,due_at=?,assignee_id=?,received_at=?,plan_card_id=?,refs=?,description_html=?,updated_at=? WHERE id=?',
               (title, description, due, assignee, received, card_id, refs, rich, now(), task_id))
    return {'id': task_id, 'title': title, 'description': description, 'due_at': due, 'assignee_id': assignee}


# ---------- 任务里的讨论和附件 ----------
# 看得到这条任务的人都可以评论、传附件、下载附件。评论里可以 @ 人，被 @ 的人会收到通知；
# 只能 @ 本来就看得到这条任务的人（负责人、派发人、上下级任务上的人、管理员），这样通知点进来一定打得开，
# 也不会因为一句评论就把任务悄悄分享给不相干的人。
# 评论和附件由本人或管理员删除。项目归档以后只读。
TASK_FILE_LIMIT = 50 * 1024 * 1024
TASK_FILES_MAX = 40
COMMENT_DAYS = 30


def task_viewers(db, task):
    """谁看得到这条任务：和 state() 里的范围一致。返回成员 id 的集合（只含在职的）。"""
    chain = {r[0] for r in db.execute('''WITH RECURSIVE up(id) AS (SELECT ? UNION SELECT t.parent_id FROM tasks t JOIN up u ON u.id=t.id WHERE t.parent_id IS NOT NULL),
                                         down(id) AS (SELECT ? UNION SELECT t.id FROM tasks t JOIN down d ON t.parent_id=d.id)
                                         SELECT id FROM up UNION SELECT id FROM down''', (task['id'], task['id']))}
    marks = ','.join('?' * len(chain))
    people = set()
    for row in db.execute(f'SELECT created_by,assignee_id FROM tasks WHERE id IN ({marks})', tuple(chain)):
        people.update((row['created_by'], row['assignee_id']))
    for row in db.execute("SELECT * FROM members WHERE active=1 AND role IN ('owner','admin')"):
        if can_view_project(db, row, task['project_id']):
            people.add(row['id'])
    active = {r['id'] for r in db.execute('SELECT id FROM members WHERE active=1')}
    return people & active


def view_task(db, user, task_id):
    task = one(db, 'tasks', task_id)
    require(user['id'] in task_viewers(db, task), '记录不存在或不可访问。', 404)
    return task


def task_thread(db, user, task_id):
    task = view_task(db, user, task_id)
    project = one(db, 'projects', task['project_id'])
    uid, boss = user['id'], manages(user)
    mentions = {}
    for row in db.execute('SELECT m.comment_id,m.member_id FROM task_mentions m JOIN task_comments c ON c.id=m.comment_id WHERE c.task_id=?', (task_id,)):
        mentions.setdefault(row['comment_id'], []).append(row['member_id'])
    comments = [{**c, 'mentions': mentions.get(c['id'], []), 'can_delete': c['author_id'] == uid or boss}
                for c in rows(db, 'SELECT id,author_id,body,created_at FROM task_comments WHERE task_id=? ORDER BY id', (task_id,))]
    files = [{**f, 'can_delete': f['uploader_id'] == uid or boss}
             for f in rows(db, 'SELECT id,uploader_id,filename,size,created_at FROM task_files WHERE task_id=? ORDER BY id', (task_id,))]
    return {'task_id': task_id, 'comments': comments, 'files': files, 'people': sorted(task_viewers(db, task)),
            'can_write': project['status'] != 'closed', 'file_limit': TASK_FILE_LIMIT}


def add_task_comment(db, user, task_id, data):
    task = view_task(db, user, task_id)
    require(one(db, 'projects', task['project_id'])['status'] != 'closed', '项目已归档，不能再评论。', 409)
    require(isinstance(data, dict), '请填写评论内容。')
    body = text(data, 'body', '评论', 2000, True)
    picked = data.get('mentions') or []
    require(isinstance(picked, list) and len(picked) <= 20, '一条评论最多 @ 20 人。')
    allowed = task_viewers(db, task)
    ids = []
    for value in picked:
        member_id = ident(value, '成员')
        require(member_id in allowed, '只能 @ 看得到这条任务的人。', 409)
        if member_id != user['id'] and member_id not in ids:
            ids.append(member_id)
    comment_id = db.execute('INSERT INTO task_comments(task_id,author_id,body,created_at) VALUES (?,?,?,?)', (task_id, user['id'], body, now())).lastrowid
    db.executemany('INSERT INTO task_mentions(comment_id,member_id) VALUES (?,?)', [(comment_id, m) for m in ids])
    return {'id': comment_id, 'mentions': ids}


def delete_task_comment(db, user, task_id, comment_id):
    require(one(db, 'projects', view_task(db, user, task_id)['project_id'])['status'] != 'closed', '项目已归档，不可修改。', 409)
    row = db.execute('SELECT * FROM task_comments WHERE id=? AND task_id=?', (comment_id, task_id)).fetchone()
    require(row is not None, '这条评论已经不在了。', 404)
    require(row['author_id'] == user['id'] or manages(user), '只能删除自己的评论。', 403)
    db.execute('DELETE FROM task_mentions WHERE comment_id=?', (comment_id,))
    db.execute('DELETE FROM task_comments WHERE id=?', (comment_id,))
    return {'id': comment_id}


def add_task_file(db, user, task_id, filename, content):
    task = view_task(db, user, task_id)
    require(one(db, 'projects', task['project_id'])['status'] != 'closed', '项目已归档，不能再上传附件。', 409)
    name = Path(str(filename).replace(chr(92), '/')).name.strip()[:160]
    require(name and name not in ('.', '..'), '文件名无效。')
    require(0 < len(content) <= TASK_FILE_LIMIT, f'附件单个不能超过 {TASK_FILE_LIMIT // 1048576} MB。', 413)
    count = db.execute('SELECT COUNT(*) FROM task_files WHERE task_id=?', (task_id,)).fetchone()[0]
    require(count < TASK_FILES_MAX, f'一条任务最多 {TASK_FILES_MAX} 个附件。', 409)
    file_id = db.execute('INSERT INTO task_files(task_id,uploader_id,filename,size,contents,created_at) VALUES (?,?,?,?,?,?)',
                         (task_id, user['id'], name, len(content), content, now())).lastrowid
    return {'id': file_id, 'filename': name, 'size': len(content)}


def task_file(db, user, task_id, file_id):
    view_task(db, user, task_id)
    row = db.execute('SELECT filename,contents FROM task_files WHERE id=? AND task_id=?', (file_id, task_id)).fetchone()
    require(row is not None, '这个附件已经不在了。', 404)
    return row['filename'], bytes(row['contents'])


def delete_task_file(db, user, task_id, file_id):
    require(one(db, 'projects', view_task(db, user, task_id)['project_id'])['status'] != 'closed', '项目已归档，不可修改。', 409)
    row = db.execute('SELECT uploader_id FROM task_files WHERE id=? AND task_id=?', (file_id, task_id)).fetchone()
    require(row is not None, '这个附件已经不在了。', 404)
    require(row['uploader_id'] == user['id'] or manages(user), '只能删除自己上传的附件。', 403)
    db.execute('DELETE FROM task_files WHERE id=?', (file_id,))
    return {'id': file_id}


def comment_notices(db, user, visible_ids):
    """近 30 天里和我有关的评论：@ 了我的，或者评论在我负责、我派发的任务上（别人写的）。只取我现在看得到的任务。"""
    if not visible_ids:
        return []
    uid = user['id']
    since = (datetime.now() - timedelta(days=COMMENT_DAYS)).isoformat(timespec='seconds')
    found = rows(db, '''SELECT c.id,c.task_id,c.author_id,c.created_at,substr(c.body,1,120) AS excerpt,
                               EXISTS(SELECT 1 FROM task_mentions m WHERE m.comment_id=c.id AND m.member_id=:uid) AS mentioned
                        FROM task_comments c JOIN tasks t ON t.id=c.task_id
                        WHERE c.author_id<>:uid AND c.created_at>=:since
                          AND (EXISTS(SELECT 1 FROM task_mentions m WHERE m.comment_id=c.id AND m.member_id=:uid) OR :uid IN (t.assignee_id,t.created_by))
                        ORDER BY c.id DESC LIMIT 80''', {'uid': uid, 'since': since})
    return [c for c in found if c['task_id'] in visible_ids]


def delete_task(db, user, task_id):
    """删除一条派错了或者不再需要的任务。

    谁能删：派发人和管理员。已完成的任务是记录，不能删。
    任务下面还挂着东西时不删，免得带走别人的工作：有子任务、名下有图纸或图纸包、有待审批的跨组申请，都要先处理。
    """
    task = one(db, 'tasks', task_id)
    project = one(db, 'projects', task['project_id'])
    require(can_view_project(db, user, project['id']), '记录不存在或不可访问。', 404)
    require(project['status'] != 'closed', '项目已关闭，任务不能再删除。', 409)
    require(task['status'] != 'done', '任务已经完成，不能删除。', 409)
    require(not (task['auto'] and task['plan_card_id'] and db.execute('SELECT 1 FROM plan_cards WHERE id=?', (task['plan_card_id'],)).fetchone()), '这条任务是计划步骤带出来的，请在计划里调整这个步骤。', 409)
    require(permissions_task(task, user, project)['can_delete'], '只有派发人或管理员可以删除任务。', 403)
    require(not db.execute('SELECT 1 FROM tasks WHERE parent_id=? LIMIT 1', (task_id,)).fetchone(), '这条任务下面还有子任务，请先删除或完成子任务。', 409)
    require(not db.execute('SELECT 1 FROM drawings WHERE task_id=? LIMIT 1', (task_id,)).fetchone()
            and not db.execute('SELECT 1 FROM drawing_sets WHERE task_id=? LIMIT 1', (task_id,)).fetchone(), '这条任务名下有图纸，请先把图纸改挂到别的任务。', 409)
    require(not db.execute("SELECT 1 FROM dispatch_requests WHERE parent_id=? AND status='pending' LIMIT 1", (task_id,)).fetchone(), '这条任务下面有待审批的跨组申请，请先撤回。', 409)
    db.execute('UPDATE dispatch_requests SET task_id=NULL WHERE task_id=?', (task_id,))
    db.execute('UPDATE dispatch_requests SET parent_id=NULL WHERE parent_id=?', (task_id,))
    db.execute("DELETE FROM nudges WHERE kind='task' AND ref_id=?", (task_id,))
    db.execute('DELETE FROM task_mentions WHERE comment_id IN (SELECT id FROM task_comments WHERE task_id=?)', (task_id,))
    db.execute('DELETE FROM task_comments WHERE task_id=?', (task_id,))
    db.execute('DELETE FROM task_files WHERE task_id=?', (task_id,))
    db.execute('DELETE FROM tasks WHERE id=?', (task_id,))
    return {'id': task_id, 'parent_id': task['parent_id'], 'title': task['title']}


def update_task(db, user, task_id, data):
    if isinstance(data, dict) and 'status' not in data:
        return edit_task(db, user, task_id, data)
    task = one(db, 'tasks', task_id)
    project = one(db, 'projects', task['project_id'])
    require(can_view_project(db, user, project['id']), '记录不存在或不可访问。', 404)
    allowed = permissions_task(task, user, project)
    reopening = task['status'] == 'done' and data.get('status') == 'progress' and allowed['can_reopen']
    require(allowed['can_update'] or reopening, '只能处理自己负责的任务。', 403)
    status = choice(data, 'status', '任务状态', TASK_STATES)
    if status == 'done':
        if task['auto'] and task['plan_card_id'] and task['status'] != 'done':
            step = db.execute('SELECT * FROM plan_cards WHERE id=?', (task['plan_card_id'],)).fetchone()
            if step and step['status'] not in ('done', 'skipped'):
                require(step['mode'] != 'approval', '这个步骤要先上传清单并提交校对，审核通过后才算完成。', 409)
                require(not plan_sheet_stats(db, step['id'])[1], '名下还有图纸没盖章，全部盖章后这个步骤会自动完成。', 409)
        require(not db.execute("SELECT 1 FROM dispatch_requests WHERE parent_id=? AND status='pending' LIMIT 1", (task_id,)).fetchone(), '请先处理下派的跨组申请。', 409)
        require(not db.execute("SELECT 1 FROM tasks WHERE parent_id=? AND status<>'done'", (task_id,)).fetchone(),
                '请先完成该任务已下派的全部子任务。', 409)
    elif task['parent_id']:
        require(one(db, 'tasks', task['parent_id'])['status'] != 'done', '请先由组长或管理员重新打开上级任务。', 409)
    progress = data.get('progress', task['progress'] if task['status']=='progress' else 0) if status=='progress' else (100 if status=='done' else 0)
    require(type(progress) is int and 0 <= progress <= (99 if status=='progress' else 100), '进行中任务的进度应为 0–99 的整数。')
    db.execute('UPDATE tasks SET status=?,progress=?,updated_at=? WHERE id=?', (status, progress, now(), task_id))
    # 子任务一动起来，还没开始的上级任务跟着进入进行中：事实上它已经在做了。
    if status in ('progress', 'done') and task['parent_id']:
        db.execute("UPDATE tasks SET status='progress',updated_at=? WHERE id=? AND status='pending'", (now(), task['parent_id']))
    if status != task['status']:
        plan_task_back(db, user, task, status)


# 第五十六版的计划页也记了几项（哪种看法、甘特图的刻度、改期时后面的步骤跟不跟、工时列）：不在名单里的话，整份设置都存不上。
UI_PREF_KEYS = {'home', 'tasks', 'nav', 'accent', 'skin', 'theme', 'fun', 'project', 'planView', 'planGridMode', 'ganttZoom', 'ganttShift', 'planHours', 'recent', 'taskViews', 'projectsView2'}


def save_overview_prefs(db, user, data):
    prefs = json.loads(one(db, 'members', user['id'])['overview_prefs'])
    require(set(data) in ({'shortcuts'}, {'weights'}, {'ui'}), '无效的概览设置。')
    if 'ui' in data:
        # 界面上的个人设置（首页版式、任务页显示、侧栏、强调色）：跟着账号走，换一台电脑还在。只存不解释，限制大小。
        ui = data['ui']
        require(isinstance(ui, dict) and set(ui) <= UI_PREF_KEYS and len(json.dumps(ui, ensure_ascii=False)) <= 8000, '无效的界面设置。')
        prefs['ui'] = ui
        db.execute('UPDATE members SET overview_prefs=? WHERE id=?', (json.dumps(prefs),user['id']))
        return prefs
    if 'shortcuts' in data:
        items = data['shortcuts']
        require(isinstance(items,list) and len(items)<=2 and all(k in ('attendance','bom') for k in items), '无效的快捷指令。')
        prefs['shortcuts'] = list(dict.fromkeys(items))
    else:
        weights = data['weights']
        visible = {str(p[0]) for p in db.execute(project_scope_sql(user), {'uid':user['id']})}
        require(isinstance(weights,dict) and all(k in visible and type(v) in (float,int) and 0 <= v <= 100000000 for k,v in weights.items()), '无效的项目权重。')
        prefs['weights'] = weights
    db.execute('UPDATE members SET overview_prefs=? WHERE id=?', (json.dumps(prefs),user['id']))
    return prefs


# ---------- 会签：审核、批准两个环节可以在岗位负责人之外再加会签人 ----------
# 规则：一个环节的所有签审人都通过后，图纸才进入下一环节，先后顺序不限；任何一人都可以退回。
# 只有岗位负责人（项目总负责人、批准人）的签名落在图框里；会签人的通过记入流转记录。
# 会签人如果是这张图纸的设计人或标准化员，则不参与这张图纸的会签（自己不审自己的图）。
COSIGN_STAGES = ('reviewing', 'approving')
COSIGN_LIMIT = 8


def project_cosigners(db):
    """{项目: {'reviewing': [成员...], 'approving': [成员...]}}，只含在职成员，按添加顺序。"""
    found = {}
    for pid, stage, member_id in db.execute('SELECT c.project_id,c.stage,c.member_id FROM route_cosigners c '
                                            'JOIN members m ON m.id=c.member_id WHERE m.active=1 ORDER BY c.rowid'):
        found.setdefault(pid, {name: [] for name in COSIGN_STAGES})[stage].append(member_id)
    return found


def is_cosigner(db, project_id, member_id):
    return bool(db.execute('SELECT 1 FROM route_cosigners WHERE project_id=? AND member_id=?', (project_id, member_id)).fetchone())


def signoff_token(item, kind):
    # 图纸换版、图纸包有任何变化后，之前的会签自动作废。
    return item['revision'] if kind == 'set' else item['version']


def attach_signers(db, items, kind):
    """给处在审签环节的图纸或图纸包补上：本环节的全部签审人、已通过的人、还在等的人。"""
    items = [item for item in items if item.get('status') in REVIEWERS]
    if not items:
        return
    extra = project_cosigners(db)
    signed = {}
    for item_id, stage, token, member_id in db.execute('SELECT item_id,stage,token,member_id FROM stage_signoffs WHERE kind=? ORDER BY created_at', (kind,)):
        signed.setdefault((item_id, stage, token), []).append(member_id)
    sheet_people = {}
    if kind == 'set':
        for set_id, author, checker in db.execute('SELECT set_id,author_id,checker_id FROM drawings WHERE set_id IS NOT NULL'):
            sheet_people.setdefault(set_id, set()).update((author, checker))
    packages = {}
    for item in items:
        if kind == 'drawing' and item.get('set_id'):
            # 包内图纸跟着图纸包走：包在等谁，图纸就在等谁。
            package = packages.get(item['set_id'])
            if package is None:
                package = packages[item['set_id']] = dict(one(db, 'drawing_sets', item['set_id']))
                attach_signers(db, [package], 'set')
            for key in ('stage_signers', 'stage_signed', 'pending_ids'):
                if key in package:
                    item[key] = list(package[key])
            continue
        stage = item['status']
        primary = item[REVIEWERS[stage]]
        barred = {item['author_id'], item['checker_id'], primary} | sheet_people.get(item['id'] if kind == 'set' else None, set())
        people = [primary] + [m for m in extra.get(item['project_id'], {}).get(stage, []) if m not in barred]
        done = [m for m in signed.get((item['id'], stage, signoff_token(item, kind)), []) if m in people]
        item['stage_signers'] = people
        item['stage_signed'] = done
        # 极少数情况下（会签人被移除或停用）大家都已通过但环节没有前进，这时交回岗位负责人确认。
        item['pending_ids'] = [m for m in people if m not in done] or [primary]


def waiting_ids(item, holder):
    pending = item.get('pending_ids')
    return pending if pending is not None else ([holder] if holder is not None else [])


def is_cosign(db, kind, item_id, user):
    """当前登录人是否以会签人身份处理这一项（会签不走图框签名）。"""
    item = one(db, 'drawing_sets' if kind == 'sets' else 'drawings', item_id)
    stage = item['status']
    return stage in COSIGN_STAGES and item[REVIEWERS[stage]] != user['id'] and is_cosigner(db, item['project_id'], user['id'])


def record_signoff(db, kind, item, stage, member_id):
    db.execute('INSERT OR REPLACE INTO stage_signoffs(kind,item_id,stage,token,member_id,created_at) VALUES (?,?,?,?,?,?)',
               (kind, item['id'], stage, signoff_token(item, kind), member_id, now()))


def clear_signoffs(db, kind, item_id):
    db.execute('DELETE FROM stage_signoffs WHERE kind=? AND item_id=?', (kind, item_id))


def save_cosigners(db, project_id, route, data):
    """项目里的会签人名单。请求里没有这两个键时保持原样。"""
    if not any(key in data for key in ('co_reviewers', 'co_approvers')):
        return
    chosen, seen = {}, {v for v in route.values() if v}
    for stage, key, label in (('reviewing', 'co_reviewers', '审核会签人'), ('approving', 'co_approvers', '批准会签人')):
        raw = data.get(key) or []
        require(isinstance(raw, list) and len(raw) <= COSIGN_LIMIT, f'{label}最多 {COSIGN_LIMIT} 人。')
        people = [ident(value, label) for value in raw]
        for person in people:
            require(person not in seen, '同一个人在审签路线里只能担任一个岗位或会签人。', 409)
            require(one(db, 'members', person)['active'], '不能指派已停用的人员。', 409)
            seen.add(person)
        chosen[stage] = people
    require(not any(chosen.values()) or all(route.get(k) for k in ROUTE), '请先设置审核、批准和盖章三个岗位，再添加会签人。', 409)
    db.execute('DELETE FROM route_cosigners WHERE project_id=?', (project_id,))
    for stage, people in chosen.items():
        for person in people:
            db.execute('INSERT INTO route_cosigners(project_id,stage,member_id) VALUES (?,?,?)', (project_id, stage, person))


def current_drawing_user(drawing):
    field = {**REVIEWERS, 'draft': 'author_id', 'returned': 'author_id', 'awaiting_stamp': 'stamper_id'}.get(drawing['status'])
    return drawing[field] if field else None


def permissions_drawing(drawing, user, project):
    holder = current_drawing_user(drawing)
    waiting = waiting_ids(drawing, holder)
    active = project['status'] != 'closed' and user['id'] in waiting
    status = drawing['status']
    # The author keeps a visible upload entry while the sheet is in review; a new
    # version restarts the flow from checking, which is what the confirm dialog warns about.
    author_active = project['status'] != 'closed' and drawing['author_id'] == user['id']
    # Never leak the stamped PDF through list/detail JSON; expose a flag instead.
    record = {k: v for k, v in drawing.items() if k != 'stamped_pdf'}
    record['has_stamped_pdf'] = drawing.get('stamp_provider')=='controlled' and bool(drawing.get('has_stamped_pdf',drawing.get('stamped_pdf')))
    return {**record, 'current_assignee_id': holder if (holder in waiting or not waiting) else waiting[0],
            'pending_assignees': waiting,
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
    holder = current_set_user(s)
    pending = waiting_ids(s, holder)
    record['current_assignee_id'] = holder if (holder in pending or not pending) else pending[0]
    record['pending_assignees'] = pending
    author = project['status'] != 'closed' and (s['author_id'] == user['id'] or own)
    waiting = project['status'] != 'closed' and user['id'] in pending
    record.update({'can_submit': author and s['status'] in ('draft', 'returned'),
                   'can_decide': waiting and s['status'] in REVIEWERS,
                   'can_stamp': waiting and s['status'] == 'awaiting_stamp',
                   'can_stamp_now': waiting and s['status'] == 'awaiting_stamp' and converting == 0,
                   'can_upload': author and s['status'] != 'stamped',
                   'drawing_ids': [d['id'] for d in drawings] if drawings is not None else []})
    return record


def plan_sheet_card(db, card):
    """能挂图纸的步骤：图纸卡片（「设计提资图」「项目图纸」下面的每一张），或者还没有分出图纸卡片的图纸步骤本身。"""
    if card['parent_id']:
        return True
    return card['mode'] in PLAN_BRANCH and not db.execute('SELECT 1 FROM plan_cards WHERE parent_id=? LIMIT 1', (card['id'],)).fetchone()


def plan_sheet_stats(db, card_id):
    """这个步骤名下一共几张图纸、还有几张没盖章（图纸包里的图纸跟着图纸包算）。"""
    total, left = db.execute("""SELECT COUNT(*), COALESCE(SUM(status<>'stamped'),0) FROM drawings
            WHERE plan_card_id=:c OR set_id IN (SELECT id FROM drawing_sets WHERE plan_card_id=:c)""", {'c': card_id}).fetchone()
    return total, left


def link_plan_card(db, user, project_id, card_id):
    """图纸或图纸包记到计划里的一个图纸步骤名下。

    第一份图纸挂上来，步骤从待开始变成进行中，实际开始记当天：上传本身就说明这件事开始了，不用再回计划里点一次「开始」。
    """
    row = db.execute('SELECT * FROM plan_cards WHERE id=?', (card_id,)).fetchone()
    require(row and row['project_id'] == project_id, '计划步骤不属于这个项目。', 409)
    card = dict(row)
    require(plan_sheet_card(db, card), '只有图纸类型的步骤可以挂图纸。', 409)
    require(card['status'] in ('todo', 'active'), '这个步骤已经完成，不能再往里加图纸。', 409)
    rights = plan_rights(user, one(db, 'projects', project_id), card, plan_team(db, user))
    require(rights['update'], '只有这个步骤的负责人、组长或项目负责人可以把图纸挂到它名下。', 403)
    if card['status'] == 'todo':
        today = now()[:10]
        db.execute("UPDATE plan_cards SET status='active',actual_start=?,updated_at=? WHERE id=?", (today, now(), card['id']))
        plan_log(db, card, user['id'], 'start', f'上传图纸，自动开始（{today}）')
        plan_sync_parent(db, card['parent_id'])
        plan_task_sync(db, user['id'], card['id'])
    return card['id']


def complete_sealed_card(db, card_id, actor_id):
    """步骤名下的图纸全部盖章后，步骤自动完成，实际完成记当天。

    和任务一样：最后一张盖章就是这件事做完了。计划里的状态和实际日期从图纸的审签里来，不用再手填一遍。返回是否改了状态。
    """
    if not card_id:
        return False
    row = db.execute('SELECT * FROM plan_cards WHERE id=?', (card_id,)).fetchone()
    if not row or row['status'] not in ('todo', 'active'):
        return False
    total, left = plan_sheet_stats(db, card_id)
    if not total or left:
        return False
    today = now()[:10]
    db.execute("UPDATE plan_cards SET status='done',actual_start=CASE WHEN actual_start='' THEN ? ELSE actual_start END,actual_end=?,updated_at=? WHERE id=?",
               (today, today, now(), card_id))
    plan_log(db, dict(row), actor_id, 'done', f'名下图纸全部盖章，自动完成（{today}）')
    plan_sync_parent(db, row['parent_id'])
    plan_task_sync(db, actor_id, card_id)
    return True


def link_work(db, user, project_id, value):
    """上传表单里「归到」选的是一个任务，还是计划里的一个图纸步骤（写成 s:编号）。返回 (task_id, plan_card_id)，只会有一个。"""
    if isinstance(value, str) and value.startswith('s:'):
        return None, link_plan_card(db, user, project_id, ident(value[2:], '计划步骤'))
    return link_task(db, user, project_id, value), None


def link_task(db, user, project_id, value):
    """A drawing or package may be filed under one task of the same project.

    Filing the first document under a task that has not started moves it to 进行中:
    the upload itself is the evidence that work began.
    """
    if value in (None, '', 0, '0'):
        return None
    task_id = ident(value, '关联任务')
    task = db.execute('SELECT * FROM tasks WHERE id=?', (task_id,)).fetchone()
    require(task and task['project_id'] == project_id, '关联任务不属于这个项目。', 409)
    require(manages(user) or user['id'] in (task['assignee_id'], task['created_by']), '只能关联自己负责或派发的任务。', 403)
    if task['status'] == 'pending':
        db.execute("UPDATE tasks SET status='progress',updated_at=? WHERE id=?", (now(), task_id))
    return task_id


def open_set(db, user, project_id, name, people):
    """A folder drop is one review package; re-uploading the folder reuses it."""
    name = clean_folder(name)[:120]
    require(bool(name), '图纸包名称无效。')
    row = db.execute('SELECT * FROM drawing_sets WHERE project_id=? AND name=?', (project_id, name)).fetchone()
    if row:
        require(row['author_id']==user['id'], '仅图纸包设计人可以修改此包。',403)
        if people.get('task_id') and not row['task_id'] and not row['plan_card_id']:
            db.execute('UPDATE drawing_sets SET task_id=?,plan_card_id=? WHERE id=?', (*link_work(db, user, project_id, people.get('task_id')), row['id']))
            return one(db, 'drawing_sets', row['id'])
        return dict(row)
    project = one(db,'projects',project_id)
    check_route(db,project)
    people = {**people, **{k:project[k] for k in ROUTE}}
    checker = ident(people.get('checker_id'), '标准化员')
    reviewer = ident(people.get('reviewer_id'), '审核人')
    approver = ident(people.get('approver_id'), '批准人', optional=True)
    stamper = ident(people.get('stamper_id'), '盖章人')
    stages = [user['id'], checker, reviewer] + ([approver] if approver else [])
    require(len(set(stages)) == len(stages), '设计、标准化、审核和批准人必须各不相同。')
    require(stamper not in stages,'内勤盖章人须独立于设计和审签岗位。',409)
    for person in set(stages + [stamper]):
        require(one(db, 'members', person)['active'],'不能指派已停用的人员。',409)
    t = now()
    task_id, card_id = link_work(db, user, project_id, people.get('task_id'))
    set_id = db.execute('''INSERT INTO drawing_sets(project_id,name,author_id,checker_id,reviewer_id,approver_id,stamper_id,status,created_at,updated_at,task_id,plan_card_id)
                           VALUES (?,?,?,?,?,?,?,'draft',?,?,?,?)''',
                        (project_id, name, user['id'], checker, reviewer, approver, stamper, t, t, task_id, card_id)).lastrowid
    set_event(db, set_id, user['id'], 'created', '')
    return one(db, 'drawing_sets', set_id)


def restart_set(db, user, set_id, note):
    """Re-uploading any sheet sends the whole package back to checking."""
    s = one(db, 'drawing_sets', set_id)
    if s['status'] == 'stamped':
        return False
    require(not db.execute("SELECT 1 FROM drawings WHERE set_id=? AND status='stamped' LIMIT 1",(set_id,)).fetchone(),'部分盖章的图纸包已锁定，不能换版。',409)
    for d in set_members(db,set_id):
        archive_review_signatures(db,d['id'],d['version'])
    t = now()
    db.execute('UPDATE drawing_sets SET status=?,updated_at=? WHERE id=?', ('checking', t, set_id))
    db.execute("UPDATE drawings SET status='checking',updated_at=? WHERE set_id=? AND status<>'checking'", (t, set_id))
    if s['status'] != 'checking':
        set_event(db, set_id, user['id'], 'restarted', note)
    return s['status'] != 'checking'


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
    require(package['status'] != 'stamped' and not db.execute("SELECT 1 FROM drawings WHERE set_id=? AND status='stamped' LIMIT 1", (set_id,)).fetchone(), '已开始盖章的图纸包不能重新上传。', 409)
    prior = db.execute('SELECT * FROM folder_uploads WHERE set_id=?', (set_id,)).fetchone()
    if prior:
        missing = set(json.loads(prior['expected'])) - set(json.loads(prior['received']))
        require(missing <= expected.keys(), '上批还有缺件，请重新选择包含缺件的原文件夹。', 409)
    token = secrets.token_hex(16)
    db.execute("INSERT OR REPLACE INTO folder_uploads VALUES (?,?,?,'{}')", (set_id, token, json.dumps(expected)))
    if package['status'] != 'draft':
        set_event(db, set_id, user['id'], 'restarted', '上传文件夹，等待核对清单并重新送审')
    db.execute("UPDATE drawing_sets SET status='draft',revision=revision+1,updated_at=? WHERE id=?", (now(), set_id))
    db.execute("UPDATE drawings SET status='draft' WHERE set_id=?", (set_id,))
    return {'set_id': set_id, 'token': token}


def draft_discard(db, user, drawing_id):
    """第五十八版：传错了的草稿图纸可以拿掉。

    只限还没送审过的图纸包里的图纸：送审过的图纸要留着审签记录，不能删。包里最后一张也拿掉以后，空包一起删。
    """
    d = one(db, 'drawings', drawing_id)
    open_project(db, d['project_id'])
    require(d['author_id'] == user['id'] or manages(user), '只有上传的人可以移除草稿。', 403)
    require(bool(d['set_id']), '单张图纸不能在这里移除。', 409)
    s = one(db, 'drawing_sets', d['set_id'])
    sent = db.execute("SELECT 1 FROM set_events WHERE set_id=? AND action IN ('submitted','restarted') LIMIT 1", (s['id'],)).fetchone()
    require(s['status'] == 'draft' and d['status'] == 'draft' and not sent, '这份图纸已经送审过，不能移除；要改请上传新版本。', 409)
    tables = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
    for table in tables:
        if table != 'drawings' and any(c[1] == 'drawing_id' for c in db.execute(f'PRAGMA table_info("{table}")').fetchall()):
            db.execute(f'DELETE FROM "{table}" WHERE drawing_id=?', (d['id'],))
    db.execute("DELETE FROM stage_signoffs WHERE kind='drawing' AND item_id=?", (d['id'],))
    db.execute('DELETE FROM drawings WHERE id=?', (d['id'],))
    plan = db.execute('SELECT * FROM folder_uploads WHERE set_id=?', (s['id'],)).fetchone()
    if plan:
        expected, received = json.loads(plan['expected']), json.loads(plan['received'])
        for key in [k for k, v in received.items() if v == d['id']]:
            received.pop(key, None)
            expected.pop(key, None)
        db.execute('UPDATE folder_uploads SET expected=?,received=? WHERE set_id=?', (json.dumps(expected), json.dumps(received), s['id']))
    left = db.execute('SELECT COUNT(*) FROM drawings WHERE set_id=?', (s['id'],)).fetchone()[0]
    if not left:
        db.execute('DELETE FROM folder_uploads WHERE set_id=?', (s['id'],))
        db.execute('DELETE FROM set_events WHERE set_id=?', (s['id'],))
        db.execute('DELETE FROM drawing_bundles WHERE set_id=?', (s['id'],))
        db.execute("DELETE FROM stage_signoffs WHERE kind='set' AND item_id=?", (s['id'],))
        db.execute('DELETE FROM drawing_sets WHERE id=?', (s['id'],))
    else:
        db.execute('UPDATE drawing_sets SET updated_at=? WHERE id=?', (now(), s['id']))
    return {'ok': True, 'left': left}


def submit_set(db, user, set_id, note='', token=None, revision=None):
    """Hand the finished package to the checker in one action."""
    s = one(db, 'drawing_sets', set_id)
    if revision is not None:
        require(revision == s['revision'], '图纸包已变化，请重新打开清单确认后送审。', 409)
    project = one(db, 'projects', s['project_id'])
    open_project(db, s['project_id'])
    drawings = set_members(db, set_id)
    require(bool(drawings), '这个图纸包还没有图纸。', 409)
    allowed = permissions_set(s, user, project, drawings)
    require(allowed['can_submit'] or (allowed['can_upload'] and s['status'] == 'checking'),
            '只有图纸包的设计人可以提交审校。', 403)
    plan = db.execute('SELECT * FROM folder_uploads WHERE set_id=?', (set_id,)).fetchone()
    if plan:
        received = json.loads(plan['received'])
        require(token is None or token == plan['token'], '上传批次已变化。', 409)
        require(json.loads(plan['expected']).keys() == received.keys() and len(set(received.values())) == len(received), '文件清单未收齐，请补传后再提交。', 409)
        db.execute('DELETE FROM folder_uploads WHERE set_id=?', (set_id,))
    require(all(d['version'] > 0 for d in drawings), '还有图纸没有上传文件。', 409)
    # 已经在审校中的包不重复记流水：重新上传时服务端已把它退回标准化。
    if s['status'] == 'checking' and all(d['status'] == 'checking' for d in drawings):
        return len(drawings)
    for d in drawings:
        archive_review_signatures(db,d['id'],d['version'])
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
    require(data.get('revision')==s['revision'], '图纸包已更新，请重新打开并审阅当前版本。',409)
    check_sheet_route(db,s)
    require(bool(drawings), '这个图纸包还没有图纸。', 409)
    attach_signers(db, [s], 'set')
    allowed = permissions_set(s, user, project, drawings)
    decision = choice(data, 'decision', '审批结果', ('approve', 'return'))
    stage = choice(data, 'stage', '审批节点', REVIEWERS)
    require(s['status'] == stage, '图纸包状态已变化，请刷新。', 409)
    require(allowed['can_decide'], '只有当前节点的指定审批人可以审批。', 403)
    note = text(data, 'note', '审批意见', 2000, decision == 'return')
    left = []
    if decision == 'return':
        status, event = 'returned', 'returned'
    else:
        status, event = {'checking': ('reviewing', 'checked'),
                         'reviewing': ('approving' if s['approver_id'] else 'awaiting_stamp', 'reviewed'),
                         'approving': ('awaiting_stamp', 'approved')}[stage]
        # 会签：本环节还有人没通过时，只记下这一位的通过，整包不前进。
        left = [m for m in s.get('stage_signers', []) if m != user['id'] and m not in s.get('stage_signed', [])]
        if left:
            record_signoff(db, 'set', s, stage, user['id'])
            status, event = stage, 'cosigned'
    if not left:
        clear_signoffs(db, 'set', set_id)
    t = now()
    db.execute('UPDATE drawing_sets SET status=?,updated_at=? WHERE id=?', (status, t, set_id))
    db.execute('UPDATE drawings SET status=?,updated_at=? WHERE set_id=?', (status, t, set_id))
    primary = s[REVIEWERS[stage]] == user['id']
    for d in drawings:
        drawing_event(db, d['id'], d['version'], user['id'], event, note)
        # 主任工程师在包上签一次，包内每张图纸的同一栏都落上他的名字。会签人不签图框。
        if decision == 'approve' and primary:
            sign_signature(db, d['id'], d['version'], SIGN_BY_STAGE[stage], user['id'])
    set_event(db, set_id, user['id'], event, note)
    # 没有会签时返回内容与原来完全一致；有人还没通过时才多带一项 waiting。
    return {'status': status, 'count': len(drawings), **({'waiting': left} if left else {})}


def set_detail(db, user, set_id):
    s = one(db, 'drawing_sets', set_id)
    require(can_view_project(db, user, s['project_id']), '记录不存在或不可访问。', 404)
    project = one(db, 'projects', s['project_id'])
    drawings = set_members(db, set_id)
    roles = ('author_id', 'checker_id', 'reviewer_id', 'approver_id', 'stamper_id')
    visible = drawings if manages(user) or user['id'] in (s[k] for k in roles) or is_cosigner(db, s['project_id'], user['id']) \
        else [d for d in drawings if involved(d, user['id'])]
    attach_signers(db, [s], 'set')
    attach_signers(db, drawings, 'drawing')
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
    check_route(db,project)
    data = {**data, **{k:project[k] for k in ROUTE}}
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
        require(one(db, 'members', person)['active'], '不能指派已停用的人员。',409)
    require(stamper not in stages, '内勤盖章人须独立于设计和审签岗位。',409)
    require(not db.execute('SELECT 1 FROM drawings WHERE project_id=? AND code=?', (project_id, code)).fetchone(), '此项目已存在该图号。', 409)
    task_id, card_id = (None, None) if set_id else link_work(db, user, project_id, data.get('task_id'))
    t = now()
    drawing_id = db.execute('''INSERT INTO drawings(project_id,set_id,code,title,description,folder,author_id,checker_id,reviewer_id,approver_id,stamper_id,status,created_at,updated_at,task_id,plan_card_id)
                               VALUES (?,?,?,?,?,?,?,?,?,?,?,'draft',?,?,?,?)''',
                            (project_id, set_id, code, title, description, folder[:180], user['id'],
                             checker, reviewer, approver, stamper, t, t, task_id, card_id)).lastrowid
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
    drawing = one(db, 'drawings', drawing_id)
    require(involved(drawing, user['id']) or is_cosigner(db, drawing['project_id'], user['id'])
            or (manages(user) and can_view_project(db, user, drawing['project_id'])),
            '记录不存在或不可访问。', 404)
    attach_signers(db, [drawing], 'drawing')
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
            'annotations': rows(db,'SELECT * FROM annotations WHERE drawing_id=? ORDER BY id',(drawing_id,)),
            'issues': rows(db,'SELECT * FROM issues WHERE drawing_id=? ORDER BY id',(drawing_id,)),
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


def submit_drawing(db, user, drawing_id, filename, content, note, advance=True, returned_version=None):
    drawing = view_drawing(db, user, drawing_id)
    require(drawing['can_submit'] or drawing['can_reupload'], '仅设计人员可提交或上传新版本。', 403)
    if returned_version is not None:
        require(drawing['status'] == 'returned' and drawing['version'] == returned_version,
                '图纸状态或版本已变化，请重新打开待办核对当前版本。', 409)
        if drawing['set_id']:
            package = one(db, 'drawing_sets', drawing['set_id'])
            require(package['status'] == 'returned', '图纸包已重新送审，请刷新。', 409)
            advance = False  # Remaining corrections are collected before the author sends the whole package.
    if drawing.get('set_id') and (advance or returned_version is not None):
        require(not db.execute('SELECT 1 FROM folder_uploads WHERE set_id=?', (drawing['set_id'],)).fetchone(), '请从原文件夹补全本次上传。', 409)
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
    event = 'revised' if returned_version is not None and not advance else 'submitted'
    drawing_event(db, drawing_id, version, user['id'], event, note)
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


def decide_drawing(db, user, drawing_id, data):
    drawing = view_drawing(db, user, drawing_id)
    check_sheet_route(db,drawing)
    decision = choice(data, 'decision', '审批结果', ('approve', 'return'))
    stage = choice(data, 'stage', '审批节点', REVIEWERS)
    version = ident(data.get('version'), '图纸版本')
    require(drawing['version'] == version and drawing['status'] == stage, '版本或审批节点已变化，请刷新。', 409)
    require(drawing['can_decide'], '只有当前节点的指定审批人可以审批。', 403)
    note = text(data, 'note', '审批意见', 2000, decision == 'return')
    left = []
    if decision == 'return':
        status, event = 'returned', 'returned'
    else:
        status, event = {'checking': ('reviewing', 'checked'),
                         'reviewing': ('approving' if drawing['approver_id'] else 'awaiting_stamp', 'reviewed'),
                         'approving': ('awaiting_stamp', 'approved')}[stage]
        # 会签：本环节还有人没通过时，只记下这一位的通过，环节不前进。
        left = [m for m in drawing.get('stage_signers', []) if m != user['id'] and m not in drawing.get('stage_signed', [])]
        if left:
            record_signoff(db, 'drawing', drawing, stage, user['id'])
            status, event = stage, 'cosigned'
    if not left:
        clear_signoffs(db, 'drawing', drawing_id)
    db.execute('UPDATE drawings SET status=?,updated_at=? WHERE id=?', (status, now(), drawing_id))
    drawing_event(db, drawing_id, version, user['id'], event, note)
    if decision == 'approve' and drawing[REVIEWERS[stage]] == user['id']:
        sign_signature(db, drawing_id, version, SIGN_BY_STAGE[stage], user['id'])
    return {'ok': True, 'status': status, **({'waiting': left} if left else {})}


def record_stamp(db, user, drawing_id, data, stamped_pdf=None, geometry=None):
    drawing = view_drawing(db, user, drawing_id)
    check_sheet_route(db,drawing)
    version = ident(data.get('version'), '图纸版本')
    require(drawing['version'] == version, '版本已变化，请刷新。', 409)
    require(drawing['can_stamp'], '仅待盖章状态的指定盖章人可以登记。', 403)
    require(bool(stamped_pdf and stamped_pdf.startswith(b'%PDF-')), '未生成带章 PDF，图纸保留在待盖章。',409)
    require_complete_signatures(db,drawing_id,version)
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
    db.execute("UPDATE drawings SET status='stamped',stamp_provider='controlled',stamp_reference=?,stamped_pdf=?,"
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
    task_id = drawing.get('task_id')
    if not task_id and drawing.get('set_id'):
        task_id = db.execute('SELECT task_id FROM drawing_sets WHERE id=?', (drawing['set_id'],)).fetchone()[0]
    complete_sealed_task(db, task_id)
    card_id = drawing.get('plan_card_id')
    if not card_id and drawing.get('set_id'):
        card_id = db.execute('SELECT plan_card_id FROM drawing_sets WHERE id=?', (drawing['set_id'],)).fetchone()[0]
    complete_sealed_card(db, card_id, user['id'])


def complete_sealed_task(db, task_id):
    """任务名下的图纸全部盖章后，任务自动完成。

    一个任务的图纸从上传、审签到盖章都记在这个任务上；最后一张盖章就是这件事做完了，不用负责人再回来点一次「完成」。
    还有没完成的子任务时不动，由负责人自己判断。返回是否改了状态。
    """
    if not task_id:
        return False
    task = db.execute('SELECT status FROM tasks WHERE id=?', (task_id,)).fetchone()
    if not task or task['status'] == 'done':
        return False
    total, left = db.execute('''SELECT COUNT(*), COALESCE(SUM(status<>'stamped'),0) FROM drawings
            WHERE task_id=:t OR set_id IN (SELECT id FROM drawing_sets WHERE task_id=:t)''', {'t': task_id}).fetchone()
    if not total or left:
        return False
    if db.execute("SELECT 1 FROM tasks WHERE parent_id=? AND status<>'done' LIMIT 1", (task_id,)).fetchone():
        return False
    db.execute("UPDATE tasks SET status='done',progress=100,updated_at=? WHERE id=?", (now(), task_id))
    return True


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


def confirm_signature_positions(db, member_id, sheets, data):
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
        db.execute('UPDATE drawing_signatures SET ink_key=?,ink_boxes=? WHERE drawing_id=? AND version=? AND role=? AND member_id=?',
                   (ink[0],json.dumps(boxes),*key,SIGN_BY_STAGE[data['stage']],member_id))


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
                'controlled':version==drawing['version'] and drawing['has_stamped_pdf']}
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


NUDGE_DAYS = 14


def nudge(db, user, kind, item_id, acknowledgment=False):
    """提醒一下：任务没签收或拖着没做，提醒负责人；图纸、图纸包停在某个环节，提醒当前处理人。

    同一个人对同一条记录一天只能提醒一次。提醒只是一条通知，不改任务或图纸的状态。
    acknowledgment（第五十九版）：任务已经签收过，但内容后来改了，派发人要负责人再确认一次——
    这时把签收时间清掉，任务回到「未签收」，负责人收到一条提醒。这一次不受一天一次的限制，
    清掉以后再点就是普通的提醒了。
    """
    uid = user['id']
    renew = False
    if kind == 'tasks':
        task = one(db, 'tasks', item_id)
        require(can_view_project(db, user, task['project_id']), '记录不存在或不可访问。', 404)
        require(task['status'] != 'done', '任务已经完成，不需要提醒。', 409)
        if acknowledgment:
            open_project(db, task['project_id'])
            renew = bool(task['received_at'])
        require(manages(user) or uid == task['created_by'], '只有派发人或管理员可以提醒。', 403)
        targets, ref_kind = [task['assignee_id']], 'task'
    else:
        require(kind in ('drawings', 'sets'), '操作不存在。', 404)
        is_set = kind == 'sets'
        obj = set_detail(db, user, item_id)['set'] if is_set else view_drawing(db, user, item_id)
        require(obj['status'] in ('checking', 'reviewing', 'approving', 'awaiting_stamp', 'returned'), '这份图纸现在没有在等人处理。', 409)
        require(manages(user) or uid in (obj['author_id'], obj['checker_id'], obj['reviewer_id'], obj['approver_id'], obj['stamper_id']),
                '只有这份图纸的设计人、审签人或管理员可以提醒。', 403)
        targets = [obj['author_id']] if obj['status'] == 'returned' else (obj.get('pending_assignees') or [obj.get('current_assignee_id')])
        ref_kind = 'set' if is_set else 'drawing'
    targets = [t for t in dict.fromkeys(targets) if t and t != uid]
    require(targets, '现在是你自己在处理，不需要提醒。', 409)
    require(renew or not db.execute('SELECT 1 FROM nudges WHERE kind=? AND ref_id=? AND from_id=? AND created_at>=? LIMIT 1',
                           (ref_kind, item_id, uid, now()[:10])).fetchone(), '今天已经提醒过了，明天可以再提醒一次。', 409)
    if renew:
        db.execute('UPDATE tasks SET received_at=NULL,updated_at=? WHERE id=?', (now(), item_id))
    for target in targets:
        db.execute('INSERT INTO nudges(kind,ref_id,from_id,to_id,created_at) VALUES (?,?,?,?,?)', (ref_kind, item_id, uid, target, now()))
    return {'ok': True, 'to': targets, 'renewed': renew}


def relink_task(db, user, kind, item_id, value):
    """把一张图纸或一个图纸包挂到任务名下、换到另一个任务名下，或者取消关联（value 为空）。

    图纸不一定要有任务，但挂在任务名下以后，审签和盖章的进度就记在那个任务里，最后一张盖章时任务自动完成。
    图纸包里的图纸跟着图纸包走，不单独关联。能改的人：管理员、设计人，以及新旧任务的负责人和派发人。
    """
    require(kind in ('drawings', 'sets'), '操作不存在。', 404)
    is_set = kind == 'sets'
    obj = set_detail(db, user, item_id)['set'] if is_set else view_drawing(db, user, item_id)
    require(is_set or not obj.get('set_id'), '图纸包里的图纸跟着图纸包走，请在图纸包上关联任务。', 409)
    require(one(db, 'projects', obj['project_id'])['status'] != 'closed', '项目已关闭，不能再更改关联任务。', 409)
    table = 'drawing_sets' if is_set else 'drawings'
    uid = user['id']
    old_id = db.execute(f'SELECT task_id FROM {table} WHERE id=?', (item_id,)).fetchone()[0]
    old = db.execute('SELECT assignee_id,created_by FROM tasks WHERE id=?', (old_id,)).fetchone() if old_id else None
    insider = manages(user) or uid == obj['author_id'] or bool(old and uid in (old['assignee_id'], old['created_by']))
    if value in (None, '', 0, '0'):
        require(insider, '只有设计人、任务的负责人或派发人可以取消关联。', 403)
        new_id = None
    else:
        new_id = ident(value, '关联任务')
        task = db.execute('SELECT * FROM tasks WHERE id=?', (new_id,)).fetchone()
        require(task and task['project_id'] == obj['project_id'], '关联任务不属于这个项目。', 409)
        require(task['status'] != 'done', '这个任务已经完成，不能再往里加图纸。', 409)
        require(insider or uid in (task['assignee_id'], task['created_by']), '只有设计人、任务的负责人或派发人可以关联。', 403)
        if task['status'] == 'pending':
            db.execute("UPDATE tasks SET status='progress',updated_at=? WHERE id=?", (now(), new_id))
    db.execute(f'UPDATE {table} SET task_id=? WHERE id=?', (new_id, item_id))
    # 换过来的图纸可能已经全部盖章：两边的任务都按「图纸全部盖章即完成」再判断一次。
    complete_sealed_task(db, new_id)
    complete_sealed_task(db, old_id)
    return {'ok': True, 'task_id': new_id}


def relink_work(db, user, kind, item_id, value):
    """图纸或图纸包归到哪项工作：一个任务，或者计划里的一个图纸步骤（s:编号），或者都不归（空）。只归一处，换到一边就把另一边清掉。"""
    require(kind in ('drawings', 'sets'), '操作不存在。', 404)
    is_set = kind == 'sets'
    table = 'drawing_sets' if is_set else 'drawings'
    if not (isinstance(value, str) and value.startswith('s:')):
        result = relink_task(db, user, kind, item_id, value)
        old_card = db.execute(f'SELECT plan_card_id FROM {table} WHERE id=?', (item_id,)).fetchone()[0]
        if old_card:
            db.execute(f'UPDATE {table} SET plan_card_id=NULL WHERE id=?', (item_id,))
            complete_sealed_card(db, old_card, user['id'])
        return {**result, 'plan_card_id': None}
    obj = set_detail(db, user, item_id)['set'] if is_set else view_drawing(db, user, item_id)
    require(is_set or not obj.get('set_id'), '图纸包里的图纸跟着图纸包走，请在图纸包上更改。', 409)
    require(one(db, 'projects', obj['project_id'])['status'] != 'closed', '项目已关闭，不能再更改。', 409)
    old_task, old_card = db.execute(f'SELECT task_id,plan_card_id FROM {table} WHERE id=?', (item_id,)).fetchone()
    new_card = ident(value[2:], '计划步骤')
    if new_card != old_card:
        link_plan_card(db, user, obj['project_id'], new_card)
    db.execute(f'UPDATE {table} SET plan_card_id=?,task_id=NULL WHERE id=?', (new_card, item_id))
    # 换过来的图纸可能已经全部盖章：新旧两边都再判断一次。
    complete_sealed_card(db, new_card, user['id'])
    if old_card and old_card != new_card:
        complete_sealed_card(db, old_card, user['id'])
    complete_sealed_task(db, old_task)
    return {'ok': True, 'task_id': None, 'plan_card_id': new_card}


def delivery_action(db,user,kind,item,action,data):
    if action=='nudge':
        return nudge(db,user,kind,item,acknowledgment=kind=='tasks' and (data or {}).get('acknowledgment') is True)
    if action=='link':
        return relink_work(db,user,kind,item,(data or {}).get('task_id'))
    if kind=='tasks' and action=='receive':
        task=one(db,'tasks',item)
        require(task['assignee_id']==user['id'],'只有任务负责人可签收。',403)
        open_project(db, task['project_id'])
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


DRAWING_LIST = ','.join('d.'+key for key in ('id','project_id','set_id','code','title','description','folder','author_id','checker_id','reviewer_id','approver_id','stamper_id','status','version','stamp_reference','stamp_provider','stamp_page','stamp_x','stamp_y','stamp_size','created_at','updated_at','task_id','plan_card_id'))+', d.stamped_pdf IS NOT NULL AS has_stamped_pdf'


# 进入当前审签环节的时间：取最近一次改变环节的流转记录，用来计算「已等待多久」。
STAGE_EVENTS = "('created','submitted','checked','reviewed','approved','returned','restarted','stamped')"  # 'cosigned' 不改变环节，不算在内
SHEET_SINCE = f"(SELECT MAX(e.created_at) FROM drawing_events e WHERE e.drawing_id=d.id AND e.action IN {STAGE_EVENTS})"
SET_SINCE = f"(SELECT MAX(e.created_at) FROM set_events e WHERE e.set_id=s.id AND e.action IN {STAGE_EVENTS})"
IN_FLIGHT = "('checking','reviewing','approving','awaiting_stamp','returned')"


def project_stats(db, projects, scope, params):
    """按项目汇总可以数出来的事实：任务完成数、逾期数、各环节图纸张数、在途图纸里等待最久的一项。

    只给汇总数字，不带他人任务或图纸的内容，所以项目参与人都可以看到同一组数字。
    """
    index = {p['id']: p for p in projects}
    for p in projects:
        p['stats'] = {'tasks': 0, 'tasks_done': 0, 'tasks_late': 0, 'sheets': {}, 'waiting_since': '', 'waiting_status': '',
                      'by_status': {'pending': 0, 'progress': 0, 'done': 0}, 'due_week': 0,
                      'base': {'created': 0, 'done': 0}, 'weeks': [], 'load': [], 'stages': {}}
    for pid, total, done, late in db.execute(f'''SELECT project_id, COUNT(*), SUM(status='done'),
            SUM(status<>'done' AND due_at<>'' AND due_at<:today) FROM tasks
            WHERE project_id IN ({scope}) GROUP BY project_id''', {**params, 'today': now()[:10]}):
        index[pid]['stats'].update(tasks=total, tasks_done=done or 0, tasks_late=late or 0)
    for pid, status, count in db.execute(f'''SELECT project_id, status, COUNT(*) FROM drawings
            WHERE project_id IN ({scope}) GROUP BY project_id, status''', params):
        index[pid]['stats']['sheets'][status] = count
    for pid, status, since in db.execute(f'''SELECT project_id, status, since FROM (
            SELECT s.project_id AS project_id, s.status AS status, COALESCE({SET_SINCE}, s.updated_at) AS since
              FROM drawing_sets s WHERE s.status IN {IN_FLIGHT}
            UNION ALL
            SELECT d.project_id, d.status, COALESCE({SHEET_SINCE}, d.updated_at)
              FROM drawings d WHERE d.set_id IS NULL AND d.status IN {IN_FLIGHT})
            WHERE project_id IN ({scope}) ORDER BY since DESC''', params):
        stats = index[pid]['stats']
        stats.update(waiting_since=since, waiting_status=status)
        # 每个环节有几件在等、等得最久的一件从哪天开始等：这一圈按时间从近到远，最后写进去的就是最早的。
        stage = stats['stages'].setdefault(status, {'n': 0, 'since': since})
        stage['n'] += 1
        stage['since'] = since
    project_history(db, index, scope, params)
    project_work(db, index, scope, params)


def task_portions(tasks):
    """每个一级任务完成了多少（0 到 1）。tasks 是 (id, parent_id, status) 的列表。

    没有子任务的任务：完成算 1，没完成算 0。有子任务的任务：自己算一份，每个子任务各算一份，
    子任务还有下一级就照同样的办法往下算。所以子任务做完一个，上级任务和整个项目的进度都会往前走一点。
    """
    status = {tid: st for tid, _, st in tasks}
    kids = {}
    for tid, parent, _ in tasks:
        if parent in status:
            kids.setdefault(parent, []).append(tid)
    done = {}
    def portion(tid, seen=()):
        if tid in done:
            return done[tid]
        if status[tid] == 'done' or tid in seen:
            value = 1.0 if status[tid] == 'done' else 0.0
        else:
            below = kids.get(tid, [])
            value = sum(portion(k, seen + (tid,)) for k in below) / (len(below) + 1)
        done[tid] = value
        return value
    return {tid: portion(tid) for tid, parent, _ in tasks if parent not in status}


def project_work(db, index, scope, params):
    """项目进度和各小组的工作：进度按一级任务平均，每个一级任务的完成度由它下面的子任务算出来（见 task_portions）。

    小组 = 一级任务负责人所在的小组；它下面各级子任务都算在这个小组名下。每个小组给出负责人、进度、
    未完成和逾期的数量，以及五种任务类型各有几条、完成几条。仍然只有数量，项目参与人看到同一组数字。
    """
    today = now()[:10]
    by_project = {pid: [] for pid in index}
    for row in db.execute(f'''SELECT t.project_id,t.id,t.parent_id,t.assignee_id,t.status,t.due_at,t.task_type,
            COALESCE(m.team,'') FROM tasks t LEFT JOIN members m ON m.id=t.assignee_id
            WHERE t.project_id IN ({scope}) ORDER BY t.id''', params):
        by_project[row[0]].append(row[1:])
    for pid, items in by_project.items():
        stats = index[pid]['stats']
        portions = task_portions([(tid, parent, status) for tid, parent, _, status, _, _, _ in items])
        parent_of = {tid: parent for tid, parent, *_ in items}
        def root(tid):
            hops = 0
            while parent_of.get(tid) in parent_of and hops < 50:
                tid, hops = parent_of[tid], hops + 1
            return tid
        teams, order = {}, []
        team_of_root = {tid: (team or '') for tid, _, _, _, _, _, team in items if tid in portions}
        for tid, parent, assignee, status, due, kind, _ in items:
            top = root(tid)
            name = team_of_root.get(top, '')
            if name not in teams:
                teams[name] = {'team': name, 'owners': [], 'roots': 0, 'roots_done': 0, 'share': 0.0, 'open': 0, 'late': 0, 'types': {}}
                order.append(name)
            row = teams[name]
            late = status != 'done' and bool(due) and due[:10] < today
            if tid == top:
                row['roots'] += 1
                row['roots_done'] += status == 'done'
                row['share'] += portions[tid]
                if assignee not in row['owners']:
                    row['owners'].append(assignee)
            row['open'] += status != 'done'
            row['late'] += late
            cell = row['types'].setdefault(kind or '', {'n': 0, 'done': 0, 'late': 0})
            cell['n'] += 1
            cell['done'] += status == 'done'
            cell['late'] += late
        for row in teams.values():
            row['percent'] = int(row.pop('share') * 100 / row['roots'] + 1e-9) if row['roots'] else 0
        total = len(portions)
        stats['progress'] = {'percent': int(sum(portions.values()) * 100 / total + 1e-9) if total else 0,
                             'roots': total, 'roots_done': sum(1 for tid in portions if portions[tid] >= 1)}
        stats['teams'] = [teams[name] for name in order]


HISTORY_WEEKS = 8


def project_history(db, index, scope, params):
    """项目概览页的几张图要用的汇总数：近 8 周每周新派发、完成的任务数和盖章的图纸数，每个人名下的任务数。

    仍然只有数量，没有任务或图纸的内容，所以项目参与人看到的是同一组数字。
    任务没有单独的完成时间，这里用「已完成」任务最后一次改动的时间。
    """
    today = datetime.now().date()
    monday = today - timedelta(days=today.weekday())
    starts = [(monday - timedelta(weeks=n)).isoformat() for n in range(HISTORY_WEEKS - 1, -1, -1)]
    soon = (today + timedelta(days=7)).isoformat()
    today = today.isoformat()
    for p in index.values():
        p['stats']['weeks'] = [{'start': start, 'created': 0, 'done': 0, 'stamped': 0} for start in starts]

    def slot(stats, moment):
        day = str(moment or '')[:10]
        if day < starts[0]:
            return None
        for week in reversed(stats['weeks']):
            if day >= week['start']:
                return week
        return None

    load = {}
    for pid, assignee, status, due, created, updated in db.execute(f'''SELECT project_id,assignee_id,status,due_at,created_at,updated_at
            FROM tasks WHERE project_id IN ({scope})''', params):
        stats = index[pid]['stats']
        stats['by_status'][status] += 1
        late = status != 'done' and bool(due) and due[:10] < today
        if status != 'done' and due and today <= due[:10] <= soon:
            stats['due_week'] += 1
        week = slot(stats, created)
        if week:
            week['created'] += 1
        else:
            stats['base']['created'] += 1
        if status == 'done':
            week = slot(stats, updated)
            if week:
                week['done'] += 1
            else:
                stats['base']['done'] += 1
        row = load.setdefault((pid, assignee), {'id': assignee, 'open': 0, 'late': 0, 'done': 0})
        row['done' if status == 'done' else 'open'] += 1
        row['late'] += late
    for (pid, _), row in load.items():
        index[pid]['stats']['load'].append(row)
    for pid, moment in db.execute(f'''SELECT d.project_id, e.created_at FROM drawing_events e JOIN drawings d ON d.id=e.drawing_id
            WHERE e.action='stamped' AND e.created_at>=:first AND d.project_id IN ({scope})''', {**params, 'first': starts[0]}):
        week = slot(index[pid]['stats'], moment)
        if week:
            week['stamped'] += 1


FEED_DAYS = 30
FEED_LIMIT = 240
FEED_PER_RECORD = 3


def activity_feed(db, user, scope, params):
    """近 30 天的审签动态：谁在哪张图纸、哪个图纸包上做了什么。通知和项目概览页的「最近动态」都用它。

    范围和图纸库一致：管理员看得到的项目里的全部动态，其他人只看到自己参与审签的图纸。
    图纸包里的单张图纸不单独列出，只列图纸包本身的动态。
    每张图纸、每个图纸包只留最近的几步，这样动态多的项目不会把别的项目挤掉。
    """
    uid = user['id']
    since = (datetime.now() - timedelta(days=FEED_DAYS)).isoformat(timespec='seconds')
    args = {**params, 'uid': uid, 'since': since}
    involved = ':uid IN ({0}.author_id,{0}.checker_id,{0}.reviewer_id,{0}.approver_id,{0}.stamper_id)'
    wide = manages(user)
    sheets = rows(db, f'''SELECT 'drawing' AS kind, e.id, e.drawing_id AS ref, d.title, d.code, d.project_id, d.author_id,
              e.actor_id, e.action, e.note, e.created_at, ({involved.format('d')}) AS mine
            FROM (SELECT x.*, ROW_NUMBER() OVER (PARTITION BY x.drawing_id ORDER BY x.id DESC) AS recent
                  FROM drawing_events x WHERE x.created_at>=:since) e JOIN drawings d ON d.id=e.drawing_id
            WHERE d.set_id IS NULL AND e.recent<={FEED_PER_RECORD} AND d.project_id IN ({scope})
              AND ({'1' if wide else involved.format('d')}) ORDER BY e.id DESC LIMIT {FEED_LIMIT}''', args)
    packs = rows(db, f'''SELECT 'set' AS kind, e.id, e.set_id AS ref, s.name AS title, '' AS code, s.project_id, s.author_id,
              e.actor_id, e.action, e.note, e.created_at, ({involved.format('s')}) AS mine
            FROM (SELECT x.*, ROW_NUMBER() OVER (PARTITION BY x.set_id ORDER BY x.id DESC) AS recent
                  FROM set_events x WHERE x.created_at>=:since) e JOIN drawing_sets s ON s.id=e.set_id
            WHERE e.recent<={FEED_PER_RECORD} AND s.project_id IN ({scope})
              AND ({'1' if wide else involved.format('s')}) ORDER BY e.id DESC LIMIT {FEED_LIMIT}''', args)
    feed = sorted(sheets + packs, key=lambda e: (e['created_at'], e['id']), reverse=True)
    return feed[:FEED_LIMIT]


def state(db, user):
    is_admin = manages(user)
    uid = user['id']
    scope = project_scope_sql(user)
    params = {'uid': uid}
    projects = rows(db, f'SELECT * FROM projects WHERE id IN ({scope}) ORDER BY updated_at DESC,id DESC', params)
    # task_title：图纸挂在哪个任务名下。审签人不一定看得到那个任务，但要知道这份图纸是为哪件事出的，所以只带上任务名称。
    joined = (f'SELECT {DRAWING_LIST}, {SHEET_SINCE} AS stage_since, (SELECT t.title FROM tasks t WHERE t.id=d.task_id) AS task_title, v.size AS file_size, v.pdf_state AS pdf_state, v.pdf_pages AS pdf_pages, v.sign_rev AS sign_rev '
              'FROM drawings d LEFT JOIN drawing_versions v ON v.drawing_id=d.id AND v.version=d.version ')
    if is_admin:
        tasks = rows(db, f'SELECT * FROM tasks WHERE project_id IN ({scope}) ORDER BY id DESC', params)
        drawings = rows(db, joined + f'WHERE d.project_id IN ({scope}) ORDER BY d.id DESC', params)
    else:
        # 看得到的任务：我派的、派给我的；它们上面的各级父任务（知道这件事属于哪一件）；
        # 以及它们下面的各级子任务（我负责的任务下面，管理员或别人加的子任务也要看得到，不然任务卡着完成不了却不知道为什么）。
        tasks = rows(db, '''WITH RECURSIVE mine(id) AS (SELECT id FROM tasks WHERE ? IN (created_by,assignee_id)),
                    up(id) AS (SELECT id FROM mine UNION SELECT t.parent_id FROM tasks t JOIN up s ON s.id=t.id WHERE t.parent_id IS NOT NULL),
                    down(id) AS (SELECT id FROM mine UNION SELECT t.id FROM tasks t JOIN down d ON t.parent_id=d.id)
                    SELECT t.* FROM tasks t WHERE t.id IN (SELECT id FROM up UNION SELECT id FROM down) ORDER BY t.id DESC''', (uid,))
        drawings = rows(db, joined + 'WHERE ? IN (d.author_id,d.checker_id,d.reviewer_id,d.approver_id,d.stamper_id) '
                                    'OR d.project_id IN (SELECT project_id FROM route_cosigners WHERE member_id=?) '
                                    'ORDER BY d.id DESC', (uid, uid))
    index = {p['id']: p for p in projects}
    # Share assignment labels, not other participants' task records or actions.
    for p in projects:
        p['assignments'] = []
        p['assignment_flow'] = []
    for task in rows(db, f'''SELECT project_id,id,parent_id,created_by,assignee_id,title,created_at
            FROM tasks WHERE project_id IN ({scope}) ORDER BY id''', params):
        index[task.pop('project_id')]['assignment_flow'].append(task)
    for pid, title, assignee in db.execute(f'''SELECT DISTINCT project_id,title,assignee_id FROM tasks
            WHERE project_id IN ({scope}) ORDER BY project_id,title,assignee_id''', params):
        index[pid]['assignments'].append({'title':title, 'assignee_id':assignee})
    project_stats(db, projects, scope, params)
    cutoff = (datetime.now() - timedelta(minutes=STAMP_WAIT_MINUTES)).isoformat(timespec='seconds')
    packages = rows(db, f'''SELECT s.*, {SET_SINCE} AS stage_since, (SELECT t.title FROM tasks t WHERE t.id=s.task_id) AS task_title,
                             (SELECT COUNT(*) FROM drawings d WHERE d.set_id=s.id) AS count,
                             (SELECT COUNT(*) FROM drawings d WHERE d.set_id=s.id AND d.status='stamped') AS stamped_count,
                             (SELECT COUNT(*) FROM drawings d JOIN drawing_versions v
                                     ON v.drawing_id=d.id AND v.version=d.version
                                     WHERE d.set_id=s.id AND d.status='awaiting_stamp'
                                       AND (v.pdf_state='running'
                                            OR (v.pdf_state='pending' AND v.submitted_at>=?))) AS converting_count,
                             (SELECT COUNT(*) FROM drawings d WHERE d.set_id=s.id AND d.author_id=?) AS mine
                           FROM drawing_sets s ORDER BY s.updated_at DESC,s.id DESC''', (cutoff, uid))
    cosign = project_cosigners(db)
    for p in projects:
        p['cosigners'] = cosign.get(p['id'], {name: [] for name in COSIGN_STAGES})
    if not is_admin:
        mine = {r[0] for r in db.execute('SELECT project_id FROM route_cosigners WHERE member_id=?', (uid,))}
        packages = [s for s in packages
                    if uid in (s['author_id'], s['checker_id'], s['reviewer_id'], s['approver_id'], s['stamper_id'])
                    or s['mine'] or s['project_id'] in mine]
    attach_signers(db, packages, 'set')
    attach_signers(db, drawings, 'drawing')
    packages = [permissions_set(s, user, index[s['project_id']]) for s in packages if s['project_id'] in index]
    plan_cards, plan_blockers, plan_flows, plan_std, plan_feed = plan_state(db, user, index, scope, params)
    counts = {r['pdf_state']: r['n'] for r in db.execute('SELECT pdf_state,COUNT(*) AS n FROM drawing_versions GROUP BY pdf_state')}
    # 每条任务有几条评论、几个附件：卡片和表格上各显示一个小数字。
    talk = {r[0]: r[1] for r in db.execute('SELECT task_id,COUNT(*) FROM task_comments GROUP BY task_id')}
    held = {r[0]: r[1] for r in db.execute('SELECT task_id,COUNT(*) FROM task_files GROUP BY task_id')}
    return {'revision':state_revision(db,user),'overview_prefs':json.loads(user['overview_prefs']),'user': {**public_member(user, True), 'pet_slug': user['pet_slug'], 'pet_size': user['pet_size']}, 'members': catalog(db, manages_directory(user)), 'projects': projects,
            'org': org_tree(db, user), 'dispatch_routes': dispatch_directory(db, user),
            'dispatch_requests': rows(db, '''SELECT r.*, p.name AS project_name,
                (r.requester_id=? AND r.status='rejected' AND r.acknowledged_at IS NULL) AS needs_ack
                FROM dispatch_requests r
                JOIN projects p ON p.id=r.project_id WHERE r.requester_id=? OR r.approver_id=? OR r.cc_id=?
                ORDER BY (r.status='pending') DESC, r.id DESC''', (uid, uid, uid, uid)),
            'tasks': [{**permissions_task(t, user, index[t['project_id']]), 'comments': talk.get(t['id'], 0), 'files': held.get(t['id'], 0)} for t in tasks],
            'comment_notices': comment_notices(db, user, {t['id'] for t in tasks}),
            'personal_tasks': rows(db, '''SELECT id,title,description,due_at,status,updated_at FROM personal_tasks
                WHERE owner_id=? ORDER BY status='done',due_at='',due_at,id DESC''',(uid,)),
            'drawings': [permissions_drawing(d, user, index[d['project_id']]) for d in drawings],
            'sets': packages, 'plan_cards': plan_cards, 'plan_blockers': [], 'plan_milestones': plan_milestones(db, user, index, scope, params), 'plan_flows': plan_flows, 'plan_standard': plan_std, 'plan_templates': plan_templates(db), 'plan_kickoff': {'key': PLAN_KICKOFF['key'], 'title': PLAN_KICKOFF['title'], 'steps': [{**s, 'kids': []} for s in PLAN_KICKOFF['steps']]}, 'plan_feed': plan_feed, 'modules': MODULES, 'feed': activity_feed(db, user, scope, params),
            # 提醒：近两周别人提醒我的，加上今天我已经提醒过谁（按钮据此变成「今天已提醒」）。
            'nudges': rows(db, '''SELECT id,kind,ref_id,from_id,to_id,created_at FROM nudges
                WHERE (to_id=:uid AND created_at>=:since) OR (from_id=:uid AND created_at>=:today)
                ORDER BY id DESC LIMIT 100''', {'uid': uid, 'since': (datetime.now() - timedelta(days=NUDGE_DAYS)).isoformat(timespec='seconds'), 'today': now()[:10]}),
            'conversion': {'pending': counts.get('pending', 0), 'running': counts.get('running', 0),
                           'failed': counts.get('failed', 0), 'ready': counts.get('ready', 0)}}


def member_detail(db, user, member_id):
    if user['role'] == 'developer':
        return {'member': public_member(one(db, 'members', member_id), True), 'projects': [], 'tasks': [], 'personal_tasks': [], 'drawings': []}
    if not manages(user):
        require(user['role'] == 'lead' and member_id in subtree_ids(db, user['id']),
                '只能查看自己下属的工作状态。', 403)
    member = one(db, 'members', member_id)
    scope = project_scope_sql(user)
    params = {'uid': user['id'], 'member': member_id}
    personal_tasks = rows(db, f'''SELECT id,title,description,due_at,status FROM personal_tasks
                                  WHERE owner_id=:member AND owner_id IN ({directory_personal_scope_sql(user)})
                                    AND status<>'done' ORDER BY due_at='',due_at,id''', params)
    tasks = rows(db, f"SELECT * FROM tasks WHERE assignee_id=:member AND project_id IN ({scope}) AND status<>'done' ORDER BY due_at,id", params)
    drawings = rows(db, f"SELECT {DRAWING_LIST} FROM drawings d WHERE d.status<>'stamped' AND d.project_id IN ({scope}) ORDER BY d.updated_at DESC,d.id DESC", params)
    attach_signers(db, drawings, 'drawing')
    drawings = [d for d in drawings if member_id in waiting_ids(d, current_drawing_user(d))]
    project_ids = {r['project_id'] for r in tasks + drawings}
    projects = [p for p in rows(db, 'SELECT * FROM projects ORDER BY updated_at DESC,id DESC') if p['id'] in project_ids]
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
    for pid, creator in db.execute("SELECT id,created_by FROM projects WHERE status='active'").fetchall():
        plan_seed(db, pid, creator)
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


# ===================== 第五十六版：按专业的计划模板、标准工时、步骤下面的任务、撤销 =====================
# 原来的两张 Excel（电气、机械）各有各的清单和日期：电气跟的是请购、BOM、图纸下发、装箱单；机械跟的是提交图纸、生产图纸、箱单。
# 所以计划模板分两种：
#   标准设计流程（standard）：设计准备、设计生产两个阶段，按部门流程图走，一个项目一张计划。
#   按专业（electrical、mechanical、hvac）：一个专业一条道，各有自己的步骤、标准日期和标准工时；新建项目时勾哪几个专业就铺哪几条。
# 每个步骤带「交底后第几个工作日开始、做几个工作日」：填了交底日期，整张计划的日期自己排出来，再按实际情况改。
# 工时来自机械表里的《绩效工时标准》（海外 E-HOUSE 一栏）：首台套按表，类似方案按四分之一。电气和暖通表里没有工时标准，先留空，可以在模板里补。
PLAN_STD_TIMING = {'briefing': (0, 1), 'dfmea': (1, 5), 'cost': (1, 5), 'longlead': (3, 5), 'input': (3, 10),
                   'requisition': (10, 5), 'drawings': (10, 20), 'bom': (28, 5), 'output': (32, 5)}
PLAN_KICKOFF = {'key': 'kickoff', 'title': '项目启动', 'steps': (
    {'key': 'briefing', 'title': '方案交底', 'weight': 100, 'mode': 'shared', 'optional': 0, 'guide': '预分配设计人员\n方案交底', 'offset': 0, 'days': 1, 'hours': 0},
)}
PLAN_AREAS = (
    {'key': 'electrical', 'title': '电气设计', 'discipline': '电气设计', 'note': '请购、BOM 两版、图纸下发、装箱单、IOM', 'steps': (
        {'key': 'elonglead', 'title': '电气长周期物料请购', 'weight': 10, 'mode': 'approval', 'optional': 0, 'guide': '交底后三个工作日内提交长周期物料预请购\n自审、组长校对、审核', 'offset': 0, 'days': 3, 'hours': 0},
        {'key': 'ebomfirst', 'title': 'BOM 初版（MRP 物料）', 'weight': 15, 'mode': 'plain', 'optional': 0, 'guide': '搭建初版 BOM，下发 MRP 物料', 'offset': 3, 'days': 5, 'hours': 0},
        {'key': 'edrawings', 'title': '电气图纸', 'weight': 45, 'mode': 'group', 'optional': 0, 'guide': '图纸设计\n校对、审核\n电子签章与受控下发', 'offset': 3, 'days': 15, 'hours': 0,
         'kids': ({'title': '一次系统图', 'hours': 0}, {'title': '二次原理图', 'hours': 0}, {'title': '平面布置图', 'hours': 0})},
        {'key': 'ebomfinal', 'title': 'BOM 终版（生产物料版）', 'weight': 10, 'mode': 'plain', 'optional': 0, 'guide': '按下发图纸更新 BOM，下发生产物料版', 'offset': 18, 'days': 3, 'hours': 0},
        {'key': 'epacking', 'title': '装箱单传递', 'weight': 10, 'mode': 'plain', 'optional': 0, 'guide': '编制并传递装箱单', 'offset': 21, 'days': 2, 'hours': 0},
        {'key': 'epie', 'title': 'PIE 报关箱单', 'weight': 5, 'mode': 'plain', 'optional': 1, 'guide': '需要 PIE 整理报关箱单时填写负责人', 'offset': 23, 'days': 2, 'hours': 0},
        {'key': 'eiom', 'title': 'IOM 资料', 'weight': 5, 'mode': 'plain', 'optional': 0, 'guide': '编制安装、运行和维护手册', 'offset': 23, 'days': 5, 'hours': 0},
    )},
    {'key': 'mechanical', 'title': '机械设计', 'discipline': '机械设计', 'note': '提交图纸、预请购、生产图纸、BOM、箱单、竣工文件', 'steps': (
        {'key': 'msubmit', 'title': '提交图纸', 'weight': 30, 'mode': 'group', 'optional': 0, 'guide': '按合同要求向客户提交图纸\n客户确认后闭环', 'offset': 1, 'days': 10, 'hours': 0,
         'kids': ({'title': 'GA 图', 'hours': 16}, {'title': '结构详图', 'hours': 36}, {'title': '辅控详图', 'hours': 16}, {'title': '接地图', 'hours': 8}, {'title': '基础载荷图', 'hours': 8})},
        {'key': 'mprebuy', 'title': '机械预请购', 'weight': 10, 'mode': 'approval', 'optional': 0, 'guide': '准备长周期物料预请购清单\n自审、组长校对、审核', 'offset': 1, 'days': 3, 'hours': 0},
        {'key': 'mproduce', 'title': '生产图纸', 'weight': 35, 'mode': 'group', 'optional': 0, 'guide': '按箱体部位出生产图纸\n校对、审核、受控下发', 'offset': 11, 'days': 15, 'hours': 0,
         'kids': ({'title': '底座', 'hours': 24}, {'title': '铺板', 'hours': 16}, {'title': '框架', 'hours': 24}, {'title': '门板和瓦楞板', 'hours': 16},
                  {'title': '顶盖', 'hours': 16}, {'title': '装修附件', 'hours': 32}, {'title': '楼梯平台', 'hours': 16})},
        {'key': 'mbom', 'title': 'BOM 搭建', 'weight': 10, 'mode': 'plain', 'optional': 0, 'guide': '在 PLM 搭建 BOM 并下发', 'offset': 24, 'days': 3, 'hours': 0},
        {'key': 'mpacking', 'title': '下发箱单', 'weight': 5, 'mode': 'plain', 'optional': 0, 'guide': '装箱单\n唛头', 'offset': 27, 'days': 2, 'hours': 8},
        {'key': 'mhandover', 'title': '竣工文件', 'weight': 10, 'mode': 'plain', 'optional': 0, 'guide': '技术护照\nIOM\n运输手册\n舱体组装说明', 'offset': 29, 'days': 5, 'hours': 36},
    )},
    {'key': 'hvac', 'title': '暖通设计', 'discipline': '暖通设计', 'note': '设备请购、提资、暖通计算、物料采购', 'steps': (
        {'key': 'hbuy', 'title': '暖通物料请购', 'weight': 25, 'mode': 'plain', 'optional': 0, 'guide': '填写请购设备内容并提交请购', 'offset': 0, 'days': 3, 'hours': 0},
        {'key': 'hinput', 'title': '暖通提资', 'weight': 25, 'mode': 'plain', 'optional': 0, 'guide': '向结构、电气提资', 'offset': 3, 'days': 5, 'hours': 0},
        {'key': 'hcalc', 'title': '暖通计算', 'weight': 30, 'mode': 'plain', 'optional': 0, 'guide': '热负荷和通风计算\n校对计算书', 'offset': 3, 'days': 7, 'hours': 0},
        {'key': 'hpurchase', 'title': '暖通物料采购', 'weight': 20, 'mode': 'plain', 'optional': 0, 'guide': '跟踪设备采购到货', 'offset': 10, 'days': 5, 'hours': 0},
    )},
)
PLAN_TEMPLATE_IDS = {'standard': 0, 'electrical': -1, 'mechanical': -2, 'hvac': -3}
PLAN_BASIS = ('first', 'similar')
PLAN_KIDS_MAX = 20


def plan_timing(step, previous_end=0):
    """步骤的标准日期：交底后第几个工作日开始、做几个工作日。模板里没写的，接在上一步后面，按五个工作日算。"""
    offset, days = step.get('offset'), step.get('days')
    if not isinstance(offset, int) or isinstance(offset, bool) or offset < 0:
        offset, default_days = PLAN_STD_TIMING.get(step.get('key') or '', (previous_end, 5))
        days = days if isinstance(days, int) and not isinstance(days, bool) and days > 0 else default_days
    if not isinstance(days, int) or isinstance(days, bool) or days < 1:
        days = 5
    return offset, days


def plan_areas(db, deleted=False):
    """专业流程：内置的三份，加上超级管理员自己建的。内置的改了名称、说明或者删掉，也记在 plan_templates 里。

    删掉的流程不再出现在新建项目里，但留着：已经用它的项目照常显示。deleted=True 时连删掉的一起返回。
    """
    saved = {r['key']: r for r in rows(db, 'SELECT * FROM plan_templates')}
    out = []
    for area in PLAN_AREAS:
        row = saved.get(area['key'])
        out.append({'key': area['key'], 'title': row['title'] if row else area['title'], 'discipline': row['discipline'] if row else area['discipline'],
                    'note': row['note'] if row else area['note'], 'steps': area['steps'], 'builtin': 1, 'deleted': 1 if row and row['deleted'] else 0,
                    'updated_at': row['updated_at'] if row else ''})
    for row in sorted((r for r in saved.values() if r['key'] not in PLAN_TEMPLATE_IDS), key=lambda r: (r['seq'], r['key'])):
        out.append({'key': row['key'], 'title': row['title'], 'discipline': row['discipline'], 'note': row['note'], 'phases': row['phases'], 'builtin': 0,
                    'deleted': 1 if row['deleted'] else 0, 'updated_at': row['updated_at']})
    return [a for a in out if deleted or not a['deleted']]


def plan_area(db, key, deleted=True):
    return next((a for a in plan_areas(db, deleted) if a['key'] == key), None)


def plan_template(db, key):
    """一份模板：标准流程是两个阶段，专业流程是一个阶段。管理员改过的内置流程存在 plan_flows 里（project_id 为 0 或负数），自建的存在 plan_templates 里。"""
    area = None
    if key == 'standard':
        phases = plan_standard(db)
    else:
        area = plan_area(db, key)
        require(area, '没有这份流程。', 404)
        row = db.execute('SELECT phases FROM plan_flows WHERE project_id=?', (PLAN_TEMPLATE_IDS[key],)).fetchone() if area['builtin'] else (area['phases'],)
        phases = None
        if row and row[0]:
            try:
                phases = json.loads(row[0])
            except ValueError:
                phases = None
        if phases is None:
            steps = area.get('steps') or ({'key': key + 'a', 'title': area['title'], 'weight': 100, 'mode': 'plain', 'optional': 0, 'guide': '', 'offset': 0, 'days': 5, 'hours': 0},)
            phases = [{'key': area['key'], 'title': area['title'], 'share': 100, 'steps': [{**s, 'kids': [dict(k) for k in s.get('kids', ())]} for s in steps]}]
        # 阶段的名称跟着流程的名称走：在「流程」页改了名，新建的项目里这条道也叫新名字。
        phases = [{**phases[0], 'key': area['key'], 'title': area['title'], 'share': 100}]
    out = []
    for phase in phases:
        end, steps = 0, []
        for step in phase['steps']:
            offset, days = plan_timing(step, end)
            end = max(end, offset + days)
            hours = step.get('hours') if isinstance(step.get('hours'), (int, float)) and not isinstance(step.get('hours'), bool) else 0
            kids = [{'title': str(k.get('title') or '')[:60], 'hours': k.get('hours') if isinstance(k.get('hours'), (int, float)) and not isinstance(k.get('hours'), bool) else 0}
                    for k in (step.get('kids') or ()) if isinstance(k, dict) and str(k.get('title') or '').strip()]
            steps.append({'key': step['key'], 'title': step['title'], 'weight': step['weight'], 'mode': step['mode'], 'optional': 1 if step['optional'] else 0,
                          'guide': step.get('guide') or '', 'offset': offset, 'days': days, 'hours': hours, 'kids': kids})
        out.append({'key': phase['key'], 'title': phase['title'], 'share': phase['share'], 'steps': steps})
    return out


def plan_templates(db):
    """新建项目时可以选的模板，也是「进度表」分栏的依据。"""
    stamps = {r[0]: r[1] for r in db.execute('SELECT project_id,updated_at FROM plan_flows WHERE project_id<=0')}
    # 每份流程现在有几个没归档的项目在用：给「流程库」页看，删之前心里有数。
    used = {}
    for row in db.execute("SELECT f.templates FROM plan_flows f JOIN projects p ON p.id=f.project_id WHERE f.project_id>0 AND p.status<>'closed'"):
        for key in plan_template_keys(row[0], db):
            used[key] = used.get(key, 0) + 1
    out = [{'key': 'standard', 'kind': 'stage', 'title': '标准设计流程', 'discipline': '', 'note': '设计准备和设计生产两个阶段，按部门流程走',
            'phases': plan_template(db, 'standard'), 'updated_at': stamps.get(0, ''), 'builtin': 1, 'deleted': 0, 'used': used.get('standard', 0)}]
    for area in plan_areas(db, True):
        out.append({'key': area['key'], 'kind': 'area', 'title': area['title'], 'discipline': area['discipline'], 'note': area['note'],
                    'phases': plan_template(db, area['key']), 'updated_at': stamps.get(PLAN_TEMPLATE_IDS[area['key']], '') if area['builtin'] else area['updated_at'],
                    'builtin': area['builtin'], 'deleted': area['deleted'], 'used': used.get(area['key'], 0)})
    return out


def plan_template_keys(value, db=None):
    """项目用了哪几份模板：['standard']，或者几份专业流程（删掉的也认，老项目还在用）。"""
    if isinstance(value, str):
        try:
            value = json.loads(value) if value else []
        except ValueError:
            value = []
    keys = [k for k in (value or []) if isinstance(k, str)]
    known = [a['key'] for a in plan_areas(db, True)] if db is not None else [a['key'] for a in PLAN_AREAS]
    areas = [k for k in known if k in keys]
    return areas or ['standard']


def plan_compose(db, keys):
    """按选的模板拼出一个项目的流程。按专业时最前面加一个「项目启动」阶段放方案交底，几个专业只交一次底。"""
    keys = plan_template_keys(keys, db)
    if keys == ['standard']:
        return plan_template(db, 'standard')
    kickoff = {'key': PLAN_KICKOFF['key'], 'title': PLAN_KICKOFF['title'], 'share': 10, 'steps': [{**s, 'kids': []} for s in PLAN_KICKOFF['steps']]}
    each, extra = divmod(90, len(keys))
    phases = [kickoff]
    for i, key in enumerate(keys):
        phase = plan_template(db, key)[0]
        phases.append({**phase, 'share': each + (extra if i == 0 else 0)})
    return phases


def plan_base(db, project_id):
    """这个项目是照哪份流程铺的：用来判断它是不是改成了自定义流程，也给新加的步骤认回标准步骤。"""
    row = db.execute('SELECT templates FROM plan_flows WHERE project_id=?', (project_id,)).fetchone()
    return plan_compose(db, row[0] if row else '')


def plan_workday(day, steps):
    """从 day 起往后数 steps 个工作日（周六周日不算）。day 本身落在周末时先挪到下周一。"""
    current = datetime.strptime(day[:10], '%Y-%m-%d')
    while current.weekday() >= 5:
        current += timedelta(days=1)
    while steps > 0:
        current += timedelta(days=1)
        if current.weekday() < 5:
            steps -= 1
    return current.strftime('%Y-%m-%d')


def plan_dates(kickoff, offset, days):
    start = plan_workday(kickoff, offset)
    return start, plan_workday(start, max(1, days) - 1)


def plan_hours_value(value, name='标准工时'):
    require(isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value <= 9999, f'{name}要在 0 到 9999 之间。')
    return round(float(value), 1)


def plan_seed(db, project_id, actor_id, templates=None, kickoff='', basis='first', owners=None, dates=None):
    """给一个项目铺上流程的卡片；已经有卡片的项目不动。

    templates：['standard'] 或几个专业；kickoff：交底日期，填了就按模板的标准日期把每一步排好；
    basis：工时按首台套（first）还是类似方案（similar，四分之一）；owners：{阶段: 负责人}，这个阶段的步骤先都交给这个人。
    """
    if db.execute('SELECT 1 FROM plan_cards WHERE project_id=? LIMIT 1', (project_id,)).fetchone():
        return False
    keys = plan_template_keys(templates, db)
    phases, t, seq = plan_compose(db, keys), now(), 0
    factor = 0.25 if basis == 'similar' else 1
    disciplines = {a['key']: a['discipline'] for a in plan_areas(db, True)}
    owners = owners or {}
    sql = ('INSERT INTO plan_cards(project_id,parent_id,phase,kind,title,discipline,weight,seq,mode,optional,guide,owner_id,start_at,due_at,hours,offset_days,span_days,created_by,created_at,updated_at) '
           'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    for phase in phases:
        for step in phase['steps']:
            owner = owners.get(f"{phase['key']}:{step['key']}", owners.get(phase['key']))
            seq += 1
            start, due = (dates or {}).get(f"{phase['key']}:{step['key']}") or (plan_dates(kickoff, step['offset'], step['days']) if kickoff else ('', ''))
            kids = step['kids'] if step['mode'] in PLAN_BRANCH else []
            # 图纸集的日期和负责人由下面的图纸卡片决定，自己不带。
            card_id = db.execute(sql, (project_id, None, phase['key'], step['key'], step['title'], '', step['weight'], seq, step['mode'], 1 if step['optional'] else 0, step['guide'],
                                       None if kids else owner, '' if kids else start, '' if kids else due, 0 if kids else round(step['hours'] * factor, 1),
                                       step['offset'], step['days'], actor_id, t, t)).lastrowid
            for n, kid in enumerate(kids, 1):
                db.execute(sql, (project_id, card_id, phase['key'], 'sheet', kid['title'], disciplines.get(phase['key'], ''), 0, n, 'plain', 0, '',
                                 owners.get(f"{phase['key']}:{step['key']}:{n}", owner), start, due, round(kid['hours'] * factor, 1), step['offset'], step['days'], actor_id, t, t))
    db.execute('INSERT OR REPLACE INTO plan_flows(project_id,phases,custom,updated_by,updated_at,templates) VALUES (?,?,0,?,?,?)',
               (project_id, json.dumps([{'key': p['key'], 'title': p['title'], 'share': p['share']} for p in phases], ensure_ascii=False), actor_id, t,
                '' if keys == ['standard'] else json.dumps(keys)))
    return True


def plan_layout(db, user, project_id, data):
    """按交底日期把还没开始的步骤重新排一遍日期：换了交底日期、或者老项目第一次排计划时用。

    only_empty 为真时只填还没有日期的步骤；已经开始或做完的步骤不动。返回动了几个步骤和每个步骤原来的样子（撤销用）。
    """
    project = open_project(db, project_id)
    require(can_view_project(db, user, project_id), '记录不存在或不可访问。', 404)
    require(plan_manager(user, project), '只有项目负责人或管理员可以排计划。', 403)
    kickoff = plan_date(data.get('kickoff_at'), '交底日期')
    require(kickoff, '请填写交底日期。')
    only_empty = bool(data.get('only_empty'))
    timing = {s['key']: (s['offset'], s['days']) for p in plan_base(db, project_id) for s in p['steps']}
    tops = rows(db, 'SELECT * FROM plan_cards WHERE project_id=? AND parent_id IS NULL ORDER BY seq,id', (project_id,))
    end, before, t = 0, [], now()
    for top in tops:
        offset, days = (top['offset_days'], top['span_days']) if top['offset_days'] is not None and top['span_days'] else timing.get(top['kind'], (end, 5))
        end = max(end, offset + days)
        start, due = plan_dates(kickoff, offset, days)
        kids = plan_children(db, top['id'])
        for card in (kids or [top]):
            if card['status'] != 'todo' or (only_empty and (card['start_at'] or card['due_at'])):
                continue
            if (card['start_at'], card['due_at']) == (start, due):
                continue
            before.append({'id': card['id'], 'start_at': card['start_at'], 'due_at': card['due_at']})
            db.execute('UPDATE plan_cards SET start_at=?,due_at=?,offset_days=?,span_days=?,updated_at=? WHERE id=?', (start, due, offset, days, t, card['id']))
            plan_log(db, card, user['id'], 'update', f'按交底日期 {kickoff} 排期：计划 {start} 至 {due}')
            plan_task_sync(db, user['id'], card['id'])
    db.execute('UPDATE projects SET kickoff_at=?,updated_at=? WHERE id=?', (kickoff, t, project_id))
    return {'ok': True, 'moved': len(before), 'before': before, 'kickoff_was': project.get('kickoff_at') or ''}


def plan_update_extra(db, user, card_id, data):
    """表格里直接改的三格：标准工时、非本人原因的修改次数、备注（原来表格最右边那一栏）。"""
    if not any(key in data for key in ('hours', 'revisions', 'remark', 'checks')):
        return False
    card, project, rights = plan_card(db, user, card_id, write=True)
    hours, revisions, remark = card['hours'], card['revisions'], card['remark']
    if 'checks' in data:
        # 「这一步要做的事」逐条打勾：只记勾了第几条，不算进度，给负责人自己对照用。
        ticks = data['checks']
        require(isinstance(ticks, list) and len(ticks) <= 60 and all(isinstance(v, int) and not isinstance(v, bool) and 0 <= v < 60 for v in ticks), '清单格式不正确。')
        require(rights['update'], '只有这张卡片的负责人、组长或项目负责人可以修改。', 403)
        value = json.dumps(sorted(set(ticks))) if ticks else ''
        if value != (card['checks'] or ''):
            db.execute('UPDATE plan_cards SET checks=?,updated_at=? WHERE id=?', (value, now(), card['id']))
            card = dict(card, checks=value)
        if not any(key in data for key in ('hours', 'revisions', 'remark')):
            return True
    if 'hours' in data:
        hours = plan_hours_value(data['hours'])
    if 'revisions' in data:
        value = data['revisions']
        require(isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 99, '修改次数要在 0 到 99 之间。')
        revisions = value
    if 'remark' in data:
        remark = text(data, 'remark', '备注', 300)
    if (hours, revisions) != (card['hours'], card['revisions']):
        require(rights['manage'], '只有组长或项目负责人可以修改工时和修改次数。', 403)
    require(rights['update'], '只有这张卡片的负责人、组长或项目负责人可以修改。', 403)
    if (hours, revisions, remark) == (card['hours'], card['revisions'], card['remark']):
        return False
    db.execute('UPDATE plan_cards SET hours=?,revisions=?,remark=?,updated_at=? WHERE id=?', (hours, revisions, remark, now(), card['id']))
    notes = []
    if hours != card['hours']:
        notes.append(f"标准工时 {card['hours']:g} 改为 {hours:g}")
    if revisions != card['revisions']:
        notes.append(f"非本人原因修改 {card['revisions']} 次改为 {revisions} 次")
    if notes:
        plan_log(db, card, user['id'], 'update', '；'.join(notes))
    return True


PLAN_RESTORE_MINUTES = 15
PLAN_RESTORE_KEYS = ('owner_id', 'start_at', 'due_at', 'actual_start', 'actual_end', 'status', 'hours', 'revisions', 'remark', 'skip_note', 'changes')


def plan_restore(db, user, card_id, data):
    """撤销刚才对一张卡片做的一步：把负责人、日期、状态、工时、备注放回动之前的样子。

    只能撤销自己刚做的：卡片在那以后没有别人动过（base 是做完那一步时卡片的更新时间），而且不超过十五分钟。
    审批中的卡片不能撤销：提交、校对、审核已经通知到别人了。
    """
    card, project, rights = plan_card(db, user, card_id, write=True)
    require(rights['update'], '只有这张卡片的负责人、组长或项目负责人可以修改。', 403)
    require(str(data.get('base') or '') == card['updated_at'], '这张卡片在那以后又被改过，不能撤销了。', 409)
    age = datetime.now() - datetime.fromisoformat(card['updated_at'])
    require(age <= timedelta(minutes=PLAN_RESTORE_MINUTES), '已经超过可以撤销的时间。', 409)
    last = db.execute('SELECT actor_id FROM plan_events WHERE card_id=? ORDER BY id DESC LIMIT 1', (card['id'],)).fetchone()
    require(last is None or last[0] == user['id'], '这张卡片最后一步不是你做的，不能撤销。', 409)
    old = data.get('card')
    require(isinstance(old, dict), '没有可以撤销的内容。')
    require(card['status'] not in ('check', 'review') and old.get('status', card['status']) in ('todo', 'active', 'done', 'skipped'), '审批中的步骤不能撤销，请用「退回」。', 409)
    values = {key: old.get(key, card[key]) for key in PLAN_RESTORE_KEYS}
    values['owner_id'] = plan_member(db, values['owner_id']) if values['owner_id'] not in (None, '') else None
    require(values['owner_id'] == card['owner_id'] or rights['manage'], '只有组长或项目负责人可以更换负责人。', 403)
    for key, name in (('start_at', '计划开始日期'), ('due_at', '计划完成日期'), ('actual_start', '实际开始日期'), ('actual_end', '实际完成日期')):
        values[key] = plan_date(values[key], name)
    values['hours'] = plan_hours_value(values['hours'])
    # 撤销只能把卡片放回原样，不能借它绕开正常的规则：日期要对得上，工时归组长管，
    # 回到「完成」只有撤销「重新打开」这一种情况，而且名下不能还有没盖章的图纸。
    today = now()[:10]
    require(not (values['start_at'] and values['due_at']) or values['start_at'] <= values['due_at'], '计划完成日期不能早于计划开始日期。')
    require(all(not values[key] or values[key] <= today for key in ('actual_start', 'actual_end')), '实际日期不能晚于今天。')
    require(not (values['actual_start'] and values['actual_end']) or values['actual_start'] <= values['actual_end'], '完成日期不能早于开始日期。')
    require((values['hours'], values['revisions']) == (card['hours'], card['revisions']) or rights['manage'], '只有组长或项目负责人可以修改标准工时。', 403)
    if values['status'] != card['status'] and values['status'] in ('done', 'skipped'):
        undone = db.execute('SELECT action FROM plan_events WHERE card_id=? ORDER BY id DESC LIMIT 1', (card['id'],)).fetchone()
        require(undone is not None and undone[0] == 'reopen', '没有可以撤销的内容。', 409)
        require(values['status'] != 'done' or not plan_sheet_stats(db, card['id'])[1], '名下还有图纸没盖章，全部盖章后这个步骤会自动完成。', 409)
    require(not (card['mode'] == 'approval' and card['status'] == 'done' and values['status'] != 'done') or rights['manager'], '审核通过的请购清单只有项目负责人可以重新打开。', 403)
    require(isinstance(values['revisions'], int) and 0 <= values['revisions'] <= 99 and isinstance(values['changes'], int) and 0 <= values['changes'] <= card['changes'], '没有可以撤销的内容。')
    require(isinstance(values['remark'], str) and len(values['remark']) <= 300 and isinstance(values['skip_note'], str) and len(values['skip_note']) <= 300, '没有可以撤销的内容。')
    grouped = card['mode'] in PLAN_BRANCH and bool(db.execute('SELECT 1 FROM plan_cards WHERE parent_id=? LIMIT 1', (card['id'],)).fetchone())
    require(not grouped, '这张卡片的进度由下面的图纸卡片决定。', 409)
    db.execute('UPDATE plan_cards SET owner_id=?,start_at=?,due_at=?,actual_start=?,actual_end=?,status=?,hours=?,revisions=?,remark=?,skip_note=?,changes=?,updated_at=? WHERE id=?',
               (*[values[key] for key in PLAN_RESTORE_KEYS], now(), card['id']))
    plan_log(db, card, user['id'], 'undo', '撤销上一步')
    plan_sync_parent(db, card['parent_id'])
    plan_task_sync(db, user['id'], card['id'])
    return {'id': card['id']}


def plan_note_reopen(db, user, note_id):
    """撤销「标为已解决」：卡点重新挂回去。只有刚才点解决的那个人可以撤销。"""
    note = one(db, 'plan_notes', note_id)
    require(can_view_project(db, user, note['project_id']), '记录不存在或不可访问。', 404)
    open_project(db, note['project_id'])
    require(note['blocker'] and note['closed_at'] and note['closed_by'] == user['id'], '这个卡点不是你刚解决的，不能撤销。', 409)
    db.execute("UPDATE plan_notes SET closed_at=NULL,closed_by=NULL,close_note='' WHERE id=?", (note_id,))
    return {'id': note_id}


# ---------- 步骤下面的任务 ----------
# 排完计划还要一条一条派任务，是原来最累的一步。现在可以让项目「排了负责人和日期的步骤自动有一条任务」：
# 步骤换人、改期，任务跟着变；任务开始、完成，步骤跟着走；步骤做完，任务也算完成。一件事只填一次。
# 这种任务标着 auto=1，名下只对应一个步骤。另外手工派的任务也可以归到一个步骤名下（plan_card_id），只是不代替这个步骤。
PLAN_TASK_TYPES = {'longlead': 'purchase_requisition', 'requisition': 'purchase_requisition', 'elonglead': 'purchase_requisition', 'mprebuy': 'purchase_requisition',
                   'hbuy': 'purchase_requisition', 'hpurchase': 'purchase_requisition', 'input': 'input', 'hinput': 'input', 'sheet': 'drawing', 'drawings': 'drawing',
                   'edrawings': 'drawing', 'msubmit': 'drawing', 'mproduce': 'drawing', 'bom': 'bill_of_materials', 'ebomfirst': 'bill_of_materials', 'ebomfinal': 'bill_of_materials',
                   'mbom': 'bill_of_materials', 'output': 'output', 'epacking': 'output', 'epie': 'output', 'eiom': 'output', 'mpacking': 'output', 'mhandover': 'output'}


def plan_auto(db, project_id):
    """第五十七版起不再分项目开关：有计划的项目，排了负责人和日期的步骤都有一条任务。"""
    return bool(db.execute('SELECT 1 FROM plan_flows WHERE project_id=?', (project_id,)).fetchone())


def plan_task_title(db, card):
    title = card['title'] + (f"（{card['unit']}）" if card['unit'] else '')
    if card['parent_id']:
        parent = db.execute('SELECT title FROM plan_cards WHERE id=?', (card['parent_id'],)).fetchone()
        if parent:
            title = f'{parent[0]}：{title}'
    return title[:160]


def plan_task_sync(db, actor_id, card_id, force=False):
    """让一个步骤和它的那条任务对上。返回新建的任务编号（没建就是 None）。"""
    row = db.execute('SELECT * FROM plan_cards WHERE id=?', (card_id,)).fetchone()
    if not row:
        return None
    card = dict(row)
    if not (force or plan_auto(db, card['project_id'])):
        return None
    branched = card['mode'] in PLAN_BRANCH and db.execute('SELECT 1 FROM plan_cards WHERE parent_id=? LIMIT 1', (card['id'],)).fetchone()
    task = db.execute('SELECT * FROM tasks WHERE plan_card_id=? AND auto=1 ORDER BY id LIMIT 1', (card['id'],)).fetchone()
    t = now()
    if card['status'] in ('done', 'skipped'):
        if task and task['status'] != 'done':
            db.execute("UPDATE tasks SET status='done',progress=100,updated_at=? WHERE id=?", (t, task['id']))
        return None
    # 有分支的步骤，任务落在各个分支上；分支出现以前已经有的那条任务留着，继续跟着步骤走，步骤完成时一起完成。
    if branched and task is None:
        return None
    if card['owner_id'] is None or not card['due_at']:
        return None
    status = 'pending' if card['status'] == 'todo' else 'progress'
    title = plan_task_title(db, card)
    if task is None:
        kind = card['kind'] if not card['parent_id'] else 'sheet'
        task_id = insert_dispatched_task(db, card['project_id'], None, title, card['guide'] or '', card['owner_id'], actor_id, card['due_at'], status, PLAN_TASK_TYPES.get(kind, ''))
        db.execute('UPDATE tasks SET plan_card_id=?,auto=1 WHERE id=?', (card['id'], task_id))
        return task_id
    received = (task['received_at'] or (t if card['owner_id'] == actor_id and status == 'progress' else None)) if task['assignee_id'] == card['owner_id'] else (t if card['owner_id'] == actor_id else None)
    new_status = status if task['status'] == 'done' or (task['status'] == 'pending' and status == 'progress') else task['status']
    if (task['assignee_id'], task['due_at'], task['title'], task['status']) != (card['owner_id'], card['due_at'], title, new_status):
        db.execute('UPDATE tasks SET assignee_id=?,due_at=?,title=?,status=?,progress=CASE WHEN ?=\'done\' THEN 100 WHEN status=\'done\' THEN 0 ELSE progress END,received_at=?,updated_at=? WHERE id=?',
                   (card['owner_id'], card['due_at'], title, new_status, new_status, received, t, task['id']))
    return None


def plan_task_back(db, user, task, status):
    """自动任务的状态变了，步骤跟着走：任务开始，步骤开始；任务完成，步骤完成（要审批的、名下图纸没盖完章的除外）；任务重新打开，步骤也回到进行中。"""
    if not task.get('auto') or not task.get('plan_card_id'):
        return
    row = db.execute('SELECT * FROM plan_cards WHERE id=?', (task['plan_card_id'],)).fetchone()
    if not row:
        return
    card, t, today = dict(row), now(), now()[:10]
    if card['mode'] in PLAN_BRANCH and db.execute('SELECT 1 FROM plan_cards WHERE parent_id=? LIMIT 1', (card['id'],)).fetchone():
        return
    if status == 'progress' and card['status'] == 'todo':
        db.execute("UPDATE plan_cards SET status='active',actual_start=?,updated_at=? WHERE id=?", (today, t, card['id']))
        plan_log(db, card, user['id'], 'start', f'任务开始，步骤跟着开始（{today}）')
    elif status == 'progress' and card['status'] == 'done' and card['mode'] != 'approval':
        db.execute("UPDATE plan_cards SET status='active',actual_end='',updated_at=? WHERE id=?", (t, card['id']))
        plan_log(db, card, user['id'], 'reopen', '任务重新打开，步骤回到进行中')
    elif status == 'done' and card['status'] in ('todo', 'active') and card['mode'] != 'approval' and not plan_sheet_stats(db, card['id'])[1]:
        db.execute("UPDATE plan_cards SET status='done',actual_start=CASE WHEN actual_start='' THEN ? ELSE actual_start END,actual_end=?,updated_at=? WHERE id=?", (today, today, t, card['id']))
        plan_log(db, card, user['id'], 'done', f'任务完成，步骤跟着完成（{today}）')
    else:
        return
    plan_sync_parent(db, card['parent_id'])


def plan_tasks_make(db, user, project_id, data):
    """给排了负责人和日期、还没有任务的步骤各建一条任务；auto 为真时以后也自动建、自动跟。"""
    project = open_project(db, project_id)
    require(can_view_project(db, user, project_id), '记录不存在或不可访问。', 404)
    require(plan_manager(user, project), '只有项目负责人或管理员可以从计划生成任务。', 403)
    if 'auto' in data:
        require(db.execute('SELECT 1 FROM plan_flows WHERE project_id=?', (project_id,)).fetchone(), '这个项目还没有计划。', 409)
        db.execute('UPDATE plan_flows SET auto_tasks=? WHERE project_id=?', (1 if data.get('auto') else 0, project_id))
    ids = []
    if data.get('make', True):
        for row in db.execute('SELECT id FROM plan_cards WHERE project_id=? ORDER BY seq,id', (project_id,)).fetchall():
            task_id = plan_task_sync(db, user['id'], row[0], force=True)
            if task_id:
                ids.append(task_id)
    return {'ok': True, 'ids': ids, 'auto': plan_auto(db, project_id)}


def task_link_fields(db, project_id, data, current=None):
    """任务上的三样：归到哪个步骤、参考哪些图纸、带格式的说明。返回要写进任务的 (plan_card_id, refs, description_html)。"""
    current = current or {}
    card_id = current.get('plan_card_id')
    if 'plan_card_id' in data:
        card_id = ident(data.get('plan_card_id'), '计划步骤', optional=True)
        if card_id is not None:
            card = db.execute('SELECT project_id FROM plan_cards WHERE id=?', (card_id,)).fetchone()
            require(card and card[0] == project_id, '计划步骤不属于这个项目。', 409)
    refs = current.get('refs') or ''
    if 'refs' in data:
        values = data.get('refs') or []
        require(isinstance(values, list) and len(values) <= 20 and all(isinstance(v, str) and re.fullmatch(r'[ds]:[1-9][0-9]{0,14}', v) for v in values), '参考图纸格式不正确。')
        for value in values:
            table = 'drawings' if value[0] == 'd' else 'drawing_sets'
            found = db.execute(f'SELECT project_id FROM {table} WHERE id=?', (int(value[2:]),)).fetchone()
            require(found and found[0] == project_id, '参考图纸不属于这个项目。', 409)
        refs = json.dumps(list(dict.fromkeys(values))) if values else ''
    rich = current.get('description_html') or ''
    if 'description_html' in data:
        rich = clean_html(data.get('description_html'))
    return card_id, refs, rich


class _Sanitizer(HTMLParser):
    """只留最基本的排版：粗体、斜体、下划线、删除线、列表、链接、代码、引用。其余标签去掉，文字留下。"""
    ALLOWED = {'b': 'strong', 'strong': 'strong', 'i': 'em', 'em': 'em', 'u': 'u', 's': 's', 'strike': 's', 'del': 's', 'p': 'p', 'div': 'p', 'br': 'br',
               'ul': 'ul', 'ol': 'ol', 'li': 'li', 'a': 'a', 'code': 'code', 'blockquote': 'blockquote', 'h3': 'h3', 'h4': 'h3'}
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
    """把编辑器交上来的内容洗一遍，只留允许的排版标签；空内容返回空串。"""
    require(value is None or isinstance(value, str), '任务说明格式不正确。')
    value = (value or '').replace('\x00', '')
    require(len(value) <= 40000, '任务说明太长了。')
    parser = _Sanitizer()
    parser.feed(value)
    parser.close()
    result = parser.result()
    plain = re.sub(r'<[^>]+>', '', result).replace('&nbsp;', ' ').strip()
    return result if plain else ''


def html_text(value):
    """带格式的说明的纯文字版：搜索、导出和老版本的客户端用。"""
    value = re.sub(r'(?i)<br>|</p>|</li>|</h3>|</blockquote>', '\n', value or '')
    value = re.sub(r'<[^>]+>', '', value)
    for entity, char in (('&lt;', '<'), ('&gt;', '>'), ('&quot;', '"'), ('&#x27;', "'"), ('&amp;', '&')):
        value = value.replace(entity, char)
    return re.sub(r'\n{3,}', '\n\n', value).strip()


def plan_template_save(db, user, template, data):
    """管理员修改一份专业模板：步骤、比重、标准日期、标准工时和默认的图纸卡片。只影响之后新建的项目。"""
    require(manages(user) or user['role'] == 'developer', '只有一级管理员可以执行此操作。', 403)
    area = plan_area(db, template, False)
    require(area, '没有这份流程。', 404)
    pid = PLAN_TEMPLATE_IDS.get(template)
    current = db.execute('SELECT updated_at FROM plan_flows WHERE project_id=?', (pid,)).fetchone() if area['builtin'] else (area['updated_at'],)
    require(str(data.get('base') or '') == (current[0] if current else ''), '别人刚改过这份流程。请关掉重新打开，再做你的调整。', 409)
    if isinstance(data.get('meta'), dict):
        # 名称、专业和说明跟步骤一起存：一次保存，一次撤销。
        plan_template_admin(user)
        title, discipline, note = plan_template_meta(db, {'title': area['title'], 'discipline': area['discipline'], 'note': area['note'], **data['meta']}, template)
        if (title, discipline, note) != (area['title'], area['discipline'], area['note']):
            plan_template_row(db, user, area, title=title, discipline=discipline, note=note)
            area = plan_area(db, template, False)
    data = {**data, 'phases': [{**p, 'title': area['title'], 'share': 100} for p in data['phases'] if isinstance(p, dict)][:1]} if isinstance(data.get('phases'), list) else data
    phases = plan_flow_clean(data)
    require(len(phases) == 1, '专业流程只有一个阶段。')
    phases[0]['key'], phases[0]['share'] = area['key'], 100
    rest = [plan_template(db, a['key'])[0]['steps'] for a in plan_areas(db) if a['key'] != template]
    others = {s['key'] for steps in rest for s in steps} | {s['key'] for s in PLAN_KICKOFF['steps']}
    other_titles = {s['title'] for steps in rest for s in steps} | {s['title'] for s in PLAN_KICKOFF['steps']}
    taken = {step['key'] for step in phases[0]['steps'] if step['key']} | others
    for step in phases[0]['steps']:
        step.pop('id', None)
        require(step['title'] not in other_titles, f"「{step['title']}」在别的专业模板里已经有了，请换一个名称。", 409)
        if not step['key'] or step['key'] in others:
            step['key'] = template[0] + secrets.token_hex(4)
            while step['key'] in taken:
                step['key'] = template[0] + secrets.token_hex(4)
            taken.add(step['key'])
    if area['builtin']:
        db.execute('INSERT OR REPLACE INTO plan_flows(project_id,phases,custom,updated_by,updated_at) VALUES (?,?,0,?,?)', (pid, json.dumps(phases, ensure_ascii=False), user['id'], now()))
    else:
        db.execute('UPDATE plan_templates SET phases=?,updated_by=?,updated_at=? WHERE key=?', (json.dumps(phases, ensure_ascii=False), user['id'], now(), template))
    return {'ok': True, 'moved': 0}


PLAN_TEMPLATES_MAX = 20


def plan_template_admin(user):
    require(user['role'] in ('owner', 'developer'), '只有超级管理员可以新建、改名或删除流程。', 403)


def plan_template_meta(db, data, skip=''):
    """流程的名称、专业和一句说明。名称就是项目里这条道的名称，所以不能和别的流程、也不能和「项目启动」重名。"""
    title = text(data, 'title', '流程名称', 20, True)
    taken = {a['title'] for a in plan_areas(db) if a['key'] != skip} | {PLAN_KICKOFF['title'], '标准设计流程'}
    require(title not in taken, f'已经有一份流程叫「{title}」，请换一个名称。', 409)
    return title, text(data, 'discipline', '专业', 20), text(data, 'note', '说明', 80)


def plan_template_create(db, user, data):
    """新建一份专业流程：先带一个步骤，建好以后在流程图里接着加。"""
    plan_template_admin(user)
    title, discipline, note = plan_template_meta(db, data)
    require(sum(1 for a in plan_areas(db) if not a['builtin']) < PLAN_TEMPLATES_MAX, f'自建的流程最多 {PLAN_TEMPLATES_MAX} 份。', 409)
    keys = {r[0] for r in db.execute('SELECT key FROM plan_templates')} | set(PLAN_TEMPLATE_IDS)
    key = 'c' + secrets.token_hex(4)
    while key in keys:
        key = 'c' + secrets.token_hex(4)
    names = {s['title'] for a in plan_areas(db) for s in plan_template(db, a['key'])[0]['steps']} | {s['title'] for s in PLAN_KICKOFF['steps']}
    first, n = title, 1
    while first in names:
        n += 1
        first = f'{title} {n}'
    phases = [{'key': key, 'title': title, 'share': 100, 'steps': [
        {'key': 'c' + secrets.token_hex(4), 'title': first, 'weight': 100, 'mode': 'plain', 'optional': 0, 'guide': '', 'offset': 0, 'days': 5, 'hours': 0, 'kids': []}]}]
    seq = (db.execute('SELECT MAX(seq) FROM plan_templates').fetchone()[0] or 0) + 1
    db.execute('INSERT INTO plan_templates(key,title,discipline,note,phases,deleted,seq,updated_by,updated_at) VALUES (?,?,?,?,?,0,?,?,?)',
               (key, title, discipline, note, json.dumps(phases, ensure_ascii=False), seq, user['id'], now()))
    return {'ok': True, 'key': key}


def plan_template_row(db, user, area, **changes):
    """内置的流程第一次改名或删除时，在 plan_templates 里补一行记下来。"""
    row = {'title': area['title'], 'discipline': area['discipline'], 'note': area['note'], 'deleted': area['deleted'], **changes}
    if db.execute('SELECT 1 FROM plan_templates WHERE key=?', (area['key'],)).fetchone():
        db.execute('UPDATE plan_templates SET title=?,discipline=?,note=?,deleted=?,updated_by=?,updated_at=? WHERE key=?',
                   (row['title'], row['discipline'], row['note'], row['deleted'], user['id'], now(), area['key']))
    else:
        db.execute('INSERT INTO plan_templates(key,title,discipline,note,phases,deleted,seq,updated_by,updated_at) VALUES (?,?,?,?,?,?,0,?,?)',
                   (area['key'], row['title'], row['discipline'], row['note'], '', row['deleted'], user['id'], now()))


def plan_template_patch(db, user, key, data):
    plan_template_admin(user)
    require(key != 'standard', '标准设计流程的名称不能改。', 409)
    area = plan_area(db, key, False)
    require(area, '没有这份流程。', 404)
    title, discipline, note = plan_template_meta(db, {'title': area['title'], 'discipline': area['discipline'], 'note': area['note'], **data}, key)
    plan_template_row(db, user, area, title=title, discipline=discipline, note=note)
    return {'ok': True, 'old': {'title': area['title'], 'discipline': area['discipline'], 'note': area['note']}}


def plan_template_delete(db, user, key, data=None):
    """删除一份流程：新建项目时不再出现。已经用它的项目不受影响。

    purge 是给「撤销新建」用的：自己建的、还没有项目用过的流程直接抹掉，不留在「已删除」里。
    """
    plan_template_admin(user)
    require(key != 'standard', '标准设计流程是默认流程，不能删除。', 409)
    area = plan_area(db, key, False)
    require(area, '没有这份流程。', 404)
    if isinstance(data, dict) and data.get('purge') and not area['builtin'] and not next(t for t in plan_templates(db) if t['key'] == key)['used']:
        db.execute('DELETE FROM plan_templates WHERE key=?', (key,))
        return {'ok': True, 'purged': True}
    plan_template_row(db, user, area, deleted=1)
    return {'ok': True}


def plan_template_restore(db, user, key):
    plan_template_admin(user)
    area = plan_area(db, key)
    require(area and area['deleted'], '没有可以恢复的流程。', 404)
    require(area['title'] not in {a['title'] for a in plan_areas(db)}, f"已经有一份流程叫「{area['title']}」，恢复前请先改名。", 409)
    plan_template_row(db, user, area, deleted=0)
    return {'ok': True}
