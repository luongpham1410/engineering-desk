"""Versioned design files belonging to one assignee within one dispatched project."""
import json
from datetime import date, timedelta
from pathlib import Path
from pathlib import PurePath
from shutil import copyfileobj
import tempfile

import workflow as wf


PREPARATION = ('brief','dfmea','cost','longlead','interface')
PRODUCTION = ('purchase','drawings','bom','output')
CATEGORIES = PREPARATION + PRODUCTION
PROGRESS_WEIGHTS = dict(zip(CATEGORIES,(6,6,6,6,16,9,36,9,6)))
DRAWING_CARDS = ('interface','drawings')
PREPARATION_TOTAL = 'preparation_total'
PRODUCTION_TOTAL = 'production_total'
PREPARATION_DUE_OFFSETS = {'brief':3,'dfmea':5,'cost':7,'longlead':5}
PRODUCTION_END_OFFSETS = {'drawings':0,'bom':-2,'output':0}
PURCHASE_DUE_OFFSET = 5
UPLOAD_ONLY = ('brief','dfmea','cost')
EXTENSIONS = wf.FILE_TYPES | {'.xls', '.xlsx', '.xlsm', '.csv', '.doc', '.docx', '.txt',
                             '.jpg', '.jpeg', '.png'}
PREVIEW_EXTENSIONS = {'.pdf', '.dwg', '.doc', '.docx', '.xls', '.xlsx', '.xlsm',
                      '.csv', '.txt', '.jpg', '.jpeg', '.png'}


# Apply the same version-level rule to listings, version history and binary downloads.
MY_SIGNOFFS = 'WITH my_signoffs AS (SELECT * FROM project_card_signoffs WHERE member_id=:uid)'
REVIEWED = "(c.stage<>'draft' AND (c.id,c.version) IN (SELECT file_id,version FROM my_signoffs))"
REVIEWED_DESIGNER = '(c.project_id,c.owner_id) IN (SELECT project_id,owner_id FROM my_signoffs)'
UPCOMING_REVIEW = "(c.stage='checking' AND c.reviewer_id=:uid)"
ARCHIVIST = "(c.stage='completed' AND EXISTS (SELECT 1 FROM drawings a WHERE a.id=c.drawing_id AND a.stamper_id=:uid))"
PROJECT_ARCHIVIST = "(c.stage='completed' AND EXISTS (SELECT 1 FROM projects p WHERE p.id=c.project_id AND p.stamper_id=:uid))"
RELATED_PROJECT = "EXISTS (SELECT 1 FROM projects p WHERE p.id=c.project_id AND :uid IN (p.created_by,p.reviewer_id,p.approver_id,p.stamper_id))"
RELATED_TASK = "EXISTS (SELECT 1 FROM tasks t WHERE t.project_id=c.project_id AND :uid IN (t.assignee_id,t.created_by))"
PARTICIPANT_SCOPE = wf.project_scope_sql({'role':'member'},card_access=True)
MANAGED = f"(:mgr=2 OR (:mgr=1 AND ({RELATED_TASK} OR EXISTS (SELECT 1 FROM projects p WHERE p.id=c.project_id AND p.created_by=:uid))))"
VISIBLE = f'''(c.owner_id=:uid OR c.handler_id=:uid OR {UPCOMING_REVIEW} OR {REVIEWED} OR {ARCHIVIST}
              OR (c.category='brief' AND c.project_id IN ({PARTICIPANT_SCOPE}))
              OR ({MANAGED} AND (c.category IN ('brief','cost','dfmea') OR (c.category<>'input' AND c.stage<>'draft')))
              OR {PROJECT_ARCHIVIST} OR (c.stage='completed' AND ({REVIEWED_DESIGNER} OR {RELATED_TASK} OR {RELATED_PROJECT})))'''
FIELDS = 'c.id,c.project_id,c.owner_id,c.category,c.group_id,c.version,c.filename,c.size,c.uploaded_at,c.submitted_at,c.activity_at,c.stage,c.handler_id,c.checker_id,c.reviewer_id,c.approver_id,c.drawing_id,c.drawing_version,c.note'
# Raw per-stage review columns; stage_notes() turns them into the `stage_notes` list of a card row.
STAGE_NOTE_FIELDS = 'c.checker_note,c.reviewer_note,c.approver_note,c.checked_at,c.reviewed_at,c.approved_at,c.decided_at'
STAGE_NOTES = (('checking','checker_id','checker_note','checked_at'),('reviewing','reviewer_id','reviewer_note','reviewed_at'),
               ('approving','approver_id','approver_note','approved_at'))
RELEASES = "(SELECT COUNT(*) FROM project_card_versions old WHERE old.id=c.id AND old.version<c.version AND old.stage='completed')"


def label(version,stage,prior):
    return f'V1.{prior}' if stage=='completed' else f'V0.{version:02d}'


def stage_notes(row):
    """Move the raw review columns of a card row into `stage_notes`: one entry per stage that has decided.

    Each entry is {stage, member_id, decision, note, at} in route order. A stage that approved has its own
    time; the stage that returned the file has none, so it takes the time of the decision. `note` on the row
    is unchanged: the latest note, as before.
    """
    decided=row.pop('decided_at')
    notes=[]
    for stage,person,column,stamp in STAGE_NOTES:
        note,at=row.pop(column),row.pop(stamp)
        if note is not None:
            notes.append({'stage':stage,'member_id':row[person],'decision':'approve' if at else 'return',
                          'note':note,'at':at or decided})
    row['stage_notes']=notes
    return row


def page_edition(row,releasing=False):
    stage='completed' if releasing else row['stage']
    edition=label(row['version'],stage,row['prior'])
    result={'label':edition}
    if row['manifest']:
        pages=json.loads(row['manifest'])['pages']
        result['pages']=[{'label':label(p.get('draft_version',row['version']),'draft',0) if stage!='completed' and (p['changed'] or not row['prior']) else f"V1.{p['minor']}",
                          'changed':p['changed'],'code':p['code']} for p in pages]
    return result


def card_edition(db,file_id,version):
    row=db.execute(f'''SELECT c.version,c.stage,{RELEASES} AS prior,p.manifest FROM project_card_versions c
        LEFT JOIN project_page_changes p ON p.file_id=c.id AND p.version=c.version
        WHERE c.id=? AND c.version=?''',(file_id,version)).fetchone()
    return page_edition(row)


def add_list_editions(db,drawings):
    by_id={d['id']:d for d in drawings}
    ids=list(by_id)
    for start in range(0,len(ids),400):
        batch=ids[start:start+400]
        for row in db.execute(f'''SELECT c.drawing_id,c.drawing_version,c.version,c.stage,{RELEASES} AS prior
            FROM project_card_versions c WHERE c.drawing_id IN ({','.join('?' for _ in batch)})''',batch):
            d=by_id[row['drawing_id']]
            if d['version']==row['drawing_version']:
                d['edition']=label(row['version'],row['stage'],row['prior'])


def drawing_edition(db,drawing,version,releasing=False):
    row=db.execute(f'''SELECT c.version,c.stage,{RELEASES} AS prior,p.manifest FROM project_card_versions c
        LEFT JOIN project_page_changes p ON p.file_id=c.id AND p.version=c.version
        WHERE c.drawing_id=? AND c.drawing_version=?''',(drawing,version)).fetchone()
    if not row:
        legacy=db.execute('''SELECT d.version,d.status,d.stamp_provider,s.status AS package_status,d.set_id,
            (SELECT COUNT(DISTINCT e.version) FROM drawing_events e WHERE e.drawing_id=d.id AND e.action='stamped' AND e.version<?) AS prior
            FROM drawings d LEFT JOIN drawing_sets s ON s.id=d.set_id WHERE d.id=?''',(version,drawing)).fetchone()
        if not legacy:return None
        closed=releasing or (legacy['version']==version and legacy['status']=='stamped' and legacy['stamp_provider']=='controlled'
                            and (legacy['set_id'] is None or legacy['package_status']=='stamped'))
        return {'label':label(version,'completed' if closed else 'draft',legacy['prior'])}
    return page_edition(row,releasing)


def visibility(user):
    return {'uid':user['id'],'mgr':2 if user['role']=='owner' else int(user['role'] in ('admin','lead'))}


def milestone_credit(category, levels, required_types, sent, brief, waived):
    if category=='brief':
        ratio=brief
    elif category=='dfmea' and waived:
        ratio=1
    elif category in PREPARATION:
        if required_types.intersection(levels):
            ratio=sum(bool(levels.get(g)) for g in required_types)/len(required_types)
            if levels.get(None) is False: ratio=0
        else:
            ratio=bool(levels) and all(levels.values())
    else:
        ratio=len(required_types & sent)/len(required_types) if required_types else bool(sent)
    return PROGRESS_WEIGHTS[category]*ratio


def milestones(db, ids):
    slots=','.join('?' for _ in ids)
    owners={(p,o):{} for p,o in db.execute(f'SELECT DISTINCT project_id,assignee_id FROM tasks WHERE project_id IN ({slots})',ids)}
    groups={}
    for p,o,c,g in db.execute(f'SELECT project_id,owner_id,category,id FROM project_file_groups WHERE project_id IN ({slots})',ids):
        groups.setdefault((p,o,c),set()).add(g)
    default_groups={g for g, in db.execute(
        f'''SELECT d.group_id FROM project_drawing_type_defaults d
            JOIN project_file_groups g ON g.id=d.group_id WHERE g.project_id IN ({slots})''',ids
    )}
    waived=set(map(tuple,db.execute(f'SELECT project_id,owner_id FROM project_dfmea_waivers WHERE project_id IN ({slots})',ids)))
    shared=set()
    submitted={}
    deliveries={}
    for p,o,c,g,stage,sent in db.execute(f'''SELECT c.project_id,c.owner_id,c.category,c.group_id,c.stage,
        EXISTS(SELECT 1 FROM project_file_reviews r WHERE r.file_id=c.id)
        FROM project_card_versions c WHERE c.project_id IN ({slots}) AND c.version=c.latest''',ids):
        if c=='brief':
            shared.add(p)
        if sent:
            submitted.setdefault((p,o,c),set()).add(g)
        levels=deliveries.setdefault((p,o,c),{})
        levels[g]=levels.get(g,True) and (c in UPLOAD_ONLY or stage=='completed')
    for (p,o),parts in owners.items():
        for c,weight in PROGRESS_WEIGHTS.items():
            levels=deliveries.get((p,o,c),{})
            types=groups.get((p,o,c),set())
            required_types=types-{g for g in types if g in default_groups and g not in levels}
            parts[c]=milestone_credit(c,levels,required_types,submitted.get((p,o,c),set()),p in shared,(p,o) in waived)
    return owners,waived


def ready(parts):
    return all(parts.get(c)==PROGRESS_WEIGHTS[c] for c in PREPARATION)


def check_production(db,project,owner,category):
    if category in PRODUCTION:
        import wbs
        owners,_=milestones(db,[project])
        legacy_ready=ready(owners.get((project,owner),{}))
        works=[w for w in wbs.work_rows(db,project) if wbs.owner_for(w,category)==owner]
        readiness=wbs.split_production_readiness(db,project,works,{owner:legacy_ready})
        if owner in readiness:
            wf.require(readiness[owner],'请先完成所负责 WBS 的五项设计准备，再进入设计生产。',409)
        else:
            wf.require(legacy_ready,'请先完成本人的五项设计准备，再进入设计生产。',409)


def set_dfmea(db,user,project,data):
    require_writer(db,user,project,user['id'])
    skip=data.get('skip')
    wf.require(type(skip) is bool,'请确认 DFMEA 是否为非必要流程。')
    if skip:
        db.execute('INSERT OR IGNORE INTO project_dfmea_waivers VALUES (?,?,?)',(project,user['id'],wf.now()))
    else:
        db.execute('DELETE FROM project_dfmea_waivers WHERE project_id=? AND owner_id=?',(project,user['id']))
    return {'skipped':skip}


def apply_project_progress(db, projects, designer_id=None):
    for start in range(0,len(projects),400):
        batch = projects[start:start+400]
        ids = [p['id'] for p in batch]
        values,waived=milestones(db,ids)
        for project in batch:
            pid=project['id']
            owners={o:parts for (p,o),parts in values.items() if p==pid}
            personal = designer_id in owners
            selected = [owners[designer_id]] if personal else list(owners.values())
            parts={c:sum(row[c] for row in selected)/len(selected) if selected else 0 for c in CATEGORIES}
            project['progress_parts'] = {k:round(v,2) for k,v in parts.items()}
            project['progress'] = round(sum(parts.values()),2)
            project['progress_basis'] = 'designer' if personal else 'team'
            project['assignee_progress'] = {str(o):round(sum(row.values()),2) for o,row in owners.items()}
            project['production_ready'] = {str(o):ready(row) for o,row in owners.items()}
            project['dfmea_skipped'] = [o for p,o in waived if p==pid]
            selected_owners = ({designer_id:owners[designer_id]} if designer_id in owners else {}) if designer_id is not None else owners
            project['assignee_progress_parts'] = {
                str(o):{c:round(v,2) for c,v in row.items()} for o,row in selected_owners.items()
            }


def load_step_schedules(db, user, projects):
    for start in range(0,len(projects),400):
        batch = {p['id']:p for p in projects[start:start+400]}
        for p in batch.values():
            p['can_edit_schedule'] = user['role']=='owner' and p['status']!='closed' and not p['review_only']
            p['step_schedules'] = {}
            p['drawing_groups'] = {}
        slots = ','.join('?' for _ in batch)
        assigned = {pid:{int(owner) for owner in p['assignee_progress_parts']} for pid,p in batch.items()}
        for row in wf.rows(db,f'''SELECT id,project_id,owner_id,category,name FROM project_file_groups
                WHERE project_id IN ({slots}) ORDER BY id''',tuple(batch)):
            pid,owner=row['project_id'],row['owner_id']
            if owner in assigned.get(pid,set()):
                p=batch[pid]
                p['drawing_groups'].setdefault(str(owner),[]).append(row)
        for row in wf.rows(db,f'''SELECT project_id,owner_id,category,start_at,due_at,revision
                FROM project_step_schedules WHERE project_id IN ({slots})''',tuple(batch)):
            p = batch[row.pop('project_id')]
            owner = row.pop('owner_id')
            if p['review_only'] or (not p['phase_manager'] and owner!=user['id']):
                continue
            if str(owner) in p['assignee_progress_parts']:
                category = row.pop('category')
                if category.startswith('drawing_group_'):
                    group_id=category.removeprefix('drawing_group_')
                    if not group_id.isascii() or not group_id.isdecimal() or not any(
                        str(group['id'])==group_id for group in p['drawing_groups'].get(str(owner),[])
                    ):
                        continue
                p['step_schedules'].setdefault(str(owner),{})[category] = row


def _schedule_record(db, project, owner, category):
    stored=db.execute('''SELECT start_at,due_at,revision FROM project_step_schedules
                         WHERE project_id=? AND owner_id=? AND category=?''',(project,owner,category)).fetchone()
    return dict(stored) if stored else {'start_at':'','due_at':'','revision':0}


def _save_schedule(db, project, owner, category, schedule):
    db.execute('''INSERT INTO project_step_schedules(project_id,owner_id,category,start_at,due_at,revision)
                  VALUES (?,?,?,?,?,?) ON CONFLICT(project_id,owner_id,category) DO UPDATE SET
                  start_at=excluded.start_at,due_at=excluded.due_at,revision=excluded.revision''',
               (project,owner,category,schedule['start_at'],schedule['due_at'],schedule['revision']))


def _date_value(value):
    if not value:
        return True
    try:
        return len(value)==10 and date.fromisoformat(value).isoformat()==value
    except ValueError:
        return False


def add_workdays(value, days):
    """Move an ISO date by working days (Monday to Friday; there is no holiday calendar). Zero days keeps the date."""
    day = date.fromisoformat(value)
    step = timedelta(days=1 if days > 0 else -1)
    for _ in range(abs(days)):
        day += step
        while day.weekday() >= 5:
            day += step
    return day.isoformat()


def step_due(base, days, start='', end=''):
    """Due date a phase total gives one step: working days from base, never outside the phase.

    A non-zero offset always lands on a weekday. The result is a Saturday or Sunday only when it
    equals a phase boundary that a person entered on a weekend (zero offset, or clamped to it).
    """
    if not base:
        return ''
    try:
        due = add_workdays(base, days)
    except OverflowError as exc:
        raise wf.Problem('主时间产生的节点日期超出有效范围。') from exc
    if end and due > end:
        due = end
    if start and due < start:
        due = start
    return due


def phase_step_dates(total, start, end):
    """Start and due date of every step under a phase total, shared by designer schedules and WBS plans."""
    if total == PREPARATION_TOTAL:
        return {step: (start, end if step=='interface' else step_due(start,PREPARATION_DUE_OFFSETS[step],start,end))
                for step in PREPARATION}
    return {step: (start, step_due(start,PURCHASE_DUE_OFFSET,start,end) if step=='purchase'
                   else step_due(end,PRODUCTION_END_OFFSETS[step],start,end))
            for step in PRODUCTION}


def save_step_date(db, user, project, owner, category, data):
    wf.require(user and user['active'] and user['role']=='owner','仅超级管理员可更改计划日期。',403)
    wf.open_project(db,project)
    group_id=None
    if category.startswith('drawing_group_'):
        value=category.removeprefix('drawing_group_')
        wf.require(value.isascii() and value.isdecimal() and int(value)>0,'图纸类型排期不存在。',404)
        group_id=int(value)
        wf.require(db.execute('SELECT 1 FROM project_file_groups WHERE id=? AND project_id=? AND owner_id=?',
                              (group_id,project,owner)).fetchone(),'图纸类型不存在或已删除。',404)
    else:
        wf.require(category in (*CATEGORIES,PREPARATION_TOTAL,PRODUCTION_TOTAL),'计划步骤不存在。',404)
    assigned = db.execute('SELECT 1 FROM tasks WHERE project_id=? AND assignee_id=? LIMIT 1',(project,owner)).fetchone()
    wf.require(assigned,'该项目没有此设计人员的计划。',404)
    field, value, revision = data.get('field'), data.get('value'), data.get('revision')
    wf.require(field in ('start_at','due_at') and isinstance(value,str),'请选择有效的计划日期。')
    wf.require(type(revision) is int and revision>=0,'缺少有效的排期版本，请刷新后再试。')
    wf.require(_date_value(value),'请填写有效的计划日期（年-月-日）。')
    key = (project,owner,category)
    schedule = _schedule_record(db,*key)
    if value==schedule[field]:
        return schedule
    wf.require(revision==schedule['revision'],'这一步的计划已更新，请核对最新日期后再改。',409)
    schedule[field] = value
    start, end = schedule['start_at'], schedule['due_at']
    wf.require(not start or not end or start<=end,'计划完成日期不能早于计划开始日期。')
    schedule['revision'] += 1
    _save_schedule(db,project,owner,category,schedule)
    if category in (PREPARATION_TOTAL,PRODUCTION_TOTAL):
        propagated={}
        for step,(child_start,child_due) in phase_step_dates(category,start,end).items():
            child=_schedule_record(db,project,owner,step)
            if (child['start_at'],child['due_at'])!=(child_start,child_due):
                child.update(start_at=child_start,due_at=child_due,revision=child['revision']+1)
                _save_schedule(db,project,owner,step,child)
            propagated[step]=child
        schedule['steps']=propagated
    return schedule


def boards(db, user, projects):
    if not projects:
        return {}
    uid = user['id']
    projects = {p['id']:p for p in projects}
    frames = {pid:{} for pid in projects}
    assigned = {pid for pid, in db.execute('SELECT DISTINCT project_id FROM tasks WHERE assignee_id=?',(uid,))}
    managed_owners={}

    def frame(pid, owner):
        people = frames[pid]
        if owner not in people:
            people[owner] = dict(owner=owner, editable=owner==uid and pid in assigned and projects[pid]['status']!='closed',groups=[],files=[])
        return people[owner]

    for pid in assigned.intersection(projects):
        frame(pid,uid)
    for pid,p in projects.items():
        managed=user['role']=='owner'
        if managed:
            owners={owner for owner, in db.execute('SELECT DISTINCT assignee_id FROM tasks WHERE project_id=?',(pid,))}
            managed_owners[pid]=owners
            for owner in owners:
                frame(pid,owner)
    slots=','.join('?' for _ in projects)
    for g in wf.rows(db,f'SELECT id,name,project_id,owner_id,category FROM project_file_groups WHERE project_id IN ({slots}) ORDER BY id',tuple(projects)):
        pid,owner=g.pop('project_id'),g['owner_id']
        if owner!=uid and owner not in managed_owners.get(pid,set()):
            continue
        g.pop('owner_id')
        frame(pid,owner)['groups'].append(g)
    scope = 'c.project_id=:pid' if len(projects)==1 else f'c.project_id IN ({wf.project_scope_sql(user,card_access=True)})'
    entries = db.execute(f'''{MY_SIGNOFFS} SELECT {FIELDS},{STAGE_NOTE_FIELDS}, c.latest=c.version AS is_latest, g.name AS group_name,
        {RELEASES} AS prior,({ARCHIVIST} OR {PROJECT_ARCHIVIST}) AS archived,{REVIEWED} AS reviewed_by_me,
        ({REVIEWED_DESIGNER} OR {UPCOMING_REVIEW}) AS review_frame
        FROM project_card_versions c LEFT JOIN project_file_groups g ON c.group_id=g.id
        WHERE {scope} AND {VISIBLE} AND (c.owner_id<>:uid OR c.latest=c.version OR c.handler_id IS NOT NULL)
        ORDER BY c.project_id,c.owner_id,c.id DESC,c.version DESC''',
        {**visibility(user),'pid':next(iter(projects))})
    seen = set()
    group_ids = set()
    for entry in entries:
        row = stage_notes(dict(entry))
        pid, owner = row['project_id'],row['owner_id']
        if pid not in projects:
            continue
        latest = row.pop('is_latest')
        prior=row.pop('prior')
        row['edition']=label(row['version'],row['stage'],prior)
        row['can_patch']=bool(latest and owner==uid and row['category'] in DRAWING_CARDS and PurePath(row['filename']).suffix.lower() in ('.pdf','.dwg') and row['stage'] in ('completed','draft','returned'))
        group_name = row.pop('group_name')
        area = frame(pid,owner)
        if row.pop('review_frame'):
            area['review_frame']=True
        if row.pop('archived'):
            area['archive']=True
        key = (row['id'], 'pending' if row['handler_id'] else 'visible')
        if owner!=uid and row['stage']=='completed':
            key = (row['id'],'completed')
        if key in seen and not row['reviewed_by_me']:
            continue
        seen.add(key)
        row['name'] = row['filename']
        row['can_revise'] = bool(latest and (area['editable'] or (row['category']=='brief' and projects[pid].get('can_share_brief'))))
        area['files'].append(row)
        if owner!=uid and row['group_id'] and row['group_id'] not in group_ids:
            area['groups'].append({'id':row['group_id'],'name':group_name,'category':row['category']})
            group_ids.add(row['group_id'])
    # Older drawings may have been issued directly, before project file cards existed.
    legacy=db.execute('''SELECT d.id,d.author_id,d.project_id,d.version,v.filename FROM drawings d
        JOIN drawing_versions v ON v.drawing_id=d.id AND v.version=d.version
        LEFT JOIN drawing_sets s ON s.id=d.set_id
        WHERE d.stamper_id=? AND d.status='stamped' AND d.stamp_provider='controlled' AND d.stamped_pdf IS NOT NULL
        AND (d.set_id IS NULL OR s.status='stamped') AND NOT EXISTS
        (SELECT 1 FROM project_file_reviews r WHERE r.drawing_id=d.id) ORDER BY d.id DESC''',(uid,))
    for d in legacy:
        if d['project_id'] not in projects:continue
        area=frame(d['project_id'],d['author_id'])
        area['archive']=True
        area['files'].append(dict(legacy=True,id=-d['id'],drawing_id=d['id'],drawing_version=d['version'],
            owner_id=d['author_id'],project_id=d['project_id'],filename=d['filename'],stage='completed',edition=drawing_edition(db,d['id'],d['version'])['label'],
            category='drawings',group_id=None,handler_id=None,version=d['version'],can_revise=False))
    return {pid:list(people.values()) for pid,people in frames.items()}


def project_frames(db,user,project):
    wf.require(wf.can_view_project(db,user,project,card_access=True),'项目不存在或不可访问。',404)
    record=dict(wf.one(db,'projects',project))
    record['can_share_brief']=record['status']!='closed' and brief_participant(db,user,project)
    return boards(db,user,[record])[project]


def visible_owners(db,frames):
    return [dict(db.execute('SELECT id,name,team FROM members WHERE id=?',(area['owner'],)).fetchone()) for area in frames]


def owners(db, user, project):
    frames=project_frames(db,user,project)
    return visible_owners(db,[area for area in frames if area['files'] or area['owner']==user['id']])


def require_writer(db, user, project, owner):
    wf.require(user['id']==owner,'仅派发到的本人可维护此文件区。',403)
    wf.require(db.execute('SELECT 1 FROM tasks WHERE project_id=? AND assignee_id=? LIMIT 1',(project,owner)).fetchone(),'人员文件区不存在或不可访问。',404)
    wf.open_project(db,project)


def brief_participant(db,user,project):
    return bool(db.execute(f'SELECT :pid IN ({PARTICIPANT_SCOPE})',{'uid':user['id'],'pid':project}).fetchone()[0])


def require_upload(db,user,project,owner,category,file_id):
    if category=='brief':
        wf.open_project(db,project)
        wf.require(brief_participant(db,user,project) and (file_id is not None or owner==user['id']),
                   '仅项目参与人可以维护项目交底。',403)
    else:
        require_writer(db,user,project,owner)
        check_production(db,project,owner,category)


def overview(db, user, project, selected):
    frames = project_frames(db,user,project)
    area = frames[0] if frames else dict(owner=None,editable=False,groups=[],files=[])
    if selected is not None:
        owner = wf.ident(selected,'设计人员')
        area = next((f for f in frames if f['owner']==owner),None)
        wf.require(area,'人员文件区不存在或不可访问。',404)
    return dict(**area,owners=visible_owners(db,frames),extensions=sorted(EXTENSIONS))


def create_group(db, user, project, data):
    owner = wf.ident(data.get('owner'),'设计人员')
    require_writer(db,user,project,owner)
    category=data.get('category','drawings')
    wf.require(category in DRAWING_CARDS,'请选择图纸卡片。')
    check_production(db,project,owner,category)
    name = wf.text(data,'name','图纸类型',60,True)
    wf.require(name!='未分类' and not any(ord(c)<32 for c in name),'请使用其他图纸类型名称。')
    wf.require(not db.execute('SELECT 1 FROM project_file_groups WHERE project_id=? AND owner_id=? AND category=? AND name=?',
                              (project,owner,category,name)).fetchone(), '此图纸类型已存在。',409)
    return db.execute('INSERT INTO project_file_groups(project_id,owner_id,category,name) VALUES (?,?,?,?)',(project,owner,category,name)).lastrowid


def delete_group(db, user, project, group_id, owner):
    require_writer(db,user,project,owner)
    group=db.execute('SELECT id,category FROM project_file_groups WHERE id=? AND project_id=? AND owner_id=?',
                     (group_id,project,owner)).fetchone()
    wf.require(group,'图纸类型不存在或不属于当前文件区。',404)
    wf.require(not db.execute('SELECT 1 FROM project_files WHERE project_id=? AND owner_id=? AND group_id=? LIMIT 1',
                              (project,owner,group_id)).fetchone(),'该类型已有文件，请先处理文件后再删除。',409)
    db.execute('DELETE FROM project_step_schedules WHERE project_id=? AND owner_id=? AND category=?',
               (project,owner,f'drawing_group_{group_id}'))
    db.execute('DELETE FROM project_file_groups WHERE id=?',(group_id,))
    return {'ok':True}


def save(db, user, project, owner, category, group, file_id, expected, filename, source):
    require_upload(db,user,project,owner,category,file_id)
    wf.require(category in CATEGORIES or (category=='input' and file_id is not None),'请选择有效的项目文件卡片。')
    if group is not None:
        wf.require(category in DRAWING_CARDS and db.execute(
            'SELECT 1 FROM project_file_groups WHERE project_id=? AND owner_id=? AND id=? AND category=?',(project,owner,group,category)).fetchone(),
            '图纸类型不存在或不属于当前文件区。',404)
    filename = wf.clean_upload_name(filename)
    wf.require(PurePath(filename).suffix.lower() in EXTENSIONS,'不支持此文件格式。',415)
    size = source.stat().st_size
    wf.require(0<size<=wf.MAX_FILE,'文件为空或超出单文件大小限制。',413)
    if file_id is None:
        wf.require(expected==0,'请刷新卡片后重新上传。',409)
        duplicate = db.execute("SELECT id FROM project_files WHERE project_id=? AND (owner_id=? OR category='brief') AND category=? AND group_id IS ? AND name=?",
                               (project,owner,category,group,filename)).fetchone()
        wf.require(not duplicate,'此卡片已存在同名文件，请在原文件上选择「升版」。',409)
        version = 1
        file_id = db.execute('''INSERT INTO project_files(id,project_id,owner_id,category,group_id,name,version)
            VALUES (1+MAX(COALESCE((SELECT MAX(id) FROM project_files),0),
                          COALESCE((SELECT MAX(file_id) FROM project_file_retired_ids),0)),?,?,?,?,?,1)''',
            (project,owner,category,group,filename)).lastrowid
    else:
        row = db.execute('SELECT * FROM project_files WHERE project_id=? AND owner_id=? AND category=? AND group_id IS ? AND id=?',
                         (project,owner,category,group,file_id)).fetchone()
        wf.require(row,'文件不存在或不属于当前卡片。',404)
        wf.require(row['version']==expected,'文件已升版，请刷新后核对最新版本。',409)
        retired = db.execute('SELECT highest_version FROM project_file_retired_ids WHERE file_id=?',(file_id,)).fetchone()
        version = max(expected,retired[0] if retired else 0)+1
        db.execute('UPDATE project_files SET version=? WHERE id=?',(version,file_id))
    row_id = db.execute('''INSERT INTO project_file_versions(file_id,version,filename,size,contents,uploaded_by,uploaded_at)
                           VALUES (?,?,?,?,zeroblob(?),?,?)''',(file_id,version,filename,size,size,user['id'],wf.now())).lastrowid
    with source.open('rb') as handle, db.blobopen('project_file_versions','contents',row_id) as blob:
        copyfileobj(handle,blob,256*1024)
        wf.require(blob.tell()==size,'文件写入不完整，请重新上传。',409)
    return dict(id=file_id,version=version)


def delete_draft(db,user,project,file_id,version):
    require_writer(db,user,project,user['id'])
    row = db.execute('''SELECT r.file_id AS submitted FROM project_files f
        JOIN project_file_versions v ON v.file_id=f.id
        LEFT JOIN project_file_reviews r ON r.file_id=v.file_id AND r.version=v.version
        WHERE f.project_id=? AND f.owner_id=? AND v.file_id=? AND v.version=?''',
        (project,user['id'],file_id,version)).fetchone()
    wf.require(row,'文件版本不存在或不可访问。',404)
    wf.require(row['submitted'] is None,'这个版本已发起流程，不能删除。',409)
    db.execute('''INSERT INTO project_file_retired_ids(file_id,highest_version) VALUES (?,?)
        ON CONFLICT(file_id) DO UPDATE SET highest_version=MAX(highest_version,excluded.highest_version)''',(file_id,version))
    db.execute('DELETE FROM project_file_versions WHERE file_id=? AND version=?',(file_id,version))
    remaining = db.execute('SELECT MAX(version) FROM project_file_versions WHERE file_id=?',(file_id,)).fetchone()[0]
    if remaining is None:
        db.execute('DELETE FROM project_files WHERE id=?',(file_id,))
    else:
        db.execute('UPDATE project_files SET version=? WHERE id=?',(remaining,file_id))
    return {'current_version':remaining}


def history(db, user, project, file_id):
    versions = wf.rows(db,f'''{MY_SIGNOFFS} SELECT {FIELDS},{STAGE_NOTE_FIELDS},m.name AS uploader,{RELEASES} AS prior,p.base_version,p.source_name,p.manifest
        FROM project_card_versions c JOIN project_file_versions v ON v.file_id=c.id AND v.version=c.version
        JOIN members m ON m.id=v.uploaded_by LEFT JOIN project_page_changes p ON p.file_id=c.id AND p.version=c.version
        WHERE c.project_id=:pid AND c.id=:fid AND {VISIBLE} ORDER BY c.version DESC''',{**visibility(user),'pid':project,'fid':file_id})
    wf.require(versions and wf.can_view_project(db,user,project,card_access=True),'文件不存在或不可访问。',404)
    for v in versions:
        stage_notes(v)
        prior=v.pop('prior')
        v['edition']=label(v['version'],v['stage'],prior)
        manifest=v.pop('manifest')
        if manifest:
            v['changes']=json.loads(manifest)['operations']
    return versions


def partial_base(db,user,project,file_id,expected):
    require_writer(db,user,project,user['id'])
    row=db.execute(f'''SELECT c.*, {RELEASES} AS prior,p.manifest FROM project_card_versions c
        LEFT JOIN project_page_changes p ON p.file_id=c.id AND p.version=c.version
        WHERE c.id=? AND c.project_id=? AND c.category IN ('drawings','interface') AND c.latest=c.version''',
        (file_id,project)).fetchone()
    wf.require(row,'图册不存在。',404)
    wf.require(row['owner_id']==user['id'],'仅文件所属设计人员可上传变更页。',403)
    check_production(db,project,user['id'],row['category'])
    wf.require(row['version']==expected,'图册已更新，请重新选择当前版本。',409)
    wf.require(row['stage'] in ('completed','returned','draft') and PurePath(row['filename']).suffix.lower() in ('.pdf','.dwg'),
               '请选择 PDF 或 DWG 图册的草稿、退回或已闭环版本。',409)
    wf.require(not db.execute('SELECT 1 FROM project_card_versions WHERE id=? AND handler_id IS NOT NULL',(file_id,)).fetchone(),
               '图册正在流转，请等待本次处理完成。',409)
    return dict(row)


def partial_upload(location,user,project,file_id,expected,filename,source,targets=None,automatic=False):
    import converter
    filename=wf.clean_upload_name(filename)
    suffix=PurePath(filename).suffix.lower()
    wf.require(suffix in ('.pdf','.dwg'),'变更页支持 PDF 和 DWG。',415)
    with tempfile.TemporaryDirectory(dir=source.parent) as directory:
        folder=Path(directory)
        original=folder/'base.pdf'
        with wf.database(location) as db:
            baseline=partial_base(db,user,project,file_id,expected)
            if baseline['filename'].lower().endswith('.pdf'):
                _,blob=download(db,user,project,file_id,expected)
            else:
                stored=db.execute('SELECT id FROM drawing_versions WHERE drawing_id=? AND version=? AND pdf IS NOT NULL',
                                  (baseline['drawing_id'],baseline['drawing_version'])).fetchone()
                if stored:
                    blob=db.blobopen('drawing_versions','pdf',stored[0],readonly=True)
                else:
                    original=folder/'base.dwg'
                    _,blob=download(db,user,project,file_id,expected)
            with blob,original.open('wb') as handle:
                copyfileobj(blob,handle,256*1024)
        patch=source
        previous=json.loads(baseline['manifest'])['pages'] if baseline['manifest'] else None
        try:
            if suffix=='.dwg' or original.suffix=='.dwg':
                ok,reason=converter.available()
                wf.require(ok,reason,503)
            if original.suffix=='.dwg':
                with converter._cad:original=converter.convert_dwg(original,folder/'base-cad')
            if suffix=='.dwg':
                patch=folder/'incoming.dwg'
                with source.open('rb') as src,patch.open('wb') as dst:copyfileobj(src,dst)
                with converter._cad:patch=converter.convert_dwg(patch,folder/'cad')
            args=['page-changes',original,patch]
            if previous is not None:
                identities=folder/'identities.json'
                identities.write_text(json.dumps(previous),encoding='utf-8')
                args.extend(['--identities',identities])
            if targets is None:
                plan=converter._run(args)
                if not automatic or None in plan['targets']:
                    return plan
                targets=plan['targets']
            wf.require(isinstance(targets,list) and targets and all(type(n) is int and n>=0 for n in targets),'请核对变更页对应关系。')
            mapping=folder/'targets.json';mapping.write_text(json.dumps(targets),encoding='utf-8')
            merged=folder/'revised.pdf'
            report=converter._run([*args,mapping,merged])
        except converter.Failure as exc:
            raise wf.Problem(str(exc),422) from exc
        closed=baseline['stage']=='completed'
        first_issue=not closed and not baseline['prior']
        if previous is None:
            previous=[dict(code=code,minor=baseline['prior'],changed=not closed and not first_issue,draft_version=expected) for code in report['original']]
        wf.require(len(previous)==len(report['original']),'基础文件页数与版本记录不一致。',409)
        pages=[{**p,'changed':False if closed else p['changed']} for p in previous]
        for op in report['operations']:
            if op['action']=='append':
                pages.append(dict(code=op['code'],minor=0,changed=True))
            else:
                p=pages[op['page']-1]
                if not first_issue and not p['changed']:p['minor']+=1
                if p['code'] and op['code'] and p['code']!=op['code']:
                    p['aliases']=sorted({*p.get('aliases',[]),p['code']})
                p.update(code=op['code'] or p['code'],changed=True)
        with wf.database(location,write=True) as db:
            check=partial_base(db,user,project,file_id,expected)
            wf.require(check['stage']==baseline['stage'],'基础图册状态已变化，请重新载入。',409)
            result=save(db,user,project,user['id'],baseline['category'],baseline['group_id'],file_id,expected,
                        PurePath(baseline['filename']).stem+'.pdf',merged)
            for op in report['operations']:
                pages[op['page']-1]['draft_version']=result['version']
            manifest=json.dumps(dict(pages=pages,operations=report['operations']),ensure_ascii=False)
            db.execute('INSERT INTO project_page_changes VALUES (?,?,?,?,?)',(file_id,result['version'],expected,filename,manifest))
            return result


def download(db, user, project, file_id, version, controlled=False, preview=False):
    row = db.execute(f'''{MY_SIGNOFFS} SELECT c.stage,c.drawing_id,c.drawing_version,c.filename,v.rowid FROM project_card_versions c
        JOIN project_file_versions v ON v.file_id=c.id AND v.version=c.version
        WHERE c.project_id=:pid AND c.id=:fid AND c.version=:ver AND {VISIBLE}''',
        {**visibility(user),'pid':project,'fid':file_id,'ver':version}).fetchone()
    wf.require(row and wf.can_view_project(db,user,project,card_access=True),'文件版本不存在或不可访问。',404)
    if controlled or (preview and row['stage']=='completed' and row['drawing_id']):
        wf.require(row['stage']=='completed' and row['drawing_id'],'该版本尚无受控 PDF。',404)
        edition=db.execute(f'SELECT {RELEASES} FROM project_card_versions c WHERE c.id=? AND c.version=?',(file_id,version)).fetchone()[0]
        return f"{PurePath(row['filename']).stem}-V1.{edition}-受控.pdf",db.blobopen('drawings','stamped_pdf',row['drawing_id'],readonly=True)
    if preview and row['drawing_id']:
        signed=db.execute('''SELECT id FROM drawing_versions WHERE drawing_id=? AND version=? AND signed_pdf IS NOT NULL''',
                          (row['drawing_id'],row['drawing_version'])).fetchone()
        if signed:
            return PurePath(row['filename']).stem+'-审签.pdf',db.blobopen('drawing_versions','signed_pdf',signed[0],readonly=True)
    suffix=PurePath(row['filename']).suffix.lower()
    if preview:
        wf.require(suffix in PREVIEW_EXTENSIONS,'此格式暂不支持在线预览，请下载原文件查看。',415)
    blob=db.blobopen('project_file_versions','contents',row['rowid'],readonly=True)
    if preview and suffix=='.pdf':
        if b'%PDF-' not in blob.read(1024):
            blob.close()
            raise wf.Problem('文件没有有效的 PDF 文件头，请核对原文件。',415)
        blob.seek(0)
    return row['filename'],blob


def submit(db,user,project,file_id,data):
    uid = user['id']
    require_writer(db,user,project,uid)
    version = wf.ident(data.get('version'),'文件版本')
    file = db.execute('SELECT * FROM project_card_versions WHERE project_id=? AND id=? AND owner_id=? AND version=?',
                      (project,file_id,uid,version)).fetchone()
    wf.require(file,'文件不存在或不可访问。',404)
    wf.require(file['category'] not in UPLOAD_ONLY,'此准备资料无需发起审批。',409)
    check_production(db,project,uid,file['category'])
    wf.require(file['latest']==version and file['stage']=='draft','请核对最新草稿，已提交版本不能重复发起。',409)
    wf.require(not db.execute('SELECT 1 FROM project_card_versions WHERE id=? AND handler_id IS NOT NULL',(file_id,)).fetchone(),
               '此文件还有在审版本，请在该版本处理结束后发起。',409)
    checker,reviewer = wf.selected_reviewers(data)
    project_record=wf.one(db,'projects',project)
    needs_approval=file['category'] in ('longlead','purchase','bom','output')
    approver=project_record['approver_id'] if needs_approval else None
    if needs_approval:
        wf.require(approver is not None,'项目尚未设置批准人，请联系管理员完善项目流程。',409)
        wf.require(approver not in (uid,reviewer,checker),'设计人、标准化、审核人和批准人必须为不同人员。')
    for person in (checker,reviewer):
        if person is not None:
            wf.require(person!=uid and wf.one(db,'members',person)['active'],'请选择其他在职人员进行审签。')
    if approver is not None:
        wf.require(wf.one(db,'members',approver)['active'],'项目批准人已停用，请联系管理员调整项目流程。',409)
    drawing_id = drawing_version = None
    filename = file['filename']
    previous = db.execute('SELECT drawing_id,drawing_version,stage FROM project_card_versions WHERE id=? AND drawing_id IS NOT NULL ORDER BY version DESC LIMIT 1',(file_id,)).fetchone()
    drawing = file['category'] in DRAWING_CARDS and PurePath(filename).suffix.lower() in wf.CONVERTIBLE | wf.PDF_READY
    wf.require(file['category']!='interface' or drawing,'请上传可审签下发的 PDF 或 DWG 提资图纸。',415)
    if previous and previous['stage']=='returned':
        wf.require(drawing,'退回的审签图纸需要上传 PDF 或 DWG 后重新发起。',409)
    if drawing:
        if previous and previous['stage']=='returned':
            drawing_id,expected = previous['drawing_id'],previous['drawing_version']
        else:
            title = PurePath(filename).stem
            drawing_id = wf.create_drawing(db,user,dict(project_id=project,code=wf.unique_code(db,project,wf.drawing_code(title)),title=title[:120],defer_review=True))
            expected = 0
        contents = db.execute('SELECT contents FROM project_file_versions WHERE file_id=? AND version=?',(file_id,version)).fetchone()[0]
        drawing_version = wf.upload_drawing(db,user,drawing_id,filename,contents,'',expected_version=expected,returned=bool(expected),from_card=True)
        wf.submit_output(db,user,drawing_id,drawing_version,'',data)
    db.execute('''INSERT INTO project_file_reviews(file_id,version,checker_id,reviewer_id,approver_id,
                  drawing_id,drawing_version,status,submitted_at)
                  VALUES (?,?,?,?,?,?,?,'reviewing',?)''',
               (file_id,version,checker,reviewer,approver,drawing_id,drawing_version,wf.now()))
    return dict(id=file_id,version=version,drawing_id=drawing_id,drawing_version=drawing_version,filename=filename)


def batch_submit(db,user,project,data):
    """Submit every latest private draft in one card; report per-file failures."""
    owner=wf.ident(data.get('owner'),'设计人员')
    category=wf.choice(data,'category','项目文件卡片',CATEGORIES)
    group=wf.ident(data.get('group'),'图纸类型',optional=True)
    require_writer(db,user,project,owner)
    wf.require(category not in UPLOAD_ONLY,'此准备资料无需发起审批。',409)
    check_production(db,project,owner,category)
    if group is not None:
        wf.require(category in DRAWING_CARDS and db.execute(
            'SELECT 1 FROM project_file_groups WHERE project_id=? AND owner_id=? AND id=? AND category=?',
            (project,owner,group,category)).fetchone(),'图纸类型不存在或不属于当前文件区。',404)
    drafts=wf.rows(db,'''SELECT c.id,c.version,c.filename FROM project_card_versions c
        WHERE c.project_id=? AND c.owner_id=? AND c.category=? AND c.group_id IS ?
          AND c.version=c.latest AND c.stage='draft' ORDER BY c.id''',
        (project,owner,category,group))
    submitted=[]
    failed=[]
    for draft in drafts:
        try:
            submitted.append(submit(db,user,project,draft['id'],{**data,'version':draft['version']}))
        except wf.Problem as exc:
            failed.append({'id':draft['id'],'version':draft['version'],'filename':draft['filename'],
                           'message':str(exc)})
    return {'submitted':submitted,'failed':failed,'total':len(drafts)}


def decide(db,user,project,file_id,data):
    version = wf.ident(data.get('version'),'文件版本')
    review = db.execute('''SELECT r.* FROM project_file_reviews r JOIN project_files f ON f.id=r.file_id
        WHERE f.project_id=? AND r.file_id=? AND r.version=? AND r.drawing_id IS NULL AND
        ? IN (r.checker_id,r.reviewer_id,r.approver_id)''',
        (project,file_id,version,user['id'])).fetchone()
    wf.require(review,'审核记录不存在或不可访问。',404)
    wf.open_project(db,project)
    wf.require(review['status'] in ('reviewing','approving'),'请核对当前审核环节。',409)
    expected=(review['approver_id'] if review['status']=='approving' else
              (review['reviewer_id'] if review['checked_at'] or not review['checker_id'] else review['checker_id']))
    wf.require(expected==user['id'],'请等待前一审核节点完成。',409)
    choice = wf.choice(data,'decision','审核结果',('approve','return'))
    note = wf.text(data,'note','审核意见',2000,choice=='return')
    # `note` keeps the latest opinion as before; the deciding stage also keeps its own, so a later stage
    # no longer overwrites what an earlier one wrote.
    own = ('approver_note' if review['status']=='approving' else
           'reviewer_note' if review['checked_at'] or not review['checker_id'] else 'checker_note')
    if choice=='approve' and review['checker_id'] and not review['checked_at']:
        db.execute(f'UPDATE project_file_reviews SET checked_at=?,note=?,{own}=? WHERE file_id=? AND version=?',(wf.now(),note,note,file_id,version))
        return {'ok':True,'stage':'reviewing'}
    now=wf.now()
    if choice=='return':
        db.execute(f'UPDATE project_file_reviews SET status=?,decided_at=?,note=?,{own}=? WHERE file_id=? AND version=?',
                   ('returned',now,note,note,file_id,version))
        return {'ok':True,'stage':'returned'}
    if review['status']=='approving':
        db.execute(f'UPDATE project_file_reviews SET status=?,approved_at=?,decided_at=?,note=?,{own}=? WHERE file_id=? AND version=?',
                   ('completed',now,now,note,note,file_id,version))
        return {'ok':True,'stage':'completed'}
    if review['approver_id'] is not None:
        db.execute(f'UPDATE project_file_reviews SET status=?,reviewed_at=?,note=?,{own}=? WHERE file_id=? AND version=?',
                   ('approving',now,note,note,file_id,version))
        return {'ok':True,'stage':'approving'}
    db.execute(f'UPDATE project_file_reviews SET status=?,reviewed_at=?,decided_at=?,note=?,{own}=? WHERE file_id=? AND version=?',
               ('completed',now,now,note,note,file_id,version))
    return {'ok':True,'stage':'completed'}
