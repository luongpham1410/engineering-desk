"""Native host console. All management operations stay on the host computer."""
import argparse
from contextlib import closing
import ctypes
from datetime import datetime
import http.client
import json
import os
from pathlib import Path
import queue
import socket
import subprocess
import sys
import threading
import time
import tkinter as tk
from tkinter import messagebox, ttk
import webbrowser

from host_monitor import busy_jobs, control_directory, read_db
from host_storage_view import StorageView

ROOT = Path(__file__).resolve().parent
CREATE_FLAGS = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


class Service:
    def __init__(self, root, port, python):
        self.root = Path(root)
        self.port = port
        self.python = Path(python).resolve()
        if self.python.name.lower() == 'pythonw.exe':
            self.python = self.python.with_name('python.exe')
        self.launcher = self.root.parent / 'launch.py'
        self.packaged = self.launcher.is_file()
        self.database = (self.root.parent / '业务数据' if self.packaged else self.root) / 'engineering.sqlite3'
        self.directory = control_directory(self.database, port)

    def snapshot(self):
        try:
            data = json.loads((self.directory / 'status.json').read_text(encoding='utf-8'))
            if 0 <= time.time() - data['updated'] < 12 and data['port'] == self.port:
                return data
        except (OSError, ValueError, KeyError):
            pass
        return {}

    def status(self):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=3.5)
        try:
            conn.request('GET', '/api/session')
            response = conn.getresponse()
            if response.status == 200 and response.getheader('Server', '').startswith('EngineeringDesk/'):
                session = json.loads(response.read(65536))
                if session.get('demo') is not False:
                    return 'occupied', {}
                mode = session.get('workstation')
                if mode in ('lan-host', 'local-host'):
                    snap = self.snapshot()
                    if not session.get('host_monitor_pid'):
                        return 'legacy', {}
                    if snap.get('pid') == session['host_monitor_pid']:
                        return 'online', snap
                    return 'unavailable', {}
            return 'occupied', {}
        except ConnectionRefusedError:
            return 'offline', {}
        except (OSError, ValueError, http.client.HTTPException):
            return 'unavailable', {}
        finally:
            conn.close()

    def start(self, lan=True):
        if self.status()[0] != 'offline':
            raise RuntimeError('服务端口正在使用，请刷新状态。')
        if self.packaged:
            args = [self.root.parent/'runtime/python.exe', '-E', '-s', '-B', '-X', 'utf8', self.launcher]
        else:
            if not self.database.is_file():
                raise RuntimeError('找不到此工作台的业务数据库。')
            args = [self.python, '-B', '-u', '-X', 'utf8', self.root/'server.py', '--db', self.database]
        self.directory.mkdir(parents=True, exist_ok=True)
        with (self.directory/'startup.log').open('ab') as log:
            proc = subprocess.Popen([*args, '--port', str(self.port), *(['--lan'] if lan else [])], cwd=self.root,
                                    stdin=subprocess.DEVNULL, stdout=log, stderr=log, creationflags=CREATE_FLAGS)
        threading.Thread(target=proc.wait, daemon=True).start()
        for _ in range(80):
            if proc.poll() is not None:
                raise RuntimeError(f'启动失败，详情见 {self.directory / "startup.log"}')
            if self.status()[0] == 'online' and self.snapshot().get('pid') == proc.pid:
                return
            time.sleep(.4)
        raise RuntimeError('启动尚未确认，请查看启动日志。')

    def stop_legacy(self):
        # Pin the process handle before rechecking its listener, interpreter, script and database.
        ps = r"""
$ErrorActionPreference='Stop'
$owner=(Get-NetTCPConnection -State Listen -LocalPort ([int]$env:DESK_CONSOLE_PORT) |
    Select-Object -ExpandProperty OwningProcess -Unique)
if (@($owner).Count -ne 1) { throw 'Ambiguous listener' }
$info=Get-CimInstance Win32_Process -Filter "ProcessId=$owner"
$info | Select-Object ProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress
"""
        def identity():
            result = subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
                                     '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);'+ps],
                                    capture_output=True, encoding='utf-8', timeout=12, creationflags=CREATE_FLAGS,
                                    env={**os.environ, 'DESK_CONSOLE_PORT':str(self.port)}, check=True)
            return json.loads(result.stdout)

        def matches(info):
            expected = self.root.parent/'runtime/python.exe' if self.packaged else self.python
            if Path(info['ExecutablePath']) != expected:
                return False
            from ctypes import wintypes
            split = ctypes.windll.shell32.CommandLineToArgvW
            split.argtypes = (wintypes.LPCWSTR, ctypes.POINTER(ctypes.c_int))
            split.restype = ctypes.POINTER(wintypes.LPWSTR)
            count = ctypes.c_int()
            parsed = split(info['CommandLine'], ctypes.byref(count))
            if not parsed:
                return False
            try:
                args = list(parsed[:count.value])
            finally:
                ctypes.windll.kernel32.LocalFree(ctypes.cast(parsed, ctypes.c_void_p))
            script = self.launcher if self.packaged else self.root/'server.py'
            tokens = iter(args[1:])
            for part in tokens:
                if part in ('-B','-u','-s','-E'):
                    continue
                if part == '-X' and next(tokens, None) == 'utf8':
                    continue
                if Path(part) != script:
                    return False
                break
            else:
                return False
            flags = {}
            for option in tokens:
                if option not in ('--port','--db','--lan') or option in flags:
                    return False
                flags[option] = True if option=='--lan' else next(tokens,'')
            port = flags.get('--port','49183' if self.packaged else '')
            return (port == str(self.port) and flags.get('--lan') and
                    ('--db' not in flags if self.packaged else Path(flags.get('--db','')) == self.database))

        first = identity()
        if not matches(first):
            raise RuntimeError('当前端口属于其他部署，请从对应服务器入口操作。')
        import _winapi
        handle = _winapi.OpenProcess(_winapi.SYNCHRONIZE | 1, False, first['ProcessId'])
        try:
            if first != identity() or _winapi.WaitForSingleObject(handle, 0) == 0:
                raise RuntimeError('进程已变化，请刷新后重试。')
            with closing(read_db(self.database)) as db:
                if busy_jobs(db):
                    raise RuntimeError('请等待图纸转换或盖章完成。')
            # The legacy release cannot drain HTTP handlers. Only adopt it while its listener is idle.
            tcp_check = "$c=@(Get-NetTCPConnection -OwningProcess " + str(first['ProcessId']) + (
                " -LocalPort "+str(self.port)+" -State Established -ErrorAction SilentlyContinue); exit [int]($c.Count -gt 0)")
            if subprocess.run(['powershell.exe','-NoProfile','-Command',tcp_check], creationflags=CREATE_FLAGS,
                              timeout=10).returncode:
                raise RuntimeError('仍有工作台请求，请稍后再重启。')
            _winapi.TerminateProcess(handle, 0)
            if _winapi.WaitForSingleObject(handle, 8000) != 0:
                raise RuntimeError('原服务尚未退出。')
        finally:
            _winapi.CloseHandle(handle)

    def restart(self, expected):
        mode, snap = self.status()
        if mode != expected[0] or snap.get('instance') != expected[1].get('instance'):
            raise RuntimeError('服务状态已变化，请刷新后重试。')
        if mode == 'legacy':
            self.stop_legacy()
        elif mode == 'online':
            if snap['jobs']:
                raise RuntimeError('请等待图纸转换或盖章完成。')
            ticket = self.directory / ('restart-' + snap['instance'])
            ticket.touch(exist_ok=False)
            try:
                for _ in range(60):
                    time.sleep(.3)
                    state, current = self.status()
                    if state == 'offline':
                        break
                    if current.get('instance') not in (None, snap['instance']):
                        raise RuntimeError('已有新服务在运行。')
                    if not ticket.exists() and not current.get('stopping') and current.get('outcome'):
                        raise RuntimeError(current['outcome'])
                else:
                    raise RuntimeError('原服务尚未退出，请刷新后重试。')
            finally:
                ticket.unlink(missing_ok=True)
        else:
            raise RuntimeError('当前状态无法重启。')
        self.start(lan=snap.get('lan', True))


class Console:
    def __init__(self, window, service):
        self.window, self.service = window, service
        self.events = queue.Queue()
        self.pending = False
        self.reading = False
        self.first = True
        self.current = ('unknown', {})
        self.rows = None
        self.notice = tk.StringVar()
        self.health = tk.StringVar(value='检测中')
        self.address = tk.StringVar(value='—')
        self.uptime = tk.StringVar(value='—')
        self.people = tk.StringVar(value='在线使用者')
        window.title('工程协同台 · 服务器控制台')
        window.geometry('1040x630')
        window.minsize(780, 460)
        window.configure(bg='#f5f7f8')
        window.columnconfigure(0, weight=1)
        window.rowconfigure(2, weight=1)
        font = 'Microsoft YaHei UI'
        banner = tk.Frame(window, bg='#193c40', padx=24, pady=16)
        banner.grid(row=0, column=0, sticky='ew')
        tk.Label(banner,text='服务器控制台',font=(font,18,'bold'), fg='white',bg='#193c40').pack(side='left')
        self.status_label = tk.Label(banner,textvariable=self.health,font=(font,11,'bold'),fg='#b1efd9',bg='#193c40')
        self.status_label.pack(side='right')
        info = tk.Frame(window,bg='#f5f7f8',padx=24,pady=12)
        info.grid(row=1,column=0,sticky='ew')
        for i,(title,value) in enumerate((('主机',socket.gethostname()),('服务地址',self.address),('运行时长',self.uptime))):
            info.columnconfigure(i,weight=1)
            tk.Label(info,text=title,bg='#f5f7f8',fg='#526169',font=(font,9)).grid(row=0,column=i,sticky='w')
            opts = {'textvariable':value} if isinstance(value,tk.Variable) else {'text':value}
            tk.Label(info,**opts,bg='#f5f7f8',fg='#172f35',font=(font,11)).grid(row=1,column=i,sticky='w')
        tabs=ttk.Notebook(window)
        tabs.grid(row=2,column=0,sticky='nsew',padx=16)
        self.storage_view=StorageView(tabs,service.database)
        tabs.add(self.storage_view,text='  项目文件存储  ')
        body = tk.Frame(tabs,bg='white',padx=12,pady=10)
        tabs.add(body,text='  在线使用者  ')
        body.columnconfigure(0,weight=1)
        body.rowconfigure(1,weight=1)
        tk.Label(body,textvariable=self.people,bg='white',fg='#172f35',font=(font,12,'bold')).grid(row=0,column=0,sticky='w',pady=(0,8))
        self.table = ttk.Treeview(body,columns=('name','team','seen'),show='headings',selectmode='browse')
        for col,title in zip(self.table['columns'],('姓名','分组','最近活动')):
            self.table.heading(col,text=title,anchor='w')
            self.table.column(col,width=140,minwidth=85)
        self.table.grid(row=1,column=0,sticky='nsew')
        scroll = ttk.Scrollbar(body,command=self.table.yview)
        scroll.grid(row=1,column=1,sticky='ns')
        self.table.configure(yscrollcommand=scroll.set)
        bar = ttk.Frame(window,padding=(16,10))
        bar.grid(row=3,column=0,sticky='ew')
        bar.columnconfigure(0,weight=1)
        ttk.Label(bar,textvariable=self.notice,wraplength=350).grid(row=0,column=0,sticky='w')
        self.open_desk = ttk.Button(bar,text='打开工作台',
                                    command=lambda:webbrowser.open(f'http://127.0.0.1:{service.port}/'))
        self.open_desk.grid(row=0,column=1)
        self.open_desk.state(['disabled'])
        self.action = ttk.Button(bar,text='重启服务器',command=self.act)
        self.action.grid(row=0,column=2,padx=(6,0))
        self.action.state(['disabled'])
        window.bind('<Control-Shift-R>',lambda _:self.act())
        window.protocol('WM_DELETE_WINDOW',self.close)
        self.poll()
        self.drain()

    def close(self):
        if self.pending:
            self.notice.set('正在处理服务操作，完成后可关闭控制台。')
        else:
            self.window.destroy()

    def poll(self):
        show = self.service.directory / 'show'
        if show.exists():
            show.unlink(missing_ok=True)
            self.window.deiconify()
            self.window.lift()
            self.window.focus_force()
        if not self.pending and not self.reading:
            self.reading = True
            def read():
                try:
                    self.events.put(('status', self.service.status()))
                except Exception:
                    self.events.put(('status', ('unavailable', {})))
            threading.Thread(target=read,daemon=True).start()
        self.window.after(2500,self.poll)

    def drain(self):
        while not self.events.empty():
            event, value = self.events.get()
            if event == 'status':
                self.reading = False
                if not self.pending:
                    self.draw(value)
                    if self.first and value[0] == 'offline':
                        self.run(self.service.start,'正在启动')
                    self.first = False
            else:
                self.pending = False
                self.notice.set(value)
        self.window.after(150,self.drain)

    def draw(self, status):
        self.current = status
        mode, snap = status
        self.storage_view.refresh(snap)
        labels = dict(online='运行中',legacy='运行中 · 等待接入监控',offline='已停止',
                      occupied='端口已占用',unavailable='服务未响应')
        self.health.set(labels[mode])
        self.status_label.configure(fg='#b1efd9' if mode in ('online','legacy') else '#ffe5a7')
        hosts = snap.get('addresses') or ['127.0.0.1']
        self.address.set(f'http://{hosts[0]}:{self.service.port}' if mode in ('online','legacy') else '—')
        elapsed = max(0,int(time.time()-snap['started'])) if snap else 0
        self.uptime.set(f'{elapsed//3600} 时 {elapsed//60%60} 分' if snap else '—')
        users = snap.get('users',[])
        self.people.set(f'在线使用者 · {len(users)} 人（近 2 分钟）' if snap else '在线使用者 · 暂无监控数据')
        if self.rows != users:
            self.rows = users
            self.table.delete(*self.table.get_children())
            for user in users:
                self.table.insert('', 'end',values=(user['name'],user['team'] or '—',
                                  datetime.fromtimestamp(user['seen']).strftime('%H:%M:%S')))
        self.action.configure(text='启动服务器' if mode=='offline' else '重启服务器  Ctrl+Shift+R')
        self.action.state(['!disabled'] if mode in ('online','legacy','offline') else ['disabled'])
        self.open_desk.state(['!disabled'] if mode in ('online','legacy') else ['disabled'])
        if mode=='legacy' and not self.notice.get():
            self.notice.set('重启服务后开始统计在线人员。')

    def run(self, action, label):
        self.pending = True
        self.health.set(label)
        self.action.state(['disabled'])
        self.notice.set('')
        def execute():
            try:
                action()
                message = '服务器已启动'
            except Exception as exc:
                message = str(exc)
            self.events.put(('done',message))
        threading.Thread(target=execute,daemon=True).start()

    def act(self):
        if self.pending or self.action.instate(['disabled']):
            return
        expected = self.current
        if expected[0] == 'offline':
            self.run(self.service.start,'正在启动')
        elif messagebox.askyesno('重启服务器','重启期间工作台连接会短暂中断。现在重启？',
                                 default='no',parent=self.window):
            self.run(lambda:self.service.restart(expected),'正在重启')


def main(port):
    service = Service(ROOT,port,sys.executable)
    service.directory.mkdir(parents=True,exist_ok=True)
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateMutexW.argtypes = (ctypes.c_void_p,ctypes.c_bool,ctypes.c_wchar_p)
    kernel.CreateMutexW.restype = ctypes.c_void_p
    mutex = kernel.CreateMutexW(None, False, 'Local\\EngineeringDeskHost-' + service.directory.name)
    if not mutex:
        raise ctypes.WinError(ctypes.get_last_error())
    if ctypes.get_last_error()==183:
        (service.directory/'show').touch()
        return
    window = tk.Tk()
    Console(window,service)
    window.mainloop()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=49183)
    main(parser.parse_args().port)
