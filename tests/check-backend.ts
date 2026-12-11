/**
 * Проверка портированного бэкенда на реальных данных.
 * Запуск: npx tsx check-backend.ts (или node после сборки)
 */

import path from 'node:path'

import { Backend } from '../electron/backend'
import { findSteamPath } from '../electron/backend/steam'
import { Storage } from '../electron/backend/templates'

async function main() {
  const root = path.join(process.env.LOCALAPPDATA ?? '', 'DotaKeyKeeper')
  const storage = new Storage(root)
  storage.ensure()
  const settings = storage.loadSettings()
  const override = typeof settings.steam_path === 'string' ? settings.steam_path : null
  const steamPath = findSteamPath(override)
  console.log('папка Steam:', steamPath)

  const backend = new Backend({
    storage,
    steamPath,
    version: '1.2.0',
    appName: 'Dota Key Keeper',
    repoUrl: 'https://github.com/FluskDev/DotaKeyKeeper',
    gameCheck: () => false,
    openFolder: () => {},
    dialogs: null,
  })

  const state = backend.buildState()
  console.log('аккаунты:', state.accounts.map((item) => `${item.nick} (${item.id})`))
  console.log('выбран аккаунт:', state.selectedAccountId)
  console.log('шаблонов:', state.templates.length, state.templates.map((item) => item.name))
  console.log('привязок:', state.bindings.length)
  console.log('отличий:', state.diff.length)
  console.log('файлов:', state.files.length, state.files.map((item) => item.name).join(', '))
  console.log('текущих файлов:', state.current.files, 'размер:', state.current.size)
  console.log('профиль:', state.profile.kind, '-', state.profile.text)
  console.log('точка возврата:', state.rollback)

  if (state.bindings.length) {
    console.log('\nпервые привязки:')
    state.bindings.slice(0, 8).forEach((row) => {
      console.log(` [${row.group}] ${row.action} -> ${row.mod ? row.mod + '+' : ''}${row.key} (${row.mode})`)
    })
  }

  if (state.templates.length) {
    const template = state.templates[0]
    console.log('\nотличия первого шаблона:')
    const diff = await backend.dispatch('select-template', { templateId: template.id })
    diff.state.diff.slice(0, 8).forEach((row) => {
      console.log(` ${row.kind} ${row.action}: сейчас ${row.now?.key ?? 'нет'} -> станет ${row.tpl?.key ?? 'нет'}`)
    })
    console.log('всего отличий:', diff.state.diff.length)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
