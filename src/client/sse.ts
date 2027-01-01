import {
  ERROR_CODES,
  STREAM_EVENT_NAMES,
  COMPARE_STREAM_EVENT_NAMES,
  type PromptErrorCode,
  type PromptMode,
  type StreamEvent,
  type UsageSummary,
  type CompareSide,
  type CompareStreamEvent,
} from '../shared/contract.ts'

export type SseFrame = { event: string; data: string }
export type SseParser = { push(chunk: string): void; flush(): void }

const BOUNDARIES = ['\r\n\r\n', '\n\n', '\r\r'] as const
const KNOWN_ERROR_CODES = new Set<string>(Object.values(ERROR_CODES))

function findBoundary(text: string): { index: number; length: number } | null {
  let found: { index: number; length: number } | null = null
  for (const boundary of BOUNDARIES) {
    const index = text.indexOf(boundary)
    if (index !== -1 && (found === null || index < found.index)) found = { index, length: boundary.length }
  }
  return found
}

function parseBlock(block: string): SseFrame | null {
  let event = ''
  const dataLines: string[] = []
  for (const rawLine of block.split(/\r\n|\n|\r/)) {
    if (rawLine.length === 0 || rawLine.startsWith(':')) continue
    const colon = rawLine.indexOf(':')
    const field = colon === -1 ? rawLine : rawLine.slice(0, colon)
    let value = colon === -1 ? '' : rawLine.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') event = value
    else if (field === 'data') dataLines.push(value)
  }
  if (dataLines.length === 0) return null
  return { event: event || 'message', data: dataLines.join('\n') }
}

/** 增量 SSE 解析器：跨分片缓冲，按空行切事件，忽略注释行。 */
export function createSseParser(onEvent: (frame: SseFrame) => void): SseParser {
  let buffer = ''
  const drain = (): void => {
    let boundary = findBoundary(buffer)
    while (boundary !== null) {
      const block = buffer.slice(0, boundary.index)
      buffer = buffer.slice(boundary.index + boundary.length)
      if (block.length > 0) {
        const frame = parseBlock(block)
        if (frame) onEvent(frame)
      }
      boundary = findBoundary(buffer)
    }
  }
  return {
    push(chunk: string): void {
      if (chunk.length === 0) return
      buffer += chunk
      drain()
    },
    flush(): void {
      const rest = buffer
      buffer = ''
      if (rest.length > 0) {
        const frame = parseBlock(rest)
        if (frame) onEvent(frame)
      }
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readUsage(value: unknown): UsageSummary | null {
  if (!isRecord(value)) return null
  const inputTokens = readNumber(value.inputTokens) ?? 0
  const outputTokens = readNumber(value.outputTokens) ?? 0
  const totalTokens = readNumber(value.totalTokens) ?? inputTokens + outputTokens
  const reasoningTokens = readNumber(value.reasoningTokens)
  if (reasoningTokens === null) return { inputTokens, outputTokens, totalTokens }
  return { inputTokens, outputTokens, totalTokens, reasoningTokens }
}

function isErrorCode(value: unknown): value is PromptErrorCode {
  return typeof value === 'string' && KNOWN_ERROR_CODES.has(value)
}

/** 把 SSE 帧解码为稳定流事件；未知、畸形或 `[DONE]` 帧返回 null。 */
export function parseStreamEvent(frame: SseFrame): StreamEvent | null {
  if (frame.data === '[DONE]') return null
  let parsed: unknown
  try {
    parsed = JSON.parse(frame.data)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  const candidate = typeof parsed.type === 'string' ? parsed.type : frame.event
  if (!(STREAM_EVENT_NAMES as readonly string[]).includes(candidate)) return null
  switch (candidate) {
    case 'meta': {
      const mode: PromptMode = parsed.mode === 'system' ? 'system' : 'user'
      return {
        type: 'meta',
        requestId: readString(parsed.requestId),
        mode,
        templateId: readString(parsed.templateId),
        provider: readString(parsed.provider),
        model: readString(parsed.model),
      }
    }
    case 'reasoning':
      return typeof parsed.text === 'string' ? { type: 'reasoning', text: parsed.text } : null
    case 'delta':
      return typeof parsed.text === 'string' ? { type: 'delta', text: parsed.text } : null
    case 'usage': {
      const usage = readUsage(parsed.usage)
      return usage ? { type: 'usage', usage } : null
    }
    case 'done': {
      const durationMs = readNumber(parsed.durationMs) ?? 0
      const ttftMs = readNumber(parsed.ttftMs)
      return {
        type: 'done',
        finishReason: readString(parsed.finishReason),
        stopped: parsed.stopped === true,
        usage: readUsage(parsed.usage),
        durationMs,
        ttftMs,
      }
    }
    case 'error':
      return isErrorCode(parsed.code) ? { type: 'error', code: parsed.code } : null
    default:
      return null
  }
}

/** 持续读取响应体，逐帧回调；取消时由调用方 abort signal 触发 reader 抛错。 */
export async function readSseStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: StreamEvent) => void,
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const parser = createSseParser((frame) => {
    const event = parseStreamEvent(frame)
    if (event) onEvent(event)
  })
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parser.push(decoder.decode(value, { stream: true }))
    }
    parser.push(decoder.decode())
    parser.flush()
  } finally {
    reader.releaseLock()
  }
}

/** 把 SSE 帧解码为双栏实测事件；未知、畸形或 `[DONE]` 帧返回 null。 */
export function parseCompareStreamEvent(frame: SseFrame): CompareStreamEvent | null {
  if (frame.data === '[DONE]') return null
  let parsed: unknown
  try {
    parsed = JSON.parse(frame.data)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  const candidate = typeof parsed.type === 'string' ? parsed.type : frame.event
  if (!(COMPARE_STREAM_EVENT_NAMES as readonly string[]).includes(candidate)) return null
  const side: CompareSide | null =
    parsed.side === 'original' ? 'original' : parsed.side === 'current' ? 'current' : null
  switch (candidate) {
    case 'meta': {
      const sides = isRecord(parsed.sides) ? parsed.sides : {}
      const readSide = (value: unknown): { provider: string; model: string } =>
        isRecord(value)
          ? { provider: readString(value.provider), model: readString(value.model) }
          : { provider: '', model: '' }
      return {
        type: 'meta',
        requestId: readString(parsed.requestId),
        sides: { original: readSide(sides.original), current: readSide(sides.current) },
      }
    }
    case 'reasoning':
      return side && typeof parsed.text === 'string' ? { type: 'reasoning', side, text: parsed.text } : null
    case 'delta':
      return side && typeof parsed.text === 'string' ? { type: 'delta', side, text: parsed.text } : null
    case 'usage': {
      const usage = readUsage(parsed.usage)
      return side && usage ? { type: 'usage', side, usage } : null
    }
    case 'done': {
      if (!side) return null
      return {
        type: 'done',
        side,
        finishReason: readString(parsed.finishReason),
        stopped: parsed.stopped === true,
        usage: readUsage(parsed.usage),
        durationMs: readNumber(parsed.durationMs) ?? 0,
        ttftMs: readNumber(parsed.ttftMs),
      }
    }
    case 'error':
      return side && isErrorCode(parsed.code) ? { type: 'error', side, code: parsed.code } : null
    default:
      return null
  }
}

/** 持续读取双栏实测响应体，逐帧回调。 */
export async function readCompareSseStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: CompareStreamEvent) => void,
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const parser = createSseParser((frame) => {
    const event = parseCompareStreamEvent(frame)
    if (event) onEvent(event)
  })
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parser.push(decoder.decode(value, { stream: true }))
    }
    parser.push(decoder.decode())
    parser.flush()
  } finally {
    reader.releaseLock()
  }
}
