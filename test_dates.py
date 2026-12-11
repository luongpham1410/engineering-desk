from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import workflow as wf
import wbs
import plan_dates as pd


class PlanDatesTests(unittest.TestCase):
    """Demo people: 1 王总 owner, 2 袁组长 electrical lead, 4 张三 (under 2)."""

    def setUp(self):
        tmp = TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / 'test.sqlite3'; wf.initialize(self.path, True)
        with wf.database(self.path, True) as db:
            owner = wf.one(db, 'members', 1)
            wbs.import_rows(db, owner, {'rows': [dict(name='顺延测试', code='SH', product='A', wbs='S-1.001-001'),
                                                dict(name='顺延测试', code='SH', product='B', wbs='S-1.001-002')], 'trade': '电气设计'}, True)
            self.pid = db.execute("SELECT id FROM projects WHERE code='SH'").fetchone()[0]
            wf.create_tasks(db, owner, dict(project_id=self.pid, assignee_ids=[2, 4], title='电气方案', description='说明', due_at='2099-01-01'))
            self.flows = [r[0] for r in db.execute('SELECT w.flow_id FROM wbs_work w JOIN wbs_items i ON i.id=w.item_id WHERE i.project_id=? ORDER BY i.code', (self.pid,))]

    def call(self, uid, data):
        with wf.database(self.path, True) as db:
            return pd.write(db, wf.one(db, 'members', uid), self.pid, data)

    def dates(self, unit):
        with wf.database(self.path) as db:
            out = pd.read(db, self.pid, unit)
            return out['start_at'], out['due_at']

    def refused(self, status, uid, data):
        with self.assertRaises(wf.Problem) as caught:
            self.call(uid, data)
        self.assertEqual(caught.exception.status, status, str(caught.exception))

    def test_workdays(self):
        self.assertEqual(pd.workdays('2027-03-05', '2027-03-08'), 1)      # Friday to Monday
        self.assertEqual(pd.workdays('2027-03-01', '2027-03-08'), 5)
        self.assertEqual(pd.workdays('2027-03-08', '2027-03-01'), -5)
        self.assertEqual(pd.workdays('2027-03-06', '2027-03-07'), 0)      # Saturday to Sunday

    def test_record_step_and_later_steps_move_by_working_days(self):
        a, b, c = 'p:4:brief', 'p:4:dfmea', 'p:4:cost'
        self.call(1, {'moves': [{'unit': a, 'start_at': '2027-03-01', 'due_at': '2027-03-05'},
                                {'unit': b, 'start_at': '2027-03-08', 'due_at': '2027-03-12'},
                                {'unit': c, 'start_at': '2027-03-15', 'due_at': '2027-03-19'}]})
        self.assertEqual(self.dates(b), ('2027-03-08', '2027-03-12'))
        # Finish two working days later (Friday to Tuesday): the later steps move two working days.
        out = self.call(1, {'moves': [{'unit': a, 'start_at': '2027-03-01', 'due_at': '2027-03-09'}], 'later': [b, c, 'p:4:longlead']})
        self.assertEqual((out['shifted'], out['days']), (2, 2))
        self.assertEqual(self.dates(b), ('2027-03-10', '2027-03-16'))
        self.assertEqual(self.dates(c), ('2027-03-17', '2027-03-23'))
        self.assertEqual(self.dates('p:4:longlead'), ('', ''))           # no dates, left alone
        # Undo: the dates it replaced, in one call.
        self.call(1, {'moves': out['before']})
        self.assertEqual(self.dates(a), ('2027-03-01', '2027-03-05'))
        self.assertEqual(self.dates(b), ('2027-03-08', '2027-03-12'))
        self.assertEqual(self.dates(c), ('2027-03-15', '2027-03-19'))

    def test_no_shift_when_the_finish_moves_earlier_or_stays(self):
        a, b = 'p:4:brief', 'p:4:dfmea'
        self.call(1, {'moves': [{'unit': a, 'start_at': '2027-03-01', 'due_at': '2027-03-05'}, {'unit': b, 'start_at': '2027-03-08', 'due_at': '2027-03-12'}]})
        out = self.call(1, {'moves': [{'unit': a, 'start_at': '2027-03-01', 'due_at': '2027-03-03'}], 'later': [b]})
        self.assertEqual(out['shifted'], 0)
        out = self.call(1, {'moves': [{'unit': a, 'start_at': '2027-03-02', 'due_at': '2027-03-03'}], 'later': [b]})
        self.assertEqual(out['shifted'], 0)
        self.assertEqual(self.dates(b), ('2027-03-08', '2027-03-12'))
        # A start after the old finish is saved in the right order.
        self.call(1, {'moves': [{'unit': a, 'start_at': '2027-04-01', 'due_at': '2027-04-02'}]})
        self.assertEqual(self.dates(a), ('2027-04-01', '2027-04-02'))

    def test_wbs_flow_steps(self):
        f1, f2 = self.flows
        a, b, other = f'f:0:dfmea:{f1}', f'f:0:cost:{f1}', f'f:0:cost:{f2}'
        self.call(1, {'moves': [{'unit': a, 'start_at': '2027-03-01', 'due_at': '2027-03-05'}, {'unit': b, 'start_at': '2027-03-08', 'due_at': '2027-03-10'},
                                {'unit': other, 'start_at': '2027-03-08', 'due_at': '2027-03-10'}]})
        out = self.call(1, {'moves': [{'unit': a, 'start_at': '2027-03-03', 'due_at': '2027-03-09'}], 'later': [b]})
        self.assertEqual(out['shifted'], 1)
        self.assertEqual(self.dates(b), ('2027-03-10', '2027-03-12'))
        self.assertEqual(self.dates(other), ('2027-03-08', '2027-03-10'))   # another flow is not touched
        self.call(1, {'moves': out['before']})
        self.assertEqual((self.dates(a), self.dates(b)), (('2027-03-01', '2027-03-05'), ('2027-03-08', '2027-03-10')))

    def test_all_or_nothing(self):
        a = 'p:4:brief'
        self.call(1, {'moves': [{'unit': a, 'start_at': '2027-03-01', 'due_at': '2027-03-05'}]})
        with self.assertRaises(wf.Problem), wf.database(self.path, True) as db:
                pd.write(db, wf.one(db, 'members', 1), self.pid, {'moves': [{'unit': a, 'start_at': '2027-03-02', 'due_at': '2027-03-06'},
                                                                          {'unit': 'p:4:dfmea', 'start_at': '2027-03-09', 'due_at': '2027-03-01'}]})
        self.assertEqual(self.dates(a), ('2027-03-01', '2027-03-05'))

    def test_values_and_rights(self):
        self.refused(400, 1, {'moves': []})
        self.refused(400, 1, {'moves': [{'unit': 'x:1:brief', 'start_at': '2027-03-01', 'due_at': '2027-03-02'}]})
        self.refused(400, 1, {'moves': [{'unit': 'p:4:brief', 'start_at': '2027-02-30', 'due_at': '2027-03-02'}]})
        self.refused(400, 1, {'moves': [{'unit': 'p:4:brief', 'start_at': '2027-03-03', 'due_at': '2027-03-02'}]})
        self.refused(400, 1, {'moves': [{'unit': 'p:4:preparation_total', 'start_at': '2027-03-01', 'due_at': '2027-03-02'}]})
        self.refused(409, 1, {'moves': [{'unit': 'f:0:brief:99999', 'start_at': '2027-03-01', 'due_at': '2027-03-02'}]})
        self.refused(403, 2, {'moves': [{'unit': 'p:4:brief', 'start_at': '2027-03-01', 'due_at': '2027-03-02'}]})
        self.refused(403, 4, {'moves': [{'unit': 'p:4:brief', 'start_at': '2027-03-01', 'due_at': '2027-03-02'}]})
        with wf.database(self.path, True) as db:
            db.execute("UPDATE projects SET status='closed' WHERE id=?", (self.pid,))
        self.refused(409, 1, {'moves': [{'unit': 'p:4:brief', 'start_at': '2027-03-01', 'due_at': '2027-03-02'}]})


if __name__ == '__main__': unittest.main()
