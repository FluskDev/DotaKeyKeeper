"""Русские названия действий Dota 2 (внутренние имена из dotakeys_personal.lst)."""

from __future__ import annotations

NAMES_RU: dict[str, str] = {
    # Способности
    "AbilityPrimary1": "Способность 1",
    "AbilityPrimary2": "Способность 2",
    "AbilityPrimary3": "Способность 3",
    "AbilitySecondary1": "Способность 4",
    "AbilitySecondary2": "Способность 5",
    "AbilityUltimate": "Ультимейт",
    "LearnAbilities": "Режим изучения способностей",
    "LearnStats": "Изучить атрибуты",
    # Предметы
    "Inventory1": "Предмет 1",
    "Inventory2": "Предмет 2",
    "Inventory3": "Предмет 3",
    "Inventory4": "Предмет 4",
    "Inventory5": "Предмет 5",
    "Inventory6": "Предмет 6",
    "InventoryTP": "Телепорт",
    "InventoryNeutral": "Нейтральный предмет",
    "ShopToggle": "Магазин",
    "PurchaseQuickbuy": "Быстрая покупка",
    "PurchaseSticky": "Закреплённая покупка",
    "GrabStashItems": "Забрать из тайника",
    # Юнит
    "HeroAttack": "Атака",
    "HeroMove": "Движение",
    "HeroStop": "Остановить",
    "HeroHold": "Удерживать позицию",
    "HeroSelect": "Выбрать героя",
    "HeroTaunt": "Насмешка",
    "SelectAll": "Выбрать всех",
    "SelectAllOthers": "Выбрать остальных",
    "UseActionItem": "Использовать предмет",
    "CourierSelect": "Выбрать курьера",
    "CourierDeliver": "Доставить курьером",
    "CourierHaste": "Ускорение курьера",
    # Группы
    "ControlGroupCycle": "Цикл групп",
    # Камера
    "CameraUp": "Камера вверх",
    "CameraDown": "Камера вниз",
    "CameraLeft": "Камера влево",
    "CameraRight": "Камера вправо",
    "CameraGrip": "Захват камеры",
    "CameraZoomIn": "Приблизить",
    "CameraZoomOut": "Отдалить",
    "OverlayMapToggle": "Карта-оверлей",
    # Чат
    "ChatTeam": "Чат команды",
    "ChatGlobal": "Общий чат",
    "ChatVoice": "Голос",
    "ChatVoiceTeam": "Голос команде",
    "ChatVoiceParty": "Голос группе",
    "ChatWheel": "Колесо чата",
    "ChatWheel2": "Колесо чата 2",
    "HeroChatWheel": "Колесо героя",
    # Игра
    "ActivateGlyph": "Глиф",
    "ActivateRadar": "Радар",
    "Pause": "Пауза",
    "Console": "Консоль",
    "ScreenshotSettings": "Скриншот",
    "ScoreboardToggle": "Таблица счёта",
    "InspectHeroInWorld": "Осмотреть героя",
    "RecentEvent": "Недавнее событие",
    "DeathSummary": "Сводка смерти",
    "CombatLogToggle": "Журнал боя",
    "Escape": "Выход",
    # Таланты и нейтральные предметы
    "TalentUpgradeStatLeft": "Талант слева",
    "TalentUpgradeStatRight": "Талант справа",
    "TalentUpgradeAttribute": "Талант: атрибут",
    "NeutralItemSelect1": "Нейтральный предмет 1",
    "NeutralItemSelect2": "Нейтральный предмет 2",
    "NeutralItemSelect3": "Нейтральный предмет 3",
    "NeutralItemSelect4": "Нейтральный предмет 4",
    # Магазин
    "ShopTabConsumables": "Магазин: расходники",
    "ShopTabAttributes": "Магазин: атрибуты",
    "ShopTabArmaments": "Магазин: оружие",
    "ShopTabArcane": "Магазин: магия",
    "ShopTabBasics": "Магазин: основы",
    "ShopTabSupport": "Магазин: поддержка",
    "ShopTabCaster": "Магазин: кастер",
    "ShopTabWeapons": "Магазин: оружие 2",
    "ShopTabArmor": "Магазин: броня",
    "ShopTabArtifacts": "Магазин: артефакты",
    "ShopTabSecret": "Магазин: секретная",
    "ShopTabSearchBox": "Магазин: поиск",
    # Зритель
    "SpectatorCameraUp": "Зритель: камера вверх",
    "SpectatorCameraDown": "Зритель: камера вниз",
    "SpectatorCameraLeft": "Зритель: камера влево",
    "SpectatorCameraRight": "Зритель: камера вправо",
    "SpectatorCameraGrip": "Зритель: захват камеры",
    "SpectatorHeroSelect": "Зритель: выбрать героя",
    "SpectatorPause": "Зритель: пауза",
    "SpectatorScoreboard": "Зритель: таблица счёта",
    "SpectatorChat": "Зритель: чат",
    "SpectatorSelect": "Зритель: выбрать под курсором",
    "SpectatorBroadcasterMenu": "Зритель: меню трансляции",
    "SpectatorIncreaseReplaySpeed": "Зритель: ускорить запись",
    "SpectatorDecreaseReplaySpeed": "Зритель: замедлить запись",
    "SpectatorFOWRadient": "Зритель: туман Света",
    "SpectatorFOWDire": "Зритель: туман Тьмы",
    "SpectatorFOWBoth": "Зритель: туман обеих сторон",
    "SpectatorStatsHarvest": "Зритель: статистика",
    "SpectatorStatsItem": "Зритель: предметы",
    "SpectatorStatsGold": "Зритель: золото",
    "SpectatorStatsXP": "Зритель: опыт",
    "SpectatorStatsWinChance": "Зритель: шанс победы",
    "SpectatorStatsFantasy": "Зритель: фэнтези",
    "SpectatorCoach_ViewToggle": "Зритель: вид ученика",
}

for _index in range(1, 11):
    NAMES_RU[f"ControlGroup{_index}"] = f"Группа {_index}"
for _index in range(1, 4):
    NAMES_RU[f"CourierAbility{_index}"] = f"Курьер: способность {_index}"
for _index in range(1, 7):
    NAMES_RU[f"NeutralAbility{_index}"] = f"Нейтрал: способность {_index}"
for _index in range(1, 7):
    NAMES_RU[f"ShopSlot{_index}"] = f"Магазин: ячейка {_index}"

_SUFFIX_RU = {"QuickCast": "быстрое применение", "AutoCast": "автокаст"}


def action_title(action: str) -> str:
    """Русское название действия; для вариантов QuickCast/AutoCast добавляется суффикс."""
    if action in NAMES_RU:
        return NAMES_RU[action]
    for suffix, label in _SUFFIX_RU.items():
        if action.endswith(suffix):
            base = action[: -len(suffix)]
            base_title = NAMES_RU.get(base, base)
            return f"{base_title} — {label}"
    return action
