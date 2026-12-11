"""Local, per-deployment communication between the host and its Windows console."""
from contextlib import closing
from datetime import datetime
import hashlib
import json
import logging
import os
from pathlib import Path
import socket
import sqlite3
import threading
import time
import uuid
from host_storage import Mirror, writer_lock


ONLINE_SECONDS = 120


def control_directory(database, port):
    identity = f'{os.path.normcase(str(Path(database).resolve()))}|{port}'
    key = hashlib.sha256(identity.encode()).hexdigest()[:24]
    return Path(os.environ.get('LOCALAPPDATA') or Path.home()) / 'EngineeringDesk' / 'HostConsole' / key


def read_db(database):
    return sqlite3.connect(Path(database).resolve().as_uri() + '?mode=ro', uri=True, timeout=.5)


def busy_jobs(db):
    drawings = db.execute("SELECT count(*) FROM drawing_versions WHERE pdf_state IN ('pending','running')").fetchone()[0]
    stamps = db.execute("SELECT count(*) FROM stamp_jobs WHERE json_extract(payload,'$.state') IN ('running','bundling')").fetchone()[0]
    return drawings + stamps


class HostMonitor:
    def __init__(self, server, addresses):
        self.server = server
        self.database = server.db_path
        self.directory = control_directory(self.database, server.server_port)
        self.directory.mkdir(parents=True, exist_ok=True)
        self.instance = uuid.uuid4().hex
        self.request_file = self.directory / f'restart-{self.instance}'
        self.started = time.time()
        self.addresses = addresses
        self.activity = {}
        self.lock = threading.Lock()
        self.active_requests = 0
        self.stopping = False
        self.finished = threading.Event()
        self.outcome = ''
        self.storage = {'state':'syncing'}
        self.thread = threading.Thread(target=self.run, daemon=True, name='host-status')

    def sync_storage(self):
        mirror=Mirror(self.database)
        while not self.finished.is_set():
            try:
                with writer_lock(self.database):
                    mirror.sync(self.finished)
                if mirror.problems:
                    self.storage={'state':'error','error':f'{len(mirror.problems)} 个文件与本机修改冲突，请移开同名文件。{mirror.problems[0]}'}
                else:
                    self.storage={'state':'ready','at':time.time()}
            except Exception as exc:
                if self.storage.get('error')!=str(exc):
                    logging.getLogger('desk').exception('Host project storage sync failed')
                self.storage={'state':'error','error':str(exc)}
            self.finished.wait(12)

    def enter_request(self):
        with self.lock:
            if self.stopping:
                return False
            self.active_requests += 1
            return True

    def leave_request(self):
        with self.lock:
            self.active_requests -= 1

    def seen(self, token):
        digest = hashlib.sha256(token.encode()).hexdigest()
        with self.lock:
            self.activity[digest] = (time.monotonic(), time.time())

    def online(self, db):
        cutoff = time.monotonic() - ONLINE_SECONDS
        with self.lock:
            self.activity = {k: v for k, v in self.activity.items() if v[0] >= cutoff}
            recent = self.activity.copy()
        people = {}
        if recent:
            for token, uid, name, team in db.execute(
                    'SELECT s.token_hash,m.id,m.name,m.team FROM sessions s JOIN members m ON m.id=s.user_id '
                    'WHERE m.active=1 AND s.expires_at>? ORDER BY m.name,m.id',
                    (datetime.now().isoformat(timespec='seconds'),)):
                if token in recent:
                    last = int(recent[token][1])
                    if uid not in people or people[uid]['seen'] < last:
                        people[uid] = dict(name=name, team=team, seen=last)
        return list(people.values())

    def snapshot(self):
        with closing(read_db(self.database)) as db:
            users = self.online(db)
            jobs = busy_jobs(db)
            if self.request_file.exists():
                # Close the request gate before the final job check: a completed upload
                # can have queued a conversion since the previous status poll.
                with self.lock:
                    if self.active_requests or busy_jobs(db):
                        self.outcome = '当前有请求或后台作业正在处理，请稍后再重启。'
                    else:
                        self.stopping = True
                self.request_file.unlink(missing_ok=True)
            return dict(instance=self.instance, pid=os.getpid(), started=self.started, updated=time.time(),
                        host=socket.gethostname(), port=self.server.server_port, lan=self.server.allow_lan,
                        addresses=self.addresses, users=users, jobs=jobs, stopping=self.stopping,
                        outcome=self.outcome,storage=self.storage)

    def run(self):
        worker=threading.Thread(target=self.sync_storage,daemon=True,name='host-project-storage')
        worker.start()
        dest = self.directory / 'status.json'
        temp = self.directory / (self.instance + '.tmp')
        while not self.finished.is_set():
            try:
                status = self.snapshot()
                temp.write_text(json.dumps(status, ensure_ascii=False), encoding='utf-8')
                temp.replace(dest)
                if self.stopping:
                    self.server.shutdown()
                    break
            except (OSError, sqlite3.Error):
                logging.getLogger('desk').exception('Host console status update failed')
            self.finished.wait(2)
        temp.unlink(missing_ok=True)
        self.finished.set()
        worker.join(timeout=2)
