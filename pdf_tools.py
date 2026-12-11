"""PDF helpers executed by the bundled CAD runtime (PyMuPDF 1.28).

Commands:
  seal   <out.png> [org] [label]
  render <input.pdf> <outdir> [max_width_px]
  stamp  <input.pdf> <output.pdf> <page_index> <cx> <cy> <size_frac> <seal.png>
  sign   <input.pdf> <output.pdf> <entries.json> [font.ttf]
  merge  <output.pdf> <input.pdf>... [--cover cover.json]
  info   <input.pdf>

All coordinates for `stamp` are fractions of the page box, so the caller never
needs to know paper size or orientation. `page_index` is 0-based.
"""
import json
from collections import Counter
import hashlib
from datetime import date
import base64
import math
import re
import unicodedata
import sys
from pathlib import Path

vendor = Path(__file__).resolve().parent.parent / 'PDF运行库'
if vendor.is_dir():
    sys.path.insert(0,str(vendor))
try:
    import pymupdf as fitz
except ImportError:
    # Version 60: a Mac used for development has no PyMuPDF (the package ships the Windows build). Viewing and
    # markup only need pages drawn as pictures, which macOS can do with PDFKit (mac_pdf.swift).
    # Signing, sealing, merging and conversion still need PyMuPDF.
    fitz = None

CJK_FONT = "china-s"
# 手写楷体：签在标题栏里像人签的，比宋体方块字自然。
SIGNATURE_FONT = Path("C:/Windows/Fonts/simkai.ttf")
# 封面正文用宋体，数字和英文才是正常宽度。
COVER_FONT = Path("C:/Windows/Fonts/simsun.ttc")

# 标题栏里各签审栏的写法。CAD 里中文字常被拆成单字 + 全角空格，检测前先合并。
ROLE_LABELS = (
    ("design", ("设计", "制图", "绘图", "设计人", "DESIGNEDBY", "DESIGNED", "DESIGNER", "DESIGN", "DRAWNBY", "DRAWN")),
    ("check", ("标准化", "标准", "校对", "校核", "复核", "查对", "STANDARD", "CHECKEDBY", "CHECKED", "CHECKER", "CHECK")),
    ("review", ("审核", "审查", "复核审核", "REVIEWEDBY", "REVIEWED", "REVIEWER", "REVIEW")),
    ("approve", ("批准", "审定", "核准", "APPROVEDBY", "APPROVED", "APPROVER", "APPROVE", "APP.")),
)
# 标题栏里常见的固定栏目，用来判断这一段文字确实落在图框里而不是图面注释。
TB_HINTS = ("设计", "校对", "审核", "批准", "标准化", "工艺", "日期", "签字", "图样代号",
            "图样名称", "比例", "数量", "重量", "版本", "物料", "材料", "分区", "共", "第",
            "DESIGNEDBY", "CHECKEDBY", "REVIEWEDBY", "APPROVEDBY", "STANDARD", "PROCESS",
            "SIGNATURE", "DATE", "SCALE", "WEIGHT", "MATERIAL", "VERSION", "DRAWING")


def seal(out, org="技术中心", label="图纸专用章"):
    """Draw a round red seal and rasterise it with a transparent background."""
    size = 720
    r = size * 0.46
    cx = cy = size / 2
    doc = fitz.open()
    page = doc.new_page(width=size, height=size)
    red = (0.78, 0.12, 0.16)

    page.draw_circle((cx, cy), r, color=red, width=size * 0.028)
    page.draw_circle((cx, cy), r * 0.965, color=red, width=size * 0.006)

    # Five-pointed star above the org line.
    star_r = r * 0.135
    sx, sy = cx, cy - r * 0.40
    points = []
    for index in range(10):
        angle = -math.pi / 2 + index * math.pi / 5
        radius = star_r if index % 2 == 0 else star_r * 0.42
        points.append((sx + radius * math.cos(angle), sy + radius * math.sin(angle)))
    shape = page.new_shape()
    shape.draw_polyline(points + [points[0]])
    shape.finish(color=red, fill=red, closePath=True, width=1)
    shape.commit()

    def centred(text, baseline, font_size, font=CJK_FONT):
        # CJK glyphs are square, so width ≈ characters × font size.
        width = len(text) * font_size * (1.0 if font == CJK_FONT else 0.55)
        page.insert_text((cx - width / 2, baseline), text, fontsize=font_size,
                         fontname=font, color=red)

    centred(org, cy - r * 0.12, r * 0.215)
    centred(label, cy + r * 0.30, r * 0.245)
    centred("电子签章", cy + r * 0.60, r * 0.105)

    matrix = fitz.Matrix(2, 2)
    pix = page.get_pixmap(matrix=matrix, alpha=True)
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    pix.save(out)
    doc.close()
    print(json.dumps({"seal": str(out), "size": size}))


def demo(target, code="DEMO-001", title="示例图纸"):
    """A synthetic A3 sheet with frame, title block and light content."""
    doc = fitz.open()
    page = doc.new_page(width=1190.55, height=841.89)
    ink, faint = (0.1, 0.1, 0.1), (0.72, 0.72, 0.72)
    page.draw_rect(fitz.Rect(20, 20, 1170, 822), color=ink, width=1.6)
    page.draw_rect(fitz.Rect(32, 32, 1158, 810), color=ink, width=0.8)

    # Title block, bottom right.
    block = fitz.Rect(878, 700, 1158, 810)
    page.draw_rect(block, color=ink, width=1.2)
    page.draw_line((878, 736), (1158, 736), color=ink, width=0.6)
    page.draw_line((878, 773), (1158, 773), color=ink, width=0.6)
    page.draw_line((1020, 700), (1020, 810), color=ink, width=0.6)
    page.insert_text((890, 726), code, fontsize=20, fontname="helv", color=ink)
    page.insert_text((890, 764), title[:22], fontsize=15, fontname=CJK_FONT, color=ink)
    page.insert_text((890, 800), "工程协同台", fontsize=11, fontname=CJK_FONT, color=ink)
    page.insert_text((1030, 726), "比例 1:10", fontsize=10, fontname=CJK_FONT, color=ink)
    page.insert_text((1030, 764), "图幅 A3", fontsize=10, fontname=CJK_FONT, color=ink)
    page.insert_text((1032, 800), "V1", fontsize=11, fontname="helv", color=ink)
    for i,role in enumerate(('设计','标准化','审核','批准')):
        page.insert_text((880,605+i*21),role,fontsize=11,fontname=CJK_FONT,color=ink)

    # Simple plan-view content so the reviewer has something to look at.
    page.insert_text((70, 78), "平面布置示意（演示数据，非生产图纸）", fontsize=15,
                     fontname=CJK_FONT, color=ink)
    shapes = [(90, 120, 430, 300), (470, 120, 720, 300), (90, 340, 330, 620), (370, 340, 620, 620)]
    for index, (x0, y0, x1, y1) in enumerate(shapes, start=1):
        page.draw_rect(fitz.Rect(x0, y0, x1, y1), color=ink, width=1.1)
        page.insert_text((x0 + 12, y0 + 26), f"A-{index:02d}", fontsize=12, fontname="helv", color=ink)
    page.draw_circle((920, 300), 78, color=ink, width=1.1)
    page.draw_circle((920, 300), 46, color=ink, width=0.8)
    page.draw_line((842, 300), (998, 300), color=faint, width=0.8)
    page.draw_line((920, 222), (920, 378), color=faint, width=0.8)
    for step in range(6):
        y = 420 + step * 38
        page.draw_line((700, y), (860, y), color=faint, width=0.7)
        page.insert_text((866, y + 4), f"标注 {step + 1}", fontsize=9, fontname=CJK_FONT, color=faint)

    doc.set_metadata({"title": title, "creator": "Engineering Desk"})
    doc.save(target, garbage=2, deflate=True)
    doc.close()
    print(json.dumps({"demo": str(target)}))



def render(source, outdir, max_width=2000):
    out = Path(outdir)
    out.mkdir(parents=True, exist_ok=True)
    for stale in out.glob("page-*.png"):
        stale.unlink()
    sizes = []
    with fitz.open(source) as doc:
        for index, page in enumerate(doc):
            scale = min(max_width / page.rect.width, 2.2)
            pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
            path = out / f"page-{index + 1:04d}.png"
            pix.save(path, jpg_quality=88)
            sizes.append({"width": round(page.rect.width, 2), "height": round(page.rect.height, 2),
                          "px": [pix.width, pix.height]})
    print(json.dumps({"pages": len(sizes), "sizes": sizes}))


def stamp(source, target, index, cx, cy, size_frac, seal_path):
    """Stamp one page, or a whole package in one pass.

    ``index`` is a 0-based page number, or ``all`` / ``first`` / ``last`` so a
    hundred-sheet package costs one open-and-save per PDF instead of one per page.
    """
    cx, cy, size_frac = float(cx), float(cy), float(size_frac)
    with fitz.open(source) as doc:
        total = len(doc)
        picks = {"all": list(range(total)), "first": [0], "last": [total - 1]}.get(str(index))
        if picks is None:
            number = int(index)
            if not 0 <= number < total:
                raise SystemExit("页码超出范围")
            picks = [number]
        for number in picks:
            page = doc[number]
            width, height = page.rect.width, page.rect.height
            side = min(size_frac * width, height * 0.9)
            left = cx * width - side / 2
            top = cy * height - side / 2
            rect = fitz.Rect(left, top, left + side, top + side)
            # Keep the seal inside the page even if the caller dragged it to an edge.
            rect = (rect & page.rect) * page.derotation_matrix
            phrases = _phrases(page)
            for label in phrases:
                if _role_of(label[4])[0]:
                    start, cell_width = _signature_cell(phrases,label,max(6.0,label[3]-label[1]))
                    cell = fitz.Rect(label[0],label[1],start+cell_width,label[3])
                    if cell.intersects(rect):
                        raise SystemExit(f'第 {number+1} 页印章覆盖签字栏，请选择其他位置。')
            page.insert_image(rect, filename=str(seal_path), overlay=True, keep_proportion=True)
        doc.save(target, garbage=3, deflate=True)
    print(json.dumps({"ok": True, "stamped": len(picks), "total": total}))


def _norm(text):
    return "".join(str(text).split()).upper()


def _phrases(page):
    """把 CAD 拆散的单字合并成「设计」「REVIEWED BY」这样的短语。

    中文字在图纸里常写成「设　计」，PyMuPDF 会拆成两个词；同一个行高、
    间距不超过一个字宽的相邻词就当成一个短语。
    """
    words = [w for w in page.get_text("words") if str(w[4]).strip()]
    words.sort(key=lambda w: (round(w[1], 1), w[0]))
    merged = []
    for word in words:
        x0, y0, x1, y1, text = word[0], word[1], word[2], word[3], word[4]
        height = max(1.0, y1 - y0)
        last = merged[-1] if merged else None
        if last is not None and abs(last[1] - y0) <= 0.35 * height:
            gap = x0 - last[2]
            if -0.15 * height <= gap <= 1.05 * height:
                last[2] = max(last[2], x1)
                last[3] = max(last[3], y1)
                last[4] = f"{last[4]} {text}"
                continue
        merged.append([x0, y0, x1, y1, text])
    return merged


def _role_of(text, *, field_label=False):
    """短语属于哪个签审栏，返回 (role, 匹配强度)。"""
    upper = _norm(text).strip(":：")
    best = (None, 0)
    for role, aliases in ROLE_LABELS:
        for alias in aliases:
            if upper == alias:
                score = 3
            elif field_label and alias.isascii():
                # "Designation" and "DESIGNED CHECKED APPROVED" are not signature fields.
                continue
            elif upper.startswith(alias) or upper.endswith(alias):
                score = 2
            elif alias in upper:
                score = 1
            else:
                continue
            if score > best[1]:
                best = (role, score)
    return best


def _title_labels(phrases):
    """先比较候选区域的不同岗位数，再在该区域内挑选各岗位的标签。"""
    candidates = []
    for box in phrases:
        role, score = _role_of(box[4], field_label=True)
        if role:
            candidates.append((role, score, box))
    best, best_rank = {}, ()
    for _, _, anchor in candidates:
        height = max(1., anchor[3] - anchor[1])
        group = {}
        for role, score, box in candidates:
            if abs(box[1] - anchor[1]) > 12 * height or abs(box[0] - anchor[0]) > 40 * height:
                continue
            rank = (score, round(box[3] - box[1], 1), -abs(box[0] - anchor[0]))
            if role not in group or rank > group[role][0]:
                group[role] = (rank, box)
        rank = (len(group), sum(r[0] for r, _ in group.values()),
                sum(abs(box[0] - anchor[0]) <= 2 * height for _, box in group.values()))
        if rank > best_rank:
            best_rank = rank
            best = {role: box for role, (_, box) in group.items()}
    return best


def _signature_cell(phrases, box, height):
    """标签右边那一格：起笔位置与可用宽度。"""
    _x0, y0, x1, y1 = box[0], box[1], box[2], box[3]
    centre = (y0 + y1) / 2
    right = None
    for item in phrases:
        if item[0] < x1 + 0.12 * height:
            continue
        if abs((item[1] + item[3]) / 2 - centre) > 0.55 * height:
            continue
        if item[0] - x1 > 9.0 * height:
            continue
        right = item[0] if right is None else min(right, item[0])
    start = x1 + 0.55 * height
    limit = right - 0.5 * height if right else x1 + 3.7 * height
    return start, max(0.0, min(limit - start, 3.2 * height))


def _place(page, phrases, box, name):
    height = max(6.0, box[3] - box[1])
    start, width = _signature_cell(phrases, box, height)
    if width < height * 0.6:  # 右边被别的栏目挤住，退回按标签宽度估算
        width = height * 2.2
    font = fitz.Font(fontfile=str(SIGNATURE_FONT)) if SIGNATURE_FONT.is_file() else None
    unit_width = font.text_length(name,fontsize=1) if font else len(name)
    size = min(height * 0.92, width / max(1.0,unit_width))
    if size < 3.5:
        return None
    text_width = font.text_length(name, fontsize=size) if font else len(name) * size
    if text_width > width and text_width > 0:
        size *= width / text_width
        text_width = width
    x = start + max(0.0, (width - text_width) / 2)
    baseline = box[3] - height * 0.20
    try:
        if font:
            page.insert_text((x, baseline), name, fontname="sig", fontfile=str(SIGNATURE_FONT),
                             fontsize=size, color=(0.07, 0.08, 0.14), overlay=True)
        else:
            page.insert_text((x, baseline), name, fontname=CJK_FONT, fontsize=size,
                             color=(0.07, 0.08, 0.14), overlay=True)
    except Exception:  # noqa: BLE001 - 字体异常时退回内置中文字体
        page.insert_text((x, baseline), name, fontname=CJK_FONT, fontsize=size,
                         color=(0.07, 0.08, 0.14), overlay=True)
    return {"x": round(x, 2), "baseline": round(baseline, 2), "width": round(width, 2),
            "size": round(size, 2), "page": page.number}


def sign(source, target, entries_path):
    """把签审人姓名写进标题栏对应的一格，相当于本人手签。

    ``entries`` 是 [{"role": "design|check|review|approve", "name": "张三"}]。
    每页独立检测，只有认出该栏的页面才落笔；认不出的栏会在结果里如实报告。
    """
    entries = json.loads(Path(entries_path).read_text(encoding="utf-8"))
    wanted = {}
    for entry in entries:
        role = str(entry.get("role") or "").strip()
        name = str(entry.get("name") or "").strip()
        if role and name:
            wanted[role] = entry
    placed, missing_pages = [], []
    with fitz.open(source) as doc:
        for page in doc:
            phrases = _phrases(page)
            found = _title_labels(phrases)
            for role, entry in wanted.items():
                name = entry['name']
                boxes = entry.get('boxes')
                if boxes:
                    if len(boxes)!=len(doc) or not entry.get('ink_png'):
                        raise ValueError('个人签名或页码不完整')
                    l,t,r,b = boxes[page.number]
                    w,h = page.rect.width,page.rect.height
                    target_box = fitz.Rect(l*w,t*h,r*w,b*h) * page.derotation_matrix
                    page.insert_image(target_box,stream=base64.b64decode(entry['ink_png']),rotate=page.rotation,overlay=True)
                    spot = {'role':role,'name':name,'ink':entry['ink_key'],'page':page.number,
                            'x':target_box.x0,'baseline':target_box.y1,'size':target_box.height,'box':[l,t,r,b]}
                    if not entry.get('seal_key'):
                        placed.append(spot)
                        continue
                if role not in found:
                    missing_pages.append({'role':role,'page':page.number,'reason':'未识别到标题栏标签'})
                    continue
                box = found[role]
                signed = bool(entry.get('seal_key'))
                if signed:
                    start, width = _signature_cell(phrases, box, max(6.0,box[3]-box[1]))
                    height = box[3]-box[1]
                    mark = fitz.Rect(start+width-height, box[1], start+width, box[3])
                    if width < 1.8*height or not page.rect.contains(mark):
                        missing_pages.append({'role':role,'page':page.number,'reason':'岗位章空间不足'})
                        continue
                    if entry.get('png'):
                        page.insert_image(mark,stream=base64.b64decode(entry['png']),overlay=True)
                    elif entry['seal_key']=='TEST':
                        page.draw_rect(mark,color=(.75,.12,.12),width=.5)
                        page.insert_text((mark.x0+height*.06,mark.y0+.61*height),'TEST',fontsize=height*.34,color=(.75,.12,.12))
                    else:
                        raise ValueError('缺少岗位章图片')
                    if boxes:
                        placed.append({**spot,'seal':entry['seal_key']})
                        continue
                    # Reserve the right side of this signature cell for its mark.
                    boundary = (mark.x0, box[1], mark.x1, box[3], '')
                    spot = _place(page, [*phrases,boundary], box, name)
                elif entry.get('ink_png'):
                    left, width = _signature_cell(phrases,box,max(6.,box[3]-box[1]))
                    cell = fitz.Rect(left,box[1],left+width,box[3])
                    if cell.is_empty:
                        missing_pages.append({'role':role,'page':page.number,'reason':'签名栏空间不足'})
                        continue
                    page.insert_image(cell,stream=base64.b64decode(entry['ink_png']),overlay=True)
                    spot = {'page':page.number,'x':left,'baseline':box[3],'size':cell.height,'ink':entry['ink_key']}
                else:
                    spot = _place(page, phrases, box, name)
                if spot:
                    placed.append({"role": role, "name": name, "seal":entry.get('seal_key'), **spot})
                else:
                    missing_pages.append({"role": role, "page": page.number, "reason": "格子太窄"})
        try:
            doc.subset_fonts()
        except Exception:  # noqa: BLE001 - 老版本没有这个接口
            pass
        doc.save(target, garbage=3, deflate=True)
    print(json.dumps({"ok": True, "placed": placed, "missing": missing_pages}, ensure_ascii=False))


def _fit(text, size, max_width, metrics=None):
    """把一行字裁到页面宽度内，超出用省略号，避免封面被切掉。"""
    text = str(text or "")
    measure = (lambda value: metrics.text_length(value, fontsize=size)) if metrics else \
        (lambda value: fitz.get_text_length(value, fontname=CJK_FONT, fontsize=size))
    if measure(text) <= max_width:
        return text
    trimmed = text
    while trimmed and measure(trimmed + "…") > max_width:
        trimmed = trimmed[:-1]
    return trimmed + "…"


def merge(target, args):
    """把一整包带章图纸按顺序合成一份 PDF，打印或存档都是一次搞定。

    ``--cover cover.json`` 可以在最前面加一页封面（工程名、包名、张数、日期）。
    """
    args = list(args)
    cover = None
    if "--cover" in args:
        index = args.index("--cover")
        cover = json.loads(Path(args[index + 1]).read_text(encoding="utf-8"))
        args = args[:index] + args[index + 2:]
    files = [Path(item) for item in args]
    if not files:
        raise SystemExit("没有可合并的 PDF")
    # 封面用宋体：内置 CJK 字体把数字和英文排成全角，看起来会很散。
    cover_font = COVER_FONT if COVER_FONT.is_file() else None
    metrics = fitz.Font(fontfile=str(cover_font)) if cover_font else None

    def write(page, x, y, text, size, color):
        text = _fit(text, size, 475, metrics)
        if cover_font:
            page.insert_text((x, y), text, fontsize=size, fontname="cover",
                             fontfile=str(cover_font), color=color)
        else:
            page.insert_text((x, y), text, fontsize=size, fontname=CJK_FONT, color=color)

    out = fitz.open()
    try:
        if cover:
            page = out.new_page(width=595, height=842)
            black = (0.09, 0.10, 0.12)
            grey = (0.42, 0.45, 0.50)
            write(page, 60, 120, cover.get("title") or "图纸包", 24, black)
            write(page, 60, 158, cover.get("subtitle") or "", 12.5, grey)
            page.draw_line((60, 176), (535, 176), color=(0.80, 0.82, 0.86), width=1)
            y = 214
            for line in cover.get("lines") or []:
                write(page, 60, y, line, 11, black)
                y += 24
            write(page, 60, 760, "本文件由工程协同台在整包盖章后自动生成。", 9.5, grey)
        for item in files:
            with fitz.open(item) as doc:
                out.insert_pdf(doc)
        try:
            out.subset_fonts()
        except Exception:  # noqa: BLE001 - 老版本没有这个接口
            pass
        out.save(target, garbage=3, deflate=True)
        total = len(out)
    finally:
        out.close()
    print(json.dumps({"ok": True, "files": len(files), "pages": total}))


def info(source):
    with fitz.open(source) as doc:
        print(json.dumps({"pages": len(doc),
                          "sizes": [{"width": round(p.rect.width, 2), "height": round(p.rect.height, 2)}
                                    for p in doc]}))


def text_pdf(source, target):
    """Create a paginated, searchable PDF from a plain-text file."""
    path = Path(source)
    try:
        text = path.read_text(encoding='utf-8-sig')
    except UnicodeDecodeError:
        text = path.read_text(encoding='gb18030', errors='replace')
    font = fitz.Font('china-s')
    width, height, margin, size = 595.28, 841.89, 42, 10
    max_width = width - margin * 2
    lines = []
    for raw in text.replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        raw = raw.expandtabs(4)
        if not raw:
            lines.append('')
            continue
        current = ''
        for char in raw:
            if current and font.text_length(current + char, fontsize=size) > max_width:
                lines.append(current)
                current = ''
            current += char
        lines.append(current)
    per_page = int((height - 2 * margin) / (size * 1.55))
    document = fitz.open()
    for offset in range(0, max(1, len(lines)), per_page):
        page = document.new_page(width=width, height=height)
        page.insert_text((margin, margin + size), '\n'.join(lines[offset:offset + per_page]),
                         fontsize=size, fontname='china-s', lineheight=1.45, color=(.12, .14, .17))
    Path(target).parent.mkdir(parents=True, exist_ok=True)
    document.save(target, garbage=3, deflate=True)
    document.close()
    print(json.dumps({'pages': max(1, (len(lines) + per_page - 1) // per_page)}))


def image_pdf(source, target):
    """Wrap a single raster image in a PDF page at its native aspect ratio."""
    suffix = Path(source).suffix.lower().lstrip('.')
    with fitz.open(source) as image:
        target_bytes = image.convert_to_pdf()
    if not target_bytes.startswith(b'%PDF-'):
        raise ValueError('图片无法转换为 PDF。')
    Path(target).parent.mkdir(parents=True, exist_ok=True)
    Path(target).write_bytes(target_bytes)
    print(json.dumps({'pages': 1, 'format': suffix}))


def optimize(source, target):
    """Re-save with deflate and garbage collection. Vector geometry is untouched,
    so this only drops redundancy rather than resampling the drawing."""
    before = Path(source).stat().st_size
    with fitz.open(source) as doc:
        try:
            doc.save(target, garbage=4, deflate=True, deflate_images=True, deflate_fonts=True)
        except Exception:  # noqa: BLE001 - older builds lack the image/font flags
            doc.save(target, garbage=4, deflate=True)
    print(json.dumps({"before": before, "after": Path(target).stat().st_size}))


def split(source, outdir, ranges):
    """Cut one merged plot back into a PDF per source drawing.

    ``ranges`` is a JSON list of [firstPage, lastPage] pairs (1-based), in the
    same order as the files handed to the CAD batch. Pages are copied, not
    re-plotted, so the vectors stay identical to the merged output.
    """
    spans = json.loads(ranges)
    folder = Path(outdir)
    folder.mkdir(parents=True, exist_ok=True)
    written = []
    with fitz.open(source) as doc:
        total = len(doc)
        for index, (start, end) in enumerate(spans):
            start, end = int(start), int(end)
            if not (1 <= start <= end <= total):
                raise SystemExit(f"页范围越界：{start}-{end} / 共 {total} 页")
            target = folder / f"{index}.pdf"
            piece = fitz.open()
            try:
                piece.insert_pdf(doc, from_page=start - 1, to_page=end - 1)
                piece.save(target, garbage=2, deflate=True)
            finally:
                piece.close()
            written.append(str(target))
    print(json.dumps({"files": written}))


def sheet_identity(page):
    text = unicodedata.normalize('NFKC',page.get_text(sort=True)).upper()
    pattern = r'(?:图\s*(?:纸|样)?\s*(?:编号|代号|号)|DRAWING\s*(?:NUMBER|NO\.?|#)|DWG\s*(?:NO\.?|#))\s*[:：]?\s*([A-Z0-9][A-Z0-9._,/\-]{1,79})'
    codes = {v.rstrip('.') for v in re.findall(pattern,text) if any(c.isdigit() for c in v)}
    if len(codes)==1:
        code=codes.pop()
        explicit = r'(?:图\s*(?:纸|样)?\s*页(?:码|次)|\b(?:SHEET|PAGE)(?:\s+NO\.?)?)\s*[:：#]?\s*(\d{1,5})\s*(?:/|OF\b|共)\s*\d{1,5}'
        numbers={int(value) for value in re.findall(explicit,text)}
        if not numbers:
            numbers={int(value) for value in re.findall(r'(?:页次\s*[:：]?\s*|第\s*)(\d{1,5})(?=\s*(?:OF\b|/|页|$))',text,re.MULTILINE)}
        return f'{code} · {numbers.pop()}' if len(numbers)==1 else code
    page_label=page.get_label().strip().upper()
    return page_label if not codes and re.fullmatch(r'(?=.*[A-Z])(?=.*\d)[A-Z0-9._/-]{2,80}',page_label) else ''


def revise_pages(original, incoming, targets=None, output=None, identities=None):
    with fitz.open(original) as base,fitz.open(incoming) as patch:
        if not all(d.is_pdf and not d.needs_pass and len(d)>0 for d in (base,patch)):
            raise ValueError('请选择可打开的 PDF 图册。')
        originals=[sheet_identity(p) for p in base]
        if identities is not None:
            if len(identities)!=len(base):raise ValueError('基础图册与页版本记录不一致。')
            originals=[item.get('code') or code for item,code in zip(identities,originals)]
        incoming_codes=[sheet_identity(p) for p in patch]
        if targets is None:
            matches={}
            for n,code in enumerate(originals,1):
                aliases=identities[n-1].get('aliases',[]) if identities else []
                for identifier in set([code,*aliases])-{''}:
                    matches[identifier]=n if identifier not in matches else None
            counts=Counter(incoming_codes)
            roots={code.split(' · ')[0] for code in matches}
            complete=all(originals)
            targets=[]
            for code in incoming_codes:
                target=None
                if code and counts[code]==1:
                    if code in matches:
                        target=matches[code]
                    elif complete and code.split(' · ')[0] not in roots:
                        target=0
                targets.append(target)
            mapped=Counter(n for n in targets if n)
            targets=[None if n and mapped[n]>1 else n for n in targets]
            return {'original':originals,'incoming':incoming_codes,'targets':targets}
        if len(targets)!=len(patch) or any(type(n) is not int or not 0<=n<=len(base) for n in targets):
            raise ValueError('请核对每张变更页的对应页码。')
        positive=[n for n in targets if n]
        if len(set(positive))!=len(positive):
            raise ValueError('同一原图页不能被替换两次。')
        operations=[]
        added=0
        for i,n in enumerate(targets):
            if not n:
                added+=1
            operations.append(dict(page=n or len(originals)+added,source_page=i+1,action='replace' if n else 'append',code=incoming_codes[i]))
        # Edit a temporary copy of the unsigned master. Historical controlled PDFs are separate blobs.
        for operation in operations:
            at=operation['page']-1
            source=operation['source_page']-1
            if operation['action']=='replace':
                base.insert_pdf(patch,from_page=source,to_page=source,start_at=at)
                base.delete_page(at+1)
            else:
                base.insert_pdf(patch,from_page=source,to_page=source)
        base.save(output,garbage=3,deflate=True)
        return {'original':originals,'operations':operations}


def mark_page_edition(page,edition):
    # Check the rotated view, then write in PDF coordinates so sheet size and scale are preserved.
    width,height=page.rect.width,page.rect.height
    size=8
    box_width=fitz.get_text_length(edition,fontname='helv',fontsize=size)+8
    display=page.get_displaylist()
    for y in (height-20,6,height-34,20):
        for x in (width-box_width-12,12,(width-box_width)/2):
            box=fitz.Rect(x,y,x+box_width,y+14)
            if not page.rect.contains(box):continue
            pixels=display.get_pixmap(matrix=fitz.Matrix(1,1),clip=box,colorspace=fitz.csGRAY,alpha=False)
            if pixels.width and pixels.height and min(pixels.samples)>=248:
                origin=fitz.Point(x+4,y+10)*page.derotation_matrix
                page.insert_text(origin,edition,fontsize=size,fontname='helv',color=(.2,.2,.2),rotate=page.rotation)
                return


def _mac_tool(*args):
    """Use PDFKit through mac_pdf.swift (only on a Mac without PyMuPDF). The script is compiled once into the cache folder."""
    import subprocess
    script = Path(__file__).resolve().parent / 'mac_pdf.swift'
    cache = Path.home() / 'Library' / 'Caches' / 'EngineeringDesk'
    binary = cache / f'mac_pdf-{int(script.stat().st_mtime)}'
    if not binary.is_file():
        cache.mkdir(parents=True, exist_ok=True)
        built = subprocess.run(['swiftc', '-O', '-o', str(binary), str(script)], capture_output=True)
        if built.returncode != 0:
            binary = None
    command = [str(binary)] if binary else ['swift', str(script)]
    done = subprocess.run([*command, *map(str, args)], capture_output=True)
    if done.returncode != 0:
        raise SystemExit(done.stderr.decode('utf-8', 'replace').strip().splitlines()[-1] if done.stderr else 'PDF 处理失败。')
    print(done.stdout.decode('utf-8').strip().splitlines()[-1])


def _without_pymupdf(argv, command):
    if sys.platform == 'darwin' and command == 'render':
        out = Path(argv[3])
        out.mkdir(parents=True, exist_ok=True)
        for stale in out.glob('page-*.png'):
            stale.unlink()
        return _mac_tool('render', argv[2], argv[3], argv[4] if len(argv) > 4 else 2000)
    if sys.platform == 'darwin' and command == 'info':
        return _mac_tool('info', argv[2])
    if command == 'optimize':
        import shutil
        shutil.copyfile(argv[2], argv[3])
        size = Path(argv[2]).stat().st_size
        return print(json.dumps({"before": size, "after": size}))
    raise SystemExit('这台电脑没有安装 PDF 处理库（PyMuPDF），不能签名、盖章、合并或转换 PDF。请在 Windows 主机上操作。')


def main(argv):
    command = argv[1] if len(argv) > 1 else ""
    if fitz is None:
        return _without_pymupdf(argv, command)
    if command=='page-changes':
        args=argv[4:];identities=None
        if args and args[0]=='--identities':
            identities=json.loads(Path(args[1]).read_text(encoding='utf-8'));args=args[2:]
        targets=json.loads(Path(args[0]).read_text(encoding='utf-8')) if args else None
        print(json.dumps(revise_pages(argv[2],argv[3],targets,args[1] if targets is not None else None,identities)))
    elif command == "seal":
        seal(argv[2], *(argv[3:5] or []))
    elif command == "demo":
        demo(argv[2], *argv[3:5])
    elif command == "render":
        render(argv[2], argv[3], int(argv[4]) if len(argv) > 4 else 2000)
    elif command == "stamp":
        stamp(argv[2], argv[3], argv[4], argv[5], argv[6], argv[7], argv[8])
    elif command in ('department-stamp', 'stamp-preview'):
        from department_stamp.app.security import load_seal
        from department_stamp.app.settings import Settings, resource_root, STAMP_POSITIONS
        from department_stamp.app.stamping import prepare_stamps, stamp_document, apply_position, placements, verify_stamped_pages
        config = (resource_root() / 'config/settings.json').read_bytes()
        settings = Settings.from_dict(json.loads(config))
        if not settings.seal.enabled:
            raise ValueError('当前配置已停用受控章，请在主机核对盖章配置。')
        if command == 'stamp-preview':
            from copy import deepcopy
            with fitz.open(argv[2]) as doc:
                page = doc[int(argv[3]) - 1]
                w, h = page.rect.width, page.rect.height
                layouts = {}
                for name in (*STAMP_POSITIONS, 'custom'):
                    variant = deepcopy(settings)
                    center = apply_position(variant, {'x':.5, 'y':.5} if name == 'custom' else name)
                    try:
                        boxes = placements(page, variant, center)
                    except ValueError:
                        continue  # This layout does not fit this particular sheet.
                    layouts[name] = {part:[r.x0/w, r.y0/h, r.x1/w, r.y1/h] for part,r in boxes.items()}
                scale = min(1500/max(w,h), 2)
                png = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False).tobytes('png')
                print(json.dumps({'layouts':layouts, 'image':base64.b64encode(png).decode('ascii')}))
            return
        position = json.loads(argv[5]) if len(argv) > 5 else 'configured'
        center = apply_position(settings, position)
        seal, label = load_seal()
        stamps = prepare_stamps(settings, seal, label, date.fromisoformat(argv[4]))
        with fitz.open(argv[2]) as doc:
            stamp_document(doc, settings, stamps, center=center)
            if len(argv)>6:
                edition=json.loads(Path(argv[6]).read_text(encoding='utf-8'))
                items=edition.get('pages')
                if items is not None and len(items)!=len(doc):raise ValueError('页版本与签署页数不一致。')
                labels=[items[i]['label'] if items else edition['label'] for i in range(len(doc))]
                for page,version_label in zip(doc,labels):
                    mark_page_edition(page,version_label)
                doc.set_page_labels([dict(startpage=i,prefix=f'{i+1} - {value}',style='') for i,value in enumerate(labels)])
            doc.save(argv[3], garbage=2, deflate=True)
        verified = verify_stamped_pages(argv[2], argv[3], settings, center)
        print(json.dumps(dict(pages=verified, verified_pages=verified, date=stamps.day.isoformat(), seal=stamps.seal_sha256,
                              config=hashlib.sha256(config).hexdigest(), position=position)))
    elif command == "sign":
        sign(argv[2], argv[3], argv[4])
    elif command == "merge":
        merge(argv[2], argv[3:])
    elif command == "optimize":
        optimize(argv[2], argv[3])
    elif command == "split":
        split(argv[2], argv[3], argv[4])
    elif command == "info":
        info(argv[2])
    elif command == 'text-pdf':
        text_pdf(argv[2], argv[3])
    elif command == 'image-pdf':
        image_pdf(argv[2], argv[3])
    else:
        raise SystemExit("用法：pdf_tools.py seal|render|stamp|sign|merge|optimize|split|info ...")


if __name__ == "__main__":
    main(sys.argv)
