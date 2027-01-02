import type { CustomTemplate } from './custom-templates.ts'
import type { RewriteEvaluationContext } from './evaluation.ts'
export type { RewriteEvaluationContext }

/** 宿主、浏览器打包产物、测试与活文档共享的稳定标识。 */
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

export const MAX_INPUT_FLOOR = 100
export const MAX_INPUT_CEILING = 200_000

/** 收敛 maxInputChars 为合法区间整数，越界或非法值回退默认上限。 */
export function resolveMaxInputChars(raw: unknown): number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= MAX_INPUT_FLOOR && raw <= MAX_INPUT_CEILING
    ? raw
    : CONFIG_DEFAULTS.maxInputChars
}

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

/** 提示词类型：用户提示词或系统提示词。 */
export const PROMPT_MODES = ['user', 'system'] as const
export type PromptMode = (typeof PROMPT_MODES)[number]

/** 内置原创双语模板的稳定 ID（四条优化 + 一条定向迭代 + 一条评估驱动重写）；两种语言共用同一 ID。 */
export const TEMPLATE_IDS = [
  'builtin-optimize-user',
  'builtin-optimize-user-structured',
  'builtin-optimize-system',
  'builtin-optimize-system-agent',
  'builtin-iterate-targeted',
  'builtin-rewrite-from-evaluation',
] as const
export type TemplateId = (typeof TEMPLATE_IDS)[number]

/** 模板用途：从零优化原始输入、按反馈定向迭代，或按评估结论定向重写。 */
export const TEMPLATE_PURPOSES = ['optimize', 'iterate', 'rewrite'] as const
export type TemplatePurpose = (typeof TEMPLATE_PURPOSES)[number]

/** 定向迭代内置模板的稳定 ID；用户提示词与系统提示词共用同一条。 */
export const ITERATION_TEMPLATE_ID: TemplateId = 'builtin-iterate-targeted'

/** 评估驱动定向重写内置模板的稳定 ID；用户提示词与系统提示词共用同一条。 */
export const REWRITE_TEMPLATE_ID: TemplateId = 'builtin-rewrite-from-evaluation'

/** 单条版本链允许的不可变版本上限；达上限后需复制当前版本为新链继续迭代。 */
export const MAX_CHAIN_VERSIONS = 6

export const DEFAULT_TEMPLATE_BY_MODE: Readonly<Record<PromptMode, TemplateId>> = {
  user: 'builtin-optimize-user',
  system: 'builtin-optimize-system',
}

/** 流式路由：宿主侧注册绝对路径，浏览器侧用同源相对路径。 */
export const STREAM_ROUTE_PATH = '/api/prompt-studio/stream'
export const STREAM_CLIENT_URL = '/api/prompt-studio/stream'
/** 对比实测双栏流式路由（原始 vs 当前版本）。 */
export const COMPARE_STREAM_ROUTE_PATH = '/api/prompt-studio/compare'
export const COMPARE_STREAM_CLIENT_URL = '/api/prompt-studio/compare'
export const RPC_CHANNEL = '/prompt-studio'
export const RPC_ENDPOINT_CATALOG = 'catalog'
export const RPC_ENDPOINT_HISTORY_LIST = 'history/list'
export const RPC_ENDPOINT_HISTORY_SAVE = 'history/save'
export const RPC_ENDPOINT_HISTORY_DELETE = 'history/delete'
export const RPC_ENDPOINT_HISTORY_CLEAR = 'history/clear'
export const RPC_ENDPOINT_CONFIG_UPDATE = 'config/update'
export const RPC_ENDPOINT_EVALUATE = 'evaluate'
export const RPC_ENDPOINT_TEMPLATES_SAVE = 'templates/save'
export const RPC_ENDPOINT_TEMPLATES_DELETE = 'templates/delete'
export const RPC_ENDPOINT_TEMPLATES_CLONE = 'templates/clone'
export const RPC_ENDPOINT_TEMPLATES_IMPORT = 'templates/import'
export const RPC_ENDPOINT_TEMPLATES_EXPORT = 'templates/export'

/** 输入与模板变量的硬限制；默认输入上限仍由配置项 maxInputChars 提供。 */
export const INPUT_LIMITS = {
  maxFocusBriefChars: 4000,
  maxVariableChars: 500,
  maxIterationFeedbackChars: 4000,
  maxIterationBaseChars: 200_000,
  maxRequestBodyBytes: 512 * 1024,
} as const

/** 定向迭代反馈校验：去首尾空白后非空且不超过上限；前后端共用同一条规则。 */
export function isValidIterationFeedback(text: string): boolean {
  const trimmed = text.trim()
  return trimmed.length > 0 && trimmed.length <= INPUT_LIMITS.maxIterationFeedbackChars
}

/** 模板变量名白名单模式；system/role/evidence/think/input 为保留名，禁止用作变量。 */
export const VARIABLE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,31}$/
export const RESERVED_VARIABLE_NAMES = ['system', 'role', 'evidence', 'think', 'input'] as const

/** 网关超时：首 token、相邻分片空闲、整次调用硬上限（毫秒）。 */
export const STREAM_TIMEOUTS = {
  firstTokenMs: 15_000,
  idleMs: 15_000,
  totalMs: 120_000,
} as const

/** 去敏错误码：服务端只返回这些稳定码，不携带供应商原始错误文本。 */
export const ERROR_CODES = {
  invalidRequest: 'INVALID_REQUEST',
  payloadTooLarge: 'PAYLOAD_TOO_LARGE',
  emptyInput: 'INPUT_EMPTY',
  inputTooLong: 'INPUT_TOO_LONG',
  templateNotFound: 'TEMPLATE_NOT_FOUND',
  variableInvalid: 'VARIABLE_INVALID',
  iterationFeedbackInvalid: 'ITERATION_FEEDBACK_INVALID',
  modelUnavailable: 'MODEL_UNAVAILABLE',
  providerTimeout: 'PROVIDER_TIMEOUT',
  providerAborted: 'PROVIDER_ABORTED',
  providerError: 'PROVIDER_ERROR',
  internalError: 'INTERNAL_ERROR',
  templateInvalid: 'TEMPLATE_INVALID',
  templateBuiltinReadonly: 'TEMPLATE_BUILTIN_READONLY',
} as const
export type PromptErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES]

export const STREAM_EVENT_NAMES = ['meta', 'reasoning', 'delta', 'usage', 'done', 'error'] as const
export type StreamEventName = (typeof STREAM_EVENT_NAMES)[number]

/** 对比实测两条流：original 为原始提示词，current 为当前版本生效文本。 */
export const COMPARE_SIDES = ['original', 'current'] as const
export type CompareSide = (typeof COMPARE_SIDES)[number]
export const COMPARE_STREAM_EVENT_NAMES = ['meta', 'reasoning', 'delta', 'usage', 'done', 'error'] as const

/** 归一化后的用量摘要；totalTokens 始终存在，便于界面直接展示。 */
export type UsageSummary = {
  inputTokens: number
  outputTokens: number
  totalTokens: number
  reasoningTokens?: number
}

export type PromptStreamRequest = {
  language?: 'zh' | 'en'
  mode?: PromptMode
  templateId?: string
  input?: string
  variables?: Record<string, string>
  focusBrief?: string
  /** 定向迭代的本轮修改意见；仅迭代模板需要。 */
  feedback?: string
  /** 评估驱动重写时的评估结论上下文；仅重写模板需要。 */
  rewriteContext?: RewriteEvaluationContext
  provider?: string
  model?: string
  /** 推理强度：null 表示显式选择模型默认，undefined 表示未指定。 */
  reasoningEffort?: string | null
}

export type ModelSelection = {
  provider: string
  model: string
  reasoningEffort?: string
}

export type CatalogModel = {
  provider: string
  providerName: string
  model: string
  name: string
  description?: string
  /** 宿主声明的推理等级；缺失表示该模型不支持选择推理强度。 */
  reasoning?: {
    efforts: CatalogReasoningEffort[]
    defaultEffort?: string
  }
}

export type CatalogReasoningEffort = {
  id: string
  name: string
  description?: string
}

export type CatalogResponse = {
  defaultSelection: ModelSelection | null
  models: CatalogModel[]
  maxInputChars: number
  defaultMode: PromptMode
  defaultTemplateId: TemplateId
  /** 是否保留历史（隐私模式下为 false，历史只留在内存中）。 */
  persistHistory: boolean
  /** 已保存的自定义模板；内置模板由客户端静态元数据与评估内置定义提供。 */
  templates: CustomTemplate[]
}

export type StreamEvent =
  | { type: 'meta'; requestId: string; mode: PromptMode; templateId: string; provider: string; model: string }
  | { type: 'reasoning'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'usage'; usage: UsageSummary }
  | {
      type: 'done'
      finishReason: string
      stopped: boolean
      usage: UsageSummary | null
      durationMs: number
      ttftMs: number | null
    }
  | { type: 'error'; code: PromptErrorCode }

/** 对比实测请求：两列共用同一测试输入，可分别指定模型；rightOverride=false 时右列沿用左列选择。 */
export type CompareSideSelection = {
  provider?: string
  model?: string
  reasoningEffort?: string | null
}

export type CompareTestRequest = {
  language?: 'zh' | 'en'
  testInput?: string
  originalPrompt?: string
  currentPrompt?: string
  variables?: Record<string, string>
  left?: CompareSideSelection
  right?: CompareSideSelection
  rightOverride?: boolean
}

/** 对比实测流事件：每条事件带 side，前端按列累积正文、用量与终态。 */
export type CompareStreamEvent =
  | {
      type: 'meta'
      requestId: string
      sides: { original: { provider: string; model: string }; current: { provider: string; model: string } }
    }
  | { type: 'reasoning'; side: CompareSide; text: string }
  | { type: 'delta'; side: CompareSide; text: string }
  | { type: 'usage'; side: CompareSide; usage: UsageSummary }
  | {
      type: 'done'
      side: CompareSide
      finishReason: string
      stopped: boolean
      usage: UsageSummary | null
      durationMs: number
      ttftMs: number | null
    }
  | { type: 'error'; side: CompareSide; code: PromptErrorCode }

/** 浏览器端错误响应体（非 SSE 阶段的校验失败）。 */
export type ErrorResponse = { error: { code: PromptErrorCode } }
