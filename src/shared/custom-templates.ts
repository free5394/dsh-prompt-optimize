import {
  RESERVED_VARIABLE_NAMES,
  TEMPLATE_IDS,
  VARIABLE_NAME_PATTERN,
  type PromptMode,
  type TemplatePurpose,
} from './contract.ts'
import { EVALUATION_MODES, EVALUATION_TEMPLATE_IDS, EVALUATION_TEMPLATE_INFO } from './evaluation.ts'
import {
  TEMPLATE_META,
  iterationTemplatesForMode,
  templatesForMode,
  type LocalizedText,
  type TemplateMeta,
  type TemplateVariableMeta,
} from './template-meta.ts'

/** 自定义模板类别；与工作台/评估的四个模板槽位一一对应。 */
export const CUSTOM_TEMPLATE_TYPES = ['optimize-user', 'optimize-system', 'iterate', 'evaluate'] as const
export type CustomTemplateType = (typeof CUSTOM_TEMPLATE_TYPES)[number]

export const TEMPLATE_MESSAGE_ROLES = ['system', 'user', 'assistant'] as const
export type TemplateMessageRole = (typeof TEMPLATE_MESSAGE_ROLES)[number]

export type CustomTemplateMessage = {
  role: TemplateMessageRole
  content: string
}

/** 自定义模板正文：纯字符串（视为 system 指令）或结构化消息数组。 */
export type CustomTemplateBody = string | CustomTemplateMessage[]

export type CustomTemplateVariable = {
  name: string
  defaultValue: string
}

/** 导入/保存白名单字段：不含时间戳，未知字段一律拒绝。 */
export type CustomTemplateInput = {
  id?: string
  name: string
  description: string
  templateType: CustomTemplateType
  body: CustomTemplateBody
  variables: CustomTemplateVariable[]
}

export type CustomTemplate = {
  id: string
  name: string
  description: string
  templateType: CustomTemplateType
  body: CustomTemplateBody
  variables: CustomTemplateVariable[]
  createdAt: number
  updatedAt: number
}

export type TemplateOwner = 'builtin' | 'custom'

export const CUSTOM_TEMPLATE_LIMITS = {
  maxNameChars: 120,
  maxDescriptionChars: 1000,
  maxBodyChars: 50_000,
  maxMessages: 100,
  maxMessageChars: 20_000,
  maxVariables: 20,
  maxVariableNameChars: 32,
  maxVariableDefaultChars: 1000,
  maxIdChars: 64,
} as const

export const CUSTOM_TEMPLATE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/

/**
 * 运行期由引擎注入、永不允许出现在自定义模板占位符里的变量名。
 * 除既有保留名外，覆盖工作台反馈、评估证据与模型输出等运行期数据字段。
 */
export const RUNTIME_RESERVED_VARIABLE_NAMES: readonly string[] = Object.freeze([
  ...new Set([
    ...RESERVED_VARIABLE_NAMES,
    'prompt',
    'feedback',
    'focus_brief',
    'test_input',
    'model_output',
    'original_output',
    'evaluation',
    'evidence',
    'evidence_json',
    'original_input',
    'current_prompt',
    'target_prompt',
  ]),
])

const PLACEHOLDER_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g

export class CustomTemplateFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CustomTemplateFormatError'
  }
}

export function isCustomTemplateType(value: unknown): value is CustomTemplateType {
  return typeof value === 'string' && (CUSTOM_TEMPLATE_TYPES as readonly string[]).includes(value)
}

export function isTemplateMessageRole(value: unknown): value is TemplateMessageRole {
  return typeof value === 'string' && (TEMPLATE_MESSAGE_ROLES as readonly string[]).includes(value)
}

export function builtinTemplateIdSet(): ReadonlySet<string> {
  return new Set<string>([...TEMPLATE_IDS, ...Object.values(EVALUATION_TEMPLATE_IDS)])
}

export function isBuiltinTemplateId(id: string): boolean {
  return builtinTemplateIdSet().has(id)
}

/** 提取正文中的占位符名（保留内部空白修剪后的原样，大小写敏感）。 */
export function extractTemplatePlaceholders(body: CustomTemplateBody): string[] {
  const texts = typeof body === 'string' ? [body] : body.map((message) => message.content)
  const found: string[] = []
  for (const text of texts) {
    for (const match of text.matchAll(PLACEHOLDER_PATTERN)) {
      const name = (match[1] ?? '').trim()
      found.push(name)
    }
  }
  return found
}

/** 把自定义正文转为纯文本（评估评审角色/侧重与导出展示用）。 */
export function customBodyToText(body: CustomTemplateBody, separator = '\n\n'): string {
  return typeof body === 'string' ? body : body.map((message) => message.content).join(separator)
}

/** 校验并规范化白名单输入；格式问题抛出 CustomTemplateFormatError。 */
export function validateCustomTemplateInput(raw: unknown): CustomTemplateInput {
  if (!isPlainObject(raw)) throw new CustomTemplateFormatError('模板必须是对象')
  assertAllowedKeys(raw, new Set(['id', 'name', 'description', 'templateType', 'body', 'variables']), '模板')
  const id = raw.id
  if (id !== undefined) {
    if (typeof id !== 'string' || id.length === 0 || id.length > CUSTOM_TEMPLATE_LIMITS.maxIdChars) {
      throw new CustomTemplateFormatError('模板 id 长度无效')
    }
    if (!CUSTOM_TEMPLATE_ID_PATTERN.test(id))
      throw new CustomTemplateFormatError('模板 id 只能包含字母、数字、下划线与连字符')
  }
  if (typeof raw.name !== 'string') throw new CustomTemplateFormatError('模板名称必须是字符串')
  const name = raw.name.trim()
  if (name.length === 0) throw new CustomTemplateFormatError('模板名称不能为空')
  if (name.length > CUSTOM_TEMPLATE_LIMITS.maxNameChars) throw new CustomTemplateFormatError('模板名称过长')
  if (typeof raw.description !== 'string') throw new CustomTemplateFormatError('模板说明必须是字符串')
  const description = raw.description.trim()
  if (description.length > CUSTOM_TEMPLATE_LIMITS.maxDescriptionChars)
    throw new CustomTemplateFormatError('模板说明过长')
  if (!isCustomTemplateType(raw.templateType)) throw new CustomTemplateFormatError('模板类型无效')
  const templateType = raw.templateType
  const body = normalizeBody(raw.body)
  if (!Array.isArray(raw.variables)) throw new CustomTemplateFormatError('模板变量必须是数组')
  const variables = normalizeVariables(raw.variables)
  if (templateType === 'evaluate' && variables.length > 0) {
    throw new CustomTemplateFormatError('评估模板不支持自定义变量')
  }
  validateTemplateSemantics(templateType, body, variables)
  return { ...(id === undefined ? {} : { id }), name, description, templateType, body, variables }
}

/** 校验占位符与变量声明的静态安全约束。 */
export function validateTemplateSemantics(
  templateType: CustomTemplateType,
  body: CustomTemplateBody,
  variables: readonly CustomTemplateVariable[],
): void {
  const declared = new Set<string>()
  for (const variable of variables) {
    if (RUNTIME_RESERVED_VARIABLE_NAMES.includes(variable.name)) {
      throw new CustomTemplateFormatError(`变量名 ${variable.name} 为运行期保留名，不能声明`)
    }
    if (!VARIABLE_NAME_PATTERN.test(variable.name)) throw new CustomTemplateFormatError('变量名格式无效')
    if (declared.has(variable.name)) throw new CustomTemplateFormatError(`变量 ${variable.name} 重复声明`)
    declared.add(variable.name)
  }
  const used = new Set<string>()
  for (const rawName of extractTemplatePlaceholders(body)) {
    if (RUNTIME_RESERVED_VARIABLE_NAMES.includes(rawName)) {
      throw new CustomTemplateFormatError(`模板正文不得引用运行期保留变量 ${rawName}`)
    }
    if (!VARIABLE_NAME_PATTERN.test(rawName)) throw new CustomTemplateFormatError(`占位符 ${rawName} 格式无效`)
    if (!declared.has(rawName)) throw new CustomTemplateFormatError(`占位符 ${rawName} 未声明变量`)
    used.add(rawName)
  }
  for (const name of declared) {
    if (!used.has(name)) throw new CustomTemplateFormatError(`变量 ${name} 未在模板正文中使用`)
  }
  if (templateType === 'evaluate') {
    for (const text of typeof body === 'string' ? [body] : body.map((message) => message.content)) {
      if (extractTemplatePlaceholders(text).length > 0) {
        throw new CustomTemplateFormatError('评估模板不支持变量占位符')
      }
    }
  }
}

function normalizeBody(raw: unknown): CustomTemplateBody {
  if (typeof raw === 'string') {
    if (raw.trim().length === 0) throw new CustomTemplateFormatError('模板正文不能为空')
    if (raw.length > CUSTOM_TEMPLATE_LIMITS.maxBodyChars) throw new CustomTemplateFormatError('模板正文过长')
    return raw
  }
  if (!Array.isArray(raw) || raw.length === 0) throw new CustomTemplateFormatError('模板正文必须是非空字符串或消息数组')
  if (raw.length > CUSTOM_TEMPLATE_LIMITS.maxMessages) throw new CustomTemplateFormatError('模板消息数量超过上限')
  let total = 0
  const messages: CustomTemplateMessage[] = []
  for (const item of raw) {
    if (!isPlainObject(item)) throw new CustomTemplateFormatError('模板消息必须是对象')
    assertAllowedKeys(item, new Set(['role', 'content']), '模板消息')
    if (!isTemplateMessageRole(item.role)) throw new CustomTemplateFormatError('模板消息角色无效')
    if (typeof item.content !== 'string' || item.content.trim().length === 0) {
      throw new CustomTemplateFormatError('模板消息内容不能为空')
    }
    if (item.content.length > CUSTOM_TEMPLATE_LIMITS.maxMessageChars)
      throw new CustomTemplateFormatError('模板消息内容过长')
    total += item.content.length
    messages.push({ role: item.role, content: item.content })
  }
  if (total > CUSTOM_TEMPLATE_LIMITS.maxBodyChars) throw new CustomTemplateFormatError('模板正文过长')
  return messages
}

function normalizeVariables(raw: unknown[]): CustomTemplateVariable[] {
  if (raw.length > CUSTOM_TEMPLATE_LIMITS.maxVariables) throw new CustomTemplateFormatError('模板变量数量超过上限')
  const variables: CustomTemplateVariable[] = []
  for (const item of raw) {
    if (!isPlainObject(item)) throw new CustomTemplateFormatError('模板变量必须是对象')
    assertAllowedKeys(item, new Set(['name', 'defaultValue']), '模板变量')
    if (typeof item.name !== 'string' || item.name.length === 0)
      throw new CustomTemplateFormatError('模板变量名必须是非空字符串')
    if (item.name.length > CUSTOM_TEMPLATE_LIMITS.maxVariableNameChars)
      throw new CustomTemplateFormatError('模板变量名过长')
    if (typeof item.defaultValue !== 'string' || item.defaultValue.trim().length === 0) {
      throw new CustomTemplateFormatError('模板变量默认值不能为空')
    }
    if (item.defaultValue.length > CUSTOM_TEMPLATE_LIMITS.maxVariableDefaultChars) {
      throw new CustomTemplateFormatError('模板变量默认值过长')
    }
    variables.push({ name: item.name, defaultValue: item.defaultValue })
  }
  return variables
}

function assertAllowedKeys(record: Record<string, unknown>, allowed: ReadonlySet<string>, label: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) throw new CustomTemplateFormatError(`${label}包含未知字段 ${key}`)
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 解析存储记录；字段必须完整且通过白名单与语义校验。 */
export function parseCustomTemplateRecord(value: unknown): CustomTemplate {
  if (!isPlainObject(value)) throw new CustomTemplateFormatError('模板记录必须是对象')
  assertAllowedKeys(
    value,
    new Set(['id', 'name', 'description', 'templateType', 'body', 'variables', 'createdAt', 'updatedAt']),
    '模板记录',
  )
  if (typeof value.id !== 'string' || !CUSTOM_TEMPLATE_ID_PATTERN.test(value.id)) {
    throw new CustomTemplateFormatError('模板记录 id 无效')
  }
  const input = validateCustomTemplateInput({
    id: value.id,
    name: value.name,
    description: value.description,
    templateType: value.templateType,
    body: value.body,
    variables: value.variables,
  })
  for (const key of ['createdAt', 'updatedAt'] as const) {
    const timestamp = value[key]
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp < 0) {
      throw new CustomTemplateFormatError(`模板记录 ${key} 无效`)
    }
  }
  return {
    id: input.id as string,
    name: input.name,
    description: input.description,
    templateType: input.templateType,
    body: input.body,
    variables: input.variables,
    createdAt: value.createdAt as number,
    updatedAt: value.updatedAt as number,
  }
}

/** 转为工作台下拉与模板库可展示的统一元数据。 */
export function customTemplateToMeta(template: CustomTemplate): TemplateMeta {
  const mode: PromptMode | 'any' =
    template.templateType === 'optimize-user' ? 'user' : template.templateType === 'optimize-system' ? 'system' : 'any'
  const purpose: TemplatePurpose | 'evaluate' =
    template.templateType === 'iterate' ? 'iterate' : template.templateType === 'evaluate' ? 'evaluate' : 'optimize'
  const variables: TemplateVariableMeta[] = template.variables.map((variable) => ({
    name: variable.name,
    label: localizedBoth(variable.name),
    defaultValue: localizedBoth(variable.defaultValue),
  }))
  return {
    id: template.id,
    mode,
    purpose,
    name: localizedBoth(template.name),
    description: localizedBoth(template.description),
    variables,
    owner: 'custom',
  }
}

export function customTemplateDefaultVariables(template: CustomTemplate): Record<string, string> {
  const variables: Record<string, string> = {}
  for (const variable of template.variables) variables[variable.name] = variable.defaultValue
  return variables
}

/** 单语自定义文案在双语字段中的双份映射。 */
function localizedBoth(text: string): LocalizedText {
  return { zh: text, en: text }
}

/** 模板库展示顺序：内置在前（按建议顺序），自定义在后（按创建时间升序、ID 兜底）。 */
export function sortCustomTemplates(templates: readonly CustomTemplate[]): CustomTemplate[] {
  return [...templates].toSorted((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id))
}

/** 导出单条标准 JSON：只包含白名单字段，不含服务端时间戳。 */
export function customTemplateExportJson(template: CustomTemplate): string {
  const payload: CustomTemplateInput = {
    id: template.id,
    name: template.name,
    description: template.description,
    templateType: template.templateType,
    body: template.body,
    variables: template.variables,
  }
  return `${JSON.stringify(payload, null, 2)}\n`
}

/** 导入时把未知/损坏记录转成可展示的 CustomTemplate（用于客户端解析 RPC 列表）。 */
export function parseCustomTemplateList(value: unknown): CustomTemplate[] {
  if (!Array.isArray(value)) return []
  const result: CustomTemplate[] = []
  for (const item of value) {
    try {
      result.push(parseCustomTemplateRecord(item))
    } catch {
      // 单条记录损坏时不阻塞整个模板库。
    }
  }
  return sortCustomTemplates(result)
}

/** 按模式合并内置与自定义优化模板元数据；内置始终排在前面。 */
export function optimizeTemplatesForMode(mode: PromptMode, custom: readonly CustomTemplate[]): TemplateMeta[] {
  const builtin = templatesForMode(mode).map((meta): TemplateMeta => ({ ...meta, owner: 'builtin' }))
  const mine = custom
    .filter(
      (template) =>
        (template.templateType === 'optimize-user' && mode === 'user') ||
        (template.templateType === 'optimize-system' && mode === 'system'),
    )
    .map(customTemplateToMeta)
  return [...builtin, ...mine]
}

/** 按模式合并内置与自定义迭代模板元数据；自定义迭代模板两类提示词通用。 */
export function iterationTemplatesForModeWithCustom(
  mode: PromptMode,
  custom: readonly CustomTemplate[],
): TemplateMeta[] {
  const builtin = iterationTemplatesForMode(mode).map((meta): TemplateMeta => ({ ...meta, owner: 'builtin' }))
  const mine = custom.filter((template) => template.templateType === 'iterate').map(customTemplateToMeta)
  return [...builtin, ...mine]
}

/** 内置评估模板元数据（三类模式各一条，按当前语言展示）。 */
export function builtinEvaluationTemplateMetas(): TemplateMeta[] {
  return EVALUATION_MODES.map((mode) => {
    const info = EVALUATION_TEMPLATE_INFO[mode]
    return {
      id: EVALUATION_TEMPLATE_IDS[mode],
      mode: 'any' as const,
      purpose: 'evaluate' as const,
      name: info.name,
      description: info.description,
      variables: [],
      owner: 'builtin' as const,
    }
  })
}

/** 评估面板可选模板：内置三条 + 自定义 evaluate 模板（跨三模式通用）。 */
export function evaluationTemplatesForCustom(custom: readonly CustomTemplate[]): TemplateMeta[] {
  const mine = custom.filter((template) => template.templateType === 'evaluate').map(customTemplateToMeta)
  return [...builtinEvaluationTemplateMetas(), ...mine]
}

/** 在全部内置元数据与给定自定义模板中按 ID 查找统一元数据。 */
export function findUnifiedTemplateMeta(id: string, custom: readonly CustomTemplate[]): TemplateMeta | undefined {
  const builtin = TEMPLATE_META.find((meta) => meta.id === id)
  if (builtin) return { ...builtin, owner: 'builtin' }
  const customMeta = custom.find((template) => template.id === id)
  return customMeta ? customTemplateToMeta(customMeta) : undefined
}

/** 当前选择是否仍是该槽位可用的模板（内置或匹配类型的自定义模板）。 */
export function isOptimizeTemplateAvailable(id: string, mode: PromptMode, custom: readonly CustomTemplate[]): boolean {
  return optimizeTemplatesForMode(mode, custom).some((meta) => meta.id === id)
}

export function isIterationTemplateAvailable(id: string, mode: PromptMode, custom: readonly CustomTemplate[]): boolean {
  return iterationTemplatesForModeWithCustom(mode, custom).some((meta) => meta.id === id)
}

export function isEvaluationTemplateAvailable(id: string, custom: readonly CustomTemplate[]): boolean {
  return evaluationTemplatesForCustom(custom).some((meta) => meta.id === id)
}

/** 切换模板时只保留新旧模板都声明的变量值，避免向服务端发送未声明变量。 */
export function retainedVariablesForTemplate(
  id: string,
  current: Record<string, string>,
  custom: readonly CustomTemplate[],
): Record<string, string> {
  const meta = findUnifiedTemplateMeta(id, custom)
  if (!meta) return {}
  const retained: Record<string, string> = {}
  for (const variable of meta.variables) {
    const existing = current[variable.name]
    if (existing !== undefined) retained[variable.name] = existing
  }
  return retained
}
