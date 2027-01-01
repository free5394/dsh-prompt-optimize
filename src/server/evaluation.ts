import { randomUUID } from 'node:crypto'
import { ERROR_CODES, resolveMaxInputChars, type UsageSummary } from '../shared/contract.ts'
import {
  EVALUATION_LIMITS,
  EVALUATION_TEMPLATE_IDS,
  isValidEvaluationLevel,
  isValidEvaluationMode,
  isValidEvaluationTarget,
  type CompareFailedItem,
  type ComparePairwiseRecord,
  type EvaluatePromptResult,
  type EvaluationDiagnostic,
  type EvaluationLevel,
  type EvaluationMode,
  type EvaluationRecord,
  type EvaluationStatus,
} from '../shared/evaluation.ts'
import { HISTORY_KEY_PATTERN } from '../shared/history.ts'
import { PromptError } from '../core/errors.ts'
import { buildEvaluationEvidence } from '../core/evaluation/evidence.ts'
import { contentFingerprint } from '../core/evaluation/fingerprint.ts'
import { constraintMissingLines } from '../core/static/precheck.ts'
import { computeWeightedScore } from '../core/evaluation/meta.ts'
import {
  buildCompareEvidence,
  buildCompareStaticChecks,
  buildCompareSummaryEvidence,
  computeLengthInflation,
  aggregateCompareResult,
  mapWinnerToIdentity,
} from '../core/evaluation/compare.ts'
import {
  buildCorrectionMessage,
  buildPairwiseCorrectionMessage,
  parseEvaluationOutput,
  parsePairwiseOutput,
  type CompareJudgeVerdict,
  type EvaluationParseDegraded,
} from '../core/evaluation/rubric.ts'
import { collectCompletion, resolveSelection, type GatewayDeps } from './gateway.ts'
import {
  buildPairwiseSystemPrompt,
  findEvaluationTemplate,
  findEvaluationTemplateById,
} from './evaluation-templates.ts'
import type { HistoryService } from './history.ts'

export type EvaluationLogger = {
  warn?(...args: unknown[]): void
}

export type EvaluationServiceDeps = {
  gateway: GatewayDeps
  history: HistoryService
  logger?: EvaluationLogger
  maxInputChars?: number
  /** 对比评估单个子项（成对评判 / 汇总）的硬超时，默认 60 秒。 */
  compareItemTimeoutMs?: number
}

/** 严格档成对评判的并发上限；产品口径为 2。 */
export const COMPARE_MAX_CONCURRENCY = 2

const DEFAULT_COMPARE_ITEM_TIMEOUT_MS = 60_000

type ValidatedEvaluationInput = {
  language: 'zh' | 'en'
  mode: EvaluationMode
  level: EvaluationLevel
  prompt: string
  originalPrompt?: string
  testInput?: string
  modelOutput?: string
  originalOutput?: string
  chainId?: string
  versionId?: string
  target?: 'version' | 'original' | 'input'
  templateId: string
  retryEvaluationId?: string
  provider?: unknown
  model?: unknown
  reasoningEffort?: unknown
}

function invalid(): never {
  throw new PromptError(ERROR_CODES.invalidRequest, 400)
}

function parseRequest(raw: unknown, maxInputChars: number): ValidatedEvaluationInput {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) invalid()
  const record = raw as Record<string, unknown>
  const language = record.language === 'en' ? 'en' : 'zh'
  if (!isValidEvaluationMode(record.mode)) invalid()
  const mode = record.mode
  let level: EvaluationLevel = 'standard'
  if (record.level !== undefined) {
    if (!isValidEvaluationLevel(record.level)) invalid()
    level = record.level
  }
  if (typeof record.prompt !== 'string') invalid()
  const prompt = record.prompt
  if (prompt.trim().length === 0) throw new PromptError(ERROR_CODES.emptyInput, 400)
  if (prompt.length > maxInputChars) throw new PromptError(ERROR_CODES.inputTooLong, 400)
  const testInput = typeof record.testInput === 'string' ? record.testInput : undefined
  const modelOutput = typeof record.modelOutput === 'string' ? record.modelOutput : undefined
  const originalPrompt = typeof record.originalPrompt === 'string' ? record.originalPrompt : undefined
  const originalOutput = typeof record.originalOutput === 'string' ? record.originalOutput : undefined
  if (mode === 'result') {
    if (!testInput || testInput.trim().length === 0) invalid()
    if (!modelOutput || modelOutput.trim().length === 0) invalid()
    if (testInput.length > maxInputChars) throw new PromptError(ERROR_CODES.inputTooLong, 400)
    if (modelOutput.length > EVALUATION_LIMITS.maxModelOutputChars) invalid()
  }
  if (mode === 'compare') {
    if (!testInput || testInput.trim().length === 0) invalid()
    if (!originalPrompt || originalPrompt.trim().length === 0) invalid()
    if (!modelOutput || modelOutput.trim().length === 0) invalid()
    if (!originalOutput || originalOutput.trim().length === 0) invalid()
    if (testInput.length > maxInputChars) throw new PromptError(ERROR_CODES.inputTooLong, 400)
    if (originalPrompt.length > maxInputChars) throw new PromptError(ERROR_CODES.inputTooLong, 400)
    if (modelOutput.length > EVALUATION_LIMITS.maxModelOutputChars) invalid()
    if (originalOutput.length > EVALUATION_LIMITS.maxModelOutputChars) invalid()
  }
  let chainId: string | undefined
  if (record.chainId !== undefined) {
    if (typeof record.chainId !== 'string' || !HISTORY_KEY_PATTERN.test(record.chainId)) invalid()
    chainId = record.chainId
  }
  let versionId: string | undefined
  if (record.versionId !== undefined) {
    if (typeof record.versionId !== 'string' || record.versionId.length === 0 || record.versionId.length > 128)
      invalid()
    versionId = record.versionId
  }
  let target: 'version' | 'original' | 'input' | undefined
  if (record.target !== undefined) {
    if (!isValidEvaluationTarget(record.target)) invalid()
    target = record.target
  }
  let retryEvaluationId: string | undefined
  if (record.retryEvaluationId !== undefined) {
    if (
      typeof record.retryEvaluationId !== 'string' ||
      record.retryEvaluationId.length === 0 ||
      record.retryEvaluationId.length > 128
    )
      invalid()
    retryEvaluationId = record.retryEvaluationId
  }
  let templateId = EVALUATION_TEMPLATE_IDS[mode]
  if (record.templateId !== undefined) {
    if (typeof record.templateId !== 'string') invalid()
    const template = findEvaluationTemplateById(record.templateId)
    if (!template) throw new PromptError(ERROR_CODES.templateNotFound, 404)
    if (template.mode !== mode) invalid()
    templateId = template.id
  }
  return {
    language,
    mode,
    level,
    prompt,
    originalPrompt: mode === 'compare' ? originalPrompt : undefined,
    testInput: mode === 'result' || mode === 'compare' ? testInput : undefined,
    modelOutput: mode === 'result' || mode === 'compare' ? modelOutput : undefined,
    originalOutput: mode === 'compare' ? originalOutput : undefined,
    chainId,
    versionId,
    target,
    templateId,
    retryEvaluationId,
    provider: record.provider,
    model: record.model,
    reasoningEffort: record.reasoningEffort,
  }
}

function degradedDiagnostic(
  outcome: EvaluationParseDegraded,
  retryCount: number,
  selection: { provider: string; model: string },
  templateId: string,
): EvaluationDiagnostic {
  return {
    failedLevel: outcome.failedLevel,
    errorCode: outcome.errorCode,
    retryCount,
    modelName: `${selection.provider}/${selection.model}`,
    templateId,
  }
}

/** 给单个子项加硬超时：超时后 abort，让 collectCompletion 抛 providerAborted。 */
async function withItemTimeout<T>(
  timeoutMs: number,
  external: AbortSignal | undefined,
  task: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController()
  let timedOut = false
  const onExternalAbort = (): void => controller.abort()
  if (external) {
    if (external.aborted) controller.abort()
    else external.addEventListener('abort', onExternalAbort, { once: true })
  }
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  try {
    return await task(controller.signal)
  } catch (error) {
    if (timedOut) throw new PromptError(ERROR_CODES.providerTimeout, 504)
    throw error
  } finally {
    clearTimeout(timer)
    if (external) external.removeEventListener('abort', onExternalAbort)
  }
}

function errorReason(error: unknown): string {
  if (error instanceof PromptError) return error.code
  return ERROR_CODES.providerError
}

type PairwiseAttempt =
  | { ok: true; record: ComparePairwiseRecord; retryCount: number; usage: UsageSummary | null }
  | {
      ok: false
      item: CompareFailedItem['item']
      reason: string
      retryCount: number
      usage: UsageSummary | null
      rawText: string
      failedLevel: number
    }

/** 累加多次子调用的真实用量；全部子调用都没有用量时保持 null。 */
function mergeUsage(current: UsageSummary | null, next: UsageSummary | null): UsageSummary | null {
  if (!next) return current
  if (!current) return { ...next }
  const merged: UsageSummary = {
    inputTokens: current.inputTokens + next.inputTokens,
    outputTokens: current.outputTokens + next.outputTokens,
    totalTokens: current.totalTokens + next.totalTokens,
  }
  if (current.reasoningTokens !== undefined || next.reasoningTokens !== undefined) {
    merged.reasoningTokens = (current.reasoningTokens ?? 0) + (next.reasoningTokens ?? 0)
  }
  return merged
}

async function runPairwise(
  deps: EvaluationServiceDeps,
  input: ValidatedEvaluationInput,
  selection: { provider: string; model: string; reasoningEffort?: string },
  order: 'ab' | 'ba',
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<PairwiseAttempt> {
  const evidence = buildCompareEvidence(
    {
      testInput: input.testInput!,
      originalPrompt: input.originalPrompt!,
      currentPrompt: input.prompt,
      originalOutput: input.originalOutput!,
      currentOutput: input.modelOutput!,
    },
    order,
  )
  const item = order === 'ab' ? 'pairwise-ab' : 'pairwise-ba'
  const startedAt = Date.now()
  const system = buildPairwiseSystemPrompt(input.language)
  const messages = [{ role: 'user' as const, content: [{ type: 'text' as const, text: evidence }] }]
  let usage: UsageSummary | null = null
  let retryCount = 0
  let rawText = ''
  try {
    const completion = await withItemTimeout(timeoutMs, signal, (itemSignal) =>
      collectCompletion(deps.gateway, { selection, system, messages, signal: itemSignal }),
    )
    usage = mergeUsage(usage, completion.usage)
    rawText = completion.content
    let outcome = parsePairwiseOutput(completion.content)
    if (outcome.status === 'degraded') {
      retryCount = 1
      const correction = buildPairwiseCorrectionMessage(outcome, input.language)
      const retry = await withItemTimeout(timeoutMs, signal, (itemSignal) =>
        collectCompletion(deps.gateway, {
          selection,
          system,
          messages: [
            ...messages,
            {
              role: 'assistant',
              content: [{ type: 'text', text: completion.content.slice(0, EVALUATION_LIMITS.maxOutputChars) }],
            },
            { role: 'user', content: [{ type: 'text', text: correction }] },
          ],
          signal: itemSignal,
        }),
      )
      usage = mergeUsage(usage, retry.usage)
      rawText = retry.content
      outcome = parsePairwiseOutput(retry.content)
    }
    if (outcome.status === 'degraded') {
      return {
        ok: false,
        item,
        reason: outcome.errorCode,
        retryCount,
        usage,
        rawText,
        failedLevel: outcome.failedLevel,
      }
    }
    return {
      ok: true,
      retryCount,
      usage,
      record: {
        order,
        rawWinner: outcome.winner,
        winner: mapWinnerToIdentity(outcome.winner, order),
        rationale: outcome.rationale,
        durationMs: Date.now() - startedAt,
        usage,
      },
    }
  } catch (error) {
    if (signal?.aborted) throw error
    return { ok: false, item, reason: errorReason(error), retryCount, usage, rawText, failedLevel: 5 }
  }
}

type SummaryAttempt =
  | {
      ok: true
      verdict: CompareJudgeVerdict
      data: Extract<ReturnType<typeof parseEvaluationOutput>, { status: 'complete' }>
      retryCount: number
      usage: UsageSummary | null
      rawText: string
    }
  | {
      ok: false
      reason: string
      retryCount: number
      usage: UsageSummary | null
      rawText: string
      failedLevel: number
    }

async function runCompareSummary(
  deps: EvaluationServiceDeps,
  input: ValidatedEvaluationInput,
  selection: { provider: string; model: string; reasoningEffort?: string },
  templateId: string,
  pairwise: readonly ComparePairwiseRecord[],
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<SummaryAttempt> {
  const template = findEvaluationTemplateById(templateId)
  if (!template) {
    return { ok: false, reason: ERROR_CODES.templateNotFound, retryCount: 0, usage: null, rawText: '', failedLevel: 5 }
  }
  const evidence = buildCompareSummaryEvidence(
    {
      testInput: input.testInput!,
      originalPrompt: input.originalPrompt!,
      currentPrompt: input.prompt,
      originalOutput: input.originalOutput!,
      currentOutput: input.modelOutput!,
    },
    pairwise,
  )
  const system = template.body[input.language]
  const messages = [{ role: 'user' as const, content: [{ type: 'text' as const, text: evidence }] }]
  let usage: UsageSummary | null = null
  let retryCount = 0
  let rawText = ''
  try {
    const completion = await withItemTimeout(timeoutMs, signal, (itemSignal) =>
      collectCompletion(deps.gateway, { selection, system, messages, signal: itemSignal }),
    )
    usage = mergeUsage(usage, completion.usage)
    rawText = completion.content
    let outcome = parseEvaluationOutput(completion.content, 'compare')
    if (outcome.status === 'degraded') {
      retryCount = 1
      const correction = buildCorrectionMessage(outcome, 'compare', input.language)
      const retry = await withItemTimeout(timeoutMs, signal, (itemSignal) =>
        collectCompletion(deps.gateway, {
          selection,
          system,
          messages: [
            ...messages,
            {
              role: 'assistant',
              content: [{ type: 'text', text: completion.content.slice(0, EVALUATION_LIMITS.maxOutputChars) }],
            },
            { role: 'user', content: [{ type: 'text', text: correction }] },
          ],
          signal: itemSignal,
        }),
      )
      usage = mergeUsage(usage, retry.usage)
      rawText = retry.content
      outcome = parseEvaluationOutput(retry.content, 'compare')
    }
    if (outcome.status === 'degraded') {
      return { ok: false, reason: outcome.errorCode, retryCount, usage, rawText, failedLevel: outcome.failedLevel }
    }
    if (!outcome.data.verdict) {
      return { ok: false, reason: 'MISSING_VERDICT', retryCount, usage, rawText, failedLevel: 4 }
    }
    return { ok: true, verdict: outcome.data.verdict, data: outcome, retryCount, usage, rawText }
  } catch (error) {
    if (signal?.aborted) throw error
    return { ok: false, reason: errorReason(error), retryCount, usage, rawText, failedLevel: 5 }
  }
}

/** 无 chainId 的严格档局部降级记录无法经 HistoryService 找回，用有界进程内缓存承接「重试失败项」。 */
const PARTIAL_COMPARE_CACHE_LIMIT = 32
const partialCompareCache = new Map<string, EvaluationRecord>()

function cachePartialCompare(record: EvaluationRecord): void {
  if (record.mode !== 'compare' || record.status !== 'partial') return
  partialCompareCache.delete(record.id)
  partialCompareCache.set(record.id, record)
  while (partialCompareCache.size > PARTIAL_COMPARE_CACHE_LIMIT) {
    const oldest = partialCompareCache.keys().next().value
    if (oldest === undefined) break
    partialCompareCache.delete(oldest)
  }
}

async function evaluateCompare(
  deps: EvaluationServiceDeps,
  input: ValidatedEvaluationInput,
  selection: { provider: string; model: string; reasoningEffort?: string },
  templateId: string,
  signal: AbortSignal | undefined,
  previous: EvaluationRecord | null = null,
): Promise<{ record: EvaluationRecord; retryCount: number }> {
  const startedAt = Date.now()
  const timeoutMs = deps.compareItemTimeoutMs ?? DEFAULT_COMPARE_ITEM_TIMEOUT_MS
  const inflation = computeLengthInflation(input.originalPrompt!, input.prompt)
  const staticChecks = buildCompareStaticChecks({
    testInput: input.testInput!,
    originalPrompt: input.originalPrompt!,
    currentPrompt: input.prompt,
    originalOutput: input.originalOutput!,
    currentOutput: input.modelOutput!,
  })
  const staticChecksSummary = [
    ...staticChecks.originalIssues.map((line) => `original: ${line}`),
    ...staticChecks.currentIssues.map((line) => `current: ${line}`),
    ...constraintMissingLines(staticChecks.constraintMissing),
  ]

  const pairwiseByOrder = new Map<'ab' | 'ba', ComparePairwiseRecord>()
  if (previous?.mode === 'compare' && input.level === 'strict') {
    for (const record of previous.pairwise ?? []) pairwiseByOrder.set(record.order, record)
  }
  const failedItems: CompareFailedItem[] = []
  let retryCount = 0
  let usage: UsageSummary | null = null
  let summaryData: ReturnType<typeof parseEvaluationOutput> | null = null
  let rawText = ''
  let failedLevel = 5

  if (input.level === 'strict') {
    const orders = (['ab', 'ba'] as const)
      .slice(0, COMPARE_MAX_CONCURRENCY)
      .filter((order) => !pairwiseByOrder.has(order))
    const attempts = await Promise.all(
      orders.map((order) => runPairwise(deps, input, selection, order, timeoutMs, signal)),
    )
    for (const attempt of attempts) {
      retryCount += attempt.retryCount
      usage = mergeUsage(usage, attempt.usage)
      if (attempt.ok) {
        pairwiseByOrder.set(attempt.record.order, attempt.record)
      } else {
        failedItems.push({ item: attempt.item, reason: attempt.reason })
        if (!rawText) rawText = attempt.rawText
        failedLevel = attempt.failedLevel
      }
    }
    const pairwise = (['ab', 'ba'] as const)
      .map((order) => pairwiseByOrder.get(order))
      .filter((record): record is ComparePairwiseRecord => record !== undefined)
    if (failedItems.length === 0) {
      const summary = await runCompareSummary(deps, input, selection, templateId, pairwise, timeoutMs, signal)
      retryCount += summary.retryCount
      usage = mergeUsage(usage, summary.usage)
      rawText = summary.rawText
      if (summary.ok) summaryData = summary.data
      else {
        failedItems.push({ item: 'summary', reason: summary.reason })
        failedLevel = summary.failedLevel
      }
    }
  } else {
    const summary = await runCompareSummary(deps, input, selection, templateId, [], timeoutMs, signal)
    retryCount += summary.retryCount
    usage = mergeUsage(usage, summary.usage)
    rawText = summary.rawText
    if (summary.ok) summaryData = summary.data
    else {
      failedItems.push({ item: 'standard', reason: summary.reason })
      failedLevel = summary.failedLevel
    }
  }

  const pairwise = (['ab', 'ba'] as const)
    .map((order) => pairwiseByOrder.get(order))
    .filter((record): record is ComparePairwiseRecord => record !== undefined)
  const partial = failedItems.length > 0
  const status: EvaluationStatus = partial ? (input.level === 'strict' ? 'partial' : 'degraded') : 'complete'
  const completeData = summaryData && summaryData.status === 'complete' ? summaryData.data : null
  const summaryVerdict = completeData?.verdict
    ? {
        winner: mapWinnerToIdentity(completeData.verdict.winner, 'ab'),
        summary: completeData.verdict.summary,
        confidence: completeData.verdict.confidence,
        conflictSignals: completeData.verdict.conflictSignals,
        stopSignals: completeData.verdict.stopSignals,
      }
    : undefined
  const verdict = aggregateCompareResult({
    level: input.level,
    partial,
    pairwise,
    summary: summaryVerdict,
    constraintMissingCount: staticChecks.constraintMissing.length,
    inflation,
    language: input.language,
  })

  const id = `eval-${randomUUID()}`
  const chainId = input.chainId ?? `eval-${randomUUID()}`
  const judge: EvaluationRecord['judge'] = { provider: selection.provider, model: selection.model }
  if (selection.reasoningEffort) judge.reasoningEffort = selection.reasoningEffort

  const record: EvaluationRecord = {
    id,
    chainId,
    createdAt: Date.now(),
    mode: 'compare',
    level: input.level,
    templateId,
    contentFingerprint: contentFingerprint(input.prompt),
    judge,
    status,
    verdict,
    pairwise,
    inflation,
    staticChecks: staticChecksSummary,
    durationMs: Date.now() - startedAt,
    usage,
    persisted: false,
  }
  if (input.versionId !== undefined) record.versionId = input.versionId
  if (input.target !== undefined) record.target = input.target

  if (status === 'complete' && completeData) {
    const levels: Record<string, number> = {}
    for (const dimension of completeData.dimensions) levels[dimension.id] = dimension.level ?? 1
    const weighted = computeWeightedScore('compare', levels)
    record.score = Math.max(0, Math.min(100, weighted - inflation.penalty))
    record.dimensions = completeData.dimensions
    record.advice = completeData.advice
  } else {
    record.score = null
    record.dimensions = []
    record.advice = completeData?.advice ?? []
    if (failedItems.length > 0) record.failedItems = failedItems
    record.rawOutput = rawText
    record.diagnostic = {
      failedLevel,
      errorCode: failedItems[0]?.reason ?? 'COMPARE_PARTIAL',
      retryCount,
      modelName: `${selection.provider}/${selection.model}`,
      templateId,
    }
  }
  cachePartialCompare(record)
  return { record, retryCount }
}

/**
 * 评估编排：校验输入 → 解析裁判模型 → 构造证据块 → 调用裁判 → 五级结构化解析 →
 * 失败时携带纠错消息受控重试 1 次 → 组装记录并按需经 HistoryService 持久化。
 * compare 模式走双档（standard 单次汇总裁判；strict 两次成对 + 一次汇总），
 * 子项失败或超时以 partial 保留成功证据，不整体失败。
 */
export async function evaluatePrompt(
  deps: EvaluationServiceDeps,
  raw: unknown,
  options: { signal?: AbortSignal } = {},
): Promise<EvaluatePromptResult> {
  const maxInputChars = resolveMaxInputChars(deps.maxInputChars)
  const input = parseRequest(raw, maxInputChars)

  let previous: EvaluationRecord | null = null
  if (input.retryEvaluationId) {
    previous =
      (await deps.history.getEvaluation(input.retryEvaluationId)) ??
      partialCompareCache.get(input.retryEvaluationId) ??
      null
    if (previous) {
      if (previous.mode !== input.mode) invalid()
      if (input.chainId === undefined) input.chainId = previous.chainId
      if (previous.level && isValidEvaluationLevel(previous.level)) input.level = previous.level
    } else if (deps.logger?.warn) {
      deps.logger.warn('prompt-studio: retry target not found, re-running with requested inputs')
    }
  }

  const template = findEvaluationTemplate(input.mode)
  if (input.templateId !== template.id) throw new PromptError(ERROR_CODES.templateNotFound, 404)
  const selection = await resolveSelection(deps.gateway, {
    provider: input.provider,
    model: input.model,
    reasoningEffort: input.reasoningEffort,
  })

  let record: EvaluationRecord
  let retryCount = 0
  if (input.mode === 'compare') {
    const outcome = await evaluateCompare(deps, input, selection, template.id, options.signal, previous)
    record = outcome.record
    retryCount = outcome.retryCount
  } else {
    const evidence = buildEvaluationEvidence(
      input.mode === 'result'
        ? { prompt: input.prompt, testInput: input.testInput, modelOutput: input.modelOutput }
        : { prompt: input.prompt },
    )
    const system = template.body[input.language]
    const baseMessages = [{ role: 'user' as const, content: [{ type: 'text' as const, text: evidence }] }]
    const startedAt = Date.now()

    const first = await collectCompletion(deps.gateway, {
      selection,
      system,
      messages: baseMessages,
      signal: options.signal,
    })
    let usage: UsageSummary | null = first.usage
    let rawOutput = first.content
    let parsed = parseEvaluationOutput(rawOutput, input.mode)

    if (parsed.status === 'degraded') {
      retryCount = 1
      const correction = buildCorrectionMessage(parsed, input.mode, input.language)
      try {
        const second = await collectCompletion(deps.gateway, {
          selection,
          system,
          messages: [
            ...baseMessages,
            {
              role: 'assistant',
              content: [{ type: 'text', text: rawOutput.slice(0, EVALUATION_LIMITS.maxOutputChars) }],
            },
            { role: 'user', content: [{ type: 'text', text: correction }] },
          ],
          signal: options.signal,
        })
        rawOutput = second.content
        usage = second.usage ?? usage
        parsed = parseEvaluationOutput(rawOutput, input.mode)
      } catch (error) {
        if (error instanceof PromptError && error.code !== ERROR_CODES.providerError) throw error
        deps.logger?.warn?.('prompt-studio: evaluation retry failed', error)
      }
    }

    const durationMs = Date.now() - startedAt
    const id = `eval-${randomUUID()}`
    const chainId = input.chainId ?? `eval-${randomUUID()}`
    const status: EvaluationStatus = parsed.status
    const judge: EvaluationRecord['judge'] = { provider: selection.provider, model: selection.model }
    if (selection.reasoningEffort) judge.reasoningEffort = selection.reasoningEffort
    record = {
      id,
      chainId,
      createdAt: Date.now(),
      mode: input.mode,
      templateId: template.id,
      contentFingerprint: contentFingerprint(input.prompt),
      judge,
      status,
      durationMs,
      usage,
      persisted: false,
    }
    if (input.versionId !== undefined) record.versionId = input.versionId
    if (input.target !== undefined) record.target = input.target
    if (parsed.status === 'complete') {
      record.score = parsed.data.score
      record.dimensions = parsed.data.dimensions
      record.advice = parsed.data.advice
      if (parsed.data.patchPlan.length > 0) record.patchPlan = parsed.data.patchPlan
    } else {
      record.score = null
      record.dimensions = []
      record.advice = parsed.advice
      record.rawOutput = parsed.rawText
      record.diagnostic = degradedDiagnostic(parsed, retryCount, selection, template.id)
    }
  }

  let persisted = false
  if (input.chainId !== undefined) {
    try {
      await deps.history.saveEvaluation(record)
      persisted = true
      record.persisted = true
    } catch (error) {
      deps.logger?.warn?.('prompt-studio: evaluation persistence failed', error)
    }
  }
  return { evaluation: record, retryCount, persisted }
}
