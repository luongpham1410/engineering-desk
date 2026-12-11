"""Set DESK_TEST_DWG to a real DWG to exercise installed CAD via the upload API."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

from pdf_tools import fitz
from test_workflow import Client, prepared_designer
import workflow as wf


@unittest.skipUnless(os.environ.get('DESK_TEST_DWG'), 'requires a DWG and registered CAD')
class DwgUpload(unittest.TestCase):
    def test_real_upload_and_preview(self):
        sample = Path(os.environ['DESK_TEST_DWG'])
        content = sample.read_bytes()
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            db = root / 'test.db'
            wf.initialize(db, False)
            with wf.database(db, True) as conn:
                for name, role in [('Owner', 'owner'), ('Checker', 'member'), ('Reviewer', 'admin'),
                                   ('Designer', 'member'), ('Office', 'member')]:
                    wf.create_member(conn, dict(username=name, name=name, role=role, team='QA'))
            env = {**os.environ, 'DESK_DATA': str(root / 'data'), 'PYTHONIOENCODING': 'utf8'}
            with subprocess.Popen([sys.executable, '-B', '-u', 'server.py', '--port', '0', '--db', str(db)],
                                  cwd=Path(__file__).parent, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                  encoding='utf8', env=env) as service:
                try:
                    url = next(line[line.index('http://'):].strip() for line in service.stdout if 'http://127.0.0.1:' in line)
                    owner, designer = Client(url), Client(url)

                    def call(client, path, body=None, **kwargs):
                        status, result = client.request('/api/' + path, body, **kwargs)
                        self.assertEqual(status, 200, (path, result))
                        return result

                    call(owner, 'login', {'username': 'Owner'})
                    call(designer, 'login', {'username': 'Designer'})
                    info = call(owner, 'converter?refresh=1')
                    self.assertTrue(info['ready'], info['reason'])
                    project = call(owner, 'projects', dict(code='CAD-QA', name='CAD QA', status='active',
                                                           reviewer_id=3, approver_id=1, stamper_id=5))['id']
                    task = call(owner, 'tasks', dict(project_id=project, title='CAD QA', due_at='2099-12-01', assignee_ids=[4]))['id']
                    call(designer, f'tasks/{task}/receive', {})
                    with wf.database(db, True) as conn:
                        prepared_designer(conn, project, 4)
                    drawing = call(designer, f'drawings/batch?project={project}&checker=2',
                                   upload=(sample.name, '', content))['drawing_id']
                    path = f'drawings/{drawing}'
                    deadline = time.monotonic() + 600
                    while time.monotonic() < deadline:
                        detail = call(designer, path)
                        state = detail['preview_state']
                        if state['state'] in ('ready', 'failed'):
                            break
                        time.sleep(1)
                    self.assertEqual(state['state'], 'ready', state)
                    with fitz.open(stream=call(designer, path + '/versions/1/pdf'), filetype='pdf') as pdf:
                        self.assertGreater(len(pdf), 0)
                        self.assertEqual(len(pdf), detail['preview']['pages'])
                        png = fitz.Pixmap(call(designer, path + '/versions/1/pages/1'))
                        self.assertGreater(png.width, 0)
                        self.assertLess(png.color_topusage()[0], 1)
                        print(f"CAD {info['kernel']} / {info['current']['name']} / {len(pdf)} pages / {png.width}x{png.height}", flush=True)
                finally:
                    service.terminate()
                    service.wait(timeout=10)
