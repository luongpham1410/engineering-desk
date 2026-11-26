"""Install registry artwork into a personal library. No package code is executed."""
import hashlib
import io
import json
import re
import threading
import urllib.error
import urllib.request
from email import policy
from email.parser import BytesParser

import workflow as wf


REGISTRY = 'https://raw.githubusercontent.com/legeling/awesome-codex-pet/main'
SLUG = re.compile(r'[a-z0-9][a-z0-9_-]{0,119}')
COMMAND = re.compile(r'npx\s+(?:--yes\s+|-y\s+)?@legeling/codex-pet\s+install\s+(\S+)')
DOWNLOADS = threading.BoundedSemaphore(3)


def identifier(value):
    value = value.strip() if isinstance(value, str) else ''
    match = COMMAND.fullmatch(value)
    slug = match[1] if match else value
    wf.require(SLUG.fullmatch(slug), '请输入桌宠 ID 或完整的 codex-pet install 命令。')
    return slug


def fetch(path, limit):
    try:
        with urllib.request.urlopen(f'{REGISTRY}/{path}', timeout=12) as response:
            data = response.read(limit + 1)
    except (OSError, urllib.error.URLError) as exc:
        raise wf.Problem('暂时无法从桌宠目录下载，请稍后重试。', 502) from exc
    wf.require(len(data) <= limit, '桌宠素材超过大小限制。', 413)
    return data


def read_object(data):
    try:
        obj = json.loads(data)
    except (ValueError, RecursionError) as exc:
        raise wf.Problem('桌宠目录数据格式无效。', 502) from exc
    wf.require(isinstance(obj, dict), '桌宠目录数据格式无效。', 502)
    return obj


def download(slug):
    records = read_object(fetch('install-manifest.json', 8 << 20)).get('pets')
    wf.require(isinstance(records, dict), '无法读取桌宠目录。', 502)
    record = records.get(slug)
    wf.require(isinstance(record, dict), '目录中没有这个桌宠，请检查 ID。', 404)
    def verified(name, field, limit):
        data = fetch(f'pets/{slug}/{name}', limit)
        wf.require(len(data) == record.get(field+'Bytes') and hashlib.sha256(data).hexdigest() == record.get(field+'Sha256'),
                   '素材与目录校验值不一致，请稍后重试。', 502)
        return data
    manifest = read_object(verified('pet.json', 'petJson', 64 << 10))
    wf.require(manifest.get('spritesheetPath') == 'spritesheet.webp', '桌宠清单与目录图集不匹配。')
    atlas = verified('spritesheet.webp', 'spritesheet', 16 << 20)
    atlas = validate_atlas(manifest, atlas)
    credit = read_object(fetch(f'pets/{slug}/submission.json', 128 << 10))
    return skin_record(slug, manifest, credit, atlas)


def validate_atlas(manifest, atlas):
    try:
        from PIL import Image
    except ImportError as exc:
        raise wf.Problem('服务端需要安装支持 WebP 的 Pillow 来读取桌宠。', 503) from exc
    version = manifest.get('spriteVersionNumber', 1)
    wf.require(version in (1, 2), '暂不支持这个桌宠的动画版本。')
    try:
        with Image.open(io.BytesIO(atlas)) as image:
            wf.require(image.format in ('WEBP','PNG') and image.size == (1536, 2288 if version == 2 else 1872) and not image.is_animated,
                       '桌宠图集尺寸或格式不符合 v1/v2 规范。')
            image.load()
            if image.format == 'PNG':
                normalized = io.BytesIO()
                image.save(normalized, format='WEBP', lossless=True, method=1)
                return normalized.getvalue()
    except (OSError, Image.DecompressionBombError) as exc:
        raise wf.Problem('桌宠图集无法解码。') from exc
    return atlas


def skin_record(slug, manifest, credit, atlas):
    return (slug, str(manifest.get('displayName') or manifest.get('id') or slug)[:120],
            str(credit.get('author') or '')[:160], str(credit.get('license') or '请查阅作者许可')[:1500], atlas)


def import_files(location, uid, content_type, body):
    wf.require(content_type.startswith('multipart/form-data;') and '\r' not in content_type and '\n' not in content_type, '请选择桌宠文件夹。')
    msg = BytesParser(policy=policy.default).parsebytes(b'Content-Type: '+content_type.encode('ascii')+b'\r\n\r\n'+body)
    files = {}
    for part in msg.iter_parts():
        key = part.get_param('name', header='content-disposition')
        wf.require(key in ('manifest','atlas','credit') and key not in files and not part.is_multipart(), '桌宠文件不完整或重复。')
        blob = part.get_payload(decode=True)
        wf.require(blob and len(blob) <= ((16 << 20) if key=='atlas' else (128 << 10)), '桌宠文件过大或为空。')
        files[key] = blob
    wf.require('manifest' in files and 'atlas' in files, '缺少 pet.json 或精灵图。')
    manifest = read_object(files['manifest'])
    atlas = validate_atlas(manifest, files['atlas'])
    credit = read_object(files.get('credit', b'{}'))
    digest = hashlib.sha256()
    for key in ('manifest','atlas','credit'):
        digest.update(hashlib.sha256(files.get(key,b'')).digest())
    slug = 'local-' + digest.hexdigest()
    return store(location, uid, slug, skin_record(slug, manifest, credit, atlas))


def install(location, member_id, value):
    slug = identifier(value)
    wf.require(not re.fullmatch(r'local-[a-f0-9]{64}', slug), '本地桌宠请从文件夹导入。')
    with wf.database(location) as db:
        cached = db.execute('SELECT 1 FROM pet_skins WHERE slug=?', (slug,)).fetchone()
    item = None
    if not cached:
        wf.require(DOWNLOADS.acquire(blocking=False), '桌宠下载队列繁忙，请稍后重试。', 503)
        try:
            item = download(slug)
        finally:
            DOWNLOADS.release()
    return store(location, member_id, slug, item)


def store(location, member_id, slug, item):
    with wf.database(location, write=True) as db:
        wf.require(wf.one(db, 'members', member_id)['active'], '账号已停用。', 403)
        if item:
            db.execute('INSERT OR IGNORE INTO pet_skins(slug,name,author,license,atlas) VALUES(?,?,?,?,?)', item)
        db.execute('INSERT OR IGNORE INTO member_pets(member_id,slug) VALUES(?,?)', (member_id, slug))
    return {'ok': True, 'slug': slug}


def library(db, uid):
    return {'selected': wf.one(db, 'members', uid)['pet_slug'], 'items': wf.rows(db, '''
        SELECT p.slug,p.name,p.author,p.license FROM member_pets m JOIN pet_skins p ON p.slug=m.slug
        WHERE m.member_id=? ORDER BY p.name,p.slug''', (uid,))}


def select(db, uid, slug):
    if slug != '':
        slug = identifier(slug)
        wf.require(db.execute('SELECT 1 FROM member_pets WHERE member_id=? AND slug=?',(uid,slug)).fetchone(),
                   '请先把这个桌宠安装到自己的桌宠库。', 404)
    db.execute('UPDATE members SET pet_slug=? WHERE id=? AND active=1 AND pet_slug<>?', (slug,uid,slug))
    return {'ok': True}
