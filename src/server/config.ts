import {
  CONFIG_DEFAULTS,
  CONFIG_KEYS,
  MAX_INPUT_CEILING,
  MAX_INPUT_FLOOR,
  PROMPT_MODES,
  resolveMaxInputChars,
  type PluginConfig,
  type PromptMode,
} from '../shared/contract.ts'
import { findTemplateMeta, resolveDefaultTemplateId } from '../shared/template-meta.ts'

export { MAX_INPUT_CEILING, MAX_INPUT_FLOOR }

function isPromptMode(value: unknown): value is PromptMode {
  return typeof value === 'string' && (PROMPT_MODES as readonly string[]).includes(value)
}

/** 宿主配置项是 Volatile 引用（带 get()）；普通对象则直接取值。 */
function readField(input: Record<string, unknown>, key: string): unknown {
  const value = input[key]
  if (value && typeof value === 'object' && typeof (value as { get?: unknown }).get === 'function') {
    return (value as { get(): unknown }).get()
  }
  return value
}

/** 把不可信的原始配置收敛为合法配置；非法项回退默认值而不是让插件加载失败。 */
export function resolveConfig(raw: unknown): PluginConfig {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const rawMode = readField(input, 'defaultMode')
  const defaultMode: PromptMode = isPromptMode(rawMode) ? rawMode : CONFIG_DEFAULTS.defaultMode
  const defaultTemplateId = resolveDefaultTemplateId(defaultMode, readField(input, 'defaultTemplateId'))
  const maxInputChars = resolveMaxInputChars(readField(input, 'maxInputChars'))
  const rawPersist = readField(input, 'persistHistory')
  const persistHistory = typeof rawPersist === 'boolean' ? rawPersist : CONFIG_DEFAULTS.persistHistory
  return { defaultMode, defaultTemplateId, maxInputChars, persistHistory }
}

/** 只暴露配置项白名单，供诊断与测试核对。 */
export function configKeys(): readonly string[] {
  return CONFIG_KEYS
}

export type ParsedConfigPatch = { ok: true; value: Partial<PluginConfig> } | { ok: false; message: string }

function invalidConfig(message: string): ParsedConfigPatch {
  return { ok: false, message }
}

/** 校验写回的配置补丁：只接受四个已知键，逐项校验类型、范围与模板匹配，不静默回退默认值。 */
export function parseConfigPatch(input: unknown, current: PluginConfig): ParsedConfigPatch {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return invalidConfig('配置内容格式无效。')
  const raw = input as Record<string, unknown>
  for (const key of Object.keys(raw)) {
    if (!(CONFIG_KEYS as readonly string[]).includes(key)) return invalidConfig('包含未知的配置项。')
  }
  const patch: Partial<PluginConfig> = {}
  let nextMode: PromptMode = current.defaultMode
  if (raw.defaultMode !== undefined) {
    if (!isPromptMode(raw.defaultMode)) return invalidConfig('默认提示词类型无效。')
    nextMode = raw.defaultMode
    patch.defaultMode = raw.defaultMode
  }
  if (raw.defaultTemplateId !== undefined) {
    const id = typeof raw.defaultTemplateId === 'string' ? raw.defaultTemplateId : ''
    const meta = id.length > 0 ? findTemplateMeta(id) : undefined
    if (!meta || meta.purpose !== 'optimize' || meta.mode !== nextMode) {
      return invalidConfig('默认模板不存在或与默认提示词类型不匹配。')
    }
    patch.defaultTemplateId = meta.id
  } else if (patch.defaultMode !== undefined) {
    // 只切换默认类型时同步修正默认模板，避免持久化出现类型与模板不匹配的组合。
    const resolved = resolveDefaultTemplateId(nextMode, current.defaultTemplateId)
    if (resolved !== current.defaultTemplateId) patch.defaultTemplateId = resolved
  }
  if (raw.maxInputChars !== undefined) {
    const value = raw.maxInputChars
    if (typeof value !== 'number' || !Number.isInteger(value) || value < MAX_INPUT_FLOOR || value > MAX_INPUT_CEILING) {
      return invalidConfig(`最大输入字符数需为 ${MAX_INPUT_FLOOR} 到 ${MAX_INPUT_CEILING} 之间的整数。`)
    }
    patch.maxInputChars = value
  }
  if (raw.persistHistory !== undefined) {
    if (typeof raw.persistHistory !== 'boolean') return invalidConfig('保留历史配置必须为布尔值。')
    patch.persistHistory = raw.persistHistory
  }
  if (Object.keys(patch).length === 0) return invalidConfig('没有需要更新的配置项。')
  return { ok: true, value: patch }
}
