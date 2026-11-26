# -*- mode: python ; coding: utf-8 -*-
from PyInstaller.utils.hooks import collect_all
import pdfplumber  # Fail the build if the desktop contract importer would be unusable.

datas = [('desktop/icon.ico', 'desktop'), ('desktop/version.json', 'desktop'),
         ('desktop/assets/pet-cat.png', 'desktop/assets'),
         ('desktop/assets/project-template.zip', 'desktop/assets')]
binaries = []
hiddenimports = ['webview.platforms.winforms', 'pystray._win32']
tmp_ret = collect_all('webview')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]


a = Analysis(
    ['desktop/app.py'],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='EngineeringDesk',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['desktop/icon.ico'],
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name='EngineeringDesk',
)
