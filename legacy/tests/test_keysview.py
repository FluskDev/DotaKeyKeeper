from app.keysview import (
    GROUP_ENGINE,
    GROUP_HEROES,
    GROUP_ITEMS,
    GROUP_MAIN,
    build_rows,
    diff_rows,
    format_key,
)
from tests.conftest import ENGINE_SAMPLE, KEYS_SAMPLE


def _rows(keys: str = KEYS_SAMPLE):
    return build_rows(keys.encode("utf-8"), ENGINE_SAMPLE.encode("utf-8"))


def _find(rows, group, action):
    return next(row for row in rows if row.group == group and row.action == action)


def test_rows_cover_all_sections():
    rows = _rows()
    groups = {row.group for row in rows}
    assert groups == {GROUP_MAIN, GROUP_ITEMS, GROUP_HEROES, GROUP_ENGINE}
    assert _find(rows, GROUP_MAIN, "AbilityPrimary1").key == "Q"
    assert _find(rows, GROUP_MAIN, "AbilityPrimary1").title == "Способность 1"
    assert _find(rows, GROUP_MAIN, "Inventory5").key == "Пробел"
    assert _find(rows, GROUP_MAIN, "HeroAttack").title == "Атака"
    assert _find(rows, GROUP_ITEMS, "item_blink").mode == "1"
    assert _find(rows, GROUP_HEROES, "npc_dota_hero_antimage.AbilityPrimary1").title.startswith("antimage:")
    assert _find(rows, GROUP_ENGINE, "SPACE").title == "+dota_camera_follow"


def test_modifier_and_binding():
    row = _find(_rows(), GROUP_MAIN, "AbilityPrimary1AutoCast")
    assert row.modifier == "ALT"
    assert row.binding == "ALT+q"
    assert row.title == "Способность 1 - автокаст"


def test_missing_key_is_dash():
    rows = build_rows(b'"KeyBindings"\n{\n\t"Keys"\n\t{\n\t\t"ShopToggle"\n\t\t{\n\t\t\t"Action"\t\t"toggleshoppanel"\n\t\t}\n\t}\n}\n', None)
    assert rows[0].key == "-"
    assert rows[0].binding == "-"


def test_format_key_variants():
    assert format_key("KP_8") == "Num 8"
    assert format_key("MOUSE4") == "Мышь 4"
    assert format_key("UPARROW") == "↑"
    assert format_key(None) == "-"


def test_diff_reports_changes_and_missing_rows():
    changed_keys = KEYS_SAMPLE.replace('"Key"\t\t"Q"\n\t\t\t"Mode"\t\t"0"\n\t\t}\n\t\t"HeroAttack"', '"Key"\t\t"W"\n\t\t\t"Mode"\t\t"0"\n\t\t}\n\t\t"HeroAttack"')
    changed_keys = changed_keys.replace('"item_blink"', '"item_force_staff"')
    current = _rows()
    template = _rows(changed_keys)
    differences = diff_rows(current, template)
    kinds = {row.kind for row in differences}
    assert kinds == {"changed", "only_current", "only_template"}
    changed = next(row for row in differences if row.kind == "changed" and row.title == "Способность 1")
    assert changed.current_row.key == "Q"
    assert changed.template_row.key == "W"
    only_template = next(row for row in differences if row.kind == "only_template")
    assert only_template.current_row is None
    assert only_template.template_row is not None
    only_current = next(row for row in differences if row.kind == "only_current")
    assert only_current.template_row is None


def test_diff_is_empty_for_identical_layouts():
    assert diff_rows(_rows(), _rows()) == []


def test_missing_mode_and_none_modifier_are_defaults():
    """Игра пишет "Mode" "0" и "Modifier" "None" только в новом формате файла."""
    without_mode = KEYS_SAMPLE.replace('\t\t\t"Mode"\t\t"0"\n\t\t}\n\t\t"HeroAttack"', '\t\t}\n\t\t"HeroAttack"')
    assert diff_rows(_rows(), _rows(without_mode)) == []

    without = without_mode.replace('\t\t\t"Modifier"\t\t"ALT"\n', '')
    explicit = without_mode.replace('"Modifier"\t\t"ALT"', '"Modifier"\t\t"None"')
    assert diff_rows(_rows(without), _rows(explicit)) == []


def test_mode_and_modifier_are_normalized():
    rows = _rows(KEYS_SAMPLE.replace('\t\t\t"Mode"\t\t"0"\n\t\t}\n\t\t"HeroAttack"', '\t\t}\n\t\t"HeroAttack"'))
    assert _find(rows, GROUP_MAIN, "AbilityPrimary1").mode == "0"
    rows = _rows(KEYS_SAMPLE.replace('"Modifier"\t\t"ALT"', '"Modifier"\t\t"None"'))
    assert _find(rows, GROUP_MAIN, "AbilityPrimary1AutoCast").modifier == ""


def test_broken_input_does_not_raise():
    assert build_rows(b'"KeyBindings"\n{\n', b"\x00\x01garbage") == []


def test_rows_from_real_layout_with_lone_backslash():
    """Файл раскладки, где игра написала клавишу "\" без экранирования."""
    keys = (
        '"KeyBindings"\n{\n\t"Keys"\n\t{\n\t\t"Console"\n\t\t{\n\t\t\t"Key"\t\t"\\"\n\t\t}\n'
        '\t\t"AbilityPrimary1"\n\t\t{\n\t\t\t"Key"\t\t"Q"\n\t\t}\n\t}\n}\n'
    )
    engine = '"config"\n{\n\t"bindings"\n\t{\n\t\t"\\"\t\t"toggleconsole"\n\t}\n}\n'
    rows = build_rows(keys.encode("utf-8"), engine.encode("utf-8"))

    console = _find(rows, GROUP_MAIN, "Console")
    assert console.key == "\\"
    assert _find(rows, GROUP_MAIN, "AbilityPrimary1").key == "Q"
    assert _find(rows, GROUP_ENGINE, "\\").title == "toggleconsole"
