import { Config, apply, type PromptOptimizeConfig } from '../../src/server/index.ts'

export type ServerHost = {
  ctx: unknown
  config: PromptOptimizeConfig
  calls: { ctx: unknown; config: PromptOptimizeConfig }[]
}

const ctxStub = {} as never

/** 可复用的服务端宿主接缝：创建 volatile 配置并把 apply 调用留给测试记录。 */
export function createServerHost(overrides: Record<string, unknown> = {}): ServerHost {
  const config = Config(overrides) as unknown as PromptOptimizeConfig
  const calls: ServerHost['calls'] = []
  const host: ServerHost = { ctx: {}, config, calls }
  apply(ctxStub, host.config)
  calls.push({ ctx: host.ctx, config: host.config })
  return host
}
