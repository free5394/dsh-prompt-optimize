import type { Volatile } from '@deepseek-ai/cosmokit'
import Schema from '@deepseek-ai/schemastery'
import {
  CONFIG_DEFAULTS,
  PACKAGE_NAME,
  PLUGIN_ID,
  RPC_CHANNEL,
  RPC_ENDPOINT_CATALOG,
  RPC_ENDPOINT_CONFIG_UPDATE,
  RPC_ENDPOINT_HISTORY_CLEAR,
  RPC_ENDPOINT_HISTORY_DELETE,
  RPC_ENDPOINT_HISTORY_LIST,
  RPC_ENDPOINT_HISTORY_SAVE,
  RPC_ENDPOINT_EVALUATE,
  RPC_ENDPOINT_TEMPLATES_SAVE,
  RPC_ENDPOINT_TEMPLATES_DELETE,
  RPC_ENDPOINT_TEMPLATES_CLONE,
  RPC_ENDPOINT_TEMPLATES_IMPORT,
  RPC_ENDPOINT_TEMPLATES_EXPORT,
  STREAM_ROUTE_PATH,
  COMPARE_STREAM_ROUTE_PATH,
  ERROR_CODES,
  type PluginConfig,
} from '../shared/contract.ts'
import { PromptError } from '../core/errors.ts'
import { MAX_INPUT_CEILING, MAX_INPUT_FLOOR, parseConfigPatch, resolveConfig } from './config.ts'
import {
  buildCatalog,
  type GatewayDeps,
  type GatewayLogger,
  type HostDefaultModelService,
  type HostLlmService,
} from './gateway.ts'
import { HistoryError, HistoryService, type HostStorageDomainService } from './history.ts'
import { createCompareStreamHandler, createStreamHandler } from './routes.ts'
import { evaluatePrompt, PartialCompareCache } from './evaluation.ts'
import { TemplateLibrary } from './template-library.ts'

export type PromptOptimizeConfig = {
  defaultMode: Volatile<PluginConfig['defaultMode']>
  defaultTemplateId: Volatile<string>
  maxInputChars: Volatile<number>
  persistHistory: Volatile<boolean>
}

/** 四项顶层偏好；修改任一项都不会重新加载插件。 */
export const Config = Schema.object({
  defaultMode: Schema.union(['user', 'system'] as const)
    .default(CONFIG_DEFAULTS.defaultMode)
    .volatile()
    .description('默认提示词类型'),
  defaultTemplateId: Schema.string().default(CONFIG_DEFAULTS.defaultTemplateId).volatile().description('默认模板'),
  maxInputChars: Schema.number()
    .step(1)
    .min(MAX_INPUT_FLOOR)
    .max(MAX_INPUT_CEILING)
    .default(CONFIG_DEFAULTS.maxInputChars)
    .volatile()
    .description('最大输入字符数'),
  persistHistory: Schema.boolean().default(CONFIG_DEFAULTS.persistHistory).volatile().description('保留历史'),
})

export type HostPeer = { principal?: { kind?: string } }

export type HostRpcResult =
  | { ok: true; value: unknown }
  | { ok: false; error: { code: string; message: string; details: Record<string, unknown> } }

export type HostConnectionService = {
  fetch: {
    register(route: {
      path: string
      methods: string[]
      requestBody: 'buffered' | 'streaming'
      fetch: (request: Request) => Promise<Response>
    }): () => void | Promise<void>
  }
  rpc: {
    handle(
      channel: string,
      handler: (endpoint: string, payload: unknown, signal: AbortSignal, peer: HostPeer) => Promise<HostRpcResult>,
    ): () => void | Promise<void>
  }
}

export type HostConfigEntry = {
  options?: { id?: string; name?: string }
}

export type HostConfigEditor = {
  edit(
    entry: unknown,
    change: (current: Record<string, unknown>, inherited: Record<string, unknown>) => Record<string, unknown>,
  ): Promise<void>
  entries?(): readonly HostConfigEntry[]
}

export type HostPluginContext = {
  connection: HostConnectionService
  webServer: unknown
  llm: HostLlmService
  logger?: GatewayLogger
  fiber?: { entry?: unknown }
  get?<T = unknown>(name: string): T | undefined
  effect?(callback: () => (() => void) | void, label?: string): void
}

/** 宿主加载器依赖的服务；rpc.handle 内部依赖 webServer，默认模型服务按需读取。 */
export const inject = ['connection', 'webServer', 'llm']

class ConfigPatchError extends Error {}

const HISTORY_ERROR_CODES: Record<HistoryError['kind'], string> = {
  invalid: 'prompt-studio/history-invalid',
  unavailable: 'prompt-studio/history-unavailable',
  failed: 'prompt-studio/history-failed',
}

function historyErrorResult(error: unknown, warn: GatewayLogger['warn']): HostRpcResult {
  if (error instanceof HistoryError) {
    return {
      ok: false,
      error: {
        code: HISTORY_ERROR_CODES[error.kind],
        message: error.message,
        details: {},
      },
    }
  }
  warn?.('prompt-studio: history failed', error)
  return {
    ok: false,
    error: {
      code: 'prompt-studio/history-failed',
      message: '历史记录读写失败。',
      details: {},
    },
  }
}

/** 插件入口：注册受保护的流式路由与目录 RPC。 */
export function apply(ctx: HostPluginContext, config: PromptOptimizeConfig): void {
  const getConfig = (): PluginConfig => resolveConfig(config)
  const deps: GatewayDeps = {
    llm: ctx.llm,
    defaultModel: {
      currentSelection: () => ctx.get?.<HostDefaultModelService>('agentDefaultModel')?.currentSelection?.() ?? null,
    },
    logger: ctx.logger,
  }
  const history = new HistoryService({
    getStorage: () => ctx.get?.<HostStorageDomainService>('storageDomain'),
    isPersistEnabled: () => getConfig().persistHistory,
    logger: ctx.logger,
  })
  const templates = new TemplateLibrary(history)
  const partialCache = new PartialCompareCache()
  let lastPersistHistory = getConfig().persistHistory
  const effect = (callback: () => (() => void) | void, label: string): void => {
    if (ctx.effect) ctx.effect(callback, label)
    else callback()
  }

  effect(
    () => () => {
      partialCache.clear()
      void history.dispose()
    },
    'prompt-studio: history',
  )

  effect(
    () =>
      ctx.connection.fetch.register({
        path: STREAM_ROUTE_PATH,
        methods: ['POST'],
        requestBody: 'streaming',
        fetch: createStreamHandler(deps, getConfig, templates),
      }),
    'prompt-studio: stream route',
  )

  effect(
    () =>
      ctx.connection.fetch.register({
        path: COMPARE_STREAM_ROUTE_PATH,
        methods: ['POST'],
        requestBody: 'streaming',
        fetch: createCompareStreamHandler(deps, getConfig),
      }),
    'prompt-studio: compare stream route',
  )

  effect(
    () =>
      ctx.connection.rpc.handle(RPC_CHANNEL, async (endpoint, payload, signal, peer) => {
        if (peer?.principal?.kind !== 'owner') {
          return {
            ok: false,
            error: {
              code: 'prompt-studio/forbidden',
              message: '提示词工坊接口仅限宿主所有者访问。',
              details: {},
            },
          }
        }
        if (endpoint === RPC_ENDPOINT_CATALOG) {
          try {
            signal.throwIfAborted()
            const catalog = await buildCatalog(deps, getConfig())
            return { ok: true, value: { ...catalog, templates: await templates.list() } }
          } catch (error) {
            deps.logger?.warn?.('prompt-studio: catalog failed', error)
            return {
              ok: false,
              error: {
                code: 'prompt-studio/catalog-failed',
                message: '无法加载模型目录。',
                details: {},
              },
            }
          }
        }
        if (endpoint === RPC_ENDPOINT_HISTORY_LIST) {
          try {
            signal.throwIfAborted()
            return { ok: true, value: await history.list() }
          } catch (error) {
            return historyErrorResult(error, deps.logger?.warn)
          }
        }
        if (endpoint === RPC_ENDPOINT_HISTORY_SAVE) {
          try {
            signal.throwIfAborted()
            const chain = isRecordPayload(payload) ? payload.chain : undefined
            return { ok: true, value: { chain: await history.saveChain(chain) } }
          } catch (error) {
            return historyErrorResult(error, deps.logger?.warn)
          }
        }
        if (endpoint === RPC_ENDPOINT_HISTORY_DELETE) {
          try {
            signal.throwIfAborted()
            const id = isRecordPayload(payload) ? payload.id : undefined
            return { ok: true, value: { deleted: await history.deleteChain(id) } }
          } catch (error) {
            return historyErrorResult(error, deps.logger?.warn)
          }
        }
        if (endpoint === RPC_ENDPOINT_HISTORY_CLEAR) {
          try {
            signal.throwIfAborted()
            const cleared = await history.clear()
            partialCache.clear()
            return { ok: true, value: { cleared } }
          } catch (error) {
            return historyErrorResult(error, deps.logger?.warn)
          }
        }
        if (endpoint === RPC_ENDPOINT_CONFIG_UPDATE) {
          try {
            signal.throwIfAborted()
            const editor = ctx.get?.<HostConfigEditor>('configEditor')
            const entry = resolveConfigEntry(ctx, editor)
            if (!editor || entry === undefined) {
              return {
                ok: false,
                error: {
                  code: 'prompt-studio/config-unavailable',
                  message: '宿主配置编辑器不可用，无法保存设置。',
                  details: {},
                },
              }
            }
            let mergedConfig: PluginConfig | null = null
            await editor.edit(entry, (current) => {
              // 在 editor.edit 回调内基于真实 current 校验，防止并发互斥补丁破坏一致性。
              const base = resolveConfig({ ...getConfig(), ...current })
              const parsed = parseConfigPatch(payload, base)
              if (!parsed.ok) throw new ConfigPatchError(parsed.message)
              mergedConfig = { ...base, ...parsed.value }
              return { ...current, ...parsed.value }
            })
            return { ok: true, value: { config: mergedConfig ?? getConfig() } }
          } catch (error) {
            if (error instanceof ConfigPatchError) {
              return {
                ok: false,
                error: { code: 'prompt-studio/config-invalid', message: error.message, details: {} },
              }
            }
            deps.logger?.warn?.('prompt-studio: config update failed', error)
            return {
              ok: false,
              error: {
                code: 'prompt-studio/config-failed',
                message: '保存插件设置失败。',
                details: {},
              },
            }
          }
        }
        if (endpoint === RPC_ENDPOINT_TEMPLATES_SAVE) {
          try {
            signal.throwIfAborted()
            return { ok: true, value: await templates.save(payload) }
          } catch (error) {
            return templateErrorResult(error, deps.logger?.warn)
          }
        }
        if (endpoint === RPC_ENDPOINT_TEMPLATES_DELETE) {
          try {
            signal.throwIfAborted()
            return { ok: true, value: await templates.remove(payload) }
          } catch (error) {
            return templateErrorResult(error, deps.logger?.warn)
          }
        }
        if (endpoint === RPC_ENDPOINT_TEMPLATES_CLONE) {
          try {
            signal.throwIfAborted()
            return { ok: true, value: await templates.clone(payload) }
          } catch (error) {
            return templateErrorResult(error, deps.logger?.warn)
          }
        }
        if (endpoint === RPC_ENDPOINT_TEMPLATES_IMPORT) {
          try {
            signal.throwIfAborted()
            return { ok: true, value: await templates.importJson(payload) }
          } catch (error) {
            return templateErrorResult(error, deps.logger?.warn)
          }
        }
        if (endpoint === RPC_ENDPOINT_TEMPLATES_EXPORT) {
          try {
            signal.throwIfAborted()
            return { ok: true, value: await templates.exportJson(payload) }
          } catch (error) {
            return templateErrorResult(error, deps.logger?.warn)
          }
        }
        if (endpoint === RPC_ENDPOINT_EVALUATE) {
          try {
            signal.throwIfAborted()
            const persistHistory = getConfig().persistHistory
            if (persistHistory !== lastPersistHistory) {
              partialCache.clear()
              lastPersistHistory = persistHistory
            }
            const result = await evaluatePrompt(
              {
                gateway: deps,
                history,
                logger: ctx.logger,
                maxInputChars: getConfig().maxInputChars,
                partialCache,
              },
              payload,
              { signal },
            )
            return { ok: true, value: result }
          } catch (error) {
            if (error instanceof PromptError) {
              return { ok: false, error: { code: error.code, message: error.code, details: {} } }
            }
            if (signal.aborted) {
              return {
                ok: false,
                error: { code: ERROR_CODES.providerAborted, message: '评估已取消。', details: {} },
              }
            }
            deps.logger?.warn?.('prompt-studio: evaluate failed', error)
            return {
              ok: false,
              error: { code: ERROR_CODES.internalError, message: '评估失败。', details: {} },
            }
          }
        }
        return {
          ok: false,
          error: {
            code: 'prompt-studio/not-found',
            message: '未知的提示词工坊接口。',
            details: {},
          },
        }
      }),
    'prompt-studio: rpc catalog',
  )
}

function templateErrorResult(error: unknown, warn: GatewayLogger['warn']): HostRpcResult {
  if (error instanceof PromptError) {
    return { ok: false, error: { code: error.code, message: error.code, details: {} } }
  }
  if (error instanceof HistoryError) return historyErrorResult(error, warn)
  warn?.('prompt-studio: template operation failed', error)
  return {
    ok: false,
    error: { code: ERROR_CODES.templateInvalid, message: ERROR_CODES.templateInvalid, details: {} },
  }
}

function isRecordPayload(payload: unknown): payload is Record<string, unknown> {
  return typeof payload === 'object' && payload !== null && !Array.isArray(payload)
}

/** 优先取当前插件自身的 Loader 条目；缺少 fiber 时按包名/ID 在配置编辑器中定位。 */
function resolveConfigEntry(ctx: HostPluginContext, editor: HostConfigEditor | undefined): unknown {
  if (ctx.fiber?.entry !== undefined) return ctx.fiber.entry
  const entries = editor?.entries?.() ?? []
  return entries.find((row) => row.options?.name === PACKAGE_NAME || row.options?.id === PLUGIN_ID)
}
