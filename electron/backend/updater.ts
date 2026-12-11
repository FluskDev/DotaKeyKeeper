/**
 * Проверка обновлений и самообновление приложения.
 * Порт legacy/app/updater.py.
 */

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const TIMEOUT = 20
export const USER_AGENT = 'DotaKeyKeeper'
export const REPO = 'FluskDev/DotaKeyKeeper'
export const REPO_URL = `https://github.com/${REPO}`
export const API_LATEST = `https://api.github.com/repos/${REPO}/releases/latest`
export const RELEASES_LATEST = `https://github.com/${REPO}/releases/latest`
export const ASSETS_URL = `https://github.com/${REPO}/releases/expanded_assets/{tag}`

export class UpdateError extends Error {}

export interface UpdateInfo {
  version: string
  tag: string
  url: string
  notes: string
  assetName: string
  assetUrl: string
  size: number
}

export function sizeDisplay(size: number): string {
  return `${(size / (1024 * 1024)).toFixed(1)} МБ`
}

/** 'v1.2.3' -> [1, 2, 3]. Нечисловые куски отбрасываются. */
export function parseVersion(text: string): number[] {
  const numbers = (text ?? '').match(/\d+/g) ?? []
  const parsed = numbers.slice(0, 4).map((item) => Number(item))
  return parsed.length ? parsed : [0]
}

export function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest)
  const b = parseVersion(current)
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const left = a[i] ?? 0
    const right = b[i] ?? 0
    if (left !== right) return left > right
  }
  return false
}

async function requestJson(url: string, timeout = TIMEOUT): Promise<Record<string, unknown>> {
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(timeout * 1000),
    })
    if (!response.ok) {
      throw new UpdateError(`GitHub вернул ошибку ${response.status}`)
    }
    return (await response.json()) as Record<string, unknown>
  } catch (error) {
    if (error instanceof UpdateError) throw error
    throw new UpdateError(`Не удалось получить данные о релизе: ${(error as Error).message}`)
  }
}

async function requestText(url: string, timeout = TIMEOUT): Promise<[string, string]> {
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeout * 1000),
    })
    if (!response.ok) {
      throw new UpdateError(`GitHub вернул ошибку ${response.status}`)
    }
    return [await response.text(), response.url]
  } catch (error) {
    if (error instanceof UpdateError) throw error
    throw new UpdateError(`Нет связи с GitHub: ${(error as Error).message}`)
  }
}

/** Резервный путь: страницы GitHub не подвержены лимиту API (60 запросов в час). */
async function releaseViaHtml(): Promise<Record<string, unknown>> {
  const [, finalUrl] = await requestText(RELEASES_LATEST)
  const match = finalUrl.match(/\/releases\/tag\/(.+)$/)
  if (!match) {
    throw new UpdateError('Не удалось определить номер версии релиза')
  }
  const tag = match[1]

  const [html] = await requestText(ASSETS_URL.replace('{tag}', tag))
  const assetMatch = html.match(/href="([^"]*\.exe)"/)
  if (!assetMatch) {
    throw new UpdateError('В релизе нет файла .exe')
  }
  const assetPath = assetMatch[1]
  const assetUrl = assetPath.startsWith('http') ? assetPath : `https://github.com${assetPath}`

  return {
    tag_name: tag,
    html_url: `${REPO_URL}/releases/tag/${tag}`,
    body: '',
    assets: [
      {
        name: assetPath.split('/').pop() ?? 'DotaKeyKeeper.exe',
        browser_download_url: assetUrl,
        size: 0,
      },
    ],
  }
}

export async function fetchRelease(timeout = TIMEOUT): Promise<Record<string, unknown>> {
  try {
    return await requestJson(API_LATEST, timeout)
  } catch {
    // API может отдать 403 из-за лимита - тогда идём через страницы.
    return releaseViaHtml()
  }
}

export async function checkForUpdates(current: string, timeout = TIMEOUT): Promise<UpdateInfo | null> {
  const release = await fetchRelease(timeout)
  const tag = String(release.tag_name ?? '')
  if (!tag) {
    throw new UpdateError('Релиз не содержит номера версии')
  }

  const assets = (release.assets as Array<Record<string, unknown>>) ?? []
  const exeAssets = assets.filter((item) => String(item.name ?? '').toLowerCase().endsWith('.exe'))
  // Установщик важнее portable-сборки: он сам обновляет уже установленное приложение.
  const exeAsset =
    exeAssets.find((item) => !String(item.name ?? '').toLowerCase().includes('portable')) ?? exeAssets[0]
  if (!exeAsset) {
    throw new UpdateError('В релизе нет файла .exe')
  }

  const version = tag.replace(/^[vV]/, '')
  if (!isNewer(version, current)) {
    return null
  }

  return {
    version,
    tag,
    url: String(release.html_url ?? REPO_URL),
    notes: String(release.body ?? ''),
    assetName: String(exeAsset.name),
    assetUrl: String(exeAsset.browser_download_url),
    size: Number(exeAsset.size ?? 0),
  }
}

/** Скачивает .exe новой версии в destination. */
export async function downloadUpdate(
  info: UpdateInfo,
  destination: string,
  progress?: (done: number, total: number) => void,
  timeout = 300,
): Promise<string> {
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  const response = await fetch(info.assetUrl, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(timeout * 1000),
  })
  if (!response.ok) {
    throw new UpdateError(`Не удалось скачать обновление: HTTP ${response.status}`)
  }
  const total = Number(response.headers.get('content-length') ?? info.size ?? 0)
  const temporary = `${destination}.part`
  const handle = fs.openSync(temporary, 'w')
  let done = 0
  try {
    if (response.body) {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        fs.writeSync(handle, chunk)
        done += chunk.length
        progress?.(done, total)
      }
    }
  } finally {
    fs.closeSync(handle)
  }
  fs.renameSync(temporary, destination)
  return destination
}

/**
 * Запускает скачанный установщик: он дождётся выхода приложения и обновит его.
 * Electron-приложение состоит из множества файлов, поэтому заменить только
 * exe нельзя - обновление делает установщик.
 */
export function runInstaller(installer: string): void {
  spawn(installer, ['--updated', '--force-run'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  }).unref()
}

export function downloadToTemp(
  info: UpdateInfo,
  progress?: (done: number, total: number) => void,
): Promise<string> {
  const directory = path.join(os.tmpdir(), 'DotaKeyKeeper', 'update')
  fs.rmSync(directory, { recursive: true, force: true })
  fs.mkdirSync(directory, { recursive: true })
  return downloadUpdate(info, path.join(directory, info.assetName), progress)
}
