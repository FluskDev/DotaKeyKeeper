/**
 * Мост между главным процессом и интерфейсом.
 * Заменяет legacy/ui/assets/js/bridge.js.
 */

import { contextBridge, ipcRenderer } from 'electron'

export interface Status {
  kind: 'ok' | 'info' | 'warn' | 'err'
  text: string
}

const api = {
  /** Вызывает действие бэкенда и возвращает {state, status}. */
  dispatch: (name: string, payload: Record<string, unknown>) =>
    ipcRenderer.invoke('dkk:dispatch', name, payload) as Promise<{
      state: unknown
      status: Status | null
    }>,
  /** Подписка на pushed-состояние (изменение статуса игры). */
  onState: (callback: (state: unknown) => void) => {
    const listener = (_event: unknown, state: unknown) => callback(state)
    ipcRenderer.on('dkk:state', listener)
    return () => ipcRenderer.off('dkk:state', listener)
  },
  /** Подписка на pushed-статус (прогресс обновления, ошибки). */
  onStatus: (callback: (status: Status) => void) => {
    const listener = (_event: unknown, status: Status) => callback(status)
    ipcRenderer.on('dkk:status', listener)
    return () => ipcRenderer.off('dkk:status', listener)
  },
}

contextBridge.exposeInMainWorld('dkk', api)

export type DkkApi = typeof api
