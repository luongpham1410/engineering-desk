"""End-to-end HTTP regression tests with isolated SQLite files."""
from concurrent.futures import ThreadPoolExecutor
from http.cookiejar import CookieJar
import json
from pathlib import Path
import tempfile
import threading
import time
import unittest
from urllib.parse import quote
from urllib.request import Request, build_opener, HTTPCookieProcessor
from urllib.error import HTTPError

from server import LocalServer
import workflow as wf


class Client:
    def __init__(self, url):
        self.url = url
        self.opener = build_opener(HTTPCookieProcessor(CookieJar()))

    def request(self, path, data=None, method=None, *, upload=None, origin=None, folder='', root=''):
        headers = {'Origin': self.url if origin is None else origin}
        body = None
        if upload:
            name, notice, content = upload
            headers['Content-Type'] = 'application/octet-stream'
            headers['X-Filename'] = quote(name, safe='')
            headers['X-Note'] = quote(notice, safe='')
            if folder:
                headers['X-Folder'] = quote(folder, safe='')
            if root:
                headers['X-Root'] = quote(root, safe='')
            body = content
        elif data is not None:
            headers['Content-Type'] = 'application/json'
            body = json.dumps(data).encode('utf-8')
        try:
            response = self.opener.open(Request(self.url + path, body, headers, method=method), timeout=60)
        except HTTPError as error:
            response = error
        with response:
            result = response.read()
            if response.headers.get_content_type() == 'application/json':
                result = json.loads(result)
            return response.status, result


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.path = self.root / 'demo.sqlite3'
        wf.initialize(self.path, True)
        self.url = self.serve(self.path, True)
        self.owner = Client(self.url)

    def serve(self, path, demo):
        server = LocalServer(('127.0.0.1', 0), path, demo)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 5)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f'http://127.0.0.1:{server.server_port}'

    def call(self, client, path, data=None, method=None, expected=200, **extra):
        status, result = client.request('/api/' + path, data, method, **extra)
        self.assertEqual(status, expected, (path, result))
        return result

    def as_user(self, user_id):
        client = Client(self.url)
        self.call(client, 'demo-login', {'userId': user_id})
        return client

    def project(self, **extra):
        return dict(code='QA-001', name='验收新项目', description='首版测试', status='active', **extra)

    def new_task(self, client, project_id, assignees, parent_id=None, due='2099-11-28T17:00', expected=200):
        return self.call(client, 'tasks', dict(project_id=project_id, title='核对尺寸', description='文字派工内容',
                                              assignee_ids=assignees, due_at=due, parent_id=parent_id), expected=expected)

    def test_project_create_edit_member_view_and_persistence(self):
        project_id = self.call(self.owner, 'projects', self.project())['id']
        self.call(self.owner, 'projects', self.project(), expected=409)
        self.call(self.owner, 'projects/' + str(project_id), {**self.project(), 'description': '补充客户修改要求'}, 'PATCH')
        task_id = self.new_task(self.owner, project_id, [6])['id']
        self.call(self.owner, 'projects/' + str(project_id), {**self.project(), 'status': 'closed'}, 'PATCH', expected=409)
        with wf.database(self.path) as db:
            self.assertEqual(wf.one(db, 'projects', project_id)['description'], '补充客户修改要求')
        member = self.call(self.owner, 'members/6')
        self.assertIn(project_id, {p['id'] for p in member['projects']})
        self.assertTrue(any(t['id'] == task_id for t in member['tasks']))
        chen = self.as_user(6)
        self.call(chen, 'members/6', expected=403)
        self.call(chen, f'tasks/{task_id}', {'status': 'done'}, 'PATCH')
        self.call(self.owner, 'projects/' + str(project_id), {**self.project(), 'status': 'closed'}, 'PATCH')
        self.assertNotIn(project_id, {p['id'] for p in self.call(self.owner, 'members/6')['projects']})
        wf.initialize(self.path, True)
        self.assertTrue(any(p['id'] == project_id for p in self.call(self.owner, 'state')['projects']))

    def test_author_can_reupload_while_in_review(self):
        author, checker = self.as_user(4), self.as_user(2)
        drawing_id = self.create_drawing(author, None)
        path = f'drawings/{drawing_id}'
        self.call(author, path + '/submit', upload=('v1.dxf', '', b'0\nEOF\n'))
        detail = self.call(author, path)['drawing']
        self.assertEqual(detail['status'], 'checking')
        # 待标准化时设计人常规提交入口关闭，但保留「上传新版本」入口
        self.assertFalse(detail['can_submit'])
        self.assertTrue(detail['can_reupload'])
        self.call(author, path + '/submit', upload=('v2.dxf', '图纸有误，重新上传', b'0\nSECTION\n0\nEOF\n'))
        result = self.call(author, path)['drawing']
        self.assertEqual(result['version'], 2)
        self.assertEqual(result['status'], 'checking')
        # 审批人没有上传入口，版本流水保留
        self.assertFalse(self.call(checker, path)['drawing']['can_reupload'])
        self.assertEqual([v['version'] for v in self.call(author, path)['versions']], [2, 1])

    def batch(self, client, project_id, name, content, *, note='', folder='', root='', checker=2,
              reviewer=6, approver='', stamper=3, expected=200):
        query = (f'project={project_id}&checker={checker}&reviewer={reviewer}'
                 f'&approver={approver}&stamper={stamper}&note={quote(note)}')
        return self.call(client, 'drawings/batch?' + query, upload=(name, note, content),
                         folder=folder, root=root, expected=expected)

    def test_folder_batch_creates_versions_and_skips_duplicates(self):
        author = self.as_user(4)
        first = self.batch(author, 1, '支架.dwg', b'AC1032' + b'A' * 512, folder='焊接件')
        self.assertEqual(first['action'], 'created')
        self.assertEqual(first['code'], '支架')
        # 同一份内容再传一次不会堆版本
        self.assertEqual(self.batch(author, 1, '支架.dwg', b'AC1032' + b'A' * 512)['action'], 'unchanged')
        # 内容变了：自动升版，来源目录保留
        changed = self.batch(author, 1, '支架.dwg', b'AC1032' + b'B' * 512)
        self.assertEqual((changed['action'], changed['version']), ('versioned', 2))
        self.assertTrue(changed['restarted'])
        detail = self.call(author, f"drawings/{changed['drawing_id']}")
        self.assertEqual(detail['drawing']['folder'], '焊接件')
        self.assertEqual([v['version'] for v in detail['versions']], [2, 1])
        # 不是设计人：同名图号跳过，不覆盖别人的图
        skipped = self.batch(self.as_user(6), 1, '支架.dwg', b'AC1032' + b'C' * 512)
        self.assertEqual(skipped['action'], 'skipped')
        self.assertEqual(self.call(author, f"drawings/{changed['drawing_id']}")['drawing']['version'], 2)
        # 一个文件一张图纸
        self.assertEqual(self.batch(author, 1, '底座.dwg', b'AC1032' + b'D' * 64)['action'], 'created')
        codes = {d['code'] for d in self.call(author, 'state')['drawings']}
        self.assertTrue({'支架', '底座'} <= codes)
        # 不同子目录里的同名图是两张图纸
        self.assertEqual(self.batch(author, 1, '底板.dwg', b'AC1032' + b'E' * 64, folder='部件A')['action'], 'created')
        self.assertEqual(self.batch(author, 1, '底板.dwg', b'AC1032' + b'F' * 64, folder='部件B')['action'], 'created')
        codes = {d['code'] for d in self.call(author, 'state')['drawings']}
        self.assertIn('底板 (2)', codes)
        # 非图纸格式直接拒绝
        self.batch(author, 1, '说明.txt', b'hello', expected=400)

    def wait_job(self, client, job_id, timeout=60):
        deadline = time.time() + timeout
        while time.time() < deadline:
            job = self.call(client, f'stamp-jobs/{job_id}')
            if job['state'] != 'running':
                return job
            time.sleep(0.05)
        self.fail('盖章任务超时')

    def test_folder_is_one_package_reviewed_and_stamped_together(self):
        author, checker, reviewer, stamper = [self.as_user(i) for i in (4, 2, 6, 3)]
        files = [('支架.dwg', b'AC1032' + b'A' * 128), ('底座.dwg', b'AC1032' + b'B' * 128),
                 ('面板.dwg', b'AC1032' + b'C' * 128)]
        outcomes = [self.batch(author, 1, name, blob, root='检测工站图纸') for name, blob in files]
        self.assertTrue(all(item['action'] == 'created' for item in outcomes), outcomes)
        set_id = outcomes[0]['set_id']
        self.assertTrue(set_id)
        self.assertEqual({item['set_id'] for item in outcomes}, {set_id})
        # 一个文件夹＝一个图纸包：包内图纸先保持草稿，等整包提交
        state = self.call(author, 'state')
        package = next(s for s in state['sets'] if s['id'] == set_id)
        self.assertEqual((package['name'], package['count'], package['status']), ('检测工站图纸', 3, 'draft'))
        self.assertEqual({d['status'] for d in state['drawings'] if d['set_id'] == set_id}, {'draft'})
        detail = self.call(author, f'sets/{set_id}')
        self.assertEqual(len(detail['drawings']), 3)
        self.assertTrue(detail['set']['can_submit'])
        # 只有包的设计人可以整包提交；标准化员在提交前没有可审的
        self.call(checker, f'sets/{set_id}/submit', {}, expected=403)
        self.assertEqual(self.call(author, f'sets/{set_id}/submit', {})['count'], 3)
        state = self.call(author, 'state')
        self.assertEqual(next(s for s in state['sets'] if s['id'] == set_id)['status'], 'checking')
        self.assertEqual({d['status'] for d in state['drawings'] if d['set_id'] == set_id}, {'checking'})
        # 包内图纸不再单独审签，主任工程师签一次＝整包三张
        drawing_id = detail['drawings'][0]['id']
        self.assertFalse(self.call(checker, f'drawings/{drawing_id}')['drawing']['can_decide'])
        self.call(checker, f'drawings/{drawing_id}/decision',
                  dict(decision='approve', note='', version=1, stage='checking'), expected=403)
        self.assertEqual(self.call(checker, f'sets/{set_id}/decision',
                                   dict(decision='approve', note='整包标准化通过', stage='checking')),
                         {'status': 'reviewing', 'count': 3})
        self.call(reviewer, f'sets/{set_id}/decision', dict(decision='approve', note='同意', stage='reviewing'))
        self.assertEqual(next(s for s in self.call(stamper, 'state')['sets'] if s['id'] == set_id)['status'],
                         'awaiting_stamp')
        # 转换没完成时必须拦下：否则整包盖完，几张图只有凭据、PDF 里没章
        self.call(stamper, f'sets/{set_id}/stamp',
                  {'reference': 'SEAL-PKG-1', 'note': '整包盖章', 'pages': 'all', 'size': 0.16}, expected=409)
        # 转换彻底卡死（超过等待窗口）时放行，把没预览的按「只登记凭据」处理
        with wf.database(self.path, write=True) as db:
            db.execute("UPDATE drawing_versions SET pdf_state='pending',submitted_at=? WHERE drawing_id IN "
                       "(SELECT id FROM drawings WHERE set_id=?)",
                       ((wf.datetime.now() - wf.timedelta(hours=2)).isoformat(timespec='seconds'), set_id))
        started = self.call(stamper, f'sets/{set_id}/stamp',
                            {'reference': 'SEAL-PKG-1', 'note': '整包盖章', 'pages': 'all', 'size': 0.16})
        self.assertEqual(started['count'], 3)
        job = self.wait_job(stamper, started['job']['id'])
        self.assertEqual((job['state'], job['done'], job['registered'], job['stamped'], job['failed']),
                         ('done', 3, 3, 0, []))
        state = self.call(stamper, 'state')
        self.assertEqual(next(s for s in state['sets'] if s['id'] == set_id)['status'], 'stamped')
        self.assertEqual({d['status'] for d in state['drawings'] if d['set_id'] == set_id}, {'stamped'})
        # 已盖章的包不会再被重传覆盖
        self.assertEqual(self.batch(author, 1, '支架.dwg', b'AC1032' + b'Z' * 128, root='检测工站图纸')['action'],
                         'skipped')

    def test_project_stamp_seals_every_cleared_sheet(self):
        author, checker, reviewer, stamper = [self.as_user(i) for i in (4, 2, 6, 3)]
        for code in ('QA-P1', 'QA-P2'):
            drawing_id = self.call(author, 'drawings', dict(project_id=1, code=code, title=code, description='',
                                                            checker_id=2, reviewer_id=6, approver_id=None,
                                                            stamper_id=3))['id']
            self.call(author, f'drawings/{drawing_id}/submit', upload=(f'{code}.dxf', '', b'0\nEOF\n'))
            self.call(checker, f'drawings/{drawing_id}/decision',
                      dict(decision='approve', note='', version=1, stage='checking'))
            self.call(reviewer, f'drawings/{drawing_id}/decision',
                      dict(decision='approve', note='', version=1, stage='reviewing'))
        started = self.call(stamper, 'projects/1/stamp',
                            {'reference': 'SEAL-PRJ-1', 'note': '项目整批盖章', 'pages': 'first', 'size': 0.16})
        self.assertEqual(started['count'], 2)
        job = self.wait_job(stamper, started['job']['id'])
        self.assertEqual((job['state'], job['done'], job['registered']), ('done', 2, 2))
        statuses = {d['code']: d['status'] for d in self.call(stamper, 'state')['drawings']}
        self.assertEqual((statuses['QA-P1'], statuses['QA-P2']), ('stamped', 'stamped'))
        # 非盖章人不能发起整批盖章
        self.call(author, 'projects/1/stamp', {'reference': 'X', 'pages': 'all', 'size': 0.16}, expected=409)

    def test_reuploading_a_folder_adopts_legacy_single_sheets(self):
        author = self.as_user(4)
        for name in ('旧图A.dwg', '旧图B.dwg'):
            self.assertEqual(self.batch(author, 1, name, b'AC1032' + name.encode())['action'], 'created')
        state = self.call(author, 'state')
        self.assertFalse([d for d in state['drawings'] if d['code'].startswith('旧图') and d['set_id']])
        # 重新上传同一个文件夹：老的单张图并入图纸包，不产生重复图号
        first = self.batch(author, 1, '旧图A.dwg', b'AC1032' + '旧图A.dwg'.encode(), root='历史图纸')
        self.batch(author, 1, '旧图B.dwg', b'AC1032' + '旧图B.dwg'.encode(), root='历史图纸')
        state = self.call(author, 'state')
        package = next(s for s in state['sets'] if s['id'] == first['set_id'])
        self.assertEqual(package['count'], 2)
        self.assertEqual(sorted(d['code'] for d in state['drawings'] if d['set_id'] == first['set_id']),
                         ['旧图A', '旧图B'])
        self.assertFalse([d['code'] for d in state['drawings']
                          if not d['set_id'] and d['code'].startswith('旧图')])
        events = self.call(author, f"drawings/{first['drawing_id']}")['events']
        self.assertIn('adopted', [e['action'] for e in events])

    def test_drawing_metadata_edit_and_large_attachment(self):
        author = self.as_user(4)
        drawing_id = self.create_drawing(author, None)
        path = f'drawings/{drawing_id}'
        self.call(author, path, dict(code='QA-D-1', title='改过的名称', description=''), 'PATCH')
        self.assertEqual(self.call(author, path)['drawing']['code'], 'QA-D-1')
        # 25 MB 上限已取消：26 MB 的 DWG 也能提交
        big = b'AC1032' + b'0' * (26 * 1024 * 1024)
        self.call(author, path + '/submit', upload=('总装.dwg', '大文件', big))
        self.assertEqual(self.call(author, path)['drawing']['version'], 1)
        # 文件夹上传的图号来自文件名，审签中也允许本人纠正；其他人不行
        self.call(author, path, dict(code='QA-D-2', title='审签中改名', description=''), 'PATCH')
        self.assertEqual(self.call(author, path)['drawing']['code'], 'QA-D-2')
        self.call(self.as_user(2), path, dict(code='QA-D-3', title='x', description=''), 'PATCH', expected=403)

    def test_project_progress_steps_and_no_client_field(self):
        # 项目状态只有进行中/已关闭，「暂停」不再接受
        self.call(self.owner, 'projects', {**self.project(), 'status': 'on_hold'}, expected=400)
        # 客户字段已取消：提交了也不会落库
        project_id = self.call(self.owner, 'projects', {**self.project(), 'client': '不该保存的客户'})['id']
        with wf.database(self.path) as db:
            row = wf.one(db, 'projects', project_id)
            self.assertEqual(row['client'], '')
            self.assertEqual(row['progress'], 0)

        def progress_of(client):
            return next(p for p in self.call(client, 'state')['projects'] if p['id'] == project_id)['progress']

        self.assertEqual(self.call(self.owner, f'projects/{project_id}/progress', {'progress': 40}, 'PATCH')['progress'], 40)
        self.assertEqual(progress_of(self.owner), 40)
        # 只接受 20% 一档
        self.call(self.owner, f'projects/{project_id}/progress', {'progress': 30}, 'PATCH', expected=400)
        self.call(self.owner, f'projects/{project_id}/progress', {'progress': True}, 'PATCH', expected=400)
        self.call(self.owner, f'projects/{project_id}/progress', {'progress': 100.0}, 'PATCH', expected=400)

        # 项目参与人（普通成员也可以）能点进度；与该成员无关的项目不可见也不可改
        task_id = self.new_task(self.owner, project_id, [6])['id']
        self.call(self.as_user(6), f'projects/{project_id}/progress', {'progress': 100}, 'PATCH')
        self.assertEqual(progress_of(self.as_user(6)), 100)
        self.call(self.as_user(7), f'projects/{project_id}/progress', {'progress': 20}, 'PATCH', expected=404)

        # 已归档项目锁定进度
        self.call(self.as_user(6), f'tasks/{task_id}', {'status': 'done'}, 'PATCH')
        self.call(self.owner, f'projects/{project_id}', {**self.project(), 'status': 'closed'}, 'PATCH')
        self.call(self.owner, f'projects/{project_id}/progress', {'progress': 60}, 'PATCH', expected=409)
        # 编辑项目不会把已有进度清零
        self.assertEqual(progress_of(self.owner), 100)

    def test_hierarchy_parallel_assignment_and_access(self):
        project_id = self.call(self.owner, 'projects', self.project())['id']
        yuan_id, li_id = self.new_task(self.owner, project_id, [2, 3])['ids']
        chen_id, zhao_id, wang_id = self.new_task(self.owner, project_id, [6, 7, 8])['ids']
        yuan, li = self.as_user(2), self.as_user(3)
        # 跨专业下派已允许：组长不必只派直属组员
        cross_team = self.new_task(yuan, project_id, [5], yuan_id)['id']
        self.new_task(yuan, project_id, [4], yuan_id, due='2099-11-29T17:00', expected=400)
        self.new_task(yuan, project_id, [4], expected=403)
        self.new_task(yuan, 1, [4], yuan_id, expected=400)
        child = self.new_task(yuan, project_id, [4], yuan_id)['id']
        li_child = self.new_task(li, project_id, [5], li_id)['id']
        self.assertIn(cross_team, {t['id'] for t in self.call(self.as_user(5), 'state')['tasks']})
        self.call(yuan, f'tasks/{yuan_id}', {'status': 'done'}, 'PATCH', expected=409)
        zhang = self.as_user(4)
        tasks = self.call(zhang, 'state')['tasks']
        ids = {t['id'] for t in tasks if t['project_id'] == project_id}
        self.assertEqual(ids, {yuan_id, child})
        self.call(zhang, f'tasks/{child}', {'status': 'done'}, 'PATCH')
        self.call(self.as_user(5), f'tasks/{cross_team}', {'status': 'done'}, 'PATCH')
        self.call(yuan, f'tasks/{yuan_id}', {'status': 'done'}, 'PATCH')
        self.call(self.as_user(6), f'tasks/{chen_id}', {'status': 'progress'}, 'PATCH')
        seen = self.call(self.owner, 'state')['tasks']
        self.assertTrue({chen_id, zhao_id, wang_id, li_child} <= {t['id'] for t in seen})
        self.assertTrue(all(t['parent_id'] is None for t in seen if t['id'] in (chen_id, zhao_id, wang_id)))

    def create_drawing(self, author, approver_id):
        return self.call(author, 'drawings', dict(project_id=1, code='QA-D', title='测试图纸', description='测试版本',
                                                  checker_id=2, reviewer_id=6, approver_id=approver_id, stamper_id=3))['id']

    def approve(self, client, item, stage, version=1, expected=200, result='approve', note='通过'):
        return self.call(client, f'drawings/{item}/decision', dict(decision=result, note=note, version=version, stage=stage), expected=expected)

    def test_three_stage_return_resubmit_download_and_stamp(self):
        author, checker, reviewer, stamper = [self.as_user(id) for id in (4, 2, 6, 3)]
        drawing_id = self.create_drawing(author, None)
        path = f'drawings/{drawing_id}'
        data1 = b'0\nEOF\n\x80\x00\xff'
        data2 = b'0\nSECTION\n0\nEOF\n'
        self.call(author, path + '/submit', upload=('bad.exe', '', b'test'), expected=400)
        self.call(author, path + '/submit', upload=('原版.dxf', '初次提交', data1))
        self.call(self.as_user(8), path + '/versions/1/file', expected=404)
        self.approve(reviewer, drawing_id, 'checking', expected=403)
        self.call(stamper, path + '/stamp', {'reference': 'OLD', 'version': 1}, expected=403)
        self.approve(checker, drawing_id, 'checking')
        self.approve(reviewer, drawing_id, 'reviewing', result='return', note='', expected=400)
        self.approve(reviewer, drawing_id, 'reviewing', result='return', note='修正孔位')
        self.call(author, path + '/submit', upload=('修改版.dxf', '修正后复审', data2))
        self.approve(checker, drawing_id, 'checking', version=1, expected=409)
        self.approve(checker, drawing_id, 'checking', version=2)
        self.approve(reviewer, drawing_id, 'reviewing', version=2)
        self.assertEqual(self.call(stamper, path)['drawing']['status'], 'awaiting_stamp')
        self.call(stamper, path + '/stamp', dict(reference='STAMP-002', note='纸质章登记', version=2))
        result = self.call(author, path)
        self.assertEqual(result['drawing']['stamp_reference'], 'STAMP-002')
        self.assertEqual(result['drawing']['status'], 'stamped')
        self.assertEqual([v['filename'] for v in result['versions']], ['修改版.dxf', '原版.dxf'])
        self.assertEqual([e['action'] for e in result['events']], ['created', 'submitted', 'checked', 'returned', 'submitted', 'checked', 'reviewed', 'stamped'])
        self.assertEqual(self.call(stamper, path + '/versions/1/file'), data1)
        self.assertEqual(self.call(stamper, path + '/versions/2/file'), data2)

    def test_four_stage_serializes_parallel_approvals(self):
        author, checker, reviewer = [self.as_user(id) for id in (4, 2, 6)]
        drawing_id = self.create_drawing(author, 1)
        path = f'drawings/{drawing_id}'
        self.call(author, path + '/submit', upload=('new.dwg', '', b'AC1032\x00test'))
        self.approve(checker, drawing_id, 'checking')
        self.approve(reviewer, drawing_id, 'reviewing')
        self.assertEqual(self.call(self.owner, path)['drawing']['status'], 'approving')
        approvers = [self.as_user(1), self.as_user(1)]
        def decide(client):
            return client.request('/api/' + path + '/decision', {'decision': 'approve', 'stage': 'approving', 'version': 1})[0]
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(decide, approvers)), [200, 409])
        result = self.call(self.owner, path)
        self.assertEqual(result['drawing']['status'], 'awaiting_stamp')
        self.assertEqual(sum(e['action'] == 'approved' for e in result['events']), 1)

    def test_signatures_land_in_each_reviewer_cell(self):
        """每个审签人签在自己的格子里：设计、标准化、审核、批准各一条台账。"""
        author, checker, reviewer, approver = [self.as_user(i) for i in (4, 2, 6, 1)]
        drawing_id = self.create_drawing(author, 1)
        path = f'drawings/{drawing_id}'
        self.call(author, path + '/submit', upload=('签名测试.dwg', '', b'AC1032' + b'S' * 64))
        detail = self.call(author, path)
        self.assertEqual([(s['role'], s['name']) for s in detail['signatures']],
                         [('design', '张三')])
        self.approve(checker, drawing_id, 'checking')
        self.approve(reviewer, drawing_id, 'reviewing')
        self.approve(approver, drawing_id, 'approving')
        detail = self.call(approver, path)
        self.assertEqual([(s['role'], s['name']) for s in detail['signatures']],
                         [('design', '张三'), ('check', '袁组长'), ('review', '陈员工'), ('approve', '王总')])
        # 台账按版本隔离：重新提交的新版本只带设计一个人的签名
        self.call(author, path + '/submit', upload=('签名测试-v2.dwg', '改版', b'AC1032' + b'T' * 64))
        detail = self.call(author, path)
        self.assertEqual([(s['role'], s['name']) for s in detail['signatures']], [('design', '张三')])

    def test_package_review_signs_every_sheet(self):
        author, checker, reviewer = [self.as_user(i) for i in (4, 2, 6)]
        files = [('签A.dwg', b'AC1032' + b'A' * 64), ('签B.dwg', b'AC1032' + b'B' * 64)]
        outcomes = [self.batch(author, 1, name, blob, root='签审包') for name, blob in files]
        set_id = outcomes[0]['set_id']
        self.call(author, f'sets/{set_id}/submit', {})
        self.call(checker, f'sets/{set_id}/decision', dict(decision='approve', note='', stage='checking'))
        self.call(reviewer, f'sets/{set_id}/decision', dict(decision='approve', note='', stage='reviewing'))
        rows = []
        for item in outcomes:
            detail = self.call(reviewer, f"drawings/{item['drawing_id']}")
            rows.append([(s['role'], s['name']) for s in detail['signatures']])
        self.assertEqual(rows, [[('design', '张三'), ('check', '袁组长'), ('review', '陈员工')]] * 2)

    def test_pdf_preview_state_and_stamp_geometry(self):
        zhang = self.as_user(4)
        drawing_id = self.create_drawing(zhang, None)
        self.call(zhang, f'drawings/{drawing_id}/submit', upload=('QA-D.dwg', '首版', b'0' * 256))
        detail = self.call(zhang, f'drawings/{drawing_id}')
        self.assertIsNone(detail['preview'])
        self.assertEqual(detail['preview_state'], {'state': 'pending', 'error': '', 'version': 1, 'pages': 0})
        self.assertFalse(detail['versions'][0]['has_pdf'])
        self.call(zhang, f'drawings/{drawing_id}/versions/1/pdf', expected=404)
        self.call(zhang, f'drawings/{drawing_id}/versions/1/pages/1', expected=404)
        # 预览只有本图纸的设计人可见
        self.call(self.as_user(7), f'drawings/{drawing_id}/versions/1/pdf', expected=404)

        # 模拟转换完成；不带 pdf 参数的状态更新不能清空已存 PDF
        with wf.database(self.path, write=True) as db:
            wf.set_version_pdf(db, drawing_id, 1, 'ready', b'%PDF-1.4 demo', 2)
            wf.set_version_pdf(db, drawing_id, 1, 'ready')
            stored = db.execute('SELECT pdf FROM drawing_versions WHERE drawing_id=? AND version=1',
                                (drawing_id,)).fetchone()['pdf']
            self.assertEqual(bytes(stored), b'%PDF-1.4 demo')
        detail = self.call(zhang, f'drawings/{drawing_id}')
        self.assertEqual(detail['preview'], {'version': 1, 'pages': 2, 'signRev': '', 'stamped': False})
        status, blob = zhang.request(f'/api/drawings/{drawing_id}/versions/1/pdf')
        self.assertEqual((status, blob), (200, b'%PDF-1.4 demo'))

        # 走完三级审签后嵌入带章 PDF
        self.approve(self.as_user(2), drawing_id, 'checking')
        self.approve(self.as_user(6), drawing_id, 'reviewing')
        with wf.database(self.path, write=True) as db:
            wf.record_stamp(db, wf.one(db, 'members', 3), drawing_id,
                            dict(reference='SEAL-1', note='现场盖章', version=1),
                            b'%PDF-1.4 stamped', dict(page=1, x=0.4, y=0.5, size=0.12))
        sun = self.as_user(3)
        detail = self.call(sun, f'drawings/{drawing_id}')
        self.assertTrue(detail['drawing']['has_stamped_pdf'])
        self.assertNotIn('stamped_pdf', detail['drawing'])
        self.assertEqual(detail['preview']['stamped'], True)
        self.assertEqual(detail['drawing']['stamp_page'], 1)
        self.assertEqual(detail['drawing']['stamp_size'], 0.12)
        status, blob = sun.request(f'/api/drawings/{drawing_id}/stamped.pdf')
        self.assertEqual((status, blob), (200, b'%PDF-1.4 stamped'))
        self.assertFalse(any('stamped_pdf' in item for item in self.call(sun, 'state')['drawings']))

        # 无预览格式仍可登记盖章凭据，但不嵌入 PDF
        other = self.call(zhang, 'drawings', dict(project_id=1, code='QA-D3', title='无预览图纸',
                                                 description='', checker_id=2, reviewer_id=6,
                                                 approver_id=None, stamper_id=3))['id']
        self.call(zhang, f'drawings/{other}/submit', upload=('QA-D3.step', '首版', b'ISO-10303-21;'))
        self.assertEqual(self.call(zhang, f'drawings/{other}')['preview_state']['state'], 'none')
        self.approve(self.as_user(2), other, 'checking')
        self.approve(self.as_user(6), other, 'reviewing')
        result = self.call(self.as_user(3), f'drawings/{other}/stamp',
                           dict(reference='SEAL-2', note='线下盖章', version=1))
        self.assertEqual(result, {'ok': True, 'stamped': False})
        # 已盖章的图纸不能重复盖章
        self.call(self.as_user(3), f'drawings/{other}/stamp',
                  dict(reference='SEAL-3', note='', version=1, page=0, x=0.5, y=0.5, size=0.12), expected=403)
        # 印章位置越界由工作流层拒绝
        with wf.database(self.path) as db:
            with self.assertRaises(wf.Problem):
                wf.record_stamp(db, wf.one(db, 'members', 3), other,
                                dict(reference='SEAL-4', note='', version=0),
                                b'%PDF', dict(page=0, x=1.4, y=0.5, size=0.12))

    def test_demo_passwords_join_page_and_new_members(self):
        session = self.call(self.owner, 'session')
        self.assertEqual(session['demoPassword'], wf.DEMO_PASSWORD)
        self.assertGreaterEqual(len(session['demoUsers']), 10)
        self.assertIn('孙七', {person['name'] for person in session['demoUsers']})
        stamper = Client(self.url)
        self.call(stamper, 'login', {'username': 'sunqi', 'password': wf.DEMO_PASSWORD})
        self.assertEqual(self.call(stamper, 'state')['user']['team'], '文控')
        status, page = stamper.request('/join')
        self.assertEqual(status, 200)
        self.assertIn('测试入口', page.decode('utf-8'))
        status, script = stamper.request('/join.js')
        self.assertEqual(status, 200)
        self.assertIn('demo-login', script.decode('utf-8'))
        self.call(stamper, 'demo-login', {'userId': 11}, expected=404)

    def test_private_authentication_and_origin(self):
        db_path = self.root / 'private.sqlite3'
        wf.initialize(db_path, False)
        credentials = dict(username='local-admin', password='test-password-only')
        with wf.database(db_path, True) as db:
            wf.create_member(db, {**credentials, 'name': '本地管理员', 'team': '管理', 'role': 'admin'})
        user = Client(self.serve(db_path, False))
        self.assertIsNone(self.call(user, 'session')['user'])
        self.call(user, 'state', expected=401)
        self.call(user, 'demo-login', {'userId': 1}, expected=403)
        self.call(user, 'login', {**credentials, 'password': 'incorrect'}, expected=401)
        self.call(user, 'login', credentials)
        self.assertEqual(self.call(user, 'state')['user']['name'], '本地管理员')
        self.call(user, 'projects', self.project(), expected=403, origin='http://example.invalid')
        self.call(user, 'members', dict(username='crew', password='test-member-password', name='电气成员', team='电气', role='member'))
        self.call(user, 'logout', {})
        self.call(user, 'state', expected=401)
        self.call(user, 'login', {'username': 'crew', 'password': 'test-member-password'})
        self.call(user, 'projects', self.project(), expected=403)
        with self.assertRaises(wf.Problem):
            wf.initialize(db_path, True)


if __name__ == '__main__':
    unittest.main()
