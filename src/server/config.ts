import {
  CONFIG_DEFAULTS,
  CONFIG_KEYS,
  DEFAULT_TEMPLATE_BY_MODE,
  PROMPT_MODES,
  TEMPLATE_IDS,
  type PluginConfig,
  type PromptMode,
} from '../shared/contract.ts'
import { findTemplate } from './templates.ts'

export const MAX_INPUT_FLOOR = 100
export const MAX_INPUT_CEILING = 200_000

function isPromptMode(value: unknown): value is PromptMode {
  return typeof value === 'string' && (PROMPT_MODES as readonly string[]).includes(value)
}

function isTemplateId(value: unknown): boolean {
  return typeof value === 'string' && (TEMPLATE_IDS as readonly string[]).includes(value)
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
  const rawTemplate = readField(input, 'defaultTemplateId')
  const candidate = isTemplateId(rawTemplate) ? findTemplate(rawTemplate as string) : undefined
  const defaultTemplateId =
    candidate && candidate.mode === defaultMode ? candidate.id : DEFAULT_TEMPLATE_BY_MODE[defaultMode]
  const rawMax = readField(input, 'maxInputChars')
  const maxInputChars =
    typeof rawMax === 'number' && Number.isInteger(rawMax) && rawMax >= MAX_INPUT_FLOOR && rawMax <= MAX_INPUT_CEILING
      ? rawMax
      : CONFIG_DEFAULTS.maxInputChars
  const rawPersist = readField(input, 'persistHistory')
  const persistHistory = typeof rawPersist === 'boolean' ? rawPersist : CONFIG_DEFAULTS.persistHistory
  return { defaultMode, defaultTemplateId, maxInputChars, persistHistory }
}

/** 只暴露配置项白名单，供诊断与测试核对。 */
export function configKeys(): readonly string[] {
  return CONFIG_KEYS
}
