from dataclasses import dataclass, field, asdict
from pathlib import Path
import json
import math
import os
import sys


@dataclass
class Position:
    width_mm: float = 40.0
    height_mm: float = 26.0
    x_mm: float = 8.0
    y_mm: float = 8.0
    anchor: str = 'bottom_right'


@dataclass
class SealSettings:
    enabled: bool = True
    opacity: float = 1.0
    position: Position = field(default_factory=Position)


@dataclass
class DateSettings:
    format: str = '%Y.%m.%d'
    font_path: str = ''
    font_size: float = 14.0
    color: str = '#C22C37'
    bold: bool = False
    fit_text: bool = False
    ink_style: str = 'rubber'
    ink_strength: float = 0.65
    font_family: str = 'default'
    padding_x_mm: float = 0.0
    padding_y_mm: float = 0.0
    border: bool = True
    border_width: float = 0.7
    opacity: float = 1.0
    position: Position = field(default_factory=lambda: Position(40, 12, 54, 8))


@dataclass
class Settings:
    seal: SealSettings = field(default_factory=SealSettings)
    date: DateSettings = field(default_factory=DateSettings)
    schema_version: int = 1
    proportional: bool = False
    layout_rotation: int = 0
    layout_version: int = 2

    def validate(self):
        if self.layout_rotation not in (0,90,180,270):
            raise ValueError('图纸定位方向仅支持 0/90/180/270 度')
        if not isinstance(self.proportional,bool):
            raise ValueError('比例定位开关必须为布尔值')
        for part in (self.seal, self.date):
            p = part.position
            values = [p.width_mm, p.height_mm, p.x_mm, p.y_mm, part.opacity]
            if not all(isinstance(x, (int,float)) and math.isfinite(x) for x in values):
                raise ValueError('位置和透明度必须是有限数值')
            if not (1 <= p.width_mm <= 400 and 1 <= p.height_mm <= 400):
                raise ValueError('印章尺寸应在 1–400 mm 之间')
            if min(p.x_mm, p.y_mm) < 0 or max(p.x_mm, p.y_mm) > 2000:
                raise ValueError('边距应在 0–2000 mm 之间')
            if not 0.05 <= part.opacity <= 1:
                raise ValueError('透明度应在 5%–100% 之间')
            if p.anchor not in ('bottom_right','bottom_left','top_right','top_left'):
                raise ValueError('未知定位方式')
        if self.date.format not in ('%Y.%m.%d','%Y-%m-%d','%Y年%m月%d日'):
            raise ValueError('不支持的日期格式')
        if self.date.ink_style not in ('clean', 'rubber', 'reference'):
            raise ValueError('不支持的日期印迹样式')
        if self.date.font_family not in ('default', 'song'):
            raise ValueError('不支持的日期字体风格')
        for value in (self.date.padding_x_mm, self.date.padding_y_mm):
            if not isinstance(value, (int,float)) or not math.isfinite(value) or not 0 <= value <= 100:
                raise ValueError('文字留白应在 0–100 mm 之间')
        if not isinstance(self.date.ink_strength, (int, float)) or not math.isfinite(self.date.ink_strength) or not 0 <= self.date.ink_strength <= 1:
            raise ValueError('仿真印迹强度应在 0%–100% 之间')
        if not (4 <= self.date.font_size <= 120) or not math.isfinite(self.date.font_size):
            raise ValueError('字号应在 4–120 pt 之间')
        if not (0 < self.date.border_width <= 8):
            raise ValueError('边框宽度应在 0–8 pt 之间')

    @classmethod
    def from_dict(cls, data):
        if data.get('schema_version', 1) != 1:
            raise ValueError('不支持的配置版本')
        s, d = dict(data['seal']), dict(data['date'])
        s['position'] = Position(**s['position'])
        d['position'] = Position(**d['position'])
        result = cls(SealSettings(**s), DateSettings(**d), proportional=data.get('proportional',False), layout_rotation=data.get('layout_rotation',0))
        # v1.4: 固定毫米尺寸；只缩小旧版已知的 60×19 mm 样图默认日期章。
        result.proportional = False
        if data.get('layout_version',1) < 2:
            p = result.date.position
            if result.date.ink_style == 'reference' and abs(p.width_mm-60)<.01 and abs(p.height_mm-19)<.01:
                p.x_mm += 9
                p.y_mm += 2.85
                p.width_mm,p.height_mm = 42,13.3
                result.date.padding_x_mm *= .7
                result.date.padding_y_mm *= .7
                result.date.border_width *= .7
        result.validate()
        return result

    def save(self, path):
        self.validate()
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        temp = path.with_suffix('.json.tmp')
        temp.write_text(json.dumps(asdict(self), ensure_ascii=False, indent=2), encoding='utf-8')
        os.replace(temp, path)

    @classmethod
    def load(cls, path):
        path = Path(path)
        return cls.from_dict(json.loads(path.read_text(encoding='utf-8-sig'))) if path.exists() else reference_settings()


def resource_root():
    return Path(getattr(sys, '_MEIPASS', Path(__file__).resolve().parent.parent))


def default_data_root():
    if getattr(sys, 'frozen', False):
        return Path(os.environ.get('LOCALAPPDATA', str(Path.home()))) / 'DepartmentPDFStamp'
    return Path(__file__).resolve().parent.parent


def reference_settings():
    """依据用户 2026-11-10 扫描对照测量的 A3 横向等效布局。"""
    s = Settings()
    s.proportional = False
    s.seal.position = Position(40, 13.3, 50, 84, 'bottom_right')
    s.seal.opacity = .85
    s.date = sample_date_settings()
    return s


def sample_date_settings():
    """用户矩形日期章样图：动态宋体日期、原样例边框质感。"""
    d = DateSettings()
    d.position = Position(42, 13.3, 49, 100.3, 'bottom_right')
    d.format = '%Y年%m月%d日'
    d.font_size = 24
    d.font_family = 'song'
    d.bold = True
    d.fit_text = True
    d.padding_x_mm = 2.24
    d.padding_y_mm = 3.5
    d.border = True
    d.border_width = 1.4
    d.color = '#EC292E'
    d.opacity = 1.0
    d.ink_style = 'reference'
    d.ink_strength = .85
    return d


STAMP_POSITIONS = {'configured':'部门默认位置', 'top_left':'左上角', 'top_right':'右上角',
                   'bottom_left':'左下角', 'bottom_right':'右下角'}


def position_label(position):
    if isinstance(position, str) and position in STAMP_POSITIONS:
        return STAMP_POSITIONS[position]
    if isinstance(position, dict) and set(position) == {'x', 'y'} and all(
        type(n) in (float, int) and 0 <= n <= 1 for n in position.values()
    ):
        return f"图上选点（距左 {position['x']:.2%}，距上 {position['y']:.2%}）"
    raise ValueError('请选择有效的盖章位置。')


def choose_stamp_corner(settings, corner):
    """将双章作为一组定位，保持日期在上、受控章在下、尺寸不变。"""
    if corner not in ('bottom_right','bottom_left','top_right','top_left'):
        raise ValueError('未知盖章位置')
    date,seal = settings.date.position,settings.seal.position
    parts = [date,seal] if settings.seal.enabled else [date]
    margin_x = min(p.x_mm for p in parts)
    margin_y = min(p.y_mm for p in parts)
    width = max(p.width_mm for p in parts)
    for p in parts:
        p.anchor = corner
        p.x_mm = margin_x + (width-p.width_mm)/2
    if settings.seal.enabled:
        if corner.startswith('top'):
            date.y_mm = margin_y
            seal.y_mm = margin_y + date.height_mm + 3
        else:
            seal.y_mm = margin_y
            date.y_mm = margin_y + seal.height_mm + 3
    else:
        date.y_mm = margin_y
    settings.proportional = False
