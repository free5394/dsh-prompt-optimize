import type { Volatile } from '@deepseek-ai/cosmokit'
import Schema from '@deepseek-ai/schemastery'
import {
  CONFIG_DEFAULTS,
  RPC_CHANNEL,
  RPC_ENDPOINT_CATALOG,
  STREAM_ROUTE_PATH,
  type CatalogResponse,
  type PluginConfig,
} from '../shared/contract.ts'
import { MAX_INPUT_CEILING, MAX_INPUT_FLOOR, resolveConfig } from './config.ts'
import {
  buildCatalog,
  type GatewayDeps,
  type GatewayLogger,
  type HostDefaultModelService,
  type HostLlmService,
} from './gateway.ts'
import { createStreamHandler } from './routes.ts'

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

export type HostPluginContext = {
  connection: HostConnectionService
  webServer: unknown
  llm: HostLlmService
  logger?: GatewayLogger
  get?<T = unknown>(name: string): T | undefined
  effect?(callback: () => (() => void) | void, label?: string): void
}

/** 宿主加载器依赖的服务；rpc.handle 内部依赖 webServer，默认模型服务按需读取。 */
export const inject = ['connection', 'webServer', 'llm']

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
  const effect = (callback: () => (() => void) | void, label: string): void => {
    if (ctx.effect) ctx.effect(callback, label)
    else callback()
  }

  effect(
    () =>
      ctx.connection.fetch.register({
        path: STREAM_ROUTE_PATH,
        methods: ['POST'],
        requestBody: 'streaming',
        fetch: createStreamHandler(deps, getConfig),
      }),
    'prompt-studio: stream route',
  )

  effect(
    () =>
      ctx.connection.rpc.handle(RPC_CHANNEL, async (endpoint, _payload, signal, peer) => {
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
        if (endpoint !== RPC_ENDPOINT_CATALOG) {
          return {
            ok: false,
            error: {
              code: 'prompt-studio/not-found',
              message: '未知的提示词工坊接口。',
              details: {},
            },
          }
        }
        try {
          signal.throwIfAborted()
          const value: CatalogResponse = await buildCatalog(deps, getConfig())
          return { ok: true, value }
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
      }),
    'prompt-studio: rpc catalog',
  )
}
