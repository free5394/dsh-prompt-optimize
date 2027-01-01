/** 结构化输出解析第一层：字符串感知的顶层 JSON 扫描、原生解析与轻量语法修复。 */
export type JsonParseLevel = 'native' | 'repaired'

export type ScannedJson = {
  start: number
  end: number
  text: string
}

export type JsonParseSuccess = {
  ok: true
  value: unknown
  parseLevel: JsonParseLevel
  rawText: string
  candidate: string
  repairActions: string[]
}

export type JsonParseFailureCode = 'JSON_SCANNER_MISS' | 'JSON_SYNTAX' | 'JSON_REPAIR_FAILED'

export type JsonParseFailure = {
  ok: false
  failedLevel: 2 | 3
  errorCode: JsonParseFailureCode
  rawText: string
}

export type JsonParseOutcome = JsonParseSuccess | JsonParseFailure

/** 依次扫描文本中每个括号平衡的顶层 JSON 对象/数组，字符串内部的括号与代码块不会干扰。 */
function* topLevelJsonCandidates(raw: string): Generator<ScannedJson> {
  let cursor = 0
  while (cursor < raw.length) {
    const objectStart = raw.indexOf('{', cursor)
    const arrayStart = raw.indexOf('[', cursor)
    let start = -1
    if (objectStart === -1) start = arrayStart
    else if (arrayStart === -1) start = objectStart
    else start = Math.min(objectStart, arrayStart)
    if (start === -1) return
    let depth = 0
    let inString = false
    let escaped = false
    let end = -1
    for (let index = start; index < raw.length; index += 1) {
      const character = raw[index]
      if (inString) {
        if (escaped) escaped = false
        else if (character === '\\') escaped = true
        else if (character === '"') inString = false
        continue
      }
      if (character === '"') {
        inString = true
        continue
      }
      if (character === '{' || character === '[') depth += 1
      else if (character === '}' || character === ']') {
        depth -= 1
        if (depth === 0) {
          end = index + 1
          break
        }
      }
    }
    if (end === -1) return
    yield { start, end, text: raw.slice(start, end) }
    cursor = end
  }
}

/** 在任意文本中定位第一个括号平衡的顶层 JSON 对象/数组，字符串内部的括号与代码块不会干扰。 */
export function scanTopLevelJson(raw: string): ScannedJson | null {
  for (const candidate of topLevelJsonCandidates(raw)) return candidate
  return null
}

/** 轻量语法修复：去除 BOM/首尾空白、字符串外智能双引号、尾随逗号。 */
export function repairJsonText(text: string): { text: string; actions: string[] } {
  const actions: string[] = []
  let working = text
  if (working.charCodeAt(0) === 0xfeff) {
    working = working.slice(1)
    actions.push('bom')
  }
  const trimmed = working.trim()
  if (trimmed !== working) actions.push('trim')
  working = trimmed

  let quoted = ''
  let inString = false
  let curlyString = false
  let escaped = false
  for (const character of working) {
    if (inString) {
      if (escaped) {
        quoted += character
        escaped = false
        continue
      }
      if (character === '\\') {
        quoted += character
        escaped = true
        continue
      }
      if (character === '"') {
        if (curlyString) {
          // 中文引号开启的字符串内嵌未转义 ASCII 双引号：按内容转义，不提前闭合字符串。
          quoted += '\\"'
          continue
        }
        quoted += character
        inString = false
        continue
      }
      // 只有由中文引号开启的字符串才接受中文右引号闭合；ASCII 双引号内的中文右引号按原文字面保留。
      if (character === '\u201d' && curlyString) {
        quoted += '"'
        inString = false
        curlyString = false
        continue
      }
      quoted += character
      continue
    }
    if (character === '"') {
      inString = true
      curlyString = false
      quoted += character
      continue
    }
    if (character === '\u201c' || character === '\u201d') {
      quoted += '"'
      inString = true
      curlyString = true
      continue
    }
    quoted += character
  }
  if (quoted !== working) {
    actions.push('smart_quotes')
    working = quoted
  }

  let withoutTrailing = ''
  inString = false
  escaped = false
  let removedComma = false
  for (let index = 0; index < working.length; index += 1) {
    const character = working[index]
    if (inString) {
      withoutTrailing += character
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') inString = false
      continue
    }
    if (character === '"') {
      inString = true
      withoutTrailing += character
      continue
    }
    if (character === ',') {
      let next = index + 1
      while (next < working.length && /\s/.test(working[next] ?? '')) next += 1
      const following = working[next]
      if (following === '}' || following === ']') {
        removedComma = true
        continue
      }
    }
    withoutTrailing += character
  }
  if (removedComma) {
    actions.push('trailing_comma')
    working = withoutTrailing
  }
  return { text: working, actions }
}

function tryParse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false }
  }
}

/** 按 扫描 → 原生解析 → 轻量修复 的层级解析结构化输出，失败时给出稳定错误码与失败层级。 */
export function parseStructuredJson(raw: string): JsonParseOutcome {
  const rawText = raw
  const trimmed = raw.trim()
  const direct = tryParse(trimmed)
  if (direct.ok) {
    return { ok: true, value: direct.value, parseLevel: 'native', rawText, candidate: trimmed, repairActions: [] }
  }
  let sawCandidate = false
  let repairedFailure = false
  for (const scanned of topLevelJsonCandidates(raw)) {
    sawCandidate = true
    const actions = scanned.text === trimmed ? [] : ['scanner']
    const scannedParse = tryParse(scanned.text)
    if (scannedParse.ok) {
      return {
        ok: true,
        value: scannedParse.value,
        parseLevel: 'repaired',
        rawText,
        candidate: scanned.text,
        repairActions: actions,
      }
    }
    const repaired = repairJsonText(scanned.text)
    if (repaired.actions.length > 0) {
      const repairedParse = tryParse(repaired.text)
      if (repairedParse.ok) {
        return {
          ok: true,
          value: repairedParse.value,
          parseLevel: 'repaired',
          rawText,
          candidate: repaired.text,
          repairActions: [...actions, ...repaired.actions],
        }
      }
      repairedFailure = true
    }
  }
  if (!sawCandidate) {
    return { ok: false, failedLevel: 2, errorCode: 'JSON_SCANNER_MISS', rawText }
  }
  if (repairedFailure) {
    return { ok: false, failedLevel: 3, errorCode: 'JSON_REPAIR_FAILED', rawText }
  }
  return { ok: false, failedLevel: 2, errorCode: 'JSON_SYNTAX', rawText }
}
