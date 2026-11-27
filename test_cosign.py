"""会签规则的检查：在一个全新的演示库上走一遍审核、批准两个环节的会签（不涉及 PDF）。

Checks of the co-signing rules against a fresh demo database (no PDF work involved).
"""
import sys, tempfile
from pathlib import Path
# 直接运行：python test_cosign.py（在源码目录里）。也可以把源码目录作为第一个参数传入。
sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parent))
import workflow as wf

tmp = Path(tempfile.mkdtemp(prefix='cosign-'))
path = tmp / 'demo.sqlite3'
wf.initialize(path, True)
ok = []
def check(label, cond):
    ok.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + label)
def fails(label, fn, status=None):
    try:
        fn(); check(label + ' (expected an error)', False)
    except wf.Problem as exc:
        check(f'{label}: {exc}', status is None or getattr(exc, 'status', None) == status)

with wf.database(path, write=True) as db:
    m = lambda i: wf.one(db, 'members', i)
    d = dict(db.execute("SELECT * FROM drawings WHERE code='ME-003'").fetchone())
    pid, did = d['project_id'], d['id']
    proj = wf.one(db, 'projects', pid)
    print('route', {k: d[k] for k in ('author_id','checker_id','reviewer_id','approver_id','stamper_id')}, 'status', d['status'])
    base = {'code': proj['code'], 'name': proj['name'], 'description': proj['description'], 'status': proj['status']}
    owner = m(1)
    free = [r[0] for r in db.execute('SELECT id FROM members WHERE active=1 ORDER BY id') if r[0] not in set(d[k] for k in ('author_id','checker_id','reviewer_id','approver_id','stamper_id'))]
    a, b, c = free[:3]
    # --- validation
    fails('a route holder cannot also be a co-signer', lambda: wf.save_project(db, owner, {**base, 'co_reviewers': [d['reviewer_id']], 'co_approvers': []}, pid))
    fails('one person cannot co-sign two steps', lambda: wf.save_project(db, owner, {**base, 'co_reviewers': [a], 'co_approvers': [a]}, pid))
    wf.save_project(db, owner, {**base, 'co_reviewers': [a, b, d['author_id']], 'co_approvers': [c]}, pid)
    st = wf.state(db, owner)
    check('project carries its co-signers', next(p for p in st['projects'] if p['id'] == pid)['cosigners'] == {'reviewing': [a, b, d['author_id']], 'approving': [c]})
    wf.save_project(db, owner, base, pid)
    check('saving without the keys keeps the list', len(db.execute('SELECT 1 FROM route_cosigners WHERE project_id=?', (pid,)).fetchall()) == 4)
    # --- standardisation step is unchanged (one checker)
    wf.decide_drawing(db, m(d['checker_id']), did, {'decision': 'approve', 'stage': 'checking', 'version': d['version'], 'note': ''})
    v = wf.view_drawing(db, m(a), did)
    check('after checking the drawing is in review', v['status'] == 'reviewing')
    check('review signers: primary plus two co-signers, designer left out', v['stage_signers'] == [d['reviewer_id'], a, b])
    check('co-signer may decide', v['can_decide'] and v['pending_assignees'] == [d['reviewer_id'], a, b])
    check('co-signer sees the drawing in the list', any(x['id'] == did and x['can_decide'] for x in wf.state(db, m(a))['drawings']))
    check('co-signer sees the project', any(p['id'] == pid for p in wf.state(db, m(a))['projects']))
    check('the designer on the co-sign list is not asked', not wf.view_drawing(db, m(d['author_id']), did)['can_decide'])
    check('approval is routed as co-sign for a co-signer only', wf.is_cosign(db, 'drawings', did, m(a)) and not wf.is_cosign(db, 'drawings', did, m(d['reviewer_id'])))
    r = wf.decide_drawing(db, m(a), did, {'decision': 'approve', 'stage': 'reviewing', 'version': d['version'], 'note': '结构校核无误'})
    check('first co-sign keeps the step and lists who is left', r['status'] == 'reviewing' and r['waiting'] == [d['reviewer_id'], b])
    fails('the same person cannot sign twice', lambda: wf.decide_drawing(db, m(a), did, {'decision': 'approve', 'stage': 'reviewing', 'version': d['version'], 'note': ''}), 403)
    r = wf.decide_drawing(db, m(d['reviewer_id']), did, {'decision': 'approve', 'stage': 'reviewing', 'version': d['version'], 'note': ''})
    check('primary signs while one co-signer is left: step still open', r['status'] == 'reviewing' and r['waiting'] == [b])
    sig = db.execute("SELECT member_id FROM drawing_signatures WHERE drawing_id=? AND version=? AND role='review'", (did, d['version'])).fetchall()
    check('only the primary reviewer is in the title-block ledger', [x[0] for x in sig] == [d['reviewer_id']])
    v = wf.view_drawing(db, m(b), did)
    check('pending list is now the last co-signer', v['pending_assignees'] == [b] and v['current_assignee_id'] == b and v['stage_signed'] == [a, d['reviewer_id']])
    r = wf.decide_drawing(db, m(b), did, {'decision': 'approve', 'stage': 'reviewing', 'version': d['version'], 'note': ''})
    check('last co-sign moves the drawing to approval', r['status'] == 'approving' and r['waiting'] == [])
    check('sign-offs of a finished step are cleared', not db.execute("SELECT 1 FROM stage_signoffs WHERE kind='drawing' AND item_id=?", (did,)).fetchall())
    events = [e[0] for e in db.execute('SELECT action FROM drawing_events WHERE drawing_id=? ORDER BY id', (did,))]
    check('record shows two co-signs then the review pass', events[-3:] == ['cosigned', 'cosigned', 'reviewed'])
    since = db.execute(f'SELECT {wf.SHEET_SINCE} FROM drawings d WHERE d.id=?', (did,)).fetchone()[0]
    last = db.execute("SELECT created_at FROM drawing_events WHERE drawing_id=? AND action='reviewed' ORDER BY id DESC", (did,)).fetchone()[0]
    check('waiting time counts from the step change, not from a co-sign', since == last)
    # --- approval step: a co-signer returns it
    v = wf.view_drawing(db, m(c), did)
    check('approval signers: owner plus one co-signer', v['stage_signers'] == [d['approver_id'], c])
    wf.decide_drawing(db, m(d['approver_id']), did, {'decision': 'approve', 'stage': 'approving', 'version': d['version'], 'note': ''})
    wf.decide_drawing(db, m(c), did, {'decision': 'return', 'stage': 'approving', 'version': d['version'], 'note': '接口尺寸与合同不符'})
    v = wf.view_drawing(db, owner, did)
    check('any signer can return the drawing', v['status'] == 'returned' and v['pending_assignees'] == [d['author_id']])
    check('a return clears earlier sign-offs', not db.execute("SELECT 1 FROM stage_signoffs WHERE item_id=?", (did,)).fetchall())
    # --- removal while a step is half signed falls back to the primary
    d2 = dict(db.execute("SELECT * FROM drawings WHERE code='ME-002'").fetchone())
    print('second drawing', d2['status'])
    wf.decide_drawing(db, m(d2['approver_id']), d2['id'], {'decision': 'approve', 'stage': 'approving', 'version': d2['version'], 'note': ''})
    v = wf.view_drawing(db, owner, d2['id'])
    check('primary approved, co-approver pending', v['status'] == 'approving' and v['pending_assignees'] == [c])
    wf.save_project(db, owner, {**base, 'co_reviewers': [a, b], 'co_approvers': []}, pid)
    v = wf.view_drawing(db, owner, d2['id'])
    check('after the co-approver is removed the primary confirms again', v['pending_assignees'] == [d2['approver_id']] and v['can_decide'])
    r = wf.decide_drawing(db, m(d2['approver_id']), d2['id'], {'decision': 'approve', 'stage': 'approving', 'version': d2['version'], 'note': ''})
    check('and that confirmation completes the step', r['status'] == 'awaiting_stamp')
    # --- a project without co-signers behaves as before
    other = db.execute("SELECT d.* FROM drawings d WHERE d.project_id<>? AND d.status IN ('checking','reviewing','approving') LIMIT 1", (pid,)).fetchone()
    if other:
        other = dict(other); v = wf.view_drawing(db, owner, other['id'])
        check('no co-signers: a single signer as before', v['stage_signers'] == [other[wf.REVIEWERS[other['status']]]])
    # --- deleting a member who is only a co-signer
    res = wf.delete_member(db, owner, a) if not db.execute('SELECT 1 FROM tasks WHERE assignee_id=? OR created_by=?', (a, a)).fetchone() else None
    check('co-signer rows do not block member removal', not db.execute('SELECT 1 FROM route_cosigners WHERE member_id=?', (a,)).fetchall() or res is None)
print(f'{sum(ok)}/{len(ok)} checks passed')
sys.exit(0 if all(ok) else 1)
