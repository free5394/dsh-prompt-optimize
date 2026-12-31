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
