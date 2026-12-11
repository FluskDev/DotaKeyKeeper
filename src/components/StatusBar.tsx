import type { AppState, Status } from '../types'

interface Props {
  state: AppState
  status: Status
}

export function StatusBar({ state, status }: Props) {
  return (
    <footer className="statusbar">
      <div className={`status__msg is-${status.kind}`} id="statusMsg" role="status" aria-live="polite">
        <span className="status__ico" id="statusIco" />
        <span id="statusText">{status.text}</span>
      </div>
      <div className="status__meta">
        <span id="rollbackInfo">
          {state.rollback ? `Точка возврата: ${state.rollback.label}` : 'Точки возврата нет'}
        </span>
        <span className="status__path" id="steamPath">
          {state.steamPath || ''}
        </span>
        <span className="status__path" id="appVersion">
          {state.settings?.version ? `v${state.settings.version}` : ''}
        </span>
      </div>
    </footer>
  )
}
