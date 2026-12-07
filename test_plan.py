"""设计计划的检查：在一个全新的演示库上走一遍标准框架（两个阶段、九张卡片）的规矩。

Checks of the design plan against a fresh demo database: the standard frame (two phases, nine cards),
weights, drawing cards, the shared briefing draft, the skippable DFMEA card, the long-lead approval,
replanning with a reason, notes and blockers, files and permissions.
"""
import sys, tempfile
from datetime import datetime, timedelta
from pathlib import Path
# 直接运行：python test_plan.py（在源码目录里）。也可以把源码目录作为第一个参数传入。
sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parent))
import workflow as wf

path = Path(tempfile.mkdtemp(prefix='plan-')) / 'demo.sqlite3'
wf.initialize(path, True)
ok = []
def check(label, cond):
    ok.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + label)
def fails(label, fn, status=None):
    try:
        fn(); check(label + ' (expected an error)', False)
    except wf.Problem as exc:
        check(f'{label}: {exc}', status is None or getattr(exc, 'status', None) == status)
day = lambda offset: (datetime.now().date() + timedelta(days=offset)).isoformat()

with wf.database(path, write=True) as db:
    m = lambda i: wf.one(db, 'members', i)
    card = lambda i: wf.one(db, 'plan_cards', i)
    owner = dict(db.execute("SELECT * FROM members WHERE role='owner' AND active=1 ORDER BY id LIMIT 1").fetchone())
    project = dict(db.execute("SELECT * FROM projects WHERE status='active' AND reviewer_id IS NOT NULL ORDER BY id LIMIT 1").fetchone())
    pid = project['id']
    cards = {c['kind']: c for c in wf.rows(db, 'SELECT * FROM plan_cards WHERE project_id=? AND parent_id IS NULL ORDER BY seq', (pid,))}

    # ---- 标准框架 ----
    check('every active project has the nine standard cards', len(cards) == 9 and list(cards) == [s['key'] for p in wf.PLAN_STANDARD for s in p['steps']])
    check('design preparation weights add up to 100', sum(c['weight'] for c in cards.values() if c['phase'] == 'prepare') == 100)
    check('design production weights add up to 100', sum(c['weight'] for c in cards.values() if c['phase'] == 'produce') == 100)
    check('the two phases weigh 40 and 60', [p['share'] for p in wf.plan_flow(db, pid)] == [40, 60])
    check('each card carries its type', (cards['briefing']['mode'], cards['dfmea']['optional'], cards['longlead']['mode'], cards['input']['mode'], cards['drawings']['mode'], cards['cost']['mode']) == ('shared', 1, 'approval', 'group', 'group', 'plain'))
    check('seeding again adds nothing', wf.plan_seed(db, pid, owner['id']) is False)
    closed = db.execute("SELECT id FROM projects WHERE status='closed' LIMIT 1").fetchone()
    check('an archived project is left without a plan', not closed or not db.execute('SELECT 1 FROM plan_cards WHERE project_id=?', (closed[0],)).fetchone())
    new_id = wf.save_project(db, owner, {'code': 'PLAN-T-1', 'name': '计划检查项目', 'description': '', 'status': 'active'})
    check('a new project gets the standard plan', db.execute('SELECT COUNT(*) FROM plan_cards WHERE project_id=?', (new_id,)).fetchone()[0] == 9)

    # ---- 人 ----
    lead = dict(db.execute("SELECT * FROM members WHERE role='lead' AND active=1 AND discipline<>'' ORDER BY id LIMIT 1").fetchone())
    designer = dict(db.execute("SELECT * FROM members WHERE role='member' AND active=1 AND manager_id=? ORDER BY id LIMIT 1", (lead['id'],)).fetchone())
    used = {owner['id'], lead['id'], designer['id'], project['created_by'], project['reviewer_id'], project['approver_id']}
    # 一个和这个项目没有任何关系的人：新建一位，免得样例数据里人人都在项目上。
    outsider_id = db.execute("INSERT INTO members(username,name,password_hash,role,team,manager_id,discipline,active) VALUES ('plan.outsider','计划外人员','!','member','文控',NULL,'',1)").lastrowid
    outsider = m(outsider_id)
    reviewer = m(project['reviewer_id'])

    # ---- 排期和权限 ----
    fails('someone outside the project cannot see a card', lambda: wf.plan_detail(db, outsider, cards['cost']['id']), 404)
    wf.plan_update(db, owner, cards['cost']['id'], {'owner_id': designer['id'], 'start_at': day(-6), 'due_at': day(4)})
    c = card(cards['cost']['id'])
    check('the project lead sets an owner and dates', (c['owner_id'], c['start_at'], c['due_at'], c['changes']) == (designer['id'], day(-6), day(4), 0))
    check('the owner of a card can now see the project', wf.can_view_project(db, designer, pid))
    fails('dates must be in order', lambda: wf.plan_update(db, owner, cards['cost']['id'], {'start_at': day(5), 'due_at': day(1)}))
    fails('a designer cannot hand a card to someone else', lambda: wf.plan_update(db, designer, cards['cost']['id'], {'owner_id': lead['id']}), 403)
    wf.plan_update(db, designer, cards['cost']['id'], {'due_at': day(6)})
    check('before the card starts, the owner can adjust the date without a reason', card(cards['cost']['id'])['due_at'] == day(6) and card(cards['cost']['id'])['changes'] == 0)
    wf.plan_action(db, designer, cards['cost']['id'], {'action': 'start', 'on': day(-3)})
    check('starting records the actual start date', card(cards['cost']['id'])['actual_start'] == day(-3) and card(cards['cost']['id'])['status'] == 'active')
    wf.plan_update(db, designer, cards['cost']['id'], {'due_at': day(9)})
    check('once started, moving the date needs no reason and is counted', card(cards['cost']['id'])['changes'] == 1 and card(cards['cost']['id'])['due_at'] == day(9))
    fails('an actual date cannot be in the future', lambda: wf.plan_action(db, designer, cards['cost']['id'], {'action': 'done', 'on': day(2)}))
    wf.plan_action(db, designer, cards['cost']['id'], {'action': 'done', 'on': day(-1)})
    check('finishing records the actual finish date', card(cards['cost']['id'])['actual_end'] == day(-1) and card(cards['cost']['id'])['status'] == 'done')
    fails('a finished card cannot be finished again', lambda: wf.plan_action(db, designer, cards['cost']['id'], {'action': 'done'}), 409)
    wf.plan_action(db, designer, cards['cost']['id'], {'action': 'reopen'})
    check('the owner can reopen their own card', card(cards['cost']['id'])['status'] == 'active' and card(cards['cost']['id'])['actual_end'] == '')
    fails('a stranger cannot move a card forward', lambda: wf.plan_action(db, outsider, cards['cost']['id'], {'action': 'done'}), 404)

    # ---- 一次排好整个项目 ----
    wf.plan_setup(db, owner, pid, {'items': [{'id': cards['bom']['id'], 'owner_id': designer['id'], 'start_at': day(10), 'due_at': day(14)},
                                             {'id': cards['output']['id'], 'due_at': day(20)}]})
    check('the whole plan can be saved in one go', card(cards['bom']['id'])['due_at'] == day(14) and card(cards['output']['id'])['due_at'] == day(20))
    fails('only the project lead sets up the whole plan', lambda: wf.plan_setup(db, designer, pid, {'items': [{'id': cards['bom']['id'], 'due_at': day(15)}]}), 403)
    other = db.execute('SELECT id FROM plan_cards WHERE project_id<>? LIMIT 1', (pid,)).fetchone()[0]
    fails('a card of another project is refused', lambda: wf.plan_setup(db, owner, pid, {'items': [{'id': other, 'due_at': day(15)}]}), 409)

    # ---- DFMEA：本项目不需要时负责人自己就能标 ----
    wf.plan_update(db, owner, cards['dfmea']['id'], {'owner_id': designer['id']})
    wf.plan_action(db, designer, cards['dfmea']['id'], {'action': 'skip'})
    check('the DFMEA owner can mark it as not needed', card(cards['dfmea']['id'])['status'] == 'skipped')
    wf.plan_update(db, owner, cards['requisition']['id'], {'owner_id': designer['id']})
    fails('a required card cannot be skipped by its owner', lambda: wf.plan_action(db, designer, cards['requisition']['id'], {'action': 'skip', 'note': '不想做'}), 403)
    fails('skipping a required card needs a reason', lambda: wf.plan_action(db, owner, cards['requisition']['id'], {'action': 'skip'}))
    wf.plan_action(db, owner, cards['requisition']['id'], {'action': 'skip', 'note': '全部使用库存'})
    check('the project lead can skip a required card with a reason', card(cards['requisition']['id'])['skip_note'] == '全部使用库存')

    # ---- 方案交底：共用草稿，不走审批 ----
    brief = cards['briefing']['id']
    first = wf.plan_body(db, designer, brief, {'body': '范围：两台 35kV 预制舱。', 'base': ''})
    check('anyone on the project can edit the shared briefing', card(brief)['body'].startswith('范围') and card(brief)['body_by'] == designer['id'])
    fails('an edit based on an older version is refused', lambda: wf.plan_body(db, owner, brief, {'body': '覆盖', 'base': ''}), 409)
    wf.plan_body(db, owner, brief, {'body': '范围：两台 35kV 预制舱。\n标准：IEC。', 'base': first['body_at']})
    check('an edit based on the latest version is saved', 'IEC' in card(brief)['body'])
    fails('other cards have no shared draft', lambda: wf.plan_body(db, owner, cards['bom']['id'], {'body': 'x', 'base': ''}), 409)
    fails('the briefing does not go through approval', lambda: wf.plan_action(db, owner, brief, {'action': 'submit', 'checker_id': lead['id'], 'reviewer_id': reviewer['id']}), 409)

    # ---- 长周期物料请购：上传清单，自审 → 组长校对 → 审核 ----
    ll = cards['longlead']['id']
    wf.plan_update(db, owner, ll, {'owner_id': designer['id'], 'due_at': day(3)})
    fails('the requisition cannot be finished without approval', lambda: wf.plan_action(db, designer, ll, {'action': 'done'}), 409)
    flow = {'action': 'submit', 'checker_id': lead['id'], 'reviewer_id': reviewer['id']}
    fails('it cannot be submitted without the list', lambda: wf.plan_action(db, designer, ll, flow), 409)
    upload = wf.plan_file_add(db, designer, ll, '长周期物料请购清单.xlsx', b'sheet')
    fails('checker and reviewer must be two other people', lambda: wf.plan_action(db, designer, ll, {**flow, 'reviewer_id': lead['id']}), 409)
    wf.plan_action(db, designer, ll, flow)
    check('submitting sends it to the team lead', card(ll)['status'] == 'check' and card(ll)['checker_id'] == lead['id'])
    fails('the list is locked while in approval', lambda: wf.plan_file_delete(db, designer, ll, upload['id']), 409)
    fails('only the named checker can check', lambda: wf.plan_action(db, reviewer, ll, {'action': 'check'}), 403)
    fails('a return needs a reason', lambda: wf.plan_action(db, lead, ll, {'action': 'return'}))
    wf.plan_action(db, lead, ll, {'action': 'return', 'note': '铜排规格不对'})
    check('a return sends it back to the owner with the reason', card(ll)['status'] == 'active' and card(ll)['flow_note'] == '铜排规格不对')
    wf.plan_action(db, designer, ll, flow)
    wf.plan_action(db, lead, ll, {'action': 'check'})
    check('after the check it waits for the reviewer', card(ll)['status'] == 'review')
    fails('the checker cannot also approve', lambda: wf.plan_action(db, lead, ll, {'action': 'approve'}), 403)
    wf.plan_action(db, reviewer, ll, {'action': 'approve'})
    check('approval completes the card', card(ll)['status'] == 'done' and card(ll)['actual_end'] == day(0))
    fails('the owner cannot reopen an approved requisition', lambda: wf.plan_action(db, designer, ll, {'action': 'reopen'}), 403)
    name, blob = wf.plan_file(db, reviewer, ll, upload['id'])
    check('the reviewer can download the list', (name, blob) == ('长周期物料请购清单.xlsx', b'sheet'))

    # ---- 图纸类型卡片 ----
    group = cards['drawings']['id']
    fails('a designer cannot add drawing cards', lambda: wf.plan_add(db, designer, {'parent_id': group, 'title': '底座'}), 403)
    made = wf.plan_add(db, owner, {'parent_id': group, 'titles': ['底座', '框架', '顶盖'], 'unit': '前 4 台', 'discipline': lead['discipline'], 'owner_id': designer['id'], 'start_at': day(-4), 'due_at': day(8)})
    check('several drawing cards can be added at once', len(made['ids']) == 3 and card(made['ids'][0])['unit'] == '前 4 台')
    fails('the same drawing type twice in one unit is refused', lambda: wf.plan_add(db, owner, {'parent_id': group, 'title': '框架', 'unit': '前 4 台'}), 409)
    check('the same type in another unit is fine', len(wf.plan_add(db, owner, {'parent_id': group, 'title': '框架', 'unit': '后 4 台', 'discipline': lead['discipline']})['ids']) == 1)
    fails('a step that needs approval takes no branches', lambda: wf.plan_add(db, owner, {'parent_id': cards['longlead']['id'], 'title': '底座'}), 409)
    fails('the parent takes its dates from the drawing cards', lambda: wf.plan_update(db, owner, group, {'due_at': day(30)}), 409)
    fails('the parent cannot be finished by hand', lambda: wf.plan_action(db, owner, group, {'action': 'done'}), 409)
    a, b, c3 = made['ids']
    wf.plan_action(db, designer, a, {'action': 'done', 'on': day(-2)})
    check('the first finished drawing card starts the parent', card(group)['status'] == 'active' and card(group)['actual_start'] == day(-2))
    wf.plan_update(db, lead, b, {'owner_id': lead['id']})
    check('a team lead manages cards of their discipline', card(b)['owner_id'] == lead['id'])
    wf.plan_action(db, lead, b, {'action': 'done'})
    wf.plan_action(db, owner, c3, {'action': 'skip', 'note': '本批不带顶盖'})
    check('the parent is still open while one card is open', card(group)['status'] == 'active')
    last = db.execute("SELECT id FROM plan_cards WHERE parent_id=? AND unit='后 4 台'", (group,)).fetchone()[0]
    fails('a designer cannot delete a drawing card', lambda: wf.plan_delete(db, designer, last), 403)
    wf.plan_delete(db, owner, last)
    check('with every drawing card closed the parent is done', card(group)['status'] == 'done' and card(group)['actual_end'] == day(0))
    fails('a finished drawing card cannot be deleted', lambda: wf.plan_delete(db, owner, a), 409)
    fails('a standard card cannot be deleted', lambda: wf.plan_delete(db, owner, cards['bom']['id']), 409)
    wf.plan_action(db, designer, a, {'action': 'reopen'})
    check('reopening a drawing card reopens the parent', card(group)['status'] == 'active' and card(group)['actual_end'] == '')

    # ---- 备注和卡点 ----
    note = wf.plan_note_add(db, designer, cards['bom']['id'], {'body': '消防方案未确定，BOM 无法定稿', 'blocker': True})
    st = wf.state(db, owner)
    row = next(c for c in st['plan_cards'] if c['id'] == cards['bom']['id'])
    check('the blockers function is gone: a note flagged as a blocker is kept as a plain comment', row['blockers'] == 0 and st['plan_blockers'] == [] and wf.one(db, 'plan_notes', note['id'])['blocker'] == 0)
    check('the latest note travels with the card', row['last_note'].startswith('消防'))
    fails('a plain comment cannot be resolved like a blocker', lambda: wf.plan_note_close(db, owner, note['id'], {}), 409)
    plain = wf.plan_note_add(db, designer, cards['bom']['id'], {'body': '11 月 17 日：图纸已提交，等待返资'})
    fails('only the author or the project lead deletes a note', lambda: wf.plan_note_delete(db, lead, plain['id']), 403)
    wf.plan_note_delete(db, designer, plain['id'])
    check('the author can delete their own note', not db.execute('SELECT 1 FROM plan_notes WHERE id=?', (plain['id'],)).fetchone())

    # ---- 全量数据和详情 ----
    mine = next(c for c in wf.state(db, designer)['plan_cards'] if c['id'] == cards['cost']['id'])
    check('the owner sees that they can update their card but not manage it', mine['can_update'] and not mine['can_manage'])
    detail = wf.plan_detail(db, designer, ll)
    check('the detail lists files, notes and history', len(detail['files']) == 1 and any(e['action'] == 'approve' for e in detail['events']) and detail['can_upload'] is False)
    check('the state does not carry the briefing text', 'body' not in next(c for c in st['plan_cards'] if c['id'] == brief))

    # ---- 自定义流程 ----
    top = lambda p: wf.rows(db, 'SELECT * FROM plan_cards WHERE project_id=? AND parent_id IS NULL ORDER BY seq', (p,))
    flow_of = lambda p: [{'key': ph['key'], 'title': ph['title'], 'share': ph['share'], 'steps': [
        {'id': c['id'], 'title': c['title'], 'weight': c['weight'], 'mode': c['mode'], 'optional': c['optional'], 'guide': c['guide']}
        for c in top(p) if c['phase'] == ph['key']]} for ph in wf.plan_flow(db, p)]
    base_of = lambda p: db.execute('SELECT updated_at FROM plan_flows WHERE project_id=?', (p,)).fetchone()[0]
    custom_of = lambda p: db.execute('SELECT custom FROM plan_flows WHERE project_id=?', (p,)).fetchone()[0]
    save = lambda p, flow, who=owner: wf.plan_flow_save(db, who, p, {'phases': flow, 'base': base_of(p)})
    st = wf.state(db, owner)
    check('the state carries each project flow and the standard', st['plan_flows'][new_id]['custom'] == 0 and len(st['plan_standard']['phases']) == 2 and st['plan_standard']['can_edit'] is True)
    check('a member cannot edit the standard', wf.state(db, designer)['plan_standard']['can_edit'] is False)
    fails('only the project lead changes the flow', lambda: save(pid, flow_of(pid), designer), 403)
    save(new_id, flow_of(new_id))
    check('saving the flow unchanged keeps it standard', custom_of(new_id) == 0 and len(top(new_id)) == 9)
    flow = flow_of(new_id)
    flow[0]['steps'].append({'title': '客户技术澄清', 'weight': 10, 'mode': 'plain', 'optional': 0, 'guide': '整理澄清问题\r\n  和客户确认  \n'})
    fails('weights in a phase must total 100', lambda: save(new_id, flow))
    flow[0]['steps'][-2]['weight'] = 30
    stale = base_of(new_id)
    import time; time.sleep(1.1)
    save(new_id, flow)
    added = top(new_id)[5]
    check('a step can be added; the flow is marked custom', len(top(new_id)) == 10 and custom_of(new_id) == 1 and (added['title'], added['kind'], added['phase'], added['guide']) == ('客户技术澄清', '', 'prepare', '整理澄清问题\n和客户确认'))
    fails('an editor that is out of date does not overwrite', lambda: wf.plan_flow_save(db, owner, new_id, {'phases': flow_of(new_id), 'base': stale}), 409)
    flow = flow_of(new_id)
    step = flow[0]['steps'].pop()
    step.update(title='客户澄清', weight=10, mode='approval', optional=1)
    flow[0]['steps'][-1]['weight'] = 40
    flow[1]['steps'].insert(0, step)
    flow[1]['steps'][1]['weight'] = 5
    save(new_id, flow)
    moved = top(new_id)[5]
    check('a step can be renamed, retyped and moved to another phase', (moved['id'], moved['title'], moved['phase'], moved['mode'], moved['optional'], moved['weight']) == (added['id'], '客户澄清', 'produce', 'approval', 1, 10))
    check('the history records the change', any(e['action'] == 'flow' for e in wf.plan_detail(db, owner, moved['id'])['events']))
    flow = flow_of(new_id)
    flow[1]['steps'][0]['title'] = '物料清单'
    fails('two steps cannot share a name', lambda: save(new_id, flow))
    flow = flow_of(new_id)
    flow[1]['steps'][0]['mode'] = 'group'
    save(new_id, flow)
    wf.plan_add(db, owner, {'parent_id': moved['id'], 'titles': ['澄清附图']})
    check('a custom drawing-set step takes drawing cards', len(wf.plan_children(db, moved['id'])) == 1)
    flow = flow_of(new_id)
    flow[1]['steps'][0]['mode'] = 'plain'
    fails('a step with drawing cards cannot change type', lambda: save(new_id, flow), 409)
    wf.plan_delete(db, owner, wf.plan_children(db, moved['id'])[0]['id'])
    brief_new = top(new_id)[0]
    wf.plan_action(db, owner, brief_new['id'], {'action': 'start'})
    flow = flow_of(new_id)
    flow[0]['steps'][0]['mode'] = 'plain'
    fails('a started step cannot change type', lambda: save(new_id, flow), 409)
    flow = flow_of(new_id)
    first = flow[0]['steps'].pop(0)
    flow[0]['steps'][0]['weight'] += first['weight']
    fails('a started step cannot be removed', lambda: save(new_id, flow), 409)
    flow = flow_of(new_id)
    flow[0]['steps'][0].update(title='方案交底会', weight=20)
    flow[0]['steps'][1]['weight'] = 10
    save(new_id, flow)
    check('a started step can still be renamed and reweighed', (top(new_id)[0]['title'], top(new_id)[0]['weight'], top(new_id)[0]['status']) == ('方案交底会', 20, 'active'))
    flow = flow_of(new_id)
    flow[1]['steps'].pop(0)
    flow[1]['steps'][0]['weight'] = 15
    flow[0]['steps'][0].update(title='方案交底', weight=15)
    flow[0]['steps'][1]['weight'] = 15
    save(new_id, flow)
    check('removing the extra step makes the flow standard again', len(top(new_id)) == 9 and custom_of(new_id) == 0)
    flow = flow_of(new_id)
    flow.append({'title': '现场支持', 'share': 10, 'steps': [{'title': '现场问题闭环', 'weight': 100, 'mode': 'plain', 'optional': 0, 'guide': ''}]})
    fails('phase shares must total 100', lambda: save(new_id, flow))
    flow[1]['share'] = 50
    save(new_id, flow)
    phases = wf.plan_flow(db, new_id)
    check('a phase can be added', [p['share'] for p in phases] == [40, 50, 10] and top(new_id)[-1]['phase'] == phases[2]['key'] and custom_of(new_id) == 1)
    flow = flow_of(new_id)[:2]
    flow[1]['share'] = 60
    save(new_id, flow)
    check('a phase can be removed with its unused steps', len(wf.plan_flow(db, new_id)) == 2 and len(top(new_id)) == 9 and custom_of(new_id) == 0)
    flow = flow_of(new_id)
    flow[0]['steps'] = [s for s in flow[0]['steps'] if s['title'] != 'DFMEA 分析']
    flow[0]['steps'][0]['weight'] = 30
    save(new_id, flow)
    flow = flow_of(new_id)
    flow[0]['steps'][0]['weight'] = 15
    flow[0]['steps'].insert(1, {'key': 'dfmea', 'title': 'DFMEA 分析', 'weight': 15, 'mode': 'plain', 'optional': 1, 'guide': '组建 DFMEA 团队\n组织 DFMEA 分析'})
    save(new_id, flow)
    check('loading a standard step back links it to the standard again', top(new_id)[1]['kind'] == 'dfmea' and custom_of(new_id) == 0)

    # ---- 标准流程 ----
    second = wf.save_project(db, owner, {'code': 'PLAN-T-2', 'name': '计划检查项目二', 'description': '', 'status': 'active'})
    std = wf.plan_standard(db)
    fails('only an administrator edits the standard flow', lambda: wf.plan_standard_save(db, lead, {'phases': std, 'base': ''}), 403)
    std[0]['steps'][0]['weight'] = 10
    std[0]['steps'][1]['weight'] = 20
    std[1]['steps'].append({'title': '设计复盘', 'weight': 5, 'mode': 'plain', 'optional': 1, 'guide': ''})
    std[1]['steps'][1]['weight'] = 55
    result = wf.plan_standard_save(db, owner, {'phases': std, 'base': ''})
    fresh = top(second)
    check('a project nobody has planned yet follows the new standard', result['moved'] >= 1 and len(fresh) == 10 and fresh[0]['weight'] == 10 and fresh[-1]['title'] == '设计复盘' and fresh[-1]['kind'].startswith('s'))
    check('a project that is already planned keeps its flow', card(cards['briefing']['id'])['weight'] == 15 and len(top(pid)) == 9)
    third = wf.save_project(db, owner, {'code': 'PLAN-T-3', 'name': '计划检查项目三', 'description': '', 'status': 'active'})
    check('a new project starts from the new standard', len(top(third)) == 10 and custom_of(third) == 0)
    fails('an out-of-date copy of the standard does not overwrite', lambda: wf.plan_standard_save(db, owner, {'phases': wf.plan_standard(db), 'base': ''}), 409)
    for extra, code in ((second, 'PLAN-T-2'), (third, 'PLAN-T-3')):
        wf.delete_project(db, owner, extra, {'confirm': code})
    check('deleting a project removes its flow', not db.execute('SELECT 1 FROM plan_flows WHERE project_id IN (?,?)', (second, third)).fetchone())

    # ---- 第五十五版：图纸挂到计划步骤，盖章后步骤自动完成 ----
    sheet = wf.plan_add(db, owner, {'parent_id': group, 'title': '联动检查图', 'unit': '联动', 'owner_id': designer['id'], 'start_at': day(1), 'due_at': day(5)})['ids'][0]
    proj = wf.one(db, 'projects', pid)
    taken = {designer['id'], proj['reviewer_id'], proj['approver_id'], proj['stamper_id']}
    checker = next(r[0] for r in db.execute('SELECT id FROM members WHERE active=1 ORDER BY id') if r[0] not in taken)
    base = {'project_id': pid, 'title': '联动检查图', 'description': '', 'checker_id': checker}
    fails('a step that needs approval takes no drawings', lambda: wf.create_drawing(db, designer, {**base, 'code': 'PL-000', 'task_id': f"s:{cards['longlead']['id']}"}), 409)
    fails('someone who does not own the step cannot file drawings under it', lambda: wf.link_plan_card(db, outsider, pid, sheet), 403)
    check('refused links leave the step not started', card(sheet)['status'] == 'todo')
    d1 = wf.create_drawing(db, designer, {**base, 'code': 'PL-001', 'task_id': f's:{sheet}'})
    check('a drawing is filed under its plan step, not under a task', (wf.one(db, 'drawings', d1)['plan_card_id'], wf.one(db, 'drawings', d1)['task_id']) == (sheet, None))
    check('filing the first drawing starts the step today', (card(sheet)['status'], card(sheet)['actual_start']) == ('active', day(0)))
    pack = wf.open_set(db, designer, pid, '联动检查包', {'checker_id': checker, 'task_id': f's:{sheet}'})
    check('a package is filed under its plan step', pack['plan_card_id'] == sheet and pack['task_id'] is None)
    d2 = wf.create_drawing(db, designer, {**base, 'code': 'PL-002'})
    db.execute('UPDATE drawings SET set_id=? WHERE id=?', (pack['id'], d2))
    counted = next(c for c in wf.state(db, designer)['plan_cards'] if c['id'] == sheet)
    check('the state counts the drawings under the step', (counted['sheets'], counted['sheets_done']) == (2, 0))
    db.execute("UPDATE drawings SET status='stamped' WHERE id=?", (d1,))
    check('one sealed drawing out of two does not finish the step', wf.complete_sealed_card(db, sheet, designer['id']) is False and card(sheet)['status'] == 'active')
    fails('a step with unsealed drawings cannot be finished by hand', lambda: wf.plan_action(db, designer, sheet, {'action': 'done'}), 409)
    db.execute("UPDATE drawings SET status='stamped' WHERE id=?", (d2,))
    check('the last seal finishes the step', wf.complete_sealed_card(db, sheet, designer['id']) is True and (card(sheet)['status'], card(sheet)['actual_end']) == ('done', day(0)))
    fails('a finished step takes no more drawings', lambda: wf.link_plan_card(db, designer, pid, sheet), 409)
    check('the feed for notifications lists the automatic finish', any(e['card_id'] == sheet and e['action'] == 'done' for e in wf.state(db, designer)['plan_feed']))
    other_sheet = wf.plan_add(db, owner, {'parent_id': group, 'title': '联动检查图二', 'unit': '联动', 'owner_id': designer['id']})['ids'][0]
    d3 = wf.create_drawing(db, designer, {**base, 'code': 'PL-003'})
    wf.relink_work(db, designer, 'drawings', d3, f's:{other_sheet}')
    check('an existing drawing can be moved under a step, which starts it', wf.one(db, 'drawings', d3)['plan_card_id'] == other_sheet and card(other_sheet)['status'] == 'active')
    wf.relink_work(db, designer, 'drawings', d3, '')
    check('unlinking clears the step on the drawing', wf.one(db, 'drawings', d3)['plan_card_id'] is None)
    wf.relink_work(db, designer, 'drawings', d3, f's:{other_sheet}')
    wf.plan_delete(db, owner, other_sheet)
    check('deleting a drawing card releases its drawings', wf.one(db, 'drawings', d3)['plan_card_id'] is None)

    # ---- 第五十五版：一个步骤往后拖，后面还没开始的步骤一起顺延 ----
    fifth = wf.save_project(db, owner, {'code': 'PLAN-T-5', 'name': '计划检查项目五', 'description': '', 'status': 'active'})
    row5 = top(fifth)
    for i, c in enumerate(row5[:4]):
        wf.plan_update(db, owner, c['id'], {'owner_id': designer['id'], 'start_at': day(i * 10), 'due_at': day(i * 10 + 5)})
    wf.plan_action(db, designer, row5[2]['id'], {'action': 'start'})
    plain = wf.plan_update_card(db, owner, row5[0]['id'], {'due_at': day(7)})
    check('moving a date without asking leaves later steps alone', plain['shifted'] == 0 and card(row5[1]['id'])['due_at'] == day(15))
    fails('a designer cannot push later steps', lambda: wf.plan_update_card(db, designer, row5[0]['id'], {'due_at': day(8), 'shift': True}), 403)
    wf.plan_update(db, owner, row5[0]['id'], {'due_at': day(7)})
    moved = wf.plan_update_card(db, owner, row5[0]['id'], {'due_at': day(10), 'shift': True})
    check('later steps that have not started move by the same days', moved['shifted'] == 2 and (card(row5[1]['id'])['start_at'], card(row5[1]['id'])['due_at']) == (day(13), day(18)) and card(row5[3]['id'])['due_at'] == day(38))
    check('a step that has started keeps its dates', card(row5[2]['id'])['due_at'] == day(25))
    check('a pushed step is not counted as rescheduled', card(row5[1]['id'])['changes'] == 0)
    early = wf.plan_update_card(db, owner, row5[0]['id'], {'due_at': day(9), 'shift': True})
    check('pulling a date earlier moves nothing else', early['shifted'] == 0 and card(row5[1]['id'])['due_at'] == day(18))
    wf.delete_project(db, owner, fifth, {'confirm': 'PLAN-T-5'})

    # ---- 第五十六版：按专业的模板、标准日期、工时、步骤下面的任务、撤销 ----
    keys = [t['key'] for t in wf.plan_templates(db)]
    check('there are four plan templates', keys == ['standard', 'electrical', 'mechanical', 'hvac'])
    for t in wf.plan_templates(db):
        check(f"template {t['key']} weights add up to 100 in every phase", all(sum(s['weight'] for s in p['steps']) == 100 for p in t['phases']))
    names = [s['title'] for a in wf.PLAN_AREAS for s in a['steps']] + ['方案交底']
    check('step names are unique across the discipline templates', len(names) == len(set(names)))
    composed = wf.plan_compose(db, ['mechanical', 'electrical'])
    check('disciplines are composed in a fixed order behind a kickoff phase', [p['key'] for p in composed] == ['kickoff', 'electrical', 'mechanical'] and sum(p['share'] for p in composed) == 100)
    check('a weekend briefing date moves to Monday', wf.plan_workday('2026-12-05', 0) == '2026-12-07' and wf.plan_workday('2026-12-04', 1) == '2026-12-07')
    check('dates count working days', wf.plan_dates('2026-12-07', 3, 3) == ('2026-12-10', '2026-12-14'))
    sixth = wf.save_project(db, owner, {'code': 'PLAN-T-6', 'name': '计划检查项目六', 'description': '', 'status': 'active', 'templates': ['mechanical', 'hvac'],
                                         'kickoff_at': '2026-12-07', 'hours_basis': 'similar', 'owners': {'mechanical': designer['id']}, 'auto_tasks': True})
    row6 = wf.rows(db, 'SELECT * FROM plan_cards WHERE project_id=? ORDER BY seq,id', (sixth,))
    flow6 = db.execute('SELECT templates,auto_tasks FROM plan_flows WHERE project_id=?', (sixth,)).fetchone()
    check('a project built from two disciplines has three phases', [p['key'] for p in wf.plan_flow(db, sixth)] == ['kickoff', 'mechanical', 'hvac'] and wf.plan_template_keys(flow6[0]) == ['mechanical', 'hvac'] and flow6[1] == 1)
    ga = next(c for c in row6 if c['title'] == 'GA 图')
    check('template drawing cards are created with dates, owner and hours', (ga['owner_id'], ga['start_at'], ga['due_at'], ga['hours'], ga['discipline']) == (designer['id'], '2026-12-08', '2026-12-21', 4.0, '机械设计'))
    check('a group step leaves dates to its drawing cards', next(c for c in row6 if c['kind'] == 'msubmit')['due_at'] == '')
    auto = wf.rows(db, 'SELECT * FROM tasks WHERE project_id=? AND auto=1', (sixth,))
    mech_leaves = [c for c in row6 if c['phase'] == 'mechanical' and (c['parent_id'] or c['mode'] != 'group')]
    check('every assigned step got one task', len(auto) == len(mech_leaves) and all(t['assignee_id'] == designer['id'] and t['status'] == 'pending' for t in auto))
    check('steps without an owner get no task', not db.execute('SELECT 1 FROM tasks t JOIN plan_cards c ON c.id=t.plan_card_id WHERE c.project_id=? AND c.phase=?', (sixth, 'hvac')).fetchone())
    ga_task = next(t for t in auto if t['plan_card_id'] == ga['id'])
    check('the task is named after the step and carries its due date', ga_task['title'] == '提交图纸：GA 图' and ga_task['due_at'] == '2026-12-21' and ga_task['task_type'] == 'drawing')
    wf.plan_update_card(db, owner, ga['id'], {'due_at': '2026-12-23'})
    check('moving the step moves its task', wf.one(db, 'tasks', ga_task['id'])['due_at'] == '2026-12-23')
    wf.update_task(db, designer, ga_task['id'], {'status': 'progress'})
    check('starting the task starts the step', card(ga['id'])['status'] == 'active' and card(ga['id'])['actual_start'] == day(0))
    wf.update_task(db, designer, ga_task['id'], {'status': 'done'})
    check('finishing the task finishes the step', card(ga['id'])['status'] == 'done' and card(ga['parent_id'])['status'] == 'active')
    bom6 = next(c for c in row6 if c['kind'] == 'mbom')
    wf.plan_action(db, designer, bom6['id'], {'action': 'start'})
    wf.plan_action(db, designer, bom6['id'], {'action': 'done'})
    check('finishing the step finishes its task', db.execute('SELECT status FROM tasks WHERE plan_card_id=? AND auto=1', (bom6['id'],)).fetchone()[0] == 'done')
    hv = next(c for c in row6 if c['kind'] == 'hcalc')
    made = wf.plan_tasks_make(db, owner, sixth, {})
    check('nothing is created twice', made['ids'] == [])
    wf.plan_update_card(db, owner, hv['id'], {'owner_id': lead['id']})
    check('assigning a dated step creates its task', db.execute('SELECT assignee_id FROM tasks WHERE plan_card_id=? AND auto=1', (hv['id'],)).fetchone()[0] == lead['id'])
    fails('a designer cannot generate tasks from the plan', lambda: wf.plan_tasks_make(db, designer, sixth, {}), 403)
    # 工时和备注
    pack = next(c for c in row6 if c['kind'] == 'mpacking')
    check('similar scheme hours are a quarter', pack['hours'] == 2.0)
    wf.plan_update_card(db, owner, pack['id'], {'hours': 8, 'revisions': 2, 'remark': '等客户确认唛头'})
    check('hours, revisions and a remark are saved', (card(pack['id'])['hours'], card(pack['id'])['revisions'], card(pack['id'])['remark']) == (8.0, 2, '等客户确认唛头'))
    fails('a designer cannot change standard hours', lambda: wf.plan_update_card(db, designer, pack['id'], {'hours': 99}), 403)
    wf.plan_update_card(db, designer, pack['id'], {'remark': '已确认'})
    check('the owner can write the remark', card(pack['id'])['remark'] == '已确认')
    # 撤销
    before = card(pack['id'])
    wf.plan_action(db, designer, pack['id'], {'action': 'start'})
    after = card(pack['id'])
    fails('undo is refused when the card changed since', lambda: wf.plan_restore(db, designer, pack['id'], {'base': 'x', 'card': before}), 409)
    fails('someone else cannot undo my step', lambda: wf.plan_restore(db, owner, pack['id'], {'base': after['updated_at'], 'card': before}), 409)
    wf.plan_restore(db, designer, pack['id'], {'base': after['updated_at'], 'card': before})
    check('undo puts the step back', (card(pack['id'])['status'], card(pack['id'])['actual_start']) == ('todo', ''))
    check('undo puts the task back to waiting', db.execute('SELECT status FROM tasks WHERE plan_card_id=? AND auto=1', (pack['id'],)).fetchone()[0] in ('pending', 'progress'))
    # 重新排期
    laid = wf.plan_layout(db, owner, sixth, {'kickoff_at': '2026-12-14'})
    check('a new briefing date moves the steps that have not started', laid['moved'] > 0 and card(pack['id'])['start_at'] == wf.plan_dates('2026-12-14', 27, 2)[0] and card(ga['id'])['due_at'] == '2026-12-23')
    check('the project remembers its briefing date', wf.one(db, 'projects', sixth)['kickoff_at'] == '2026-12-14')
    # 手工任务归到步骤、带格式的说明
    made = wf.create_tasks(db, owner, {'project_id': sixth, 'title': '核对载荷', 'description': '核对', 'due_at': day(5), 'assignee_ids': [owner['id']], 'plan_card_id': hv['id'],
                                       'description_html': '<p onclick="x()">核对 <b>载荷</b><script>alert(1)</script> <a href="javascript:1">坏</a> <a href="https://example.com/a?b=1&c=2">好</a></p>'})
    linked = wf.one(db, 'tasks', made['ids'][0])
    check('a hand-made task can sit under a step', linked['plan_card_id'] == hv['id'] and linked['auto'] == 0)
    check('rich text keeps formatting and drops scripts', linked['description_html'] == '<p>核对 <strong>载荷</strong> 坏 <a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">好</a></p>')
    fails('a step from another project is refused', lambda: wf.create_tasks(db, owner, {'project_id': sixth, 'title': 'x', 'description': '', 'due_at': day(5), 'assignee_ids': [owner['id']], 'plan_card_id': cards['cost']['id']}), 409)
    wf.edit_task(db, owner, linked['id'], {'description_html': '<ul><li>一</li><li><em>二</em></li></ul>'})
    check('editing rich text refreshes the plain text', wf.one(db, 'tasks', linked['id'])['description'] == '一\n二')
    check('empty rich text is stored as empty', wf.clean_html('<p><br></p>') == '')
    # 模板
    tpl = wf.plan_template(db, 'hvac')
    tpl[0]['steps'][0]['hours'] = 6
    tpl[0]['steps'][0]['days'] = 4
    fails('only an administrator edits a template', lambda: wf.plan_standard_save(db, lead, {'template': 'hvac', 'base': '', 'phases': tpl}), 403)
    wf.plan_standard_save(db, owner, {'template': 'hvac', 'base': '', 'phases': tpl})
    check('an edited template keeps its timing and hours', (wf.plan_template(db, 'hvac')[0]['steps'][0]['hours'], wf.plan_template(db, 'hvac')[0]['steps'][0]['days']) == (6.0, 4))
    check('editing a template leaves existing projects alone', card(next(c for c in row6 if c['kind'] == 'hbuy')['id'])['hours'] == 0)
    # 卡点撤销
    wf.plan_note_add(db, designer, pack['id'], {'body': '等唛头', 'blocker': True})
    check('a comment on a branch is stored', db.execute('SELECT blocker FROM plan_notes WHERE card_id=? ORDER BY id DESC LIMIT 1', (pack['id'],)).fetchone()[0] == 0)
    for t in wf.rows(db, 'SELECT id FROM tasks WHERE project_id=? ORDER BY id DESC', (sixth,)):
        db.execute('DELETE FROM tasks WHERE id=?', (t['id'],))
    wf.delete_project(db, owner, sixth, {'confirm': 'PLAN-T-6'})

    # 按专业的计划里各专业并行：机械的步骤往后拖，只顺延机械后面的步骤；清单打勾只记勾了哪几条。
    seventh = wf.save_project(db, owner, {'code': 'PLAN-T-7', 'name': '计划检查项目七', 'description': '', 'status': 'active', 'templates': ['electrical', 'mechanical'], 'kickoff_at': '2026-12-07'})
    row7 = wf.rows(db, 'SELECT * FROM plan_cards WHERE project_id=? ORDER BY seq,id', (seventh,))
    e_first = next(c for c in row7 if c['kind'] == 'ebomfirst')
    m_bom, e_final = next(c for c in row7 if c['kind'] == 'mbom'), next(c for c in row7 if c['kind'] == 'ebomfinal')
    pushed = wf.plan_update_card(db, owner, e_first['id'], {'due_at': wf.plan_workday(e_first['due_at'], 2), 'shift': True})
    check('pushing an electrical step leaves the mechanical lane alone', pushed['shifted'] > 0 and card(m_bom['id'])['due_at'] == m_bom['due_at'] and card(e_final['id'])['due_at'] > e_final['due_at'])
    brief7 = next(c for c in row7 if c['kind'] == 'briefing')
    all7 = wf.plan_update_card(db, owner, brief7['id'], {'due_at': wf.plan_workday(brief7['due_at'], 1), 'shift': True})
    check('pushing the kickoff moves every discipline', card(m_bom['id'])['due_at'] > m_bom['due_at'] and all7['shifted'] > pushed['shifted'])
    wf.plan_update_card(db, owner, e_first['id'], {'checks': [1, 0, 1]})
    check('checklist ticks are stored once each', card(e_first['id'])['checks'] == '[0, 1]')
    fails('checklist ticks must be a list of small numbers', lambda: wf.plan_update_card(db, owner, e_first['id'], {'checks': ['a']}), 400)
    fails('an outsider cannot tick a checklist', lambda: wf.plan_update_card(db, outsider, e_first['id'], {'checks': [0]}), None)
    wf.delete_project(db, owner, seventh, {'confirm': 'PLAN-T-7'})

    # ---- 流程库：超级管理员新建、改名、删除、恢复 ----
    fails('a lead cannot create a workflow', lambda: wf.plan_template_create(db, lead, {'title': '消防'}), 403)
    made = wf.plan_template_create(db, owner, {'title': '消防', 'discipline': '暖通', 'note': '消防系统的设计步骤'})['key']
    listed = {t['key']: t for t in wf.plan_templates(db)}
    check('a new workflow is listed with one starter step', listed[made]['kind'] == 'area' and listed[made]['builtin'] == 0 and len(listed[made]['phases'][0]['steps']) == 1 and listed[made]['phases'][0]['steps'][0]['weight'] == 100)
    fails('two workflows cannot share a name', lambda: wf.plan_template_create(db, owner, {'title': '消防'}), 409)
    fails('a workflow needs a name', lambda: wf.plan_template_create(db, owner, {'title': ''}))
    own = wf.plan_template(db, made)
    own[0]['steps'][0].update(title='消防系统图', days=6, hours=9)
    own[0]['steps'].append({'key': '', 'title': '消防设备表', 'weight': 0, 'mode': 'plain', 'optional': 0, 'guide': '', 'offset': 6, 'days': 3, 'hours': 2})
    own[0]['steps'][0]['weight'], own[0]['steps'][1]['weight'] = 60, 40
    wf.plan_standard_save(db, owner, {'template': made, 'base': listed[made]['updated_at'], 'phases': own})
    saved = wf.plan_template(db, made)[0]
    check('steps of a new workflow are saved with timing and hours', [(s['title'], s['weight'], s['days'], s['hours']) for s in saved['steps']] == [('消防系统图', 60, 6, 9.0), ('消防设备表', 40, 3, 2.0)])
    fails('a stale copy of a workflow is refused', lambda: wf.plan_standard_save(db, owner, {'template': made, 'base': '2020-01-01 00:00:00', 'phases': own}), 409)
    eighth = wf.save_project(db, owner, {'code': 'PLAN-T-8', 'name': '计划检查项目八', 'description': '', 'status': 'active', 'templates': ['electrical', made], 'kickoff_at': '2026-12-07'})
    check('a project can be built from a new workflow', [p['key'] for p in wf.plan_flow(db, eighth)] == ['kickoff', 'electrical', made])
    check('the workflow counts the project that uses it', next(t for t in wf.plan_templates(db) if t['key'] == made)['used'] == 1)
    spare = wf.plan_template_create(db, owner, {'title': '临时流程'})['key']
    check('undoing a new workflow removes it for good', wf.plan_template_delete(db, owner, spare, {'purge': True}).get('purged') and not wf.plan_area(db, spare))
    check('a workflow in use is never purged', not wf.plan_template_delete(db, owner, made, {'purge': True}).get('purged') and wf.plan_area(db, made)['deleted'] == 1)
    wf.plan_template_restore(db, owner, made)
    both = wf.plan_template(db, made)
    stamp = next(t for t in wf.plan_templates(db) if t['key'] == made)['updated_at']
    fails('a lead cannot rename a workflow while saving steps', lambda: wf.plan_standard_save(db, lead, {'template': made, 'base': stamp, 'phases': both, 'meta': {'title': '消防二'}}), 403)
    wf.plan_standard_save(db, owner, {'template': made, 'base': stamp, 'phases': both, 'meta': {'title': '消防二', 'discipline': '暖通设计', 'note': '一起保存'}})
    got = wf.plan_area(db, made)
    check('name, discipline and note are saved together with the steps', (got['title'], got['discipline'], got['note'], wf.plan_template(db, made)[0]['title']) == ('消防二', '暖通设计', '一起保存', '消防二'))
    wf.plan_template_patch(db, owner, made, {'title': '消防', 'discipline': '暖通', 'note': '消防系统的设计步骤'})
    old = wf.plan_template_patch(db, owner, made, {'title': '消防设计', 'note': ''})['old']
    check('renaming a workflow renames its lane and returns the old values', wf.plan_template(db, made)[0]['title'] == '消防设计' and old == {'title': '消防', 'discipline': '暖通', 'note': '消防系统的设计步骤'})
    check('renaming leaves an existing project alone', [p['title'] for p in wf.plan_flow(db, eighth)][-1] == '消防')
    fails('a workflow cannot take the name of another', lambda: wf.plan_template_patch(db, owner, made, {'title': wf.plan_area(db, 'hvac')['title']}), 409)
    fails('the standard workflow cannot be deleted', lambda: wf.plan_template_delete(db, owner, 'standard'), 409)
    fails('a lead cannot delete a workflow', lambda: wf.plan_template_delete(db, lead, made), 403)
    wf.plan_template_delete(db, owner, made)
    wf.plan_template_delete(db, owner, 'hvac')
    after = {t['key']: t for t in wf.plan_templates(db)}
    check('deleted workflows stay on record as deleted', after[made]['deleted'] == 1 and after['hvac']['deleted'] == 1 and after['electrical']['deleted'] == 0)
    fails('a deleted workflow cannot start a new project', lambda: wf.save_project(db, owner, {'code': 'PLAN-T-9', 'name': '计划检查项目九', 'description': '', 'status': 'active', 'templates': [made]}), 409)
    check('a project keeps its plan after its workflow is deleted', [p['key'] for p in wf.plan_flow(db, eighth)] == ['kickoff', 'electrical', made] and wf.plan_template_keys(db.execute('SELECT templates FROM plan_flows WHERE project_id=?', (eighth,)).fetchone()[0], db) == ['electrical', made])
    fails('a deleted workflow cannot be edited', lambda: wf.plan_standard_save(db, owner, {'template': 'hvac', 'base': '', 'phases': wf.plan_template(db, 'hvac')}), 404)
    wf.plan_template_restore(db, owner, 'hvac')
    wf.plan_template_restore(db, owner, made)
    back = {t['key']: t for t in wf.plan_templates(db)}
    check('restoring brings workflows back with their steps', back['hvac']['deleted'] == 0 and back[made]['deleted'] == 0 and len(back[made]['phases'][0]['steps']) == 2 and back['hvac']['phases'][0]['steps'][0]['hours'] == 6.0)
    fails('only a deleted workflow can be restored', lambda: wf.plan_template_restore(db, owner, made), 404)

    # ---- 计划页的个人设置跟着账号走 ----
    kept = wf.save_overview_prefs(db, owner, {'ui': {'accent': 'blue', 'planView': 'gantt', 'planGridMode': 'grid', 'ganttZoom': 'week', 'ganttShift': True, 'planHours': True}})
    check('plan view choices are saved with the account', kept['ui']['planView'] == 'gantt' and kept['ui']['ganttZoom'] == 'week')
    fails('an unknown interface setting is still refused', lambda: wf.save_overview_prefs(db, owner, {'ui': {'whatever': 1}}))

    # ---- 第五十七版：里程碑、普通步骤下的分支、新建项目时改日期、新的界面设置 ----
    ms = wf.plan_milestone_save(db, owner, {'title': '设备到货', 'due_at': day(12), 'note': '到货后装配'}, project_id=new_id)['id']
    seen = wf.plan_milestones(db, owner, {new_id: wf.one(db, 'projects', new_id)}, ':p0', {'p0': new_id})
    check('a milestone is stored with its date and the project lead can edit it', [(x['title'], x['due_at'], x['done_at'], x['can_edit']) for x in seen] == [('设备到货', day(12), None, True)])
    seen = wf.plan_milestones(db, designer, {pid: wf.one(db, 'projects', pid)}, ':p0', {'p0': new_id})
    check('other people see a milestone without the right to edit it', [x['can_edit'] for x in seen] == [False])
    fails('someone outside the project cannot add a milestone', lambda: wf.plan_milestone_save(db, outsider, {'title': '发运', 'due_at': day(30)}, project_id=new_id), 404)
    fails('a designer on the project cannot add a milestone', lambda: wf.plan_milestone_save(db, designer, {'title': '发运', 'due_at': day(30)}, project_id=pid), 403)
    fails('a milestone needs a date', lambda: wf.plan_milestone_save(db, owner, {'title': '发运'}, project_id=new_id))
    fails('a milestone needs a name', lambda: wf.plan_milestone_save(db, owner, {'title': ' ', 'due_at': day(30)}, project_id=new_id))
    wf.plan_milestone_save(db, owner, {'done': True}, milestone_id=ms)
    row = wf.one(db, 'plan_milestones', ms)
    check('marking a milestone reached keeps its name and date', bool(row['done_at']) and (row['title'], row['due_at'], row['note']) == ('设备到货', day(12), '到货后装配'))
    wf.plan_milestone_save(db, owner, {'due_at': day(20), 'done': False}, milestone_id=ms)
    row = wf.one(db, 'plan_milestones', ms)
    check('a milestone can be moved and reopened', (row['due_at'], row['done_at']) == (day(20), None))
    spare = wf.plan_milestone_save(db, owner, {'title': '发运', 'due_at': day(40)}, project_id=new_id)['id']
    wf.plan_milestone_delete(db, owner, spare)
    check('a milestone can be deleted', db.execute('SELECT COUNT(*) FROM plan_milestones WHERE project_id=?', (new_id,)).fetchone()[0] == 1)
    fresh = {c['kind']: c for c in wf.rows(db, 'SELECT * FROM plan_cards WHERE project_id=? AND parent_id IS NULL', (new_id,))}
    twigs = wf.plan_add(db, owner, {'parent_id': fresh['cost']['id'], 'titles': ['内部评审', '客户评审']})['ids']
    check('a simple step takes branches', len(twigs) == 2 and wf.one(db, 'plan_cards', twigs[0])['parent_id'] == fresh['cost']['id'] and fresh['cost']['mode'] == 'plain')
    fails('a branch takes no branches of its own', lambda: wf.plan_add(db, owner, {'parent_id': twigs[0], 'titles': ['再分']}), 409)
    dated = wf.save_project(db, owner, {'code': 'PLAN-T-D', 'name': '改日期项目', 'description': '', 'status': 'active', 'kickoff_at': day(0),
                                        'plan_dates': {'prepare:dfmea': [day(10), day(14)], 'nowhere:none': [day(1), day(2)]}})
    spans = {c['kind']: (c['start_at'], c['due_at']) for c in wf.rows(db, 'SELECT * FROM plan_cards WHERE project_id=? AND parent_id IS NULL', (dated,))}
    check('step dates edited while creating a project are saved; the others keep the standard dates', spans['dfmea'] == (day(10), day(14)) and all(spans['cost']))
    fails('a step cannot start after it ends when a project is created', lambda: wf.save_project(db, owner, {'code': 'PLAN-T-E', 'name': '日期反了', 'description': '', 'status': 'active', 'kickoff_at': day(0), 'plan_dates': {'prepare:dfmea': [day(5), day(1)]}}))
    kept = wf.save_overview_prefs(db, owner, {'ui': {'recent': [dated, new_id], 'taskViews': {'tasks': ['gantt']}}})
    check('recent projects and kept task views are saved with the account', kept['ui']['recent'] == [dated, new_id] and kept['ui']['taskViews'] == {'tasks': ['gantt']})

    # ---- 第五十七版：步骤不用开关就有任务；有分支的步骤，原来那条任务跟着步骤走 ----
    plain = {c['kind']: c for c in wf.rows(db, 'SELECT * FROM plan_cards WHERE project_id=? AND parent_id IS NULL', (dated,))}
    step_task = lambda card_id: db.execute('SELECT * FROM tasks WHERE plan_card_id=? AND auto=1', (card_id,)).fetchone()  # noqa: E731
    check('an unassigned step has no task', step_task(plain['dfmea']['id']) is None)
    wf.plan_update_card(db, owner, plain['dfmea']['id'], {'owner_id': designer['id']})
    made = step_task(plain['dfmea']['id'])
    check('assigning a step puts it on the Tasks page without any switch', made is not None and (made['assignee_id'], made['due_at'], made['status']) == (designer['id'], day(14), 'pending'))
    kids = wf.plan_add(db, owner, {'parent_id': plain['dfmea']['id'], 'titles': ['团队评审', '客户评审'], 'owner_id': designer['id'], 'due_at': day(14)})['ids']
    check('each branch gets its own task', all(step_task(k) is not None for k in kids))
    check('the task made before the step had branches stays open', step_task(plain['dfmea']['id'])['status'] != 'done')
    for k in kids:
        wf.plan_action(db, designer, k, {'action': 'start'})
        wf.plan_action(db, designer, k, {'action': 'done'})
    check('finishing every branch finishes the step and its own task', wf.one(db, 'plan_cards', plain['dfmea']['id'])['status'] == 'done' and step_task(plain['dfmea']['id'])['status'] == 'done' and all(step_task(k)['status'] == 'done' for k in kids))
    db.execute('UPDATE plan_cards SET owner_id=? WHERE id=?', (designer['id'], plain['cost']['id']))
    db.execute("DELETE FROM meta WHERE key='plan_tasks_all'")
    count = wf.plan_tasks_backfill(db)
    check('the one-time catch-up gives older assigned steps a task', count >= 1 and step_task(plain['cost']['id']) is not None)
    check('the catch-up runs once', wf.plan_tasks_backfill(db) == 0)

    fails('a plan date with a half-typed year is refused', lambda: wf.plan_update_card(db, owner, plain['requisition']['id'], {'due_at': '0002-12-18'}))

    # ---- 第五十八版：一个阶段几个人、上传错的草稿可以拿掉、界面设置 ----
    split = wf.save_project(db, owner, {'code': 'PLAN-T-58', 'name': '分工检查项目', 'description': '', 'status': 'active', 'kickoff_at': day(0),
                                        'owners': {'prepare': lead['id'], 'prepare:dfmea': designer['id']},
                                        'reviewer_id': project['reviewer_id'], 'approver_id': project['approver_id'], 'stamper_id': project['stamper_id']})
    split_cards = {c['kind']: c for c in wf.rows(db, 'SELECT * FROM plan_cards WHERE project_id=? AND parent_id IS NULL', (split,))}
    check('a phase owner takes the steps that have no owner of their own', split_cards['briefing']['owner_id'] == lead['id'] and split_cards['cost']['owner_id'] == lead['id'])
    check('a step owner set in the New project form wins over the phase owner', split_cards['dfmea']['owner_id'] == designer['id'])
    check('a phase with nobody chosen is left unassigned', split_cards['bom']['owner_id'] is None)
    check('the step owner gets the step on the Tasks page', bool(db.execute('SELECT 1 FROM tasks WHERE plan_card_id=? AND auto=1 AND assignee_id=?', (split_cards['dfmea']['id'], designer['id'])).fetchone()))
    wf.save_overview_prefs(db, owner, {'ui': {'projectsView2': 'gantt'}})
    check('the project list view choice is saved with the account', wf.json.loads(m(owner['id'])['overview_prefs'])['ui'].get('projectsView2') == 'gantt')
    route = wf.one(db, 'projects', split)
    if route['reviewer_id'] and route['approver_id'] and route['stamper_id'] and designer['id'] not in (route['reviewer_id'], route['approver_id'], route['stamper_id']):
        checker = next(r[0] for r in db.execute("SELECT id FROM members WHERE active=1 AND id NOT IN (?,?,?,?) ORDER BY id", (designer['id'], route['reviewer_id'], route['approver_id'], route['stamper_id'])))
        prep = wf.prepare_folder(db, designer, {'project_id': split, 'root': '草稿检查', 'checker_id': checker, 'files': [{'name': 'A-1.pdf', 'folder': '', 'size': 10}, {'name': 'A-2.pdf', 'folder': '', 'size': 10}]})
        made = [wf.batch_upload(db, designer, split, n, b'%PDF-1.4 x', '', '', {'checker_id': checker}, '草稿检查', prep['token']) for n in ('A-1.pdf', 'A-2.pdf')]
        # 和 server.py 一样：每收到一个文件，在上传清单里记下它。
        got = {f'/{n}': r['drawing_id'] for n, r in zip(('A-1.pdf', 'A-2.pdf'), made)}
        db.execute('UPDATE folder_uploads SET received=? WHERE set_id=?', (wf.json.dumps(got), prep['set_id']))
        fails('only the uploader can remove a draft', lambda: wf.draft_discard(db, outsider, made[0]['drawing_id']), 403)
        left = wf.draft_discard(db, designer, made[0]['drawing_id'])
        check('removing one draft leaves the rest of the package', left['left'] == 1 and not db.execute('SELECT 1 FROM drawings WHERE id=?', (made[0]['drawing_id'],)).fetchone())
        wf.submit_set(db, designer, prep['set_id'], token=prep['token'])
        check('a package can be submitted after a draft was removed', wf.one(db, 'drawing_sets', prep['set_id'])['status'] == 'checking')
        fails('a submitted drawing cannot be removed', lambda: wf.draft_discard(db, designer, made[1]['drawing_id']), 409)
    else:
        check('the check project needs a complete sign-off route without the designer', False)

    # ---- 第五十八版之后的检查：撤销不能绕开规则，步骤带出来的任务跟着步骤走 ----
    dfmea = split_cards['dfmea']['id']
    auto_task = dict(db.execute('SELECT * FROM tasks WHERE plan_card_id=? AND auto=1', (dfmea,)).fetchone())
    fails("a step's own task cannot be renamed apart from the step", lambda: wf.edit_task(db, owner, auto_task['id'], {'title': '改个名字'}), 409)
    fails("a step's own task cannot be deleted apart from the step", lambda: wf.delete_task(db, owner, auto_task['id']), 409)
    wf.plan_action(db, designer, dfmea, {'action': 'start'})
    started = card(dfmea)
    fails('undo cannot finish a step', lambda: wf.plan_restore(db, designer, dfmea, {'base': started['updated_at'], 'card': {'status': 'done', 'actual_end': day(0)}}), 409)
    fails('undo cannot set a date in the future', lambda: wf.plan_restore(db, designer, dfmea, {'base': started['updated_at'], 'card': {'actual_start': day(30)}}), 400)
    fails('undo cannot change standard hours for the step owner', lambda: wf.plan_restore(db, designer, dfmea, {'base': started['updated_at'], 'card': {'hours': 999}}), 403)
    branch = wf.plan_add(db, owner, {'parent_id': split_cards['cost']['id'], 'title': '客户评审', 'owner_id': designer['id'], 'due_at': day(9)})['ids'][0]
    check('a branch with an assignee and a date gets its task', bool(db.execute('SELECT 1 FROM tasks WHERE plan_card_id=? AND auto=1', (branch,)).fetchone()))
    wf.plan_delete(db, owner, branch)
    check('deleting a branch removes its task', not db.execute('SELECT 1 FROM tasks WHERE plan_card_id=?', (branch,)).fetchone())
    other_team = db.execute("SELECT id FROM members WHERE active=1 AND role='member' AND id NOT IN (%s) ORDER BY id LIMIT 1" % ','.join(str(i) for i in wf.plan_team(db, lead))).fetchone()[0]
    fails('a team lead cannot hand a step to another team', lambda: wf.plan_update(db, lead, split_cards['cost']['id'], {'owner_id': other_team}), 403)

    # ---- 归档后只读 ----
    db.execute("UPDATE projects SET status='closed' WHERE id=?", (pid,))
    fails('an archived project is read only', lambda: wf.plan_action(db, owner, cards['bom']['id'], {'action': 'start'}), 409)
    check('an archived project can still be read', wf.plan_detail(db, owner, ll)['can_write'] is False)
    db.execute("UPDATE projects SET status='active' WHERE id=?", (pid,))
    wf.delete_project(db, owner, new_id, {'confirm': 'PLAN-T-1'})
    check('deleting a project removes its plan', not db.execute('SELECT 1 FROM plan_cards WHERE project_id=?', (new_id,)).fetchone())
    check('deleting a project removes its milestones', not db.execute('SELECT 1 FROM plan_milestones WHERE project_id=?', (new_id,)).fetchone())
    db.rollback()

print(f'{sum(ok)}/{len(ok)} checks passed')
sys.exit(0 if all(ok) else 1)
