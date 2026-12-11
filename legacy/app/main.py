"""Точка входа Dota Key Keeper."""

from __future__ import annotations

import argparse
import json
import os
import sys
import threading
import time
from pathlib import Path

if not __package__:
    # Запуск напрямую: python app/main.py
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    __package__ = "app"

from . import updater, webview2_runtime
from .steam import find_steam_path
from .templates import Storage
from .version import APP_NAME, VERSION
from .webui import Backend

WINDOW_WIDTH = 1150
WINDOW_HEIGHT = 720
SPLASH_WIDTH = 460
SPLASH_HEIGHT = 280
SPLASH_MIN_SECONDS = 3.0
BACKGROUND = "#101113"


def centered_position(width: int, height: int) -> tuple[int | None, int | None]:
    """Координаты, чтобы окно оказалось по центру самого большого монитора."""
    try:
        import webview

        screens = list(webview.screens)
    except Exception:
        return None, None
    if not screens:
        return None, None
    screen = max(screens, key=lambda item: item.width * item.height)
    return (
        screen.x + (screen.width - width) // 2,
        screen.y + (screen.height - height) // 2,
    )


def _window_form(window):
    """Форма окна: у разных версий pywebview она лежит в native или в native.form."""
    native = getattr(window, "native", None)
    form = getattr(native, "form", None)
    return form if form is not None else native


def set_window_icon(window, icon_path: Path) -> None:
    """Ставит иконку в заголовок окна (pywebview не умеет этого сам)."""
    if sys.platform != "win32":
        return
    ico_path = icon_path.with_suffix(".ico")
    if not ico_path.is_file():
        print(f"нет файла иконки {ico_path}", file=sys.stderr)
        return

    form = _window_form(window)
    if form is None:
        return

    # 1) Через WinForms самого окна - самый надёжный путь для WebView2.
    try:
        from System.Drawing import Icon

        form.Icon = Icon(str(ico_path))
        return
    except Exception as error:
        print(f"иконка через WinForms не удалась: {error!r}", file=sys.stderr)

    # 2) WinAPI: WM_SETICON на дескрипторе окна.
    try:
        import ctypes
        from ctypes import wintypes

        raw_handle = form.Handle
        hwnd_value = raw_handle.ToInt64() if hasattr(raw_handle, "ToInt64") else int(raw_handle)
        hwnd = wintypes.HWND(hwnd_value)
        image_icon, load_from_file, default_size = 1, 0x10, 0x40
        handle = ctypes.windll.user32.LoadImageW(
            None, str(ico_path), image_icon, 0, 0, load_from_file | default_size
        )
        if not handle:
            print("LoadImageW вернул пустой результат", file=sys.stderr)
            return
        set_icon = 0x0080  # WM_SETICON
        ctypes.windll.user32.SendMessageW(hwnd, set_icon, 1, handle)  # ICON_BIG
        ctypes.windll.user32.SendMessageW(hwnd, set_icon, 0, handle)  # ICON_SMALL
    except Exception as error:
        print(f"иконка через WinAPI не удалась: {error!r}", file=sys.stderr)


def default_data_dir() -> Path:
    base = os.environ.get("LOCALAPPDATA") or str(Path.home())
    return Path(base) / "DotaKeyKeeper"


def ui_dir() -> Path:
    base = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))
    return base / "ui"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Шаблоны настроек Dota 2")
    parser.add_argument("--steam-path", help="Папка Steam (по умолчанию берётся из реестра)")
    parser.add_argument("--data-dir", help="Папка для шаблонов и бэкапов")
    parser.add_argument(
        "--no-splash", action="store_true", help="Без окна загрузки: сразу основное окно"
    )
    args = parser.parse_args(argv)

    import webview

    # Без рабочего рантайма WebView2 окно будет пустым - сообщаем причину сразу.
    problem = webview2_runtime.broken_reason()
    if problem:
        print(problem, file=sys.stderr)
        try:
            import ctypes

            ctypes.windll.user32.MessageBoxW(None, problem, APP_NAME, 0x10)
        except Exception:
            pass
        return 1

    storage = Storage(Path(args.data_dir) if args.data_dir else default_data_dir())
    storage.ensure()
    override = args.steam_path or storage.load_settings().get("steam_path")
    backend = Backend(storage, find_steam_path(override))

    started = time.monotonic()
    reveal_lock = threading.Lock()
    revealed = threading.Event()
    icon_path = ui_dir() / "assets" / "icon.png"
    splash_state = {"shown_at": None}

    class Api:
        """Единственный метод, видимый из JS: pywebview выставляет наружу все публичные атрибуты."""

        def __init__(self, target: Backend) -> None:
            self._backend = target

        def dispatch(self, raw: str) -> str:
            return self._backend.dispatch(raw)

    api = Api(backend)

    # Первое окно - главное: его цикл сообщений держит всё приложение.
    # Второе (заставка) pywebview создаёт сразу после него.
    main_window = webview.create_window(
        "Dota Key Keeper",
        url=ui_dir().joinpath("index.html").as_uri(),
        js_api=api,
        width=WINDOW_WIDTH,
        height=WINDOW_HEIGHT,
        x=centered_position(WINDOW_WIDTH, WINDOW_HEIGHT)[0],
        y=centered_position(WINDOW_WIDTH, WINDOW_HEIGHT)[1],
        min_size=(960, 540),
        background_color=BACKGROUND,
        hidden=not args.no_splash,
    )

    splash_window = None
    if not args.no_splash:
        splash_window = webview.create_window(
            "Dota Key Keeper - загрузка",
            url=ui_dir().joinpath("splash.html").as_uri(),
            width=SPLASH_WIDTH,
            height=SPLASH_HEIGHT,
            x=centered_position(SPLASH_WIDTH, SPLASH_HEIGHT)[0],
            y=centered_position(SPLASH_HEIGHT, SPLASH_HEIGHT)[1],
            frameless=True,
            resizable=False,
            easy_drag=True,
            background_color=BACKGROUND,
            hidden=True,
        )

    def push(state: dict) -> None:
        try:
            main_window.evaluate_js("DKK.setState(" + json.dumps(state) + ")")
        except Exception:
            pass

    def push_status(status: dict) -> None:
        try:
            main_window.evaluate_js("DKK.setStatus(" + json.dumps(status) + ")")
        except Exception:
            pass

    backend.status_sink = push_status

    def show_splash() -> None:
        """Показывает заставку. Пока страница не отрисована, окно скрыто - иначе мелькает чёрное."""
        if splash_window is None:
            return
        if splash_state["shown_at"] is None:
            splash_state["shown_at"] = time.monotonic()
        try:
            splash_window.show()
            print(f"[старт] заставка показана, прошло {time.monotonic() - started:.1f} с", flush=True)
        except Exception as error:
            print(f"не удалось показать заставку: {error!r}", file=sys.stderr)

    def reveal() -> None:
        """Показывает основное окно и убирает заставку. Повторный вызов безопасен."""
        with reveal_lock:
            if revealed.is_set():
                return
            revealed.set()
        try:
            set_window_icon(main_window, icon_path)
            main_window.show()
            print(f"[старт] основное окно показано, прошло {time.monotonic() - started:.1f} с", flush=True)
        except Exception as error:
            print(f"не удалось показать основное окно: {error!r}", file=sys.stderr)
        if splash_window is not None:
            try:
                splash_window.destroy()
            except Exception as error:
                print(f"не удалось закрыть заставку: {error!r}", file=sys.stderr)

    def reveal_after_splash() -> None:
        # Заставка показывается, когда её страница готова; ждём её появления.
        deadline = time.monotonic() + 3
        while splash_state["shown_at"] is None and time.monotonic() < deadline:
            time.sleep(0.05)
        if splash_state["shown_at"] is None:
            show_splash()
        remaining = SPLASH_MIN_SECONDS - (time.monotonic() - splash_state["shown_at"])
        if remaining > 0:
            time.sleep(remaining)
        reveal()

    def on_splash_loaded() -> None:
        print(f"[старт] страница заставки загружена, прошло {time.monotonic() - started:.1f} с", flush=True)
        # Даём кадр на отрисовку, чтобы окно открылось сразу с содержимым.
        time.sleep(0.2)
        show_splash()

    def on_loaded() -> None:
        print(f"[старт] основное окно загружено, прошло {time.monotonic() - started:.1f} с", flush=True)
        set_window_icon(main_window, icon_path)
        backend.start_polling(push)
        if splash_window is not None:
            threading.Thread(target=reveal_after_splash, daemon=True).start()
        if backend.storage.load_settings().get("checkOnStart", True):
            threading.Thread(target=check_updates_on_start, daemon=True).start()

    def check_updates_on_start() -> None:
        try:
            info = updater.check_for_updates(VERSION)
        except Exception:
            return
        if info is None:
            return
        settings = backend.storage.load_settings()
        update = dict(settings.get("update") or {})
        update.update(
            {
                "checked": True,
                "available": True,
                "version": info.version,
                "notes": info.notes,
                "url": info.url,
                "size": info.size_display,
            }
        )
        settings["update"] = update
        backend.storage.save_settings(settings)
        if settings.get("notifyUpdates", True):
            push_status({"kind": "warn", "text": f"Доступна новая версия {info.version}"})

    main_window.events.loaded += on_loaded
    if splash_window is not None:
        splash_window.events.loaded += on_splash_loaded
        splash_window.events.closed += lambda: reveal()

    # Страховка: если страница не загрузилась за 15 секунд, всё равно показываем окно.
    threading.Thread(target=lambda: (time.sleep(15), reveal()), daemon=True).start()

    webview.start()
    backend.stop_polling()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
