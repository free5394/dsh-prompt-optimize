import { updateVolatile } from '@deepseek-ai/cosmokit'
import { Config, apply, type PromptOptimizeConfig } from '../../src/server/index.ts'
import type { PluginConfig } from '../../src/shared/contract.ts'

export type ServerHostOverrides = Partial<PluginConfig>

export type ServerHostContext = {
  /** 模拟 Cordis 生命周期事件；当前只需 dispose。 */
  on(event: 'dispose', listener: () => void): () => void
  /** 模拟由 ctx.effect 托管的清理回调。 */
  effect(callback: () => void | (() => void), label?: string): void
}

export type ServerHost = {
  ctx: ServerHostContext
  config: PromptOptimizeConfig
  readonly applyCount: number
  /** 宿主加载器入口：用同一个 ctx/config 引用调用一次 apply。 */
  load(): void
  /** 模拟运行期 volatile 设置更新：只换引用里的快照，不重新加载插件。 */
  update(overrides: ServerHostOverrides): void
  dispose(): void
}

/** 可复用的服务端宿主接缝：真实 Config 产生的 volatile 引用 + 可验证的生命周期。 */
export function createServerHost(overrides: ServerHostOverrides = {}): ServerHost {
  const config: PromptOptimizeConfig = Config(overrides)
  const listeners = new Set<() => void>()
  const cleanups: (() => void)[] = []
  const ctx: ServerHostContext = {
    on(event, listener) {
      if (event === 'dispose') listeners.add(listener)
      return () => listeners.delete(listener)
    },
    effect(callback) {
      const cleanup = callback()
      if (cleanup) cleanups.push(cleanup)
    },
  }
  let applyCount = 0
  return {
    ctx,
    config,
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
