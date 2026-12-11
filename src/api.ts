import type { AppState, Status } from './types'

interface DkkBridge {
  dispatch: (
    name: string,
    payload: Record<string, unknown>,
  ) => Promise<{ state: AppState; status: Status | null }>
  onState: (callback: (state: AppState) => void) => () => void
  onStatus: (callback: (status: Status) => void) => () => void
}

declare global {
  interface Window {
    dkk: DkkBridge
  }
}

/** Вызывает действие бэкенда. */
export async function act(
  name: string,
  payload: Record<string, unknown> = {},
): Promise<{ state: AppState; status: Status | null }> {
  return window.dkk.dispatch(name, payload)
}

export function onState(callback: (state: AppState) => void): () => void {
  return window.dkk.onState(callback)
}

export function onStatus(callback: (status: Status) => void): () => void {
  return window.dkk.onStatus(callback)
}
