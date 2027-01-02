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
  toCompareEvidenceInput,
} from '../core/evaluation/compare.ts'
import {
  buildCorrectionMessage,
  buildPairwiseCorrectionMessage,
  parseEvaluationOutput,
  parsePairwiseOutput,
  type CompareJudgeVerdict,
  type EvaluationParseDegraded,
  type EvaluationParseOutcome,
  type ParsedEvaluationData,
} from '../core/evaluation/rubric.ts'
import { collectCompletion, resolveSelection, type CompletionResult, type GatewayDeps } from './gateway.ts'
import {
  buildCustomEvaluationBody,
  buildPairwiseSystemPrompt,
  findEvaluationTemplateById,
  sanitizeCustomReviewerText,
} from './evaluation-templates.ts'
import { customBodyToText, type CustomTemplate } from '../shared/custom-templates.ts'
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
  /** 实例级局部降级缓存；未注入时不承接无 chainId 的局部重试。 */
  partialCache?: PartialCompareCache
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

function parseRequest(
  raw: unknown,
  maxInputChars: number,
  customTemplates: readonly CustomTemplate[] = [],
): ValidatedEvaluationInput {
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
    const builtin = findEvaluationTemplateById(record.templateId)
    if (builtin) {
      if (builtin.mode !== mode) invalid()
      templateId = builtin.id
    } else if (customTemplates.some((entry) => entry.id === record.templateId && entry.templateType === 'evaluate')) {
      // 自定义评估模板跨 prompt-only / result / compare 三模式通用，评审角色与侧重由模板提供，锁定段由引擎拼接。
      templateId = record.templateId
    } else {
      throw new PromptError(ERROR_CODES.templateNotFound, 404)
    }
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

type EvaluationSystemResolution = { ok: true; system: string } | { ok: false; reason: string }

/** 解析内置或自定义评估模板为最终 system 提示词；自定义模板只贡献评审角色/侧重，锁定段由引擎强制拼接。 */
function resolveEvaluationSystem(
  templateId: string,
  mode: EvaluationMode,
  language: 'zh' | 'en',
  customTemplates: readonly CustomTemplate[],
): EvaluationSystemResolution {
  const builtin = findEvaluationTemplateById(templateId)
  if (builtin) {
    if (builtin.mode !== mode) return { ok: false, reason: ERROR_CODES.templateNotFound }
    return { ok: true, system: builtin.body[language] }
  }
  const custom = customTemplates.find((entry) => entry.id === templateId && entry.templateType === 'evaluate')
  if (!custom) return { ok: false, reason: ERROR_CODES.templateNotFound }
  const reviewer = sanitizeCustomReviewerText(customBodyToText(custom.body))
  return { ok: true, system: buildCustomEvaluationBody(mode, language, reviewer) }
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

type JudgeSelection = { provider: string; model: string; reasoningEffort?: string }

type JudgeMessages = Array<{ role: 'user' | 'assistant'; content: Array<{ type: 'text'; text: string }> }>

type JudgeParseComplete<T> = { status: 'complete'; value: T }
type JudgeParseDegraded = { status: 'degraded'; errorCode: string; failedLevel: number; correction: string }
type JudgeParseDegradedWithFallback<T> = JudgeParseDegraded & { fallback: T }

type JudgeRunResult<T, D extends JudgeParseDegraded = JudgeParseDegraded> = {
  outcome: JudgeParseComplete<T> | D
  retryCount: number
  usage: UsageSummary | null
  rawText: string
  retryError?: unknown
}

/**
 * 统一裁判调用的超时控制、解析失败 1 次纠错重试与真实用量累加。
 * 首次调用异常向上抛出；纠错重试异常写入 retryError 并保留首次解析结果与用量，由调用方决定收敛方式。
 */
async function runJudgeWithRetry<T, D extends JudgeParseDegraded = JudgeParseDegraded>(
  deps: EvaluationServiceDeps,
  selection: JudgeSelection,
  system: string,
  messages: JudgeMessages,
  options: {
    timeoutMs?: number
    signal?: AbortSignal
    parse: (content: string) => JudgeParseComplete<T> | D
  },
): Promise<JudgeRunResult<T, D>> {
  const call = (callMessages: JudgeMessages): Promise<CompletionResult> => {
    const run = (callSignal: AbortSignal | undefined): Promise<CompletionResult> =>
      collectCompletion(deps.gateway, { selection, system, messages: callMessages, signal: callSignal })
    return options.timeoutMs !== undefined
      ? withItemTimeout(options.timeoutMs, options.signal, (itemSignal) => run(itemSignal))
      : run(options.signal)
  }
  const first = await call(messages)
  const firstUsage = mergeUsage(null, first.usage)
  let outcome = options.parse(first.content)
  if (outcome.status !== 'degraded') {
    return { outcome, retryCount: 0, usage: firstUsage, rawText: first.content }
  }
  const correction = outcome.correction
  const retryMessages: JudgeMessages = [
    ...messages,
    {
      role: 'assistant',
      content: [{ type: 'text', text: first.content.slice(0, EVALUATION_LIMITS.maxOutputChars) }],
    },
    { role: 'user', content: [{ type: 'text', text: correction }] },
  ]
  try {
    const second = await call(retryMessages)
    return {
      outcome: options.parse(second.content),
      retryCount: 1,
      usage: mergeUsage(firstUsage, second.usage),
      rawText: second.content,
    }
  } catch (error) {
    return { outcome, retryCount: 1, usage: firstUsage, rawText: first.content, retryError: error }
  }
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

type JudgeFailure = {
  ok: false
  reason: string
  retryCount: number
  usage: UsageSummary | null
  rawText: string
  failedLevel: number
}

function failedJudgeAttempt(
  reason: string,
  run: { retryCount: number; usage: UsageSummary | null; rawText: string },
  failedLevel = 5,
): JudgeFailure {
  return { ok: false, reason, retryCount: run.retryCount, usage: run.usage, rawText: run.rawText, failedLevel }
}

/** 把一次裁判调用收敛为成功结果或失败项；纠错重试异常与解析降级都映射为结构化失败。 */
function settleJudgeRun<T, D extends JudgeParseDegraded>(
  run: JudgeRunResult<T, D>,
  signal: AbortSignal | undefined,
): { ok: true; value: T; retryCount: number; usage: UsageSummary | null; rawText: string } | JudgeFailure {
  if (run.retryError !== undefined) {
    if (signal?.aborted) throw run.retryError
    return failedJudgeAttempt(errorReason(run.retryError), run)
  }
  if (run.outcome.status === 'degraded') {
    return failedJudgeAttempt(run.outcome.errorCode, run, run.outcome.failedLevel)
  }
  return { ok: true, value: run.outcome.value, retryCount: run.retryCount, usage: run.usage, rawText: run.rawText }
}

function failedJudgeCall(error: unknown, signal: AbortSignal | undefined): JudgeFailure {
  if (signal?.aborted) throw error
  return failedJudgeAttempt(errorReason(error), { retryCount: 0, usage: null, rawText: '' })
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
  selection: JudgeSelection,
  order: 'ab' | 'ba',
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<PairwiseAttempt> {
  const evidence = buildCompareEvidence(toCompareEvidenceInput(input), order)
  const item = order === 'ab' ? 'pairwise-ab' : 'pairwise-ba'
  const startedAt = Date.now()
  const system = buildPairwiseSystemPrompt(input.language)
  const messages: JudgeMessages = [{ role: 'user', content: [{ type: 'text', text: evidence }] }]
  try {
    const run = await runJudgeWithRetry(deps, selection, system, messages, {
      timeoutMs,
      signal,
      parse: (content) => {
        const parsed = parsePairwiseOutput(content)
        if (parsed.status === 'complete') return { status: 'complete', value: parsed }
        return {
          status: 'degraded',
          errorCode: parsed.errorCode,
          failedLevel: parsed.failedLevel,
          correction: buildPairwiseCorrectionMessage(parsed, input.language),
        }
      },
    })
    const settled = settleJudgeRun(run, signal)
    if (!settled.ok) return { ...settled, item }
    const outcome = settled.value
    return {
      ok: true,
      retryCount: settled.retryCount,
      usage: settled.usage,
      record: {
        order,
        rawWinner: outcome.winner,
        winner: mapWinnerToIdentity(outcome.winner, order),
        rationale: outcome.rationale,
        durationMs: Date.now() - startedAt,
        usage: settled.usage,
      },
    }
  } catch (error) {
    return { ...failedJudgeCall(error, signal), item }
  }
}

type SummaryAttempt =
  | {
      ok: true
      verdict: CompareJudgeVerdict
      data: ParsedEvaluationData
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
  selection: JudgeSelection,
  templateId: string,
  pairwise: readonly ComparePairwiseRecord[],
  timeoutMs: number,
  signal: AbortSignal | undefined,
  customTemplates: readonly CustomTemplate[] = [],
): Promise<SummaryAttempt> {
  const resolution = resolveEvaluationSystem(templateId, input.mode, input.language, customTemplates)
  if (!resolution.ok) {
    return { ok: false, reason: resolution.reason, retryCount: 0, usage: null, rawText: '', failedLevel: 5 }
  }
  const evidence = buildCompareSummaryEvidence(toCompareEvidenceInput(input), pairwise)
  const system = resolution.system
  const messages: JudgeMessages = [{ role: 'user', content: [{ type: 'text', text: evidence }] }]
  try {
    const run = await runJudgeWithRetry(deps, selection, system, messages, {
      timeoutMs,
      signal,
      parse: (content) => {
        const parsed = parseEvaluationOutput(content, 'compare')
        if (parsed.status === 'complete') return { status: 'complete', value: parsed.data }
        return {
          status: 'degraded',
          errorCode: parsed.errorCode,
          failedLevel: parsed.failedLevel,
          correction: buildCorrectionMessage(parsed, 'compare', input.language),
        }
      },
    })
    const settled = settleJudgeRun(run, signal)
    if (!settled.ok) return settled
    const data = settled.value
    if (!data.verdict) return failedJudgeAttempt('MISSING_VERDICT', settled, 4)
    return {
      ok: true,
      verdict: data.verdict,
      data,
      retryCount: settled.retryCount,
      usage: settled.usage,
      rawText: settled.rawText,
    }
  } catch (error) {
    return failedJudgeCall(error, signal)
  }
}

/** 无 chainId 的严格档局部降级记录无法经 HistoryService 找回，用实例级有界缓存承接「重试失败项」。 */
const PARTIAL_COMPARE_CACHE_LIMIT = 32

export type CompareInputFingerprint = {
  originalPrompt: string
  prompt: string
  testInput: string
  originalOutput: string
  modelOutput: string
  judgeProvider: string
  judgeModel: string
  judgeReasoningEffort: string | null
  level: EvaluationLevel
}

export type PartialCompareCacheEntry = {
  record: EvaluationRecord
  fingerprint: CompareInputFingerprint
}

/** 随插件实例创建的局部降级缓存：上限 32 条 FIFO，清空历史、隐私模式切换或插件销毁时整体清空。 */
export class PartialCompareCache {
  private readonly entries = new Map<string, PartialCompareCacheEntry>()

  get(id: string): PartialCompareCacheEntry | undefined {
    return this.entries.get(id)
  }

  set(record: EvaluationRecord, fingerprint: CompareInputFingerprint): void {
    if (record.mode !== 'compare' || record.status !== 'partial') return
    this.entries.delete(record.id)
    this.entries.set(record.id, { record, fingerprint })
    while (this.entries.size > PARTIAL_COMPARE_CACHE_LIMIT) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
  }

  delete(id: string): void {
    this.entries.delete(id)
  }

  clear(): void {
    this.entries.clear()
  }
}

function compareInputFingerprint(input: ValidatedEvaluationInput, selection: JudgeSelection): CompareInputFingerprint {
  return {
    originalPrompt: input.originalPrompt ?? '',
    prompt: input.prompt,
    testInput: input.testInput ?? '',
    originalOutput: input.originalOutput ?? '',
    modelOutput: input.modelOutput ?? '',
    judgeProvider: selection.provider,
    judgeModel: selection.model,
    judgeReasoningEffort: selection.reasoningEffort ?? null,
    level: input.level,
  }
}

function compareInputFingerprintValues(fingerprint: CompareInputFingerprint): readonly (string | null)[] {
  return [
    fingerprint.originalPrompt,
    fingerprint.prompt,
    fingerprint.testInput,
    fingerprint.originalOutput,
    fingerprint.modelOutput,
    fingerprint.judgeProvider,
    fingerprint.judgeModel,
    fingerprint.judgeReasoningEffort,
    fingerprint.level,
  ]
}

function sameCompareInputFingerprint(a: CompareInputFingerprint, b: CompareInputFingerprint): boolean {
  const left = compareInputFingerprintValues(a)
  const right = compareInputFingerprintValues(b)
  return left.every((value, index) => value === right[index])
}

/** 仅当旧记录是严格档 partial 且输入、裁判与档位指纹一致时才允许复用其成对评判。 */
function canReusePreviousPairwise(
  previous: EvaluationRecord,
  input: ValidatedEvaluationInput,
  selection: JudgeSelection,
  cachedFingerprint: CompareInputFingerprint | null,
): boolean {
  if (previous.mode !== 'compare' || previous.status !== 'partial') return false
  if (previous.level !== 'strict' || input.level !== 'strict') return false
  const expected = compareInputFingerprint(input, selection)
  if (cachedFingerprint) return sameCompareInputFingerprint(cachedFingerprint, expected)
  // 历史持久化记录没有内存指纹：核对提示词内容指纹与裁判选择，任一不一致都重跑成对评判。
  const judge = previous.judge
  if (!judge) return false
  return (
    previous.contentFingerprint === contentFingerprint(input.prompt) &&
    judge.provider === selection.provider &&
    judge.model === selection.model &&
    (judge.reasoningEffort ?? null) === (selection.reasoningEffort ?? null)
  )
}

function truncateStaticCheckLine(line: string): string {
  const limit = EVALUATION_LIMITS.maxStaticCheckLineChars
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line
}

async function evaluateCompare(
  deps: EvaluationServiceDeps,
  input: ValidatedEvaluationInput,
  selection: { provider: string; model: string; reasoningEffort?: string },
  templateId: string,
  signal: AbortSignal | undefined,
  previous: EvaluationRecord | null = null,
  customTemplates: readonly CustomTemplate[] = [],
): Promise<{ record: EvaluationRecord; retryCount: number }> {
  const startedAt = Date.now()
  const timeoutMs = deps.compareItemTimeoutMs ?? DEFAULT_COMPARE_ITEM_TIMEOUT_MS
  const inflation = computeLengthInflation(input.originalPrompt!, input.prompt)
  const staticChecks = buildCompareStaticChecks(toCompareEvidenceInput(input))
  const staticChecksSummary = [
    ...staticChecks.originalIssues.map((line) => `original: ${line}`),
    ...staticChecks.currentIssues.map((line) => `current: ${line}`),
    ...constraintMissingLines(staticChecks.constraintMissing),
  ]
    .map(truncateStaticCheckLine)
    .slice(0, EVALUATION_LIMITS.maxStaticChecks)

  const pairwiseByOrder = new Map<'ab' | 'ba', ComparePairwiseRecord>()
  if (previous && input.level === 'strict') {
    for (const record of previous.pairwise ?? []) pairwiseByOrder.set(record.order, record)
  }
  const failedItems: CompareFailedItem[] = []
  let retryCount = 0
  let usage: UsageSummary | null = null
  let summaryData: ParsedEvaluationData | null = null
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
        if (failedItems.length === 1) {
          rawText = attempt.rawText
          failedLevel = attempt.failedLevel
        }
      }
    }
    const pairwise = (['ab', 'ba'] as const)
      .map((order) => pairwiseByOrder.get(order))
      .filter((record): record is ComparePairwiseRecord => record !== undefined)
    if (failedItems.length === 0) {
      const summary = await runCompareSummary(
        deps,
        input,
        selection,
        templateId,
        pairwise,
        timeoutMs,
        signal,
        customTemplates,
      )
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
    const summary = await runCompareSummary(deps, input, selection, templateId, [], timeoutMs, signal, customTemplates)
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
  const completeData = summaryData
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
  deps.partialCache?.set(record, compareInputFingerprint(input, selection))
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
  const customTemplates = await deps.history.listTemplates()
  const input = parseRequest(raw, maxInputChars, customTemplates)

  let previous: EvaluationRecord | null = null
  let previousFromCache = false
  let cachedFingerprint: CompareInputFingerprint | null = null
  if (input.retryEvaluationId) {
    const cached = deps.partialCache?.get(input.retryEvaluationId)
    const stored = await deps.history.getEvaluation(input.retryEvaluationId)
    previous = stored ?? cached?.record ?? null
    previousFromCache = stored === null && cached !== undefined
    // 即使旧记录来自历史持久化，只要实例缓存仍在就用完整指纹校验，不退回只看提示词的宽松判断。
    cachedFingerprint = cached?.fingerprint ?? null
    if (previous) {
      if (previous.mode !== input.mode) invalid()
      // 仅历史持久化记录回填链 id；仅命中内存缓存的旧 chainId 可能已随清空/隐私切换失效，不跨界回填。
      if (!previousFromCache && input.chainId === undefined) input.chainId = previous.chainId
      if (previous.level && isValidEvaluationLevel(previous.level)) input.level = previous.level
    } else if (deps.logger?.warn) {
      deps.logger.warn('prompt-studio: retry target not found, re-running with requested inputs')
    }
  }

  const systemResolution = resolveEvaluationSystem(input.templateId, input.mode, input.language, customTemplates)
  if (!systemResolution.ok) throw new PromptError(ERROR_CODES.templateNotFound, 404)
  const resolvedSystem = systemResolution.system
  const selection = await resolveSelection(deps.gateway, {
    provider: input.provider,
    model: input.model,
    reasoningEffort: input.reasoningEffort,
  })

  let record: EvaluationRecord
  let retryCount = 0
  if (input.mode === 'compare') {
    const reusablePrevious =
      previous && canReusePreviousPairwise(previous, input, selection, cachedFingerprint) ? previous : null
    const outcome = await evaluateCompare(
      deps,
      input,
      selection,
      input.templateId,
      options.signal,
      reusablePrevious,
      customTemplates,
    )
    record = outcome.record
    retryCount = outcome.retryCount
  } else {
    const evidence = buildEvaluationEvidence(
      input.mode === 'result'
        ? { prompt: input.prompt, testInput: input.testInput, modelOutput: input.modelOutput }
        : { prompt: input.prompt },
    )
    const system = resolvedSystem
    const baseMessages = [{ role: 'user' as const, content: [{ type: 'text' as const, text: evidence }] }]
    const startedAt = Date.now()

    const run = await runJudgeWithRetry<EvaluationParseOutcome, JudgeParseDegradedWithFallback<EvaluationParseOutcome>>(
      deps,
      selection,
      system,
      baseMessages,
      {
        signal: options.signal,
        parse: (content) => {
          const parsed = parseEvaluationOutput(content, input.mode)
          if (parsed.status === 'complete') return { status: 'complete', value: parsed }
          return {
            status: 'degraded',
            errorCode: parsed.errorCode,
            failedLevel: parsed.failedLevel,
            correction: buildCorrectionMessage(parsed, input.mode, input.language),
            fallback: parsed,
          }
        },
      },
    )
    retryCount = run.retryCount
    if (run.retryError !== undefined) {
      if (run.retryError instanceof PromptError && run.retryError.code !== ERROR_CODES.providerError) {
        throw run.retryError
      }
      deps.logger?.warn?.('prompt-studio: evaluation retry failed', run.retryError)
    }
    const usage: UsageSummary | null = run.usage
    const parsed = run.outcome.status === 'complete' ? run.outcome.value : run.outcome.fallback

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
      templateId: input.templateId,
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
      record.diagnostic = degradedDiagnostic(parsed, retryCount, selection, input.templateId)
    }
  }

  if (input.retryEvaluationId && record.status === 'complete') deps.partialCache?.delete(input.retryEvaluationId)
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
