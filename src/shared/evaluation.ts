import type { UsageSummary } from './contract.ts'

/** 评估模式：仅评提示词（5 维）、结合实测输出（4 维）与对比评估（5 维）。 */
export const EVALUATION_MODES = ['prompt-only', 'result', 'compare'] as const
export type EvaluationMode = (typeof EVALUATION_MODES)[number]

export const EVALUATION_STATUSES = ['complete', 'degraded', 'partial'] as const
export type EvaluationStatus = (typeof EVALUATION_STATUSES)[number]

/** 对比评估档位：标准档（1 次综合裁判）与严格档（AB/BA 成对评判 + 综合汇总）。 */
export const EVALUATION_LEVELS = ['standard', 'strict'] as const
export type EvaluationLevel = (typeof EVALUATION_LEVELS)[number]

export const EVALUATION_TEMPLATE_IDS: Record<EvaluationMode, string> = {
  'prompt-only': 'builtin-evaluate-prompt-only',
  result: 'builtin-evaluate-result',
  compare: 'builtin-evaluate-compare',
}

/** 内置评估模板的展示元数据；客户端用于模板库卡片与评估面板模板下拉。 */
export const EVALUATION_TEMPLATE_INFO: Record<
  EvaluationMode,
  { name: { zh: string; en: string }; description: { zh: string; en: string } }
> = {
  'prompt-only': {
    name: { zh: '仅评提示词 · 五维锚定 Rubric', en: 'Prompt-only · five-dimension anchored rubric' },
    description: {
      zh: '只评估提示词本身，不依赖任何模型输出。',
      en: 'Evaluates the prompt itself without relying on model output.',
    },
  },
  result: {
    name: { zh: '结合实测输出 · 四维锚定 Rubric', en: 'With test output · four-dimension anchored rubric' },
    description: {
      zh: '结合测试输入与模型输出评估提示词的实际效果。',
      en: 'Evaluates the prompt together with the test input and model output.',
    },
  },
  compare: {
    name: { zh: '对比评估 · 五维锚定 Rubric', en: 'Comparative evaluation · five-dimension anchored rubric' },
    description: {
      zh: '匿名对比两份候选提示词，输出胜负与置信度。',
      en: 'Compares two anonymized candidate prompts and reports the verdict and confidence.',
    },
  },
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
  /** 对比评估：胜负结论摘要与单条信号的字符上限，以及信号条数上限。 */
  maxVerdictSummaryChars: 600,
  maxSignalDescriptionChars: 300,
  maxCompareSignals: 8,
  maxSignalIdChars: 64,
  /** 对比评估静态检查摘要上限：最多条数与单条字符数，与持久化 schema 共用。 */
  maxStaticChecks: 40,
  maxStaticCheckLineChars: 300,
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

export const COMPARE_WINNERS = ['original', 'current', 'tie', 'uncertain'] as const
export type CompareWinner = (typeof COMPARE_WINNERS)[number]

export const COMPARE_STOP_RECOMMENDATIONS = ['stop', 'continue', 'review'] as const
export type CompareStopRecommendation = (typeof COMPARE_STOP_RECOMMENDATIONS)[number]

export const COMPARE_CONFIDENCES = ['low', 'medium', 'high'] as const
export type CompareConfidence = (typeof COMPARE_CONFIDENCES)[number]

/** 确定性聚合与模型自报合并后的冲突信号。 */
export type CompareConflictSignal = {
  id: string
  description: string
}

/** 确定性聚合与模型自报合并后的停止信号。 */
export type CompareStopSignal = {
  id: string
  description: string
}

/** 单次成对评判记录：winner 已映射回真实身份，rawWinner 保留模型在匿名视图下的原始选择。 */
export type ComparePairwiseRecord = {
  order: 'ab' | 'ba'
  winner: CompareWinner
  rawWinner: 'A' | 'B' | 'tie' | 'uncertain'
  rationale: string
  durationMs?: number
  usage?: UsageSummary | null
}

/** 严格档局部降级时记录的失败子项与原因（错误码）。 */
export type CompareFailedItem = {
  item: 'pairwise-ab' | 'pairwise-ba' | 'summary' | 'standard'
  reason: string
}

/** 篇幅膨胀比与简洁度惩罚（确定性计算）。 */
export type CompareInflation = {
  originalChars: number
  currentChars: number
  ratio: number
  penalty: number
  note: string
}

/** 对比评估的胜负结论（服务端确定性聚合后写入记录）。 */
export type CompareVerdict = {
  winner: CompareWinner
  summary: string
  stopRecommendation: CompareStopRecommendation
  confidence: CompareConfidence
  conflictSignals: CompareConflictSignal[]
  stopSignals: CompareStopSignal[]
}

/** 评估记录：成功、降级与对比局部降级共用同一结构，降级态 score 为 null 且保留原始模型输出与诊断摘要。 */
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
  /** 对比评估档位（仅 compare 模式）。 */
  level?: EvaluationLevel
  /** 对比评估胜负结论与信号（仅 compare 模式）。 */
  verdict?: CompareVerdict
  /** 严格档成对评判记录（仅 compare 严格档）。 */
  pairwise?: ComparePairwiseRecord[]
  /** 严格档局部降级时的失败子项。 */
  failedItems?: CompareFailedItem[]
  /** 篇幅膨胀比与惩罚说明。 */
  inflation?: CompareInflation
  /** 对比评估时静态检查与丢失约束的纯文本摘要（供 Tab 2 报告展示）。 */
  staticChecks?: string[]
}

export type EvaluatePromptPayload = {
  language?: 'zh' | 'en'
  mode: EvaluationMode
  prompt: string
  testInput?: string
  modelOutput?: string
  /** compare 模式：原始提示词与原始实测输出；prompt / modelOutput 表示当前版本。 */
  originalPrompt?: string
  originalOutput?: string
  /** compare 模式：标准档或严格档，默认标准档。 */
  level?: EvaluationLevel
  /** compare 严格档局部降级后的「重试失败项」：既有评估记录 id。 */
  retryEvaluationId?: string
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

export function isValidEvaluationLevel(value: unknown): value is EvaluationLevel {
  return typeof value === 'string' && (EVALUATION_LEVELS as readonly string[]).includes(value)
}

export function isValidCompareWinner(value: unknown): value is CompareWinner {
  return typeof value === 'string' && (COMPARE_WINNERS as readonly string[]).includes(value)
}

export function isValidStopRecommendation(value: unknown): value is CompareStopRecommendation {
  return typeof value === 'string' && (COMPARE_STOP_RECOMMENDATIONS as readonly string[]).includes(value)
}

export function isValidCompareConfidence(value: unknown): value is CompareConfidence {
  return typeof value === 'string' && (COMPARE_CONFIDENCES as readonly string[]).includes(value)
}
