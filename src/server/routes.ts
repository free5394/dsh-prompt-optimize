import {
  DEFAULT_TEMPLATE_BY_MODE,
  ERROR_CODES,
  INPUT_LIMITS,
  isValidIterationFeedback,
  type ErrorResponse,
  type PromptErrorCode,
  type PromptMode,
  type StreamEvent,
  type CompareSide,
  type CompareSideSelection,
  type CompareStreamEvent,
} from '../shared/contract.ts'
import { errorStatus, PromptError } from '../core/errors.ts'
import {
  buildEvidenceBlock,
  hasForbiddenVariableChar,
  renderTemplate,
  type TemplateDefinition,
} from '../core/template/render.ts'
import { findTemplate } from './templates.ts'
import {
  customTemplateToDefinition,
  renderCustomTemplate,
  type CustomTemplateMessage,
} from '../core/template/custom.ts'
import type { CustomTemplate } from '../shared/custom-templates.ts'
import type { TemplateLibrary } from './template-library.ts'
import { resolveSelection, streamCompareSide, streamOptimization, type GatewayDeps } from './gateway.ts'
import type { PluginConfig } from '../shared/contract.ts'
import { EVALUATION_LIMITS, isValidEvaluationMode, type RewriteEvaluationContext } from '../shared/evaluation.ts'
import { VARIABLE_PATTERN } from '../core/static/precheck.ts'

export type StreamRequestBody = {
  language?: unknown
  mode?: unknown
  templateId?: unknown
  input?: unknown
  variables?: unknown
  focusBrief?: unknown
  feedback?: unknown
  rewriteContext?: unknown
  provider?: unknown
  model?: unknown
  reasoningEffort?: unknown
}

export type ParsedStreamRequest = {
  language: 'zh' | 'en'
  mode: PromptMode
  template: TemplateDefinition
  /** 命中自定义模板时保留原始定义，供渲染多角色消息与变量使用。 */
  customTemplate: CustomTemplate | undefined
  input: string
  focusBrief: string
  feedback: string
  rewriteContext: RewriteEvaluationContext | undefined
  variables: Record<string, unknown> | undefined
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 校验评估驱动重写的评估上下文：只接受收敛后的维度、建议与静态检查摘要。 */
function parseRewriteContext(raw: unknown): RewriteEvaluationContext {
  if (!isPlainObject(raw)) throw new PromptError(ERROR_CODES.invalidRequest, 400)
  // 重写上下文只接受单份报告（prompt-only/result）；compare 结果通过缺陷带入迭代。
  if (!isValidEvaluationMode(raw.mode) || raw.mode === 'compare') throw new PromptError(ERROR_CODES.invalidRequest, 400)
  if (
    raw.score !== null &&
    (typeof raw.score !== 'number' || !Number.isFinite(raw.score) || raw.score < 0 || raw.score > 100)
  ) {
    throw new PromptError(ERROR_CODES.invalidRequest, 400)
  }
  if (!Array.isArray(raw.dimensions) || raw.dimensions.length > 12) {
    throw new PromptError(ERROR_CODES.invalidRequest, 400)
  }
  const dimensions: RewriteEvaluationContext['dimensions'] = []
  for (const entry of raw.dimensions) {
    if (!isPlainObject(entry)) throw new PromptError(ERROR_CODES.invalidRequest, 400)
    if (typeof entry.id !== 'string' || entry.id.length === 0 || entry.id.length > 64) {
      throw new PromptError(ERROR_CODES.invalidRequest, 400)
    }
    if (
      entry.level !== null &&
      (typeof entry.level !== 'number' || !Number.isInteger(entry.level) || entry.level < 1 || entry.level > 5)
    ) {
      throw new PromptError(ERROR_CODES.invalidRequest, 400)
    }
    const dimension: RewriteEvaluationContext['dimensions'][number] = {
      id: entry.id,
      level: entry.level as number | null,
    }
    if (entry.rationale !== undefined) {
      if (typeof entry.rationale !== 'string' || entry.rationale.length > EVALUATION_LIMITS.maxRationaleChars) {
        throw new PromptError(ERROR_CODES.invalidRequest, 400)
      }
      dimension.rationale = entry.rationale
    }
    dimensions.push(dimension)
  }
  if (!Array.isArray(raw.advice) || raw.advice.length > 3) throw new PromptError(ERROR_CODES.invalidRequest, 400)
  const advice: string[] = []
  for (const entry of raw.advice) {
    if (typeof entry !== 'string' || entry.length > EVALUATION_LIMITS.maxAdviceChars) {
      throw new PromptError(ERROR_CODES.invalidRequest, 400)
    }
    advice.push(entry)
  }
  const staticChecksRaw = raw.staticChecks === undefined ? [] : raw.staticChecks
  if (!Array.isArray(staticChecksRaw) || staticChecksRaw.length > 16) {
    throw new PromptError(ERROR_CODES.invalidRequest, 400)
  }
  const staticChecks: string[] = []
  for (const entry of staticChecksRaw) {
    if (typeof entry !== 'string' || entry.length > 500) throw new PromptError(ERROR_CODES.invalidRequest, 400)
    staticChecks.push(entry)
  }
  const context: RewriteEvaluationContext = {
    mode: raw.mode,
    score: raw.score as number | null,
    dimensions,
    advice,
    staticChecks,
  }
  if (raw.evaluationId !== undefined) {
    if (typeof raw.evaluationId !== 'string' || raw.evaluationId.length === 0 || raw.evaluationId.length > 100) {
      throw new PromptError(ERROR_CODES.invalidRequest, 400)
    }
    context.evaluationId = raw.evaluationId
  }
  return context
}

export function jsonError(code: PromptErrorCode, status = errorStatus(code)): Response {
  const body: ErrorResponse = { error: { code } }
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/** 依据显式 language 字段或 Accept-Language 头选择模板语言。 */
export function resolveLanguage(raw: unknown, acceptLanguage: string | null): 'zh' | 'en' {
  if (raw === 'zh' || raw === 'en') return raw
  if (typeof acceptLanguage === 'string') {
    const lower = acceptLanguage.trim().toLowerCase()
    if (lower.startsWith('en')) return 'en'
    if (lower.startsWith('zh')) return 'zh'
  }
  return 'zh'
}

export async function readJsonBody(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const declared = request.headers.get('content-length')
  if (declared !== null) {
    const size = Number(declared)
    if (Number.isFinite(size) && size > maxBytes) throw new PromptError(ERROR_CODES.payloadTooLarge, 413)
  }
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  if (request.body) {
    const reader = request.body.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value || value.byteLength === 0) continue
        totalBytes += value.byteLength
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined)
          throw new PromptError(ERROR_CODES.payloadTooLarge, 413)
        }
        chunks.push(value)
      }
    } catch (error) {
      if (error instanceof PromptError) throw error
      throw new PromptError(ERROR_CODES.invalidRequest, 400)
    } finally {
      reader.releaseLock()
    }
  } else {
    let buffer: ArrayBuffer
    try {
      buffer = await request.arrayBuffer()
    } catch {
      throw new PromptError(ERROR_CODES.invalidRequest, 400)
    }
    totalBytes = buffer.byteLength
    if (totalBytes > maxBytes) throw new PromptError(ERROR_CODES.payloadTooLarge, 413)
    if (totalBytes > 0) chunks.push(new Uint8Array(buffer))
  }
  const merged = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(merged)
  } catch {
    throw new PromptError(ERROR_CODES.invalidRequest, 400)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new PromptError(ERROR_CODES.invalidRequest, 400)
  }
  if (!isPlainObject(parsed)) throw new PromptError(ERROR_CODES.invalidRequest, 400)
  return parsed
}

/** 校验请求体并组装渲染所需输入；所有可预期失败都抛出带稳定码的 PromptError。 */
export function parseStreamRequest(
  body: Record<string, unknown>,
  config: PluginConfig,
  acceptLanguage: string | null,
  customTemplates: readonly CustomTemplate[] = [],
): ParsedStreamRequest {
  const language = resolveLanguage(body.language, acceptLanguage)
  let mode: PromptMode
  if (body.mode === undefined) mode = config.defaultMode
  else if (body.mode === 'user' || body.mode === 'system') mode = body.mode
  else throw new PromptError(ERROR_CODES.invalidRequest, 400)

  let template: TemplateDefinition | undefined
  let customTemplate: CustomTemplate | undefined
  if (body.templateId === undefined) {
    const configured = findTemplate(config.defaultTemplateId)
    template =
      configured && configured.purpose === 'optimize' && configured.mode === mode
        ? configured
        : findTemplate(DEFAULT_TEMPLATE_BY_MODE[mode])
  } else if (typeof body.templateId === 'string') {
    template = findTemplate(body.templateId)
    if (template) {
      if (template.purpose === 'optimize' && template.mode !== mode) template = undefined
    } else {
      const custom = customTemplates.find((item) => item.id === body.templateId)
      if (custom) {
        const adapted = customTemplateToDefinition(custom)
        const compatible =
          adapted && (adapted.purpose === 'iterate' || (adapted.purpose === 'optimize' && adapted.mode === mode))
        if (compatible) {
          template = adapted
          customTemplate = custom
        }
      }
    }
  } else {
    throw new PromptError(ERROR_CODES.invalidRequest, 400)
  }
  if (!template) throw new PromptError(ERROR_CODES.templateNotFound, 404)

  if (typeof body.input !== 'string') throw new PromptError(ERROR_CODES.invalidRequest, 400)
  const input = body.input
  if (input.trim().length === 0) throw new PromptError(ERROR_CODES.emptyInput, 400)
  const inputLimit = template.purpose === 'optimize' ? config.maxInputChars : INPUT_LIMITS.maxIterationBaseChars
  if (input.length > inputLimit) throw new PromptError(ERROR_CODES.inputTooLong, 400)

  let focusBrief = ''
  if (body.focusBrief !== undefined) {
    if (typeof body.focusBrief !== 'string') throw new PromptError(ERROR_CODES.invalidRequest, 400)
    focusBrief = body.focusBrief
    if (focusBrief.length > INPUT_LIMITS.maxFocusBriefChars) throw new PromptError(ERROR_CODES.invalidRequest, 400)
  }

  let feedback = ''
  if (template.purpose === 'iterate') {
    if (typeof body.feedback !== 'string') throw new PromptError(ERROR_CODES.iterationFeedbackInvalid, 400)
    feedback = body.feedback.trim()
    if (!isValidIterationFeedback(feedback)) throw new PromptError(ERROR_CODES.iterationFeedbackInvalid, 400)
  } else if (body.feedback !== undefined && typeof body.feedback !== 'string') {
    throw new PromptError(ERROR_CODES.invalidRequest, 400)
  }

  let rewriteContext: RewriteEvaluationContext | undefined
  if (template.purpose === 'rewrite') {
    rewriteContext = parseRewriteContext(body.rewriteContext)
  } else if (body.rewriteContext !== undefined) {
    throw new PromptError(ERROR_CODES.invalidRequest, 400)
  }

  let variables: Record<string, unknown> | undefined
  if (body.variables !== undefined) {
    if (!isPlainObject(body.variables)) throw new PromptError(ERROR_CODES.variableInvalid, 400)
    variables = body.variables
  }

  for (const field of ['provider', 'model'] as const) {
    if (body[field] !== undefined && typeof body[field] !== 'string') {
      throw new PromptError(ERROR_CODES.invalidRequest, 400)
    }
  }
  if (body.reasoningEffort !== undefined && body.reasoningEffort !== null && typeof body.reasoningEffort !== 'string') {
    throw new PromptError(ERROR_CODES.invalidRequest, 400)
  }

  return {
    language,
    mode,
    template,
    customTemplate,
    input,
    focusBrief,
    feedback,
    rewriteContext,
    variables,
  }
}

type SseLogger = { warn?(...args: unknown[]): void }

/** 把流事件编码为 SSE 帧；事件名与 type 字段一致，便于调试与测试。 */
export function encodeSseEvent<T extends { type: string }>(event: T): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
}

export type SseResponseOptions<T extends { type: string }> = {
  logger?: SseLogger
  onCancel?: () => void
  /** 生成器抛错时、关闭流前补发的错误事件；未提供时只记录告警并关闭。 */
  errorEvents?: (error: unknown) => readonly T[]
}

/** 把流事件生成器包装成 SSE Response；生成器异常会记录告警并尽量下发错误帧，消费端取消时通知生成器收尾。 */
export function createSseResponse<T extends { type: string }>(
  generator: AsyncGenerator<T, void, void>,
  options: SseResponseOptions<T> = {},
): Response {
  const encoder = new TextEncoder()
  let closed = false
  let iterator: AsyncIterator<T> | undefined
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      iterator = generator[Symbol.asyncIterator]()
      try {
        for (;;) {
          const next = await iterator.next()
          if (next.done || closed) break
          controller.enqueue(encoder.encode(encodeSseEvent(next.value)))
        }
        if (!closed) {
          closed = true
          controller.close()
        }
      } catch (error) {
        options.logger?.warn?.('prompt-studio: sse stream failed', error)
        if (!closed) {
          closed = true
          for (const event of options.errorEvents?.(error) ?? []) {
            controller.enqueue(encoder.encode(encodeSseEvent(event)))
          }
          controller.close()
        }
      }
    },
    cancel() {
      closed = true
      options.onCancel?.()
      void iterator?.return?.(undefined).catch(() => undefined)
    },
  })
  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  })
}

type StreamAbortContext = {
  requestId: string
  streamAbort: AbortController
  release: () => void
}

/** 为单次流式请求生成 requestId 与 AbortController，并把请求中止信号转发到上游调用。 */
function createStreamAbortContext(request: Request): StreamAbortContext {
  const requestId = globalThis.crypto?.randomUUID?.() ?? `ps-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const streamAbort = new AbortController()
  const onRequestAbort = (): void => streamAbort.abort()
  const release = (): void => {
    request.signal.removeEventListener('abort', onRequestAbort)
  }
  if (request.signal.aborted) streamAbort.abort()
  else request.signal.addEventListener('abort', onRequestAbort, { once: true })
  return { requestId, streamAbort, release }
}

/** 把路由生成器接到请求中止信号上，并包装为共用 SSE Response；取消或结束时清理监听。 */
function createAbortableSseResponse<T extends { type: string }>(
  request: Request,
  logger: SseLogger | undefined,
  build: (context: { requestId: string; signal: AbortSignal }) => AsyncGenerator<T, void, void>,
  errorEvents: (error: unknown) => readonly T[],
): Response {
  const context = createStreamAbortContext(request)
  async function* guardedStream(): AsyncGenerator<T, void, void> {
    try {
      yield* build({ requestId: context.requestId, signal: context.streamAbort.signal })
    } finally {
      context.release()
    }
  }
  return createSseResponse(guardedStream(), {
    logger,
    errorEvents,
    onCancel: () => {
      context.streamAbort.abort()
      context.release()
    },
  })
}

/** 构造流式路由处理器：校验失败返回 JSON 错误，通过后返回 SSE。 */
export function createStreamHandler(
  deps: GatewayDeps,
  getConfig: () => PluginConfig,
  templateLibrary?: TemplateLibrary,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    let parsed: ParsedStreamRequest
    let selection: Awaited<ReturnType<typeof resolveSelection>>
    let renderedTemplate: string
    let templateMessages: CustomTemplateMessage[] | undefined
    let evidence: string
    try {
      const body = await readJsonBody(request, INPUT_LIMITS.maxRequestBodyBytes)
      const config = getConfig()
      const customTemplates = templateLibrary ? await templateLibrary.list() : []
      parsed = parseStreamRequest(body, config, request.headers.get('accept-language'), customTemplates)
      selection = await resolveSelection(deps, {
        provider: body.provider,
        model: body.model,
        reasoningEffort: body.reasoningEffort,
      })
      if (parsed.customTemplate) {
        const rendered = renderCustomTemplate(parsed.customTemplate, parsed.variables)
        renderedTemplate = rendered.system
        templateMessages = rendered.messages
      } else {
        renderedTemplate = renderTemplate(parsed.template, parsed.variables, parsed.language)
      }
      evidence =
        parsed.template.purpose === 'rewrite'
          ? buildEvidenceBlock({ input: parsed.input, evaluation: parsed.rewriteContext })
          : parsed.template.purpose === 'iterate'
            ? buildEvidenceBlock({ input: parsed.input, feedback: parsed.feedback })
            : buildEvidenceBlock({ input: parsed.input, focusBrief: parsed.focusBrief })
    } catch (error) {
      if (error instanceof PromptError) return jsonError(error.code, error.status)
      deps.logger?.warn?.('prompt-studio: request failed', error)
      return jsonError(ERROR_CODES.internalError)
    }
    return createAbortableSseResponse<StreamEvent>(
      request,
      deps.logger,
      ({ requestId, signal }) =>
        streamOptimization(deps, {
          requestId,
          mode: parsed.mode,
          templateId: parsed.template.id,
          renderedTemplate,
          templateMessages,
          evidence,
          selection,
          signal,
        }),
      () => [{ type: 'error', code: ERROR_CODES.internalError }],
    )
  }
}

export type ParsedCompareRequest = {
  language: 'zh' | 'en'
  testInput: string
  originalPrompt: string
  currentPrompt: string
  variables: Record<string, unknown> | undefined
  left: CompareSideSelection | undefined
  right: CompareSideSelection | undefined
  rightOverride: boolean
}

function parseCompareSelection(raw: unknown): CompareSideSelection | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!isPlainObject(raw)) throw new PromptError(ERROR_CODES.invalidRequest, 400)
  const selection: CompareSideSelection = {}
  if (raw.provider !== undefined) {
    if (typeof raw.provider !== 'string' || raw.provider.length === 0)
      throw new PromptError(ERROR_CODES.invalidRequest, 400)
    selection.provider = raw.provider
  }
  if (raw.model !== undefined) {
    if (typeof raw.model !== 'string' || raw.model.length === 0) throw new PromptError(ERROR_CODES.invalidRequest, 400)
    selection.model = raw.model
  }
  if (raw.reasoningEffort === null) {
    selection.reasoningEffort = null
  } else if (raw.reasoningEffort !== undefined) {
    if (typeof raw.reasoningEffort !== 'string') throw new PromptError(ERROR_CODES.invalidRequest, 400)
    selection.reasoningEffort = raw.reasoningEffort
  }
  return selection
}

/** 校验双栏实测请求：两份提示词 + 同一测试输入 + 可选变量与两侧模型覆写。 */
export function parseCompareRequest(
  body: Record<string, unknown>,
  config: PluginConfig,
  acceptLanguage: string | null,
): ParsedCompareRequest {
  const language = resolveLanguage(body.language, acceptLanguage)
  const maxInputChars = config.maxInputChars
  const readPrompt = (raw: unknown): string => {
    if (typeof raw !== 'string' || raw.trim().length === 0) throw new PromptError(ERROR_CODES.emptyInput, 400)
    if (raw.length > maxInputChars) throw new PromptError(ERROR_CODES.inputTooLong, 400)
    return raw
  }
  const originalPrompt = readPrompt(body.originalPrompt)
  const currentPrompt = readPrompt(body.currentPrompt)
  if (typeof body.testInput !== 'string' || body.testInput.trim().length === 0) {
    throw new PromptError(ERROR_CODES.emptyInput, 400)
  }
  const testInput = body.testInput
  if (testInput.length > maxInputChars) throw new PromptError(ERROR_CODES.inputTooLong, 400)
  let variables: Record<string, unknown> | undefined
  if (body.variables !== undefined) {
    if (!isPlainObject(body.variables)) throw new PromptError(ERROR_CODES.variableInvalid, 400)
    variables = body.variables
  }
  if (body.rightOverride !== undefined && typeof body.rightOverride !== 'boolean') {
    throw new PromptError(ERROR_CODES.invalidRequest, 400)
  }
  return {
    language,
    testInput,
    originalPrompt,
    currentPrompt,
    variables,
    left: parseCompareSelection(body.left),
    right: parseCompareSelection(body.right),
    rightOverride: body.rightOverride === true,
  }
}

/** 把提示词中的 {{变量}} 替换为实际值；缺失、非字符串、超长或含禁用字符视为非法输入。 */
function substituteVariables(text: string, variables: Record<string, unknown> | undefined): string {
  return text.replace(VARIABLE_PATTERN, (_match, name: string) => {
    const value = variables && Object.prototype.hasOwnProperty.call(variables, name) ? variables[name] : undefined
    if (typeof value !== 'string') throw new PromptError(ERROR_CODES.variableInvalid, 400)
    const trimmed = value.trim()
    if (trimmed.length === 0 || trimmed.length > INPUT_LIMITS.maxVariableChars) {
      throw new PromptError(ERROR_CODES.variableInvalid, 400)
    }
    if (hasForbiddenVariableChar(trimmed)) throw new PromptError(ERROR_CODES.variableInvalid, 400)
    return trimmed
  })
}

/** 并发合流两侧事件：任一侧先产出即先下发，保持双栏实时感。 */
async function* mergeCompareStreams(
  generators: Record<CompareSide, AsyncGenerator<CompareStreamEvent, void, void>>,
): AsyncGenerator<CompareStreamEvent, void, void> {
  const queue: CompareStreamEvent[] = []
  let running = 0
  let wake: (() => void) | null = null
  const notify = (): void => {
    wake?.()
    wake = null
  }
  for (const side of ['original', 'current'] as const) {
    running += 1
    const generator = generators[side]
    void (async () => {
      try {
        for await (const event of generator) {
          queue.push(event)
          notify()
        }
      } catch {
        queue.push({ type: 'error', side, code: ERROR_CODES.internalError })
        notify()
      } finally {
        running -= 1
        notify()
      }
    })()
  }
  for (;;) {
    if (queue.length === 0) {
      if (running === 0) break
      await new Promise<void>((resolve) => {
        wake = resolve
      })
      continue
    }
    yield queue.shift()!
  }
}

/** 构造双栏实测流式路由：两侧共享同一测试输入，默认共模，右列可单独覆写。 */
export function createCompareStreamHandler(
  deps: GatewayDeps,
  getConfig: () => PluginConfig,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    let parsed: ParsedCompareRequest
    let left: Awaited<ReturnType<typeof resolveSelection>>
    let right: Awaited<ReturnType<typeof resolveSelection>>
    let leftSystem: string
    let rightSystem: string
    try {
      const body = await readJsonBody(request, INPUT_LIMITS.maxRequestBodyBytes)
      parsed = parseCompareRequest(body, getConfig(), request.headers.get('accept-language'))
      left = await resolveSelection(deps, {
        provider: parsed.left?.provider,
        model: parsed.left?.model,
        reasoningEffort: parsed.left?.reasoningEffort,
      })
      right = parsed.rightOverride
        ? await resolveSelection(deps, {
            provider: parsed.right?.provider,
            model: parsed.right?.model,
            reasoningEffort: parsed.right?.reasoningEffort,
          })
        : left
      leftSystem = substituteVariables(parsed.originalPrompt, parsed.variables)
      rightSystem = substituteVariables(parsed.currentPrompt, parsed.variables)
    } catch (error) {
      if (error instanceof PromptError) return jsonError(error.code, error.status)
      deps.logger?.warn?.('prompt-studio: compare request failed', error)
      return jsonError(ERROR_CODES.internalError)
    }
    const messages = [{ role: 'user' as const, content: [{ type: 'text' as const, text: parsed.testInput }] }]

    return createAbortableSseResponse<CompareStreamEvent>(
      request,
      deps.logger,
      ({ requestId, signal }) =>
        (async function* (): AsyncGenerator<CompareStreamEvent, void, void> {
          yield {
            type: 'meta',
            requestId,
            sides: {
              original: { provider: left.provider, model: left.model },
              current: { provider: right.provider, model: right.model },
            },
          }
          yield* mergeCompareStreams({
            original: streamCompareSide(deps, {
              side: 'original',
              selection: left,
              system: leftSystem,
              messages,
              signal,
            }),
            current: streamCompareSide(deps, {
              side: 'current',
              selection: right,
              system: rightSystem,
              messages,
              signal,
            }),
          })
        })(),
      () => [
        { type: 'error', side: 'original', code: ERROR_CODES.internalError },
        { type: 'error', side: 'current', code: ERROR_CODES.internalError },
      ],
    )
  }
}
