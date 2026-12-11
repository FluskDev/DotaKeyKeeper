# -*- mode: python ; coding: utf-8 -*-
# Сборка только того, что реально нужно приложению.
# collect_all('webview') тянет в exe все бэкенды pywebview (qt, gtk, cocoa),
# а вместе с ними PyQt5, numpy, PIL и cryptography - это +50 МБ лишнего.
# Interop DLL и WebView2Loader собирает штатный hook-webview.
from PyInstaller.utils.hooks import collect_all

datas = [('ui', 'ui')]
binaries = []
hiddenimports = [
    'clr',
    'webview.platforms.winforms',
    'webview.platforms.edgechromium',
    'webview.platforms.win32',
]

tmp_ret = collect_all('clr')
datas += tmp_ret[0]
binaries += tmp_ret[1]
hiddenimports += tmp_ret[2]

# guilib импортирует все бэкенды внутри функций, поэтому PyInstaller видит их
# статически и тянет Qt/Gtk/Cocoa вместе с PyQt5, numpy, PIL - лишние 50 МБ.
excludes = [
    'webview.platforms.android',
    'webview.platforms.cef',
    'webview.platforms.cocoa',
    'webview.platforms.gtk',
    'webview.platforms.mshtml',
    'webview.platforms.qt',
    'PyQt5',
    'PyQt6',
    'PySide2',
    'PySide6',
    'cefpython3',
    'gi',
    'kivy',
    'numpy',
    'PIL',
    'cryptography',
]


a = Analysis(
    ['run.py'],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=excludes,
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='DotaKeyKeeper',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['build\\icon.ico'],
)
