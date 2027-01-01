import {
  EVALUATION_LIMITS,
  type CompareConfidence,
  type CompareConflictSignal,
  type CompareInflation,
  type ComparePairwiseRecord,
  type CompareStopRecommendation,
  type CompareStopSignal,
  type CompareVerdict,
  type CompareWinner,
  type EvaluationLevel,
} from '../../shared/evaluation.ts'
import { constraintDiff } from '../static/constraint-diff.ts'
import { runStaticPrecheck, type StaticCheckResult } from '../static/precheck.ts'

/** 对比实测输入：两份提示词 + 同一测试输入 + 各自实测输出。 */
export type CompareEvidenceInput = {
  testInput: string
  originalPrompt: string
  currentPrompt: string
  originalOutput: string
  currentOutput: string
}

export type ComparePairwiseEvidenceInput = {
  testInput: string
  originalPrompt: string
  currentPrompt: string
  originalOutput: string
  currentOutput: string
}

export type CompareStaticChecks = {
  originalIssues: string[]
  currentIssues: string[]
  constraintMissing: Array<{ kind: string; text: string }>
  inflation: CompareInflation
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * 确定性篇幅膨胀与简洁度惩罚：膨胀比 = 当前版本字符数 / 原始提示词字符数。
 * ≤1.5 不扣分；1.5–2.5 线性扣 0–10 分；>2.5 在 10 分基础上继续线性扣，封顶 20 分。
 */
export function computeLengthInflation(originalPrompt: string, currentPrompt: string): CompareInflation {
  const originalChars = originalPrompt.length
  const currentChars = currentPrompt.length
  const ratio = originalChars === 0 ? 1 : round2(currentChars / originalChars)
  const penalty =
    ratio <= 1.5 ? 0 : ratio <= 2.5 ? Math.round((ratio - 1.5) * 10) : Math.min(20, 10 + Math.round((ratio - 2.5) * 10))
  const note = `ratio ${ratio.toFixed(2)} · ${currentChars}/${originalChars} chars · penalty ${penalty}`
  return { originalChars, currentChars, ratio, penalty, note }
}

function precheckLines(result: StaticCheckResult): string[] {
  return result.issues.map((issue) => {
    if (!issue.detail) return issue.code
    const entries = Object.entries(issue.detail)
      .map(([key, value]) => `${key}=${String(value)}`)
      .join(',')
    return `${issue.code}(${entries})`
  })
}

/** 汇总 Layer 1 静态检查：两份提示词的预检问题与硬约束差分丢失项，以及确定性膨胀比。 */
export function buildCompareStaticChecks(input: CompareEvidenceInput): CompareStaticChecks {
  const originalPrecheck = runStaticPrecheck(input.originalPrompt)
  const currentPrecheck = runStaticPrecheck(input.currentPrompt)
  const missing = constraintDiff(input.originalPrompt, input.currentPrompt).missing.map((item) => ({
    kind: item.kind,
    text: item.text,
  }))
  return {
    originalIssues: precheckLines(originalPrecheck),
    currentIssues: precheckLines(currentPrecheck),
    constraintMissing: missing.slice(0, 12),
    inflation: computeLengthInflation(input.originalPrompt, input.currentPrompt),
  }
}

type CandidateEvidence = {
  label: 'Candidate A' | 'Candidate B'
  prompt: string
  output: string
  outputTruncated: boolean
  staticIssues: string[]
}

function truncateOutput(text: string): { text: string; truncated: boolean } {
  const limit = EVALUATION_LIMITS.maxOutputChars
  if (text.length <= limit) return { text, truncated: false }
  return { text: text.slice(0, limit), truncated: true }
}

/** 按匿名顺序组装候选证据：ab 表示 A=原始、B=当前；ba 表示 A=当前、B=原始。 */
function candidatesFor(input: CompareEvidenceInput, order: 'ab' | 'ba'): CandidateEvidence[] {
  const original = truncateOutput(input.originalOutput)
  const current = truncateOutput(input.currentOutput)
  const originalCandidate: CandidateEvidence = {
    label: 'Candidate A',
    prompt: input.originalPrompt,
    output: original.text,
    outputTruncated: original.truncated,
    staticIssues: [],
  }
  const currentCandidate: CandidateEvidence = {
    label: 'Candidate B',
    prompt: input.currentPrompt,
    output: current.text,
    outputTruncated: current.truncated,
    staticIssues: [],
  }
  return order === 'ab' ? [originalCandidate, currentCandidate] : [currentCandidate, originalCandidate]
}

function escapeEvidence(payload: unknown): string {
  const json = JSON.stringify(payload)
  const escaped = json.replace(/[<>&]/g, (character) => {
    if (character === '<') return '\\u003c'
    if (character === '>') return '\\u003e'
    return '\\u0026'
  })
  return `<evidence>\n${escaped}\n</evidence>`
}

/**
 * 对比评估证据块：匿名候选（仅 Candidate A/B）+ 同一测试输入 + Layer 1 静态检查 + 膨胀比。
 * 绝不出现「原始 / 优化后 / original / current」等会暴露身份的标签。
 */
export function buildCompareEvidence(input: CompareEvidenceInput, order: 'ab' | 'ba'): string {
  const checks = buildCompareStaticChecks(input)
  const candidates = candidatesFor(input, order)
  const issues: Record<string, string[]> =
    order === 'ab'
      ? { 'Candidate A': checks.originalIssues, 'Candidate B': checks.currentIssues }
      : { 'Candidate A': checks.currentIssues, 'Candidate B': checks.originalIssues }
  return escapeEvidence({
    testInput: input.testInput,
    candidates: candidates.map((candidate) => ({
      label: candidate.label,
      prompt: candidate.prompt,
      output: candidate.output,
      outputTruncated: candidate.outputTruncated,
    })),
    staticChecks: {
      candidates: issues,
      constraintMissing: checks.constraintMissing,
    },
    inflation: {
      originalChars: checks.inflation.originalChars,
      currentChars: checks.inflation.currentChars,
      ratio: checks.inflation.ratio,
      penalty: checks.inflation.penalty,
    },
  })
}

/** 严格档成对评判证据：只给匿名候选与静态检查，不含任何身份标签。 */
export function buildPairwiseEvidence(input: ComparePairwiseEvidenceInput, order: 'ab' | 'ba'): string {
  return buildCompareEvidence(input, order)
}

/** 把匿名 A/B 胜负映射回真实身份。 */
export function mapWinnerToIdentity(raw: 'A' | 'B' | 'tie' | 'uncertain', order: 'ab' | 'ba'): CompareWinner {
  if (raw === 'tie' || raw === 'uncertain') return raw
  if (order === 'ab') return raw === 'A' ? 'original' : 'current'
  return raw === 'A' ? 'current' : 'original'
}

/** 把真实身份映射回匿名标签（用于成对结果回填汇总裁判的 A/B 视图）。 */
function identityToLabel(winner: CompareWinner): 'A' | 'B' | 'tie' | 'uncertain' {
  if (winner === 'original') return 'A'
  if (winner === 'current') return 'B'
  return winner
}

/** 汇总裁判证据：匿名候选 A/B + 已完成成对评判（统一回填到 A/B 视图）+ 静态检查 + 膨胀比。 */
export function buildCompareSummaryEvidence(
  input: CompareEvidenceInput,
  pairwise: readonly ComparePairwiseRecord[],
): string {
  const checks = buildCompareStaticChecks(input)
  const candidates = candidatesFor(input, 'ab')
  return escapeEvidence({
    testInput: input.testInput,
    candidates: candidates.map((candidate, index) => ({
      label: candidate.label,
      prompt: candidate.prompt,
      output: candidate.output,
      outputTruncated: candidate.outputTruncated,
      staticIssues: index === 0 ? checks.originalIssues : checks.currentIssues,
    })),
    pairwiseJudgments: pairwise.map((record, index) => ({
      pass: index === 0 ? 'first' : 'second',
      winner: identityToLabel(record.winner),
      rationale: record.rationale,
    })),
    constraintMissing: checks.constraintMissing,
    inflation: {
      originalChars: checks.inflation.originalChars,
      currentChars: checks.inflation.currentChars,
      ratio: checks.inflation.ratio,
      penalty: checks.inflation.penalty,
    },
  })
}

/** 严格档 AB/BA 双向胜负是否翻转（映射回真实身份后不一致即视为翻转）。 */
export function hasOrderFlip(pairwise: readonly ComparePairwiseRecord[]): boolean {
  if (pairwise.length < 2) return false
  return pairwise[0]!.winner !== pairwise[1]!.winner
}

const SIGNAL_TEXT = {
  'order-flip': {
    zh: '严格档 AB/BA 双向成对评判的胜负结论互相矛盾，疑似存在位置偏置。',
    en: 'The AB and BA pairwise judgments disagree, which suggests a position bias.',
  },
  'summary-disagreement': {
    zh: '汇总裁判的胜负结论与双向成对评判的一致结论不一致。',
    en: 'The summary verdict disagrees with the consistent pairwise judgments.',
  },
  'constraint-loss': {
    zh: '当前版本相对原始提示词丢失了部分硬约束（变量、格式、数量限制或禁止项）。',
    en: 'The current version lost some hard constraints (variables, format, limits, or prohibitions) from the original prompt.',
  },
  'length-inflation': {
    zh: '当前版本篇幅膨胀明显，可能把短任务扩写成冗长八股。',
    en: 'The current version is markedly longer, risking a bloated rewrite of a short task.',
  },
} as const

const VERDICT_TEXT = {
  current: { zh: '当前版本更优', en: 'The current version is better' },
  original: { zh: '原始提示词更优', en: 'The original prompt is better' },
  tie: { zh: '两版表现持平', en: 'Both versions perform equally' },
  uncertain: { zh: '胜负不确定，建议人工复核', en: 'The winner is uncertain; review manually' },
} as const

function signalDescription(id: keyof typeof SIGNAL_TEXT, language: 'zh' | 'en'): string {
  return SIGNAL_TEXT[id][language]
}

function dedupeSignals<T extends { id: string }>(signals: readonly T[]): T[] {
  const seen = new Set<string>()
  const result: T[] = []
  for (const signal of signals) {
    if (seen.has(signal.id)) continue
    seen.add(signal.id)
    result.push(signal)
  }
  return result.slice(0, EVALUATION_LIMITS.maxCompareSignals)
}

export type CompareAggregateInput = {
  level: EvaluationLevel
  partial: boolean
  pairwise?: readonly ComparePairwiseRecord[]
  summary?: {
    winner: CompareWinner
    summary: string
    confidence: CompareConfidence
    conflictSignals: readonly CompareConflictSignal[]
    stopSignals: readonly CompareStopSignal[]
  }
  constraintMissingCount: number
  inflation: CompareInflation
  language: 'zh' | 'en'
}

/**
 * 确定性信号聚合：不盲信模型自报。
 * - AB/BA 双向胜负翻转 → conflictSignal（order-flip）；
 * - 汇总裁判与双向一致结论不一致 → conflictSignal（summary-disagreement）；
 * - 硬约束丢失或膨胀比 > 2.5 → stopSignal；
 * - 局部降级或出现任一信号 → stopRecommendation 收敛为 review。
 */
export function aggregateCompareResult(input: CompareAggregateInput): CompareVerdict {
  const pairwise = input.pairwise ?? []
  const conflictSignals: CompareConflictSignal[] = [...(input.summary?.conflictSignals ?? [])]
  const stopSignals: CompareStopSignal[] = [...(input.summary?.stopSignals ?? [])]

  if (hasOrderFlip(pairwise)) {
    conflictSignals.push({ id: 'order-flip', description: signalDescription('order-flip', input.language) })
  } else if (pairwise.length >= 2 && input.summary && input.summary.winner !== pairwise[0]!.winner) {
    conflictSignals.push({
      id: 'summary-disagreement',
      description: signalDescription('summary-disagreement', input.language),
    })
  }
  if (input.constraintMissingCount > 0) {
    stopSignals.push({ id: 'constraint-loss', description: signalDescription('constraint-loss', input.language) })
  }
  if (input.inflation.ratio > 2.5) {
    stopSignals.push({ id: 'length-inflation', description: signalDescription('length-inflation', input.language) })
  }

  const mergedConflicts = dedupeSignals(conflictSignals)
  const mergedStops = dedupeSignals(stopSignals)

  let winner: CompareWinner
  if (input.summary) winner = input.summary.winner
  else if (pairwise.length >= 2 && pairwise[0]!.winner === pairwise[1]!.winner) winner = pairwise[0]!.winner
  else winner = 'uncertain'

  let stopRecommendation: CompareStopRecommendation
  if (input.partial) stopRecommendation = 'review'
  else if (mergedConflicts.length > 0 || mergedStops.length > 0) stopRecommendation = 'review'
  else if (winner === 'current') stopRecommendation = 'stop'
  else if (winner === 'original') stopRecommendation = 'continue'
  else stopRecommendation = 'review'

  let confidence: CompareConfidence = input.summary?.confidence ?? 'low'
  if (input.partial) confidence = 'low'
  else if (mergedConflicts.length > 0) confidence = 'low'

  const summaryText = input.summary?.summary?.trim()
    ? input.summary.summary
    : `${VERDICT_TEXT[winner][input.language]}${input.level === 'strict' ? (input.language === 'zh' ? ' · 严格档' : ' · strict') : ''}`

  return {
    winner,
    summary: summaryText,
    stopRecommendation,
    confidence,
    conflictSignals: mergedConflicts,
    stopSignals: mergedStops,
  }
}
