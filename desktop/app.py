"""工程协同台 · Windows 桌面外壳

作用：
  1. 把现有网页装进一个独立窗口，不再依赖浏览器标签页；
  2. 常驻系统托盘，最小化/关闭只是收进托盘，随时点图标回来；
  3. 桌宠「安全帽小鸭」（desk_pet.py，Tk 原生透明窗口，站在任务栏上），
     有新待办时跳起来 + 弹出待办面板 + 托盘气泡 + 任务栏闪烁；
  4. 单实例；本机可自动拉起 server.py；同事机只需填服务器地址。

运行：pythonw desktop/app.py
"""
from __future__ import annotations

import ctypes
from ctypes import wintypes
import json
import os
import re
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

import webview
from PIL import Image, ImageDraw
import pystray

from desk_pet import DeskPet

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
SHELL_VERSION = '1.0.0'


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

DEFAULTS = {
    'server': 'http://127.0.0.1:8765',
    'pet': True,
    'minimize_to_tray': True,
    'autostart': False,
    'pet_x': None,
    'pet_wander': True,
    'pet_water': False,
}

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
<div class="tip">请确认服务器那台电脑已运行「启动测试服务.bat」，或右键托盘图标 →「连接设置」改成正确的地址。</div>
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
<p class="sub">本机运行填 <code>http://127.0.0.1:8765</code>；同事的电脑填服务器地址，例如 <code>http://10.1.15.111:8765</code>。</p>
<label for="server">服务器地址</label>
<input type="text" id="server" value="__SERVER__" spellcheck="false" autocomplete="off">
<p class="hint">修改后保存，主窗口会自动重新加载，桌宠也会跟着切过去。</p>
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


LOG_PATH = APP_DIR / 'app.log'


def log(message: str) -> None:
    try:
        with open(LOG_PATH, 'a', encoding='utf-8') as handle:
            handle.write(f'{time.strftime("%m-%d %H:%M:%S")} {message}\n')
    except OSError:
        pass


# ---------------------------------------------------------------- 设置
def load_settings() -> dict:
    data = dict(DEFAULTS)
    try:
        data.update(json.loads(CONF_FILE.read_text(encoding='utf-8')))
    except (OSError, ValueError):
        pass
    if not isinstance(data.get('server'), str) or not data['server'].strip():
        data['server'] = DEFAULTS['server']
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


# ---------------------------------------------------------------- 启动检查
def probe(base: str, timeout: float = 3.0) -> bool:
    try:
        request = urllib.request.Request(base.rstrip('/') + '/api/session',
                                         headers={'Accept': 'application/json'})
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return 200 <= response.status < 400
    except Exception:  # noqa: BLE001 - 任何网络异常都算没起来
        return False


def port_open(host: str, port: int, timeout: float = 0.6) -> bool:
    try:
        with socket.create_connection((host, port), timeout):
            return True
    except OSError:
        return False


def python_for_server() -> str | None:
    if not getattr(sys, 'frozen', False):
        return sys.executable
    for name in ('pythonw.exe', 'python.exe'):
        candidate = Path(sys.executable).with_name(name)
        if candidate.is_file():
            return str(candidate)
    return None


def ensure_server(cfg: dict) -> tuple[str, subprocess.Popen | None]:
    base = str(cfg['server']).rstrip('/')
    if probe(base):
        return base, None
    parsed = urlsplit(base)
    host = parsed.hostname or '127.0.0.1'
    port = parsed.port or 80
    if host not in ('127.0.0.1', 'localhost', '0.0.0.0'):
        raise StartupError('服务器没有响应，请检查那台电脑是否开机、服务是否在运行。')
    if not (ROOT / 'server.py').is_file():
        raise StartupError('这台电脑上没有服务端程序，请在「连接设置」里填写服务器的局域网地址。')
    python = python_for_server()
    if not python:
        raise StartupError('找不到可用的 Python 运行环境，无法在本机拉起服务。')
    if port_open(host, port):
        time.sleep(1.0)
        if probe(base):
            return base, None
    env = os.environ.copy()
    env.update({'PYTHONUTF8': '1', 'CODEBUDDY_SAFE_DELETE_ENABLED': '0',
                'CAD_PDF_HOME': env.get('CAD_PDF_HOME', 'E:/tuxu-cad-pdf')})
    LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    log = open(LOG_FILE, 'ab', buffering=0)
    creation = 0x08000000 if os.name == 'nt' else 0     # CREATE_NO_WINDOW
    process = subprocess.Popen([python, '-B', 'server.py', '--demo', '--lan'],
                               cwd=str(ROOT), env=env, stdout=log, stderr=log,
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
class Bridge:
    def __init__(self, shell: 'Shell'):
        # 用下划线开头：pywebview 生成 JS API 时会递归遍历公开属性，
        # 顺着 shell 会爬进整个窗口对象图，直接把进程拖死。
        self._shell = shell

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

    def test_server(self, url=''):
        base = str(url or '').strip().rstrip('/')
        if not base.startswith('http'):
            base = 'http://' + base
        parsed = urlsplit(base)
        if not parsed.hostname or parsed.port is None:
            return {'ok': False, 'message': '地址要带端口，例如 http://10.1.15.111:8765'}
        if probe(base, 3.0):
            return {'ok': True, 'name': base}
        return {'ok': False, 'message': '3 秒内没有响应'}

    def save_settings(self, data=None):
        return self._shell.apply_settings(data or {})

    def close_settings(self):
        self._shell.close_settings()
        return {'ok': True}


# ---------------------------------------------------------------- 外壳
class Shell:
    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.base = str(cfg['server']).rstrip('/')
        self.main = None
        self.pet = None
        self.settings_win = None
        self.tray = None
        self.server_proc = None
        self.quitting = False
        self.hinted = False
        self.error = ''
        self.bridge = None
        self.pet_visible = bool(cfg.get('pet', True))
        self._pet_wake = threading.Event()

    # ---- 窗口 ----
    def build(self, ready: bool = True) -> None:
        self.bridge = Bridge(self)
        self._create_main(ready)
        if not os.environ.get('DESK_NO_PET'):
            self.pet = DeskPet(self.cfg, work_area=work_area, on_open=self.open_item,
                               on_notify=self.pet_notify, on_hide=self.hide_pet,
                               on_save=lambda: write_settings(self.cfg), log=log)

    def _create_main(self, ready: bool) -> None:
        left, top, right, bottom = work_area()
        width = min(1400, max(980, right - left - 80))
        height = min(880, max(620, bottom - top - 80))
        x = left + max(12, (right - left - width) // 2)
        y = top + max(12, (bottom - top - height) // 2)
        options = dict(width=width, height=height, x=x, y=y, min_size=(1000, 650),
                       text_select=True, js_api=self.bridge)
        if ready:
            self.main = webview.create_window(MAIN_TITLE, self.base, **options)
        else:
            page = (ERROR_PAGE.replace('__SERVER__', str(self.cfg.get('server', '')))
                    .replace('__REASON__', self.error or '服务器没有响应'))
            self.main = webview.create_window(MAIN_TITLE, html=page, **options)
        self.main.events.closing += self.on_main_closing
        self.main.events.minimized += self.on_main_minimized

    def on_main_minimized(self):
        if not self.cfg.get('minimize_to_tray', True) or self.quitting:
            return
        # 事件本身跑在 GUI 线程上，同步 hide 会和消息循环互相等待，必须甩到后台线程。
        self._later(self.main.hide)
        self._later(self.hint_once, delay=0.4)

    def on_main_closing(self):
        if self.quitting:
            return True
        self._later(self.main.hide)
        self._later(self.hint_once, delay=0.4)
        return False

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
        if not self.main:
            return

        def run():
            try:
                self.main.show()
                self.main.restore()
            except Exception:  # noqa: BLE001
                pass
            time.sleep(0.15)
            foreground(find_window(MAIN_TITLE))

        threading.Thread(target=run, daemon=True).start()

    def open_item(self, kind: str, item_id) -> None:
        self.show_main()
        try:
            item_id = int(item_id or 0)
        except (TypeError, ValueError):
            item_id = 0
        script = (f"(function(){{window.focusTodo && window.focusTodo({json.dumps(str(kind))}, {item_id});"
                  f"return window.__deskFocus || 'none';}})()"
                  if item_id else "location.hash = '#tasks'")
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
        if self.pet:
            self.pet.set_visible(self.pet_visible)

    def hide_pet(self) -> None:
        """小鸭右键菜单里的「收起桌宠」：和托盘勾选保持同步。"""
        if self.pet_visible:
            self.toggle_pet()
            self.notify('桌宠已收起', '右键托盘图标 →「显示桌宠」可以把小鸭叫回来。')

    def pet_notify(self, title: str, body: str = '') -> None:
        log(f'待办提醒：{title} / {body}')
        self.notify(title, body)

    # ---- 版本 ----
    def _remote_version(self) -> str:
        try:
            request = urllib.request.Request(self.base + '/api/shell-version',
                                             headers={'Accept': 'application/json'})
            with urllib.request.urlopen(request, timeout=4) as response:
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
                .replace('__SERVER__', str(self.cfg.get('server', '')))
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
        base = str(data.get('server') or '').strip().rstrip('/')
        if not base:
            return {'ok': False, 'message': '服务器地址不能为空'}
        if not base.startswith('http'):
            base = 'http://' + base
        if urlsplit(base).port is None:
            return {'ok': False, 'message': '地址要带端口，例如 http://10.1.15.111:8765'}
        changed = base != self.base
        self.cfg.update({'server': base,
                         'pet': bool(data.get('pet')),
                         'minimize_to_tray': bool(data.get('minimize_to_tray')),
                         'autostart': bool(data.get('autostart'))})
        write_settings(self.cfg)
        self.set_autostart(bool(data.get('autostart')))
        if bool(data.get('pet')) != self.pet_visible:
            self.toggle_pet()
        if changed:
            try:
                self.server_proc = None
                new_base, proc = ensure_server(self.cfg)
            except StartupError as exc:
                return {'ok': False, 'message': str(exc)}
            self.server_proc = proc
            self.base = new_base
            self._rebuild_main()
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
        if self.pet:
            self.pet.start()
            threading.Thread(target=self._pet_feed, daemon=True).start()
            threading.Thread(target=self._change_watch, daemon=True).start()
        if self.error:
            # 连不上服务时直接把「连接设置」摆到面前，别让人对着错误页找托盘
            self._later(self.open_settings, 1.0)
        if os.environ.get('DESK_DEBUG'):
            threading.Timer(4.0, self._probe).start()
        threading.Timer(6.0, self.check_update).start()

    def _change_watch(self) -> None:
        """长轮询服务器的 /api/changes：有人改了数据就立刻叫醒 _pet_feed（约 1 秒内同步）。"""
        since = -1
        while not self.quitting:
            try:
                with urllib.request.urlopen(f'{self.base}/api/changes?since={since}', timeout=35) as resp:
                    version = json.loads(resp.read().decode('utf-8')).get('version')
                if since != -1 and version != since:
                    self._pet_wake.set()
                since = version
            except urllib.error.HTTPError as exc:
                if exc.code == 404:
                    log('服务器不支持实时同步（/api/changes），桌宠改为每 20 秒检查一次')
                    return
                time.sleep(5)
            except Exception:  # noqa: BLE001 - 断网、换服务器地址时稍后重试
                time.sleep(5)

    def _pet_feed(self, interval: float = 20.0) -> None:
        """主窗的登录态才是准的：定时把主窗的 state 取出来喂给桌宠。

        主窗最小化后页面自己会停掉轮询（document.hidden），所以先点名让它刷新一次，
        再等它把结果塞进 __deskCache —— 否则桌宠永远看不到新待办。
        """
        time.sleep(2.5)   # 给主窗一点时间把首屏加载完
        while not self.quitting:
            self._pet_wake.wait(interval)       # 平时由 _change_watch 实时叫醒；兜底每 20 秒一次
            self._pet_wake.clear()
            if not (self.main and self.pet):
                continue
            try:
                self.main.evaluate_js('window.__deskRefresh && window.__deskRefresh()')
                time.sleep(0.6)
                raw = self.main.evaluate_js('window.__deskPull ? window.__deskPull() : ""')
                if isinstance(raw, str) and raw:
                    self.pet.feed(raw)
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

    def quit(self) -> None:
        self.quitting = True
        if self.pet:
            self.pet.stop()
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
        if self.server_proc and self.server_proc.poll() is None:
            try:
                self.server_proc.terminate()
            except Exception:  # noqa: BLE001
                pass
        threading.Timer(1.5, lambda: os._exit(0)).start()


_MUTEX = None


def already_running() -> bool:
    global _MUTEX
    try:
        kernel32 = ctypes.windll.kernel32
        _MUTEX = kernel32.CreateMutexW(None, False, 'Local\\EngineeringDeskShell')
        if kernel32.GetLastError() == 183:       # ERROR_ALREADY_EXISTS
            foreground(find_window(MAIN_TITLE))
            return True
    except (AttributeError, OSError):
        pass
    return False


def main() -> None:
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
    # 注意：pywebview 6 + 本机 WebView2 下指定 storage_path 会导致窗口起不来；
    # private_mode=False 会落到 %APPDATA%/pywebview，登录态照样能留住。
    webview.start(shell.after_start, gui='edgechromium', private_mode=False,
                  storage_path=str(CONF_DIR / 'webview'), icon=str(ICON_FILE))


if __name__ == '__main__':
    main()
