"""工程协同台 · Mac 版桌宠（安全帽小鸭 / 柚子卡皮巴拉）

Windows 外壳（app.py）用的是 Windows 专属接口；Mac 上单独跑桌宠：
  - 用 pywebview 开一个**原生透明窗口**，铺满主屏（去掉菜单栏和程序坞），里面跑 mac_pet.html
    （像素画在 pet_sprites.js，和 desk_pet.py 逐像素一致）。桌宠站在程序坞上方。
  - 窗口默认「点击穿透」；外壳每 25ms 看一眼光标，只有落在桌宠 / 气泡 / 面板 / 菜单 / 登录框
    （页面报上来的矩形）里时才接收点击，所以不会挡住下面的程序。
  - 自己登录工作台；长轮询 /api/changes，服务器上一有人改数据就立刻重新取 /api/state（兜底每 30 秒）。
    ActivityTracker 算出和我有关的动态：新待办、被退回、已盖章、别人完成了我派的任务、快截止 / 逾期……
    → macOS 系统通知 + 桌宠反应；点待办 → 浏览器打开那一条（/?focus=task:5）。
  - 不占程序坞图标；右键菜单可以换角色、调大小、切换账号、退出。

为什么不用 Tk：macOS 上 Tk 的透明窗口会留下残影、背景发黑、点不动（2026-11-20 实测）。

运行：python3 desktop/mac_duck.py [--server http://127.0.0.1:8765]
依赖：python.org 的 Python 3 + `python3 -m pip install --user pywebview`。
通常不用手动运行：双击「启动工作台-Mac.command」会顺带把桌宠带起来。
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from http.cookies import SimpleCookie
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from desk_pet import PET_ACTIONS, PET_QUIPS, PET_WEIGHTS, QUIPS, ActivityTracker  # noqa: E402  (只用数据口径和台词，不用 Tk)

CONF_DIR = Path.home() / 'Library' / 'Application Support' / 'EngineeringDesk'
CONF_FILE = CONF_DIR / 'mac-duck.json'
LOCK_FILE = CONF_DIR / 'mac-duck.pid'
LOG_FILE = CONF_DIR / 'mac-duck.log'
PAGE = HERE / 'mac_pet.html'
COOKIE = 'engineering_session'
POLL = 30.0               # 兜底轮询；平时靠 /api/changes 实时唤醒
TITLE = '工程协同桌宠'


def log(text: str) -> None:
    line = f'{time.strftime("%Y-%m-%d %H:%M:%S")} {text}'
    print(line, flush=True)
    try:
        CONF_DIR.mkdir(parents=True, exist_ok=True)
        with open(LOG_FILE, 'a', encoding='utf-8') as fh:
            fh.write(line + '\n')
    except OSError:
        pass


def load_cfg() -> dict:
    try:
        return json.loads(CONF_FILE.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}


def save_cfg(cfg: dict) -> None:
    try:
        CONF_DIR.mkdir(parents=True, exist_ok=True)
        tmp = CONF_FILE.with_suffix('.tmp')
        tmp.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding='utf-8')
        os.chmod(tmp, 0o600)               # 里面有登录会话，只给自己读
        tmp.replace(CONF_FILE)
    except OSError as exc:
        log(f'保存设置失败：{exc}')


def already_running() -> bool:
    """只留一只桌宠：pid 文件里记的进程还活着、并且确实是桌宠，才不再开第二只。

    只看「进程还活着」不够：电脑重启后，旧 pid 常被分给别的程序（实测是 Chrome 的子进程），
    那样桌宠会以为自己已经在运行、悄悄退出，再也不出来。"""
    try:
        pid = int(LOCK_FILE.read_text().strip())
    except (OSError, ValueError):
        return False
    if pid == os.getpid():
        return False
    try:
        os.kill(pid, 0)
    except OSError:
        return False                      # 进程早没了
    try:
        command = subprocess.run(['ps', '-o', 'command=', '-p', str(pid)], capture_output=True,
                                 text=True, timeout=3).stdout
    except Exception:  # noqa: BLE001 - 查不到就当它是桌宠，宁可少开一只
        return True
    if 'mac_duck.py' in command:
        return True
    log(f'pid 文件过期（{pid} 现在是别的程序），忽略它')
    return False


def take_lock() -> None:
    CONF_DIR.mkdir(parents=True, exist_ok=True)
    LOCK_FILE.write_text(str(os.getpid()))


def drop_lock() -> None:
    try:
        if LOCK_FILE.read_text().strip() == str(os.getpid()):
            LOCK_FILE.unlink()
    except OSError:
        pass


def notify(title: str, body: str = '') -> None:
    log(f'通知：{title} / {body}')
    script = ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv) '
              'subtitle "工程协同台" sound name "Glass"', '-e', 'end run']
    try:
        subprocess.run(['osascript', *script, title, body or ' '], timeout=10, capture_output=True)
    except Exception as exc:  # noqa: BLE001
        log(f'系统通知失败：{exc}')


# ---------------------------------------------------------------- 和工作台说话
class Client:
    def __init__(self, base: str, cfg: dict):
        self.base = base.rstrip('/')
        self.cfg = cfg

    @property
    def token(self) -> str:
        return (self.cfg.get('sessions') or {}).get(self.base, '')

    def _set_token(self, token: str) -> None:
        sessions = dict(self.cfg.get('sessions') or {})
        if token:
            sessions[self.base] = token
        else:
            sessions.pop(self.base, None)
        self.cfg['sessions'] = sessions
        save_cfg(self.cfg)

    def _request(self, path: str, data: dict | None = None):
        headers = {'Accept': 'application/json'}
        if self.token:
            headers['Cookie'] = f'{COOKIE}={self.token}'
        body = None
        if data is not None:
            body = json.dumps(data).encode('utf-8')
            headers['Content-Type'] = 'application/json'
            headers['Origin'] = self.base        # 服务端只收本工作台页面发来的写操作
        req = urllib.request.Request(self.base + path, data=body, headers=headers,
                                     method='POST' if body is not None else 'GET')
        return urllib.request.urlopen(req, timeout=8)

    def state(self) -> dict:
        with self._request('/api/state') as resp:
            return json.loads(resp.read().decode('utf-8'))

    def login(self, username: str, password: str) -> tuple[bool, str]:
        try:
            with self._request('/api/login', {'username': username, 'password': password}) as resp:
                jar = SimpleCookie()
                for header in resp.headers.get_all('Set-Cookie') or []:
                    jar.load(header)
                morsel = jar.get(COOKIE)
                if not morsel or not morsel.value:
                    return False, '服务器没有返回登录会话。'
                self._set_token(morsel.value)
                return True, ''
        except urllib.error.HTTPError as exc:
            try:
                message = json.loads(exc.read().decode('utf-8')).get('error') or ''
            except ValueError:
                message = ''
            return False, message or f'登录失败（{exc.code}）'
        except (urllib.error.URLError, OSError):
            return False, '连不上工作台，请先启动它。'

    def forget(self) -> None:
        self._set_token('')


# ---------------------------------------------------------------- 页面能调用的接口
class Api:
    """mac_pet.html 通过 window.pywebview.api.* 调这些方法。
    属性一律下划线开头：pywebview 会把公开属性递归导出给页面。"""

    def __init__(self, host: 'MacDuck'):
        self._host = host

    def ready(self):
        self._host.page_ready.set()
        cfg = self._host.cfg
        data = {k: cfg.get(k) for k in ('pet_x', 'pet_wander', 'pet_water', 'pet_kind', 'pet_size')}
        data.update(quips=QUIPS, pet_quips=PET_QUIPS,     # 台词、动作、性格只在 desk_pet.py 里维护一份
                    pet_actions=PET_ACTIONS, pet_weights=PET_WEIGHTS)
        return data

    def hit(self, rects=None):
        clean = []
        for r in rects or []:
            try:
                x, y, w, h = (float(v) for v in r)
                clean.append((x, y, w, h))
            except (TypeError, ValueError):
                continue
        self._host.rects = clean

    def open(self, kind='', item_id=0):
        self._host.open_item(kind, item_id)

    def notify(self, title='', body=''):
        threading.Thread(target=notify, args=(str(title)[:80], str(body)[:200]), daemon=True).start()

    def save(self, data=None):
        allowed = {'pet_x', 'pet_wander', 'pet_water', 'pet_kind', 'pet_size'}
        for key, value in (data or {}).items():
            if key in allowed:
                self._host.cfg[key] = value
        save_cfg(self._host.cfg)

    def login(self, username='', password=''):
        ok, error = self._host.client.login(str(username).strip(), str(password))
        log(f'登录 {username}：{"成功" if ok else error}')
        if ok:
            self._host.asked_login = False
            self._host.wake.set()
        return {'ok': ok, 'error': error}

    def focus(self):
        self._host.focus_window(True)

    def unfocus(self):
        self._host.focus_window(False)

    def quit(self):
        # 不能在页面的调用里同步关窗：pywebview 会一直等窗口关完，而那一刻主循环已经停了 → 进程卡死、
        # 全屏透明窗口还停在「接收点击」状态，整个屏幕点不动（2026-11-22 复现）。所以先返回，再在后台退出。
        threading.Thread(target=self._host.quit, name='duck-quit', daemon=True).start()
        return True


# ---------------------------------------------------------------- 小鸭外壳
class MacDuck:
    def __init__(self, base: str):
        self.cfg = load_cfg()
        self.client = Client(base, self.cfg)
        self.tracker = ActivityTracker(self.cfg, lambda: save_cfg(self.cfg))
        self.base = self.client.base
        self.window = None
        self.frame = None                 # 窗口所在区域（Cocoa 坐标：左下角原点）
        self.rects: list = []             # 页面上可点击的区域（页面坐标）
        self.ignoring = None
        self.page_ready = threading.Event()
        self.wake = threading.Event()
        self.asked_login = False
        self.offline_said = False
        self.quitting = False

    # ---- 启动 ----
    def run(self) -> None:
        import webview
        from webview.platforms import cocoa
        self._patch_first_click(cocoa)
        log(f'桌宠启动，连接 {self.base}')
        self.window = webview.create_window(
            TITLE, url=PAGE.as_uri(), js_api=Api(self), width=400, height=300,
            frameless=True, easy_drag=False, transparent=True, on_top=True, resizable=False,
            focus=True, background_color='#000000')
        webview.start(self._started, private_mode=True)
        drop_lock()
        log('桌宠退出')
        os._exit(0)          # 主循环结束就立刻退出，不等任何后台线程（否则可能卡住、窗口不消失）

    @staticmethod
    def _patch_first_click(cocoa) -> None:
        """后台程序的窗口默认把第一下点击吃掉用来激活程序；小鸭要第一下就有反应。"""
        import objc

        def acceptsFirstMouse_(self, event):
            return True
        try:
            objc.classAddMethods(cocoa.BrowserView.WebKitHost, [
                objc.selector(acceptsFirstMouse_, selector=b'acceptsFirstMouse:', signature=b'Z@:@')])
        except Exception as exc:  # noqa: BLE001 - 补丁失败只是第一下点击要点两次
            log(f'首次点击补丁失败：{exc}')

    def _started(self) -> None:
        """pywebview 在后台线程调用：窗口出来后把它变成「覆盖在桌面上的透明层」。"""
        self.window.events.shown.wait(15)
        self._main(self._setup_native)
        threading.Thread(target=self._hit_loop, name='duck-hit', daemon=True).start()
        threading.Thread(target=self._poll_loop, name='duck-poll', daemon=True).start()
        threading.Thread(target=self._change_loop, name='duck-live', daemon=True).start()
        threading.Thread(target=self._screen_loop, name='duck-screen', daemon=True).start()

    @staticmethod
    def _main(fn, *args) -> None:
        from PyObjCTools import AppHelper
        AppHelper.callAfter(fn, *args)

    def _setup_native(self) -> None:
        import AppKit
        app = AppKit.NSApplication.sharedApplication()
        app.setActivationPolicy_(AppKit.NSApplicationActivationPolicyAccessory)   # 不占程序坞图标
        win = self.window.native
        win.setHasShadow_(False)
        win.setOpaque_(False)
        win.setBackgroundColor_(AppKit.NSColor.clearColor())
        win.setLevel_(AppKit.NSStatusWindowLevel)
        win.setCollectionBehavior_(
            AppKit.NSWindowCollectionBehaviorCanJoinAllSpaces
            | AppKit.NSWindowCollectionBehaviorStationary
            | AppKit.NSWindowCollectionBehaviorIgnoresCycle
            | AppKit.NSWindowCollectionBehaviorFullScreenAuxiliary)
        self._fit_screen()
        self._set_ignore(True)
        win.orderFrontRegardless()

    def _fit_screen(self) -> None:
        import AppKit
        screen = AppKit.NSScreen.mainScreen() or AppKit.NSScreen.screens()[0]
        vf = screen.visibleFrame()
        frame = (vf.origin.x, vf.origin.y, vf.size.width, vf.size.height)
        if frame != self.frame:
            self.frame = frame
            self.window.native.setFrame_display_(vf, True)
            log(f'铺满可用区域 {frame}')

    def _screen_loop(self) -> None:
        while not self.quitting:
            time.sleep(5)
            self._main(self._fit_screen)          # 程序坞改大小、换显示器时跟着变

    # ---- 点击穿透 ----
    def _set_ignore(self, ignore: bool) -> None:
        if ignore != self.ignoring:
            self.ignoring = ignore
            self.window.native.setIgnoresMouseEvents_(ignore)

    def _hit_loop(self) -> None:
        import AppKit
        while not self.quitting:
            time.sleep(0.025)
            if not self.frame:
                continue
            loc = AppKit.NSEvent.mouseLocation()
            fx, fy, fw, fh = self.frame
            px, py = loc.x - fx, (fy + fh) - loc.y          # 换成页面坐标（左上角原点）
            inside = any(x <= px <= x + w and y <= py <= y + h for x, y, w, h in self.rects)
            if (not inside) != self.ignoring:
                self._main(self._set_ignore, not inside)

    def focus_window(self, on: bool) -> None:
        import AppKit

        def run():
            app = AppKit.NSApplication.sharedApplication()
            if on:
                app.activateIgnoringOtherApps_(True)
                self.window.native.makeKeyAndOrderFront_(None)
            else:
                self.window.native.resignKeyWindow()
                if hasattr(app, 'deactivate'):
                    app.deactivate()
        self._main(run)

    # ---- 数据 ----
    def _poll_loop(self) -> None:
        self.page_ready.wait(20)
        while not self.quitting:
            try:
                self._feed(self.client.state())
                if self.offline_said:
                    self.offline_said = False
                    self._js('window.duckSay("连上工作台啦！")')
            except urllib.error.HTTPError as exc:
                if exc.code == 401:
                    self.client.forget()
                    if not self.asked_login:
                        self.asked_login = True
                        self._js('window.duckLogin()')
                else:
                    log(f'取待办失败：HTTP {exc.code}')
            except (urllib.error.URLError, OSError, ValueError):
                if not self.offline_said:
                    self.offline_said = True
                    self._js('window.duckSay("连不上工作台……双击「启动工作台-Mac」把它打开吧")')
            self.wake.wait(POLL)
            self.wake.clear()

    def _change_loop(self) -> None:
        """长轮询 /api/changes：服务器上一有人改数据，立刻叫醒取数线程（约 1 秒内同步）。"""
        self.page_ready.wait(20)
        since = -1
        while not self.quitting:
            try:
                url = f'{self.base}/api/changes?since={since}'
                with urllib.request.urlopen(url, timeout=35) as resp:
                    version = json.loads(resp.read().decode('utf-8')).get('version')
                if since != -1 and version != since:
                    self.wake.set()
                since = version
            except urllib.error.HTTPError as exc:
                if exc.code == 404:                  # 旧版服务器没有这个接口：只靠兜底轮询
                    log('服务器不支持实时同步，改为每 30 秒检查一次')
                    return
                time.sleep(5)
            except (urllib.error.URLError, OSError, ValueError):
                time.sleep(5)

    def _feed(self, st: dict) -> None:
        user = st.get('user') if isinstance(st, dict) else None
        if not user:
            return
        todos, events = self.tracker.update(st)
        news = [e for e in events if e['level'] == 'new']
        notes = []
        if len(news) == 1:
            notes.append((news[0]['title'], news[0]['body']))
        elif news:
            notes.append((f'{len(news)} 条新的待办', f"{news[0]['body']} 等 {len(news)} 项"))
        notes += [(e['title'], e['body']) for e in events if e.get('notify') and e['level'] != 'new']
        for title, body in notes:
            threading.Thread(target=notify, args=(title, body), daemon=True).start()
        events = [{k: v for k, v in e.items() if k != 'item'} for e in events]
        payload = {'todos': todos, 'events': events, 'user': user.get('name')}
        self._js(f'window.duckFeed({json.dumps(payload, ensure_ascii=False)})')

    def _js(self, script: str) -> None:
        try:
            self.window.evaluate_js(script)
        except Exception as exc:  # noqa: BLE001 - 页面刷新瞬间会失败
            log(f'页面脚本失败：{type(exc).__name__}')

    def open_item(self, kind: str, item_id) -> None:
        url = self.base + '/'
        try:
            item_id = int(item_id or 0)
        except (TypeError, ValueError):
            item_id = 0
        if kind in ('task', 'set', 'drawing') and item_id:
            url += f'?focus={kind}:{item_id}'
        log(f'打开：{url}')
        webbrowser.open(url)

    def quit(self) -> None:
        """退出：先让窗口不再拦截点击并立刻藏起来，再关窗；3 秒内没退干净就强制结束。"""
        if self.quitting:
            return
        self.quitting = True
        drop_lock()
        log('收到退出')
        threading.Timer(3.0, lambda: os._exit(0)).start()   # 兜底：无论如何 3 秒内结束

        def hide_and_exit():                              # 在主线程里：先放开点击、藏起窗口，然后直接结束进程
            try:
                win = self.window.native
                win.setIgnoresMouseEvents_(True)
                win.orderOut_(None)
            except Exception:  # noqa: BLE001
                pass
            log('桌宠退出')
            os._exit(0)
        try:
            self._main(hide_and_exit)
        except Exception:  # noqa: BLE001
            os._exit(0)


def main() -> None:
    parser = argparse.ArgumentParser(description='工程协同台 · Mac 桌宠')
    parser.add_argument('--server', default=None, help='工作台地址，默认 http://127.0.0.1:8765')
    args = parser.parse_args()
    if sys.platform != 'darwin':
        sys.exit('这个启动器只给 macOS 用；Windows 请用 desktop/app.py。')
    try:
        import webview  # noqa: F401
    except ImportError:
        sys.exit('缺少 pywebview：请运行  python3 -m pip install --user pywebview')
    if already_running():
        log('桌宠已经在运行，这次不再开第二只')
        print('桌宠已经在桌面上了。')
        return
    take_lock()
    cfg = load_cfg()
    base = args.server or cfg.get('server') or 'http://127.0.0.1:8765'
    MacDuck(base).run()


if __name__ == '__main__':
    main()
