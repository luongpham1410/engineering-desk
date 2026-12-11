import os
import json
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

import workflow as wf
from host_console import ROOT, Service
from host_monitor import HostMonitor
from host_storage import Mirror, checked_path
import project_files
from test_workflow import Client


class HostConsoleTests(unittest.TestCase):
    def test_storage_hierarchy_versions_and_private_draft_cleanup(self):
        with tempfile.TemporaryDirectory() as temp:
            database=Path(temp)/'fixture.sqlite3'
            wf.initialize(database,True)
            mirror=Mirror(database)
            source=Path(temp)/'upload.bin'
            with wf.database(database,True) as db:
                user=wf.one(db,'members',5)
                source.write_bytes(b'first')
                file_id=project_files.save(db,user,1,5,'cost',None,None,0,'notes.txt',source)['id']
                source.write_bytes(b'second')
                project_files.save(db,user,1,5,'cost',None,file_id,1,'notes.txt',source)
            mirror.sync()
            tree=json.loads(mirror.index.read_text('utf-8'))['tree']
            card=tree['projects']['1']['cards']['cost']
            person=card['people']['5']
            self.assertEqual((person['files'],person['versions'],person['size']),(1,2,11))
            folder=checked_path(mirror.root,person['path'])
            self.assertEqual(folder.relative_to(mirror.root).parts[1],'准备03 项目物料成本分析')
            self.assertEqual(len(tuple((mirror.root/tree['projects']['1']['path']).iterdir())),len(project_files.CATEGORIES))
            first,second=sorted(folder.rglob('*.txt'))
            self.assertEqual([first.read_bytes(),second.read_bytes()],[b'first',b'second'])
            initial=first.stat().st_mtime_ns
            Mirror(database).sync()
            self.assertEqual(first.stat().st_mtime_ns,initial)
            second.write_bytes(b'host copy')
            mirror.sync()
            self.assertEqual(len(mirror.problems),1)
            self.assertEqual(second.read_bytes(),b'host copy')
            second.unlink();mirror.sync()
            self.assertEqual(second.read_bytes(),b'second')
            local=second.parent/'personal-note.txt';local.write_bytes(b'host note')
            with wf.database(database,True) as db:
                project_files.delete_draft(db,user,1,file_id,2)
            mirror.sync()
            self.assertFalse(second.exists());self.assertTrue(local.exists())
            self.assertEqual(len(json.loads((first.parent/'版本记录.json').read_text('utf-8'))),1)
            with self.assertRaises(ValueError):
                checked_path(mirror.root,'../other')

    def test_session_presence_and_restart_gate(self):
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as temp, patch.dict(os.environ, LOCALAPPDATA=temp):
            db_path = Path(temp) / 'fixture.sqlite3'
            wf.initialize(db_path, True)
            monitor = HostMonitor(SimpleNamespace(db_path=db_path, server_port=1, allow_lan=True), [])
            with wf.database(db_path, True) as db:
                first, second, expired = (wf.start_session(db, i, None) for i in (2, 2, 3))
            for token in (first, second, expired):
                monitor.seen(token)
            with patch('host_monitor.time.monotonic',return_value=time.monotonic()+121):
                self.assertEqual(monitor.snapshot()['users'], [])
            for token in (first, second):
                monitor.seen(token)
            self.assertEqual(len(monitor.snapshot()['users']), 1)
            with wf.database(db_path, True) as db:
                wf.end_session(db, first)
            self.assertEqual(len(monitor.snapshot()['users']), 1)
            with wf.database(db_path, True) as db:
                wf.end_session(db, second)
            self.assertEqual(monitor.snapshot()['users'], [])
            monitor.enter_request()
            monitor.request_file.touch()
            self.assertFalse(monitor.snapshot()['stopping'])
            monitor.leave_request()
            monitor.request_file.touch()
            self.assertTrue(monitor.snapshot()['stopping'])
            self.assertFalse(monitor.enter_request())

    @unittest.skipUnless(os.name == 'nt', 'Windows host')
    def test_live_start_restart_and_session(self):
        import _winapi
        with tempfile.TemporaryDirectory() as temp, patch.dict(os.environ, LOCALAPPDATA=temp, DESK_DATA=str(Path(temp)/'data')):
            root = Path(temp) / 'source'
            root.mkdir()
            with socket.socket() as probe:
                probe.bind(('127.0.0.1',0))
                port = probe.getsockname()[1]
            service = Service(root,port,sys.executable)
            wf.initialize(service.database,False)
            with wf.database(service.database,True) as db:
                wf.create_member(db,dict(username='tester',name='Tester',role='owner',team='QA'))
            script = root/'server.py'
            script.write_text(
                "from http.server import BaseHTTPRequestHandler,HTTPServer\n"
                "class H(BaseHTTPRequestHandler):\n"
                " server_version='EngineeringDesk/1.0'\n"
                " def do_GET(self):\n"
                "  self.send_response(200);self.end_headers();self.wfile.write(b'{\"demo\":false,\"workstation\":\"lan-host\"}')\n"
                f"HTTPServer(('127.0.0.1',{port}),H).serve_forever()\n",encoding='utf-8')
            legacy = subprocess.Popen([sys.executable,'-B',script,'--port',str(port),'--db',service.database,'--lan'],
                                      stderr=subprocess.DEVNULL)
            try:
                for _ in range(10):
                    if service.status()[0]=='legacy':
                        break
                    time.sleep(.2)
                self.assertEqual(service.status()[0],'legacy')
                script.write_text("import runpy,sys\nsys.path.insert(0,"+repr(str(ROOT))+")\n"
                                  "runpy.run_path("+repr(str(ROOT/'server.py'))+",run_name='__main__')",encoding='utf-8')
                service.restart(service.status())
                legacy.wait(3)
                client = Client(f'http://127.0.0.1:{port}')
                self.assertEqual(client.request('/api/login',{'username':'tester'})[0],200)
                for _ in range(40):
                    mode, data = service.status()
                    if data.get('users'):
                        break
                    time.sleep(.15)
                self.assertEqual([u['name'] for u in data['users']],['Tester'])
                service.restart((mode,data))
                new = service.status()
                self.assertEqual(new[0],'online')
                self.assertNotEqual(new[1]['pid'],data['pid'])
                self.assertEqual(client.request('/api/session')[1]['user']['name'],'Tester')
            finally:
                if legacy.poll() is None:
                    legacy.terminate()
                    legacy.wait(5)
                status = service.snapshot()
                if status:
                    handle = _winapi.OpenProcess(_winapi.SYNCHRONIZE,False,status['pid'])
                    try:
                        (service.directory/('restart-'+status['instance'])).touch()
                        self.assertEqual(_winapi.WaitForSingleObject(handle, 10000),0)
                    finally:
                        _winapi.CloseHandle(handle)
