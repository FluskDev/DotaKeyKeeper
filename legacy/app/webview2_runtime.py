"""Проверка рантайма Edge WebView2.

Без него окно приложения останется пустым: WebView2 - системный компонент,
который ставится вместе с Edge, и его установка может повредиться.
"""

from __future__ import annotations

import os
import sys

CLIENT_ID = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
KEYS = (
    (r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{0}", "HKEY_LOCAL_MACHINE"),
    (r"SOFTWARE\Microsoft\EdgeUpdate\Clients\{0}", "HKEY_CURRENT_USER"),
)

FIX_URL = "https://developer.microsoft.com/microsoft-edge/webview2/"


def registered_runtimes() -> list[tuple[str, str]]:
    """Зарегистрированные рантаймы WebView2 как список (версия, папка)."""
    if sys.platform != "win32":
        return []
    try:
        import winreg
    except ImportError:
        return []

    roots = {
        "HKEY_LOCAL_MACHINE": winreg.HKEY_LOCAL_MACHINE,
        "HKEY_CURRENT_USER": winreg.HKEY_CURRENT_USER,
    }
    found: list[tuple[str, str]] = []
    for template, root_name in KEYS:
        try:
            with winreg.OpenKey(roots[root_name], template.format(CLIENT_ID)) as key:
                version, _ = winreg.QueryValueEx(key, "pv")
                location, _ = winreg.QueryValueEx(key, "location")
        except OSError:
            continue
        found.append((str(version), str(location)))
    return found


def broken_reason(runtimes: list[tuple[str, str]] | None = None) -> str | None:
    """Причина, по которой WebView2 не запустится, или None, если всё в порядке."""
    runtimes = registered_runtimes() if runtimes is None else runtimes
    if not runtimes:
        # Не смогли определить состояние - запуск не блокируем.
        return None
    for version, location in runtimes:
        if not os.path.isfile(os.path.join(location, version, "msedge.dll")):
            return (
                f"Microsoft Edge WebView2 Runtime {version} установлен с повреждениями: "
                f"в папке {location} нет файла msedge.dll. "
                f"Переустановите рантайм: {FIX_URL}"
            )
    return None
