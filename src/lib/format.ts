export const CATS = ['keys', 'game', 'video', 'guides', 'legacy']

export const CAT_LABEL: Record<string, string> = {
  keys: 'Кнопки',
  game: 'Игровые настройки',
  video: 'Видео',
  guides: 'Гайды и группы',
  legacy: 'Старый config.cfg',
}

const FILES = ['файл', 'файла', 'файлов']

const WIDE_KEYS: Record<string, number> = {
  'Пробел': 1,
  'Shift': 1,
  'Ctrl': 1,
  'Alt': 1,
  'Enter': 1,
  'Tab': 1,
  'Esc': 1,
}

export function plural(count: number, forms: string[] = FILES): string {
  const n10 = count % 10
  const n100 = count % 100
  if (n10 === 1 && n100 !== 11) return forms[0]
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1]
  return forms[2]
}

function fmtNum(value: number): string {
  return value.toFixed(1).replace('.', ',')
}

export function fmtSize(bytes: number): string {
  const value = Number(bytes) || 0
  if (value < 1024) return `${value} Б`
  const kb = value / 1024
  return kb < 1024 ? `${fmtNum(kb)} КБ` : `${fmtNum(kb / 1024)} МБ`
}

export function totalSize(files: Array<{ size: number }>): number {
  return files.reduce((sum, file) => sum + (Number(file.size) || 0), 0)
}

export function fmtDate(iso: string | null): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''))
  return match ? `${match[3]}.${match[2]}.${match[1]}` : String(iso ?? '')
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

export function todayShort(): string {
  const now = new Date()
  return `${pad(now.getDate())}.${pad(now.getMonth() + 1)}`
}

export function isWideKey(key: string): boolean {
  return Boolean(WIDE_KEYS[key])
}
