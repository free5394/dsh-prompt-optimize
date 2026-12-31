import { MAX_CHAIN_VERSIONS, PROMPT_MODES, type PromptMode, type UsageSummary } from './contract.ts'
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

export const VERSION_SOURCES: readonly VersionSource[] = ['optimize', 'iterate', 'copy']

/** 评估记录只保留摘要；完整评估内容由后续工单扩展，这里保持最小可校验字段。 */
export type EvaluationRecord = {
  id: string
  chainId: string
  createdAt: number
} & Record<string, unknown>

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
