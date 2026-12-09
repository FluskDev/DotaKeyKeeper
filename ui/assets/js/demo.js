/* assets/js/demo.js */
/* Демо-бэкенд: работает вместо Python, когда страница открыта в браузере.
   Данные вымышленные, файлы не читаются. Повторяет контракт из README:
   handle(name, payload) → { state, status }. */
(function () {
  'use strict';
  var DKK = (window.DKK = window.DKK || {});

  var GROUP_ORDER = ['Герой', 'Предметы', 'Курьер', 'Магазин', 'Камера', 'Чат', 'Интерфейс', 'Управление'];
  var CAT_ORDER = ['keys', 'game', 'video', 'guides', 'legacy'];

  // Файлы шаблона. Пути - относительно папки Steam.
  var FILES = [
    { category: 'keys',   path: 'remote\\cfg\\',     name: 'dotakeys_personal.lst', size: 4198 },
    { category: 'keys',   path: 'remote\\',          name: 'user_keys.vcfg',        size: 10035 },
    { category: 'game',   path: 'remote\\cfg\\',     name: 'config.cfg',            size: 18637 },
    { category: 'game',   path: 'remote\\cfg\\',     name: 'hero_grid_config.json', size: 2458 },
    { category: 'game',   path: 'game\\dota\\cfg\\', name: 'machine_convars.vcfg',  size: 1126 },
    { category: 'video',  path: 'local\\cfg\\',      name: 'video.txt',             size: 1946 },
    { category: 'guides', path: 'remote\\guides\\',  name: 'guide_1042.json',       size: 3277 },
    { category: 'guides', path: 'remote\\guides\\',  name: 'guide_2317.json',       size: 2867 },
    { category: 'guides', path: 'remote\\guides\\',  name: 'guide_3105.json',       size: 2969 },
    { category: 'guides', path: 'remote\\groups\\',  name: 'group_18.json',         size: 1434 },
    { category: 'legacy', path: 'game\\dota\\cfg\\', name: 'config.cfg',            size: 12902 }
  ];
  var TOTAL_SIZE = FILES.reduce(function (s, f) { return s + f.size; }, 0);

  function b(group, action, key, mod, mode) {
    return { group: group, action: action, key: key, mod: mod || '', mode: mode || 'Обычный' };
  }

  // "Моя раскладка" - эталон
  var BASE = [
    b('Герой', 'Способность 1', 'Q', '', 'Быстрое применение'),
    b('Герой', 'Способность 2', 'W', '', 'Быстрое применение'),
    b('Герой', 'Способность 3', 'E', '', 'Быстрое применение'),
    b('Герой', 'Ультимейт', 'R', '', 'Быстрое с индикатором'),
    b('Герой', 'Атака', 'A'),
    b('Герой', 'Движение', 'ПКМ'),
    b('Герой', 'Остановка', 'S'),
    b('Герой', 'Удерживать позицию', 'H'),
    b('Герой', 'Выбрать героя', 'F1'),
    b('Герой', 'Выбрать всех юнитов', 'F2'),
    b('Предметы', 'Предмет 1', '1'),
    b('Предметы', 'Предмет 2', '2'),
    b('Предметы', 'Предмет 3', '3'),
    b('Предметы', 'Предмет 4', '4'),
    b('Предметы', 'Предмет 5', '5'),
    b('Предметы', 'Предмет 6', '6'),
    b('Предметы', 'Нейтральный предмет', 'G'),
    b('Курьер', 'Выбрать курьера', 'F3'),
    b('Курьер', 'Доставить предметы', 'C'),
    b('Магазин', 'Открыть магазин', 'B'),
    b('Магазин', 'Быстрая покупка', 'F6'),
    b('Магазин', 'Секретная лавка', 'F7'),
    b('Камера', 'Центрировать на герое', 'Пробел'),
    b('Камера', 'Камера вверх', '↑'),
    b('Камера', 'Камера вниз', '↓'),
    b('Камера', 'Камера влево', '←'),
    b('Камера', 'Камера вправо', '→'),
    b('Камера', 'Следующий герой', 'Tab'),
    b('Чат', 'Открыть чат', 'Enter'),
    b('Чат', 'Чат команды', 'Enter', 'Shift'),
    b('Чат', 'Колесо фраз', 'T'),
    b('Интерфейс', 'Показать счёт', 'F5'),
    b('Интерфейс', 'Скрыть интерфейс', 'F10'),
    b('Интерфейс', 'Скриншот', 'F12'),
    b('Управление', 'Пауза', 'F9'),
    b('Управление', 'Отмена действия', 'Esc'),
    b('Управление', 'Группа 1', '1', 'Ctrl'),
    b('Управление', 'Группа 2', '2', 'Ctrl')
  ];

  function variant(changes, adds, removes) {
    var out = BASE.map(function (x) {
      return changes && changes[x.action] ? Object.assign({}, x, changes[x.action]) : Object.assign({}, x);
    });
    (removes || []).forEach(function (a) {
      out = out.filter(function (x) { return x.action !== a; });
    });
    (adds || []).forEach(function (x) { out.push(x); });
    return out;
  }

  // Что сейчас лежит на аккаунте Vexor: друг играл и переставил клавиши.
  var CURRENT_VEXOR = variant(
    {
      'Способность 1': { mode: 'Обычный' },
      'Способность 2': { mode: 'Обычный' },
      'Способность 3': { key: 'D' },
      'Ультимейт': { mode: 'Обычный' },
      'Предмет 1': { key: 'Z' },
      'Предмет 2': { key: 'X' },
      'Доставить предметы': { key: 'F4' },
      'Быстрая покупка': { key: 'F5' }
    },
    [b('Управление', 'Патрулировать', 'F4'), b('Чат', 'Голосовой чат', 'V')],
    ['Нейтральный предмет', 'Секретная лавка', 'Колесо фраз', 'Показать счёт']
  );

  var CURRENT_NEBOT = variant(
    { 'Ультимейт': { mode: 'Обычный' }, 'Выбрать курьера': { key: 'F3' }, 'Предмет 6': { key: '6' } },
    [],
    ['Колесо фраз']
  );

  var db = {
    steamPath: 'D:\\SteamLibrary',
    accounts: [
      { id: '481920371', nick: 'Vexor', active: true },
      { id: '109283745', nick: 'НеБот', active: false },
      { id: '736251908', nick: 'Димон_77', active: false }
    ],
    selectedAccountId: '481920371',
    running: false,
    current: {
      '481920371': CURRENT_VEXOR,
      '109283745': CURRENT_NEBOT,
      '736251908': variant({})
    },
    templates: [
      { id: 't1', name: 'Моя раскладка', accountId: '481920371', created: '2026-12-05T10:12', bindings: BASE, videoForeign: false },
      { id: 't2', name: 'До патча 7.38', accountId: '481920371', created: '2026-11-28T19:40', videoForeign: false,
        bindings: variant({ 'Способность 3': { mode: 'Обычный' }, 'Ультимейт': { mode: 'Обычный' }, 'Доставить предметы': { key: 'F4' } }) },
      { id: 't3', name: 'Ноутбук', accountId: '481920371', created: '2026-09-14T22:05', videoForeign: true,
        videoInfo: { saved: '1920×1080 · 60 Гц · GeForce RTX 3060', local: '2560×1440 · 144 Гц · GeForce RTX 4070' },
        bindings: variant({ 'Следующий герой': { key: 'Y' }, 'Предмет 2': { key: 'X' } }, [], ['Показать счёт']) },
      { id: 't4', name: 'Гость', accountId: '109283745', created: '2026-12-02T16:30', videoForeign: false,
        bindings: variant({ 'Способность 1': { mode: 'Обычный' }, 'Способность 2': { mode: 'Обычный' }, 'Способность 3': { mode: 'Обычный' } }) },
      { id: 't5', name: 'Турнирный', accountId: '481920371', created: '2026-10-03T12:00', videoForeign: false,
        bindings: variant({ 'Открыть магазин': { key: 'N' } }, [b('Управление', 'Патрулировать', 'P')]) }
    ],
    selectedTemplateId: 't1',
    mainId: null,
    backup: null,
    saved: null,
    noFiles: false
  };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function nowIso() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function shortNow() {
    var d = new Date();
    return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function copy(list) { return list.map(function (x) { return Object.assign({}, x); }); }
  function groupRank(g) { var i = GROUP_ORDER.indexOf(g); return i < 0 ? GROUP_ORDER.length : i; }
  function sortBindings(list) {
    return copy(list).sort(function (a, c) { return groupRank(a.group) - groupRank(c.group); });
  }

  function accountById(id) {
    return db.accounts.filter(function (a) { return a.id === id; })[0] || null;
  }
  function templateById(id) {
    return db.templates.filter(function (t) { return t.id === id; })[0] || null;
  }

  function diffOf(current, tpl) {
    var cur = {}, tp = {}, order = [], out = [];
    current.forEach(function (x) { cur[x.action] = x; });
    tpl.forEach(function (x) { tp[x.action] = x; });
    current.concat(tpl).forEach(function (x) { if (order.indexOf(x.action) < 0) order.push(x.action); });
    order.forEach(function (action) {
      var a = cur[action] || null, c = tp[action] || null;
      var kind = a && c ? (a.key !== c.key || a.mod !== c.mod || a.mode !== c.mode ? 'changed' : null) : (a ? 'only-now' : 'only-tpl');
      if (!kind) return;
      out.push({ action: action, group: (a || c).group, kind: kind, now: a, tpl: c });
    });
    var rank = { 'changed': 0, 'only-now': 1, 'only-tpl': 2 };
    return out.sort(function (x, y) {
      return rank[x.kind] - rank[y.kind] || groupRank(x.group) - groupRank(y.group);
    });
  }

  function profileOf(acc, current, tpl) {
    if (!acc || !tpl) return { kind: 'none', text: '' };
    var d = diffOf(current, tpl.bindings);
    if (!d.length) return { kind: 'same', text: 'Совпадает с шаблоном "' + tpl.name + '"' };
    return {
      kind: 'diff',
      text: 'Есть изменения относительно шаблона "' + tpl.name + '" - отличий в раскладке: ' + d.length
    };
  }

  function view() {
    var tpl = templateById(db.selectedTemplateId);
    var acc = accountById(db.selectedAccountId);
    var current = acc ? db.current[acc.id] || [] : [];
    // Аккаунт без файлов настроек: Dota 2 их ещё не писала.
    var noFiles = !!(db.noFiles && acc);
    if (noFiles) current = [];
    return {
      steamPath: db.steamPath,
      accounts: db.accounts.map(function (a) { return { id: a.id, nick: a.nick, active: !!a.active }; }),
      selectedAccountId: acc ? acc.id : null,
      game: { running: db.running },
      templates: db.templates.map(function (t) {
        var owner = accountById(t.accountId);
        return {
          id: t.id,
          name: t.name,
          accountId: t.accountId,
          accountNick: owner ? owner.nick : '-',
          created: t.created,
          updated: t.updated || null,
          files: FILES.length,
          size: TOTAL_SIZE,
          videoForeign: !!t.videoForeign,
          videoInfo: t.videoInfo || null,
          main: t.id === db.mainId
        };
      }),
      selectedTemplateId: tpl ? tpl.id : null,
      live: !tpl,
      bindings: sortBindings(tpl ? tpl.bindings : current),
      diff: tpl && acc ? diffOf(current, tpl.bindings) : [],
      files: noFiles ? [] : copy(FILES),
      current: noFiles
        ? {
            files: 0,
            size: 0,
            path: 'D:\\SteamLibrary\\userdata\\' + acc.id + '\\570',
            notice: 'На аккаунте ID ' + acc.id + ' нет файлов настроек Dota 2. ' +
              'Чтобы начать: запустите Dota 2 и выйдите из игры - игра запишет свои настройки; ' +
              'или примените шаблон - он создаст эти файлы. ' +
              'Если настройки были на другом ПК, проверьте синхронизацию Steam Cloud ' +
              '(Steam -> Настройки -> Cloud -> Dota 2 -> Восстановить).'
          }
        : { files: FILES.length, size: TOTAL_SIZE },
      rollback: db.backup ? { label: db.backup.label, templateName: db.backup.templateName } : null,
      profile: profileOf(acc, current, tpl)
    };
  }

  function ok(text) { return { kind: 'ok', text: text }; }
  function info(text) { return { kind: 'info', text: text }; }
  function err(text) { return { kind: 'err', text: text }; }
  function done(status) { return { state: view(), status: status || null }; }

  function selectFirstTemplateOf(accountId) {
    var t = db.templates.filter(function (x) { return x.accountId === accountId; })[0];
    db.selectedTemplateId = t ? t.id : (db.templates[0] ? db.templates[0].id : null);
  }

  function handle(name, p) {
    p = p || {};
    switch (name) {
      case 'init':
        return done(info('Готово'));

      case 'refresh':
        if (!db.steamPath) return done(err('Папка Steam не найдена'));
        return done(ok('Аккаунты обновлены: ' + db.accounts.length));

      case 'pick-steam-folder':
        if (db.steamPath) {
          db.saved = { steamPath: db.steamPath, accounts: db.accounts, selectedAccountId: db.selectedAccountId };
          db.steamPath = null;
          db.accounts = [];
          db.selectedAccountId = null;
          return done(err('Папка Steam не найдена'));
        }
        db.steamPath = db.saved ? db.saved.steamPath : 'C:\\Program Files (x86)\\Steam';
        db.accounts = db.saved ? db.saved.accounts : [{ id: '481920371', nick: 'Vexor', active: true }];
        db.selectedAccountId = db.saved ? db.saved.selectedAccountId : db.accounts[0].id;
        if (!templateById(db.selectedTemplateId)) selectFirstTemplateOf(db.selectedAccountId);
        return done(ok('Папка Steam: ' + db.steamPath));

      case 'select-account': {
        var acc = accountById(p.accountId);
        if (!acc) return done(err('Аккаунт не найден'));
        db.selectedAccountId = acc.id;
        var tpl = templateById(db.selectedTemplateId);
        if (!tpl || tpl.accountId !== acc.id) selectFirstTemplateOf(acc.id);
        return done(info('Аккаунт: ' + acc.nick));
      }

      case 'select-template': {
        if (p.templateId == null || p.templateId === '') {
          db.selectedTemplateId = null;
          return done(null);
        }
        var t = templateById(p.templateId);
        if (!t) return done(err('Шаблон не найден'));
        db.selectedTemplateId = t.id;
        return done(null);
      }

      case 'set-main': {
        var mt = templateById(p.templateId);
        if (!mt) return done(err('Шаблон не найден'));
        db.mainId = db.mainId === mt.id ? null : mt.id;
        return done(ok(db.mainId ? '"' + mt.name + '" назначен основным профилем' : '"' + mt.name + '" больше не основной профиль'));
      }

      case 'overwrite': {
        var ow = templateById(p.templateId);
        var oa = accountById(db.selectedAccountId);
        if (!ow || !oa) return done(err('Не выбран шаблон или аккаунт'));
        ow.bindings = copy(db.current[oa.id] || []);
        ow.updated = nowIso();
        return done(ok('Шаблон "' + ow.name + '" перезаписан текущими настройками игры'));
      }

      case 'save-current': {
        var owner = accountById(db.selectedAccountId);
        var title = String(p.name || '').trim();
        if (!owner) return done(err('Сначала выберите аккаунт'));
        if (!title) return done(err('Введите название шаблона'));
        var nt = {
          id: 't' + Date.now(),
          name: title,
          accountId: owner.id,
          created: nowIso(),
          bindings: copy(db.current[owner.id] || []),
          videoForeign: false
        };
        db.templates.unshift(nt);
        db.selectedTemplateId = nt.id;
        return done(ok('Шаблон сохранён'));
      }

      case 'apply': {
        var src = templateById(p.templateId);
        var target = accountById(db.selectedAccountId);
        var cats = p.categories || [];
        if (db.running) return done(err('Dota 2 запущена - применение недоступно'));
        if (!src || !target) return done(err('Не выбран шаблон или аккаунт'));
        db.backup = {
          accountId: target.id,
          bindings: copy(db.current[target.id] || []),
          label: shortNow(),
          templateName: src.name
        };
        if (cats.indexOf('keys') >= 0) db.current[target.id] = copy(src.bindings);
        var n = FILES.filter(function (f) { return cats.indexOf(f.category) >= 0; }).length;
        return done(ok('Применено файлов: ' + n));
      }

      case 'rollback': {
        var who = accountById(db.selectedAccountId);
        if (db.running) return done(err('Dota 2 запущена - применение недоступно'));
        if (!db.backup) return done(err('Точки возврата нет'));
        db.current[db.backup.accountId] = copy(db.backup.bindings);
        var nm = db.backup.templateName;
        db.backup = null;
        return done(ok('Вернули настройки до применения "' + nm + '"'));
      }

      case 'rename': {
        var rt = templateById(p.templateId);
        var rn = String(p.name || '').trim();
        if (!rt) return done(err('Шаблон не найден'));
        if (!rn) return done(err('Введите название шаблона'));
        rt.name = rn;
        return done(ok('Шаблон переименован'));
      }

      case 'delete': {
        var dt = templateById(p.templateId);
        if (!dt) return done(err('Шаблон не найден'));
        db.templates = db.templates.filter(function (x) { return x.id !== dt.id; });
        if (db.mainId === dt.id) db.mainId = null;
        if (db.selectedTemplateId === dt.id) {
          db.selectedTemplateId = db.templates.length ? db.templates[0].id : null;
        }
        return done(ok('Шаблон "' + dt.name + '" удалён'));
      }

      case 'export': {
        var et = templateById(p.templateId);
        if (!et) return done(err('Шаблон не найден'));
        return done(ok('Экспорт: "' + et.name + '.dkk"'));
      }

      case 'import': {
        var ia = accountById(db.selectedAccountId) || db.accounts[0];
        var it = {
          id: 't' + Date.now(),
          name: 'Импорт - ' + shortNow(),
          accountId: ia ? ia.id : '',
          created: nowIso(),
          bindings: variant({ 'Способность 3': { key: 'E' }, 'Предмет 1': { key: '1' } }),
          videoForeign: false
        };
        db.templates.unshift(it);
        db.selectedTemplateId = it.id;
        return done(ok('Импортирован шаблон "' + it.name + '"'));
      }

      default:
        return done(err('Неизвестное действие: ' + name));
    }
  }

  // Переключатели демо-стенда: показывают состояния, которые в жизни приходят от Python.
  function stand(name) {
    if (name === 'toggle-game') {
      db.running = !db.running;
      return done(db.running ? err('Dota 2 запущена - применение недоступно') : ok('Dota 2 закрыта'));
    }
    if (name === 'no-steam') {
      if (db.steamPath) {
        db.saved = { steamPath: db.steamPath, accounts: db.accounts, selectedAccountId: db.selectedAccountId };
        db.steamPath = null;
        db.accounts = [];
        db.selectedAccountId = null;
        return done(err('Папка Steam не найдена'));
      }
      return handle('pick-steam-folder', {});
    }
    if (name === 'no-templates') {
      if (db.templates.length) {
        db.savedTemplates = db.templates;
        db.savedSelected = db.selectedTemplateId;
        db.templates = [];
        db.selectedTemplateId = null;
        return done(info('Шаблонов пока нет'));
      }
      db.templates = db.savedTemplates || [];
      db.selectedTemplateId = db.savedSelected || (db.templates[0] ? db.templates[0].id : null);
      return done(info('Список шаблонов восстановлен'));
    }
    if (name === 'no-files') {
      db.noFiles = !db.noFiles;
      if (db.noFiles) {
        db.savedTplForFiles = db.selectedTemplateId;
        db.selectedTemplateId = null;
      } else {
        db.selectedTemplateId = db.savedTplForFiles || db.selectedTemplateId;
      }
      return done(info(db.noFiles ? 'На аккаунте нет файлов настроек' : 'Файлы настроек на месте'));
    }
    return done(null);
  }

  DKK.demo = { handle: handle, stand: stand, categories: CAT_ORDER };
})();
