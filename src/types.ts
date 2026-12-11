export type StatusKind = 'ok' | 'info' | 'warn' | 'err'

export interface Status {
  kind: StatusKind
  text: string
}

export interface Binding {
  key: string
  mod: string
  mode: string
}

export interface BindingRow extends Binding {
  group: string
  action: string
}

export interface DiffRow {
  action: string
  group: string
  kind: 'changed' | 'only-now' | 'only-tpl'
  now: Binding | null
  tpl: Binding | null
}

export interface FileRow {
  category: string
  path: string
  name: string
  size: number
}

export interface TemplateRow {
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
}

export interface AppState {
  steamPath: string | null
  accounts: Array<{ id: string; nick: string; active: boolean }>
  selectedAccountId: string | null
  game: { running: boolean }
  templates: TemplateRow[]
  selectedTemplateId: string | null
  live: boolean
  bindings: BindingRow[]
  diff: DiffRow[]
  files: FileRow[]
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

export type Tab = 'layout' | 'diff' | 'files' | 'settings'

export type DialogKind = 'apply' | 'name' | 'delete' | 'video' | 'overwrite' | 'update'

export interface DialogState {
  kind: DialogKind
  templateId?: string
  mode?: 'save' | 'rename'
  preselect?: string[]
}
