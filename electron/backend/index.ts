/**
 * Бэкенд приложения: собирает состояние и обрабатывает действия.
 * Порт legacy/app/webui.py.
 */

import fs from 'node:fs'
import path from 'node:path'

import {
  buildRows,
  diffRows,
  EMPTY,
  GROUP_ENGINE,
  GROUP_HEROES,
  GROUP_ITEMS,
  type DiffRow,
  type KeyRow,
} from './keysview'
import {
  listAccounts,
  type SteamAccount,
} from './steam'
import {
  CATEGORY_LABELS,
  changedCategories,
  ENTRY_BY_PATH,
  ENTRIES,
  GameRunningError,
  readAccountEntries,
  readTemplateEntry,
  Storage,
  Template,
  TemplateError,
  type Entry,
} from './templates'
import { checkForUpdates, downloadToTemp, fetchRelease, sizeDisplay } from './updater'
import { parseBytes, VdfError, type VdfDict } from './vdf'

export const KEYS_REL = 'remote/cfg/dotakeys_personal.lst'
export const ENGINE_REL = 'remote/user_keys.vcfg'
export const VIDEO_REL = 'local/cfg/video.txt'

/**
 * Файлы раскладки: без них раздел "Раскладка" пуст. Остальные категории
 * можно потерять без последствий - их состав виден в разделе "Состав".
 */
export const ESSENTIAL_PATHS = [KEYS_REL, ENGINE_REL]

export const TO_UI_CATEGORY: Record<string, string> = {
  keys: 'keys',
  gameplay: 'game',
  video: 'video',
  guides: 'guides',
  legacy: 'legacy',
}

export const FROM_UI_CATEGORY: Record<string, string> = Object.fromEntries(
  Object.entries(TO_UI_CATEGORY).map(([key, value]) => [value, key]),
)

export const GROUP_ORDER = ['Герой', 'Предметы', 'Курьер', 'Магазин', 'Камера', 'Чат', 'Интерфейс', 'Управление']

const MODE_LABELS: Record<string, string> = {
  '': 'Обычный',
  '0': 'Обычный',
  '1': 'Быстрое применение',
  '2': 'Быстрое с индикатором',
}

const PREFIX_GROUPS: Array<[string, string]> = [
  ['Chat', 'Чат'],
  ['Courier', 'Курьер'],
  ['Inventory', 'Предметы'],
  ['Shop', 'Магазин'],
  ['Purchase', 'Магазин'],
  ['GrabStash', 'Магазин'],
  ['Camera', 'Камера'],
  ['OverlayMap', 'Камера'],
  ['Spectator', 'Интерфейс'],
  ['Scoreboard', 'Интерфейс'],
  ['Screenshot', 'Интерфейс'],
  ['Console', 'Интерфейс'],
  ['CombatLog', 'Интерфейс'],
  ['InspectHero', 'Интерфейс'],
  ['DeathSummary', 'Интерфейс'],
  ['RecentEvent', 'Интерфейс'],
  ['Ability', 'Герой'],
  ['Learn', 'Герой'],
  ['Talent', 'Герой'],
  ['NeutralItem', 'Герой'],
  ['Hero', 'Герой'],
  ['SelectAll', 'Герой'],
  ['UseActionItem', 'Герой'],
  ['ControlGroup', 'Управление'],
  ['Pause', 'Управление'],
  ['Activate', 'Управление'],
  ['Escape', 'Управление'],
]

export interface Status {
  kind: 'ok' | 'info' | 'warn' | 'err'
  text: string
}

export interface Binding {
  key: string
  mod: string
  mode: string
}

export interface BackendState {
  steamPath: string | null
  accounts: Array<{ id: string; nick: string; active: boolean }>
  selectedAccountId: string | null
  game: { running: boolean }
  templates: Array<{
    id: string
    name: string
    accountId: string
    accountNick: string
    created: string
    updated: string | null
    files: number
    size: number
    videoForeign: boolean
    videoInfo: { saved: string; local: string } | null
    main: boolean
    ownAccount: boolean
  }>
  selectedTemplateId: string | null
  live: boolean
  bindings: Array<Binding & { group: string; action: string }>
  diff: Array<{
    action: string
    group: string
    kind: 'changed' | 'only-now' | 'only-tpl'
    now: Binding | null
    tpl: Binding | null
  }>
  files: Array<{ category: string; path: string; name: string; size: number }>
  current: { files: number; size: number; path: string; notice: string }
  rollback: { label: string; templateName: string } | null
  profile: { kind: 'none' | 'same' | 'diff'; text: string }
  settings: {
    appName: string
    version: string
    steamPath: string | null
    dataPath: string
    frozen: boolean
    repoUrl: string
    checkOnStart: boolean
    notifyUpdates: boolean
    update: {
      checked: boolean
      available: boolean
      version: string | null
      notes: string | null
      url: string | null
      size: string | null
    }
  }
}

export interface Dialogs {
  pickFolder(): Promise<string | null>
  saveFile(suggested: string): Promise<string | null>
  openFile(): Promise<string | null>
}

export interface BackendOptions {
  storage: Storage
  steamPath: string | null
  dialogs: Dialogs | null
  gameCheck: () => boolean
  openFolder: (folder: string) => void
  /** Запускает скачанный установщик и закрывает приложение. */
  applyUpdate: (installer: string) => void
  appName: string
  version: string
  repoUrl: string
}

function ok(text: string): Status {
  return { kind: 'ok', text }
}
function info(text: string): Status {
  return { kind: 'info', text }
}
function err(text: string): Status {
  return { kind: 'err', text }
}

export function uiGroup(row: KeyRow): string {
  if (row.group === GROUP_ITEMS) return 'Предметы'
  if (row.group === GROUP_HEROES) return 'Герой'
  if (row.group === GROUP_ENGINE) return 'Управление'
  for (const [prefix, group] of PREFIX_GROUPS) {
    if (row.action.startsWith(prefix)) return group
  }
  return 'Управление'
}

export function modeLabel(mode: string): string {
  return MODE_LABELS[mode] ?? `Режим ${mode}`
}

export function describeVideo(data: Buffer | null): string {
  if (!data) return 'неизвестно'
  let parsed: VdfDict
  try {
    parsed = parseBytes(data)
  } catch (error) {
    if (error instanceof VdfError) return 'неизвестно'
    throw error
  }
  const video = parsed['video.cfg']
  if (typeof video !== 'object' || video === null || Array.isArray(video)) return 'неизвестно'

  const value = (name: string): string => {
    const item = (video as Record<string, unknown>)[name]
    return typeof item === 'string' ? item : ''
  }

  const parts: string[] = []
  const width = value('setting.defaultres')
  const height = value('setting.defaultresheight')
  if (width && height) parts.push(`${width}×${height}`)
  const numerator = Number(value('setting.refreshrate_numerator'))
  const denominator = Number(value('setting.refreshrate_denominator'))
  if (denominator) parts.push(`${Math.round(numerator / denominator)} Гц`)
  const vendor = value('VendorID')
  const device = value('DeviceID')
  if (vendor && device) parts.push(`GPU ${vendor}:${device}`)
  return parts.join(' · ') || 'неизвестно'
}

function binding(row: KeyRow): Binding {
  return {
    key: row.key === EMPTY ? '' : row.key,
    mod: row.modifier,
    mode: modeLabel(row.mode),
  }
}

function bindingRows(rows: KeyRow[]): BackendState['bindings'] {
  const ordered = [...rows].sort((a, b) => {
    const groupA = uiGroup(a)
    const groupB = uiGroup(b)
    const orderA = GROUP_ORDER.includes(groupA) ? GROUP_ORDER.indexOf(groupA) : GROUP_ORDER.length
    const orderB = GROUP_ORDER.includes(groupB) ? GROUP_ORDER.indexOf(groupB) : GROUP_ORDER.length
    // привязки отдельных героев - в конец
    const heroA = a.hero ? 1 : 0
    const heroB = b.hero ? 1 : 0
    return heroA - heroB || orderA - orderB || a.title.toLowerCase().localeCompare(b.title.toLowerCase())
  })
  return ordered.map((row) => ({ group: uiGroup(row), action: row.title, ...binding(row) }))
}

function diffRowsJson(differences: DiffRow[]): BackendState['diff'] {
  const kinds: Record<string, string> = {
    changed: 'changed',
    only_current: 'only-now',
    only_template: 'only-tpl',
  }
  return differences.map((item) => ({
    action: item.title,
    group: item.group,
    kind: kinds[item.kind] as BackendState['diff'][number]['kind'],
    now: item.currentRow ? binding(item.currentRow) : null,
    tpl: item.templateRow ? binding(item.templateRow) : null,
  }))
}

function shortStamp(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export class Backend {
  readonly storage: Storage
  steamPath: string | null
  private readonly dialogs: Dialogs | null
  private readonly gameCheck: () => boolean
  private readonly openFolder: (folder: string) => void
  private readonly applyUpdate: (installer: string) => void
  private readonly appName: string
  readonly version: string
  private readonly repoUrl: string

  accounts: SteamAccount[] = []
  templates: Template[] = []
  selectedAccountId: string | null = null
  selectedTemplateId: string | null = null
  statusSink: ((status: Status) => void) | null = null

  constructor(options: BackendOptions) {
    this.storage = options.storage
    this.steamPath = options.steamPath
    this.dialogs = options.dialogs
    this.gameCheck = options.gameCheck
    this.openFolder = options.openFolder
    this.applyUpdate = options.applyUpdate
    this.appName = options.appName
    this.version = options.version
    this.repoUrl = options.repoUrl
    this.refresh()
  }

  refresh(): void {
    this.accounts = this.steamPath ? listAccounts(this.steamPath) : []
    this.templates = this.storage.listTemplates()
    const ids = this.accounts.map((account) => account.id3)
    if (!this.selectedAccountId || !ids.includes(this.selectedAccountId)) {
      const preferred = this.storage.loadSettings().last_account
      this.selectedAccountId =
        typeof preferred === 'string' && ids.includes(preferred) ? preferred : (ids[0] ?? null)
    }
    if (!this.templates.some((template) => template.id === this.selectedTemplateId)) {
      this.selectedTemplateId = null
    }
    this.dropForeignMainTemplates()
  }

  /** Убирает привязки основного профиля к шаблонам чужих аккаунтов. */
  private dropForeignMainTemplates(): void {
    const settings = this.storage.loadSettings()
    const mainTemplates = settings.main_templates
    if (typeof mainTemplates !== 'object' || mainTemplates === null || Array.isArray(mainTemplates)) {
      return
    }
    const owners: Record<string, string> = {}
    for (const template of this.templates) {
      owners[template.id] = template.accountId3
    }
    const source = mainTemplates as Record<string, string>
    const cleaned: Record<string, string> = {}
    for (const [accountId3, templateId] of Object.entries(source)) {
      if (owners[templateId] === accountId3) cleaned[accountId3] = templateId
    }
    if (JSON.stringify(cleaned) !== JSON.stringify(source)) {
      settings.main_templates = cleaned
      this.storage.saveSettings(settings)
    }
  }

  account(): SteamAccount | null {
    return this.accounts.find((item) => item.id3 === this.selectedAccountId) ?? null
  }

  template(): Template | null {
    return this.templates.find((item) => item.id === this.selectedTemplateId) ?? null
  }

  private templateBytes(template: Template, relative: string): Buffer | null {
    if (template.entries.some((item) => item.path === relative)) {
      return readTemplateEntry(template, relative)
    }
    return null
  }

  private accountRows(captured: Array<[Entry, Buffer]>): KeyRow[] {
    const keys = captured.find(([item]) => item.targets[0] === KEYS_REL)?.[1] ?? null
    const engine = captured.find(([item]) => item.targets[0] === ENGINE_REL)?.[1] ?? null
    return buildRows(keys, engine)
  }

  private templateRows(template: Template): KeyRow[] {
    return buildRows(this.templateBytes(template, KEYS_REL), this.templateBytes(template, ENGINE_REL))
  }

  private filesFromTemplate(template: Template): BackendState['files'] {
    return template.entries.map((item) => {
      const cut = item.path.lastIndexOf('/')
      const directory = cut === -1 ? '' : item.path.slice(0, cut)
      return {
        category: TO_UI_CATEGORY[item.category] ?? item.category,
        path: directory ? `${directory.replace(/\//g, '\\')}\\` : '',
        name: cut === -1 ? item.path : item.path.slice(cut + 1),
        size: item.size,
      }
    })
  }

  private filesFromEntries(captured: Array<[Entry, Buffer]>): BackendState['files'] {
    return captured.map(([item, data]) => {
      const relative = item.targets[0]
      const cut = relative.lastIndexOf('/')
      const directory = cut === -1 ? '' : relative.slice(0, cut)
      return {
        category: TO_UI_CATEGORY[item.category] ?? item.category,
        path: directory ? `${directory.replace(/\//g, '\\')}\\` : '',
        name: cut === -1 ? relative : relative.slice(cut + 1),
        size: data.length,
      }
    })
  }

  /** Объясняет, почему на аккаунте нет настроек Dota 2. */
  private accountNotice(account: SteamAccount | null, captured: Array<[Entry, Buffer]>): string {
    if (!account) return ''
    if (!captured.length) {
      return (
        `На аккаунте ID ${account.id3} нет файлов настроек Dota 2. ` +
        'Чтобы начать: запустите Dota 2 и выйдите из игры - игра запишет свои настройки; ' +
        'или примените шаблон - он создаст эти файлы. ' +
        'Если настройки были на другом ПК, проверьте синхронизацию Steam Cloud ' +
        '(Steam -> Настройки -> Cloud -> Dota 2 -> Восстановить).'
      )
    }
    const found = new Set(captured.map(([item]) => item.targets[0]))
    const labels: string[] = []
    for (const item of ENTRIES) {
      const relative = item.targets[0]
      if (!ESSENTIAL_PATHS.includes(relative) || found.has(relative)) continue
      const label = CATEGORY_LABELS[item.category] ?? item.category
      if (!labels.includes(label)) labels.push(label)
    }
    if (!labels.length) return ''
    return `Нет файлов: ${labels.join(', ')}.`
  }

  buildState(): BackendState {
    const account = this.account()
    const template = this.template()
    const main = account ? this.storage.mainTemplate(account.id3) : null
    const captured = account ? readAccountEntries(account.path) : []
    const currentRows = this.accountRows(captured)
    const currentFiles = this.filesFromEntries(captured)

    let bindings: BackendState['bindings']
    let differences: DiffRow[]
    let files: BackendState['files']
    if (template) {
      const targetRows = this.templateRows(template)
      bindings = bindingRows(targetRows)
      differences = diffRows(currentRows, targetRows)
      files = this.filesFromTemplate(template)
    } else {
      // В текущих настройках отличий нет: они считаются только для шаблона.
      bindings = bindingRows(currentRows)
      differences = []
      files = currentFiles
    }

    const templates: BackendState['templates'] = this.templates.map((item) => {
      const owner = this.accounts.find((acc) => acc.id3 === item.accountId3)
      const hasVideo = item.entries.some((entry) => entry.path === VIDEO_REL)
      const savedVideo = hasVideo ? this.templateBytes(item, VIDEO_REL) : null
      const localVideo = captured.find(([entry]) => entry.targets[0] === VIDEO_REL)?.[1] ?? null
      const savedDevice = savedVideo ? readVideoDeviceSafe(savedVideo) : null
      const localDevice = localVideo ? readVideoDeviceSafe(localVideo) : null
      const foreign = Boolean(
        savedDevice && localDevice && JSON.stringify(savedDevice) !== JSON.stringify(localDevice),
      )
      return {
        id: item.id,
        name: item.name,
        accountId: item.accountId3,
        accountNick: owner ? owner.persona : item.persona || '-',
        created: item.created,
        updated: item.updated || null,
        files: item.entries.length,
        size: item.entries.reduce((sum, entry) => sum + entry.size, 0),
        videoForeign: foreign,
        videoInfo: foreign
          ? { saved: describeVideo(savedVideo), local: describeVideo(localVideo) }
          : null,
        main: Boolean(account && main && main.id === item.id),
        ownAccount: Boolean(account && item.accountId3 === account.id3),
      }
    })

    let rollback: BackendState['rollback'] = null
    if (account) {
      const backups = this.storage.listBackups(account.id3)
      if (backups.length) {
        const latest = backups[0]
        rollback = {
          label: shortStamp(latest.created),
          templateName: latest.appliedTemplate || 'шаблона',
        }
      }
    }

    return {
      steamPath: this.steamPath,
      accounts: this.accounts.map((item) => ({
        id: item.id3,
        nick: item.persona || item.id3,
        active: item.isActive,
      })),
      selectedAccountId: account ? account.id3 : null,
      game: { running: Boolean(this.gameCheck()) },
      templates,
      selectedTemplateId: template ? template.id : null,
      live: template === null,
      bindings,
      diff: diffRowsJson(differences),
      files,
      current: {
        files: currentFiles.length,
        size: currentFiles.reduce((sum, item) => sum + item.size, 0),
        path: account ? account.path : '',
        notice: this.accountNotice(account, captured),
      },
      rollback,
      profile: this.profile(account, template, currentRows),
      settings: this.settingsState(),
    }
  }

  private settingsState(): BackendState['settings'] {
    const stored = this.storage.loadSettings()
    const update = (stored.update ?? {}) as Record<string, unknown>
    return {
      appName: this.appName,
      version: this.version,
      steamPath: this.steamPath,
      dataPath: this.storage.root,
      frozen: true,
      repoUrl: this.repoUrl,
      checkOnStart: Boolean(stored.checkOnStart ?? true),
      notifyUpdates: Boolean(stored.notifyUpdates ?? true),
      update: {
        checked: Boolean(update.checked),
        available: Boolean(update.available),
        version: (update.version as string) ?? null,
        notes: (update.notes as string) ?? null,
        url: (update.url as string) ?? null,
        size: (update.size as string) ?? null,
      },
    }
  }

  private profile(
    account: SteamAccount | null,
    template: Template | null,
    currentRows: KeyRow[],
  ): BackendState['profile'] {
    // Полоса статуса живёт только рядом с открытым шаблоном:
    // в текущих настройках показывать нечего.
    if (!account || !template) {
      return { kind: 'none', text: '' }
    }
    const differences = diffRows(currentRows, this.templateRows(template))
    const categories = changedCategories(account, template)
    if (!differences.length && !categories.length) {
      return { kind: 'same', text: `Совпадает с шаблоном "${template.name}"` }
    }
    const parts: string[] = []
    if (differences.length) parts.push(`отличий в раскладке: ${differences.length}`)
    if (categories.length) {
      parts.push(`изменено: ${categories.map((item) => CATEGORY_LABELS[item] ?? item).join(', ')}`)
    }
    return {
      kind: 'diff',
      text: `Есть изменения относительно шаблона "${template.name}" - ${parts.join('; ')}`,
    }
  }

  async dispatch(name: string, payload: Record<string, unknown>): Promise<{ state: BackendState; status: Status | null }> {
    try {
      const status = await this.handle(name, payload)
      return { state: this.buildState(), status }
    } catch (error) {
      if (error instanceof TemplateError || error instanceof GameRunningError) {
        return { state: this.buildState(), status: err(error.message) }
      }
      const message = error instanceof Error ? error.message : String(error)
      return { state: this.buildState(), status: err(message) }
    }
  }

  async handle(name: string, payload: Record<string, unknown>): Promise<Status | null> {
    if (name === 'ui-ready' || name === 'init' || name === 'refresh') {
      this.refresh()
      if (name === 'refresh') return ok(`Аккаунты обновлены: ${this.accounts.length}`)
      return info('Готово')
    }

    if (name === 'pick-steam-folder') {
      return this.pickSteamFolder()
    }

    if (name === 'select-account') {
      const accountId = String(payload.accountId ?? '')
      if (!this.accounts.some((item) => item.id3 === accountId)) {
        return err('Аккаунт не найден')
      }
      this.selectedAccountId = accountId
      const settings = this.storage.loadSettings()
      settings.last_account = accountId
      this.storage.saveSettings(settings)
      return null
    }

    if (name === 'select-template') {
      const templateId = payload.templateId
      if (templateId === null || templateId === undefined || templateId === '') {
        this.selectedTemplateId = null
        return null
      }
      if (!this.templates.some((item) => item.id === templateId)) {
        return err('Шаблон не найден')
      }
      this.selectedTemplateId = String(templateId)
      return null
    }

    if (name === 'save-current') {
      const account = this.account()
      if (!account) return err('Сначала выберите аккаунт')
      const title = String(payload.name ?? '').trim()
      if (!title) return err('Введите название шаблона')
      const template = this.storage.saveTemplate(account, title)
      this.refresh()
      this.selectedTemplateId = template.id
      return ok(`Шаблон "${template.name}" сохранён`)
    }

    if (name === 'apply') {
      const template = this.templateById(payload.templateId)
      const account = this.account()
      if (!template || !account) return err('Не выбран шаблон или аккаунт')
      const categories = (payload.categories as string[] ?? [])
        .filter((item) => item in FROM_UI_CATEGORY)
        .map((item) => FROM_UI_CATEGORY[item])
      if (!categories.length) return err('Не выбрано ни одной категории')
      const written = this.storage.apply(template, account, categories, this.gameCheck)
      return ok(`Применено файлов: ${written.length}`)
    }

    if (name === 'rollback') {
      const account = this.account()
      if (!account) return err('Сначала выберите аккаунт')
      const backups = this.storage.listBackups(account.id3)
      if (!backups.length) return err('Точки возврата нет')
      const latest = backups[0]
      const templateName = latest.appliedTemplate || 'шаблона'
      this.storage.restoreBackup(latest, account, this.gameCheck)
      return ok(`Вернули настройки до применения "${templateName}"`)
    }

    if (name === 'rename') {
      const template = this.templateById(payload.templateId)
      if (!template) return err('Шаблон не найден')
      const title = String(payload.name ?? '').trim()
      if (!title) return err('Введите название шаблона')
      this.storage.rename(template, title)
      this.refresh()
      return ok('Шаблон переименован')
    }

    if (name === 'delete') {
      const template = this.templateById(payload.templateId)
      if (!template) return err('Шаблон не найден')
      this.storage.delete(template)
      this.refresh()
      return ok(`Шаблон "${template.name}" удалён`)
    }

    if (name === 'export') {
      const template = this.templateById(payload.templateId)
      if (!template) return err('Шаблон не найден')
      if (!this.dialogs) return err('Диалог сохранения недоступен')
      const safe =
        Array.from(template.name)
          .map((char) => (/[\p{L}\p{N}]/u.test(char) || ' -_'.includes(char) ? char : '_'))
          .join('')
          .trim() || 'template'
      const destination = await this.dialogs.saveFile(`${safe}.dkk.zip`)
      if (!destination) return info('Экспорт отменён')
      this.storage.exportTemplate(template, destination)
      return ok(`Шаблон экспортирован: ${destination}`)
    }

    if (name === 'import') {
      if (!this.dialogs) return err('Диалог открытия недоступен')
      const source = await this.dialogs.openFile()
      if (!source) return info('Импорт отменён')
      const template = this.storage.importTemplate(source)
      this.refresh()
      this.selectedTemplateId = template.id
      return ok(`Импортирован шаблон "${template.name}"`)
    }

    if (name === 'set-main') {
      const template = this.templateById(payload.templateId)
      const account = this.account()
      if (!template || !account) return err('Не выбран шаблон или аккаунт')
      if (this.storage.mainTemplateId(account.id3) === template.id) {
        this.storage.setMain(null, account.id3)
        this.refresh()
        return ok(`"${template.name}" больше не основной профиль`)
      }
      this.storage.setMain(template, account.id3)
      this.refresh()
      return ok(`"${template.name}" назначен основным профилем`)
    }

    if (name === 'overwrite') {
      const template = this.templateById(payload.templateId)
      const account = this.account()
      if (!template || !account) return err('Не выбран шаблон или аккаунт')
      const updated = this.storage.overwrite(template, account)
      this.refresh()
      return ok(`Шаблон "${updated.name}" перезаписан текущими настройками игры`)
    }

    if (name === 'check-updates') {
      return this.checkUpdates()
    }

    if (name === 'install-update') {
      return this.installUpdate()
    }

    if (name === 'set-option') {
      const settings = this.storage.loadSettings()
      for (const [key, value] of Object.entries(payload)) {
        if (key === 'checkOnStart' || key === 'notifyUpdates') {
          settings[key] = Boolean(value)
        }
      }
      this.storage.saveSettings(settings)
      return ok('Настройки сохранены')
    }

    if (name === 'open-data' || name === 'open-logs') {
      const folder =
        name === 'open-data' ? this.storage.root : path.join(this.storage.root, 'logs')
      fs.mkdirSync(folder, { recursive: true })
      this.openFolder(folder)
      return info(`Открыта папка ${folder}`)
    }

    return err(`Неизвестное действие: ${name}`)
  }

  private async checkUpdates(): Promise<Status> {
    const settings = this.storage.loadSettings()
    try {
      const info = await checkForUpdates(this.version)
      settings.update = {
        checked: true,
        available: info !== null,
        version: info?.version ?? null,
        notes: info?.notes ?? null,
        url: info?.url ?? null,
        size: info ? sizeDisplay(info.size) : null,
      }
      this.storage.saveSettings(settings)
      if (!info) return ok(`Установлена последняя версия (${this.version})`)
      return ok(`Доступна версия ${info.version}`)
    } catch (error) {
      settings.update = { ...(settings.update as object), checked: true, available: false }
      this.storage.saveSettings(settings)
      return err(error instanceof Error ? error.message : String(error))
    }
  }

  private async installUpdate(): Promise<Status> {
    const settings = this.storage.loadSettings()
    const update = (settings.update ?? {}) as Record<string, unknown>
    if (!update.available) {
      return err('Обновление не найдено. Сначала проверьте обновления')
    }

    void (async () => {
      try {
        let assetUrl = String(update.assetUrl ?? '')
        let assetName = 'DotaKeyKeeper.exe'
        let size = 0
        if (!assetUrl) {
          const release = await fetchRelease()
          const assets = (release.assets as Array<Record<string, unknown>>) ?? []
          const asset = assets.find((item) =>
            String(item.name ?? '').toLowerCase().endsWith('.exe'),
          )
          if (!asset) throw new Error('В релизе нет файла .exe')
          assetUrl = String(asset.browser_download_url)
          assetName = String(asset.name)
          size = Number(asset.size ?? 0)
        }
        const downloaded = await downloadToTemp(
          {
            version: String(update.version ?? ''),
            tag: String(update.version ?? ''),
            url: String(update.url ?? this.repoUrl),
            notes: String(update.notes ?? ''),
            assetName,
            assetUrl,
            size,
          },
          (done, total) => this.pushStatus({ kind: 'info', text: `Скачано ${done >> 10} из ${total >> 10} КБ` }),
        )
        this.applyUpdate(downloaded)
      } catch (error) {
        this.pushStatus({
          kind: 'err',
          text: `Ошибка обновления: ${error instanceof Error ? error.message : String(error)}`,
        })
      }
    })()

    return ok('Скачиваем обновление…')
  }

  pushStatus(status: Status): void {
    this.statusSink?.(status)
  }

  private templateById(templateId: unknown): Template | null {
    return this.templates.find((item) => item.id === templateId) ?? null
  }

  private async pickSteamFolder(): Promise<Status> {
    if (!this.dialogs) return err('Диалог выбора папки недоступен')
    const folder = await this.dialogs.pickFolder()
    if (!folder) return info('Выбор папки отменён')
    if (!fs.existsSync(path.join(folder, 'userdata'))) {
      return err('В выбранной папке нет каталога userdata')
    }
    this.steamPath = folder
    const settings = this.storage.loadSettings()
    settings.steam_path = folder
    this.storage.saveSettings(settings)
    this.selectedAccountId = null
    this.refresh()
    return ok(`Папка Steam: ${folder}`)
  }
}

function readVideoDeviceSafe(data: Buffer): { vendor: string; device: string } | null {
  try {
    const parsed = parseBytes(data)
    const video = parsed['video.cfg']
    if (typeof video !== 'object' || video === null || Array.isArray(video)) return null
    const vendor = (video as Record<string, unknown>).VendorID
    const device = (video as Record<string, unknown>).DeviceID
    if (typeof vendor !== 'string' || typeof device !== 'string') return null
    return { vendor, device }
  } catch {
    return null
  }
}

export { ENTRY_BY_PATH }
