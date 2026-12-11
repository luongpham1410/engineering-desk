"""工程协同台 · Windows 桌面外壳

作用：
  1. 把现有网页装进一个独立窗口，不再依赖浏览器标签页；
  2. 常驻系统托盘，最小化/关闭只是收进托盘，随时点图标回来；
  3. 悬浮桌宠（透明、置顶、可拖动），有新待办时直接冒泡 + 托盘气泡 + 任务栏闪烁；
  4. 单实例；本机可自动拉起 server.py；同事机只需填服务器地址。

运行：pythonw desktop/app.py
"""
from __future__ import annotations

import base64
import ctypes
from contextlib import contextmanager
import http.client
from ctypes import wintypes
from html import escape
import io
from ipaddress import ip_address
import json
import os
import re
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
import urllib.request
from urllib.error import HTTPError, URLError
from pathlib import Path
from urllib.parse import urlsplit

import webview
from PIL import Image, ImageDraw
import pystray

if getattr(sys, 'frozen', False):
    # PyInstaller 打包后，随包资源在 _internal（sys._MEIPASS）里，不在 exe 旁边
    APP_DIR = Path(getattr(sys, '_MEIPASS', Path(sys.executable).parent)) / 'desktop'
else:
    APP_DIR = Path(__file__).resolve().parent
ROOT = APP_DIR.parent
CONF_DIR = Path(os.environ.get('APPDATA') or Path.home()) / 'EngineeringDesk'
CONF_FILE = CONF_DIR / 'settings.json'
ICON_FILE = APP_DIR / 'icon.ico'
LOG_FILE = (CONF_DIR if getattr(sys, 'frozen', False) else APP_DIR) / 'server.log'
VERSION_FILE = APP_DIR / 'version.json'

# 外壳自己的能力版本（托盘 / 桌宠 / 原生提醒）。业务功能在服务端，改那边不用重装。
SHELL_VERSION = '1.3.10'
BROWSER_ARGUMENTS = 'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS'
INHERITED_BROWSER_ARGS = os.environ.get(BROWSER_ARGUMENTS)


def shell_version() -> str:
    try:
        meta = json.loads(VERSION_FILE.read_text(encoding='utf-8'))
        return str(meta.get('shell') or SHELL_VERSION)
    except (OSError, ValueError):
        return SHELL_VERSION


def version_key(text: str) -> tuple:
    """把 1.2.3 这种串变成可比较的元组，认不出来的当 0。"""
    return tuple(int(part) for part in re.findall(r'\d+', text or '')[:3]) or (0,)


MAIN_TITLE = '工程协同台'
PET_TITLE = '工程协同桌宠'
PET_W, PET_H = 147, 190          # 猫咪本体尺寸（k=1），和 assets/pet-cat.png 同比例
PET_MIN_W = 232                  # 窗口最小宽度（k=1）：气泡里的按钮排得下
PET_MAX_H = 560                  # 气泡再长也不超过这个高度，超出部分气泡内部滚
MUTEX_NAME = os.environ.get('DESK_MUTEX') or 'Local\\EngineeringDeskShell'
MAIN_WINDOW_PROP = MUTEX_NAME + '.MainWindow'
FRAME_COLORS = {'dark': '#191a20', 'light': '#f6f7f9'}

DEFAULTS = {
    'server': 'http://127.0.0.1:49183',
    'pet': True,
    'pet_scale': 1.0,
    'minimize_to_tray': True,
    'autostart': False,
    'pet_x': None,
    'pet_y': None,
}

PET_SPLASH = """<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>工程协同桌宠</title>
<style>html,body{height:100%;margin:0;background:#fff;border-radius:18px}</style></head><body></body></html>"""

SPLASH = """<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>工程协同台</title>
<style>
html,body{height:100%;margin:0}
body{display:grid;place-items:center;background:#f4f6fa;color:#52627a;
     font-family:"Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif}
.box{display:grid;justify-items:center;gap:14px}
.mark{width:54px;height:54px;border-radius:13px;background:#1c55cb;color:#fff;display:grid;place-items:center;
      font-size:24px;font-weight:700;box-shadow:0 10px 24px rgba(28,85,203,.22)}
.ring{width:20px;height:20px;border:2px solid #e2e8f0;border-top-color:#1c55cb;border-radius:50%;
      animation:spin .75s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
p{margin:0;font-size:13px}
</style></head><body><div class="box"><div class="mark">工</div><div class="ring"></div>
<p>正在连接工程协同台…</p></div></body></html>"""

ERROR_PAGE = """<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>工程协同台</title>
<style>
html,body{height:100%;margin:0}
body{display:grid;place-items:center;background:#f4f6fa;color:#172337;padding:24px;
     font-family:"Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif}
.card{max-width:520px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:24px;
      box-shadow:0 12px 40px rgba(23,35,55,.08)}
h1{margin:0 0 10px;font-size:19px}
p{margin:0 0 8px;font-size:13px;line-height:1.65;color:#52627a}
code{background:#f2f5fa;border-radius:4px;padding:1px 5px;font-family:Consolas,monospace;color:#172337}
.tip{margin-top:14px;padding:10px 12px;background:#fff3df;border:1px solid #ffdfa5;border-radius:8px;
     color:#78410a;font-size:12.5px;line-height:1.6}
</style></head><body><div class="card"><h1>连不上协同服务</h1>
<p>地址：<code>__SERVER__</code></p><p>原因：__REASON__</p>
<div class="tip">如果这台电脑的浏览器可以打开工作台，请在连接设置中粘贴该网页的网址。</div>
<p><button type="button" onclick="window.pywebview.api.open_connection_settings()">打开连接设置</button></p>
</div></body></html>"""

SETTINGS_HTML = """<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>连接设置</title>
<style>
:root{font-family:"Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif;font-size:13px;color:#172337}
body{margin:0;padding:20px;background:#f4f6fa}
h1{margin:0 0 4px;font-size:17px}
.sub{margin:0 0 16px;color:#52627a;font-size:12.5px}
label{display:block;font-weight:650;margin:0 0 5px;font-size:13px}
input[type=text]{width:100%;box-sizing:border-box;border:1px solid #cbd6e4;border-radius:6px;
  padding:8px 10px;font:inherit;min-height:36px}
.row{display:flex;align-items:center;gap:8px;padding:7px 0;font-size:13px}
.row input{width:16px;height:16px;accent-color:#1c55cb}
.hint{color:#52627a;font-size:12px;margin:6px 0 14px;line-height:1.6}
.actions{display:flex;gap:8px;margin-top:18px}
button{border:1px solid #e2e8f0;background:#fff;border-radius:7px;min-height:36px;padding:6px 14px;
  font:inherit;font-weight:650;cursor:pointer}
button:hover{background:#f7f9fc}
button.primary{background:#1c55cb;border-color:#1c55cb;color:#fff}
button.primary:hover{background:#1646aa}
.msg{margin-top:12px;font-size:12.5px;min-height:18px}
.msg.ok{color:#146650}.msg.bad{color:#a72835}
hr{border:0;border-top:1px solid #e2e8f0;margin:16px 0}
</style></head><body>
<h1>连接设置</h1>
<p class="sub">可以直接粘贴这台电脑浏览器中能打开工作台的完整网址。</p>
<label for="server">服务器地址</label>
<input type="text" id="server" value="__SERVER__" spellcheck="false" autocomplete="off">
<p class="hint">保存时会检查连接。127.0.0.1 指向当前电脑，共享工作台应填写服务器的网址。</p>
<hr>
<label style="margin-bottom:2px">桌面行为</label>
<div class="row"><input type="checkbox" id="pet" __PET__><span>显示桌面桌宠（悬浮在桌面右下角）</span></div>
<div class="row"><input type="checkbox" id="minimize" __MIN__><span>最小化时收进托盘，而不是留在任务栏</span></div>
<div class="row"><input type="checkbox" id="autostart" __AUTO__><span>开机自动启动</span></div>
<div class="actions">
  <button class="primary" id="save">保存</button>
  <button id="test">测试连接</button>
  <button id="close">关闭</button>
</div>
<div class="msg" id="msg"></div>
<script>
const $ = (id) => document.getElementById(id);
async function api(name, ...args){
  try { return await window.pywebview.api[name](...args); }
  catch (error) { return { ok: false, message: String(error) }; }
}
$('test').onclick = async () => {
  const msg = $('msg'); msg.className = 'msg'; msg.textContent = '正在测试…';
  const result = await api('test_server', $('server').value.trim());
  msg.className = 'msg ' + (result && result.ok ? 'ok' : 'bad');
  msg.textContent = result && result.ok ? `连接正常 · ${result.name || ''}` : `连不上：${(result && result.message) || '地址无效'}`;
};
$('save').onclick = async () => {
  const msg = $('msg');
  const payload = {
    server: $('server').value.trim(),
    pet: $('pet').checked,
    minimize_to_tray: $('minimize').checked,
    autostart: $('autostart').checked,
  };
  const result = await api('save_settings', payload);
  msg.className = 'msg ' + (result && result.ok ? 'ok' : 'bad');
  msg.textContent = (result && result.message) || '已保存';
};
$('close').onclick = () => api('close_settings');
</script></body></html>"""


class StartupError(RuntimeError):
    pass


LOG_PATH = (CONF_DIR if getattr(sys, 'frozen', False) else APP_DIR) / 'app.log'


def log(message: str) -> None:
    try:
        LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
        with open(LOG_PATH, 'a', encoding='utf-8') as handle:
            handle.write(f'{time.strftime("%m-%d %H:%M:%S")} {message}\n')
    except OSError:
        pass


# ---------------------------------------------------------------- 设置
def server_origin(value: str) -> str:
    address = value.strip() if isinstance(value, str) else ''
    if not address:
        raise ValueError('请粘贴浏览器中可以打开工作台的网址。')
    if '://' not in address:
        address = 'http://' + address
    try:
        parsed = urlsplit(address)
        host, port = parsed.hostname, parsed.port
        if (parsed.scheme not in ('http', 'https') or not host or parsed.username is not None
                or '\\' in address or any(ord(c) < 32 for c in address)
                or any(c.isspace() or c == '%' for c in host) or port == 0 or parsed.netloc.endswith(':')):
            raise ValueError
        if ':' in host:
            host = f'[{ip_address(host).compressed}]'
        else:
            host = host.encode('idna').decode('ascii')
            if not re.fullmatch(r'[\w.-]+', host, re.ASCII):
                raise ValueError
    except (ValueError, UnicodeError):
        raise ValueError('工作台网址无效，请使用浏览器中的 HTTP 或 HTTPS 地址。') from None
    default_port = 443 if parsed.scheme == 'https' else 80
    suffix = f':{port}' if port and port != default_port else ''
    return f'{parsed.scheme}://{host}{suffix}'


def load_settings() -> dict:
    data = dict(DEFAULTS)
    try:
        saved = json.loads(CONF_FILE.read_text(encoding='utf-8-sig'))
        if isinstance(saved, dict):
            data.update(saved)
    except (OSError, ValueError):
        pass
    try:
        data['server'] = server_origin(data['server'])
    except ValueError:
        data['server'] = ''
    return data


def write_settings(data: dict) -> None:
    CONF_DIR.mkdir(parents=True, exist_ok=True)
    CONF_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')


# ---------------------------------------------------------------- 图标
def draw_icon(size: int = 256) -> Image.Image:
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.23), fill=(28, 85, 203, 255))
    pad, top, bottom = int(size * 0.25), int(size * 0.19), int(size * 0.72)
    d.rounded_rectangle([pad, top, size - pad, bottom], radius=int(size * 0.05), fill=(255, 255, 255, 255))
    for i in range(3):
        y = top + int(size * 0.11) + i * int(size * 0.10)
        d.rounded_rectangle([pad + int(size * 0.07), y, size - pad - int(size * 0.07), y + int(size * 0.030)],
                            radius=int(size * 0.015), fill=(158, 178, 206, 255))
    cx, cy, rr = int(size * 0.71), int(size * 0.71), int(size * 0.18)
    d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=(196, 40, 52, 255), width=max(3, int(size * 0.026)))
    d.ellipse([cx - int(rr * 0.40), cy - int(rr * 0.40), cx + int(rr * 0.40), cy + int(rr * 0.40)],
              fill=(196, 40, 52, 255))
    return img


def ensure_icon() -> Path:
    if ICON_FILE.is_file():
        return ICON_FILE
    try:
        image = draw_icon(256)
        image.save(ICON_FILE, format='ICO',
                   sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    except OSError:
        pass
    return ICON_FILE


# ---------------------------------------------------------------- Win32 小工具
class RECT(ctypes.Structure):
    _fields_ = [('left', ctypes.c_long), ('top', ctypes.c_long),
                ('right', ctypes.c_long), ('bottom', ctypes.c_long)]


class FLASHWINFO(ctypes.Structure):
    _fields_ = [('cbSize', ctypes.c_uint), ('hwnd', ctypes.c_void_p), ('dwFlags', ctypes.c_uint),
                ('uCount', ctypes.c_uint), ('dwTimeout', ctypes.c_uint)]


def dpi_aware() -> None:
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except (AttributeError, OSError):
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except (AttributeError, OSError):
            pass


def work_area() -> tuple[int, int, int, int]:
    rc = RECT()
    try:
        ctypes.windll.user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(rc), 0)
        if rc.right > rc.left and rc.bottom > rc.top:
            return rc.left, rc.top, rc.right, rc.bottom
    except (AttributeError, OSError):
        pass
    user32 = ctypes.windll.user32
    return 0, 0, user32.GetSystemMetrics(0), user32.GetSystemMetrics(1)


def find_window(title: str) -> int:
    try:
        if title == MAIN_TITLE:
            found = []
            @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
            def visit(hwnd, _):
                if ctypes.windll.user32.GetPropW(hwnd, MAIN_WINDOW_PROP):
                    found.append(hwnd)
                    return False
                return True
            ctypes.windll.user32.EnumWindows(visit, 0)
            if found:
                return found[0]
        return int(ctypes.windll.user32.FindWindowW(None, title) or 0)
    except (AttributeError, OSError):
        return 0


def flash_window(hwnd: int) -> bool:
    if not hwnd:
        return False
    try:
        info = FLASHWINFO(ctypes.sizeof(FLASHWINFO), hwnd, 0x00000003 | 0x0000000C, 4, 0)
        ctypes.windll.user32.FlashWindowEx(ctypes.byref(info))
        return True
    except (AttributeError, OSError):
        return False


def is_iconic(hwnd: int) -> bool:
    """窗口真的被最小化了吗——pywebview 自己的 state 未必同步系统状态。"""
    try:
        return bool(hwnd) and bool(ctypes.windll.user32.IsIconic(hwnd))
    except (AttributeError, OSError):
        return False


def is_foreground(hwnd: int) -> bool:
    try:
        return bool(hwnd) and ctypes.windll.user32.GetForegroundWindow() == hwnd
    except (AttributeError, OSError):
        return False


def foreground(hwnd: int) -> None:
    if not hwnd:
        return
    try:
        user32 = ctypes.windll.user32
        user32.ShowWindow(hwnd, 9)          # SW_RESTORE
        user32.SetForegroundWindow(hwnd)
    except (AttributeError, OSError):
        pass


def hide_from_taskbar(hwnd: int) -> None:
    """桌宠只在桌面悬浮，不占任务栏位置。"""
    if not hwnd:
        return
    try:
        user32 = ctypes.windll.user32
        GWL_EXSTYLE, WS_EX_TOOLWINDOW, WS_EX_APPWINDOW = -20, 0x00000080, 0x00040000
        style = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
        user32.SetWindowLongW(hwnd, GWL_EXSTYLE, (style | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW)
    except (AttributeError, OSError):
        pass


# 桌宠窗口取「圆角小卡片」形态：WebView2 在分层窗口里画不出可点击的逐像素透明，
# 用色键抠底虽然好看，但整块窗口会跟着点击穿透（点宠物、点气泡全都没反应）。
# 所以改成普通窗口 + 圆角窗口区域：外形是圆角卡片，点得到、拖得动。
WS_EX_LAYERED = 0x00080000
LWA_COLORKEY = 0x00000001


def round_region(hwnd: int, radius: int = 18) -> bool:
    """把窗口裁成圆角矩形（页面还没报形状时的保底样子）。"""
    if not hwnd:
        return False
    try:
        user32 = ctypes.windll.user32
        gdi32 = ctypes.windll.gdi32
        rect = wintypes.RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(rect))
        width, height = rect.right - rect.left, rect.bottom - rect.top
        if width <= 0 or height <= 0:
            return False
        gdi32.CreateRoundRectRgn.restype = ctypes.c_void_p
        user32.SetWindowRgn.argtypes = [wintypes.HWND, ctypes.c_void_p, ctypes.c_bool]
        user32.SetWindowRgn.restype = ctypes.c_int
        rgn = gdi32.CreateRoundRectRgn(0, 0, width + 1, height + 1, radius, radius)
        if not rgn:
            return False
        if user32.SetWindowRgn(wintypes.HWND(hwnd), ctypes.c_void_p(rgn), True):
            return True          # 成功后区域归窗口所有，不能再自己释放
        gdi32.DeleteObject.argtypes = [ctypes.c_void_p]
        gdi32.DeleteObject(ctypes.c_void_p(rgn))
        return False
    except (AttributeError, OSError):
        return False


def pet_runs(width: int, height: int, path=None, threshold: int = 110, image=None):
    """把桌宠图片的 alpha 轮廓扫成一行行横条，尺寸按真实像素取。

    纯 Python 扫一遍 190 行就够了（几十毫秒），不依赖 numpy——打包时少一个坑。
    image 给了就直接用（服务端那张图，保证和页面看到的完全一致），否则读本地文件。
    """
    try:
        if image is not None:
            im = image.convert('RGBA').resize((max(1, width), max(1, height)), Image.LANCZOS)
        else:
            with Image.open(path or (APP_DIR / 'assets' / 'pet-cat.png')) as raw:
                im = raw.convert('RGBA').resize((max(1, width), max(1, height)), Image.LANCZOS)
    except (OSError, ValueError):
        return []
    data = im.tobytes()
    stride, right = im.width * 4, im.width
    runs = []
    for y in range(im.height):
        base = y * stride
        x = 0
        while x < right:
            if data[base + x * 4 + 3] <= threshold:
                x += 1
                continue
            start = x
            while x < right and data[base + x * 4 + 3] > threshold:
                x += 1
            runs.append((start, y, x, y + 1))
    return runs


def set_pet_region(hwnd: int, width: int, height: int, meta=None, runs=None, radius: int = 24) -> bool:
    """按页面报来的形状裁窗口：猫咪轮廓 + 右下角数字 + 气泡，三者拼起来。

    没有形状信息时退回整窗圆角。区域一旦裁好，窗口外的部分既不显示也不吃鼠标，
    这样既没有白底方块，也不会挡住桌面上的其它窗口。
    """
    if not hwnd or width <= 0 or height <= 0:
        return False
    try:
        gdi32, user32 = ctypes.windll.gdi32, ctypes.windll.user32
        gdi32.CreateRectRgn.restype = ctypes.c_void_p
        gdi32.CreateRoundRectRgn.restype = ctypes.c_void_p
        gdi32.CombineRgn.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int]
        gdi32.CombineRgn.restype = ctypes.c_int
        gdi32.DeleteObject.argtypes = [ctypes.c_void_p]
        user32.SetWindowRgn.argtypes = [wintypes.HWND, ctypes.c_void_p, ctypes.c_bool]
        user32.SetWindowRgn.restype = ctypes.c_int

        total = gdi32.CreateRectRgn(0, 0, 0, 0)
        if not total:
            return False
        pieces = 0

        def merge(piece):
            nonlocal pieces
            if not piece:
                return
            gdi32.CombineRgn(ctypes.c_void_p(total), ctypes.c_void_p(total), ctypes.c_void_p(piece), 2)
            gdi32.DeleteObject(ctypes.c_void_p(piece))
            pieces += 1

        meta = meta or {}
        box = meta.get('pet') or {}
        if 'mask' in meta and box.get('w') and box.get('h'):
            # The browser samples the active sprite frame into (y, x0, x1) strips.
            # Create one native region for all strips without one GDI call per row.
            raw = meta['mask']
            if not isinstance(raw,str) or len(raw)>83000:
                return False
            mask = base64.b64decode(raw,validate=True)
            w,h = int(box['w']),int(box['h'])
            left = round(float(box['cx'])*width-w/2)
            top = height-int(box['bottom'])-h
            xs = [left+round(x*w/192) for x in range(193)]
            ys = [top+round(y*h/208) for y in range(209)]
            rects = bytearray()
            for y,x0,x1 in struct.iter_unpack('BBB',mask):
                if y<208 and x0<x1<=192 and xs[x0]<xs[x1] and ys[y]<ys[y+1]:
                    rects.extend(struct.pack('<4i',xs[x0],ys[y],xs[x1],ys[y+1]))
            if rects:
                header=struct.pack('<4I4i',32,1,len(rects)//16,len(rects),left,top,left+w,top+h)
                gdi32.ExtCreateRegion.argtypes=[ctypes.c_void_p,wintypes.DWORD,ctypes.c_void_p]
                gdi32.ExtCreateRegion.restype=ctypes.c_void_p
                merge(gdi32.ExtCreateRegion(None,len(header)+len(rects),bytes(header+rects)))
        elif runs and box.get('w') and box.get('h'):
            pet_w, pet_h = int(box['w']), int(box['h'])
            left = round(float(box.get('cx') or 0.5) * width - pet_w / 2)
            top = height - int(box.get('bottom') or 0) - pet_h
            for x0, y0, x1, y1 in runs:
                merge(gdi32.CreateRectRgn(left + x0, top + y0, left + x1, top + y1))
        badge = meta.get('badge') or {}
        if badge.get('w') and badge.get('h'):
            # 角标带 scale 动画，量到的尺寸可能只是动画中间态；按档位取一个固定大小，
            # 位置仍以它自己的中心为准，这样数字永远不会被裁掉一角。
            k = float(meta.get('k') or 1)
            size = max(int(badge['w']), round(28 * k))
            cx = float(badge.get('cx') or 0.5) * width
            cy = height - int(badge.get('bottom') or 0) - int(badge['h']) / 2
            merge(gdi32.CreateRoundRectRgn(round(cx - size / 2), round(cy - size / 2),
                                           round(cx + size / 2) + 1, round(cy + size / 2) + 1,
                                           size + 2, size + 2))
        bubble = meta.get('bubble') or {}
        if bubble.get('h'):
            bh = int(bubble['h'])
            bottom = int(bubble.get('bottom') or 0)
            top = max(0, height - bottom - bh)
            merge(gdi32.CreateRoundRectRgn(0, top, width + 1, top + bh + 2, radius, radius))
        if not pieces and 'mask' not in meta:
            rgn = gdi32.CreateRoundRectRgn(0, 0, width + 1, height + 1, 18, 18)
            if not rgn:
                gdi32.DeleteObject(ctypes.c_void_p(total))
                return False
            merge(rgn)

        if user32.SetWindowRgn(wintypes.HWND(hwnd), ctypes.c_void_p(total), True):
            return True
        gdi32.DeleteObject(ctypes.c_void_p(total))
        return False
    except (AttributeError, OSError, TypeError, ValueError, struct.error):
        return False


def window_rect(hwnd: int) -> tuple[int, int, int, int]:
    try:
        rect = wintypes.RECT()
        ctypes.windll.user32.GetWindowRect(wintypes.HWND(hwnd), ctypes.byref(rect))
        return rect.left, rect.top, rect.right, rect.bottom
    except (AttributeError, OSError):
        return 0, 0, 0, 0


SWP_NOSIZE, SWP_NOACTIVATE = 0x0001, 0x0010
HWND_TOPMOST = -1


def place_window(hwnd: int, x: int, y: int, width: int, height: int) -> bool:
    """直接用 Win32 改尺寸并定位：pywebview 的 resize/move 偶尔不落到窗体上。"""
    if not hwnd:
        return False
    try:
        user32 = ctypes.windll.user32
        user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                                        ctypes.c_int, ctypes.c_int, ctypes.c_uint]
        user32.SetWindowPos.restype = ctypes.c_bool
        return bool(user32.SetWindowPos(wintypes.HWND(hwnd), wintypes.HWND(HWND_TOPMOST),
                                        int(x), int(y), int(width), int(height),
                                        SWP_NOACTIVATE))
    except (AttributeError, OSError):
        return False


def move_window(hwnd: int, x: int, y: int) -> bool:
    """只挪位置、不改尺寸（拖拽时每一帧都调它）。"""
    if not hwnd:
        return False
    try:
        user32 = ctypes.windll.user32
        user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                                        ctypes.c_int, ctypes.c_int, ctypes.c_uint]
        user32.SetWindowPos.restype = ctypes.c_bool
        return bool(user32.SetWindowPos(wintypes.HWND(hwnd), wintypes.HWND(HWND_TOPMOST),
                                        int(x), int(y), 0, 0,
                                        SWP_NOSIZE | SWP_NOACTIVATE))
    except Exception as exc:  # noqa: BLE001 - 挪不动就当作失败，但要留下线索
        log(f'移动窗口失败：{type(exc).__name__}: {exc}')
        return False


def align_pet_view(hwnd, view):
    """Keep the docked WebView at the client origin after a simultaneous move and resize."""
    user = ctypes.windll.user32
    client, origin = wintypes.RECT(), wintypes.POINT()
    parent, child = wintypes.HWND(hwnd), wintypes.HWND(view)
    if not user.GetClientRect(parent, ctypes.byref(client)) or not user.ClientToScreen(parent, ctypes.byref(origin)):
        return False
    w, h = client.right, client.bottom
    if window_rect(view) == (origin.x, origin.y, origin.x+w, origin.y+h):
        return True
    return bool(user.SetWindowPos(child, None, 0, 0, w, h, SWP_NOACTIVATE | 0x0004))  # SWP_NOZORDER


def pet_pixel_ratio(meta):
    return max(.25, min(5., float((meta or {}).get('pixelRatio') or 1)))


def window_at_point(hwnd: int, x: int, y: int) -> bool:
    """光标底下最上层的窗口是不是它：防止桌宠被别的窗口盖住时误拖。"""
    if not hwnd:
        return False
    try:
        user32 = ctypes.windll.user32
        user32.WindowFromPoint.argtypes = [wintypes.POINT]
        user32.WindowFromPoint.restype = wintypes.HWND
        user32.GetAncestor.argtypes = [wintypes.HWND, wintypes.UINT]
        user32.GetAncestor.restype = wintypes.HWND
        under = user32.WindowFromPoint(wintypes.POINT(int(x), int(y)))
        if not under:
            return False
        root = user32.GetAncestor(under, 2)          # GA_ROOT
        return int(root or under) == int(hwnd)
    except (AttributeError, OSError):
        return False


def cursor_pos() -> tuple[int, int]:
    point = wintypes.POINT()
    try:
        ctypes.windll.user32.GetCursorPos(ctypes.byref(point))
        return point.x, point.y
    except (AttributeError, OSError):
        return 0, 0


def left_button_down() -> bool:
    try:
        return bool(ctypes.windll.user32.GetAsyncKeyState(0x01) & 0x8000)
    except (AttributeError, OSError):
        return False


def drag_window(hwnd: int, on_done=None, still_current=None) -> bool:
    """鼠标按住期间让窗口跟着光标走。

    不能用 WM_NCLBUTTONDOWN + HTCAPTION 那套：鼠标捕获在 WebView2 自己的线程里，
    跨线程 ReleaseCapture 不生效，Windows 根本不会进入拖动循环（点了没反应）。
    这里直接读光标位置搬窗口，绕开消息循环，谁捕获鼠标都不影响。
    """
    if not hwnd:
        return False
    left, top, right, _bottom = window_rect(hwnd)
    if not right:
        return False
    anchor_x, anchor_y = cursor_pos()
    offset_x, offset_y = left - anchor_x, top - anchor_y

    def run():
        moved = 0
        if os.environ.get('DESK_DEBUG') == '1':
            raw = ctypes.windll.user32.GetAsyncKeyState(0x01) & 0xFFFF
            log(f'拖拽线程启动 hwnd={hwnd} 按键={hex(raw)}')
        try:
            while left_button_down() and (still_current is None or still_current()):
                px, py = cursor_pos()
                if not move_window(hwnd, px + offset_x, py + offset_y):
                    log('拖拽中止：窗口移动失败')
                    break
                moved += 1
                time.sleep(0.01)
        finally:
            if os.environ.get('DESK_DEBUG') == '1':
                log(f'拖拽结束：{moved} 帧')
            if on_done:
                try:
                    on_done()
                except Exception as exc:  # noqa: BLE001 - 收尾失败不影响使用
                    log(f'拖拽收尾失败：{type(exc).__name__}')
    threading.Thread(target=run, daemon=True).start()
    return True


# ---------------------------------------------------------------- 启动检查
def direct_workbench(host: str | None) -> bool:
    if host == 'localhost':
        return True
    try:
        return ip_address(host or '').is_private
    except ValueError:
        return False


@contextmanager
def open_server_url(request, timeout):
    url = request.full_url if isinstance(request, urllib.request.Request) else request
    target = urlsplit(url)
    if target.scheme in ('http', 'https') and direct_workbench(target.hostname):
        transport = http.client.HTTPSConnection if target.scheme == 'https' else http.client.HTTPConnection
        connection = transport(target.hostname, target.port, timeout=timeout)
        headers = dict(request.header_items()) if isinstance(request, urllib.request.Request) else {}
        try:
            connection.request('GET', (target.path or '/') + ('?' + target.query if target.query else ''), headers=headers)
            with connection.getresponse() as response:
                if response.status != 200:
                    raise OSError(f'HTTP {response.status}')
                yield response
        finally:
            connection.close()
    else:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            yield response


def connection_problem(base: str, timeout: float = 3.0) -> str:
    try:
        request = urllib.request.Request(server_origin(base) + '/api/session',
                                         headers={'Accept': 'application/json'})
        with open_server_url(request, timeout=timeout) as response:
            data = json.loads(response.read(1024 * 1024))
            if (isinstance(data, dict) and isinstance(data.get('demo'), bool)
                    and 'user' in data and isinstance(data.get('passwordless'), bool)
                    and isinstance(data.get('limits'), dict)):
                return ''
            message = '服务器已响应，但会话数据与工作台不匹配。'
    except (json.JSONDecodeError, UnicodeDecodeError):
        message = '服务器已响应，但返回的不是工作台会话数据。'
    except HTTPError as exc:
        message = f'服务器返回 HTTP {exc.code}。'
    except TimeoutError:
        message = f'连接超时（{timeout:g} 秒）。'
    except URLError as exc:
        message = f'连接失败：{exc.reason}'
    except Exception as exc:
        message = f'连接失败：{exc}'
    log(f'工作台连接检查失败：{message}')
    return message


def probe(base: str, timeout: float = 3.0) -> bool:
    return not connection_problem(base, timeout)


def port_open(host: str, port: int, timeout: float = 0.6) -> bool:
    try:
        with socket.create_connection((host, port), timeout):
            return True
    except OSError:
        return False


def server_root() -> Path | None:
    """server.py 所在的目录。

    开发时就是项目根；冻结后 exe 在 desktop/exe/EngineeringDesk/ 里，
    往上找几层就能碰到项目根（同事机上没有，返回 None，走“填服务器地址”那条路）。
    """
    if not getattr(sys, 'frozen', False):
        return ROOT if (ROOT / 'server.py').is_file() else None
    here = Path(sys.executable).resolve().parent
    for base in (here, here.parent, here.parent.parent, here.parent.parent.parent):
        if (base / 'server.py').is_file():
            return base
    return None


def python_for_server() -> str | None:
    """找一个真 Python 来拉起 server.py。

    冻结后的 exe 自己不能跑脚本，得借本机的解释器。依次找：exe 同目录、
    PATH、py 启动器问出来的真实路径、WorkBuddy 自带解释器、常见安装位置。
    跳过 WindowsApps 那个商店占位程序（跑起来只会弹微软商店）。
    """
    if not getattr(sys, 'frozen', False):
        return sys.executable
    root = Path(sys.executable).parent
    candidates = [root / 'pythonw.exe', root / 'python.exe']
    for name in ('pythonw.exe', 'python.exe'):
        found = shutil.which(name)
        if found:
            candidates.append(Path(found))
    launcher = shutil.which('py')
    if launcher:
        try:
            done = subprocess.run([launcher, '-c', 'import sys;print(sys.executable)'],
                                  capture_output=True, text=True, timeout=8,
                                  creationflags=0x08000000)
            if done.returncode == 0 and done.stdout.strip():
                candidates.append(Path(done.stdout.strip()))
        except (OSError, subprocess.SubprocessError):
            pass
    home = Path.home()
    for pattern in ('AppData/Roaming/uv/python/cpython-*/python.exe',
                    '.workbuddy/binaries/python/versions/*/python.exe',
                    'AppData/Local/Programs/Python/Python*/python.exe',
                    'scoop/apps/python/current/python.exe'):
        candidates.extend(sorted(home.glob(pattern), reverse=True))
    usable = []
    for path in candidates:
        try:
            if path.is_file() and 'WindowsApps' not in str(path):
                usable.append(str(path))
        except OSError:
            continue
    # server.py 要 win32com（调 WPS 出 PDF）+ fitz（拼整包）：优先挑真能 import 的那个，
    # 免得上了一台只有裸 Python 的机器，服务起来就崩。
    for path in usable:
        if python_has_deps(path):
            return path
    return usable[0] if usable else None


def python_has_deps(path: str) -> bool:
    try:
        done = subprocess.run([path, '-c', 'import win32com.client, fitz, PIL'],
                              capture_output=True, timeout=12, creationflags=0x08000000)
        return done.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def start_server_command(python: str, port: int, root: Path) -> list[str]:
    return [python, '-B', str(root / 'server.py'), '--port', str(port), '--db', str(root / 'engineering.sqlite3')]


def ensure_server(cfg: dict) -> tuple[str, subprocess.Popen | None]:
    try:
        base = server_origin(cfg.get('server'))
    except ValueError as exc:
        raise StartupError(str(exc)) from exc
    problem = connection_problem(base)
    if not problem:
        return base, None
    parsed = urlsplit(base)
    host = parsed.hostname or '127.0.0.1'
    port = parsed.port or 80
    if parsed.scheme != 'http' or host not in ('127.0.0.1', 'localhost'):
        raise StartupError(problem)
    root = Path(cfg['local_backend']) if cfg.get('local_backend') else server_root()
    if root is None or not (root / 'server.py').is_file() or not (root / 'engineering.sqlite3').is_file():
        raise StartupError('未找到已初始化的本机工作台，请检查后台目录或填写共享服务器地址。')
    python = cfg.get('backend_python') or python_for_server()
    if not python:
        raise StartupError('找不到可用的 Python 运行环境，无法在本机拉起服务。')
    if port_open(host, port):
        time.sleep(1.0)
        if probe(base):
            return base, None
        raise StartupError('此端口由其他服务占用，请检查工作台连接地址。')
    env = os.environ.copy()
    env.update({'PYTHONUTF8': '1', 'CODEBUDDY_SAFE_DELETE_ENABLED': '0',
                'CAD_PDF_HOME': env.get('CAD_PDF_HOME', 'E:/tuxu-cad-pdf')})
    LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    log = open(LOG_FILE, 'ab', buffering=0)
    creation = 0x08000000 if os.name == 'nt' else 0     # CREATE_NO_WINDOW
    process = subprocess.Popen(start_server_command(python, port, root),
                               cwd=str(root), env=env, stdout=log, stderr=log,
                               creationflags=creation)
    deadline = time.time() + 60
    while time.time() < deadline:
        if process.poll() is not None:
            raise StartupError('本机服务启动后立即退出了，详情见 desktop/server.log。')
        if probe(base, 1.5):
            return base, process
        time.sleep(0.7)
    raise StartupError('本机服务启动超时，详情见 desktop/server.log。')


# ---------------------------------------------------------------- 与页面通信
class ReviewBridge:
    def __init__(self, shell: 'Shell'):
        # 用下划线开头：pywebview 生成 JS API 时会递归遍历公开属性，
        # 顺着 shell 会爬进整个窗口对象图，直接把进程拖死。
        self._shell = shell

    def open_review(self, drawing, version, page=1):
        if not all(type(n) is int and 1 <= n <= limit for n,limit in
                   ((drawing,10**15-1),(version,10**15-1),(page,99999))):
            return False
        url = f'{self._shell.base}/review?id={drawing}&v={version}&page={page}'
        window = webview.create_window('图纸审阅',url,width=1320,height=840,min_size=(640,440),
                                       maximized=True,background_color=FRAME_COLORS['dark'],js_api=ReviewBridge(self._shell))
        def themed():
            self._shell.apply_frame(self._shell.frame_theme,window)
        window.events.shown += themed
        if window.native is not None:
            themed()
        return True


class Bridge(ReviewBridge):
    def client_info(self):
        """返回外壳版本和原生能力，供页面区分浏览器、旧客户端和当前客户端。

        pywebview 的 API 注入发生在页面首屏之后，页面不能仅凭
        ``window.pywebview.api`` 是否已经出现来判断客户端版本。
        """
        released = ''
        try:
            meta = json.loads(VERSION_FILE.read_text(encoding='utf-8'))
            released = str(meta.get('released') or '')
        except (OSError, ValueError):
            pass
        return {
            'ok': True,
            'shell': shell_version(),
            'released': released,
            'capabilities': ['window_theme', 'open_review', 'pet', 'tray'],
        }

    def window_theme(self, theme):
        return self._shell.apply_frame(theme)

    def alert(self, payload=None):
        payload = payload or {}
        title = str(payload.get('title') or '新的待办')[:60]
        body = str(payload.get('body') or '')[:200]
        log(f'待办提醒：{title} / {body}')
        self._shell.notify(title, body)
        return {'ok': True}

    def open_main(self, kind='', item_id=0):
        log(f'桌宠/托盘点击：{kind or "打开"} #{item_id}')
        self._shell.open_item(kind, item_id)
        return {'ok': True}

    def start_drag(self):
        ok = self is self._shell._pet_bridge and self._shell.drag_pet()
        if os.environ.get('DESK_DEBUG') == '1':
            log(f'拖拽请求：{"已接管" if ok else "找不到桌宠窗口"}')
        return {'ok': ok}

    def pet_ready(self):
        if self is self._shell._pet_bridge:
            smooth = self._shell.enable_badge()
            self._shell.sync_pet_status()
            return {'ok': True, 'smoothBadge': smooth}
        return {'ok': True}

    def pet_size(self, width, height, meta=None):
        if self is not self._shell._pet_bridge:
            return {'ok': False}
        return self._shell.fit_pet(width, height, meta)

    def pet_frame(self, meta):
        hwnd = self._shell.pet_hwnd() if self is self._shell._pet_bridge else 0
        if hwnd and isinstance(meta,dict) and 'mask' in meta:
            left,top,right,bottom = window_rect(hwnd)
            self._shell.fit_region(hwnd,right-left,bottom-top,meta)

    def pet_scale(self, value):
        """页面点「100%」换档时调这里，只负责把档位记进设置。"""
        return self._shell.save_pet_scale(value)

    def pet_note(self, text=''):
        """桌宠页的交互痕迹，只在调试模式记录。"""
        if os.environ.get('DESK_DEBUG') == '1':
            log(f'桌宠事件：{text}')
        return {'ok': True}

    def pet_report(self, payload=None):
        """桌宠页每次轮询回报一次，只在调试模式打日志，方便核对待办口径。"""
        if os.environ.get('DESK_DEBUG') == '1':
            payload = payload or {}
            log(f'桌宠轮询：{payload.get("name")}(#{payload.get("user")}) 共 {payload.get("total")} 项，新增 {payload.get("fresh")}')
        return {'ok': True}

    def test_server(self, url=''):
        try:
            base = server_origin(url)
        except ValueError as exc:
            return {'ok': False, 'message': str(exc)}
        problem = connection_problem(base)
        return {'ok': False, 'message': problem} if problem else {'ok': True, 'name': base}

    def open_connection_settings(self):
        self._shell.open_settings()

    def save_settings(self, data=None):
        return self._shell.apply_settings(data or {})

    def close_settings(self):
        self._shell.close_settings()
        return {'ok': True}


# ---------------------------------------------------------------- 外壳
class WorkbenchBridge(Bridge):
    def __init__(self, shell):
        super().__init__(shell)
        self._pending = None
        self._workspace_lock = threading.Lock()

    def client_info(self):
        info = super().client_info()
        info['capabilities'] = [*info['capabilities'], 'local_workspace']
        return info

    def _workspace_access(self):
        window = self._shell.main
        base = self._shell.base.rstrip('/')
        url = urlsplit(window.get_current_url() or '')
        target = urlsplit(base)
        if (url.scheme, url.netloc, url.path.rstrip('/')) != (target.scheme, target.netloc, target.path.rstrip('/')):
            raise ValueError('请从工作台项目管理进入本地项目。')
        token = next((cookie['engineering_session'].value for cookie in window.get_cookies()
                      if 'engineering_session' in cookie), '')
        if not token:
            raise ValueError('请先登录工作台。')
        request = urllib.request.Request(base + '/api/state', headers={'Cookie': 'engineering_session=' + token})
        with open_server_url(request, timeout=8) as response:
            state = json.load(response)
        return f'{base}|{state["user"]["id"]}', state['projects']

    def local_workspace(self, action, project_id=0, ticket=''):
        if not self._workspace_lock.acquire(blocking=False):
            return {'ok': False, 'message': '上一次本地操作仍在进行。'}
        try:
            return {'ok': True, **self._local_action(action, project_id, ticket)}
        except Exception as exc:
            return {'ok': False, 'message': str(exc)}
        finally:
            self._workspace_lock.release()

    def _local_action(self, action, project_id, ticket):
        from local_projects import LocalProjects
        account, projects = self._workspace_access()
        default = Path(sys.executable).parent if getattr(sys, 'frozen', False) else ROOT
        store = LocalProjects(CONF_DIR, APP_DIR / 'assets/project-template.zip', default)
        window = self._shell.main
        if action == 'choose-root':
            paths = window.create_file_dialog(webview.FileDialog.FOLDER, directory=str(store.root(account)))
            if paths:
                store.set_root(account, Path(paths[0]))
        if action in ('list', 'choose-root'):
            folders = store.folders(account)
            return {'root': str(store.root(account)), 'folders': {
                str(p['id']): folders[store.key(p)] for p in projects if store.key(p) in folders}}
        project = next((p for p in projects if p['id'] == int(project_id)), None)
        if not project:
            raise ValueError('当前账号无法访问此项目。')
        identity = (account, store.key(project))
        if action == 'preview':
            from contract_import import parse_contract
            from secrets import token_hex
            self._pending = None
            paths = window.create_file_dialog(webview.FileDialog.OPEN, allow_multiple=False,
                                              file_types=('合同信息传递表 (*.pdf)',))
            if not paths:
                return {'cancelled': True}
            path = Path(paths[0])
            if path.suffix.lower() != '.pdf' or path.stat().st_size > 50 * 1024 * 1024:
                raise ValueError('请选择 50 MB 以内的 PDF 合同信息传递表。')
            content = path.read_bytes()
            parsed = parse_contract(content)
            ticket = token_hex(16)
            self._pending = (identity, ticket, (path.name, content, parsed))
            return {'ticket': ticket, 'contract': {**parsed, 'filename': path.name}}
        if action in ('create', 'import'):
            contract = None
            if ticket or action == 'import':
                if not self._pending or self._pending[:2] != (identity, ticket):
                    raise ValueError('合同预览已失效，请重新选择文件。')
                contract = self._pending[2]
            if action == 'create':
                if not project['assignments']:
                    raise ValueError('请先完成项目派工。')
                store.create(account, project, contract)
            else:
                store.save_contract(store.folder(account, project), contract)
            self._pending = None
        folder = store.folder(account, project)
        if action == 'open':
            os.startfile(str(folder))
            return {}
        if action not in ('detail', 'import', 'create'):
            raise ValueError('未知的本地操作。')
        return {'path': str(folder), 'contracts': store.contracts(folder)}


class Shell:
    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.base = str(cfg['server']).rstrip('/')
        self.main = None
        self.pet = None
        self._pet_bridge = None
        self._badge = None
        self.settings_win = None
        self.tray = None
        self.server_proc = None
        self.quitting = False
        self.hinted = False
        self.error = ''
        self.bridge = None
        self.pet_visible = bool(cfg.get('pet', True))
        self._dragging = False
        self._fit_at = 0.0
        self._mask_cache = {}
        self._pet_box = (0, 0)      # 页面报来的猫咪本体尺寸（高, 宽），拖拽判定用
        self._pet_image = None      # 服务端那张桌宠图，算轮廓用
        self.frame_theme = 'dark'

    # ---- 窗口 ----
    def build(self, ready: bool = True) -> None:
        self.bridge = WorkbenchBridge(self)
        self._create_main(ready)
        if os.environ.get('DESK_NO_PET'):
            self.pet = None
        else:
            self._create_pet(ready)

    def _create_main(self, ready: bool) -> None:
        left, top, right, bottom = work_area()
        width = min(1400, max(980, right - left - 80))
        height = min(880, max(620, bottom - top - 80))
        x = left + max(12, (right - left - width) // 2)
        y = top + max(12, (bottom - top - height) // 2)
        options = dict(width=width, height=height, x=x, y=y, min_size=(1000, 650),
                       text_select=True, js_api=self.bridge, background_color=FRAME_COLORS['dark'])
        if ready:
            self.main = webview.create_window(MAIN_TITLE, os.environ.get('DESK_START_URL') or self.base, **options)
        else:
            page = (ERROR_PAGE.replace('__SERVER__', escape(self.cfg.get('server') or '尚未设置'))
                    .replace('__REASON__', escape(self.error or '服务器没有响应')))
            self.main = webview.create_window(MAIN_TITLE, html=page, **options)
        self.main.events.closing += self.on_main_closing
        self.main.events.minimized += self.on_main_minimized
        self.main.events.shown += self.on_main_shown

    def on_main_shown(self):
        self.apply_frame(self.frame_theme)

    def apply_frame(self, theme, child=None):
        window = child or self.main
        if theme not in FRAME_COLORS or not window or window.native is None:
            return False
        if child is None:
            self.frame_theme = theme
        form = window.native
        def update():
            from System.Windows.Forms import SystemInformation
            hwnd = wintypes.HWND(form.Handle.ToInt64())
            # Keep the window discoverable by the tray and single-instance launcher without a visible caption.
            if child is None and ctypes.windll.user32.SetPropW(hwnd, MAIN_WINDOW_PROP, wintypes.HANDLE(1)):
                form.ShowIcon = False
                form.Text = ''
            high_contrast = SystemInformation.HighContrast
            rgb = bytes.fromhex(FRAME_COLORS[self.frame_theme][1:])
            color = 0xffffffff if high_contrast else int.from_bytes(rgb, 'little')
            for attribute, value in ((20, int(not high_contrast and self.frame_theme=='dark')), (34, color), (35, color)):
                setting = wintypes.DWORD(value)
                ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd, attribute, ctypes.byref(setting), ctypes.sizeof(setting))
        try:
            from System import Action
            if form.InvokeRequired:
                form.Invoke(Action(update))
            else:
                update()
            return True
        except Exception as exc:
            log(f'标题栏外观未更新：{exc}')
            return False

    # ---- 桌宠尺寸 ----
    def pet_hwnd(self, window=None) -> int:
        window = self.pet if window is None else window
        if window is None or window is not self.pet or self.quitting:
            return 0
        form = window.native
        if form is None or form.IsDisposed or not form.IsHandleCreated:
            return 0
        try:
            # Read the existing WinForms handle on its UI thread. A shell proxy can
            # have exactly the same title, so never fall back to a title lookup.
            if form.InvokeRequired:
                from System import Func, IntPtr
                ptr = form.Invoke(Func[IntPtr](lambda: form.Handle if form.IsHandleCreated else IntPtr.Zero))
            else:
                ptr = form.Handle
            hwnd = int(ptr.ToInt64())
            pid = wintypes.DWORD()
            if hwnd and window is self.pet and ctypes.windll.user32.GetWindowThreadProcessId(
                    wintypes.HWND(hwnd), ctypes.byref(pid)) and pid.value == os.getpid():
                return hwnd
        except Exception:  # A settings change can dispose the form between checks.
            pass
        return 0

    @property
    def pet_k(self) -> float:
        try:
            value = float(self.cfg.get('pet_scale') or 1.0)
        except (TypeError, ValueError):
            value = 1.0
        return max(0.7, min(1.8, value))

    def pet_card(self) -> tuple[int, int]:
        k = self.pet_k
        return round(PET_MIN_W * k), round((PET_H + 4) * k)

    def save_pet_scale(self, value: float) -> dict:
        """页面换了大小时调这里：只记档位，窗口尺寸页面自己会报过来。"""
        try:
            scale = max(0.7, min(1.8, round(float(value), 2)))
        except (TypeError, ValueError):
            return {'ok': False}
        if abs(scale - self.pet_k) < 0.001:
            return {'ok': True}
        self.cfg['pet_scale'] = scale
        write_settings(self.cfg)
        log(f'桌宠大小：{round(scale * 100)}%')
        return {'ok': True}

    def pet_image(self):
        """取服务端那份桌宠图（页面显示的也是它），拿不到就退回随包的本地图。"""
        if self._pet_image is not None:
            return self._pet_image
        try:
            with open_server_url(self.base + '/pet-assets/pet-cat.png', timeout=4) as response:
                self._pet_image = Image.open(io.BytesIO(response.read())).convert('RGBA')
        except Exception:  # noqa: BLE001 - 连不上就按本地图片算轮廓
            try:
                self._pet_image = Image.open(APP_DIR / 'assets' / 'pet-cat.png').convert('RGBA')
            except (OSError, ValueError):
                self._pet_image = None
        return self._pet_image

    def enable_badge(self):
        form = self.pet.native if self.pet else None
        if form is None or form.IsDisposed:
            return False
        try:
            from System import Action
            if __package__:
                from .badge_overlay import BadgeOverlay
            else:
                from badge_overlay import BadgeOverlay
            def setup():
                if self._badge is None and self.pet and self.pet.native is form:
                    self._badge = BadgeOverlay(form)
            if form.InvokeRequired:
                form.Invoke(Action(setup))
            else:
                setup()
            return self._badge is not None and self._badge.form is form
        except Exception as exc:
            log(f'通知角标使用兼容显示：{exc}')
            return False

    def fit_region(self, hwnd: int, width: int, height: int, meta=None) -> None:
        """裁形状：猫咪轮廓 + 数字角标 + 气泡。轮廓按真实尺寸算一次缓存起来。"""
        runs = []
        ratio = pet_pixel_ratio(meta)
        if ratio != 1:
            meta = dict(meta, k=self.pet_k * ratio)
            for name in ('pet', 'badge', 'bubble'):
                if meta.get(name):
                    meta[name] = {key: round(v * ratio) if key in ('w','h','bottom') else v
                                  for key,v in meta[name].items()}
        box = (meta or {}).get('pet') or {}
        if box.get('w') and box.get('h') and 'mask' not in (meta or {}):
            key = (int(box['w']), int(box['h']))
            if key not in self._mask_cache:
                if len(self._mask_cache) > 6:
                    self._mask_cache.clear()
                self._mask_cache[key] = pet_runs(*key, image=self.pet_image())
            runs = self._mask_cache[key]
        self._pet_box = (int(box.get('h') or 0), int(box.get('w') or 0))
        overlay = self._badge
        if overlay and meta and meta.get('smoothBadge'):
            badge = meta.get('badge') or {}
            state = None
            label = str(badge.get('label', ''))
            if re.fullmatch(r'(?:[1-9][0-9]?|99\+)', label):
                size = max(1, min(128, int(badge['w'])))
                state = (round(width*badge['cx'] - size/2), height-int(badge['bottom'])-size, size, label)
            if state != overlay.state and not overlay.form.IsDisposed:
                from System import Action
                def update():
                    if overlay is self._badge and overlay.source:
                        overlay.update(state)
                if overlay.form.InvokeRequired:
                    overlay.form.Invoke(Action(update))
                else:
                    update()
            meta = dict(meta, badge=None)
        set_pet_region(hwnd, width, height, meta, runs, radius=round(24 * self.pet_k * ratio))

    def _create_pet(self, ready: bool) -> None:
        self._pet_bridge = Bridge(self)
        self._badge = None
        px, py = self.pet_position()
        width, height = self.pet_card()
        options = dict(width=width, height=height, x=px, y=py, frameless=True, on_top=True,
                       easy_drag=False, resizable=False, shadow=False, transparent=False,
                       # 默认最小 200×100 会卡住缩小档，放开到 110
                       min_size=(110, 110),
                       background_color='#ffffff', hidden=True, js_api=self._pet_bridge)
        if ready:
            self.pet = webview.create_window(PET_TITLE, f'{self.base}/pet?k={self.pet_k:g}', **options)
        else:
            self.pet = webview.create_window(PET_TITLE, html=PET_SPLASH, **options)
        self.pet.events.closing += self.on_pet_closing
        self.pet.events.moved += self.on_pet_moved
        # before_show runs on the UI thread, before the hidden WebView's first paint.
        self.pet.events.before_show += self._prepare_pet
        if self.pet.native is not None:  # dynamic creation may already have fired before_show
            self._style_pet(self.pet)

    def _prepare_pet(self, window):
        hwnd = self.pet_hwnd(window)
        if hwnd:
            hide_from_taskbar(hwnd)
            # Start invisible until the page provides the first sprite silhouette.
            set_pet_region(hwnd, 1, 1, {'mask': ''})

    def pet_position(self) -> tuple[int, int]:
        """桌宠按“左下角”定位：气泡向上长的时候，桌宠在屏幕上不会跳。"""
        left, top, right, bottom = work_area()
        width, height = self.pet_card()
        x = self.cfg.get('pet_x')
        base = self.cfg.get('pet_base')
        if not isinstance(base, int):
            y = self.cfg.get('pet_y')
            base = (y + height) if isinstance(y, int) else bottom - 12
        base = min(base, bottom - 4)
        if isinstance(x, int) and left <= x <= right - 80 and top <= base - height <= bottom - 80:
            # 尺寸变过之后原坐标可能已经贴边，往下压进屏幕，免得窗口先弹出去再被拽回来
            return max(left + 4, min(x, right - width - 4)), base - height
        return right - width - 24, bottom - height - 12

    def pet_base(self) -> int:
        left, top, right, bottom = work_area()
        _, y = self.pet_position()
        _, height = self.pet_card()
        return y + height

    def on_pet_moved(self, window, *coords):
        # 程序自己在伸缩窗口时也会触发 moved，别把这时的中间坐标当成用户拖拽结果
        if window is not self.pet or self._dragging or time.time() - self._fit_at < 0.9:
            return
        self._save_pet_pos(window)

    def _save_pet_pos(self, window=None):
        try:
            left, top, right, bottom = work_area()
            wx, wy, _wr, wb = window_rect(self.pet_hwnd(window))
            if not _wr:
                return
            self.cfg['pet_x'] = int(wx)
            self.cfg['pet_base'] = min(int(wb), bottom)
            self.cfg.pop('pet_y', None)
            write_settings(self.cfg)
        except Exception:  # noqa: BLE001 - 位置保存失败不影响使用
            pass

    def drag_pet(self) -> bool:
        """按住桌宠时由外壳接管：读光标搬窗口，松手后记住新位置。"""
        return self._start_pet_drag(self.pet_hwnd())

    def _start_pet_drag(self, hwnd: int, direction=1) -> bool:
        if self._dragging or not hwnd:
            return False
        self._dragging = True
        window = self.pet

        def current():
            return self.pet_hwnd(window) == hwnd

        def done():
            self._dragging = False
            if not current():
                return
            self._save_pet_pos(window)
            self._pet_js('window.__petDrag && window.__petDrag(0)')
            self.sync_pet_status()

        if not drag_window(hwnd, done, current):
            self._dragging = False
            return False
        self._pet_js(f'window.__petDrag && window.__petDrag({direction})')
        return True

    def _drag_watcher(self) -> None:
        """外壳自己盯着鼠标：按在桌宠身上拖动就跟着走。

        不走页面的 mousedown → JS 桥：那一趟有百毫秒级延迟，等 Python 收到通知，
        手往往已经松了（实测拖拽 0 帧）。这里直接每 25ms 读一次全局鼠标状态，零延迟。

        注意「点一下」和「拖一把」要分开：按下后先记位置，光标挪动超过 4px 才接管拖动。
        否则手一抖窗口就跟着动、页面那边判定成拖动，点击被吃掉——气泡就再也点不开。
        """
        press = None
        while not self.quitting:
            time.sleep(0.025)
            if self._dragging or not left_button_down():
                press = None
                continue
            hwnd = self.pet_hwnd()
            if not hwnd or (press and press[2] != hwnd):
                press = None
                continue
            left, top, right, bottom = window_rect(hwnd)
            if not right:
                continue
            x, y = cursor_pos()
            # 只有猫咪本体那一块能拖；气泡挂在上方，里面的按钮照常点、不触发拖动
            pet_h = self._pet_box[0] or round(PET_H * self.pet_k)
            if press is None:
                if left <= x <= right and bottom - pet_h <= y <= bottom and window_at_point(hwnd, x, y):
                    press = (x, y, hwnd)
                continue
            if abs(x - press[0]) + abs(y - press[1]) <= 4:
                continue
            self._start_pet_drag(hwnd,1 if x>=press[0] else -1)
            press = None

    def on_main_minimized(self, window):
        if window is not self.main or not self.cfg.get('minimize_to_tray', True) or self.quitting:
            return
        self._hide_workbench(window, minimized=True)

    def on_main_closing(self, window):
        if self.quitting or window is not self.main:
            return True
        self._hide_workbench(window)
        return False

    def on_pet_closing(self, window):
        # A taskbar close may target the pet too. Only quit or replacement retires this window.
        if self.quitting or window is not self.pet:
            return True
        return False

    def _hide_workbench(self, window, minimized=False):
        from System import Action
        form = window.native
        def hide():
            if window is self.main and not self.quitting and (not minimized or is_iconic(form.Handle.ToInt64())):
                form.Hide()
        form.BeginInvoke(Action(hide))
        self._later(self.hint_once, delay=0.4)

    @staticmethod
    def _later(action, delay: float = 0.0):
        def run():
            if delay:
                time.sleep(delay)
            try:
                action()
            except Exception as exc:  # noqa: BLE001 - 窗口已销毁时忽略
                log(f'后台动作失败：{action} → {exc}')
        threading.Thread(target=run, daemon=True).start()

    def hint_once(self):
        if self.hinted:
            return
        self.hinted = True
        self.notify('已经收进托盘', '协同台还在后台跑，点右下角托盘图标就能回来。')

    # ---- 托盘 ----
    def start_tray(self) -> None:
        icon_path = ensure_icon()
        image = draw_icon(64)
        if icon_path.is_file():
            try:
                image = Image.open(icon_path)
                image.load()
            except Exception:  # noqa: BLE001
                pass
        menu = pystray.Menu(
            pystray.MenuItem('打开工程协同台', self.tray_open, default=True),
            pystray.MenuItem('我的待办', self.tray_tasks),
            pystray.MenuItem('显示桌宠', self.tray_pet, checked=lambda item: self.pet_visible),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem('连接设置…', self.tray_settings),
            pystray.MenuItem('检查更新', self.tray_update),
            pystray.MenuItem('开机自启', self.tray_autostart, checked=lambda item: bool(self.cfg.get('autostart'))),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem('退出', self.tray_quit),
        )
        self.tray = pystray.Icon('engineering-desk', image, f'{MAIN_TITLE} · {self.base}', menu)
        threading.Thread(target=self.tray.run, daemon=True).start()

    def tray_open(self, icon=None, item=None):
        self.show_main()

    def tray_tasks(self, icon=None, item=None):
        self.open_item('', 0)

    def tray_pet(self, icon=None, item=None):
        self.toggle_pet()

    def tray_settings(self, icon=None, item=None):
        self.open_settings()

    def tray_update(self, icon=None, item=None):
        result = self.check_update(notify=True)
        if not result['remote']:
            self.notify('检查更新', '连不上服务器，稍后再试。')
        elif result['newer']:
            self.notify('有新版本', f'服务器上是 {result["remote"]}，本机还停在 {result["local"]}。')
        else:
            self.notify('检查更新', f'已是最新版本 {result["local"]}。')

    def tray_autostart(self, icon=None, item=None):
        target = not bool(self.cfg.get('autostart'))
        self.cfg['autostart'] = target
        write_settings(self.cfg)
        self.set_autostart(target)
        self.notify('开机自启', '已开启，下次开机自动运行。' if target else '已关闭。')

    def tray_quit(self, icon=None, item=None):
        self.quit()

    # ---- 动作 ----
    def show_main(self) -> None:
        window = self.main
        if not window or self.quitting or window.native is None:
            return
        from System import Action
        form = window.native
        def show():
            if window is self.main and not self.quitting:
                form.Show()
                foreground(form.Handle.ToInt64())
        form.BeginInvoke(Action(show))

    def open_item(self, kind: str, item_id) -> None:
        self.show_main()
        try:
            item_id = int(item_id or 0)
        except (TypeError, ValueError):
            item_id = 0
        if not item_id:
            return
        script = (f"(function(){{window.focusTodo && window.focusTodo({json.dumps(str(kind))}, {item_id});"
                  f"return window.__deskFocus || 'none';}})()"
                  )
        threading.Timer(0.35, lambda: self._run_js(script)).start()

    def _run_js(self, script: str) -> None:
        try:
            value = self.main.evaluate_js(script)
            if value is not None:
                log(f'跳转结果：{value}')
        except Exception as exc:  # noqa: BLE001 - 页面还没就绪就忽略
            log(f'跳转脚本失败：{type(exc).__name__}')

    def toggle_pet(self) -> None:
        self.pet_visible = not self.pet_visible
        self.cfg['pet'] = self.pet_visible
        write_settings(self.cfg)
        try:
            if self.pet:
                if self.pet_visible:
                    self.pet.show()
                else:
                    self.pet.hide()
        except Exception:  # noqa: BLE001
            pass
        if self.pet_visible:
            # 重新露面时让页面自检一次：核对窗口尺寸、补画角标，避免上次缩放留下的错位
            self._pet_js('window.__petHeal && window.__petHeal()')

    def _pet_js(self, script: str) -> None:
        try:
            self.pet.evaluate_js(script)
        except Exception:  # noqa: BLE001
            pass

    def sync_pet_status(self) -> None:
        self._pet_js('window.__petHeal && window.__petHeal()')

    # ---- 版本 ----
    def _remote_version(self) -> str:
        try:
            request = urllib.request.Request(self.base + '/api/shell-version',
                                             headers={'Accept': 'application/json'})
            with open_server_url(request, timeout=4) as response:
                data = json.loads(response.read().decode('utf-8'))
            return str(data.get('shell') or '')
        except Exception:  # noqa: BLE001 - 连不上就当没有版本信息
            return ''

    def check_update(self, notify: bool = False) -> dict:
        """比对“本机外壳版本”和“服务器上发布的版本”。

        业务接口和页面都跑在服务器上，改完刷新就生效；只有外壳自己（托盘/桌宠/提醒）
        变了才需要换客户端，这个检查只负责提醒这件事。
        """
        local = shell_version()
        remote = self._remote_version()
        newer = bool(remote) and version_key(remote) > version_key(local)
        log(f'版本检查：本机 {local} / 服务器 {remote or "未知"}')
        if newer and notify:
            self.notify('外壳有新版本', f'服务器上是 {remote}，本机是 {local}，换一下 desktop 目录就好。')
        return {'local': local, 'remote': remote, 'newer': newer}

    def notify(self, title: str, body: str = '') -> None:
        balloon = False
        if self.tray:
            try:
                self.tray.notify(body or title, title)
                balloon = True
            except Exception as exc:  # noqa: BLE001 - 系统通知不可用时静默
                log(f'托盘气泡失败：{type(exc).__name__}')
        if self.pet_visible and self.pet:
            try:
                self.pet.show()
            except Exception:  # noqa: BLE001
                pass
        try:
            minimized = self.main.state == 'minimized' if self.main else False
        except Exception:  # noqa: BLE001
            minimized = False
        hwnd = find_window(MAIN_TITLE)
        minimized = minimized or is_iconic(hwnd)
        flashed = False
        if minimized or not self.pet_visible or not is_foreground(hwnd):
            flashed = flash_window(hwnd)
        log(f'提醒已发出：托盘气泡={balloon} 桌宠={self.pet_visible} 主窗最小化={minimized} 闪烁={flashed}')

    # ---- 设置窗口 ----
    def open_settings(self) -> None:
        if self.settings_win:
            try:
                self.settings_win.show()
                foreground(find_window('连接设置'))
                return
            except Exception:  # noqa: BLE001
                self.settings_win = None
        html = (SETTINGS_HTML
                .replace('__SERVER__', escape(str(self.cfg.get('server', ''))))
                .replace('__PET__', 'checked' if self.cfg.get('pet') else '')
                .replace('__MIN__', 'checked' if self.cfg.get('minimize_to_tray', True) else '')
                .replace('__AUTO__', 'checked' if self.cfg.get('autostart') else ''))
        try:
            self.settings_win = webview.create_window('连接设置', html=html, js_api=Bridge(self),
                                                      width=560, height=520, resizable=False,
                                                      on_top=True, background_color='#f4f6fa')
            self.settings_win.events.closed += self._settings_closed
        except Exception:  # noqa: BLE001
            self.settings_win = None

    def _settings_closed(self):
        self.settings_win = None

    def close_settings(self) -> None:
        if self.settings_win:
            try:
                self.settings_win.destroy()
            except Exception:  # noqa: BLE001
                pass
        self.settings_win = None

    def apply_settings(self, data: dict):
        try:
            base = server_origin(data.get('server'))
        except ValueError as exc:
            return {'ok': False, 'message': str(exc)}
        reconnect = base != self.base or bool(self.error)
        updates = {'server': base, 'pet': bool(data.get('pet')),
                   'minimize_to_tray': bool(data.get('minimize_to_tray')),
                   'autostart': bool(data.get('autostart'))}
        if reconnect:
            try:
                new_base, proc = ensure_server({**self.cfg, **updates})
            except StartupError as exc:
                return {'ok': False, 'message': str(exc)}
        self.cfg.update(updates)
        write_settings(self.cfg)
        self.set_autostart(bool(data.get('autostart')))
        if bool(data.get('pet')) != self.pet_visible:
            self.toggle_pet()
        if reconnect:
            self.server_proc = proc
            if direct_workbench(urlsplit(self.base).hostname) != direct_workbench(urlsplit(new_base).hostname):
                # WebView2 fixes its proxy mode at browser-process startup.
                env = os.environ.copy()
                if INHERITED_BROWSER_ARGS is None:
                    env.pop(BROWSER_ARGUMENTS, None)
                else:
                    env[BROWSER_ARGUMENTS] = INHERITED_BROWSER_ARGS
                args = [sys.executable] if getattr(sys, 'frozen', False) else [sys.executable, __file__]
                subprocess.Popen([*args, '--reconnect-after', str(os.getpid())], env=env)
                self._later(self.quit, 0.1)
                return {'ok': True, 'message': '正在重新打开工作台。'}
            self.base = new_base
            self.error = ''
            self._rebuild_main()
            self._rebuild_pet()
            self._later(self.close_settings, 0.5)
            if self.tray:
                self.tray.title = f'{MAIN_TITLE} · {new_base}'
            return {'ok': True, 'message': f'已切换到 {new_base}，窗口正在刷新'}
        return {'ok': True, 'message': '设置已保存'}

    # ---- 开机自启 ----
    def set_autostart(self, enabled: bool) -> None:
        try:
            import winreg
            key = winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                                 r'Software\Microsoft\Windows\CurrentVersion\Run', 0, winreg.KEY_SET_VALUE)
        except Exception:  # noqa: BLE001
            return
        try:
            if enabled:
                winreg.SetValueEx(key, 'EngineeringDesk', 0, winreg.REG_SZ, self.autostart_command())
            else:
                try:
                    winreg.DeleteValue(key, 'EngineeringDesk')
                except FileNotFoundError:
                    pass
        finally:
            key.Close()

    @staticmethod
    def autostart_command() -> str:
        if getattr(sys, 'frozen', False):
            return f'"{Path(sys.executable)}"'
        exe = Path(sys.executable)
        pythonw = exe.with_name('pythonw.exe')
        runner = pythonw if pythonw.is_file() else exe
        return f'"{runner}" "{APP_DIR / "app.py"}"'

    # ---- 启动与退出 ----
    def after_start(self) -> None:
        log('界面已启动')
        if not os.environ.get('DESK_NO_TRAY'):
            self.start_tray()
        if self.pet and self.pet_visible:
            self._schedule_pet_show(0.6)
        if self.pet:
            threading.Thread(target=self._pet_feed, daemon=True).start()
            threading.Thread(target=self._drag_watcher, daemon=True).start()
        if self.error:
            # 连不上服务时直接把「连接设置」摆到面前，别让人对着错误页找托盘
            self._later(self.open_settings, 1.0)
        if os.environ.get('DESK_DEBUG'):
            threading.Timer(4.0, self._probe).start()
        threading.Timer(6.0, self.check_update).start()

    def _pet_feed(self, interval: float = 8.0) -> None:
        """主窗的登录态才是准的：定时把主窗的 state 取出来喂给桌宠。

        主窗最小化后页面自己会停掉轮询（document.hidden），所以先点名让它刷新一次，
        再等它把结果塞进 __deskCache —— 否则桌宠永远看不到新待办。
        """
        time.sleep(2.5)   # 给主窗一点时间把首屏加载完
        while not self.quitting:
            time.sleep(interval)
            if not (self.main and self.pet):
                continue
            try:
                self.main.evaluate_js('window.__deskRefresh && window.__deskRefresh()')
                time.sleep(0.6)
                raw = self.main.evaluate_js('window.__deskPull ? window.__deskPull() : ""')
                if isinstance(raw, str) and raw:
                    self.pet.evaluate_js(f'window.__deskFeed && window.__deskFeed({json.dumps(raw)})')
            except Exception as exc:  # noqa: BLE001 - 页面重载瞬间会失败
                if os.environ.get('DESK_DEBUG') == '1':
                    log(f'桌宠取数失败：{type(exc).__name__}')

    def _probe(self) -> None:
        log('探针开始')
        script = ("JSON.stringify({ready:document.readyState,title:document.title,"
                  "state:typeof state!=='undefined',jquery:typeof window.focusTodo,"
                  "text:(document.body.innerText||'').slice(0,80)})")
        try:
            info = self.main.evaluate_js(script)
            log(f'探针：{info}')
        except Exception as exc:  # noqa: BLE001
            log(f'探针失败：{exc}')

    def _rebuild_main(self) -> None:
        old = self.main
        self._create_main(True)
        if old:
            self._later(old.destroy, 0.9)

    def _rebuild_pet(self) -> None:
        if os.environ.get('DESK_NO_PET'):
            return
        old = self.pet
        self._create_pet(True)
        if old:
            self._later(old.destroy, 0.9)
        if self.pet_visible:
            self._schedule_pet_show(1.4)

    def _schedule_pet_show(self, delay):
        window = self.pet
        def show():
            if not self.quitting and self.pet_visible and window is self.pet:
                window.show()
        self._later(show, delay)

    def _style_pet(self, window):
        hwnd = self.pet_hwnd(window)
        if hwnd:
            hide_from_taskbar(hwnd)

    def fit_pet(self, width, height, meta=None) -> dict:
        """气泡展开/收起时按页面回报的尺寸伸缩窗口，左下角钉住不动。

        页面同时会把猫咪本体、数字角标、气泡三块的形状报过来，
        窗口改完尺寸立刻按这三块重新裁区域——外圈的白底就彻底没有了。
        """
        if not self.pet:
            return {'ok': False}
        window = self.pet
        k = self.pet_k
        try:
            width = max(round(200 * k), min(round(420 * k), int(width)))
            height = max(round((PET_H + 4) * k), min(round(PET_MAX_H * k), int(height)))
            ratio = pet_pixel_ratio(meta)
            width, height = round(width * ratio), round(height * ratio)
        except (TypeError, ValueError):
            return {'ok': False}

        def run():
            area_left, area_top, area_right, area_bottom = work_area()
            hwnd = self.pet_hwnd(window)
            if not hwnd or self._dragging:
                return
            # 以窗口此刻的真实位置为准：拖到哪就长在哪，不会被配置里的旧坐标拉回去
            left, top, right, bottom = window_rect(hwnd)
            if not right:
                left, y = self.pet_position()
                card_w, card_h = self.pet_card()
                right, bottom = left + card_w, y + card_h
            # 水平按中心对齐，只往上长，不横跳
            center = (left + right) // 2
            new_left = max(area_left + 4, min(center - width // 2, area_right - width - 4))
            base = min(bottom, area_bottom - 4)
            target_y = max(area_top + 4, min(base - height, area_bottom - height))
            self._fit_at = time.time()
            form = window.native
            def layout():
                if self._dragging or window is not self.pet or form.IsDisposed:
                    return False
                if not place_window(hwnd, new_left, target_y, width, height):
                    return False
                view = getattr(form, 'webview', None)
                return view is None or align_pet_view(hwnd, view.Handle.ToInt64())
            if form.InvokeRequired:
                from System import Boolean, Func
                ok = form.Invoke(Func[Boolean](layout))
            else:
                ok = layout()
            if not ok:
                log('桌宠改尺寸失败：SetWindowPos 返回 0')
                return
            if os.environ.get('DESK_DEBUG') == '1':
                log(f'桌宠尺寸 {width}x{height} @ {new_left},{target_y}（基准 {base}）')
            self.fit_region(hwnd, width, height, meta)
            # 伸缩后的位置也算当前位置：等抑制窗口过去再存一次，下次启动才不会再挤一次
            self._later(lambda: self._save_pet_pos(window), 1.0)
        self._later(run)
        return {'ok': True}

    def quit(self) -> None:
        self.quitting = True
        try:
            if self.tray:
                self.tray.stop()
        except Exception:  # noqa: BLE001
            pass
        for window in list(webview.windows):
            try:
                window.destroy()
            except Exception:  # noqa: BLE001
                pass
        # The shared server also serves colleagues after the local client closes.
        threading.Timer(1.5, lambda: os._exit(0)).start()


_MUTEX = None


def already_running() -> bool:
    global _MUTEX
    try:
        kernel32 = ctypes.windll.kernel32
        _MUTEX = kernel32.CreateMutexW(None, False, MUTEX_NAME)
        if kernel32.GetLastError() == 183:       # ERROR_ALREADY_EXISTS
            foreground(find_window(MAIN_TITLE))
            return True
    except (AttributeError, OSError):
        pass
    return False


def main() -> None:
    if len(sys.argv) == 3 and sys.argv[1] == '--reconnect-after' and sys.argv[2].isdigit():
        import _winapi
        try:
            previous = _winapi.OpenProcess(_winapi.SYNCHRONIZE, False, int(sys.argv[2]))
        except OSError:
            pass  # The previous instance has already exited.
        else:
            try:
                _winapi.WaitForSingleObject(previous, 15000)
            finally:
                _winapi.CloseHandle(previous)
    dpi_aware()
    if already_running():
        return
    cfg = load_settings()
    ensure_icon()
    shell = Shell(cfg)
    try:
        base, process = ensure_server(cfg)
        shell.base, shell.server_proc = base, process
        ready = True
        log(f'服务就绪：{base}')
    except StartupError as exc:
        shell.error = str(exc)
        ready = False
        log(f'服务不可用：{exc}')
    shell.build(ready)
    if direct_workbench(urlsplit(cfg['server']).hostname):
        os.environ[BROWSER_ARGUMENTS] = ((INHERITED_BROWSER_ARGS or '') + ' --no-proxy-server').strip()
    if os.environ.get('DESK_DEBUG'):
        def beat():
            n = 0
            log('心跳线程已启动')
            while True:
                time.sleep(3)
                n += 1
                log(f'心跳 {n}')
                print(f'HB {n}', flush=True)
        threading.Thread(target=beat, daemon=True).start()
    # 下载（图纸 DWG / 带章 PDF / 整包 PDF）：pywebview 默认把下载全部取消，
    # 必须显式放开，否则网页里所有「下载」按钮点了没反应。
    webview.settings['ALLOW_DOWNLOADS'] = True
    # 注意：pywebview 6 + 本机 WebView2 下指定 storage_path 会导致窗口起不来；
    # private_mode=False 会落到 %APPDATA%/pywebview，登录态照样能留住。
    webview.start(shell.after_start, gui='edgechromium', private_mode=False,
                  storage_path=str(CONF_DIR / 'webview'), icon=str(ICON_FILE))


if __name__ == '__main__':
    main()
