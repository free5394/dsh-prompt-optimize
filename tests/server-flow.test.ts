import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PromptError } from '../src/core/errors.ts'
import { buildEvidenceBlock, renderTemplate } from '../src/core/template/render.ts'
import { findTemplate } from '../src/server/templates.ts'
import {
  buildCatalog,
  normalizeUsage,
  resolveSelection,
  streamOptimization,
  type GatewayDeps,
  type HostLlmService,
  type HostStreamChunk,
  type StreamOptimizationParams,
} from '../src/server/gateway.ts'
import {
  createSseResponse,
  createStreamHandler,
  encodeSseEvent,
  parseStreamRequest,
  readJsonBody,
  resolveLanguage,
} from '../src/server/routes.ts'
import {
  createTools,
  installToolsAndSkill,
  PROMPT_EVALUATE_TOOL,
  PROMPT_OPTIMIZE_TOOL,
  PROMPT_STUDIO_SKILL,
  type HostToolDefinition,
} from '../src/server/tools.ts'
import {
  CONFIG_DEFAULTS,
  ERROR_CODES,
  RPC_CHANNEL,
  RPC_ENDPOINT_CATALOG,
  STREAM_ROUTE_PATH,
  type PluginConfig,
  type StreamEvent,
} from '../src/shared/contract.ts'
import { createServerHost } from './fixtures/server-host.ts'

const baseConfig: PluginConfig = {
  defaultMode: 'user',
  defaultTemplateId: 'builtin-optimize-user',
  maxInputChars: 20000,
  persistHistory: true,
}

type RecordingLlm = HostLlmService & { calls: Record<string, unknown>[] }

function createLlm(
  options: {
    chunks?: HostStreamChunk[]
    streamFactory?: (options: Record<string, unknown>) => AsyncIterable<HostStreamChunk>
    providers?: Array<{ id: string; name?: string }>
    models?: Record<string, Array<{ id: string; name?: string; description?: string }>>
  } = {},
): RecordingLlm {
  const calls: Record<string, unknown>[] = []
  return {
    calls,
    listProviders: () => options.providers ?? [{ id: 'deepseek', name: 'DeepSeek' }],
    listModels: async (provider) =>
      options.models?.[provider] ??
      (provider === 'deepseek' ? [{ id: 'chat', name: 'Chat', description: '聊天模型' }] : []),
    stream(streamOptions) {
      calls.push(streamOptions)
      if (options.streamFactory) return options.streamFactory(streamOptions)
      return (async function* () {
        for (const chunk of options.chunks ?? []) yield chunk
      })()
    },
  }
}

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = []
  for await (const item of iterable) items.push(item)
  return items
}

function makeParams(overrides: Partial<StreamOptimizationParams> = {}): StreamOptimizationParams {
  const template = findTemplate('builtin-optimize-user')!
  const renderedTemplate = renderTemplate(template, undefined, 'zh')
  return {
    requestId: 'req-1',
    mode: 'user',
    templateId: template.id,
    renderedTemplate,
    evidence: buildEvidenceBlock('原始提示词', ''),
    selection: { provider: 'deepseek', model: 'chat' },
    ...overrides,
  }
}

const errorCode = (event: StreamEvent | undefined): string => (event?.type === 'error' ? event.code : '')

const neverEnds = (): AsyncIterable<HostStreamChunk> => ({
  [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<HostStreamChunk>>(() => {}) }),
})

const abortableNeverEnds = (options: Record<string, unknown>): AsyncIterable<HostStreamChunk> => ({
  [Symbol.asyncIterator]: () => ({
    next: () =>
      new Promise<IteratorResult<HostStreamChunk>>((_resolve, reject) => {
        const signal = options.signal as AbortSignal
        signal.addEventListener('abort', () => reject(new Error('aborted by signal')), { once: true })
      }),
  }),
})

function makeRequest(body: string, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/x', { method: 'POST', headers, body })
}

test('目录发现收敛宿主提供方与模型，缺失默认模型时补入目录', async () => {
  const deps: GatewayDeps = {
    llm: createLlm(),
    defaultModel: { currentSelection: () => ({ provider: 'other', model: 'custom', reasoningEffort: 'high' }) },
  }
  const catalog = await buildCatalog(deps, {
    defaultMode: 'system',
    defaultTemplateId: 'builtin-optimize-system',
    maxInputChars: 512,
  })
  assert.deepEqual(catalog.defaultSelection, { provider: 'other', model: 'custom', reasoningEffort: 'high' })
  assert.equal(catalog.models[0]?.provider, 'other')
  assert.ok(catalog.models.some((item) => item.provider === 'deepseek' && item.model === 'chat'))
  assert.equal(catalog.defaultMode, 'system')
  assert.equal(catalog.defaultTemplateId, 'builtin-optimize-system')
  assert.equal(catalog.maxInputChars, 512)
})

test('目录发现容错：提供方/模型读取失败降级为空目录，非法配置回退默认', async () => {
  const warnings: unknown[] = []
  const deps: GatewayDeps = {
    llm: {
      listProviders: () => [{ id: 'broken' }],
      listModels: async () => {
        throw new Error('boom')
      },
      stream: () => ({ [Symbol.asyncIterator]: async function* () {} }),
    },
    defaultModel: { currentSelection: () => ({ provider: ' ', model: 'm' }) },
    logger: { warn: (...args) => warnings.push(args) },
  }
  const catalog = await buildCatalog(deps, {
    defaultMode: 'user',
    defaultTemplateId: 'not-a-template',
    maxInputChars: 0,
  })
  assert.deepEqual(catalog.models, [])
  assert.equal(catalog.defaultSelection, null)
  assert.equal(catalog.defaultTemplateId, CONFIG_DEFAULTS.defaultTemplateId)
  assert.equal(catalog.maxInputChars, CONFIG_DEFAULTS.maxInputChars)
  assert.ok(warnings.length > 0)
})

test('模型选择只允许宿主目录内的模型，缺省跟随默认模型', async () => {
  const deps: GatewayDeps = {
    llm: createLlm(),
    defaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'chat', reasoningEffort: 'medium' }) },
  }
  assert.deepEqual(await resolveSelection(deps, undefined), {
    provider: 'deepseek',
    model: 'chat',
    reasoningEffort: 'medium',
  })
  assert.deepEqual(await resolveSelection(deps, { provider: 'deepseek', model: 'chat', reasoningEffort: 'high' }), {
    provider: 'deepseek',
    model: 'chat',
    reasoningEffort: 'high',
  })
  const badEffort = await resolveSelection(deps, {
    provider: 'deepseek',
    model: 'chat',
    reasoningEffort: 'bad effort!',
  })
  assert.equal(badEffort.reasoningEffort, 'medium')
  for (const requested of [{ provider: 'deepseek', model: 'unknown' }, { provider: 'deepseek' }, { model: 'chat' }]) {
    await assert.rejects(
      () => resolveSelection(deps, requested),
      (error: unknown) => error instanceof PromptError && error.code === 'MODEL_UNAVAILABLE' && error.status === 503,
    )
  }
  await assert.rejects(
    () => resolveSelection({ llm: createLlm() }, undefined),
    (error: unknown) => error instanceof PromptError && error.code === 'MODEL_UNAVAILABLE',
  )
})

test('用量归一化补齐 totalTokens 并忽略非法数值', () => {
  assert.equal(normalizeUsage(undefined), null)
  assert.deepEqual(normalizeUsage({ inputTokens: 10, outputTokens: 4.9, cacheReadTokens: 2 }), {
    inputTokens: 10,
    outputTokens: 4,
    totalTokens: 16,
  })
  assert.deepEqual(normalizeUsage({ inputTokens: -1, outputTokens: 3, totalTokens: 9, reasoningTokens: 2.8 }), {
    inputTokens: 0,
    outputTokens: 3,
    totalTokens: 9,
    reasoningTokens: 2,
  })
})

test('流式优化剥离原生 reasoning-delta 与跨分片 <think>，产出 meta/usage/done', async () => {
  const llm = createLlm({
    chunks: [
      { type: 'reasoning-delta', text: '原生思考' },
      { type: 'text-delta', text: '你好<thi' },
      { type: 'text-delta', text: 'nk>内部</thi' },
      { type: 'text-delta', text: 'nk>正文' },
      { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  })
  const events = await collect(streamOptimization({ llm }, makeParams()))
  assert.deepEqual(
    events.map((event) => event.type),
    ['meta', 'reasoning', 'delta', 'reasoning', 'delta', 'usage', 'done'],
  )
  assert.equal(events[1]?.type === 'reasoning' ? events[1].text : '', '原生思考')
  assert.equal(events[2]?.type === 'delta' ? events[2].text : '', '你好')
  assert.equal(events[3]?.type === 'reasoning' ? events[3].text : '', '内部')
  assert.equal(events[4]?.type === 'delta' ? events[4].text : '', '正文')
  const done = events.at(-1)
  assert.equal(done?.type, 'done')
  if (done?.type === 'done') {
    assert.equal(done.stopped, false)
    assert.equal(done.finishReason, 'stop')
    assert.deepEqual(done.usage, { inputTokens: 10, outputTokens: 5, totalTokens: 15 })
    assert.equal(typeof done.durationMs, 'number')
    assert.equal(typeof done.ttftMs, 'number')
  }
  const call = llm.calls[0]
  assert.equal(call?.provider, 'deepseek')
  assert.equal(call?.model, 'chat')
  assert.equal(call?.system, makeParams().renderedTemplate)
  const messages = call?.messages as Array<{ role: string; content: Array<{ text: string }> }>
  assert.equal(messages[0]?.content[0]?.text.startsWith('<evidence>\n'), true)
})

test('客户端中止立即终止上游并产出 done(stopped)', async () => {
  const llm = createLlm({
    streamFactory: () => ({
      async *[Symbol.asyncIterator]() {
        yield { type: 'text-delta', text: '开始' }
        for (;;) {
          await new Promise((resolve) => setTimeout(resolve, 20))
          yield { type: 'text-delta', text: '…' }
        }
      },
    }),
  })
  const controller = new AbortController()
  const iterator = streamOptimization({ llm }, makeParams({ signal: controller.signal }))[Symbol.asyncIterator]()
  const meta = await iterator.next()
  assert.equal(meta.value?.type, 'meta')
  const firstDelta = await iterator.next()
  assert.equal(firstDelta.value?.type, 'delta')
  controller.abort()
  const rest: StreamEvent[] = []
  for (let next = await iterator.next(); !next.done; next = await iterator.next()) rest.push(next.value)
  const done = rest.find((event) => event.type === 'done')
  assert.equal(done?.type, 'done')
  if (done?.type === 'done') {
    assert.equal(done.stopped, true)
    assert.equal(done.finishReason, 'aborted')
  }
})

test('首 token 超时触发上游中止并返回 PROVIDER_TIMEOUT（故障注入）', async () => {
  const llm = createLlm({ streamFactory: () => neverEnds() })
  const deps: GatewayDeps = { llm, timeouts: { firstTokenMs: 10, idleMs: 1000, totalMs: 1000 } }
  const events = await collect(streamOptimization(deps, makeParams()))
  assert.deepEqual(
    events.map((event) => event.type),
    ['meta', 'error'],
  )
  assert.equal(errorCode(events[1]), ERROR_CODES.providerTimeout)
})

test('总超时与供应商错误映射为稳定错误码，finish aborted 视作停止', async () => {
  const hanging = createLlm({ streamFactory: () => neverEnds() })
  const timeoutEvents = await collect(
    streamOptimization({ llm: hanging, timeouts: { firstTokenMs: 1000, idleMs: 1000, totalMs: 10 } }, makeParams()),
  )
  assert.equal(errorCode(timeoutEvents.at(-1)), ERROR_CODES.providerTimeout)

  const failing = createLlm({
    chunks: [{ type: 'finish', reason: { kind: 'error' } }],
  })
  const failedEvents = await collect(streamOptimization({ llm: failing }, makeParams()))
  assert.equal(errorCode(failedEvents.at(-1)), ERROR_CODES.providerError)

  const throwing = createLlm({
    streamFactory: () => {
      throw new Error('provider exploded: secret raw detail')
    },
  })
  const thrownEvents = await collect(streamOptimization({ llm: throwing }, makeParams()))
  const errorEvent = thrownEvents.at(-1)
  assert.equal(errorCode(errorEvent), ERROR_CODES.providerError)
  assert.ok(!JSON.stringify(thrownEvents).includes('secret raw detail'))

  const aborted = createLlm({ chunks: [{ type: 'finish', reason: { kind: 'aborted' } }] })
  const abortedEvents = await collect(streamOptimization({ llm: aborted }, makeParams()))
  const done = abortedEvents.at(-1)
  assert.equal(done?.type === 'done' ? done.stopped : null, true)

  const missing = await collect(streamOptimization({}, makeParams()))
  assert.equal(errorCode(missing.at(-1)), ERROR_CODES.modelUnavailable)
})

test('请求校验覆盖超长输入、空输入、模板不匹配与非法变量', () => {
  const config: PluginConfig = { ...baseConfig, maxInputChars: 10 }
  const parse = (body: Record<string, unknown>, acceptLanguage: string | null = null) =>
    parseStreamRequest(body, config, acceptLanguage)

  const ok = parse({ input: '优化一下', templateId: 'builtin-optimize-user' }, 'en-US,en;q=0.9')
  assert.equal(ok.language, 'en')
  assert.equal(ok.mode, 'user')
  assert.equal(ok.template.id, 'builtin-optimize-user')

  const systemDefault = parse({ input: 'x', mode: 'system' })
  assert.equal(systemDefault.template.id, 'builtin-optimize-system')
  assert.equal(parse({ input: 'x', language: 'zh' }, 'en').language, 'zh')

  const cases: Array<[Record<string, unknown>, string]> = [
    [{ input: '   ' }, 'INPUT_EMPTY'],
    [{ input: 'x'.repeat(11) }, 'INPUT_TOO_LONG'],
    [{ input: 123 }, 'INVALID_REQUEST'],
    [{ input: 'x', mode: 'other' }, 'INVALID_REQUEST'],
    [{ input: 'x', templateId: 'missing' }, 'TEMPLATE_NOT_FOUND'],
    [{ input: 'x', mode: 'system', templateId: 'builtin-optimize-user' }, 'TEMPLATE_NOT_FOUND'],
    [{ input: 'x', focusBrief: 'y'.repeat(4001) }, 'INVALID_REQUEST'],
    [{ input: 'x', variables: [] }, 'VARIABLE_INVALID'],
    [{ input: 'x', provider: 1 }, 'INVALID_REQUEST'],
    [{ input: 'x', model: {} }, 'INVALID_REQUEST'],
  ]
  for (const [body, code] of cases) {
    assert.throws(
      () => parse(body),
      (error: unknown) => error instanceof PromptError && error.code === code,
      `expected ${code} for ${JSON.stringify(body).slice(0, 60)}`,
    )
  }
})

test('语言解析优先显式字段，其次 Accept-Language，默认中文', () => {
  assert.equal(resolveLanguage('en', 'zh-CN'), 'en')
  assert.equal(resolveLanguage(undefined, 'en-US,en;q=0.9'), 'en')
  assert.equal(resolveLanguage(undefined, 'zh-CN,zh;q=0.9'), 'zh')
  assert.equal(resolveLanguage(undefined, null), 'zh')
  assert.equal(resolveLanguage('fr', 'en'), 'en')
})

test('请求体读取拒绝非法 JSON、非对象与超限请求', async () => {
  await assert.rejects(
    () => readJsonBody(makeRequest('not-json'), 100),
    (error: unknown) => error instanceof PromptError && error.code === 'INVALID_REQUEST',
  )
  await assert.rejects(
    () => readJsonBody(makeRequest('[1,2]'), 100),
    (error: unknown) => error instanceof PromptError && error.code === 'INVALID_REQUEST',
  )
  await assert.rejects(
    () => readJsonBody(makeRequest(JSON.stringify({ input: 'x'.repeat(100) })), 20),
    (error: unknown) => error instanceof PromptError && error.code === 'INVALID_REQUEST',
  )
  assert.deepEqual(await readJsonBody(makeRequest(JSON.stringify({ input: 'ok' })), 100), { input: 'ok' })
})

test('SSE 编码与取消传播：断开响应流会通知生成器收尾', async () => {
  const event: StreamEvent = { type: 'delta', text: '正文' }
  assert.equal(encodeSseEvent(event), `event: delta\ndata: ${JSON.stringify(event)}\n\n`)

  let closed = false
  async function* generator(): AsyncGenerator<StreamEvent, void, void> {
    try {
      yield { type: 'meta', requestId: 'r', mode: 'user', templateId: 't', provider: 'p', model: 'm' }
      yield { type: 'delta', text: '很长的正文' }
      yield { type: 'done', finishReason: 'stop', stopped: false, usage: null, durationMs: 1, ttftMs: 1 }
    } finally {
      closed = true
    }
  }
  const response = createSseResponse(generator())
  assert.equal(response.headers.get('content-type'), 'text/event-stream; charset=utf-8')
  const reader = response.body!.getReader()
  const first = await reader.read()
  assert.ok(new TextDecoder().decode(first.value).includes('event: meta'))
  await reader.cancel()
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(closed, true)
})

test('流路由端到端：校验通过返回 SSE，超长输入与非法变量硬拦截为 JSON 错误', async () => {
  const llm = createLlm({
    chunks: [
      { type: 'reasoning-delta', text: '想' },
      { type: 'text-delta', text: '优化结果' },
      { type: 'usage', usage: { inputTokens: 2, outputTokens: 3 } },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  })
  const deps: GatewayDeps = {
    llm,
    defaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'chat' }) },
  }
  const config: PluginConfig = { ...baseConfig, maxInputChars: 12 }
  const handler = createStreamHandler(deps, () => config)
  const url = `http://localhost${STREAM_ROUTE_PATH}`
  const request = (body: Record<string, unknown>, headers: Record<string, string> = {}) =>
    new Request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })

  const ok = await handler(request({ input: '帮我优化提示词', focusBrief: '更简洁' }, { 'accept-language': 'en' }))
  assert.equal(ok.status, 200)
  assert.equal(ok.headers.get('content-type'), 'text/event-stream; charset=utf-8')
  const text = await ok.text()
  assert.ok(text.includes('event: meta'))
  assert.ok(text.includes('event: reasoning'))
  assert.ok(text.includes('event: delta'))
  assert.ok(text.includes('event: usage'))
  assert.ok(text.includes('event: done'))
  assert.ok(text.includes('"text":"优化结果"'))
  const system = llm.calls[0]?.system as string
  assert.ok(system.includes('prompt engineering consultant'))
  const messages = (llm.calls[0]?.messages ?? []) as Array<{ content: Array<{ text: string }> }>
  const userText = messages[0]?.content[0]?.text ?? ''
  assert.ok(userText.includes('"focusBrief":"更简洁"'))

  const tooLong = await handler(request({ input: 'x'.repeat(13) }))
  assert.equal(tooLong.status, 400)
  assert.deepEqual(await tooLong.json(), { error: { code: 'INPUT_TOO_LONG' } })
  assert.equal(llm.calls.length, 1)

  const badVariable = await handler(request({ input: '优化', variables: { unknown: 'x' } }))
  assert.equal(badVariable.status, 400)
  assert.deepEqual(await badVariable.json(), { error: { code: 'VARIABLE_INVALID' } })

  const badModel = await handler(request({ input: '优化', provider: 'deepseek', model: 'nope' }))
  assert.equal(badModel.status, 503)
  assert.deepEqual(await badModel.json(), { error: { code: 'MODEL_UNAVAILABLE' } })

  const badJson = await handler(
    new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }),
  )
  assert.equal(badJson.status, 400)
  assert.deepEqual(await badJson.json(), { error: { code: 'INVALID_REQUEST' } })

  const empty = await handler(request({ input: '   ' }))
  assert.equal(empty.status, 400)
  assert.deepEqual(await empty.json(), { error: { code: 'INPUT_EMPTY' } })

  const unknownTemplate = await handler(request({ input: '优化', templateId: 'nope' }))
  assert.equal(unknownTemplate.status, 404)
  assert.deepEqual(await unknownTemplate.json(), { error: { code: 'TEMPLATE_NOT_FOUND' } })
})

test('客户端断开流连接时请求信号中止上游生成', async () => {
  const llm = createLlm({
    streamFactory: () => ({
      async *[Symbol.asyncIterator]() {
        yield { type: 'text-delta', text: '开始' }
        for (;;) {
          await new Promise((resolve) => setTimeout(resolve, 20))
          yield { type: 'text-delta', text: '…' }
        }
      },
    }),
  })
  const deps: GatewayDeps = {
    llm,
    defaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'chat' }) },
  }
  const handler = createStreamHandler(deps, () => baseConfig)
  const controller = new AbortController()
  const request = new Request(`http://localhost${STREAM_ROUTE_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ input: '优化' }),
    signal: controller.signal,
  })
  controller.abort()
  const response = await handler(request)
  assert.equal(response.status, 200)
  const text = await response.text()
  assert.ok(text.includes('event: done'))
  assert.ok(text.includes('"stopped":true'))
})

test('插件入口注册流路由、目录 RPC、两个工具与技能，并强制 owner 校验', async () => {
  const host = createServerHost({ maxInputChars: 321, defaultMode: 'system' })
  host.load()
  assert.equal(host.fetchRoutes.length, 1)
  assert.equal(host.fetchRoutes[0]?.path, STREAM_ROUTE_PATH)
  assert.deepEqual(host.fetchRoutes[0]?.methods, ['POST'])
  assert.equal(host.fetchRoutes[0]?.requestBody, 'streaming')
  assert.equal(host.rpcHandlers.length, 1)
  assert.equal(host.rpcHandlers[0]?.channel, RPC_CHANNEL)
  assert.deepEqual(host.tools.toSorted(), [PROMPT_EVALUATE_TOOL, PROMPT_OPTIMIZE_TOOL].toSorted())
  assert.deepEqual(host.skills, [PROMPT_STUDIO_SKILL])

  const rpc = host.rpcHandlers[0]!
  const owner = { principal: { kind: 'owner' } }
  const signal = new AbortController().signal
  const ok = await rpc.handler(RPC_ENDPOINT_CATALOG, null, signal, owner)
  assert.equal(ok.ok, true)
  if (ok.ok) {
    const value = ok.value as {
      defaultMode: string
      maxInputChars: number
      defaultTemplateId: string
      models: unknown[]
    }
    assert.equal(value.defaultMode, 'system')
    assert.equal(value.maxInputChars, 321)
    assert.equal(value.defaultTemplateId, 'builtin-optimize-user')
    assert.deepEqual(value.models, [])
  }

  const forbidden = await rpc.handler(RPC_ENDPOINT_CATALOG, null, signal, { principal: { kind: 'user' } })
  assert.deepEqual(forbidden.ok, false)
  if (!forbidden.ok) assert.equal(forbidden.error.code, 'prompt-studio/forbidden')
  const anonymous = await rpc.handler(RPC_ENDPOINT_CATALOG, null, signal, {})
  assert.equal(anonymous.ok, false)

  const notFound = await rpc.handler('other', null, signal, owner)
  assert.equal(notFound.ok, false)
  if (!notFound.ok) assert.equal(notFound.error.code, 'prompt-studio/not-found')

  const aborted = new AbortController()
  aborted.abort()
  const failed = await rpc.handler(RPC_ENDPOINT_CATALOG, null, aborted.signal, owner)
  assert.equal(failed.ok, false)
  if (!failed.ok) assert.equal(failed.error.code, 'prompt-studio/catalog-failed')

  host.update({ maxInputChars: 654 })
  const updated = await rpc.handler(RPC_ENDPOINT_CATALOG, null, signal, owner)
  assert.equal(updated.ok && (updated.value as { maxInputChars: number }).maxInputChars, 654)

  host.dispose()
  assert.equal(host.fetchRoutes.length, 0)
  assert.equal(host.rpcHandlers.length, 0)
  assert.equal(host.tools.length, 0)
})

test('Agent 工具 prompt_optimize 复用模板渲染、证据隔离与思考剥离', async () => {
  const llm = createLlm({
    chunks: [
      { type: 'text-delta', text: '<think>先分析</think>优化后的提示词' },
      { type: 'usage', usage: { inputTokens: 3, outputTokens: 4 } },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  })
  const deps = {
    llm,
    defaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'chat' }) },
    getConfig: () => ({ ...baseConfig, maxInputChars: 100 }),
  }
  const tools = createTools(deps)
  const optimize = tools.find((tool) => tool.name === PROMPT_OPTIMIZE_TOOL)!
  const result = await optimize.execute({ input: '帮我写周报', focusBrief: '更简洁' }, {})
  assert.equal(result.content, '优化后的提示词')
  const system = llm.calls[0]?.system as string
  assert.ok(system.includes('提示词工程顾问'))
  assert.ok(!system.includes('帮我写周报'))
  const messages = (llm.calls[0]?.messages ?? []) as Array<{ content: Array<{ text: string }> }>
  const userText = messages[0]?.content[0]?.text ?? ''
  assert.ok(userText.startsWith('<evidence>\n'))
  assert.ok(userText.includes('帮我写周报'))

  await assert.rejects(() => optimize.execute({ input: '   ' }, {}), /input 不能为空/)
  await assert.rejects(() => optimize.execute({ input: 'x'.repeat(101) }, {}), /超过最大长度/)
  await assert.rejects(() => optimize.execute({ input: 'x', mode: 'bad' }, {}), /mode/)
  await assert.rejects(
    () => optimize.execute({ input: 'x', mode: 'system', templateId: 'builtin-optimize-user' }, {}),
    /TEMPLATE_NOT_FOUND/,
  )
  await assert.rejects(() => optimize.execute({ input: 'x', variables: { unknown: 'v' } }, {}), /VARIABLE_INVALID/)
  await assert.rejects(
    () => optimize.execute({ input: 'x', provider: 'deepseek', model: 'nope' }, {}),
    /MODEL_UNAVAILABLE/,
  )

  const evaluate = tools.find((tool) => tool.name === PROMPT_EVALUATE_TOOL)!
  const evaluation = await evaluate.execute({ input: '待评估提示词' }, {})
  assert.equal(evaluation.content, '优化后的提示词')
  assert.ok(String(llm.calls.at(-1)?.system).includes('评审专家'))
})

test('Agent 工具超时与客户端中止返回稳定错误码，不泄漏供应商原文', async () => {
  const hanging = createLlm({ streamFactory: abortableNeverEnds })
  const timeoutDeps = {
    llm: hanging,
    defaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'chat' }) },
    timeouts: { firstTokenMs: 1000, idleMs: 1000, totalMs: 10 },
    getConfig: () => baseConfig,
  }
  const timeoutTool = createTools(timeoutDeps).find((tool) => tool.name === PROMPT_OPTIMIZE_TOOL)!
  await assert.rejects(() => timeoutTool.execute({ input: '优化' }, {}), /PROVIDER_TIMEOUT/)

  const slow = createLlm({
    streamFactory: () => ({
      async *[Symbol.asyncIterator]() {
        yield { type: 'text-delta', text: '开始' }
        for (;;) {
          await new Promise((resolve) => setTimeout(resolve, 20))
          yield { type: 'text-delta', text: '…' }
        }
      },
    }),
  })
  const abortController = new AbortController()
  const abortTool = createTools({
    llm: slow,
    defaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'chat' }) },
    getConfig: () => baseConfig,
  }).find((tool) => tool.name === PROMPT_OPTIMIZE_TOOL)!
  setTimeout(() => abortController.abort(), 15)
  await assert.rejects(
    () => abortTool.execute({ input: '优化' }, { signal: abortController.signal }),
    /PROVIDER_ABORTED/,
  )

  const emptyLlm = createLlm({ chunks: [{ type: 'finish', reason: { kind: 'stop' } }] })
  const emptyTool = createTools({
    llm: emptyLlm,
    defaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'chat' }) },
    getConfig: () => baseConfig,
  }).find((tool) => tool.name === PROMPT_OPTIMIZE_TOOL)!
  await assert.rejects(() => emptyTool.execute({ input: '优化' }, {}), /PROVIDER_ERROR/)
})

test('工具与技能安装可整体释放，工具输出 schema 渲染文本内容', () => {
  const registered: HostToolDefinition[] = []
  const skills: string[] = []
  const deps = {
    llm: createLlm(),
    defaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'chat' }) },
    getConfig: () => baseConfig,
  }
  const dispose = installToolsAndSkill(
    {
      tools: {
        register(tool) {
          registered.push(tool)
          return () => {
            const index = registered.indexOf(tool)
            if (index !== -1) registered.splice(index, 1)
          }
        },
      },
      skills: {
        register(skill) {
          skills.push(skill.name)
        },
      },
    },
    deps,
    '# 技能正文',
  )
  assert.equal(registered.length, 2)
  assert.deepEqual(skills, [PROMPT_STUDIO_SKILL])
  assert.deepEqual(registered[0]?.output.render({}, { content: '结果' }), [{ type: 'text', text: '结果' }])
  assert.deepEqual(registered[0]?.output.render({}, null), [{ type: 'text', text: '' }])
  dispose()
  assert.equal(registered.length, 0)
})
