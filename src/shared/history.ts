import { MAX_CHAIN_VERSIONS, PROMPT_MODES, type PromptMode, type UsageSummary } from './contract.ts'
import {
  EVALUATION_LIMITS,
  isValidEvaluationMode,
  isValidEvaluationStatus,
  isValidEvaluationTarget,
  isValidEvaluationLevel,
  isValidCompareWinner,
  isValidStopRecommendation,
  isValidCompareConfidence,
  type EvaluationRecord,
} from './evaluation.ts'
import type { VersionChain, VersionNode, VersionSource } from './versions.ts'

/** 历史版本链条数上限；超过后按 updatedAt 淘汰最旧记录。 */
export const HISTORY_MAX_CHAINS = 100

/** 宿主历史存储域名称、版本与布局；与 storage-domain 的表结构一一对应。 */
export const HISTORY_DOMAIN_NAME = 'prompt_optimize'
export const HISTORY_DOMAIN_VERSION = 1
export const HISTORY_DOMAIN_LAYOUT = 'per-record'
/** 记录键允许的字符集；与宿主存储键校验规则一致。 */
export const HISTORY_KEY_PATTERN = /^[a-zA-Z0-9_-]+$/
export const HISTORY_TABLE_CHAINS = 'chains'
export const HISTORY_TABLE_EVALUATIONS = 'evaluations'
export const HISTORY_TABLE_TEMPLATES = 'templates'

export const VERSION_SOURCES: readonly VersionSource[] = ['optimize', 'iterate', 'copy', 'patch', 'rewrite']

export type { EvaluationRecord } from './evaluation.ts'

/** 自定义模板记录；#5 仅预留表与校验，模板管理由后续工单接入。 */
export type TemplateRecord = {
  id: string
  name?: string
  createdAt: number
} & Record<string, unknown>

export type HistorySnapshot = {
  chains: VersionChain[]
  evaluations: EvaluationRecord[]
  /** 本次读取中因损坏或键与 id 不一致而被跳过的记录数。 */
  skippedCorrupted: number
}

export type RecordSchema<T> = {
  parse(value: unknown): T
  safeParse(value: unknown): { success: true; data: T } | { success: false; error: { message: string } }
}

/** 记录校验失败；消息为面向诊断的中文说明，不携带原始输入。 */
export class RecordValidationError extends Error {}

function fail(message: string): never {
  throw new RecordValidationError(message)
}

function makeSchema<T>(validate: (value: unknown) => T): RecordSchema<T> {
  return {
    parse(value) {
      return validate(value)
    },
    safeParse(value) {
      try {
        return { success: true, data: validate(value) }
      } catch (error) {
        return {
          success: false,
          error: { message: error instanceof Error ? error.message : '记录格式无效' },
        }
      }
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requireString(record: Record<string, unknown>, key: string, label: string, allowEmpty = false): string {
  const value = record[key]
  if (typeof value !== 'string') fail(`${label}必须是字符串`)
  if (!allowEmpty && value.length === 0) fail(`${label}不能为空`)
  return value
}

function optionalString(record: Record<string, unknown>, key: string, label: string): string | undefined {
  const value = record[key]
  if (value === undefined) return undefined
  if (typeof value !== 'string') fail(`${label}必须是字符串`)
  return value
}

function requireFiniteNumber(record: Record<string, unknown>, key: string, label: string): number {
  const value = record[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label}必须是有限数值`)
  return value
}

function optionalNullableNumber(record: Record<string, unknown>, key: string, label: string): number | null {
  const value = record[key]
  if (value === null || value === undefined) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) fail(`${label}必须是非负有限数值或 null`)
  return value
}

function requirePromptMode(value: unknown, label: string): PromptMode {
  if (typeof value !== 'string' || !(PROMPT_MODES as readonly string[]).includes(value)) fail(`${label}无效`)
  return value as PromptMode
}

function validateUsage(value: unknown, label: string): UsageSummary {
  if (!isRecord(value)) fail(`${label}必须是对象或 null`)
  const inputTokens = requireFiniteNumber(value, 'inputTokens', `${label} inputTokens`)
  const outputTokens = requireFiniteNumber(value, 'outputTokens', `${label} outputTokens`)
  const totalTokens = requireFiniteNumber(value, 'totalTokens', `${label} totalTokens`)
  if (inputTokens < 0 || outputTokens < 0 || totalTokens < 0) fail(`${label}用量不能为负数`)
  const reasoningTokens = optionalNullableNumber(value, 'reasoningTokens', `${label} reasoningTokens`)
  const usage: UsageSummary = { inputTokens, outputTokens, totalTokens }
  if (reasoningTokens !== null) usage.reasoningTokens = reasoningTokens
  return usage
}

function validateVersionNode(value: unknown, chainId: string, chainMode: PromptMode, index: number): VersionNode {
  const label = `版本 ${index + 1}`
  if (!isRecord(value)) fail(`${label}必须是对象`)
  const id = requireString(value, 'id', `${label} id`)
  const nodeChainId = requireString(value, 'chainId', `${label} chainId`)
  if (nodeChainId !== chainId) fail(`${label}的 chainId 与所属版本链不一致`)
  const version = requireFiniteNumber(value, 'version', `${label} version`)
  if (!Number.isInteger(version) || version !== index + 1) fail(`${label} version 必须从 1 开始严格递增`)
  const previousRaw = value.previousId
  if (previousRaw !== null && (typeof previousRaw !== 'string' || previousRaw.length === 0)) {
    fail(`${label} previousId 必须是字符串或 null`)
  }
  const source = value.source
  if (typeof source !== 'string' || !(VERSION_SOURCES as readonly string[]).includes(source)) {
    fail(`${label}来源无效`)
  }
  const templateId = requireString(value, 'templateId', `${label} templateId`)
  const mode = requirePromptMode(value.mode, `${label}类型`)
  if (mode !== chainMode) fail(`${label}类型与所属版本链不一致`)
  const provider = requireString(value, 'provider', `${label} provider`, true)
  const model = requireString(value, 'model', `${label} model`, true)
  const generatedContent = requireString(value, 'generatedContent', `${label}正文`)
  if (generatedContent.trim().length === 0) fail(`${label}正文不能为空白`)
  const editedContent = optionalString(value, 'editedContent', `${label}微调正文`)
  const aborted = value.aborted
  if (typeof aborted !== 'boolean') fail(`${label} aborted 必须是布尔值`)
  const createdAt = requireFiniteNumber(value, 'createdAt', `${label}创建时间`)
  if (createdAt < 0) fail(`${label}创建时间不能为负数`)
  const usage = value.usage === null ? null : validateUsage(value.usage, `${label}用量`)
  const durationMs = optionalNullableNumber(value, 'durationMs', `${label}耗时`)
  const ttftMs = optionalNullableNumber(value, 'ttftMs', `${label}首字耗时`)
  const reasoning = optionalString(value, 'reasoning', `${label}思考过程`)
  const feedback = optionalString(value, 'feedback', `${label}迭代说明`)
  if (feedback !== undefined && feedback.trim().length === 0) fail(`${label}迭代说明不能为空白`)
  const patchIdsRaw = value.patchIds
  if (patchIdsRaw !== undefined) {
    if (!Array.isArray(patchIdsRaw)) fail(`${label} patchIds 必须是数组`)
    for (const patchId of patchIdsRaw) {
      if (typeof patchId !== 'string' || patchId.length === 0) fail(`${label} patchIds 条目必须是非空字符串`)
    }
  }

  const node: VersionNode = {
    id,
    chainId: nodeChainId,
    version,
    previousId: previousRaw as string | null,
    source: source as VersionSource,
    templateId,
    mode,
    provider,
    model,
    generatedContent,
    aborted,
    createdAt,
    usage,
    durationMs,
    ttftMs,
  }
  if (editedContent !== undefined) node.editedContent = editedContent
  if (reasoning !== undefined) node.reasoning = reasoning
  if (feedback !== undefined) node.feedback = feedback
  if (patchIdsRaw !== undefined) node.patchIds = [...(patchIdsRaw as string[])]
  const copiedFrom = value.copiedFrom
  if (copiedFrom !== undefined) {
    if (!isRecord(copiedFrom)) fail(`${label} copiedFrom 必须是对象`)
    const copiedChainId = requireString(copiedFrom, 'chainId', `${label} copiedFrom.chainId`)
    const copiedVersion = requireFiniteNumber(copiedFrom, 'version', `${label} copiedFrom.version`)
    if (!Number.isInteger(copiedVersion) || copiedVersion < 1) fail(`${label} copiedFrom.version 必须是正整数`)
    node.copiedFrom = { chainId: copiedChainId, version: copiedVersion }
  }
  return node
}

export const chainRecordSchema: RecordSchema<VersionChain> = makeSchema((value) => {
  if (!isRecord(value)) fail('版本链记录必须是对象')
  const id = requireString(value, 'id', '版本链 id')
  if (!isValidHistoryKey(id)) fail('版本链 id 只能包含字母、数字、下划线与连字符')
  const originalPrompt = requireString(value, 'originalPrompt', '原始提示词', true)
  const mode = requirePromptMode(value.mode, '版本链类型')
  const versionsRaw = value.versions
  if (!Array.isArray(versionsRaw)) fail('版本链 versions 必须是数组')
  if (versionsRaw.length < 1) fail('版本链至少需要包含 1 个版本')
  if (versionsRaw.length > MAX_CHAIN_VERSIONS) fail(`版本链版本数不能超过 ${MAX_CHAIN_VERSIONS}`)
  const versions = versionsRaw.map((entry, index) => validateVersionNode(entry, id, mode, index))
  const createdAt = requireFiniteNumber(value, 'createdAt', '版本链创建时间')
  const updatedAt = requireFiniteNumber(value, 'updatedAt', '版本链更新时间')
  if (createdAt < 0 || updatedAt < 0) fail('版本链时间不能为负数')
  if (updatedAt < createdAt) fail('版本链更新时间不能早于创建时间')
  return { id, originalPrompt, mode, versions, createdAt, updatedAt }
})

export const evaluationRecordSchema: RecordSchema<EvaluationRecord> = makeSchema((value) => {
  if (!isRecord(value)) fail('评估记录必须是对象')
  const id = requireString(value, 'id', '评估记录 id')
  if (!isValidHistoryKey(id)) fail('评估记录 id 只能包含字母、数字、下划线与连字符')
  const chainId = requireString(value, 'chainId', '评估记录 chainId')
  if (!isValidHistoryKey(chainId)) fail('评估记录 chainId 只能包含字母、数字、下划线与连字符')
  const createdAt = requireFiniteNumber(value, 'createdAt', '评估记录创建时间')
  if (createdAt < 0) fail('评估记录创建时间不能为负数')
  if (value.mode !== undefined && !isValidEvaluationMode(value.mode)) fail('评估记录 mode 无效')
  if (value.target !== undefined && !isValidEvaluationTarget(value.target)) fail('评估记录 target 无效')
  if (value.status !== undefined && !isValidEvaluationStatus(value.status)) fail('评估记录 status 无效')
  if (value.templateId !== undefined) requireString(value, 'templateId', '评估记录 templateId')
  if (value.versionId !== undefined) requireString(value, 'versionId', '评估记录 versionId')
  if (value.contentFingerprint !== undefined) {
    requireString(value, 'contentFingerprint', '评估记录内容指纹')
  }
  if (value.compareInputFingerprint !== undefined) {
    requireString(value, 'compareInputFingerprint', '评估记录对比输入指纹')
  }
  if (value.rawOutput !== undefined) requireString(value, 'rawOutput', '评估记录原始输出', true)
  if (value.persisted !== undefined && typeof value.persisted !== 'boolean') {
    fail('评估记录 persisted 必须是布尔值')
  }
  if (value.score !== undefined && value.score !== null) {
    if (typeof value.score !== 'number' || !Number.isFinite(value.score) || value.score < 0 || value.score > 100) {
      fail('评估记录 score 必须是 0–100 的数值或 null')
    }
  }
  if (value.durationMs !== undefined && value.durationMs !== null) {
    if (typeof value.durationMs !== 'number' || !Number.isFinite(value.durationMs) || value.durationMs < 0) {
      fail('评估记录 durationMs 必须是非负有限数值')
    }
  }
  if (value.usage !== undefined && value.usage !== null) validateUsage(value.usage, '评估记录用量')
  if (value.judge !== undefined) {
    if (!isRecord(value.judge)) fail('评估记录 judge 必须是对象')
    requireString(value.judge, 'provider', '评估记录 judge.provider')
    requireString(value.judge, 'model', '评估记录 judge.model')
    optionalString(value.judge, 'reasoningEffort', '评估记录 judge.reasoningEffort')
  }
  if (value.dimensions !== undefined) {
    if (!Array.isArray(value.dimensions)) fail('评估记录 dimensions 必须是数组')
    for (const [index, rawDimension] of value.dimensions.entries()) {
      const label = `评估维度 ${index + 1}`
      if (!isRecord(rawDimension)) fail(`${label}必须是对象`)
      requireString(rawDimension, 'id', `${label} id`)
      requireString(rawDimension, 'quote', `${label} quote`, true)
      requireString(rawDimension, 'rationale', `${label} rationale`, true)
      const level = rawDimension.level
      if (level !== null && (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 5)) {
        fail(`${label} level 必须是 1–5 的整数或 null`)
      }
    }
  }
  if (value.advice !== undefined) {
    if (!Array.isArray(value.advice)) fail('评估记录 advice 必须是数组')
    if (value.advice.length > 3) fail('评估记录 advice 最多 3 条')
    for (const item of value.advice) {
      if (typeof item !== 'string') fail('评估记录 advice 条目必须是字符串')
    }
  }
  if (value.patchPlan !== undefined) {
    if (!Array.isArray(value.patchPlan)) fail('评估记录 patchPlan 必须是数组')
    if (value.patchPlan.length > 5) fail('评估记录 patchPlan 最多 5 条')
    for (const [index, rawPatch] of value.patchPlan.entries()) {
      const label = `补丁 ${index + 1}`
      if (!isRecord(rawPatch)) fail(`${label}必须是对象`)
      requireString(rawPatch, 'id', `${label} id`)
      requireString(rawPatch, 'title', `${label} title`)
      requireString(rawPatch, 'oldText', `${label} oldText`)
      requireString(rawPatch, 'newText', `${label} newText`, true)
      optionalString(rawPatch, 'description', `${label} description`)
      const occurrence = requireFiniteNumber(rawPatch, 'occurrence', `${label} occurrence`)
      if (!Number.isInteger(occurrence) || occurrence < 1) fail(`${label} occurrence 必须是正整数`)
    }
  }
  if (value.diagnostic !== undefined) {
    if (!isRecord(value.diagnostic)) fail('评估记录 diagnostic 必须是对象')
    const failedLevel = requireFiniteNumber(value.diagnostic, 'failedLevel', '评估记录 diagnostic.failedLevel')
    if (!Number.isInteger(failedLevel) || failedLevel < 1) fail('评估记录 diagnostic.failedLevel 无效')
    requireString(value.diagnostic, 'errorCode', '评估记录 diagnostic.errorCode')
    const retryCount = requireFiniteNumber(value.diagnostic, 'retryCount', '评估记录 diagnostic.retryCount')
    if (!Number.isInteger(retryCount) || retryCount < 0) fail('评估记录 diagnostic.retryCount 无效')
    requireString(value.diagnostic, 'modelName', '评估记录 diagnostic.modelName')
    requireString(value.diagnostic, 'templateId', '评估记录 diagnostic.templateId')
  }
  if (value.level !== undefined && !isValidEvaluationLevel(value.level)) fail('评估记录 level 无效')
  if (value.verdict !== undefined) {
    const verdict = value.verdict
    if (!isRecord(verdict)) fail('评估记录 verdict 必须是对象')
    if (!isValidCompareWinner(verdict.winner)) fail('评估记录 verdict.winner 无效')
    requireString(verdict, 'summary', '评估记录 verdict.summary', true)
    if (!isValidStopRecommendation(verdict.stopRecommendation)) fail('评估记录 verdict.stopRecommendation 无效')
    if (!isValidCompareConfidence(verdict.confidence)) fail('评估记录 verdict.confidence 无效')
    for (const key of ['conflictSignals', 'stopSignals'] as const) {
      const signals = verdict[key]
      if (!Array.isArray(signals)) fail(`评估记录 verdict.${key} 必须是数组`)
      if (signals.length > 8) fail(`评估记录 verdict.${key} 最多 8 条`)
      for (const rawSignal of signals) {
        if (!isRecord(rawSignal)) fail(`评估记录 verdict.${key} 条目必须是对象`)
        const signalId = requireString(rawSignal, 'id', `评估记录 verdict.${key}.id`)
        if (signalId.length > 64) fail(`评估记录 verdict.${key}.id 过长`)
        const description = requireString(rawSignal, 'description', `评估记录 verdict.${key}.description`, true)
        if (description.length > 300) fail(`评估记录 verdict.${key}.description 过长`)
      }
    }
  }
  if (value.pairwise !== undefined) {
    if (!Array.isArray(value.pairwise)) fail('评估记录 pairwise 必须是数组')
    if (value.pairwise.length > 2) fail('评估记录 pairwise 最多 2 条')
    for (const [index, rawPair] of value.pairwise.entries()) {
      const label = `成对评判 ${index + 1}`
      if (!isRecord(rawPair)) fail(`${label}必须是对象`)
      if (rawPair.order !== 'ab' && rawPair.order !== 'ba') fail(`${label} order 必须是 ab 或 ba`)
      if (!isValidCompareWinner(rawPair.winner)) fail(`${label} winner 无效`)
      if (!['A', 'B', 'tie', 'uncertain'].includes(String(rawPair.rawWinner))) {
        fail(`${label} rawWinner 无效`)
      }
      requireString(rawPair, 'rationale', `${label} rationale`, true)
      if (rawPair.durationMs !== undefined && rawPair.durationMs !== null) {
        if (typeof rawPair.durationMs !== 'number' || !Number.isFinite(rawPair.durationMs) || rawPair.durationMs < 0) {
          fail(`${label} durationMs 必须是非负有限数值`)
        }
      }
      if (rawPair.usage !== undefined && rawPair.usage !== null) validateUsage(rawPair.usage, `${label}用量`)
    }
  }
  if (value.failedItems !== undefined) {
    if (!Array.isArray(value.failedItems)) fail('评估记录 failedItems 必须是数组')
    if (value.failedItems.length > 4) fail('评估记录 failedItems 最多 4 条')
    const allowed = ['pairwise-ab', 'pairwise-ba', 'summary', 'standard']
    for (const rawItem of value.failedItems) {
      if (!isRecord(rawItem)) fail('评估记录 failedItems 条目必须是对象')
      if (!allowed.includes(String(rawItem.item))) fail('评估记录 failedItems.item 无效')
      requireString(rawItem, 'reason', '评估记录 failedItems.reason', true)
    }
  }
  if (value.inflation !== undefined) {
    const inflation = value.inflation
    if (!isRecord(inflation)) fail('评估记录 inflation 必须是对象')
    for (const key of ['originalChars', 'currentChars', 'ratio', 'penalty'] as const) {
      const amount = requireFiniteNumber(inflation, key, `评估记录 inflation.${key}`)
      if (amount < 0) fail(`评估记录 inflation.${key} 不能为负数`)
    }
    requireString(inflation, 'note', '评估记录 inflation.note', true)
  }
  if (value.staticChecks !== undefined) {
    if (!Array.isArray(value.staticChecks)) fail('评估记录 staticChecks 必须是数组')
    if (value.staticChecks.length > EVALUATION_LIMITS.maxStaticChecks) {
      fail(`评估记录 staticChecks 最多 ${EVALUATION_LIMITS.maxStaticChecks} 条`)
    }
    for (const rawLine of value.staticChecks) {
      if (typeof rawLine !== 'string') fail('评估记录 staticChecks 条目必须是字符串')
      if (rawLine.length > EVALUATION_LIMITS.maxStaticCheckLineChars) fail('评估记录 staticChecks 条目过长')
    }
  }
  return { ...value, id, chainId, createdAt }
})

export const templateRecordSchema: RecordSchema<TemplateRecord> = makeSchema((value) => {
  if (!isRecord(value)) fail('模板记录必须是对象')
  const id = requireString(value, 'id', '模板记录 id')
  if (!isValidHistoryKey(id)) fail('模板记录 id 只能包含字母、数字、下划线与连字符')
  const name = optionalString(value, 'name', '模板名称')
  const createdAt = requireFiniteNumber(value, 'createdAt', '模板记录创建时间')
  if (createdAt < 0) fail('模板记录创建时间不能为负数')
  return name === undefined ? { ...value, id, createdAt } : { ...value, id, name, createdAt }
})

/** 按版本链引用清理评估记录时使用的判定：评估记录属于指定版本链。 */
export function isValidHistoryKey(value: string): boolean {
  return HISTORY_KEY_PATTERN.test(value)
}

export function evaluationBelongsToChain(record: EvaluationRecord, chainId: string): boolean {
  return record.chainId === chainId
}
