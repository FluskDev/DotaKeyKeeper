import { fmtSize, plural, totalSize } from '../lib/format'
import type { AppState, Tab } from '../types'
import { Ico } from './Icons'

interface Props {
  state: AppState
  tab: Tab
  query: string
  onTab: (tab: Tab) => void
  onQuery: (query: string) => void
}

export function Tabs({ state, tab, query, onTab, onQuery }: Props) {
  const template = state.templates.find((item) => item.id === state.selectedTemplateId) ?? null
  const live = state.live && !template
  const filesCtx = `${state.files.length} ${plural(state.files.length)} · ${fmtSize(totalSize(state.files))}`

  const counts: Record<Tab, number> = {
    layout: state.bindings.length,
    diff: state.diff.length,
    files: state.files.length,
    settings: 0,
  }

  let ctx: React.ReactNode = ''
  if (template && tab === 'layout') {
    ctx = (
      <>
        Шаблон <b>«{template.name}»</b>
      </>
    )
  } else if (template && tab === 'diff') {
    ctx = state.diff.length ? <Legend state={state} /> : 'Отличий нет'
  } else if (template && tab === 'files') {
    ctx = filesCtx
  } else if (live && tab === 'layout') {
    ctx = (
      <>
        <b>Текущие настройки</b> на аккаунте
      </>
    )
  } else if (live && tab === 'diff') {
    ctx = 'Отличия считаются относительно выбранного шаблона'
  } else if (live && tab === 'files') {
    ctx = filesCtx
  }

  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    { id: 'layout', label: 'Раскладка', count: counts.layout },
    { id: 'diff', label: 'Отличия', count: counts.diff },
    { id: 'files', label: 'Состав', count: counts.files },
    { id: 'settings', label: 'Настройки' },
  ]

  return (
    <div className="tabs" role="tablist">
      {tabs.map((item) => (
        <button
          key={item.id}
          type="button"
          className="tab"
          role="tab"
          id={`tab-${item.id}`}
          data-tab={item.id}
          aria-selected={tab === item.id}
          onClick={() => onTab(item.id)}
        >
          {item.label}
          {item.count !== undefined ? (
            <span className={`tab__n${item.id === 'diff' && item.count > 0 ? ' is-alert' : ''}`}>
              {item.count}
            </span>
          ) : null}
        </button>
      ))}

      <div className="tabs__ctx" id="tabCtx">
        {ctx}
      </div>

      <label className="search">
        <Ico name="i-search" />
        <input
          type="search"
          id="search"
          value={query}
          placeholder={tab === 'files' ? 'Поиск по файлу' : 'Поиск по действию'}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => onQuery(event.target.value)}
        />
      </label>
    </div>
  )
}

function Legend({ state }: { state: AppState }) {
  const counts: Record<string, number> = { changed: 0, 'only-now': 0, 'only-tpl': 0 }
  state.diff.forEach((item) => {
    counts[item.kind] = (counts[item.kind] ?? 0) + 1
  })
  const chip = (color: string, label: string, count: number) => (
    <span className="legend">
      <i style={{ background: color }} />
      {label} <span className="n">{count}</span>
    </span>
  )
  return (
    <>
      {chip('var(--d-chg)', 'Изменится', counts.changed)}
      {chip('var(--d-now)', 'Только сейчас', counts['only-now'])}
      {chip('var(--d-tpl)', 'Только в шаблоне', counts['only-tpl'])}
    </>
  )
}
