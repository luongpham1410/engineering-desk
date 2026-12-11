"""Windows 管理员维护正式素材；开发模式只提供显著标记的测试素材。"""
from pathlib import Path
from io import BytesIO
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from PIL import Image
from .settings import resource_root

PROTECTED_SDDL = 'O:BAG:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FRFX;;;BU)'
MACHINE_ROOT = Path(os.environ.get('PROGRAMDATA', 'C:/ProgramData')) / 'DepartmentPDFStamp'


def is_admin():
    return os.name == 'nt' and bool(ctypes.windll.shell32.IsUserAnAdmin())


def _security_api():
    adv = ctypes.WinDLL('advapi32', use_last_error=True)
    adv.GetNamedSecurityInfoW.argtypes = [wintypes.LPWSTR, wintypes.DWORD, wintypes.DWORD,
        ctypes.POINTER(ctypes.c_void_p),ctypes.c_void_p,ctypes.POINTER(ctypes.c_void_p),ctypes.c_void_p,ctypes.POINTER(ctypes.c_void_p)]
    adv.GetNamedSecurityInfoW.restype = wintypes.DWORD
    adv.ConvertSidToStringSidW.argtypes = [ctypes.c_void_p,ctypes.POINTER(wintypes.LPWSTR)]
    adv.ConvertSidToStringSidW.restype = wintypes.BOOL
    adv.GetAce.argtypes = [ctypes.c_void_p,wintypes.DWORD,ctypes.POINTER(ctypes.c_void_p)]
    adv.GetAce.restype = wintypes.BOOL
    adv.ConvertStringSecurityDescriptorToSecurityDescriptorW.argtypes = [wintypes.LPCWSTR,wintypes.DWORD,ctypes.POINTER(ctypes.c_void_p),ctypes.POINTER(wintypes.DWORD)]
    adv.ConvertStringSecurityDescriptorToSecurityDescriptorW.restype = wintypes.BOOL
    adv.SetFileSecurityW.argtypes = [wintypes.LPCWSTR,wintypes.DWORD,ctypes.c_void_p]
    adv.SetFileSecurityW.restype = wintypes.BOOL
    return adv


def _free(ptr):
    kernel = ctypes.WinDLL('kernel32',use_last_error=True)
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree(ptr)


def _sid_text(adv, ptr):
    value = wintypes.LPWSTR()
    if not adv.ConvertSidToStringSidW(ptr,ctypes.byref(value)):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        return value.value
    finally:
        _free(value)


def verify_protected(path):
    """检查实际 ACL 和所有者，不将 UI 登录或文件只读属性视作保护。"""
    if os.name != 'nt':
        raise PermissionError('正式素材仅支持 Windows NTFS 权限部署')
    path = Path(path)
    if path.is_symlink() or path.is_junction():
        raise PermissionError('受保护目录或素材不能是链接')
    adv = _security_api()
    owner, dacl, descriptor = ctypes.c_void_p(),ctypes.c_void_p(),ctypes.c_void_p()
    error = adv.GetNamedSecurityInfoW(str(path),1,0x1|0x4,ctypes.byref(owner),None,ctypes.byref(dacl),None,ctypes.byref(descriptor))
    if error:
        raise ctypes.WinError(error)
    try:
        trusted = {'S-1-5-18','S-1-5-32-544'}
        if _sid_text(adv,owner) not in trusted:
            raise PermissionError('正式素材所有者必须为 Administrators 或 SYSTEM')
        if not dacl.value:
            raise PermissionError('正式素材没有有效的访问控制列表')
        count = ctypes.c_ushort.from_address(dacl.value+4).value
        # FILE_WRITE_DATA / APPEND / WRITE_EA / DELETE_CHILD / WRITE_ATTRIBUTES /
        # DELETE / WRITE_DAC / WRITE_OWNER / GENERIC_WRITE / GENERIC_ALL
        write_mask = 0x2|0x4|0x10|0x40|0x100|0x10000|0x40000|0x80000|0x40000000|0x10000000
        for index in range(count):
            ace = ctypes.c_void_p()
            if not adv.GetAce(dacl,index,ctypes.byref(ace)):
                raise ctypes.WinError(ctypes.get_last_error())
            kind = ctypes.c_ubyte.from_address(ace.value).value
            if kind == 0:  # ACCESS_ALLOWED_ACE
                mask = ctypes.c_ulong.from_address(ace.value+4).value
                sid = _sid_text(adv,ctypes.c_void_p(ace.value+8))
                if mask & write_mask and sid not in trusted:
                    raise PermissionError('正式素材允许普通用户写入，请重新执行管理员部署')
            elif kind != 1:  # 保守拒绝未知、对象或条件 ACE
                raise PermissionError('正式素材 ACL 含不支持的权限条目，请重新部署')
    finally:
        _free(descriptor)


def protect(path):
    if not is_admin():
        raise PermissionError('需要 Windows 管理员权限维护正式印章')
    path = Path(path)
    if path.is_symlink() or path.is_junction() or (path.is_file() and path.stat().st_nlink != 1):
        raise PermissionError('正式素材不能使用符号链接、目录联接或硬链接')
    adv = _security_api()
    sd = ctypes.c_void_p()
    if not adv.ConvertStringSecurityDescriptorToSecurityDescriptorW(PROTECTED_SDDL,1,ctypes.byref(sd),None):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        if not adv.SetFileSecurityW(str(path),0x1|0x4|0x80000000,sd):
            raise ctypes.WinError(ctypes.get_last_error())
    finally:
        _free(sd)
    verify_protected(path)


def install_authorized_seal(png_path, root=MACHINE_ROOT):
    if not is_admin():
        raise PermissionError('请从管理员入口维护正式印章')
    return install_authorized_bytes(Path(png_path).read_bytes(),Path(png_path).name,root)


def install_authorized_bytes(raw, label, root=MACHINE_ROOT, provenance=None):
    if not is_admin():
        raise PermissionError('请从管理员入口维护正式印章')
    with Image.open(BytesIO(raw)) as im:
        if im.format != 'PNG' or im.width*im.height > 40_000_000:
            raise ValueError('请选择不超过 4000 万像素的 PNG 素材')
        im.verify()
    root = Path(root)
    root.mkdir(parents=True,exist_ok=True)
    if root.is_symlink() or root.is_junction():
        raise PermissionError('正式素材目录不能使用链接')
    protect(root)
    stamps = root/'stamps'
    stamps.mkdir(exist_ok=True)
    protect(stamps)
    digest = hashlib.sha256(raw).hexdigest()
    target = stamps / (digest + '.png')
    # 按摘要创建不可混淆版本；旧版本保留以便追溯。
    if not target.exists():
        target.write_bytes(raw)
    protect(target)
    manifest = root/'seal.json'
    import uuid
    temp = root/('seal-'+uuid.uuid4().hex+'.tmp')
    with temp.open('x',encoding='utf-8') as stream:
        json.dump({'file':target.name,'sha256':digest,'label':label,'provenance':provenance},stream,ensure_ascii=False,indent=2)
    protect(temp)
    os.replace(temp,manifest)
    verify_protected(manifest)
    return digest


def load_seal(demo=False, root=MACHINE_ROOT):
    if demo:
        return (resource_root()/'stamps'/'test_only.png').read_bytes(), 'TEST / 测试专用 · 非正式印章'
    root = Path(root)
    if not (root/'seal.json').is_file():
        raise PermissionError('尚未安装正式授权素材，请由管理员通过管理员入口导入 PNG，或切换测试模式')
    for path in (root,root/'seal.json',root/'stamps'):
        verify_protected(path)
    manifest = json.loads((root/'seal.json').read_text(encoding='utf-8'))
    filename = manifest['file']
    if filename != Path(filename).name or not filename.endswith('.png'):
        raise PermissionError('印章清单路径无效')
    target = root/'stamps'/filename
    verify_protected(target)
    raw = target.read_bytes()
    if hashlib.sha256(raw).hexdigest() != manifest['sha256']:
        raise PermissionError('正式印章摘要不匹配，已拒绝使用')
    return raw, manifest['label']
