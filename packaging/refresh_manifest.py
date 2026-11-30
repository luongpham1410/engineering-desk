"""Rewrite 文件清单.sha256 so that it matches the files in the package folder."""
import hashlib
from pathlib import Path
import sys

root = Path(sys.argv[1]).resolve()
manifest = root / '文件清单.sha256'
skip_dirs = {'业务数据', 'client-data', 'playground-data', 'logs', '__pycache__'}
skip_files = {manifest.name, '.service.lock', '.host.pid'}


def digest(path):
    with path.open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest()


order = []
if manifest.is_file():
    order = [line[66:] for line in manifest.read_text('utf-8').splitlines() if line.strip()]
present = {}
for path in root.rglob('*'):
    rel = path.relative_to(root)
    if path.is_file() and rel.parts[0] not in skip_dirs and path.name not in skip_files and '__pycache__' not in rel.parts:
        present[rel.as_posix()] = path
names = [name for name in order if name in present] + sorted(set(present) - set(order))
manifest.write_bytes(''.join(f'{digest(present[name])}  {name}\r\n' for name in names).encode('utf-8'))
print('manifest entries', len(names), 'added', len(set(present) - set(order)), 'removed', len(set(order) - set(present)))
