import { INPUT_LIMITS, ERROR_CODES, type PromptMode, type TemplatePurpose } from '../../shared/contract.ts'
import type { CustomTemplate, CustomTemplateBody } from '../../shared/custom-templates.ts'
import { PromptError } from '../errors.ts'
import { hasForbiddenVariableChar, type TemplateDefinition } from './render.ts'

const PLACEHOLDER_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g

export type CustomTemplateMessage = {
  role: 'user' | 'assistant'
  content: Array<{ type: 'text'; text: string }>
}

export type RenderedCustomTemplate = {
  system: string
  messages: CustomTemplateMessage[]
}

/** 把自定义模板的类别映射到核心渲染所需的目的与模式。 */
export function customTemplatePurpose(template: CustomTemplate): TemplatePurpose | undefined {
  switch (template.templateType) {
    case 'optimize-user':
    case 'optimize-system':
      return 'optimize'
    case 'iterate':
      return 'iterate'
    default:
      return undefined
  }
}

export function customTemplateMode(template: CustomTemplate): PromptMode | 'any' {
  if (template.templateType === 'optimize-user') return 'user'
  if (template.templateType === 'optimize-system') return 'system'
  return 'any'
}

/** 将自定义模板适配成核心模板定义，供请求校验与元信息复用。 */
export function customTemplateToDefinition(template: CustomTemplate): TemplateDefinition | undefined {
  const purpose = customTemplatePurpose(template)
  if (!purpose) return undefined
  const text =
    typeof template.body === 'string' ? template.body : template.body.map((message) => message.content).join('\n\n')
  return {
    id: template.id,
    mode: customTemplateMode(template),
    purpose,
    name: { zh: template.name, en: template.name },
    description: { zh: template.description, en: template.description },
    variables: template.variables.map((variable) => ({
      name: variable.name,
      defaultValue: { zh: variable.defaultValue, en: variable.defaultValue },
    })),
    body: { zh: text, en: text },
  }
}

/** 校验并合并自定义模板变量：未提供用默认值，未知变量或非法值报 VARIABLE_INVALID。 */
export function resolveCustomVariables(
  template: CustomTemplate,
  provided: Record<string, unknown> | undefined,
): Record<string, string> {
  const declared = new Map(template.variables.map((variable) => [variable.name, variable.defaultValue]))
  const values: Record<string, string> = {}
  for (const [name, defaultValue] of declared) values[name] = defaultValue
  if (provided !== undefined) {
    for (const [name, raw] of Object.entries(provided)) {
      if (!declared.has(name)) throw new PromptError(ERROR_CODES.variableInvalid, 400)
      if (typeof raw !== 'string') throw new PromptError(ERROR_CODES.variableInvalid, 400)
      const value = raw.trim()
      if (value.length > INPUT_LIMITS.maxVariableChars) throw new PromptError(ERROR_CODES.variableInvalid, 400)
      if (hasForbiddenVariableChar(value)) throw new PromptError(ERROR_CODES.variableInvalid, 400)
      values[name] = value
    }
  }
  return values
}

function substitute(text: string, values: Record<string, string>): string {
  return text.replace(PLACEHOLDER_PATTERN, (whole: string, rawName: string): string => {
    const name = rawName.trim()
    return Object.prototype.hasOwnProperty.call(values, name) ? values[name]! : whole
  })
}

/**
 * 渲染自定义模板：字符串或 system 消息合并为 system 指令，user/assistant 消息按原顺序保留。
 * 原始输入与证据块之后由引擎作为独立 user 消息追加，不参与变量插值。
 */
export function renderCustomTemplate(
  template: CustomTemplate,
  provided: Record<string, unknown> | undefined,
): RenderedCustomTemplate {
  const values = resolveCustomVariables(template, provided)
  const body: CustomTemplateBody = template.body
  if (typeof body === 'string') {
    return { system: substitute(body, values), messages: [] }
  }
  const systemParts: string[] = []
  const messages: CustomTemplateMessage[] = []
  for (const message of body) {
    const text = substitute(message.content, values)
    if (message.role === 'system') {
      if (text.trim().length > 0) systemParts.push(text)
    } else {
      messages.push({ role: message.role, content: [{ type: 'text', text }] })
    }
  }
  return { system: systemParts.join('\n\n'), messages }
}
