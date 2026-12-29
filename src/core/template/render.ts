import { INPUT_LIMITS, RESERVED_VARIABLE_NAMES, VARIABLE_NAME_PATTERN } from '../../shared/contract.ts'
import type { LocalizedText } from '../../shared/template-meta.ts'
import { PromptError } from '../errors.ts'

export type TemplateDefinition = {
  id: string
  mode: 'user' | 'system'
  name: LocalizedText
  description: LocalizedText
  /** 变量名 → 默认值（两种语言各一份）。 */
  variables: ReadonlyArray<{ name: string; defaultValue: LocalizedText }>
  body: LocalizedText
}

const PLACEHOLDER_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g
/** 变量值不得包含 HTML/XML 尖括号或控制字符，避免污染渲染后的提示词与标签结构。 */
function hasForbiddenVariableChar(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || code === 0x7f || code === 0x3c || code === 0x3e) return true
  }
  return false
}

export function extractPlaceholders(text: string): string[] {
  const names: string[] = []
  for (const match of text.matchAll(PLACEHOLDER_PATTERN)) names.push(match[1]!.trim())
  return names
}

/** 校验模板定义：变量名合法、不占用保留名、正文占位符全部有声明且无多余变量。 */
export function validateTemplateDefinition(template: TemplateDefinition): void {
  const names = new Set<string>()
  for (const variable of template.variables) {
    if (!VARIABLE_NAME_PATTERN.test(variable.name)) throw new Error(`invalid variable name: ${variable.name}`)
    if ((RESERVED_VARIABLE_NAMES as readonly string[]).includes(variable.name)) {
      throw new Error(`reserved variable name: ${variable.name}`)
    }
    if (names.has(variable.name)) throw new Error(`duplicate variable: ${variable.name}`)
    if (!variable.defaultValue.zh.trim() || !variable.defaultValue.en.trim()) {
      throw new Error(`missing default value: ${variable.name}`)
    }
    names.add(variable.name)
  }
  for (const language of ['zh', 'en'] as const) {
    const body = template.body[language]
    if (!body.trim()) throw new Error(`empty template body: ${template.id}/${language}`)
    const placeholders = new Set(extractPlaceholders(body))
    for (const name of placeholders) {
      if (!names.has(name)) throw new Error(`undeclared placeholder ${name} in ${template.id}/${language}`)
    }
    for (const name of names) {
      if (!placeholders.has(name)) throw new Error(`unused variable ${name} in ${template.id}/${language}`)
    }
  }
}

/** 校验并合并变量值：未提供的变量使用默认值；未知变量或非法值报 VARIABLE_INVALID。 */
export function resolveVariables(
  template: TemplateDefinition,
  provided: Record<string, unknown> | undefined,
  language: 'zh' | 'en',
): Record<string, string> {
  const declared = new Map(template.variables.map((variable) => [variable.name, variable]))
  const values: Record<string, string> = {}
  for (const [name, variable] of declared) values[name] = variable.defaultValue[language]
  if (provided !== undefined) {
    for (const [name, raw] of Object.entries(provided)) {
      if (!declared.has(name)) throw new PromptError('VARIABLE_INVALID', 400)
      if (typeof raw !== 'string') throw new PromptError('VARIABLE_INVALID', 400)
      const value = raw.trim()
      if (value.length > INPUT_LIMITS.maxVariableChars) throw new PromptError('VARIABLE_INVALID', 400)
      if (hasForbiddenVariableChar(value)) throw new PromptError('VARIABLE_INVALID', 400)
      values[name] = value
    }
  }
  return values
}

/** 单遍替换 `{{name}}`，变量值不会被再次解析为占位符。 */
export function renderTemplate(
  template: TemplateDefinition,
  provided: Record<string, unknown> | undefined,
  language: 'zh' | 'en',
): string {
  const values = resolveVariables(template, provided, language)
  return template.body[language].replace(PLACEHOLDER_PATTERN, (whole: string, rawName: string): string => {
    const name = rawName.trim()
    const value = values[name]
    return value !== undefined && Object.prototype.hasOwnProperty.call(values, name) ? value : whole
  })
}

/** 把用户输入与聚焦说明序列化为不可逃逸的数据块，避免内容被当成指令标签。 */
export function buildEvidenceBlock(input: string, focusBrief: string): string {
  const payload = JSON.stringify({ input, focusBrief })
  const escaped = payload.replace(/[<>&]/g, (character) => {
    if (character === '<') return '\\u003c'
    if (character === '>') return '\\u003e'
    return '\\u0026'
  })
  return `<evidence>\n${escaped}\n</evidence>`
}

export type PromptMessage = {
  role: 'system' | 'user'
  content: Array<{ type: 'text'; text: string }>
}

/** 组装发给 LLM 的两条消息：模板指令作 system，待优化提示词作 user。 */
export function buildMessages(renderedTemplate: string, evidence: string): PromptMessage[] {
  return [
    { role: 'system', content: [{ type: 'text', text: renderedTemplate }] },
    { role: 'user', content: [{ type: 'text', text: evidence }] },
  ]
}
