import { randomUUID } from 'node:crypto'
import { PromptError } from '../core/errors.ts'
import { ERROR_CODES, TEMPLATE_IDS, type TemplateId } from '../shared/contract.ts'
import {
  EVALUATION_MODES,
  EVALUATION_TEMPLATE_IDS,
  EVALUATION_TEMPLATE_INFO,
  type EvaluationMode,
} from '../shared/evaluation.ts'
import {
  CUSTOM_TEMPLATE_ID_PATTERN,
  CUSTOM_TEMPLATE_LIMITS,
  customTemplateExportJson,
  isBuiltinTemplateId,
  sortCustomTemplates,
  type CustomTemplate,
  type CustomTemplateBody,
  type CustomTemplateType,
} from '../shared/custom-templates.ts'
import { findTemplateMeta, localize, type LocalizedText } from '../shared/template-meta.ts'
import { parseTemplateImportJson, parseTemplateInput } from './template-validation.ts'
import { evaluationReviewerText } from './evaluation-templates.ts'
import { findTemplate } from './templates.ts'
import type { HistoryService } from './history.ts'

type BuiltinCloneSource =
  | {
      kind: 'standard'
      templateType: CustomTemplateType
      name: LocalizedText
      description: LocalizedText
      body: LocalizedText
    }
  | { kind: 'evaluate'; mode: EvaluationMode }

const LIBRARY_BUILTIN_IDS = TEMPLATE_IDS.filter((id) => id !== 'builtin-rewrite-from-evaluation')

function resolveLanguage(raw: unknown): 'zh' | 'en' {
  return raw === 'en' ? 'en' : 'zh'
}

function now(): number {
  return Date.now()
}

function requireObject(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new PromptError(ERROR_CODES.templateInvalid, 400)
  }
  return raw as Record<string, unknown>
}

function requireCustomId(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 64 || !CUSTOM_TEMPLATE_ID_PATTERN.test(raw)) {
    throw new PromptError(ERROR_CODES.templateInvalid, 400)
  }
  if (isBuiltinTemplateId(raw)) throw new PromptError(ERROR_CODES.templateBuiltinReadonly, 403)
  return raw
}

const COPY_SUFFIX: Record<'zh' | 'en', string> = { zh: '（副本）', en: ' (copy)' }

/** 模板库服务：内置模板只读，自定义模板统一持久化到 storageDomain 的 templates 表。 */
export class TemplateLibrary {
  private readonly history: HistoryService

  constructor(history: HistoryService) {
    this.history = history
  }

  async list(): Promise<CustomTemplate[]> {
    return sortCustomTemplates(await this.history.listTemplates())
  }

  /** 新建或更新自定义模板；内置模板 ID 一律拒绝，更新保留 createdAt 并刷新 updatedAt。 */
  async save(payload: unknown): Promise<{ template: CustomTemplate; templates: CustomTemplate[] }> {
    const root = requireObject(payload)
    const rawInput = 'template' in root ? root.template : payload
    const input = parseTemplateInput(rawInput)
    const existing = await this.history.listTemplates()
    const timestamp = now()
    let record: CustomTemplate
    if (input.id !== undefined) {
      if (isBuiltinTemplateId(input.id)) throw new PromptError(ERROR_CODES.templateBuiltinReadonly, 403)
      const previous = existing.find((item) => item.id === input.id)
      record = previous
        ? { ...input, id: previous.id, createdAt: previous.createdAt, updatedAt: timestamp }
        : { ...input, id: input.id, createdAt: timestamp, updatedAt: timestamp }
    } else {
      record = {
        ...input,
        id: this.generateId(input.templateType, existing),
        createdAt: timestamp,
        updatedAt: timestamp,
      }
    }
    await this.history.saveTemplate(record)
    return { template: record, templates: await this.list() }
  }

  /** 删除自定义模板；内置模板拒绝，缺失记录按幂等成功处理。 */
  async remove(payload: unknown): Promise<{ templates: CustomTemplate[] }> {
    const root = requireObject(payload)
    const id = requireCustomId(root.id)
    await this.history.deleteTemplate(id)
    return { templates: await this.list() }
  }

  /** 复制内置或自定义模板为新的自定义模板；名称自动追加「副本」并消歧。 */
  async clone(payload: unknown): Promise<{ template: CustomTemplate; templates: CustomTemplate[] }> {
    const root = requireObject(payload)
    const sourceId = typeof root.id === 'string' && root.id.length > 0 ? root.id : ''
    if (sourceId.length === 0) throw new PromptError(ERROR_CODES.templateInvalid, 400)
    const language = resolveLanguage(root.language)
    const existing = await this.history.listTemplates()
    const timestamp = now()
    const sourceCustom = existing.find((item) => item.id === sourceId)
    let draft: Omit<CustomTemplate, 'id' | 'createdAt' | 'updatedAt'>
    if (sourceCustom) {
      draft = {
        name: this.uniqueName(`${sourceCustom.name}${COPY_SUFFIX[language]}`, existing, ''),
        description: sourceCustom.description,
        templateType: sourceCustom.templateType,
        body: cloneBody(sourceCustom.body),
        variables: sourceCustom.variables.map((variable) => ({ ...variable })),
      }
    } else {
      const builtin = this.resolveBuiltinCloneSource(sourceId)
      if (builtin.kind === 'evaluate') {
        const info = EVALUATION_TEMPLATE_INFO[builtin.mode]
        draft = {
          name: this.uniqueName(`${localize(info.name, language)}${COPY_SUFFIX[language]}`, existing, ''),
          description: localize(info.description, language),
          templateType: 'evaluate',
          body: evaluationReviewerText(builtin.mode, language),
          variables: [],
        }
      } else {
        const meta = findTemplateMeta(sourceId)
        const variables =
          meta && (builtin.templateType === 'optimize-user' || builtin.templateType === 'optimize-system')
            ? meta.variables.map((variable) => ({ name: variable.name, defaultValue: variable.defaultValue[language] }))
            : []
        draft = {
          name: this.uniqueName(`${localize(builtin.name, language)}${COPY_SUFFIX[language]}`, existing, ''),
          description: localize(builtin.description, language),
          templateType: builtin.templateType,
          body: builtin.body[language],
          variables,
        }
      }
    }
    const record: CustomTemplate = {
      ...draft,
      id: this.generateId(draft.templateType, existing),
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await this.history.saveTemplate(record)
    return { template: record, templates: await this.list() }
  }

  /** 导入单条标准 JSON；含内置 ID 明确拒绝，与现有自定义 ID/名称冲突时派生新 ID 与区分名称。 */
  async importJson(payload: unknown): Promise<{ template: CustomTemplate; templates: CustomTemplate[] }> {
    const root = requireObject(payload)
    const input = parseTemplateImportJson(root.json)
    if (input.id !== undefined && isBuiltinTemplateId(input.id)) {
      throw new PromptError(ERROR_CODES.templateBuiltinReadonly, 403)
    }
    const existing = await this.history.listTemplates()
    const timestamp = now()
    let id: string
    let idCollision = false
    if (input.id !== undefined && existing.some((item) => item.id === input.id)) {
      id = this.deriveId(input.id, existing)
      idCollision = true
    } else {
      id = input.id ?? this.generateId(input.templateType, existing)
    }
    const name = this.uniqueName(input.name, existing, idCollision ? COPY_SUFFIX[resolveLanguage(root.language)] : '')
    const record: CustomTemplate = {
      ...input,
      id,
      name,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await this.history.saveTemplate(record)
    return { template: record, templates: await this.list() }
  }

  /**
   * 导出单条标准 JSON：自定义模板导出原记录；模板库内的内置模板按当前语言导出标准 JSON（含内置 ID），
   * 再次导入时会按内置只读策略被明确拒绝，便于用户验证与迁移。
   */
  async exportJson(payload: unknown): Promise<{ json: string }> {
    const root = requireObject(payload)
    const id = typeof root.id === 'string' && root.id.length > 0 ? root.id : ''
    if (id.length === 0) throw new PromptError(ERROR_CODES.templateInvalid, 400)
    if (isBuiltinTemplateId(id)) {
      const language = resolveLanguage(root.language)
      const source = this.resolveBuiltinCloneSource(id)
      const draft =
        source.kind === 'evaluate'
          ? {
              name: localize(EVALUATION_TEMPLATE_INFO[source.mode].name, language),
              description: localize(EVALUATION_TEMPLATE_INFO[source.mode].description, language),
              templateType: 'evaluate' as const,
              body: evaluationReviewerText(source.mode, language),
              variables: [],
            }
          : {
              name: localize(source.name, language),
              description: localize(source.description, language),
              templateType: source.templateType,
              body: source.body[language],
              variables:
                source.templateType === 'optimize-user' || source.templateType === 'optimize-system'
                  ? (findTemplateMeta(id)?.variables ?? []).map((variable) => ({
                      name: variable.name,
                      defaultValue: variable.defaultValue[language],
                    }))
                  : [],
            }
      return {
        json: customTemplateExportJson({ ...draft, id, createdAt: 0, updatedAt: 0 }),
      }
    }
    const record = await this.history.getTemplate(id)
    if (!record) throw new PromptError(ERROR_CODES.templateNotFound, 404)
    return { json: customTemplateExportJson(record) }
  }

  private resolveBuiltinCloneSource(id: string): BuiltinCloneSource {
    if (id === 'builtin-rewrite-from-evaluation') throw new PromptError(ERROR_CODES.templateInvalid, 400)
    for (const mode of EVALUATION_MODES) {
      if (id === EVALUATION_TEMPLATE_IDS[mode]) return { kind: 'evaluate', mode }
    }
    const meta = findTemplateMeta(id)
    if (!meta) throw new PromptError(ERROR_CODES.templateNotFound, 404)
    if (meta.purpose === 'iterate') {
      return {
        kind: 'standard',
        templateType: 'iterate',
        name: meta.name,
        description: meta.description,
        body: builtinBody(id),
      }
    }
    if (meta.purpose === 'optimize') {
      return {
        kind: 'standard',
        templateType: meta.mode === 'system' ? 'optimize-system' : 'optimize-user',
        name: meta.name,
        description: meta.description,
        body: builtinBody(id),
      }
    }
    throw new PromptError(ERROR_CODES.templateInvalid, 400)
  }

  private uniqueName(base: string, existing: readonly CustomTemplate[], extraSuffix: string): string {
    const names = new Set<string>()
    for (const item of existing) names.add(item.name)
    for (const id of LIBRARY_BUILTIN_IDS) {
      const meta = findTemplateMeta(id)
      if (meta) {
        names.add(meta.name.zh)
        names.add(meta.name.en)
      }
    }
    for (const mode of EVALUATION_MODES) {
      names.add(EVALUATION_TEMPLATE_INFO[mode].name.zh)
      names.add(EVALUATION_TEMPLATE_INFO[mode].name.en)
    }
    const initial = extraSuffix ? `${base}${extraSuffix}` : base
    if (!names.has(initial)) return initial
    let counter = 2
    while (names.has(`${initial} (${counter})`)) counter += 1
    return `${initial} (${counter})`
  }

  private deriveId(base: string, existing: readonly CustomTemplate[]): string {
    const ids = new Set(existing.map((item) => item.id))
    let counter = 2
    for (;;) {
      const suffix = `-${counter}`
      const candidate = `${base.slice(0, CUSTOM_TEMPLATE_LIMITS.maxIdChars - suffix.length)}${suffix}`
      if (!ids.has(candidate) && !isBuiltinTemplateId(candidate)) return candidate
      counter += 1
    }
  }

  private generateId(templateType: CustomTemplateType, existing: readonly CustomTemplate[]): string {
    const ids = new Set(existing.map((item) => item.id))
    let id: string
    do {
      id = `custom-${templateType}-${randomUUID().slice(0, 8)}`
    } while (ids.has(id) || isBuiltinTemplateId(id))
    return id
  }
}

function builtinBody(id: TemplateId | string): LocalizedText {
  const template = findTemplate(id)
  if (!template) throw new PromptError(ERROR_CODES.templateNotFound, 404)
  return template.body
}

function cloneBody(body: CustomTemplateBody): CustomTemplateBody {
  return typeof body === 'string' ? body : body.map((message) => ({ ...message }))
}
