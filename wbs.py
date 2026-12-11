"""WBS identities, independent discipline schedules and explicit file references."""
import re
import unicodedata
from datetime import date, timedelta

import project_files as pf
import workflow as wf

TRADES = ('机械设计', '电气设计')
TASK_DESCRIPTION = '具体分工见 WBS 分配矩阵。'
TASK_TRADES = {f'{trade} · WBS 设计': trade for trade in TRADES}
PHASES = {'preparation': pf.PREPARATION, 'production': pf.PRODUCTION}
NODE_PHASE = {node: phase for phase, nodes in PHASES.items() for node in nodes}
NODES = (*pf.CATEGORIES, pf.PREPARATION_TOTAL, pf.PRODUCTION_TOTAL)
NODE_LABELS = dict(zip(NODES, ('方案交底','DFMEA','项目成本分析','长周期物料请购','提资图纸','预请购文件','项目图纸','项目 BOM','项目输出文件','设计准备主时间','设计生产主时间')))
SCHEMA = '''
CREATE TABLE IF NOT EXISTS wbs_items (
 id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE,
 code TEXT NOT NULL COLLATE NOCASE, product TEXT NOT NULL DEFAULT '', UNIQUE(project_id,code));
CREATE TABLE IF NOT EXISTS wbs_plans (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS wbs_dates (plan_id INTEGER NOT NULL REFERENCES wbs_plans ON DELETE CASCADE,
 node TEXT NOT NULL, start_at TEXT NOT NULL, due_at TEXT NOT NULL, PRIMARY KEY(plan_id,node));
CREATE TABLE IF NOT EXISTS wbs_flows (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS wbs_work (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES wbs_items ON DELETE CASCADE,
 trade TEXT NOT NULL, plan_id INTEGER NOT NULL REFERENCES wbs_plans ON DELETE CASCADE,
 flow_id INTEGER NOT NULL REFERENCES wbs_flows ON DELETE CASCADE, owner_id INTEGER REFERENCES members,
 request_id INTEGER REFERENCES dispatch_requests ON DELETE SET NULL, suggested TEXT NOT NULL DEFAULT '', UNIQUE(item_id,trade));
CREATE INDEX IF NOT EXISTS wbs_work_plan ON wbs_work(plan_id);
CREATE INDEX IF NOT EXISTS wbs_work_flow ON wbs_work(flow_id);
CREATE TABLE IF NOT EXISTS wbs_phase_assignments (
 work_id INTEGER NOT NULL REFERENCES wbs_work ON DELETE CASCADE,
 phase TEXT NOT NULL CHECK(phase IN ('preparation','production')), owner_id INTEGER REFERENCES members,
 request_id INTEGER REFERENCES dispatch_requests ON DELETE SET NULL, PRIMARY KEY(work_id,phase));
CREATE INDEX IF NOT EXISTS wbs_phase_request ON wbs_phase_assignments(request_id);
CREATE TABLE IF NOT EXISTS wbs_links (work_id INTEGER NOT NULL REFERENCES wbs_work ON DELETE CASCADE,
 file_id INTEGER NOT NULL REFERENCES project_files ON DELETE CASCADE, PRIMARY KEY(work_id,file_id));
CREATE TABLE IF NOT EXISTS wbs_releases (work_id INTEGER NOT NULL REFERENCES wbs_work ON DELETE CASCADE,
 file_id INTEGER NOT NULL, version INTEGER NOT NULL, PRIMARY KEY(work_id,file_id),
 FOREIGN KEY(file_id,version) REFERENCES project_file_versions(file_id,version));
CREATE TABLE IF NOT EXISTS wbs_project_settings (project_id INTEGER PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
 electrical_owner INTEGER REFERENCES members, revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS wbs_default_requests (request_id INTEGER PRIMARY KEY REFERENCES dispatch_requests ON DELETE CASCADE,
 project_id INTEGER NOT NULL UNIQUE REFERENCES projects ON DELETE CASCADE);
'''


def touch(db, pid):
    db.execute('INSERT INTO wbs_project_settings(project_id,revision) VALUES (?,1) ON CONFLICT(project_id) DO UPDATE SET revision=revision+1', (pid,))
    db.execute("UPDATE meta SET value=CAST(value AS INTEGER)+1 WHERE key='state_revision'")


def normalize(value):
    return unicodedata.normalize('NFKC', value).strip().upper()


RANGE_LIMIT = 500
RANGE_SIGN = r'\s*([-~–—至])\s*'
NUMBERED = r'(.*[./_-])(\d+)'
DATES_OWNER_ONLY = '待超级管理员排期'
DATES_OWNER_ONLY_MESSAGE = '仅超级管理员可设置计划日期，表内日期未保存。'


def range_parts(token):
    """Split a token written like a range into (base, first, last, sign, form); None for a plain code."""
    for sign in re.finditer(RANGE_SIGN, token):
        left, right = re.fullmatch(NUMBERED, token[:sign.start()]), re.fullmatch(NUMBERED, token[sign.end():])
        if left and right and left[1] == right[1]:
            return left[1], left[2], right[2], sign[1], 'full'
    short = re.fullmatch(r'((?:.*[./_-])?)(\d+)' + RANGE_SIGN + r'(\d+)', token)
    return (short[1], short[2], short[4], short[3], 'short') if short else None


def expand_with_notes(raw):
    """Expand one WBS cell into codes, with a note for every token kept as one code although it could read as a range.

    A range is accepted only where it cannot be a plain code:
    - the whole code on both sides with the same prefix and a larger last number: T-1.001-T-1.003, 1.1-1.3;
    - a sign that no code may contain (~ – — 至): P-10~12;
    - a hyphen after a number set off by a dot, slash or underscore: T-100.01.021-030;
    - a bare n-m that continues earlier codes in the same cell: T-1.001、003-005.
    In the last three forms a descending or oversized range is refused, as before. A hyphen after a number that is
    itself set off by a hyphen (P-10-12, P-2024-05) or after nothing (24-105) is one literal code.
    """
    text = re.sub(r'\s*\.\s*', '.', normalize(raw))
    text = re.sub(r'(\.[0-9]+)((?:\s*/\s*[0-9]+)+)(?=\s*[,、;\n]|$)',
                  lambda m: m[1] + re.sub(r'\s*/\s*', ',', m[2]), text)
    tokens = re.split(r'[,、;\n]+', text)
    codes, notes, prefix, width = [], [], '', 0
    for token in tokens:
        token = token.strip()
        parts = range_parts(token)
        ranged = False
        if parts:
            base, first, last, sign, form = parts
            span = int(last)-int(first) if len(first) <= 12 and len(last) <= 12 else -1
            valid = 0 <= span < RANGE_LIMIT
            if form == 'full':
                ranged = valid and span > 0
            elif sign != '-' or base[-1:] in ('.', '/', '_') or (not base and prefix):
                wf.require(valid, 'WBS 区间不明确或超过 500 项，请拆分核对。')
                ranged = True
            else:
                token = f'{base}{first}-{last}'
                if valid and span > 0:
                    notes.append({'kind': 'wbs_literal', 'token': token, 'range': f'{base}{first}~{last}', 'count': span+1,
                                  'text': f'「{token}」按单个 WBS 编号处理；如需表示 {span+1} 项区间，请写成 {base}{first}~{last}。'})
        if ranged:
            prefix, width = base or prefix, len(first)
            items = [prefix+str(i).zfill(width) for i in range(int(first), int(last)+1)]
        else:
            if token.isdecimal() and prefix:
                token = prefix + token.zfill(width)
            wf.require(re.fullmatch(r'[A-Z0-9][A-Z0-9._/-]{0,79}', token) and '//' not in token, 'WBS 编号缺失或格式待确认。')
            items = [token]
            suffix = re.fullmatch(r'(.*?)(\d+)', token)
            if suffix:
                prefix, width = suffix[1], len(suffix[2])
        wf.require(all(re.fullmatch(r'[A-Z0-9][A-Z0-9._/-]{0,79}', s) for s in items), 'WBS 前缀待确认。')
        codes.extend(items)
    return list(dict.fromkeys(codes)), notes


def expand(raw):
    return expand_with_notes(raw)[0]


def read_dates(db, plan):
    return {r['node']:dict(start_at=r['start_at'], due_at=r['due_at']) for r in db.execute('SELECT * FROM wbs_dates WHERE plan_id=?', (plan,))}


def project_schedules(db, pid):
    schedules = {}
    for row in db.execute('''SELECT d.* FROM wbs_dates d JOIN wbs_plans p ON p.id=d.plan_id
                             WHERE p.project_id=?''', (pid,)):
        schedules.setdefault(row['plan_id'], {})[row['node']] = {
            'start_at': row['start_at'], 'due_at': row['due_at']}
    return schedules


def attach_task_deadlines(db, tasks):
    by_project = {}
    for task in tasks:
        if task['parent_id'] is None and task['title'] in TASK_TRADES and task['description'] == TASK_DESCRIPTION:
            by_project.setdefault(task['project_id'], []).append(task)
    for pid, project_tasks in by_project.items():
        latest = {(TASK_TRADES[task['title']], task['assignee_id']): '' for task in project_tasks}
        schedules = project_schedules(db, pid)
        for work in work_rows(db, pid):
            for node, dates in schedules.get(work['plan_id'], {}).items():
                if node in NODE_PHASE:
                    key = (work['trade'], owner_for(work, node))
                    if key in latest:
                        latest[key] = max(latest[key], dates['due_at'])
        for task in project_tasks:
            task['wbs_due_at'] = latest[TASK_TRADES[task['title']], task['assignee_id']]


def write_dates(db, plan, node, start, end):
    wf.require(node in NODES and all(isinstance(x,str) and pf._date_value(x) for x in (start,end)), '请选择有效的节点和日期。')
    wf.require(not start or not end or start <= end, '结束日期早于开始日期。')
    def save(key, a, b):
        db.execute('INSERT OR REPLACE INTO wbs_dates VALUES (?,?,?,?)',(plan,key,a,b))
    save(node,start,end)
    if node in (pf.PREPARATION_TOTAL,pf.PRODUCTION_TOTAL):
        for key,(begin,finish) in pf.phase_step_dates(node,start,end).items():
            save(key,begin,finish)


def offset(value, days, start='', end=''):
    """Working-day offset inside the phase; the rule lives in project_files.step_due."""
    return pf.step_due(value, days, start, end)


def new_work(db,pid,item,trade,suggested):
    plan=db.execute('INSERT INTO wbs_plans(project_id) VALUES (?)',(pid,)).lastrowid
    flow=db.execute('INSERT INTO wbs_flows(project_id) VALUES (?)',(pid,)).lastrowid
    default=db.execute('SELECT electrical_owner FROM wbs_project_settings WHERE project_id=?',(pid,)).fetchone()
    owner=default[0] if trade==TRADES[1] and default else None
    if owner and not db.execute('SELECT 1 FROM members WHERE id=? AND active=1 AND discipline=?',(owner,trade)).fetchone():
        owner=None
    request=db.execute('SELECT request_id FROM wbs_default_requests WHERE project_id=?',(pid,)).fetchone() if trade==TRADES[1] else None
    return db.execute('INSERT INTO wbs_work(item_id,trade,plan_id,flow_id,suggested,owner_id,request_id) VALUES (?,?,?,?,?,?,?)',
                      (item,trade,plan,flow,suggested,owner,request[0] if request else None)).lastrowid,plan


def import_project(db, user, name, code, codes, confirmed):
    slots = ','.join('?' for _ in codes)
    matches = {r[0] for r in db.execute(f'''SELECT project_id FROM wbs_items WHERE code IN ({slots})
                   UNION SELECT id FROM projects WHERE code COLLATE NOCASE IN ({slots})''', (*codes, *codes))}
    numbered = db.execute('SELECT * FROM projects WHERE code=? COLLATE NOCASE', (code,)).fetchall() if code else []
    wf.require(len(numbered) <= 1, '项目编号对应多条记录，请核对项目。')
    existing = numbered[0] if numbered else None
    wf.require(len(matches) <= 1 and (not matches or not existing or existing['id'] in matches),
               'WBS 已出现在其他项目，请确认对应项目。')
    named = {r[0] for r in db.execute('SELECT id FROM projects WHERE trim(name)=? COLLATE NOCASE', (name,))}
    if matches:
        pid = next(iter(matches))
        wf.require(existing or not confirmed, 'WBS 已出现在其他项目，请确认对应项目。')
        wf.require(not named or pid in named, '项目名称与 WBS 归属不一致，请确认对应项目。')
        existing = existing if existing is not None else wf.one(db, 'projects', pid)
    if existing is not None:
        wf.require(wf.can_view_project(db,user,existing['id']), '编号已使用，请联系项目负责人。')
        wf.require(existing['status']=='active','项目已归档。')
        wf.require(matches or existing['name'].strip()==name or confirmed, '同编号的项目名称不同，请确认对应项目。')
    else:
        wf.require(not named or confirmed, '存在同名项目，请选定已有项目或确认创建。')
        wf.require(code, '请确认项目编号及 WBS。')
    return existing


def supplement_work(db, user, work, code, suggested, dates, differences, skipped=None):
    """Fill gaps of an existing work row. `skipped` collects [code,node,date] for dates only the owner may save."""
    updated = False
    if suggested:
        if not work['suggested']:
            db.execute('UPDATE wbs_work SET suggested=? WHERE id=?', (suggested, work['id']))
            updated = True
        elif work['suggested'] != suggested:
            differences.append([code, '表内负责人', work['suggested'], suggested])
    if not dates:
        return updated
    previous = read_dates(db, work['plan_id'])
    shared = db.execute('SELECT 1 FROM wbs_work WHERE plan_id=? AND id<>? LIMIT 1', (work['plan_id'],work['id'])).fetchone()
    for node,end in dates.items():
        if not end:
            continue
        if user['role']=='owner' and not shared and node not in previous:
            write_dates(db,work['plan_id'],node,'',end)
            updated = True
        elif previous.get(node,{}).get('due_at') != end:
            old = previous.get(node,{}).get('due_at') or ('共用计划' if shared else '未设' if user['role']=='owner' else DATES_OWNER_ONLY)
            differences.append([code,node,old,end])
            if old == DATES_OWNER_ONLY and node not in previous and skipped is not None:
                skipped.append([code,node,end])
    return updated


def import_rows(db,user,data,commit):
    wf.admin(user)
    trade=wf.choice(data,'trade','专业',TRADES)
    rows=data.get('rows')
    wf.require(isinstance(rows,list) and 0<len(rows)<=3000,'每批请选择 1 至 3000 行。')
    db.execute('SAVEPOINT wbs_preview')
    results,added,updated,changed=[],[],[],set()
    expanded=0
    for index,row in enumerate(rows):
        wf.require(isinstance(row,dict),'导入行格式无效。')
        result={'index':index,'new_project':0,'new_items':0,'new_trade':0,'duplicate':0,'supplemented':0,'changes':[],'issue':'',
                'notes':[],'dates_skipped':0}
        results.append(result)
        skipped=[]
        try:
            name=wf.text(row,'name','项目名称',120)
            code=normalize(wf.text(row,'code','项目编号',40))
            product=wf.text(row,'product','产品规格',240)
            suggested=wf.text(row,'designer','计划设计人',80)
            wf.require(len(code)<=40,'项目编号超过 40 字。')
            codes,notes=expand_with_notes(wf.text(row,'wbs','WBS',500,True))
            wf.require(name,'请确认项目名称及 WBS。')
            dates=row.get('dates',{})
            wf.require(isinstance(dates,dict) and all(k in pf.CATEGORIES and isinstance(v,str) and pf._date_value(v) for k,v in dates.items()),'日期或交付节点需核对。')
            existing=import_project(db,user,name,code,codes,row.get('confirmed') is True)
            expanded+=len(codes)
            wf.require(expanded<=12000,'单批展开超过 12000 项，请分批导入。')
        except wf.Problem as exc:
            result['issue']=str(exc)
            continue
        pid=existing['id'] if existing else wf.save_project(db,user,dict(code=code,name=name,status='active'))
        result.update(project=pid,project_code=existing['code'] if existing else code,new_project=int(existing is None),notes=notes)
        for key in codes:
            item=db.execute('SELECT id,product FROM wbs_items WHERE project_id=? AND code=?',(pid,key)).fetchone()
            if item and product and product!=item['product']:
                result['changes'].append([key,'产品规格',item['product'],product])
            if item:
                iid=item['id']
            else:
                iid=db.execute('INSERT INTO wbs_items(project_id,code,product) VALUES (?,?,?)',(pid,key,product)).lastrowid
                result['new_items']+=1
            work=db.execute('SELECT * FROM wbs_work WHERE item_id=? AND trade=?',(iid,trade)).fetchone()
            if work:
                result['duplicate']+=1
                if supplement_work(db,user,work,key,suggested,dates,result['changes'],skipped):
                    result['supplemented']+=1
                    updated.append({'project':pid,'id':work['id']})
                    changed.add(pid)
            else:
                wid,plan=new_work(db,pid,iid,trade,suggested)
                for node,end in dates.items():
                    if end and user['role']=='owner': write_dates(db,plan,node,'',end)
                    elif end:
                        result['changes'].append([key,node,DATES_OWNER_ONLY,end])
                        skipped.append([key,node,end])
                added.append({'project':pid,'id':wid})
                changed.add(pid)
                result['new_trade']+=int(bool(item))
                if trade==TRADES[0] and db.execute('SELECT 1 FROM wbs_project_settings WHERE project_id=? AND electrical_owner IS NOT NULL',(pid,)).fetchone():
                    if not db.execute('SELECT 1 FROM wbs_work WHERE item_id=? AND trade=?',(iid,TRADES[1])).fetchone():
                        new_work(db,pid,iid,TRADES[1],'')
        result['dates_skipped']=len(skipped)
    if commit and data.get('require_clean') is True:
        wf.require(not any(r['issue'] for r in results),'项目匹配已变化，请重新筛选并核对后导入。',409)
    for pid in changed: touch(db,pid)
    if not commit: db.execute('ROLLBACK TO wbs_preview')
    db.execute('RELEASE wbs_preview')
    dates_skipped=sum(r['dates_skipped'] for r in results)
    return {'rows':results,'added':added if commit else [],'count':len(added),
            'updated':updated if commit else [],'updated_count':len(updated),
            'note_count':sum(len(r['notes']) for r in results),
            'dates_skipped':dates_skipped,'dates_skipped_reason':'owner_only' if dates_skipped else '',
            'dates_skipped_message':DATES_OWNER_ONLY_MESSAGE if dates_skipped else ''}


def work_rows(db,pid):
    works = wf.rows(db,'''SELECT w.*,i.code,i.product,i.project_id,r.status AS request_status,r.assignee_id AS requested_owner
        FROM wbs_work w JOIN wbs_items i ON i.id=w.item_id LEFT JOIN dispatch_requests r ON r.id=w.request_id
        WHERE i.project_id=? ORDER BY i.code,w.trade''',(pid,))
    by_id = {work['id']: work for work in works}
    for work in works:
        work['phases'] = {phase: {key: work[key] for key in ('owner_id','request_id','request_status','requested_owner')}
                          for phase in PHASES}
    for row in wf.rows(db, '''SELECT a.*,r.status AS request_status,r.assignee_id AS requested_owner
            FROM wbs_phase_assignments a JOIN wbs_work w ON w.id=a.work_id JOIN wbs_items i ON i.id=w.item_id
            LEFT JOIN dispatch_requests r ON r.id=a.request_id WHERE i.project_id=?''', (pid,)):
        work = by_id[row.pop('work_id')]
        phase = row.pop('phase')
        if work['request_status']=='pending':
            row.update({key:work[key] for key in ('request_id','request_status','requested_owner')})
        work['phases'][phase] = row
    return works


def owner_for(work,node):
    return work['phases'][NODE_PHASE[node]]['owner_id']


def owner_pair(work):
    return tuple(work['phases'][phase]['owner_id'] for phase in PHASES)


def pending(work,phases):
    return any(work['phases'][phase]['request_status']=='pending' for phase in phases)


def require_handoff(db,work,phases,owner):
    changed = {node for phase in phases if work['phases'][phase]['owner_id'] not in (None,owner)
               for node in PHASES[phase] if node != 'brief'}
    if changed:
        linked = db.execute('''SELECT f.category FROM wbs_links l JOIN project_files f ON f.id=l.file_id WHERE l.work_id=?''', (work['id'],))
        wf.require(not any(category in changed for category, in linked),'该阶段已有交付文件，请先核对文件归属再调整负责人。',409)


def resolve_work_rows(db, pid, data, selected):
    shared = data.get('items', [])
    wf.require(isinstance(shared,list) and len(shared)<=12000,'请选择项目共用 WBS。')
    if not shared:
        return selected
    trade = wf.choice(data,'trade','专业',TRADES)
    wf.require(isinstance(selected,list) and len(selected)+len(shared)<=12000,'请选择 WBS。')
    item_ids = dict.fromkeys(wf.ident(i,'项目共用 WBS') for i in shared)
    result = list(selected)
    for item in item_ids:
        wf.require(db.execute('SELECT 1 FROM wbs_items WHERE id=? AND project_id=?',(item,pid)).fetchone(),
                   '仅可操作本项目的共用 WBS。')
        work = db.execute('SELECT id FROM wbs_work WHERE item_id=? AND trade=?',(item,trade)).fetchone()
        result.append(work['id'] if work else new_work(db,pid,item,trade,'')[0])
    return result


def mutate(db,user,data):
    pid=wf.ident(data.get('project'),'项目')
    wf.require(wf.can_view_project(db,user,pid),'项目不可访问。',404)
    wf.open_project(db,pid)
    act=data.get('action')
    wf.require(type(data.get('default',False)) is bool,'项目默认选项无效。')
    phase = wf.choice(data,'phase','派工阶段',('both',*PHASES)) if 'phase' in data and act=='assign' else 'both'
    phases = tuple(PHASES) if phase=='both' else (phase,)
    if act=='assign' and data.get('default'):
        wf.require(phase=='both','项目电气默认负责人适用于两个阶段。')
    if act=='assign' and user['role']=='lead':
        wf.require(not data.get('default'),'全项目电气默认分配需一级或超级管理员。',403)
        wf.require(db.execute('SELECT 1 FROM projects WHERE id=? AND created_by=? UNION ALL SELECT 1 FROM tasks WHERE project_id=? AND ? IN (created_by,assignee_id)',(pid,user['id'],pid,user['id'])).fetchone(),'需要本项目的派工权限。',403)
    elif act not in ('files','release'): wf.admin(user)
    setting=db.execute('SELECT revision FROM wbs_project_settings WHERE project_id=?',(pid,)).fetchone()
    wf.require(type(data.get('revision')) is int and data['revision']==(setting[0] if setting else 0),'分配或计划已更新，请刷新后核对。',409)
    selected=data.get('ids')
    if act=='assign' and data.get('default') is True:
        wf.require(data.get('trade')==TRADES[1],'项目默认只适用于电气专业。')
        wf.require(not db.execute('SELECT 1 FROM wbs_default_requests WHERE project_id=?',(pid,)).fetchone(),'项目电气分配仍在审批。',409)
        for item, in db.execute('SELECT id FROM wbs_items WHERE project_id=? AND NOT EXISTS (SELECT 1 FROM wbs_work WHERE item_id=wbs_items.id AND trade=?)',(pid,TRADES[1])).fetchall():
            new_work(db,pid,item,TRADES[1],'')
        selected=[r['id'] for r in work_rows(db,pid) if r['trade']==TRADES[1]]
    elif data.get('items'):
        wf.require(act in ('assign','date','share','merge','split','files','release'), '此操作不支持创建专业分工。')
        if act in ('files','release'):
            wf.admin(user)
        selected=resolve_work_rows(db,pid,data,selected)
    all_rows=work_rows(db,pid)
    wf.require(isinstance(selected,list) and 0<len(selected)<=12000,'请选择 WBS。')
    ids={wf.ident(i,'WBS') for i in selected}
    rows=[r for r in all_rows if r['id'] in ids]
    wf.require(len(rows)==len(ids) and (act=='product' or len({r['trade'] for r in rows})==1),'仅可操作同项目、同专业的 WBS。')
    if user['role']=='lead' and act=='assign':
        # subtree_ids returns a list; V2 united it with a set, so every assignment by a team lead raised TypeError.
        branch=set(wf.subtree_ids(db,user['id']))
        wf.require(all(r['phases'][key]['owner_id'] in branch|{None} for r in rows for key in phases),'只能调整本组或待分配的阶段。',403)
    trade=rows[0]['trade']
    if act!='product' and 'trade' in data:
        wf.require(trade==data.get('trade'),'仅可操作同专业的 WBS。')
    flows={r['flow_id'] for r in rows}
    full=all(r['id'] in ids for r in all_rows if r['flow_id'] in flows)
    plans={r['plan_id'] for r in rows}
    if act=='assign':
        wf.require(full,'请选中合并流程内的全部 WBS，或先拆分。')
        owner=wf.ident(data.get('owner'),'设计人')
        person=wf.one(db,'members',owner)
        wf.require(person['active'] and person['discipline']==trade,'请选择本专业的在职设计人。')
        wf.require(not any(pending(r,phases) or r['request_status']=='pending' for r in rows),'所选阶段已有待审批的派工申请。',409)
        for r in rows:
            require_handoff(db,r,phases,owner)
        route=wf.dispatch_directory(db,user).get(owner,{})
        existing=db.execute('SELECT 1 FROM tasks WHERE project_id=? AND assignee_id=?',(pid,owner)).fetchone()
        request=None
        if not existing or route.get('cross'):
            sent=wf.create_tasks(db,user,dict(project_id=pid,assignee_ids=[owner],title=f'{trade} · WBS 设计',description=TASK_DESCRIPTION,cc_id=data.get('cc_id')),wbs_assignment=True)
            request=next(iter(sent['request_ids']),None)
        for r in rows:
            if phase=='both' and not request:
                db.execute('UPDATE wbs_work SET owner_id=?,request_id=NULL WHERE id=?',(owner,r['id']))
                db.execute('DELETE FROM wbs_phase_assignments WHERE work_id=?',(r['id'],))
            elif phase=='both' and data.get('default'):
                db.execute('UPDATE wbs_work SET request_id=? WHERE id=?',(request,r['id']))
            else:
                for key in phases:
                    previous = r['phases'][key]['owner_id']
                    db.execute('INSERT OR REPLACE INTO wbs_phase_assignments VALUES (?,?,?,?)',
                               (r['id'],key,previous if request else owner,request))
        if data.get('default'):
            if request:
                db.execute('INSERT INTO wbs_default_requests VALUES (?,?)',(request,pid))
            else:
                db.execute('UPDATE wbs_project_settings SET electrical_owner=? WHERE project_id=?',(owner,pid))
    elif act=='product':
        product=wf.text(data,'product','产品规格',240,True)
        items={r['item_id'] for r in rows}
        affected={r['flow_id'] for r in all_rows if r['item_id'] in items and r['product']!=product}
        wf.require(all(r['item_id'] in items or r['product']==product for r in all_rows if r['flow_id'] in affected),'所选产品属于合并流程，请选齐该组 WBS，或先拆分对应专业流程。',409)
        db.executemany('UPDATE wbs_items SET product=? WHERE id=?',[(product,i) for i in items])
    elif act=='date':
        wf.require(user['role']=='owner','仅超级管理员可更改计划日期。',403)
        for plan in plans: write_dates(db,plan,data.get('node'),data.get('start_at'),data.get('due_at'))
    elif act in ('share','merge'):
        wf.require(user['role']=='owner','仅超级管理员可调整共用排期。',403)
        wf.require(full and len(ids)>1,'请选择完整的流程组。')
        if act=='merge':
            wf.require(len({r['product'] for r in rows})==1 and rows[0]['product'] and data.get('same_spec') is True,'请核对同一产品规格。')
            wf.require(len({owner_pair(r) for r in rows})==1 and not any(pending(r,PHASES) for r in rows),'仅可合并各阶段负责人一致且无待审批派工的工作。')
            suggestions={r['suggested'].strip() for r in rows if r['suggested'].strip()}
            wf.require(any(owner_pair(rows[0])) or len(suggestions)<=1,'未派工 WBS 的表内建议设计人不同，请先统一或按设计人拆分。')
        dates={}
        for plan in sorted(plans):
            for key,value in read_dates(db,plan).items():
                prev=dates.setdefault(key,{'start_at':'','due_at':''})
                for field,v in value.items():
                    label={'start_at':'开始日期','due_at':'结束日期'}[field]
                    wf.require(not v or not prev[field] or v==prev[field],f'节点「{NODE_LABELS.get(key,key)}」的{label}不一致，请先统一排期。',409)
                    if v: prev[field]=v
                wf.require(not prev['start_at'] or not prev['due_at'] or prev['start_at']<=prev['due_at'],f'节点「{NODE_LABELS.get(key,key)}」的开始日期晚于结束日期，请先修正。',409)
        plan=min(plans)
        db.executemany('INSERT OR REPLACE INTO wbs_dates VALUES (?,?,?,?)',[(plan,k,v['start_at'],v['due_at']) for k,v in dates.items()])
        db.executemany('UPDATE wbs_work SET plan_id=? WHERE plan_id=?',[(plan,old) for old in plans if old!=plan])
        if act=='merge':
            db.executemany('UPDATE wbs_work SET flow_id=? WHERE id=?',[(min(flows),i) for i in ids])
            linked={f for i in ids for f, in db.execute('SELECT file_id FROM wbs_links WHERE work_id=?',(i,))}
            db.executemany('INSERT OR IGNORE INTO wbs_links VALUES (?,?)',((i,f) for i in ids for f in linked))
            releases={}
            for i in ids:
                for f,v in db.execute('SELECT file_id,version FROM wbs_releases WHERE work_id=?',(i,)):
                    wf.require(releases.setdefault(f,v)==v and f not in linked,'受控文件引用版本不同，请先统一引用。',409)
            db.executemany('INSERT OR IGNORE INTO wbs_releases VALUES (?,?,?)',((i,f,v) for i in ids for f,v in releases.items()))
    elif act=='split':
        wf.require(user['role']=='owner','仅超级管理员可拆分排期。',403)
        for r in rows:
            plan=db.execute('INSERT INTO wbs_plans(project_id) VALUES (?)',(pid,)).lastrowid
            db.execute('INSERT INTO wbs_dates SELECT ?,node,start_at,due_at FROM wbs_dates WHERE plan_id=?',(plan,r['plan_id']))
            flow=db.execute('INSERT INTO wbs_flows(project_id) VALUES (?)',(pid,)).lastrowid
            db.execute('UPDATE wbs_work SET plan_id=?,flow_id=? WHERE id=?',(plan,flow,r['id']))
    elif act in ('files','release'):
        fid=wf.ident(data.get('file'),'文件')
        record=wf.one(db,'project_files',fid)
        wf.require(record['project_id']==pid and record['category'] in pf.CATEGORIES,'请选择本项目设计流程文件。')
        node=record['category']
        wf.require(full and (wf.manages(user) or all(owner_for(r,node)==user['id'] for r in rows)),'只能操作本人负责的阶段，请选齐合并流程中的 WBS。',403)
        if data.get('remove') is not True and node in pf.PRODUCTION:
            split=[r for r in rows if owner_pair(r)[0]!=owner_pair(r)[1] and owner_for(r,node)]
            if split:
                readiness=preparation_readiness(db,pid,split)
                wf.require(all(readiness.values()),'请先完成对应 WBS 的五项设计准备，再关联设计生产文件。',409)
        if act=='release':
            version=wf.ident(data.get('version'),'受控版本')
            wf.require(record['category'] in pf.DRAWING_CARDS,'请选择已发布的受控图纸。')
            _,blob=pf.download(db,user,pid,fid,version,controlled=True)
            blob.close()
            if data.get('remove') is True:
                db.executemany('DELETE FROM wbs_releases WHERE work_id=? AND file_id=? AND version=?',[(i,fid,version) for i in ids])
            else:
                db.executemany('DELETE FROM wbs_links WHERE work_id=? AND file_id=?',[(i,fid) for i in ids])
                db.executemany('INSERT OR REPLACE INTO wbs_releases VALUES (?,?,?)',[(i,fid,version) for i in ids])
        else:
            visible=[f for area in pf.project_frames(db,user,pid) for f in area['files'] if f['id']==fid]
            wf.require(any(f['version']==record['version'] for f in visible),'文件当前版本不可访问。',403)
            if data.get('remove') is True:
                db.executemany('DELETE FROM wbs_links WHERE work_id=? AND file_id=?',[(i,fid) for i in ids])
            else:
                if record['category'] in pf.DRAWING_CARDS:
                    used={g for g, in db.execute('SELECT DISTINCT w.flow_id FROM wbs_links l JOIN wbs_work w ON w.id=l.work_id WHERE file_id=?',(fid,))}
                    wf.require(len(used|flows)==1 and all(owner_for(r,node)==record['owner_id'] for r in rows),'独立流程复用图纸请使用「共用受控图纸」。')
                db.executemany('INSERT OR IGNORE INTO wbs_links VALUES (?,?)',[(i,fid) for i in ids])
    else:
        raise wf.Problem('未知的 WBS 操作。')
    db.execute('DELETE FROM wbs_plans WHERE project_id=? AND NOT EXISTS (SELECT 1 FROM wbs_work WHERE plan_id=wbs_plans.id)',(pid,))
    db.execute('DELETE FROM wbs_flows WHERE project_id=? AND NOT EXISTS (SELECT 1 FROM wbs_work WHERE flow_id=wbs_flows.id)',(pid,))
    touch(db,pid)
    return {'ok':True}


def dispatch_decided(db,item,decision):
    request=item['id']
    if not db.execute('SELECT 1 FROM wbs_work WHERE request_id=? UNION ALL SELECT 1 FROM wbs_phase_assignments WHERE request_id=? LIMIT 1', (request,request)).fetchone():
        return
    matches=[(work,tuple(phase for phase,a in work['phases'].items() if a['request_id']==request))
             for work in work_rows(db,item['project_id'])]
    matches=[(work,phases) for work,phases in matches if phases or work['request_id']==request]
    if matches:
        if decision=='approve':
            for work,phases in matches:
                require_handoff(db,work,tuple(PHASES) if work['request_id']==request else phases,item['assignee_id'])
                if work['request_id']==request:
                    db.execute('DELETE FROM wbs_phase_assignments WHERE work_id=?',(work['id'],))
            db.execute('UPDATE wbs_work SET owner_id=?,request_id=NULL WHERE request_id=?',(item['assignee_id'],request))
            db.execute('UPDATE wbs_phase_assignments SET owner_id=?,request_id=NULL WHERE request_id=?',(item['assignee_id'],request))
        if db.execute('SELECT 1 FROM wbs_default_requests WHERE request_id=?',(item['id'],)).fetchone():
            db.execute('DELETE FROM wbs_default_requests WHERE request_id=?',(item['id'],))
            if decision=='approve':
                db.execute('UPDATE wbs_project_settings SET electrical_owner=? WHERE project_id=?',(item['assignee_id'],item['project_id']))
                for iid, in db.execute('SELECT id FROM wbs_items WHERE project_id=? AND NOT EXISTS (SELECT 1 FROM wbs_work WHERE item_id=wbs_items.id AND trade=?)',(item['project_id'],TRADES[1])).fetchall():
                    new_work(db,item['project_id'],iid,TRADES[1],'')
        touch(db,item['project_id'])


def progress_inputs(db,pid):
    refs={}
    for row in db.execute('''SELECT l.work_id,c.id,c.version,c.category,c.group_id,c.stage,
            EXISTS(SELECT 1 FROM project_file_reviews r WHERE r.file_id=c.id) AS sent,0 AS pinned
            FROM wbs_links l JOIN project_card_versions c ON c.id=l.file_id AND c.version=c.latest
            WHERE c.project_id=?
            UNION ALL SELECT l.work_id,c.id,c.version,c.category,c.group_id,c.stage,1,1
            FROM wbs_releases l JOIN project_card_versions c ON c.id=l.file_id AND c.version=l.version
            WHERE c.project_id=? AND c.stage='completed' ''',(pid,pid)):
        refs.setdefault(row['work_id'],[]).append(row)
    brief=db.execute("SELECT 1 FROM project_files WHERE category='brief' AND project_id=?",(pid,)).fetchone() is not None
    waived={owner for owner, in db.execute('SELECT owner_id FROM project_dfmea_waivers WHERE project_id=?',(pid,))}
    groups={}
    for owner,category,group,default in db.execute('''SELECT g.owner_id,g.category,g.id,d.group_id FROM project_file_groups g
                LEFT JOIN project_drawing_type_defaults d ON d.group_id=g.id WHERE project_id=?''',(pid,)):
        groups.setdefault((owner,category),[]).append((group,default is not None))
    return refs,brief,waived,groups


def work_progress(work,inputs,nodes=pf.CATEGORIES):
    refs,brief,waived,groups=inputs
    parts={}
    for node in nodes:
        owner=owner_for(work,node)
        levels,sent={},set()
        for f in refs.get(work['id'],()):
            if f['category']!=node:
                continue
            group=f['group_id']
            levels[group]=levels.get(group,True) and (node in pf.UPLOAD_ONLY or f['stage']=='completed')
            if f['sent']:
                sent.add(group)
        types={group for group,default in groups.get((owner,node),()) if not default or group in levels}
        parts[node]=pf.milestone_credit(node,levels,types,sent,brief,owner in waived) if owner else 0
    return parts


def preparation_readiness(db,pid,works,inputs=None):
    inputs=progress_inputs(db,pid) if inputs is None else inputs
    return {w['id']:pf.ready(work_progress(w,inputs,pf.PREPARATION)) for w in works}


def split_production_readiness(db,pid,works,legacy_ready,inputs=None):
    split, unsplit = {},set()
    for w in works:
        prep,production=owner_pair(w)
        if not production:
            continue
        if prep==production:
            unsplit.add(production)
        else:
            split.setdefault(production,[]).append(w)
    if not split:
        return {}
    prepared=preparation_readiness(db,pid,[w for group in split.values() for w in group],inputs)
    # Files are uploaded at project level. A split-stage file can only be linked to a ready WBS.
    return {owner:(owner in unsplit and legacy_ready.get(owner,False)) or any(prepared[w['id']] for w in group)
            for owner,group in split.items()}


STEP_STATES=('late','soon','planned','missing')


def flow_summary(works,shown,schedules,inputs,today,detailed=True):
    """Count the design steps of a WBS project in one unit: a flow (WBS rows merged into one flow count once).

    `project` covers every flow, so it is the same for every viewer; `visible` covers the flows whose rows
    this viewer receives in `wbs.rows`. A step is open until its full credit is reached, assigned or not;
    `unassigned` says how many of the open steps have no owner. Open steps split by plan date into late
    (before today), soon (within 7 days), planned and missing (no date).
    """
    soon=(date.fromisoformat(today)+timedelta(days=7)).isoformat()
    def blank():
        return {'flows':0,'rows':0,'steps':0,'open':0,'unassigned':0,
                'phases':{phase:{'open':0,**dict.fromkeys(STEP_STATES,0)} for phase in PHASES}}
    totals={'project':blank(),'visible':blank()}
    flows={}
    for work in works:
        flows.setdefault(work['flow_id'],[]).append(work)
    for rows in flows.values():
        head=rows[0]
        parts=[work_progress(w,inputs) for w in rows]
        plan=schedules.get(head['plan_id'],{})
        seen=sum(w['id'] in shown for w in rows)
        for scope,count in (('project',len(rows)),('visible',seen)):
            if not count: continue
            total=totals[scope]
            total['flows']+=1
            total['rows']+=count
            for node in pf.CATEGORIES:
                total['steps']+=1
                if all(round(p[node],2)>=pf.PROGRESS_WEIGHTS[node]-.01 for p in parts): continue
                due=plan.get(node,{}).get('due_at','')
                state='missing' if not due else 'late' if due<today else 'soon' if due<=soon else 'planned'
                phase=total['phases'][NODE_PHASE[node]]
                total['open']+=1
                phase['open']+=1
                phase[state]+=1
                total['unassigned']+=not owner_for(head,node)
    whole=totals['project']
    return {'unit':'flow','as_of':today,'scope':'project' if totals['visible']['rows']==whole['rows'] else 'viewer',
            'project':whole if detailed else {'flows':whole['flows'],'rows':whole['rows'],'steps':whole['steps']},
            'visible':totals['visible']}


def attach(db,user,projects,boards):
    configured={r['project_id']:r for r in db.execute('SELECT * FROM wbs_project_settings')}
    today=date.today().isoformat()
    for project in projects:
        pid=project['id']
        if pid not in configured or project['review_only']: continue
        all_works=work_rows(db,pid)
        works=all_works
        if not wf.manages(user):
            allowed=wf.subtree_ids(db,user['id']) if user['role']=='lead' and project['phase_manager'] else {user['id']}
            see_unassigned=user['role']=='lead' and project['phase_manager']
            works=[r for r in works if any(o in allowed or (o is None and see_unassigned) for o in owner_pair(r))]
        if not all_works: continue
        inputs=progress_inputs(db,pid)
        schedules=project_schedules(db,pid)
        # Every viewer of a WBS project learns that it is counted by flow and how much of it they are shown,
        # even when none of its rows are theirs; without this the front end fell back to counting designers.
        project['wbs_summary']=flow_summary(all_works,{w['id'] for w in works},schedules,inputs,today,
                                            wf.manages(user) or bool(project['phase_manager']))
        if not works: continue
        visible={(f['id'],f['version']) for area in boards.get(pid,[]) for f in area['files']}
        legacy_ready={int(owner):ready for owner,ready in project['production_ready'].items()}
        project['production_ready'].update({str(owner):ready for owner,ready in split_production_readiness(db,pid,all_works,legacy_ready,inputs).items()})
        released={}
        for row in db.execute(f'''{pf.MY_SIGNOFFS} SELECT l.work_id,c.id,c.version,c.category,c.group_id,c.stage,c.filename,
                 1 AS sent,({pf.VISIBLE}) AS visible,{pf.RELEASES} AS prior FROM wbs_releases l
                 JOIN project_card_versions c ON c.id=l.file_id AND c.version=l.version WHERE c.project_id=:pid''',
                 {**pf.visibility(user),'pid':pid}):
            if row['stage']=='completed': released.setdefault(row['work_id'],[]).append(row)
        catalog=[]
        for f in db.execute(f'''{pf.MY_SIGNOFFS} SELECT c.id,c.version,c.filename,c.category,{pf.RELEASES} AS prior
                     FROM project_card_versions c WHERE c.project_id=:pid AND c.category IN ('interface','drawings')
                     AND c.stage='completed' AND c.drawing_id IS NOT NULL AND {pf.VISIBLE} ORDER BY c.id,c.version DESC''',
                     {**pf.visibility(user),'pid':pid}):
            catalog.append(dict(id=f['id'],version=f['version'],filename=f['filename'],category=f['category'],edition=pf.label(f['version'],'completed',f['prior'])))
        for w in works:
            w['files']=[f['id'] for f in inputs[0].get(w['id'],[]) if not f['pinned'] and (f['id'],f['version']) in visible]
            pins=released.get(w['id'],[])
            w['releases']=[dict(id=f['id'],version=f['version'],category=f['category'],filename=f['filename'],edition=pf.label(f['version'],'completed',f['prior'])) for f in pins if f['visible']]
            parts=work_progress(w,inputs)
            w['parts']={node:round(value,2) for node,value in parts.items()}
            w['progress']=round(sum(parts.values()),2)
        project['wbs']={'rows':works,'controlled':catalog,'plans':{p:schedules.get(p,{}) for p in {w['plan_id'] for w in works}},
                        'revision':configured[pid]['revision'],'default_owner':configured[pid]['electrical_owner'] if wf.manages(user) else None}
