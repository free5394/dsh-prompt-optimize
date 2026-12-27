import type { Volatile } from '@deepseek-ai/cosmokit'
import Schema from '@deepseek-ai/schemastery'
import { CONFIG_DEFAULTS, type PluginConfig } from '../shared/contract.ts'

export type PromptOptimizeConfig = {
  defaultMode: Volatile<PluginConfig['defaultMode']>
  defaultTemplateId: Volatile<string>
  maxInputChars: Volatile<number>
  persistHistory: Volatile<boolean>
}

/** Four top-level preferences; changing one does not reload the plugin. */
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

/** Host loader seam; the Loader passes live volatile settings, not plain values. */
export function apply(_ctx: unknown, _config: PromptOptimizeConfig): void {}
