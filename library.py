"""部门标准资料：包里自带的项目资料模板（desktop/assets/project-template.zip）。

这个压缩包是桌面客户端新建本地项目时解压的那一份：十二个文件夹的标准文件——制图规范、评审表格、
BOM 和装箱单模板、环控和设备图纸等。这里只读：列出里面的文件，读出其中一个给浏览器预览或下载。
所有成员的桌面客户端里本来就带着这个包，所以登录的人都可以看。

Department standard documents: read-only access to the project template archive shipped with the package.
"""
import threading
import zipfile
from pathlib import Path

import workflow as wf

ARCHIVE = Path(__file__).resolve().parent / 'desktop' / 'assets' / 'project-template.zip'
TYPES = {
    'pdf': 'application/pdf', 'txt': 'text/plain; charset=utf-8', 'png': 'image/png', 'jpg': 'image/jpeg', 'jpeg': 'image/jpeg',
    'dwg': 'application/acad', 'dxf': 'application/dxf', 'doc': 'application/msword', 'xls': 'application/vnd.ms-excel',
    'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
INLINE = {'pdf', 'txt', 'png', 'jpg', 'jpeg'}
_lock = threading.Lock()
_cache = {'stamp': None, 'files': [], 'index': {}}


def _name(info):
    """压缩包是在中文 Windows 上打的：没有 UTF-8 标记的文件名按 GBK 还原。"""
    if info.flag_bits & 0x800:
        return info.filename
    try:
        return info.filename.encode('cp437').decode('gbk')
    except (UnicodeEncodeError, UnicodeDecodeError):
        return info.filename


def _load():
    try:
        stat = ARCHIVE.stat()
    except OSError:
        return {'stamp': None, 'files': [], 'index': {}}
    stamp = (stat.st_mtime_ns, stat.st_size)
    with _lock:
        if _cache['stamp'] == stamp:
            return _cache
        files, index = [], {}
        with zipfile.ZipFile(ARCHIVE) as archive:
            for info in archive.infolist():
                name = _name(info).replace('\\', '/').strip('/')
                leaf = name.rsplit('/', 1)[-1]
                # 目录、Office 的临时文件和备份文件不列出来。
                if info.is_dir() or not leaf or leaf.startswith(('~$', '.')) or leaf.lower().endswith('.bak') or name.startswith('__MACOSX'):
                    continue
                files.append({'path': name, 'size': info.file_size, 'modified': '%04d-%02d-%02d' % info.date_time[:3]})
                index[name] = info.filename
        files.sort(key=lambda item: item['path'])
        _cache.update(stamp=stamp, files=files, index=index)
        return _cache


def listing():
    cache = _load()
    return {'available': cache['stamp'] is not None, 'files': cache['files']}


def read(path):
    """读出一个文件。只认列表里有的路径，所以不会读到压缩包以外的东西。返回（内容，文件名，类型，是否在浏览器里直接打开）。"""
    cache = _load()
    raw = cache['index'].get(path if isinstance(path, str) else '')
    wf.require(raw is not None, '这份资料不存在，可能资料包已经更新，请刷新页面。', 404)
    with zipfile.ZipFile(ARCHIVE) as archive:
        data = archive.read(raw)
    leaf = path.rsplit('/', 1)[-1]
    suffix = leaf.rsplit('.', 1)[-1].lower() if '.' in leaf else ''
    return data, leaf, TYPES.get(suffix, 'application/octet-stream'), suffix in INLINE
