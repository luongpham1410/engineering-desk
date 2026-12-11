"""仅将两个小型透明图片叠加到原 PDF，原有页面内容保持矢量。"""
from dataclasses import dataclass
from datetime import date
from io import BytesIO
from pathlib import Path
import hashlib
import os
import random
import pymupdf as fitz
from PIL import Image, ImageDraw, ImageFont, ImageColor, ImageChops, ImageFilter
from .pdf_io import MM, check_document
from .settings import Settings, Position, resource_root, choose_stamp_corner, position_label

STAMP_DPI = 600


def font_candidates():
    fonts = Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Fonts'
    return [fonts / 'msyh.ttc', fonts / 'simhei.ttf', fonts / 'simsun.ttc',
            Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')]


def resolve_font(value='', bold=False):
    if value:
        path = Path(value)
        if not path.is_file() or path.suffix.lower() not in ('.ttf','.ttc','.otf'):
            raise ValueError('日期字体不存在或不是 TTF/TTC/OTF 字体文件')
        return path
    candidates = font_candidates()
    if bold:
        candidates.insert(0, Path(os.environ.get('WINDIR','C:/Windows'))/'Fonts/msyhbd.ttc')
    for path in candidates:
        if path.is_file():
            return path
    raise ValueError('未找到可用字体，请在配置区选择字体文件')


def png_bytes(image):
    stream = BytesIO()
    image.save(stream, format='PNG')
    return stream.getvalue()


def seal_image(raw: bytes, opacity: float):
    with Image.open(BytesIO(raw)) as im:
        if im.format != 'PNG':
            raise ValueError('授权素材必须为 PNG 格式')
        if im.width * im.height > 40_000_000:
            raise ValueError('印章素材过大，请使用不超过 4000 万像素的 PNG')
        image = im.convert('RGBA')
    image.putalpha(image.getchannel('A').point(lambda a: round(a * opacity)))
    if image.getchannel('A').getextrema()[1] == 0:
        raise ValueError('印章图片完全透明，无法盖章')
    return png_bytes(image)


def rubber_ink(image, text, strength):
    """只减弱原笔画的透明度，模拟印泥压力、纸纤维与细小缺墨。

    固定种子使同日、同尺寸的预览和批量输出完全一致；不改变日期内容，
    不向空白区添墨，不模糊整幅图，也不处理用户提供的受控章。
    """
    if strength == 0:
        return image
    w, h = image.size
    seed = hashlib.sha256(f'rubber-v1|{text}|{w}|{h}'.encode('utf-8')).digest()
    rng = random.Random(seed)
    pixels_mm = STAMP_DPI / 25.4

    def field(cell_mm, low, high):
        size = (max(2, round(w / (cell_mm * pixels_mm))),
                max(2, round(h / (cell_mm * pixels_mm))))
        small = Image.frombytes('L', size, bytes(rng.randint(low, high) for _ in range(size[0] * size[1])))
        return small.resize((w, h), Image.Resampling.BICUBIC)

    # 厘米以下的按压深浅，与较细的印泥聚集分别建模。
    pressure = field(2.8, 155, 255)
    mottling = field(.55, 175, 255)
    texture = ImageChops.multiply(pressure, mottling)
    pores = Image.new('L', (w, h), 255)
    draw = ImageDraw.Draw(pores)
    for _ in range(max(1, round(w * h / 680))):
        x, y = rng.randrange(w), rng.randrange(h)
        rx = rng.uniform(.018, .055) * pixels_mm
        ry = rx * rng.uniform(.6, 2.8)
        draw.polygon([(x-rx,y), (x-rx*.3,y-ry), (x+rx*.5,y-ry*.4),
                      (x+rx,y+ry*.2), (x,y+ry)], fill=rng.randrange(25, 145))
    # 少量细长纸纤维造成的缺墨，避免规则圆点形成装饰颗粒的观感。
    for _ in range(max(1, round(w * h / 2400))):
        x, y = rng.randrange(w), rng.randrange(h)
        draw.line((x,y,x+rng.uniform(-.18,.18)*pixels_mm,y+rng.uniform(.05,.24)*pixels_mm),
                  fill=rng.randrange(90,180), width=1)
    pores = pores.filter(ImageFilter.GaussianBlur(.35))
    texture = ImageChops.multiply(texture, pores)
    alpha = image.getchannel('A')
    edge = ImageChops.subtract(alpha, alpha.filter(ImageFilter.MinFilter(3)))
    roughness = ImageChops.multiply(edge, field(.10, 20, 230))
    texture = ImageChops.subtract(texture, roughness)
    # 强度只控制缺墨，不使透明区域变白或使墨迹超过用户设定的不透明度。
    texture = Image.blend(Image.new('L', image.size, 255), texture, strength)
    result = image.copy()
    result.putalpha(ImageChops.multiply(alpha, texture))
    return result


def date_image(settings, day: date):
    scale = STAMP_DPI / 72
    p = settings.position
    w, h = round(p.width_mm * MM * scale), round(p.height_mm * MM * scale)
    if w * h > 24_000_000:
        raise ValueError('日期章尺寸过大，请缩小尺寸')
    image = Image.new('RGBA', (w,h), (0,0,0,0))
    draw = ImageDraw.Draw(image)
    font_path = settings.font_path
    if not font_path and settings.font_family == 'song':
        font_path = str(Path(os.environ.get('WINDIR', 'C:/Windows'))/'Fonts/simsun.ttc')
    font = ImageFont.truetype(str(resolve_font(font_path,settings.bold)), round(settings.font_size * scale))
    text = day.strftime(settings.format)
    missing = bytes(font.getmask('\uffff'))
    if any(bytes(font.getmask(ch)) == missing for ch in text if ord(ch) > 127):
        raise ValueError('所选字体缺少中文日期字形，请选择微软雅黑或宋体')
    stroke = max(1,round(font.size*.012)) if settings.font_family == 'song' and settings.bold else 0
    box = draw.textbbox((0,0), text, font=font, stroke_width=stroke)
    tw, th = box[2]-box[0], box[3]-box[1]
    padding = max(round(2 * scale), round(settings.border_width * scale) + 2)
    px = max(padding, round(settings.padding_x_mm * STAMP_DPI / 25.4))
    py = max(padding, round(settings.padding_y_mm * STAMP_DPI / 25.4))
    if min(w-2*px, h-2*py) < 2:
        raise ValueError('日期文字留白过大，请减小留白或增大日期章尺寸')
    if not settings.fit_text and (tw > w-2*px or th > h-2*py):
        raise ValueError('日期文字放不下：请减小字号或增大日期章尺寸')
    color = ImageColor.getrgb(settings.color) + (round(255*settings.opacity),)
    if settings.fit_text:
        ink = Image.new('RGBA',(tw,th),(0,0,0,0))
        ImageDraw.Draw(ink).text((-box[0],-box[1]),text,font=font,fill=color,stroke_width=stroke,stroke_fill=color)
        ink = ink.resize((w-2*px,h-2*py),Image.Resampling.LANCZOS)
        image.alpha_composite(ink,(px,py))
    else:
        draw.text(((w-tw)/2-box[0], (h-th)/2-box[1]), text, font=font, fill=color,stroke_width=stroke,stroke_fill=color)
    if settings.ink_style == 'reference' and settings.ink_strength > 0:
        image = reference_ink(image, text, settings.ink_strength)
    if settings.border and settings.ink_style == 'reference' and settings.ink_strength > 0:
        image.alpha_composite(reference_frame((w,h), color, settings.border_width, settings.ink_strength))
    elif settings.border:
        draw = ImageDraw.Draw(image)
        line = max(1, round(settings.border_width*scale))
        inset = max(1,line)
        draw.rectangle((inset,inset,w-inset-1,h-inset-1), outline=color, width=line)
    if settings.ink_style == 'rubber':
        image = rubber_ink(image, text, settings.ink_strength)
    return png_bytes(image), text


def reference_ink(image, text, strength):
    """浓红印泥的簇状缺墨，避免整字淡化成粉红色。"""
    if strength == 0:
        return image
    w,h = image.size
    rng = random.Random(hashlib.sha256(f'boxed-v1|{text}|{w}|{h}'.encode()).digest())
    size = (max(2,round(w/2.6)),max(2,round(h/2.6)))
    noise = Image.frombytes('L',size,bytes(rng.randrange(256) for _ in range(size[0]*size[1])))
    noise = noise.resize((w,h),Image.Resampling.BICUBIC)
    threshold = 85*strength
    mask = noise.point(lambda v: 0 if v<threshold else (round(110+(v-threshold)*5) if v<threshold+26 else 255))
    alpha = image.getchannel('A')
    edge = ImageChops.subtract(alpha,alpha.filter(ImageFilter.MinFilter(3)))
    mask = ImageChops.subtract(mask,ImageChops.multiply(edge,noise).point(lambda v:round(v*strength*.65)))
    result = image.copy()
    result.putalpha(ImageChops.multiply(alpha,mask))
    return result


def reference_frame(size, color, border_width, strength):
    """九宫格缩放样图的空白边框，不包含样图中的日期文字。"""
    with Image.open(resource_root()/'stamps/date_reference_frame.png') as source:
        mask = source.getchannel('A')
    if strength < 1:
        mask = Image.blend(mask.filter(ImageFilter.MaxFilter(3)),mask,strength)
    sw,sh = mask.size
    w,h = size
    corner = min(round(border_width*STAMP_DPI/72*2.8),w//3,h//3)
    corner = max(1,corner)
    sx,sy = [0,20,sw-20,sw],[0,20,sh-20,sh]
    dx,dy = [0,corner,w-corner,w],[0,corner,h-corner,h]
    target = Image.new('L',size,0)
    for row in range(3):
        for col in range(3):
            if row==1 and col==1:
                continue
            tile = mask.crop((sx[col],sy[row],sx[col+1],sy[row+1]))
            target.paste(tile.resize((dx[col+1]-dx[col],dy[row+1]-dy[row]),Image.Resampling.LANCZOS),(dx[col],dy[row]))
    result = Image.new('RGBA',size,color[:3]+(0,))
    result.putalpha(target.point(lambda v:round(v*color[3]/255)))
    return result


def visible_rect(page, p: Position):
    bounds = page.rect
    w, h, x, y = p.width_mm*MM, p.height_mm*MM, p.x_mm*MM, p.y_mm*MM
    left = bounds.width - x - w if p.anchor.endswith('right') else x
    top = bounds.height - y - h if p.anchor.startswith('bottom') else y
    rect = fitz.Rect(left,top,left+w,top+h)
    if not bounds.contains(rect):
        raise ValueError(f'第 {page.number+1} 页印章超出可视边界（{bounds.width/MM:.1f}×{bounds.height/MM:.1f} mm）')
    return rect


@dataclass(frozen=True)
class PreparedStamps:
    seal: bytes | None
    date: bytes
    date_text: str
    seal_sha256: str
    seal_label: str
    day: date


def prepare_stamps(settings: Settings, seal_raw: bytes | None, seal_label: str, day=None):
    settings.validate()
    # 调用方在开始批次时只调用一次；没有操作员可编辑的历史日期入口。
    day = date.today() if day is None else day
    stamp = None
    digest = ''
    if settings.seal.enabled:
        if seal_raw is None:
            raise ValueError('未配置可控章素材')
        stamp = seal_image(seal_raw, settings.seal.opacity)
        digest = hashlib.sha256(seal_raw).hexdigest()
    dt, text = date_image(settings.date, day)
    return PreparedStamps(stamp, dt, text, digest, seal_label, day)


def _frame_placements(page, settings):
    import copy
    def position(part):
        p = copy.copy(part.position)
        if settings.proportional:
            sx,sy = page.rect.width/(420*MM),page.rect.height/(297*MM)
            p.width_mm *= min(sx,sy)
            p.height_mm *= min(sx,sy)
            p.x_mm *= sx
            p.y_mm *= sy
        return p
    result = {'date': visible_rect(page, position(settings.date))}
    if settings.seal.enabled:
        result['seal'] = visible_rect(page, position(settings.seal))
        if result['date'].intersects(result['seal']):
            raise ValueError(f'第 {page.number+1} 页两个印章重叠，请调整边距')
    return result



def apply_position(settings, position):
    """Prepare one request-local layout; a custom center is in visible page coordinates."""
    position_label(position)
    if isinstance(position, dict):
        for part in (settings.date, settings.seal):
            part.position.x_mm = part.position.y_mm = 0
        choose_stamp_corner(settings, 'top_left')
        return position
    if position != 'configured':
        choose_stamp_corner(settings, position)
    return None


def placements(page, settings, center=None):
    """返回原始可视页面坐标，不改写页面旋转元数据。"""
    rotation=page.rotation
    original_matrix=page.rotation_matrix
    try:
        page.set_rotation((rotation+settings.layout_rotation)%360)
        rects=_frame_placements(page,settings)
        inverse=page.derotation_matrix
        visible = {name:rect*inverse*original_matrix for name,rect in rects.items()}
    finally:
        page.set_rotation(rotation)
    if center is not None:
        group = visible['date'] | visible['seal']
        dx = page.rect.width * center['x'] - (group.x0 + group.x1) / 2
        dy = page.rect.height * center['y'] - (group.y0 + group.y1) / 2
        visible = {name:rect + (dx,dy,dx,dy) for name,rect in visible.items()}
        if not all(page.rect.contains(rect) for rect in visible.values()):
            raise ValueError(f'第 {page.number+1} 页的双章超出图纸边缘，请向页内移动盖章位置。')
    return visible


def stamp_page(page, settings: Settings, stamps: PreparedStamps, center=None):
    rects = placements(page, settings, center)
    rotation = page.rotation
    derotation = page.derotation_matrix
    # PyMuPDF 在旋转且裁剪的页面上使用不同的 transformation_matrix。
    # 插入期间临时恢复 0 度，使 CropBox / MediaBox 偏移转换正确，再还原元数据。
    page.set_rotation(0)
    try:
        for name, rectangle in rects.items():
            target = rectangle * derotation
            page.insert_image(target, stream=getattr(stamps,name), rotate=(rotation+settings.layout_rotation)%360,
                              keep_proportion=False, overlay=True)
    finally:
        page.set_rotation(rotation)
    return rects


def stamp_document(doc, settings, stamps, checkpoint=None, progress=None, *, center=None):
    check_document(doc)
    for page in doc:
        placements(page, settings, center)
    for page in doc:
        if checkpoint:
            checkpoint()
        stamp_page(page, settings, stamps, center)
        if progress:
            progress(page.number + 1, doc.page_count)


def verify_stamped_pages(source, target, settings, center=None):
    """Check both visible impressions on the serialized output before releasing it."""
    labels = {'date': '日期章', 'seal': '受控章'}
    with fitz.open(source) as original, fitz.open(target) as output:
        if len(original) != len(output) or not len(output):
            raise ValueError('盖章输出页数与审签文件不一致')
        for n, page in enumerate(output):
            before = original[n]
            if page.rect != before.rect or page.rotation != before.rotation:
                raise ValueError(f'第 {n+1} 页输出图幅与审签文件不一致')
            boxes = placements(before, settings, center)
            for part, rect in boxes.items():
                # Compare the same visible area in both files, including opaque annotations.
                scale = min(2, 768 / max(rect.width, rect.height))
                matrix = fitz.Matrix(scale, scale)
                pixels = []
                for sheet in (before, page):
                    pix = sheet.get_pixmap(matrix=matrix, clip=rect, colorspace=fitz.csRGB, alpha=False)
                    pixels.append(Image.frombytes('RGB', (pix.width, pix.height), pix.samples))
                diff = ImageChops.difference(*pixels).convert('L')
                if sum(diff.histogram()[4:]) < 8:
                    raise ValueError(f'第 {n+1} 页所选位置未检出可见的{labels[part]}，请检查图层或更换盖章位置')
        return len(output)


def preview_png(path, page_number, settings, stamps, max_pixels=1400):
    with fitz.open(path) as doc:
        # 与导出使用相同叠加路径；只在内存修改预览。
        page = doc[page_number]
        stamp_page(page, settings, stamps)
        page.set_rotation((page.rotation+settings.layout_rotation)%360)
        scale = min(2.0, max_pixels / max(page.rect.width, page.rect.height))
        return page.get_pixmap(matrix=fitz.Matrix(scale,scale), alpha=False).tobytes('png')
