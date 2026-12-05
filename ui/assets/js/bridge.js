/* assets/js/bridge.js */
/* Мост JS ↔ Python.
   Наружу отдаёт DKK.bridge.send(name, payload) → Promise с ответом.
   Внутрь Python вызывает DKK.receive(msg) или DKK.setState(state) / DKK.setStatus(status). */
(function () {
  'use strict';
  var DKK = (window.DKK = window.DKK || {});

  function pickTransport() {
    // 1. Свой транспорт от хоста: window.DKK_HOST = { send: function (jsonString) { … } }
    if (window.DKK_HOST && typeof window.DKK_HOST.send === 'function') {
      return {
        kind: 'custom',
        send: function (m) { return window.DKK_HOST.send(JSON.stringify(m)); }
      };
    }
    // 2. pywebview: Python-класс с методом dispatch(json) → строка JSON или None
    if (window.pywebview && window.pywebview.api && typeof window.pywebview.api.dispatch === 'function') {
      return {
        kind: 'pywebview',
        send: function (m) { return window.pywebview.api.dispatch(JSON.stringify(m)); }
      };
    }
    // 3. Сырой WebView2 (window.chrome.webview.postMessage) намеренно не используется:
    //    pywebview внедряет window.pywebview только после загрузки страницы, и ранний выбор
    //    этого транспорта отправлял бы сообщения в неверном формате. Хост на чистом WebView2
    //    должен объявить свой транспорт через window.DKK_HOST.
    return null;
  }

  function parse(res) {
    if (typeof res === 'string') {
      try { return JSON.parse(res); } catch (e) { return null; }
    }
    return res || null;
  }

  var transport = null;

  if (window.chrome && window.chrome.webview && window.chrome.webview.addEventListener) {
    window.chrome.webview.addEventListener('message', function (e) { DKK.receive(e.data); });
  }

  DKK.bridge = {
    get kind() { return transport ? transport.kind : null; },

    // Ждём хост не дольше 0,4 с. Если его нет — включается демо-режим, а хост, появившийся
    // позже (pywebview создаёт api уже после загрузки страницы), подхватывается через onHost.
    connect: function () {
      return new Promise(function (resolve) {
        var t = pickTransport();
        if (t) { transport = t; resolve(t); return; }
        var limit = window.pywebview ? 10000 : 400;
        var t0 = Date.now();
        (function poll() {
          var t = pickTransport();
          if (t) { transport = t; resolve(t); return; }
          if (Date.now() - t0 > limit) { resolve(null); return; }
          setTimeout(poll, 50);
        })();
      });
    },

    onHost: function (cb) {
      window.addEventListener('pywebviewready', function () {
        var t = pickTransport();
        if (t && !transport) { transport = t; cb(t); }
      });
    },

    send: function (name, payload) {
      if (!transport) return Promise.reject(new Error('нет связи с Python'));
      return Promise.resolve(transport.send({ type: 'action', name: name, payload: payload || {} })).then(parse);
    }
  };
})();
