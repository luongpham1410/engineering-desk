"""Plan dates in one call: a step's new dates, the later steps that move with it, and Undo (version 59's ganttShift).

Version 59 had "Shift later steps with a date change" (desk.js dkSaveDates, workflow.plan_shift_later): when a manager
moved a step's finish later, every later step that had not started moved by the same amount. V2 saves one date of one
step per call, so that would be many calls, and Undo would need as many again. This route does it in one transaction
and returns the dates it replaced, so one Undo (the same route with those dates) puts everything back.

A unit is the thing one Gantt bar or one Table row stands for (the same strings as v60-plan.js pl6Unit):
  p:<owner>:<step>          a designer's step in the project record (V2: project_step_schedules)
  f:<owner>:<step>:<flow>   one WBS flow's step (V2: wbs_dates of the flow's plans)

Route (server.py):
  POST /api/projects/<id>/plan-dates   {moves:[{unit, start_at, due_at}], later:[unit, ...]}
     moves  set these dates as given
     later  when the first move's finish moved later, move each of these units by the same number of working days
            (Monday to Friday, as V2's own add_workdays); units without dates are left alone
  returns {before:[{unit, start_at, due_at}], shifted, days}

Rights are V2's own for plan dates: the super administrator (role owner), in a project that is open.
"""
from datetime import date, timedelta

import workflow as wf
import project_files as pf
import wbs

LIMIT = 400


def workdays(a, b):
    """Working days from a to b (positive when b is later), counting the days after a up to b."""
    one, two = date.fromisoformat(a), date.fromisoformat(b)
    sign = 1 if two >= one else -1
    lo, hi = (one, two) if sign > 0 else (two, one)
    n, day = 0, lo
    while day < hi:
        day += timedelta(days=1)
        if day.weekday() < 5:
            n += 1
    return n * sign


def parse(unit):
    parts = str(unit or '').split(':')
    ok = (len(parts) == 3 and parts[0] == 'p') or (len(parts) == 4 and parts[0] == 'f')
    wf.require(ok and parts[1].isdecimal() and (parts[0] == 'p' or parts[3].isdecimal()), '计划步骤无效。')
    return parts[0], int(parts[1]), parts[2], int(parts[3]) if parts[0] == 'f' else None


def flow_plans(db, pid, flow):
    plans = [r[0] for r in db.execute('''SELECT DISTINCT w.plan_id FROM wbs_work w JOIN wbs_items i ON i.id=w.item_id
                                          WHERE i.project_id=? AND w.flow_id=? ORDER BY w.plan_id''', (pid, flow))]
    wf.require(plans, '这条 WBS 流程已经变了，请刷新后再试。', 409)
    return plans


def read(db, pid, unit):
    kind, owner, key, flow = parse(unit)
    if kind == 'p':
        s = pf._schedule_record(db, pid, owner, key)
        return {'unit': unit, 'start_at': s['start_at'] or '', 'due_at': s['due_at'] or ''}
    wf.require(key in wbs.NODES, '计划步骤无效。')
    d = wbs.read_dates(db, flow_plans(db, pid, flow)[0]).get(key, {})
    return {'unit': unit, 'start_at': d.get('start_at') or '', 'due_at': d.get('due_at') or ''}


def put(db, user, pid, unit, start, due):
    kind, owner, key, flow = parse(unit)
    wf.require(all(isinstance(v, str) and pf._date_value(v) for v in (start, due)), '请填写有效的计划日期（年-月-日）。')
    wf.require(not start or not due or start <= due, '计划完成日期不能早于计划开始日期。')
    if kind == 'f':
        wf.require(key in wbs.NODES and key not in (pf.PREPARATION_TOTAL, pf.PRODUCTION_TOTAL), '计划步骤无效。')
        for plan in flow_plans(db, pid, flow):
            wbs.write_dates(db, plan, key, start, due)
        return True
    wf.require(key not in (pf.PREPARATION_TOTAL, pf.PRODUCTION_TOTAL), '计划步骤无效。')
    now = pf._schedule_record(db, pid, owner, key)
    # V2's own call, one field at a time; the finish first when the new start comes after the old finish.
    order = [('due_at', due), ('start_at', start)] if start and now['due_at'] and start > now['due_at'] else [('start_at', start), ('due_at', due)]
    for field, value in order:
        rev = pf._schedule_record(db, pid, owner, key)['revision']
        pf.save_step_date(db, user, pid, owner, key, {'field': field, 'value': value, 'revision': rev})
    return False


def write(db, user, pid, data):
    wf.require(user['role'] == 'owner', '仅超级管理员可更改计划日期。', 403)
    wf.require(wf.can_view_project(db, user, pid), '项目不存在或不可访问。', 404)
    wf.open_project(db, pid)
    moves, later = data.get('moves'), data.get('later') or []
    wf.require(isinstance(moves, list) and moves and isinstance(later, list), '没有要保存的日期。')
    wf.require(len(moves) + len(later) <= LIMIT, '一次改动的步骤太多。')
    before, seen, touched = [], set(), False
    for m in moves:
        wf.require(isinstance(m, dict), '没有要保存的日期。')
        unit = str(m.get('unit') or '')
        wf.require(unit not in seen, '同一个步骤出现了两次。')
        seen.add(unit)
        was = read(db, pid, unit)
        start, due = m.get('start_at', was['start_at']), m.get('due_at', was['due_at'])
        if (start, due) == (was['start_at'], was['due_at']):
            continue
        before.append(was)
        touched |= put(db, user, pid, unit, start, due)
    shifted = days = 0
    if before and later:
        first = before[0]
        new_due = moves[0].get('due_at') or ''
        if first['unit'] == str(moves[0].get('unit')) and first['due_at'] and new_due > first['due_at']:
            days = workdays(first['due_at'], new_due)
    if days > 0:
        for unit in later:
            unit = str(unit)
            if unit in seen:
                continue
            seen.add(unit)
            was = read(db, pid, unit)
            if not (was['start_at'] or was['due_at']):
                continue
            start = pf.add_workdays(was['start_at'], days) if was['start_at'] else ''
            due = pf.add_workdays(was['due_at'], days) if was['due_at'] else ''
            before.append(was)
            touched |= put(db, user, pid, unit, start, due)
            shifted += 1
    if touched:
        wbs.touch(db, pid)
    return {'before': before, 'shifted': shifted, 'days': days}
