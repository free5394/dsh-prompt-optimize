import type { EvaluationMode } from '../../shared/evaluation.ts'

export type LocalizedLabel = { zh: string; en: string }

export type EvaluationDimensionId =
  | 'goalClarity'
  | 'instructionCompleteness'
  | 'structuralExecutability'
  | 'ambiguityControl'
  | 'robustness'
  | 'goalAchievement'
  | 'outputQuality'
  | 'constraintAdherence'
  | 'promptEffectiveness'
  | 'goalAchievementRobustness'
  | 'outputQualityCeiling'
  | 'promptPatternQuality'
  | 'crossSnapshotRobustness'
  | 'migrationUsability'

export type EvaluationDimensionMeta = {
  id: EvaluationDimensionId
  weight: number
  label: LocalizedLabel
}

/** 维度元数据单一来源：客户端只取标签与权重，服务端在此基础上叠加行为锚点。 */
export const EVALUATION_DIMENSIONS: Record<EvaluationMode, readonly EvaluationDimensionMeta[]> = {
  'prompt-only': [
    { id: 'goalClarity', weight: 25, label: { zh: '目标清晰度', en: 'Goal clarity' } },
    { id: 'instructionCompleteness', weight: 20, label: { zh: '指令完整性', en: 'Instruction completeness' } },
    { id: 'structuralExecutability', weight: 20, label: { zh: '结构可执行性', en: 'Structural executability' } },
    { id: 'ambiguityControl', weight: 20, label: { zh: '歧义控制', en: 'Ambiguity control' } },
    { id: 'robustness', weight: 15, label: { zh: '鲁棒性', en: 'Robustness' } },
  ],
  result: [
    { id: 'goalAchievement', weight: 35, label: { zh: '目标达成度', en: 'Goal achievement' } },
    { id: 'outputQuality', weight: 25, label: { zh: '输出质量', en: 'Output quality' } },
    { id: 'constraintAdherence', weight: 25, label: { zh: '约束遵守度', en: 'Constraint adherence' } },
    { id: 'promptEffectiveness', weight: 15, label: { zh: '提示词有效性', en: 'Prompt effectiveness' } },
  ],
  compare: [
    { id: 'goalAchievementRobustness', weight: 25, label: { zh: '目标达成稳健性', en: 'Goal-achievement robustness' } },
    { id: 'outputQualityCeiling', weight: 20, label: { zh: '输出质量上限', en: 'Output-quality ceiling' } },
    {
      id: 'promptPatternQuality',
      weight: 20,
      label: { zh: '提示词模式质量', en: 'Prompt-pattern quality' },
    },
    {
      id: 'crossSnapshotRobustness',
      weight: 20,
      label: { zh: '跨快照稳健性', en: 'Cross-snapshot robustness' },
    },
    { id: 'migrationUsability', weight: 15, label: { zh: '迁移可用性', en: 'Migration usability' } },
  ],
}

export function dimensionIdsForMode(mode: EvaluationMode): EvaluationDimensionId[] {
  return EVALUATION_DIMENSIONS[mode].map((dimension) => dimension.id)
}

/** 0–100 总分由离散档位确定性加权计算，禁止模型自算总分。 */
export function computeWeightedScore(mode: EvaluationMode, levels: Readonly<Record<string, number>>): number {
  let total = 0
  for (const dimension of EVALUATION_DIMENSIONS[mode]) {
    const level = levels[dimension.id]
    if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 5) {
      throw new Error(`无效的评估档位：${dimension.id}`)
    }
    total += ((level - 1) / 4) * dimension.weight
  }
  return Math.max(0, Math.min(100, Math.round(total)))
}

export type DiagnosticSummaryInput = {
  mode: EvaluationMode | string
  modelName: string
  templateId: string
  failedLevel: number
  errorCode: string
  retryCount: number
  language?: 'zh' | 'en'
}

/** 一键复制用的脱敏诊断摘要：只含模型名、模板 ID、失败层级与错误码，不含原始提示词或输出。 */
export function buildDiagnosticSummary(input: DiagnosticSummaryInput): string {
  if (input.language === 'en') {
    return [
      'Prompt Studio evaluation degraded',
      `Mode: ${input.mode}`,
      `Model: ${input.modelName}`,
      `Template: ${input.templateId}`,
      `Failed level: ${input.failedLevel}`,
      `Error code: ${input.errorCode}`,
      `Retries: ${input.retryCount}`,
    ].join('\n')
  }
  return [
    'Prompt Studio 评估降级诊断',
    `评估模式: ${input.mode}`,
    `裁判模型: ${input.modelName}`,
    `模板 ID: ${input.templateId}`,
    `失败解析层级: ${input.failedLevel}`,
    `错误码: ${input.errorCode}`,
    `重试次数: ${input.retryCount}`,
  ].join('\n')
}
