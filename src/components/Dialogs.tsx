import { useEffect, useRef, useState } from 'react'

import { CAT_LABEL, CATS, fmtSize, plural, todayShort, totalSize } from '../lib/format'
import type { AppState, DialogState } from '../types'
import { Ico } from './Icons'

interface Props {
  state: AppState
  dialog: DialogState
  onClose: () => void
  onApply: (templateId: string, categories: string[]) => void
  onSaveName: (name: string) => void
  onRename: (templateId: string, name: string) => void
  onDelete: (templateId: string) => void
  onOverwrite: (templateId: string) => void
  onInstallUpdate: () => void
}

export function Dialogs(props: Props) {
  const { state, dialog } = props
  const template = state.templates.find((item) => item.id === dialog.templateId) ?? null

  return (
    <div className="overlay" id="overlay" onMouseDown={(event) => {
      if (event.target === event.currentTarget) props.onClose()
    }}>
      <div
        className={`dialog${dialog.kind === 'name' || dialog.kind === 'delete' || dialog.kind === 'overwrite' ? ' dialog--narrow' : ''}`}
        id="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialogTitle"
      >
        {dialog.kind === 'apply' && template ? (
          <ApplyDialog {...props} template={template} />
        ) : null}
        {dialog.kind === 'name' ? <NameDialog {...props} /> : null}
        {dialog.kind === 'delete' && template ? <DeleteDialog {...props} template={template} /> : null}
        {dialog.kind === 'video' && template ? <VideoDialog {...props} template={template} /> : null}
        {dialog.kind === 'overwrite' && template ? (
          <OverwriteDialog {...props} template={template} />
        ) : null}
        {dialog.kind === 'update' ? <UpdateDialog {...props} /> : null}
      </div>
    </div>
  )
}

function Head({ title, icon }: { title: string; icon?: string }) {
  return (
    <div className="dialog__head">
      {icon ? (
        <span className="dialog__ico">
          <Ico name={icon} />
        </span>
      ) : null}
      <h2 className="dialog__title" id="dialogTitle">
        {title}
      </h2>
    </div>
  )
}

function ApplyDialog(props: Props & { template: AppState['templates'][number] }) {
  const { state, dialog, template } = props
  const groups = new Map<string, { count: number; size: number }>()
  state.files.forEach((file) => {
    const item = groups.get(file.category) ?? { count: 0, size: 0 }
    item.count += 1
    item.size += Number(file.size) || 0
    groups.set(file.category, item)
  })
  const preselect = dialog.preselect ?? CATS
  const account = state.accounts.find((item) => item.id === state.selectedAccountId) ?? null

  const [checked, setChecked] = useState<string[]>(() =>
    CATS.filter((category) => {
      const group = groups.get(category)
      return Boolean(group && group.count > 0 && preselect.includes(category))
    }),
  )

  const toggle = (category: string) => {
    setChecked((current) =>
      current.includes(category) ? current.filter((item) => item !== category) : [...current, category],
    )
  }

  const total = checked.reduce((sum, category) => sum + (groups.get(category)?.count ?? 0), 0)

  return (
    <>
      <Head title="Применить шаблон" />
      <div className="dialog__body">
        <p className="dlg-lead">
          Шаблон <b>«{template.name}»</b> будет записан в настройки аккаунта{' '}
          <b>{account ? account.nick : '-'}</b>
          {account ? ` (ID ${account.id})` : ''}.
        </p>
        <div style={{ marginTop: 12 }}>
          {CATS.map((category) => {
            const group = groups.get(category) ?? { count: 0, size: 0 }
            const on = checked.includes(category)
            const flag =
              category === 'video' && template.videoForeign ? (
                <span className="cat__flag">с другого ПК</span>
              ) : null
            return (
              <label
                key={category}
                className={`cat${on ? '' : ' is-off'}${flag ? ' is-flag' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!group.count}
                  onChange={() => toggle(category)}
                />
                <span className="cat__box">
                  <Ico name="i-check" />
                </span>
                <span className="cat__name">
                  {CAT_LABEL[category]}
                  {flag}
                </span>
                <span className="cat__meta">
                  {group.count ? `${group.count} ${plural(group.count)}` : 'нет файлов'}
                </span>
                <span className="cat__size">{group.count ? fmtSize(group.size) : ''}</span>
              </label>
            )
          })}
        </div>
        <p className="dlg-note">
          Перед записью сохраняется точка возврата: «Вернуть как было» вернёт то, что лежит на
          аккаунте сейчас.
        </p>
      </div>
      <div className="dialog__foot">
        <button type="button" className="btn" onClick={props.onClose}>
          Отмена
        </button>
        <button
          type="button"
          className="btn btn--wine"
          disabled={total === 0}
          onClick={() => props.onApply(template.id, checked)}
        >
          Применить · {total}
        </button>
      </div>
    </>
  )
}

function NameDialog(props: Props) {
  const { state, dialog } = props
  const save = dialog.mode !== 'rename'
  const account = state.accounts.find((item) => item.id === state.selectedAccountId) ?? null
  const template = state.templates.find((item) => item.id === dialog.templateId) ?? null
  const initial = save
    ? `${account ? account.nick : 'Раскладка'} - ${todayShort()}`
    : (template?.name ?? '')

  const [value, setValue] = useState(initial)
  const [invalid, setInvalid] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const submit = () => {
    const name = value.trim()
    if (!name) {
      setInvalid(true)
      inputRef.current?.focus()
      return
    }
    if (save) {
      props.onSaveName(name)
    } else if (template) {
      props.onRename(template.id, name)
    }
  }

  const files = state.current?.files ?? state.files.length
  const size = state.current?.size ?? totalSize(state.files)

  return (
    <>
      <Head title={save ? 'Сохранить текущие настройки' : 'Переименовать шаблон'} />
      <div className="dialog__body">
        <p className="dlg-lead">
          {save ? (
            <>
              Шаблон заберёт раскладку и настройки с аккаунта <b>{account ? account.nick : '-'}</b>.
            </>
          ) : (
            <>
              Новое название для шаблона <b>«{template?.name ?? ''}»</b>.
            </>
          )}
        </p>
        <label className="field" style={{ marginTop: 14 }}>
          <span className="field__label">Название шаблона</span>
          <input
            ref={inputRef}
            className={`input${invalid ? ' is-invalid' : ''}`}
            type="text"
            maxLength={60}
            value={value}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setValue(event.target.value)
              setInvalid(false)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit()
            }}
          />
        </label>
        {save && files ? (
          <p className="dlg-note">
            Файлов: {files} · {fmtSize(size)}
          </p>
        ) : null}
      </div>
      <div className="dialog__foot">
        <button type="button" className="btn" onClick={props.onClose}>
          Отмена
        </button>
        <button type="button" className="btn btn--wine" onClick={submit}>
          {save ? 'Сохранить' : 'Переименовать'}
        </button>
      </div>
    </>
  )
}

function DeleteDialog(props: Props & { template: AppState['templates'][number] }) {
  const { template } = props
  const meta = template.files
    ? ` (${template.files} ${plural(template.files)}, ${fmtSize(template.size)})`
    : ''
  return (
    <>
      <Head title="Удалить шаблон?" />
      <div className="dialog__body">
        <p className="dlg-lead">
          Шаблон <b>«{template.name}»</b> будет удалён вместе с файлами{meta}.
        </p>
        <p className="dlg-note">
          Отменить удаление нельзя. Настройки на аккаунте и точка возврата не затрагиваются.
        </p>
      </div>
      <div className="dialog__foot">
        <button type="button" className="btn" autoFocus onClick={props.onClose}>
          Отмена
        </button>
        <button type="button" className="btn btn--danger" onClick={() => props.onDelete(template.id)}>
          Удалить
        </button>
      </div>
    </>
  )
}

function VideoDialog(props: Props & { template: AppState['templates'][number] }) {
  const { template } = props
  const info = template.videoInfo ?? { saved: 'неизвестно', local: 'неизвестно' }
  return (
    <>
      <Head title="Видео-настройки с другого компьютера" icon="i-alert" />
      <div className="dialog__body">
        <p className="dlg-lead">
          В шаблоне <b>«{template.name}»</b> видео-настройки сохранены на другом компьютере.
        </p>
        <dl className="cmp">
          <dt>В шаблоне</dt>
          <dd>{info.saved || 'неизвестно'}</dd>
          <dt>На этом компьютере</dt>
          <dd>{info.local || 'неизвестно'}</dd>
        </dl>
        <p className="dlg-note dlg-note--warn">
          После применения игра может сбросить разрешение и частоту обновления.
        </p>
      </div>
      <div className="dialog__foot">
        <button type="button" className="btn" onClick={props.onClose}>
          Отмена
        </button>
        <span className="spacer" />
        <button
          type="button"
          className="btn"
          onClick={() => props.onApply(template.id, CATS.filter((item) => item !== 'video'))}
        >
          Применить без видео
        </button>
        <button type="button" className="btn btn--gold" onClick={() => props.onApply(template.id, CATS)}>
          Применить с видео
        </button>
      </div>
    </>
  )
}

function OverwriteDialog(props: Props & { template: AppState['templates'][number] }) {
  const { template } = props
  return (
    <>
      <Head title="Перезаписать из игры?" />
      <div className="dialog__body">
        <p className="dlg-lead">
          Содержимое шаблона <b>«{template.name}»</b> будет заменено текущими настройками игры.
        </p>
        <p className="dlg-note">
          Название и дата создания сохранятся. Прежнее содержимое шаблона восстановить нельзя.
        </p>
      </div>
      <div className="dialog__foot">
        <button type="button" className="btn" autoFocus onClick={props.onClose}>
          Отмена
        </button>
        <button
          type="button"
          className="btn btn--wine"
          onClick={() => props.onOverwrite(template.id)}
        >
          Перезаписать
        </button>
      </div>
    </>
  )
}

function UpdateDialog(props: Props) {
  const { state } = props
  const update = state.settings.update
  return (
    <>
      <Head title="Обновление приложения" />
      <div className="dialog__body">
        <p className="dlg-lead">
          Будет скачана версия <b>{update.version}</b>
          {update.size ? ` (${update.size})` : ''}.
        </p>
        <p className="dlg-note">
          Приложение закроется, обновится и запустится заново. Шаблоны и настройки сохранятся.
        </p>
        <div className="upd-progress">
          <div className="upd-progress__bar" style={{ width: '0%' }} />
          <span className="upd-progress__text">Скачивание…</span>
        </div>
      </div>
      <div className="dialog__foot">
        <button type="button" className="btn" autoFocus onClick={props.onClose}>
          Отмена
        </button>
        <button type="button" className="btn btn--gold" onClick={props.onInstallUpdate}>
          Скачать и обновить
        </button>
      </div>
    </>
  )
}
