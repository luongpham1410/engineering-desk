"""协议模块：把《大箱体全部协议汇总》整本搬进工作台。

关键取舍：**不翻译 Excel 公式，也不运行任何 VBA 宏**。
计算和排版继续交给本机的 WPS 表格（`KET.Application`），工作台只负责：
数据存哪、谁在改、历史留痕、对外给链接。

这样做的原因很实在：
- 964 个公式虽然只用到 IF/OR/ROUND/COUNT/SUM/TEXT，但逐条翻译成 Python
  既容易出错，也没法保证和原表一模一样；直接让原表自己算，结果天然一致。
- WPS 的「宏需要会员」限制只针对 VBA。这里用 AutomationSecurity=3 强制禁用宏，
  打开文件时根本不加载宏，公式计算和导出 PDF 都是基础功能，不涉及会员。

WPS 的 COM 对象只能在单线程里用，所以所有调用都排进一个专属工作线程执行。
"""
from __future__ import annotations

import json
import os
import multiprocessing
import re
import shutil
import threading
import time
import traceback
from pathlib import Path

import workflow as wf
import agreement_forms

ROOT = Path(__file__).resolve().parent
# 模板位置：默认取原来那份汇总表，部署到别的机器时用环境变量指过去。
TEMPLATE = Path(os.environ.get('AGREEMENT_TEMPLATE',
                               r'F:/工作/11.3/大箱体全部协议汇总V2.0.xlsm'))
WORKBOOK = ROOT / 'data' / 'agreement-book.xlsm'     # 计算用的副本，绝不改原文件
SNAPSHOT = ROOT / 'data' / 'agreement-sheets.json'  # 表结构缓存，省得每次解析
PDF_DIR = ROOT / 'data' / 'agreements'

# 首页填写是所有协议的汇总页，不作为单独的协议；其余 15 张都能开单。
SHEETS = [
    ('01净化板订货', '净化板订货（100mm 普通）'),
    ('02净化板订货-UL', '净化板订货（UL）'),
    ('01净化板订货-BBMG', '净化板订货（BBMG）'),
    ('01净化板订货-50mm', '净化板订货（50mm）'),
    ('03净化板施工', '净化板施工'),
    ('05防静电地板施工', '防静电地板施工'),
    ('06防火门订货', '防火门订货'),
    ('07硅酸铝防火棉订货', '硅酸铝防火棉订货'),
    ('08硅酸铝防火棉施工', '硅酸铝防火棉施工'),
    ('11钢格栅订货', '钢格栅订货'),
    ('15吊具订货', '吊具订货'),
    ('16集装箱订货', '集装箱订货'),
    ('17木包装箱订货', '木包装箱订货'),
    ('19瓦楞板加工', '瓦楞板加工'),
    ('20乙烯薄膜板订货', '乙烯薄膜板订货'),
]
SHEET_NAMES = {name for name, _ in SHEETS}
SHEET_TITLES = dict(SHEETS)
SHEET_TITLES['首页填写'] = '协议录入'
# 全本只有这一张表需要人填：上面横排着各协议的明细，下面逐段堆着参数。
# 其余 15 张都是打印版式，正文靠公式引用这里，所以录入界面只做这一张。
INPUT_SHEET = '首页填写'
ALL_SHEETS = SHEET_NAMES | {INPUT_SHEET}


def forms() -> list:
    """前端渲染用的表单定义，顺序跟 SHEETS 一致。"""
    result = []
    for kind, title in SHEETS:
        spec = agreement_forms.form(kind) or {'kind': kind, 'title': title, 'groups': [], 'tables': []}
        result.append({**spec, 'kind': kind, 'title': spec.get('title') or title})
    return result


def form_cells() -> dict:
    """表单管到的所有格子 → 默认值（没有默认值就是 None，表示留空）。"""
    cells = {}
    for spec in agreement_forms.FORMS.values():
        for group in spec.get('groups', []):
            for field in group.get('fields', []):
                cells[field['cell']] = field.get('default')
        for table in spec.get('tables', []):
            for row in range(table['first'], table['last'] + 1):
                for column in table.get('columns', []):
                    cells.setdefault(f"{column['cell']}{row}", None)
    return cells


def blank_cells() -> set:
    return set(form_cells())


SCHEMA = """
CREATE TABLE IF NOT EXISTS agreement_data (
    project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    data TEXT NOT NULL DEFAULT '{}',
    updated_by INTEGER REFERENCES members(id),
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS agreement_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    mime TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    bytes BLOB NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS agreement_file_project ON agreement_files(project_id, id);
"""


def initialize(path) -> None:
    import sqlite3
    with sqlite3.connect(path, timeout=10) as db:
        db.executescript(SCHEMA)
        db.commit()


# ---------------------------------------------------------------- 存取

def load(db, project_id: int) -> dict:
    row = db.execute('SELECT data, updated_at FROM agreement_data WHERE project_id=?',
                     (project_id,)).fetchone()
    if not row:
        return {'data': {}, 'updated_at': None}
    try:
        data = json.loads(row['data'])
    except ValueError:
        data = {}
    return {'data': data if isinstance(data, dict) else {}, 'updated_at': row['updated_at']}


def save(db, project_id: int, data: dict, user_id: int) -> None:
    payload = json.dumps(data, ensure_ascii=False)
    db.execute("""INSERT INTO agreement_data (project_id, data, updated_by, updated_at)
                  VALUES (?,?,?,datetime('now','localtime'))
                  ON CONFLICT(project_id) DO UPDATE SET
                    data=excluded.data, updated_by=excluded.updated_by,
                    updated_at=excluded.updated_at""",
               (project_id, payload, user_id))


# ---------------------------------------------------------------- 表结构快照

def snapshot() -> dict:
    """用 openpyxl 静态解析模板，得到每张表的公式 / 合并单元格 / 列宽。

    这个结果和用户在 WPS 里看到的一致，而且不用启动 WPS，几毫秒就能读出来。
    """
    if SNAPSHOT.is_file():
        try:
            payload = json.loads(SNAPSHOT.read_text(encoding='utf-8'))
            if payload.get('mtime') == _template_mtime():
                return payload['sheets']
        except (ValueError, OSError):
            pass
    import openpyxl
    book = openpyxl.load_workbook(TEMPLATE, keep_vba=True, data_only=False)
    sheets = {}
    for name in ALL_SHEETS:
        if name not in book.sheetnames:
            continue
        sheet = book[name]
        cells = {}
        for row in sheet.iter_rows():
            for cell in row:
                if cell.value is None:
                    continue
                if isinstance(cell.value, str) and cell.value.startswith('='):
                    cells[cell.coordinate] = {'f': cell.value}
                else:
                    value = cell.value
                    if hasattr(value, 'isoformat'):
                        value = value.isoformat()
                    cells[cell.coordinate] = {'v': value}
        widths = {}
        for key, dim in sheet.column_dimensions.items():
            if dim.width:
                widths[key] = round(dim.width, 1)
        sheets[name] = {
            'name': name,
            'title': SHEET_TITLES.get(name, name),
            'rows': sheet.max_row,
            'cols': sheet.max_column,
            'merges': [str(item) for item in sheet.merged_cells.ranges],
            'widths': widths,
            'cells': cells,
        }
    # 被公式引用的常量格才是真正的「数据」，其余多是标签和序号。
    # 有了这份清单，副本就能一键回到空白，不用改动原始模板。
    sheets[INPUT_SHEET]['inputs'] = _referenced_constants(sheets[INPUT_SHEET])
    SNAPSHOT.parent.mkdir(parents=True, exist_ok=True)
    SNAPSHOT.write_text(json.dumps({'mtime': _template_mtime(), 'sheets': sheets},
                                   ensure_ascii=False), encoding='utf-8')
    return sheets


def _template_mtime() -> float:
    try:
        return round(TEMPLATE.stat().st_mtime, 3)
    except OSError:
        return 0.0


def sheet_schema(kind: str) -> dict:
    sheets = snapshot()
    wf.require(kind in sheets, '没有这个协议类型。', 404)
    return sheets[kind]


_REFERENCE = re.compile(r"(?:'?([^'!\[\]]+)'?!)?\$?([A-Z]{1,3})\$?(\d{1,5})(?::\$?([A-Z]{1,3})\$?(\d{1,5}))?")
_COLUMN = re.compile(r'^([A-Z]{1,3})(\d{1,5})$')


def _referenced_constants(sheet: dict) -> list:
    """解析公式里的单元格引用，返回其中「不是公式」的那些坐标。

    首页填写的公式只在本表内引用，所以不必处理跨表前缀。
    """
    def index(letters):
        total = 0
        for ch in letters:
            total = total * 26 + (ord(ch) - 64)
        return total

    cells = sheet['cells']
    found = set()
    for cell in cells.values():
        formula = cell.get('f')
        if not formula:
            continue
        # 先去掉字符串字面量，否则 "0.00" 之类会被当成引用
        clean = re.sub(r'"[^"]*"', '""', formula)
        for match in _REFERENCE.finditer(clean):
            other, col1, row1, col2, row2 = match.groups()
            if other and other.strip() != INPUT_SHEET:
                continue
            try:
                x1, y1 = index(col1), int(row1)
            except (ValueError, TypeError):
                continue
            if col2 and row2:
                try:
                    x2, y2 = index(col2), int(row2)
                except (ValueError, TypeError):
                    continue
                if abs(x2 - x1) > 60 or abs(y2 - y1) > 400:
                    continue
                for x in range(min(x1, x2), max(x1, x2) + 1):
                    for y in range(min(y1, y2), max(y1, y2) + 1):
                        found.add((x, y))
            else:
                found.add((x1, y1))
    result = []
    for x, y in found:
        letters = ''
        n = x
        while n:
            n, rem = divmod(n - 1, 26)
            letters = chr(65 + rem) + letters
        coord = f'{letters}{y}'
        cell = cells.get(coord)
        if cell and not cell.get('f'):
            result.append(coord)
    return sorted(result, key=lambda c: (int(_COLUMN.match(c).group(2)), _COLUMN.match(c).group(1)))


# ---------------------------------------------------------------- 计算引擎

class Engine:
    """一个常驻的、隐藏的 WPS 实例；同一时刻只服务一个请求。"""

    def __init__(self):
        self.app = None
        self.book = None
        self.written = {}       # sheet -> {coord: 原值}
        self.base = {}          # (sheet, coord) -> 模板原值

    # -- 生命周期 ------------------------------------------------------
    def _open(self):
        if self.book is not None:
            return
        import win32com.client
        wf.require(TEMPLATE.is_file(), f'找不到协议模板：{TEMPLATE}', 503)
        WORKBOOK.parent.mkdir(parents=True, exist_ok=True)
        stale = (not WORKBOOK.is_file()
                 or WORKBOOK.stat().st_mtime < TEMPLATE.stat().st_mtime)
        if stale:
            shutil.copyfile(TEMPLATE, WORKBOOK)
        app = win32com.client.DispatchEx('KET.Application')
        try:
            app.Visible = False
            app.DisplayAlerts = False
        except Exception:      # noqa: BLE001 - 无界面模式下个别属性不可写
            pass
        try:
            app.AutomationSecurity = 3      # 强制禁用宏：不加载 VBA，也就无关会员
        except Exception:      # noqa: BLE001
            pass
        book = app.Workbooks.Open(str(WORKBOOK), UpdateLinks=0, ReadOnly=False)
        self.app, self.book = app, book
        # 副本是复用的：每次启动都按表单定义清一遍，避免上一个人的数据串到下一个项目
        self._blank()

    def _blank(self) -> int:
        """清掉模板里遗留的测试数据。

        清空范围由表单定义决定：表单里出现的格子都是人填的，一律回空白；
        板宽这类有默认值的按默认值写回（1150）。
        """
        sheet = self.book.Worksheets(INPUT_SHEET)
        defaults = form_cells()
        cleared = 0
        for coord, default in defaults.items():
            try:
                current = sheet.Range(coord).Value
                if default is None:
                    if current not in (None, ''):
                        sheet.Range(coord).Value = None
                        cleared += 1
                elif current != default:
                    sheet.Range(coord).Value = default
            except Exception:      # noqa: BLE001 - 单个格子出错不影响整体
                continue
        if cleared:
            try:
                self.book.Save()
            except Exception:      # noqa: BLE001
                pass
        print(f'协议模板已清空 {cleared} 个遗留数据格', flush=True)
        return cleared

    def _close(self):
        try:
            if self.book is not None:
                self.book.Close(SaveChanges=False)
        except Exception:      # noqa: BLE001
            pass
        try:
            if self.app is not None:
                self.app.Quit()
        except Exception:      # noqa: BLE001
            pass
        self.app = self.book = None
        self.written.clear()

    def _sheet(self, kind: str):
        self._open()
        wf.require(kind in ALL_SHEETS, '没有这个表格。', 404)
        return self.book.Worksheets(kind)

    # -- 读写 ----------------------------------------------------------
    def _restore(self, sheet, kind: str):
        """把上一次写进去、这次不再出现的格子恢复成模板原值，免得串数据。"""
        previous = self.written.get(kind) or {}
        for coord, old in previous.items():
            if old is _MISSING:
                continue
            try:
                sheet.Range(coord).Value = old
            except Exception:      # noqa: BLE001
                pass
        self.written[kind] = {}

    def _apply(self, sheet, kind: str, data: dict):
        self._restore(sheet, kind)
        keep = {}
        for coord, value in data.items():
            if not isinstance(coord, str) or not coord:
                continue
            try:
                old = sheet.Range(coord).Value
            except Exception:      # noqa: BLE001 - 非法地址直接跳过
                continue
            if isinstance(value, str) and value.startswith('='):
                continue          # 不允许改公式
            try:
                sheet.Range(coord).Value = value
                keep[coord] = old
            except Exception:      # noqa: BLE001
                continue
        self.written[kind] = keep

    def _grid(self, sheet, rows: int, cols: int) -> dict:
        values = sheet.Range(f'A1:{_col(cols)}{max(1, rows)}').Value
        if not isinstance(values, tuple):
            values = ((values,),)
        out = {}
        for r, row in enumerate(values, start=1):
            if not isinstance(row, tuple):
                row = (row,)
            for c, value in enumerate(row, start=1):
                if value is None or value == '':
                    continue
                if hasattr(value, 'isoformat'):
                    value = value.strftime('%Y-%m-%d')
                elif isinstance(value, float) and value.is_integer():
                    value = int(value)
                out[f'{_col(c)}{r}'] = value
        return out

    def recalc(self, data: dict) -> dict:
        """写入录入表 → 全量重算 → 返回整张表的当前值。"""
        sheet = self._sheet(INPUT_SHEET)
        self._apply(sheet, INPUT_SHEET, data)
        try:
            self.app.CalculateFull()
        except Exception:      # noqa: BLE001
            self.book.Application.Calculate()
        meta = sheet_schema(INPUT_SHEET)
        return self._grid(sheet, meta['rows'], meta['cols'])

    def export_pdf(self, kind: str, data: dict, target: Path, files=()) -> Path:
        """按当前数据把某一张协议导出 PDF；版式完全由模板决定。

        files 是随协议上传的附图。模板给每张表都设了固定打印区域，
        所以附图插在区域下方，并临时把打印区域延长到它，导完再恢复。
        """
        wf.require(kind in SHEET_NAMES, '没有这个协议类型。', 404)
        input_sheet = self._sheet(INPUT_SHEET)
        self._apply(input_sheet, INPUT_SHEET, data)
        try:
            self.app.CalculateFull()
        except Exception:      # noqa: BLE001
            pass
        sheet = self.book.Worksheets(kind)
        target = Path(target).resolve()          # WPS 只认绝对路径，相对路径会报参数无效
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            target.unlink()
        area = ''
        try:
            area = sheet.PageSetup.PrintArea or ''
        except Exception:      # noqa: BLE001
            pass
        added = []
        try:
            first_col, first_row, last_col, old_end = _area_bounds(area, sheet)
            last_row = 0
            if files:
                added, last_row = self._append_images(sheet, files, old_end + 1)
                if last_row > old_end:
                    try:
                        sheet.PageSetup.PrintArea = f'${first_col}${first_row}:${last_col}${last_row}'
                    except Exception:      # noqa: BLE001
                        pass
            sheet.ExportAsFixedFormat(0, str(target))     # 0 = xlTypePDF
            wf.require(target.is_file(), 'PDF 没有生成出来。', 500)
        finally:
            for shape in added:
                try:
                    shape.Delete()
                except Exception:      # noqa: BLE001
                    pass
            try:
                sheet.PageSetup.PrintArea = area
            except Exception:      # noqa: BLE001
                pass
        return target

    def _append_images(self, sheet, files, row: int):
        """把附图粘在打印区域下方，宽度不超过一页，等比缩放。返回 (图形, 末行)。"""
        scratch = ROOT / 'data' / 'tmp'
        scratch.mkdir(parents=True, exist_ok=True)
        anchor = sheet.Cells(row, 1)
        try:
            # 强制从这一行分页，附图就稳稳落在新一页的页眉下方（不会骑到页眉上）
            sheet.HPageBreaks.Add(anchor)
        except Exception:      # noqa: BLE001 - 已有分页符就算了
            pass
        left, top = anchor.Left + 8, anchor.Top + 38
        added, made = [], []
        try:
            for index, item in enumerate(files):
                suffix = Path(item['name']).suffix.lower() or '.png'
                path = scratch / f'attach-{time.time_ns()}-{index}{suffix}'
                path.write_bytes(item['bytes'])
                made.append(path)
                shape = sheet.Shapes.AddPicture(str(path), False, True, left, top, -1, -1)
                try:
                    shape.LockAspectRatio = True
                except Exception:      # noqa: BLE001
                    pass
                ratio = min(520.0 / max(shape.Width, 1.0), 660.0 / max(shape.Height, 1.0), 1.0)
                if ratio < 1.0:
                    shape.Width = shape.Width * ratio
                    shape.Height = shape.Height * ratio
                shape.Left, shape.Top = left, top
                added.append(shape)
                top += shape.Height + 16
        finally:
            for path in made:
                try:
                    path.unlink()
                except OSError:
                    pass
        return added, _row_at(sheet, row, top)


_MISSING = object()


def _col(index: int) -> str:
    letters = ''
    while index:
        index, rem = divmod(index - 1, 26)
        letters = chr(65 + rem) + letters
    return letters


_AREA = re.compile(r'\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)')


def _area_bounds(area: str, sheet):
    """解析打印区域；没设就用已用区域。返回 (起始列, 起始行, 结束列, 结束行)。"""
    match = _AREA.search(area or '')
    if match:
        return match.group(1), int(match.group(2)), match.group(3), int(match.group(4))
    used = sheet.UsedRange
    last_col = used.Column + used.Columns.Count - 1
    return 'A', used.Row, _col(last_col), used.Row + used.Rows.Count - 1


def _row_at(sheet, start_row: int, top: float) -> int:
    """找到行首位置在 top 之下的那一行（行高不一，二分几次就够）。"""
    low, high = start_row, start_row + 4000
    while low < high:
        mid = (low + high) // 2
        try:
            if sheet.Cells(mid, 1).Top < top:
                low = mid + 1
            else:
                high = mid
        except Exception:      # noqa: BLE001
            return start_row + 1
    return low + 1


_engine_slot = threading.Lock()


def _worker(channel, func, args, kwargs):
    engine = Engine()
    try:
        import pythoncom
        pythoncom.CoInitialize()
        try:
            result = func(engine, *args, **kwargs)
        finally:
            engine._close()
            pythoncom.CoUninitialize()
        channel.send((200,result))
    except Exception as exc:
        channel.send((getattr(exc,'status',503),str(exc)))
    finally:
        channel.close()


def call(func, *args, timeout: float = 120, **kwargs):
    """把一次 COM 调用排进专属线程，等结果。"""
    wf.require(TEMPLATE.is_file(),'协议模板未配置。',503)
    wf.require(_engine_slot.acquire(timeout=3),'协议计算繁忙，请稍后重试。',503)
    try:
        ctx=multiprocessing.get_context('spawn')
        reader,writer=ctx.Pipe(duplex=False)
        child=ctx.Process(target=_worker,args=(writer,func,args,kwargs),daemon=True)
        try:
            child.start(); writer.close()
            wf.require(reader.poll(timeout),'表格计算超时，请重试。',504)
            try: status,result=reader.recv()
            except EOFError as exc: raise wf.Problem('协议计算进程意外退出。',503) from exc
            wf.require(status==200,str(result) if status!=200 else '',status)
            return result
        finally:
            reader.close(); writer.close()
            if child.pid:
                child.join(.5)
                if child.is_alive(): child.kill(); child.join(5)
                child.close()
    finally:
        _engine_slot.release()


def recalc(data: dict) -> dict:
    return call(Engine.recalc, data)


def export_pdf(kind: str, data: dict, target: Path, files=()) -> Path:
    return call(Engine.export_pdf, kind, data, target, files)


# ---------------------------------------------------------------- 附图

IMAGE_MIME = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
              '.webp': 'image/webp', '.bmp': 'image/bmp'}
MAX_IMAGE = 8 * 1048576


def list_files(db, project_id: int) -> list:
    return [{'id': r['id'], 'kind': r['kind'], 'name': r['name'], 'size': r['size'],
             'created_at': r['created_at']}
            for r in db.execute('SELECT id,kind,name,size,created_at FROM agreement_files '
                                'WHERE project_id=? ORDER BY id', (project_id,))]


def add_file(db, project_id: int, kind: str, name: str, content: bytes) -> int:
    suffix = Path(name).suffix.lower()
    wf.require(suffix in IMAGE_MIME, '附图只支持 PNG、JPG、WEBP、BMP 格式。')
    wf.require(0 < len(content) <= MAX_IMAGE, '单张附图不能超过 8 MB。')
    wf.require(len(list_files(db, project_id)) < 12, '每个项目最多放 12 张附图。', 413)
    return db.execute('INSERT INTO agreement_files(project_id,kind,name,mime,size,bytes) '
                      'VALUES (?,?,?,?,?,?)',
                      (project_id, kind, Path(name).name[:120], IMAGE_MIME[suffix],
                       len(content), content)).lastrowid


def delete_file(db, project_id: int, file_id: int) -> None:
    db.execute('DELETE FROM agreement_files WHERE id=? AND project_id=?', (file_id, project_id))


def project_files(db, project_id: int) -> list:
    """导出时用：带图片内容。"""
    return [{'id': r['id'], 'name': r['name'], 'bytes': r['bytes']}
            for r in db.execute('SELECT id,name,bytes FROM agreement_files WHERE project_id=? ORDER BY id',
                                (project_id,))]
