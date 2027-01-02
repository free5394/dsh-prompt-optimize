import * as z from 'zod/mini'
import { PromptError } from '../core/errors.ts'
import { ERROR_CODES } from '../shared/contract.ts'
import {
  CUSTOM_TEMPLATE_TYPES,
  TEMPLATE_MESSAGE_ROLES,
  CustomTemplateFormatError,
  validateCustomTemplateInput,
  type CustomTemplateInput,
} from '../shared/custom-templates.ts'

const variableSchema = z.strictObject({
  name: z.string(),
  defaultValue: z.string(),
})

const messageSchema = z.strictObject({
  role: z.enum(TEMPLATE_MESSAGE_ROLES),
  content: z.string(),
})

const templateInputSchema = z.strictObject({
  id: z.optional(z.string()),
  name: z.string(),
  description: z.string(),
  templateType: z.enum(CUSTOM_TEMPLATE_TYPES),
  body: z.union([z.string(), z.array(messageSchema)]),
  variables: z.array(variableSchema),
})

/**
 * 白名单 Zod 校验 + 语义校验：未知字段、非法结构、未声明占位符与运行期保留变量都在此处拒绝。
 * 所有校验失败统一收敛为 TEMPLATE_INVALID，不向客户端回显原始模板内容。
 */
export function parseTemplateInput(raw: unknown): CustomTemplateInput {
  const parsed = templateInputSchema.safeParse(raw)
  if (!parsed.success) throw new PromptError(ERROR_CODES.templateInvalid, 400)
  try {
    return validateCustomTemplateInput(parsed.data)
  } catch (error) {
    if (error instanceof CustomTemplateFormatError) {
      throw new PromptError(ERROR_CODES.templateInvalid, 400)
    }
    throw error
  }
}

/** 解析单条 JSON 导入文本；非法 JSON 或未知字段均以 TEMPLATE_INVALID 拒绝。 */
export function parseTemplateImportJson(json: unknown): CustomTemplateInput {
  if (typeof json !== 'string' || json.trim().length === 0) {
    throw new PromptError(ERROR_CODES.templateInvalid, 400)
  }
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new PromptError(ERROR_CODES.templateInvalid, 400)
  }
  return parseTemplateInput(raw)
}
