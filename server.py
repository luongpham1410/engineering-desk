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
from ipaddress import ip_address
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
import project_files
from host_monitor import HostMonitor
from department_stamp.app.settings import position_label
import pet_skins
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
# 通用图检索是另一台机器上的独立服务，它自带 X-Frame-Options: DENY，浏览器不允许嵌入。
# 这里只做只读转发，把这个头摘掉，工作台里就能直接看。
GENERAL_DRAWINGS = os.environ.get('GENERAL_DRAWINGS_URL', 'http://10.1.15.111:8787').rstrip('/')
PROXY_PREFIX = '/tools'
ASSETS = {'/': ('index.html', 'text/html; charset=utf-8'),
          '/index.html': ('index.html', 'text/html; charset=utf-8'),
          '/favicon.ico': ('desktop/icon.ico', 'image/x-icon'),
          '/app.js': ('app.js', 'text/javascript; charset=utf-8'),
          '/project-files.js': ('project-files.js', 'text/javascript; charset=utf-8'),
          '/workbook-preview.js': ('workbook-preview.js', 'text/javascript; charset=utf-8'),
          '/worksheet-worker.js': ('worksheet-worker.js', 'text/javascript; charset=utf-8'),
          '/sheetjs-0.20.3.min.js': ('sheetjs-0.20.3.min.js', 'text/javascript; charset=utf-8'),
          '/signing.js': ('signing.js', 'text/javascript; charset=utf-8'),
          '/overview.js': ('overview.js', 'text/javascript; charset=utf-8'),
          '/wbs.js': ('wbs.js', 'text/javascript; charset=utf-8'),
          '/wbs-import.js': ('wbs-import.js', 'text/javascript; charset=utf-8'),
          '/wbs.css': ('wbs.css', 'text/css; charset=utf-8'),
          '/overview.css': ('overview.css', 'text/css; charset=utf-8'),
          '/review': ('review.html', 'text/html; charset=utf-8'),
          '/review.js': ('review.js', 'text/javascript; charset=utf-8'),
          '/review.css': ('review.css', 'text/css; charset=utf-8'),
          '/review-icons.svg': ('review-icons.svg', 'image/svg+xml'),
          '/styles.css': ('styles.css', 'text/css; charset=utf-8'),
          '/refine.css': ('refine.css', 'text/css; charset=utf-8'),
          '/covers.css': ('covers.css', 'text/css; charset=utf-8'),
          '/fun.css': ('fun.css', 'text/css; charset=utf-8'),
          '/theme.css': ('theme.css', 'text/css; charset=utf-8'),
          '/plan.css': ('plan.css', 'text/css; charset=utf-8'),
          '/work.css': ('work.css', 'text/css; charset=utf-8'),
          '/desk.css': ('desk.css', 'text/css; charset=utf-8'),
          '/v60.css': ('v60.css', 'text/css; charset=utf-8'),
          '/i18n-en.js': ('i18n-en.js', 'text/javascript; charset=utf-8'),
          '/i18n-v2.js': ('i18n-v2.js', 'text/javascript; charset=utf-8'),
          '/i18n.js': ('i18n.js', 'text/javascript; charset=utf-8'),
          '/v60-kit.js': ('v60-kit.js', 'text/javascript; charset=utf-8'),
          '/fun.js': ('fun.js', 'text/javascript; charset=utf-8'),
          '/theme.js': ('theme.js', 'text/javascript; charset=utf-8'),
          '/v60.js': ('v60.js', 'text/javascript; charset=utf-8'),
          '/v60-projects.css': ('v60-projects.css', 'text/css; charset=utf-8'),
          '/v60-project.css': ('v60-project.css', 'text/css; charset=utf-8'),
          '/v60-sheet.css': ('v60-sheet.css', 'text/css; charset=utf-8'),
          '/v60-home.css': ('v60-home.css', 'text/css; charset=utf-8'),
          '/v60-wbs.css': ('v60-wbs.css', 'text/css; charset=utf-8'),
          '/i18n-v60.js': ('i18n-v60.js', 'text/javascript; charset=utf-8'),
          '/i18n-v60-projects.js': ('i18n-v60-projects.js', 'text/javascript; charset=utf-8'),
          '/i18n-v60-project.js': ('i18n-v60-project.js', 'text/javascript; charset=utf-8'),
          '/i18n-v60-sheet.js': ('i18n-v60-sheet.js', 'text/javascript; charset=utf-8'),
          '/i18n-v60-home.js': ('i18n-v60-home.js', 'text/javascript; charset=utf-8'),
          '/v60-projects.js': ('v60-projects.js', 'text/javascript; charset=utf-8'),
          '/v60-project.js': ('v60-project.js', 'text/javascript; charset=utf-8'),
          '/v60-sheet.js': ('v60-sheet.js', 'text/javascript; charset=utf-8'),
          '/v60-home.js': ('v60-home.js', 'text/javascript; charset=utf-8'),
          '/v60-model.js': ('v60-model.js', 'text/javascript; charset=utf-8'),
          '/v60-members.js': ('v60-members.js', 'text/javascript; charset=utf-8'),
          '/v60-plan.js': ('v60-plan.js', 'text/javascript; charset=utf-8'),
          '/v60-tasks.js': ('v60-tasks.js', 'text/javascript; charset=utf-8'),
          '/i18n-v60-plan.js': ('i18n-v60-plan.js', 'text/javascript; charset=utf-8'),
          '/i18n-v60-tasks.js': ('i18n-v60-tasks.js', 'text/javascript; charset=utf-8'),
          '/v60-plan.css': ('v60-plan.css', 'text/css; charset=utf-8'),
          '/v60-tasks.css': ('v60-tasks.css', 'text/css; charset=utf-8'),
          '/v60-taskflow.js': ('v60-taskflow.js', 'text/javascript; charset=utf-8'),
          '/v60-taskflow.css': ('v60-taskflow.css', 'text/css; charset=utf-8'),
          '/i18n-v60-taskflow.js': ('i18n-v60-taskflow.js', 'text/javascript; charset=utf-8'),
          '/join': ('join.html', 'text/html; charset=utf-8'),
          '/join.html': ('join.html', 'text/html; charset=utf-8'),
          '/join.js': ('join.js', 'text/javascript; charset=utf-8'),
          # 桌面外壳的桌宠页：与主站同源，直接复用登录 Cookie。
          '/pet': ('desktop/pet.html', 'text/html; charset=utf-8'),
          '/pet.js': ('desktop/pet.js', 'text/javascript; charset=utf-8')}
MATCH = re.compile(r'^/api/(projects|members|tasks|drawings|sets)/([1-9][0-9]{0,14})(?:/(upload|submit|revise|decision|stamp|progress|reconvert|signature-positions|versions/([1-9][0-9]{0,14})/file))?$')
JOB_MATCH = re.compile(r'^/api/stamp-jobs/([0-9a-f]{12})$')
PLAN_SHEET = re.compile(r'/api/projects/([1-9][0-9]{0,14})/sheet((?:/[a-z0-9]+)*)')
PLAN_MILES = re.compile(r'/api/projects/([1-9][0-9]{0,14})/milestones((?:/[0-9]+)?)')
PLAN_BRANCHES = re.compile(r'/api/projects/([1-9][0-9]{0,14})/branches((?:/[0-9]+)?)')
PLAN_DATES = re.compile(r'/api/projects/([1-9][0-9]{0,14})/plan-dates')
PROJECT_FILES = re.compile(r'/api/projects/([1-9][0-9]{0,14})/file-cards(?:/(owners|groups|dfmea|upload|[1-9][0-9]{0,14})(?:/versions/([1-9][0-9]{0,14}))?)?')
FILE_GROUP = re.compile(r'/api/projects/([1-9][0-9]{0,14})/file-cards/groups/([1-9][0-9]{0,14})')
FILE_REVIEW = re.compile(r'/api/projects/([1-9]\d{0,14})/file-cards/([1-9]\d{0,14})/(submit|decision)')
BATCH_SUBMIT = re.compile(r'/api/projects/([1-9]\d{0,14})/file-cards/batch-submit')
PARTIAL_CARD = re.compile(r'/api/projects/([1-9]\d{0,14})/file-cards/([1-9]\d{0,14})/versions/([1-9]\d{0,14})/changes/(auto|plan|apply)')
CONTROLLED_CARD = re.compile(r'/api/projects/([1-9]\d{0,14})/file-cards/([1-9]\d{0,14})/versions/([1-9]\d{0,14})/controlled\.pdf')
CARD_PREVIEW = re.compile(r'/api/projects/([1-9]\d{0,14})/file-cards/([1-9]\d{0,14})/versions/([1-9]\d{0,14})/preview(?:/([1-9]\d{0,5}))?')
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
STAMP_PREVIEWS=threading.BoundedSemaphore(3)
BUNDLE_LOCKS = [threading.Lock() for _ in range(8)]
LOGGER=logging.getLogger('desk')


def stamp_request(data):
    wf.require(data.get('layout') in ('department-v1.4', 'department-position-v1'), '盖章规则已更新，请刷新工作台后确认逐页双章。')
    wf.require(data['layout'] != 'department-position-v1' or 'position' in data, '请选择盖章位置。')
    position = data.get('position', 'configured')
    try:
        position_label(position)
    except ValueError as exc:
        raise wf.Problem(str(exc)) from exc
    day = datetime.now().date()
    return (f'YZ-{day:%Y%m%d}-{uuid.uuid4().hex[:16].upper()}',
            wf.text(data, 'note', '盖章说明', 2000), day.isoformat(), position)


def seal_approved_sheet(location, user, drawing_id, version, reference, note, day, position, package=None):
    with wf.database(location) as db:
        drawing = wf.view_drawing(db, user, drawing_id)
        wf.require(drawing['can_stamp'], '仅指定内勤可为待盖章图纸盖章。', 403)
        wf.require(drawing['version'] == version, '图纸版本已变化，请刷新。', 409)
        wf.require_complete_signatures(db, drawing_id, version)
        row = db.execute('SELECT signed_pdf, sign_rev FROM drawing_versions WHERE drawing_id=? AND version=?',
                         (drawing_id, version)).fetchone()
        wf.require(row and row['signed_pdf'], '当前版本缺少已审签 PDF。', 409)
        edition=project_files.drawing_edition(db,drawing_id,version,releasing=True)
    try:
        stamped, receipt = converter.stamp(row['signed_pdf'], day, position,edition=edition)
    except (converter.Failure, OSError, TimeoutError) as exc:
        raise wf.Problem(f'自动盖章失败：{exc}', 409) from exc
    with wf.database(location, write=True) as db:
        if package:
            wf.require(wf.one(db, 'drawing_sets', package[0])['revision'] == package[1], '作业期间图纸包已变化。', 409)
        wf.require(wf.signature_revision(db, drawing_id, version) == row['sign_rev'], '审签记录已变化，请重新盖章。', 409)
        wf.record_stamp(db, user, drawing_id, dict(version=version, reference=reference, note=note), stamped, receipt)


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
            plans.append((key,sheet['code'],sheet['checker_id'],wf.signature_entries(db,*key,images=True),wf.signature_revision(db,*key)))
        db.execute('ROLLBACK TO preview_decision')
    with tempfile.TemporaryDirectory(prefix='desk-approval-') as scratch:
        staged=[]
        for key,code,checker,entries,revision in plans:
            with wf.database(location) as db:
                row=db.execute("SELECT pdf,pdf_pages FROM drawing_versions WHERE drawing_id=? AND version=? AND pdf_state='ready'",key).fetchone()
            wf.require(row and row['pdf'] and row['pdf_pages']>0,'缺少可审签的 PDF，请先转换或退回设计师补交。',409)
            try:
                signed,info=converter.sign(bytes(row['pdf']),entries)
            except Exception as exc:
                raise wf.Problem(f'岗位签章未生成：{exc}',409) from exc
            placements=info.get('placed',[])
            needed = {'checking':('check',), 'reviewing':('design','check','review'),'approving':wf.SIGN_ROLES}[data['stage']]
            if checker is None:
                needed=tuple(role for role in needed if role!='check')
            hits={(hit['role'],hit['page']) for hit in placements if hit['role'] not in ('review','approve') or hit.get('seal') or hit.get('ink')}
            missing = info.get('missing') or []
            for page in range(row['pdf_pages']):
                for role in needed:
                    if (role,page) not in hits:
                        reason = next((m['reason'] for m in missing if m['page']==page and m['role']==role), '签名或岗位章未写入')
                        raise wf.Problem(f'图纸 {code} V{key[1]} 第 {page+1} 页的{wf.SIGN_ROLE_NAMES[role]}栏：{reason}。',409)
            actual = {p['page']:p.get('box') for p in placements if p['role']==wf.SIGN_BY_STAGE[data['stage']] and p.get('ink')==data['signature_key']}
            wf.require([actual.get(n) for n in range(row['pdf_pages'])]==data['signature_sheets'][str(key[0])]['pages'], '本次签名未逐页写入指定位置。',409)
            path=Path(scratch)/f'{key[0]}.pdf'
            path.write_bytes(signed)
            staged.append((key,revision,path,placements,missing,hashlib.sha256(row['pdf']).digest()))
        with wf.database(location,write=True) as db:
            result=apply(db)
            for key,revision,path,placements,missing,digest in staged:
                row=db.execute("SELECT pdf FROM drawing_versions WHERE drawing_id=? AND version=? AND pdf_state='ready'",key).fetchone()
                wf.require(row and row[0] and hashlib.sha256(row[0]).digest()==digest and wf.signature_revision(db,*key)==revision,'签章期间图纸或岗位已变化。',409)
                wf.set_signed_pdf(db,*key,path.read_bytes(),revision,json.dumps(placements),json.dumps(missing))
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
        self.monitor = None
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

    def workstation_kind(self):
        # This label describes a direct connection. It never grants permissions.
        if any(key in self.headers for key in ('Forwarded', 'X-Forwarded-For', 'X-Real-IP')):
            return 'client'
        peer = self.client_address[0]
        if ip_address(peer).is_loopback or peer == self.connection.getsockname()[0]:
            return 'lan-host' if self.server.allow_lan else 'local-host'
        return 'client'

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
        note = unquote(self.headers.get('X-Note', ''))
        wf.require(len(note) <= 2000, '提交说明过长。')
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
        return filename, target, note

    @contextmanager
    def staged_upload(self):
        """Read the upload and always remove the temp file afterwards."""
        wf.require(UPLOAD_SLOTS.acquire(timeout=5),'上传繁忙，请稍后重试。',503)
        try:
            filename, path, note = self.read_upload()
            try:
                yield filename, path, note
            finally:
                path.unlink(missing_ok=True)
        finally:
            UPLOAD_SLOTS.release()

    @contextmanager
    def uploaded(self):
        with self.staged_upload() as (filename,path,note):
            yield filename,path.read_bytes(),note,path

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
        monitor = self.server.monitor
        if monitor and not monitor.enter_request():
            return self.respond({'error': '服务器正在重启，请稍后重试。'}, 503)
        try:
            return self.handle_workbench_request()
        finally:
            if monitor:
                monitor.leave_request()

    def handle_workbench_request(self):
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
        if user and self.server.monitor:
            self.server.monitor.seen(token)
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
            if path.startswith('/api/taskx/'):
                import task_extras; return task_extras.handle(self, method, path, user, location)
            if path.startswith('/api/agreements'):
                wf.require('agreements' not in MODULE_ERRORS,MODULE_ERRORS.get('agreements',''),503)
                return self.agreements_api(method, path, user, db)
            if (method, path) == ('GET', '/api/session'):
                demo_users = wf.catalog(db, True, True) if demo else []
                result = {'user': wf.public_member(user, True) if user else None, 'demo': demo,
                          'demoUsers': demo_users, 'demoPassword': wf.DEMO_PASSWORD if demo else None,
                          'passwordless': wf.PASSWORDLESS,
                          'workstation': self.workstation_kind(),
                          'limits': {'file': wf.MAX_FILE, 'batch': wf.MAX_BATCH}}
                if self.server.monitor and ip_address(self.client_address[0]).is_loopback:
                    result['host_monitor_pid'] = os.getpid()
            elif path == '/api/converter' and method == 'GET':
                wf.require(user, '请先登录。', 401)
                # 中望机械 / 电气共用一套 COM 注册，列表由转换内核实际检测后给出。
                result = converter.describe(refresh='refresh=1' in (self.path or ''))
            elif method == 'GET':
                wf.require(user, '请先登录。', 401)
                payload = self.read_api(db, user, path)
                result, headers = payload[0], payload[1]
                if isinstance(result,sqlite3.Blob):
                    with result:
                        self.head_only(200,payload[2] if len(payload)>2 else 'application/octet-stream',len(result),headers)
                        shutil.copyfileobj(result,self.wfile,256*1024)
                    return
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
                    new_token = wf.start_session(db, uid, token)
                    headers = self.session_headers(new_token)
                    if self.server.monitor:
                        self.server.monitor.seen(new_token)
            return self.respond({'ok': True}, headers=headers)
        wf.require(user, '请先登录。', 401)
        if method=='POST' and path in ('/api/wbs/preview','/api/wbs/import','/api/wbs/update'):
            import wbs
            data=self.read_json(limit=4*1024*1024)
            with wf.database(location,write=True) as db:
                actor=self.current_user(db)
                wf.require(actor and actor['active'],'请重新登录。',401)
                result=wbs.mutate(db,actor,data) if path.endswith('/update') else wbs.import_rows(db,actor,data,path.endswith('/import'))
            return self.respond(result)
        sheet=PLAN_SHEET.fullmatch(path)
        if sheet and method!='GET':
            import plan_sheet
            data={} if method=='DELETE' else self.read_json(limit=1024*1024)
            with wf.database(location,write=True) as db:
                actor=self.current_user(db)
                wf.require(actor and actor['active'],'请重新登录。',401)
                result=plan_sheet.write(db,actor,int(sheet[1]),method,sheet[2],data)
            return self.respond(result)
        miles=PLAN_MILES.fullmatch(path)
        if miles and method!='GET':
            import plan_miles
            data={} if method=='DELETE' else self.read_json(limit=64*1024)
            with wf.database(location,write=True) as db:
                actor=self.current_user(db)
                wf.require(actor and actor['active'],'请重新登录。',401)
                result=plan_miles.write(db,actor,int(miles[1]),method,miles[2],data)
            return self.respond(result)
        branches=PLAN_BRANCHES.fullmatch(path)
        if branches and method!='GET':
            import plan_branches
            data={} if method=='DELETE' else self.read_json(limit=64*1024)
            with wf.database(location,write=True) as db:
                actor=self.current_user(db)
                wf.require(actor and actor['active'],'请重新登录。',401)
                result=plan_branches.write(db,actor,int(branches[1]),method,branches[2],data)
            return self.respond(result)
        moved=PLAN_DATES.fullmatch(path)
        if moved and method=='POST':
            import plan_dates
            data=self.read_json(limit=256*1024)
            with wf.database(location,write=True) as db:
                actor=self.current_user(db)
                wf.require(actor and actor['active'],'请重新登录。',401)
                result=plan_dates.write(db,actor,int(moved[1]),data)
            return self.respond(result)
        partial=PARTIAL_CARD.fullmatch(path)
        if method=='POST' and partial:
            project,file_id,version=map(int,partial.groups()[:3])
            with wf.database(location) as db:
                project_files.partial_base(db,user,project,file_id,version)
            targets=None
            if partial[4]=='apply':
                try: targets=json.loads(self.headers.get('X-Page-Targets',''))
                except ValueError: raise wf.Problem('变更页对应关系无效。')
                wf.require(isinstance(targets,list),'请选择每页对应的位置。')
            with self.staged_upload() as (filename,source,_note):
                result=project_files.partial_upload(location,user,project,file_id,version,filename,source,targets,partial[4]=='auto')
            return self.respond(result)
        batch = BATCH_SUBMIT.fullmatch(path)
        if method == 'POST' and batch:
            project = int(batch[1])
            query = parse_qs(urlsplit(self.path).query)
            data = self.read_json()
            data.update(owner=query.get('owner',[''])[0], category=query.get('category',[''])[0],
                        group=query.get('group',[''])[0] or None)
            with wf.database(location,write=True) as db:
                result = project_files.batch_submit(db,user,project,data)
            for item in result['submitted']:
                if item.get('drawing_id'):
                    self.queue_preview(location,item['drawing_id'],item['drawing_version'],item['filename'])
            return self.respond(result)
        review = FILE_REVIEW.fullmatch(path)
        if method=='POST' and review:
            project,file_id = int(review[1]),int(review[2])
            data = self.read_json()
            with wf.database(location,write=True) as db:
                change = project_files.submit if review[3]=='submit' else project_files.decide
                result = change(db,user,project,file_id,data)
            if result.get('drawing_id'):
                self.queue_preview(location,result['drawing_id'],result['drawing_version'],result['filename'])
            return self.respond(result)
        group_route = FILE_GROUP.fullmatch(path)
        if method=='DELETE' and group_route:
            query=parse_qs(urlsplit(self.path).query)
            owner=wf.ident(query.get('owner',[''])[0],'设计人员')
            with wf.database(location,write=True) as db:
                result=project_files.delete_group(db,user,int(group_route[1]),int(group_route[2]),owner)
            return self.respond(result)
        cards = PROJECT_FILES.fullmatch(path)
        if method=='DELETE' and cards and cards[3] and cards[2].isdecimal():
            with wf.database(location,write=True) as db:
                result = project_files.delete_draft(db,user,*map(int,cards.groups()))
            return self.respond(result)
        if method == 'POST' and cards and not cards[3]:
            project = int(cards[1])
            if cards[2]=='dfmea':
                data=self.read_json()
                with wf.database(location,write=True) as db:
                    result=project_files.set_dfmea(db,user,project,data)
                return self.respond(result)
            if cards[2] == 'groups':
                data = self.read_json()
                with wf.database(location,write=True) as db:
                    group = project_files.create_group(db,user,project,data)
                return self.respond({'id':group})
            if cards[2] == 'upload':
                query = parse_qs(urlsplit(self.path).query)
                def param(key): return query.get(key,[''])[0]
                owner = wf.ident(param('owner'),'设计人员')
                group = wf.ident(param('group'),'图纸类型',optional=True)
                file_id = wf.ident(param('file'),'文件',optional=True)
                version = wf.ident(param('version'),'文件版本') if file_id else 0
                with wf.database(location) as db:
                    project_files.require_upload(db,user,project,owner,param('category'),file_id)
                with self.staged_upload() as (filename, source, _note):
                    with wf.database(location,write=True) as db:
                        result = project_files.save(db,user,project,owner,param('category'),group,file_id,version,filename,source)
                if Path(filename).suffix.lower()=='.dwg':
                    converter.enqueue_card_preview(location,result['id'],result['version'])
                return self.respond(result)
        if method == 'POST' and path == '/api/pets/import':
            wf.require(pet_skins.DOWNLOADS.acquire(blocking=False), '桌宠导入队列繁忙，请稍后重试。', 503)
            try:
                result = pet_skins.import_files(location, user['id'], self.headers.get('Content-Type',''), self.read_body(17 << 20))
            finally:
                pet_skins.DOWNLOADS.release()
            return self.respond(result)
        match = MATCH.fullmatch(path)
        if method == 'POST' and match and match[1] == 'drawings' and match[3] == 'submit':
            wf.require(self.headers.get_content_type() == 'application/json', '请刷新工作台，先上传预览，再提交输出文件。', 409)
        if method == 'POST' and match and match[1] == 'drawings' and match[3] in ('upload', 'revise'):
            drawing_id = int(match[2])
            current = parse_qs(urlsplit(self.path).query).get('version', [''])[0]
            wf.require(re.fullmatch(r'0|[1-9][0-9]{0,14}', current), '请打开当前图纸后上传。', 409)
            with wf.database(location) as db:
                allowed = wf.view_drawing(db, user, drawing_id)
                wf.require(allowed['can_submit'] or allowed['can_reupload'], '当前身份无法提交此图纸。', 403)
            with self.uploaded() as (filename, contents, note, _path):
                with wf.database(location, write=True) as db:
                    version = wf.upload_drawing(db, user, drawing_id, filename, contents, note, expected_version=int(current), returned=match[3]=='revise')
                    project_files.check_production(db,allowed['project_id'],user['id'],'drawings')
            self.queue_preview(location,drawing_id,version,filename)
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
        data = self.read_json(2 * 1024 * 1024) if markup or (match and match[3]=='decision') else self.read_json()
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
        if method=='POST' and match and match[1]=='drawings' and match[3]=='signature-positions':
            with wf.database(location,write=True) as db:
                result=wf.repair_design_signature_positions(db,user,int(match[2]),data)
            return self.respond(result)
        if method=='POST' and match and match[1] in ('drawings','sets') and match[3]=='decision' and data.get('decision')=='approve':
            wf.require(STAMP_SLOTS.acquire(timeout=5),'签章队列繁忙，请稍后重试。',503)
            try:
                result = approve_with_pdf(location,user,match[1],int(match[2]),data)
            finally:
                STAMP_SLOTS.release()
            return self.respond(result)
        action_match=re.fullmatch(r'/api/(drawings|sets|tasks)/([1-9][0-9]*)/(annotations|issue|receive|return)',path)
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
            elif method == 'PATCH' and (step := re.fullmatch(r'/api/projects/([1-9][0-9]{0,14})/designers/([1-9][0-9]{0,14})/schedule/([a-z][a-z0-9_]*)',path)):
                result = project_files.save_step_date(db,self.current_user(db),int(step[1]),int(step[2]),step[3],data)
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
                project_files.check_production(db,int(data['project_id']),user['id'],'drawings')
            elif method == 'POST' and path == '/api/sets/prepare':
                result = wf.prepare_folder(db, user, data)
                project_files.check_production(db,int(data['project_id']),user['id'],'drawings')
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
                elif method == 'PATCH' and kind == 'projects' and action is None:
                    result = {'id': wf.save_project(db, user, data, record_id)}
                elif method == 'PATCH' and kind == 'members' and action is None:
                    result = wf.update_member(db, user, record_id, data)
                elif method == 'PATCH' and kind == 'projects' and action == 'progress':
                    wf.require(wf.can_view_project(db,user,record_id),'记录不存在或不可访问。',404)
                    raise wf.Problem('项目进度已按文件卡片自动计算，请刷新工作台。',409)
                elif method == 'PATCH' and kind == 'tasks' and action is None:
                    wf.update_task(db, user, record_id, data)
                elif method == 'PATCH' and kind == 'drawings' and action is None:
                    result = {'id': wf.update_drawing(db, user, record_id, data)}
                elif method == 'POST' and kind == 'drawings' and action == 'decision':
                    wf.decide_drawing(db, user, record_id, data)
                elif method == 'POST' and kind == 'drawings' and action == 'submit':
                    wf.submit_output(db, user, record_id, data.get('version'), wf.text(data,'note','提交说明',2000),data)
                    project_files.check_production(db,wf.one(db,'drawings',record_id)['project_id'],user['id'],'drawings')
                elif method == 'POST' and kind == 'sets' and action == 'submit':
                    result = {'ok': True, 'count': wf.submit_set(db, user, record_id,
                                                                wf.text(data, 'note', '提交说明', 2000), data.get('token'), data.get('revision'),data)}
                    project_files.check_production(db,wf.one(db,'drawing_sets',record_id)['project_id'],user['id'],'drawings')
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
        project_id = wf.ident(pick('project'), '项目')
        folder = unquote(self.headers.get('X-Folder', ''))
        # The top folder is the package: every sheet dropped with it is reviewed together.
        root = unquote(self.headers.get('X-Root', ''))
        wf.require(len(root) <= 4096, '图纸包名称过长。')
        with self.uploaded() as (filename, contents, note, _path):
            with wf.database(location, write=True) as db:
                outcome = wf.batch_upload(db, user, project_id, filename, contents, note, folder, people, root, pick('batch'))
                if outcome['action'] not in ('skipped','unchanged'):
                    project_files.check_production(db,project_id,user['id'],'drawings')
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
        with wf.database(location) as db:
            drawing = wf.view_drawing(db, user, drawing_id)
            wf.require(drawing['can_stamp'], '仅待盖章状态的指定盖章人可以登记。', 403)
            wf.require(not drawing['set_id'],'包内图纸请使用整包盖章。',409)
            wf.require(drawing['version'] == version, '版本已变化，请刷新。', 409)
        reference, note, day, position = stamp_request(data)
        wf.require(STAMP_SLOTS.acquire(blocking=False), '盖章队列繁忙，请稍后重试。', 503)
        try:
            seal_approved_sheet(location, user, drawing_id, version, reference, note, day, position)
        finally:
            STAMP_SLOTS.release()
        return self.respond({'ok': True, 'stamped': True, 'reference': reference})

    def stamp_scope(self, kind, scope_id, user, data, location):
        """Seal every sheet that already cleared review — one package, one click."""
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
                if 'versions' in data:
                    wf.require(data['versions'] == {str(d['id']): d['version'] for d in targets},
                               '待盖图纸清单或版本已变化，请刷新项目后重新确认。', 409)
                label = f"{project['code']} · {project['name']}"
        wf.require(targets, '没有处于待盖章状态、且由你负责盖章的图纸。', 409)
        # 还在转换的图纸此刻盖不上章，静默跳过会交回一批没章的文件，宁可让盖章人稍等。
        readiness = wf.stamp_readiness(targets)
        wf.require(not readiness['converting'],
                   f'还有 {len(readiness["converting"])} 张图纸正在转换，转完才能整包盖章，请稍后重试。', 409)
        wf.require(not readiness['without_pdf'],'有图纸缺少 PDF，请先处理，再整批盖章。',409)
        reference, note, day, position = stamp_request(data)
        job = self.start_stamp_job(location, user, targets, reference, note, day, position, label,
                                   scope_id if kind=='sets' else None, data.get('revision'))
        return self.respond({'ok': True, 'job': job, 'count': len(targets),
                             'without_pdf': len(readiness['without_pdf'])})

    @staticmethod
    def start_stamp_job(location, user, targets, reference, note, day, position, label, set_id=None, revision=None):
        job = {'id': uuid.uuid4().hex[:12], 'state': 'running', 'label': label, 'total': len(targets),
               'done': 0, 'stamped': 0, 'registered': 0, 'failed': [], 'started_at': wf.now(),
               'bundle': None, 'set_id': set_id, 'project_id': targets[0]['project_id'], 'revision': revision,
               'reference': reference, 'position': position}
        wf.require(STAMP_SLOTS.acquire(blocking=False),'盖章队列繁忙，请稍后重试。',503)
        def persist():
            with wf.database(location,write=True) as db:
                db.execute('INSERT OR REPLACE INTO stamp_jobs VALUES (?,?,?)',(job['id'],user['id'],json.dumps(job,ensure_ascii=False)))
        def run():
            try:
                Handler.stamp_worker(job,location,user,targets,reference,note,day,persist)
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
    def stamp_worker(job, location, user, targets, reference, note, day, persist):
        """Embed the seal sheet by sheet, committing each one so progress is visible."""
        for target in targets:
            drawing_id = target['id']
            try:
                package = (job['set_id'], job['revision']) if job.get('set_id') else None
                seal_approved_sheet(location, user, drawing_id, target['version'], reference, note, day, job['position'], package)
                job['stamped'] += 1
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
        wf.require(parts[0].isdigit(), '地址不对。', 404)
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

    def queue_preview(self,location,drawing_id,version,filename):
        ready, reason = converter.file_available(filename)
        if ready:
            converter.enqueue(drawing_id,version)
        else:
            with wf.database(location,write=True) as db:
                wf.set_version_pdf(db,drawing_id,version,'failed',error=f'本机未就绪：{reason}')

    def read_api(self, db, user, path):
        sheet = PLAN_SHEET.fullmatch(path)
        if sheet:
            import plan_sheet
            return plan_sheet.read(db,user,int(sheet[1]),sheet[2],parse_qs(urlsplit(self.path).query)), ()
        miles = PLAN_MILES.fullmatch(path)
        if miles:
            import plan_miles
            return plan_miles.read(db,user,int(miles[1]),miles[2]), ()
        branches = PLAN_BRANCHES.fullmatch(path)
        if branches:
            import plan_branches
            return plan_branches.read(db,user,int(branches[1]),branches[2]), ()
        preview = CARD_PREVIEW.fullmatch(path)
        if preview:
            project,file_id,version=map(int,preview.groups()[:3])
            filename,blob = project_files.download(db,user,project,file_id,version,preview=True)
            with blob:
                contents=blob.read()
            try:
                if not filename.lower().endswith('.pdf'):
                    filename,contents=converter.preview_document(filename,contents)
                wf.require(contents.startswith(b'%PDF-'),'此文件没有有效的 PDF 预览。',422)
                key=converter.page_key(self.server.db_path,file_id,version,
                                       'card-'+hashlib.sha256(contents).hexdigest()[:20])
                folder=converter.PAGES / key
                if not (folder/'page-0001.png').is_file():
                    converter.ensure_pages(contents,key)
            except converter.Failure as exc:
                raise wf.Problem(f'文件预览生成失败：{exc}',422) from exc
            if preview[4]:
                target=folder / f'page-{int(preview[4]):04d}.png'
                wf.require(target.is_file(),'页码不存在。',404)
                return target,(), 'image/png'
            pages=[]
            for image in converter.page_files(key):
                with image.open('rb') as handle:
                    handle.seek(16)
                    pages.append([int.from_bytes(handle.read(4),'big'),int.from_bytes(handle.read(4),'big')])
            return {'pages':pages,'edition':project_files.card_edition(db,file_id,version)},()
        controlled = CONTROLLED_CARD.fullmatch(path)
        if controlled:
            filename,blob = project_files.download(db,user,*map(int,controlled.groups()),controlled=True)
            return blob,[('Content-Disposition',self.disposition('attachment',filename))], 'application/pdf'
        cards = PROJECT_FILES.fullmatch(path)
        if cards:
            project = int(cards[1])
            if cards[2]=='owners' and not cards[3]:
                return {'owners':project_files.owners(db,user,project)}, ()
            if not cards[2]:
                selected = parse_qs(urlsplit(self.path).query).get('owner',[None])[0]
                return project_files.overview(db,user,project,selected), ()
            if cards[2].isdecimal():
                file_id = int(cards[2])
                if not cards[3]:
                    return {'versions':project_files.history(db,user,project,file_id)}, ()
                filename,blob = project_files.download(db,user,project,file_id,int(cards[3]))
                return blob, [('Content-Disposition',self.disposition('attachment',filename))]
            raise wf.Problem('文件地址不存在。',404)
        catalog = re.fullmatch(r'/api/drawings/([1-9]\d{0,14})/versions/([1-9]\d{0,14})/sheets', path)
        if catalog:
            return wf.review_sheets(db,user,*map(int,catalog.groups())), ()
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
        if path == '/api/state':
            since=parse_qs(urlsplit(self.path).query).get('since',[''])[0]
            if since==wf.state_revision(db,user):
                return {'unchanged':True}, ()
            return wf.state(db, user), ()
        if path=='/api/health/modules':
            return {'database':'ok','modules':dict(MODULE_ERRORS),'pdf':converter.file_available('sample.pdf'),'cad':converter.available()},()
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
        preview = re.fullmatch(r'/api/drawings/([1-9]\d{0,14})/versions/([1-9]\d{0,14})/stamp-preview/([1-9]\d{0,4})', path)
        if preview:
            drawing_id, version, page = map(int, preview.groups())
            drawing = wf.view_drawing(db, user, drawing_id)
            wf.require(drawing['can_stamp'], '仅指定内勤可预览盖章位置。', 403)
            wf.require(drawing['version'] == version, '图纸版本已变化，请重新打开。', 409)
            row = db.execute('SELECT signed_pdf,pdf_pages FROM drawing_versions WHERE drawing_id=? AND version=?',
                             (drawing_id,version)).fetchone()
            wf.require(row and row['signed_pdf'] and page <= row['pdf_pages'], '已审签 PDF 或页码不可用。', 409)
            wf.require(STAMP_PREVIEWS.acquire(blocking=False), '预览繁忙，请稍后重试。', 503)
            try:
                return converter.stamp_preview(row['signed_pdf'], page), ()
            except converter.Failure as exc:
                raise wf.Problem(f'盖章位置预览失败：{exc}', 409) from exc
            finally:
                STAMP_PREVIEWS.release()
        media = PDF_MATCH.fullmatch(path)
        if media:
            drawing_id = int(media[1])
            version = int(media[2]) if media[2] else None
            kind, page = media[3], media[4]
            if kind is None:
                drawing = wf.view_drawing(db, user, drawing_id)
                data, name = wf.version_pdf(db, user, drawing_id, drawing['version'], stamped=True)
                return data, [('Content-Disposition', Handler.disposition('attachment', name))], 'application/pdf'
            drawing = wf.view_drawing(db, user, drawing_id)
            if kind == 'file':
                row = db.execute('SELECT filename,contents FROM drawing_versions WHERE drawing_id=? AND version=?',
                                 (drawing_id, version)).fetchone()
                wf.require(row, '图纸版本附件不存在。', 404)
                return row['contents'], [('Content-Disposition',
                                          Handler.disposition('attachment', row['filename']))], 'application/octet-stream'
            options = parse_qs(urlsplit(self.path).query)
            thumbnail = options.get('thumb') == ['1']
            if options.get('controlled') == ['1'] or wf.released_version(db,drawing,version):
                source, name = wf.version_pdf(db, user, drawing_id, version, stamped=True)
                if kind == 'pdf':
                    return source, [('Content-Disposition', Handler.disposition('inline', name))], 'application/pdf'
                key = converter.page_key(self.server.db_path,drawing_id,version,'issued-'+hashlib.sha256(source).hexdigest()[:16])
                target = converter.PAGES / key / f'page-{int(page):04d}.png'
                if not target.is_file():
                    converter.ensure_pages(source,key)
                wf.require(target.is_file(),'页码不存在。',404)
                return converter.page_image(target, thumbnail), (), 'image/png'
            if kind == 'pdf':
                drawn = ensure_signed_pdf(self.server.db_path, drawing_id, version)
                if drawn is not None:
                    row = db.execute('SELECT filename FROM drawing_versions WHERE drawing_id=? AND version=?',
                                     (drawing_id, version)).fetchone()
                    name = Path(row['filename']).stem + '.pdf' if row else 'drawing.pdf'
                    return drawn, [('Content-Disposition', Handler.disposition('inline', name))], 'application/pdf'
                data, name = wf.version_pdf(db, user, drawing_id, version)
                return data, [('Content-Disposition', Handler.disposition('inline', name))], 'application/pdf'
            row = db.execute('SELECT pdf_state,pdf_pages FROM drawing_versions WHERE drawing_id=? AND version=?',
                             (drawing_id, version)).fetchone()
            wf.require(row and row['pdf_state'] == 'ready' and int(page)<=row['pdf_pages'], '预览页面尚未生成，请稍后重试。', 404)
            # 签了名就要重出图：缓存目录带上签名指纹，旧页面自然失效。
            rev = wf.signature_revision(db, drawing_id, version)
            key = converter.page_key(self.server.db_path, drawing_id, version, rev)
            target = converter.PAGES / key / f'page-{int(page):04d}.png'
            if not target.is_file():
                source = ensure_signed_pdf(self.server.db_path, drawing_id, version)
                if source is not None:
                    try:
                        converter.ensure_pages(source, key)
                    except converter.Failure as exc:
                        raise wf.Problem(f'预览页面生成失败：{exc}', 503)
            wf.require(target.is_file(), '预览页面尚未生成，请稍后重试。', 404)
            return converter.page_image(target, thumbnail), (), 'image/png'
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
        import plan_branches; plan_branches.initialize(path)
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
            station = f'工程协同台 · 服务器主机 · {socket.gethostname()}'
            access = '局域网共享' if args.lan else '仅本机访问'
            if os.name == 'nt':
                from ctypes import windll
                windll.kernel32.SetConsoleTitleW(f'{station} | {access}')
            print(f'{station}（{mode}，{access}） http://127.0.0.1:{server.server_port}', flush=True)
            if args.lan:
                addresses = local_addresses()
                if addresses:
                    print(f'同事访问地址：http://{addresses[0]}:{server.server_port}/join', flush=True)
                    print(f'局域网地址：{", ".join(f"http://{ip}:{server.server_port}" for ip in addresses)}', flush=True)
            if os.name == 'nt' and not args.demo:
                server.monitor = HostMonitor(server, local_addresses() if args.lan else [])
                server.monitor.thread.start()
            try:
                server.serve_forever()
            finally:
                if server.monitor:
                    server.monitor.finished.set()
                    server.monitor.thread.join(timeout=3)
    except KeyboardInterrupt:
        pass
    except (wf.Problem, OSError, sqlite3.Error) as exc:
        parser.exit(1, f'{exc}\n')


if __name__ == '__main__':
    main()
