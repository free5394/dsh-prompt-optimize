import type { Volatile } from '@deepseek-ai/cosmokit'
import Schema from '@deepseek-ai/schemastery'
import { CONFIG_DEFAULTS, type PluginConfig } from '../shared/contract.ts'

export type PromptOptimizeConfig = {
  defaultMode: Volatile<PluginConfig['defaultMode']>
  defaultTemplateId: Volatile<string>
  maxInputChars: Volatile<number>
  persistHistory: Volatile<boolean>
}

/** 四项顶层偏好；修改任一项都不会重新加载插件。 */
export const Config = Schema.object({
  defaultMode: Schema.union(['user', 'system'] as const)
    .default(CONFIG_DEFAULTS.defaultMode)
    .volatile()
    .description('默认优化方向'),
  defaultTemplateId: Schema.string().default(CONFIG_DEFAULTS.defaultTemplateId).volatile().description('默认模板'),
  maxInputChars: Schema.number()
    .step(1)
    .min(1)
    .default(CONFIG_DEFAULTS.maxInputChars)
    .volatile()
    .description('最大输入字符数'),
  persistHistory: Schema.boolean().default(CONFIG_DEFAULTS.persistHistory).volatile().description('保留历史'),
})

/** 宿主加载器接缝：Loader 传入的是实时 volatile 设置，而非普通值。 */
export function apply(_ctx: unknown, _config: PromptOptimizeConfig): void {}
