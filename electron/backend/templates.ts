/**
 * Шаблоны настроек: сохранение, применение, бэкапы, экспорт/импорт.
 * Порт legacy/app/templates.py.
 */

import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import AdmZip from 'adm-zip'

import type { SteamAccount } from './steam'
import { parseBytes, VdfError, type VdfDict } from './vdf'

export const FORMAT_VERSION = 1
export const MAX_BACKUPS_PER_ACCOUNT = 20
export const MANIFEST_NAME = 'manifest.json'
export const FILES_DIR = 'files'

export class TemplateError extends Error {}
export class GameRunningError extends TemplateError {}

export interface Entry {
  category: string
  targets: string[]
  readOrder: number[]
}

function entry(category: string, targets: string[], readOrder: number[] = [0]): Entry {
  return { category, targets, readOrder }
}

/**
 * Для user_keys и user_convars локальная копия - рабочая (её игра пишет при выходе),
 * поэтому читаем её первой, а при применении синхронизируем все три файла.
 */
export const ENTRIES: Entry[] = [
  entry('keys', ['remote/cfg/dotakeys_personal.lst']),
  entry(
    'keys',
    [
      'remote/user_keys.vcfg',
      'local/cfg/user_keys_0_slot0.vcfg',
      'local/cfg/user_keys_0_slot0.vcfg_lastclouded',
    ],
    [1, 0, 2],
  ),
  entry(
    'gameplay',
    [
      'remote/user_convars.vcfg',
      'local/cfg/user_convars_0_slot0.vcfg',
      'local/cfg/user_convars_0_slot0.vcfg_lastclouded',
    ],
    [1, 0, 2],
  ),
  entry('video', ['local/cfg/video.txt']),
  entry('guides', ['remote/cfg/herobuilds.cfg']),
  entry('guides', ['remote/scripts/control_groups.txt']),
  entry('legacy', ['remote/cfg/config.cfg']),
]

export const CATEGORY_LABELS: Record<string, string> = {
  keys: 'Кнопки',
  gameplay: 'Игровые настройки',
  video: 'Видео',
  guides: 'Гайды и группы',
  legacy: 'Старый config.cfg',
}

export const ENTRY_BY_PATH: Record<string, Entry> = {}
for (const item of ENTRIES) {
  ENTRY_BY_PATH[item.targets[0]] = item
}

export const KEYS_ENTRY_PATH = 'remote/cfg/dotakeys_personal.lst'

export interface TemplateEntryInfo {
  category: string
  path: string
  size: number
  sha256: string
}

export interface Template {
  id: string
  name: string
  accountId3: string
  persona: string
  created: string
  updated: string
  appliedTemplate: string
  entries: TemplateEntryInfo[]
  videoDevice: { vendor: string; device: string } | null
  root: string
}

export function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function writeAtomic(target: string, data: Buffer): void {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const tmp = path.join(path.dirname(target), `${path.basename(target)}.dkk-tmp`)
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, target)
}

function cleanName(name: string): string {
  const cleaned = name.split(/\s+/).join(' ').slice(0, 60)
  return cleaned || 'Шаблон'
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

export function readAccountEntry(accountDir: string, item: Entry): Buffer | null {
  for (const index of item.readOrder) {
    const candidate = path.join(accountDir, ...item.targets[index].split('/'))
    if (isFile(candidate)) {
      return fs.readFileSync(candidate)
    }
  }
  return null
}

export function readAccountPath(accountDir: string, relative: string): Buffer | null {
  const item = ENTRY_BY_PATH[relative]
  if (!item) return null
  return readAccountEntry(accountDir, item)
}

export function readVideoDevice(data: Buffer): { vendor: string; device: string } | null {
  let parsed: VdfDict
  try {
    parsed = parseBytes(data)
  } catch (error) {
    if (error instanceof VdfError) return null
    throw error
  }
  const video = parsed['video.cfg']
  if (typeof video !== 'object' || video === null || Array.isArray(video)) return null
  const vendor = (video as Record<string, unknown>).VendorID
  const device = (video as Record<string, unknown>).DeviceID
  if (typeof vendor !== 'string' || typeof device !== 'string') return null
  return { vendor, device }
}

export function formatStamp(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function changedCategories(account: SteamAccount, template: Template): string[] {
  const changed: string[] = []
  for (const info of template.entries) {
    const item = ENTRY_BY_PATH[info.path]
    if (!item || changed.includes(info.category)) continue
    const data = readAccountEntry(account.path, item)
    if (!data || sha256(data) !== info.sha256) {
      changed.push(info.category)
    }
  }
  return changed
}

export function templateCategories(template: Template): string[] {
  const seen: string[] = []
  for (const info of template.entries) {
    if (!seen.includes(info.category)) seen.push(info.category)
  }
  return seen
}

export function readTemplateEntry(template: Template, relative: string): Buffer {
  return fs.readFileSync(path.join(template.root, FILES_DIR, ...relative.split('/')))
}

export function loadTemplate(root: string): Template | null {
  const manifestFile = path.join(root, MANIFEST_NAME)
  if (!isFile(manifestFile)) return null
  let manifest: Record<string, unknown>
  try {
    manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
  } catch {
    return null
  }
  const entries = manifest.entries
  if (manifest.format !== FORMAT_VERSION || !Array.isArray(entries)) return null
  return {
    id: String(manifest.id ?? path.basename(root)),
    name: String(manifest.name ?? path.basename(root)),
    accountId3: String(manifest.account_id3 ?? ''),
    persona: String(manifest.persona ?? ''),
    created: String(manifest.created ?? ''),
    updated: String(manifest.updated ?? ''),
    appliedTemplate: String(manifest.applied_template ?? ''),
    entries: entries as TemplateEntryInfo[],
    videoDevice: (manifest.video_device as Template['videoDevice']) ?? null,
    root,
  }
}

function buildManifest(
  templateId: string,
  name: string,
  accountId3: string,
  persona: string,
  captured: Array<[Entry, Buffer]>,
): Record<string, unknown> {
  const entries = captured.map(([item, data]) => ({
    category: item.category,
    path: item.targets[0],
    size: data.length,
    sha256: sha256(data),
  }))
  let videoDevice: { vendor: string; device: string } | null = null
  for (const [item, data] of captured) {
    if (item.category === 'video') {
      videoDevice = readVideoDevice(data)
    }
  }
  return {
    format: FORMAT_VERSION,
    id: templateId,
    name: cleanName(name),
    account_id3: accountId3,
    persona,
    created: new Date().toISOString(),
    entries,
    video_device: videoDevice,
  }
}

export function readAccountEntries(accountDir: string): Array<[Entry, Buffer]> {
  const captured: Array<[Entry, Buffer]> = []
  for (const item of ENTRIES) {
    const data = readAccountEntry(accountDir, item)
    if (data) captured.push([item, data])
  }
  return captured
}

function writeTemplateDir(root: string, manifest: Record<string, unknown>, captured: Array<[Entry, Buffer]>): void {
  fs.mkdirSync(root, { recursive: true })
  for (const [item, data] of captured) {
    writeAtomic(path.join(root, FILES_DIR, ...item.targets[0].split('/')), data)
  }
  fs.writeFileSync(path.join(root, MANIFEST_NAME), JSON.stringify(manifest, null, 2), 'utf8')
}

export class Storage {
  readonly root: string
  readonly templatesDir: string
  readonly backupsDir: string
  readonly settingsFile: string

  constructor(root: string) {
    this.root = root
    this.templatesDir = path.join(root, 'templates')
    this.backupsDir = path.join(root, 'backups')
    this.settingsFile = path.join(root, 'settings.json')
  }

  ensure(): void {
    fs.mkdirSync(this.templatesDir, { recursive: true })
    fs.mkdirSync(this.backupsDir, { recursive: true })
  }

  loadSettings(): Record<string, unknown> {
    try {
      const data = JSON.parse(fs.readFileSync(this.settingsFile, 'utf8'))
      return typeof data === 'object' && data !== null && !Array.isArray(data) ? data : {}
    } catch {
      return {}
    }
  }

  saveSettings(settings: Record<string, unknown>): void {
    this.ensure()
    fs.writeFileSync(this.settingsFile, JSON.stringify(settings, null, 2), 'utf8')
  }

  listTemplates(): Template[] {
    if (!isDirectory(this.templatesDir)) return []
    const found: Template[] = []
    for (const name of fs.readdirSync(this.templatesDir)) {
      const root = path.join(this.templatesDir, name)
      if (!isDirectory(root)) continue
      const template = loadTemplate(root)
      if (template) found.push(template)
    }
    found.sort((a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0))
    return found
  }

  saveTemplate(account: SteamAccount, name: string): Template {
    const captured = readAccountEntries(account.path)
    if (!captured.some(([item]) => item.targets[0] === KEYS_ENTRY_PATH)) {
      throw new TemplateError('В аккаунте не найден файл раскладки dotakeys_personal.lst')
    }
    this.ensure()
    const templateId = randomUUID().replace(/-/g, '')
    const root = path.join(this.templatesDir, templateId)
    const manifest = buildManifest(templateId, name, account.id3, account.persona, captured)
    writeTemplateDir(root, manifest, captured)
    const template = loadTemplate(root)
    if (!template) throw new TemplateError('Не удалось сохранить шаблон')
    return template
  }

  /** Перезаписывает шаблон текущими настройками аккаунта, сохраняя имя и id. */
  overwrite(template: Template, account: SteamAccount): Template {
    const captured = readAccountEntries(account.path)
    if (!captured.some(([item]) => item.targets[0] === KEYS_ENTRY_PATH)) {
      throw new TemplateError('В аккаунте не найден файл раскладки dotakeys_personal.lst')
    }
    const manifest = buildManifest(template.id, template.name, account.id3, account.persona, captured)
    manifest.created = template.created
    manifest.updated = new Date().toISOString()
    fs.rmSync(path.join(template.root, FILES_DIR), { recursive: true, force: true })
    writeTemplateDir(template.root, manifest, captured)
    const updated = loadTemplate(template.root)
    if (!updated) throw new TemplateError('Не удалось перезаписать шаблон')
    return updated
  }

  mainTemplateId(accountId3: string): string | null {
    const mainTemplates = this.loadSettings().main_templates as Record<string, string> | undefined
    const mainId = mainTemplates?.[accountId3]
    return mainId ? String(mainId) : null
  }

  mainTemplate(accountId3: string): Template | null {
    const mainId = this.mainTemplateId(accountId3)
    if (!mainId) return null
    for (const template of this.listTemplates()) {
      if (template.id !== mainId) continue
      // Шаблон должен принадлежать этому же аккаунту, иначе сравнение бессмысленно.
      if (template.accountId3 && template.accountId3 !== accountId3) return null
      return template
    }
    return null
  }

  setMain(template: Template | null, accountId3: string): void {
    const settings = this.loadSettings()
    const mainTemplates = (settings.main_templates as Record<string, string>) ?? {}
    settings.main_templates = mainTemplates
    if (!template) {
      delete mainTemplates[accountId3]
    } else {
      if (template.accountId3 && template.accountId3 !== accountId3) {
        throw new TemplateError(
          'Этот шаблон сохранён с другого аккаунта. Основным можно сделать только шаблон своего аккаунта.',
        )
      }
      mainTemplates[accountId3] = template.id
    }
    this.saveSettings(settings)
  }

  rename(template: Template, name: string): Template {
    const manifestFile = path.join(template.root, MANIFEST_NAME)
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
    manifest.name = cleanName(name)
    fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2), 'utf8')
    const updated = loadTemplate(template.root)
    if (!updated) throw new TemplateError('Не удалось переименовать шаблон')
    return updated
  }

  delete(template: Template): void {
    const mainTemplates = (this.loadSettings().main_templates as Record<string, string>) ?? {}
    for (const [accountId3, mainId] of Object.entries(mainTemplates)) {
      if (mainId === template.id) {
        this.setMain(null, accountId3)
      }
    }
    fs.rmSync(template.root, { recursive: true, force: true })
  }

  backup(account: SteamAccount, appliedTemplate?: string | null): string {
    const captured = readAccountEntries(account.path)
    this.ensure()
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
    const backupId = `${stamp}_${account.id3}_${randomUUID().replace(/-/g, '').slice(0, 6)}`
    const root = path.join(this.backupsDir, backupId)
    const manifest = buildManifest(backupId, 'Авто-бэкап', account.id3, account.persona, captured)
    if (appliedTemplate) manifest.applied_template = appliedTemplate
    writeTemplateDir(root, manifest, captured)
    this.pruneBackups(account.id3)
    return root
  }

  listBackups(accountId3?: string | null): Template[] {
    if (!isDirectory(this.backupsDir)) return []
    const found: Template[] = []
    for (const name of fs.readdirSync(this.backupsDir)) {
      const root = path.join(this.backupsDir, name)
      if (!isDirectory(root)) continue
      const template = loadTemplate(root)
      if (template) found.push(template)
    }
    const filtered = accountId3 ? found.filter((item) => item.accountId3 === accountId3) : found
    filtered.sort((a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0))
    return filtered
  }

  private pruneBackups(accountId3: string): void {
    const extra = this.listBackups(accountId3).slice(MAX_BACKUPS_PER_ACCOUNT)
    for (const backup of extra) {
      fs.rmSync(backup.root, { recursive: true, force: true })
    }
  }

  apply(
    template: Template,
    account: SteamAccount,
    categories: string[],
    gameCheck?: () => boolean,
  ): string[] {
    if (gameCheck?.()) {
      throw new GameRunningError('Игра запущена. Закройте Dota 2 и повторите.')
    }
    const selected = template.entries.filter((info) => categories.includes(info.category))
    if (!selected.length) {
      throw new TemplateError('Не выбрано ни одной категории')
    }
    this.backup(account, template.name)
    const written: string[] = []
    for (const info of selected) {
      const item = ENTRY_BY_PATH[info.path]
      if (!item) continue
      const data = readTemplateEntry(template, info.path)
      for (const relative of item.targets) {
        const target = path.join(account.path, ...relative.split('/'))
        writeAtomic(target, data)
        written.push(target)
      }
    }
    return written
  }

  /**
   * Возвращает настройки из бэкапа и удаляет его: точка возврата считается использованной.
   */
  restoreBackup(backup: Template, account: SteamAccount, gameCheck?: () => boolean): string[] {
    if (gameCheck?.()) {
      throw new GameRunningError('Игра запущена. Закройте Dota 2 и повторите.')
    }
    const written: string[] = []
    for (const info of backup.entries) {
      const item = ENTRY_BY_PATH[info.path]
      if (!item) continue
      const data = readTemplateEntry(backup, info.path)
      for (const relative of item.targets) {
        const target = path.join(account.path, ...relative.split('/'))
        writeAtomic(target, data)
        written.push(target)
      }
    }
    fs.rmSync(backup.root, { recursive: true, force: true })
    return written
  }

  exportTemplate(template: Template, destination: string): void {
    const archive = new AdmZip()
    archive.addFile(MANIFEST_NAME, fs.readFileSync(path.join(template.root, MANIFEST_NAME)))
    const filesRoot = path.join(template.root, FILES_DIR)
    for (const relative of walkFiles(filesRoot).sort()) {
      const name = `${FILES_DIR}/${relative.split(path.sep).join('/')}`
      archive.addFile(name, fs.readFileSync(path.join(filesRoot, relative)))
    }
    archive.writeZip(destination)
  }

  importTemplate(source: string): Template {
    let manifest: Record<string, unknown>
    let captured: Array<[Entry, Buffer]>
    try {
      const archive = new AdmZip(source)
      manifest = JSON.parse(archive.readAsText(MANIFEST_NAME))
      if (manifest.format !== FORMAT_VERSION) {
        throw new TemplateError('Неподдерживаемый формат шаблона')
      }
      captured = []
      for (const raw of (manifest.entries as Array<Record<string, unknown>>) ?? []) {
        const relative = String(raw.path ?? '')
        const item = ENTRY_BY_PATH[relative]
        if (!item) {
          throw new TemplateError(`Неизвестный файл в шаблоне: ${relative}`)
        }
        const entryName = `${FILES_DIR}/${relative}`
        const data = archive.getEntry(entryName)
        if (!data) {
          throw new TemplateError(`В архиве нет файла ${relative}`)
        }
        const buffer = data.getData()
        if (sha256(buffer) !== raw.sha256) {
          throw new TemplateError(`Файл ${relative} повреждён`)
        }
        captured.push([item, buffer])
      }
    } catch (error) {
      if (error instanceof TemplateError) throw error
      throw new TemplateError('Файл не является шаблоном Dota Key Keeper')
    }

    if (!captured.length) {
      throw new TemplateError('В шаблоне нет файлов')
    }
    this.ensure()
    const templateId = randomUUID().replace(/-/g, '')
    const root = path.join(this.templatesDir, templateId)
    const newManifest = buildManifest(
      templateId,
      String(manifest.name ?? ''),
      String(manifest.account_id3 ?? ''),
      String(manifest.persona ?? ''),
      captured,
    )
    writeTemplateDir(root, newManifest, captured)
    const template = loadTemplate(root)
    if (!template) throw new TemplateError('Не удалось импортировать шаблон')
    return template
  }
}

function walkFiles(root: string, prefix = ''): string[] {
  const result: string[] = []
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return result
  }
  for (const entry of entries) {
    const relative = prefix ? `${prefix}${path.sep}${entry.name}` : entry.name
    if (entry.isDirectory()) {
      result.push(...walkFiles(path.join(root, entry.name), relative))
    } else if (entry.isFile()) {
      result.push(relative)
    }
  }
  return result
}
