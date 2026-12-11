"""Шаблоны настроек: сохранение, применение, бэкапы, экспорт/импорт."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import uuid
import zipfile
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

from . import vdf
from .steam import SteamAccount

FORMAT_VERSION = 1
MAX_BACKUPS_PER_ACCOUNT = 20
MANIFEST_NAME = "manifest.json"
FILES_DIR = "files"


class TemplateError(Exception):
    pass


class GameRunningError(TemplateError):
    pass


@dataclass(frozen=True)
class Entry:
    """Группа файлов, которые всегда пишутся одинаковым содержимым."""

    category: str
    targets: tuple[str, ...]
    read_order: tuple[int, ...] = (0,)

    @property
    def path(self) -> str:
        return self.targets[0]


# Для user_keys и user_convars локальная копия - рабочая (её игра пишет при выходе),
# поэтому читаем её первой, а при применении синхронизируем все три файла.
ENTRIES: tuple[Entry, ...] = (
    Entry("keys", ("remote/cfg/dotakeys_personal.lst",)),
    Entry(
        "keys",
        (
            "remote/user_keys.vcfg",
            "local/cfg/user_keys_0_slot0.vcfg",
            "local/cfg/user_keys_0_slot0.vcfg_lastclouded",
        ),
        read_order=(1, 0, 2),
    ),
    Entry(
        "gameplay",
        (
            "remote/user_convars.vcfg",
            "local/cfg/user_convars_0_slot0.vcfg",
            "local/cfg/user_convars_0_slot0.vcfg_lastclouded",
        ),
        read_order=(1, 0, 2),
    ),
    Entry("video", ("local/cfg/video.txt",)),
    Entry("guides", ("remote/cfg/herobuilds.cfg",)),
    Entry("guides", ("remote/scripts/control_groups.txt",)),
    Entry("legacy", ("remote/cfg/config.cfg",)),
)

CATEGORY_LABELS: dict[str, str] = {
    "keys": "Кнопки",
    "gameplay": "Игровые настройки",
    "video": "Видео",
    "guides": "Гайды и группы",
    "legacy": "Старый config.cfg",
}

_ENTRY_BY_PATH: dict[str, Entry] = {entry.path: entry for entry in ENTRIES}
KEYS_ENTRY_PATH = "remote/cfg/dotakeys_personal.lst"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _write_atomic(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f"{path.name}.dkk-tmp"
    tmp.write_bytes(data)
    os.replace(tmp, path)


def _clean_name(name: str) -> str:
    cleaned = " ".join(name.split())[:60]
    return cleaned or "Шаблон"


def read_account_entry(account_dir: Path, entry: Entry) -> bytes | None:
    for index in entry.read_order:
        candidate = account_dir / entry.targets[index]
        if candidate.is_file():
            return candidate.read_bytes()
    return None


def read_account_path(account_dir: Path, relative: str) -> bytes | None:
    entry = _ENTRY_BY_PATH.get(relative)
    if entry is None:
        return None
    return read_account_entry(account_dir, entry)


def read_video_device(data: bytes) -> dict[str, str] | None:
    try:
        parsed = vdf.parse_bytes(data)
    except vdf.VdfError:
        return None
    video = parsed.get("video.cfg")
    if not isinstance(video, dict):
        return None
    vendor = video.get("VendorID")
    device = video.get("DeviceID")
    if not isinstance(vendor, str) or not isinstance(device, str):
        return None
    return {"vendor": vendor, "device": device}


def _format_stamp(value: str) -> str:
    try:
        return datetime.fromisoformat(value).strftime("%d.%m.%Y %H:%M")
    except ValueError:
        return value


def changed_categories(account: SteamAccount, template: Template) -> list[str]:
    """Категории, в которых текущие файлы аккаунта отличаются от шаблона."""
    changed: list[str] = []
    for item in template.entries:
        entry = _ENTRY_BY_PATH.get(item["path"])
        if entry is None or item["category"] in changed:
            continue
        data = read_account_entry(account.path, entry)
        if data is None or sha256(data) != item["sha256"]:
            changed.append(item["category"])
    return changed


@dataclass(frozen=True)
class Template:
    id: str
    name: str
    account_id3: str
    persona: str
    created: str
    entries: tuple[dict[str, Any], ...]
    video_device: dict[str, str] | None
    root: Path
    updated: str = ""
    applied_template: str = ""

    @property
    def categories(self) -> list[str]:
        seen: list[str] = []
        for item in self.entries:
            if item["category"] not in seen:
                seen.append(item["category"])
        return seen

    def read_entry(self, path: str) -> bytes:
        return (self.root / FILES_DIR / path).read_bytes()

    @property
    def created_display(self) -> str:
        return _format_stamp(self.created)

    @property
    def updated_display(self) -> str:
        return _format_stamp(self.updated) if self.updated else ""


def load_template(root: Path) -> Template | None:
    manifest_file = root / MANIFEST_NAME
    if not manifest_file.is_file():
        return None
    try:
        manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    entries = manifest.get("entries")
    if manifest.get("format") != FORMAT_VERSION or not isinstance(entries, list):
        return None
    return Template(
        id=str(manifest.get("id", root.name)),
        name=str(manifest.get("name", root.name)),
        account_id3=str(manifest.get("account_id3", "")),
        persona=str(manifest.get("persona", "")),
        created=str(manifest.get("created", "")),
        entries=tuple(entries),
        video_device=manifest.get("video_device") or None,
        root=root,
        updated=str(manifest.get("updated", "")),
        applied_template=str(manifest.get("applied_template", "")),
    )


def _build_manifest(
    template_id: str,
    name: str,
    account_id3: str,
    persona: str,
    captured: list[tuple[Entry, bytes]],
) -> dict[str, Any]:
    entries = [
        {
            "category": entry.category,
            "path": entry.path,
            "size": len(data),
            "sha256": sha256(data),
        }
        for entry, data in captured
    ]
    video_device = None
    for entry, data in captured:
        if entry.category == "video":
            video_device = read_video_device(data)
    return {
        "format": FORMAT_VERSION,
        "id": template_id,
        "name": _clean_name(name),
        "account_id3": account_id3,
        "persona": persona,
        "created": datetime.now().isoformat(),
        "entries": entries,
        "video_device": video_device,
    }


def read_account_entries(account_dir: Path) -> list[tuple[Entry, bytes]]:
    """Записи аккаунта, файлы которых удалось прочитать."""
    captured: list[tuple[Entry, bytes]] = []
    for entry in ENTRIES:
        data = read_account_entry(account_dir, entry)
        if data is not None:
            captured.append((entry, data))
    return captured


def _write_template_dir(root: Path, manifest: dict[str, Any], captured: list[tuple[Entry, bytes]]) -> None:
    root.mkdir(parents=True, exist_ok=True)
    for entry, data in captured:
        _write_atomic(root / FILES_DIR / entry.path, data)
    (root / MANIFEST_NAME).write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )


class Storage:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.templates_dir = root / "templates"
        self.backups_dir = root / "backups"
        self.settings_file = root / "settings.json"

    def ensure(self) -> None:
        self.templates_dir.mkdir(parents=True, exist_ok=True)
        self.backups_dir.mkdir(parents=True, exist_ok=True)

    # --- настройки приложения ---

    def load_settings(self) -> dict[str, Any]:
        try:
            data = json.loads(self.settings_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}
        return data if isinstance(data, dict) else {}

    def save_settings(self, settings: dict[str, Any]) -> None:
        self.ensure()
        self.settings_file.write_text(
            json.dumps(settings, ensure_ascii=False, indent=2), encoding="utf-8"
        )

    # --- шаблоны ---

    def list_templates(self) -> list[Template]:
        if not self.templates_dir.is_dir():
            return []
        templates = [load_template(item) for item in self.templates_dir.iterdir() if item.is_dir()]
        found = [item for item in templates if item is not None]
        found.sort(key=lambda item: max(item.created, item.updated), reverse=True)
        return found

    def save_template(self, account: SteamAccount, name: str) -> Template:
        captured = read_account_entries(account.path)
        if not any(entry.path == KEYS_ENTRY_PATH for entry, _ in captured):
            raise TemplateError("В аккаунте не найден файл раскладки dotakeys_personal.lst")
        self.ensure()
        template_id = uuid.uuid4().hex
        root = self.templates_dir / template_id
        manifest = _build_manifest(template_id, name, account.id3, account.persona, captured)
        _write_template_dir(root, manifest, captured)
        template = load_template(root)
        if template is None:
            raise TemplateError("Не удалось сохранить шаблон")
        return template

    def overwrite(self, template: Template, account: SteamAccount) -> Template:
        """Перезаписывает шаблон текущими настройками аккаунта, сохраняя имя и id."""
        captured = read_account_entries(account.path)
        if not any(entry.path == KEYS_ENTRY_PATH for entry, _ in captured):
            raise TemplateError("В аккаунте не найден файл раскладки dotakeys_personal.lst")
        manifest = _build_manifest(template.id, template.name, account.id3, account.persona, captured)
        manifest["created"] = template.created
        manifest["updated"] = datetime.now().isoformat()
        shutil.rmtree(template.root / FILES_DIR, ignore_errors=True)
        _write_template_dir(template.root, manifest, captured)
        updated = load_template(template.root)
        if updated is None:
            raise TemplateError("Не удалось перезаписать шаблон")
        return updated

    def main_template_id(self, account_id3: str) -> str | None:
        main_id = self.load_settings().get("main_templates", {}).get(account_id3)
        return str(main_id) if main_id else None
    def main_template(self, account_id3: str) -> Template | None:
        main_id = self.main_template_id(account_id3)
        if not main_id:
            return None
        for template in self.list_templates():
            if template.id == main_id:
                # Шаблон должен принадлежать этому же аккаунту, иначе сравнение бессмысленно.
                if template.account_id3 and template.account_id3 != account_id3:
                    return None
                return template
        return None

    def set_main(self, template: Template | None, account_id3: str) -> None:
        settings = self.load_settings()
        main_templates = settings.setdefault("main_templates", {})
        if template is None:
            main_templates.pop(account_id3, None)
        else:
            if template.account_id3 and template.account_id3 != account_id3:
                raise TemplateError(
                    "Этот шаблон сохранён с другого аккаунта. "
                    "Основным можно сделать только шаблон своего аккаунта."
                )
            main_templates[account_id3] = template.id
        self.save_settings(settings)

    def rename(self, template: Template, name: str) -> Template:
        manifest_file = template.root / MANIFEST_NAME
        manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
        manifest["name"] = _clean_name(name)
        manifest_file.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        updated = load_template(template.root)
        if updated is None:
            raise TemplateError("Не удалось переименовать шаблон")
        return updated

    def delete(self, template: Template) -> None:
        for account_id3, main_id in self.load_settings().get("main_templates", {}).items():
            if main_id == template.id:
                self.set_main(None, account_id3)
        shutil.rmtree(template.root)

    # --- бэкапы и применение ---

    def backup(self, account: SteamAccount, applied_template: str | None = None) -> Path:
        captured = read_account_entries(account.path)
        self.ensure()
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        backup_id = f"{stamp}_{account.id3}_{uuid.uuid4().hex[:6]}"
        root = self.backups_dir / backup_id
        manifest = _build_manifest(backup_id, "Авто-бэкап", account.id3, account.persona, captured)
        if applied_template:
            manifest["applied_template"] = applied_template
        _write_template_dir(root, manifest, captured)
        self._prune_backups(account.id3)
        return root

    def list_backups(self, account_id3: str | None = None) -> list[Template]:
        if not self.backups_dir.is_dir():
            return []
        backups = [load_template(item) for item in self.backups_dir.iterdir() if item.is_dir()]
        found = [item for item in backups if item is not None]
        if account_id3 is not None:
            found = [item for item in found if item.account_id3 == account_id3]
        found.sort(key=lambda item: item.created, reverse=True)
        return found

    def _prune_backups(self, account_id3: str) -> None:
        extra = self.list_backups(account_id3)[MAX_BACKUPS_PER_ACCOUNT:]
        for backup in extra:
            shutil.rmtree(backup.root, ignore_errors=True)

    def apply(
        self,
        template: Template,
        account: SteamAccount,
        categories: set[str] | list[str],
        game_check: Callable[[], bool] | None = None,
    ) -> list[Path]:
        if game_check is not None and game_check():
            raise GameRunningError("Игра запущена. Закройте Dota 2 и повторите.")
        selected = [item for item in template.entries if item["category"] in categories]
        if not selected:
            raise TemplateError("Не выбрано ни одной категории")
        self.backup(account, applied_template=template.name)
        written: list[Path] = []
        for item in selected:
            entry = _ENTRY_BY_PATH.get(item["path"])
            if entry is None:
                continue
            data = template.read_entry(item["path"])
            for relative in entry.targets:
                target = account.path / relative
                _write_atomic(target, data)
                written.append(target)
        return written

    def restore_backup(
        self,
        backup: Template,
        account: SteamAccount,
        game_check: Callable[[], bool] | None = None,
    ) -> list[Path]:
        """Возвращает настройки из бэкапа и удаляет его: точка возврата считается использованной."""
        if game_check is not None and game_check():
            raise GameRunningError("Игра запущена. Закройте Dota 2 и повторите.")
        written: list[Path] = []
        for item in backup.entries:
            entry = _ENTRY_BY_PATH.get(item["path"])
            if entry is None:
                continue
            data = backup.read_entry(item["path"])
            for relative in entry.targets:
                target = account.path / relative
                _write_atomic(target, data)
                written.append(target)
        shutil.rmtree(backup.root, ignore_errors=True)
        return written

    # --- экспорт / импорт ---

    def export(self, template: Template, destination: Path) -> None:
        with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as archive:
            archive.write(template.root / MANIFEST_NAME, MANIFEST_NAME)
            for file in sorted((template.root / FILES_DIR).rglob("*")):
                if file.is_file():
                    relative = file.relative_to(template.root).as_posix()
                    archive.write(file, relative)

    def import_template(self, source: Path) -> Template:
        try:
            with zipfile.ZipFile(source) as archive:
                manifest = json.loads(archive.read(MANIFEST_NAME).decode("utf-8"))
                if manifest.get("format") != FORMAT_VERSION:
                    raise TemplateError("Неподдерживаемый формат шаблона")
                captured: list[tuple[Entry, bytes]] = []
                for item in manifest.get("entries", []):
                    path = item.get("path", "")
                    entry = _ENTRY_BY_PATH.get(path)
                    if entry is None:
                        raise TemplateError(f"Неизвестный файл в шаблоне: {path}")
                    try:
                        data = archive.read(f"{FILES_DIR}/{path}")
                    except KeyError as error:
                        raise TemplateError(f"В архиве нет файла {path}") from error
                    if sha256(data) != item.get("sha256"):
                        raise TemplateError(f"Файл {path} повреждён")
                    captured.append((entry, data))
        except (zipfile.BadZipFile, json.JSONDecodeError, UnicodeDecodeError, KeyError) as error:
            raise TemplateError("Файл не является шаблоном Dota Key Keeper") from error

        if not captured:
            raise TemplateError("В шаблоне нет файлов")
        self.ensure()
        template_id = uuid.uuid4().hex
        root = self.templates_dir / template_id
        new_manifest = _build_manifest(
            template_id,
            str(manifest.get("name", "")),
            str(manifest.get("account_id3", "")),
            str(manifest.get("persona", "")),
            captured,
        )
        _write_template_dir(root, new_manifest, captured)
        template = load_template(root)
        if template is None:
            raise TemplateError("Не удалось импортировать шаблон")
        return template
