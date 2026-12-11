from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import workflow as wf
import wbs
import plan_branches as pb


class BranchTests(unittest.TestCase):
    """Demo people: 1 王总 owner, 2 袁组长 electrical lead, 4 张三 (under 2), 6 陈员工."""

    def setUp(self):
        tmp = TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / 'test.sqlite3'; wf.initialize(self.path, True); pb.initialize(self.path)
        pb.initialize(self.path)                                                    # a second start changes nothing
        with wf.database(self.path, True) as db:
            owner = wf.one(db, 'members', 1)
            wbs.import_rows(db, owner, {'rows': [dict(name='分支测试', code='BR', product='A', wbs='B-1.001-001')], 'trade': '电气设计'}, True)
            self.pid = db.execute("SELECT id FROM projects WHERE code='BR'").fetchone()[0]
            wf.create_tasks(db, owner, dict(project_id=self.pid, assignee_ids=[2, 4], title='电气方案', description='说明', due_at='2099-01-01'))

    def call(self, uid, method, sub='', data=None):
        with wf.database(self.path, method != 'GET') as db:
            user = wf.one(db, 'members', uid)
            return pb.read(db, user, self.pid, sub) if method == 'GET' else pb.write(db, user, self.pid, method, sub, data or {})

    def refused(self, status, *args):
        with self.assertRaises(wf.Problem) as caught:
            self.call(*args)
        self.assertEqual(caught.exception.status, status, str(caught.exception))

    def item(self, out, bid):
        return next(x for x in out['items'] if x['id'] == bid)

    def test_owner_adds_edits_finishes_and_deletes(self):
        out = self.call(1, 'POST', '', dict(step_key='drawings', title='屋顶', owner_id=4, due_at='2027-03-01'))
        self.assertTrue(out['can_edit'])
        bid = out['id']
        self.call(1, 'POST', '', dict(step_key='drawings', title='门板'))
        self.call(1, 'POST', '', dict(step_key='bom', title='一次 BOM'))
        items = self.call(1, 'GET')['items']
        self.assertEqual([(x['step_key'], x['title']) for x in items], [('drawings', '屋顶'), ('drawings', '门板'), ('bom', '一次 BOM')])
        b = self.item(self.call(1, 'PATCH', f'/{bid}', dict(title='Roof', due_at='2027-03-05', owner_id='')), bid)
        self.assertEqual((b['title'], b['due_at'], b['owner_id'], b['done_at']), ('Roof', '2027-03-05', None, None))
        b = self.item(self.call(1, 'PATCH', f'/{bid}', dict(done=True)), bid)
        self.assertTrue(b['done_at']); self.assertEqual(b['done_by'], 1)
        first = b['done_at']
        self.assertEqual(self.item(self.call(1, 'PATCH', f'/{bid}', dict(done=True)), bid)['done_at'], first)   # done again keeps the date
        b = self.item(self.call(1, 'PATCH', f'/{bid}', dict(done=False)), bid)
        self.assertIsNone(b['done_at']); self.assertIsNone(b['done_by'])
        self.assertEqual(len(self.call(1, 'DELETE', f'/{bid}')['items']), 2)
        self.refused(404, 1, 'PATCH', f'/{bid}', dict(title='x'))

    def test_values_are_checked(self):
        self.refused(400, 1, 'POST', '', dict(step_key='drawings', title=''))
        self.refused(400, 1, 'POST', '', dict(step_key='nope', title='x'))
        self.refused(400, 1, 'POST', '', dict(step_key='drawings', title='x' * 61))
        self.refused(400, 1, 'POST', '', dict(step_key='drawings', title='x', due_at='2027-02-30'))
        self.refused(400, 1, 'POST', '', dict(step_key='drawings', title='x', due_at='27-1-1'))
        self.refused(400, 1, 'POST', '', dict(step_key='drawings', title='x', owner_id=6))      # cannot see the project
        self.refused(400, 1, 'POST', '', dict(step_key='drawings', title='x', owner_id=999))
        self.refused(404, 1, 'PUT', '/1', {})
        for n in range(pb.LIMIT):
            self.call(1, 'POST', '', dict(step_key='bom', title=f'b{n}'))
        self.refused(409, 1, 'POST', '', dict(step_key='bom', title='one too many'))

    def test_lead_of_the_project_manages(self):
        out = self.call(2, 'POST', '', dict(step_key='drawings', title='屋顶'))
        self.assertTrue(out['can_edit'])
        self.call(2, 'PATCH', f"/{out['id']}", dict(done=True))
        self.assertEqual(len(self.call(2, 'DELETE', f"/{out['id']}")['items']), 0)

    def test_member_reads_and_finishes_only_their_own(self):
        mine = self.call(1, 'POST', '', dict(step_key='drawings', title='屋顶', owner_id=4))['id']
        other = self.call(1, 'POST', '', dict(step_key='drawings', title='门板', owner_id=2))['id']
        out = self.call(4, 'GET')
        self.assertEqual(len(out['items']), 2)
        self.assertFalse(out['can_edit'])
        self.assertTrue(self.item(self.call(4, 'PATCH', f'/{mine}', dict(done=True)), mine)['done_at'])
        self.refused(403, 4, 'PATCH', f'/{mine}', dict(title='x'))
        self.refused(403, 4, 'PATCH', f'/{other}', dict(done=True))
        self.refused(403, 4, 'POST', '', dict(step_key='drawings', title='x'))
        self.refused(403, 4, 'DELETE', f'/{mine}')

    def test_someone_outside_the_project_sees_nothing(self):
        self.refused(404, 6, 'GET')
        self.refused(404, 6, 'POST', '', dict(step_key='drawings', title='x'))

    def test_closed_project_is_read_only(self):
        bid = self.call(1, 'POST', '', dict(step_key='drawings', title='屋顶'))['id']
        with wf.database(self.path, True) as db:
            db.execute("UPDATE projects SET status='closed' WHERE id=?", (self.pid,))
        self.assertFalse(self.call(1, 'GET')['can_edit'])
        self.refused(403, 1, 'POST', '', dict(step_key='drawings', title='x'))
        self.refused(403, 1, 'PATCH', f'/{bid}', dict(done=True))


if __name__ == '__main__': unittest.main()
