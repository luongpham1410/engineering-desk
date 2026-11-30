"""Start the Engineering Desk playground: a separate copy filled with sample data.

演示样例库：与正式数据完全分开的一份样例，可以随便试各个角色。

  (no option)   build the sample data on first use, start the playground and open it in the browser
  --reset       throw the sample data away, build it again and start
  --stop        stop a running playground
  --yes         do not ask before a reset
  --no-browser  do not open the browser (used by the build check)

The playground keeps everything in the folder "playground-data" next to this file and listens on
port 49184. The real data (the folder 业务数据, port 49183) is never read or written.
"""
import argparse
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser


ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / '工程协同台源码'
HOME = ROOT / 'playground-data'
DATABASE = HOME / 'playground.sqlite3'
PID_FILE = HOME / 'server.pid'
STOP_FILE = HOME / 'stop.request'
PORT = int(os.environ.get('DESK_PLAYGROUND_PORT') or 49184)
URL = f'http://127.0.0.1:{PORT}/'


# A proxy configured in Windows must not be asked for an address on this computer.
DIRECT = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def say(english, chinese=''):
    print(english, flush=True)
    if chinese:
        print(chinese, flush=True)


def session():
    """The session summary of whatever answers on the port, or None when nothing does."""
    try:
        with DIRECT.open(URL + 'api/session', timeout=2) as reply:
            return json.loads(reply.read().decode('utf-8'))
    except (OSError, ValueError, urllib.error.URLError):
        return None


def port_taken():
    import socket
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.settimeout(0.7)
        return probe.connect_ex(('127.0.0.1', PORT)) == 0


def environment():
    env = dict(os.environ)
    env['DESK_DATA'] = str(HOME / 'data')
    env['PYTHONNOUSERSITE'] = '1'
    env['PYTHONUTF8'] = '1'
    env['PYTHONDONTWRITEBYTECODE'] = '1'
    env.pop('PYTHONPATH', None)
    env.pop('PYTHONHOME', None)
    return env


def remove_database():
    for name in (DATABASE.name, DATABASE.name + '-wal', DATABASE.name + '-shm'):
        try:
            (HOME / name).unlink()
        except FileNotFoundError:
            pass


def build():
    say('Building the sample data. This takes a few seconds...', '正在生成样例数据，请稍候……')
    (HOME / 'data').mkdir(parents=True, exist_ok=True)
    done = subprocess.run([sys.executable, '-E', '-s', '-B', '-X', 'utf8', str(SOURCE / 'playground.py'), str(DATABASE)],
                          cwd=str(SOURCE), env=environment())
    if done.returncode != 0:
        # A half-built file would be opened as if it were complete the next time.
        remove_database()
        raise SystemExit('The sample data could not be built.\n样例数据生成失败。')


def stop():
    """Stop a running playground. Returns True when the port is free afterwards."""
    running = session()
    if not running:
        return not port_taken()
    if not running.get('demo'):
        return False
    # Ask the playground to end by itself first; fall back to ending the process it recorded.
    HOME.mkdir(parents=True, exist_ok=True)
    STOP_FILE.write_text('stop', 'ascii')
    for _ in range(24):
        if not port_taken():
            break
        time.sleep(0.25)
    if port_taken():
        try:
            pid = int(PID_FILE.read_text('ascii').strip())
        except (OSError, ValueError):
            return False
        if os.name == 'nt':
            subprocess.run(['taskkill', '/PID', str(pid), '/T', '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            import signal
            try:
                os.kill(pid, signal.SIGTERM)
            except OSError:
                pass
    for _ in range(40):
        if not port_taken():
            break
        time.sleep(0.25)
    if port_taken():
        return False
    for leftover in (PID_FILE, STOP_FILE):
        try:
            leftover.unlink()
        except FileNotFoundError:
            pass
    return True


def watch_for_stop():
    while True:
        time.sleep(0.5)
        if STOP_FILE.exists():
            for leftover in (STOP_FILE, PID_FILE):
                try:
                    leftover.unlink()
                except OSError:
                    pass
            os._exit(0)


def open_when_ready():
    for _ in range(360):
        found = session()
        if found and found.get('demo'):
            webbrowser.open(URL)
            return
        time.sleep(0.5)


def serve(browser):
    os.environ.update({key: value for key, value in environment().items() if key.startswith(('DESK_', 'PYTHON'))})
    os.environ.pop('PYTHONPATH', None)
    os.environ.pop('PYTHONHOME', None)
    os.chdir(SOURCE)
    sys.path.insert(0, str(SOURCE))
    try:
        STOP_FILE.unlink()
    except FileNotFoundError:
        pass
    PID_FILE.write_text(str(os.getpid()), 'ascii')
    threading.Thread(target=watch_for_stop, daemon=True).start()
    if browser:
        threading.Thread(target=open_when_ready, daemon=True).start()
    say(f'\nThe playground is starting at {URL}  (sample data only; the real data is not touched).',
        f'演示样例库正在启动：{URL}（只有样例数据，不影响正式数据）。')
    say('Keep this window open while you use it. Close this window to stop the playground.',
        '使用期间请保持本窗口打开；关闭本窗口即停止样例库。')
    say('To switch person: click the name at the top right, then pick someone under "Switch demo identity".',
        '切换身份：点右上角的姓名，在「切换演示身份」里选人。\n')
    sys.argv = ['server.py', '--demo', '--db', str(DATABASE), '--port', str(PORT)]
    try:
        runpy.run_path(str(SOURCE / 'server.py'), run_name='__main__')
    finally:
        try:
            if PID_FILE.read_text('ascii').strip() == str(os.getpid()):
                PID_FILE.unlink()
        except OSError:
            pass


def main():
    parser = argparse.ArgumentParser(description='Engineering Desk playground (sample data)')
    parser.add_argument('--reset', action='store_true')
    parser.add_argument('--stop', action='store_true')
    parser.add_argument('--yes', action='store_true')
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    browser = not args.no_browser and not os.environ.get('DESK_PLAYGROUND_NO_BROWSER')

    if not (SOURCE / 'server.py').is_file() or not (SOURCE / 'playground.py').is_file():
        raise SystemExit('This file must stay inside the Engineering Desk folder, next to launch.py. Extract the whole zip first.\n'
                         '本文件必须留在工程协同台文件夹里（与 launch.py 同级），请完整解压压缩包。')

    if args.stop:
        if not stop():
            raise SystemExit(f'Port {PORT} is still in use. Close the playground window to stop it.\n端口 {PORT} 仍被占用，请关闭样例库的窗口。')
        say('The playground is stopped.', '样例库已停止。')
        return

    if args.reset:
        if not args.yes:
            say('Reset the playground to fresh sample data? Everything you changed in the playground is lost.',
                '把样例库恢复成全新的样例数据？你在样例库里做的改动都会丢失。正式数据不受影响。')
            if input('Type Y and press Enter to reset / 输入 Y 回车确认: ').strip().lower() not in ('y', 'yes'):
                say('Nothing was changed.', '没有改动。')
                return
        if not stop():
            raise SystemExit(f'The playground could not be stopped. Close its window, then run the reset again.\n'
                             f'样例库没能停止，请先关闭它的窗口，再重新运行重置。')
        remove_database()
    else:
        running = session()
        if running and running.get('demo'):
            say(f'The playground is already running. Opening {URL}', f'样例库已经在运行，正在打开 {URL}')
            if browser:
                webbrowser.open(URL)
            return
        if running or port_taken():
            raise SystemExit(f'Port {PORT} is in use by another program, so the playground cannot start.\n'
                             f'端口 {PORT} 被其他程序占用，样例库无法启动。')

    if not DATABASE.is_file():
        build()
    serve(browser)


if __name__ == '__main__':
    main()
