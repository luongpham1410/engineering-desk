"""Local HTTP entry point. Start with: python server.py --demo"""
import argparse
from contextlib import contextmanager
from datetime import datetime
from getpass import getpass
import hashlib
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit
import re
import shutil
import socket
import sqlite3
import sys
import threading
import uuid

import workflow as wf
import converter

ROOT = Path(__file__).resolve().parent
ASSETS = {'/': ('index.html', 'text/html; charset=utf-8'),
          '/index.html': ('index.html', 'text/html; charset=utf-8'),
          '/app.js': ('app.js', 'text/javascript; charset=utf-8'),
          '/styles.css': ('styles.css', 'text/css; charset=utf-8'),
          '/join': ('join.html', 'text/html; charset=utf-8'),
          '/join.html': ('join.html', 'text/html; charset=utf-8'),
          '/join.js': ('join.js', 'text/javascript; charset=utf-8'),
          # 桌面外壳的桌宠页：与主站同源，直接复用登录 Cookie。
          '/pet': ('desktop/pet.html', 'text/html; charset=utf-8'),
          '/pet.js': ('desktop/pet.js', 'text/javascript; charset=utf-8')}
MATCH = re.compile(r'^/api/(projects|members|tasks|drawings|sets)/([1-9][0-9]{0,14})(?:/(submit|decision|stamp|progress|reconvert|versions/([1-9][0-9]{0,14})/file))?$')
JOB_MATCH = re.compile(r'^/api/stamp-jobs/([0-9a-f]{12})$')
BUNDLE_MATCH = re.compile(r'^/api/sets/([1-9][0-9]{0,14})/bundle(\.pdf)?$')
PDF_MATCH = re.compile(r'^/api/drawings/([1-9][0-9]{0,14})/(?:versions/([1-9][0-9]{0,14})/(file|pdf|pages/([1-9][0-9]{0,4}))|stamped\.pdf)$')
COOKIE = 'engineering_session'
DEMO_PAUSE = 'engineering_demo_pause'
# A package of a hundred sheets takes longer than one HTTP request should live,
# so sealing runs in the background and the page watches these counters.
STAMP_JOBS = {}
STAMP_JOB_LIMIT = 40


def local_addresses():
    addresses = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            addresses.add(info[4][0])
    except OSError:
        pass
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(('10.255.255.255', 1))
            addresses.add(probe.getsockname()[0])
    except OSError:
        pass
    return sorted(address for address in addresses if not address.startswith('127.'))


def stamped_bundle_name(project, package):
    day = datetime.now().strftime('%Y%m%d')
    safe = re.sub(r'[\\/:*?"<>|]+', '-', f"{project['code']}-{package['name']}")
    return f'{safe}-带章-{day}.pdf'


def build_bundle(location, user, set_id):
    """Merge every sealed sheet of a package into one printable PDF.

    The cover sheet makes the print run self-explanatory: which project, which
    package, how many sheets, and when it was sealed.
    """
    with wf.database(location) as db:
        package = wf.one(db, 'drawing_sets', set_id)
        project = wf.one(db, 'projects', package['project_id'])
        wf.require(wf.can_view_project(db, user, package['project_id']), '记录不存在或不可访问。', 404)
        members = wf.stamped_members(db, set_id)
        wf.require(members, '这个图纸包还没有盖完章，暂时不能生成整包 PDF。', 409)
        members.sort(key=lambda item: natural_key(item['code']))
        people = []
        for label, key in (('设计', 'author_id'), ('标准化', 'checker_id'), ('审核', 'reviewer_id'),
                           ('批准', 'approver_id'), ('盖章', 'stamper_id')):
            if not package.get(key):
                continue
            person = db.execute('SELECT name FROM members WHERE id=?', (package[key],)).fetchone()
            if person:
                people.append(f'{label} {person["name"]}')
        sealed_at = package['updated_at']
        names = [item['code'] for item in members]
    scratch = converter.DATA / 'tmp' / f'bundle-{uuid.uuid4().hex[:8]}'
    scratch.mkdir(parents=True, exist_ok=True)
    try:
        files = []
        for index, item in enumerate(members, 1):
            # 一张一张读：整包里可能有好几张 30 MB 的大图，不能一口气全摊在内存里。
            with wf.database(location) as db:
                blob = wf.stamped_blob(db, item['id'])
            path = scratch / f'{index:04d}.pdf'
            path.write_bytes(blob)
            files.append(path)
        target = converter.BUNDLES / f"set-{set_id}-{uuid.uuid4().hex[:8]}.pdf"
        cover = {'title': f"图纸包：{package['name']}",
                 'subtitle': f"{project['code']} · {project['name']}",
                 'lines': [f'图纸张数：{len(files)} 张',
                           f'盖章时间：{sealed_at.replace("T", " ")[:16]}',
                           '图纸编号：' + ('、'.join(names[:3]) + (f' 等 {len(names)} 张' if len(names) > 3 else '')),
                           '签署：' + '　'.join(people) if people else '']}
        result = converter.merge(files, target, cover)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    stat = target.stat()
    digester = hashlib.sha256()
    with target.open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            digester.update(chunk)
    digest = digester.hexdigest()
    filename = stamped_bundle_name(project, package)
    with wf.database(location, write=True) as db:
        old = [row['path'] for row in wf.rows(db, 'SELECT path FROM drawing_bundles WHERE set_id=?', (set_id,))]
        wf.record_bundle(db, set_id, package['project_id'], filename, str(target),
                         int(result.get('pages') or 0), stat.st_size, digest, user['id'])
    for stale in old:
        try:
            Path(stale).unlink(missing_ok=True)
        except OSError:
            pass
    return {'id': set_id, 'filename': filename, 'path': str(target),
            'pages': int(result.get('pages') or 0), 'size': stat.st_size,
            'count': len(files)}


def natural_key(value):
    return [int(part) if part.isdigit() else part.lower() for part in re.split(r'(\d+)', str(value))]


def ensure_signed_pdf(location, drawing_id, version):
    """Return the version PDF with the title-block signatures painted in.

    The audit trail is written the moment an approver clicks through; the PDF
    work happens the first time the sheet is opened or sealed. A fingerprint of
    the ledger tells us whether the stored copy is still current.
    """
    with wf.database(location) as db:
        row = db.execute('SELECT pdf IS NOT NULL AS has_pdf,signed_pdf,sign_rev FROM drawing_versions '
                         'WHERE drawing_id=? AND version=?', (drawing_id, version)).fetchone()
        if row is None or not row['has_pdf']:
            return None
        entries = wf.signature_entries(db, drawing_id, version)
        if not entries:
            stored = db.execute('SELECT pdf FROM drawing_versions WHERE drawing_id=? AND version=?',
                                (drawing_id, version)).fetchone()
            return bytes(stored['pdf'])
        rev = wf.signature_revision(db, drawing_id, version)
        if row['signed_pdf'] and row['sign_rev'] == rev:
            return bytes(row['signed_pdf'])
        source = bytes(db.execute('SELECT pdf FROM drawing_versions WHERE drawing_id=? AND version=?',
                                  (drawing_id, version)).fetchone()['pdf'])
    with _sign_lock(drawing_id, version):
        # 另一个请求可能刚好画完了，先复查一次再动手。
        with wf.database(location) as db:
            row = db.execute('SELECT signed_pdf,sign_rev FROM drawing_versions '
                             'WHERE drawing_id=? AND version=?', (drawing_id, version)).fetchone()
            if row and row['signed_pdf'] and row['sign_rev'] == rev:
                return bytes(row['signed_pdf'])
        payload, info = None, {}
        try:
            payload, info = converter.sign(source, entries)
        except Exception as exc:  # noqa: BLE001 - 签名失败不能连累预览和盖章
            print(f'Sign failed for drawing {drawing_id} v{version}: {exc}', file=sys.stderr)
            # 存回原件并把指纹记下：图纸照常能看能盖，只是这一版没落上名字。
            with wf.database(location, write=True) as db:
                wf.set_signed_pdf(db, drawing_id, version, source, rev, '',
                                  json.dumps([{'role': 'all', 'reason': str(exc)[:180]}], ensure_ascii=False))
            return source
        placed = info.get('placed') or []
        missing = info.get('missing') or []
        with wf.database(location, write=True) as db:
            wf.set_signed_pdf(db, drawing_id, version, payload, rev,
                              json.dumps(placed, ensure_ascii=False),
                              json.dumps(missing, ensure_ascii=False))
            wf.apply_signature_places(db, drawing_id, version, placed)
        # 签名变了，旧的分页图就是错的，顺手清掉，别让它一直占空间。
        try:
            converter.drop_pages(location, drawing_id, version,
                                 converter.page_key(location, drawing_id, version, rev))
        except OSError:
            pass
        return payload


_SIGN_LOCKS = {}
_SIGN_LOCK_GUARD = threading.Lock()


def _sign_lock(drawing_id, version):
    with _SIGN_LOCK_GUARD:
        return _SIGN_LOCKS.setdefault((drawing_id, version), threading.Lock())


class LocalServer(ThreadingHTTPServer):
    def __init__(self, address, db_path, demo, allow_lan=False):
        self.db_path = db_path
        self.demo = demo
        self.allow_lan = allow_lan
        self.hostnames = {'127.0.0.1', 'localhost', '::1'} | (set(local_addresses()) if allow_lan else set())
        super().__init__(address, Handler)

    @property
    def allowed_hosts(self):
        port = self.server_port
        hosts = {f'{host}:{port}' for host in self.hostnames}
        return hosts | (self.hostnames if port == 80 else set())


class Handler(BaseHTTPRequestHandler):
    server_version = 'EngineeringDesk/1.0'

    def setup(self):
        super().setup()
        self.connection.settimeout(30)

    def log_request(self, code='-', size='-'):
        pass

    def reply(self, status, body, mime, headers=()):
        self.head_only(status, mime, len(body), headers)
        if self.command != 'HEAD':
            self.wfile.write(body)

    def head_only(self, status, mime, length, headers=()):
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(length))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'same-origin')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'")
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()

    def reply_file(self, status, path, mime, headers=()):
        """整包带章 PDF 可能有几百 MB，边读边发，不整份塞进内存。"""
        path = Path(path)
        self.head_only(status, mime, path.stat().st_size, headers)
        if self.command == 'HEAD':
            return
        with path.open('rb') as handle:
            shutil.copyfileobj(handle, self.wfile, 1024 * 256)

    def respond(self, data, status=200, headers=()):
        self.reply(status, json.dumps(data, ensure_ascii=False).encode('utf-8'), 'application/json; charset=utf-8', headers)

    def cookies(self):
        value = SimpleCookie()
        try:
            value.load(self.headers.get('Cookie', ''))
        except CookieError:
            return {}
        return {name: cookie.value for name, cookie in value.items()}

    def session_headers(self, token=None, paused=False):
        cookie = f'{COOKIE}={token or ""}; Path=/; HttpOnly; SameSite=Strict; Max-Age={43200 if token else 0}'
        pause = f'{DEMO_PAUSE}={1 if paused else ""}; Path=/; HttpOnly; SameSite=Strict; Max-Age={43200 if paused else 0}'
        return [('Set-Cookie', cookie), ('Set-Cookie', pause)]

    def read_body(self, limit):
        wf.require(not self.headers.get('Transfer-Encoding'), '不支持分块请求。', 400)
        lengths = self.headers.get_all('Content-Length', [])
        wf.require(len(lengths) == 1 and re.fullmatch(r'[0-9]{1,10}', lengths[0]), '请求长度无效。', 400)
        length = int(lengths[0])
        wf.require(0 < length <= limit, '请求体过大或为空。', 413)
        body = self.rfile.read(length)
        wf.require(len(body) == length, '上传不完整，请重试。', 400)
        return body

    def read_json(self):
        wf.require(self.headers.get_content_type() == 'application/json', '请发送 JSON 请求。', 415)
        try:
            data = json.loads(self.read_body(128 * 1024).decode('utf-8'))
        except (ValueError, RecursionError) as exc:
            raise wf.Problem('请求内容不是有效 JSON。') from exc
        wf.require(isinstance(data, dict), '请求内容应为 JSON 对象。')
        return data

    def read_upload(self):
        """Stream one raw file to a temp path.

        The multipart encoder used to duplicate a whole DWG in memory three times;
        the browser now posts the file body directly and passes the name in a header,
        so a 150 MB assembly costs one buffer instead of several.
        """
        content_type = self.headers.get('Content-Type', '')
        wf.require(not content_type.lower().startswith('multipart/'),
                   '页面脚本版本过旧，请按 Ctrl+F5 强制刷新后重新上传。', 415)
        raw = self.headers.get('X-Filename', '')
        wf.require(0 < len(raw) <= 4096, '缺少图纸文件名。')
        filename = unquote(raw)
        lengths = self.headers.get_all('Content-Length', [])
        wf.require(len(lengths) == 1 and re.fullmatch(r'[0-9]{1,12}', lengths[0]), '请求长度无效。', 400)
        length = int(lengths[0])
        wf.require(0 < length <= wf.MAX_FILE,
                   f'单个文件不能超过 {wf.MAX_FILE // 1048576} MB。', 413)
        scratch = ROOT / 'data' / 'tmp'
        scratch.mkdir(parents=True, exist_ok=True)
        target = scratch / f'upload-{uuid.uuid4().hex}.bin'
        remaining = length
        # A 150 MB sheet over Wi-Fi takes longer than the default socket budget.
        self.connection.settimeout(1800)
        try:
            with target.open('wb') as handle:
                while remaining > 0:
                    chunk = self.rfile.read(min(1024 * 1024, remaining))
                    wf.require(chunk, '上传中断，请重试。', 400)
                    handle.write(chunk)
                    remaining -= len(chunk)
        except BaseException:
            target.unlink(missing_ok=True)
            raise
        finally:
            self.connection.settimeout(30)
        note = unquote(self.headers.get('X-Note', ''))
        wf.require(len(note) <= 2000, '提交说明过长。')
        return filename, target, note

    @contextmanager
    def uploaded(self):
        """Read the upload and always remove the temp file afterwards."""
        filename, path, note = self.read_upload()
        try:
            yield filename, path.read_bytes(), note, path
        finally:
            path.unlink(missing_ok=True)

    def changes(self):
        """长轮询：数据一变就返回新的版本号，最多挂 25 秒。只给出一个计数，不含任何业务数据，所以不要求登录
        （Windows 外壳的 Python 那边没有浏览器的登录 Cookie）。"""
        query = parse_qs(urlsplit(self.path).query)
        try:
            since = int((query.get('since') or ['-1'])[0])
        except ValueError:
            since = -1
        version = wf.wait_change(since, 25)
        return self.respond({'version': version})

    def shell_version(self):
        """给桌面外壳比对版本用：业务和页面都在这台服务器上，改完刷新就生效；
        只有外壳自己（托盘、桌宠、提醒）变了才需要换客户端。"""
        meta = ROOT / 'desktop' / 'version.json'
        try:
            data = json.loads(meta.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            data = {'shell': '0.0.0'}
        return self.reply(200, json.dumps(data, ensure_ascii=False).encode('utf-8'),
                          'application/json; charset=utf-8')

    def pet_asset(self, name: str):
        """桌宠形象等静态图片：只认 desktop/assets 下的安全文件名。"""
        if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}', name or ''):
            raise wf.Problem('资源不存在。', 404)
        target = ROOT / 'desktop' / 'assets' / name
        if not target.is_file():
            raise wf.Problem('资源不存在。', 404)
        mime = {'.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg',
                '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml'}.get(target.suffix.lower(),
                                                                   'application/octet-stream')
        return self.reply(200, target.read_bytes(), mime)

    def request(self):
        try:
            host = self.headers.get('Host', '')
            wf.require(host in self.server.allowed_hosts, '仅接受本机地址请求。', 403)
            path = urlsplit(self.path).path
            method = self.command
            if method in ('GET', 'HEAD') and path in ASSETS:
                filename, mime = ASSETS[path]
                if not (ROOT / filename).is_file():
                    raise wf.Problem('页面资源尚未就绪。', 503)
                return self.reply(200, (ROOT / filename).read_bytes(), mime)
            if method in ('GET', 'HEAD') and path == '/api/shell-version':
                return self.shell_version()
            if method == 'GET' and path == '/api/changes':
                return self.changes()
            if method in ('GET', 'HEAD') and path.startswith('/pet-assets/'):
                return self.pet_asset(path[len('/pet-assets/'):])
            wf.require(path.startswith('/api/') and method in ('GET','POST','PATCH'), '该地址不存在。', 404)
            if method != 'GET':
                wf.require(self.headers.get('Origin') == f'http://{host}', '仅允许从本工作台页面提交操作。', 403)
            self.api(method, path)
        except wf.Problem as exc:
            self.respond({'error': str(exc)}, exc.status)
        except sqlite3.IntegrityError:
            self.respond({'error': '数据冲突或关联记录已变化，请刷新后重试。'}, 409)
        except sqlite3.OperationalError as exc:
            if 'locked' in str(exc).lower():
                self.respond({'error': '数据正在更新，请稍后重试。'}, 503)
            else:
                print(f'Database operation failed: {type(exc).__name__}', file=sys.stderr)
                self.respond({'error': '数据库操作失败。'}, 500)
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            pass
        except Exception as exc:
            print(f'Request failed: {type(exc).__name__}: {exc}', file=sys.stderr)
            self.respond({'error': '系统暂时无法处理此请求。'}, 500)

    do_GET = do_HEAD = do_POST = do_PATCH = request

    def api(self, method, path):
        cookies = self.cookies()
        token = cookies.get(COOKIE)
        demo = self.server.demo
        location = self.server.db_path
        with wf.database(location) as db:
            user = wf.session_user(db, token)
            if not user and demo and not token and not cookies.get(DEMO_PAUSE):
                user = wf.one(db, 'members', 1)
            if (method, path) == ('GET', '/api/session'):
                demo_users = wf.catalog(db, True) if demo else []
                result = {'user': wf.public_member(user, True) if user else None, 'demo': demo,
                          'demoUsers': demo_users, 'demoPassword': wf.DEMO_PASSWORD if demo else None,
                          'limits': {'file': wf.MAX_FILE, 'batch': wf.MAX_BATCH}}
            elif method == 'GET':
                wf.require(user, '请先登录。', 401)
                payload = self.read_api(db, user, path)
                result, headers = payload[0], payload[1]
                if isinstance(result, Path):
                    mime = payload[2] if len(payload) > 2 else 'application/octet-stream'
                    return self.reply_file(200, result, mime, headers)
                if isinstance(result, bytes):
                    mime = payload[2] if len(payload) > 2 else 'application/octet-stream'
                    return self.reply(200, result, mime, headers)
            else:
                result = None
        if result is not None:
            return self.respond(result)
        if method == 'POST' and path in ('/api/login', '/api/demo-login', '/api/logout'):
            data = self.read_json()
            if path == '/api/login':
                # Verify outside the write transaction so a costly login can't stall writers.
                with wf.database(location) as db:
                    uid = wf.authenticate(db, data.get('username'), data.get('password'))['id']
            elif path == '/api/demo-login':
                wf.require(demo, '此服务未开启演示身份。', 403)
                uid = wf.ident(data.get('userId'), '演示人员')
            with wf.database(location, write=True) as db:
                if path == '/api/logout':
                    wf.end_session(db, token)
                    headers = self.session_headers(paused=demo)
                else:
                    wf.one(db, 'members', uid)
                    headers = self.session_headers(wf.start_session(db, uid, token))
            return self.respond({'ok': True}, headers=headers)
        wf.require(user, '请先登录。', 401)
        match = MATCH.fullmatch(path)
        if method == 'POST' and match and match[1] == 'drawings' and match[3] == 'submit':
            drawing_id = int(match[2])
            with wf.database(location) as db:
                allowed = wf.view_drawing(db, user, drawing_id)
                wf.require(allowed['can_submit'] or allowed['can_reupload'], '当前身份无法提交此图纸。', 403)
            with self.uploaded() as (filename, contents, note, _path):
                with wf.database(location, write=True) as db:
                    version = wf.submit_drawing(db, user, drawing_id, filename, contents, note)
            ready, reason = converter.available()
            if ready:
                converter.enqueue(drawing_id, version)
            else:
                with wf.database(location, write=True) as db:
                    wf.set_version_pdf(db, drawing_id, version, 'failed', error=f'本机未就绪：{reason}')
            return self.respond({'ok': True, 'version': version})
        if method == 'POST' and path == '/api/drawings/batch':
            return self.batch_upload(user, location)
        if method == 'POST' and match and match[1] == 'drawings' and match[3] == 'reconvert':
            return self.reconvert(user, int(match[2]), location)
        data = self.read_json()
        if method == 'POST' and match and match[3] == 'stamp' and match[1] in ('sets', 'projects'):
            return self.stamp_scope(match[1], int(match[2]), user, data, location)
        if method == 'POST' and match and match[1] == 'drawings' and match[3] == 'stamp':
            return self.stamp_drawing(int(match[2]), user, data, location)
        if method == 'POST' and BUNDLE_MATCH.fullmatch(path):
            set_id = int(BUNDLE_MATCH.fullmatch(path)[1])
            built = build_bundle(location, user, set_id)
            return self.respond({'ok': True, **{key: built[key] for key in ('filename', 'pages', 'size', 'count')}})
        with wf.database(location, write=True) as db:
            if method == 'POST' and path == '/api/members':
                wf.admin(user)
                result = {'id': wf.create_member(db, data)}
            elif method == 'POST' and path == '/api/projects':
                result = {'id': wf.save_project(db, user, data)}
            elif method == 'POST' and path == '/api/tasks':
                ids = wf.create_tasks(db, user, data)
                result = {'id': ids[0], 'ids': ids}
            elif method == 'POST' and path == '/api/drawings':
                result = {'id': wf.create_drawing(db, user, data)}
            elif match:
                kind, item, action, _ = match.groups()
                record_id = int(item)
                result = {'ok': True}
                if method == 'PATCH' and kind == 'projects' and action is None:
                    result = {'id': wf.save_project(db, user, data, record_id)}
                elif method == 'PATCH' and kind == 'projects' and action == 'progress':
                    result = {'id': record_id, 'progress': wf.set_project_progress(db, user, record_id, data)}
                elif method == 'PATCH' and kind == 'tasks' and action is None:
                    wf.update_task(db, user, record_id, data)
                elif method == 'PATCH' and kind == 'drawings' and action is None:
                    result = {'id': wf.update_drawing(db, user, record_id, data)}
                elif method == 'POST' and kind == 'drawings' and action == 'decision':
                    wf.decide_drawing(db, user, record_id, data)
                elif method == 'POST' and kind == 'sets' and action == 'submit':
                    result = {'ok': True, 'count': wf.submit_set(db, user, record_id,
                                                                wf.text(data, 'note', '提交说明', 2000))}
                elif method == 'POST' and kind == 'sets' and action == 'decision':
                    result = wf.decide_set(db, user, record_id, data)
                else:
                    raise wf.Problem('该操作不存在。', 404)
            else:
                raise wf.Problem('该操作不存在。', 404)
        self.respond(result)

    def batch_upload(self, user, location):
        """One file of a dropped folder. The browser calls this once per drawing."""
        query = parse_qs(urlsplit(self.path).query)
        pick = lambda name: (query.get(name) or [''])[0]  # noqa: E731 - tiny local helper
        people = {'checker_id': pick('checker'), 'reviewer_id': pick('reviewer'),
                  'approver_id': pick('approver'), 'stamper_id': pick('stamper')}
        project_id = pick('project')
        folder = unquote(self.headers.get('X-Folder', ''))
        # The top folder is the package: every sheet dropped with it is reviewed together.
        root = unquote(self.headers.get('X-Root', ''))
        wf.require(len(root) <= 4096, '图纸包名称过长。')
        with self.uploaded() as (filename, contents, note, _path):
            with wf.database(location, write=True) as db:
                outcome = wf.batch_upload(db, user, project_id, filename, contents, note, folder, people, root)
        if outcome['action'] in ('created', 'versioned'):
            ready, reason = converter.available()
            if ready:
                converter.enqueue(outcome['drawing_id'], outcome['version'])
            else:
                with wf.database(location, write=True) as db:
                    wf.set_version_pdf(db, outcome['drawing_id'], outcome['version'], 'failed',
                                       error=f'本机未就绪：{reason}')
        return self.respond({'ok': True, **outcome})

    def reconvert(self, user, drawing_id, location):
        """Retry a failed preview without touching the drawing or its flow."""
        ready, reason = converter.available()
        wf.require(ready, f'本机转换服务不可用：{reason}', 503)
        with wf.database(location) as db:
            drawing = wf.view_drawing(db, user, drawing_id)
            wf.require(drawing['version'] > 0, '这张图纸还没有提交版本。', 409)
            row = db.execute('SELECT pdf_state FROM drawing_versions WHERE drawing_id=? AND version=?',
                             (drawing_id, drawing['version'])).fetchone()
        wf.require(row and row['pdf_state'] in ('failed', 'none'), '当前版本已有预览或正在转换。', 409)
        converter.retry(drawing_id, drawing['version'])
        return self.respond({'ok': True})

    def stamp_drawing(self, drawing_id, user, data, location):
        """Embed the seal before opening the write transaction, so the DB stays free."""
        version = wf.ident(data.get('version'), '图纸版本')
        pdf, geometry = None, None
        with wf.database(location) as db:
            drawing = wf.view_drawing(db, user, drawing_id)
            wf.require(drawing['can_stamp'], '仅待盖章状态的指定盖章人可以登记。', 403)
            wf.require(drawing['version'] == version, '版本已变化，请刷新。', 409)
        # 章要盖在签好名的图纸上，所以先取带签名的版本。
        pdf = ensure_signed_pdf(location, drawing_id, version)
        stamped = None
        if pdf is not None:
            page = data.get('page')
            if not isinstance(page, int) or isinstance(page, bool) or page < 0:
                raise wf.Problem('请选择盖章页码。')
            try:
                geometry = {'page': page, 'x': float(data.get('x')), 'y': float(data.get('y')),
                            'size': float(data.get('size'))}
            except (TypeError, ValueError):
                raise wf.Problem('印章位置无效，请重新放置。')
            try:
                stamped = converter.stamp(pdf, page, geometry['x'], geometry['y'], geometry['size'])
            except converter.Failure as exc:
                raise wf.Problem(f'盖章失败：{exc}', 500)
            except Exception as exc:  # noqa: BLE001 - keep the API contract predictable
                print(f'Stamp failed: {type(exc).__name__}: {exc}', file=sys.stderr)
                raise wf.Problem('电子盖章处理失败，请重试或改用纯登记。', 500)
        with wf.database(location, write=True) as db:
            wf.record_stamp(db, user, drawing_id, data, stamped, geometry if stamped else None)
        return self.respond({'ok': True, 'stamped': stamped is not None})

    def stamp_scope(self, kind, scope_id, user, data, location):
        """Seal every sheet that already cleared review — one package, one click."""
        reference = wf.text(data, 'reference', '盖章凭据', 120, True)
        note = wf.text(data, 'note', '盖章说明', 2000)
        pages = data.get('pages', 'all')
        wf.require(pages in ('all', 'first', 'last'), '请选择盖章页码。')
        try:
            size = float(data.get('size', 0.16))
            centre_x = float(data.get('x', 0.82))
            centre_y = float(data.get('y', 0.86))
        except (TypeError, ValueError):
            raise wf.Problem('印章大小或位置无效。')
        wf.require(wf.SEAL_MIN <= size <= wf.SEAL_MAX, '印章大小超出允许范围。')
        wf.require(0.0 <= centre_x <= 1.0 and 0.0 <= centre_y <= 1.0, '印章位置无效。')
        with wf.database(location) as db:
            if kind == 'sets':
                package = wf.one(db, 'drawing_sets', scope_id)
                project = wf.one(db, 'projects', package['project_id'])
                allowed = wf.permissions_set(package, user, project, wf.set_members(db, scope_id))
                wf.require(allowed['can_stamp'], '仅待盖章图纸包的指定盖章人可以盖章。', 403)
                targets = wf.stamp_targets(db, set_id=scope_id)
                label = package['name']
            else:
                project = wf.one(db, 'projects', scope_id)
                wf.require(wf.can_view_project(db, user, scope_id), '记录不存在或不可访问。', 404)
                targets = [d for d in wf.stamp_targets(db, project_id=scope_id)
                           if wf.permissions_drawing(d, user, project)['can_stamp']]
                label = f"{project['code']} · {project['name']}"
        wf.require(targets, '没有处于待盖章状态、且由你负责盖章的图纸。', 409)
        # 还在转换的图纸此刻盖不上章，静默跳过会交回一批没章的文件，宁可让盖章人稍等。
        readiness = wf.stamp_readiness(targets)
        wf.require(not readiness['converting'],
                   f'还有 {len(readiness["converting"])} 张图纸正在转换，转完才能整包盖章，请稍后重试。', 409)
        job = self.start_stamp_job(location, user, targets, reference, note, pages, size, label,
                                   centre_x, centre_y)
        return self.respond({'ok': True, 'job': job, 'count': len(targets),
                             'without_pdf': len(readiness['without_pdf'])})

    @staticmethod
    def start_stamp_job(location, user, targets, reference, note, pages, size, label,
                        centre_x=0.82, centre_y=0.86):
        if len(STAMP_JOBS) >= STAMP_JOB_LIMIT:
            for key in [k for k, v in STAMP_JOBS.items() if v['state'] != 'running'][:10]:
                STAMP_JOBS.pop(key, None)
        job = {'id': uuid.uuid4().hex[:12], 'state': 'running', 'label': label, 'total': len(targets),
               'done': 0, 'stamped': 0, 'registered': 0, 'failed': [], 'started_at': wf.now(),
               'bundle': None, 'set_id': targets[0].get('set_id') if targets else None,
               'zone': {'x': centre_x, 'y': centre_y, 'size': size}}
        STAMP_JOBS[job['id']] = job
        threading.Thread(target=Handler.stamp_worker, daemon=True,
                         args=(job, location, user, targets, reference, note, pages, size,
                               centre_x, centre_y)).start()
        return job

    @staticmethod
    def stamp_worker(job, location, user, targets, reference, note, pages, size,
                     centre_x=0.82, centre_y=0.86):
        """Embed the seal sheet by sheet, committing each one so progress is visible."""
        for target in targets:
            drawing_id = target['id']
            try:
                with wf.database(location) as db:
                    row = db.execute('SELECT d.version,d.code FROM drawings d WHERE d.id=?',
                                     (drawing_id,)).fetchone()
                wf.require(row is not None, '图纸不存在。', 404)
                # 先拿带签名的版本，章盖在签名之后，两者都留在同一份 PDF 里。
                pdf = ensure_signed_pdf(location, drawing_id, row['version'])
                stamped, geometry = None, None
                if pdf:
                    stamped = converter.stamp(pdf, pages, centre_x, centre_y, size)
                    geometry = {'page': 0, 'x': centre_x, 'y': centre_y, 'size': size}
                data = {'reference': reference, 'note': note, 'version': row['version']}
                with wf.database(location, write=True) as db:
                    wf.record_stamp(db, user, drawing_id, data, stamped, geometry)
                job['stamped' if stamped is not None else 'registered'] += 1
            except Exception as exc:  # noqa: BLE001 - one bad sheet must not stop the package
                job['failed'].append({'id': drawing_id, 'code': target.get('code') or '',
                                      'message': str(exc)[:200]})
            finally:
                job['done'] += 1
        # 整包盖完就把带章图纸合成一份，盖章人顺手就能下载打印。
        set_id = job.get('set_id')
        if set_id and not job['failed']:
            job['state'] = 'bundling'
            try:
                built = build_bundle(location, user, set_id)
                # 只把前端需要的字段带回进度接口，路径留在服务端。
                job['bundle'] = {key: built[key] for key in ('filename', 'pages', 'size', 'count')}
            except Exception as exc:  # noqa: BLE001 - 合成失败不影响盖章结果
                job['bundle_error'] = str(exc)[:200]
        job['state'] = 'done'

    def read_api(self, db, user, path):
        if path == '/api/state':
            return wf.state(db, user), ()
        if path == '/api/seal.png':
            return converter.seal_image().read_bytes(), (), 'image/png'
        job = JOB_MATCH.fullmatch(path)
        if job:
            found = STAMP_JOBS.get(job[1])
            wf.require(found is not None, '盖章任务不存在或已过期。', 404)
            return found, ()
        bundle = BUNDLE_MATCH.fullmatch(path)
        if bundle:
            set_id = int(bundle[1])
            with wf.database(self.server.db_path) as db:
                package = wf.one(db, 'drawing_sets', set_id)
                wf.require(wf.can_view_project(db, user, package['project_id']),
                           '记录不存在或不可访问。', 404)
                record = wf.bundle_for_set(db, set_id)
            if not record or not Path(record['path']).is_file():
                record = build_bundle(self.server.db_path, user, set_id)
            return (Path(record['path']),
                    [('Content-Disposition', Handler.disposition('attachment', record['filename']))],
                    'application/pdf')
        media = PDF_MATCH.fullmatch(path)
        if media:
            drawing_id = int(media[1])
            version = int(media[2]) if media[2] else None
            kind, page = media[3], media[4]
            if kind is None:
                drawing = wf.view_drawing(db, user, drawing_id)
                data, name = wf.version_pdf(db, user, drawing_id, drawing['version'], stamped=True)
                return data, [('Content-Disposition', Handler.disposition('attachment', name))], 'application/pdf'
            wf.view_drawing(db, user, drawing_id)
            if kind == 'file':
                row = db.execute('SELECT filename,contents FROM drawing_versions WHERE drawing_id=? AND version=?',
                                 (drawing_id, version)).fetchone()
                wf.require(row, '图纸版本附件不存在。', 404)
                return row['contents'], [('Content-Disposition',
                                          Handler.disposition('attachment', row['filename']))], 'application/octet-stream'
            if kind == 'pdf':
                drawn = ensure_signed_pdf(self.server.db_path, drawing_id, version)
                if drawn is not None:
                    row = db.execute('SELECT filename FROM drawing_versions WHERE drawing_id=? AND version=?',
                                     (drawing_id, version)).fetchone()
                    name = Path(row['filename']).stem + '.pdf' if row else 'drawing.pdf'
                    return drawn, [('Content-Disposition', Handler.disposition('inline', name))], 'application/pdf'
                data, name = wf.version_pdf(db, user, drawing_id, version)
                return data, [('Content-Disposition', Handler.disposition('inline', name))], 'application/pdf'
            row = db.execute('SELECT pdf_state,pdf FROM drawing_versions WHERE drawing_id=? AND version=?',
                             (drawing_id, version)).fetchone()
            wf.require(row and row['pdf_state'] == 'ready', '预览页面尚未生成，请稍后重试。', 404)
            # 签了名就要重出图：缓存目录带上签名指纹，旧页面自然失效。
            rev = wf.signature_revision(db, drawing_id, version)
            key = converter.page_key(self.server.db_path, drawing_id, version, rev)
            target = converter.PAGES / key / f'page-{int(page):04d}.png'
            if not target.is_file():
                source = ensure_signed_pdf(self.server.db_path, drawing_id, version)
                if source is None and row['pdf']:
                    source = bytes(row['pdf'])
                if source is not None:
                    try:
                        converter.ensure_pages(source, key)
                    except converter.Failure as exc:
                        raise wf.Problem(f'预览页面生成失败：{exc}', 503)
            wf.require(target.is_file(), '预览页面尚未生成，请稍后重试。', 404)
            return target.read_bytes(), (), 'image/png'
        match = MATCH.fullmatch(path)
        if match:
            kind, item, action, _version = match.groups()
            record_id = int(item)
            if kind == 'members' and action is None:
                return wf.member_detail(db, user, record_id), ()
            if kind == 'sets' and action is None:
                return wf.set_detail(db, user, record_id), ()
            if kind == 'drawings' and action is None:
                return wf.drawing_detail(db, user, record_id), ()
        raise wf.Problem('该地址不存在。', 404)

    @staticmethod
    def disposition(kind, filename):
        return f"{kind}; filename=\"drawing\"; filename*=UTF-8''{quote(filename, safe='')}"


def bootstrap(path):
    with wf.database(path) as db:
        wf.require(not db.execute('SELECT 1 FROM members LIMIT 1').fetchone(), '该数据库已初始化成员，请通过管理员账号管理。')
    print('初始化本机一级管理员。')
    name = input('姓名：').strip()
    username = input('账号（字母/数字）：').strip()
    password = getpass('密码（至少 10 位，不回显）：')
    wf.require(password == getpass('再次输入密码：'), '两次输入的密码不一致。')
    with wf.database(path, write=True) as db:
        wf.require(not db.execute('SELECT 1 FROM members LIMIT 1').fetchone(), '该数据库已初始化成员。')
        wf.create_member(db, {'name': name, 'username': username, 'password': password, 'team': '管理', 'role': 'admin'})
    print('已创建管理员。使用 python server.py 启动正式本地模式。')


def main():
    parser = argparse.ArgumentParser(description='工程协同台（本机服务）')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--demo', action='store_true', help='使用独立演示数据库及示例账号')
    mode.add_argument('--init-admin', action='store_true', help='初始化正式数据库的首个管理员')
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--lan', action='store_true', help='演示模式下允许同一局域网内的同事访问（仅测试用）')
    parser.add_argument('--db', type=Path, help='自定义 SQLite 文件位置')
    args = parser.parse_args()
    if args.lan and not args.demo:
        parser.exit(2, '--lan 只能与 --demo 一起使用：局域网共享仅限测试环境。\n')
    path = args.db or ROOT / ('engineering-demo.sqlite3' if args.demo else 'engineering.sqlite3')
    try:
        wf.initialize(path, args.demo)
        if args.init_admin:
            return bootstrap(path)
        if not args.demo:
            with wf.database(path) as db:
                wf.require(db.execute("SELECT 1 FROM members WHERE role='admin' LIMIT 1").fetchone(),
                           '尚未初始化，请先运行 python server.py --init-admin。')
        ready, reason = converter.available()
        converter.configure(path)
        if ready:
            # A crash or restart may leave a hidden CAD instance behind.
            converter.cleanup_orphans()
            if args.demo:
                # Demo drawings are seeded as DXF; give them a sheet the reviewer can open.
                converter.backfill_demo()
                converter.backfill_demo_seals()
            resumed = converter.resume()
            if resumed:
                print(f'正在补转 {resumed} 个未完成的图纸预览。', flush=True)
        else:
            print(f'图纸预览不可用：{reason}', file=sys.stderr)
        address = ('0.0.0.0' if args.lan else '127.0.0.1', args.port)
        with LocalServer(address, path, args.demo, args.lan) as server:
            mode = '演示' if args.demo else '正式本地'
            print(f'工程协同台（{mode}）：http://127.0.0.1:{server.server_port}', flush=True)
            if args.lan:
                print(f'测试入口（发给同事）：http://{local_addresses()[0]}:{server.server_port}/join', flush=True)
                print(f'局域网地址：{", ".join(f"http://{ip}:{server.server_port}" for ip in local_addresses())}', flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (wf.Problem, OSError, sqlite3.Error) as exc:
        parser.exit(1, f'{exc}\n')


if __name__ == '__main__':
    main()
