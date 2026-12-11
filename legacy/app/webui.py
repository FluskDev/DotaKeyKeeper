"""Бэкенд веб-интерфейса: собирает состояние и обрабатывает действия."""

from __future__ import annotations

import json
import os
import sys
import threading
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Protocol

from . import steam, updater, vdf
from .keysview import GROUP_ENGINE, GROUP_HEROES, GROUP_ITEMS, EMPTY, KeyRow, build_rows, diff_rows
from .steam import SteamAccount
from .templates import (
    CATEGORY_LABELS,
    ENTRIES,
    Entry,
    Storage,
    Template,
    TemplateError,
    changed_categories,
    read_account_entries,
    read_video_device,
)
from .version import APP_NAME, REPO_URL, VERSION

KEYS_REL = "remote/cfg/dotakeys_personal.lst"
ENGINE_REL = "remote/user_keys.vcfg"
VIDEO_REL = "local/cfg/video.txt"

# Файлы раскладки: без них раздел "Раскладка" пуст. Остальные категории
# можно потерять без последствий - их состав виден в разделе "Состав".
ESSENTIAL_PATHS = (KEYS_REL, ENGINE_REL)

TO_UI_CATEGORY = {"keys": "keys", "gameplay": "game", "video": "video", "guides": "guides", "legacy": "legacy"}
FROM_UI_CATEGORY = {value: key for key, value in TO_UI_CATEGORY.items()}

GROUP_ORDER = ("Герой", "Предметы", "Курьер", "Магазин", "Камера", "Чат", "Интерфейс", "Управление")
MODE_LABELS = {"": "Обычный", "0": "Обычный", "1": "Быстрое применение", "2": "Быстрое с индикатором"}

_PREFIX_GROUPS = (
    ("Chat", "Чат"),
    ("Courier", "Курьер"),
    ("Inventory", "Предметы"),
    ("Shop", "Магазин"),
    ("Purchase", "Магазин"),
    ("GrabStash", "Магазин"),
    ("Camera", "Камера"),
    ("OverlayMap", "Камера"),
    ("Spectator", "Интерфейс"),
    ("Scoreboard", "Интерфейс"),
    ("Screenshot", "Интерфейс"),
    ("Console", "Интерфейс"),
    ("CombatLog", "Интерфейс"),
    ("InspectHero", "Интерфейс"),
    ("DeathSummary", "Интерфейс"),
    ("RecentEvent", "Интерфейс"),
    ("Ability", "Герой"),
    ("Learn", "Герой"),
    ("Talent", "Герой"),
    ("NeutralItem", "Герой"),
    ("Hero", "Герой"),
    ("SelectAll", "Герой"),
    ("UseActionItem", "Герой"),
    ("ControlGroup", "Управление"),
    ("Pause", "Управление"),
    ("Activate", "Управление"),
    ("Escape", "Управление"),
)


class Dialogs(Protocol):
    def pick_folder(self) -> str | None: ...

    def save_file(self, suggested: str) -> str | None: ...

    def open_file(self) -> str | None: ...


def ui_group(row: KeyRow) -> str:
    if row.group == GROUP_ITEMS:
        return "Предметы"
    if row.group == GROUP_HEROES:
        return "Герой"
    if row.group == GROUP_ENGINE:
        return "Управление"
    for prefix, group in _PREFIX_GROUPS:
        if row.action.startswith(prefix):
            return group
    return "Управление"


def mode_label(mode: str) -> str:
    return MODE_LABELS.get(mode, f"Режим {mode}")


def describe_video(data: bytes | None) -> str:
    if data is None:
        return "неизвестно"
    try:
        parsed = vdf.parse_bytes(data)
    except vdf.VdfError:
        return "неизвестно"
    video = parsed.get("video.cfg")
    if not isinstance(video, dict):
        return "неизвестно"

    def value(name: str) -> str:
        item = video.get(name)
        return item if isinstance(item, str) else ""

    parts: list[str] = []
    width, height = value("setting.defaultres"), value("setting.defaultresheight")
    if width and height:
        parts.append(f"{width}×{height}")
    try:
        numerator = int(value("setting.refreshrate_numerator"))
        denominator = int(value("setting.refreshrate_denominator"))
    except ValueError:
        numerator = denominator = 0
    if denominator:
        parts.append(f"{round(numerator / denominator)} Гц")
    vendor, device = value("VendorID"), value("DeviceID")
    if vendor and device:
        parts.append(f"GPU {vendor}:{device}")
    return " · ".join(parts) or "неизвестно"


def _binding(row: KeyRow) -> dict[str, str]:
    return {
        "key": "" if row.key == EMPTY else row.key,
        "mod": row.modifier,
        "mode": mode_label(row.mode),
    }


def _binding_rows(rows: list[KeyRow]) -> list[dict[str, str]]:
    ordered = sorted(
        rows,
        key=lambda row: (
            1 if row.hero else 0,  # привязки отдельных героев - в конец
            GROUP_ORDER.index(ui_group(row)) if ui_group(row) in GROUP_ORDER else len(GROUP_ORDER),
            row.title.lower(),
        ),
    )
    return [{"group": ui_group(row), "action": row.title, **_binding(row)} for row in ordered]


def _diff_rows(differences: list) -> list[dict[str, Any]]:
    kinds = {"changed": "changed", "only_current": "only-now", "only_template": "only-tpl"}
    result: list[dict[str, Any]] = []
    for item in differences:
        result.append(
            {
                "action": item.title,
                "group": item.group,
                "kind": kinds[item.kind],
                "now": _binding(item.current_row) if item.current_row else None,
                "tpl": _binding(item.template_row) if item.template_row else None,
            }
        )
    return result


def _short_stamp(value: str) -> str:
    try:
        return datetime.fromisoformat(value).strftime("%d.%m %H:%M")
    except ValueError:
        return value


def _ok(text: str) -> dict[str, str]:
    return {"kind": "ok", "text": text}


def _info(text: str) -> dict[str, str]:
    return {"kind": "info", "text": text}


def _err(text: str) -> dict[str, str]:
    return {"kind": "err", "text": text}


class Backend:
    def __init__(
        self,
        storage: Storage,
        steam_path: Path | None,
        dialogs: Dialogs | None = None,
        game_check: Callable[[], bool] = steam.is_game_running,
    ) -> None:
        self.storage = storage
        self.steam_path = steam_path
        self.dialogs = dialogs
        self.game_check = game_check
        self.accounts: list[SteamAccount] = []
        self.templates: list[Template] = []
        self.selected_account_id: str | None = None
        self.selected_template_id: str | None = None
        self.status_sink: Callable[[dict[str, str]], None] | None = None
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self.refresh()

    # --- данные ---

    def refresh(self) -> None:
        self.accounts = steam.list_accounts(self.steam_path) if self.steam_path else []
        self.templates = self.storage.list_templates()
        ids = [account.id3 for account in self.accounts]
        if self.selected_account_id not in ids:
            preferred = self.storage.load_settings().get("last_account")
            self.selected_account_id = preferred if preferred in ids else (ids[0] if ids else None)
        if self.selected_template_id not in [template.id for template in self.templates]:
            self.selected_template_id = None
        self._drop_foreign_main_templates()

    def _drop_foreign_main_templates(self) -> None:
        """Убирает привязки основного профиля к шаблонам чужих аккаунтов."""
        settings = self.storage.load_settings()
        main_templates = settings.get("main_templates")
        if not isinstance(main_templates, dict):
            return
        owners = {template.id: template.account_id3 for template in self.templates}
        cleaned = {
            account_id3: template_id
            for account_id3, template_id in main_templates.items()
            if owners.get(template_id) == account_id3
        }
        if cleaned != main_templates:
            settings["main_templates"] = cleaned
            self.storage.save_settings(settings)

    def account(self) -> SteamAccount | None:
        return next((item for item in self.accounts if item.id3 == self.selected_account_id), None)

    def template(self) -> Template | None:
        return next((item for item in self.templates if item.id == self.selected_template_id), None)

    @staticmethod
    def _template_bytes(template: Template, relative: str) -> bytes | None:
        if any(item["path"] == relative for item in template.entries):
            return template.read_entry(relative)
        return None

    def _account_rows(self, captured: list[tuple[Entry, bytes]]) -> list[KeyRow]:
        keys = next((data for entry, data in captured if entry.path == KEYS_REL), None)
        engine = next((data for entry, data in captured if entry.path == ENGINE_REL), None)
        return build_rows(keys, engine)

    def _template_rows(self, template: Template) -> list[KeyRow]:
        return build_rows(
            self._template_bytes(template, KEYS_REL),
            self._template_bytes(template, ENGINE_REL),
        )

    @staticmethod
    def _files_from_template(template: Template) -> list[dict[str, Any]]:
        result: list[dict[str, Any]] = []
        for item in template.entries:
            directory, _, name = item["path"].rpartition("/")
            result.append(
                {
                    "category": TO_UI_CATEGORY.get(item["category"], item["category"]),
                    "path": directory.replace("/", "\\") + "\\" if directory else "",
                    "name": name,
                    "size": item["size"],
                }
            )
        return result

    @staticmethod
    def _files_from_entries(captured: list[tuple[Entry, bytes]]) -> list[dict[str, Any]]:
        result: list[dict[str, Any]] = []
        for entry, data in captured:
            directory, _, name = entry.path.rpartition("/")
            result.append(
                {
                    "category": TO_UI_CATEGORY.get(entry.category, entry.category),
                    "path": directory.replace("/", "\\") + "\\" if directory else "",
                    "name": name,
                    "size": len(data),
                }
            )
        return result

    @staticmethod
    def _account_notice(account: SteamAccount | None, captured: list[tuple[Entry, bytes]]) -> str:
        """Объясняет, почему на аккаунте нет настроек Dota 2."""
        if account is None:
            return ""
        if not captured:
            return (
                f"На аккаунте ID {account.id3} нет файлов настроек Dota 2. "
                "Чтобы начать: запустите Dota 2 и выйдите из игры - игра запишет свои настройки; "
                "или примените шаблон - он создаст эти файлы. "
                "Если настройки были на другом ПК, проверьте синхронизацию Steam Cloud "
                "(Steam -> Настройки -> Cloud -> Dota 2 -> Восстановить)."
            )
        found = {entry.path for entry, _ in captured}
        labels: list[str] = []
        for entry in ENTRIES:
            if entry.path not in ESSENTIAL_PATHS or entry.path in found:
                continue
            label = CATEGORY_LABELS.get(entry.category, entry.category)
            if label not in labels:
                labels.append(label)
        if not labels:
            return ""
        return "Нет файлов: " + ", ".join(labels) + "."

    # --- состояние ---

    def build_state(self) -> dict[str, Any]:
        account = self.account()
        template = self.template()
        main = self.storage.main_template(account.id3) if account else None
        captured = read_account_entries(account.path) if account else []
        current_rows = self._account_rows(captured)
        current_files = self._files_from_entries(captured)

        if template is not None:
            target_rows = self._template_rows(template)
            bindings = _binding_rows(target_rows)
            differences = diff_rows(current_rows, target_rows)
            files = self._files_from_template(template)
        else:
            # В текущих настройках отличий нет: они считаются только для шаблона.
            bindings = _binding_rows(current_rows)
            differences = []
            files = current_files

        templates: list[dict[str, Any]] = []
        for item in self.templates:
            owner = next((acc for acc in self.accounts if acc.id3 == item.account_id3), None)
            saved_video = item.read_entry(VIDEO_REL) if any(e["path"] == VIDEO_REL for e in item.entries) else None
            local_video = next((data for entry, data in captured if entry.path == VIDEO_REL), None)
            saved_device = read_video_device(saved_video) if saved_video else None
            local_device = read_video_device(local_video) if local_video else None
            templates.append(
                {
                    "id": item.id,
                    "name": item.name,
                    "accountId": item.account_id3,
                    "accountNick": owner.persona if owner else (item.persona or "-"),
                    "created": item.created,
                    "updated": item.updated or None,
                    "files": len(item.entries),
                    "size": sum(entry["size"] for entry in item.entries),
                    "videoForeign": bool(saved_device and local_device and saved_device != local_device),
                    "videoInfo": (
                        {"saved": describe_video(saved_video), "local": describe_video(local_video)}
                        if saved_device and local_device and saved_device != local_device
                        else None
                    ),
                    "main": bool(account and main and main.id == item.id),
                    "ownAccount": bool(account and item.account_id3 == account.id3),
                }
            )

        rollback = None
        if account is not None:
            backups = self.storage.list_backups(account.id3)
            if backups:
                latest = backups[0]
                rollback = {
                    "label": _short_stamp(latest.created),
                    "templateName": latest.applied_template or "шаблона",
                }

        return {
            "steamPath": str(self.steam_path) if self.steam_path else None,
            "accounts": [
                {"id": item.id3, "nick": item.persona or item.id3, "active": item.is_active}
                for item in self.accounts
            ],
            "selectedAccountId": account.id3 if account else None,
            "game": {"running": bool(self.game_check())},
            "templates": templates,
            "selectedTemplateId": template.id if template else None,
            "live": template is None,
            "bindings": bindings,
            "diff": _diff_rows(differences),
            "files": files,
            "current": {
                "files": len(current_files),
                "size": sum(item["size"] for item in current_files),
                "path": str(account.path) if account else "",
                "notice": self._account_notice(account, captured),
            },
            "rollback": rollback,
            "profile": self._profile(account, template, current_rows),
            "settings": self._settings(),
        }

    def _settings(self) -> dict[str, Any]:
        stored = self.storage.load_settings()
        update = stored.get("update") or {}
        return {
            "appName": APP_NAME,
            "version": VERSION,
            "steamPath": str(self.steam_path) if self.steam_path else None,
            "dataPath": str(self.storage.root),
            "frozen": bool(getattr(sys, "frozen", False)),
            "repoUrl": REPO_URL,
            "checkOnStart": bool(stored.get("checkOnStart", True)),
            "notifyUpdates": bool(stored.get("notifyUpdates", True)),
            "update": {
                "checked": bool(update.get("checked")),
                "available": bool(update.get("available")),
                "version": update.get("version"),
                "notes": update.get("notes"),
                "url": update.get("url"),
                "size": update.get("size"),
            },
        }

    def _profile(
        self, account: SteamAccount | None, template: Template | None, current_rows: list[KeyRow]
    ) -> dict[str, str]:
        # Полоса статуса живёт только рядом с открытым шаблоном:
        # в текущих настройках показывать нечего.
        if account is None or template is None:
            return {"kind": "none", "text": ""}
        differences = diff_rows(current_rows, self._template_rows(template))
        categories = changed_categories(account, template)
        if not differences and not categories:
            return {"kind": "same", "text": f"Совпадает с шаблоном \"{template.name}\""}
        parts: list[str] = []
        if differences:
            parts.append(f"отличий в раскладке: {len(differences)}")
        if categories:
            parts.append("изменено: " + ", ".join(CATEGORY_LABELS.get(item, item) for item in categories))
        return {
            "kind": "diff",
            "text": f"Есть изменения относительно шаблона \"{template.name}\" - " + "; ".join(parts),
        }

    # --- действия ---

    def dispatch(self, raw: str) -> str:
        try:
            message = json.loads(raw)
        except json.JSONDecodeError:
            message = {}
        if not isinstance(message, dict):
            message = {}
        payload = message.get("payload")
        result = self.handle(str(message.get("name", "")), payload if isinstance(payload, dict) else {})
        return json.dumps(result)

    def handle(self, name: str, payload: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            try:
                status = self._handle(name, payload)
            except (TemplateError, OSError) as error:
                status = _err(str(error))
            return {"state": self.build_state(), "status": status}

    def _handle(self, name: str, payload: dict[str, Any]) -> dict[str, str] | None:
        if name in ("ui-ready", "init", "refresh"):
            self.refresh()
            if name == "refresh":
                return _ok(f"Аккаунты обновлены: {len(self.accounts)}")
            return _info("Готово")

        if name == "pick-steam-folder":
            return self._pick_steam_folder()

        if name == "select-account":
            account_id = str(payload.get("accountId", ""))
            if not any(item.id3 == account_id for item in self.accounts):
                return _err("Аккаунт не найден")
            self.selected_account_id = account_id
            settings = self.storage.load_settings()
            settings["last_account"] = account_id
            self.storage.save_settings(settings)
            return None

        if name == "select-template":
            template_id = payload.get("templateId")
            if template_id in (None, ""):
                self.selected_template_id = None
                return None
            if not any(item.id == template_id for item in self.templates):
                return _err("Шаблон не найден")
            self.selected_template_id = str(template_id)
            return None

        if name == "save-current":
            account = self.account()
            if account is None:
                return _err("Сначала выберите аккаунт")
            title = str(payload.get("name", "")).strip()
            if not title:
                return _err("Введите название шаблона")
            template = self.storage.save_template(account, title)
            self.refresh()
            self.selected_template_id = template.id
            return _ok(f"Шаблон \"{template.name}\" сохранён")

        if name == "apply":
            template = self._template_by_id(payload.get("templateId"))
            account = self.account()
            if template is None or account is None:
                return _err("Не выбран шаблон или аккаунт")
            categories = [
                FROM_UI_CATEGORY[item]
                for item in payload.get("categories", [])
                if item in FROM_UI_CATEGORY
            ]
            if not categories:
                return _err("Не выбрано ни одной категории")
            written = self.storage.apply(template, account, categories, game_check=self.game_check)
            return _ok(f"Применено файлов: {len(written)}")

        if name == "rollback":
            account = self.account()
            if account is None:
                return _err("Сначала выберите аккаунт")
            backups = self.storage.list_backups(account.id3)
            if not backups:
                return _err("Точки возврата нет")
            latest = backups[0]
            name = latest.applied_template or "шаблона"
            self.storage.restore_backup(latest, account, game_check=self.game_check)
            return _ok(f"Вернули настройки до применения \"{name}\"")

        if name == "rename":
            template = self._template_by_id(payload.get("templateId"))
            if template is None:
                return _err("Шаблон не найден")
            title = str(payload.get("name", "")).strip()
            if not title:
                return _err("Введите название шаблона")
            self.storage.rename(template, title)
            self.refresh()
            return _ok("Шаблон переименован")

        if name == "delete":
            template = self._template_by_id(payload.get("templateId"))
            if template is None:
                return _err("Шаблон не найден")
            self.storage.delete(template)
            self.refresh()
            return _ok(f"Шаблон \"{template.name}\" удалён")

        if name == "export":
            template = self._template_by_id(payload.get("templateId"))
            if template is None:
                return _err("Шаблон не найден")
            if self.dialogs is None:
                return _err("Диалог сохранения недоступен")
            safe = "".join(char if char.isalnum() or char in " -_" else "_" for char in template.name).strip()
            destination = self.dialogs.save_file(f"{safe or 'template'}.dkk.zip")
            if not destination:
                return _info("Экспорт отменён")
            self.storage.export(template, Path(destination))
            return _ok(f"Шаблон экспортирован: {destination}")

        if name == "import":
            if self.dialogs is None:
                return _err("Диалог открытия недоступен")
            source = self.dialogs.open_file()
            if not source:
                return _info("Импорт отменён")
            template = self.storage.import_template(Path(source))
            self.refresh()
            self.selected_template_id = template.id
            return _ok(f"Импортирован шаблон \"{template.name}\"")

        if name == "set-main":
            template = self._template_by_id(payload.get("templateId"))
            account = self.account()
            if template is None or account is None:
                return _err("Не выбран шаблон или аккаунт")
            if self.storage.main_template_id(account.id3) == template.id:
                self.storage.set_main(None, account.id3)
                self.refresh()
                return _ok(f"\"{template.name}\" больше не основной профиль")
            try:
                self.storage.set_main(template, account.id3)
            except TemplateError as error:
                return _err(str(error))
            self.refresh()
            return _ok(f"\"{template.name}\" назначен основным профилем")

        if name == "overwrite":
            template = self._template_by_id(payload.get("templateId"))
            account = self.account()
            if template is None or account is None:
                return _err("Не выбран шаблон или аккаунт")
            updated = self.storage.overwrite(template, account)
            self.refresh()
            return _ok(f"Шаблон \"{updated.name}\" перезаписан текущими настройками игры")

        if name == "check-updates":
            return self._check_updates()

        if name == "install-update":
            return self._install_update()

        if name == "set-option":
            settings = self.storage.load_settings()
            for key, value in payload.items():
                if key in ("checkOnStart", "notifyUpdates"):
                    settings[key] = bool(value)
            self.storage.save_settings(settings)
            return _ok("Настройки сохранены")

        if name in ("open-data", "open-logs"):
            folder = self.storage.root if name == "open-data" else self.storage.root / "logs"
            folder.mkdir(parents=True, exist_ok=True)
            if sys.platform == "win32":
                os.startfile(str(folder))  # noqa: S606
            return _info(f"Открыта папка {folder}")

        return _err(f"Неизвестное действие: {name}")

    def _check_updates(self) -> dict[str, str]:
        try:
            info = updater.check_for_updates(VERSION)
        except updater.UpdateError as error:
            settings = self.storage.load_settings()
            update = dict(settings.get("update") or {})
            update.update({"checked": True, "available": False})
            settings["update"] = update
            self.storage.save_settings(settings)
            return _err(str(error))

        settings = self.storage.load_settings()
        update = {
            "checked": True,
            "available": info is not None,
            "version": info.version if info else None,
            "notes": info.notes if info else None,
            "url": info.url if info else None,
            "size": info.size_display if info else None,
        }
        settings["update"] = update
        self.storage.save_settings(settings)
        if info is None:
            return _ok(f"Установлена последняя версия ({VERSION})")
        return _ok(f"Доступна версия {info.version}")

    def _install_update(self) -> dict[str, str]:
        settings = self.storage.load_settings()
        update = settings.get("update") or {}
        if not update.get("available"):
            return _err("Обновление не найдено. Сначала проверьте обновления")

        def work() -> None:
            try:
                info = updater.UpdateInfo(
                    version=str(update.get("version")),
                    tag=str(update.get("version")),
                    url=str(update.get("url") or REPO_URL),
                    notes=str(update.get("notes") or ""),
                    asset_name="DotaKeyKeeper.exe",
                    asset_url=str(update.get("assetUrl") or ""),
                    size=0,
                )
                if not info.asset_url:
                    release = updater.fetch_release()
                    asset = next(
                        (
                            item
                            for item in release.get("assets") or []
                            if str(item.get("name", "")).lower().endswith(".exe")
                        ),
                        None,
                    )
                    if asset is None:
                        raise updater.UpdateError("В релизе нет файла .exe")
                    info = updater.UpdateInfo(
                        version=info.version,
                        tag=info.tag,
                        url=info.url,
                        notes=info.notes,
                        asset_name=str(asset["name"]),
                        asset_url=str(asset["browser_download_url"]),
                        size=int(asset.get("size") or 0),
                    )
                downloaded = updater.download_to_temp(info, progress=self._push_progress)
                updater.install_update(downloaded)
            except Exception as error:
                self._push_status({"kind": "err", "text": f"Ошибка обновления: {error}"})

        threading.Thread(target=work, daemon=True).start()
        return _ok("Скачиваем обновление…")

    def _push_progress(self, done: int, total: int) -> None:
        self._push_status({"kind": "info", "text": f"Скачано {done // 1024} из {total // 1024} КБ"})

    def _push_status(self, status: dict[str, str]) -> None:
        if self.status_sink is not None:
            self.status_sink(status)

    def _template_by_id(self, template_id: Any) -> Template | None:
        return next((item for item in self.templates if item.id == template_id), None)

    def _pick_steam_folder(self) -> dict[str, str]:
        if self.dialogs is None:
            return _err("Диалог выбора папки недоступен")
        folder = self.dialogs.pick_folder()
        if not folder:
            return _info("Выбор папки отменён")
        path = Path(folder)
        if not (path / "userdata").is_dir():
            return _err("В выбранной папке нет каталога userdata")
        self.steam_path = path
        settings = self.storage.load_settings()
        settings["steam_path"] = str(path)
        self.storage.save_settings(settings)
        self.selected_account_id = None
        self.refresh()
        return _ok(f"Папка Steam: {path}")

    # --- отслеживание игры ---

    def start_polling(self, push: Callable[[dict[str, Any]], None], interval: float = 2.0) -> None:
        def loop() -> None:
            last = bool(self.game_check())
            while not self._stop.wait(interval):
                now = bool(self.game_check())
                if now != last:
                    last = now
                    with self._lock:
                        state = self.build_state()
                    push(state)

        threading.Thread(target=loop, daemon=True).start()

    def stop_polling(self) -> None:
        self._stop.set()
