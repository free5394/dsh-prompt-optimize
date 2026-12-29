import { updateVolatile } from '@deepseek-ai/cosmokit'
import { Config, apply, type HostPeer, type HostRpcResult, type PromptOptimizeConfig } from '../../src/server/index.ts'
import type { PluginConfig } from '../../src/shared/contract.ts'

export type ServerHostOverrides = Partial<PluginConfig>

export type ServerHostOptions = {
  /** 覆盖宿主 LLM 服务，便于测试目录发现、流式事件与故障注入。 */
  llm?: Partial<ServerHostContext['llm']>
}

export type RegisteredFetchRoute = {
  path: string
  methods: string[]
  requestBody: string
  fetch: (request: Request) => Promise<Response>
}

export type RegisteredRpcHandler = {
  channel: string
  handler: (endpoint: string, payload: unknown, signal: AbortSignal, peer: HostPeer) => Promise<HostRpcResult>
}

export type ServerHostContext = {
  /** 模拟 Cordis 生命周期事件；当前只需 dispose。 */
  on(event: 'dispose', listener: () => void): () => void
  /** 模拟由 ctx.effect 托管的清理回调。 */
  effect(callback: () => void | (() => void)): void
  connection: {
    fetch: { register(route: RegisteredFetchRoute): () => void }
    rpc: { handle(channel: string, handler: RegisteredRpcHandler['handler']): () => void }
  }
  tools: { register(tool: { name: string }): () => void }
  skills: { register(skill: { name: string }): void }
  llm: {
    listProviders(): readonly { id: string; name?: string }[]
    listModels(provider: string): Promise<readonly { id: string; name?: string }[]>
    stream(options: Record<string, unknown>): AsyncIterable<{ type: string; [key: string]: unknown }>
  }
}

export type ServerHost = {
  ctx: ServerHostContext
  config: PromptOptimizeConfig
  readonly fetchRoutes: RegisteredFetchRoute[]
  readonly rpcHandlers: RegisteredRpcHandler[]
  readonly tools: string[]
  readonly skills: string[]
  readonly applyCount: number
  /** 宿主加载器入口：用同一个 ctx/config 引用调用一次 apply。 */
  load(): void
  /** 模拟运行期 volatile 设置更新：只换引用里的快照，不重新加载插件。 */
  update(overrides: ServerHostOverrides): void
  dispose(): void
}

/** 可复用的服务端宿主接缝：真实 Config 产生的 volatile 引用 + 可验证的生命周期。 */
export function createServerHost(overrides: ServerHostOverrides = {}, options: ServerHostOptions = {}): ServerHost {
  const config: PromptOptimizeConfig = Config(overrides)
  const listeners = new Set<() => void>()
  const cleanups: (() => void)[] = []
  const fetchRoutes: RegisteredFetchRoute[] = []
  const rpcHandlers: RegisteredRpcHandler[] = []
  const tools: string[] = []
  const skills: string[] = []
  const ctx: ServerHostContext = {
    on(event, listener) {
      if (event === 'dispose') listeners.add(listener)
      return () => listeners.delete(listener)
    },
    effect(callback) {
      const cleanup = callback()
      if (cleanup) cleanups.push(cleanup)
    },
    connection: {
      fetch: {
        register(route) {
          fetchRoutes.push(route)
          return () => {
            const index = fetchRoutes.indexOf(route)
            if (index !== -1) fetchRoutes.splice(index, 1)
          }
        },
      },
      rpc: {
        handle(channel, handler) {
          const entry: RegisteredRpcHandler = { channel, handler }
          rpcHandlers.push(entry)
          return () => {
            const index = rpcHandlers.indexOf(entry)
            if (index !== -1) rpcHandlers.splice(index, 1)
          }
        },
      },
    },
    tools: {
      register(tool) {
        tools.push(tool.name)
        return () => {
          const index = tools.indexOf(tool.name)
          if (index !== -1) tools.splice(index, 1)
        }
      },
    },
    skills: {
      register(skill) {
        skills.push(skill.name)
      },
    },
    llm: {
      listProviders: () => [],
      listModels: async () => [],
      stream: () => ({ [Symbol.asyncIterator]: async function* () {} }),
      ...options.llm,
    },
  }
  let applyCount = 0
  return {
    ctx,
    config,
    fetchRoutes,
    rpcHandlers,
    tools,
    skills,
    get applyCount() {
      return applyCount
    },
    load() {
      apply(ctx, config)
      applyCount += 1
    },
    update(patch) {
      const candidate: PromptOptimizeConfig = Config({
        defaultMode: config.defaultMode.get(),
        defaultTemplateId: config.defaultTemplateId.get(),
        maxInputChars: config.maxInputChars.get(),
        persistHistory: config.persistHistory.get(),
        ...patch,
      })
      updateVolatile(config.defaultMode, candidate.defaultMode)
      updateVolatile(config.defaultTemplateId, candidate.defaultTemplateId)
      updateVolatile(config.maxInputChars, candidate.maxInputChars)
      updateVolatile(config.persistHistory, candidate.persistHistory)
    },
    dispose() {
      for (const listener of listeners) listener()
      for (const cleanup of cleanups.splice(0).toReversed()) cleanup()
      listeners.clear()
    },
  }
}
