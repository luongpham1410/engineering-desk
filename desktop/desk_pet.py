"""桌宠「安全帽小鸭」· 原生透明桌宠

为什么不用 WebView 窗口：WebView2 一旦做成逐像素透明（分层窗口 + 色键），整块窗口都会
点击穿透（见 .workbuddy/memory/2026-11-20.md）。Tk 是用 GDI 画的，配合
`-transparentcolor` 色键：色键像素完全透明且点击穿透，小鸭身上的像素正常可点、可拖。
所以小鸭直接「站」在任务栏上，没有卡片底板。

形象全部由代码画成像素画（不依赖图片素材）：
  - 待机呼吸、眨眼、东张西望；随机溜达、坐下、跳舞、自言自语；久不理它会睡着（Zzz）
  - 单击：展开 / 收起待办面板；双击：跳舞；摸它（鼠标在身上来回蹭）：冒爱心
  - 拖起来会扑腾翅膀，松手掉回任务栏
  - 右键菜单：待办、打开协同台、跳舞、说句话、睡觉、溜达开关、专注 25 分钟、喝水提醒、收起
  - 新待办：头顶「!」连跳几下 → 自动弹出待办面板（新条目置顶标「新」）+ 托盘通知

线程模型：Tk 在自己的线程里跑 mainloop；外壳通过 feed()/set_visible()/say() 等方法投递到
队列，由 Tk 线程每一帧取出执行，所以这些方法可以从任意线程调用。

本地预览（不需要外壳）：
  python desk_pet.py --sheet out.png   导出全部姿态的像素图
  python desk_pet.py --demo            用假数据开一只小鸭（Ctrl+C 退出）
"""
from __future__ import annotations

import json
import math
import queue
import random
import sys
import threading
import time
from datetime import datetime

try:
    import tkinter as tk
    import tkinter.font as tkfont
except ImportError:          # 只导出像素图时不需要 Tk
    tk = None
    tkfont = None

# ------------------------------------------------------------------ 像素画
KEY = '#ff00fe'          # 色键：Windows 上这个颜色完全透明 + 点击穿透，画面里别用到它
GW, GH = 40, 40          # 小鸭画布（格），放大 scale 倍显示

C = {
    'line': '#4a3212',   # 描边（深咖）
    'body': '#ffd43b',
    'shade': '#f0b400',
    'light': '#fff3b0',
    'beak': '#ff8c1a',
    'beak2': '#d9650b',
    'eye': '#24180a',
    'white': '#ffffff',
    'cheek': '#ff9eaa',
    'hat': '#2f6fe0',    # 安全帽：协同台主色系的蓝
    'hat2': '#1c4fb8',
    'stripe': '#e8eef9',
    'cup': '#f4f7fb',
    'tea': '#8fd3ff',
    'print': '#2f6fe0',  # 蓝图
    'print2': '#1c4fb8',
    'wood': '#c98a4b',   # 浴桶
    'wood2': '#a86b34',
    'water': '#8fd3ff',
    'mline': '#121a33',  # 工程机甲·英雄型
    'hblue': '#2f6fe0',
    'hblue2': '#1f4fb5',
    'hblue3': '#6f9cff',
    'hnavy': '#152a5c',
    'hnavy2': '#22407f',
    'myellow': '#ffc83d',
    'myellow2': '#e0a21a',
    'msteel2': '#8b97aa',
    'mvisor': '#14324a',
    'mglow': '#5ef2ff',
    'mdim': '#3b6b80',
    'mred': '#ff3b30',
    'mlaser': '#7df9ff',
    'hglow2': '#b8fbff',
    'sred': '#e63946',
    'sred2': '#a4161a',
    'sred3': '#ff8a93',
    'mdark': '#3a4657',  # 挖掘机履带
    'mbody': '#8b97aa',
    'mbody2': '#4a5568',
    'yuzu': '#ffb703',
}


class Grid:
    """一张低分辨率的像素画布；None 表示透明。坐标里 x+0.5 是像素中心。"""

    def __init__(self, w: int = GW, h: int = GH):
        self.w, self.h = w, h
        self.px = [[None] * w for _ in range(h)]

    def set(self, x, y, color):
        x, y = int(x), int(y)
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[y][x] = color

    def ellipse(self, cx, cy, rx, ry, color, grow=0.0, max_y=None, min_y=None):
        rx, ry = rx + grow, ry + grow
        if rx <= 0 or ry <= 0:
            return
        for y in range(int(cy - ry - 1), int(cy + ry + 2)):
            if max_y is not None and y > max_y:
                continue
            if min_y is not None and y < min_y:
                continue
            for x in range(int(cx - rx - 1), int(cx + rx + 2)):
                dx = (x + 0.5 - cx) / rx
                dy = (y + 0.5 - cy) / ry
                if dx * dx + dy * dy <= 1.0:
                    self.set(x, y, color)

    def ring(self, cx, cy, rx, ry, color, max_y=None):
        inner = Grid(self.w, self.h)
        inner.ellipse(cx, cy, rx - 1, ry - 1, 1)
        outer = Grid(self.w, self.h)
        outer.ellipse(cx, cy, rx, ry, 1, max_y=max_y)
        for y in range(self.h):
            for x in range(self.w):
                if outer.px[y][x] and not inner.px[y][x]:
                    self.px[y][x] = color

    def rect(self, x0, y0, x1, y1, color):
        for y in range(int(y0), int(y1) + 1):
            for x in range(int(x0), int(x1) + 1):
                self.set(x, y, color)


def _feet(kind, cx, by):
    if kind == 'tuck':
        return []
    if kind == 'dangle':
        return [(cx - 3.5, 37.5 + by, 1.4, 2.2), (cx + 3.5, 37.5 + by, 1.4, 2.2)]
    left = (cx - 4, 37, 2.6, 1.3)
    right = (cx + 4, 37, 2.6, 1.3)
    if kind == 'stepL':
        left = (cx - 4.5, 35.8, 2.4, 1.2)
    elif kind == 'stepR':
        right = (cx + 4.5, 35.8, 2.4, 1.2)
    return [left, right]


def _wings(kind, cx, cy):
    down_l, down_r = (cx - 10.5, cy + 1, 2.4, 4.2), (cx + 10.5, cy + 1, 2.4, 4.2)
    up_l, up_r = (cx - 12, cy - 5, 2.3, 4.0), (cx + 12, cy - 5, 2.3, 4.0)
    out_l, out_r = (cx - 11.5, cy - 1, 2.6, 3.6), (cx + 11.5, cy - 1, 2.6, 3.6)
    hold_r = (cx + 8, cy - 1, 3.2, 2.4)
    return {
        'down': [down_l, down_r],
        'up': [up_l, up_r],
        'out': [out_l, out_r],
        'leftup': [up_l, down_r],
        'rightup': [down_l, up_r],
        'hold': [down_l, hold_r],
    }.get(kind, [down_l, down_r])


def _eyes(g, kind, hx, hy, look):
    e, w = C['eye'], C['white']
    for x0 in (hx - 5 + look, hx + 3 + look):
        y0 = hy - 1
        if kind == 'blink':
            g.rect(x0, y0 + 2, x0 + 1, y0 + 2, e)
        elif kind == 'happy':          # ^ ^
            for x, y in ((x0 - 1, y0 + 1), (x0, y0), (x0 + 1, y0), (x0 + 2, y0 + 1)):
                g.set(x, y, e)
        elif kind == 'closed':         # 睡着：向下弯
            for x, y in ((x0 - 1, y0 + 1), (x0, y0 + 2), (x0 + 1, y0 + 2), (x0 + 2, y0 + 1)):
                g.set(x, y, e)
        elif kind == 'wide':
            g.rect(x0, y0 - 1, x0 + 1, y0 + 2, e)
            g.set(x0 + 1, y0 - 1, w)
        elif kind == 'down':           # 低头看东西
            g.rect(x0, y0 + 1, x0 + 1, y0 + 2, e)
        else:
            g.rect(x0, y0, x0 + 1, y0 + 2, e)
            g.set(x0 + 1, y0, w)
            if kind == 'worried':
                left = x0 < hx
                g.set(x0 + (1 if left else 0), y0 - 3, e)
                g.set(x0 + (0 if left else 1), y0 - 2, e)


def _beak(g, kind, hx, hy):
    b, b2 = C['beak'], C['beak2']
    g.rect(hx - 2, hy + 2, hx + 1, hy + 2, b)
    g.rect(hx - 3, hy + 3, hx + 2, hy + 3, b)
    if kind == 'open':
        g.rect(hx - 2, hy + 4, hx + 1, hy + 4, C['eye'])
        g.rect(hx - 2, hy + 5, hx + 1, hy + 5, b2)
    else:
        g.rect(hx - 2, hy + 4, hx + 1, hy + 4, b2)


def _hat(g, hx, top, outline):
    """安全帽：top 是帽檐所在行。"""
    if outline:
        g.ellipse(hx, top, 8, 6, C['line'], grow=1, max_y=top)
        g.rect(hx - 11.5, top - 1, hx + 10.5, top + 2, C['line'])
        return
    g.ellipse(hx, top, 8, 6, C['hat'], max_y=top)
    g.rect(hx - 10.5, top, hx + 9.5, top + 1, C['hat2'])
    g.rect(hx - 1, top - 6, hx, top - 1, C['stripe'])
    g.set(hx - 5, top - 4, C['stripe'])
    g.set(hx - 4, top - 5, C['stripe'])


def _paper(g, x0, y0, x1, y1):
    """一卷摊开的蓝图：蓝底白线。"""
    g.rect(x0 - 1, y0 - 1, x1 + 1, y1 + 1, C['line'])
    g.rect(x0, y0, x1, y1, C['print'])
    for x in range(int(x0) + 1, int(x1), 3):
        g.set(x, y0 + 1, C['stripe'])
    g.rect(x0 + 1, y1 - 1, x1 - 1, y1 - 1, C['stripe'])
    g.rect(x0, y0, x0, y1, C['print2'])
    g.rect(x1, y0, x1, y1, C['print2'])


def _tub(g, x0, x1, top):
    """木头小浴桶 + 一层热水。"""
    g.rect(x0 - 1, top - 1, x1 + 1, GH - 2, C['line'])
    g.rect(x0, top + 2, x1, GH - 3, C['wood'])
    for x in range(int(x0) + 3, int(x1), 4):
        g.rect(x, top + 2, x, GH - 3, C['wood2'])
    g.rect(x0, top + 4, x1, top + 4, C['line'])
    g.rect(x0, top, x1, top + 1, C['water'])
    g.set(x0 + 2, top, C['white'])
    g.set(x1 - 3, top, C['white'])


def render_duck(pose: dict) -> Grid:
    """按姿态参数画一帧小鸭（正面）。"""
    g = Grid()
    L = C['line']
    bx, by, sq = pose.get('bx', 0), pose.get('by', 0), pose.get('sq', 0)
    tilt, look, nod = pose.get('tilt', 0), pose.get('look', 0), pose.get('nod', 0)
    cx = 20 + bx
    bcx, bcy = cx, 28 + by
    brx, bry = 11 + sq * 0.6, 8 - sq * 0.8
    hx, hy = cx + tilt, 15 + by + (1 if sq > 0 else -1 if sq < 0 else 0) + nod
    hat_top = hy - 6 + pose.get('hat', 0)
    prop = pose.get('prop')
    feet = _feet('tuck' if prop == 'tub' else pose.get('feet', 'stand'), cx, by)
    wings = _wings(pose.get('wings', 'down'), bcx, bcy)

    # 描边：身体、头、脚一起描，内部接缝会被填色盖掉
    for f in feet:
        g.ellipse(*f, L, grow=1)
    g.ellipse(bcx, bcy, brx, bry, L, grow=1)
    g.ellipse(hx, hy, 9.5, 9, L, grow=1)
    _hat(g, hx, hat_top, outline=True)

    for f in feet:
        g.ellipse(*f, C['beak'])
    g.ellipse(bcx, bcy, brx, bry, C['shade'])
    g.ellipse(bcx, bcy - 1.2, brx - 0.6, bry - 1.2, C['body'])
    g.ellipse(bcx, bcy + 1, brx * 0.45, bry * 0.5, C['light'])
    g.ellipse(hx, hy, 9.5, 9, C['body'])
    g.ellipse(hx, hy + 6.5, 6, 2.2, C['body'])
    g.set(hx - 6, hy - 2, C['light'])
    g.set(hx - 7, hy - 1, C['light'])
    _hat(g, hx, hat_top, outline=False)

    if prop == 'cup':                     # 杯子在翅膀后面
        g.rect(cx + 8, bcy - 6, cx + 14, bcy, L)
        g.rect(cx + 15, bcy - 5, cx + 16, bcy - 2, L)
        g.rect(cx + 9, bcy - 5, cx + 13, bcy - 1, C['cup'])
        g.rect(cx + 9, bcy - 5, cx + 13, bcy - 4, C['tea'])
        g.set(cx + 15, bcy - 4, C['cup'])
        g.set(cx + 15, bcy - 3, C['cup'])

    for w in wings:                       # 翅膀在身体前面，单独描边
        g.ellipse(*w, L, grow=1)
    for wx, wy, wrx, wry in wings:
        g.ellipse(wx, wy, wrx, wry, C['shade'])
        g.ellipse(wx, wy - 0.6, wrx - 0.7, wry - 1.0, C['body'])

    if prop == 'paper':                   # 捧着图纸看
        _paper(g, cx - 8, bcy - 2, cx + 7, bcy + 2)
    if prop == 'tub':                     # 泡澡
        _tub(g, cx - 13, cx + 12, 31)

    _eyes(g, pose.get('eyes', 'open'), hx, hy, look)
    _beak(g, pose.get('beak', 'closed'), hx, hy)
    if pose.get('eyes') != 'closed' or pose.get('cheeks'):
        for x in (hx - 8, hx - 7, hx + 6, hx + 7):
            g.set(x, hy + 2, C['cheek'])

    if prop == 'phones':                  # 专注模式：耳机
        g.ring(hx, hy - 2, 11, 12.5, L, max_y=hy - 3)
        for sx in (hx - 10.5, hx + 10.5):
            g.ellipse(sx, hy + 0.5, 1.8, 3, L, grow=1)
            g.ellipse(sx, hy + 0.5, 1.8, 3, C['hat2'])
    return g


def _line(g, x0, y0, x1, y1, color, r=0):
    """粗线：沿线段每个点画 (2r+1)² 的方块（四舍五入用 floor(v+0.5)，和 JS 版一致）。"""
    n = max(abs(x1 - x0), abs(y1 - y0), 1)
    for i in range(int(n) + 1):
        x = math.floor(x0 + (x1 - x0) * i / n + 0.5)
        y = math.floor(y0 + (y1 - y0) * i / n + 0.5)
        g.rect(x - r, y - r, x + r, y + r, color)


def _rows(g, rows, color, outline=None, mirror=None):
    """按行画一块形状 rows=[(y, x0, x1)...]；outline 时先描一圈；mirror=cx 时同时画左右对称的另一块。"""
    shapes = [rows]
    if mirror is not None:
        shapes.append([(y, 2 * mirror - 1 - x1, 2 * mirror - 1 - x0) for y, x0, x1 in rows])
    for shape in shapes:
        if outline:
            for y, x0, x1 in shape:
                g.rect(x0 - 1, y - 1, x1 + 1, y + 1, outline)
    for shape in shapes:
        for y, x0, x1 in shape:
            g.rect(x0, y, x1, y, color)


def _hazard(g, x0, y0, x1, y1):
    """黄黑相间的警示斜条纹。"""
    for y in range(int(y0), int(y1) + 1):
        for x in range(int(x0), int(x1) + 1):
            g.set(x, y, C['myellow'] if ((x + y) // 2) % 2 == 0 else C['mline'])


# ======================= 工程机甲·英雄型（原创设计：蓝色战衣 + 安全黄护甲；睡觉时变挖掘机） =======================
def _render_excavator(pose: dict) -> Grid:
    """机甲睡觉时变成的小挖掘机（侧面朝右）。"""
    g = Grid()
    L = C['mline']
    o = 1 if pose.get('sq', 0) > 0 else 0
    awake = pose.get('eyes', 'closed') != 'closed'
    g.rect(4, 32, 28, 38, L)
    g.rect(5, 33, 27, 37, C['mdark'])
    g.rect(5, 33, 27, 33, C['mbody2'])
    for x in (7, 11, 15, 19, 23):
        g.rect(x, 35, x + 1, 36, C['mbody'])
    for x in range(5, 28, 2):
        g.set(x, 37, L)
    g.rect(3, 25 + o, 9, 32, L)
    g.rect(6, 24 + o, 26, 32, L)
    g.rect(4, 26 + o, 8, 31, C['mdark'])
    g.rect(7, 25 + o, 25, 31, C['myellow'])
    g.rect(7, 25 + o, 25, 25 + o, C['light'])
    _hazard(g, 9, 30, 25, 31)
    for x in (10, 12, 14):
        g.rect(x, 27 + o, x, 28 + o, C['myellow2'])
    _line(g, 24, 23 + o, 31, 12 + o, L, 1)
    _line(g, 31, 12 + o, 34, 26 + o, L, 1)
    g.rect(31, 26 + o, 37, 33, L)
    _line(g, 24, 23 + o, 31, 12 + o, C['myellow'], 0)
    _line(g, 31, 12 + o, 34, 26 + o, C['myellow'], 0)
    g.rect(32, 27 + o, 36, 32, C['mdark'])
    g.rect(32, 27 + o, 36, 27 + o, C['myellow2'])
    for x in (32, 34, 36):
        g.set(x, 33, C['mbody'])
    g.set(31, 12 + o, C['mbody'])
    g.set(24, 23 + o, C['mbody'])
    g.rect(18, 12 + o, 21, 15 + o, L)
    g.rect(19, 13 + o, 20, 15 + o, C['myellow'])
    g.rect(15, 15 + o, 24, 25 + o, L)
    g.rect(16, 16 + o, 23, 24 + o, C['myellow'])
    g.rect(18, 17 + o, 23, 22 + o, C['mvisor'])
    if awake:
        g.rect(19, 19 + o, 22, 20 + o, C['mglow'])
    else:
        g.rect(19, 21 + o, 22, 21 + o, C['mdim'])
    return g


_HERO_ARM = {   # 左臂各段 (x0, x1, y0, y1, 颜色)：x 相对 cx、y 相对上身偏移；右臂镜像
    'down': [(-11, -9, 16, 21, 'hblue'), (-11, -9, 22, 23, 'myellow'), (-12, -9, 24, 26, 'hnavy')],
    'up': [(-11, -9, 9, 14, 'hblue'), (-11, -9, 7, 8, 'myellow'), (-12, -9, 4, 6, 'hnavy')],
    'out': [(-13, -10, 16, 18, 'hblue'), (-15, -13, 17, 19, 'myellow'), (-18, -15, 17, 20, 'hnavy')],
    'guard': [(-11, -9, 16, 19, 'hblue'), (-9, -7, 17, 19, 'myellow'), (-8, -5, 14, 17, 'hnavy')],
    'carry': [(-11, -9, 16, 21, 'hblue'), (-10, -8, 22, 23, 'myellow'), (-9, -6, 24, 26, 'hnavy')],
}


def _hero_arm(wings, side):
    if wings == 'leftup':
        wings = 'up' if side == 0 else 'down'
    elif wings == 'rightup':
        wings = 'up' if side == 1 else 'down'
    elif wings == 'hold':
        if side == 1:
            return [(9, 11, 16, 19, 'hblue'), (6, 8, 19, 20, 'myellow'), (4, 7, 17, 20, 'hnavy')], False
        wings = 'down'
    return _HERO_ARM.get(wings, _HERO_ARM['down']), side == 1


def render_mecha(pose: dict) -> Grid:
    """工程机甲·英雄型（原创设计）：蓝色战衣 + 安全黄护甲，冠翼头盔、棱角发光眼、胸口发光六角螺母徽章。
    form='dig' 时画成挖掘机（睡觉形态）；siren 让冠翼顶的灯红橙闪；scan 是扫描激光在图纸上的位置。"""
    if pose.get('form') == 'dig':
        return _render_excavator(pose)
    g = Grid()
    L = C['mline']
    bx, sq = pose.get('bx', 0), pose.get('sq', 0)
    tilt, look, nod = pose.get('tilt', 0), pose.get('look', 0), pose.get('nod', 0)
    prop = pose.get('prop')
    feet = 'tuck' if prop == 'tub' else pose.get('feet', 'stand')
    hov = -3 if feet == 'dangle' else 0
    eyes = pose.get('eyes', 'open')
    alarm = eyes in ('wide', 'worried')
    glow = C['mred'] if alarm else C['mglow']
    jet = pose.get('jet', 0)
    cx = 20 + bx
    if feet == 'tuck':
        up = hov + 2 + (1 if sq > 0 else 0)
    else:
        up = pose.get('by', 0) + hov + (1 if sq > 0 else -1 if sq < 0 else 0)
    spread = 1 if feet == 'wide' else 0
    m = lambda x: 2 * cx - 1 - x

    # ---- 腿：大腿、护膝、小腿、靴子 ----
    for side in (0, 1):
        lift = 2 if (feet == 'stepL' and side == 0) or (feet == 'stepR' and side == 1) else 0
        bottom = 38 + hov - lift
        d = -spread if side == 0 else spread
        def X(x0, x1):
            return (x0 + d, x1 + d) if side == 0 else (m(x1) + d, m(x0) + d)
        lx0, lx1 = X(cx - 5, cx - 2)
        top = 27 + up
        g.rect(lx0 - 1, top, lx1 + 1, bottom - 3, L)
        g.rect(lx0, top + 1, lx1, bottom - 4, C['hblue'])
        g.rect(lx0 if side == 0 else lx1, top + 1, lx0 if side == 0 else lx1, bottom - 4, C['hblue2'])
        knee = (top + bottom) // 2 - 1
        g.rect(lx0, knee, lx1, knee + 1, C['myellow'])
        bx0, bx1 = X(cx - 6, cx - 2)
        g.rect(bx0 - 1, bottom - 4, bx1 + 1, bottom, L)
        g.rect(bx0, bottom - 3, bx1, bottom - 1, C['hnavy'])
        g.rect(bx0, bottom - 3, bx1, bottom - 3, C['myellow'])
        g.rect(bx0, bottom - 2, bx1, bottom - 2, C['hnavy2'])
        g.set(bx0 + 1 if side == 0 else bx1 - 1, bottom - 3, C['light'])
        if jet and hov:                                   # 靴底喷火
            g.rect(bx0, bottom + 1, bx1, bottom + 1, C['white'])
            g.rect(bx0, bottom + 2, bx1, bottom + 2, C['yuzu'])
            g.rect(bx0 + 1, bottom + 3, bx1 - 1, bottom + 3, C['beak'])
            if jet == 2:
                g.rect(bx0 + 2, bottom + 4, bx1 - 2, bottom + 4, C['mred'])

    # ---- 红色英雄围巾：从脖子往左后方飘（flap 让末端上下摆动） ----
    flap = pose.get('flap', 0)
    scarf = [(12, cx - 7, cx - 3), (13, cx - 7, cx - 4),
             (11, cx - 11, cx - 6), (12, cx - 11, cx - 7),
             (11 + flap, cx - 14, cx - 10), (12 + flap, cx - 14, cx - 11),
             (12 + flap, cx - 17, cx - 13), (13 + flap, cx - 16, cx - 14),
             (13 + flap, cx - 19, cx - 16), (14 + flap, cx - 18, cx - 17)]
    _rows(g, [(y + up, a, b) for y, a, b in scarf], C['sred'], L)
    for y, a, b in scarf[1::2]:                            # 每段下沿暗一点，像布料的褶
        g.rect(a, y + up, b, y + up, C['sred2'])
    g.set(cx - 10, 11 + up, C['sred3'])                    # 一点高光

    # ---- 身体：宽肩窄腰的战衣 ----
    torso = [(15, cx - 7, cx + 6)] + [(y, cx - 8, cx + 7) for y in range(16, 20)] + \
            [(y, cx - 6, cx + 5) for y in range(20, 25)] + [(y, cx - 5, cx + 4) for y in range(25, 28)]
    _rows(g, [(y + up, a, b) for y, a, b in torso], C['hblue'], L)
    g.rect(cx - 8, 16 + up, cx - 8, 19 + up, C['hblue3'])          # 左侧受光
    g.rect(cx - 6, 20 + up, cx - 6, 24 + up, C['hblue3'])
    g.rect(cx + 7, 16 + up, cx + 7, 19 + up, C['hblue2'])          # 右侧背光
    g.rect(cx + 5, 20 + up, cx + 5, 24 + up, C['hblue2'])
    g.rect(cx - 6, 15 + up, cx + 5, 15 + up, C['myellow'])         # 黄色领口
    g.rect(cx - 4, 14 + up, cx + 3, 14 + up, C['sred'])            # 围巾在脖子前面打的结
    g.rect(cx - 2, 15 + up, cx + 1, 16 + up, C['sred'])
    g.set(cx - 2, 16 + up, C['sred2'])
    g.set(cx + 1, 16 + up, C['sred2'])
    _rows(g, [(17 + up, cx - 7, cx - 4), (18 + up, cx - 7, cx - 4)], C['hblue3'], mirror=cx)   # 胸甲受光面
    g.rect(cx + 3, 17 + up, cx + 6, 18 + up, C['hblue'])
    g.rect(cx - 3, 23 + up, cx + 2, 23 + up, C['hblue2'])          # 腹部线条
    g.rect(cx - 5, 25 + up, cx + 4, 26 + up, C['myellow'])         # 腰带
    g.rect(cx - 1, 25 + up, cx, 26 + up, C['hnavy'])
    # 胸口六角螺母徽章
    hexa = [(17, cx - 1, cx), (18, cx - 2, cx + 1), (19, cx - 2, cx + 1), (20, cx - 2, cx + 1), (21, cx - 1, cx)]
    _rows(g, [(y + up, a, b) for y, a, b in hexa], C['myellow'], L)
    g.rect(cx - 1, 18 + up, cx, 20 + up, glow)
    g.set(cx - 1, 18 + up, C['white'])
    for x, y in ((cx - 3, 19), (cx + 2, 19)):                       # 徽章两侧的光晕
        g.set(x, y + up, C['hglow2'] if not alarm else C['mred'])

    # ---- 手臂 ----
    wings = 'carry' if prop == 'paper' else pose.get('wings', 'down')
    for side in (0, 1):
        segs, mirror = _hero_arm(wings, side)
        boxes = []
        for x0, x1, y0, y1, col in segs:
            x0, x1 = (m(cx + x1), m(cx + x0)) if mirror else (cx + x0, cx + x1)
            boxes.append((x0, x1, y0 + up, y1 + up, col))
        for x0, x1, y0, y1, _c in boxes:
            g.rect(x0 - 1, y0 - 1, x1 + 1, y1 + 1, L)
        for x0, x1, y0, y1, col in boxes:
            g.rect(x0, y0, x1, y1, C[col])
            if col == 'hnavy':
                g.rect(x0, y0, x1, y0, C['hnavy2'])                 # 拳头上沿的反光
            elif col == 'hblue':
                g.rect(x0, y0, x0, y1, C['hblue3'])
    for sx in (cx - 9, cx + 9):                                     # 黄色护肩（上亮下暗）
        g.ellipse(sx, 16 + up, 3, 2.4, L, grow=1)
        g.ellipse(sx, 16 + up, 3, 2.4, C['myellow2'])
        g.ellipse(sx, 15.6 + up, 2.6, 1.8, C['myellow'])
        g.rect(sx - 2 if sx < cx else sx, 15 + up, sx - 1 if sx < cx else sx + 1, 15 + up, C['light'])
    if prop == 'cup':                                     # 一罐能量饮料
        g.rect(cx + 3, 12 + up, cx + 8, 18 + up, L)
        g.rect(cx + 4, 13 + up, cx + 7, 17 + up, C['msteel2'])
        g.rect(cx + 4, 15 + up, cx + 7, 15 + up, C['myellow'])

    # ---- 头盔：冠翼、侧翼、棱角发光眼 ----
    hy, hx = up + nod, cx + tilt
    hat = pose.get('hat', 0)
    g.rect(hx - 2, 0 + hy + hat, hx + 1, 5 + hy, L)                # 冠翼
    g.rect(hx - 1, 1 + hy + hat, hx, 5 + hy, C['myellow'])
    g.rect(hx - 1, 1 + hy + hat, hx - 1, 5 + hy, C['light'])
    for fx in (hx - 8, m(hx - 7)):                                  # 两侧小翼
        g.rect(fx - 1, 6 + hy, fx + 2, 10 + hy, L)
        g.rect(fx, 7 + hy, fx + 1, 9 + hy, C['myellow'])
    head = [(3, hx - 4, hx + 3), (4, hx - 5, hx + 4)] + [(y, hx - 6, hx + 5) for y in range(5, 12)] + \
           [(12, hx - 5, hx + 4), (13, hx - 4, hx + 3)]
    _rows(g, [(y + hy, a, b) for y, a, b in head], C['hblue'], L)
    g.rect(hx - 6, 5 + hy, hx - 6, 10 + hy, C['hblue3'])
    g.rect(hx + 5, 5 + hy, hx + 5, 10 + hy, C['hblue2'])
    g.rect(hx - 1, 3 + hy, hx, 5 + hy, C['myellow'])                # 冠翼延伸到额头
    g.rect(hx - 4, 4 + hy, hx - 3, 4 + hy, C['hblue3'])             # 头盔高光
    g.set(hx - 5, 5 + hy, C['hblue3'])
    g.set(hx - 4, 5 + hy, C['white'])
    face = [(6, hx - 4, hx + 3)] + [(y, hx - 5, hx + 4) for y in range(7, 12)] + [(12, hx - 4, hx + 3)]
    _rows(g, [(y + hy, a, b) for y, a, b in face], C['hnavy'])
    eye_l = [(hx - 4, 7), (hx - 3, 7), (hx - 2, 7), (hx - 4, 8), (hx - 3, 8), (hx - 2, 8), (hx - 1, 8),
             (hx - 3, 9), (hx - 2, 9), (hx - 1, 9)]
    for x, y in eye_l:                                     # 先画一个暗一点的眼眶，表情只改亮的部分
        g.set(x + look, y + hy, C['hnavy2'])
        g.set(m(x) + look, y + hy, C['hnavy2'])
    if eyes == 'wide':
        lit = eye_l + [(hx - 4, 6), (hx - 3, 6)]
    elif eyes == 'blink':
        lit = [(hx - 4, 8), (hx - 3, 8), (hx - 2, 8), (hx - 1, 8)]
    elif eyes == 'happy':
        lit = [(hx - 4, 9), (hx - 3, 8), (hx - 2, 8), (hx - 1, 9)]
    elif eyes == 'closed':
        lit = []
        for x in range(hx - 4, hx):
            g.set(x + look, 9 + hy, C['mdim'])
            g.set(m(x) + look, 9 + hy, C['mdim'])
    elif eyes == 'down':
        lit = [(hx - 3, 9), (hx - 2, 9), (hx - 1, 9), (hx - 4, 8), (hx - 3, 8)]
    elif eyes == 'worried':
        lit = [(hx - 3, 8), (hx - 2, 8), (hx - 1, 8), (hx - 1, 7), (hx - 3, 9), (hx - 2, 9), (hx - 1, 9)]
    else:
        lit = eye_l
    for x, y in lit:
        c = C['hglow2'] if (not alarm and y == 7) else glow       # 眼睛上沿更亮 → 有发光的层次
        g.set(x + look, y + hy, c)
        g.set(m(x) + look, y + hy, c)
    if eyes in ('open', 'wide', 'down'):                   # 眼睛高光
        g.set(hx - 4 + look, 7 + hy, C['white'])
        g.set(m(hx - 4) + look, 7 + hy, C['white'])
    g.rect(hx - 1, 11 + hy, hx, 11 + hy, glow if pose.get('beak') == 'open' else C['hblue2'])   # 嘴部
    if eyes != 'closed' or pose.get('cheeks'):
        g.set(hx - 5, 10 + hy, C['cheek'])
        g.set(hx + 4, 10 + hy, C['cheek'])
    siren = pose.get('siren', 0)
    if siren:                                             # 红色警报：冠翼顶上的灯红橙闪
        lamp = C['mred'] if siren == 1 else C['beak']
        g.rect(hx - 1, 0 + hy + hat, hx, 1 + hy + hat, lamp)
        rays = ((hx - 3, 0), (hx + 2, 0), (hx - 4, 2), (hx + 3, 2)) if siren == 1 else \
               ((hx - 3, 1), (hx + 2, 1), (hx - 2, 0), (hx + 1, 0))
        for x, y in rays:
            g.set(x, y + hy + hat, lamp)

    if prop == 'phones':
        g.ring(hx, 8 + hy, 8.5, 7, L, max_y=4 + hy)
        for sx in (hx - 8, hx + 7):
            g.rect(sx, 7 + hy, sx + 1, 9 + hy, C['mglow'])
    if prop == 'paper':                                   # 双眼射出激光，在图纸上来回扫
        _paper(g, cx - 8, 24 + up, cx + 7, 28 + up)
        tx = cx - 7 + 2 * (pose.get('scan', 0) % 8)
        _line(g, hx - 2, 9 + hy, tx, 23 + up, C['mlaser'], 0)
        _line(g, hx + 1, 9 + hy, tx, 23 + up, C['mlaser'], 0)
        g.rect(tx, 24 + up, tx, 28 + up, C['white'])
    if prop == 'tub':
        _tub(g, cx - 13, cx + 12, 31)
    return g


PETS = {'duck': '安全帽小鸭', 'mecha': '工程机甲'}
# 角标、头顶位置（格子坐标）
BADGE_AT = {'duck': (33, 5), 'mecha': (27, 4)}
HEAD_TOP = {'duck': 2, 'mecha': 0}


def badge_at(kind: str, face: int = 1) -> tuple[int, int]:
    return BADGE_AT.get(kind, BADGE_AT['duck'])


def render(pose: dict) -> Grid:
    return render_mecha(pose) if pose.get('kind') == 'mecha' else render_duck(pose)


# ------------------------------------------------------------------ 小特效图案
FX = {
    'heart': (['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'], '#ff4d6d'),
    'note': (['..XXX', '..X.X', '..X..', '..X..', 'XXX..', 'XXX..'], '#2f6fe0'),
    'zed': (['XXXX', '..X.', '.X..', 'XXXX'], '#8c9bb5'),
    'bang': (['XX', 'XX', 'XX', 'XX', '..', 'XX'], '#ff3b30'),
    'spark': (['..X..', '..X..', 'XX.XX', '..X..', '..X..'], '#ffd43b'),
    'drop': (['.X.', 'XXX', 'XXX', '.X.'], '#7cc8ff'),
    'steam': (['X.', '.X', 'X.', '.X'], '#ffffff'),
    'dust': (['.XX.', 'XXXX', '.XX.'], '#c7ced8'),
}


def fx_grid(name: str) -> Grid:
    rows, color = FX[name]
    h, w = len(rows) + 2, len(rows[0]) + 2
    g = Grid(w, h)
    on = {(x + 1, y + 1) for y, row in enumerate(rows) for x, ch in enumerate(row) if ch == 'X'}
    for x, y in on:                       # 自动描一圈深色边，任何壁纸上都看得清
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                if (x + dx, y + dy) not in on:
                    g.set(x + dx, y + dy, C['line'])
    for x, y in on:
        g.set(x, y, color)
    return g


# ------------------------------------------------------------------ 待办口径（与网页端一致）
def collect(st: dict | None) -> list[dict]:
    todos: list[dict] = []
    if not st or not st.get('user'):
        return todos
    uid = st['user'].get('id')
    projects = {p.get('id'): p for p in st.get('projects') or []}

    def pname(pid):
        return (projects.get(pid) or {}).get('name') or ''

    for t in st.get('tasks') or []:
        if t.get('assignee_id') != uid or t.get('status') == 'done':
            continue
        todos.append({'key': f"task:{t.get('id')}", 'kind': 'task', 'id': t.get('id'), 'icon': '任',
                      'label': t.get('title') or '未命名任务', 'meta': pname(t.get('project_id')),
                      'due': t.get('due_at') or ''})
    for s in st.get('sets') or []:
        if s.get('current_assignee_id') != uid:
            continue
        todos.append({'key': f"set:{s.get('id')}", 'kind': 'set', 'id': s.get('id'), 'icon': '包',
                      'label': s.get('name') or '未命名图纸包',
                      'meta': f"{s.get('count') or 0} 张图纸 · {pname(s.get('project_id'))}", 'due': ''})
    for d in st.get('drawings') or []:
        if d.get('set_id') or d.get('current_assignee_id') != uid:
            continue
        todos.append({'key': f"drawing:{d.get('id')}", 'kind': 'drawing', 'id': d.get('id'), 'icon': '图',
                      'label': d.get('title') or d.get('code') or '未命名图纸',
                      'meta': pname(d.get('project_id')), 'due': ''})
    todos.sort(key=lambda item: item['due'] or '9999')
    return todos


def is_late(item: dict) -> bool:
    text = str(item.get('due') or '').replace('T', ' ')[:16]
    for fmt in ('%Y-%m-%d %H:%M', '%Y-%m-%d'):
        try:
            return datetime.strptime(text[:len(datetime.now().strftime(fmt))], fmt) < datetime.now()
        except ValueError:
            continue
    return False


def short_time(value: str) -> str:
    text = str(value or '').replace('T', ' ')
    return f'{text[5:10]} {text[11:16]}'.strip()


KIND_NAME = {'task': '任务', 'set': '图纸包', 'drawing': '图纸'}
ICON_COLORS = {'task': ('#eaf1ff', '#1c55cb'), 'set': ('#fff3df', '#8c4e12'), 'drawing': ('#e6f6f0', '#146650')}

QUIPS = [                 # 两只都会说
    '安全第一，帽子戴好～', '图纸记得随手保存哦', '审图辛苦啦，喝口水吧', '坐久了，起来伸个懒腰？',
    '有新待办我第一个告诉你', '双击我，给你跳支舞', '右键我还有好多功能', '摸摸头，心情会变好',
    '今天也要画出漂亮的图！', '截止时间别忘了看一眼', '我在任务栏上巡逻呢', '图层命名规范一点，以后好找',
    '改图前先备份，改完再提交', '尺寸标注再核一遍？', '会签的人都齐了吗', '眼睛累了就看看远处',
    '一次只做一件事，效率更高', '盖章前最后检查一遍哦', '今天的你也很靠谱', '桌面有点乱，我帮你看着待办',
]
PET_QUIPS = {
    'duck': ['嘎！', '嘎嘎，帽子戴好了', '鸭鸭今天也在认真上班', '我的安全帽是不是很帅', '想去池塘边画图……',
             '嘎嘎嘎，有点无聊', '我会游泳，也会催进度', '你画图，我放哨'],
    'mecha': ['工程机甲，随时待命！', '系统自检：一切正常', '动力核心 100%，干活！', '图纸扫描完毕，没发现错误',
              '收到！待办已锁定', '推进器预热中……开玩笑的，我在上班', '钢铁之躯，也要按时下班',
              '能量满格，随时出击', '检测到你很努力，奖励 +1', '我负责拧螺丝和催进度', '雷达显示：附近没有逾期待办……吧？'],
}


# 动作表：动作 -> (时长秒, 各角色台词, 各角色在「更多动作」菜单里的名字)。Mac 版通过 ready() 拿同一份。
PET_ACTIONS = {
    'stretch': (2.2, {'duck': '伸——个——懒腰～', 'mecha': '关节润滑中……咔咔'}, {'duck': '伸个懒腰', 'mecha': '活动关节'}),
    'read': (6.0, {'duck': '看看图纸……这根线对吗？', 'mecha': '激光扫描图纸中……'}, {'duck': '看看图纸', 'mecha': '扫描图纸'}),
    'bath': (8.0, {'duck': '泡个澡，嘎～', 'mecha': '冷却系统保养中～'}, {'duck': '泡个澡', 'mecha': '冷却保养'}),
    'peck': (2.4, {'duck': '啄啄啄', 'mecha': '补充能量块，嘎吱嘎吱'}, {'duck': '啄啄', 'mecha': '补充能量'}),
    'sneeze': (1.2, {'duck': '阿嚏！', 'mecha': '系统排气！噗——'}, {'duck': '打个喷嚏', 'mecha': '系统排气'}),
    'boost': (2.4, {'mecha': '火箭推进，起飞！'}, {'mecha': '火箭推进'}),
    'wave': (1.6, {}, {'duck': '挥挥手', 'mecha': '挥挥手'}),
    'dance': (3.0, {}, {}),
    'worry': (2.6, {}, {}),
}
DRINK_LINE = {'duck': '喝口水吧，补充一下水分～', 'mecha': '补充一点机油～你也喝口水吧'}
HELLO_LINE = {'duck': '嘎！我回来啦', 'mecha': '工程机甲，报到！'}
ALERT_LINE = {'mecha': '警报！新待办到达！'}


def time_saying() -> str | None:
    """跟时间有关的一句话；这个时段没什么好说的就返回 None。"""
    n = datetime.now()
    hm, wd = n.hour * 60 + n.minute, n.weekday()
    if 11 * 60 + 30 <= hm < 13 * 60:
        return '午饭时间到！吃完再画'
    if 15 * 60 <= hm < 15 * 60 + 30:
        return '下午三点，来点水果提提神？'
    if wd == 4 and hm >= 15 * 60:
        return '周五啦，周末就在眼前～'
    if wd == 0 and hm < 11 * 60:
        return '周一加油，先把本周待办过一遍'
    if 18 * 60 <= hm < 21 * 60:
        return '下班时间到啦，记得保存图纸'
    if hm >= 21 * 60 or hm < 5 * 60:
        return '这么晚还在忙，辛苦了……早点休息'
    return None


def pick_saying(kind: str, todos: list[dict]) -> str:
    """随机挑一句：一部分看待办情况，一部分看时间，剩下是角色自己的口头禅。"""
    ctx = todo_context(todos)
    context = []
    if ctx['late']:
        context.append(f"有 {len(ctx['late'])} 条待办逾期了，先处理{_title(ctx['late'][0]['label'], 12)}吧")
    if ctx['today']:
        context.append(f"{_title(ctx['today'][0]['label'], 12)} 快到截止时间了")
    if ctx['next'] and not ctx['today']:
        context.append(f"下一个截止的是{_title(ctx['next']['label'], 12)}（{short_time(ctx['next']['due'])}）")
    if ctx['total'] >= 5:
        context.append(f"手上有 {ctx['total']} 条待办，一条一条来")
    elif ctx['total'] == 0:
        context.append('待办都清空啦，奖励自己一杯茶～')
    roll = random.random()
    if context and roll < 0.4:
        return random.choice(context)
    when = time_saying()
    if when and roll < 0.55:
        return when
    return random.choice(PET_QUIPS.get(kind, PET_QUIPS['duck']) + QUIPS)


def greeting() -> str:
    hour = datetime.now().hour
    if 5 <= hour < 11:
        return '早上好！今天也一起加油～'
    if 11 <= hour < 13:
        return '中午好，记得吃饭哦'
    if 13 <= hour < 18:
        return '下午好！有待办我会叫你'
    return '晚上好，别加班太晚啦'


# ------------------------------------------------------------------ 平台动态（与「我」有关的变化）
STAGE_NAME = {'draft': '草稿', 'checking': '校对', 'reviewing': '审核', 'approving': '批准',
              'returned': '退回修改', 'awaiting_stamp': '待盖章', 'stamped': '已盖章'}
DUE_SOON = 3600          # 截止前 1 小时提醒一次


def due_seconds(item: dict):
    """离截止还有多少秒；没有截止时间或读不懂就返回 None。"""
    text = str(item.get('due') or '').replace('T', ' ')[:16]
    for fmt, size in (('%Y-%m-%d %H:%M', 16), ('%Y-%m-%d', 10)):
        try:
            due = datetime.strptime(text[:size], fmt)
            if size == 10:
                due = due.replace(hour=23, minute=59)
            return (due - datetime.now()).total_seconds()
        except ValueError:
            continue
    return None


def _title(text: str, limit: int = 18) -> str:
    text = str(text or '').strip()
    return f'《{text[:limit]}{"…" if len(text) > limit else ""}》'


class ActivityTracker:
    """比对两次 /api/state，算出和当前用户有关的动态。

    比对基准存在 cfg 里（pet_user / pet_known / pet_snap / pet_due），重启后接着比，不会漏也不会重报。
    update() 返回 (待办列表, 事件列表)；事件是 dict：
      kind   new | returned | done_mine | done_by | moved | stage | stamped | soon | late | started
      level  new（跳起来 + 弹面板）| good（欢呼）| bad（着急）| info（说一句）
      notify 要不要发系统通知
      title / body / say   通知标题、正文，以及小鸭头顶要说的话
    """

    def __init__(self, cfg: dict, save=None):
        self.cfg = cfg
        self.save = save or (lambda: None)

    def update(self, st: dict):
        user = (st or {}).get('user') or {}
        uid = user.get('id')
        if uid is None:
            return [], []
        first = self.cfg.get('pet_user') != uid or not isinstance(self.cfg.get('pet_snap'), dict)
        if self.cfg.get('pet_user') != uid:
            for key in ('pet_known', 'pet_snap', 'pet_due'):
                self.cfg.pop(key, None)
            self.cfg['pet_user'] = uid
        names = {m.get('id'): m.get('name') or '' for m in st.get('members') or []}
        todos = collect(st)
        snap = {
            'tasks': {str(t.get('id')): [t.get('status'), t.get('assignee_id'), t.get('created_by'), t.get('title') or '']
                      for t in st.get('tasks') or []},
            'drawings': {str(d.get('id')): [d.get('status'), d.get('author_id'), d.get('title') or d.get('code') or '']
                         for d in st.get('drawings') or []},
            'sets': {str(s.get('id')): [s.get('status'), s.get('author_id'), s.get('name') or '']
                     for s in st.get('sets') or []},
        }
        known = self.cfg.get('pet_known')
        known = set(known) if isinstance(known, list) else None
        warned = set(self.cfg.get('pet_due') or [])
        events: list[dict] = []

        if not first and known is not None:
            events += self._diff(uid, names, todos, known, self.cfg['pet_snap'], snap)
        events += self._deadlines(todos, warned, silent=first)

        keys = [t['key'] for t in todos]
        live = {f"{t['key']}@{t['due']}" for t in todos if t['due']}
        warned = {w for w in warned if w.split('#')[0] in live}
        changed = (known != set(keys) or self.cfg.get('pet_snap') != snap
                   or set(self.cfg.get('pet_due') or []) != warned)
        self.cfg.update(pet_known=keys, pet_snap=snap, pet_due=sorted(warned))
        if changed:
            self.save()
        return todos, events

    # ---- 待办增减、别人推进、图纸状态 ----
    def _diff(self, uid, names, todos, known, old, new):
        events = []
        by_key = {t['key']: t for t in todos}
        handled = set()
        # 我画的图纸 / 图纸包：状态变化
        for kind, label in (('drawings', 'drawing'), ('sets', 'set')):
            for rid, now_row in new[kind].items():
                status, author, title = now_row
                was = (old.get(kind) or {}).get(rid)
                if author != uid or not was or was[0] == status:
                    continue
                key = f'{label}:{rid}'
                name = _title(title)
                if status == 'returned':
                    handled.add(key)
                    events.append(dict(kind='returned', level='new', notify=True, key=key,
                                       title=f'{KIND_NAME[label]}被退回', body=f'{name} 需要修改后重新提交',
                                       say=f'{name} 被退回了，改一改再交吧'))
                elif status == 'stamped':
                    events.append(dict(kind='stamped', level='good', notify=True, key=key,
                                       title=f'{KIND_NAME[label]}已盖章', body=f'{name} 已完成全部流程 ✓',
                                       say=f'{name} 盖章啦！'))
                elif was[0] in ('draft', 'returned') or status in ('checking', 'reviewing', 'approving', 'awaiting_stamp'):
                    events.append(dict(kind='stage', level='info', notify=False, key=key,
                                       say=f'{name} 进入「{STAGE_NAME.get(status, status)}」'))
        # 我派出去的任务：别人开始做 / 做完了
        for rid, (status, assignee, creator, title) in new['tasks'].items():
            was = (old.get('tasks') or {}).get(rid)
            if creator != uid or assignee == uid or not was or was[0] == status:
                continue
            who = names.get(assignee) or '同事'
            if status == 'done':
                events.append(dict(kind='done_by', level='good', notify=True, key=f'task:{rid}',
                                   title='任务完成', body=f'{who} 完成了 {_title(title)}',
                                   say=f'{who} 完成了 {_title(title)}'))
            elif status == 'progress':
                events.append(dict(kind='started', level='info', notify=False, key=f'task:{rid}',
                                   say=f'{who} 开始做 {_title(title)} 了'))
        # 新到我手上的待办
        fresh = [by_key[k] for k in by_key if k not in known and k not in handled]
        for item in fresh:
            events.append(dict(kind='new', level='new', notify=True, key=item['key'], item=item,
                               title=f"新的{KIND_NAME.get(item['kind'], '')}待办",
                               body=item['label'] + (f" · {item['meta']}" if item['meta'] else ''),
                               say=f"新待办：{_title(item['label'])}"))
        # 从我手上离开的待办
        said = {e['key'] for e in events}
        for key in known - set(by_key):
            if key in said:
                continue                       # 上面已经报过这条（比如「进入校对」）
            kind, rid = key.split(':', 1)
            table = {'task': 'tasks', 'set': 'sets', 'drawing': 'drawings'}[kind]
            row = new[table].get(rid) or (old.get(table) or {}).get(rid)
            title = _title(row[-1] if row else '')
            if kind == 'task' and row and row[0] == 'done':
                events.append(dict(kind='done_mine', level='good', notify=False, key=key,
                                   say=f'{title} 完成啦，干得漂亮！'))
            elif kind != 'task' and row and row[0] == 'stamped':
                continue                       # 上面「已盖章」已经说过
            else:
                where = STAGE_NAME.get(row[0], '') if row and kind != 'task' else ''
                events.append(dict(kind='moved', level='info', notify=False, key=key,
                                   say=f'{title} 已经交出去了' + (f'（{where}）' if where else '')))
        return events

    # ---- 截止提醒 ----
    def _deadlines(self, todos, warned, silent):
        events = []
        for item in todos:
            if not item['due']:
                continue
            left = due_seconds(item)
            if left is None:
                continue
            tag = f"{item['key']}@{item['due']}"
            if left <= 0 and f'{tag}#late' not in warned:
                warned.add(f'{tag}#late')
                warned.add(f'{tag}#soon')
                if not silent:
                    events.append(dict(kind='late', level='bad', notify=True, key=item['key'],
                                       title='待办已逾期', body=f"{_title(item['label'])} 已经过了截止时间",
                                       say=f"{_title(item['label'])} 逾期了！先处理它吧"))
            elif 0 < left <= DUE_SOON and f'{tag}#soon' not in warned:
                warned.add(f'{tag}#soon')
                if not silent:
                    minutes = max(1, int(left // 60))
                    events.append(dict(kind='soon', level='bad', notify=True, key=item['key'],
                                       title='快到截止时间了', body=f"{_title(item['label'])} 还有 {minutes} 分钟截止",
                                       say=f"{_title(item['label'])} 还有 {minutes} 分钟截止！"))
        return events


def todo_context(todos: list[dict]) -> dict:
    """给台词用的小统计：几条待办、几条逾期、今天截止的、最近的一条。"""
    late = [t for t in todos if t['due'] and (due_seconds(t) or 1) <= 0]
    today = [t for t in todos if t['due'] and 0 < (due_seconds(t) or -1) <= 12 * 3600]
    upcoming = sorted((t for t in todos if t['due'] and (due_seconds(t) or -1) > 0), key=lambda t: t['due'])
    return {'total': len(todos), 'late': late, 'today': today, 'next': upcoming[0] if upcoming else None}


# ------------------------------------------------------------------ 桌宠本体
SIZES = {'s': ('小', 2), 'm': ('中', 3), 'l': ('大', 4), 'xl': ('特大', 5)}   # 每格放大几倍


class DeskPet:
    TICK_MS = 80
    FOCUS_MIN = 25

    def __init__(self, cfg: dict, work_area=None, on_open=None, on_notify=None,
                 on_hide=None, on_save=None, log=None, hide_label='收起桌宠（托盘里可再打开）',
                 extra_menu=None, on_ready=None):
        self.cfg = cfg
        self.work_area = work_area or self._screen_area
        self.on_open = on_open or (lambda kind, item_id: None)
        self.on_notify = on_notify or (lambda title, body: None)
        self.on_hide = on_hide or (lambda: None)
        self.on_save = on_save or (lambda: None)
        self.log = log or (lambda text: print(text, flush=True))
        self.hide_label = hide_label
        self.extra_menu = extra_menu or []        # [(文字, 回调)]，插在「收起」上面
        self.on_ready = on_ready                  # Tk 建好后在 Tk 线程里调用，参数是 root
        self.q: queue.Queue = queue.Queue()
        self.root = None
        self.visible = bool(cfg.get('pet', True))
        self.todos: list[dict] = []
        self.fresh: list[str] = []
        self.have_data = False
        self.kind = cfg.get('pet_kind') if cfg.get('pet_kind') in PETS else 'duck'
        self.size = cfg.get('pet_size') if cfg.get('pet_size') in SIZES else 'l'
        self.face = 1                              # 卡皮巴拉朝向：1 朝右，-1 朝左
        self.say_queue: list[str] = []
        self.tracker = ActivityTracker(cfg, self.on_save)

    # ---- 线程安全的入口 ----
    def start(self) -> None:
        threading.Thread(target=self._run, name='desk-pet', daemon=True).start()

    def feed(self, raw) -> None:
        self.q.put(('feed', raw))

    def set_visible(self, visible: bool) -> None:
        self.q.put(('visible', bool(visible)))

    def say_later(self, text: str) -> None:
        self.q.put(('say', text))

    def call_in_ui(self, fn) -> None:
        """让 fn 在 Tk 线程里执行（弹窗之类的界面操作只能在那儿做）。"""
        self.q.put(('call', fn))

    def stop(self) -> None:
        self.q.put(('stop', None))

    def run(self) -> None:
        """在当前线程里跑（macOS 预览用；Tk 在 mac 上只能跑主线程）。"""
        self._run()

    # ---- Tk 线程 ----
    def _run(self) -> None:
        if tk is None:
            self.log('桌宠没有启动：这个 Python 不带 tkinter（打包时要用带 Tcl/Tk 的 Python）')
            return
        try:
            self._build()
            self.root.mainloop()
        except Exception as exc:  # noqa: BLE001 - 桌宠挂了不能拖垮外壳
            self.log(f'桌宠线程退出：{type(exc).__name__}: {exc}')

    def _screen_area(self):
        root = self.root
        return 0, 0, root.winfo_screenwidth(), root.winfo_screenheight() - 60

    def _build(self) -> None:
        root = self.root = tk.Tk()
        root.withdraw()
        root.title('工程协同桌宠')
        root.overrideredirect(True)
        root.attributes('-topmost', True)
        self.native = True
        bg = KEY
        try:
            root.attributes('-transparentcolor', KEY)       # Windows
        except tk.TclError:
            self.native = False
            try:                                           # macOS 预览
                root.attributes('-transparent', True)
                bg = 'systemTransparent'
            except tk.TclError:
                bg = '#dfe6f0'
        root.config(bg=bg)

        self.u = max(1.0, root.winfo_fpixels('1i') / 96.0)
        self._measure()

        family = 'Microsoft YaHei UI' if sys.platform == 'win32' else 'PingFang SC'
        # 负数 = 像素：Windows（96 dpi）和 macOS（按 72 点/英寸算）字号才一致
        self.f_title = tkfont.Font(root=root, family=family, size=-self.S(13), weight='bold')
        self.f_row = tkfont.Font(root=root, family=family, size=-self.S(12), weight='bold')
        self.f_meta = tkfont.Font(root=root, family=family, size=-self.S(11))
        self.f_say = tkfont.Font(root=root, family=family, size=-self.S(12))
        self.f_badge = tkfont.Font(root=root, family=family, size=-self.S(11), weight='bold')

        c = self.canvas = tk.Canvas(root, width=self.W, height=self.H, bg=bg,
                                    highlightthickness=0, bd=0)
        c.pack()
        self.cache: dict = {}
        self.fx_img = {name: self._photo(fx_grid(name)) for name in FX}
        self.pet_item = c.create_image(self.pet_x0, self.pet_y0, anchor='nw', tags=('pet',))
        self.bang_item = c.create_image(0, 0, anchor='s', image=self.fx_img['bang'], state='hidden')
        self.v_kind = tk.StringVar(root, value=self.kind)
        self.v_size = tk.StringVar(root, value=self.size)

        c.tag_bind('pet', '<ButtonPress-1>', self._press)
        c.tag_bind('pet', '<Motion>', self._hover)
        c.tag_bind('pet', '<Button-3>', self._menu)
        c.tag_bind('pet', '<Button-2>', self._menu)       # macOS 右键（Tk 8.6）
        c.tag_bind('pet', '<Control-Button-1>', self._menu)   # macOS 按住 Control 点
        c.bind('<B1-Motion>', self._drag_motion)
        c.bind('<ButtonRelease-1>', self._release)

        self.v_wander = tk.BooleanVar(root, value=bool(self.cfg.get('pet_wander', True)))
        self.v_water = tk.BooleanVar(root, value=bool(self.cfg.get('pet_water', False)))

        now = time.monotonic()
        self.frame = 0
        self.mode, self.mode_t0, self.mode_dur, self.mode_kw = 'idle', now, None, {}
        self.blink_until = 0.0
        self.look = 0
        self.next_act = now + 6
        self.last_touch = now
        self.press = None
        self.dragging = False
        self.click_job = None
        self.vy = 0.0
        self.pet_dist, self.pet_t0, self.hover_at = 0.0, 0.0, None
        self.effects: list[dict] = []
        self.panel_open = False
        self.panel_sig = None
        self.say_until = 0.0
        self.focus_end = None
        self.water_next = now + 3600
        self.badge_n = -1
        self.lift = 0

        left, _top, right, _bottom = self.work_area()
        x = self.cfg.get('pet_x')
        if not isinstance(x, int) or not (left - self.W // 2 <= x <= right - self.W // 2):
            x = right - self.W - self.S(16)
        self.x, self.y = int(x), self.ground_y()
        self._place()
        if self.visible:
            self._show()
        self.set_mode('wave', 2.0)
        root.after(700, lambda: self.say(greeting(), 4.5))
        root.after(self.TICK_MS, self._tick)
        if self.on_ready:
            try:
                self.on_ready(root)
            except Exception as exc:  # noqa: BLE001 - 平台小优化失败不影响小鸭
                self.log(f'桌宠 on_ready 失败：{type(exc).__name__}: {exc}')

    def S(self, value) -> int:
        return int(round(value * self.u))

    def _measure(self) -> None:
        """按当前大小算出小鸭和整个窗口的尺寸（窗口上方留给面板和气泡）。"""
        self.scale = max(2, round(SIZES[self.size][1] * self.u))
        self.pet_w, self.pet_h = GW * self.scale, GH * self.scale
        self.W = max(self.S(284), self.pet_w + self.S(40))
        self.H = self.S(318) + self.pet_h
        self.pet_x0 = (self.W - self.pet_w) // 2
        self.pet_y0 = self.H - self.pet_h

    def set_size(self, size: str) -> None:
        if size not in SIZES or size == self.size:
            return
        bottom, center = self.y + self.H, self.x + self.W // 2
        grounded = self.y >= self.ground_y()
        self.size = size
        self.cfg['pet_size'] = size
        self.on_save()
        self._measure()
        self.cache.clear()
        self.fx_img = {name: self._photo(fx_grid(name)) for name in FX}
        self.canvas.itemconfigure(self.bang_item, image=self.fx_img['bang'])
        self.canvas.config(width=self.W, height=self.H)
        self.canvas.delete('fx')
        self.effects = []
        self.badge_n = -1
        self.x = center - self.W // 2
        if self.mode not in ('drag', 'fall'):
            self.y = self.ground_y() if grounded else min(bottom - self.H, self.ground_y())
        self._place()
        self.panel_sig = None
        if self.panel_open:
            self._draw_panel()
        self.set_mode('hop', 0.35)
        self.say(f'变{SIZES[size][0]}啦！', 2)

    def set_kind(self, kind: str) -> None:
        if kind not in PETS or kind == self.kind:
            return
        self.kind = kind
        self.cfg['pet_kind'] = kind
        self.on_save()
        self.badge_n = -1
        self.touch()
        self.set_mode('wave', 1.6)
        self.say(HELLO_LINE.get(kind, ''), 3)

    def ground_y(self) -> int:
        _left, _top, _right, bottom = self.work_area()
        return bottom - self.H + self.scale          # 格子最下面一行是空的，往下压一行让脚踩在任务栏上

    def _place(self) -> None:
        self.root.geometry(f'{self.W}x{self.H}+{int(self.x)}+{int(self.y)}')

    def _show(self) -> None:
        self.root.deiconify()
        self.root.attributes('-topmost', True)
        self.root.lift()

    # ---- 图像 ----
    def _photo(self, g: Grid):
        img = tk.PhotoImage(master=self.root, width=g.w, height=g.h)
        for y, row in enumerate(g.px):
            x = 0
            while x < g.w:
                if row[x] is None:
                    x += 1
                    continue
                end = x
                while end < g.w and row[end] is not None:
                    end += 1
                img.put('{' + ' '.join(row[x:end]) + '}', to=(x, y))
                x = end
        return img.zoom(self.scale) if self.scale > 1 else img

    def _pose_image(self, pose: dict):
        key = tuple(sorted(pose.items()))
        img = self.cache.get(key)
        if img is None:
            if len(self.cache) > 400:
                self.cache.clear()
            img = self.cache[key] = self._photo(render(pose))
        return img

    # ---- 状态机 ----
    def set_mode(self, mode: str, dur: float | None = None, **kw) -> None:
        self.mode, self.mode_t0, self.mode_dur, self.mode_kw = mode, time.monotonic(), dur, kw

    def touch(self) -> None:
        self.last_touch = time.monotonic()

    def _tick(self) -> None:
        try:
            self._drain()
            if not self.root:
                return
            self._step()
        except Exception as exc:  # noqa: BLE001 - 某一帧出错不要让动画停摆
            self.log(f'桌宠帧出错：{type(exc).__name__}: {exc}')
        if self.root:
            self.root.after(self.TICK_MS, self._tick)

    def _drain(self) -> None:
        while True:
            try:
                kind, arg = self.q.get_nowait()
            except queue.Empty:
                return
            if kind == 'feed':
                self._on_feed(arg)
            elif kind == 'visible':
                self.visible = arg
                if arg:
                    self._show()
                    self.set_mode('wave', 1.6)
                else:
                    self.root.withdraw()
            elif kind == 'say':
                self.say(arg)
            elif kind == 'call':
                arg()
            elif kind == 'stop':
                root, self.root = self.root, None
                root.destroy()
                return

    def _step(self) -> None:
        now = time.monotonic()
        self.frame += 1
        f = self.frame
        t = now - self.mode_t0
        m = self.mode
        if self.mode_dur is not None and t >= self.mode_dur and m not in ('fall', 'walk', 'sleep'):
            self._mode_done(m)
            m, t = self.mode, 0.0

        phones = 'phones' if self.focus_end else None
        pose = {'eyes': 'open', 'wings': 'down', 'feet': 'stand', 'beak': 'closed'}
        lift = 0

        if m == 'idle':
            pose['sq'] = 1 if (f // 10) % 2 else 0
            pose['look'] = self.look
            pose['tilt'] = self.look
            if phones:
                pose['tilt'] = (0, 1, 0, -1)[(f // 4) % 4]
                pose['eyes'] = 'happy' if (f // 16) % 3 == 0 else 'open'
            self._blink(pose, now)
            if now >= self.next_act:
                self._decide(now)
        elif m == 'look':
            self.look = -1 if t < self.mode_dur / 2 else 1
            pose.update(look=self.look, tilt=self.look)
            self._blink(pose, now)
        elif m == 'sit':
            pose.update(feet='tuck', by=2, sq=1 if (f // 14) % 2 else 0, look=self.look)
            self._blink(pose, now)
        elif m == 'walk':
            d = self.mode_kw['dir']
            target = self.mode_kw['to']
            self.face = d
            speed = 2
            nx = self.x + d * max(1, round(speed * self.scale / 4 * self.u))
            if (d > 0 and nx >= target) or (d < 0 and nx <= target):
                nx = target
            self.x = nx
            self._place()
            if self.kind == 'mecha':                   # 重踏步：每一步落地身体一震，脚下扬起尘土
                step = (f // 3) % 2
                landing = f % 3 == 0
                pose.update(feet='stepL' if step else 'stepR', by=1 if landing else 0, tilt=d, look=0, wings='down')
                if landing:
                    foot = 1 if step else -1
                    self._spawn('dust', side=foot, dx=5 * self.scale, vy=-0.3, vx=foot * 0.5, life=0.5,
                                y=self.pet_y0 + 37 * self.scale)
            else:
                step = (f // 2) % 2
                pose.update(feet='stepL' if step else 'stepR', by=-1 if step else 0,
                            tilt=d, look=d, wings='out')
            if nx == target:
                self._save_x()
                self.set_mode('idle')
                self.next_act = now + random.uniform(4, 9)
        elif m == 'dance':
            beat = (f // 3) % 4
            pose.update(bx=(-1, 0, 1, 0)[beat], tilt=(-1, 0, 1, 0)[beat], eyes='happy',
                        wings='leftup' if beat < 2 else 'rightup',
                        feet='stepL' if beat < 2 else 'stepR',
                        beak='open' if beat % 2 == 0 else 'closed', cheeks=1)
            lift = (0, 1, 0, 1)[beat]
            if f % 6 == 0:
                self._spawn('note', side=random.choice((-1, 1)))
        elif m == 'cheer':
            beat = (f // 3) % 2
            pose.update(eyes='happy', wings='up' if beat else 'out', beak='open', cheeks=1)
            lift = 2 if beat else 0
            if f % 4 == 0:
                self._spawn('spark', side=random.choice((-1, 1)))
        elif m == 'sleep':
            pose.update(feet='tuck', by=2, eyes='closed', sq=1 if (f // 15) % 2 else 0)
            if self.kind == 'mecha':
                pose['form'] = 'dig'                     # 睡觉时是挖掘机
            if f % 18 == 0:
                self._spawn('zed', side=1, vy=-0.6, vx=0.5, life=2.2)
            if now - self.last_touch < 1:
                self._wake()
        elif m == 'alert' and self.kind == 'mecha':  # 红色警报：警灯闪、双眼变红、摆出战斗姿态
            pose.update(feet='wide', wings='guard', eyes='wide', siren=1 + (f // 2) % 2,
                        beak='open' if (f // 3) % 2 else 'closed', by=1 if t < 0.25 else 0)
            if f % 5 == 0:
                self._spawn('spark', side=random.choice((-1, 1)), vy=-0.4, life=0.5)
        elif m == 'alert':
            period = 0.6
            p = (t % period) / period
            air = 0.12 < p < 0.88
            lift = int(round(8 * 4 * p * (1 - p))) if air else 0
            pose.update(eyes='wide', beak='open', wings='up' if air else 'down',
                        sq=0 if air else 2, hat=-1 if lift > 5 else 0)
        elif m == 'hop':
            lift = int(round(3 * math.sin(math.pi * min(1.0, t / self.mode_dur))))
            pose.update(eyes='happy' if lift else 'open', wings='out' if lift else 'down')
        elif m == 'happy':
            beat = (f // 3) % 2
            pose.update(eyes='happy', wings='leftup' if beat else 'rightup', beak='open', cheeks=1)
            lift = beat
            if f % 4 == 0:
                self._spawn('heart', side=random.choice((-1, 1)))
        elif m == 'wave':
            beat = (f // 4) % 2
            pose.update(eyes='happy', wings='rightup' if beat else 'down', beak='open' if beat else 'closed')
        elif m == 'drink':
            sip = t > 1.4
            pose.update(prop='cup', wings='hold', eyes='happy' if sip else 'open', tilt=1 if sip else 0)
            if f % 7 == 0:
                self._spawn('steam', side=1, dx=self.S(4), vy=-0.8, vx=0.1, life=1.0)
        elif m == 'drag':
            beat = (f // 2) % 2
            pose.update(feet='dangle', wings='up' if beat else 'out', eyes='worried', beak='open')
            if f % 10 == 0:
                self._spawn('drop', side=random.choice((-1, 1)), vy=0.2, life=0.8)
        elif m == 'fall':
            self.vy = min(self.vy + self.S(2.4), self.S(38))
            ground = self.ground_y()
            self.y = min(ground, self.y + self.vy)
            self._place()
            pose.update(feet='dangle', wings='up' if (f // 2) % 2 else 'out', eyes='wide', beak='open')
            if self.y >= ground:
                self.vy = 0
                self._save_x()
                self.set_mode('land', 0.4)
        elif m == 'land':
            pose.update(sq=2 if t < 0.15 else 1, eyes='happy', wings='out')
        elif m == 'stretch':                         # 伸懒腰
            up = t < self.mode_dur * 0.7
            pose.update(sq=-1 if up else 1, wings='up' if up else 'down',
                        eyes='closed' if up else 'happy', beak='open' if up else 'closed')
        elif m == 'yawn' and self.kind == 'mecha':   # 变形：蹲下 → 火花 → 挖掘机
            if t < 0.6:
                pose.update(feet='tuck', eyes='blink' if t < 0.3 else 'closed', sq=1)
            else:
                pose.update(form='dig', eyes='open', sq=0)
                if not self.mode_kw.get('burst'):
                    self.mode_kw['burst'] = True
                    for _ in range(6):
                        self._spawn('spark', side=random.choice((-1, 1)), vy=random.uniform(-1.4, -0.4), life=0.7)
        elif m == 'unfold':                          # 挖掘机变回机甲
            if t < 0.35:
                pose.update(form='dig', eyes='open')
                if not self.mode_kw.get('burst'):
                    self.mode_kw['burst'] = True
                    for _ in range(6):
                        self._spawn('spark', side=random.choice((-1, 1)), vy=random.uniform(-1.4, -0.4), life=0.7)
            else:
                pose.update(feet='tuck', eyes='happy', sq=1)
        elif m == 'yawn':                            # 打哈欠，然后睡觉
            pose.update(eyes='closed', beak='open' if t < 1.0 else 'closed', sq=1 if t > 0.5 else 0,
                        feet='tuck' if t > 1.0 else 'stand', by=2 if t > 1.0 else 0)
        elif m == 'sneeze':                          # 打喷嚏
            if t < 0.6:
                pose.update(eyes='closed', sq=1, beak='closed', nod=1 if t > 0.3 else 0)
            else:
                pose.update(eyes='wide', beak='open', bx=(-1, 1)[f % 2], wings='out')
                if f % 3 == 0:
                    self._spawn('drop', side=self.face, dx=self.S(16), vy=0.4, vx=self.face * 1.2, life=0.6)
        elif m == 'read':                            # 看图纸
            pose.update(prop='paper', eyes='down', nod=1, wings='out' if self.kind == 'duck' else 'down',
                        tilt=(0, 0, 1, 0, 0, -1)[(f // 12) % 6])
            if (f // 20) % 4 == 3 and self.kind != 'mecha':
                pose.update(eyes='open', nod=0)
            if self.kind == 'mecha':                   # 激光来回扫过图纸
                k = (f // 2) % 14
                pose.update(scan=k if k < 8 else 14 - k, nod=0, tilt=0)
        elif m == 'bath':                            # 泡澡
            pose.update(prop='tub', by=2, eyes='happy' if (f // 25) % 3 else 'closed', cheeks=1,
                        tilt=(0, 1, 0, -1)[(f // 10) % 4])
            if f % 9 == 0:
                self._spawn('steam', side=random.choice((-1, 1)), vy=-0.6, vx=0.05, life=1.4)
        elif m == 'peck':                            # 小鸭啄啄 / 卡皮巴拉吃草
            down = (f // 4) % 2
            pose.update(nod=2 if down else 0, beak='open' if down else 'closed', eyes='happy' if down else 'open')
        elif m == 'boost':                           # 火箭推进：飞起来再落下
            lift = int(round(10 * math.sin(math.pi * min(1.0, t / self.mode_dur))))
            pose.update(feet='dangle' if lift > 1 else 'stand', wings='up', beak='open',
                        eyes='happy' if lift > 4 else 'open')
            if f % 3 == 0 and lift > 1:
                self._spawn('spark', side=random.choice((-1, 1)), vy=0.8, life=0.6)
        elif m == 'worried':                         # 着急（逾期、退回）
            pose.update(eyes='worried', beak='open', bx=(-1, 0, 1, 0)[(f // 2) % 4], wings='out')
            if f % 8 == 0:
                self._spawn('drop', side=random.choice((-1, 1)), vy=0.3, life=0.9)

        if phones and m in ('idle', 'sit', 'walk', 'look', 'hop', 'wave'):
            pose['prop'] = 'phones'
        if self.kind == 'mecha':
            pose['kind'] = 'mecha'
            if pose.get('feet') == 'dangle':
                pose['jet'] = 1 + f % 2               # 悬空时脚底喷火，两帧交替闪
            fast = m in ('walk', 'drag', 'fall', 'boost', 'alert', 'dance')
            pose['flap'] = (f // (2 if fast else 5)) % 2   # 围巾飘动：跑动 / 飞起来时更快
        self.lift = lift
        img = self._pose_image(pose)
        self.canvas.itemconfigure(self.pet_item, image=img)
        self.canvas.coords(self.pet_item, self.pet_x0, self.pet_y0 - lift * self.scale)
        self._overlays(now)
        self._step_effects()

    def _blink(self, pose, now):
        if now < self.blink_until:
            if pose.get('eyes') == 'open':
                pose['eyes'] = 'blink'
        elif random.random() < 0.025:
            self.blink_until = now + 0.16

    def _wake(self, line: str | None = None) -> None:
        """从睡觉中醒来：机甲先从挖掘机变回来，其余直接挥手。"""
        self.touch()
        self.set_mode('unfold' if self.kind == 'mecha' else 'wave', 0.8 if self.kind == 'mecha' else 1.4)
        if line:
            self.say(line, 2.5)

    def _mode_done(self, mode: str) -> None:
        now = time.monotonic()
        if mode == 'alert':
            self.open_panel()
        if mode == 'look':
            self.look = 0
        if mode == 'yawn':
            self.set_mode('sleep')
            return
        self.set_mode('idle')
        self.next_act = now + random.uniform(4, 10)

    def _decide(self, now: float) -> None:
        """待机时随机挑点事做。"""
        self.next_act = now + random.uniform(5, 12)
        if self.focus_end:
            return
        if self.v_water.get() and now >= self.water_next:
            self.water_next = now + 3600
            self.set_mode('drink', 4.0)
            self.say(DRINK_LINE.get(self.kind, DRINK_LINE['duck']), 4)
            return
        if now - self.last_touch > 300 and not self.panel_open:
            self.set_mode('yawn', 1.8)
            return
        weights = {k: v for k, v in PET_WEIGHTS[self.kind].items() if k != 'walk'}
        options = list(weights.items())
        walk_weight = PET_WEIGHTS[self.kind]['walk']
        if any((due_seconds(t) or 1) <= 0 for t in self.todos if t['due']):
            options.append(('worry', 3))
        if self.v_wander.get() and not self.panel_open and not self.dragging:
            options.append(('walk', walk_weight))
        choice = random.choices([o[0] for o in options], [o[1] for o in options])[0]
        if choice == 'walk':
            self._start_walk()
        elif choice == 'look':
            self.set_mode('look', 2.2)
        elif choice == 'sit':
            self.set_mode('sit', random.uniform(5, 10))
        elif choice == 'quip' and not self.panel_open:
            self.say(pick_saying(self.kind, self.todos), 4)
        elif choice in PET_ACTIONS:
            self.do(choice, by_user=False)

    def do(self, action: str, by_user: bool = True) -> None:
        """做一个动作（菜单「更多动作」和随机待机都走这里）。"""
        if by_user:
            self.touch()
        if action == 'worry':
            late = [t for t in self.todos if t['due'] and (due_seconds(t) or 1) <= 0]
            self.set_mode('worried', 2.6)
            if late:
                self.say(f"{_title(late[0]['label'], 12)} 已经逾期了……", 4)
            return
        dur, lines, _labels = PET_ACTIONS.get(action, (2.0, {}, {}))
        self.set_mode(action, dur)
        line = lines.get(self.kind)
        if line and not self.panel_open:
            self.say(line, min(dur, 3.5))

    def _start_walk(self) -> None:
        left, _top, right, _bottom = self.work_area()
        lo, hi = left - self.pet_x0 + self.S(4), right - self.pet_x0 - self.pet_w - self.S(4)
        if not (lo <= self.x <= hi) or self.y != self.ground_y():
            return
        dist = random.randint(self.S(60), self.S(260))
        d = random.choice((-1, 1))
        if self.x + d * dist > hi or self.x + d * dist < lo:
            d = -d
        target = max(lo, min(hi, self.x + d * dist))
        if target != self.x:
            self.set_mode('walk', dir=1 if target > self.x else -1, to=int(target))
            self.face = 1 if target > self.x else -1

    def _save_x(self) -> None:
        self.cfg['pet_x'] = int(self.x)
        self.on_save()

    # ---- 叠加层：角标、「!」、专注计时 ----
    def head_top(self) -> int:
        return self.pet_y0 + HEAD_TOP.get(self.kind, 2) * self.scale

    def _overlays(self, now: float) -> None:
        c = self.canvas
        lift_px = self.lift * self.scale
        hx = self.W // 2
        if self.mode == 'alert':
            c.coords(self.bang_item, hx, self.head_top() - lift_px - self.S(4))
            c.itemconfigure(self.bang_item, state='normal')
        else:
            c.itemconfigure(self.bang_item, state='hidden')

        n = len(self.todos)
        if n != self.badge_n:
            self.badge_n = n
            c.delete('badge')
            if n:
                r = self.S(10)
                c.create_oval(-r, -r, r, r, fill='#e5383b', outline=C['line'], width=max(1, self.S(2)),
                              tags=('badge',))
                c.create_text(0, 0, text='99+' if n > 99 else str(n), fill='#ffffff', font=self.f_badge,
                              tags=('badge',))
                self.badge_pos = (0, 0)
        if n:
            gx, gy = badge_at(self.kind, self.face)
            bx = self.pet_x0 + gx * self.scale
            by = self.pet_y0 + gy * self.scale - lift_px
            ox, oy = self.badge_pos
            if (bx, by) != (ox, oy):
                c.move('badge', bx - ox, by - oy)
                self.badge_pos = (bx, by)
            c.tag_raise('badge')

        c.delete('pill')
        if self.focus_end:
            left = self.focus_end - time.time()
            if left <= 0:
                self._focus_finished()
            elif not self.panel_open and now >= self.say_until:
                mm, ss = divmod(int(left), 60)
                text = f'专注中 {mm:02d}:{ss:02d}'
                y = self.head_top() - self.S(16)
                w = self.f_meta.measure(text) + self.S(16)
                self._rrect(hx - w // 2, y - self.S(10), hx + w // 2, y + self.S(10), self.S(9),
                            fill='#1c4fb8', outline=C['line'], width=max(1, self.S(2)), tags=('pill',))
                c.create_text(hx, y, text=text, fill='#ffffff', font=self.f_meta, tags=('pill',))

        if self.say_until and now >= self.say_until:
            self.say_until = 0.0
            c.delete('say')
        if not self.say_until and self.say_queue and not self.panel_open and self.mode != 'alert':
            self.say(self.say_queue.pop(0), 4)

    # ---- 特效粒子 ----
    def _spawn(self, name, side=1, dx=None, vx=None, vy=-1.2, life=1.3, y=None) -> None:
        hx = self.W // 2
        x = hx + side * (dx if dx is not None else random.randint(self.S(18), self.S(42)))
        if y is None:
            y = self.head_top() - self.lift * self.scale + random.randint(self.S(4), self.S(24))
        item = self.canvas.create_image(x, y, image=self.fx_img[name], tags=('fx',))
        self.effects.append({'item': item, 'vx': (vx if vx is not None else side * 0.4) * self.scale,
                             'vy': vy * self.scale, 'end': time.monotonic() + life})

    def _step_effects(self) -> None:
        now = time.monotonic()
        alive = []
        for e in self.effects:
            if now >= e['end']:
                self.canvas.delete(e['item'])
                continue
            self.canvas.move(e['item'], e['vx'], e['vy'])
            alive.append(e)
        self.effects = alive

    # ---- 说话气泡 ----
    def _rrect(self, x0, y0, x1, y1, r, **kw):
        pts = [x0 + r, y0, x1 - r, y0, x1, y0, x1, y0 + r, x1, y1 - r, x1, y1,
               x1 - r, y1, x0 + r, y1, x0, y1, x0, y1 - r, x0, y0 + r, x0, y0]
        return self.canvas.create_polygon(pts, smooth=True, **kw)

    def say(self, text: str, secs: float = 4.0) -> None:
        if not self.root or self.panel_open or not text:
            return
        c = self.canvas
        c.delete('say')
        hx = self.W // 2
        bottom = self.head_top() - self.S(18)
        tid = c.create_text(hx, bottom - self.S(10), text=text, width=self.S(196), font=self.f_say,
                            fill='#24180a', anchor='s', justify='center', tags=('say',))
        x0, y0, x1, y1 = c.bbox(tid)
        pad = self.S(10)
        line = max(1, self.S(2))
        sh = self.S(3)
        self._rrect(x0 - pad + sh, y0 - pad + sh, x1 + pad + sh, y1 + pad + sh, self.S(10),
                    fill=C['line'], outline=C['line'], tags=('say',))
        self._rrect(x0 - pad, y0 - pad, x1 + pad, y1 + pad, self.S(10),
                    fill='#ffffff', outline=C['line'], width=line, tags=('say',))
        tail = [hx - self.S(7), y1 + pad - line, hx + self.S(7), y1 + pad - line, hx, y1 + pad + self.S(9)]
        c.create_polygon(tail, fill='#ffffff', outline=C['line'], width=line, tags=('say',))
        c.create_line(hx - self.S(6), y1 + pad - line, hx + self.S(6), y1 + pad - line,
                      fill='#ffffff', width=line + 1, tags=('say',))
        c.tag_raise(tid)
        c.tag_bind('say', '<ButtonRelease-1>', lambda e: c.delete('say'))
        self.say_until = time.monotonic() + secs

    def announce(self, text: str) -> None:
        """要说的话排队：气泡正显示别的、或者面板开着时，等它结束再说。"""
        if not text:
            return
        if self.say_until or self.panel_open or self.mode == 'alert':
            if text not in self.say_queue and len(self.say_queue) < 6:
                self.say_queue.append(text)
        else:
            self.say(text, 4)

    def quip(self) -> None:
        self.touch()
        self.set_mode('wave', 1.4)
        self.say(pick_saying(self.kind, self.todos), 4)

    # ---- 待办面板 ----
    def open_panel(self) -> None:
        self.canvas.delete('say')
        self.say_until = 0.0
        self.panel_open = True
        self.panel_sig = None
        self._draw_panel()

    def close_panel(self) -> None:
        self.panel_open = False
        self.fresh = []
        self.panel_sig = None
        self.canvas.delete('panel')

    def toggle_panel(self) -> None:
        self.touch()
        if self.panel_open:
            self.close_panel()
        else:
            self.open_panel()

    def _ordered(self) -> list[dict]:
        fresh = set(self.fresh)
        return [t for t in self.todos if t['key'] in fresh] + [t for t in self.todos if t['key'] not in fresh]

    def _elide(self, text: str, font, width: int) -> str:
        if font.measure(text) <= width:
            return text
        while text and font.measure(text + '…') > width:
            text = text[:-1]
        return text + '…'

    def _draw_panel(self) -> None:
        c, S = self.canvas, self.S
        items = self._ordered()
        sig = (tuple(t['key'] for t in items), tuple(self.fresh), self.have_data)
        if sig == self.panel_sig:
            return
        self.panel_sig = sig
        c.delete('panel')
        if not self.panel_open:
            return
        shown = items[:4]
        rest = len(items) - len(shown)
        pw = S(258)
        x0 = (self.W - pw) // 2
        x1 = x0 + pw
        head_h, row_h, foot_h = S(36), S(46), S(48)
        body_h = len(shown) * row_h if shown else S(54)
        h = head_h + body_h + (S(22) if rest > 0 else 0) + foot_h
        bottom = self.head_top() - S(16)
        y0 = bottom - h
        line = max(1, S(2))
        sh = S(4)
        T = ('panel',)

        self._rrect(x0 + sh, y0 + sh, x1 + sh, bottom + sh, S(12), fill=C['line'], outline=C['line'], tags=T)
        self._rrect(x0, y0, x1, bottom, S(12), fill='#ffffff', outline=C['line'], width=line, tags=T)
        hx = self.W // 2
        c.create_polygon(hx - S(8), bottom - line, hx + S(8), bottom - line, hx, bottom + S(10),
                         fill='#ffffff', outline=C['line'], width=line, tags=T)
        c.create_line(hx - S(7), bottom - line, hx + S(7), bottom - line, fill='#ffffff', width=line + 1, tags=T)

        # 标题栏
        if self.fresh:
            title, dot = f'{len(self.fresh)} 条新的待办！', '#e5383b'
        else:
            title, dot = f'我的待办 {len(items)} 项', C['hat']
        cy = y0 + head_h // 2 + S(1)
        c.create_oval(x0 + S(13), cy - S(4), x0 + S(21), cy + S(4), fill=dot, outline='', tags=T)
        c.create_text(x0 + S(28), cy, text=title, anchor='w', font=self.f_title, fill='#172337', tags=T)
        c.create_text(x1 - S(16), cy, text='×', font=self.f_title, fill='#8aa0bb',
                      tags=('panel', 'pclose'))
        c.tag_bind('pclose', '<ButtonRelease-1>', lambda e: self.close_panel())
        c.create_line(x0 + line, y0 + head_h, x1 - line, y0 + head_h, fill='#efe7d6', tags=T)

        y = y0 + head_h
        if not shown:
            msg = ('现在没有待办，安心画图～' if self.have_data
                   else '还没拿到待办数据，登录协同台后我就能帮你盯着')
            c.create_text(hx, y + body_h // 2, text=msg, width=pw - S(30), justify='center',
                          font=self.f_meta, fill='#52627a', tags=T)
        fresh = set(self.fresh)
        for i, item in enumerate(shown):
            tag = f'row{i}'
            tags = ('panel', tag)
            bg = c.create_rectangle(x0 + line + S(2), y + S(2), x1 - line - S(2), y + row_h - S(2),
                                    fill='#ffffff', outline='', tags=tags)
            soft, strong = ICON_COLORS.get(item['kind'], ICON_COLORS['task'])
            ix, iy = x0 + S(14), y + row_h // 2
            c.create_rectangle(ix, iy - S(11), ix + S(22), iy + S(11), fill=soft, outline='', tags=tags)
            c.create_text(ix + S(11), iy, text=item['icon'], font=self.f_badge, fill=strong, tags=tags)
            tx = ix + S(30)
            avail = x1 - S(14) - tx
            if item['key'] in fresh:
                c.create_rectangle(tx, iy - S(15), tx + S(17), iy - S(1), fill='#e5383b', outline='', tags=tags)
                c.create_text(tx + S(8.5), iy - S(8), text='新', font=self.f_badge, fill='#ffffff', tags=tags)
                lx, lav = tx + S(21), avail - S(21)
            else:
                lx, lav = tx, avail
            c.create_text(lx, iy - S(8), text=self._elide(item['label'], self.f_row, lav), anchor='w',
                          font=self.f_row, fill='#172337', tags=tags)
            late = is_late(item)
            meta = item['meta']
            if item['due']:
                meta += f" · {'已逾期 ' if late else '截止 '}{short_time(item['due'])}"
            c.create_text(tx, iy + S(10), text=self._elide(meta or KIND_NAME.get(item['kind'], ''), self.f_meta, avail),
                          anchor='w', font=self.f_meta, fill='#a72835' if late else '#52627a', tags=tags)
            if i:
                c.create_line(x0 + S(12), y, x1 - S(12), y, fill='#f2ede2', tags=T)
            c.tag_bind(tag, '<Enter>', lambda e, b=bg: c.itemconfigure(b, fill='#fff8db'))
            c.tag_bind(tag, '<Leave>', lambda e, b=bg: c.itemconfigure(b, fill='#ffffff'))
            c.tag_bind(tag, '<ButtonRelease-1>', lambda e, it=item: self._open_item(it))
            y += row_h
        if rest > 0:
            c.create_text(x0 + S(14), y + S(10), text=f'还有 {rest} 项，打开协同台查看全部', anchor='w',
                          font=self.f_meta, fill='#52627a', tags=T)
            y += S(22)

        by0, by1 = y + S(8), y + foot_h - S(10)
        self._rrect(x0 + S(12), by0, x1 - S(12), by1, S(8), fill='#1c55cb', outline=C['line'],
                    width=line, tags=('panel', 'popen'))
        c.create_text(hx, (by0 + by1) // 2, text='打开工程协同台', font=self.f_row, fill='#ffffff',
                      tags=('panel', 'popen'))
        c.tag_bind('popen', '<Enter>', lambda e: c.itemconfigure('popen&&!text', fill='#1646aa'))
        c.tag_bind('popen', '<Leave>', lambda e: c.itemconfigure('popen&&!text', fill='#1c55cb'))
        c.tag_bind('popen', '<ButtonRelease-1>', lambda e: self._open_item(None))
        c.tag_raise('panel')

    def _open_item(self, item) -> None:
        self.touch()
        kind, item_id = (item['kind'], item['id']) if item else ('', 0)
        self.close_panel()
        self.set_mode('wave', 1.2)
        self._call(self.on_open, kind, item_id)

    @staticmethod
    def _call(fn, *args) -> None:
        threading.Thread(target=fn, args=args, daemon=True).start()

    # ---- 数据 ----
    def _on_feed(self, raw) -> None:
        try:
            st = json.loads(raw) if isinstance(raw, str) else raw
        except ValueError:
            return
        if not isinstance(st, dict) or not st.get('user'):
            return                      # 没登录 / 脏数据：别当成「待办全清空」，否则重新登录会误报一堆新待办
        todos, events = self.tracker.update(st)
        self.todos = todos
        self.have_data = True
        keys = {t['key'] for t in todos}
        self.fresh = [k for k in self.fresh if k in keys]
        self.react(events)
        if self.panel_open:
            self._draw_panel()

    def react(self, events: list[dict]) -> None:
        """平台动态 → 系统通知 + 小鸭反应。新待办最优先（跳 + 弹面板），其次着急、欢呼，其余说一句。"""
        if not events:
            return
        news = [e for e in events if e['level'] == 'new']
        bad = [e for e in events if e['level'] == 'bad']
        good = [e for e in events if e['level'] == 'good']
        for e in events:
            if e.get('notify') and e['level'] != 'new':
                self._call(self.on_notify, e['title'], e['body'])
        if news:
            self.fresh = [e['key'] for e in news] + [k for k in self.fresh if k not in {e['key'] for e in news}]
            self._alert(news)
        elif bad:
            self.touch()
            self.set_mode('worried', 2.6)
        elif good:
            self.touch()
            self.set_mode('cheer', 2.6)
        for e in events:
            if e['level'] != 'new' or e['kind'] == 'returned':
                self.announce(e.get('say'))

    def _alert(self, news: list[dict]) -> None:
        self.touch()
        self.close_panel_keep_fresh()
        self.canvas.delete('say')
        self.say_until = 0.0
        self.set_mode('alert', 2.4)
        if self.kind in ALERT_LINE:
            self.say(ALERT_LINE[self.kind], 2.3)
        first = news[0]
        if len(news) == 1:
            title, body = first['title'], first['body']
        else:
            title, body = f'{len(news)} 条新的待办', f"{first['body']} 等 {len(news)} 项"
        self._call(self.on_notify, title, body)

    def close_panel_keep_fresh(self) -> None:
        self.panel_open = False
        self.panel_sig = None
        self.canvas.delete('panel')

    # ---- 鼠标 ----
    def _press(self, event) -> None:
        self.press = (event.x_root, event.y_root, self.x, self.y)
        self.dragging = False

    def _drag_motion(self, event) -> None:
        if not self.press:
            return
        px, py, x0, y0 = self.press
        dx, dy = event.x_root - px, event.y_root - py
        if not self.dragging and abs(dx) + abs(dy) > self.S(5):
            self.dragging = True
            self.touch()
            self.canvas.delete('say')
            self.say_until = 0.0
            self.close_panel()
            self.set_mode('drag')
        if self.dragging:
            self.x, self.y = x0 + dx, y0 + dy
            self._place()

    def _release(self, event) -> None:
        if not self.press:
            return
        self.press = None
        if self.dragging:
            self.dragging = False
            left, _top, right, _bottom = self.work_area()
            center = self.x + self.W // 2
            if left <= center <= right and self.y < self.ground_y():
                self.vy = 0.0
                self.set_mode('fall')
            else:                       # 拖到别的屏幕上就停在那儿
                self.y = min(self.y, self.ground_y())
                self._place()
                self._save_x()
                self.set_mode('land', 0.4)
            return
        if self.click_job:              # 第二下：双击 → 跳舞
            self.root.after_cancel(self.click_job)
            self.click_job = None
            self.dance()
            return
        self.click_job = self.root.after(240, self._single_click)

    def _single_click(self) -> None:
        self.click_job = None
        self.touch()
        if self.mode == 'sleep':
            self._wake('变形！机甲模式启动' if self.kind == 'mecha' else '嗯…醒啦！')
            return
        if self.mode in ('idle', 'sit', 'look', 'walk', 'wave'):
            if self.mode == 'walk':
                self._save_x()
            self.set_mode('hop', 0.35)
        self.toggle_panel()

    def _hover(self, event) -> None:
        if self.press:
            return
        now = time.monotonic()
        if self.hover_at is None or now - self.pet_t0 > 1.4:
            self.pet_t0, self.pet_dist, self.hover_at = now, 0.0, (event.x, event.y)
            return
        hx, hy = self.hover_at
        self.pet_dist += abs(event.x - hx) + abs(event.y - hy)
        self.hover_at = (event.x, event.y)
        if self.pet_dist > self.S(260) and self.mode not in ('drag', 'fall', 'alert', 'happy'):
            self.pet_dist, self.pet_t0 = 0.0, now
            if self.mode == 'sleep' and self.kind == 'mecha':
                self._wake('收到摸摸，机甲模式启动！')
                return
            woke = self.mode == 'sleep'
            self.touch()
            self.set_mode('happy', 1.8)
            if woke:
                self.say('被摸醒了～嘿嘿', 2.5)

    def _menu(self, event) -> None:
        self.touch()
        m = tk.Menu(self.root, tearoff=0)
        m.add_command(label=f'我的待办（{len(self.todos)}）', command=self.toggle_panel)
        m.add_command(label='打开工程协同台', command=lambda: self._open_item(None))
        m.add_separator()
        m.add_command(label='跳支舞', command=self.dance)
        m.add_command(label='说句话', command=self.quip)
        more = tk.Menu(m, tearoff=0)
        for action, (_dur, _lines, labels) in PET_ACTIONS.items():
            if self.kind in labels:
                more.add_command(label=labels[self.kind], command=lambda a=action: self.do(a))
        m.add_cascade(label='更多动作', menu=more)
        if self.mode == 'sleep':
            m.add_command(label='叫醒它', command=lambda: self._wake())
        else:
            m.add_command(label='睡一会儿', command=self.nap)
        m.add_checkbutton(label='到处溜达', variable=self.v_wander, command=self._toggle_wander)
        m.add_separator()
        if self.focus_end:
            left = max(1, int((self.focus_end - time.time() + 59) // 60))
            m.add_command(label=f'结束专注（还剩 {left} 分钟）', command=self.stop_focus)
        else:
            m.add_command(label=f'专注 {self.FOCUS_MIN} 分钟', command=self.start_focus)
        m.add_checkbutton(label='每小时提醒喝水', variable=self.v_water, command=self._toggle_water)
        m.add_separator()
        kinds = tk.Menu(m, tearoff=0)
        for key, name in PETS.items():
            kinds.add_radiobutton(label=name, value=key, variable=self.v_kind,
                                  command=lambda k=key: self.set_kind(k))
        m.add_cascade(label='换角色', menu=kinds)
        sizes = tk.Menu(m, tearoff=0)
        for key, (name, _) in SIZES.items():
            sizes.add_radiobutton(label=name, value=key, variable=self.v_size,
                                  command=lambda k=key: self.set_size(k))
        m.add_cascade(label='大小', menu=sizes)
        m.add_separator()
        for label, fn in self.extra_menu:
            m.add_command(label=label, command=fn)
        m.add_command(label=self.hide_label, command=lambda: self._call(self.on_hide))
        try:
            m.tk_popup(event.x_root, event.y_root)
        finally:
            m.grab_release()

    # ---- 菜单功能 ----
    def dance(self) -> None:
        self.touch()
        self.canvas.delete('say')
        self.set_mode('dance', 3.6)

    def nap(self) -> None:
        self.close_panel()
        self.set_mode('sleep')
        self.last_touch = time.monotonic() - 2

    def _toggle_wander(self) -> None:
        on = bool(self.v_wander.get())
        self.cfg['pet_wander'] = on
        self.on_save()
        self.say('那我去散散步～' if on else '好，我就待在这儿', 2.5)

    def _toggle_water(self) -> None:
        on = bool(self.v_water.get())
        self.cfg['pet_water'] = on
        self.on_save()
        if on:
            self.water_next = time.monotonic() + 3600
            self.set_mode('drink', 3.0)
            self.say('好的！每小时提醒你喝一次水', 3)
        else:
            self.say('喝水提醒已关闭', 2.5)

    def start_focus(self) -> None:
        self.touch()
        self.close_panel()
        self.focus_end = time.time() + self.FOCUS_MIN * 60
        if self.mode == 'walk':
            self._save_x()
        self.set_mode('hop', 0.35)
        self.say(f'开始专注 {self.FOCUS_MIN} 分钟，我帮你看着时间', 3)

    def stop_focus(self) -> None:
        self.focus_end = None
        self.set_mode('wave', 1.4)
        self.say('好，先休息一下', 2.5)

    def _focus_finished(self) -> None:
        self.focus_end = None
        self.touch()
        self.close_panel()
        self.set_mode('cheer', 2.6)
        self.say(f'{self.FOCUS_MIN} 分钟到！起来活动一下吧', 6)
        self._call(self.on_notify, '专注结束', f'{self.FOCUS_MIN} 分钟到了，起来活动一下、喝口水吧。')


# ------------------------------------------------------------------ 预览工具
SHEET_POSES = [
    ('待机', {}),
    ('眨眼', {'eyes': 'blink'}),
    ('走路', {'feet': 'stepL', 'by': -1, 'tilt': 1, 'look': 1, 'wings': 'out'}),
    ('跳舞', {'bx': -1, 'tilt': -1, 'eyes': 'happy', 'wings': 'leftup', 'feet': 'stepL', 'beak': 'open', 'cheeks': 1}),
    ('睡觉', {'feet': 'tuck', 'by': 2, 'eyes': 'closed'}),
    ('提醒', {'eyes': 'wide', 'beak': 'open', 'wings': 'up', 'hat': -1}),
    ('被拎起', {'feet': 'dangle', 'wings': 'up', 'eyes': 'worried', 'beak': 'open'}),
    ('喝水', {'prop': 'cup', 'wings': 'hold', 'eyes': 'happy', 'tilt': 1}),
    ('专注', {'prop': 'phones', 'eyes': 'happy'}),
    ('伸懒腰', {'sq': -1, 'wings': 'up', 'eyes': 'closed', 'beak': 'open'}),
    ('看图纸', {'prop': 'paper', 'wings': 'out', 'eyes': 'down', 'nod': 1}),
    ('泡澡', {'prop': 'tub', 'by': 2, 'eyes': 'happy', 'cheeks': 1}),
]


def write_png(path: str, width: int, height: int, rgba_rows) -> None:
    import struct
    import zlib
    raw = b''.join(b'\x00' + bytes(row) for row in rgba_rows)

    def chunk(kind, data):
        return (struct.pack('>I', len(data)) + kind + data
                + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff))
    with open(path, 'wb') as fh:
        fh.write(b'\x89PNG\r\n\x1a\n'
                 + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0))
                 + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


PET_WEIGHTS = {   # 每个角色的「性格」：待机时各种动作出现的比例（walk 只在「到处溜达」打开时才参与）
    'duck': dict(look=14, sit=10, blinkonly=16, quip=12, dance=5, wave=4, stretch=5, sneeze=2, read=5, bath=3, peck=6, walk=30),
    'mecha': dict(look=10, sit=6, blinkonly=14, quip=12, dance=6, wave=4, stretch=4, sneeze=2, read=7, bath=3, peck=5,
                  boost=5, walk=26),
}


def export_lines(path: str) -> None:
    """把台词、动作表、性格权重导出成 pet_lines.js，给 Mac 版和预览页用（改了这里的台词后重新导出一次）。"""
    data = {'pets': PETS, 'quips': QUIPS, 'pet_quips': PET_QUIPS, 'actions': PET_ACTIONS,
            'drink': DRINK_LINE, 'hello': HELLO_LINE, 'weights': PET_WEIGHTS}
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write('/* 自动生成，不要手改：python desktop/desk_pet.py --lines desktop/pet_lines.js */\n')
        fh.write('window.PetLines = ' + json.dumps(data, ensure_ascii=False, indent=1) + ';\n')


def export_sheet(path: str, scale: int = 5) -> None:
    grids = ([render(p) for _, p in SHEET_POSES] + [render({**p, 'kind': 'mecha'}) for _, p in SHEET_POSES]
             + [render({'kind': 'mecha', 'feet': 'dangle', 'jet': 2, 'wings': 'up', 'eyes': 'happy'}),
                render({'kind': 'mecha', 'feet': 'wide', 'wings': 'guard', 'eyes': 'wide', 'siren': 1, 'beak': 'open'}),
                render({'kind': 'mecha', 'prop': 'paper', 'eyes': 'down', 'scan': 5}),
                render({'kind': 'mecha', 'form': 'dig', 'eyes': 'closed'})]
             + [fx_grid(n) for n in FX])
    cell = GW * scale + 10
    cols = 6
    rows_n = (len(grids) + cols - 1) // cols
    width, height = cols * cell, rows_n * cell * 2
    backgrounds = ((233, 238, 245), (40, 48, 64))       # 浅色壁纸 / 深色壁纸各看一遍
    canvas = [[0] * (width * 4) for _ in range(height)]
    for band, bg in enumerate(backgrounds):
        for y in range(band * rows_n * cell, (band + 1) * rows_n * cell):
            for x in range(width):
                canvas[y][x * 4:x * 4 + 4] = [*bg, 255]
        for i, g in enumerate(grids):
            ox = (i % cols) * cell + 5
            oy = band * rows_n * cell + (i // cols) * cell + 5
            for gy, row in enumerate(g.px):
                for gx, color in enumerate(row):
                    if not color:
                        continue
                    rgb = [int(color[k:k + 2], 16) for k in (1, 3, 5)]
                    for sy in range(scale):
                        line = canvas[oy + gy * scale + sy]
                        for sx in range(scale):
                            px = (ox + gx * scale + sx) * 4
                            line[px:px + 4] = [*rgb, 255]
    write_png(path, width, height, canvas)


def _demo() -> None:
    """用假数据跑一只小鸭：6 秒后来两条新待办。macOS 的 Tk 只能在主线程跑，所以这里直接用主线程。"""
    cfg = {'pet': True, 'pet_x': None}
    state = {'user': {'id': 1, 'name': '演示'}, 'projects': [{'id': 1, 'name': '城南综合体'}],
             'tasks': [{'id': 1, 'title': '复核结构图 S-03', 'assignee_id': 1, 'status': 'todo',
                        'project_id': 1, 'due_at': '2026-11-19 18:00'}],
             'sets': [], 'drawings': []}
    pet = DeskPet(cfg, on_open=lambda k, i: print('打开', k, i, flush=True),
                  on_notify=lambda t, b: print('通知', t, b, flush=True), on_save=lambda: None)

    def script():
        time.sleep(1.5)
        pet.feed(json.dumps(state))
        time.sleep(6)
        state['tasks'].append({'id': 2, 'title': '新增：给排水平面图会签', 'assignee_id': 1,
                               'status': 'todo', 'project_id': 1, 'due_at': ''})
        state['sets'].append({'id': 7, 'name': '幕墙节点 第二批', 'current_assignee_id': 1, 'count': 12,
                              'project_id': 1})
        pet.feed(json.dumps(state))
    threading.Thread(target=script, daemon=True).start()
    pet.run()


if __name__ == '__main__':
    try:                                   # 英文 Windows 控制台打印中文不报错
        sys.stdout.reconfigure(errors='replace')
    except (AttributeError, ValueError):
        pass
    if len(sys.argv) > 2 and sys.argv[1] == '--lines':
        export_lines(sys.argv[2])
        print('已导出', sys.argv[2])
    elif len(sys.argv) > 2 and sys.argv[1] == '--sheet':
        export_sheet(sys.argv[2])
        print('已导出', sys.argv[2])
    elif len(sys.argv) > 1 and sys.argv[1] == '--demo':
        _demo()
    else:
        print(__doc__)
