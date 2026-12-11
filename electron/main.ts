/**
 * Главный процесс Electron: окна, IPC и бэкенд.
 * Порт legacy/app/main.py.
 */

import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { Backend, type BackendState, type Status } from './backend'
import { findSteamPath, isGameRunning } from './backend/steam'
import { Storage } from './backend/templates'
import { runInstaller } from './backend/updater'

const APP_NAME = 'Dota Key Keeper'
const VERSION = '1.2.0'
const REPO_URL = 'https://github.com/FluskDev/DotaKeyKeeper'

const WINDOW_WIDTH = 1150
const WINDOW_HEIGHT = 720
const SPLASH_WIDTH = 460
const SPLASH_HEIGHT = 280

const DEV_SERVER = process.env.VITE_DEV_SERVER_URL

let mainWindow: BrowserWindow | null = null
let splashWindow: BrowserWindow | null = null
let backend: Backend | null = null
let gameRunning = false
let pollTimer: NodeJS.Timeout | null = null

function dataDir(): string {
  return path.join(process.env.LOCALAPPDATA || os.homedir(), 'DotaKeyKeeper')
}

function rendererUrl(file: string): string {
  if (DEV_SERVER) {
    return `${DEV_SERVER}/${file}`
  }
  return `file://${path.join(__dirname, '..', 'dist', file)}`
}

function centered(width: number, height: number): { x: number; y: number } | undefined {
  const { screen } = require('electron') as typeof import('electron')
  const displays = screen.getAllDisplays()
  if (!displays.length) return undefined
  const biggest = displays.reduce((best, item) =>
    item.bounds.width * item.bounds.height > best.bounds.width * best.bounds.height ? item : best,
  )
  return {
    x: biggest.bounds.x + Math.round((biggest.bounds.width - width) / 2),
    y: biggest.bounds.y + Math.round((biggest.bounds.height - height) / 2),
  }
}

function pushState(state: BackendState): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('dkk:state', state)
  }
}

function pushStatus(status: Status): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('dkk:status', status)
  }
}

function createSplash(): void {
  splashWindow = new BrowserWindow({
    width: SPLASH_WIDTH,
    height: SPLASH_HEIGHT,
    frame: false,
    resizable: false,
    show: false,
    backgroundColor: '#101113',
    center: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  splashWindow.loadURL(rendererUrl('splash.html'))
  splashWindow.once('ready-to-show', () => splashWindow?.show())
  splashWindow.on('closed', () => {
    splashWindow = null
  })
}

function createMainWindow(): void {
  const position = centered(WINDOW_WIDTH, WINDOW_HEIGHT)
  mainWindow = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    minWidth: 960,
    minHeight: 540,
    show: false,
    backgroundColor: '#101113',
    title: APP_NAME,
    icon: path.join(__dirname, '..', 'build-electron', 'icon.ico'),
    ...(position ?? {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  mainWindow.loadURL(rendererUrl('index.html'))
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close()
    }
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function startPolling(): void {
  if (pollTimer) return
  gameRunning = isGameRunning()
  pollTimer = setInterval(() => {
    const running = isGameRunning()
    if (running === gameRunning) return
    gameRunning = running
    if (backend) pushState(backend.buildState())
  }, 2000)
}

function setupBackend(): void {
  const storage = new Storage(dataDir())
  storage.ensure()
  const settings = storage.loadSettings()
  const override = typeof settings.steam_path === 'string' ? settings.steam_path : null
  const steamPath = findSteamPath(override)

  backend = new Backend({
    storage,
    steamPath,
    version: VERSION,
    appName: APP_NAME,
    repoUrl: REPO_URL,
    gameCheck: isGameRunning,
    openFolder: (folder) => {
      void shell.openPath(folder)
    },
    applyUpdate: (installer) => {
      // Установщик дождётся выхода приложения и обновит его на месте.
      runInstaller(installer)
      setTimeout(() => app.quit(), 500)
    },
    dialogs: {
      async pickFolder() {
        const result = await dialog.showOpenDialog({
          title: 'Папка Steam',
          properties: ['openDirectory'],
        })
        return result.canceled ? null : result.filePaths[0]
      },
      async saveFile(suggested: string) {
        const result = await dialog.showSaveDialog({
          title: 'Сохранить шаблон',
          defaultPath: suggested,
          filters: [{ name: 'Шаблон Dota Key Keeper', extensions: ['zip'] }],
        })
        return result.canceled ? null : result.filePath
      },
      async openFile() {
        const result = await dialog.showOpenDialog({
          title: 'Открыть шаблон',
          properties: ['openFile'],
          filters: [{ name: 'Шаблон Dota Key Keeper', extensions: ['zip'] }],
        })
        return result.canceled ? null : result.filePaths[0]
      },
    },
  })
  backend.statusSink = pushStatus
}

function registerIpc(): void {
  ipcMain.handle('dkk:dispatch', async (_event, name: string, payload: Record<string, unknown>) => {
    if (!backend) throw new Error('Бэкенд не готов')
    const result = await backend.dispatch(String(name ?? ''), payload ?? {})
    return result
  })
  ipcMain.handle('dkk:open-logs', async () => {
    const folder = path.join(dataDir(), 'logs')
    fs.mkdirSync(folder, { recursive: true })
    await shell.openPath(folder)
    return folder
  })
}

app.whenReady().then(() => {
  // Меню Electron (File/Edit/View/Window/Help) приложению не нужно.
  Menu.setApplicationMenu(null)
  setupBackend()
  registerIpc()
  createMainWindow()
  createSplash()
  startPolling()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (pollTimer) clearInterval(pollTimer)
  if (process.platform !== 'darwin') app.quit()
})
