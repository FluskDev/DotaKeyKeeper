from __future__ import annotations

import json
from pathlib import Path

import pytest

from app import webui
from app.keysview import build_rows
from app.templates import Storage
from tests.conftest import ID3_MAIN, ID3_SECOND, KEYS_SAMPLE, VIDEO_SAMPLE

KEYS_REL = "remote/cfg/dotakeys_personal.lst"
VIDEO_REL = "local/cfg/video.txt"


class FakeDialogs:
    def __init__(self) -> None:
        self.folder: str | None = None
        self.save: str | None = None
        self.open: str | None = None
        self.suggested: str | None = None

    def pick_folder(self) -> str | None:
        return self.folder

    def save_file(self, suggested: str) -> str | None:
        self.suggested = suggested
        return self.save

    def open_file(self) -> str | None:
        return self.open


@pytest.fixture
def dialogs() -> FakeDialogs:
    return FakeDialogs()


@pytest.fixture
def backend(storage: Storage, steam_dir: Path, dialogs: FakeDialogs, monkeypatch) -> webui.Backend:
    monkeypatch.setattr(webui.steam, "active_user_id3", lambda: ID3_MAIN)
    return webui.Backend(storage, steam_dir, dialogs=dialogs, game_check=lambda: False)


def call(backend: webui.Backend, name: str, payload: dict | None = None) -> dict:
    raw = backend.dispatch(json.dumps({"type": "action", "name": name, "payload": payload or {}}))
    result = json.loads(raw)
    assert "state" in result
    return result


def test_initial_state_shows_live_settings(backend: webui.Backend):
    state = backend.build_state()
    assert state["steamPath"].endswith("steam")
    assert [account["id"] for account in state["accounts"]] == [ID3_MAIN, "222222222"]
    assert state["accounts"][0]["active"] is True
    assert state["selectedAccountId"] == ID3_MAIN
    assert state["game"] == {"running": False}
    assert state["templates"] == []
    assert state["selectedTemplateId"] is None
    assert state["live"] is True
    assert state["profile"] == {"kind": "none", "text": ""}
    assert state["diff"] == []
    assert state["rollback"] is None

    bindings = state["bindings"]
    assert bindings
    assert {row["group"] for row in bindings} <= set(webui.GROUP_ORDER)
    first = next(row for row in bindings if row["action"] == "Способность 1")
    assert first == {"group": "Герой", "action": "Способность 1", "key": "Q", "mod": "", "mode": "Обычный"}
    autocast = next(row for row in bindings if row["action"] == "Способность 1 - автокаст")
    assert autocast["mod"] == "ALT"
    assert autocast["key"] == "q"
    assert any(row["action"] == "Пробел" or row["key"] == "Пробел" for row in bindings)

    files = state["files"]
    assert len(files) == 7
    categories = {row["category"] for row in files}
    assert categories == {"keys", "game", "video", "guides", "legacy"}
    keys_file = next(row for row in files if row["name"] == "dotakeys_personal.lst")
    assert keys_file["path"] == "remote\\cfg\\"
    assert state["current"]["files"] == 7
    assert state["current"]["size"] == sum(row["size"] for row in files)


def test_ui_ready_returns_status(backend: webui.Backend):
    result = call(backend, "ui-ready")
    assert result["status"] == {"kind": "info", "text": "Готово"}


def test_save_current_creates_and_selects_template(backend: webui.Backend):
    result = call(backend, "save-current", {"name": "Мои"})
    state = result["state"]
    assert result["status"]["kind"] == "ok"
    assert len(state["templates"]) == 1
    assert state["templates"][0]["name"] == "Мои"
    assert state["templates"][0]["accountNick"] == "TestPlayerOne"
    assert state["templates"][0]["files"] == 7
    assert state["selectedTemplateId"] == state["templates"][0]["id"]
    assert state["live"] is False
    assert state["diff"] == []


def test_save_current_rejects_empty_name(backend: webui.Backend):
    result = call(backend, "save-current", {"name": "   "})
    assert result["status"]["kind"] == "err"
    assert result["state"]["templates"] == []


def test_select_template_and_live(backend: webui.Backend):
    template_id = call(backend, "save-current", {"name": "Мои"})["state"]["templates"][0]["id"]
    live = call(backend, "select-template", {"templateId": None})["state"]
    assert live["live"] is True and live["selectedTemplateId"] is None
    back = call(backend, "select-template", {"templateId": template_id})["state"]
    assert back["live"] is False
    missing = call(backend, "select-template", {"templateId": "нет"})["status"]
    assert missing["kind"] == "err"


def test_apply_and_rollback(backend: webui.Backend, account):
    template_id = call(backend, "save-current", {"name": "Мои"})["state"]["templates"][0]["id"]
    (account.path / KEYS_REL).write_text("чужие", encoding="utf-8")
    state_before = (account.path / KEYS_REL).read_bytes()

    result = call(backend, "apply", {"templateId": template_id, "categories": ["keys"]})
    assert result["status"]["kind"] == "ok"
    assert (account.path / KEYS_REL).read_text(encoding="utf-8") == KEYS_SAMPLE
    assert result["state"]["rollback"]["templateName"] == "Мои"

    rolled = call(backend, "rollback")
    assert rolled["status"]["kind"] == "ok"
    assert (account.path / KEYS_REL).read_bytes() == state_before
    assert rolled["state"]["rollback"] is None


def test_apply_blocked_while_game_runs(storage: Storage, steam_dir: Path, account, monkeypatch):
    monkeypatch.setattr(webui.steam, "active_user_id3", lambda: ID3_MAIN)
    running = {"value": False}
    backend = webui.Backend(storage, steam_dir, dialogs=FakeDialogs(), game_check=lambda: running["value"])
    template_id = call(backend, "save-current", {"name": "Мои"})["state"]["templates"][0]["id"]
    (account.path / KEYS_REL).write_text("чужие", encoding="utf-8")

    running["value"] = True
    result = call(backend, "apply", {"templateId": template_id, "categories": ["keys"]})

    assert result["status"]["kind"] == "err"
    assert result["state"]["game"] == {"running": True}
    assert (account.path / KEYS_REL).read_text(encoding="utf-8") == "чужие"


def test_apply_maps_ui_category_names(backend: webui.Backend, account):
    template_id = call(backend, "save-current", {"name": "Мои"})["state"]["templates"][0]["id"]
    (account.path / "local/cfg/user_convars_0_slot0.vcfg").write_text("чужие", encoding="utf-8")
    (account.path / KEYS_REL).write_text("чужие", encoding="utf-8")

    call(backend, "apply", {"templateId": template_id, "categories": ["game"]})

    assert (account.path / "local/cfg/user_convars_0_slot0.vcfg").read_text(encoding="utf-8").strip() != "чужие"
    assert (account.path / KEYS_REL).read_text(encoding="utf-8") == "чужие"


def test_apply_without_categories_is_error(backend: webui.Backend):
    template_id = call(backend, "save-current", {"name": "Мои"})["state"]["templates"][0]["id"]
    result = call(backend, "apply", {"templateId": template_id, "categories": []})
    assert result["status"]["kind"] == "err"


def test_main_profile_overwrite_and_diff(backend: webui.Backend, account):
    template_id = call(backend, "save-current", {"name": "Мои"})["state"]["templates"][0]["id"]

    made = call(backend, "set-main", {"templateId": template_id})
    assert made["status"]["kind"] == "ok"
    assert made["state"]["templates"][0]["main"] is True
    assert made["state"]["profile"]["kind"] == "same"

    (account.path / KEYS_REL).write_text("чужие", encoding="utf-8")
    changed = call(backend, "refresh")["state"]
    assert changed["profile"]["kind"] == "diff"
    assert "отличий в раскладке" in changed["profile"]["text"]
    assert changed["diff"]
    row = changed["diff"][0]
    assert row["kind"] in {"changed", "only-now", "only-tpl"}
    assert set(row) == {"action", "group", "kind", "now", "tpl"}

    # В текущих настройках отличий нет: они считаются только для открытого шаблона.
    live = call(backend, "select-template", {"templateId": None})["state"]
    assert live["live"] is True
    assert live["diff"] == []
    assert live["profile"] == {"kind": "none", "text": ""}

    overwritten = call(backend, "overwrite", {"templateId": template_id})
    assert overwritten["status"]["kind"] == "ok"
    assert overwritten["state"]["templates"][0]["updated"]
    assert overwritten["state"]["diff"] == []

    back = call(backend, "select-template", {"templateId": template_id})["state"]
    assert back["profile"]["kind"] == "same"
    assert back["diff"] == []

    removed = call(backend, "set-main", {"templateId": template_id})["state"]
    assert removed["templates"][0]["main"] is False


def test_backend_drops_foreign_main_template(storage: Storage, steam_dir: Path, monkeypatch):
    from app.webui import Backend

    monkeypatch.setattr("app.steam.active_user_id3", lambda: ID3_MAIN)
    backend = Backend(storage, steam_dir, dialogs=None, game_check=lambda: False)
    template = storage.save_template(backend.accounts[0], "Мои")

    settings = storage.load_settings()
    settings.setdefault("main_templates", {})[ID3_SECOND] = template.id
    storage.save_settings(settings)

    backend.refresh()

    assert ID3_SECOND not in storage.load_settings()["main_templates"]


def test_set_main_rejects_template_of_another_account(
    storage: Storage, steam_dir: Path, monkeypatch, tmp_path: Path
):
    from app.steam import SteamAccount
    from app.webui import Backend

    monkeypatch.setattr("app.steam.active_user_id3", lambda: ID3_MAIN)
    backend = Backend(storage, steam_dir, dialogs=None, game_check=lambda: False)

    foreign = SteamAccount("999999999", "Чужой", "other", tmp_path, True, False)
    (tmp_path / "remote" / "cfg").mkdir(parents=True)
    (tmp_path / "remote" / "cfg" / "dotakeys_personal.lst").write_text("x", encoding="utf-8")
    template = storage.save_template(foreign, "Чужой")

    backend.selected_account_id = ID3_MAIN
    result = backend.handle("set-main", {"templateId": template.id})
    assert result["status"]["kind"] == "err"


def test_rename_and_delete(backend: webui.Backend):
    template_id = call(backend, "save-current", {"name": "Старое"})["state"]["templates"][0]["id"]
    renamed = call(backend, "rename", {"templateId": template_id, "name": "Новое"})
    assert renamed["status"]["kind"] == "ok"
    assert renamed["state"]["templates"][0]["name"] == "Новое"

    deleted = call(backend, "delete", {"templateId": template_id})
    assert deleted["status"]["kind"] == "ok"
    assert deleted["state"]["templates"] == []
    assert deleted["state"]["live"] is True


def test_export_and_import_through_dialogs(backend: webui.Backend, dialogs: FakeDialogs, tmp_path: Path):
    template_id = call(backend, "save-current", {"name": "Мои"})["state"]["templates"][0]["id"]
    dialogs.save = str(tmp_path / "export.zip")

    exported = call(backend, "export", {"templateId": template_id})
    assert exported["status"]["kind"] == "ok"
    assert dialogs.suggested == "Мои.dkk.zip"
    assert (tmp_path / "export.zip").is_file()

    call(backend, "delete", {"templateId": template_id})
    dialogs.open = dialogs.save
    imported = call(backend, "import")
    assert imported["status"]["kind"] == "ok"
    assert imported["state"]["templates"][0]["name"] == "Мои"
    assert imported["state"]["selectedTemplateId"] == imported["state"]["templates"][0]["id"]


def test_export_and_import_cancelled(backend: webui.Backend, dialogs: FakeDialogs):
    template_id = call(backend, "save-current", {"name": "Мои"})["state"]["templates"][0]["id"]
    assert call(backend, "export", {"templateId": template_id})["status"]["kind"] == "info"
    assert call(backend, "import")["status"]["kind"] == "info"


def test_import_rejects_junk(backend: webui.Backend, dialogs: FakeDialogs, tmp_path: Path):
    junk = tmp_path / "junk.zip"
    junk.write_bytes(b"not a zip")
    dialogs.open = str(junk)
    result = call(backend, "import")
    assert result["status"]["kind"] == "err"
    assert result["state"]["templates"] == []


def test_pick_steam_folder(backend: webui.Backend, dialogs: FakeDialogs, tmp_path: Path, storage: Storage):
    invalid = tmp_path / "no-steam"
    invalid.mkdir()
    dialogs.folder = str(invalid)
    assert call(backend, "pick-steam-folder")["status"]["kind"] == "err"

    valid = tmp_path / "other-steam"
    (valid / "userdata").mkdir(parents=True)
    dialogs.folder = str(valid)
    result = call(backend, "pick-steam-folder")
    assert result["status"]["kind"] == "ok"
    assert result["state"]["steamPath"] == str(valid)
    assert result["state"]["accounts"] == []
    assert storage.load_settings()["steam_path"] == str(valid)


def test_select_account_is_remembered(backend: webui.Backend, storage: Storage):
    result = call(backend, "select-account", {"accountId": "222222222"})
    assert result["state"]["selectedAccountId"] == "222222222"
    assert storage.load_settings()["last_account"] == "222222222"
    assert result["state"]["bindings"] == []
    assert call(backend, "select-account", {"accountId": "нет"})["status"]["kind"] == "err"


def test_account_without_files_gets_explanation(backend: webui.Backend):
    """Аккаунт без файлов настроек: вместо молчаливых нулей - объяснение."""
    state = call(backend, "select-account", {"accountId": "222222222"})["state"]

    assert state["bindings"] == []
    assert state["files"] == []
    assert state["current"]["files"] == 0
    assert state["current"]["path"].endswith("222222222\\570")

    notice = state["current"]["notice"]
    assert notice
    assert "222222222" in notice
    assert "Steam Cloud" in notice
    assert "примените шаблон" in notice


def test_account_with_files_has_no_notice(backend: webui.Backend):
    state = backend.build_state()
    assert state["current"]["notice"] == ""
    assert state["current"]["files"] == 7


def test_notice_lists_missing_categories(backend: webui.Backend, account):
    (account.path / "remote/cfg/dotakeys_personal.lst").unlink()
    state = backend.build_state()

    notice = state["current"]["notice"]
    assert notice.startswith("Нет файлов:")
    assert "Кнопки" in notice
    # Остальные категории на месте - про них в тексте не упоминаем.
    assert "Видео" not in notice


def test_apply_creates_missing_files(storage: Storage, steam_dir: Path, monkeypatch):
    """Подсказка обещает, что применение шаблона создаст недостающие файлы."""
    monkeypatch.setattr(webui.steam, "active_user_id3", lambda: ID3_MAIN)
    backend = webui.Backend(storage, steam_dir, dialogs=None, game_check=lambda: False)
    template_id = call(backend, "save-current", {"name": "Мои"})["state"]["templates"][0]["id"]

    # Аккаунт без файлов настроек.
    empty = steam_dir / "userdata" / ID3_SECOND / "570"
    for path in empty.rglob("*"):
        if path.is_file():
            path.unlink()
    backend.selected_account_id = ID3_SECOND

    result = call(backend, "apply", {"templateId": template_id, "categories": ["keys"]})
    assert result["status"]["kind"] == "ok"
    assert (empty / "remote/cfg/dotakeys_personal.lst").is_file()

    state = call(backend, "refresh")["state"]
    assert state["bindings"]
    assert state["current"]["notice"] == ""


def test_unknown_action_and_broken_json(backend: webui.Backend):
    assert call(backend, "wat")["status"]["kind"] == "err"
    result = json.loads(backend.dispatch("не json"))
    assert result["status"]["kind"] == "err"


def test_video_foreign_flag(backend: webui.Backend, account):
    template_id = call(backend, "save-current", {"name": "Мои"})["state"]["templates"][0]["id"]
    assert call(backend, "refresh")["state"]["templates"][0]["videoForeign"] is False

    (account.path / VIDEO_REL).write_text(
        VIDEO_SAMPLE.replace('"DeviceID"\t\t"8644"', '"DeviceID"\t\t"9999"'), encoding="utf-8"
    )
    template = call(backend, "refresh")["state"]["templates"][0]
    assert template["videoForeign"] is True
    assert template["videoInfo"]["saved"] == "1920×1080 · 240 Гц · GPU 4318:8644"
    assert "GPU 4318:8644" in template["videoInfo"]["saved"]
    assert "GPU 4318:9999" in template["videoInfo"]["local"]


def test_groups_and_mode_labels():
    rows = build_rows(KEYS_SAMPLE.encode("utf-8"), None)
    by_action = {row.action: row for row in rows}
    assert webui.ui_group(by_action["AbilityPrimary1"]) == "Герой"
    assert webui.ui_group(by_action["HeroAttack"]) == "Герой"
    assert webui.ui_group(by_action["Inventory5"]) == "Предметы"
    assert webui.ui_group(by_action["item_blink"]) == "Предметы"
    assert webui.ui_group(by_action["npc_dota_hero_antimage.AbilityPrimary1"]) == "Герой"
    assert webui.mode_label("") == "Обычный"
    assert webui.mode_label("0") == "Обычный"
    assert webui.mode_label("1") == "Быстрое применение"
    assert webui.mode_label("-1") == "Режим -1"


def test_describe_video_handles_garbage():
    assert webui.describe_video(None) == "неизвестно"
    assert webui.describe_video(b"\x00\x01") == "неизвестно"


def test_polling_pushes_state_on_game_change(backend: webui.Backend):
    pushed: list[dict] = []
    running = {"value": False}
    backend.game_check = lambda: running["value"]
    backend.start_polling(pushed.append, interval=0.05)
    try:
        running["value"] = True
        for _ in range(100):
            if pushed:
                break
            import time

            time.sleep(0.05)
    finally:
        backend.stop_polling()
    assert pushed and pushed[-1]["game"] == {"running": True}
