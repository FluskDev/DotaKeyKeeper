import { fmtDate } from '../lib/format'
import type { AppState } from '../types'
import { Ico } from './Icons'

interface Props {
  state: AppState
  onSelectTemplate: (id: string | null) => void
  onSave: () => void
  onApply: () => void
  onRollback: () => void
  onMain: () => void
  onOverwrite: () => void
  onRename: () => void
  onDelete: () => void
  onExport: () => void
  onImport: () => void
}

export function Sidebar(props: Props) {
  const { state } = props
  const template = state.templates.find((item) => item.id === state.selectedTemplateId) ?? null
  const running = Boolean(state.game?.running)
  const liveSelected = state.selectedTemplateId === null

  return (
    <aside className="side">
      <div className="side__head">
        <h2 className="cap">Шаблоны</h2>
        <span className="side__count" id="tplCount">
          {state.templates.length ? String(state.templates.length) : ''}
        </span>
      </div>

      <div
        className="tpl-list"
        id="tplList"
        role="listbox"
        onClick={(event) => {
          const row = (event.target as HTMLElement).closest('.tpl') as HTMLElement | null
          if (row) props.onSelectTemplate(row.dataset.id || null)
        }}
      >
        <div
          className={`tpl tpl--live${liveSelected ? ' is-selected' : ''}`}
          role="option"
          tabIndex={liveSelected ? 0 : -1}
          aria-selected={liveSelected}
          data-id=""
        >
          <div className="tpl__name">
            <span>Текущие настройки</span>
          </div>
          <div className="tpl__meta">
            <span>то, что сейчас в игре</span>
          </div>
        </div>

        {!state.templates.length ? (
          <div className="list-empty">
            <b>Шаблонов пока нет</b>Нажмите «Сохранить текущие», чтобы забрать раскладку с
            аккаунта, или «Импорт…».
          </div>
        ) : (
          state.templates.map((item) => {
            const selected = item.id === state.selectedTemplateId
            const other = item.accountId !== state.selectedAccountId
            return (
              <div
                key={item.id}
                className={`tpl${selected ? ' is-selected' : ''}${other ? ' is-other' : ''}`}
                role="option"
                tabIndex={selected ? 0 : -1}
                aria-selected={selected}
                data-id={item.id}
              >
                <div className="tpl__name">
                  <span>{item.name}</span>
                  {item.main ? (
                    <span className="tpl__star" title="Основной профиль">
                      ★
                    </span>
                  ) : null}
                  {item.videoForeign ? (
                    <span className="tpl__warn" title="Видео-настройки с другого компьютера">
                      <Ico name="i-alert" />
                    </span>
                  ) : null}
                </div>
                <div className="tpl__meta">
                  {item.accountNick && item.accountNick !== '-' ? <span>{item.accountNick}</span> : null}
                  <span className="mono">{fmtDate(item.created)}</span>
                  {item.updated ? (
                    <span>
                      обновлён <span className="mono">{fmtDate(item.updated)}</span>
                    </span>
                  ) : null}
                </div>
              </div>
            )
          })
        )}
      </div>

      <div className="side__hint" id="sideHint" hidden={!running}>
        <Ico name="i-alert" />
        <span>Закройте Dota 2, чтобы применить шаблон или вернуть настройки.</span>
      </div>

      <div className="actions">
        <button
          type="button"
          className="btn btn--wine actions__wide"
          id="btnSave"
          disabled={!state.selectedAccountId}
          onClick={props.onSave}
        >
          Сохранить текущие
        </button>
        <button
          type="button"
          className="btn btn--gold"
          id="btnApply"
          disabled={!template || running}
          title={
            running
              ? 'Dota 2 запущена - применение недоступно'
              : template
                ? `Применить шаблон "${template.name}"`
                : 'Выберите шаблон'
          }
          onClick={props.onApply}
        >
          Применить
        </button>
        <button
          type="button"
          className="btn"
          id="btnRollback"
          disabled={!state.rollback || running}
          title={
            running
              ? 'Dota 2 запущена - применение недоступно'
              : state.rollback
                ? `Вернуть настройки до применения "${state.rollback.templateName}"`
                : 'Точки возврата нет'
          }
          onClick={props.onRollback}
        >
          <Ico name="i-undo" />
          Вернуть как было
        </button>
        <button
          type="button"
          className="btn"
          id="btnMain"
          disabled={!template}
          onClick={props.onMain}
        >
          {template && template.main ? 'Снять основной' : 'Сделать основным'}
        </button>
        <button
          type="button"
          className="btn"
          id="btnOverwrite"
          disabled={!template}
          onClick={props.onOverwrite}
        >
          Перезаписать из игры
        </button>
        <button
          type="button"
          className="btn"
          id="btnRename"
          disabled={!template}
          onClick={props.onRename}
        >
          Переименовать
        </button>
        <button
          type="button"
          className="btn"
          id="btnDelete"
          disabled={!template}
          onClick={props.onDelete}
        >
          Удалить
        </button>
        <button
          type="button"
          className="btn"
          id="btnExport"
          disabled={!template}
          onClick={props.onExport}
        >
          Экспорт…
        </button>
        <button
          type="button"
          className="btn"
          id="btnImport"
          disabled={!state.accounts.length}
          onClick={props.onImport}
        >
          Импорт…
        </button>
      </div>
    </aside>
  )
}
