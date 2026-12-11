import { useCallback, useEffect, useMemo, useState } from 'react'

import { act, onState, onStatus } from './api'
import { Dialogs } from './components/Dialogs'
import { IconSprite } from './components/Icons'
import { Panel } from './components/Panel'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { Tabs } from './components/Tabs'
import { Topbar } from './components/Topbar'
import type { AppState, DialogState, Status, Tab } from './types'

export default function App() {
  const [state, setState] = useState<AppState | null>(null)
  const [status, setStatus] = useState<Status>({ kind: 'info', text: 'Готово' })
  const [tab, setTab] = useState<Tab>('layout')
  const [query, setQuery] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [dialog, setDialog] = useState<DialogState | null>(null)

  const send = useCallback(async (name: string, payload: Record<string, unknown> = {}) => {
    const result = await act(name, payload)
    setState(result.state)
    if (result.status) setStatus(result.status)
  }, [])

  useEffect(() => {
    void send('ui-ready')
    const offState = onState((next) => setState(next))
    const offStatus = onStatus((next) => setStatus(next))
    return () => {
      offState()
      offStatus()
    }
  }, [send])

  // Клик вне списка аккаунтов закрывает его.
  useEffect(() => {
    if (!pickerOpen) return
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement
      if (!target.closest('#picker')) setPickerOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPickerOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [pickerOpen])

  const template = useMemo(
    () => state?.templates.find((item) => item.id === state.selectedTemplateId) ?? null,
    [state],
  )

  const openApply = useCallback(() => {
    if (!template) return
    if (template.videoForeign) {
      setDialog({ kind: 'video', templateId: template.id })
      return
    }
    setDialog({ kind: 'apply', templateId: template.id })
  }, [template])

  if (!state) {
    return (
      <div className="app" id="app">
        <IconSprite />
        <div className="splash" id="splash">
          <div className="splash__inner">
            <div className="splash__title">Dota Key Keeper</div>
            <div className="splash__text">Загружаем настройки…</div>
            <div className="splash__dots" aria-hidden>
              <i />
              <i />
              <i />
            </div>
          </div>
        </div>
      </div>
    )
  }

  const noAccounts = state.accounts.length === 0
  const profile = state.profile ?? { kind: 'none' as const, text: '' }

  return (
    <div className="app" id="app">
      <IconSprite />

      <Topbar
        state={state}
        pickerOpen={pickerOpen}
        onTogglePicker={() => setPickerOpen((open) => !open)}
        onPickAccount={(id) => {
          setPickerOpen(false)
          void send('select-account', { accountId: id })
        }}
        onRefresh={() => void send('refresh')}
        onPickFolder={() => void send('pick-steam-folder')}
      />

      <div className={`profile is-${profile.kind || 'none'}`} id="profileLine" hidden={!profile.text}>
        {profile.text}
      </div>

      {noAccounts ? (
        <section className="blank" id="blank">
          <div className="blank__inner">
            <h2 className="blank__title">
              {state.steamPath ? 'Аккаунты с Dota 2 не найдены' : 'Папка Steam не найдена'}
            </h2>
            <p className="blank__text">
              {state.steamPath ? (
                <>
                  В папке <span className="mono">{state.steamPath}</span> нет каталога{' '}
                  <span className="mono">userdata</span> с аккаунтами, на которых запускалась
                  Dota 2.
                </>
              ) : (
                <>
                  Укажите папку, где установлен Steam. Внутри неё нужен каталог{' '}
                  <span className="mono">userdata</span> с аккаунтами, на которых запускалась
                  Dota 2.
                </>
              )}
            </p>
            <button
              type="button"
              className="btn btn--gold"
              onClick={() => void send('pick-steam-folder')}
            >
              Папка Steam…
            </button>
          </div>
        </section>
      ) : (
        <main className="main" id="main">
          <Sidebar
            state={state}
            onSelectTemplate={(id) => void send('select-template', { templateId: id })}
            onSave={() => setDialog({ kind: 'name', mode: 'save' })}
            onApply={openApply}
            onRollback={() => void send('rollback')}
            onMain={() => template && void send('set-main', { templateId: template.id })}
            onOverwrite={() => template && setDialog({ kind: 'overwrite', templateId: template.id })}
            onRename={() =>
              template && setDialog({ kind: 'name', mode: 'rename', templateId: template.id })
            }
            onDelete={() => template && setDialog({ kind: 'delete', templateId: template.id })}
            onExport={() => template && void send('export', { templateId: template.id })}
            onImport={() => void send('import')}
          />

          <section className="content" aria-label="Содержимое шаблона">
            <Tabs state={state} tab={tab} query={query} onTab={setTab} onQuery={setQuery} />
            <Panel
              state={state}
              tab={tab}
              query={query}
              onClearSearch={() => setQuery('')}
              onSave={() => setDialog({ kind: 'name', mode: 'save' })}
              onCheckUpdates={() => void send('check-updates')}
              onInstallUpdate={() => void send('install-update')}
              onSetOption={(key, value) => void send('set-option', { [key]: value })}
              onOpenData={() => void send('open-data')}
              onOpenLogs={() => void send('open-logs')}
            />
          </section>
        </main>
      )}

      <StatusBar state={state} status={status} />

      {dialog ? (
        <Dialogs
          state={state}
          dialog={dialog}
          onClose={() => setDialog(null)}
          onApply={(templateId, categories) => {
            setDialog(null)
            void send('apply', { templateId, categories })
          }}
          onSaveName={(name) => {
            setDialog(null)
            void send('save-current', { name })
          }}
          onRename={(templateId, name) => {
            setDialog(null)
            void send('rename', { templateId, name })
          }}
          onDelete={(templateId) => {
            setDialog(null)
            void send('delete', { templateId })
          }}
          onOverwrite={(templateId) => {
            setDialog(null)
            void send('overwrite', { templateId })
          }}
          onInstallUpdate={() => {
            setDialog(null)
            void send('install-update')
          }}
        />
      ) : null}
    </div>
  )
}
