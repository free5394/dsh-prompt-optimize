import { DEFAULT_TEMPLATE_BY_MODE, type PromptMode, type TemplateId } from './contract.ts'

/** 双语文案；服务端渲染用当前语言，客户端按宿主语言切换。 */
export type LocalizedText = { zh: string; en: string }

export type TemplateVariableMeta = {
  /** 变量名，对应模板正文里的 {{name}} 占位。 */
  name: string
  label: LocalizedText
  defaultValue: LocalizedText
}

export type TemplateMeta = {
  id: TemplateId
  mode: PromptMode
  name: LocalizedText
  description: LocalizedText
  variables: readonly TemplateVariableMeta[]
}

/** 模板元数据（不含提示词正文，客户端可安全引用）。 */
export const TEMPLATE_META: readonly TemplateMeta[] = [
  {
    id: 'builtin-optimize-user',
    mode: 'user',
    name: { zh: '默认通用优化', en: 'Default general optimizer' },
    description: {
      zh: '按原任务复杂度补齐角色、约束与验收标准，保留原意，缺失信息只留占位符。',
      en: 'Adds role, constraints, and acceptance criteria in proportion to the task; keeps intent and leaves placeholders for missing facts.',
    },
    variables: [
      {
        name: 'audience',
        label: { zh: '受众', en: 'Audience' },
        defaultValue: { zh: '团队负责人', en: 'Team lead' },
      },
      {
        name: 'deadline',
        label: { zh: '截止时间', en: 'Deadline' },
        defaultValue: { zh: '下周一', en: 'Next Monday' },
      },
    ],
  },
  {
    id: 'builtin-optimize-user-structured',
    mode: 'user',
    name: { zh: '结构化任务规格', en: 'Structured task spec' },
    description: {
      zh: '把原始提示词整理成目标、约束、交付格式与验收标准清晰的任务规格。',
      en: 'Turns the original prompt into a task spec with goal, constraints, delivery format, and acceptance criteria.',
    },
    variables: [
      {
        name: 'audience',
        label: { zh: '受众', en: 'Audience' },
        defaultValue: { zh: '研发团队', en: 'Engineering team' },
      },
      {
        name: 'format',
        label: { zh: '交付格式', en: 'Delivery format' },
        defaultValue: { zh: 'Markdown', en: 'Markdown' },
      },
    ],
  },
  {
    id: 'builtin-optimize-system',
    mode: 'system',
    name: { zh: '通用系统提示词', en: 'General system prompt' },
    description: {
      zh: '明确角色、能力边界与输出风格，保持系统提示词紧凑可执行。',
      en: 'Clarifies role, capability boundaries, and output style while keeping the system prompt compact and actionable.',
    },
    variables: [
      {
        name: 'product',
        label: { zh: '产品名', en: 'Product' },
        defaultValue: { zh: 'DeepSeek Harness', en: 'DeepSeek Harness' },
      },
      {
        name: 'tone',
        label: { zh: '语气', en: 'Tone' },
        defaultValue: { zh: '简洁、克制', en: 'concise and restrained' },
      },
    ],
  },
  {
    id: 'builtin-optimize-system-agent',
    mode: 'system',
    name: { zh: '工具型 Agent 系统提示词', en: 'Tool-using agent system prompt' },
    description: {
      zh: '为会调用工具的智能体补全工具使用原则、失败处理与停止条件。',
      en: 'Adds tool-use principles, failure handling, and stop conditions for an agent that calls tools.',
    },
    variables: [
      {
        name: 'product',
        label: { zh: '产品名', en: 'Product' },
        defaultValue: { zh: 'DeepSeek Harness', en: 'DeepSeek Harness' },
      },
      {
        name: 'tool',
        label: { zh: '工具范围', en: 'Tool scope' },
        defaultValue: { zh: '现有工具', en: 'the available tools' },
      },
    ],
  },
]

export function findTemplateMeta(id: string): TemplateMeta | undefined {
  return TEMPLATE_META.find((template) => template.id === id)
}

/** 取当前语言下的默认变量值；未知语言回退中文。 */
export function defaultVariables(meta: TemplateMeta, language: 'zh' | 'en'): Record<string, string> {
  const variables: Record<string, string> = {}
  for (const variable of meta.variables) variables[variable.name] = variable.defaultValue[language]
  return variables
}

/** 按类型列出模板；当前语言的展示顺序与 TEMPLATE_META 一致。 */
export function templatesForMode(mode: PromptMode): readonly TemplateMeta[] {
  return TEMPLATE_META.filter((template) => template.mode === mode)
}

export function localize(text: LocalizedText, language: 'zh' | 'en'): string {
  return text[language]
}

/** 校验默认模板与提示词类型是否匹配，不匹配或不存在时回退该类型默认模板。 */
export function resolveDefaultTemplateId(mode: PromptMode, configured: unknown): TemplateId {
  if (typeof configured === 'string') {
    const meta = findTemplateMeta(configured)
    if (meta && meta.mode === mode) return meta.id
  }
  return DEFAULT_TEMPLATE_BY_MODE[mode]
}
