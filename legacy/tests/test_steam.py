from pathlib import Path

from app import steam
from tests.conftest import ID3_MAIN, ID3_NO_DOTA, ID3_SECOND


def test_read_login_users_maps_steam_id64_to_id3(steam_dir: Path):
    users = steam.read_login_users(steam_dir)
    assert users[ID3_MAIN] == ("test_acc_one", "TestPlayerOne")
    assert users[ID3_SECOND] == ("test_acc_two", "TestPlayerTwo")


def test_list_accounts_only_returns_dota_accounts(steam_dir: Path, monkeypatch):
    monkeypatch.setattr(steam, "active_user_id3", lambda: ID3_MAIN)
    accounts = steam.list_accounts(steam_dir)
    ids = [account.id3 for account in accounts]
    assert ID3_NO_DOTA not in ids
    assert ids[0] == ID3_MAIN
    assert ids[1] == ID3_SECOND
    assert accounts[0].is_active is True
    assert accounts[0].has_keys is True
    assert accounts[0].persona == "TestPlayerOne"
    assert accounts[1].has_keys is False
    assert accounts[1].is_active is False


def test_find_steam_path_prefers_override(steam_dir: Path):
    assert steam.find_steam_path(steam_dir) == steam_dir


def test_find_steam_path_returns_none_for_invalid_override(tmp_path: Path):
    assert steam.find_steam_path(tmp_path / "nothing") is None


def test_is_game_running_without_psutil(monkeypatch):
    monkeypatch.setattr(steam, "psutil", None)
    assert steam.is_game_running() is False
