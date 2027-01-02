import {
  CONFIG_DEFAULTS,
  ERROR_CODES,
  resolveMaxInputChars,
  RPC_CHANNEL,
  RPC_ENDPOINT_CATALOG,
  RPC_ENDPOINT_CONFIG_UPDATE,
  RPC_ENDPOINT_EVALUATE,
  RPC_ENDPOINT_HISTORY_CLEAR,
  RPC_ENDPOINT_HISTORY_DELETE,
  RPC_ENDPOINT_HISTORY_LIST,
  RPC_ENDPOINT_HISTORY_SAVE,
  RPC_ENDPOINT_TEMPLATES_SAVE,
  RPC_ENDPOINT_TEMPLATES_DELETE,
  RPC_ENDPOINT_TEMPLATES_CLONE,
  RPC_ENDPOINT_TEMPLATES_IMPORT,
  RPC_ENDPOINT_TEMPLATES_EXPORT,
  STREAM_CLIENT_URL,
  COMPARE_STREAM_CLIENT_URL,
  type CatalogModel,
  type CatalogReasoningEffort,
  type CatalogResponse,
  type ErrorResponse,
  type ModelSelection,
  type PromptErrorCode,
  type PromptMode,
  type RewriteEvaluationContext,
  type PluginConfig,
  type PromptStreamRequest,
  type StreamEvent,
  type CompareSideSelection,
  type CompareStreamEvent,
  type CompareTestRequest,
} from '../shared/contract.ts'
import {
  chainRecordSchema,
  evaluationRecordSchema,
  type EvaluationRecord,
  type HistorySnapshot,
} from '../shared/history.ts'
import type { EvaluatePromptPayload, EvaluatePromptResult } from '../shared/evaluation.ts'
import { resolveDefaultTemplateId } from '../shared/template-meta.ts'
import {
  parseCustomTemplateList,
  parseCustomTemplateRecord,
  type CustomTemplate,
  type CustomTemplateInput,
} from '../shared/custom-templates.ts'
import type { WorkbenchState } from '../core/state/workbench.ts'
import type { VersionChain } from '../core/state/versions.ts'
import type { Translate } from './locales.ts'
import { readCompareSseStream, readSseStream } from './sse.ts'

export type ClientApiErrorKind = 'connectionUnavailable' | 'rpcError' | 'invalidPayload'

/** 结构化客户端 API 错误：只携带脱敏 kind 与可选错误码，由界面按当前语言格式化。 */
export class ClientApiError extends Error {
  readonly kind: ClientApiErrorKind
  readonly code?: string

  constructor(kind: ClientApiErrorKind, code?: string) {
    super(code ? `${kind}:${code}` : kind)
    this.name = 'ClientApiError'
    this.kind = kind
    if (code) this.code = code
  }
}

/** 按当前语言把客户端 API 错误格式化为用户可读提示；普通错误退回 message。 */
export function formatClientApiError(error: unknown, t: Translate): string {
  if (error instanceof ClientApiError) {
    if (error.kind === 'connectionUnavailable') return t('apiErrorConnectionUnavailable')
    if (error.kind === 'rpcError') return t('apiErrorRpc', { code: error.code ?? 'unknown' })
    return t('apiErrorInvalidPayload')
  }
  if (error instanceof Error && error.message.trim().length > 0) return error.message.trim()
  return t('errorInternal')
}

export type RpcCallResult = { ok: true; value: unknown } | { ok: false; error?: { code?: string; message?: string } }

export type RpcConnection = {
  rpc?: {
    call(channel: string, endpoint: string, payload?: unknown, signal?: AbortSignal): Promise<RpcCallResult>
  }
}

export type LocaleSnapshotLike = { active?: string; revision?: number }

export type LocaleSource = {
  getLocale?(): LocaleSnapshotLike | undefined
  getSnapshot?(): LocaleSnapshotLike | undefined
  subscribe?(listener: () => void): () => void
}

const ERROR_CODE_VALUES = new Set<string>(Object.values(ERROR_CODES))
const PROMPT_MODES = new Set<string>(['user', 'system'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function parseSelection(value: unknown): ModelSelection | null {
  if (!isRecord(value)) return null
  const provider = readString(value.provider)
  const model = readString(value.model)
  if (provider === null || model === null) return null
  const reasoningEffort = typeof value.reasoningEffort === 'string' ? value.reasoningEffort : undefined
  return reasoningEffort === undefined ? { provider, model } : { provider, model, reasoningEffort }
}

function parseModel(value: unknown): CatalogModel | null {
  if (!isRecord(value)) return null
  const provider = readString(value.provider)
  const model = readString(value.model)
  const name = readString(value.name)
  if (provider === null || model === null || name === null) return null
  const providerName =
    typeof value.providerName === 'string' && value.providerName.length > 0 ? value.providerName : provider
  const description = typeof value.description === 'string' ? value.description : undefined
  const item: CatalogModel =
    description === undefined
      ? { provider, providerName, model, name }
      : { provider, providerName, model, name, description }
  const reasoning = parseModelReasoning(value.reasoning)
  if (reasoning) item.reasoning = reasoning
  return item
}

/** 宿主推理元数据不可信，坏条目整块丢弃，避免菜单出现不可选等级。 */
function parseModelReasoning(value: unknown): CatalogModel['reasoning'] {
  if (!isRecord(value) || !Array.isArray(value.efforts)) return undefined
  const efforts: CatalogReasoningEffort[] = []
  for (const entry of value.efforts) {
    if (!isRecord(entry)) continue
    const id = readString(entry.id)
    if (id === null) continue
    const effort: CatalogReasoningEffort = {
      id,
      name: typeof entry.name === 'string' && entry.name.length > 0 ? entry.name : id,
    }
    if (typeof entry.description === 'string' && entry.description.length > 0) effort.description = entry.description
    efforts.push(effort)
  }
  if (efforts.length === 0) return undefined
  const defaultEffort = readString(value.defaultEffort)
  return defaultEffort !== null && efforts.some((effort) => effort.id === defaultEffort)
    ? { efforts, defaultEffort }
    : { efforts }
}

/** 把宿主 RPC 返回值收敛成可信的目录结构；任何畸形字段都回退到安全默认。 */
export function parseCatalog(value: unknown): CatalogResponse | null {
  if (!isRecord(value)) return null
  const defaultMode: PromptMode =
    typeof value.defaultMode === 'string' && PROMPT_MODES.has(value.defaultMode)
      ? (value.defaultMode as PromptMode)
      : CONFIG_DEFAULTS.defaultMode
  const defaultTemplateId = resolveDefaultTemplateId(defaultMode, value.defaultTemplateId)
  const maxInputChars = resolveMaxInputChars(value.maxInputChars)
  const models: CatalogModel[] = []
  if (Array.isArray(value.models)) {
    for (const entry of value.models) {
      const model = parseModel(entry)
      if (model) models.push(model)
    }
  }
  const defaultSelection = parseSelection(value.defaultSelection)
  const persistHistory =
    typeof value.persistHistory === 'boolean' ? value.persistHistory : CONFIG_DEFAULTS.persistHistory
  const templates = parseCustomTemplateList(value.templates)
  return { defaultSelection, models, maxInputChars, defaultMode, defaultTemplateId, persistHistory, templates }
}

function rpcErrorCode(result: { error?: { code?: string; message?: string } }, fallback: string): string {
  const code = result.error?.code
  return typeof code === 'string' && /^[a-z0-9/_-]+$/i.test(code) ? code : fallback
}

/** 校验宿主返回的历史快照；坏记录整条跳过，不让单条畸形数据拖垮历史页。 */
export function parseHistorySnapshot(value: unknown): HistorySnapshot | null {
  if (!isRecord(value) || !Array.isArray(value.chains) || !Array.isArray(value.evaluations)) return null
  const chains: VersionChain[] = []
  for (const entry of value.chains) {
    const parsed = chainRecordSchema.safeParse(entry)
    if (parsed.success) chains.push(parsed.data)
  }
  const evaluations: EvaluationRecord[] = []
  for (const entry of value.evaluations) {
    const parsed = evaluationRecordSchema.safeParse(entry)
    if (parsed.success) evaluations.push(parsed.data)
  }
  const skippedCorrupted =
    typeof value.skippedCorrupted === 'number' &&
    Number.isInteger(value.skippedCorrupted) &&
    value.skippedCorrupted >= 0
      ? value.skippedCorrupted
      : 0
  return { chains, evaluations, skippedCorrupted }
}

/** 读取历史版本链与评估摘要；宿主不可用时抛出脱敏错误码。 */
export async function loadHistory(
  connection: RpcConnection | undefined,
  signal?: AbortSignal,
): Promise<HistorySnapshot> {
  const call = connection?.rpc?.call
  if (!call) throw new ClientApiError('connectionUnavailable')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_HISTORY_LIST, null, signal)
  if (!result.ok) throw new ClientApiError('rpcError', rpcErrorCode(result, 'prompt-studio/history-failed'))
  const snapshot = parseHistorySnapshot(result.value)
  if (!snapshot) throw new ClientApiError('invalidPayload')
  return snapshot
}

/** 保存版本链并返回宿主落库后的记录。 */
export async function saveHistoryChain(
  connection: RpcConnection | undefined,
  chain: VersionChain,
): Promise<VersionChain> {
  const call = connection?.rpc?.call
  if (!call) throw new ClientApiError('connectionUnavailable')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_HISTORY_SAVE, { chain })
  if (!result.ok) throw new ClientApiError('rpcError', rpcErrorCode(result, 'prompt-studio/history-failed'))
  const parsed = chainRecordSchema.safeParse(isRecord(result.value) ? result.value.chain : result.value)
  if (!parsed.success) throw new ClientApiError('invalidPayload')
  return parsed.data
}

/** 删除单条历史版本链（宿主同时清理其关联评估）。 */
export async function deleteHistoryChain(connection: RpcConnection | undefined, id: string): Promise<void> {
  const call = connection?.rpc?.call
  if (!call) throw new ClientApiError('connectionUnavailable')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_HISTORY_DELETE, { id })
  if (!result.ok) throw new ClientApiError('rpcError', rpcErrorCode(result, 'prompt-studio/history-failed'))
}

/** 清空全部历史记录。 */
export async function clearHistory(connection: RpcConnection | undefined): Promise<void> {
  const call = connection?.rpc?.call
  if (!call) throw new ClientApiError('connectionUnavailable')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_HISTORY_CLEAR, null)
  if (!result.ok) throw new ClientApiError('rpcError', rpcErrorCode(result, 'prompt-studio/history-failed'))
}

/**
 * 发起一次评估：把用户填写的裁判模型覆写与目标文本交给宿主评估 RPC。
 * 返回的评估记录经 schema 校验后才交给界面，避免畸形载荷污染报告。
 */
export async function evaluatePrompt(
  connection: RpcConnection | undefined,
  payload: EvaluatePromptPayload,
  signal?: AbortSignal,
): Promise<EvaluatePromptResult> {
  const call = connection?.rpc?.call
  if (!call) throw new ClientApiError('connectionUnavailable')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_EVALUATE, payload, signal)
  if (!result.ok) throw new ClientApiError('rpcError', rpcErrorCode(result, 'prompt-studio/evaluate-failed'))
  if (!isRecord(result.value)) throw new ClientApiError('invalidPayload')
  const parsed = evaluationRecordSchema.safeParse(result.value.evaluation)
  if (!parsed.success) throw new ClientApiError('invalidPayload')
  const retryCount =
    typeof result.value.retryCount === 'number' &&
    Number.isInteger(result.value.retryCount) &&
    result.value.retryCount >= 0
      ? result.value.retryCount
      : 0
  return {
    evaluation: parsed.data,
    retryCount,
    persisted: result.value.persisted === true,
  }
}

/** 可经设置界面写回的四项运行配置（与 catalog 返回的同名）。 */
export type RuntimeConfigPatch = Partial<PluginConfig>

export type RuntimeConfig = Pick<
  CatalogResponse,
  'defaultMode' | 'defaultTemplateId' | 'maxInputChars' | 'persistHistory'
>

/** 把局部配置补丁经宿主 configEditor 写回并返回生效后的完整配置。 */
export async function updateConfig(
  connection: RpcConnection | undefined,
  patch: RuntimeConfigPatch,
): Promise<RuntimeConfig> {
  const call = connection?.rpc?.call
  if (!call) throw new ClientApiError('connectionUnavailable')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_CONFIG_UPDATE, patch)
  if (!result.ok) throw new ClientApiError('rpcError', rpcErrorCode(result, 'prompt-studio/config-failed'))
  const config = isRecord(result.value) && isRecord(result.value.config) ? result.value.config : null
  if (!config) throw new ClientApiError('invalidPayload')
  const mode = config.defaultMode === 'system' ? 'system' : 'user'
  return {
    defaultMode: mode,
    defaultTemplateId: resolveDefaultTemplateId(mode, config.defaultTemplateId),
    maxInputChars: resolveMaxInputChars(config.maxInputChars),
    persistHistory: typeof config.persistHistory === 'boolean' ? config.persistHistory : CONFIG_DEFAULTS.persistHistory,
  }
}

/** 解析模板写操作的统一返回体；坏载荷直接拒绝，避免界面渲染未校验的模板。 */
function parseTemplateMutation(result: { value?: unknown }): { template: CustomTemplate; templates: CustomTemplate[] } {
  if (!isRecord(result.value)) throw new ClientApiError('invalidPayload')
  let template: CustomTemplate
  try {
    template = parseCustomTemplateRecord(result.value.template)
  } catch {
    throw new ClientApiError('invalidPayload')
  }
  const templates = parseCustomTemplateList(result.value.templates)
  return { template, templates }
}

function parseTemplatesOnly(result: { value?: unknown }): CustomTemplate[] {
  if (!isRecord(result.value)) throw new ClientApiError('invalidPayload')
  return parseCustomTemplateList(result.value.templates)
}

/** 新建或更新一条自定义模板；服务端执行白名单与语义校验后持久化。 */
export async function saveCustomTemplate(
  connection: RpcConnection | undefined,
  template: CustomTemplateInput,
): Promise<{ template: CustomTemplate; templates: CustomTemplate[] }> {
  const call = connection?.rpc?.call
  if (!call) throw new ClientApiError('connectionUnavailable')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_TEMPLATES_SAVE, { template })
  if (!result.ok) throw new ClientApiError('rpcError', rpcErrorCode(result, 'prompt-studio/template-failed'))
  return parseTemplateMutation(result)
}

/** 删除一条自定义模板；内置模板由服务端拒绝。 */
export async function deleteCustomTemplate(
  connection: RpcConnection | undefined,
  id: string,
): Promise<CustomTemplate[]> {
  const call = connection?.rpc?.call
  if (!call) throw new ClientApiError('connectionUnavailable')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_TEMPLATES_DELETE, { id })
  if (!result.ok) throw new ClientApiError('rpcError', rpcErrorCode(result, 'prompt-studio/template-failed'))
  return parseTemplatesOnly(result)
}

/** 复制内置或自定义模板为新的自定义模板。 */
export async function cloneCustomTemplate(
  connection: RpcConnection | undefined,
  id: string,
  language: 'zh' | 'en',
): Promise<{ template: CustomTemplate; templates: CustomTemplate[] }> {
  const call = connection?.rpc?.call
  if (!call) throw new ClientApiError('connectionUnavailable')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_TEMPLATES_CLONE, { id, language })
  if (!result.ok) throw new ClientApiError('rpcError', rpcErrorCode(result, 'prompt-studio/template-failed'))
  return parseTemplateMutation(result)
}

/** 导入单条标准模板 JSON；含内置 ID 拒绝，自定义 ID 冲突自动派生新 ID。 */
export async function importCustomTemplate(
  connection: RpcConnection | undefined,
  json: string,
  language: 'zh' | 'en',
): Promise<{ template: CustomTemplate; templates: CustomTemplate[] }> {
  const call = connection?.rpc?.call
  if (!call) throw new ClientApiError('connectionUnavailable')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_TEMPLATES_IMPORT, { json, language })
  if (!result.ok) throw new ClientApiError('rpcError', rpcErrorCode(result, 'prompt-studio/template-failed'))
  return parseTemplateMutation(result)
}

/** 导出单条自定义模板为标准 JSON 文本。 */
export async function exportCustomTemplate(
  connection: RpcConnection | undefined,
  id: string,
  language: 'zh' | 'en' = 'zh',
): Promise<string> {
  const call = connection?.rpc?.call
  if (!call) throw new ClientApiError('connectionUnavailable')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_TEMPLATES_EXPORT, { id, language })
  if (!result.ok) throw new ClientApiError('rpcError', rpcErrorCode(result, 'prompt-studio/template-failed'))
  if (!isRecord(result.value) || typeof result.value.json !== 'string') throw new ClientApiError('invalidPayload')
  return result.value.json
}

/** 通过宿主连接层读取模型目录；失败时抛出脱敏结构化错误，由界面按语言格式化。 */
export async function loadCatalog(
  connection: RpcConnection | undefined,
  signal?: AbortSignal,
): Promise<CatalogResponse> {
  const call = connection?.rpc?.call
  if (!call) throw new ClientApiError('connectionUnavailable')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_CATALOG, null, signal)
  if (!result.ok) throw new ClientApiError('rpcError', rpcErrorCode(result, 'prompt-studio/catalog-failed'))
  const catalog = parseCatalog(result.value)
  if (!catalog) throw new ClientApiError('invalidPayload')
  return catalog
}

/** 定向迭代时覆盖的请求字段：以当前版本生效文本为 input，附带本轮 feedback。 */
export type StreamRequestOverrides = {
  mode?: PromptMode
  templateId?: string
  input?: string
  feedback?: string
  rewriteContext?: RewriteEvaluationContext
}

/**
 * 只发送用户真正填写的模板变量；留空字段交给服务端使用默认值。
 * 定向迭代（提供 feedback）时不带优化模板变量与 focusBrief，只发当前生效文本与反馈。
 */
export function buildStreamRequest(
  state: WorkbenchState,
  language: 'zh' | 'en',
  overrides?: StreamRequestOverrides,
): PromptStreamRequest {
  const request: PromptStreamRequest = {
    language,
    mode: overrides?.mode ?? state.mode,
    templateId: overrides?.templateId ?? state.templateId,
    input: overrides?.input ?? state.input,
  }
  if (overrides?.feedback !== undefined) {
    request.feedback = overrides.feedback
  } else if (overrides?.rewriteContext !== undefined) {
    // 评估驱动重写只发送当前生效文本与评估上下文，不带优化模板变量与 focusBrief。
    request.rewriteContext = overrides.rewriteContext
  } else {
    const variables: Record<string, string> = {}
    for (const [name, value] of Object.entries(state.variables)) {
      const trimmed = value.trim()
      if (trimmed.length > 0) variables[name] = trimmed
    }
    request.variables = variables
    if (state.focusBrief.trim().length > 0) request.focusBrief = state.focusBrief
  }
  if (state.provider.length > 0 && state.model.length > 0) {
    request.provider = state.provider
    request.model = state.model
    // 显式选择「模型默认」时发送 null，防止服务端回填宿主默认推理强度。
    request.reasoningEffort = state.reasoningEffort ?? null
  }
  return request
}

export type StreamOutcome = { status: 'done' } | { status: 'stopped' } | { status: 'error'; code: PromptErrorCode }

export type StreamOptions = {
  signal: AbortSignal
  onEvent: (event: StreamEvent) => void
  fetchImpl?: typeof fetch
}

function readErrorCode(value: unknown): PromptErrorCode | null {
  if (isRecord(value) && isRecord(value.error)) {
    const code = value.error.code
    if (typeof code === 'string' && ERROR_CODE_VALUES.has(code)) return code as PromptErrorCode
  }
  return null
}

type StreamPostResult = { ok: true; body: ReadableStream<Uint8Array> } | { ok: false; outcome: StreamOutcome }

/** 两个 SSE 流路由共用的 POST 与错误收敛：非 2xx 优先读稳定错误码，413 兜底载荷过大。 */
async function postSseRequest(
  url: string,
  request: unknown,
  options: { signal: AbortSignal; fetchImpl?: typeof fetch },
): Promise<StreamPostResult> {
  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined)
  if (!fetchImpl) return { ok: false, outcome: { status: 'error', code: ERROR_CODES.internalError } }
  let response: Response
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify(request),
      signal: options.signal,
    })
  } catch {
    return {
      ok: false,
      outcome: options.signal.aborted ? { status: 'stopped' } : { status: 'error', code: ERROR_CODES.internalError },
    }
  }
  if (!response.ok) {
    let code: PromptErrorCode | null = null
    try {
      code = readErrorCode((await response.json()) as ErrorResponse)
    } catch {
      // 非 JSON 错误体忽略，避免把宿主原始文本带到界面。
    }
    return {
      ok: false,
      outcome: {
        status: 'error',
        code: code ?? (response.status === 413 ? ERROR_CODES.payloadTooLarge : ERROR_CODES.internalError),
      },
    }
  }
  if (!response.body) return { ok: false, outcome: { status: 'error', code: ERROR_CODES.internalError } }
  return { ok: true, body: response.body }
}

/** 调用宿主 SSE 路由并逐帧回传稳定事件；中止与网络失败都收敛成结果状态。 */
export async function runPromptStream(request: PromptStreamRequest, options: StreamOptions): Promise<StreamOutcome> {
  const posted = await postSseRequest(STREAM_CLIENT_URL, request, options)
  if (!posted.ok) return posted.outcome
  let outcome: StreamOutcome = { status: 'error', code: ERROR_CODES.internalError }
  try {
    await readSseStream(posted.body, (event) => {
      options.onEvent(event)
      if (event.type === 'done') outcome = { status: event.stopped ? 'stopped' : 'done' }
      else if (event.type === 'error') outcome = { status: 'error', code: event.code }
    })
  } catch {
    return options.signal.aborted ? { status: 'stopped' } : { status: 'error', code: ERROR_CODES.internalError }
  }
  return outcome
}

/** 复制正文；无剪贴板权限或写入失败时返回 false，由界面给出可读提示。 */
export async function copyText(
  text: string,
  clipboard?: { writeText(value: string): Promise<void> },
): Promise<boolean> {
  const target = clipboard ?? (typeof navigator !== 'undefined' ? navigator.clipboard : undefined)
  if (!target) return false
  try {
    await target.writeText(text)
    return true
  } catch {
    return false
  }
}

export type CompareStreamRequestInput = {
  language: 'zh' | 'en'
  testInput: string
  originalPrompt: string
  currentPrompt: string
  variables?: Record<string, string>
  left?: CompareSideSelection
  right?: CompareSideSelection
  rightOverride?: boolean
}

/** 组装双栏实测请求：只发送非空变量与显式指定的两侧模型覆写。 */
export function buildCompareRequest(input: CompareStreamRequestInput): CompareTestRequest {
  const request: CompareTestRequest = {
    language: input.language,
    testInput: input.testInput,
    originalPrompt: input.originalPrompt,
    currentPrompt: input.currentPrompt,
  }
  if (input.variables && Object.keys(input.variables).length > 0) request.variables = input.variables
  if (input.left) request.left = input.left
  if (input.rightOverride && input.right) {
    request.rightOverride = true
    request.right = input.right
  }
  return request
}

export type CompareStreamOptions = {
  signal: AbortSignal
  onEvent: (event: CompareStreamEvent) => void
  fetchImpl?: typeof fetch
}

/** 调用双栏实测 SSE 路由并逐帧回传事件；中止与网络失败收敛成结果状态。 */
export async function runCompareStream(
  request: CompareTestRequest,
  options: CompareStreamOptions,
): Promise<StreamOutcome> {
  const posted = await postSseRequest(COMPARE_STREAM_CLIENT_URL, request, options)
  if (!posted.ok) return posted.outcome
  let outcome: StreamOutcome = { status: 'error', code: ERROR_CODES.internalError }
  const doneSides = new Set<'original' | 'current'>()
  let anyStopped = false
  let hasError = false
  try {
    await readCompareSseStream(posted.body, (event) => {
      options.onEvent(event)
      if (event.type === 'done') {
        anyStopped ||= event.stopped
        doneSides.add(event.side)
        if (doneSides.size >= 2 && !hasError) outcome = { status: anyStopped ? 'stopped' : 'done' }
      } else if (event.type === 'error') {
        hasError = true
        outcome = { status: 'error', code: event.code }
      }
    })
  } catch {
    return options.signal.aborted ? { status: 'stopped' } : { status: 'error', code: ERROR_CODES.internalError }
  }
  return outcome
}
