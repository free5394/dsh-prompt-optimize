import {
  CONFIG_DEFAULTS,
  DEFAULT_TEMPLATE_BY_MODE,
  ERROR_CODES,
  RPC_CHANNEL,
  RPC_ENDPOINT_CATALOG,
  STREAM_CLIENT_URL,
  type CatalogModel,
  type CatalogResponse,
  type ErrorResponse,
  type ModelSelection,
  type PromptErrorCode,
  type PromptMode,
  type PromptStreamRequest,
  type StreamEvent,
  type TemplateId,
} from '../shared/contract.ts'
import { findTemplateMeta } from '../shared/template-meta.ts'
import type { WorkbenchState } from '../core/state/workbench.ts'
import { readSseStream } from './sse.ts'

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
const MAX_INPUT_FLOOR = 100
const MAX_INPUT_CEILING = 200_000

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
  return description === undefined
    ? { provider, providerName, model, name }
    : { provider, providerName, model, name, description }
}

/** 把宿主 RPC 返回值收敛成可信的目录结构；任何畸形字段都回退到安全默认。 */
export function parseCatalog(value: unknown): CatalogResponse | null {
  if (!isRecord(value)) return null
  const defaultMode: PromptMode =
    typeof value.defaultMode === 'string' && PROMPT_MODES.has(value.defaultMode)
      ? (value.defaultMode as PromptMode)
      : CONFIG_DEFAULTS.defaultMode
  const candidateMeta =
    typeof value.defaultTemplateId === 'string' ? findTemplateMeta(value.defaultTemplateId) : undefined
  const defaultTemplateId: TemplateId =
    candidateMeta && candidateMeta.mode === defaultMode ? candidateMeta.id : DEFAULT_TEMPLATE_BY_MODE[defaultMode]
  const maxInputChars =
    typeof value.maxInputChars === 'number' &&
    Number.isInteger(value.maxInputChars) &&
    value.maxInputChars >= MAX_INPUT_FLOOR &&
    value.maxInputChars <= MAX_INPUT_CEILING
      ? value.maxInputChars
      : CONFIG_DEFAULTS.maxInputChars
  const models: CatalogModel[] = []
  if (Array.isArray(value.models)) {
    for (const entry of value.models) {
      const model = parseModel(entry)
      if (model) models.push(model)
    }
  }
  const defaultSelection = parseSelection(value.defaultSelection)
  return { defaultSelection, models, maxInputChars, defaultMode, defaultTemplateId }
}

/** 通过宿主连接层读取模型目录；失败时抛出脱敏中文原因，由界面降级展示。 */
export async function loadCatalog(
  connection: RpcConnection | undefined,
  signal?: AbortSignal,
): Promise<CatalogResponse> {
  const call = connection?.rpc?.call
  if (!call) throw new Error('宿主连接层未就绪')
  const result = await call(RPC_CHANNEL, RPC_ENDPOINT_CATALOG, null, signal)
  if (!result.ok) {
    const code =
      typeof result.error?.code === 'string' && /^[a-z0-9/_-]+$/i.test(result.error.code)
        ? result.error.code
        : 'catalog-failed'
    throw new Error(`接口返回 ${code}`)
  }
  const catalog = parseCatalog(result.value)
  if (!catalog) throw new Error('模型目录格式无效')
  return catalog
}

/** 只发送用户真正填写的模板变量；留空字段交给服务端使用默认值。 */
export function buildStreamRequest(state: WorkbenchState, language: 'zh' | 'en'): PromptStreamRequest {
  const variables: Record<string, string> = {}
  for (const [name, value] of Object.entries(state.variables)) {
    const trimmed = value.trim()
    if (trimmed.length > 0) variables[name] = trimmed
  }
  const request: PromptStreamRequest = {
    language,
    mode: state.mode,
    templateId: state.templateId,
    input: state.input,
    variables,
  }
  if (state.focusBrief.trim().length > 0) request.focusBrief = state.focusBrief
  if (state.provider.length > 0 && state.model.length > 0) {
    request.provider = state.provider
    request.model = state.model
    if (state.reasoningEffort) request.reasoningEffort = state.reasoningEffort
  }
  return request
}

export type StreamOutcome = { status: 'done' } | { status: 'stopped' } | { status: 'error'; code: PromptErrorCode }

export type StreamOptions = {
  signal: AbortSignal
  onEvent: (event: StreamEvent) => void
  fetchImpl?: typeof fetch
}

function readErrorCode(value: unknown): PromptErrorCode {
  if (isRecord(value) && isRecord(value.error)) {
    const code = value.error.code
    if (typeof code === 'string' && ERROR_CODE_VALUES.has(code)) return code as PromptErrorCode
  }
  return ERROR_CODES.internalError
}

/** 调用宿主 SSE 路由并逐帧回传稳定事件；中止与网络失败都收敛成结果状态。 */
export async function runPromptStream(request: PromptStreamRequest, options: StreamOptions): Promise<StreamOutcome> {
  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined)
  if (!fetchImpl) return { status: 'error', code: ERROR_CODES.internalError }
  let response: Response
  try {
    response = await fetchImpl(STREAM_CLIENT_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify(request),
      signal: options.signal,
    })
  } catch {
    return options.signal.aborted ? { status: 'stopped' } : { status: 'error', code: ERROR_CODES.internalError }
  }
  if (!response.ok) {
    let code: PromptErrorCode = response.status === 413 ? ERROR_CODES.payloadTooLarge : ERROR_CODES.internalError
    try {
      const parsedCode = readErrorCode((await response.json()) as ErrorResponse)
      if (parsedCode !== ERROR_CODES.internalError || response.status !== 413) code = parsedCode
    } catch {
      // 非 JSON 错误体保持 INTERNAL_ERROR（413 为 PAYLOAD_TOO_LARGE），避免把宿主原始文本带到界面。
    }
    return { status: 'error', code }
  }
  if (!response.body) return { status: 'error', code: ERROR_CODES.internalError }
  let outcome: StreamOutcome = { status: 'error', code: ERROR_CODES.internalError }
  try {
    await readSseStream(response.body, (event) => {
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
