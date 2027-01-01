import { randomUUID } from 'node:crypto'
import { ERROR_CODES, resolveMaxInputChars, type UsageSummary } from '../shared/contract.ts'
import {
  EVALUATION_LIMITS,
  EVALUATION_TEMPLATE_IDS,
  isValidEvaluationMode,
  isValidEvaluationTarget,
  type EvaluatePromptResult,
  type EvaluationDiagnostic,
  type EvaluationMode,
  type EvaluationRecord,
  type EvaluationStatus,
} from '../shared/evaluation.ts'
import { HISTORY_KEY_PATTERN } from '../shared/history.ts'
import { PromptError } from '../core/errors.ts'
import { buildEvaluationEvidence } from '../core/evaluation/evidence.ts'
import { contentFingerprint } from '../core/evaluation/fingerprint.ts'
import {
  buildCorrectionMessage,
  parseEvaluationOutput,
  type EvaluationParseDegraded,
} from '../core/evaluation/rubric.ts'
import { collectCompletion, resolveSelection, type GatewayDeps } from './gateway.ts'
import { findEvaluationTemplate, findEvaluationTemplateById } from './evaluation-templates.ts'
import type { HistoryService } from './history.ts'

export type EvaluationLogger = {
  warn?(...args: unknown[]): void
}

export type EvaluationServiceDeps = {
  gateway: GatewayDeps
  history: HistoryService
  logger?: EvaluationLogger
  maxInputChars?: number
}

type ValidatedEvaluationInput = {
  language: 'zh' | 'en'
  mode: EvaluationMode
  prompt: string
  testInput?: string
  modelOutput?: string
  chainId?: string
  versionId?: string
  target?: 'version' | 'original' | 'input'
  templateId: string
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
  if (typeof record.prompt !== 'string') invalid()
  const prompt = record.prompt
  if (prompt.trim().length === 0) throw new PromptError(ERROR_CODES.emptyInput, 400)
  if (prompt.length > maxInputChars) throw new PromptError(ERROR_CODES.inputTooLong, 400)
  const testInput = typeof record.testInput === 'string' ? record.testInput : undefined
  const modelOutput = typeof record.modelOutput === 'string' ? record.modelOutput : undefined
  if (mode === 'result') {
    if (!testInput || testInput.trim().length === 0) invalid()
    if (!modelOutput || modelOutput.trim().length === 0) invalid()
    if (testInput.length > maxInputChars) throw new PromptError(ERROR_CODES.inputTooLong, 400)
    if (modelOutput.length > EVALUATION_LIMITS.maxModelOutputChars) invalid()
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
    prompt,
    testInput: mode === 'result' ? testInput : undefined,
    modelOutput: mode === 'result' ? modelOutput : undefined,
    chainId,
    versionId,
    target,
    templateId,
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

/**
 * 评估编排：校验输入 → 解析裁判模型 → 构造证据块 → 调用裁判 → 五级结构化解析 →
 * 失败时携带纠错消息受控重试 1 次 → 组装记录并按需经 HistoryService 持久化。
 * 评估写入失败不会让整次评估失败，只在记录上标记 persisted=false。
 */
export async function evaluatePrompt(
  deps: EvaluationServiceDeps,
  raw: unknown,
  options: { signal?: AbortSignal } = {},
): Promise<EvaluatePromptResult> {
  const maxInputChars = resolveMaxInputChars(deps.maxInputChars)
  const input = parseRequest(raw, maxInputChars)
  const template = findEvaluationTemplate(input.mode)
  if (input.templateId !== template.id) throw new PromptError(ERROR_CODES.templateNotFound, 404)
  const selection = await resolveSelection(deps.gateway, {
    provider: input.provider,
    model: input.model,
    reasoningEffort: input.reasoningEffort,
  })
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
  let outcome = parseEvaluationOutput(rawOutput, input.mode)
  let retryCount = 0

  if (outcome.status === 'degraded') {
    retryCount = 1
    const correction = buildCorrectionMessage(outcome, input.mode, input.language)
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
      outcome = parseEvaluationOutput(rawOutput, input.mode)
    } catch (error) {
      if (error instanceof PromptError && error.code !== ERROR_CODES.providerError) throw error
      deps.logger?.warn?.('prompt-studio: evaluation retry failed', error)
    }
  }

  const durationMs = Date.now() - startedAt
  const id = `eval-${randomUUID()}`
  const chainId = input.chainId ?? `eval-${randomUUID()}`
  const status: EvaluationStatus = outcome.status
  const judge: EvaluationRecord['judge'] = { provider: selection.provider, model: selection.model }
  if (selection.reasoningEffort) judge.reasoningEffort = selection.reasoningEffort
  const record: EvaluationRecord = {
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
  if (outcome.status === 'complete') {
    record.score = outcome.data.score
    record.dimensions = outcome.data.dimensions
    record.advice = outcome.data.advice
    if (outcome.data.patchPlan.length > 0) record.patchPlan = outcome.data.patchPlan
  } else {
    record.score = null
    record.dimensions = []
    record.advice = outcome.advice
    record.rawOutput = outcome.rawText
    record.diagnostic = degradedDiagnostic(outcome, retryCount, selection, template.id)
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
