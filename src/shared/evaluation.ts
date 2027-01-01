import type { UsageSummary } from './contract.ts'

/** 评估模式：仅评提示词（5 维）与结合实测输出（4 维）。 */
export const EVALUATION_MODES = ['prompt-only', 'result'] as const
export type EvaluationMode = (typeof EVALUATION_MODES)[number]

export const EVALUATION_STATUSES = ['complete', 'degraded', 'partial'] as const
export type EvaluationStatus = (typeof EVALUATION_STATUSES)[number]

export const EVALUATION_TEMPLATE_IDS: Record<EvaluationMode, string> = {
  'prompt-only': 'builtin-evaluate-prompt-only',
  result: 'builtin-evaluate-result',
}

export const EVALUATION_LIMITS = {
  maxQuoteChars: 600,
  maxRationaleChars: 2000,
  maxAdviceChars: 400,
  maxOutputChars: 80000,
  maxModelOutputChars: 200000,
  maxPatchPlanItems: 5,
  maxPatchIdChars: 64,
  maxPatchTitleChars: 120,
  maxPatchDescriptionChars: 400,
  maxPatchTextChars: 4000,
  maxPatchOccurrence: 100,
} as const

export const EVALUATION_TARGETS = ['version', 'original', 'input'] as const
export type EvaluationTarget = (typeof EVALUATION_TARGETS)[number]

export type EvaluationDimensionRecord = {
  id: string
  level: number | null
  quote: string
  rationale: string
}

export type EvaluationDiagnostic = {
  failedLevel: number
  errorCode: string
  retryCount: number
  modelName: string
  templateId: string
}

export type EvaluationJudge = {
  provider: string
  model: string
  reasoningEffort?: string
}

/** 精确锚点补丁：oldText 按 occurrence（1 起始）精确命中当前生效文本后替换为 newText。 */
export type PatchSuggestion = {
  id: string
  title: string
  description?: string
  oldText: string
  newText: string
  occurrence: number
}

/** 评估驱动重写时随请求发送的评估结论上下文，作为证据数据注入重写模板。 */
export type RewriteEvaluationContext = {
  evaluationId?: string
  mode: EvaluationMode
  score: number | null
  dimensions: Array<{ id: string; level: number | null; rationale?: string }>
  advice: string[]
  /** Layer 1 静态检查与硬约束差分检出的问题摘要（纯文本）。 */
  staticChecks: string[]
}

/** 评估记录：成功与降级共用同一结构，降级态 score 为 null 且保留原始模型输出与诊断摘要。 */
export type EvaluationRecord = {
  id: string
  chainId: string
  createdAt: number
  mode?: EvaluationMode
  templateId?: string
  versionId?: string
  target?: EvaluationTarget
  contentFingerprint?: string
  judge?: EvaluationJudge
  status?: EvaluationStatus
  score?: number | null
  dimensions?: EvaluationDimensionRecord[]
  advice?: string[]
  patchPlan?: PatchSuggestion[]
  rawOutput?: string
  diagnostic?: EvaluationDiagnostic
  durationMs?: number
  usage?: UsageSummary | null
  persisted?: boolean
}

export type EvaluatePromptPayload = {
  language?: 'zh' | 'en'
  mode: EvaluationMode
  prompt: string
  testInput?: string
  modelOutput?: string
  chainId?: string
  versionId?: string
  target?: EvaluationTarget
  templateId?: string
  provider?: string
  model?: string
  reasoningEffort?: string | null
}

export type EvaluatePromptResult = {
  evaluation: EvaluationRecord
  retryCount: number
  persisted: boolean
}

export function isValidEvaluationMode(value: unknown): value is EvaluationMode {
  return typeof value === 'string' && (EVALUATION_MODES as readonly string[]).includes(value)
}

export function isValidEvaluationStatus(value: unknown): value is EvaluationStatus {
  return typeof value === 'string' && (EVALUATION_STATUSES as readonly string[]).includes(value)
}

export function isValidEvaluationTarget(value: unknown): value is EvaluationTarget {
  return typeof value === 'string' && (EVALUATION_TARGETS as readonly string[]).includes(value)
}
