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
import { resolveDefaultTemplateId } from '../shared/template-meta.ts'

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
