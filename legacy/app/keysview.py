"""Чтение раскладки в таблицу \"действие → клавиша\" и сравнение двух раскладок."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from . import vdf
from .names_ru import action_title, item_title

GROUP_MAIN = "Основные"
GROUP_ITEMS = "Предметы"
GROUP_HEROES = "Герои"
GROUP_ENGINE = "Движок"
GROUP_ORDER = (GROUP_MAIN, GROUP_ITEMS, GROUP_HEROES, GROUP_ENGINE)

_KEY_NAMES = {
    "SPACE": "Пробел",
    "ESCAPE": "Esc",
    "TAB": "Tab",
    "ENTER": "Enter",
    "CAPSLOCK": "Caps Lock",
    "UPARROW": "↑",
    "DOWNARROW": "↓",
    "LEFTARROW": "←",
    "RIGHTARROW": "→",
    "MWHEELUP": "Колесо ↑",
    "MWHEELDOWN": "Колесо ↓",
    "MOUSE4": "Мышь 4",
    "MOUSE5": "Мышь 5",
    "KP_ENTER": "Num Enter",
}

EMPTY = "-"

# Игра по-разному пишет одни и те же привязки: где-то "Mode" "0" стоит явно,
# где-то строка отсутствует (это тот же обычный режим). "Modifier" "None" - тоже
# отсутствие модификатора. Приводим к одному виду, иначе одинаковые привязки
# считаются отличием.
MODE_DEFAULT = "0"


@dataclass(frozen=True)
class KeyRow:
    group: str
    action: str
    title: str
    key: str
    modifier: str
    mode: str
    hero: str = ""

    @property
    def binding(self) -> str:
        parts = [part for part in (self.modifier, self.key) if part and part != EMPTY]
        return "+".join(parts) if parts else EMPTY


@dataclass(frozen=True)
class DiffRow:
    group: str
    title: str
    current_row: KeyRow | None
    template_row: KeyRow | None
    kind: str  # changed | only_current | only_template


def format_key(key: Any) -> str:
    if not isinstance(key, str) or not key:
        return EMPTY
    if key in _KEY_NAMES:
        return _KEY_NAMES[key]
    if key.startswith("KP_"):
        return f"Num {key[3:]}"
    if key.startswith("MOUSE"):
        return f"Мышь {key[5:]}"
    return key


def _as_text(value: Any) -> str:
    return value if isinstance(value, str) else ""


def _normalize_mode(value: Any) -> str:
    """Пустой "Mode" - это обычный режим, то же самое, что "0"."""
    mode = _as_text(value).strip()
    return mode or MODE_DEFAULT


def _normalize_modifier(value: Any) -> str:
    """Игра пишет "Modifier" "None", когда модификатора нет."""
    modifier = _as_text(value).strip()
    return "" if modifier.lower() == "none" else modifier


def _hero_title(hero: str) -> str:
    return hero.replace("npc_dota_hero_", "")


def _rows_from_keys(keys: dict[str, Any]) -> list[KeyRow]:
    rows: list[KeyRow] = []
    for action, info in keys.items():
        if not isinstance(info, dict):
            continue
        rows.append(
            KeyRow(
                group=GROUP_MAIN,
                action=action,
                title=action_title(action),
                key=format_key(info.get("Key")),
                modifier=_normalize_modifier(info.get("Modifier")),
                mode=_normalize_mode(info.get("Mode")),
            )
        )
    return rows


def _rows_from_items(items: dict[str, Any]) -> list[KeyRow]:
    rows: list[KeyRow] = []
    for item, info in items.items():
        if not isinstance(info, dict):
            continue
        rows.append(
            KeyRow(
                group=GROUP_ITEMS,
                action=item,
                title=item_title(item),
                key=EMPTY,
                modifier="",
                mode=_normalize_mode(info.get("Mode")),
            )
        )
    return rows


def _rows_from_units(units: dict[str, Any]) -> list[KeyRow]:
    rows: list[KeyRow] = []
    for hero, actions in units.items():
        if not isinstance(actions, dict):
            continue
        for action, info in actions.items():
            if not isinstance(info, dict):
                continue
            rows.append(
                KeyRow(
                    group=GROUP_HEROES,
                    action=f"{hero}.{action}",
                    title=f"{_hero_title(hero)}: {action_title(action)}",
                    key=format_key(info.get("Key")),
                    modifier=_normalize_modifier(info.get("Modifier")),
                    mode=_normalize_mode(info.get("Mode")),
                    hero=_hero_title(hero),
                )
            )
    return rows


def _rows_from_engine(data: bytes | None) -> list[KeyRow]:
    if data is None:
        return []
    try:
        parsed = vdf.parse_bytes(data)
    except vdf.VdfError:
        return []
    config = parsed.get("config")
    bindings = config.get("bindings") if isinstance(config, dict) else None
    if not isinstance(bindings, dict):
        return []
    rows: list[KeyRow] = []
    for key, command in bindings.items():
        if not isinstance(command, str):
            continue
        rows.append(
            KeyRow(
                group=GROUP_ENGINE,
                action=key,
                title=command,
                key=format_key(key),
                modifier="",
                mode=MODE_DEFAULT,
            )
        )
    return rows


def _sort_key(row: KeyRow) -> tuple[int, int, str, str]:
    order = GROUP_ORDER.index(row.group) if row.group in GROUP_ORDER else len(GROUP_ORDER)
    return (1 if row.hero else 0, order, row.title.lower(), row.action)


def build_rows(keys_file: bytes | None, engine_file: bytes | None) -> list[KeyRow]:
    rows: list[KeyRow] = []
    if keys_file is not None:
        try:
            parsed = vdf.parse_bytes(keys_file)
        except vdf.VdfError:
            parsed = {}
        section = parsed.get("KeyBindings")
        if isinstance(section, dict):
            if isinstance(section.get("Keys"), dict):
                rows += _rows_from_keys(section["Keys"])
            if isinstance(section.get("Items"), dict):
                rows += _rows_from_items(section["Items"])
            if isinstance(section.get("Units"), dict):
                rows += _rows_from_units(section["Units"])
    rows += _rows_from_engine(engine_file)
    rows.sort(key=_sort_key)
    return rows


def diff_rows(current: list[KeyRow], template: list[KeyRow]) -> list[DiffRow]:
    current_index = {(row.group, row.action): row for row in current}
    template_index = {(row.group, row.action): row for row in template}
    result: list[DiffRow] = []
    for key, template_row in template_index.items():
        current_row = current_index.get(key)
        if current_row is None:
            result.append(DiffRow(template_row.group, template_row.title, None, template_row, "only_template"))
        elif (current_row.key, current_row.modifier, current_row.mode) != (
            template_row.key,
            template_row.modifier,
            template_row.mode,
        ):
            result.append(
                DiffRow(template_row.group, template_row.title, current_row, template_row, "changed")
            )
    for key, current_row in current_index.items():
        if key not in template_index:
            result.append(DiffRow(current_row.group, current_row.title, current_row, None, "only_current"))
    result.sort(key=lambda row: (GROUP_ORDER.index(row.group) if row.group in GROUP_ORDER else 99, row.title.lower()))
    return result
