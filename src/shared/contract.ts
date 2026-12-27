/** Stable identifiers shared by the Host, the browser bundle, tests, and living documentation. */
export const PACKAGE_NAME = '@free5394/dsh-prompt-optimize'
export const PLUGIN_ID = 'prompt-optimize'
export const PANEL_ID = 'prompt-studio'
export const LOCALE_NAMESPACE = 'promptOptimize'

export const CONFIG_DEFAULTS = {
  defaultMode: 'user',
  defaultTemplateId: 'builtin-optimize-user',
  maxInputChars: 20000,
  persistHistory: true,
} as const

export const CONFIG_KEYS = ['defaultMode', 'defaultTemplateId', 'maxInputChars', 'persistHistory'] as const
export const AGENT_TOOL_NAMES = ['prompt_optimize', 'prompt_evaluate'] as const
export const SKILL_NAMES = ['prompt-engineering-workflow'] as const

export type ConfigKey = (typeof CONFIG_KEYS)[number]
export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number]
export type SkillName = (typeof SKILL_NAMES)[number]
export type PluginConfig = {
  defaultMode: 'user' | 'system'
  defaultTemplateId: string
  maxInputChars: number
  persistHistory: boolean
}
