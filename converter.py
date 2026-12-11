"""DWG to PDF conversion, page rendering and stamp embedding.

The heavy lifting is delegated to the bundled CAD pipeline (or ``CAD_PDF_HOME``), which
owns a bundled Python runtime with PyMuPDF and pywin32. This module only
orchestrates it:

* ``convert_dwg``  - run one DWG through the CAD worker and return its PDF
* ``render``       - rasterise PDF pages for the in-browser reviewer
* ``stamp``        - embed the seal PNG into a PDF page and return new bytes
* ``enqueue``      - background job that fills the preview columns in SQLite
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
from pathlib import Path
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get('DESK_DATA') or ROOT/'data').resolve()
_BUNDLED = ROOT.parent / 'tuxu-cad-pdf'
_LEGACY = Path('E:/tuxu-cad-pdf')
HOME = Path(os.environ.get('CAD_PDF_HOME') or (_BUNDLED if _BUNDLED.is_dir() else _LEGACY)).resolve()
# The released desktop shell supplies the old default even on a new installation.
if HOME == _LEGACY and not (HOME / 'cad_worker.py').is_file() and _BUNDLED.is_dir():
    HOME = _BUNDLED
PYTHON = Path(os.environ.get('CAD_PDF_PYTHON', HOME / 'runtime' / 'python.exe'))
WORKER = HOME / 'cad_worker.py'
TOOLS = ROOT / 'pdf_tools.py'
JOBS, PAGES, SEAL = DATA / 'jobs', DATA / 'pages', DATA / 'seal.png'
BUNDLES = DATA / 'bundles'
CONFIG = DATA / 'converter.json'
PDF_PYTHON = Path(os.environ.get('DESK_PDF_PYTHON',sys.executable))
PDF_VENDOR = ROOT.parent / 'PDF运行库'
KERNEL_VERSION = HOME / 'app_version.py'
NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
# One sheet of a hundred may be big; the cap only guards the server, and a PDF
# over it is kept as-is instead of silently losing the preview.
MAX_PDF = 200 * 1024 * 1024
SHRINK_ABOVE = 8 * 1024 * 1024
OPEN_TIMEOUT = int(os.environ.get('CAD_OPEN_TIMEOUT', 180))
JOB_TIMEOUT = int(os.environ.get('CAD_JOB_TIMEOUT', 1800))
# Starting CAD costs ~9 s and quitting it ~3 s, while a simple sheet only needs
# ~2.5 s of plotting. Handing the kernel several sheets per instance is what
# makes a whole folder take minutes instead of half an hour.
BATCH_FILES = max(1, int(os.environ.get('CAD_BATCH_FILES', 12)))
# A folder upload arrives one HTTP request at a time, so the queue is drained
# with a short grace period: the first sheet waits ~1.5 s to gather neighbours
# instead of starting (and paying) its own CAD instance.
COALESCE_WAIT = float(os.environ.get('CAD_COALESCE_WAIT', 1.5))
COALESCE_MAX = float(os.environ.get('CAD_COALESCE_MAX', 8))
# Twelve large sheets would leave a very big merged document in memory, so a
# chunk is also limited by the size of the source drawings.
BATCH_BYTES = int(os.environ.get('CAD_BATCH_BYTES', 120 * 1024 * 1024))

_lock = threading.Lock()
_cad = threading.Lock()  # one hidden CAD instance at a time
_render = threading.RLock()
_preview_locks = [threading.Lock() for _ in range(32)]
_preview_slots = threading.BoundedSemaphore(2)
_queued: set[tuple[int, int]] = set()
_queued_card_previews: set[tuple[str, int, int]] = set()
_db_path: Path | None = None
_started = False
_cad_queue: queue.Queue = queue.Queue()
_doc_queue: queue.Queue = queue.Queue()
_card_preview_queue: queue.Queue = queue.Queue(maxsize=128)


class Failure(Exception):
    """A conversion problem that should be shown to the user as-is."""


def available() -> tuple[bool, str]:
    if not PYTHON.is_file():
        return False, f'未找到 CAD 转换运行时：{PYTHON}'
    if not WORKER.is_file():
        return False, f'未找到转换内核：{WORKER}'
    if not TOOLS.exists():
        return False, '缺少 pdf_tools.py。'
    if not engines():
        return False, '转换内核已找到，但未检测到可调用的中望 CAD 或 AutoCAD。请检查主机的 CAD 安装、COM 注册和内核运行环境。'
    return True, ''


def file_available(filename):
    suffix = Path(filename).suffix.lower()
    if suffix not in ('.pdf','.dwg'):
        return False, '此格式请上传配套 PDF 用于受控出图。'
    if suffix == '.dwg':
        ok, reason = available()
        if not ok:
            return False, reason
    ok = TOOLS.is_file() and PDF_PYTHON.is_file() and (os.environ.get('DESK_PDF_PYTHON') or
         (PDF_VENDOR/'pymupdf').is_dir() or importlib.util.find_spec('pymupdf') is not None)
    return bool(ok), '' if ok else '请安装 PDF 运行库 PyMuPDF。'


def _worker_env():
    env = os.environ.copy()
    env.update(CAD_PDF_HOME=str(HOME), PYTHONIOENCODING='utf-8', PYTHONUTF8='1',
               PYTHONNOUSERSITE='1', PYTHONDONTWRITEBYTECODE='1')
    env.pop('PYTHONHOME', None)
    env.pop('PYTHONPATH', None)
    return env


def kernel_version() -> str:
    try:
        text = KERNEL_VERSION.read_text('utf-8')
    except OSError:
        return ''
    found = re.search(r'VERSION\s*=\s*["\']([^"\']+)', text)
    return found[1] if found else ''


_engines = {'at': 0.0, 'items': []}


def engines(force=False):
    """CAD platforms that provide an automation interface on this machine.

    The kernel owns the registry walk (``cad_engines``): mechanical and
    electrical builds of ZWCAD share one COM registration, so only genuinely
    callable platforms appear here. Asking the kernel keeps the web app from
    inventing an electrical engine that cannot actually be started.
    """
    if not PYTHON.exists():
        return []
    now = time.monotonic()
    if not force and _engines['at'] and now - _engines['at'] < 30:
        return _engines['items']
    script = ('import json, cad_engines;'
              'print(json.dumps([e.record() for e in cad_engines.available_engines()]))')
    try:
        done = subprocess.run([str(PYTHON), '-c', script], cwd=str(HOME), timeout=60,
                              capture_output=True, creationflags=NO_WINDOW, env=_worker_env())
        done.check_returncode()
        items = json.loads(done.stdout.decode('utf-8').strip())
    except (OSError, subprocess.SubprocessError, ValueError):
        items = []
    items = [item for item in items
             if isinstance(item, dict) and isinstance(item.get('progid'), str) and item['progid']]
    _engines.update(at=now, items=items)
    return items


def _settings():
    try:
        value = json.loads(CONFIG.read_text('utf-8'))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_settings(values):
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    temp = CONFIG.with_name(CONFIG.name + '.tmp')
    temp.write_text(json.dumps(values, ensure_ascii=False, indent=2), 'utf-8')
    temp.replace(CONFIG)


def engine():
    """Engine record to write into each job; ``None`` leaves it to the kernel.

    A stored choice that no longer exists (CAD uninstalled or re-registered)
    falls back to the kernel's first platform instead of failing every upload.
    """
    items = engines()
    if not items:
        return None
    chosen = str((_settings().get('engine') or {}).get('progid') or '')
    for item in items:
        if chosen and item['progid'].casefold() == chosen.casefold():
            return item
    return items[0]


def set_engine(progid):
    """Remember the platform used for new jobs; an empty value means automatic."""
    items = engines(force=True)
    chosen = None
    if progid:
        chosen = next((item for item in items
                       if item['progid'].casefold() == str(progid).casefold()), None)
        if chosen is None:
            raise Failure('所选 CAD 未安装或自动化接口未注册，请点「重新检测」后重选。')
    values = _settings()
    if chosen:
        values['engine'] = chosen
    else:
        values.pop('engine', None)
    _save_settings(values)
    return describe()


def describe(refresh=False):
    """Everything the engine picker needs, including why a choice is inactive."""
    items = engines(force=refresh)
    current = engine()
    stored = str((_settings().get('engine') or {}).get('progid') or '')
    ready, reason = available()
    return {
        'ready': ready,
        'reason': reason,
        'kernel': kernel_version(),
        'home': str(HOME),
        'engines': items,
        'current': current,
        'auto': not stored,
        'fallback': bool(stored and items and current
                         and current['progid'].casefold() != stored.casefold()),
    }


def _run(args, timeout=120):
    """Run one pdf_tools command with the bundled runtime and parse its JSON."""
    finished = subprocess.run([str(PDF_PYTHON), '-B', str(TOOLS), *map(str, args)], cwd=str(ROOT),
                              capture_output=True, timeout=timeout, creationflags=NO_WINDOW,env={**os.environ,'PYTHONIOENCODING':'utf-8'})
    text = finished.stdout.decode('utf-8', 'replace').strip() or finished.stderr.decode('utf-8', 'replace')
    if finished.returncode != 0:
        raise Failure(text.splitlines()[-1][:300] if text else 'PDF 处理失败。')
    try:
        return json.loads(text.splitlines()[-1] if text else '{}')
    except ValueError:
        return {}


def preview_document(filename: str, contents: bytes) -> tuple[str, bytes]:
    """Return an authorized card file as PDF bytes, converting when needed."""
    suffix = Path(filename).suffix.lower()
    if suffix == '.pdf':
        if not contents.startswith(b'%PDF-'):
            raise Failure('文件没有有效的 PDF 文件头，请核对原文件。')
        return filename, contents

    supported = {'.dwg', '.doc', '.docx', '.xls', '.xlsx', '.xlsm',
                 '.csv', '.txt', '.jpg', '.jpeg', '.png'}
    if suffix not in supported:
        raise Failure('此文件格式暂不支持在线预览，请下载原文件查看。')
    token = hashlib.sha256(suffix.encode('ascii') + b'\0' + contents).hexdigest()
    cache = DATA / 'file-previews' / f'{token}.pdf'
    if cache.is_file() and cache.stat().st_size and cache.read_bytes().startswith(b'%PDF-'):
        return f'{Path(filename).stem}.pdf', cache.read_bytes()

    preview_lock = _preview_locks[int(token[:8], 16) % len(_preview_locks)]
    with preview_lock, _preview_slots:
        if cache.is_file() and cache.stat().st_size and cache.read_bytes().startswith(b'%PDF-'):
            return f'{Path(filename).stem}.pdf', cache.read_bytes()
        work = DATA / 'tmp' / f'file-preview-{uuid.uuid4().hex}'
        work.mkdir(parents=True, exist_ok=False)
        source, target = work / f'input{suffix}', work / 'preview.pdf'
        try:
            source.write_bytes(contents)
            if suffix == '.dwg':
                ready, reason = available()
                if not ready:
                    raise Failure(f'DWG 转 PDF 未就绪：{reason}')
                with _cad:
                    pdf = convert_dwg(source, work / 'cad')
                target.write_bytes(pdf.read_bytes())
            elif suffix in {'.doc', '.docx', '.xls', '.xlsx', '.xlsm'}:
                if not PYTHON.is_file():
                    raise Failure('Office 转 PDF 运行时未安装，无法生成此文件的预览。')
                worker = ROOT / 'office_pdf_worker.py'
                try:
                    completed = subprocess.run(
                        [str(PYTHON), str(worker), str(source), str(target)], cwd=str(ROOT),
                        capture_output=True, timeout=300, creationflags=NO_WINDOW,
                        env=_worker_env(),
                    )
                except subprocess.TimeoutExpired as exc:
                    raise Failure('Office 转 PDF 超过 5 分钟，请检查主机上的 Word/Excel 状态后重试。') from exc
                text = completed.stdout.decode('utf-8', 'replace').strip()
                if completed.returncode:
                    detail = completed.stderr.decode('utf-8', 'replace').strip().splitlines()
                    message = detail[-1] if detail else text or 'Office 没有生成 PDF。'
                    raise Failure(f'Office 转 PDF 失败：{message[:240]}')
            else:
                command = 'image-pdf' if suffix in {'.jpg', '.jpeg', '.png'} else 'text-pdf'
                try:
                    _run([command, source, target], timeout=180)
                except (Failure, OSError, subprocess.SubprocessError) as exc:
                    raise Failure(f'文件转 PDF 失败：{exc}') from exc
            if not target.is_file() or target.stat().st_size < 8:
                raise Failure('转换器未生成有效的 PDF 文件。')
            pdf = target.read_bytes()
            if not pdf.startswith(b'%PDF-'):
                raise Failure('转换器输出不是有效 PDF。')
            if len(pdf) > MAX_PDF:
                raise Failure(f'预览 PDF 超过 {MAX_PDF // 1024 // 1024} MB。')
            cache.parent.mkdir(parents=True, exist_ok=True)
            staged = cache.with_name(cache.name + f'.{uuid.uuid4().hex}.tmp')
            staged.write_bytes(pdf)
            staged.replace(cache)
            return f'{Path(filename).stem}.pdf', pdf
        finally:
            shutil.rmtree(work, ignore_errors=True)


def seal_image() -> Path:
    path = Path(os.environ.get('DESK_SEAL_FILE') or DATA/'controlled-seal.png')
    if not path.is_file():
        raise Failure('尚未配置内勤用章图片。请设置 DESK_SEAL_FILE。')
    return path


def sample_pdf(code: str, title: str) -> bytes:
    """A synthetic A3 sheet so demo drawings can be reviewed and stamped."""
    scratch = DATA / 'tmp'
    scratch.mkdir(parents=True, exist_ok=True)
    target = scratch / f'sample-{uuid.uuid4().hex}.pdf'
    try:
        _run(['demo', str(target), code, title], timeout=60)
        return target.read_bytes()
    finally:
        try:
            target.unlink(missing_ok=True)
        except OSError:
            pass


def _read_status(folder):
    """Read worker progress from the older status.json or the newer snapshot series.

    The maintained kernel publishes immutable snapshots while plotting and only
    rewrites status.json when the job ends, so polling status.json alone would
    look frozen for the whole run.
    """
    candidates = []
    try:
        candidates.extend(sorted((folder / 'status-snapshots').glob('*.json'), reverse=True)[:3])
    except OSError:
        pass
    candidates.extend((folder / 'outcome.json', folder / 'status.json'))
    best = {}
    for path in candidates:
        try:
            value = json.loads(path.read_text('utf-8'))
        except (OSError, ValueError):
            continue
        if isinstance(value, dict) and value.get('_statusRevision', 0) >= best.get('_statusRevision', 0):
            best = value
    return best


def _kill(folder):
    """Stop the worker and, through its ownership record, only its own hidden CAD."""
    try:
        subprocess.run([str(PYTHON), str(ROOT / 'cad_cleanup.py'), str(folder)], cwd=str(HOME),
                       timeout=90, capture_output=True, creationflags=NO_WINDOW, env=_worker_env())
    except Exception:  # noqa: BLE001
        pass


def _supervise(folder, timeout):
    """Poll the worker so a modal CAD dialog cannot hang a request forever."""
    log = (folder / 'worker.log').open('wb')
    process = subprocess.Popen([str(PYTHON), str(WORKER), str(folder)], cwd=str(HOME),
                               stdout=log, stderr=log, creationflags=NO_WINDOW,
                               env=_worker_env())
    started = time.monotonic()
    opened_at = None
    opened_for = None
    problem = None
    try:
        while process.poll() is None:
            status = _read_status(folder)
            now = time.monotonic()
            if status.get('phase') == 'opening':
                file_started = status.get('currentFileStartedAt')
                # A batch opens one document after another, so the clock has to
                # restart for every file instead of once for the whole job.
                if file_started != opened_for:
                    opened_for, opened_at = file_started, now
                if opened_at is not None and now - opened_at > OPEN_TIMEOUT:
                    problem = (f'图纸打开超过 {OPEN_TIMEOUT // 60} 分钟，CAD 很可能弹出了字体替换或许可提示。'
                               '请在 CAD 中手动打开该图另存一次，或改传导出的 PDF。')
                    break
            if now - started > timeout:
                problem = f'CAD 转换超过 {timeout // 60} 分钟，已停止本次转换。'
                break
            time.sleep(0.5)
    finally:
        log.close()
        if problem:
            process.kill()
            try:
                process.wait(5)
            except subprocess.TimeoutExpired:
                pass
            _kill(folder)
        elif process.poll() is None:
            process.kill()
    return problem


def convert_dwg(source: Path, folder: Path, timeout=JOB_TIMEOUT) -> Path:
    """Convert one DWG through an isolated hidden CAD instance."""
    # The worker is started from the kernel directory, so a relative path here
    # would point at the kernel's own tree instead of the job folder.
    folder = Path(folder).resolve()
    source = Path(source).resolve()
    folder.mkdir(parents=True, exist_ok=True)
    stamp_time = time.time()
    status = {
        'id': folder.name, 'owner': 'engineering', 'name': source.name,
        'inputBytes': source.stat().st_size, 'created': stamp_time, 'version': 6,
        'retentionManaged': True, 'expiresAt': stamp_time + 86400, 'state': 'queued',
        'phase': 'queued', 'progress': 0, 'message': '等待转换', 'total': None,
        'detectedPages': 0, 'completed': 0, 'fileCount': 1, 'completedFiles': 0, 'warnings': [],
        'files': [{'name': source.name, 'sourcePath': str(source), 'inputBytes': source.stat().st_size,
                   'state': 'pending', 'total': None, 'completed': 0, 'pageStart': None,
                   'pageEnd': None, 'message': '待处理', 'warnings': []}],
    }
    chosen = engine()
    if chosen:
        # The kernel re-verifies progid/clsid/executable before launching, so a
        # CAD upgrade between upload and conversion fails loudly instead of
        # silently plotting with another platform.
        status['cadEngine'] = chosen
    (folder / 'status.json').write_text(json.dumps(status, ensure_ascii=False), 'utf-8')
    crashed = _supervise(folder, timeout)
    if crashed:
        raise Failure(crashed)
    try:
        result = _read_status(folder)
    except (OSError, ValueError):
        raise Failure('CAD 转换进程异常退出，未生成 PDF。')
    pdf = folder / 'result.pdf'
    if result.get('state') != 'done' or not pdf.exists():
        detail = str(result.get('message') or 'CAD 未能输出 PDF。')
        raise Failure(detail[:300])
    if pdf.stat().st_size > MAX_PDF:
        raise Failure(f'生成的 PDF 超过 {MAX_PDF // 1024 // 1024} MB，'
                      '这张图可能带大量外部参照或光栅底图，建议在 CAD 中绑定后重试。', )
    return _shrink(pdf)


def _shrink(pdf: Path) -> Path:
    """Re-save with deflate/garbage collection; a CAD plot is mostly vector, so
    this is a cheap trim rather than a quality loss."""
    if pdf.stat().st_size < SHRINK_ABOVE:
        return pdf
    target = pdf.with_name('small.pdf')
    try:
        _run(['optimize', str(pdf), str(target)], timeout=600)
        if target.exists() and 0 < target.stat().st_size < pdf.stat().st_size:
            target.replace(pdf)
    except Exception:  # noqa: BLE001 - optimisation is optional
        pass
    finally:
        target.unlink(missing_ok=True)
    return pdf


def page_key(db_path, drawing_id, version, rev='') -> str:
    """Cache key that keeps drawings from different databases apart.

    ``rev`` is the signature fingerprint: once a name is added to the title
    block the rendered pages must be produced again.
    """
    token = hashlib.sha1(str(Path(db_path).resolve()).encode('utf-8')).hexdigest()[:8]
    suffix = f'-{rev}' if rev else ''
    return f'{token}-v{int(drawing_id)}-{int(version)}{suffix}'


def render(pdf: Path, key: str, width=2000) -> int:
    """Rasterise every page into the cache directory; returns the page count."""
    out = PAGES / key
    with _render:
        if page_files(key):
            return len(page_files(key))
        stage = PAGES / f'.render-{uuid.uuid4().hex}'
        try:
            info = _run(['render', str(pdf), str(stage), width], timeout=600)
            if out.exists():
                shutil.rmtree(out)
            stage.rename(out)
            return int(info.get('pages') or 0)
        finally:
            shutil.rmtree(stage, ignore_errors=True)


def ensure_pages(pdf: bytes, key: str, width=2000) -> int:
    """Render pages on demand when the cache is missing (older databases)."""
    if page_files(key):
        return len(page_files(key))
    scratch = DATA / 'tmp'
    scratch.mkdir(parents=True, exist_ok=True)
    source = scratch / f'lazy-{uuid.uuid4().hex}.pdf'
    try:
        source.write_bytes(pdf)
        return render(source, key, width)
    finally:
        source.unlink(missing_ok=True)


def page_files(key: str) -> list[Path]:
    folder = PAGES / key
    return sorted(folder.glob('page-*.png')) if folder.is_dir() else []


def page_image(page: Path, thumbnail: bool) -> bytes:
    if not thumbnail:
        return page.read_bytes()
    target = page.with_name('thumb-' + page.name)
    if not target.is_file():
        from PIL import Image
        tmp = target.with_suffix('.' + uuid.uuid4().hex + '.tmp')
        try:
            with Image.open(page) as image:
                image.thumbnail((224, 132), Image.Resampling.LANCZOS)
                image.save(tmp, 'PNG')
            if not target.exists():
                tmp.replace(target)
        finally:
            tmp.unlink(missing_ok=True)
    return target.read_bytes()


def drop_pages(db_path, drawing_id, version, keep='') -> None:
    """同一版图纸只留一套分页图：签名一变，旧图就是错的。"""
    token = hashlib.sha1(str(Path(db_path).resolve()).encode('utf-8')).hexdigest()[:8]
    prefix = f'{token}-v{int(drawing_id)}-{int(version)}'
    for folder in PAGES.glob(prefix + '*'):
        name = folder.name
        if name == keep or not folder.is_dir():
            continue
        if name == prefix or name.startswith(prefix + '-'):
            shutil.rmtree(folder, ignore_errors=True)


def stamp_preview(pdf, page):
    scratch = DATA / 'tmp'
    scratch.mkdir(parents=True, exist_ok=True)
    source = scratch / f'stamp-preview-{uuid.uuid4().hex}.pdf'
    try:
        source.write_bytes(pdf)
        return _run(['stamp-preview', source, page])
    finally:
        source.unlink(missing_ok=True)


def stamp(pdf: bytes, day: str, position='configured',edition=None) -> tuple[bytes, dict]:
    """Apply the department's two stamps to every page of a signed PDF."""
    scratch = DATA / 'tmp'
    scratch.mkdir(parents=True, exist_ok=True)
    token = uuid.uuid4().hex
    src, dst = scratch / f'in-{token}.pdf', scratch / f'out-{token}.pdf'
    metadata=scratch / f'edition-{token}.json'
    try:
        src.write_bytes(pdf)
        args=['department-stamp',src,dst,day,json.dumps(position)]
        if edition:
            metadata.write_text(json.dumps(edition),encoding='utf-8')
            args.append(metadata)
        receipt = _run(args, timeout=600)
        if not receipt.get('pages') or receipt.get('date') != day or receipt.get('position') != position:
            raise Failure('盖章引擎未返回本次逐页用章记录。')
        return dst.read_bytes(), receipt
    finally:
        src.unlink(missing_ok=True)
        dst.unlink(missing_ok=True)
        metadata.unlink(missing_ok=True)


def sign(pdf: bytes, entries) -> tuple[bytes, dict]:
    """把签审人姓名写进标题栏对应的格子，返回新 PDF 与落点信息。

    检测、落笔都在同一个子进程里完成：一版图纸只开关一次文件。
    """
    scratch = DATA / 'tmp'
    scratch.mkdir(parents=True, exist_ok=True)
    token = uuid.uuid4().hex
    src = scratch / f'sign-{token}.pdf'
    dst = scratch / f'sign-{token}-out.pdf'
    spec = scratch / f'sign-{token}.json'
    try:
        src.write_bytes(pdf)
        spec.write_text(json.dumps(entries, ensure_ascii=False), encoding='utf-8')
        info = _run(['sign', str(src), str(dst), str(spec)], timeout=1200)
        return dst.read_bytes(), info
    finally:
        for path in (src, dst, spec):
            path.unlink(missing_ok=True)


def merge(files, target: Path, cover=None) -> dict:
    """把整包带章图纸按给定顺序合成一份 PDF。"""
    target = Path(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    args = ['merge', str(target), *[str(item) for item in files]]
    spec = None
    if cover:
        spec = DATA / 'tmp' / f'cover-{uuid.uuid4().hex[:8]}.json'
        spec.parent.mkdir(parents=True, exist_ok=True)
        spec.write_text(json.dumps(cover, ensure_ascii=False), encoding='utf-8')
        args += ['--cover', str(spec)]
    try:
        return _run(args, timeout=2400)
    finally:
        if spec:
            spec.unlink(missing_ok=True)


def configure(db_path) -> None:
    global _db_path
    _db_path = Path(db_path)
    DATA.mkdir(exist_ok=True)
    # A killed process leaves its staging folder behind; nothing is running yet.
    # Cleanup is best effort: an antivirus or sync client holding a file must
    # never stop the server from starting.
    for stale in JOBS.glob('*'):
        try:
            if (stale / 'cad-owner.json').is_file():
                _kill(stale)
            shutil.rmtree(stale, ignore_errors=True)
        except OSError:
            pass
    for stale in list((DATA / 'tmp').glob('upload-*.bin')) + list((DATA / 'tmp').glob('lazy-*.pdf')):
        try:
            stale.unlink(missing_ok=True)
        except OSError:
            pass


def _start_workers() -> None:
    global _started
    with _lock:
        if _started:
            return
        _started = True
        for lane, name in ((_cad_queue, 'cad'), (_doc_queue, 'doc')):
            threading.Thread(target=_loop, args=(lane,), name=f'convert-{name}', daemon=True).start()
        threading.Thread(target=_card_preview_loop, name='convert-card-preview', daemon=True).start()


def enqueue_card_preview(db_path, file_id: int, version: int) -> bool:
    """Pre-convert uploaded DWG card files without holding the upload request."""
    _start_workers()
    key = (str(Path(db_path).resolve()), int(file_id), int(version))
    with _lock:
        if key in _queued_card_previews:
            return False
        try:
            _card_preview_queue.put_nowait(key)
        except queue.Full:
            return False
        _queued_card_previews.add(key)
    return True


def _card_preview_loop():
    while True:
        db_path, file_id, version = _card_preview_queue.get()
        key = (db_path, file_id, version)
        try:
            import workflow as wf
            with wf.database(db_path) as db:
                row = db.execute('SELECT filename,contents FROM project_file_versions WHERE file_id=? AND version=?',
                                 (file_id,version)).fetchone()
                if row:
                    filename,contents=row['filename'],bytes(row['contents'])
                else:
                    filename=contents=None
            if filename is not None:
                preview_document(filename,contents)
        except Exception as exc:  # noqa: BLE001 - opening the preview retries this conversion
            print(f'Card DWG preview conversion failed ({file_id} v{version}): {type(exc).__name__}: {exc}',
                  file=sys.stderr)
        finally:
            with _lock:
                _queued_card_previews.discard(key)
            _card_preview_queue.task_done()


def _loop(lane) -> None:
    while True:
        item = lane.get()
        taken = [item]
        try:
            if lane is _cad_queue:
                # Grab the sheets that are already waiting so one hidden CAD
                # instance can plot them back to back.
                deadline = time.monotonic() + COALESCE_MAX
                while len(taken) < BATCH_FILES:
                    left = deadline - time.monotonic()
                    if left <= 0:
                        break
                    try:
                        taken.append(lane.get(timeout=min(COALESCE_WAIT, left)))
                    except queue.Empty:
                        break
                _work_batch(taken)
            else:
                _work(item[0], item[1], item)
        except Exception as exc:  # noqa: BLE001 - the worker must survive one bad sheet
            print(f'Conversion worker error: {type(exc).__name__}: {exc}', file=sys.stderr)
        finally:
            with _lock:
                for key in taken:
                    _queued.discard(key)
            for _ in taken:
                lane.task_done()


def _needs_cad(drawing_id: int, version: int) -> bool:
    """DWG goes through the hidden CAD instance; PDFs only need rendering."""
    import workflow as wf

    try:
        with wf.database(_db_path) as db:
            row = db.execute('SELECT filename,pdf IS NOT NULL AS pdf FROM drawing_versions WHERE drawing_id=? AND version=?',
                             (drawing_id, version)).fetchone()
    except Exception:  # noqa: BLE001 - a missing row is handled by the worker
        return False
    if not row or row['pdf']:
        return False
    return Path(row['filename']).suffix.lower() == '.dwg'


def enqueue(drawing_id: int, version: int) -> bool:
    """Queue one version for preview generation; CAD runs one sheet at a time."""
    if _db_path is None:  # tests may exercise the HTTP layer without a converter
        return False
    key = (drawing_id, version)
    with _lock:
        if key in _queued:
            return False
        _queued.add(key)
    _start_workers()
    (_cad_queue if _needs_cad(drawing_id, version) else _doc_queue).put(key)
    return True


def retry(drawing_id: int, version: int) -> bool:
    """Re-run a failed preview without resubmitting the drawing."""
    import workflow as wf

    with wf.database(_db_path, write=True) as db:
        wf.set_version_pdf(db, drawing_id, version, 'pending', error='')
    return enqueue(drawing_id, version)


def _culprit(status) -> int | None:
    """Which sheet broke the batch? The kernel marks it and names the index."""
    files = status.get('files') or []
    for index, item in enumerate(files):
        if item.get('state') == 'error':
            return index
    current = status.get('currentFile')
    if isinstance(current, int) and 1 <= current <= len(files):
        return current - 1
    return None


def _work_batch(items) -> None:
    """Plot a chunk of DWGs in one hidden CAD instance, then cut the merged
    output back into one PDF per drawing.

    Starting CAD costs ~9 s and quitting it ~3 s; a simple sheet only needs
    ~2.5 s of plotting. A folder of a hundred sheets therefore takes minutes
    instead of half an hour. A single bad drawing never sinks the chunk: the
    kernel names it, it is marked failed, and the rest is retried.
    """
    import workflow as wf

    if not items:
        return
    if len(items) == 1:
        _work(*items[0][:2], items[0])
        return

    job = JOBS / f'batch-{uuid.uuid4().hex[:8]}'
    job.mkdir(parents=True, exist_ok=True)
    try:
        prepared, solo = [], []
        with wf.database(_db_path) as db:
            for item in items:
                drawing_id, version = item[0], item[1]
                row = db.execute('SELECT filename,contents FROM drawing_versions '
                                 'WHERE drawing_id=? AND version=?', (drawing_id, version)).fetchone()
                if not row:
                    continue
                name = row['filename']
                if Path(name).suffix.lower() != '.dwg':
                    solo.append(item)
                    continue
                source = job / f'{len(prepared):03}.dwg'
                source.write_bytes(bytes(row['contents']))
                prepared.append({'item': item, 'drawing_id': drawing_id, 'version': version,
                                 'name': name, 'source': source, 'bytes': source.stat().st_size})
        for item in solo:
            _work(*item[:2], item)
        if len(prepared) < 2:
            for entry in prepared:
                _work(*entry['item'][:2], entry['item'])
            return
        if sum(entry['bytes'] for entry in prepared) > BATCH_BYTES:
            middle = len(prepared) // 2
            half = [entry['item'] for entry in prepared]
            _work_batch(half[:middle])
            _work_batch(half[middle:])
            return

        stamp = time.time()
        status = {
            'id': job.name, 'owner': 'engineering', 'name': f'批量图纸（{len(prepared)} 张）',
            'inputBytes': sum(entry['bytes'] for entry in prepared), 'created': stamp,
            'version': 6, 'retentionManaged': True, 'expiresAt': stamp + 86400,
            'state': 'queued', 'phase': 'queued', 'progress': 0, 'message': '等待转换',
            'total': None, 'detectedPages': 0, 'completed': 0,
            'fileCount': len(prepared), 'completedFiles': 0, 'warnings': [],
            'files': [{'name': entry['name'], 'sourcePath': str(entry['source']),
                       'inputBytes': entry['bytes'], 'state': 'pending', 'total': None,
                       'completed': 0, 'pageStart': None, 'pageEnd': None,
                       'message': '待处理', 'warnings': []} for entry in prepared],
        }
        chosen = engine()
        if chosen:
            status['cadEngine'] = chosen
        (job / 'status.json').write_text(json.dumps(status, ensure_ascii=False), 'utf-8')
        for entry in prepared:
            with wf.database(_db_path, write=True) as db:
                wf.set_version_pdf(db, entry['drawing_id'], entry['version'], 'running')

        problem = _supervise(job, timeout=300 + 240 * len(prepared))
        result = _read_status(job)
        merged = job / 'result.pdf'
        if problem or result.get('state') != 'done' or not merged.exists():
            message = problem or str(result.get('message') or 'CAD 未能输出 PDF。')
            index = _culprit(result)
            if index is not None and index < len(prepared):
                bad = prepared[index]
                _fail(bad['drawing_id'], bad['version'], message)
                rest = [item for item in items if item != bad['item']]
                _work_batch(rest)
                return
            # Nothing identifiable: halve the chunk until the culprit is alone.
            middle = len(items) // 2
            if middle == 0:
                for item in items:
                    _work(*item[:2], item)
                return
            _work_batch(items[:middle])
            _work_batch(items[middle:])
            return

        spans = [[entry.get('pageStart'), entry.get('pageEnd')] for entry in (result.get('files') or [])]
        usable = len(spans) == len(prepared) and all(isinstance(a, int) and isinstance(b, int)
                                                     for a, b in spans)
        if not usable:
            for entry in prepared:
                _work(*entry['item'][:2], entry['item'])
            return
        out = job / 'pieces'
        _run(['split', str(merged), str(out), json.dumps(spans)], timeout=600)
        for index, entry in enumerate(prepared):
            try:
                piece = out / f'{index}.pdf'
                if not piece.exists():
                    raise Failure('拆分 PDF 失败。')
                if piece.stat().st_size > MAX_PDF:
                    raise Failure(f'单张图纸的 PDF 超过 {MAX_PDF // 1024 // 1024} MB，'
                                  '这张图可能带大量外部参照或光栅底图。')
                cache = page_key(_db_path, entry['drawing_id'], entry['version'])
                pages = render(piece, cache)
                if pages < 1:
                    raise Failure('PDF 没有可显示的页面。')
                with wf.database(_db_path, write=True) as db:
                    wf.set_version_pdf(db, entry['drawing_id'], entry['version'], 'ready',
                                       piece.read_bytes(), pages)
            except Failure as exc:
                _fail(entry['drawing_id'], entry['version'], str(exc))
            except Exception as exc:  # noqa: BLE001 - surfaced to the reviewer
                _fail(entry['drawing_id'], entry['version'], f'转换失败：{type(exc).__name__}')
    finally:
        shutil.rmtree(job, ignore_errors=True)


def _work(drawing_id: int, version: int, key: tuple[int, int]) -> None:
    import workflow as wf

    job = JOBS / f'{drawing_id}-{version}-{uuid.uuid4().hex}'
    try:
        with wf.database(_db_path) as db:
            row = db.execute('SELECT filename,contents,pdf FROM drawing_versions WHERE drawing_id=? AND version=?',
                             (drawing_id, version)).fetchone()
        if not row:
            return
        with wf.database(_db_path, write=True) as db:
            wf.set_version_pdf(db, drawing_id, version, 'running')
        name = row['filename']
        suffix = Path(name).suffix.lower()
        content = bytes(row['contents'])
        pdf_path = None
        try:
            if row['pdf']:
                # A PDF was prepared without conversion (uploaded PDF or demo sheet).
                job.mkdir(parents=True, exist_ok=True)
                pdf_path = job / 'input.pdf'
                pdf_path.write_bytes(bytes(row['pdf']))
            elif suffix == '.pdf':
                job.mkdir(parents=True, exist_ok=True)
                pdf_path = job / 'input.pdf'
                pdf_path.write_bytes(content)
            elif suffix == '.dwg':
                job.mkdir(parents=True, exist_ok=True)
                source = job / 'input.dwg'
                source.write_bytes(content)
                with _cad:
                    pdf_path = convert_dwg(source, job)
            else:
                with wf.database(_db_path, write=True) as db:
                    wf.set_version_pdf(db, drawing_id, version, 'none')
                return
            cache = page_key(_db_path, drawing_id, version)
            pages = render(pdf_path, cache)
            if pages < 1:
                raise Failure('PDF 没有可显示的页面。')
            with wf.database(_db_path, write=True) as db:
                wf.set_version_pdf(db, drawing_id, version, 'ready', pdf_path.read_bytes(), pages)
        except Failure as exc:
            _fail(drawing_id, version, str(exc))
        except Exception as exc:  # noqa: BLE001 - surfaced to the reviewer
            _fail(drawing_id, version, f'转换失败：{type(exc).__name__}')
    finally:
        try:
            shutil.rmtree(job, ignore_errors=True)
        except BaseException:  # noqa: BLE001 - leftover folders are swept at startup
            pass
        with _lock:
            _queued.discard(key)


def _advise(message: str) -> str:
    """Turn the kernel's terse errors into something a designer can act on."""
    # The kernel words its failures for a merged batch; here every sheet is
    # stored on its own, so that tail would only confuse the reviewer.
    message = message.replace(' 本批未生成合并 PDF。', '').strip()
    if '输出为空白' in message:
        return (message + ' 图面内容可能全在外部参照、布局或代理对象里：在 CAD 中绑定参照后另存再传，'
                '或直接上传这张图导出的 PDF。')
    if '打开超过' in message:
        return message + ' 处理完弹窗后可以在图纸详情点「重新转换」，不用重新上传。'
    return message


def _fail(drawing_id, version, message):
    import workflow as wf

    try:
        with wf.database(_db_path, write=True) as db:
            wf.set_version_pdf(db, drawing_id, version, 'failed', error=_advise(message))
    except Exception as exc:  # noqa: BLE001 - the database may be gone at shutdown
        print(f'Cannot record conversion failure: {exc}', file=sys.stderr)


def resume(cad_ready=False) -> int:
    """Resume interrupted jobs and DWGs previously blocked by a missing kernel."""
    import workflow as wf

    with wf.database(_db_path) as db:
        pending = db.execute('''SELECT drawing_id,version FROM drawing_versions
            WHERE pdf_state IN ('pending','running') OR
            (? AND pdf_state='failed' AND lower(filename) LIKE '%.dwg' AND pdf IS NULL AND
             (pdf_error LIKE '本机未就绪：未找到 CAD 转换运行时%' OR
              pdf_error LIKE '本机未就绪：未找到转换内核%' OR
              pdf_error LIKE '本机未就绪：转换内核已找到，但未检测到%'))''', (cad_ready,)).fetchall()
    for row in pending:
        enqueue(row['drawing_id'], row['version'])
    return len(pending)


def backfill_demo_seals() -> int:
    """Give demo drawings that are already stamped a matching stamped PDF."""
    import workflow as wf

    done = 0
    with wf.database(_db_path) as db:
        rows = db.execute("SELECT d.id,d.version,v.pdf FROM drawings d JOIN drawing_versions v "
                          "ON v.drawing_id=d.id AND v.version=d.version "
                          "WHERE d.status='stamped' AND d.stamped_pdf IS NULL AND v.pdf IS NOT NULL").fetchall()
    for row in rows:
        try:
            sealed = stamp(bytes(row['pdf']), 0, 0.82, 0.86, 0.16)
            with wf.database(_db_path, write=True) as db:
                db.execute('UPDATE drawings SET stamped_pdf=?,stamp_page=0,stamp_x=0.82,stamp_y=0.86,'
                           'stamp_size=0.16 WHERE id=?', (sealed, row['id']))
            done += 1
        except Exception as exc:  # noqa: BLE001 - demo data must never block startup
            print(f'Demo seal skipped: {exc}', file=sys.stderr)
    return done


def backfill_demo() -> int:
    """Give demo versions a synthetic PDF so the reviewer can be tried offline."""
    import workflow as wf

    done = 0
    with wf.database(_db_path) as db:
        rows = db.execute("SELECT drawing_id,version,filename FROM drawing_versions WHERE pdf_state='none' AND pdf IS NULL").fetchall()
        drawings = {r['id']: r for r in db.execute('SELECT id,code,title FROM drawings')}
    for row in rows:
        drawing = drawings.get(row['drawing_id'])
        if not drawing:
            continue
        try:
            pdf = sample_pdf(drawing['code'], drawing['title'])
            with wf.database(_db_path, write=True) as db:
                wf.set_version_pdf(db, row['drawing_id'], row['version'], 'pending', pdf)
            enqueue(row['drawing_id'], row['version'])
            done += 1
        except Exception as exc:  # noqa: BLE001 - demo data must never block startup
            print(f'Demo preview skipped: {exc}', file=sys.stderr)
    return done
