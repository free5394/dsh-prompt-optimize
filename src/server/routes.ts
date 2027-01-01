import {
  DEFAULT_TEMPLATE_BY_MODE,
  ERROR_CODES,
  INPUT_LIMITS,
  isValidIterationFeedback,
  type ErrorResponse,
  type PromptErrorCode,
  type PromptMode,
  type StreamEvent,
} from '../shared/contract.ts'
import { errorStatus, PromptError } from '../core/errors.ts'
import { buildEvidenceBlock, renderTemplate, type TemplateDefinition } from '../core/template/render.ts'
import { findTemplate } from './templates.ts'
import { resolveSelection, streamOptimization, type GatewayDeps } from './gateway.ts'
import type { PluginConfig } from '../shared/contract.ts'
import { EVALUATION_LIMITS, isValidEvaluationMode, type RewriteEvaluationContext } from '../shared/evaluation.ts'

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
  if (!isValidEvaluationMode(raw.mode)) throw new PromptError(ERROR_CODES.invalidRequest, 400)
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
): ParsedStreamRequest {
  const language = resolveLanguage(body.language, acceptLanguage)
  let mode: PromptMode
  if (body.mode === undefined) mode = config.defaultMode
  else if (body.mode === 'user' || body.mode === 'system') mode = body.mode
  else throw new PromptError(ERROR_CODES.invalidRequest, 400)

  let template: TemplateDefinition | undefined
  if (body.templateId === undefined) {
    const configured = findTemplate(config.defaultTemplateId)
    template =
      configured && configured.purpose === 'optimize' && configured.mode === mode
        ? configured
        : findTemplate(DEFAULT_TEMPLATE_BY_MODE[mode])
  } else if (typeof body.templateId === 'string') {
    template = findTemplate(body.templateId)
    if (template && template.purpose === 'optimize' && template.mode !== mode) template = undefined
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
    input,
    focusBrief,
    feedback,
    rewriteContext,
    variables,
  }
}

/** 把流事件编码为 SSE 帧；事件名与 type 字段一致，便于调试与测试。 */
export function encodeSseEvent(event: StreamEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
}

/** 把流事件生成器包装成 SSE Response；消费端取消时调用 onCancel 并通知生成器收尾。 */
export function createSseResponse(generator: AsyncGenerator<StreamEvent, void, void>, onCancel?: () => void): Response {
  const encoder = new TextEncoder()
  let closed = false
  let iterator: AsyncIterator<StreamEvent> | undefined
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
      } catch {
        if (!closed) {
          closed = true
          controller.close()
        }
      }
    },
    cancel() {
      closed = true
      onCancel?.()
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

/** 构造流式路由处理器：校验失败返回 JSON 错误，通过后返回 SSE。 */
export function createStreamHandler(
  deps: GatewayDeps,
  getConfig: () => PluginConfig,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    let parsed: ParsedStreamRequest
    let selection: Awaited<ReturnType<typeof resolveSelection>>
    let renderedTemplate: string
    let evidence: string
    try {
      const body = await readJsonBody(request, INPUT_LIMITS.maxRequestBodyBytes)
      const config = getConfig()
      parsed = parseStreamRequest(body, config, request.headers.get('accept-language'))
      selection = await resolveSelection(deps, {
        provider: body.provider,
        model: body.model,
        reasoningEffort: body.reasoningEffort,
      })
      renderedTemplate = renderTemplate(parsed.template, parsed.variables, parsed.language)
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
    const requestId = globalThis.crypto?.randomUUID?.() ?? `ps-${Date.now()}-${Math.random().toString(36).slice(2)}`
    const streamAbort = new AbortController()
    const onRequestAbort = (): void => {
      streamAbort.abort()
    }
    if (request.signal.aborted) streamAbort.abort()
    else request.signal.addEventListener('abort', onRequestAbort, { once: true })

    async function* guardedStream(): AsyncGenerator<StreamEvent, void, void> {
      try {
        yield* streamOptimization(deps, {
          requestId,
          mode: parsed.mode,
          templateId: parsed.template.id,
          renderedTemplate,
          evidence,
          selection,
          signal: streamAbort.signal,
        })
      } finally {
        request.signal.removeEventListener('abort', onRequestAbort)
      }
    }

    return createSseResponse(guardedStream(), () => {
      streamAbort.abort()
      request.signal.removeEventListener('abort', onRequestAbort)
    })
  }
}
