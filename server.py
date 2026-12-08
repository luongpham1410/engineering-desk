"""Local HTTP entry point. Start with: python server.py --demo"""
import argparse
from contextlib import contextmanager
from datetime import datetime
from getpass import getpass
import hashlib
import importlib
import logging
from logging.handlers import RotatingFileHandler
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit
import urllib.error
import urllib.request
import os
import re
import shutil
import socket
import sqlite3
import sys
import threading
import tempfile
import uuid

import workflow as wf
import pet_skins
import library
MODULE_ERRORS = {}


class MissingModule:
    def __init__(self,name):
        self.name=name

    def available(self,*args):
        return False, MODULE_ERRORS[self.name]

    file_available=available

    def __getattr__(self,key):
        raise wf.Problem(MODULE_ERRORS[self.name],503)


def optional_module(name):
    try:
        return importlib.import_module(name)
    except Exception as exc:
        MODULE_ERRORS[name]=f'{name} 模块未就绪：{exc}'
        return MissingModule(name)


converter=optional_module('converter')
agreements=optional_module('agreements')

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get('DESK_DATA') or ROOT/'data').resolve()
BRAND_TYPES = {'.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp'}


def brand_logo():
    """单位标志：把 brand-logo.svg（或 .png、.jpg、.webp）放在数据目录或程序目录里，顶栏和登录页就显示它；没放就显示文字。

    标志是单位自己的图形，程序里不带，也不自己画一个相近的。
    """
    for folder in (DATA, ROOT):
        for suffix, mime in BRAND_TYPES.items():
            path = folder / f'brand-logo{suffix}'
            if path.is_file() and 0 < path.stat().st_size <= 512 * 1024:
                return path, mime
    return None
# 通用图检索是另一台机器上的独立服务，它自带 X-Frame-Options: DENY，浏览器不允许嵌入。
# 这里只做只读转发，把这个头摘掉，工作台里就能直接看。
GENERAL_DRAWINGS = os.environ.get('GENERAL_DRAWINGS_URL', 'http://10.1.15.111:8787').rstrip('/')
PROXY_PREFIX = '/tools'
ASSETS = {'/': ('index.html', 'text/html; charset=utf-8'),
          '/index.html': ('index.html', 'text/html; charset=utf-8'),
          '/app.js': ('app.js', 'text/javascript; charset=utf-8'),
          '/signing.js': ('signing.js', 'text/javascript; charset=utf-8'),
          '/overview.js': ('overview.js', 'text/javascript; charset=utf-8'),
          '/views.js': ('views.js', 'text/javascript; charset=utf-8'),
          '/project.js': ('project.js', 'text/javascript; charset=utf-8'),
          '/dash.js': ('dash.js', 'text/javascript; charset=utf-8'),
          '/cover.js': ('cover.js', 'text/javascript; charset=utf-8'),
          '/hover.js': ('hover.js', 'text/javascript; charset=utf-8'),
          '/thread.js': ('thread.js', 'text/javascript; charset=utf-8'),
          '/custom.js': ('custom.js', 'text/javascript; charset=utf-8'),
          '/fun.js': ('fun.js', 'text/javascript; charset=utf-8'),
          '/fun.css': ('fun.css', 'text/css; charset=utf-8'),
          '/covers.css': ('covers.css', 'text/css; charset=utf-8'),
          '/overview.css': ('overview.css', 'text/css; charset=utf-8'),
          # 界面细化：对比度、字号、表格、概览布局等，在原有样式之上生效。
          '/refine.css': ('refine.css', 'text/css; charset=utf-8'),
          '/plan.css': ('plan.css', 'text/css; charset=utf-8'),
          '/plan.js': ('plan.js', 'text/javascript; charset=utf-8'),
          '/work.css': ('work.css', 'text/css; charset=utf-8'),
          '/work.js': ('work.js', 'text/javascript; charset=utf-8'),
          '/desk.css': ('desk.css', 'text/css; charset=utf-8'),
          '/desk.js': ('desk.js', 'text/javascript; charset=utf-8'),
          '/theme.js': ('theme.js', 'text/javascript; charset=utf-8'),
          '/theme.css': ('theme.css', 'text/css; charset=utf-8'),
          '/review': ('review.html', 'text/html; charset=utf-8'),
          '/review.js': ('review.js', 'text/javascript; charset=utf-8'),
          '/review.css': ('review.css', 'text/css; charset=utf-8'),
          '/review-icons.svg': ('review-icons.svg', 'image/svg+xml'),
          '/styles.css': ('styles.css', 'text/css; charset=utf-8'),
          '/join': ('join.html', 'text/html; charset=utf-8'),
          '/join.html': ('join.html', 'text/html; charset=utf-8'),
          '/join.js': ('join.js', 'text/javascript; charset=utf-8'),
          # 界面语言切换：脚本与英文词典。
          '/i18n.js': ('i18n.js', 'text/javascript; charset=utf-8'),
          '/i18n-en.js': ('i18n-en.js', 'text/javascript; charset=utf-8'),
          # 桌面外壳的桌宠页：与主站同源，直接复用登录 Cookie。
          '/pet': ('desktop/pet.html', 'text/html; charset=utf-8'),
          '/pet.js': ('desktop/pet.js', 'text/javascript; charset=utf-8')}
MATCH = re.compile(r'^/api/(projects|members|tasks|drawings|sets)/([1-9][0-9]{0,14})(?:/(submit|revise|decision|stamp|progress|reconvert|versions/([1-9][0-9]{0,14})/file))?$')
JOB_MATCH = re.compile(r'^/api/stamp-jobs/([0-9a-f]{12})$')
BUNDLE_MATCH = re.compile(r'^/api/sets/([1-9][0-9]{0,14})/bundle(\.pdf)?$')
PDF_MATCH = re.compile(r'^/api/drawings/([1-9][0-9]{0,14})/(?:versions/([1-9][0-9]{0,14})/(file|pdf|pages/([1-9][0-9]{0,4}))|stamped\.pdf)$')
COOKIE = 'engineering_session'
MARKUP_MATCH = re.compile(r'^/api/drawings/([1-9][0-9]{0,14})/versions/([1-9][0-9]{0,14})/markups/([1-9][0-9]{0,4})$')
DEMO_PAUSE = 'engineering_demo_pause'
# A package of a hundred sheets takes longer than one HTTP request should live,
# so sealing runs in the background and the page watches these counters.
STAMP_JOBS = {}
STAMP_JOB_LIMIT = 40
UPLOAD_SLOTS=threading.BoundedSemaphore(4)
STAMP_SLOTS=threading.BoundedSemaphore(2)
BUNDLE_LOCKS = [threading.Lock() for _ in range(8)]
LOGGER=logging.getLogger('desk')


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
    with BUNDLE_LOCKS[set_id % len(BUNDLE_LOCKS)]:
        return _build_bundle(location, user, set_id)


def _build_bundle(location, user, set_id):
    """Merge every sealed sheet of a package into one printable PDF.

    The cover sheet makes the print run self-explanatory: which project, which
    package, how many sheets, and when it was sealed.
    """
    with wf.database(location) as db:
        package = wf.one(db, 'drawing_sets', set_id)
        project = wf.one(db, 'projects', package['project_id'])
        wf.set_detail(db,user,set_id)
        members = wf.stamped_members(db, set_id)
        existing = wf.bundle_for_set(db, set_id)
        if existing:
            return {**existing, 'count': len(members)}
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
        wf.require(result.get('files')==len(members) and result.get('pages')==1+sum(m['pdf_pages'] for m in members),'合并页数与受控清单不符。',409)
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
        wf.record_bundle(db, set_id, package['project_id'], filename, str(target),
                         int(result.get('pages') or 0), stat.st_size, digest, user['id'],package['revision'])
    return {'id': set_id, 'filename': filename, 'path': str(target),
            'pages': int(result.get('pages') or 0), 'size': stat.st_size,
            'count': len(files), 'sha256': digest}


def natural_key(value):
    return [int(part) if part.isdigit() else part.lower() for part in re.split(r'(\d+)', str(value))]


def approve_with_pdf(location, user, kind, item, data):
    """Render outside the write transaction. Publish the sheets and decision together."""
    decide = wf.decide_set if kind=='sets' else wf.decide_drawing
    def apply(db):
        actor = wf.one(db,'members',user['id'])
        wf.require(actor['active'],'账号已停用。',403)
        result = decide(db,actor,item,data) or {'ok':True}
        sheets = wf.set_members(db,item) if kind=='sets' else [wf.view_drawing(db,actor,item)]
        wf.confirm_signature_positions(db,actor['id'],sheets,data)
        return result
    with wf.database(location,write=True) as db:
        db.execute('SAVEPOINT preview_decision')
        apply(db)
        sheets = wf.set_members(db,item) if kind=='sets' else [wf.view_drawing(db,user,item)]
        plans = []
        for sheet in sheets:
            key = (sheet['id'],sheet['version'])
            plans.append((key,wf.signature_entries(db,*key,images=True),wf.signature_revision(db,*key)))
        db.execute('ROLLBACK TO preview_decision')
    with tempfile.TemporaryDirectory(prefix='desk-approval-') as scratch:
        staged=[]
        for key,entries,revision in plans:
            with wf.database(location) as db:
                row=db.execute("SELECT pdf,pdf_pages FROM drawing_versions WHERE drawing_id=? AND version=? AND pdf_state='ready'",key).fetchone()
            wf.require(row and row['pdf'] and row['pdf_pages']>0,'缺少可审签的 PDF，请先转换或退回设计师补交。',409)
            try:
                signed,info=converter.sign(bytes(row['pdf']),entries)
            except Exception as exc:
                raise wf.Problem(f'岗位签章未生成：{exc}',409) from exc
            placements=info.get('placed',[])
            needed = {'checking':{'check'}, 'reviewing':{'design','check','review'},'approving':set(wf.SIGN_ROLES)}[data['stage']]
            hits={(hit['role'],hit['page']) for hit in placements if hit['role'] not in ('review','approve') or hit.get('seal') or hit.get('ink')}
            wf.require(all((role,page) in hits for role in needed for page in range(row['pdf_pages'])), '有页面缺少签字栏、签名或岗位章，请退回修正图框。',409)
            actual = {p['page']:p.get('box') for p in placements if p['role']==wf.SIGN_BY_STAGE[data['stage']] and p.get('ink')==data['signature_key']}
            wf.require([actual.get(n) for n in range(row['pdf_pages'])]==data['signature_sheets'][str(key[0])]['pages'], '本次签名未逐页写入指定位置。',409)
            path=Path(scratch)/f'{key[0]}.pdf'
            path.write_bytes(signed)
            staged.append((key,revision,path,placements,hashlib.sha256(row['pdf']).digest()))
        with wf.database(location,write=True) as db:
            result=apply(db)
            for key,revision,path,placements,digest in staged:
                row=db.execute("SELECT pdf FROM drawing_versions WHERE drawing_id=? AND version=? AND pdf_state='ready'",key).fetchone()
                wf.require(row and row[0] and hashlib.sha256(row[0]).digest()==digest and wf.signature_revision(db,*key)==revision,'签章期间图纸或岗位已变化。',409)
                wf.set_signed_pdf(db,*key,path.read_bytes(),revision,json.dumps(placements),'[]')
                wf.apply_signature_places(db,*key,placements)
            return result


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
        entries = wf.signature_entries(db, drawing_id, version, images=True)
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
            # A preview failure must not clear a newer, already committed approval.
            with wf.database(location, write=True) as db:
                if wf.signature_revision(db,drawing_id,version)==rev:
                    db.execute('UPDATE drawing_versions SET sign_missing=? WHERE drawing_id=? AND version=? AND signed_pdf IS NULL',
                               (json.dumps([{'role':'all','reason':str(exc)[:180]}],ensure_ascii=False),drawing_id,version))
            return source
        placed = info.get('placed') or []
        missing = info.get('missing') or []
        with wf.database(location, write=True) as db:
            wf.require(wf.signature_revision(db,drawing_id,version)==rev,'审签状态已变化，请重新打开预览。',409)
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


_SIGN_LOCKS = [threading.Lock() for _ in range(32)]


def _sign_lock(drawing_id, version):
    return _SIGN_LOCKS[hash((drawing_id, version)) % len(_SIGN_LOCKS)]


class LocalServer(ThreadingHTTPServer):
    request_queue_size = 256
    def __init__(self, address, db_path, demo, allow_lan=False):
        self.db_path = db_path
        self.demo = demo
        self.allow_lan = allow_lan
        self.hostnames = {'127.0.0.1', 'localhost', '::1'} | (set(local_addresses()) if allow_lan else set())
        if allow_lan:
            self.hostnames.update(n.strip() for n in os.environ.get('DESK_HOSTS','').split(',') if n.strip())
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
        LOGGER.info('%s %s %s',self.command,urlsplit(self.path).path,code)

    def reply(self, status, body, mime, headers=()):
        self.head_only(status, mime, len(body), headers)
        if self.command != 'HEAD':
            self.wfile.write(body)

    def head_only(self, status, mime, length, headers=()):
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(length))
        # 默认不缓存；个别地址带版本号的资源（项目封面）自己给了缓存头，就用它的。
        if not any(name.lower() == 'cache-control' for name, _ in headers):
            self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'same-origin')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'")
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()

    def reply_file(self, status, path, mime, headers=(), release=None):
        """整包带章 PDF 可能有几百 MB，边读边发，不整份塞进内存。"""
        path = Path(path)
        try:
            handle = path.open('rb')
        except OSError:
            raise wf.Problem('文件无法读取，请核对文件或恢复备份。',409)
        with handle:
            if release:
                wf.verify_bundle(handle, release)
            self.head_only(status, mime, os.fstat(handle.fileno()).st_size, headers)
            if self.command != 'HEAD':
                shutil.copyfileobj(handle, self.wfile, 1024 * 256)

    def respond(self, data, status=200, headers=()):
        self.reply(status, json.dumps(data, ensure_ascii=False).encode('utf-8'), 'application/json; charset=utf-8', headers)

    def proxy_reply(self, status, mime, body):
        """转发外部页面的响应：故意不带 CSP / X-Frame-Options。

        通用图页面全是内联脚本和数据，本站那套 default-src 'self' 会把它整页拦死，
        所以这里单独发头，只保留必要的两个。
        """
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def proxy_tool(self, path: str):
        """只读转发 /tools/drawings/* 到通用图服务。"""
        if self.command not in ('GET', 'HEAD'):
            raise wf.Problem('该地址只支持读取。', 405)
        tail = path[len(PROXY_PREFIX):]
        if not tail.startswith('/drawings/'):
            raise wf.Problem('这里只开放通用图的只读访问。', 403)
        url = GENERAL_DRAWINGS + tail
        request = urllib.request.Request(url, method=self.command, headers={
            'User-Agent': 'EngineeringDesk/1.0',
            'Accept': self.headers.get('Accept', '*/*'),
            'Accept-Encoding': 'identity',      # 别让上游压成 gzip，我们不转 Content-Encoding
        })
        try:
            with urllib.request.urlopen(request, timeout=25) as upstream:
                body = upstream.read()
                mime = upstream.headers.get('Content-Type', 'application/octet-stream')
                status = upstream.status
        except urllib.error.HTTPError as exc:
            raise wf.Problem(f'通用图服务返回 {exc.code}，可能这张图已经不在共享目录里。', 502) from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise wf.Problem('连不上通用图服务，请确认那台电脑在线（10.1.15.111:8787）。', 502) from exc
        self.proxy_reply(status, mime, body)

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

    def read_json(self, limit=128 * 1024):
        wf.require(self.headers.get_content_type() == 'application/json', '请发送 JSON 请求。', 415)
        try:
            data = json.loads(self.read_body(limit).decode('utf-8'))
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
        scratch = DATA / 'tmp'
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
        wf.require(UPLOAD_SLOTS.acquire(timeout=5),'上传繁忙，请稍后重试。',503)
        try:
            filename, path, note = self.read_upload()
            try:
                yield filename, path.read_bytes(), note, path
            finally:
                path.unlink(missing_ok=True)
        finally:
            UPLOAD_SLOTS.release()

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
            if method in ('GET', 'HEAD') and path == '/brand-logo':
                found = brand_logo()
                wf.require(found, '没有放置单位标志。', 404)
                return self.reply(200, found[0].read_bytes(), found[1])
            if method in ('GET', 'HEAD') and path == '/api/shell-version':
                return self.shell_version()
            if method in ('GET', 'HEAD') and path.startswith('/pet-assets/'):
                return self.pet_asset(path[len('/pet-assets/'):])
            if method in ('GET', 'HEAD') and path.startswith(PROXY_PREFIX + '/'):
                with wf.database(self.server.db_path) as db:
                    user = self.current_user(db)
                    wf.require(user, '请先登录工作台。', 401)
                    wf.require(wf.can_search_general(user), '通用图检索仅向机械设计和管理员开放。', 403)
                return self.proxy_tool(path)
            wf.require(path.startswith('/api/') and method in ('GET','POST','PATCH','DELETE'), '该地址不存在。', 404)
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

    do_GET = do_HEAD = do_POST = do_PATCH = do_DELETE = request

    def current_user(self, db):
        cookies = self.cookies()
        token = cookies.get(COOKIE)
        user = wf.session_user(db, token)
        if not user and self.server.demo and not token and not cookies.get(DEMO_PAUSE):
            return wf.one(db, 'members', 1)
        return user

    def api(self, method, path):
        cookies = self.cookies()
        token = cookies.get(COOKIE)
        demo = self.server.demo
        location = self.server.db_path
        with wf.database(location) as db:
            user = self.current_user(db)
            if path.startswith('/api/agreements'):
                wf.require('agreements' not in MODULE_ERRORS,MODULE_ERRORS.get('agreements',''),503)
                return self.agreements_api(method, path, user, db)
            if (method, path) == ('GET', '/api/session'):
                demo_users = wf.catalog(db, True, True) if demo else []
                result = {'user': wf.public_member(user, True) if user else None, 'demo': demo,
                          'demoUsers': demo_users, 'demoPassword': wf.DEMO_PASSWORD if demo else None,
                          'passwordless': wf.PASSWORDLESS, 'brand': int(brand_logo()[0].stat().st_mtime) if brand_logo() else 0,
                          'limits': {'file': wf.MAX_FILE, 'batch': wf.MAX_BATCH}}
            elif path == '/api/converter' and method == 'GET':
                wf.require(user, '请先登录。', 401)
                # 中望机械 / 电气共用一套 COM 注册，列表由转换内核实际检测后给出。
                result = converter.describe(refresh='refresh=1' in (self.path or ''))
            elif method == 'GET':
                wf.require(user, '请先登录。', 401)
                payload = self.read_api(db, user, path)
                result, headers = payload[0], payload[1]
                if isinstance(result, Path):
                    mime = payload[2] if len(payload) > 2 else 'application/octet-stream'
                    return self.reply_file(200, result, mime, headers, payload[3] if len(payload)>3 else None)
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
                    wf.require(wf.one(db, 'members', uid)['active'], '账号已停用。',403)
                    headers = self.session_headers(wf.start_session(db, uid, token))
            return self.respond({'ok': True}, headers=headers)
        wf.require(user, '请先登录。', 401)
        if method == 'POST' and path == '/api/pets/import':
            wf.require(pet_skins.DOWNLOADS.acquire(blocking=False), '桌宠导入队列繁忙，请稍后重试。', 503)
            try:
                result = pet_skins.import_files(location, user['id'], self.headers.get('Content-Type',''), self.read_body(17 << 20))
            finally:
                pet_skins.DOWNLOADS.release()
            return self.respond(result)
        thread = re.fullmatch(r'/api/tasks/([1-9][0-9]{0,14})/(comments|files)(?:/([1-9][0-9]{0,14}))?', path)
        if thread and method == 'POST' and thread[2] == 'files' and not thread[3]:
            with wf.database(location) as db:
                wf.view_task(db, user, int(thread[1]))
            with self.uploaded() as (filename, contents, _note, _path):
                with wf.database(location, write=True) as db:
                    result = wf.add_task_file(db, user, int(thread[1]), filename, contents)
            return self.respond(result)
        if thread and method == 'DELETE' and thread[3]:
            with wf.database(location, write=True) as db:
                result = (wf.delete_task_comment if thread[2] == 'comments' else wf.delete_task_file)(db, user, int(thread[1]), int(thread[3]))
            return self.respond(result)
        plan_files = re.fullmatch(r'/api/plan/([1-9][0-9]{0,14})/files(?:/([1-9][0-9]{0,14}))?', path)
        if plan_files and method == 'POST' and not plan_files[2]:
            with wf.database(location) as db:
                wf.plan_card(db, user, int(plan_files[1]), write=True)
            with self.uploaded() as (filename, contents, _note, _path):
                with wf.database(location, write=True) as db:
                    result = wf.plan_file_add(db, user, int(plan_files[1]), filename, contents)
            return self.respond(result)
        if plan_files and method == 'DELETE' and plan_files[2]:
            with wf.database(location, write=True) as db:
                result = wf.plan_file_delete(db, user, int(plan_files[1]), int(plan_files[2]))
            return self.respond(result)
        match = MATCH.fullmatch(path)
        if method == 'POST' and match and match[1] == 'drawings' and match[3] in ('submit', 'revise'):
            drawing_id = int(match[2])
            base_version = None
            if match[3] == 'revise':
                base_version = wf.ident(parse_qs(urlsplit(self.path).query).get('version', [''])[0], '退回版本')
            with wf.database(location) as db:
                allowed = wf.view_drawing(db, user, drawing_id)
                wf.require(allowed['can_submit'] or allowed['can_reupload'], '当前身份无法提交此图纸。', 403)
            with self.uploaded() as (filename, contents, note, _path):
                with wf.database(location, write=True) as db:
                    version = wf.submit_drawing(db, user, drawing_id, filename, contents, note, returned_version=base_version)
            ready, reason = converter.file_available(filename)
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
        markup = MARKUP_MATCH.fullmatch(path)
        if method=='POST' and path=='/api/me/signature':
            png = wf.signature_png(self.read_json(1500000))
            with wf.database(location,write=True) as db:
                result = wf.save_personal_signature(db,user['id'],png)
            return self.respond(result)
        data = self.read_json(2 * 1024 * 1024) if markup or (match and match[3]=='decision') or path.endswith('/cover') else self.read_json()
        if method == 'POST' and markup:
            with wf.database(location,write=True) as db:
                result = wf.markup_page(db,user,*map(int,markup.groups()),data=data)
            return self.respond(result)
        if method == 'POST' and path == '/api/pets/install':
            return self.respond(pet_skins.install(location, user['id'], data.get('source')))
        if method == 'POST' and path == '/api/pets/select':
            with wf.database(location, write=True) as db:
                result = pet_skins.select(db, user['id'], data.get('slug'))
            return self.respond(result)
        if method == 'POST' and path == '/api/pets/size':
            size = data.get('size')
            wf.require(type(size) is int and size in (80,100,125,150), '请选择有效的桌宠大小。')
            with wf.database(location, write=True) as db:
                db.execute('UPDATE members SET pet_size=? WHERE id=? AND active=1 AND pet_size<>?', (size,user['id'],size))
            return self.respond({'size': size})
        cosign = False
        if method=='POST' and match and match[1] in ('drawings','sets') and match[3]=='decision' and data.get('decision')=='approve':
            # 会签人通过只记入流转记录，不在图框里签名，所以不走下面的签章流程。
            with wf.database(location) as db:
                cosign = wf.is_cosign(db, match[1], int(match[2]), user)
        if method=='POST' and match and match[1] in ('drawings','sets') and match[3]=='decision' and data.get('decision')=='approve' and not cosign:
            wf.require(STAMP_SLOTS.acquire(timeout=5),'签章队列繁忙，请稍后重试。',503)
            try:
                result = approve_with_pdf(location,user,match[1],int(match[2]),data)
            finally:
                STAMP_SLOTS.release()
            return self.respond(result)
        if thread and method == 'POST' and thread[2] == 'comments' and not thread[3]:
            with wf.database(location, write=True) as db:
                result = wf.add_task_comment(db, user, int(thread[1]), data)
            return self.respond(result)
        cover_match=re.fullmatch(r'/api/projects/([1-9][0-9]{0,14})/cover',path)
        if method=='POST' and cover_match:
            with wf.database(location,write=True) as db:
                result=wf.set_project_cover(db,user,int(cover_match[1]),data)
            return self.respond(result)
        action_match=re.fullmatch(r'/api/(drawings|sets|tasks)/([1-9][0-9]*)/(annotations|issue|receive|return|nudge|link)',path)
        if method=='POST' and action_match:
            kind,record_id,action=action_match.groups()
            with wf.database(location,write=True) as db:
                result=wf.delivery_action(db,user,kind,int(record_id),action,data)
            return self.respond(result)
        if method == 'POST' and match and match[3] == 'stamp' and match[1] in ('sets', 'projects'):
            return self.stamp_scope(match[1], int(match[2]), user, data, location)
        if method == 'POST' and match and match[1] == 'drawings' and match[3] == 'stamp':
            return self.stamp_drawing(int(match[2]), user, data, location)
        if method == 'POST' and BUNDLE_MATCH.fullmatch(path):
            set_id = int(BUNDLE_MATCH.fullmatch(path)[1])
            built = build_bundle(location, user, set_id)
            return self.respond({'ok': True, **{key: built[key] for key in ('filename', 'pages', 'size', 'count')}})
        with wf.database(location, write=True) as db:
            if method == 'POST' and path == '/api/converter/engine':
                # 转换引擎决定这台服务器用哪个 CAD 出图，只由主任工程师改。
                wf.admin(user)
                try:
                    result = converter.set_engine(data.get('progid'))
                except converter.Failure as exc:
                    raise wf.Problem(str(exc), 409) from exc
            elif method == 'POST' and path == '/api/members':
                user = wf.one(db, 'members', user['id'])
                wf.require(user['active'], '账号已停用。', 403)
                result = {'id': wf.create_member(db, data, user)}
            elif method == 'POST' and path == '/api/password':
                result = wf.change_password(db, user, data)
            elif method == 'PATCH' and path == '/api/overview/preferences':
                result = wf.save_overview_prefs(db, user, data)
            elif method == 'POST' and path == '/api/projects':
                result = {'id': wf.save_project(db, user, data)}
            elif method == 'POST' and path == '/api/tasks':
                result = wf.create_tasks(db, user, data)
            elif method == 'POST' and path == '/api/personal-tasks':
                result = {'id': wf.save_personal_task(db, user, data)}
            elif method == 'PATCH' and (personal := re.fullmatch(r'/api/personal-tasks/([1-9][0-9]{0,14})',path)):
                result = {'id': wf.save_personal_task(db, user, data, int(personal[1]))}
            elif method == 'POST' and (request_match := re.fullmatch(r'/api/dispatch-requests/([1-9][0-9]{0,14})/decision',path)):
                result = wf.decide_dispatch(db, user, int(request_match[1]), data)
            elif method == 'POST' and (request_match := re.fullmatch(r'/api/dispatch-requests/([1-9][0-9]{0,14})/acknowledge',path)):
                result = wf.acknowledge_dispatch(db, user, int(request_match[1]))
            elif method == 'POST' and path == '/api/drawings':
                result = {'id': wf.create_drawing(db, user, data)}
            elif method == 'POST' and path == '/api/sets/prepare':
                result = wf.prepare_folder(db, user, data)
            elif method == 'POST' and (draft_match := re.fullmatch(r'/api/drawings/([1-9][0-9]{0,14})/discard', path)):
                result = wf.draft_discard(db, user, int(draft_match[1]))
            elif method == 'POST' and path == '/api/plan':
                result = wf.plan_add(db, user, data)
            elif method == 'POST' and (plan_match := re.fullmatch(r'/api/projects/([1-9][0-9]{0,14})/plan', path)):
                result = wf.plan_setup(db, user, int(plan_match[1]), data)
            elif method == 'POST' and (plan_match := re.fullmatch(r'/api/projects/([1-9][0-9]{0,14})/flow', path)):
                result = wf.plan_flow_save(db, user, int(plan_match[1]), data)
            elif method == 'POST' and (plan_match := re.fullmatch(r'/api/projects/([1-9][0-9]{0,14})/plan-(tasks|layout)', path)):
                result = (wf.plan_tasks_make if plan_match[2] == 'tasks' else wf.plan_layout)(db, user, int(plan_match[1]), data)
            elif method == 'POST' and (plan_match := re.fullmatch(r'/api/plan/([1-9][0-9]{0,14})/restore', path)):
                result = wf.plan_restore(db, user, int(plan_match[1]), data)
            elif method == 'POST' and (plan_match := re.fullmatch(r'/api/plan-notes/([1-9][0-9]{0,14})/reopen', path)):
                result = wf.plan_note_reopen(db, user, int(plan_match[1]))
            elif method == 'POST' and (plan_match := re.fullmatch(r'/api/projects/([1-9][0-9]{0,14})/milestones', path)):
                result = wf.plan_milestone_save(db, user, data, project_id=int(plan_match[1]))
            elif method in ('PATCH', 'DELETE') and (plan_match := re.fullmatch(r'/api/milestones/([1-9][0-9]{0,14})', path)):
                result = wf.plan_milestone_delete(db, user, int(plan_match[1])) if method == 'DELETE' else wf.plan_milestone_save(db, user, data, milestone_id=int(plan_match[1]))
            elif method == 'POST' and path == '/api/plan-standard':
                result = wf.plan_standard_save(db, user, data)
            elif method == 'POST' and path == '/api/plan-templates':
                result = wf.plan_template_create(db, user, data)
            elif method == 'PATCH' and (plan_match := re.fullmatch(r'/api/plan-templates/([a-z][a-z0-9]{0,15})', path)):
                result = wf.plan_template_patch(db, user, plan_match[1], data)
            elif method == 'DELETE' and (plan_match := re.fullmatch(r'/api/plan-templates/([a-z][a-z0-9]{0,15})', path)):
                result = wf.plan_template_delete(db, user, plan_match[1], data)
            elif method == 'POST' and (plan_match := re.fullmatch(r'/api/plan-templates/([a-z][a-z0-9]{0,15})/restore', path)):
                result = wf.plan_template_restore(db, user, plan_match[1])
            elif method in ('PATCH', 'DELETE') and (plan_match := re.fullmatch(r'/api/plan/([1-9][0-9]{0,14})', path)):
                result = wf.plan_delete(db, user, int(plan_match[1])) if method == 'DELETE' else wf.plan_update_card(db, user, int(plan_match[1]), data)
            elif method == 'POST' and (plan_match := re.fullmatch(r'/api/plan/([1-9][0-9]{0,14})/(action|body|notes)', path)):
                handler = {'action': wf.plan_action, 'body': wf.plan_body, 'notes': wf.plan_note_add}[plan_match[2]]
                result = handler(db, user, int(plan_match[1]), data)
                result = result if isinstance(result, dict) else {'id': result}
            elif method == 'POST' and (plan_match := re.fullmatch(r'/api/plan-notes/([1-9][0-9]{0,14})/close', path)):
                result = wf.plan_note_close(db, user, int(plan_match[1]), data)
            elif method == 'DELETE' and (plan_match := re.fullmatch(r'/api/plan-notes/([1-9][0-9]{0,14})', path)):
                result = wf.plan_note_delete(db, user, int(plan_match[1]))
            elif match:
                kind, item, action, _ = match.groups()
                record_id = int(item)
                result = {'ok': True}
                if kind == 'members':
                    user = wf.one(db, 'members', user['id'])
                    wf.require(user['active'], '账号已停用。', 403)
                if method == 'DELETE' and action is None and kind == 'members':
                    result = wf.delete_member(db, user, record_id)
                elif method == 'DELETE' and action is None and kind == 'projects':
                    result = wf.delete_project(db, user, record_id, data)
                elif method == 'DELETE' and action is None and kind == 'tasks':
                    result = wf.delete_task(db, user, record_id)
                elif method == 'PATCH' and kind == 'projects' and action is None:
                    result = {'id': wf.save_project(db, user, data, record_id)}
                elif method == 'PATCH' and kind == 'members' and action is None:
                    result = wf.update_member(db, user, record_id, data)
                elif method == 'PATCH' and kind == 'projects' and action == 'progress':
                    result = {'id': record_id, 'progress': wf.set_project_progress(db, user, record_id, data)}
                elif method == 'PATCH' and kind == 'tasks' and action is None:
                    wf.update_task(db, user, record_id, data)
                elif method == 'PATCH' and kind == 'drawings' and action is None:
                    result = {'id': wf.update_drawing(db, user, record_id, data)}
                elif method == 'POST' and kind == 'drawings' and action == 'decision':
                    result = wf.decide_drawing(db, user, record_id, data)
                elif method == 'POST' and kind == 'sets' and action == 'submit':
                    result = {'ok': True, 'count': wf.submit_set(db, user, record_id,
                                                                wf.text(data, 'note', '提交说明', 2000), data.get('token'), data.get('revision'))}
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
                  'approver_id': pick('approver'), 'stamper_id': pick('stamper'), 'task_id': pick('task')}
        project_id = pick('project')
        folder = unquote(self.headers.get('X-Folder', ''))
        # The top folder is the package: every sheet dropped with it is reviewed together.
        root = unquote(self.headers.get('X-Root', ''))
        wf.require(len(root) <= 4096, '图纸包名称过长。')
        with self.uploaded() as (filename, contents, note, _path):
            with wf.database(location, write=True) as db:
                outcome = wf.batch_upload(db, user, project_id, filename, contents, note, folder, people, root, pick('batch'))
                if root and outcome['action'] in ('created','versioned','unchanged'):
                    row = db.execute('SELECT received FROM folder_uploads WHERE set_id=?', (outcome['set_id'],)).fetchone()
                    received = json.loads(row[0]); received[f'{wf.clean_folder(folder)}/{wf.clean_upload_name(filename)}'] = outcome['drawing_id']
                    db.execute('UPDATE folder_uploads SET received=? WHERE set_id=?', (json.dumps(received),outcome['set_id']))
        if outcome['action'] in ('created', 'versioned'):
            ready, reason = converter.file_available(filename)
            if ready:
                converter.enqueue(outcome['drawing_id'], outcome['version'])
            else:
                with wf.database(location, write=True) as db:
                    wf.set_version_pdf(db, outcome['drawing_id'], outcome['version'], 'failed',
                                       error=f'本机未就绪：{reason}')
        return self.respond({'ok': True, **outcome})

    def reconvert(self, user, drawing_id, location):
        """Retry a failed preview without touching the drawing or its flow."""
        with wf.database(location) as db:
            drawing = wf.view_drawing(db, user, drawing_id)
            wf.require(drawing['version'] > 0, '这张图纸还没有提交版本。', 409)
            row = db.execute('SELECT pdf_state,filename FROM drawing_versions WHERE drawing_id=? AND version=?',
                             (drawing_id, drawing['version'])).fetchone()
        wf.require(row and row['pdf_state'] in ('failed', 'none'), '当前版本已有预览或正在转换。', 409)
        ready, reason = converter.file_available(row['filename'])
        wf.require(ready, reason, 503)
        converter.retry(drawing_id, drawing['version'])
        return self.respond({'ok': True})

    def stamp_drawing(self, drawing_id, user, data, location):
        """Embed the seal before opening the write transaction, so the DB stays free."""
        version = wf.ident(data.get('version'), '图纸版本')
        pdf, geometry = None, None
        with wf.database(location) as db:
            drawing = wf.view_drawing(db, user, drawing_id)
            wf.require(drawing['can_stamp'], '仅待盖章状态的指定盖章人可以登记。', 403)
            wf.require(not drawing['set_id'],'包内图纸请使用整包盖章。',409)
            wf.require(drawing['version'] == version, '版本已变化，请刷新。', 409)
        # 章要盖在签好名的图纸上，所以先取带签名的版本。
        pdf = ensure_signed_pdf(location, drawing_id, version)
        wf.require(pdf,'当前版本没有可盖章的 PDF。',409)
        with wf.database(location) as db:
            wf.require_complete_signatures(db,drawing_id,version)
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
                raise wf.Problem('电子盖章处理失败，图纸仍在待盖章。', 500)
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
                wf.require(data.get('revision')==package['revision'],'图纸包已变化，请重新打开。',409)
                targets = wf.stamp_targets(db, set_id=scope_id)
                label = package['name']
            else:
                project = wf.one(db, 'projects', scope_id)
                wf.require(wf.can_view_project(db, user, scope_id), '记录不存在或不可访问。', 404)
                targets = [d for d in wf.stamp_targets(db, project_id=scope_id)
                           if not d['set_id'] and wf.permissions_drawing(d, user, project)['can_stamp']]
                label = f"{project['code']} · {project['name']}"
        wf.require(targets, '没有处于待盖章状态、且由你负责盖章的图纸。', 409)
        # 还在转换的图纸此刻盖不上章，静默跳过会交回一批没章的文件，宁可让盖章人稍等。
        readiness = wf.stamp_readiness(targets)
        wf.require(not readiness['converting'],
                   f'还有 {len(readiness["converting"])} 张图纸正在转换，转完才能整包盖章，请稍后重试。', 409)
        wf.require(not readiness['without_pdf'],'有图纸缺少 PDF，请先处理，再整批盖章。',409)
        job = self.start_stamp_job(location, user, targets, reference, note, pages, size, label,
                                   centre_x, centre_y, scope_id if kind=='sets' else None, data.get('revision'))
        return self.respond({'ok': True, 'job': job, 'count': len(targets),
                             'without_pdf': len(readiness['without_pdf'])})

    @staticmethod
    def start_stamp_job(location, user, targets, reference, note, pages, size, label,
                        centre_x=0.82, centre_y=0.86,set_id=None, revision=None):
        job = {'id': uuid.uuid4().hex[:12], 'state': 'running', 'label': label, 'total': len(targets),
               'done': 0, 'stamped': 0, 'registered': 0, 'failed': [], 'started_at': wf.now(),
               'bundle': None, 'set_id': set_id, 'project_id': targets[0]['project_id'], 'revision': revision,
               'zone': {'x': centre_x, 'y': centre_y, 'size': size}}
        wf.require(STAMP_SLOTS.acquire(blocking=False),'盖章队列繁忙，请稍后重试。',503)
        def persist():
            with wf.database(location,write=True) as db:
                db.execute('INSERT OR REPLACE INTO stamp_jobs VALUES (?,?,?)',(job['id'],user['id'],json.dumps(job,ensure_ascii=False)))
        def run():
            try:
                Handler.stamp_worker(job,location,user,targets,reference,note,pages,size,centre_x,centre_y,persist)
            except Exception as exc:
                job['state']='failed'; job['failed'].append({'message':str(exc)[:200]})
            finally:
                try: persist()
                finally: STAMP_SLOTS.release()
        try:
            with wf.database(location,write=True) as db:
                if set_id:
                    running=db.execute("SELECT 1 FROM stamp_jobs WHERE json_extract(payload,'$.set_id')=? AND json_extract(payload,'$.state') IN ('running','bundling') LIMIT 1",(set_id,)).fetchone()
                    wf.require(not running,'这个图纸包正在盖章。',409)
                db.execute('INSERT INTO stamp_jobs VALUES(?,?,?)',(job['id'],user['id'],json.dumps(job,ensure_ascii=False)))
            threading.Thread(target=run,daemon=True).start()
        except BaseException:
            STAMP_SLOTS.release()
            raise
        return job

    @staticmethod
    def stamp_worker(job, location, user, targets, reference, note, pages, size,
                     centre_x=0.82, centre_y=0.86,persist=lambda:None):
        """Embed the seal sheet by sheet, committing each one so progress is visible."""
        for target in targets:
            drawing_id = target['id']
            try:
                with wf.database(location) as db:
                    row = db.execute('SELECT d.version,d.code FROM drawings d WHERE d.id=?',
                                     (drawing_id,)).fetchone()
                wf.require(row is not None, '图纸不存在。', 404)
                wf.require(row['version']==target['version'],'图纸版本已变化。',409)
                # 先拿带签名的版本，章盖在签名之后，两者都留在同一份 PDF 里。
                pdf = ensure_signed_pdf(location, drawing_id, row['version'])
                stamped, geometry = None, None
                if pdf:
                    stamped = converter.stamp(pdf, pages, centre_x, centre_y, size)
                    geometry = {'page': 0, 'x': centre_x, 'y': centre_y, 'size': size}
                data = {'reference': reference, 'note': note, 'version': row['version']}
                with wf.database(location, write=True) as db:
                    if job.get('set_id'):
                        wf.require(wf.one(db,'drawing_sets',job['set_id'])['revision']==job['revision'],'作业期间图纸包已变化。',409)
                    wf.record_stamp(db, user, drawing_id, data, stamped, geometry)
                job['stamped' if stamped is not None else 'registered'] += 1
            except Exception as exc:  # noqa: BLE001 - one bad sheet must not stop the package
                job['failed'].append({'id': drawing_id, 'code': target.get('code') or '',
                                      'message': str(exc)[:200]})
            finally:
                job['done'] += 1
                persist()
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
        job['state'] = 'failed' if job['failed'] or job.get('bundle_error') else 'done'

    def agreements_api(self, method, path, user, db):
        """协议录入：一个项目一份数据。

        可见性完全沿用项目那一套：非管理员只有在项目里有任务/图纸才看得见，
        所以别人负责的项目里的协议，这边连列表都拿不到，更不会有数据。
        """
        wf.require(user, '请先登录。', 401)
        parts = [seg for seg in path[len('/api/agreements'):].split('/') if seg]
        kinds = [{'kind': kind, 'title': title} for kind, title in agreements.SHEETS]
        if not parts:
            wf.require(method == 'GET', '请指定项目。', 405)
            query = parse_qs(urlsplit(self.path).query)
            project_id = wf.ident((query.get('project_id') or [''])[0], '项目')
            wf.require(wf.can_view_project(db, user, project_id), '项目不存在或不可访问。', 404)
            stored = agreements.load(db, project_id)
            return self.respond({'project_id': project_id, 'kinds': kinds, **stored})
        wf.require(parts[0].isascii() and parts[0].isdigit(), '地址不对。', 404)
        project_id = int(parts[0])
        wf.require(wf.can_view_project(db, user, project_id), '项目不存在或不可访问。', 404)
        action = parts[1] if len(parts) > 1 else ''

        if action == 'pdf':
            wf.require(method == 'GET', '导出只支持读取。', 405)
            query = parse_qs(urlsplit(self.path).query)
            kind = (query.get('kind') or [''])[0]
            wf.require(kind in agreements.SHEET_NAMES, '没有这个协议类型。', 404)
            stored = agreements.load(db, project_id)
            project = wf.one(db, 'projects', project_id)
            stamp = datetime.now().strftime('%Y%m%d-%H%M%S')
            target = agreements.PDF_DIR / f'{project["code"]}-{kind}-{stamp}.pdf'
            produced = agreements.export_pdf(kind, stored['data'], target,
                                             agreements.project_files(db, project_id))
            filename = f'{project["code"]}_{kind}.pdf'
            mode = 'attachment' if (query.get('download') or [''])[0] == '1' else 'inline'
            return self.reply_file(200, produced, 'application/pdf',
                                   [('Content-Disposition', Handler.disposition(mode, filename))])

        if action == 'files' and len(parts) > 2:
            wf.require(method == 'DELETE', '不支持的操作。', 405)
            wf.require(parts[2].isdigit(), '地址不对。', 404)
            wf.require(wf.one(db, 'projects', project_id)['status'] != 'closed', '项目已归档，不可修改。', 409)
            with wf.database(self.server.db_path, write=True) as wdb:
                agreements.delete_file(wdb, project_id, int(parts[2]))
                files = agreements.list_files(wdb, project_id)
            return self.respond({'ok': True, 'files': files})

        if action == 'files':
            if method == 'GET':
                return self.respond({'files': agreements.list_files(db, project_id)})
            wf.require(method == 'POST', '不支持的操作。', 405)
            wf.open_project(db, project_id)
            name, path, _note = self.read_upload()
            try:
                content = path.read_bytes()
            finally:
                path.unlink(missing_ok=True)
            query = parse_qs(urlsplit(self.path).query)
            kind = (query.get('kind') or [''])[0][:40]
            with wf.database(self.server.db_path, write=True) as wdb:
                agreements.add_file(wdb, project_id, kind, name, content)
                files = agreements.list_files(wdb, project_id)
            return self.respond({'ok': True, 'files': files})

        wf.require(not action, '地址不对。', 404)
        if method == 'GET':
            stored = agreements.load(db, project_id)
            return self.respond({'project_id': project_id, 'kinds': kinds,
                                 'forms': agreements.forms(), 'files': agreements.list_files(db, project_id),
                                 'data': stored['data'], 'updated_at': stored['updated_at'],
                                 'values': agreements.recalc(stored['data']),
                                 'schema': agreements.sheet_schema(agreements.INPUT_SHEET)})
        if method in ('POST', 'PATCH'):
            wf.open_project(db, project_id)
            payload = self.read_json()
            data = payload.get('data')
            wf.require(isinstance(data, dict), '数据格式不对。', 400)
            wf.require(len(data) <= 4000, '一次提交的格子太多了。', 413)
            clean = {}
            for coord, value in data.items():
                if not isinstance(coord, str) or not re.fullmatch(r'[A-Z]{1,3}[1-9][0-9]{0,4}', coord):
                    continue
                if isinstance(value, str):
                    text = value.strip()
                    if not text:
                        continue
                    if len(text) > 300:
                        continue
                    try:                      # 数字要按数字写，否则公式算不了
                        number = float(text)
                        value = int(number) if number.is_integer() else number
                    except ValueError:
                        value = text
                if value in ('', None):
                    continue
                clean[coord] = value
            values = agreements.recalc(clean)
            with wf.database(self.server.db_path, write=True) as wdb:
                agreements.save(wdb, project_id, clean, user['id'])
            return self.respond({'ok': True, 'values': values,
                                 'updated_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S')})
        raise wf.Problem('不支持的请求方式。', 405)

    def read_api(self, db, user, path):
        if path=='/api/me/signature':
            return wf.personal_signature(db,user['id']), ()
        markup = MARKUP_MATCH.fullmatch(path)
        if markup:
            return wf.markup_page(db,user,*map(int,markup.groups())), ()
        if path == '/api/pets':
            return pet_skins.library(db, user['id']), ()
        skin = re.fullmatch(r'/api/pets/([a-z0-9][a-z0-9_-]{0,119})/atlas', path)
        if skin:
            row = db.execute('SELECT p.atlas FROM member_pets m JOIN pet_skins p ON p.slug=m.slug WHERE m.member_id=? AND m.slug=?',
                             (user['id'],skin[1])).fetchone()
            wf.require(row, '桌宠素材不存在。', 404)
            return row['atlas'], (), 'image/webp'
        cover = re.fullmatch(r'/api/projects/([1-9][0-9]{0,14})/cover', path)
        if cover:
            kind, blob = wf.project_cover(db, user, int(cover[1]))
            # 地址里带着封面的版本号，换了封面地址就变，所以可以让浏览器一直缓存。
            return blob, [('Cache-Control', 'private, max-age=31536000, immutable')], kind
        thread = re.fullmatch(r'/api/tasks/([1-9][0-9]{0,14})/(thread|files/([1-9][0-9]{0,14}))', path)
        if thread and thread[2] == 'thread':
            return wf.task_thread(db, user, int(thread[1])), ()
        if thread:
            name, blob = wf.task_file(db, user, int(thread[1]), int(thread[3]))
            # 附件一律按下载处理，不在本站页面里直接打开，免得别人传来的网页文件在这里运行。
            return blob, [('Content-Disposition', Handler.disposition('attachment', name))], 'application/octet-stream'
        plan_read = re.fullmatch(r'/api/plan/([1-9][0-9]{0,14})(?:/files/([1-9][0-9]{0,14}))?', path)
        if plan_read and plan_read[2]:
            name, blob = wf.plan_file(db, user, int(plan_read[1]), int(plan_read[2]))
            return blob, [('Content-Disposition', Handler.disposition('attachment', name))], 'application/octet-stream'
        if plan_read:
            return wf.plan_detail(db, user, int(plan_read[1])), ()
        if path == '/api/library':
            return library.listing(), ()
        if path == '/api/library/file':
            data, name, kind, inline = library.read(parse_qs(urlsplit(self.path).query).get('path', [''])[0])
            return data, [('Content-Disposition', Handler.disposition('inline' if inline else 'attachment', name))], kind
        if path == '/api/state':
            since=parse_qs(urlsplit(self.path).query).get('since',[''])[0]
            if since==wf.state_revision(db,user):
                return {'unchanged':True}, ()
            return wf.state(db, user), ()
        if path=='/api/health/modules':
            return {'database':'ok','modules':dict(MODULE_ERRORS),'pdf':converter.file_available('sample.pdf'),'cad':converter.available()},()
        if path == '/api/seal.png':
            try:
                return converter.seal_image().read_bytes(), (), 'image/png'
            except converter.Failure as exc:
                raise wf.Problem(str(exc) or '还没有配置印章。', 404) from exc
        job = JOB_MATCH.fullmatch(path)
        if job:
            row=db.execute('SELECT * FROM stamp_jobs WHERE id=?',(job[1],)).fetchone()
            wf.require(row, '盖章任务不存在或已过期。', 404)
            payload = json.loads(row['payload'])
            if row['user_id'] != user['id'] and user['role'] != 'owner':
                wf.require(user['role'] == 'admin' and wf.can_view_project(db, user, payload.get('project_id')),
                           '盖章任务不存在或已过期。', 404)
            return payload, ()
        bundle = BUNDLE_MATCH.fullmatch(path)
        if bundle:
            set_id = int(bundle[1])
            with wf.database(self.server.db_path) as db:
                package = wf.one(db, 'drawing_sets', set_id)
                wf.set_detail(db,user,set_id)
                wf.stamped_members(db,set_id)
                record = wf.bundle_for_set(db, set_id)
            if not record:
                record = build_bundle(self.server.db_path, user, set_id)
            return (Path(record['path']),
                    [('Content-Disposition', Handler.disposition('attachment', record['filename']))],
                    'application/pdf', record)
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
            if parse_qs(urlsplit(self.path).query).get('controlled') == ['1']:
                source, _ = wf.version_pdf(db, user, drawing_id, version, stamped=True)
                key = converter.page_key(self.server.db_path,drawing_id,version,'issued-'+hashlib.sha256(source).hexdigest()[:16])
                target = converter.PAGES / key / f'page-{int(page):04d}.png'
                if not target.is_file():
                    converter.ensure_pages(source,key)
                wf.require(target.is_file(),'页码不存在。',404)
                return target.read_bytes(), (), 'image/png'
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
        # 中文名走 filename*（Chromium/Edge 都认），filename 留一个纯 ASCII 的兜底，
        # 免得个别浏览器把文件存成 "drawing" 这种没意义的名字。
        stem, dot, suffix = filename.rpartition('.')
        if not dot:
            stem, suffix = filename, ''
        ascii_stem = re.sub(r'[^A-Za-z0-9._-]+', '-', stem).strip('-._') or 'drawing'
        ascii_name = f'{ascii_stem}.{suffix}' if suffix else ascii_stem
        return f"{kind}; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename, safe='')}"


def bootstrap(path):
    with wf.database(path) as db:
        wf.require(not db.execute('SELECT 1 FROM members LIMIT 1').fetchone(), '该数据库已初始化成员，请通过管理员账号管理。')
    print('初始化本机超级管理员（唯一一个，可以设置一级管理员）。')
    name = input('姓名：').strip()
    username = input('账号（字母/数字）：').strip()
    password = getpass('密码（至少 10 位，不回显）：')
    wf.require(password == getpass('再次输入密码：'), '两次输入的密码不一致。')
    with wf.database(path, write=True) as db:
        wf.require(not db.execute('SELECT 1 FROM members LIMIT 1').fetchone(), '该数据库已初始化成员。')
        wf.create_member(db, {'name': name, 'username': username, 'password': password, 'team': '管理', 'role': 'owner'})
    print('已创建管理员。使用 python server.py 启动正式本地模式。')


def main():
    parser = argparse.ArgumentParser(description='工程协同台（本机服务）')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--demo', action='store_true', help='使用独立演示数据库及示例账号')
    mode.add_argument('--init-admin', action='store_true', help='初始化正式数据库的首个管理员')
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--lan', action='store_true', help='允许同一局域网内的同事访问（正式模式下用账号登录）')
    parser.add_argument('--db', type=Path, help='自定义 SQLite 文件位置')
    args = parser.parse_args()
    path = args.db or ROOT / ('engineering-demo.sqlite3' if args.demo else 'engineering.sqlite3')
    try:
        wf.initialize(path, args.demo)
        if 'agreements' not in MODULE_ERRORS:
            try: agreements.initialize(path)
            except Exception as exc:
                MODULE_ERRORS['agreements']=f'协议模块初始化失败：{exc}'
        with wf.database(path,write=True) as db:
            for r in db.execute('SELECT * FROM stamp_jobs'):
                job=json.loads(r['payload'])
                if job['state'] in ('running','bundling'):
                    job['state']='interrupted'; job['failed'].append({'message':'服务已重启，请核对已盖清单并重试剩余图纸。'})
                    db.execute('UPDATE stamp_jobs SET payload=? WHERE id=?',(json.dumps(job,ensure_ascii=False),r['id']))
        if args.init_admin:
            return bootstrap(path)
        if not args.demo:
            with wf.database(path) as db:
                wf.require(db.execute("SELECT 1 FROM members WHERE active=1 AND role IN ('developer','owner','admin') LIMIT 1").fetchone(),
                           '尚未初始化，请先运行 python server.py --init-admin。')
        ready, reason = converter.available()
        if 'converter' not in MODULE_ERRORS:
            converter.configure(path)
        if ready:
            if args.demo:
                # Demo drawings are seeded as DXF; give them a sheet the reviewer can open.
                converter.backfill_demo()
                converter.backfill_demo_seals()
            resumed = converter.resume(cad_ready=True)
            if resumed:
                print(f'正在补转 {resumed} 个未完成的图纸预览。', flush=True)
        else:
            print(f'CAD 转换不可用：{reason}', file=sys.stderr)
            if 'converter' not in MODULE_ERRORS and converter.file_available('a.pdf')[0]:
                if args.demo: converter.backfill_demo()
                converter.resume()
        logdir=DATA/'logs'; logdir.mkdir(parents=True,exist_ok=True)
        loghandler=RotatingFileHandler(logdir/'service.log',maxBytes=2000000,backupCount=3,encoding='utf-8')
        loghandler.setFormatter(logging.Formatter('%(asctime)s %(message)s'))
        LOGGER.addHandler(loghandler); LOGGER.setLevel(logging.INFO)
        address = ('0.0.0.0' if args.lan else '127.0.0.1', args.port)
        with LocalServer(address, path, args.demo, args.lan) as server:
            mode = '演示' if args.demo else '正式'
            print(f'工程协同台（{mode}）：http://127.0.0.1:{server.server_port}', flush=True)
            if args.lan:
                print(f'同事访问地址：http://{local_addresses()[0]}:{server.server_port}/join', flush=True)
                print(f'局域网地址：{", ".join(f"http://{ip}:{server.server_port}" for ip in local_addresses())}', flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (wf.Problem, OSError, sqlite3.Error) as exc:
        parser.exit(1, f'{exc}\n')


if __name__ == '__main__':
    main()
