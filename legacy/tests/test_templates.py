from __future__ import annotations

import json
import zipfile
from pathlib import Path

import pytest

from app.steam import SteamAccount
from app.templates import (
    ENTRIES,
    GameRunningError,
    Storage,
    TemplateError,
    changed_categories,
    load_template,
    sha256,
)
from tests.conftest import CONVARS_SAMPLE, ENGINE_SAMPLE, KEYS_SAMPLE, write_account_files

KEYS_REL = "remote/cfg/dotakeys_personal.lst"
ENGINE_REMOTE = "remote/user_keys.vcfg"
ENGINE_LOCAL = "local/cfg/user_keys_0_slot0.vcfg"
ENGINE_LASTCLOUDED = "local/cfg/user_keys_0_slot0.vcfg_lastclouded"
VIDEO_REL = "local/cfg/video.txt"


def test_save_template_captures_every_entry(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "  Мои   настройки ")
    assert template.name == "Мои настройки"
    assert template.account_id3 == account.id3
    assert template.persona == account.persona
    assert [item["path"] for item in template.entries] == [entry.path for entry in ENTRIES]
    for item in template.entries:
        data = template.read_entry(item["path"])
        assert sha256(data) == item["sha256"]
        assert len(data) == item["size"]
    assert template.categories == ["keys", "gameplay", "video", "guides", "legacy"]
    assert template.video_device == {"vendor": "4318", "device": "8644"}


def test_save_template_requires_keys_file(account: SteamAccount, storage: Storage):
    (account.path / KEYS_REL).unlink()
    with pytest.raises(TemplateError):
        storage.save_template(account, "Пусто")


def test_save_template_skips_missing_optional_files(account: SteamAccount, storage: Storage):
    (account.path / "remote/cfg/config.cfg").unlink()
    (account.path / "remote/cfg/herobuilds.cfg").unlink()
    template = storage.save_template(account, "Без лишнего")
    paths = [item["path"] for item in template.entries]
    assert "remote/cfg/config.cfg" not in paths
    assert "remote/cfg/herobuilds.cfg" not in paths
    assert KEYS_REL in paths


def test_apply_restores_all_targets_and_creates_backup(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    original = {entry.path: template.read_entry(entry.path) for entry in ENTRIES}

    (account.path / KEYS_REL).write_text("чужие", encoding="utf-8")
    (account.path / ENGINE_LOCAL).write_text("чужие", encoding="utf-8")
    (account.path / ENGINE_LASTCLOUDED).write_text("чужие", encoding="utf-8")
    (account.path / VIDEO_REL).write_text("чужие", encoding="utf-8")

    written = storage.apply(template, account, template.categories)
    assert len(written) == sum(len(entry.targets) for entry in ENTRIES)
    for entry in ENTRIES:
        for relative in entry.targets:
            assert (account.path / relative).read_bytes() == original[entry.path]

    backups = storage.list_backups(account.id3)
    assert len(backups) == 1
    assert backups[0].read_entry(KEYS_REL) == b"\xd1\x87\xd1\x83\xd0\xb6\xd0\xb8\xd0\xb5"


def test_apply_keeps_mirror_files_identical(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    (account.path / ENGINE_LOCAL).write_text("чужие", encoding="utf-8")
    storage.apply(template, account, ["keys"])
    expected = template.read_entry(ENGINE_REMOTE)
    for relative in (ENGINE_REMOTE, ENGINE_LOCAL, ENGINE_LASTCLOUDED):
        assert (account.path / relative).read_bytes() == expected


def test_apply_only_selected_categories(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    (account.path / KEYS_REL).write_text("чужие", encoding="utf-8")
    (account.path / VIDEO_REL).write_text("чужие", encoding="utf-8")
    storage.apply(template, account, ["keys"])
    assert (account.path / KEYS_REL).read_bytes() == template.read_entry(KEYS_REL)
    assert (account.path / VIDEO_REL).read_text(encoding="utf-8") == "чужие"


def test_apply_blocked_when_game_is_running(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    (account.path / KEYS_REL).write_text("чужие", encoding="utf-8")
    with pytest.raises(GameRunningError):
        storage.apply(template, account, ["keys"], game_check=lambda: True)
    assert (account.path / KEYS_REL).read_text(encoding="utf-8") == "чужие"
    assert storage.list_backups(account.id3) == []


def test_apply_without_categories_does_nothing(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    with pytest.raises(TemplateError):
        storage.apply(template, account, [])
    assert storage.list_backups(account.id3) == []


def test_restore_backup_returns_state_before_apply(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    (account.path / KEYS_REL).write_text("чужие", encoding="utf-8")
    state_before_apply = (account.path / KEYS_REL).read_bytes()
    storage.apply(template, account, ["keys"])
    backup = storage.list_backups(account.id3)[0]
    storage.restore_backup(backup, account)
    assert (account.path / KEYS_REL).read_bytes() == state_before_apply
    assert storage.list_backups(account.id3) == []


def test_apply_creates_missing_directories(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    (account.path / "local").rename(account.path / "local_old")
    storage.apply(template, account, ["keys", "gameplay"])
    assert (account.path / ENGINE_LOCAL).is_file()
    assert (account.path / "local/cfg/user_convars_0_slot0.vcfg_lastclouded").is_file()


def test_backups_are_pruned_to_limit(account: SteamAccount, storage: Storage):
    for _ in range(25):
        storage.backup(account)
    assert len(storage.list_backups(account.id3)) == 20


def test_rename_and_delete(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Старое")
    renamed = storage.rename(template, "Новое")
    assert renamed.name == "Новое"
    assert storage.list_templates()[0].name == "Новое"
    storage.delete(renamed)
    assert storage.list_templates() == []


def test_export_import_roundtrip(account: SteamAccount, storage: Storage, tmp_path: Path):
    template = storage.save_template(account, "Мои")
    archive_path = tmp_path / "export.zip"
    storage.export(template, archive_path)

    other = Storage(tmp_path / "other")
    other.ensure()
    imported = other.import_template(archive_path)

    assert imported.name == "Мои"
    assert imported.id != template.id
    assert [item["path"] for item in imported.entries] == [item["path"] for item in template.entries]
    for item in template.entries:
        assert imported.read_entry(item["path"]) == template.read_entry(item["path"])


def test_import_rejects_tampered_archive(account: SteamAccount, storage: Storage, tmp_path: Path):
    template = storage.save_template(account, "Мои")
    archive_path = tmp_path / "export.zip"
    storage.export(template, archive_path)
    tampered = tmp_path / "tampered.zip"
    with zipfile.ZipFile(archive_path) as source, zipfile.ZipFile(tampered, "w") as target:
        for name in source.namelist():
            data = source.read(name)
            if name == f"files/{KEYS_REL}":
                data = b"changed"
            target.writestr(name, data)
    with pytest.raises(TemplateError):
        storage.import_template(tampered)


def test_import_rejects_unknown_path(account: SteamAccount, storage: Storage, tmp_path: Path):
    archive_path = tmp_path / "evil.zip"
    manifest = {
        "format": 1,
        "name": "Зло",
        "entries": [{"category": "keys", "path": "../../evil.txt", "size": 4, "sha256": sha256(b"evil")}],
    }
    with zipfile.ZipFile(archive_path, "w") as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        archive.writestr("files/../../evil.txt", b"evil")
    with pytest.raises(TemplateError):
        storage.import_template(archive_path)
    assert not (storage.root / "evil.txt").exists()


def test_import_rejects_non_template_file(storage: Storage, tmp_path: Path):
    junk = tmp_path / "junk.zip"
    junk.write_bytes(b"not a zip")
    with pytest.raises(TemplateError):
        storage.import_template(junk)


def test_apply_to_account_without_local_folder(tmp_path: Path, storage: Storage):
    source = SteamAccount("1", "A", "a", tmp_path / "src", True, False)
    write_account_files(source.path)
    template = storage.save_template(source, "Мои")

    target = SteamAccount("2", "B", "b", tmp_path / "dst", False, False)
    target.path.mkdir(parents=True)
    storage.apply(template, target, ["keys"])
    assert (target.path / KEYS_REL).read_text(encoding="utf-8") == KEYS_SAMPLE
    assert (target.path / ENGINE_LOCAL).read_text(encoding="utf-8") == ENGINE_SAMPLE


def test_load_template_returns_none_for_broken_manifest(storage: Storage):
    broken = storage.templates_dir / "broken"
    broken.mkdir()
    (broken / "manifest.json").write_text("{", encoding="utf-8")
    assert load_template(broken) is None
    assert storage.list_templates() == []


def test_overwrite_keeps_identity_and_replaces_files(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    (account.path / KEYS_REL).write_text("новые", encoding="utf-8")
    (account.path / "remote/cfg/config.cfg").unlink()
    updated = storage.overwrite(template, account)
    assert updated.id == template.id
    assert updated.name == "Мои"
    assert updated.created == template.created
    assert updated.updated
    assert updated.read_entry(KEYS_REL) == (account.path / KEYS_REL).read_bytes()
    assert "remote/cfg/config.cfg" not in [item["path"] for item in updated.entries]
    assert len(storage.list_templates()) == 1


def test_overwrite_requires_keys_file(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    (account.path / KEYS_REL).unlink()
    with pytest.raises(TemplateError):
        storage.overwrite(template, account)
    assert storage.list_templates()[0].read_entry(KEYS_REL).decode("utf-8") == KEYS_SAMPLE


def test_main_template_is_stored_per_account(account: SteamAccount, storage: Storage):
    first = storage.save_template(account, "Первый")
    second = storage.save_template(account, "Второй")
    assert storage.main_template(account.id3) is None
    storage.set_main(first, account.id3)
    assert storage.main_template_id(account.id3) == first.id
    assert storage.main_template(account.id3).name == "Первый"
    assert storage.main_template("999") is None
    storage.set_main(None, account.id3)
    assert storage.main_template(account.id3) is None
    storage.set_main(second, account.id3)
    storage.delete(second)
    assert storage.main_template(account.id3) is None


def test_changed_categories(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    assert changed_categories(account, template) == []
    (account.path / VIDEO_REL).write_text("другое", encoding="utf-8")
    (account.path / ENGINE_LOCAL).write_text("другое", encoding="utf-8")
    assert changed_categories(account, template) == ["keys", "video"]
    (account.path / "remote/cfg/herobuilds.cfg").unlink()
    assert changed_categories(account, template) == ["keys", "video", "guides"]


def test_list_sorts_by_freshness(account: SteamAccount, storage: Storage):
    older = storage.save_template(account, "Старый")
    newer = storage.save_template(account, "Новый")
    assert [item.name for item in storage.list_templates()] == ["Новый", "Старый"]
    storage.overwrite(older, account)
    assert [item.name for item in storage.list_templates()] == ["Старый", "Новый"]


def test_main_template_must_belong_to_account(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    storage.set_main(template, account.id3)
    assert storage.main_template(account.id3) == template

    with pytest.raises(TemplateError):
        storage.set_main(template, "999999999")


def test_main_template_ignores_foreign_template(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    settings = storage.load_settings()
    settings.setdefault("main_templates", {})["999999999"] = template.id
    storage.save_settings(settings)

    assert storage.main_template("999999999") is None


def test_changed_categories_empty_for_own_template(account: SteamAccount, storage: Storage):
    template = storage.save_template(account, "Мои")
    assert changed_categories(account, template) == []


def test_settings_roundtrip(storage: Storage):
    storage.save_settings({"steam_path": "E:/steam", "last_account": "1"})
    assert storage.load_settings() == {"steam_path": "E:/steam", "last_account": "1"}


def test_convars_are_restored_from_local_working_copy(account: SteamAccount, storage: Storage):
    local = account.path / "local/cfg/user_convars_0_slot0.vcfg"
    (account.path / "remote/user_convars.vcfg").write_bytes(b"stale")
    local.write_text(CONVARS_SAMPLE, encoding="utf-8")
    template = storage.save_template(account, "Мои")
    assert template.read_entry("remote/user_convars.vcfg") == local.read_bytes()
