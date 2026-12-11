import type { AppState } from '../types'
import { Ico } from './Icons'

interface Props {
  state: AppState
  pickerOpen: boolean
  onTogglePicker: () => void
  onPickAccount: (id: string) => void
  onRefresh: () => void
  onPickFolder: () => void
}

export function Topbar({ state, pickerOpen, onTogglePicker, onPickAccount, onRefresh, onPickFolder }: Props) {
  const account = state.accounts.find((item) => item.id === state.selectedAccountId) ?? null
  const noAccounts = state.accounts.length === 0
  const running = Boolean(state.game?.running)
  const gameClass = running ? 'is-bad' : noAccounts ? '' : 'is-ok'
  const gameText = running
    ? 'Dota 2 запущена - применение недоступно'
    : noAccounts
      ? 'Статус Dota 2 неизвестен'
      : 'Dota 2 закрыта'

  return (
    <header className="topbar">
      <div className="picker" id="picker">
        <button
          type="button"
          className="picker__btn"
          id="pickerBtn"
          aria-haspopup="listbox"
          aria-expanded={pickerOpen}
          disabled={noAccounts}
          onClick={onTogglePicker}
        >
          <span className="picker__labels">
            <span className="picker__nick">{account ? account.nick : 'Аккаунты не найдены'}</span>
            <span className="picker__id">{account ? `ID ${account.id}` : ''}</span>
          </span>
          <svg className="picker__chev">
            <use href="#i-chev" />
          </svg>
        </button>
        <ul
          className="picker__list"
          id="pickerList"
          role="listbox"
          hidden={!pickerOpen}
          onClick={(event) => {
            const option = (event.target as HTMLElement).closest('.picker__opt') as HTMLElement | null
            if (!option) return
            onPickAccount(option.dataset.id ?? '')
          }}
        >
          {noAccounts ? (
            <li className="picker__empty">Аккаунты не найдены. Проверьте папку Steam.</li>
          ) : (
            state.accounts.map((item) => {
              const selected = item.id === state.selectedAccountId
              return (
                <li
                  key={item.id}
                  className={`picker__opt${selected ? ' is-selected' : ''}`}
                  role="option"
                  aria-selected={selected}
                  data-id={item.id}
                >
                  <span className="picker__nick">{item.nick}</span>
                  <span className="picker__id">ID {item.id}</span>
                  {item.active ? <span className="tag">активен</span> : null}
                </li>
              )
            })
          )}
        </ul>
      </div>

      <button type="button" className="btn" id="btnRefresh" disabled={noAccounts} onClick={onRefresh}>
        <Ico name="i-refresh" />
        Обновить
      </button>
      <button type="button" className="btn" id="btnFolder" onClick={onPickFolder}>
        <Ico name="i-folder" />
        Папка Steam…
      </button>

      <div className="topbar__spacer" />

      <div className={`gamestat ${gameClass}`} id="gameStatus" role="status">
        <span className="gamestat__dot" />
        <span className="gamestat__text" id="gameStatusText">
          {gameText}
        </span>
      </div>
    </header>
  )
}
