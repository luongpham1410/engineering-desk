"""LAN direct-connect and useful HTTP diagnostics for the desktop workbench."""
import os
import json
from tempfile import TemporaryDirectory
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
import threading
import unittest
from unittest.mock import patch
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent / 'desktop'))
import app


class WorkbenchHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != '/api/session':
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(self.server.session)

    def log_message(self, *_args):
        pass


class ProxyHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.server.hits += 1
        self.send_error(502, 'proxy is unavailable')

    def log_message(self, *_args):
        pass


class DesktopNetworkTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workbench = ThreadingHTTPServer(('127.0.0.1', 0), WorkbenchHandler)
        cls.workbench.session = b'{"demo":false,"user":null,"passwordless":true,"limits":{}}'
        cls.proxy = ThreadingHTTPServer(('127.0.0.1', 0), ProxyHandler)
        cls.proxy.hits = 0
        for server in (cls.workbench, cls.proxy):
            threading.Thread(target=server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.workbench.shutdown()
        cls.proxy.shutdown()

    def setUp(self):
        self.proxy.hits = 0
        self.environment = patch.dict(os.environ, {
            'HTTP_PROXY': f'http://127.0.0.1:{self.proxy.server_port}',
            'http_proxy': f'http://127.0.0.1:{self.proxy.server_port}',
            'NO_PROXY': '',
            'no_proxy': '',
        })
        self.environment.start()
        self.opener = patch.object(urllib.request, '_opener', None)
        self.opener.start()
        self.logs = patch.object(app, 'log')
        self.logs.start()

    def tearDown(self):
        self.logs.stop()
        self.opener.stop()
        self.environment.stop()

    def test_private_workbench_probe_bypasses_system_proxy(self):
        base = f'http://127.0.0.1:{self.workbench.server_port}'
        self.assertTrue(app.probe(base))
        self.assertEqual(self.proxy.hits, 0)

    def test_public_host_keeps_proxy_and_reports_http_status(self):
        result = app.connection_problem('http://example.invalid:49183')
        self.assertEqual(self.proxy.hits, 1)
        self.assertIn('HTTP 502', result)

    def test_browser_entry_and_bom_settings(self):
        base = f'http://127.0.0.1:{self.workbench.server_port}'
        link = base + '/join?from=department#login'
        with TemporaryDirectory() as scratch:
            path = Path(scratch) / 'settings.json'
            path.write_text(json.dumps({'server': link, 'pet_scale': 1.4}), encoding='utf-8-sig')
            with patch.object(app, 'CONF_FILE', path):
                cfg = app.load_settings()
        self.assertEqual(cfg['pet_scale'], 1.4)
        self.assertEqual(cfg['server'], base)
        self.assertEqual(app.Bridge(None).test_server(link), {'ok': True, 'name': base})
        self.assertEqual(app.ensure_server({'server': link}), (base, None))

    def test_authority_and_invalid_inputs(self):
        for address, origin in [('HTTPS://Workbench.EXAMPLE:443/index.html', 'https://workbench.example'),
                                ('workbench:49183/join', 'http://workbench:49183'),
                                ('http://[::1]/', 'http://[::1]')]:
            self.assertEqual(app.server_origin(address), origin)
        for address in ['', 'http://[bad', 'file://host/share', 'https://person@host',
                        'http://host:abc', 'http://host:70000', 'http://host\\other']:
            self.assertFalse(app.Bridge(None).test_server(address)['ok'], address)

    def test_failed_switch_preserves_last_working_settings(self):
        shell = app.Shell(dict(app.DEFAULTS))
        before = shell.cfg.copy()
        with patch.object(app, 'write_settings') as save, patch.object(shell, 'set_autostart') as autorun:
            result = shell.apply_settings({'server': 'http://example.invalid:49183/join', 'pet': False})
        self.assertFalse(result['ok'])
        self.assertIn('HTTP 502', result['message'])
        self.assertEqual(shell.cfg, before)
        self.assertEqual(shell.base, before['server'])
        save.assert_not_called()
        autorun.assert_not_called()

    def test_demo_and_unrelated_sessions(self):
        base = f'http://127.0.0.1:{self.workbench.server_port}'
        with patch.object(self.workbench, 'session', b'{"demo":true,"user":null,"passwordless":true,"limits":{}}'):
            self.assertTrue(app.probe(base))
        for body in (b'<html>login</html>', b'{"user":null}', b'{"demo":false,"user":null}'):
            with patch.object(self.workbench, 'session', body):
                self.assertFalse(app.probe(base))

if __name__ == '__main__':
    unittest.main()
