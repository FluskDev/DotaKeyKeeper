"""Проверка обновлений и самообновление приложения.

Логика: спрашиваем GitHub API о последнем релизе, сравниваем версии, скачиваем
exe и заменяем текущий файл. Замена запускается после выхода процесса — на Windows
запущенный .exe нельзя перезаписать.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from .version import API_LATEST, REPO_URL, VERSION

TIMEOUT = 20
USER_AGENT = "DotaKeyKeeper"


class UpdateError(Exception):
    pass


@dataclass(frozen=True)
class UpdateInfo:
    version: str
    tag: str
    url: str
    notes: str
    asset_name: str
    asset_url: str
    size: int

    @property
    def size_display(self) -> str:
        megabytes = self.size / (1024 * 1024)
        return f"{megabytes:.1f} МБ"


def parse_version(text: str) -> tuple[int, ...]:
    """'v1.2.3' → (1, 2, 3). Нечисловые куски отбрасываются."""
    numbers = re.findall(r"\d+", text or "")
    return tuple(int(item) for item in numbers[:4]) or (0,)


def is_newer(latest: str, current: str = VERSION) -> bool:
    return parse_version(latest) > parse_version(current)


def _request_json(url: str, timeout: int = TIMEOUT) -> dict:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/vnd.github+json"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        raise UpdateError(f"GitHub вернул ошибку {error.code}") from error
    except urllib.error.URLError as error:
        raise UpdateError(f"Нет связи с GitHub: {error.reason}") from error
    except (TimeoutError, json.JSONDecodeError) as error:
        raise UpdateError(f"Не удалось получить данные о релизе: {error}") from error


def fetch_release(timeout: int = TIMEOUT) -> dict:
    return _request_json(API_LATEST, timeout=timeout)


def check_for_updates(current: str = VERSION, timeout: int = TIMEOUT) -> UpdateInfo | None:
    """Возвращает информацию о новой версии либо None, если обновлений нет."""
    release = fetch_release(timeout=timeout)
    tag = str(release.get("tag_name") or "")
    if not tag:
        raise UpdateError("Релиз не содержит номера версии")

    assets = release.get("assets") or []
    exe_asset = next((item for item in assets if str(item.get("name", "")).lower().endswith(".exe")), None)
    if exe_asset is None:
        raise UpdateError("В релизе нет файла .exe")

    version = tag.lstrip("vV")
    if not is_newer(version, current):
        return None

    return UpdateInfo(
        version=version,
        tag=tag,
        url=str(release.get("html_url") or REPO_URL),
        notes=str(release.get("body") or ""),
        asset_name=str(exe_asset.get("name")),
        asset_url=str(exe_asset.get("browser_download_url")),
        size=int(exe_asset.get("size") or 0),
    )


def download_update(
    info: UpdateInfo,
    destination: Path,
    progress: Callable[[int, int], None] | None = None,
    timeout: int = 300,
) -> Path:
    """Скачивает .exe новой версии в destination."""
    destination.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(info.asset_url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            total = int(response.headers.get("Content-Length") or info.size or 0)
            done = 0
            temporary = destination.with_suffix(".part")
            with temporary.open("wb") as handle:
                while True:
                    chunk = response.read(64 * 1024)
                    if not chunk:
                        break
                    handle.write(chunk)
                    done += len(chunk)
                    if progress is not None:
                        progress(done, total)
            temporary.replace(destination)
    except urllib.error.URLError as error:
        raise UpdateError(f"Не удалось скачать обновление: {error.reason}") from error
    except OSError as error:
        raise UpdateError(f"Ошибка записи файла: {error}") from error
    return destination


def current_executable() -> Path | None:
    """Путь к запущенному .exe или None, если приложение запущено из исходников."""
    if not getattr(sys, "frozen", False):
        return None
    return Path(sys.executable)


def _install_script(target: Path, downloaded: Path, pid: int) -> Path:
    """Готовит скрипт: дождаться выхода процесса, заменить файл, запустить заново."""
    script = downloaded.parent / "install_update.bat"
    script.write_text(
        "@echo off\r\n"
        ":wait\r\n"
        'ping -n 2 127.0.0.1 >nul\r\n'
        f'tasklist /fi "PID eq {pid}" | find "{pid}" >nul\r\n'
        "if not errorlevel 1 goto wait\r\n"
        f'move /Y "{downloaded}" "{target}" >nul\r\n'
        f'start "" "{target}"\r\n'
        'del "%~f0"\r\n',
        encoding="ascii",
        errors="replace",
    )
    return script


def install_update(downloaded: Path, target: Path | None = None) -> bool:
    """Заменяет текущий exe на скачанный. Возвращает False, если запущено из исходников."""
    target = target or current_executable()
    if target is None:
        raise UpdateError("Приложение запущено из исходников — обновление применимо только к .exe")

    script = _install_script(target, downloaded, os.getpid())
    creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    subprocess.Popen(
        ["cmd", "/c", str(script)],
        creationflags=creation_flags,
        close_fds=True,
    )
    return True


def cleanup_old_versions(directory: Path, keep: int = 3) -> list[Path]:
    """Удаляет старые exe в каталоге, оставляя keep последних."""
    if not directory.is_dir():
        return []
    files = sorted(
        (item for item in directory.glob("DotaKeyKeeper*.exe") if item.is_file()),
        key=lambda item: item.stat().st_mtime,
        reverse=True,
    )
    removed: list[Path] = []
    for item in files[keep:]:
        try:
            item.unlink()
            removed.append(item)
        except OSError:
            continue
    return removed


def download_to_temp(info: UpdateInfo, progress: Callable[[int, int], None] | None = None) -> Path:
    directory = Path(tempfile.gettempdir()) / "DotaKeyKeeper" / "update"
    if directory.exists():
        shutil.rmtree(directory, ignore_errors=True)
    directory.mkdir(parents=True, exist_ok=True)
    return download_update(info, directory / info.asset_name, progress=progress)
