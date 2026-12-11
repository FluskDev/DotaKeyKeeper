from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.steam import SteamAccount  # noqa: E402
from app.templates import Storage  # noqa: E402

# Синтетические идентификаторы: 64-битный SteamID = 76561197960265728 + id3.
ID3_MAIN = "111111111"
ID3_SECOND = "222222222"
ID3_NO_DOTA = "333333333"
ID64_MAIN = str(76561197960265728 + int(ID3_MAIN))
ID64_SECOND = str(76561197960265728 + int(ID3_SECOND))

KEYS_SAMPLE = """"KeyBindings"
{
\t"Name"\t\t"ARROW"
\t"Keys"
\t{
\t\t"AbilityPrimary1"
\t\t{
\t\t\t"Key"\t\t"Q"
\t\t\t"Mode"\t\t"0"
\t\t}
\t\t"HeroAttack"
\t\t{
\t\t\t"Key"\t\t"A"
\t\t\t"Action"\t\t"mc_attack"
\t\t}
\t\t"Inventory5"
\t\t{
\t\t\t"Key"\t\t"SPACE"
\t\t\t"Mode"\t\t"0"
\t\t}
\t\t"AbilityPrimary1AutoCast"
\t\t{
\t\t\t"Key"\t\t"q"
\t\t\t"Modifier"\t\t"ALT"
\t\t\t"Mode"\t\t"0"
\t\t}
\t}
\t"Items"
\t{
\t\t"item_blink"
\t\t{
\t\t\t"Mode"\t\t"1"
\t\t}
\t}
\t"Units"
\t{
\t\t"npc_dota_hero_antimage"
\t\t{
\t\t\t"AbilityPrimary1"
\t\t\t{
\t\t\t\t"Key"\t\t"Q"
\t\t\t\t"Mode"\t\t"0"
\t\t\t}
\t\t}
\t}
}
"""

ENGINE_SAMPLE = """"config"
{
\t"bindings"
\t{
\t\t"SPACE"\t\t"+dota_camera_follow"
\t\t"/"\t\t"toggleconsole"
\t}
}
"""

VIDEO_SAMPLE = """"video.cfg"
{
\t"VendorID"\t\t"4318"
\t"DeviceID"\t\t"8644"
\t"setting.defaultres"\t\t"1920"
\t"setting.defaultresheight"\t\t"1080"
\t"setting.refreshrate_numerator"\t\t"24000"
\t"setting.refreshrate_denominator"\t\t"100"
}
"""

CONVARS_SAMPLE = """"config"
{
\t"convars"
\t{
\t\t"chat_sound"\t\t"true"
\t}
}
"""

LOGIN_USERS = f""""users"
{{
\t"{ID64_MAIN}"
\t{{
\t\t"AccountName"\t\t"test_acc_one"
\t\t"PersonaName"\t\t"TestPlayerOne"
\t}}
\t"{ID64_SECOND}"
\t{{
\t\t"AccountName"\t\t"test_acc_two"
\t\t"PersonaName"\t\t"TestPlayerTwo"
\t}}
}}
"""


def write_account_files(app_dir: Path, keys: str = KEYS_SAMPLE) -> None:
    files = {
        "remote/cfg/dotakeys_personal.lst": keys.encode("utf-8"),
        "remote/user_keys.vcfg": ENGINE_SAMPLE.encode("utf-8"),
        "local/cfg/user_keys_0_slot0.vcfg": ENGINE_SAMPLE.encode("utf-8"),
        "local/cfg/user_keys_0_slot0.vcfg_lastclouded": ENGINE_SAMPLE.encode("utf-8"),
        "remote/user_convars.vcfg": CONVARS_SAMPLE.encode("utf-8"),
        "local/cfg/user_convars_0_slot0.vcfg": CONVARS_SAMPLE.encode("utf-8"),
        "local/cfg/user_convars_0_slot0.vcfg_lastclouded": CONVARS_SAMPLE.encode("utf-8"),
        "local/cfg/video.txt": VIDEO_SAMPLE.encode("utf-8"),
        "remote/cfg/herobuilds.cfg": b"VBKV1/kE\x00HeroBuildConfig\x00version",
        "remote/scripts/control_groups.txt": b'"ControlGroups"\n{\n}\n',
        "remote/cfg/config.cfg": b'unbindall\nbind "a" "mc_attack"\n',
    }
    for relative, data in files.items():
        target = app_dir / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)


@pytest.fixture
def steam_dir(tmp_path: Path) -> Path:
    steam = tmp_path / "steam"
    (steam / "config").mkdir(parents=True)
    (steam / "config" / "loginusers.vdf").write_text(LOGIN_USERS, encoding="utf-8")

    write_account_files(steam / "userdata" / ID3_MAIN / "570")

    second = steam / "userdata" / ID3_SECOND / "570" / "remote" / "cfg"
    second.mkdir(parents=True)
    (second / "chat.cfg").write_text('"chat"\n{\n}\n', encoding="utf-8")

    (steam / "userdata" / ID3_NO_DOTA / "730" / "remote").mkdir(parents=True)
    (steam / "userdata" / "anonymous").mkdir()
    return steam


@pytest.fixture
def account(steam_dir: Path) -> SteamAccount:
    return SteamAccount(
        id3=ID3_MAIN,
        persona="TestPlayerOne",
        account_name="test_acc_one",
        path=steam_dir / "userdata" / ID3_MAIN / "570",
        has_keys=True,
        is_active=True,
    )


@pytest.fixture
def storage(tmp_path: Path) -> Storage:
    storage = Storage(tmp_path / "data")
    storage.ensure()
    return storage
