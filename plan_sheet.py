"""Plan sheet: the extra columns, own checklist items and change history of a project's plan table.

The sheet shows one row per designer flow. What it stores is keyed by the thing that never changes:

  'w<wbs_work.id>'  one WBS item in one trade (a flow is one or more of these)
  'd<members.id>'   a designer of the project who has no WBS item there
  'p0'              the project information: the fields that hold one value for the whole project (META)

Flow ids are replaced whenever flows are merged or split; work ids are not. So values hang on the work.
While several works share a flow the sheet shows them as one row: a write goes to every work of the flow,
a read gives the head work's value and names the fields whose values differ inside the flow. After a
split each work still holds what it had, exactly as V2 keeps dates and file links through a split.

Who may read and write is decided here, never by the page:
  read    the rows V2 already sends this viewer (the rules of wbs.attach and load_step_schedules)
  write   follows the role that fills the field (META): the designer's fields by the row's designer, the team lead
          and above; the team lead's fields by the lead of the row's team, administrators and the project's creator;
          the project manager's and the planner's fields (project information included) by administrators and the
          project's creator; automatic fields by nobody
  money   contract amount and gross margin go only to administrators and the project's creator
"""
import math
import re
import threading

import project_files as pf
import wbs
import workflow as wf


SCHEMA = '''
CREATE TABLE IF NOT EXISTS plan_sheet_values (
 project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE, row_key TEXT NOT NULL, field TEXT NOT NULL,
 value TEXT NOT NULL, updated_by INTEGER REFERENCES members ON DELETE SET NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(project_id,row_key,field));
CREATE TABLE IF NOT EXISTS plan_sheet_checks (
 id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE, row_key TEXT NOT NULL,
 step TEXT NOT NULL, label TEXT NOT NULL, due_at TEXT NOT NULL DEFAULT '', done INTEGER NOT NULL DEFAULT 0,
 position INTEGER NOT NULL DEFAULT 0, created_by INTEGER REFERENCES members ON DELETE SET NULL, created_at TEXT NOT NULL,
 UNIQUE(project_id,row_key,step,label));
CREATE TABLE IF NOT EXISTS plan_sheet_history (
 id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE, row_key TEXT NOT NULL,
 field TEXT NOT NULL, old_value TEXT NOT NULL, new_value TEXT NOT NULL,
 actor_id INTEGER REFERENCES members ON DELETE SET NULL, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS plan_sheet_history_cell ON plan_sheet_history(project_id,row_key,field);
CREATE TABLE IF NOT EXISTS plan_sheet_fields (
 id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE,
 label TEXT NOT NULL, kind TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
 created_by INTEGER REFERENCES members ON DELETE SET NULL, created_at TEXT NOT NULL, UNIQUE(project_id,label));
'''

# key: (type, label, limit). Limit is the longest text, or (lowest, highest) for a number.
FIELDS = {
    'remarks': ('text', '备注', 2000),
    'solution_engineer': ('person', '方案师', 80),
    'project_manager': ('person', '项目经理', 80),
    'sales_manager': ('person', '营销经理', 80),
    'pie_owner': ('person', 'PIE负责人', 80),
    'hours': ('number', '工时', (0, 1000000)),
    'enclosure': ('text', '箱体信息', 500),
    'units': ('text', '台数/分段数', 200),
    'scheme_count': ('integer', '方案数量', (0, 100000)),
    'equipment': ('text', '请购设备内容', 2000),
    'client_materials': ('text', '甲供物料明细', 2000),
    'makers': ('text', '主设备厂家明细', 2000),
    'issues': ('text', '项目异常情况', 2000),
    'progress_today': ('text', '本日项目进展', 2000),
    'contract_amount': ('number', '合同金额', (0, 10**13)),
    'gross_margin': ('percent', '毛利率', (-100, 100)),
    'pie_packing': ('bool', '是否需要PIE整理报关箱单', None),
    'on_schedule': ('bool', '能否按计划下图', None),
    'bom_first': ('date', 'BOM时间初次（MRP物料）', None),
    'drawing_review': ('date', '图纸校对审核时间', None),
    'hvac_calc': ('date', '暖通计算', None),
    'material_purchase': ('date', '物料采购时间', None),
    'packing_handover': ('date', '装箱单传递时间', None),
    'production_start': ('date', '生产开工时间', None),
    'iom_date': ('date', 'IOM时间', None),
    'shipping_date': ('date', '发货时间', None),
}
MONEY_FIELDS = ('contract_amount', 'gross_margin')
STEPS = pf.CATEGORIES
# A remark per step of a row (the Remarks column of the step table); the row's designer may write it.
FIELDS.update({f'note_{step}': ('text', '步骤备注', 300) for step in STEPS})

# Four facts about every field, so nobody has to guess who fills it, when, and which values are worked out:
#   level   'project': one value for the whole project, kept once under PROJECT_ROW and shown on every row;
#           'row': one value per WBS row (or designer row)
#   source  'auto': worked out by the system and never typed; 'manual': typed by a person
#   who     the role that fills it; the right to write follows the role (see Scope.may)
#   when    the moment in the project when the value is due, in the department's own words
# and two for the page: whether an empty value is owed (a remark or an issue is written only when there is one)
# and the trades the field belongs to (None: every trade), taken from the department's plan workbooks.
PM, LEAD, DESIGNER, PLANNER, SYSTEM = '项目经理', '专业组长', '设计人', '计划员', '系统'
MECH, ELEC = wbs.TRADES
META = {
    'contract_amount': ('project', 'manual', PM, '立项时', True, None),
    'gross_margin': ('project', 'manual', PM, '立项时', True, None),
    'sales_manager': ('project', 'manual', PM, '立项时', True, None),
    'project_manager': ('project', 'manual', PM, '立项时', True, None),
    'solution_engineer': ('project', 'manual', PM, '方案交底前', True, None),
    'makers': ('project', 'manual', PM, '请购前', True, None),
    'pie_packing': ('project', 'manual', PM, '发货前', True, None),
    'pie_owner': ('project', 'manual', PM, '发货前', False, None),
    'production_start': ('project', 'manual', PLANNER, '排期时', True, None),
    'iom_date': ('project', 'manual', PLANNER, '排期时', True, None),
    'shipping_date': ('project', 'manual', PLANNER, '排期时', True, None),
    'hours': ('row', 'manual', LEAD, '排期时', True, (MECH,)),
    'drawing_review': ('row', 'manual', LEAD, '排期时', True, (ELEC,)),
    'bom_first': ('row', 'manual', PLANNER, '排期时', True, (ELEC,)),
    'hvac_calc': ('row', 'manual', PLANNER, '排期时', True, (MECH,)),
    'material_purchase': ('row', 'manual', PLANNER, '排期时', True, (MECH,)),
    'packing_handover': ('row', 'manual', PLANNER, '发货前', True, (ELEC,)),
    'enclosure': ('row', 'manual', DESIGNER, '方案交底后', True, (MECH,)),
    'units': ('row', 'manual', DESIGNER, '方案交底后', True, None),
    'scheme_count': ('row', 'manual', DESIGNER, '方案交底后', True, None),
    'equipment': ('row', 'manual', DESIGNER, '请购前', True, None),
    'client_materials': ('row', 'manual', DESIGNER, '请购前', False, None),
    'progress_today': ('row', 'manual', DESIGNER, '每天', False, None),
    'issues': ('row', 'manual', DESIGNER, '出现异常时', False, None),
    'remarks': ('row', 'manual', DESIGNER, '随时', False, None),
    'on_schedule': ('row', 'auto', SYSTEM, '每天', False, None),
}
META.update({f'note_{step}': ('row', 'manual', DESIGNER, '随时', False, None) for step in STEPS})
# What an automatic value is worked out from, for the line under it.
AUTO_FROM = {'on_schedule': '图纸下发前的步骤都没有逾期即为“是”'}
PROJECT_FIELDS = tuple(field for field, meta in META.items() if meta[0] == 'project')
OWN_FIELDS = tuple(field for field, meta in META.items() if meta[2] == DESIGNER)
PROJECT_ROW = 'p0'

# Fields a project adds for itself (11 December 2026: "cho option có thể cho thêm trường ttin (add) như là notion").
# A project's own field is a row field anyone who writes the row may fill; its key is x<id>, and ids are never reused.
# The fields of the project being served are held per thread (the server answers each request on its own thread),
# so every lookup below (FIELDS[field], field in FIELDS, META[field]) covers them without passing them around.
OWN_KINDS = {'text': 500, 'number': (-10**13, 10**13), 'date': None, 'bool': None, 'person': 80}
OWN_LIMIT = 30
OWN_KEY = re.compile(r'x[1-9][0-9]{0,14}')
_own = threading.local()


class Specs:
    """The fixed fields plus the own fields of the project this thread is serving."""
    def __init__(self, base, make):
        self.base, self.make = base, make

    def __contains__(self, key):
        return key in self.base or key in getattr(_own, 'fields', {})

    def __getitem__(self, key):
        return self.base[key] if key in self.base else self.make(getattr(_own, 'fields', {})[key])

    def __iter__(self):
        yield from self.base
        yield from getattr(_own, 'fields', {})

    def items(self):
        return [(key, self[key]) for key in self]


FIELDS = Specs(FIELDS, lambda own: (own['kind'], own['label'], OWN_KINDS[own['kind']]))
META = Specs(META, lambda own: ('row', 'manual', DESIGNER, '随时', False, None))


def load_own(db, pid):
    _own.fields = {f"x{row['id']}": dict(row) for row in wf.rows(
        db, 'SELECT id,label,kind,created_by FROM plan_sheet_fields WHERE project_id=? ORDER BY position,id', (pid,))}
assert set(META) == set(FIELDS)
# The standard sets of the mechanical plan workbook, offered as one-click checklists.
CHECK_PRESETS = {
    'interface': ('GA图', '结构详图', '辅控详图', '接地图', '基础载荷图', '竣工文件'),
    'drawings': ('底座', '铺板', '框架', '门板', '装修', '顶盖', '附件'),
}
CHECK_LIMIT = 60
CELL_LIMIT = 3000
ROW_KEY = re.compile(r'[wd][1-9][0-9]{0,14}')
MEMBER_REF = re.compile(r'@([1-9][0-9]{0,14})')
NO_FULL_EDIT = '此列由专业组长填写：本组组长、管理员或项目创建人可以修改。'
NO_OWN_EDIT = '只有本行的设计人、本组组长或管理员可以填写。'
NO_PM_EDIT = '此项由项目经理或计划员填写：管理员和项目创建人可以修改。'
NO_AUTO = '此项由系统根据步骤状态自动计算，不能手填。'
NO_PROJECT_ROW = '这是项目信息，全项目一个值，请在“项目信息”中填写。'
NO_ROW_FIELD = '项目信息里没有这一项，请在 WBS 行中填写。'
NO_MONEY = '合同金额和毛利率仅管理员和项目创建人可见。'


class Row:
    """One sheet row as the server sees it: every work of a flow, or one designer."""
    def __init__(self, keys, owners, level):
        self.keys, self.owners, self.level = keys, owners, level


class Scope:
    def __init__(self, project, rows, money, uid=None):
        self.project, self.rows, self.money, self.uid = project, rows, money, uid
        # Project information is written by the people who manage the project: administrators and its creator.
        self.info = Row([PROJECT_ROW], set(), 'all' if money and project['status'] != 'closed' else '')

    def row(self, key):
        if key == PROJECT_ROW:
            return self.info
        wf.require(isinstance(key, str) and ROW_KEY.fullmatch(key) and key in self.rows, '计划表中没有这一行，请刷新后再试。', 404)
        return self.rows[key]

    def may(self, row, field):
        """Whether this viewer may write the field on the row; the right follows the role that fills the field."""
        level, source, who = META[field][:3]
        if not row.level or source == 'auto' or (level == 'project') != (row is self.info):
            return False
        if who == DESIGNER:
            return True
        if who == LEAD:
            return row.level == 'all'
        return self.money

    def refuse(self, row, field):
        """Says why a write is refused, or nothing when it is allowed."""
        level, source, who = META[field][:3]
        wf.require(source != 'auto', NO_AUTO, 403)
        wf.require(level == 'row' or row is self.info, NO_PROJECT_ROW)
        wf.require(level == 'project' or row is not self.info, NO_ROW_FIELD)
        wf.require(row.level, NO_PM_EDIT if row is self.info else NO_OWN_EDIT, 403)
        wf.require(self.may(row, field), NO_FULL_EDIT if who == LEAD else NO_PM_EDIT if who in (PM, PLANNER) else NO_OWN_EDIT, 403)

    def can(self, row):
        return [field for field in FIELDS if self.may(row, field) and (self.money or field not in MONEY_FIELDS)]

    def writes(self):
        """Whether this viewer writes anything on the sheet; such a person may add a field of their own."""
        return bool(self.info.level) or any(row.level for row in self.rows.values())

    def plans(self):
        return bool(self.info.level) or any(row.level == 'all' for row in self.rows.values())

    def manages(self, own):
        """Renaming or deleting an own field: the person who added it and the people who plan the project."""
        return self.project['status'] != 'closed' and (self.plans() or (own['created_by'] == self.uid and self.writes()))


def scope(db, user, pid):
    """The rows this viewer is sent and what they may change, by the same rules V2 uses for WBS rows and designer plans."""
    wf.require(wf.can_view_project(db, user, pid), '项目不存在或不可访问。', 404)
    project = wf.one(db, 'projects', pid)
    load_own(db, pid)
    uid, role = user['id'], user['role']
    admin, creator = wf.manages(user), project['created_by'] == uid
    related = creator or db.execute('SELECT 1 FROM tasks WHERE project_id=? AND ? IN (assignee_id,created_by) LIMIT 1',
                                    (pid, uid)).fetchone() is not None
    phase_manager = role == 'owner' or (role in ('admin', 'lead') and related)
    team = set(wf.subtree_ids(db, uid)) if role == 'lead' else set()
    closed = project['status'] == 'closed'

    def level(owners):
        if closed:
            return ''
        if admin or creator or (role == 'lead' and owners & team):
            return 'all'
        return 'own' if uid in owners else ''

    rows, flows = {}, {}
    for work in wbs.work_rows(db, pid):
        flows.setdefault(work['flow_id'], []).append(work)
    for group in flows.values():
        group.sort(key=lambda work: (work['code'], work['id']))
        pairs = [owner for work in group for owner in wbs.owner_pair(work)]
        owners = {owner for owner in pairs if owner}
        if admin:
            seen = True
        elif role == 'lead' and phase_manager:
            seen = bool(owners & team) or None in pairs
        else:
            seen = uid in owners
        if seen:
            row = Row([f"w{work['id']}" for work in group], owners, level(owners))
            rows.update(dict.fromkeys(row.keys, row))
    for owner, in db.execute('SELECT DISTINCT assignee_id FROM tasks WHERE project_id=?', (pid,)):
        if phase_manager or owner == uid:
            rows[f'd{owner}'] = Row([f'd{owner}'], {owner}, level({owner}))
    return Scope(project, rows, admin or creator, uid)


def clean(db, field, value):
    """Validate one value by the field's type and return the text that is stored; '' clears the cell."""
    kind, label, limit = FIELDS[field]
    if value is None or value == '':
        return ''
    if kind == 'text':
        wf.require(isinstance(value, str), f'{label}格式不正确。')
        value = value.replace('\r\n', '\n').replace('\r', '\n').strip()
        wf.require(len(value) <= limit and not any(ord(c) < 32 and c not in '\n\t' for c in value), f'{label}无效或超过 {limit} 字。')
        return value
    if kind == 'person':
        wf.require(isinstance(value, str), f'{label}格式不正确。')
        value = value.strip()
        reference = MEMBER_REF.fullmatch(value)
        if reference:
            wf.require(db.execute('SELECT 1 FROM members WHERE id=?', (int(reference[1]),)).fetchone(), f'{label}：成员不存在。')
            return value
        wf.require(not value.startswith('@') and len(value) <= limit and not any(ord(c) < 32 for c in value),
                   f'{label}无效或超过 {limit} 字。')
        return value
    if kind in ('number', 'percent', 'integer'):
        wf.require(type(value) in (int, float) and math.isfinite(value), f'{label}需要填写数字。')
        low, high = limit
        wf.require(low <= value <= high, f'{label}应在 {low} 至 {high} 之间。')
        if kind == 'integer':
            wf.require(float(value).is_integer(), f'{label}需要填写整数。')
            return str(int(value))
        wf.require(abs(round(value, 2) - value) < 1e-9, f'{label}最多保留两位小数。')
        return f'{round(value, 2):.2f}'.rstrip('0').rstrip('.')
    if kind == 'bool':
        wf.require(type(value) is bool, f'{label}请选择是或否。')
        return '1' if value else '0'
    wf.require(isinstance(value, str) and pf._date_value(value) and '2000' <= value[:4] <= '2100', f'{label}需要有效日期（年-月-日）。')
    return value


def typed(field, stored):
    kind = FIELDS[field][0]
    if kind in ('number', 'percent'):
        return float(stored) if '.' in stored else int(stored)
    if kind == 'integer':
        return int(stored)
    if kind == 'bool':
        return stored == '1'
    return stored


def stored_values(db, pid, keys):
    slots = ','.join('?' for _ in keys)
    values = {key: {} for key in keys}
    for key, field, value in db.execute(f'SELECT row_key,field,value FROM plan_sheet_values WHERE project_id=? AND row_key IN ({slots})',
                                        (pid, *keys)):
        if field in FIELDS:
            values[key][field] = value
    return values


def stored_checks(db, pid, keys):
    slots = ','.join('?' for _ in keys)
    return wf.rows(db, f'''SELECT id,row_key,step,label,due_at,done,position FROM plan_sheet_checks
                           WHERE project_id=? AND row_key IN ({slots}) ORDER BY position,id''', (pid, *keys))


def row_payload(row, values, checks, view):
    """What one row looks like on the sheet: the head work's values, the fields that differ inside the flow, merged
    checklist, and the fields this viewer may write. Project information is not a row value (see project_payload)."""
    money = view.money
    head = values[row.keys[0]]
    shown = {field: typed(field, value) for field, value in head.items() if META[field][0] == 'row' and (money or field not in MONEY_FIELDS)}
    fields = {field for key in row.keys for field in values[key] if META[field][0] == 'row'}
    mixed = sorted(field for field in fields if (money or field not in MONEY_FIELDS)
                   and any(values[key].get(field, '') != head.get(field, '') for key in row.keys))
    merged = {}
    for check in checks:
        if check['row_key'] not in row.keys:
            continue
        item = merged.setdefault((check['step'], check['label']), {
            'id': check['id'], 'step': check['step'], 'label': check['label'], 'due_at': check['due_at'], 'done': True,
            'of': 0, 'at': check['position']})
        item['done'] = item['done'] and bool(check['done'])
        item['of'] += 1
        if check['row_key'] == row.keys[0]:
            item.update(id=check['id'], due_at=check['due_at'], at=check['position'])
    items = sorted(merged.values(), key=lambda item: (STEPS.index(item['step']), item.pop('at'), item['id']))
    for item in items:
        # An item that only some works of a merged flow hold is not finished for the flow.
        item['done'] = item['done'] and item.pop('of') == len(row.keys)
    return {'values': shown, 'mixed': mixed, 'checks': items, 'edit': row.level, 'keys': row.keys, 'can': view.can(row)}


def project_payload(db, view):
    """The project information: one value per field for the whole project. A value written on a row before the
    field became project information still shows here until someone writes the project's own value."""
    pid = view.project['id']
    held = stored_values(db, pid, [PROJECT_ROW])[PROJECT_ROW]
    slots = ','.join('?' for _ in PROJECT_FIELDS)
    for field, value in db.execute(f'''SELECT field,value FROM plan_sheet_values WHERE project_id=? AND row_key<>? AND field IN ({slots})
                                       ORDER BY updated_at DESC''', (pid, PROJECT_ROW, *PROJECT_FIELDS)):
        held.setdefault(field, value)
    values = {field: typed(field, value) for field, value in held.items() if view.money or field not in MONEY_FIELDS}
    return {'values': values, 'edit': view.info.level, 'can': view.can(view.info)}


def field_list(view):
    """The four facts of every field, in the order the page lists them."""
    own = getattr(_own, 'fields', {})
    return [{'key': key, 'type': FIELDS[key][0], 'label': FIELDS[key][1], 'level': meta[0], 'source': meta[1], 'who': meta[2],
             'when': meta[3], 'need': meta[4], 'trades': list(meta[5]) if meta[5] else None, 'from': AUTO_FROM.get(key, ''),
             **({'own': True, 'manage': view.manages(own[key])} if key in own else {})}
            for key, meta in META.items() if not key.startswith('note_') and (view.money or key not in MONEY_FIELDS)]


def revision(db, pid):
    return db.execute('SELECT COALESCE(MAX(id),0) FROM plan_sheet_history WHERE project_id=?', (pid,)).fetchone()[0]


def payload(db, view, keys=None):
    pid = view.project['id']
    keys = list(view.rows) if keys is None else [key for key in keys if key != PROJECT_ROW]
    result = {'revision': revision(db, pid), 'money': view.money, 'closed': view.project['status'] == 'closed', 'rows': {},
              'fields': field_list(view), 'project': project_payload(db, view), 'add': view.writes()}
    if keys:
        every = list(dict.fromkeys(key for item in keys for key in view.rows[item].keys))
        values, checks = stored_values(db, pid, every), stored_checks(db, pid, every)
        done = {}
        for key in every:
            row = view.rows[key]
            if id(row) not in done:
                done[id(row)] = row_payload(row, values, checks, view)
            result['rows'][key] = done[id(row)]
    return result


def history(db, view, key, field):
    row = view.row(key)
    step = field[6:] if isinstance(field, str) and field.startswith('check:') else None
    wf.require(field in FIELDS or step in STEPS, '列不存在。', 404)
    wf.require(view.money or field not in MONEY_FIELDS, NO_MONEY, 403)
    slots = ','.join('?' for _ in row.keys)
    entries, seen = [], set()
    for entry in wf.rows(db, f'''SELECT row_key,old_value,new_value,actor_id,at FROM plan_sheet_history
                                 WHERE project_id=? AND field=? AND row_key IN ({slots}) ORDER BY id DESC LIMIT 400''',
                         (view.project['id'], field, *row.keys)):
        # One edit of a merged row is written once per work: show it once.
        mark = (entry['old_value'], entry['new_value'], entry['actor_id'], entry['at'])
        if mark in seen:
            continue
        seen.add(mark)
        entries.append({'old': entry['old_value'] if step else show(field, entry['old_value']),
                        'new': entry['new_value'] if step else show(field, entry['new_value']),
                        'actor_id': entry['actor_id'], 'at': entry['at']})
    return {'history': entries[:100]}


def show(field, stored):
    return None if stored == '' else typed(field, stored)


def read(db, user, pid, sub, query):
    view = scope(db, user, pid)
    if sub == '':
        since = query.get('since', [''])[0]
        if since and since == str(revision(db, pid)):
            return {'unchanged': True, 'revision': int(since)}
        return payload(db, view)
    if sub == '/history':
        return history(db, view, query.get('row', [''])[0], query.get('field', [''])[0])
    raise wf.Problem('计划表地址不存在。', 404)


def log(db, pid, key, field, old, new, user, stamp):
    db.execute('INSERT INTO plan_sheet_history(project_id,row_key,field,old_value,new_value,actor_id,at) VALUES (?,?,?,?,?,?,?)',
               (pid, key, field, old, new, user['id'], stamp))


def set_cells(db, user, pid, cells):
    """Write a block of cells in one transaction: either every cell is accepted or nothing is saved."""
    view = scope(db, user, pid)
    wf.open_project(db, pid)
    wf.require(isinstance(cells, list) and 0 < len(cells) <= CELL_LIMIT, f'每次可保存 1 至 {CELL_LIMIT} 个单元格。')
    stamp, touched, changed = wf.now(), [], 0
    for cell in cells:
        wf.require(isinstance(cell, dict), '单元格格式无效。')
        row, field = view.row(cell.get('row')), cell.get('field')
        wf.require(isinstance(field, str) and field in FIELDS, '列不存在。', 404)
        wf.require(view.money or field not in MONEY_FIELDS, NO_MONEY, 403)
        view.refuse(row, field)
        value = clean(db, field, cell.get('value'))
        current = stored_values(db, pid, row.keys)
        if 'was' in cell:
            have = current[row.keys[0]].get(field, '')
            if row is view.info and not have:
                have = next((value for value, in db.execute('''SELECT value FROM plan_sheet_values WHERE project_id=? AND row_key<>? AND field=?
                                                               ORDER BY updated_at DESC LIMIT 1''', (pid, PROJECT_ROW, field))), '')
            wf.require(clean(db, field, cell['was']) == have, '此单元格已被他人更新，请核对最新内容后再改。', 409)
        for key in row.keys:
            old = current[key].get(field, '')
            if old == value:
                continue
            if value == '':
                db.execute('DELETE FROM plan_sheet_values WHERE project_id=? AND row_key=? AND field=?', (pid, key, field))
            else:
                db.execute('''INSERT INTO plan_sheet_values(project_id,row_key,field,value,updated_by,updated_at) VALUES (?,?,?,?,?,?)
                              ON CONFLICT(project_id,row_key,field) DO UPDATE SET value=excluded.value,
                              updated_by=excluded.updated_by,updated_at=excluded.updated_at''', (pid, key, field, value, user['id'], stamp))
            log(db, pid, key, field, old, value, user, stamp)
            changed += 1
        touched.append(row.keys[0])
    return {**payload(db, view, touched), 'changed': changed}


def own_label(db, pid, data, skip=0):
    label = wf.text(data, 'label', '字段名称', 40, True)
    wf.require(not any(ord(c) < 32 for c in label), '字段名称无效。')
    fixed = {FIELDS.base[key][1] for key in FIELDS.base if not key.startswith('note_')}
    wf.require(label not in fixed and not db.execute('SELECT 1 FROM plan_sheet_fields WHERE project_id=? AND label=? AND id<>?',
                                                     (pid, label, skip)).fetchone(), '已有同名字段。', 409)
    return label


def add_field(db, user, pid, data):
    view = scope(db, user, pid)
    wf.open_project(db, pid)
    wf.require(view.writes(), '只有填写这张计划表的人可以添加字段。', 403)
    kind = wf.choice(data, 'type', '字段类型', tuple(OWN_KINDS))
    label = own_label(db, pid, data)
    count, last = db.execute('SELECT COUNT(*),COALESCE(MAX(position),0) FROM plan_sheet_fields WHERE project_id=?', (pid,)).fetchone()
    wf.require(count < OWN_LIMIT, f'每个项目最多添加 {OWN_LIMIT} 个字段。')
    stamp = wf.now()
    new = db.execute('INSERT INTO plan_sheet_fields(project_id,label,kind,position,created_by,created_at) VALUES (?,?,?,?,?,?)',
                     (pid, label, kind, last + 1, user['id'], stamp)).lastrowid
    # The sheet's revision is the last history id: an entry here makes other people's pages read the new field.
    log(db, pid, PROJECT_ROW, f'field:x{new}', '', label, user, stamp)
    load_own(db, pid)
    return {**payload(db, view), 'field': f'x{new}'}


def change_field(db, user, pid, key, data, remove=False):
    view = scope(db, user, pid)
    wf.open_project(db, pid)
    own = getattr(_own, 'fields', {}).get(key)
    wf.require(own, '字段不存在或已删除。', 404)
    wf.require(view.manages(own), '字段由添加它的人、管理员、项目创建人或组长修改。', 403)
    stamp = wf.now()
    if remove:
        db.execute('DELETE FROM plan_sheet_values WHERE project_id=? AND field=?', (pid, key))
        db.execute('DELETE FROM plan_sheet_fields WHERE id=? AND project_id=?', (own['id'], pid))
        log(db, pid, PROJECT_ROW, f'field:{key}', own['label'], '', user, stamp)
    else:
        label = own_label(db, pid, data, own['id'])
        if label != own['label']:
            db.execute('UPDATE plan_sheet_fields SET label=? WHERE id=? AND project_id=?', (label, own['id'], pid))
            log(db, pid, PROJECT_ROW, f'field:{key}', own['label'], label, user, stamp)
    load_own(db, pid)
    return payload(db, view)


def check_text(item):
    """How a checklist item reads in the change history."""
    return f"{item['label']}{' · ' + item['due_at'] if item['due_at'] else ''}{' · 已完成' if item['done'] else ''}"


def siblings(db, pid, row, check):
    """The same item on every work of the flow."""
    slots = ','.join('?' for _ in row.keys)
    return wf.rows(db, f'''SELECT * FROM plan_sheet_checks WHERE project_id=? AND step=? AND label=? AND row_key IN ({slots})''',
                   (pid, check['step'], check['label'], *row.keys))


def add_checks(db, user, pid, data):
    view = scope(db, user, pid)
    wf.open_project(db, pid)
    row = view.row(data.get('row'))
    wf.require(row is not view.info, '项目信息没有检查项。')
    wf.require(row.level == 'all', '检查项由管理员、项目创建人或本组组长添加。', 403)
    step = wf.choice(data, 'step', '计划步骤', STEPS)
    if data.get('preset') is True:
        wf.require(step in CHECK_PRESETS, '这一步没有标准检查项。')
        labels, due = list(CHECK_PRESETS[step]), ''
        skip = data.get('skip', [])
        wf.require(isinstance(skip, list) and all(isinstance(name, str) for name in skip), '标准检查项无效。')
        labels = [label for label in labels if label not in skip]
    else:
        label = wf.text(data, 'label', '检查项', 80, True)
        wf.require(not any(ord(c) < 32 for c in label), '检查项无效。')
        due = data.get('due_at', '')
        wf.require(isinstance(due, str) and pf._date_value(due), '检查项日期需要有效日期（年-月-日）。')
        labels = [label]
    stamp, added = wf.now(), 0
    for key in row.keys:
        held = {name for name, in db.execute('SELECT label FROM plan_sheet_checks WHERE project_id=? AND row_key=? AND step=?', (pid, key, step))}
        new = [label for label in labels if label not in held]
        wf.require(len(held) + len(new) <= CHECK_LIMIT, f'每一步最多 {CHECK_LIMIT} 个检查项。')
        last = db.execute('SELECT COALESCE(MAX(position),0) FROM plan_sheet_checks WHERE project_id=? AND row_key=? AND step=?',
                          (pid, key, step)).fetchone()[0]
        for offset, label in enumerate(new, 1):
            db.execute('''INSERT INTO plan_sheet_checks(project_id,row_key,step,label,due_at,position,created_by,created_at)
                          VALUES (?,?,?,?,?,?,?,?)''', (pid, key, step, label, due, last + offset, user['id'], stamp))
            log(db, pid, key, f'check:{step}', '', check_text({'label': label, 'due_at': due, 'done': 0}), user, stamp)
            added += 1
    wf.require(added or data.get('preset') is True, '此检查项已存在。', 409)
    return {**payload(db, view, [row.keys[0]]), 'added': added}


def change_check(db, user, pid, check_id, data, remove=False):
    view = scope(db, user, pid)
    wf.open_project(db, pid)
    check = db.execute('SELECT * FROM plan_sheet_checks WHERE id=? AND project_id=?', (check_id, pid)).fetchone()
    wf.require(check and check['row_key'] in view.rows, '检查项不存在或已删除。', 404)
    row = view.rows[check['row_key']]
    wf.require(row.level, NO_OWN_EDIT, 403)
    fields = set(data) & {'label', 'due_at', 'done'}
    wf.require(remove or fields, '没有需要保存的内容。')
    # The row's designer ticks items off; the list itself belongs to the people who plan the row.
    wf.require(row.level == 'all' or (not remove and fields == {'done'}), '检查项由管理员、项目创建人或本组组长维护；设计人可勾选完成。', 403)
    stamp = wf.now()
    for item in siblings(db, pid, row, check):
        before = check_text(item)
        if remove:
            db.execute('DELETE FROM plan_sheet_checks WHERE id=?', (item['id'],))
            log(db, pid, item['row_key'], f"check:{item['step']}", before, '', user, stamp)
            continue
        after = dict(item)
        if 'label' in fields:
            after['label'] = wf.text(data, 'label', '检查项', 80, True)
            wf.require(not any(ord(c) < 32 for c in after['label']), '检查项无效。')
            wf.require(after['label'] == item['label'] or not db.execute(
                'SELECT 1 FROM plan_sheet_checks WHERE project_id=? AND row_key=? AND step=? AND label=?',
                (pid, item['row_key'], item['step'], after['label'])).fetchone(), '此检查项已存在。', 409)
        if 'due_at' in fields:
            wf.require(isinstance(data['due_at'], str) and pf._date_value(data['due_at']), '检查项日期需要有效日期（年-月-日）。')
            after['due_at'] = data['due_at']
        if 'done' in fields:
            wf.require(type(data['done']) is bool, '请选择检查项是否完成。')
            after['done'] = int(data['done'])
        if check_text(after) == before:
            continue
        db.execute('UPDATE plan_sheet_checks SET label=?,due_at=?,done=? WHERE id=?', (after['label'], after['due_at'], after['done'], item['id']))
        log(db, pid, item['row_key'], f"check:{item['step']}", before, check_text(after), user, stamp)
    return payload(db, view, [row.keys[0]])


def write(db, user, pid, method, sub, data):
    if (method, sub) == ('PATCH', ''):
        return set_cells(db, user, pid, [data])
    if (method, sub) == ('POST', '/batch'):
        return set_cells(db, user, pid, data.get('cells'))
    if (method, sub) == ('POST', '/checks'):
        return add_checks(db, user, pid, data)
    if (method, sub) == ('POST', '/fields'):
        return add_field(db, user, pid, data)
    own = re.fullmatch(r'/fields/(x[1-9][0-9]{0,14})', sub)
    if own and method in ('PATCH', 'DELETE'):
        return change_field(db, user, pid, own[1], data, method == 'DELETE')
    item = re.fullmatch(r'/checks/([1-9][0-9]{0,14})', sub)
    if item and method in ('PATCH', 'DELETE'):
        return change_check(db, user, pid, int(item[1]), data, method == 'DELETE')
    raise wf.Problem('计划表操作不存在。', 404)
