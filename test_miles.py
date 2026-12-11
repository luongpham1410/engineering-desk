from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import workflow as wf
import wbs
import plan_miles as pm


class MilestoneTests(unittest.TestCase):
    """Demo people: 1 王总 owner, 2 袁组长 electrical lead, 4 张三 (under 2), 6 陈员工."""

    def setUp(self):
        tmp = TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / 'test.sqlite3'; wf.initialize(self.path, True)
        with wf.database(self.path, True) as db:
            owner = wf.one(db, 'members', 1)
            wbs.import_rows(db, owner, {'rows': [dict(name='里程碑测试', code='MS', product='A', wbs='M-1.001-001')], 'trade': '电气设计'}, True)
            self.pid = db.execute("SELECT id FROM projects WHERE code='MS'").fetchone()[0]
            wf.create_tasks(db, owner, dict(project_id=self.pid, assignee_ids=[2, 4], title='电气方案', description='说明', due_at='2099-01-01'))

    def call(self, uid, method, sub='', data=None):
        with wf.database(self.path, method != 'GET') as db:
            user = wf.one(db, 'members', uid)
            return pm.read(db, user, self.pid, sub) if method == 'GET' else pm.write(db, user, self.pid, method, sub, data or {})

    def refused(self, status, *args):
        with self.assertRaises(wf.Problem) as caught:
            self.call(*args)
        self.assertEqual(caught.exception.status, status, str(caught.exception))

    def test_owner_adds_edits_marks_done_and_deletes(self):
        out = self.call(1, 'POST', '', dict(title='工厂验收', due_at='2027-03-01', note='客户到场'))
        self.assertTrue(out['can_edit'])
        mid = out['id']
        self.call(1, 'POST', '', dict(title='发运', due_at='2027-02-01'))
        items = self.call(1, 'GET')['items']
        self.assertEqual([x['title'] for x in items], ['发运', '工厂验收'])          # by date
        out = self.call(1, 'PATCH', f'/{mid}', dict(title='FAT', due_at='2027-03-05'))
        item = next(x for x in out['items'] if x['id'] == mid)
        self.assertEqual((item['title'], item['due_at'], item['note'], item['done_at']), ('FAT', '2027-03-05', '客户到场', None))
        item = next(x for x in self.call(1, 'PATCH', f'/{mid}', dict(done=True))['items'] if x['id'] == mid)
        self.assertTrue(item['done_at'])
        first = item['done_at']
        item = next(x for x in self.call(1, 'PATCH', f'/{mid}', dict(done=True, note=''))['items'] if x['id'] == mid)
        self.assertEqual(item['done_at'], first)                                    # done again keeps the first date
        item = next(x for x in self.call(1, 'PATCH', f'/{mid}', dict(done=False))['items'] if x['id'] == mid)
        self.assertIsNone(item['done_at'])
        self.assertEqual(len(self.call(1, 'DELETE', f'/{mid}')['items']), 1)
        self.refused(404, 1, 'PATCH', f'/{mid}', dict(title='x'))

    def test_values_are_checked(self):
        self.refused(400, 1, 'POST', '', dict(title='', due_at='2027-01-01'))
        self.refused(400, 1, 'POST', '', dict(title='x', due_at='2027-02-30'))
        self.refused(400, 1, 'POST', '', dict(title='x', due_at='27-1-1'))
        self.refused(400, 1, 'POST', '', dict(title='x' * 61, due_at='2027-01-01'))
        self.refused(404, 1, 'PUT', '/1', {})

    def test_members_and_leads_read_but_cannot_write(self):
        self.call(1, 'POST', '', dict(title='发运', due_at='2027-02-01'))
        for uid in (2, 4):
            out = self.call(uid, 'GET')
            self.assertEqual(len(out['items']), 1)
            self.assertFalse(out['can_edit'])
            self.refused(403, uid, 'POST', '', dict(title='x', due_at='2027-01-01'))
            self.refused(403, uid, 'DELETE', f"/{out['items'][0]['id']}")

    def test_someone_outside_the_project_sees_nothing(self):
        self.refused(404, 6, 'GET')

    def test_closed_project_is_read_only(self):
        self.call(1, 'POST', '', dict(title='发运', due_at='2027-02-01'))
        with wf.database(self.path, True) as db:
            db.execute("UPDATE projects SET status='closed' WHERE id=?", (self.pid,))
        self.assertFalse(self.call(1, 'GET')['can_edit'])
        self.refused(403, 1, 'POST', '', dict(title='x', due_at='2027-01-01'))


if __name__ == '__main__': unittest.main()
