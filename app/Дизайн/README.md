# Dota Key Keeper — интерфейс

Интерфейс однооконного приложения для Windows: сохраняет настройки Dota 2 в шаблоны и восстанавливает их одной кнопкой. Сделан на HTML, CSS и JavaScript без сборки, чтобы его можно было встроить в Python (pywebview, QWebEngineView, WebView2).

Окно рассчитано на 1150×720. В Python-хосте интерфейс занимает всё окно и растягивается вместе с ним; минимальный размер — 960×540, дальше появляется прокрутка.

## Как посмотреть

Откройте `index.html` в Chrome или Edge. Страница сама определит, что Python-хоста нет, и включит демо-режим:

- сверху появится **демо-стенд** — переключатели состояний и кнопки диалогов, F8 его скрывает;
- данные вымышленные, файлы Steam не читаются;
- все действия работают: сохранение, применение, откат, переименование, удаление, поиск, смена аккаунта.

Когда страница открыта из Python, стенд скрывается, правый клик не открывает меню браузера.

## Подключение к Python

Нужен движок на Chromium: на Windows это WebView2 (pywebview использует его по умолчанию). Если WebView2 не установлен, pywebview откатится на MSHTML — этот интерфейс в нём не отрисуется.

### Что интерфейс отправляет

Каждое действие уходит одним вызовом:

```python
window.pywebview.api.dispatch(json_string)   # → Promise
```

```json
{ "type": "action", "name": "apply", "payload": { "templateId": "t1", "categories": ["keys", "game"] } }
```

| Действие | payload | Когда |
|---|---|---|
| `ui-ready` | — | интерфейс загрузился и ждёт состояние |
| `refresh` | — | кнопка «Обновить» |
| `pick-steam-folder` | — | кнопка «Папка Steam…» |
| `select-account` | `{ accountId }` | выбор аккаунта в списке |
| `select-template` | `{ templateId }` | выбор шаблона в списке |
| `save-current` | `{ name }` | диалог «Сохранить текущие» |
| `apply` | `{ templateId, categories }` | диалог применения |
| `rollback` | — | кнопка «Вернуть как было» |
| `rename` | `{ templateId, name }` | диалог переименования |
| `delete` | `{ templateId }` | подтверждение удаления |
| `export` | `{ templateId }` | кнопка «Экспорт…» |
| `import` | — | кнопка «Импорт…» |

Категории в `apply`: `keys` (Кнопки), `game` (Игровые настройки), `video` (Видео), `guides` (Гайды и группы), `legacy` (Старый config.cfg).

### Что отвечает Python

Ответ — JSON-строка или `null`:

```json
{ "state": { "...": "полное состояние, см. ниже" }, "status": { "kind": "ok", "text": "Применено файлов: 11" } }
```

`status.kind` — `ok`, `warn`, `err` или `info`; текст попадает в строку статуса. Если вернуть `null`, интерфейс просто будет ждать следующего состояния.

### Что Python отправляет в интерфейс

```python
window.evaluate_js("DKK.setState(" + json.dumps(state, ensure_ascii=False) + ")")
window.evaluate_js("DKK.setStatus(" + json.dumps(status, ensure_ascii=False) + ")")
window.evaluate_js("DKK.receive(" + json.dumps(message, ensure_ascii=False) + ")")
```

`DKK.receive` принимает строку или объект: `{ "type": "state", "state": … }`, `{ "type": "status", "status": … }` или `{ "type": "action", "name": …, "payload": … }`. `DKK.getState()` возвращает текущее состояние интерфейса.

### Состояние

```json
{
  "steamPath": "D:\\SteamLibrary",
  "accounts": [{ "id": "481920371", "nick": "Vexor", "active": true }],
  "selectedAccountId": "481920371",
  "game": { "running": false },
  "templates": [{
    "id": "t1", "name": "Моя раскладка", "accountId": "481920371", "accountNick": "Vexor",
    "created": "2026-12-05T10:12", "files": 11, "size": 61848,
    "videoForeign": false, "videoInfo": null
  }],
  "selectedTemplateId": "t1",
  "bindings": [{ "group": "Герой", "action": "Способность 1", "key": "Q", "mod": "", "mode": "Быстрое применение" }],
  "diff": [{
    "action": "Способность 3", "group": "Герой", "kind": "changed",
    "now": { "key": "D", "mod": "", "mode": "Быстрое применение" },
    "tpl": { "key": "E", "mod": "", "mode": "Быстрое применение" }
  }],
  "files": [{ "category": "keys", "path": "remote\\cfg\\", "name": "dotakeys_personal.lst", "size": 4198 }],
  "current": { "files": 11, "size": 61848 },
  "rollback": { "label": "05.12 10:41", "templateName": "Моя раскладка" }
}
```

- `accounts[].active` — аккаунт, который Steam считает последним использованным; он помечается в списке как «активен».
- `game.running: true` — красный статус в шапке, кнопки «Применить» и «Вернуть как было» блокируются, под списком шаблонов появляется подсказка.
- `bindings` — раскладка выбранного шаблона. Порядок строк задаёт Python, интерфейс его не меняет.
- `diff[].kind` — `changed` (изменится, жёлтый), `only-now` (есть только сейчас, красный), `only-tpl` (есть только в шаблоне, зелёный). `now` и `tpl` — привязка или `null`.
- `files[].path` — префикс пути относительно папки Steam, показывается приглушённо перед именем файла.
- `current` — сколько файлов сейчас лежит на аккаунте; нужно только для подписи в диалоге сохранения.
- `videoForeign: true` включает предупреждение о видео-настройках с другого компьютера. `videoInfo: { saved, local }` — строки для сравнения в этом диалоге.
- `rollback` — точка возврата; `null`, если её нет.
- Пустой список `accounts` переводит окно в состояние «Папка Steam не найдена».

### Пример хоста на pywebview

```python
import json
import pathlib
import webview

ROOT = pathlib.Path(__file__).resolve().parent


class Api:
    def dispatch(self, raw):
        msg = json.loads(raw)
        name, payload = msg["name"], msg.get("payload") or {}

        if name == "ui-ready":
            push(build_state())
            return None

        status = handle(name, payload)            # ваша логика: файлы, шаблоны, процесс игры
        state = build_state()
        push(state)                               # на случай, если ответ потеряется
        return json.dumps({"state": state, "status": status}, ensure_ascii=False)


def push(state):
    webview.windows[0].evaluate_js("DKK.setState(" + json.dumps(state, ensure_ascii=False) + ")")


def handle(name, payload):
    return {"kind": "err", "text": f"Неизвестное действие: {name}"}


def build_state():
    return {
        "steamPath": None, "accounts": [], "selectedAccountId": None,
        "game": {"running": False}, "templates": [], "selectedTemplateId": None,
        "bindings": [], "diff": [], "files": [], "current": None, "rollback": None,
    }


if __name__ == "__main__":
    webview.create_window("Dota Key Keeper", url=str(ROOT / "index.html"),
                          js_api=Api(), width=1150, height=720)
    webview.start()
```

`pip install pywebview`. Метод `dispatch` должен называться именно так — интерфейс ищет `window.pywebview.api.dispatch`.

Для другого хоста достаточно объявить до загрузки страницы свой транспорт:

```js
window.DKK_HOST = { send: function (jsonString) { /* вернуть Promise с ответом */ } };
```

## Файлы

```
index.html              разметка окна и диалогов
assets/css/app.css      стили и токены
assets/css/fonts.css    локальные шрифты (сгенерирован из Google Fonts)
assets/js/bridge.js     мост к Python: pywebview, WebView2, свой транспорт
assets/js/app.js        состояние, рендер таблиц, диалоги, события
assets/js/demo.js       демо-бэкенд для браузера
assets/fonts/           woff2 и лицензии OFL
preview/                скриншоты состояний
```

## Что стоит знать

- **Демо-данные вымышленные.** Список файлов и привязок собран по открытым описаниям конфигов Dota 2: раскладка в `userdata\<ID>\570\remote\cfg\dotakeys_personal.lst`, видео в `local\cfg\video.txt`, гайды в `remote\guides`. Перед релизом сверьте состав файлов с реальной установкой — интерфейс показывает то, что пришлёт Python, и ничего не знает о путях.
- **Шрифты лежат локально** (Forum, Fira Sans Condensed, IBM Plex Mono, лицензия OFL), интернет не нужен.
- **Отличия считает Python.** Интерфейс только красит строки по `kind`.
- **Поиск** в правом верхнем углу фильтрует строки активной вкладки; это единственное, чего не было в исходном описании.
- **Клавиатура:** Esc закрывает диалог или список аккаунтов, стрелки переключают вкладки и шаблоны, Enter подтверждает ввод названия.
