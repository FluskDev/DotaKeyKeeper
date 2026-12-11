"""Поиск Steam, аккаунтов Dota 2 и проверка, запущена ли игра."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from . import vdf

try:
    import winreg
except ImportError:  # pragma: no cover - не Windows
    winreg = None  # type: ignore[assignment]

try:
    import psutil
except ImportError:  # pragma: no cover - psutil не установлен
    psutil = None  # type: ignore[assignment]

DOTA_APPID = "570"
STEAMID64_BASE = 76561197960265728
KEYS_FILE = "remote/cfg/dotakeys_personal.lst"
GAME_PROCESS = "dota2.exe"


@dataclass(frozen=True)
class SteamAccount:
    id3: str
    persona: str
    account_name: str
    path: Path
    has_keys: bool
    is_active: bool

    @property
    def title(self) -> str:
        return f"{self.persona} ({self.id3})" if self.persona else self.id3


def _reg_value(root: Any, subkey: str, name: str) -> str | None:
    if winreg is None:
        return None
    try:
        with winreg.OpenKey(root, subkey) as key:
            value, _ = winreg.QueryValueEx(key, name)
    except OSError:
        return None
    return str(value) if value else None


def find_steam_path(override: str | Path | None = None) -> Path | None:
    candidates: list[str] = []
    if override:
        candidates.append(str(override))
    else:
        hkcu = getattr(winreg, "HKEY_CURRENT_USER", None)
        hklm = getattr(winreg, "HKEY_LOCAL_MACHINE", None)
        for root, subkey, name in (
            (hkcu, r"Software\Valve\Steam", "SteamPath"),
            (hklm, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"),
            (hklm, r"SOFTWARE\Valve\Steam", "InstallPath"),
        ):
            if root is None:
                continue
            value = _reg_value(root, subkey, name)
            if value:
                candidates.append(value)
        candidates.append(r"C:\Program Files (x86)\Steam")

    for candidate in candidates:
        path = Path(candidate)
        if (path / "userdata").is_dir():
            return path
    return None


def read_login_users(steam_path: Path) -> dict[str, tuple[str, str]]:
    """id3 -> (логин, ник) из config/loginusers.vdf."""
    file = steam_path / "config" / "loginusers.vdf"
    if not file.is_file():
        return {}
    try:
        data = vdf.parse_bytes(file.read_bytes())
    except vdf.VdfError:
        return {}
    users = data.get("users")
    if not isinstance(users, dict):
        return {}
    result: dict[str, tuple[str, str]] = {}
    for steam_id64, info in users.items():
        if not isinstance(info, dict):
            continue
        try:
            id3 = str(int(steam_id64) - STEAMID64_BASE)
        except ValueError:
            continue
        result[id3] = (str(info.get("AccountName", "")), str(info.get("PersonaName", "")))
    return result


def active_user_id3() -> str | None:
    hkcu = getattr(winreg, "HKEY_CURRENT_USER", None)
    return _reg_value(hkcu, r"Software\Valve\Steam\ActiveProcess", "ActiveUser")


def is_game_running() -> bool:
    if psutil is None:
        return False
    try:
        for proc in psutil.process_iter(["name"]):
            name = proc.info.get("name")
            if name and name.lower() == GAME_PROCESS:
                return True
    except (psutil.Error, OSError):
        return False
    return False


def list_accounts(steam_path: Path) -> list[SteamAccount]:
    userdata = steam_path / "userdata"
    if not userdata.is_dir():
        return []
    users = read_login_users(steam_path)
    active = active_user_id3()
    accounts: list[SteamAccount] = []
    for entry in userdata.iterdir():
        if not entry.is_dir() or not entry.name.isdigit():
            continue
        app_dir = entry / DOTA_APPID
        if not app_dir.is_dir():
            continue
        account_name, persona = users.get(entry.name, ("", ""))
        accounts.append(
            SteamAccount(
                id3=entry.name,
                persona=persona,
                account_name=account_name,
                path=app_dir,
                has_keys=(app_dir / KEYS_FILE).is_file(),
                is_active=entry.name == active,
            )
        )

    def sort_key(account: SteamAccount) -> tuple[int, float]:
        keys_file = account.path / KEYS_FILE
        mtime = keys_file.stat().st_mtime if keys_file.is_file() else 0.0
        return (0 if account.is_active else 1, -mtime)

    accounts.sort(key=sort_key)
    return accounts
