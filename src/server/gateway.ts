import {
  CONFIG_DEFAULTS,
  ERROR_CODES,
  resolveMaxInputChars,
  STREAM_TIMEOUTS,
  type CatalogModel,
  type CatalogReasoningEffort,
  type CatalogResponse,
  type ModelSelection,
  type PromptMode,
  type StreamEvent,
  type UsageSummary,
  type CompareStreamEvent,
  type CompareSide,
} from '../shared/contract.ts'
import { resolveDefaultTemplateId } from '../shared/template-meta.ts'
import { PromptError } from '../core/errors.ts'
import { ThinkStripper } from '../core/stream/think-stripper.ts'

export type HostTokenUsage = {
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  reasoningTokens?: number
}

export type HostFinishReason = { kind: string }

export type HostStreamChunk =
  | { type: 'text-delta'; text?: string }
  | { type: 'reasoning-delta'; text?: string }
  | { type: 'usage'; usage?: HostTokenUsage }
  | { type: 'finish'; reason?: HostFinishReason }
  | { type: string; [key: string]: unknown }

export type HostLlmModel = { provider?: string; id: string; name?: string; description?: string }
export type HostLlmProvider = { id: string; name?: string }

export type HostReasoningEffort = { id: string; name?: string; description?: string }
export type HostModelInfo = {
  reasoning?: { efforts?: readonly HostReasoningEffort[]; defaultEffort?: string }
}

export type HostLlmService = {
  listProviders?(): readonly HostLlmProvider[] | Promise<readonly HostLlmProvider[]>
  listModels(provider: string): Promise<readonly HostLlmModel[]> | readonly HostLlmModel[]
  resolveModelInfo?(provider: string, model: string): Promise<HostModelInfo> | HostModelInfo
  stream(options: Record<string, unknown>): AsyncIterable<HostStreamChunk>
}

export type HostDefaultModelService = {
  currentSelection?(): ModelSelection | null | undefined
}

export type GatewayLogger = {
  warn?(...args: unknown[]): void
  info?(...args: unknown[]): void
}

export type GatewayDeps = {
  llm?: HostLlmService
  defaultModel?: HostDefaultModelService
  logger?: GatewayLogger
  timeouts?: { firstTokenMs: number; idleMs: number; totalMs: number }
}

export type GatewaySelection = ModelSelection & { reasoningEffort?: string }

const EFFORT_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/

function cleanText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > maxLength) return undefined
  return trimmed
}

function sanitizeSelection(raw: unknown): ModelSelection | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const provider = cleanText(record.provider, 128)
  const model = cleanText(record.model, 256)
  if (!provider || !model) return null
  const selection: ModelSelection = { provider, model }
  const effort = cleanText(record.reasoningEffort, 64)
  if (effort && EFFORT_PATTERN.test(effort)) selection.reasoningEffort = effort
  return selection
}

export type CatalogConfig = {
  defaultMode?: PromptMode
  defaultTemplateId?: string
  maxInputChars?: number
  persistHistory?: boolean
}

/** 把宿主推理元数据收敛成目录结构；没有可用等级时整块省略。 */
function catalogReasoning(info: HostModelInfo | null | undefined): CatalogModel['reasoning'] {
  const raw = info?.reasoning
  if (!raw || !Array.isArray(raw.efforts)) return undefined
  const efforts: CatalogReasoningEffort[] = []
  for (const effort of raw.efforts) {
    if (!effort || typeof effort.id !== 'string' || !effort.id) continue
    const item: CatalogReasoningEffort = {
      id: effort.id,
      name: typeof effort.name === 'string' && effort.name ? effort.name : effort.id,
    }
    if (typeof effort.description === 'string' && effort.description) item.description = effort.description
    efforts.push(item)
  }
  if (efforts.length === 0) return undefined
  const defaultEffort =
    typeof raw.defaultEffort === 'string' && efforts.some((item) => item.id === raw.defaultEffort)
      ? raw.defaultEffort
      : undefined
  return defaultEffort ? { efforts, defaultEffort } : { efforts }
}

async function resolveCatalogReasoning(deps: GatewayDeps, item: CatalogModel): Promise<void> {
  if (!deps.llm?.resolveModelInfo) return
  try {
    const info = await deps.llm.resolveModelInfo(item.provider, item.model)
    const reasoning = catalogReasoning(info)
    if (reasoning) item.reasoning = reasoning
  } catch (error) {
    deps.logger?.warn?.('prompt-studio: resolveModelInfo failed', item.provider, item.model, error)
  }
}

/** 从宿主服务读取默认模型与全部提供方/模型；任何发现失败都收敛为可展示的目录。 */
export async function buildCatalog(
  deps: GatewayDeps,
  config: CatalogConfig = {},
  options: { includeReasoning?: boolean } = {},
): Promise<CatalogResponse> {
  const defaultSelection = sanitizeSelection(deps.defaultModel?.currentSelection?.())
  const models: CatalogModel[] = []
  if (deps.llm) {
    let providers: readonly HostLlmProvider[] = []
    try {
      providers = (await deps.llm.listProviders?.()) ?? []
    } catch (error) {
      deps.logger?.warn?.('prompt-studio: listProviders failed', error)
      providers = []
    }
    for (const provider of providers) {
      if (!provider || typeof provider.id !== 'string' || !provider.id) continue
      let entries: readonly HostLlmModel[] = []
      try {
        entries = (await deps.llm.listModels(provider.id)) ?? []
      } catch (error) {
        deps.logger?.warn?.('prompt-studio: listModels failed', provider.id, error)
        entries = []
      }
      for (const entry of entries) {
        if (!entry || typeof entry.id !== 'string' || !entry.id) continue
        const item: CatalogModel = {
          provider: provider.id,
          providerName: typeof provider.name === 'string' && provider.name ? provider.name : provider.id,
          model: entry.id,
          name: typeof entry.name === 'string' && entry.name ? entry.name : entry.id,
        }
        if (typeof entry.description === 'string' && entry.description) item.description = entry.description
        models.push(item)
      }
    }
  }
  if (
    defaultSelection &&
    !models.some((item) => item.provider === defaultSelection.provider && item.model === defaultSelection.model)
  ) {
    models.unshift({
      provider: defaultSelection.provider,
      providerName: defaultSelection.provider,
      model: defaultSelection.model,
      name: defaultSelection.model,
    })
  }
  if (options.includeReasoning !== false) {
    await Promise.all(models.map((item) => resolveCatalogReasoning(deps, item)))
  }
  const defaultMode = config.defaultMode ?? CONFIG_DEFAULTS.defaultMode
  return {
    defaultSelection,
    models,
    maxInputChars: resolveMaxInputChars(config.maxInputChars),
    defaultMode,
    defaultTemplateId: resolveDefaultTemplateId(defaultMode, config.defaultTemplateId),
    persistHistory: typeof config.persistHistory === 'boolean' ? config.persistHistory : CONFIG_DEFAULTS.persistHistory,
    templates: [],
  }
}

/** 解析并校验一次请求使用的模型：只能从宿主目录里选择，缺省跟随默认模型。 */
export async function resolveSelection(
  deps: GatewayDeps,
  requested: { provider?: unknown; model?: unknown; reasoningEffort?: unknown } | undefined,
): Promise<GatewaySelection> {
  const catalog = await buildCatalog(deps, {}, { includeReasoning: false })
  const requestedProvider = cleanText(requested?.provider, 128)
  const requestedModel = cleanText(requested?.model, 256)
  const explicitModel = Boolean(requestedProvider || requestedModel)
  let selection: ModelSelection | null = null
  if (explicitModel) {
    if (!requestedProvider || !requestedModel) throw new PromptError(ERROR_CODES.modelUnavailable, 503)
    if (!catalog.models.some((item) => item.provider === requestedProvider && item.model === requestedModel)) {
      throw new PromptError(ERROR_CODES.modelUnavailable, 503)
    }
    selection = { provider: requestedProvider, model: requestedModel }
  } else {
    selection = catalog.defaultSelection
  }
  if (!selection) throw new PromptError(ERROR_CODES.modelUnavailable, 503)
  const result: GatewaySelection = { provider: selection.provider, model: selection.model }
  const rawEffort = requested?.reasoningEffort
  if (rawEffort === null) {
    // null 表示用户显式选择「模型默认」，不再回填宿主默认推理强度。
    return result
  }
  if (rawEffort === undefined) {
    if (
      !explicitModel &&
      catalog.defaultSelection &&
      catalog.defaultSelection.provider === selection.provider &&
      catalog.defaultSelection.model === selection.model &&
      catalog.defaultSelection.reasoningEffort
    ) {
      result.reasoningEffort = catalog.defaultSelection.reasoningEffort
    }
    return result
  }
  const requestedEffort = cleanText(rawEffort, 64)
  if (!requestedEffort || !EFFORT_PATTERN.test(requestedEffort)) {
    throw new PromptError(ERROR_CODES.invalidRequest, 400)
  }
  if (deps.llm?.resolveModelInfo) {
    let info: HostModelInfo | null | undefined
    let resolvedOk = false
    try {
      info = await deps.llm.resolveModelInfo(selection.provider, selection.model)
      resolvedOk = true
    } catch (error) {
      deps.logger?.warn?.('prompt-studio: resolveModelInfo failed', selection.provider, selection.model, error)
      info = undefined
    }
    if (resolvedOk) {
      const reasoning = catalogReasoning(info)
      if (!reasoning || !reasoning.efforts.some((item) => item.id === requestedEffort)) {
        throw new PromptError(ERROR_CODES.invalidRequest, 400)
      }
    }
  }
  result.reasoningEffort = requestedEffort
  return result
}

function tokenCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
}

export function normalizeUsage(raw: HostTokenUsage | undefined): UsageSummary | null {
  if (!raw || typeof raw !== 'object') return null
  const inputTokens = tokenCount(raw.inputTokens)
  const outputTokens = tokenCount(raw.outputTokens)
  const cacheReadTokens = tokenCount(raw.cacheReadTokens)
  const cacheWriteTokens = tokenCount(raw.cacheWriteTokens)
  const totalTokens =
    typeof raw.totalTokens === 'number' && Number.isFinite(raw.totalTokens) && raw.totalTokens >= 0
      ? Math.floor(raw.totalTokens)
      : inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens
  const usage: UsageSummary = { inputTokens, outputTokens, totalTokens }
  if (typeof raw.reasoningTokens === 'number' && Number.isFinite(raw.reasoningTokens) && raw.reasoningTokens >= 0) {
    usage.reasoningTokens = Math.floor(raw.reasoningTokens)
  }
  return usage
}

const ABORT_SENTINEL = Symbol('prompt-studio-abort')

export type StreamOptimizationParams = {
  requestId: string
  mode: PromptMode
  templateId: string
  renderedTemplate: string
  /** 自定义模板的多角色消息；原始证据始终作为独立 user 消息追加在末尾。 */
  templateMessages?: Array<{ role: 'user' | 'assistant'; content: Array<{ type: 'text'; text: string }> }>
  evidence: string
  selection: GatewaySelection
  signal?: AbortSignal
}

type HostStreamEvent =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'usage'; usage: UsageSummary }
  | {
      type: 'end'
      finishKind: string
      usage: UsageSummary | null
      durationMs: number
      ttftMs: number | null
      abortCause: 'client' | 'timeout' | null
    }
  | {
      type: 'failure'
      error: unknown
      abortCause: 'client' | 'timeout' | null
      durationMs: number
      ttftMs: number | null
    }

type HostStreamParams = {
  selection: GatewaySelection
  system: string
  messages: Array<{ role: 'user' | 'assistant'; content: Array<{ type: 'text'; text: string }> }>
  signal?: AbortSignal
}

/**
 * 宿主 LLM 流式调用的共享脚手架：首字/空闲/总超时、外部取消、ThinkStripper 剥离与迭代器收尾。
 * 优化流式与评估非流式收集消费同一事件序列，差异只留在调用方的映射层。
 */
async function* streamHost(deps: GatewayDeps, params: HostStreamParams): AsyncGenerator<HostStreamEvent, void, void> {
  const timeouts = deps.timeouts ?? STREAM_TIMEOUTS
  const startedAt = Date.now()
  const { selection } = params
  const controller = new AbortController()
  let abortCause: 'client' | 'timeout' | null = null
  let abortListener: (() => void) | undefined
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  let resolveAborted: ((value: typeof ABORT_SENTINEL) => void) | undefined
  const abortedPromise = new Promise<typeof ABORT_SENTINEL>((resolve) => {
    resolveAborted = resolve
  })
  const trigger = (cause: 'client' | 'timeout'): void => {
    if (abortCause !== null) return
    abortCause = cause
    controller.abort()
    resolveAborted?.(ABORT_SENTINEL)
  }
  const armIdle = (ms: number): void => {
    if (idleTimer !== undefined) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => trigger('timeout'), ms)
  }
  deadlineTimer = setTimeout(() => trigger('timeout'), timeouts.totalMs)
  if (params.signal) {
    if (params.signal.aborted) trigger('client')
    else {
      abortListener = () => trigger('client')
      params.signal.addEventListener('abort', abortListener, { once: true })
    }
  }

  const stripper = new ThinkStripper()
  let usage: UsageSummary | null = null
  let finishKind = 'stop'
  let ttftMs: number | null = null
  let iterator: AsyncIterator<HostStreamChunk> | undefined
  let iteratorClosed = false
  let firstChunk = true
  const closeIterator = async (wait: boolean): Promise<void> => {
    if (!iterator || iteratorClosed) return
    iteratorClosed = true
    const current = iterator
    if (wait) {
      try {
        await current.return?.(undefined)
      } catch {
        // 迭代器收尾失败不影响已产出的结果。
      }
      return
    }
    // 超时或取消时上游可能仍卡在未决的 next()；不等待它的收尾，避免错误事件被拖住。
    void Promise.resolve(current.return?.(undefined)).catch(() => undefined)
  }

  try {
    if (!deps.llm) throw new PromptError(ERROR_CODES.modelUnavailable, 503)
    if (abortCause === null) {
      armIdle(timeouts.firstTokenMs)
      const options: Record<string, unknown> = {
        provider: selection.provider,
        model: selection.model,
        system: params.system,
        messages: params.messages,
        signal: controller.signal,
      }
      if (selection.reasoningEffort) options.reasoningEffort = selection.reasoningEffort
      iterator = deps.llm.stream(options)[Symbol.asyncIterator]()
      for (;;) {
        const next = await Promise.race([iterator.next(), abortedPromise])
        if (next === ABORT_SENTINEL) break
        if (next.done) {
          iteratorClosed = true
          break
        }
        const chunk = next.value
        if (!chunk || typeof chunk !== 'object') continue
        let meaningful = false
        if (chunk.type === 'text-delta') {
          const text = typeof chunk.text === 'string' ? chunk.text : ''
          if (!text) continue
          meaningful = true
          if (firstChunk) {
            firstChunk = false
            ttftMs = Date.now() - startedAt
          }
          const separated = stripper.feed(text)
          if (separated.reasoning) yield { type: 'reasoning', text: separated.reasoning }
          if (separated.content) yield { type: 'text', text: separated.content }
        } else if (chunk.type === 'reasoning-delta') {
          const text = typeof chunk.text === 'string' ? chunk.text : ''
          if (!text) continue
          meaningful = true
          if (firstChunk) {
            firstChunk = false
            ttftMs = Date.now() - startedAt
          }
          yield { type: 'reasoning', text }
        } else if (chunk.type === 'usage') {
          const normalized = normalizeUsage(chunk.usage as HostTokenUsage | undefined)
          if (normalized) {
            meaningful = true
            usage = normalized
            yield { type: 'usage', usage: normalized }
          }
        } else if (chunk.type === 'finish') {
          const reason = chunk.reason as { kind?: unknown } | undefined
          const kind = reason && typeof reason.kind === 'string' ? reason.kind : ''
          if (kind) finishKind = kind
        }
        if (meaningful) armIdle(timeouts.idleMs)
      }
      await closeIterator(abortCause === null)
    }
    const tail = stripper.flush()
    if (tail.reasoning) yield { type: 'reasoning', text: tail.reasoning }
    if (tail.content) yield { type: 'text', text: tail.content }
    yield {
      type: 'end',
      finishKind,
      usage,
      durationMs: Date.now() - startedAt,
      ttftMs,
      abortCause,
    }
  } catch (error) {
    yield {
      type: 'failure',
      error,
      abortCause,
      durationMs: Date.now() - startedAt,
      ttftMs,
    }
  } finally {
    if (deadlineTimer !== undefined) clearTimeout(deadlineTimer)
    if (idleTimer !== undefined) clearTimeout(idleTimer)
    if (abortListener && params.signal) params.signal.removeEventListener('abort', abortListener)
    if (!controller.signal.aborted) controller.abort()
    void closeIterator(false)
  }
}

/**
 * 调用宿主 LLM 流式生成，并产出归一化的流事件。
 * 外部取消 → 停止并给出 done(stopped)；超时 → error(PROVIDER_TIMEOUT)；供应商错误 → error(PROVIDER_ERROR)。
 */
export async function* streamOptimization(
  deps: GatewayDeps,
  params: StreamOptimizationParams,
): AsyncGenerator<StreamEvent, void, void> {
  const { selection } = params
  yield {
    type: 'meta',
    requestId: params.requestId,
    mode: params.mode,
    templateId: params.templateId,
    provider: selection.provider,
    model: selection.model,
  }
  const messages: Array<{ role: 'user' | 'assistant'; content: Array<{ type: 'text'; text: string }> }> = [
    ...(params.templateMessages ?? []),
    { role: 'user', content: [{ type: 'text', text: params.evidence }] },
  ]
  let latestUsage: UsageSummary | null = null
  for await (const event of streamHost(deps, {
    selection,
    system: params.renderedTemplate,
    messages,
    signal: params.signal,
  })) {
    if (event.type === 'text') {
      yield { type: 'delta', text: event.text }
    } else if (event.type === 'reasoning') {
      yield { type: 'reasoning', text: event.text }
    } else if (event.type === 'usage') {
      latestUsage = event.usage
      yield { type: 'usage', usage: event.usage }
    } else if (event.type === 'end') {
      const { finishKind, usage, durationMs, ttftMs, abortCause } = event
      if (abortCause === 'timeout') {
        yield { type: 'error', code: ERROR_CODES.providerTimeout }
        return
      }
      if (abortCause === 'client') {
        yield { type: 'done', finishReason: 'aborted', stopped: true, usage, durationMs, ttftMs }
        return
      }
      if (finishKind === 'error') {
        yield { type: 'error', code: ERROR_CODES.providerError }
        return
      }
      if (finishKind === 'aborted') {
        yield { type: 'done', finishReason: 'aborted', stopped: true, usage, durationMs, ttftMs }
        return
      }
      yield { type: 'done', finishReason: finishKind, stopped: false, usage, durationMs, ttftMs }
      return
    } else {
      const { error, abortCause, durationMs, ttftMs } = event
      if (abortCause === 'timeout') {
        yield { type: 'error', code: ERROR_CODES.providerTimeout }
        return
      }
      if (abortCause === 'client') {
        yield { type: 'done', finishReason: 'aborted', stopped: true, usage: latestUsage, durationMs, ttftMs }
        return
      }
      if (error instanceof PromptError) {
        yield { type: 'error', code: error.code }
        return
      }
      deps.logger?.warn?.('prompt-studio: provider stream failed', error)
      yield { type: 'error', code: ERROR_CODES.providerError }
      return
    }
  }
}

export type CompareSideStreamParams = {
  side: CompareSide
  selection: GatewaySelection
  system: string
  messages: Array<{ role: 'user' | 'assistant'; content: Array<{ type: 'text'; text: string }> }>
  signal?: AbortSignal
}

/**
 * 双栏实测单侧流式调用：复用 streamHost 的超时与取消语义，事件加上 side 标记。
 * 与优化流共用同一套脚手架，保证两侧超时、取消与用量归一一致。
 */
export async function* streamCompareSide(
  deps: GatewayDeps,
  params: CompareSideStreamParams,
): AsyncGenerator<CompareStreamEvent, void, void> {
  let latestUsage: UsageSummary | null = null
  for await (const event of streamHost(deps, {
    selection: params.selection,
    system: params.system,
    messages: params.messages,
    signal: params.signal,
  })) {
    if (event.type === 'text') {
      yield { type: 'delta', side: params.side, text: event.text }
    } else if (event.type === 'reasoning') {
      yield { type: 'reasoning', side: params.side, text: event.text }
    } else if (event.type === 'usage') {
      latestUsage = event.usage
      yield { type: 'usage', side: params.side, usage: event.usage }
    } else if (event.type === 'end') {
      const { finishKind, usage, durationMs, ttftMs, abortCause } = event
      if (abortCause === 'timeout') {
        yield { type: 'error', side: params.side, code: ERROR_CODES.providerTimeout }
        return
      }
      if (abortCause === 'client' || finishKind === 'aborted') {
        yield { type: 'done', side: params.side, finishReason: 'aborted', stopped: true, usage, durationMs, ttftMs }
        return
      }
      if (finishKind === 'error') {
        yield { type: 'error', side: params.side, code: ERROR_CODES.providerError }
        return
      }
      yield { type: 'done', side: params.side, finishReason: finishKind, stopped: false, usage, durationMs, ttftMs }
      return
    } else {
      const { error, abortCause, durationMs, ttftMs } = event
      if (abortCause === 'timeout') {
        yield { type: 'error', side: params.side, code: ERROR_CODES.providerTimeout }
        return
      }
      if (abortCause === 'client') {
        yield {
          type: 'done',
          side: params.side,
          finishReason: 'aborted',
          stopped: true,
          usage: latestUsage,
          durationMs,
          ttftMs,
        }
        return
      }
      if (error instanceof PromptError) {
        yield { type: 'error', side: params.side, code: error.code }
        return
      }
      deps.logger?.warn?.('prompt-studio: compare side stream failed', error)
      yield { type: 'error', side: params.side, code: ERROR_CODES.providerError }
      return
    }
  }
}

export type CompletionParams = {
  selection: GatewaySelection
  system: string
  messages: Array<{ role: 'user' | 'assistant'; content: Array<{ type: 'text'; text: string }> }>
  signal?: AbortSignal
}

export type CompletionResult = {
  content: string
  usage: UsageSummary | null
  durationMs: number
  finishReason: string
}

/**
 * 非流式收集一次完整补全（评估裁判调用）：复用首字/空闲/总超时与 ThinkStripper 剥离，
 * 只返回正文与用量，不向浏览器暴露供应商原始错误。
 */
export async function collectCompletion(deps: GatewayDeps, params: CompletionParams): Promise<CompletionResult> {
  let content = ''
  let usage: UsageSummary | null = null
  for await (const event of streamHost(deps, {
    selection: params.selection,
    system: params.system,
    messages: params.messages,
    signal: params.signal,
  })) {
    if (event.type === 'text') {
      content += event.text
    } else if (event.type === 'usage') {
      usage = event.usage
    } else if (event.type === 'end') {
      if (event.abortCause === 'timeout') throw new PromptError(ERROR_CODES.providerTimeout, 504)
      if (event.abortCause === 'client') throw new PromptError(ERROR_CODES.providerAborted, 499)
      if (event.finishKind === 'error') throw new PromptError(ERROR_CODES.providerError, 502)
      return { content, usage, durationMs: event.durationMs, finishReason: event.finishKind }
    } else if (event.type === 'failure') {
      const { error, abortCause } = event
      if (error instanceof PromptError) throw error
      if (abortCause === 'timeout') throw new PromptError(ERROR_CODES.providerTimeout, 504)
      if (abortCause === 'client') throw new PromptError(ERROR_CODES.providerAborted, 499)
      deps.logger?.warn?.('prompt-studio: judge completion failed', error)
      throw new PromptError(ERROR_CODES.providerError, 502)
    }
  }
  throw new PromptError(ERROR_CODES.providerError, 502)
}
