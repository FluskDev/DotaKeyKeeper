/**
 * Поиск Steam, аккаунтов Dota 2 и проверка, запущена ли игра.
 * Порт legacy/app/steam.py.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { parseBytes, VdfError, type VdfDict } from './vdf'

export const DOTA_APPID = '570'
export const STEAMID64_BASE = 76561197960265728
export const KEYS_FILE = 'remote/cfg/dotakeys_personal.lst'
export const GAME_PROCESS = 'dota2.exe'

export interface SteamAccount {
  id3: string
  persona: string
  accountName: string
  path: string
  hasKeys: boolean
  isActive: boolean
}

/** Читает значение из реестра Windows. */
function regValue(root: 'HKCU' | 'HKLM', subkey: string, name: string): string | null {
  try {
    const out = execFileSync('reg.exe', ['query', `${root}\\${subkey}`, '/v', name], {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const match = out.match(/^\s+\S+\s+REG_(\w+)\s+(.*)$/m)
    if (!match) return null
    const [, type, raw] = match
    const value = raw.trim()
    if (!value) return null
    // DWORD печатается шестнадцатеричным числом.
    if (type === 'DWORD') {
      const parsed = parseInt(value, 16)
      return Number.isFinite(parsed) ? String(parsed) : null
    }
    return value
  } catch {
    return null
  }
}

export function findSteamPath(override?: string | null): string | null {
  const candidates: string[] = []
  if (override) {
    candidates.push(override)
  } else {
    candidates.push(regValue('HKCU', 'Software\\Valve\\Steam', 'SteamPath') ?? '')
    candidates.push(regValue('HKLM', 'SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath') ?? '')
    candidates.push(regValue('HKLM', 'SOFTWARE\\Valve\\Steam', 'InstallPath') ?? '')
    candidates.push('C:\\Program Files (x86)\\Steam')
  }

  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      if (fs.statSync(path.join(candidate, 'userdata')).isDirectory()) {
        return candidate
      }
    } catch {
      // нет такого каталога - пробуем следующий кандидат
    }
  }
  return null
}

/** id3 -> {login, nick} из config/loginusers.vdf. */
export function readLoginUsers(steamPath: string): Map<string, { login: string; persona: string }> {
  const result = new Map<string, { login: string; persona: string }>()
  const file = path.join(steamPath, 'config', 'loginusers.vdf')
  let parsed: VdfDict
  try {
    parsed = parseBytes(fs.readFileSync(file))
  } catch {
    return result
  }
  const users = parsed.users
  if (typeof users !== 'object' || users === null || Array.isArray(users)) {
    return result
  }
  for (const [steamId64, info] of Object.entries(users)) {
    if (typeof info !== 'object' || info === null || Array.isArray(info)) continue
    const fields = info as Record<string, unknown>
    // SteamID64 не помещается в Number без потери точности - считаем в BigInt.
    let id3: string
    try {
      id3 = (BigInt(steamId64) - BigInt(STEAMID64_BASE)).toString()
    } catch {
      continue
    }
    result.set(id3, {
      login: typeof fields.AccountName === 'string' ? fields.AccountName : '',
      persona: typeof fields.PersonaName === 'string' ? fields.PersonaName : '',
    })
  }
  return result
}

export function activeUserId3(): string | null {
  return regValue('HKCU', 'Software\\Valve\\Steam\\ActiveProcess', 'ActiveUser')
}

export function isGameRunning(): boolean {
  try {
    const out = execFileSync('tasklist.exe', ['/FI', `IMAGENAME eq ${GAME_PROCESS}`, '/NH'], {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return out.toLowerCase().includes(GAME_PROCESS)
  } catch {
    return false
  }
}

export function listAccounts(steamPath: string): SteamAccount[] {
  const userdata = path.join(steamPath, 'userdata')
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(userdata, { withFileTypes: true })
  } catch {
    return []
  }
  const users = readLoginUsers(steamPath)
  const active = activeUserId3()
  const accounts: SteamAccount[] = []

  for (const entry of entries) {
    if (!entry.isDirectory() || !/^\d+$/.test(entry.name)) continue
    const appDir = path.join(userdata, entry.name, DOTA_APPID)
    if (!isDirectory(appDir)) continue
    const known = users.get(entry.name)
    accounts.push({
      id3: entry.name,
      persona: known?.persona ?? '',
      accountName: known?.login ?? '',
      path: appDir,
      hasKeys: isFile(path.join(appDir, KEYS_FILE)),
      isActive: entry.name === active,
    })
  }

  accounts.sort((a, b) => {
    const activeDiff = Number(b.isActive) - Number(a.isActive)
    if (activeDiff !== 0) return activeDiff
    return mtimeOf(path.join(b.path, KEYS_FILE)) - mtimeOf(path.join(a.path, KEYS_FILE))
  })
  return accounts
}

function isDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory()
  } catch {
    return false
  }
}

function isFile(target: string): boolean {
  try {
    return fs.statSync(target).isFile()
  } catch {
    return false
  }
}

function mtimeOf(target: string): number {
  try {
    return fs.statSync(target).mtimeMs
  } catch {
    return 0
  }
}

export { VdfError }
