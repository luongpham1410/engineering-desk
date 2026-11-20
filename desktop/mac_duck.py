"""工程协同台 · Mac 版桌宠「安全帽小鸭」

Windows 外壳（app.py）用的是 Windows 专属接口；Mac 上没有那个外壳，所以这里单独跑小鸭：
  - 小鸭本体复用 desk_pet.py（同一套像素画与动作），Tk 的 -transparent 在 macOS 上是真透明，
    小鸭站在程序坞（Dock）上方；
  - 自己登录工作台，每 8 秒拉一次 /api/state 喂给小鸭（Windows 版是从主窗口取）；
  - 新待办 / 专注结束 → macOS 系统通知；点待办 → 用浏览器打开那一条（/?focus=task:5）；
  - 不占程序坞图标；右键菜单多了「打开工作台」「切换账号…」「退出小鸭」。

运行：python3 desktop/mac_duck.py [--server http://127.0.0.1:8765]
需要 Tk 8.6 以上（python.org 安装的 Python 自带；系统自带的 /usr/bin/python3 是 Tk 8.5，
做不出透明）。通常不用手动运行：双击「启动工作台-Mac.command」会顺带把小鸭带起来。
"""
from __future__ import annotations

import argparse
import ctypes
import ctypes.util
import json
import os
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from http.cookies import SimpleCookie
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import desk_pet  # noqa: E402
from desk_pet import DeskPet  # noqa: E402

CONF_DIR = Path.home() / 'Library' / 'Application Support' / 'EngineeringDesk'
CONF_FILE = CONF_DIR / 'mac-duck.json'
LOCK_FILE = CONF_DIR / 'mac-duck.pid'
LOG_FILE = CONF_DIR / 'mac-duck.log'
COOKIE = 'engineering_session'
POLL = 8.0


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
    """只留一只小鸭：pid 文件里的进程还活着就不再开第二只。"""
    try:
        pid = int(LOCK_FILE.read_text().strip())
        os.kill(pid, 0)
        return pid != os.getpid()
    except (OSError, ValueError):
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


# ---------------------------------------------------------------- macOS 小工具
_area = {'value': None, 'at': 0.0}


def work_area() -> tuple[int, int, int, int]:
    """主屏去掉菜单栏和程序坞后的区域（Tk 坐标：左上角为原点，单位是点）。"""
    if _area['value'] and time.time() - _area['at'] < 30:
        return _area['value']
    script = ('ObjC.import("AppKit");var s=$.NSScreen.mainScreen;var f=s.frame,v=s.visibleFrame;'
              'JSON.stringify([f.size.height,v.origin.x,v.origin.y,v.size.width,v.size.height])')
    try:
        out = subprocess.run(['osascript', '-l', 'JavaScript', '-e', script], capture_output=True,
                             text=True, timeout=5).stdout
        full_h, vx, vy, vw, vh = json.loads(out)
        value = (int(vx), int(full_h - (vy + vh)), int(vx + vw), int(full_h - vy))
    except Exception:  # noqa: BLE001 - 取不到就按常见尺寸估一个
        value = _area['value'] or (0, 25, 1280, 832 - 70)
    _area.update(value=value, at=time.time())
    return value


def notify(title: str, body: str = '') -> None:
    log(f'通知：{title} / {body}')
    script = ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv) '
              'subtitle "工程协同台" sound name "Glass"', '-e', 'end run']
    try:
        subprocess.run(['osascript', *script, title, body or ' '], timeout=10, capture_output=True)
    except Exception as exc:  # noqa: BLE001
        log(f'系统通知失败：{exc}')


def _objc():
    objc = ctypes.cdll.LoadLibrary(ctypes.util.find_library('objc'))
    objc.objc_getClass.restype = ctypes.c_void_p
    objc.objc_getClass.argtypes = [ctypes.c_char_p]
    objc.sel_registerName.restype = ctypes.c_void_p
    objc.sel_registerName.argtypes = [ctypes.c_char_p]
    return objc


def _ns_app(objc):
    send = ctypes.cast(objc.objc_msgSend, ctypes.CFUNCTYPE(ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p))
    return send(objc.objc_getClass(b'NSApplication'), objc.sel_registerName(b'sharedApplication'))


def hide_dock_icon(_root=None) -> None:
    """把自己设成「附属程序」：不占程序坞图标、不抢菜单栏，小鸭照样能点能拖。"""
    objc = _objc()
    app = _ns_app(objc)
    set_policy = ctypes.cast(objc.objc_msgSend,
                             ctypes.CFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_long))
    set_policy(app, objc.sel_registerName(b'setActivationPolicy:'), 1)   # NSApplicationActivationPolicyAccessory


def activate_app() -> None:
    """弹登录框时把自己切到前台，否则输入框收不到键盘。"""
    try:
        objc = _objc()
        app = _ns_app(objc)
        activate = ctypes.cast(objc.objc_msgSend,
                               ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_bool))
        activate(app, objc.sel_registerName(b'activateIgnoringOtherApps:'), True)
    except Exception:  # noqa: BLE001
        pass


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

    def state(self) -> str:
        with self._request('/api/state') as resp:
            return resp.read().decode('utf-8')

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


# ---------------------------------------------------------------- 小鸭 + 轮询
class MacDuck:
    def __init__(self, base: str):
        self.cfg = load_cfg()
        self.cfg.setdefault('pet', True)
        self.client = Client(base, self.cfg)
        self.base = self.client.base
        self.wake = threading.Event()
        self.offline_said = False
        self.login_win = None
        self.pet = DeskPet(self.cfg, work_area=work_area, on_open=self.open_item, on_notify=notify,
                           on_hide=self.quit, on_save=lambda: save_cfg(self.cfg), log=log,
                           hide_label='退出小鸭',
                           extra_menu=[('切换账号…', lambda: self.ask_login(switch=True))],
                           on_ready=self.ready)

    def ready(self, root) -> None:
        try:
            hide_dock_icon(root)
        except Exception as exc:  # noqa: BLE001
            log(f'隐藏程序坞图标失败：{exc}')
        root.createcommand('::tk::mac::Quit', self.quit)        # 系统「退出」也走正常收尾
        threading.Thread(target=self.poll_loop, name='duck-poll', daemon=True).start()

    def run(self) -> None:
        log(f'小鸭启动，连接 {self.base}（Tk {desk_pet.tk.TkVersion}）')
        try:
            self.pet.run()
        finally:
            drop_lock()

    def quit(self) -> None:
        log('小鸭退出')
        drop_lock()
        self.pet.stop()

    # ---- 数据 ----
    def poll_loop(self) -> None:
        asked = False
        while True:
            try:
                raw = self.client.state()
                if self.offline_said:
                    self.offline_said = False
                    self.pet.say_later('连上工作台啦！')
                asked = False
                self.pet.feed(raw)
            except urllib.error.HTTPError as exc:
                if exc.code == 401:
                    self.client.forget()
                    if not asked:
                        asked = True
                        self.pet.call_in_ui(self.ask_login)
                else:
                    log(f'取待办失败：HTTP {exc.code}')
            except (urllib.error.URLError, OSError, ValueError):
                if not self.offline_said:
                    self.offline_said = True
                    self.pet.say_later('连不上工作台……双击「启动工作台-Mac」把它打开吧')
            self.wake.wait(POLL)
            self.wake.clear()

    def open_item(self, kind: str, item_id) -> None:
        url = self.base + '/'
        if kind and item_id:
            url += f'?focus={kind}:{int(item_id)}'
        log(f'打开：{url}')
        webbrowser.open(url)

    # ---- 登录框（只在 Tk 线程里调用） ----
    def ask_login(self, switch: bool = False) -> None:
        tk = desk_pet.tk
        root = self.pet.root
        if self.login_win is not None:
            try:
                self.login_win.lift()
                return
            except tk.TclError:
                self.login_win = None
        win = self.login_win = tk.Toplevel(root)
        win.title('小鸭 · 登录工程协同台')
        win.resizable(False, False)
        win.attributes('-topmost', True)
        frame = tk.Frame(win, padx=18, pady=14)
        frame.pack(fill='both', expand=True)
        intro = '换一个账号，小鸭就盯这个人的待办。' if switch else '登录后，小鸭会帮你盯着待办。'
        tk.Label(frame, text=intro, anchor='w').grid(row=0, column=0, columnspan=2, sticky='w', pady=(0, 10))
        tk.Label(frame, text='账号').grid(row=1, column=0, sticky='w')
        tk.Label(frame, text='密码').grid(row=2, column=0, sticky='w')
        user_var, pass_var = tk.StringVar(win), tk.StringVar(win)
        user_entry = tk.Entry(frame, textvariable=user_var, width=24)
        pass_entry = tk.Entry(frame, textvariable=pass_var, width=24, show='•')
        user_entry.grid(row=1, column=1, pady=3, padx=(8, 0))
        pass_entry.grid(row=2, column=1, pady=3, padx=(8, 0))
        tk.Label(frame, text='演示模式：账号如 wang、zhangsan，密码都是 test1234', fg='#52627a',
                 anchor='w').grid(row=3, column=0, columnspan=2, sticky='w', pady=(6, 0))
        msg = tk.Label(frame, text='', fg='#a72835', anchor='w')
        msg.grid(row=4, column=0, columnspan=2, sticky='w', pady=(4, 0))
        buttons = tk.Frame(frame)
        buttons.grid(row=5, column=0, columnspan=2, sticky='e', pady=(10, 0))

        def close() -> None:
            self.login_win = None
            win.destroy()

        def submit(_event=None) -> None:
            name, password = user_var.get().strip(), pass_var.get()
            if not name or not password:
                msg.config(text='请填写账号和密码。')
                return
            msg.config(text='正在登录…', fg='#52627a')
            ok_btn.config(state='disabled')

            def work() -> None:
                ok, error = self.client.login(name, password)

                def done() -> None:
                    if self.login_win is not win:
                        return
                    if ok:
                        close()
                        self.pet.say(f'好的，{name}！我开始帮你盯待办啦', 3.5)
                        self.wake.set()
                    else:
                        ok_btn.config(state='normal')
                        msg.config(text=error, fg='#a72835')
                self.pet.call_in_ui(done)
            threading.Thread(target=work, daemon=True).start()

        tk.Button(buttons, text='取消', command=close).pack(side='right')
        ok_btn = tk.Button(buttons, text='登录', command=submit, default='active')
        ok_btn.pack(side='right', padx=(0, 6))
        win.bind('<Return>', submit)
        win.bind('<Escape>', lambda e: close())
        win.protocol('WM_DELETE_WINDOW', close)
        win.update_idletasks()
        sw, sh = root.winfo_screenwidth(), root.winfo_screenheight()
        win.geometry(f'+{(sw - win.winfo_width()) // 2}+{(sh - win.winfo_height()) // 3}')
        activate_app()
        win.focus_force()
        user_entry.focus_set()


def main() -> None:
    parser = argparse.ArgumentParser(description='工程协同台 · Mac 桌宠')
    parser.add_argument('--server', default=None, help='工作台地址，默认 http://127.0.0.1:8765')
    args = parser.parse_args()
    if sys.platform != 'darwin':
        sys.exit('这个启动器只给 macOS 用；Windows 请用 desktop/app.py。')
    if desk_pet.tk is None or desk_pet.tk.TkVersion < 8.6:
        version = getattr(desk_pet.tk, 'TkVersion', '无')
        sys.exit(f'这个 Python 的 Tk 版本是 {version}，做不出透明小鸭。请用 python.org 安装的 Python 3 运行。')
    if already_running():
        print('小鸭已经在桌面上了。')
        return
    take_lock()
    cfg = load_cfg()
    base = args.server or cfg.get('server') or 'http://127.0.0.1:8765'
    if args.server:
        cfg['server'] = args.server
        save_cfg(cfg)
    duck = MacDuck(base)
    # 启动器关窗时会发 SIGTERM：走正常退出，顺手清掉 pid 文件
    signal.signal(signal.SIGTERM, lambda *_: duck.quit())
    duck.run()


if __name__ == '__main__':
    main()
