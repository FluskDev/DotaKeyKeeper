from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from app import updater
from app.version import VERSION

RELEASE = {
    "tag_name": "v1.2.0",
    "html_url": "https://github.com/FluskDev/DotaKeyKeeper/releases/tag/v1.2.0",
    "body": "Что-то починили",
    "assets": [
        {"name": "DotaKeyKeeper.exe", "browser_download_url": "https://example.com/app.exe", "size": 12345}
    ],
}


def test_parse_version():
    assert updater.parse_version("v1.2.3") == (1, 2, 3)
    assert updater.parse_version("1.10") == (1, 10)
    assert updater.parse_version("") == (0,)
    assert updater.parse_version("без цифр") == (0,)


def test_is_newer():
    assert updater.is_newer("1.0.1", "1.0.0") is True
    assert updater.is_newer("1.1.0", "1.0.9") is True
    assert updater.is_newer("1.0.0", "1.0.0") is False
    assert updater.is_newer("0.9.0", "1.0.0") is False


def test_check_for_updates_returns_none_when_current(monkeypatch):
    monkeypatch.setattr(updater, "fetch_release", lambda timeout=20: {**RELEASE, "tag_name": "v0.0.1"})
    assert updater.check_for_updates("1.0.0") is None


def test_check_for_updates_finds_new_release(monkeypatch):
    monkeypatch.setattr(updater, "fetch_release", lambda timeout=20: RELEASE)
    info = updater.check_for_updates("1.0.0")
    assert info is not None
    assert info.version == "1.2.0"
    assert info.asset_name == "DotaKeyKeeper.exe"
    assert info.asset_url == "https://example.com/app.exe"
    assert info.size == 12345
    assert info.size_display.endswith("МБ")


def test_check_for_updates_without_exe_asset(monkeypatch):
    monkeypatch.setattr(updater, "fetch_release", lambda timeout=20: {**RELEASE, "assets": []})
    with pytest.raises(updater.UpdateError):
        updater.check_for_updates("1.0.0")


def test_check_for_updates_without_tag(monkeypatch):
    monkeypatch.setattr(updater, "fetch_release", lambda timeout=20: {"assets": RELEASE["assets"]})
    with pytest.raises(updater.UpdateError):
        updater.check_for_updates("1.0.0")


def test_fetch_release_falls_back_to_html_on_api_error(monkeypatch):
    monkeypatch.setattr(
        updater,
        "_request_json",
        lambda *args, **kwargs: (_ for _ in ()).throw(updater.UpdateError("GitHub вернул ошибку 403")),
    )
    pages = {
        updater.RELEASES_LATEST: ("", "https://github.com/o/r/releases/tag/v2.0.0"),
        updater.ASSETS_URL.format(tag="v2.0.0"): (
            '<a href="/o/r/releases/download/v2.0.0/App.exe">App.exe</a>',
            "",
        ),
    }
    monkeypatch.setattr(updater, "_request_text", lambda url, timeout=20: pages[url])

    release = updater.fetch_release()
    assert release["tag_name"] == "v2.0.0"
    assert release["assets"][0]["browser_download_url"].endswith(".exe")


def test_release_via_html_parses_asset(monkeypatch):
    pages = {
        updater.RELEASES_LATEST: ("", "https://github.com/o/r/releases/tag/v3.1.0"),
        updater.ASSETS_URL.format(tag="v3.1.0"): (
            '<a href="/o/r/releases/download/v3.1.0/App.exe">App.exe</a>',
            "",
        ),
    }
    monkeypatch.setattr(updater, "_request_text", lambda url, timeout=20: pages[url])

    release = updater._release_via_html()
    assert release["tag_name"] == "v3.1.0"
    assert release["assets"][0]["browser_download_url"] == "https://github.com/o/r/releases/download/v3.1.0/App.exe"


def test_release_via_html_without_exe(monkeypatch):
    pages = {
        updater.RELEASES_LATEST: ("", "https://github.com/o/r/releases/tag/v3.1.0"),
        updater.ASSETS_URL.format(tag="v3.1.0"): ("нет ссылок", ""),
    }
    monkeypatch.setattr(updater, "_request_text", lambda url, timeout=20: pages[url])

    with pytest.raises(updater.UpdateError):
        updater._release_via_html()


def test_fetch_release_handles_network_error(monkeypatch):
    def boom(url, timeout=20):
        raise updater.UpdateError("Нет связи с GitHub")

    monkeypatch.setattr(updater, "_request_json", boom)
    monkeypatch.setattr(updater, "_request_text", boom)
    with pytest.raises(updater.UpdateError):
        updater.fetch_release()


def test_install_script_waits_and_replaces(tmp_path: Path):
    target = tmp_path / "DotaKeyKeeper.exe"
    downloaded = tmp_path / "new.exe"
    downloaded.write_bytes(b"new")
    script = updater._install_script(target, downloaded, 4242)
    text = script.read_text(encoding="ascii")
    assert "4242" in text
    assert str(downloaded) in text
    assert str(target) in text
    assert "start" in text


def test_install_update_refuses_when_not_frozen(monkeypatch, tmp_path: Path):
    monkeypatch.setattr(updater, "current_executable", lambda: None)
    with pytest.raises(updater.UpdateError):
        updater.install_update(tmp_path / "new.exe")


def test_current_executable_none_when_running_from_source():
    assert updater.current_executable() is None


def test_cleanup_old_versions(tmp_path: Path):
    files = []
    for index in range(5):
        item = tmp_path / f"DotaKeyKeeper{index}.exe"
        item.write_bytes(b"x")
        os.utime(item, (1000 + index, 1000 + index))
        files.append(item)
    removed = updater.cleanup_old_versions(tmp_path, keep=2)
    assert len(removed) == 3
    assert len(list(tmp_path.glob("*.exe"))) == 2


def test_download_update_writes_file(tmp_path: Path, monkeypatch):
    payload = b"binary-content"
    expected = payload

    class FakeResponse:
        headers = {"Content-Length": str(len(payload))}

        def read(self, size=-1):
            nonlocal payload
            if not payload:
                return b""
            chunk, payload = payload[:size], payload[size:]
            return chunk

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    monkeypatch.setattr(updater.urllib.request, "urlopen", lambda *a, **k: FakeResponse())
    progress: list[tuple[int, int]] = []
    info = updater.UpdateInfo("1.1.0", "v1.1.0", "u", "n", "a.exe", "http://x/a.exe", len(payload))
    result = updater.download_update(info, tmp_path / "a.exe", progress=lambda d, t: progress.append((d, t)))
    assert result.read_bytes() == expected
    assert progress and progress[-1][0] == len(expected)


def test_backend_update_actions(storage, steam_dir, monkeypatch):
    from app.webui import Backend

    monkeypatch.setattr("app.steam.active_user_id3", lambda: "111111111")
    backend = Backend(storage, steam_dir, dialogs=None, game_check=lambda: False)

    monkeypatch.setattr(updater, "check_for_updates", lambda current=VERSION: None)
    result = backend.handle("check-updates", {})
    assert result["status"]["kind"] == "ok"
    assert result["state"]["settings"]["update"]["checked"] is True
    assert result["state"]["settings"]["update"]["available"] is False

    monkeypatch.setattr(updater, "check_for_updates", lambda current=VERSION: None)
    failed = backend.handle("install-update", {})
    assert failed["status"]["kind"] == "err"


def test_backend_reports_available_update(storage, steam_dir, monkeypatch):
    from app.updater import UpdateInfo
    from app.webui import Backend

    monkeypatch.setattr("app.steam.active_user_id3", lambda: "111111111")
    backend = Backend(storage, steam_dir, dialogs=None, game_check=lambda: False)
    info = UpdateInfo("9.9.9", "v9.9.9", "https://example.com", "notes", "a.exe", "http://x", 2048)

    monkeypatch.setattr(updater, "check_for_updates", lambda current=VERSION: info)
    result = backend.handle("check-updates", {})
    assert result["status"]["text"] == "Доступна версия 9.9.9"
    settings = result["state"]["settings"]
    assert settings["update"]["available"] is True
    assert settings["update"]["version"] == "9.9.9"

    saved = storage.load_settings()
    assert saved["update"]["available"] is True


def test_backend_set_option(storage, steam_dir, monkeypatch):
    from app.webui import Backend

    monkeypatch.setattr("app.steam.active_user_id3", lambda: "111111111")
    backend = Backend(storage, steam_dir, dialogs=None, game_check=lambda: False)
    backend.handle("set-option", {"checkOnStart": False, "notifyUpdates": True})
    saved = storage.load_settings()
    assert saved["checkOnStart"] is False
    assert saved["notifyUpdates"] is True


def test_backend_settings_block(storage, steam_dir, monkeypatch):
    from app.webui import Backend

    monkeypatch.setattr("app.steam.active_user_id3", lambda: "111111111")
    backend = Backend(storage, steam_dir, dialogs=None, game_check=lambda: False)
    settings = backend.build_state()["settings"]
    assert settings["version"] == VERSION
    assert settings["appName"] == "Dota Key Keeper"
    assert settings["frozen"] is False
    assert settings["repoUrl"].startswith("https://github.com/")
