/**
 * Минимальный парсер Valve KeyValues - только чтение.
 * Порт legacy/app/vdf.py.
 */

export interface VdfDict {
  [key: string]: VdfValue
}
export type VdfValue = string | VdfDict

export class VdfError extends Error {}

export function parseBytes(data: Buffer): VdfDict {
  return parse(data.toString('utf8'))
}

export function parse(text: string): VdfDict {
  try {
    return parseInternal(text, true)
  } catch (error) {
    // Dota 2 пишет одиночный обратный слэш без экранирования ("\"),
    // и строка из-за него не закрывается. Читаем такие файлы вторым проходом.
    const first = error
    try {
      return parseInternal(text, false)
    } catch {
      throw first
    }
  }
}

function parseInternal(text: string, escapeQuote: boolean): VdfDict {
  const tokens = tokenize(text, escapeQuote)
  const [result, index] = parseBlock(tokens, 0)
  if (index !== tokens.length) {
    throw new VdfError(`Неожиданный токен: ${JSON.stringify(tokens[index])}`)
  }
  return result
}

function tokenize(text: string, escapeQuote: boolean): string[] {
  const tokens: string[] = []
  let i = 0
  const n = text.length
  while (i < n) {
    const ch = text[i]
    if (/\s/.test(ch)) {
      i += 1
    } else if (ch === '/' && i + 1 < n && text[i + 1] === '/') {
      const end = text.indexOf('\n', i)
      i = end === -1 ? n : end + 1
    } else if (ch === '{' || ch === '}') {
      tokens.push(ch)
      i += 1
    } else if (ch === '"') {
      const [value, next] = readQuoted(text, i + 1, escapeQuote)
      tokens.push(value)
      i = next
    } else {
      const start = i
      while (i < n && !/\s/.test(text[i]) && !'{}"'.includes(text[i])) {
        i += 1
      }
      const token = text.slice(start, i)
      // Условные суффиксы вида [$WIN32] не нужны для чтения значений.
      if (!token.startsWith('[')) {
        tokens.push(token)
      }
    }
  }
  return tokens
}

function readQuoted(text: string, start: number, escapeQuote: boolean): [string, number] {
  const chars: string[] = []
  let i = start
  const n = text.length
  while (i < n) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < n) {
      const next = text[i + 1]
      if (!escapeQuote && next === '"') {
        // Обратный слэш перед кавычкой - обычный символ, не экранирование.
        chars.push('\\')
        i += 1
        continue
      }
      chars.push(next === 'n' ? '\n' : next === 't' ? '\t' : next === 'r' ? '\r' : next)
      i += 2
    } else if (ch === '"') {
      return [chars.join(''), i + 1]
    } else {
      chars.push(ch)
      i += 1
    }
  }
  throw new VdfError('Незакрытая кавычка')
}

function parseBlock(tokens: string[], start: number): [VdfDict, number] {
  const result: VdfDict = {}
  let i = start
  while (i < tokens.length) {
    const token = tokens[i]
    if (token === '}') {
      return [result, i + 1]
    }
    if (token === '{') {
      throw new VdfError('Блок без ключа')
    }
    const key = token
    i += 1
    if (i >= tokens.length) {
      throw new VdfError(`Ключ без значения: ${JSON.stringify(key)}`)
    }
    let value: VdfValue
    if (tokens[i] === '{') {
      const [block, next] = parseBlock(tokens, i + 1)
      value = block
      i = next
    } else {
      value = tokens[i]
      i += 1
    }
    result[key] = value
  }
  return [result, i]
}
