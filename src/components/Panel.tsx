import { CAT_LABEL, fmtSize, isWideKey, plural, totalSize } from '../lib/format'
import type { AppState, Binding, DiffRow, FileRow, Tab } from '../types'
import { Ico } from './Icons'

interface Props {
  state: AppState
  tab: Tab
  query: string
  onClearSearch: () => void
  onSave: () => void
  onCheckUpdates: () => void
  onInstallUpdate: () => void
  onSetOption: (key: 'checkOnStart' | 'notifyUpdates', value: boolean) => void
  onOpenData: () => void
  onOpenLogs: () => void
}

function matches(query: string, ...values: Array<string | undefined | null>): boolean {
  if (!query) return true
  const needle = query.toLowerCase()
  return values.some((value) => String(value ?? '').toLowerCase().includes(needle))
}

export function Panel(props: Props) {
  const { state, tab, query } = props
  const template = state.templates.find((item) => item.id === state.selectedTemplateId) ?? null
  const live = state.live && !template

  let content: React.ReactNode
  if (tab === 'settings') {
    content = <SettingsPanel {...props} />
  } else if (!template && !live) {
    content = <NoTemplateState onSave={props.onSave} hasTemplates={state.templates.length > 0} />
  } else if (tab === 'diff') {
    content = <DiffTable state={state} query={query} onClearSearch={props.onClearSearch} />
  } else if (tab === 'files') {
    content = <FilesTable state={state} query={query} onClearSearch={props.onClearSearch} />
  } else {
    content = <LayoutTable state={state} query={query} />
  }

  return (
    <div className="panel" id="panel" role="tabpanel" tabIndex={0}>
      {live ? <NoticeBanner state={state} /> : null}
      {content}
    </div>
  )
}

function NoticeBanner({ state }: { state: AppState }) {
  if (!state.current?.notice) return null
  return (
    <div className="notice">
      <div className="notice__ico">
        <Ico name="i-alert" />
      </div>
      <div className="notice__body">
        <div className="notice__text">{state.current.notice}</div>
        {state.current.path ? (
          <div className="notice__path">
            Папка: <span className="mono">{state.current.path}</span>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function NoTemplateState({ onSave, hasTemplates }: { onSave: () => void; hasTemplates: boolean }) {
  if (!hasTemplates) {
    return (
      <div className="empty">
        <div className="empty__title">Шаблонов пока нет</div>
        <div className="empty__text">
          Сохраните раскладку с аккаунта или импортируйте готовый шаблон.
        </div>
        <button type="button" className="btn btn--wine" onClick={onSave}>
          Сохранить текущие
        </button>
      </div>
    )
  }
  return (
    <div className="empty">
      <div className="empty__title">Выберите шаблон</div>
      <div className="empty__text">
        Слева - список шаблонов. Откройте любой, чтобы посмотреть раскладку, отличия и состав.
      </div>
    </div>
  )
}

function NoResults({ query, onClearSearch }: { query: string; onClearSearch: () => void }) {
  return (
    <div className="empty">
      <div className="empty__title">Ничего не найдено</div>
      <div className="empty__text">По запросу «{query}» строк нет.</div>
      <button type="button" className="btn" onClick={onClearSearch}>
        Показать все
      </button>
    </div>
  )
}

function KeyBadge({ value, extra }: { value: string; extra?: string }) {
  if (!value) return <span className="none">-</span>
  const wide = isWideKey(value) ? ' key--wide' : ''
  return (
    <kbd className={`key${wide}${extra ? ` ${extra}` : ''}`}>{value}</kbd>
  )
}

function ModeTag({ mode }: { mode: string }) {
  if (!mode || mode === 'Обычный') return <>{'Обычный'}</>
  return <span className="mode-tag">{mode}</span>
}

function LayoutTable({ state, query }: { state: AppState; query: string }) {
  const rows = state.bindings.filter((row) =>
    matches(query, row.action, row.group, row.key, row.mod, row.mode),
  )
  if (!rows.length) {
    return state.bindings.length ? (
      <NoResults query={query} onClearSearch={() => {}} />
    ) : (
      <div className="empty">
        <div className="empty__title">Привязок нет</div>
        <div className="empty__text">На аккаунте нет файла раскладки dotakeys_personal.lst.</div>
      </div>
    )
  }

  return (
    <table className="tbl">
      <colgroup>
        <col style={{ width: 150 }} />
        <col />
        <col style={{ width: 118 }} />
        <col style={{ width: 136 }} />
        <col style={{ width: 206 }} />
      </colgroup>
      <thead>
        <tr>
          <th>Группа</th>
          <th>Действие</th>
          <th>Клавиша</th>
          <th>Модификатор</th>
          <th>Режим</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => {
          const end = index === rows.length - 1 || rows[index + 1].group !== row.group
          return (
            <tr key={`${row.group}-${row.action}-${index}`} className={end ? 'grp-end' : undefined}>
              <td className="cell-group">{row.group}</td>
              <td className="cell-action">{row.action}</td>
              <td>
                <KeyBadge value={row.key} />
              </td>
              <td>{row.mod ? <KeyBadge value={row.mod} /> : <span className="none">-</span>}</td>
              <td className="cell-mode">
                <ModeTag mode={row.mode} />
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function DiffCell({ side, other, isNew }: { side: Binding | null; other: Binding | null; isNew: boolean }) {
  if (!side) return <span className="none">нет</span>
  const showMode = side.mode !== 'Обычный' || (other && other.mode !== side.mode)
  return (
    <span className="dcell">
      {side.mod ? (
        <>
          <KeyBadge value={side.mod} extra={isNew ? 'key--new' : undefined} />
          <span className="plus">+</span>
        </>
      ) : null}
      <KeyBadge value={side.key} extra={isNew ? 'key--new' : undefined} />
      {showMode ? <span className="mode">{side.mode}</span> : null}
    </span>
  )
}

const DIFF_MARK: Record<DiffRow['kind'], string> = {
  changed: '≠',
  'only-now': '−',
  'only-tpl': '+',
}

const DIFF_CLASS: Record<DiffRow['kind'], string> = {
  changed: 'd--chg',
  'only-now': 'd--now',
  'only-tpl': 'd--tpl',
}

function DiffTable({
  state,
  query,
  onClearSearch,
}: {
  state: AppState
  query: string
  onClearSearch: () => void
}) {
  const rows = state.diff.filter((row) => matches(query, row.action, row.group))
  if (!rows.length) {
    if (state.diff.length) {
      return <NoResults query={query} onClearSearch={onClearSearch} />
    }
    return (
      <div className="empty">
        <div className="empty__ok">
          <Ico name="i-check" />
        </div>
        <div className="empty__title">Настройки совпадают с шаблоном</div>
        <div className="empty__text">Применять нечего: раскладка на аккаунте уже такая же.</div>
      </div>
    )
  }

  return (
    <table className="tbl">
      <colgroup>
        <col />
        <col style={{ width: '33%' }} />
        <col style={{ width: '33%' }} />
      </colgroup>
      <thead>
        <tr>
          <th>Действие</th>
          <th>Сейчас</th>
          <th>Станет</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => {
          const end = index === rows.length - 1 || rows[index + 1].group !== row.group
          return (
            <tr key={`${row.group}-${row.action}-${index}`} className={`d ${DIFF_CLASS[row.kind]}${end ? ' grp-end' : ''}`}>
              <td className="cell-action">
                <span className="dmark">{DIFF_MARK[row.kind]}</span>
                {row.action}
              </td>
              <td>
                <DiffCell side={row.now} other={row.tpl} isNew={false} />
              </td>
              <td>
                <DiffCell side={row.tpl} other={row.now} isNew />
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function FilesTable({
  state,
  query,
  onClearSearch,
}: {
  state: AppState
  query: string
  onClearSearch: () => void
}) {
  const rows = state.files
    .filter((file) => matches(query, file.name, file.path, CAT_LABEL[file.category]))
    .sort((a, b) => CATS_ORDER.indexOf(a.category) - CATS_ORDER.indexOf(b.category))
  if (!rows.length) {
    if (state.files.length) {
      return <NoResults query={query} onClearSearch={onClearSearch} />
    }
    return (
      <div className="empty">
        <div className="empty__title">Файлов нет</div>
        <div className="empty__text">Настройки Dota 2 не найдены.</div>
      </div>
    )
  }

  return (
    <table className="tbl">
      <colgroup>
        <col style={{ width: 190 }} />
        <col />
        <col style={{ width: 112 }} />
      </colgroup>
      <thead>
        <tr>
          <th>Категория</th>
          <th>Файл</th>
          <th className="num">Размер</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((file) => (
          <tr key={`${file.path}${file.name}`}>
            <td className="cell-group">{CAT_LABEL[file.category] ?? file.category}</td>
            <td className="cell-file">
              <span className="path">{file.path}</span>
              {file.name}
            </td>
            <td className="num">{fmtSize(file.size)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td>Всего</td>
          <td>
            {rows.length} {plural(rows.length)}
          </td>
          <td className="num">{fmtSize(totalSize(rows))}</td>
        </tr>
      </tfoot>
    </table>
  )
}

const CATS_ORDER = ['keys', 'game', 'video', 'guides', 'legacy']

function SettingsPanel(props: Props) {
  const { state } = props
  const settings = state.settings
  const update = settings.update
  const rows: Array<[string, string]> = [
    ['Приложение', settings.appName || 'Dota Key Keeper'],
    ['Версия', settings.version || '-'],
    ['Папка Steam', settings.steamPath || 'не задана'],
    ['Папка данных', settings.dataPath || '-'],
    ['Запуск', settings.frozen ? 'установленный .exe' : 'из исходников'],
  ]

  return (
    <div className="settings">
      {rows.map(([key, value]) => (
        <div className="srow" key={key}>
          <span className="srow__k">{key}</span>
          <span className="srow__v">{value}</span>
        </div>
      ))}

      <div className="sblock">
        <div className="sblock__title">Обновления</div>
        {update.available ? (
          <div className="supd is-new">
            Доступна версия <b>{update.version}</b>
            {update.size ? ` (${update.size})` : ''}
            {update.notes ? <div className="supd__notes">{update.notes.slice(0, 800)}</div> : null}
          </div>
        ) : (
          <div className="supd">
            {update.checked ? 'Установлена последняя версия.' : 'Обновления ещё не проверялись.'}
          </div>
        )}
        <div className="sbtns">
          <button type="button" className="btn" onClick={props.onCheckUpdates}>
            Проверить обновления
          </button>
          {update.available ? (
            <button type="button" className="btn btn--gold" onClick={props.onInstallUpdate}>
              Обновить сейчас
            </button>
          ) : null}
          {update.url ? (
            <a className="btn" href={update.url} target="_blank" rel="noreferrer">
              Открыть на GitHub
            </a>
          ) : null}
        </div>
      </div>

      <div className="sblock">
        <div className="sblock__title">Поведение</div>
        <label className="sopt">
          <input
            type="checkbox"
            checked={settings.checkOnStart}
            onChange={(event) => props.onSetOption('checkOnStart', event.target.checked)}
          />
          <span>Проверять обновления при запуске</span>
        </label>
        <label className="sopt">
          <input
            type="checkbox"
            checked={settings.notifyUpdates}
            onChange={(event) => props.onSetOption('notifyUpdates', event.target.checked)}
          />
          <span>Уведомлять о новых версиях</span>
        </label>
      </div>

      <div className="sblock">
        <div className="sblock__title">Данные</div>
        <div className="sbtns">
          <button type="button" className="btn" onClick={props.onOpenData}>
            Открыть папку с шаблонами
          </button>
          <button type="button" className="btn" onClick={props.onOpenLogs}>
            Открыть папку с логами
          </button>
        </div>
      </div>
    </div>
  )
}

export type { FileRow }
