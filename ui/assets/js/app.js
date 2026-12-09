/* assets/js/app.js */
/* Интерфейс окна Dota Key Keeper.
   Состояние приходит от бэкенда (Python или демо) и хранится в store; всё остальное - рендер и события. */
(function () {
  'use strict';
  var DKK = (window.DKK = window.DKK || {});

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  var CATS = ['keys', 'game', 'video', 'guides', 'legacy'];
  var CAT_LABEL = {
    keys: 'Кнопки',
    game: 'Игровые настройки',
    video: 'Видео',
    guides: 'Гайды и группы',
    legacy: 'Старый config.cfg'
  };
  var FILES = ['файл', 'файла', 'файлов'];
  var WIDE_KEYS = { 'Пробел': 1, 'Shift': 1, 'Ctrl': 1, 'Alt': 1, 'Enter': 1, 'Tab': 1, 'Esc': 1 };
  var DEFAULT_VIDEO = { saved: 'неизвестно', local: 'неизвестно' };

  var store = {
    steamPath: null,
    accounts: [],
    selectedAccountId: null,
    game: { running: false },
    templates: [],
    selectedTemplateId: null,
    bindings: [],
    diff: [],
    files: [],
    rollback: null,
    current: null,
    live: false,
    profile: null,
    settings: null
  };
  var ui = {
    tab: 'layout',
    query: '',
    pickerOpen: false,
    dialog: null,
    lastFocus: null,
    status: { kind: 'info', text: 'Готово' }
  };

  /* ── Мелкие помощники ─────────────────────────────────────────── */

  function find(list, id) {
    for (var i = 0; i < (list || []).length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function selectedAccount() { return find(store.accounts, store.selectedAccountId); }
  function selectedTemplate() { return find(store.templates, store.selectedTemplateId); }
  function isRunning() { return !!(store.game && store.game.running); }

  function plural(n, forms) {
    var n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return forms[0];
    if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
    return forms[2];
  }
  function fmtNum(v) { return v.toFixed(1).replace('.', ','); }
  function fmtSize(bytes) {
    var b = Number(bytes) || 0;
    if (b < 1024) return b + ' Б';
    var kb = b / 1024;
    return kb < 1024 ? fmtNum(kb) + ' КБ' : fmtNum(kb / 1024) + ' МБ';
  }
  function totalSize(files) {
    return (files || []).reduce(function (s, f) { return s + (Number(f.size) || 0); }, 0);
  }
  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? m[3] + '.' + m[2] + '.' + m[1] : String(iso || '');
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function todayShort() {
    var d = new Date();
    return pad(d.getDate()) + '.' + pad(d.getMonth() + 1);
  }

  function keyHtml(k, cls) {
    if (!k) return '<span class="none">-</span>';
    var wide = WIDE_KEYS[k] ? ' key--wide' : '';
    return '<kbd class="key' + wide + (cls ? ' ' + cls : '') + '">' + esc(k) + '</kbd>';
  }
  function modeHtml(mode) {
    if (!mode || mode === 'Обычный') return 'Обычный';
    return '<span class="mode-tag">' + esc(mode) + '</span>';
  }
  function matches(text) {
    return !ui.query || String(text || '').toLowerCase().indexOf(ui.query.toLowerCase()) >= 0;
  }

  /* ── Состояние ─────────────────────────────────────────────────── */

  function isWebViewHost() {
    return !!(window.chrome && window.chrome.webview);
  }

  function showSplash(text) {
    var el = $('#splash');
    if (!el) return;
    if (text) $('#splashText').textContent = text;
    el.hidden = false;
  }

  function bindLogo() {
    var logo = $('#splashLogo');
    if (!logo) return;
    logo.addEventListener('load', function () { logo.hidden = false; });
    logo.addEventListener('error', function () { logo.hidden = true; });
    if (logo.complete) logo.hidden = logo.naturalWidth === 0;
  }

  function hideSplash() {
    var el = $('#splash');
    if (el) el.hidden = true;
  }

  function setState(next, keepSplash) {
    if (!next) return;
    ['steamPath', 'accounts', 'selectedAccountId', 'templates', 'selectedTemplateId',
      'bindings', 'diff', 'files', 'rollback', 'current', 'live', 'profile', 'settings'].forEach(function (k) {
      if (k in next) store[k] = next[k];
    });
    if (next.game) store.game = next.game;
    store.accounts = store.accounts || [];
    store.templates = store.templates || [];
    store.bindings = store.bindings || [];
    store.diff = store.diff || [];
    store.files = store.files || [];
    render();
    if (!keepSplash) hideSplash();
  }

  function setStatus(s) {
    if (!s) return;
    ui.status = { kind: s.kind || 'info', text: s.text || '' };
    renderStatus();
  }

  function applyResult(res) {
    if (!res) return;
    if (res.state) setState(res.state);
    if (res.status) setStatus(res.status);
  }

  function backend(name, payload) {
    if (DKK.bridge.kind) return DKK.bridge.send(name, payload);
    if (DKK.demo) return Promise.resolve(DKK.demo.handle(name, payload));
    return Promise.reject(new Error('нет бэкенда'));
  }

  function act(name, payload) {
    return backend(name, payload).then(applyResult, function (err) {
      setStatus({ kind: 'err', text: 'Не получилось: ' + (err && err.message ? err.message : String(err)) });
    });
  }

  /* ── Рендер ────────────────────────────────────────────────────── */

  function render() {
    renderTop();
    renderProfile();
    renderSide();
    renderTabs();
    renderPanel();
    renderStatus();
  }

  function renderProfile() {
    var el = $('#profileLine');
    if (!el) return;
    var p = store.profile || { kind: 'none', text: '' };
    el.className = 'profile is-' + (p.kind || 'none');
    el.textContent = p.text || '';
    el.hidden = !p.text;
  }

  function renderTop() {
    var acc = selectedAccount();
    var noAcc = !store.accounts.length;

    $('#pickerNick').textContent = acc ? acc.nick : 'Аккаунты не найдены';
    $('#pickerId').textContent = acc ? 'ID ' + acc.id : '';
    $('#pickerBtn').disabled = noAcc;

    var list = $('#pickerList');
    if (noAcc) {
      list.innerHTML = '<li class="picker__empty">Аккаунты не найдены. Проверьте папку Steam.</li>';
    } else {
      list.innerHTML = store.accounts.map(function (a) {
        var sel = a.id === store.selectedAccountId;
        return '<li class="picker__opt' + (sel ? ' is-selected' : '') + '" role="option" aria-selected="' + sel + '" data-id="' + esc(a.id) + '">' +
          '<span class="picker__nick">' + esc(a.nick) + '</span>' +
          '<span class="picker__id">ID ' + esc(a.id) + '</span>' +
          (a.active ? '<span class="tag">активен</span>' : '') + '</li>';
      }).join('');
    }

    // Без аккаунтов мы не знаем, запущена ли игра: показываем нейтральный статус.
    var running = isRunning();
    var gameClass = running ? 'is-bad' : (noAcc ? '' : 'is-ok');
    var gameText = running ? 'Dota 2 запущена - применение недоступно' : (noAcc ? 'Статус Dota 2 неизвестен' : 'Dota 2 закрыта');
    $('#gameStatus').className = 'gamestat ' + gameClass;
    $('#gameStatusText').textContent = gameText;

    $('#blank').hidden = !noAcc;
    $('#main').hidden = noAcc;
    if (noAcc) {
      $('#blank').querySelector('.blank__title').textContent = store.steamPath
        ? 'Аккаунты с Dota 2 не найдены'
        : 'Папка Steam не найдена';
      $('#blankText').innerHTML = store.steamPath
        ? 'В папке <span class="mono">' + esc(store.steamPath) + '</span> нет каталога <span class="mono">userdata</span> с аккаунтами, на которых запускалась Dota 2.'
        : 'Укажите папку, где установлен Steam. Внутри неё нужен каталог <span class="mono">userdata</span> с аккаунтами, на которых запускалась Dota 2.';
    }
    $('#btnRefresh').disabled = noAcc;
    $('#steamPath').textContent = store.steamPath || '';
  }

  function renderSide() {
    var tpl = selectedTemplate();
    var running = isRunning();

    $('#tplCount').textContent = store.templates.length ? String(store.templates.length) : '';

    var list = $('#tplList');
    var liveSel = store.selectedTemplateId == null;
    var liveRow = '<div class="tpl tpl--live' + (liveSel ? ' is-selected' : '') + '" role="option" tabindex="' + (liveSel ? '0' : '-1') + '" aria-selected="' + liveSel + '" data-id="">' +
      '<div class="tpl__name"><span>Текущие настройки</span></div>' +
      '<div class="tpl__meta"><span>то, что сейчас в игре</span></div></div>';
    if (!store.templates.length) {
      list.innerHTML = liveRow + '<div class="list-empty"><b>Шаблонов пока нет</b>Нажмите "Сохранить текущие", чтобы забрать раскладку с аккаунта, или "Импорт…".</div>';
    } else {
      list.innerHTML = liveRow + store.templates.map(function (t) {
        var sel = t.id === store.selectedTemplateId;
        var other = t.accountId !== store.selectedAccountId;
        var warn = t.videoForeign
          ? '<span class="tpl__warn" title="Видео-настройки с другого компьютера"><svg class="ico"><use href="#i-alert"/></svg></span>'
          : '';
        var star = t.main ? '<span class="tpl__star" title="Основной профиль">★</span>' : '';
        var foreign = (t.ownAccount === false)
          ? '<span class="tpl__foreign" title="Шаблон сохранён с другого аккаунта">•</span>'
          : '';
        var updated = t.updated
          ? '<span>·</span><span>обновлён <span class="mono">' + esc(fmtDate(t.updated)) + '</span></span>'
          : '';
        return '<div class="tpl' + (sel ? ' is-selected' : '') + (other ? ' is-other' : '') + '" role="option" tabindex="' + (sel ? '0' : '-1') + '" aria-selected="' + sel + '" data-id="' + esc(t.id) + '">' +
          '<div class="tpl__name"><span>' + esc(t.name) + '</span>' + star + foreign + warn + '</div>' +
          '<div class="tpl__meta"><span>' + esc(t.accountNick || '-') + '</span><span>·</span><span class="mono">' + esc(fmtDate(t.created)) + '</span>' + updated + '</div>' +
          '</div>';
      }).join('');
    }

    $('#sideHint').hidden = !running;

    $('#btnSave').disabled = !selectedAccount();
    $('#btnApply').disabled = !tpl || running;
    $('#btnApply').title = running ? 'Dota 2 запущена - применение недоступно' : (tpl ? 'Применить шаблон "' + tpl.name + '"' : 'Выберите шаблон');
    $('#btnRollback').disabled = !store.rollback || running;
    $('#btnRollback').title = running ? 'Dota 2 запущена - применение недоступно' : (store.rollback ? 'Вернуть настройки до применения "' + store.rollback.templateName + '"' : 'Точки возврата нет');
    $('#btnRename').disabled = !tpl;
    $('#btnDelete').disabled = !tpl;
    $('#btnExport').disabled = !tpl;
    $('#btnImport').disabled = !store.accounts.length;
    $('#btnMain').disabled = !tpl;
    $('#btnMain').textContent = tpl && tpl.main ? 'Снять основной' : 'Сделать основным';
    $('#btnOverwrite').disabled = !tpl;
  }

  function legendHtml() {
    var c = { 'changed': 0, 'only-now': 0, 'only-tpl': 0 };
    store.diff.forEach(function (d) { c[d.kind] = (c[d.kind] || 0) + 1; });
    function chip(color, label, n) {
      return '<span class="legend"><i style="background:' + color + '"></i>' + label + ' <span class="n">' + n + '</span></span>';
    }
    return chip('var(--d-chg)', 'Изменится', c['changed']) +
      chip('var(--d-now)', 'Только сейчас', c['only-now']) +
      chip('var(--d-tpl)', 'Только в шаблоне', c['only-tpl']);
  }

  function renderTabs() {
    $('#nLayout').textContent = store.bindings.length;
    $('#nDiff').textContent = store.diff.length;
    $('#nFiles').textContent = store.files.length;
    $('#nDiff').classList.toggle('is-alert', store.diff.length > 0);
    $$('.tab').forEach(function (b) {
      b.setAttribute('aria-selected', b.dataset.tab === ui.tab ? 'true' : 'false');
    });

    var tpl = selectedTemplate();
    var live = store.live && !tpl;
    var filesCtx = store.files.length + ' ' + plural(store.files.length, FILES) + ' · ' + fmtSize(totalSize(store.files));
    var ctx = '';
    if (tpl && ui.tab === 'layout') ctx = 'Шаблон <b>"' + esc(tpl.name) + '"</b>';
    else if (tpl && ui.tab === 'diff') ctx = store.diff.length ? legendHtml() : 'Отличий нет';
    else if (tpl && ui.tab === 'files') ctx = filesCtx;
    else if (live && ui.tab === 'layout') ctx = '<b>Текущие настройки</b> на аккаунте';
    else if (live && ui.tab === 'diff') ctx = 'Отличия считаются относительно выбранного шаблона';
    else if (live && ui.tab === 'files') ctx = filesCtx;
    $('#tabCtx').innerHTML = ctx;
    $('#search').placeholder = ui.tab === 'files' ? 'Поиск по файлу' : 'Поиск по действию';
  }

  function renderStatus() {
    var s = ui.status;
    $('#statusMsg').className = 'status__msg is-' + s.kind;
    $('#statusText').textContent = s.text || '';
    $('#rollbackInfo').textContent = store.rollback ? 'Точка возврата: ' + store.rollback.label : 'Точки возврата нет';
    var settings = store.settings || {};
    $('#appVersion').textContent = settings.version ? 'v' + settings.version : '';
  }

  /* ── Таблицы ───────────────────────────────────────────────────── */

  function emptyState(title, text, extra) {
    return '<div class="empty"><div class="empty__title">' + esc(title) + '</div>' +
      (text ? '<div class="empty__text">' + text + '</div>' : '') + (extra || '') + '</div>';
  }

  function noTemplateState() {
    if (store.templates.length) {
      return emptyState('Выберите шаблон', 'Слева - список шаблонов. Откройте любой, чтобы посмотреть раскладку, отличия и состав.');
    }
    return emptyState('Шаблонов пока нет', 'Сохраните раскладку с аккаунта или импортируйте готовый шаблон.',
      '<button type="button" class="btn btn--wine" data-act="save">Сохранить текущие</button>');
  }

  function noResultsState() {
    return emptyState('Ничего не найдено', 'По запросу "' + esc(ui.query) + '" строк нет.',
      '<button type="button" class="btn" data-act="clear-search">Показать все</button>');
  }

  /* Пояснение, когда файлов настроек Dota 2 на аккаунте нет. */
  function noticeBanner() {
    var cur = store.current || {};
    if (!cur.notice) return '';
    var path = cur.path
      ? '<div class="notice__path">Папка: <span class="mono">' + esc(cur.path) + '</span></div>'
      : '';
    return '<div class="notice"><div class="notice__ico"><svg class="ico"><use href="#i-alert"/></svg></div>' +
      '<div class="notice__body"><div class="notice__text">' + esc(cur.notice) + '</div>' + path + '</div></div>';
  }

  function isLive() {
    return !!(store.live && !selectedTemplate());
  }

  function layoutTable() {
    var rows = store.bindings.filter(function (b) {
      return matches(b.action) || matches(b.group) || matches(b.key) || matches(b.mod) || matches(b.mode);
    });
    if (!rows.length) {
      if (ui.query) return noResultsState();
      return isLive()
        ? emptyState('На аккаунте нет привязок', 'Файл раскладки не найден или пуст.')
        : emptyState('В шаблоне нет привязок', 'Файл раскладки пуст или не читается.');
    }

    var html = '<table class="tbl"><colgroup><col style="width:150px"><col><col style="width:118px"><col style="width:136px"><col style="width:206px"></colgroup>' +
      '<thead><tr><th>Группа</th><th>Действие</th><th>Клавиша</th><th>Модификатор</th><th>Режим</th></tr></thead><tbody>';
    rows.forEach(function (b, i) {
      var next = rows[i + 1];
      var end = !next || next.group !== b.group;
      html += '<tr' + (end ? ' class="grp-end"' : '') + '>' +
        '<td class="cell-group">' + esc(b.group) + '</td>' +
        '<td class="cell-action">' + esc(b.action) + '</td>' +
        '<td>' + keyHtml(b.key) + '</td>' +
        '<td>' + (b.mod ? keyHtml(b.mod) : '<span class="none">-</span>') + '</td>' +
        '<td class="cell-mode">' + modeHtml(b.mode) + '</td></tr>';
    });
    return html + '</tbody></table>';
  }

  function diffCell(side, other, isNew) {
    if (!side) return '<span class="none">нет</span>';
    var h = '<span class="dcell">';
    if (side.mod) h += keyHtml(side.mod, isNew ? 'key--new' : '') + '<span class="plus">+</span>';
    h += keyHtml(side.key, isNew ? 'key--new' : '');
    var showMode = side.mode && (side.mode !== 'Обычный' || (other && other.mode !== side.mode));
    if (showMode) h += '<span class="mode">' + esc(side.mode) + '</span>';
    return h + '</span>';
  }

  function diffTable() {
    var live = store.live && !selectedTemplate();
    if (live) {
      return emptyState('Отличия считаются относительно шаблона',
        'Откройте шаблон в списке слева - тогда будет видно, чем он отличается от текущих настроек.');
    }
    if (!store.diff.length) {
      return '<div class="empty"><div class="empty__ok"><svg class="ico"><use href="#i-check"/></svg></div>' +
        '<div class="empty__title">Настройки совпадают с шаблоном</div>' +
        '<div class="empty__text">Применять нечего: раскладка на аккаунте уже такая же, как в шаблоне.</div></div>';
    }
    var rows = store.diff.filter(function (d) { return matches(d.action) || matches(d.group); });
    if (!rows.length) return noResultsState();

    var cls = { 'changed': 'd--chg', 'only-now': 'd--now', 'only-tpl': 'd--tpl' };
    var mark = { 'changed': '≠', 'only-now': '−', 'only-tpl': '+' };
    var html = '<table class="tbl"><colgroup><col><col style="width:33%"><col style="width:33%"></colgroup>' +
      '<thead><tr><th>Действие</th><th>Сейчас</th><th>Станет</th></tr></thead><tbody>';
    rows.forEach(function (d, i) {
      var next = rows[i + 1];
      var end = !next || next.kind !== d.kind || next.group !== d.group;
      html += '<tr class="d ' + cls[d.kind] + (end ? ' grp-end' : '') + '">' +
        '<td class="cell-action"><span class="dmark">' + mark[d.kind] + '</span>' + esc(d.action) + '</td>' +
        '<td>' + diffCell(d.now, d.tpl, false) + '</td>' +
        '<td>' + diffCell(d.tpl, d.now, true) + '</td></tr>';
    });
    return html + '</tbody></table>';
  }

  function filesTable() {
    if (!store.files.length) {
      return isLive()
        ? emptyState('На аккаунте нет файлов', 'Файлы настроек Dota 2 не найдены.')
        : emptyState('В шаблоне нет файлов', 'Шаблон пуст.');
    }
    var rows = store.files.filter(function (f) {
      return matches(f.name) || matches(f.path) || matches(CAT_LABEL[f.category]);
    }).sort(function (a, c) { return CATS.indexOf(a.category) - CATS.indexOf(c.category); });
    if (!rows.length) return noResultsState();

    var html = '<table class="tbl"><colgroup><col style="width:190px"><col><col style="width:112px"></colgroup>' +
      '<thead><tr><th>Категория</th><th>Файл</th><th class="num">Размер</th></tr></thead><tbody>';
    rows.forEach(function (f, i) {
      var next = rows[i + 1];
      var end = !next || next.category !== f.category;
      html += '<tr' + (end ? ' class="grp-end"' : '') + '>' +
        '<td class="cell-group">' + esc(CAT_LABEL[f.category] || f.category) + '</td>' +
        '<td class="cell-file"><span class="path">' + esc(f.path || '') + '</span>' + esc(f.name) + '</td>' +
        '<td class="num">' + fmtSize(f.size) + '</td></tr>';
    });
    html += '</tbody><tfoot><tr><td>Всего</td><td>' + rows.length + ' ' + plural(rows.length, FILES) + '</td>' +
      '<td class="num">' + fmtSize(totalSize(rows)) + '</td></tr></tfoot></table>';
    return html;
  }

  function settingsPanel() {
    var s = store.settings || {};
    var upd = s.update || {};
    var rows = [
      ['Приложение', s.appName || 'Dota Key Keeper'],
      ['Версия', s.version || '-'],
      ['Папка Steam', s.steamPath || 'не задана'],
      ['Папка данных', s.dataPath || '-'],
      ['Запуск', s.frozen ? 'установленный .exe' : 'из исходников']
    ];
    var html = '<div class="settings">';
    html += rows.map(function (r) {
      return '<div class="srow"><span class="srow__k">' + esc(r[0]) + '</span>' +
        '<span class="srow__v">' + esc(r[1]) + '</span></div>';
    }).join('');

    html += '<div class="sblock">';
    html += '<div class="sblock__title">Обновления</div>';
    if (upd.available) {
      html += '<div class="supd is-new">Доступна версия <b>' + esc(upd.version) + '</b>' +
        (upd.size ? ' · ' + esc(upd.size) : '') + '</div>';
      if (upd.notes) {
        html += '<pre class="supd__notes">' + esc(upd.notes.slice(0, 800)) + '</pre>';
      }
      html += '<div class="sbtns">' +
        '<button type="button" class="btn btn--gold" data-act="update">Обновить сейчас</button>' +
        '<a class="btn" href="' + esc(upd.url || '#') + '" target="_blank" rel="noreferrer">Открыть на GitHub</a>' +
        '</div>';
    } else if (upd.checked) {
      html += '<div class="supd">Установлена последняя версия</div>';
    } else {
      html += '<div class="supd">Обновления не проверялись</div>';
    }
    html += '<div class="sbtns">' +
      '<button type="button" class="btn" data-act="check-updates">Проверить обновления</button>' +
      '</div></div>';

    html += '<div class="sblock">';
    html += '<div class="sblock__title">Поведение</div>';
    html += '<label class="sopt"><input type="checkbox" data-opt="checkOnStart"' +
      (s.checkOnStart ? ' checked' : '') + '><span>Проверять обновления при запуске</span></label>';
    html += '<label class="sopt"><input type="checkbox" data-opt="notifyUpdates"' +
      (s.notifyUpdates ? ' checked' : '') + '><span>Уведомлять о новых версиях</span></label>';
    html += '</div>';

    html += '<div class="sblock">';
    html += '<div class="sblock__title">Данные</div>';
    html += '<div class="sbtns">' +
      '<button type="button" class="btn" data-act="open-data">Открыть папку с шаблонами</button>' +
      '<button type="button" class="btn" data-act="open-logs">Открыть папку с логами</button>' +
      '</div></div>';
    html += '</div>';
    return html;
  }

  function renderPanel() {
    var panel = $('#panel');
    var tpl = selectedTemplate();
    var html;
    if (ui.tab === 'settings') html = settingsPanel();
    else if (!tpl && !store.live) html = noTemplateState();
    else if (ui.tab === 'diff') html = diffTable();
    else if (ui.tab === 'files') html = filesTable();
    else html = layoutTable();
    // Пояснение о пустом аккаунте - только в режиме "Текущие настройки":
    // с открытым шаблоном его состав показывает сам раздел "Состав".
    if (isLive()) html = noticeBanner() + html;
    if (panel.dataset.html !== html) {
      panel.innerHTML = html;
      panel.dataset.html = html;
    }
  }

  /* ── Диалоги ───────────────────────────────────────────────────── */

  function dlg(title, body, foot, opts) {
    opts = opts || {};
    var ico = opts.icon ? '<span class="dialog__ico"><svg class="ico"><use href="#' + opts.icon + '"/></svg></span>' : '';
    return '<div class="dialog__head">' + ico + '<h2 class="dialog__title" id="dialogTitle">' + esc(title) + '</h2></div>' +
      '<div class="dialog__body">' + body + '</div>' +
      '<div class="dialog__foot">' + foot + '</div>';
  }

  function groupFiles(files) {
    var g = {};
    (files || []).forEach(function (f) {
      var c = g[f.category] || (g[f.category] = { count: 0, size: 0 });
      c.count++;
      c.size += Number(f.size) || 0;
    });
    return g;
  }

  function applyDialog(data) {
    var t = data.template;
    var acc = selectedAccount();
    var groups = groupFiles(store.files);
    var pre = data.preselect || CATS;
    var rows = CATS.map(function (c) {
      var g = groups[c] || { count: 0, size: 0 };
      var on = g.count > 0 && pre.indexOf(c) >= 0;
      var flag = c === 'video' && t.videoForeign ? '<span class="cat__flag">с другого ПК</span>' : '';
      return '<label class="cat' + (on ? '' : ' is-off') + (flag ? ' is-flag' : '') + '">' +
        '<input type="checkbox" data-cat="' + c + '" data-n="' + g.count + '"' + (on ? ' checked' : '') + (g.count ? '' : ' disabled') + '>' +
        '<span class="cat__box"><svg class="ico"><use href="#i-check"/></svg></span>' +
        '<span class="cat__name">' + esc(CAT_LABEL[c]) + flag + '</span>' +
        '<span class="cat__meta">' + (g.count ? g.count + ' ' + plural(g.count, FILES) : 'нет файлов') + '</span>' +
        '<span class="cat__size">' + (g.count ? fmtSize(g.size) : '') + '</span></label>';
    }).join('');

    var body = '<p class="dlg-lead">Шаблон <b>"' + esc(t.name) + '"</b> будет записан в настройки аккаунта <b>' + esc(acc ? acc.nick : '-') + '</b>' +
      (acc ? ' (ID&nbsp;' + esc(acc.id) + ')' : '') + '.</p>' +
      '<div style="margin-top:12px">' + rows + '</div>' +
      '<p class="dlg-note">Перед записью сохраняется точка возврата: "Вернуть как было" вернёт то, что лежит на аккаунте сейчас.</p>';
    var foot = '<button type="button" class="btn" data-dlg="cancel">Отмена</button>' +
      '<button type="button" class="btn btn--wine" data-dlg="apply" data-autofocus></button>';
    return dlg('Применить шаблон', body, foot);
  }

  function nameDialog(data) {
    var save = data.mode === 'save';
    var acc = selectedAccount();
    var value = save ? (acc ? acc.nick : 'Раскладка') + ' - ' + todayShort() : data.template.name;
    var lead = save
      ? 'Шаблон заберёт раскладку и настройки с аккаунта <b>' + esc(acc ? acc.nick : '-') + '</b>.'
      : 'Новое название для шаблона <b>"' + esc(data.template.name) + '"</b>.';
    var files = store.current && store.current.files != null ? store.current.files : store.files.length;
    var size = store.current && store.current.size != null ? store.current.size : totalSize(store.files);
    var note = save && files ? '<p class="dlg-note">Файлов: ' + files + ' · ' + fmtSize(size) + '</p>' : '';

    var body = '<p class="dlg-lead">' + lead + '</p>' +
      '<label class="field" style="margin-top:14px"><span class="field__label">Название шаблона</span>' +
      '<input class="input" id="nameInput" type="text" maxlength="60" value="' + esc(value) + '" autocomplete="off" spellcheck="false"></label>' + note;
    var foot = '<button type="button" class="btn" data-dlg="cancel">Отмена</button>' +
      '<button type="button" class="btn btn--wine" data-dlg="name">' + (save ? 'Сохранить' : 'Переименовать') + '</button>';
    return dlg(save ? 'Сохранить текущие настройки' : 'Переименовать шаблон', body, foot);
  }

  function deleteDialog(data) {
    var t = data.template;
    var meta = t.files ? ' (' + t.files + ' ' + plural(t.files, FILES) + ', ' + fmtSize(t.size) + ')' : '';
    var body = '<p class="dlg-lead">Шаблон <b>"' + esc(t.name) + '"</b> будет удалён вместе с файлами' + meta + '.</p>' +
      '<p class="dlg-note">Отменить удаление нельзя. Настройки на аккаунте и точка возврата не затрагиваются.</p>';
    var foot = '<button type="button" class="btn" data-dlg="cancel" data-autofocus>Отмена</button>' +
      '<button type="button" class="btn btn--danger" data-dlg="delete">Удалить</button>';
    return dlg('Удалить шаблон?', body, foot);
  }

  function videoDialog(data) {
    var t = data.template;
    var vi = t.videoInfo || DEFAULT_VIDEO;
    var body = '<p class="dlg-lead">В шаблоне <b>"' + esc(t.name) + '"</b> видео-настройки сохранены на другом компьютере.</p>' +
      '<dl class="cmp"><dt>В шаблоне</dt><dd>' + esc(vi.saved || 'неизвестно') + '</dd>' +
      '<dt>На этом компьютере</dt><dd>' + esc(vi.local || 'неизвестно') + '</dd></dl>' +
      '<p class="dlg-note dlg-note--warn">После применения игра может сбросить разрешение и частоту обновления.</p>';
    var foot = '<button type="button" class="btn" data-dlg="cancel">Отмена</button><span class="spacer"></span>' +
      '<button type="button" class="btn" data-dlg="video-skip">Применить без видео</button>' +
      '<button type="button" class="btn btn--gold" data-dlg="video-with">Применить с видео</button>';
    return dlg('Видео-настройки с другого компьютера', body, foot, { icon: 'i-alert' });
  }

  function overwriteDialog(data) {
    var t = data.template;
    var body = '<p class="dlg-lead">Содержимое шаблона <b>"' + esc(t.name) + '"</b> будет заменено текущими настройками игры.</p>' +
      '<p class="dlg-note">Название и дата создания сохранятся. Прежнее содержимое шаблона восстановить нельзя.</p>';
    var foot = '<button type="button" class="btn" data-dlg="cancel" data-autofocus>Отмена</button>' +
      '<button type="button" class="btn btn--wine" data-dlg="overwrite">Перезаписать</button>';
    return dlg('Перезаписать из игры?', body, foot);
  }

  function startUpdate() {
    var s = store.settings || {};
    var upd = s.update || {};
    if (!upd.available) return;
    var body = '<p class="dlg-lead">Будет скачана версия <b>' + esc(upd.version) + '</b>' +
      (upd.size ? ' (' + esc(upd.size) + ')' : '') + '.</p>' +
      '<p class="dlg-note">Приложение закроется, обновится и запустится заново. Шаблоны и настройки сохранятся.</p>' +
      '<div class="upd-progress" id="updProgress"><div class="upd-progress__bar" id="updBar"></div>' +
      '<span class="upd-progress__text" id="updText">Скачивание…</span></div>';
    var foot = '<button type="button" class="btn" data-dlg="cancel" data-autofocus>Отмена</button>' +
      '<button type="button" class="btn btn--gold" data-dlg="update-go">Скачать и обновить</button>';
    openDialog('update', { version: upd.version });
    $('#dialog').innerHTML = dlg('Обновление приложения', body, foot);
  }

  function applyUpdateProgress(payload) {
    var bar = $('#updBar');
    var text = $('#updText');
    if (!bar || !text) return;
    if (payload.done && payload.total) {
      var percent = Math.min(100, Math.round(payload.done * 100 / payload.total));
      bar.style.width = percent + '%';
      text.textContent = 'Скачано ' + percent + '%';
    } else if (payload.text) {
      text.textContent = payload.text;
    }
  }

  var DIALOGS = { apply: applyDialog, name: nameDialog, delete: deleteDialog, video: videoDialog, overwrite: overwriteDialog };

  function openDialog(kind, data) {
    if (!ui.dialog) ui.lastFocus = document.activeElement;
    ui.dialog = { kind: kind, data: data || {} };
    var d = $('#dialog');
    d.className = 'dialog' + (kind === 'name' || kind === 'delete' || kind === 'overwrite' ? ' dialog--narrow' : '');
    d.innerHTML = DIALOGS[kind](ui.dialog.data);
    $('#overlay').hidden = false;
    if (kind === 'apply') refreshApplyDialog();
    var first = $('[data-autofocus]', d) || $('input[type="text"]', d) || $('button', d);
    if (first) {
      first.focus();
      if (first.select) first.select();
    }
  }

  function closeDialog() {
    $('#overlay').hidden = true;
    $('#dialog').innerHTML = '';
    ui.dialog = null;
    var f = ui.lastFocus;
    ui.lastFocus = null;
    if (f && document.contains(f) && f.focus) f.focus();
  }

  function refreshApplyDialog() {
    var d = $('#dialog');
    var n = 0;
    $$('input[data-cat]', d).forEach(function (cb) {
      cb.closest('.cat').classList.toggle('is-off', !cb.checked);
      if (cb.checked) n += Number(cb.dataset.n || 0);
    });
    var btn = $('[data-dlg="apply"]', d);
    if (btn) {
      btn.textContent = 'Применить · ' + n;
      btn.disabled = n === 0;
    }
  }

  function checkedCats() {
    return $$('input[data-cat]', $('#dialog')).filter(function (cb) { return cb.checked; })
      .map(function (cb) { return cb.dataset.cat; });
  }

  function openNameDialog(mode) {
    if (mode === 'rename') {
      var t = selectedTemplate();
      if (t) openDialog('name', { mode: 'rename', template: t });
      return;
    }
    if (!selectedAccount()) return;
    openDialog('name', { mode: 'save' });
  }

  function startApply() {
    var t = selectedTemplate();
    if (!t) return;
    if (t.videoForeign) openDialog('video', { template: t });
    else openDialog('apply', { template: t, preselect: CATS });
  }

  function submitNameDialog() {
    var d = ui.dialog;
    if (!d || d.kind !== 'name') return;
    var input = $('#nameInput');
    var name = input.value.trim();
    if (!name) {
      input.classList.add('is-invalid');
      input.focus();
      return;
    }
    var tpl = d.data.template;
    closeDialog();
    if (d.data.mode === 'save') act('save-current', { name: name });
    else act('rename', { templateId: tpl.id, name: name });
  }

  function dialogAction(name) {
    var d = ui.dialog;
    if (!d) return;
    if (name === 'cancel') { closeDialog(); return; }
    if (name === 'apply') {
      var cats = checkedCats();
      var tpl = d.data.template;
      closeDialog();
      act('apply', { templateId: tpl.id, categories: cats });
      return;
    }
    if (name === 'name') { submitNameDialog(); return; }
    if (name === 'delete') {
      var t = d.data.template;
      closeDialog();
      act('delete', { templateId: t.id });
      return;
    }
    if (name === 'overwrite') {
      var ot = d.data.template;
      closeDialog();
      act('overwrite', { templateId: ot.id });
      return;
    }
    if (name === 'update-go') {
      closeDialog();
      act('install-update');
      return;
    }
    if (name === 'video-skip' || name === 'video-with') {
      var pre = name === 'video-with' ? CATS : CATS.filter(function (c) { return c !== 'video'; });
      openDialog('apply', { template: d.data.template, preselect: pre });
    }
  }

  function openStandDialog(kind) {
    var t = selectedTemplate() || store.templates[0];
    if (!t) {
      setStatus({ kind: 'warn', text: 'Сначала нужен хотя бы один шаблон' });
      return;
    }
    if (kind === 'apply') openDialog('apply', { template: t, preselect: CATS });
    else if (kind === 'name') openNameDialog('save');
    else if (kind === 'delete') openDialog('delete', { template: t });
    else if (kind === 'video') {
      openDialog('video', { template: Object.assign({}, t, { videoForeign: true, videoInfo: t.videoInfo || DEFAULT_VIDEO }) });
    }
  }

  /* ── Список аккаунтов ──────────────────────────────────────────── */

  function openPicker() {
    ui.pickerOpen = true;
    $('#pickerList').hidden = false;
    $('#pickerBtn').setAttribute('aria-expanded', 'true');
  }
  function closePicker() {
    ui.pickerOpen = false;
    $('#pickerList').hidden = true;
    $('#pickerBtn').setAttribute('aria-expanded', 'false');
  }

  function moveTemplate(delta) {
    var ids = [null].concat(store.templates.map(function (t) { return t.id; }));
    var i = ids.indexOf(store.selectedTemplateId);
    if (i < 0) i = 0;
    var next = ids[Math.max(0, Math.min(ids.length - 1, i + delta))];
    if (next === store.selectedTemplateId) return;
    act('select-template', { templateId: next }).then(function () {
      var row = $('#tplList .tpl.is-selected');
      if (row) row.focus();
    });
  }

  function trapFocus(e) {
    var f = $$('button:not(:disabled), input:not(:disabled)', $('#dialog'));
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  }

  /* ── События ───────────────────────────────────────────────────── */

  function bindEvents() {
    $('#pickerBtn').addEventListener('click', function () {
      if (ui.pickerOpen) closePicker(); else openPicker();
    });
    $('#pickerList').addEventListener('click', function (e) {
      var opt = e.target.closest('.picker__opt');
      if (!opt) return;
      closePicker();
      act('select-account', { accountId: opt.dataset.id });
    });
    document.addEventListener('mousedown', function (e) {
      if (ui.pickerOpen && !e.target.closest('#picker')) closePicker();
    });

    $('#tplList').addEventListener('click', function (e) {
      var row = e.target.closest('.tpl');
      if (row) act('select-template', { templateId: row.dataset.id || null });
    });
    $('#tplList').addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveTemplate(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveTemplate(-1); }
    });

    var tabs = $$('.tab');
    tabs.forEach(function (b, i) {
      b.addEventListener('click', function () {
        ui.tab = b.dataset.tab;
        renderTabs();
        renderPanel();
      });
      b.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        var n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        n.focus();
        n.click();
      });
    });

    $('#search').addEventListener('input', function () {
      ui.query = $('#search').value;
      renderPanel();
    });

    $('#panel').addEventListener('click', function (e) {
      var el = e.target.closest('[data-act]');
      if (!el) return;
      if (el.dataset.act === 'clear-search') {
        ui.query = '';
        $('#search').value = '';
        renderPanel();
      } else if (el.dataset.act === 'save') openNameDialog('save');
      else if (el.dataset.act === 'check-updates') act('check-updates');
      else if (el.dataset.act === 'update') startUpdate();
      else if (el.dataset.act === 'open-data') act('open-data');
      else if (el.dataset.act === 'open-logs') act('open-logs');
    });

    $('#panel').addEventListener('change', function (e) {
      var opt = e.target.closest('[data-opt]');
      if (!opt) return;
      var payload = {};
      payload[opt.dataset.opt] = opt.checked;
      act('set-option', payload);
    });

    $('#btnRefresh').addEventListener('click', function () { act('refresh'); });
    $('#btnFolder').addEventListener('click', function () { act('pick-steam-folder'); });
    $('#btnFolderBlank').addEventListener('click', function () { act('pick-steam-folder'); });
    $('#btnSave').addEventListener('click', function () { openNameDialog('save'); });
    $('#btnApply').addEventListener('click', startApply);
    $('#btnRollback').addEventListener('click', function () { act('rollback'); });
    $('#btnMain').addEventListener('click', function () {
      var t = selectedTemplate();
      if (t) act('set-main', { templateId: t.id });
    });
    $('#btnOverwrite').addEventListener('click', function () {
      var t = selectedTemplate();
      if (t) openDialog('overwrite', { template: t });
    });
    $('#btnRename').addEventListener('click', function () { openNameDialog('rename'); });
    $('#btnDelete').addEventListener('click', function () {
      var t = selectedTemplate();
      if (t) openDialog('delete', { template: t });
    });
    $('#btnExport').addEventListener('click', function () {
      var t = selectedTemplate();
      if (t) act('export', { templateId: t.id });
    });
    $('#btnImport').addEventListener('click', function () { act('import'); });

    $('#stand').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.stand && DKK.demo) applyResult(DKK.demo.stand(b.dataset.stand));
      if (b.dataset.open) openStandDialog(b.dataset.open);
    });

    $('#dialog').addEventListener('click', function (e) {
      var b = e.target.closest('[data-dlg]');
      if (b && !b.disabled) dialogAction(b.dataset.dlg);
    });
    $('#dialog').addEventListener('change', function (e) {
      if (e.target.matches('input[data-cat]')) refreshApplyDialog();
      if (e.target.matches('#nameInput')) e.target.classList.remove('is-invalid');
    });
    $('#dialog').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.matches('#nameInput')) {
        e.preventDefault();
        submitNameDialog();
      }
    });
    $('#overlay').addEventListener('mousedown', function (e) {
      if (e.target === e.currentTarget) closeDialog();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (ui.dialog) { closeDialog(); e.preventDefault(); }
        else if (ui.pickerOpen) { closePicker(); $('#pickerBtn').focus(); }
        return;
      }
      if (e.key === 'F8') {
        document.body.classList.toggle('no-stand');
        e.preventDefault();
        return;
      }
      if (e.key === 'Tab' && ui.dialog) trapFocus(e);
    });
  }

  /* ── API для Python ────────────────────────────────────────────── */

  DKK.setState = function (state) { setState(state); };
  DKK.setStatus = setStatus;
  DKK.act = act;
  DKK.setUpdateProgress = applyUpdateProgress;
  DKK.showTab = function (name) {
    ui.tab = name;
    renderTabs();
    renderPanel();
  };
  DKK.getState = function () { return JSON.parse(JSON.stringify(store)); };
  DKK.receive = function (msg) {
    if (typeof msg === 'string') {
      try { msg = JSON.parse(msg); } catch (e) { return; }
    }
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'action' && msg.name) { act(msg.name, msg.payload); return; }
    if (msg.state) setState(msg.state);
    else if (msg.type === 'state') setState(msg);
    if (msg.status) setStatus(msg.status);
    else if (msg.type === 'status') setStatus(msg);
  };

  /* ── Запуск ────────────────────────────────────────────────────── */

  // Состояния для страницы предпросмотра (?view=1&state=…). Работают только в демо-режиме.
  function applyPreset(name) {
    if (!name || !DKK.demo) return;
    if (name === 'diff') {
      ui.tab = 'diff';
      renderTabs();
      renderPanel();
    } else if (name === 'running') {
      applyResult(DKK.demo.stand('toggle-game'));
    } else if (name === 'apply') {
      startApply();
    } else if (name === 'video') {
      act('select-template', { templateId: 't3' }).then(startApply);
    }
  }

  function startHosted() {
    document.body.classList.remove('demo', 'view');
    document.body.classList.add('hosted');
    // В окне приложения правый клик не должен открывать меню браузера.
    document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    setState({
      steamPath: null, accounts: [], selectedAccountId: null, game: { running: false },
      templates: [], selectedTemplateId: null, bindings: [], diff: [], files: [], rollback: null, current: null,
      live: false, profile: null
    }, true);
    setStatus({ kind: 'info', text: 'Подключено к Python. Ожидаю данные…' });
    showSplash('Загружаем настройки…');

    var answered = false;
    var timer = setTimeout(function () {
      if (!answered) showSplash('Приложение не отвечает. Перезапустите его.');
    }, 15000);
    DKK.bridge.send('ui-ready', {}).then(function (res) {
      answered = true;
      clearTimeout(timer);
      if (res && res.state) applyResult(res);
      else showSplash('Не удалось получить настройки. Перезапустите приложение.');
    }, function (err) {
      answered = true;
      clearTimeout(timer);
      showSplash('Ошибка связи с приложением: ' + (err && err.message ? err.message : String(err)));
    });
    DKK.ready = true;
  }

  function init() {
    var params = new URLSearchParams(location.search);
    if (params.get('view') === '1') document.body.classList.add('view');
    bindEvents();
    render();
    bindLogo();

    // Окно приложения (WebView2): до прихода данных от Python показываем заставку
    // и не включаем демо-режим, чтобы не мелькали вымышленные данные.
    var host = isWebViewHost();
    if (host) {
      document.body.classList.remove('demo', 'view');
      document.body.classList.add('hosted');
      showSplash('Загружаем настройки…');
    }

    DKK.bridge.connect().then(function (transport) {
      if (transport) { startHosted(); return; }
      if (host) {
        // Хост ещё не готов: ждём событие pywebviewready, а если его не будет 15 с - включаем демо-режим.
        setTimeout(function () {
          if (DKK.bridge.kind) return;
          document.body.classList.remove('hosted');
          document.body.classList.add('demo');
          hideSplash();
          if (DKK.demo) applyResult(DKK.demo.handle('init', {}));
        }, 15000);
        return;
      }
      if (DKK.demo) {
        applyResult(DKK.demo.handle('init', {}));
        applyPreset(params.get('state'));
      }
      DKK.ready = true;
    });
    DKK.bridge.onHost(startHosted);
  }

  init();
})();
