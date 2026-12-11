"""Task extras (task_extras.py): status through V2's own calls, files with drafts and approval, comments with
mentions and attachments, links to plan nodes, reference drawings, formatted description, rights.

Demo people: 1 王总 owner, 2 袁组长 electrical lead (manages 4), 4 张三 member, 5 李四 member (another team), 11 刘主任 admin."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import workflow as wf
import wbs
import task_extras as tx


class TaskExtrasTests(unittest.TestCase):

    def setUp(self):
        tmp = TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / 'test.sqlite3'; wf.initialize(self.path, True)
        with wf.database(self.path, True) as db:
            owner = wf.one(db, 'members', 1)
            wbs.import_rows(db, owner, {'rows': [dict(name='任务扩展测试', code='TX', product='A', wbs='X-1.001-001')], 'trade': '电气设计'}, True)
            self.pid = db.execute("SELECT id FROM projects WHERE code='TX'").fetchone()[0]
            wf.create_tasks(db, owner, dict(project_id=self.pid, assignee_ids=[2], title='电气方案', description='', due_at='2099-01-01'))
            lead = wf.one(db, 'members', 2)
            self.tid = wf.create_tasks(db, lead, dict(project_id=self.pid, assignee_ids=[4], title='信号回路图', description='按协议出图', due_at='2099-01-01', status='pending'))['id']
            self.pt = wf.save_personal_task(db, wf.one(db, 'members', 4), dict(title='整理清单', description='', due_at=''))

    def call(self, uid, fn, *args, kind='task', item=None):
        with wf.database(self.path, True) as db:
            user = wf.one(db, 'members', uid)
            rec = tx.Record(db, user, kind, item or (self.tid if kind == 'task' else self.pt))
            return fn(db, user, rec, *args)

    def detail(self, uid, kind='task', item=None):
        with wf.database(self.path) as db:
            return tx.detail(db, wf.one(db, 'members', uid), kind, item or (self.tid if kind == 'task' else self.pt))

    def task(self):
        with wf.database(self.path) as db:
            return wf.one(db, 'tasks', self.tid)

    def refused(self, status, *args, **kw):
        with self.assertRaises(wf.Problem) as caught:
            self.call(*args, **kw)
        self.assertEqual(caught.exception.status, status, str(caught.exception))

    def test_status_goes_through_v2(self):
        self.assertIsNone(self.task()['received_at'])
        self.refused(404, 5, tx.set_status, {'status': 'progress'})                 # cannot even see it
        self.call(4, tx.set_status, {'status': 'progress'})                         # starting acknowledges first
        t = self.task()
        self.assertTrue(t['received_at']); self.assertEqual(t['status'], 'progress')
        self.call(4, tx.set_status, {'status': 'done'})
        self.assertEqual((self.task()['status'], self.task()['progress']), ('done', 100))
        self.call(4, tx.set_status, {'status': 'pending'})
        self.assertEqual((self.task()['status'], self.task()['progress']), ('pending', 0))
        whats = [e['what'] for e in self.detail(4)['events']]
        self.assertEqual(whats, ['receive', 'status', 'status', 'status'])
        # The lead who assigned it may not change its status (V2: assignee, owners and administrators).
        self.refused(403, 2, tx.set_status, {'status': 'progress'})
        self.call(1, tx.set_status, {'status': 'progress'})
        self.refused(400, 4, tx.set_status, {'status': 'late'})

    def test_receive_and_ask_again(self):
        self.refused(409, 2, tx.reack)                                              # not acknowledged yet
        self.call(4, tx.set_status, {'status': 'receive'})
        self.assertTrue(self.task()['received_at'])
        self.refused(403, 4, tx.reack)                                              # only the assigner or a manager
        self.call(2, tx.reack)
        self.assertIsNone(self.task()['received_at'])
        self.assertEqual(self.detail(2)['events'][-1]['what'], 'reack')

    def test_files_draft_submit_approve_and_versions(self):
        out = self.call(4, tx.upload, '图\\a.pdf', b'%PDF-1', False)
        fid = out['id']
        self.assertEqual((out['name'], out['state'], out['version']), ('a.pdf', 'draft', 1))
        self.assertEqual(self.detail(2)['files'], [])                              # a draft is the uploader's own
        self.assertEqual(len(self.detail(4)['files']), 1)
        self.refused(403, 2, tx.file_step, fid, 'submit', {})
        self.call(4, tx.file_step, fid, 'submit', {})
        self.refused(409, 4, tx.upload, 'a.pdf', b'x', False)                       # no new version while in review
        self.refused(403, 4, tx.file_step, fid, 'approve', {})                      # not the uploader
        self.refused(400, 2, tx.file_step, fid, 'return', {'note': ''})             # a return needs a reason
        self.call(2, tx.file_step, fid, 'return', {'note': '图框不对'})
        f = self.detail(4)['files'][0]
        self.assertEqual((f['state'], f['note'], f['can_submit']), ('returned', '图框不对', True))
        out = self.call(4, tx.upload, 'a.pdf', b'%PDF-2', False)
        self.assertEqual((out['id'], out['version'], out['state']), (fid, 2, 'draft'))
        self.call(4, tx.file_step, fid, 'submit', {})
        d = self.detail(2)
        self.assertTrue(d['files'][0]['can_decide'])
        self.call(2, tx.file_step, fid, 'approve', {})
        f = self.detail(1)['files'][0]
        self.assertEqual((f['state'], f['version'], [v['version'] for v in f['versions']]), ('approved', 2, [2, 1]))
        self.refused(409, 4, tx.drop_file, fid)                                     # approved files stay
        with wf.database(self.path) as db:
            name, blob = tx.file_blob(db, wf.one(db, 'members', 1), 'task', self.tid, fid, 1)
            self.assertEqual((name, blob), ('a.pdf', b'%PDF-1'))
            summary = tx.summary(db, wf.one(db, 'members', 2))
        self.assertEqual(summary['counts'][f'task:{self.tid}']['files'], 1)
        self.refused(413, 4, tx.upload, 'b.bin', b'', False)
        brief = self.call(2, tx.upload, '协议.pdf', b'%PDF', False)                 # the assigner's file needs no approval
        self.assertEqual(brief['state'], 'brief')
        self.assertIn('brief', [f['state'] for f in self.detail(4)['files']])

    def test_comments_mentions_and_attachments(self):
        att = self.call(4, tx.upload, 'photo.png', b'png', True)['id']
        self.assertEqual(self.detail(2)['files'], [])                              # not shown until it is posted
        self.refused(409, 4, tx.comment, {'body': 'x', 'mentions': [5]})            # 李四 cannot see the task
        self.refused(400, 4, tx.comment, {'body': '  '})
        out = self.call(4, tx.comment, {'body': '@袁组长 请看照片', 'mentions': [2, 4], 'files': [att]})
        self.assertEqual(out['mentions'], [2])
        d = self.detail(2)
        self.assertEqual((d['comments'][0]['files'], d['files'][0]['state']), ([att], 'attached'))
        self.refused(409, 2, tx.comment, {'body': '', 'files': [att]})              # someone else's attachment
        self.refused(403, 2, tx.drop_comment, out['id'])                            # a lead may delete only own comments
        self.call(1, tx.drop_comment, out['id'])                                    # the owner may
        self.assertEqual((self.detail(4)['comments'], self.detail(4)['files']), ([], []))

    def test_link_refs_and_rights(self):
        self.call(4, tx.set_link, {'project_id': self.pid, 'step_key': 'drawings', 'designer_id': 4})
        with wf.database(self.path) as db:
            links = tx.summary(db, wf.one(db, 'members', 1))['links']
        self.assertEqual(links, [{'key': f'task:{self.tid}', 'project_id': self.pid, 'step_key': 'drawings', 'designer_id': 4, 'flow_id': None}])
        self.refused(400, 4, tx.set_link, {'project_id': self.pid, 'step_key': 'nope'})
        self.refused(404, 4, tx.set_link, {'project_id': self.pid, 'step_key': 'drawings', 'flow_id': 999999})
        self.refused(404, 5, tx.set_link, {'project_id': self.pid, 'step_key': 'drawings'})
        self.call(2, tx.set_link, {})
        self.assertIsNone(self.detail(4)['link'])
        with wf.database(self.path, True) as db:
            card = db.execute('INSERT INTO project_files(project_id,owner_id,category,name,version) VALUES (?,?,?,?,1)', (self.pid, 4, 'brief', '交底.pdf')).lastrowid
        self.call(2, tx.add_ref, {'ref_kind': 'card', 'ref_id': card, 'version': 1, 'project_id': self.pid})
        refs = self.detail(4)['refs']
        self.assertEqual([r['label'] for r in refs], ['交底.pdf'])
        self.call(4, tx.drop_ref, refs[0]['id'])
        self.assertEqual(self.detail(4)['refs'], [])

    def test_edit_and_formatted_description(self):
        self.refused(403, 4, tx.edit, {'title': '改名'})                            # the assignee does not edit the brief
        self.call(2, tx.edit, {'title': '信号回路图 A 版', 'due_at': '2099-02-01',
                               'description_html': '<p>按<b>协议</b></p><script>x()</script><a href="javascript:x">y</a>'})
        t = self.task()
        self.assertEqual((t['title'], t['due_at'], t['description']), ('信号回路图 A 版', '2099-02-01', '按协议\ny'))
        self.assertEqual(self.detail(4)['description_html'], '<p>按<strong>协议</strong></p>y')
        self.refused(400, 2, tx.edit, {'due_at': '2099-02-30'})

    def test_personal_task(self):
        self.call(4, tx.set_status, {'status': 'progress'}, kind='personal')
        self.call(4, tx.set_status, {'status': 'done'}, kind='personal')
        with wf.database(self.path) as db:
            row = db.execute('SELECT status,progress FROM personal_tasks WHERE id=?', (self.pt,)).fetchone()
        self.assertEqual(tuple(row), ('done', 100))
        out = self.call(4, tx.upload, 'note.txt', b'hi', False, kind='personal')
        self.assertEqual(out['state'], 'attached')                                  # no approval for a personal task
        self.refused(409, 4, tx.file_step, out['id'], 'submit', {}, kind='personal')
        self.refused(404, 2, tx.set_status, {'status': 'done'}, kind='personal')    # only its owner sees it
        self.call(4, tx.set_link, {'project_id': self.pid, 'step_key': 'brief'}, kind='personal')
        self.assertEqual(self.detail(4, 'personal')['link']['step_key'], 'brief')

    def test_cross_team_request_carries_over(self):
        with wf.database(self.path, True) as db:
            db.execute("INSERT INTO members(id,username,name,password_hash,role,team,manager_id,active) VALUES (11,'liu','刘主任','x','admin','管理',1,1)")
            lead = wf.one(db, 'members', 2)
            out = wf.create_tasks(db, lead, dict(project_id=self.pid, assignee_ids=[5], title='结构配合', description='', due_at='2099-01-01', cc_id=11))
        rid = out['request_ids'][0]
        self.call(2, tx.set_link, {'project_id': self.pid, 'step_key': 'interface'}, kind='request', item=rid)
        self.call(2, tx.upload, 'brief.docx', b'doc', False, kind='request', item=rid)
        with wf.database(self.path, True) as db:
            approver = wf.one(db, 'members', 3)
            task_id = wf.decide_dispatch(db, approver, rid, {'decision': 'approve'})['task_id']
        d = self.detail(5, item=task_id)
        self.assertEqual((d['link']['step_key'], [f['state'] for f in d['files']]), ('interface', ['brief']))  # the requester's file is part of the brief
        self.assertFalse(d['files'][0]['can_submit'])


if __name__ == '__main__':
    unittest.main(verbosity=1)
