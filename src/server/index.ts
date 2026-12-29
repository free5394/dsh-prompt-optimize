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
import { resolveConfig } from './config.ts'
import {
  buildCatalog,
  type GatewayDeps,
  type GatewayLogger,
  type HostDefaultModelService,
  type HostLlmService,
} from './gateway.ts'
import { createStreamHandler } from './routes.ts'
import { SKILL_CONTENT } from './skill-content.ts'
import { installToolsAndSkill, type HostSkillRegistry, type HostToolRegistry } from './tools.ts'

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
    .description('默认优化方向'),
  defaultTemplateId: Schema.string().default(CONFIG_DEFAULTS.defaultTemplateId).volatile().description('默认模板'),
  maxInputChars: Schema.number()
    .step(1)
    .min(1)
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
  tools: HostToolRegistry
  llm: HostLlmService
  skills?: HostSkillRegistry
  logger?: GatewayLogger
  get?<T = unknown>(name: string): T | undefined
  effect?(callback: () => (() => void) | void, label?: string): void
}

/** 宿主加载器依赖的服务；默认模型服务按需读取，缺失时回退为“无默认模型”。 */
export const inject = ['connection', 'tools', 'llm']

/** 插件入口：注册流式路由、目录 RPC、两个 Agent 工具与一个技能。 */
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
              message: 'Prompt Studio requests require owner access.',
              details: {},
            },
          }
        }
        if (endpoint !== RPC_ENDPOINT_CATALOG) {
          return {
            ok: false,
            error: {
              code: 'prompt-studio/not-found',
              message: 'Unknown Prompt Studio endpoint.',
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
              message: 'Unable to load the model catalog.',
              details: {},
            },
          }
        }
      }),
    'prompt-studio: rpc catalog',
  )

  const skills = ctx.skills ?? ctx.get?.<HostSkillRegistry>('skills')
  effect(
    () =>
      installToolsAndSkill({ tools: ctx.tools, ...(skills ? { skills } : {}) }, { ...deps, getConfig }, SKILL_CONTENT),
    'prompt-studio: tools and skill',
  )
}
