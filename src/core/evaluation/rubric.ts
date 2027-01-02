import {
  EVALUATION_LIMITS,
  type CompareConfidence,
  type CompareConflictSignal,
  type CompareStopSignal,
  type EvaluationDimensionRecord,
  type EvaluationMode,
  type PatchSuggestion,
} from '../../shared/evaluation.ts'
import { parseStructuredJson } from '../structured/json.ts'
import {
  EVALUATION_DIMENSIONS,
  computeWeightedScore,
  dimensionIdsForMode,
  type EvaluationDimensionId,
  type LocalizedLabel,
} from './meta.ts'

export {
  buildDiagnosticSummary,
  computeWeightedScore,
  dimensionIdsForMode,
  type DiagnosticSummaryInput,
} from './meta.ts'
export type { EvaluationDimensionId, LocalizedLabel } from './meta.ts'

export type AnchorLevel = 1 | 2 | 3 | 4 | 5

export type EvaluationDimensionDef = {
  id: EvaluationDimensionId
  weight: number
  label: LocalizedLabel
  anchors: Record<AnchorLevel, LocalizedLabel>
}

export type EvaluationRubric = {
  mode: EvaluationMode
  dimensions: EvaluationDimensionDef[]
}

type EvaluationOutputIssue = { path: string; code: string }
/** 汇总裁判的匿名胜负结论；winner 为 A/B（匿名视图），由服务端映射回真实身份。 */
export type CompareJudgeVerdict = {
  winner: 'A' | 'B' | 'tie' | 'uncertain'
  summary: string
  confidence: CompareConfidence
  conflictSignals: CompareConflictSignal[]
  stopSignals: CompareStopSignal[]
}
type EvaluationOutputData = {
  dimensions: Array<{ id: EvaluationDimensionId; quote: string; rationale: string; level: number }>
  advice: string[]
  patchPlan: PatchSuggestion[]
  verdict?: CompareJudgeVerdict
}

/** 领域校验：只检查评估输出约定的字段，错误码保持稳定以便纠错提示与降级诊断使用。 */
function validateEvaluationOutput(
  value: unknown,
  ids: readonly string[],
  mode: EvaluationMode,
): { ok: true; value: EvaluationOutputData } | { ok: false; issues: EvaluationOutputIssue[] } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, issues: [{ path: '', code: 'EXPECTED_OBJECT' }] }
  }
  const record = value as Record<string, unknown>
  const issues: EvaluationOutputIssue[] = []
  const push = (path: string, code: string): void => {
    issues.push({ path, code })
  }
  const dimensions: EvaluationOutputData['dimensions'] = []
  if (!Array.isArray(record.dimensions)) {
    push('dimensions', 'EXPECTED_ARRAY')
  } else {
    if (record.dimensions.length < ids.length) push('dimensions', 'ARRAY_TOO_SHORT')
    else if (record.dimensions.length > ids.length) push('dimensions', 'ARRAY_TOO_LONG')
    for (const [index, raw] of record.dimensions.entries()) {
      const path = `dimensions[${index}]`
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        push(path, 'EXPECTED_OBJECT')
        continue
      }
      const item = raw as Record<string, unknown>
      const before = issues.length
      if (typeof item.id !== 'string' || !ids.includes(item.id)) push(`${path}.id`, 'ENUM_INVALID')
      for (const key of ['quote', 'rationale'] as const) {
        const text = item[key]
        const maxLength = key === 'quote' ? EVALUATION_LIMITS.maxQuoteChars : EVALUATION_LIMITS.maxRationaleChars
        if (typeof text !== 'string') push(`${path}.${key}`, 'EXPECTED_STRING')
        else if (text.trim().length === 0) push(`${path}.${key}`, 'EMPTY_STRING')
        else if (text.length > maxLength) push(`${path}.${key}`, 'STRING_TOO_LONG')
      }
      const level = item.level
      if (typeof level !== 'number' || !Number.isFinite(level) || !Number.isInteger(level)) {
        push(`${path}.level`, 'EXPECTED_INTEGER')
      } else if (level < 1) {
        push(`${path}.level`, 'NUMBER_TOO_SMALL')
      } else if (level > 5) {
        push(`${path}.level`, 'NUMBER_TOO_LARGE')
      }
      if (issues.length === before) {
        dimensions.push({
          id: item.id as EvaluationDimensionId,
          quote: item.quote as string,
          rationale: item.rationale as string,
          level: item.level as number,
        })
      }
    }
  }
  const advice: string[] = []
  if (!Array.isArray(record.advice)) {
    push('advice', 'EXPECTED_ARRAY')
  } else {
    if (record.advice.length > 3) push('advice', 'ARRAY_TOO_LONG')
    for (const [index, raw] of record.advice.entries()) {
      const path = `advice[${index}]`
      if (typeof raw !== 'string') push(path, 'EXPECTED_STRING')
      else if (raw.trim().length === 0) push(path, 'EMPTY_STRING')
      else if (raw.length > EVALUATION_LIMITS.maxAdviceChars) push(path, 'STRING_TOO_LONG')
      else advice.push(raw)
    }
  }
  const patchPlan: PatchSuggestion[] = []
  if (record.patchPlan !== undefined) {
    if (!Array.isArray(record.patchPlan)) {
      push('patchPlan', 'EXPECTED_ARRAY')
    } else {
      if (record.patchPlan.length > EVALUATION_LIMITS.maxPatchPlanItems) push('patchPlan', 'ARRAY_TOO_LONG')
      const seenPatchIds = new Set<string>()
      for (const [index, raw] of record.patchPlan.entries()) {
        const path = `patchPlan[${index}]`
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
          push(path, 'EXPECTED_OBJECT')
          continue
        }
        const item = raw as Record<string, unknown>
        const before = issues.length
        if (typeof item.id !== 'string' || item.id.trim().length === 0) push(`${path}.id`, 'EMPTY_STRING')
        else if (item.id.length > EVALUATION_LIMITS.maxPatchIdChars) push(`${path}.id`, 'STRING_TOO_LONG')
        else if (seenPatchIds.has(item.id)) push(`${path}.id`, 'DUPLICATE_ID')
        else seenPatchIds.add(item.id)
        if (typeof item.title !== 'string' || item.title.trim().length === 0) push(`${path}.title`, 'EMPTY_STRING')
        else if (item.title.length > EVALUATION_LIMITS.maxPatchTitleChars) push(`${path}.title`, 'STRING_TOO_LONG')
        const descriptionKey = 'description'
        const descriptionPath = path + '.' + descriptionKey
        if (item.description !== undefined) {
          if (typeof item.description !== 'string') push(descriptionPath, 'EXPECTED_STRING')
          else if (item.description.length > EVALUATION_LIMITS.maxPatchDescriptionChars) {
            push(descriptionPath, 'STRING_TOO_LONG')
          }
        }
        if (typeof item.oldText !== 'string' || item.oldText.length === 0) push(`${path}.oldText`, 'EMPTY_STRING')
        else if (item.oldText.length > EVALUATION_LIMITS.maxPatchTextChars) push(`${path}.oldText`, 'STRING_TOO_LONG')
        if (typeof item.newText !== 'string') push(`${path}.newText`, 'EXPECTED_STRING')
        else if (item.newText.length > EVALUATION_LIMITS.maxPatchTextChars) {
          push(`${path}.newText`, 'STRING_TOO_LONG')
        }
        const occurrence = item.occurrence === undefined ? 1 : item.occurrence
        if (typeof occurrence !== 'number' || !Number.isFinite(occurrence) || !Number.isInteger(occurrence)) {
          push(`${path}.occurrence`, 'EXPECTED_INTEGER')
        } else if (occurrence < 1) {
          push(`${path}.occurrence`, 'NUMBER_TOO_SMALL')
        } else if (occurrence > EVALUATION_LIMITS.maxPatchOccurrence) {
          push(`${path}.occurrence`, 'NUMBER_TOO_LARGE')
        }
        if (issues.length === before) {
          const patch: PatchSuggestion = {
            id: item.id as string,
            title: item.title as string,
            oldText: item.oldText as string,
            newText: item.newText as string,
            occurrence: occurrence as number,
          }
          if (typeof item.description === 'string') patch.description = item.description
          patchPlan.push(patch)
        }
      }
    }
  }
  let verdict: CompareJudgeVerdict | undefined
  if (mode === 'compare') {
    const rawVerdict = record.verdict
    if (typeof rawVerdict !== 'object' || rawVerdict === null || Array.isArray(rawVerdict)) {
      push('verdict', 'EXPECTED_OBJECT')
    } else {
      const item = rawVerdict as Record<string, unknown>
      const before = issues.length
      const winner = item.winner
      if (winner !== 'A' && winner !== 'B' && winner !== 'tie' && winner !== 'uncertain') {
        push('verdict.winner', 'ENUM_INVALID')
      }
      if (typeof item.summary !== 'string' || item.summary.trim().length === 0) {
        push('verdict.summary', 'EXPECTED_STRING')
      } else if (item.summary.length > EVALUATION_LIMITS.maxVerdictSummaryChars) {
        push('verdict.summary', 'STRING_TOO_LONG')
      }
      const confidence = item.confidence
      if (confidence !== 'low' && confidence !== 'medium' && confidence !== 'high') {
        push('verdict.confidence', 'ENUM_INVALID')
      }
      const readSignals = (
        key: 'conflictSignals' | 'stopSignals',
      ): CompareConflictSignal[] | CompareStopSignal[] | null => {
        const raw = item[key]
        if (raw === undefined) return []
        if (!Array.isArray(raw)) {
          push(`verdict.${key}`, 'EXPECTED_ARRAY')
          return null
        }
        if (raw.length > EVALUATION_LIMITS.maxCompareSignals) push(`verdict.${key}`, 'ARRAY_TOO_LONG')
        const signals: CompareConflictSignal[] = []
        for (const [index, entry] of raw.entries()) {
          const path = `verdict.${key}[${index}]`
          if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
            push(path, 'EXPECTED_OBJECT')
            continue
          }
          const signal = entry as Record<string, unknown>
          if (typeof signal.id !== 'string' || signal.id.trim().length === 0) push(`${path}.id`, 'EMPTY_STRING')
          else if (signal.id.length > EVALUATION_LIMITS.maxSignalIdChars) push(`${path}.id`, 'STRING_TOO_LONG')
          if (typeof signal.description !== 'string' || signal.description.trim().length === 0) {
            push(path + '.description', 'EXPECTED_STRING')
          } else if (signal.description.length > EVALUATION_LIMITS.maxSignalDescriptionChars) {
            push(path + '.description', 'STRING_TOO_LONG')
          }
          signals.push({ id: signal.id as string, description: signal.description as string })
        }
        return signals
      }
      const conflictSignals = readSignals('conflictSignals')
      const stopSignals = readSignals('stopSignals')
      if (issues.length === before && conflictSignals && stopSignals) {
        verdict = {
          winner: winner as CompareJudgeVerdict['winner'],
          summary: item.summary as string,
          confidence: confidence as CompareConfidence,
          conflictSignals: conflictSignals,
          stopSignals,
        }
      }
    }
  }
  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value: verdict ? { dimensions, advice, patchPlan, verdict } : { dimensions, advice, patchPlan } }
}

/** 行为锚点按维度存储：zh1, en1, zh2, en2, …, zh5, en5。 */
const ANCHORS: Record<EvaluationDimensionId, readonly string[]> = {
  goalClarity: [
    '目标缺失或与任务相反',
    'Goal missing or contradicts the task',
    '目标含糊，只能猜测意图',
    'Goal vague; intent must be guessed',
    '能看出主要目标但边界不清',
    'Main goal visible but boundaries unclear',
    '目标明确且范围可判定',
    'Goal explicit with testable scope',
    '目标精确、边界与成功标准齐备',
    'Goal precise with clear boundaries and success criteria',
  ],
  instructionCompleteness: [
    '关键步骤与输入缺失',
    'Key steps and inputs missing',
    '缺多个必要约束或步骤',
    'Several necessary constraints or steps missing',
    '覆盖主流程，次要约束不全',
    'Main flow covered; minor constraints incomplete',
    '流程与约束基本齐备',
    'Flow and constraints largely complete',
    '步骤、约束与输入全部明确可执行',
    'Steps, constraints, and inputs all explicit and executable',
  ],
  structuralExecutability: [
    '无结构，无法按序执行',
    'No structure; cannot execute in order',
    '结构零散，需大量改写',
    'Fragmented structure requiring major rewrite',
    '有基本分节但顺序需调整',
    'Basic sections exist; order needs adjustment',
    '分节清晰，可直接执行',
    'Clear sections; directly executable',
    '结构严密、顺序最优且输出契约明确',
    'Tight structure, optimal order, explicit output contract',
  ],
  ambiguityControl: [
    '多处表述相互冲突',
    'Multiple conflicting statements',
    '存在明显歧义或冲突项',
    'Obvious ambiguities or conflicts',
    '少量歧义不影响主任务',
    'Minor ambiguities; main task unaffected',
    '歧义已收敛，边界清楚',
    'Ambiguities resolved; boundaries clear',
    '用定义与示例消除全部关键歧义',
    'Definitions and examples eliminate all key ambiguity',
  ],
  robustness: [
    '缺输入时直接失控或编造',
    'Breaks or fabricates when input is missing',
    '异常与边界场景无兜底',
    'No fallback for edge or error cases',
    '覆盖常见异常，缺少数边界规则',
    'Common exceptions covered; some boundaries missing',
    '边界与缺失输入有明确处理',
    'Edge cases and missing input handled explicitly',
    '异常、缺失与越界均有确定策略',
    'Deterministic policy for errors, gaps, and out-of-range inputs',
  ],
  goalAchievement: [
    '输出完全偏离目标',
    'Output misses the goal entirely',
    '仅完成少量目标',
    'Only a small part of the goal achieved',
    '完成主要目标但缺次要项',
    'Main goal achieved; secondary items missing',
    '目标完整达成且可验证',
    'Goal fully achieved and verifiable',
    '目标超额达成且无副作用',
    'Goal exceeded with no side effects',
  ],
  outputQuality: [
    '内容错误或不可用',
    'Incorrect or unusable content',
    '可用但混乱或空泛',
    'Usable but disorganized or generic',
    '质量达标但不够精炼',
    'Acceptable quality but not concise',
    '清晰、准确、可直接使用',
    'Clear, accurate, directly usable',
    '准确精炼且明显优于常见写法',
    'Accurate, concise, clearly above common practice',
  ],
  constraintAdherence: [
    '违反核心约束',
    'Core constraints violated',
    '违反多项次要约束',
    'Several minor constraints violated',
    '遵守主要约束，漏个别格式项',
    'Main constraints followed; minor format item missed',
    '全部显性约束均遵守',
    'All explicit constraints followed',
    '显性约束全守且隐含约束处理得当',
    'Explicit constraints followed; implicit ones handled well',
  ],
  promptEffectiveness: [
    '提示词对结果无正向作用',
    'Prompt contributes nothing to the result',
    '仅靠模型先验才得到结果',
    'Result relies mostly on model priors',
    '提示词能稳定引导主输出',
    'Prompt guides the main output reasonably',
    '提示词与输出对应清晰可复用',
    'Prompt clearly maps to output and is reusable',
    '提示词以最小篇幅稳定获得最佳输出',
    'Prompt reliably yields best output with minimal length',
  ],
  goalAchievementRobustness: [
    '输出与目标无关或明显退化',
    'Output is unrelated to the goal or clearly worse',
    '仅部分达成，跨输入不稳定',
    'Only partly achieved and unstable across inputs',
    '多数场景达成目标',
    'Achieves the goal in most scenarios',
    '稳定达成目标且边界可验证',
    'Reliably achieves the goal with verifiable boundaries',
    '在多变的输入下仍稳定超额达成',
    'Reliably exceeds the goal across varied inputs',
  ],
  outputQualityCeiling: [
    '输出质量明显低于基线',
    'Output quality clearly below the baseline',
    '质量与基线接近但没有提升',
    'Quality close to the baseline with no gain',
    '质量略优于基线',
    'Slightly better than the baseline',
    '质量明显更清晰准确',
    'Clearly clearer and more accurate',
    '质量显著更高且无冗余',
    'Markedly higher quality with no redundancy',
  ],
  promptPatternQuality: [
    '结构混乱，或把短任务扩写成冗长八股（膨胀比 > 2.5）',
    'Muddled structure, or a short task padded into a bloated essay (inflation ratio > 2.5)',
    '结构可用但明显注水（膨胀比 2.0–2.5）',
    'Usable structure but clearly inflated (inflation ratio 2.0-2.5)',
    '结构合理，篇幅略增（膨胀比 1.5–2.0）',
    'Reasonable structure with slightly raised length (inflation ratio 1.5-2.0)',
    '结构清晰、篇幅克制（膨胀比 ≤ 1.5）',
    'Clear structure with restrained length (inflation ratio <= 1.5)',
    '结构精炼，篇幅不增反减且信息更完整（膨胀比 < 1.0）',
    'Tight structure, shorter yet more complete (inflation ratio < 1.0)',
  ],
  crossSnapshotRobustness: [
    '换输入后明显失效',
    'Fails once the input changes',
    '仅在原始示例输入下有效',
    'Works only on the original sample input',
    '对常见输入变化基本稳定',
    'Mostly stable across common input changes',
    '对输入变化稳定且有兜底',
    'Stable across input changes with explicit fallbacks',
    '跨多种快照均稳定且可迁移',
    'Stable and transferable across varied snapshots',
  ],
  migrationUsability: [
    '难以迁移到其他产品或场景',
    'Hard to migrate to other products or scenarios',
    '需要大量改写才能复用',
    'Requires major rewriting before reuse',
    '经少量调整即可迁移',
    'Migratable with minor adjustments',
    '可直接迁移并保持效果',
    'Directly migratable while keeping quality',
    '迁移成本低且适配性强',
    'Low migration cost with strong adaptability',
  ],
}

function buildRubric(mode: EvaluationMode): EvaluationRubric {
  return {
    mode,
    dimensions: EVALUATION_DIMENSIONS[mode].map((meta) => {
      const list = ANCHORS[meta.id]
      const anchors = {} as Record<AnchorLevel, LocalizedLabel>
      for (let index = 0; index < 5; index += 1) {
        anchors[(index + 1) as AnchorLevel] = { zh: list[index * 2]!, en: list[index * 2 + 1]! }
      }
      return { id: meta.id, weight: meta.weight, label: meta.label, anchors }
    }),
  }
}

/** 三态锚定离散 Rubric：每个维度 1–5 分行为锚定，权重之和固定为 100。 */
export const EVALUATION_RUBRICS: Record<EvaluationMode, EvaluationRubric> = {
  'prompt-only': buildRubric('prompt-only'),
  result: buildRubric('result'),
  compare: buildRubric('compare'),
}

export function getRubric(mode: EvaluationMode): EvaluationRubric {
  return EVALUATION_RUBRICS[mode]
}

export type ParsedEvaluationData = {
  dimensions: EvaluationDimensionRecord[]
  advice: string[]
  patchPlan: PatchSuggestion[]
  score: number
  /** compare 模式：匿名胜负结论（winner 为 A/B）。 */
  verdict?: CompareJudgeVerdict
}

export type EvaluationParseSuccess = {
  status: 'complete'
  parseLevel: 'native' | 'repaired'
  repairActions: string[]
  data: ParsedEvaluationData
  rawText: string
}

export type EvaluationParseDegraded = {
  status: 'degraded'
  failedLevel: 2 | 3 | 4
  errorCode: string
  rawText: string
  advice: string[]
  score: null
  details: string[]
}

export type EvaluationParseOutcome = EvaluationParseSuccess | EvaluationParseDegraded

const SCORE_LIKE_PATTERNS = [
  /(?:总分|总得分|得分|评分|score)\s*[:：]?\s*\d+/i,
  /\b\d{1,3}\s*\/\s*100\b/i,
  /\b\d{1,3}\s*分\b/,
  /100\s*分制/,
  /百分制/,
]

/** 降级态的受控纯文本兜底：只提取列表式建议，永不推断任何分数。 */
export function extractFallbackAdvice(rawText: string): string[] {
  const advice: string[] = []
  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim()
    const match = /^(?:[-*•]|\d+[.、)])\s+(.+)$/.exec(line)
    if (!match) continue
    const text = (match[1] ?? '').trim()
    if (text.length === 0 || text.length > 200) continue
    if (SCORE_LIKE_PATTERNS.some((pattern) => pattern.test(text))) continue
    if (advice.includes(text)) continue
    advice.push(text)
    if (advice.length >= 3) break
  }
  return advice
}

export function looksLikeScoreText(text: string): boolean {
  return SCORE_LIKE_PATTERNS.some((pattern) => pattern.test(text))
}

function fieldOrderInvalid(rawValue: unknown, ids: readonly string[]): boolean {
  if (typeof rawValue !== 'object' || rawValue === null || Array.isArray(rawValue)) return false
  const dimensions = (rawValue as Record<string, unknown>).dimensions
  if (!Array.isArray(dimensions)) return false
  for (const item of dimensions) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue
    const keys = Object.keys(item as Record<string, unknown>)
    const quote = keys.indexOf('quote')
    const rationale = keys.indexOf('rationale')
    const level = keys.indexOf('level')
    if (quote === -1 || rationale === -1 || level === -1) continue
    if (!(quote < rationale && rationale < level)) return true
  }
  return ids.length === 0
}

/** 五级解析：扫描/原生/修复 → 领域校验（区分语法损坏与语义字段非法）→ 受控纯文本降级。 */
export function parseEvaluationOutput(raw: string, mode: EvaluationMode): EvaluationParseOutcome {
  const rubric = getRubric(mode)
  const ids = rubric.dimensions.map((dimension) => dimension.id)
  const parsed = parseStructuredJson(raw)
  if (!parsed.ok) {
    return {
      status: 'degraded',
      failedLevel: parsed.failedLevel,
      errorCode: parsed.errorCode,
      rawText: raw,
      advice: extractFallbackAdvice(raw),
      score: null,
      details: [parsed.errorCode],
    }
  }
  const validated = validateEvaluationOutput(parsed.value, ids, mode)
  if (!validated.ok) {
    return {
      status: 'degraded',
      failedLevel: 4,
      errorCode: validated.issues[0]?.code ?? 'SCHEMA_INVALID',
      rawText: raw,
      advice: extractFallbackAdvice(raw),
      score: null,
      details: validated.issues.map((issue) => `${issue.path || 'root'}: ${issue.code}`),
    }
  }
  const seen = new Set<string>()
  for (const dimension of validated.value.dimensions) {
    if (seen.has(dimension.id)) {
      return {
        status: 'degraded',
        failedLevel: 4,
        errorCode: 'DIMENSION_DUPLICATE',
        rawText: raw,
        advice: extractFallbackAdvice(raw),
        score: null,
        details: [`dimensions: DIMENSION_DUPLICATE ${dimension.id}`],
      }
    }
    seen.add(dimension.id)
  }
  for (const id of ids) {
    if (!seen.has(id)) {
      return {
        status: 'degraded',
        failedLevel: 4,
        errorCode: 'DIMENSION_MISSING',
        rawText: raw,
        advice: extractFallbackAdvice(raw),
        score: null,
        details: [`dimensions: DIMENSION_MISSING ${id}`],
      }
    }
  }
  if (fieldOrderInvalid(parsed.value, ids)) {
    return {
      status: 'degraded',
      failedLevel: 4,
      errorCode: 'FIELD_ORDER_INVALID',
      rawText: raw,
      advice: extractFallbackAdvice(raw),
      score: null,
      details: ['dimensions: FIELD_ORDER_INVALID 要求 quote → rationale → level'],
    }
  }
  const levels: Record<string, number> = {}
  for (const dimension of validated.value.dimensions) levels[dimension.id] = dimension.level
  const score = computeWeightedScore(mode, levels)
  return {
    status: 'complete',
    parseLevel: parsed.parseLevel,
    repairActions: parsed.repairActions,
    rawText: raw,
    data: {
      dimensions: validated.value.dimensions.map((dimension) => ({
        id: dimension.id,
        level: dimension.level,
        quote: dimension.quote,
        rationale: dimension.rationale,
      })),
      advice: validated.value.advice,
      patchPlan: validated.value.patchPlan,
      score,
      ...(validated.value.verdict ? { verdict: validated.value.verdict } : {}),
    },
  }
}

/** 受控重试的格式纠错提示：只告知错误码与层级，不泄露被检内容。 */
export function buildCorrectionMessage(
  outcome: EvaluationParseDegraded,
  mode: EvaluationMode,
  language: 'zh' | 'en',
): string {
  const ids = dimensionIdsForMode(mode).join(', ')
  if (mode === 'compare') {
    if (language === 'en') {
      return [
        `Your previous reply failed structural validation (failed level ${outcome.failedLevel}, error code ${outcome.errorCode}).`,
        'Reply with ONLY one JSON object: {"dimensions":[{"id":"...","quote":"...","rationale":"...","level":1-5}],"advice":["..."],"verdict":{"winner":"A|B|tie|uncertain","summary":"...","confidence":"low|medium|high","conflictSignals":[{"id":"...","description":"..."}],"stopSignals":[{"id":"...","description":"..."}]}}.',
        `Dimensions must appear exactly once in this order of fields: quote, rationale, level. Dimension ids: ${ids}.`,
        'winner must be A, B, tie, or uncertain; A and B are the two anonymized candidates. Never mention which is the original or the optimized one.',
        'Do not output any total score, markdown fences, or prose outside the JSON.',
      ].join(' ')
    }
    return [
      `上一次回复未通过结构校验（失败层级 ${outcome.failedLevel}，错误码 ${outcome.errorCode}）。`,
      '请只返回一个 JSON 对象：{"dimensions":[{"id":"...","quote":"...","rationale":"...","level":1-5}],"advice":["..."],"verdict":{"winner":"A|B|tie|uncertain","summary":"...","confidence":"low|medium|high","conflictSignals":[{"id":"...","description":"..."}],"stopSignals":[{"id":"...","description":"..."}]}}。',
      `每个维度必须恰好出现一次，字段顺序固定为 quote、rationale、level；维度 id：${ids}。`,
      'winner 只能是 A、B、tie 或 uncertain；A 与 B 是两份匿名候选，绝不要说明哪份是原始或优化后版本。',
      '不要输出总分、Markdown 代码围栏或 JSON 之外的说明文字。',
    ].join(' ')
  }
  if (language === 'en') {
    return [
      `Your previous reply failed structural validation (failed level ${outcome.failedLevel}, error code ${outcome.errorCode}).`,
      `Reply with ONLY one JSON object: {"dimensions":[{"id":"...","quote":"...","rationale":"...","level":1-5}],"advice":["..."],"patchPlan":[{"id":"p1","title":"...","oldText":"...","newText":"...","occurrence":1}]}.`,
      `Dimensions must appear exactly once in this order of fields: quote, rationale, level. Dimension ids: ${ids}.`,
      'patchPlan is optional: when present, every oldText must be a verbatim substring of the prompt inside <evidence>, occurrence is the 1-based index when it appears more than once, and every patch must include id, title, oldText, newText, occurrence.',
      'Do not output any total score, markdown fences, or prose outside the JSON.',
    ].join(' ')
  }
  return [
    `上一次回复未通过结构校验（失败层级 ${outcome.failedLevel}，错误码 ${outcome.errorCode}）。`,
    '请只返回一个 JSON 对象：{"dimensions":[{"id":"...","quote":"...","rationale":"...","level":1-5}],"advice":["..."],"patchPlan":[{"id":"p1","title":"...","oldText":"...","newText":"...","occurrence":1}]}。',
    `每个维度必须恰好出现一次，字段顺序固定为 quote、rationale、level；维度 id：${ids}。`,
    'patchPlan 为可选项；提供时每条 oldText 必须是 <evidence> 中提示词原文的逐字子串，occurrence 为其多次出现时的第几次（从 1 开始），每条必须包含 id、title、oldText、newText、occurrence。',
    '不要输出总分、Markdown 代码围栏或 JSON 之外的说明文字。',
  ].join(' ')
}

export type PairwiseParseSuccess = {
  status: 'complete'
  winner: 'A' | 'B' | 'tie' | 'uncertain'
  rationale: string
  rawText: string
}

export type PairwiseParseDegraded = {
  status: 'degraded'
  failedLevel: 2 | 3 | 4
  errorCode: string
  rawText: string
}

export type PairwiseParseOutcome = PairwiseParseSuccess | PairwiseParseDegraded

/** 严格档成对评判的解析：只接受匿名 A/B 胜负与理由，不接受任何总分或身份标签。 */
export function parsePairwiseOutput(raw: string): PairwiseParseOutcome {
  const parsed = parseStructuredJson(raw)
  if (!parsed.ok) {
    return { status: 'degraded', failedLevel: parsed.failedLevel, errorCode: parsed.errorCode, rawText: raw }
  }
  if (typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) {
    return { status: 'degraded', failedLevel: 4, errorCode: 'EXPECTED_OBJECT', rawText: raw }
  }
  const record = parsed.value as Record<string, unknown>
  const winner = record.winner
  if (winner !== 'A' && winner !== 'B' && winner !== 'tie' && winner !== 'uncertain') {
    return { status: 'degraded', failedLevel: 4, errorCode: 'ENUM_INVALID', rawText: raw }
  }
  if (typeof record.rationale !== 'string' || record.rationale.trim().length === 0) {
    return { status: 'degraded', failedLevel: 4, errorCode: 'EXPECTED_STRING', rawText: raw }
  }
  return {
    status: 'complete',
    winner,
    rationale: record.rationale.slice(0, EVALUATION_LIMITS.maxRationaleChars),
    rawText: raw,
  }
}

/** 成对评判的受控重试提示：只告知错误码与输出形状，不泄露候选身份。 */
export function buildPairwiseCorrectionMessage(outcome: PairwiseParseDegraded, language: 'zh' | 'en'): string {
  if (language === 'en') {
    return [
      `Your previous reply failed structural validation (error code ${outcome.errorCode}).`,
      'Reply with ONLY one JSON object: {"winner":"A|B|tie|uncertain","rationale":"..."}.',
      'winner must be A, B, tie, or uncertain based only on the anonymized candidates; never name which is original or optimized.',
      'No markdown fences, no total score, no prose outside the JSON.',
    ].join(' ')
  }
  return [
    `上一次回复未通过结构校验（错误码 ${outcome.errorCode}）。`,
    '请只返回一个 JSON 对象：{"winner":"A|B|tie|uncertain","rationale":"..."}。',
    'winner 只能是 A、B、tie 或 uncertain，只能依据匿名候选判断，绝不要说明哪份是原始或优化后版本。',
    '不要输出 Markdown 围栏、总分或 JSON 之外的说明文字。',
  ].join(' ')
}
