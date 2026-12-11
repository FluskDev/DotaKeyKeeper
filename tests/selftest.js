/**
 * Автопроверка собранного приложения: окно скрыто, наружу только вывод.
 * Запуск: npx electron tests/selftest.js
 */

const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('node:path')

const root = path.join(__dirname, '..')
const { Backend } = require(path.join(root, 'dist-electron', 'backend'))
const { findSteamPath, isGameRunning } = require(path.join(root, 'dist-electron', 'backend', 'steam'))
const { Storage } = require(path.join(root, 'dist-electron', 'backend', 'templates'))

const errors = []

app.whenReady().then(async () => {
  const timer = setTimeout(() => {
    console.log('ТАЙМАУТ: приложение не ответило')
    app.exit(2)
  }, 30000)

  try {
  const storage = new Storage(path.join(process.env.LOCALAPPDATA || '', 'DotaKeyKeeper'))
  storage.ensure()
  const settings = storage.loadSettings()
  const steamPath = findSteamPath(typeof settings.steam_path === 'string' ? settings.steam_path : null)

  const backend = new Backend({
    storage,
    steamPath,
    version: '1.2.0',
    appName: 'Dota Key Keeper',
    repoUrl: 'https://github.com/FluskDev/DotaKeyKeeper',
    gameCheck: isGameRunning,
    openFolder: () => {},
    applyUpdate: () => {},
    dialogs: null,
  })

  ipcMain.handle('dkk:dispatch', async (_event, name, payload) => {
    return backend.dispatch(String(name || ''), payload || {})
  })

  const win = new BrowserWindow({
    width: 1150,
    height: 720,
    show: false,
    backgroundColor: '#101113',
    webPreferences: {
      preload: path.join(root, 'dist-electron', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) errors.push(message)
  })
  win.webContents.on('render-process-gone', (_event, details) => {
    errors.push('render process gone: ' + JSON.stringify(details))
  })

  await win.loadFile(path.join(root, 'dist', 'index.html'))
  await new Promise((resolve) => setTimeout(resolve, 2500))

  const report = await win.webContents.executeJavaScript(`(async () => {
    const result = await window.dkk.dispatch('ui-ready', {});
    const state = result.state;
    // Сценарий пользователя: выбрали шаблон в списке - появилась полоса профиля.
    const rows = document.querySelectorAll('.tpl');
    if (rows.length > 1) {
      rows[1].click();
      await new Promise((r) => setTimeout(r, 900));
    }
    const rect = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) };
    };
    const profile = document.getElementById('profileLine');
    return {
      profileVisible: profile ? !profile.hidden && profile.textContent.length > 0 : false,
      topbar: rect('.topbar'),
      profile: rect('.profile'),
      tabs: rect('.tabs'),
      side: rect('.side'),
      panel: rect('.panel'),
      statusbar: rect('.statusbar'),
      innerH: window.innerHeight,
      hasBridge: typeof window.dkk === 'object',
      accounts: state.accounts.length,
      templates: state.templates.length,
      bindings: state.bindings.length,
      status: result.status && result.status.text,
      domTplRows: document.querySelectorAll('.tpl').length,
      tplMeta: Array.from(document.querySelectorAll('.tpl__meta')).map((el) => el.textContent.trim()),
      tplName: Array.from(document.querySelectorAll('.tpl__name')).map((el) => el.textContent.trim()),
      domTableRows: document.querySelectorAll('.tbl tbody tr').length,
      domStatus: (document.getElementById('statusText') || {}).textContent,
      domVersion: (document.getElementById('appVersion') || {}).textContent,
      domSteamPath: (document.getElementById('steamPath') || {}).textContent,
      domTabs: document.querySelectorAll('.tab').length,
      picker: (() => {
        const chev = document.querySelector('.picker__chev');
        const nick = document.querySelector('.picker__nick');
        const id = document.querySelector('.picker__id');
        const btn = document.querySelector('.picker__btn');
        const r = chev ? chev.getBoundingClientRect() : null;
        const nb = nick ? nick.getBoundingClientRect() : null;
        const ib = id ? id.getBoundingClientRect() : null;
        const bb = btn ? btn.getBoundingClientRect() : null;
        return {
          chevron: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null,
          nick: nick ? nick.textContent : null,
          id: id ? id.textContent : null,
          baselineDelta: nb && ib ? Math.round(Math.abs(nb.bottom - ib.bottom)) : null,
          nickCenterDelta: nb && bb ? Math.round(Math.abs((nb.top + nb.bottom) / 2 - (bb.top + bb.bottom) / 2)) : null,
          btnH: bb ? Math.round(bb.height) : null
        };
      })(),
      footerRect: (() => { const el = document.querySelector('.statusbar'); if (!el) return null;
        const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }; })(),
      panelRect: (() => { const el = document.querySelector('.panel'); if (!el) return null;
        const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), scrollH: el.scrollHeight }; })(),
      innerH: window.innerHeight,
    };
  })()`)

  console.log(JSON.stringify(report, null, 1))

  const splash = new BrowserWindow({ width: 460, height: 280, show: false })
  await splash.loadFile(path.join(root, 'dist', 'splash.html'))
  await new Promise((resolve) => setTimeout(resolve, 800))
  const splashReport = await splash.webContents.executeJavaScript(`({
    title: document.querySelector('.sw__title') ? document.querySelector('.sw__title').textContent : null,
    sub: document.querySelector('.sw__sub') ? document.querySelector('.sw__sub').textContent : null,
    dots: document.querySelectorAll('.sw__dots i').length,
    bodyBg: getComputedStyle(document.body).backgroundColor
  })`)
  console.log('заставка:', JSON.stringify(splashReport))
  splash.destroy()

  console.log('ошибки консоли:', errors.length ? errors : 'нет')
  clearTimeout(timer)
  app.exit(errors.length ? 1 : 0)
  } catch (error) {
    console.log('ОШИБКА ТЕСТА:', error && error.stack ? error.stack : error)
    console.log('ошибки консоли:', errors.length ? errors : 'нет')
    clearTimeout(timer)
    app.exit(3)
  }
})
