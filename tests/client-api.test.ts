import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildCompareRequest,
  buildStreamRequest,
  clearHistory,
  ClientApiError,
  copyText,
  deleteHistoryChain,
  formatClientApiError,
  loadCatalog,
  loadHistory,
  parseCatalog,
  parseHistorySnapshot,
  runCompareStream,
  runPromptStream,
  saveHistoryChain,
  type RpcCallResult,
  updateConfig,
} from '../src/client/api.ts'
import { createTranslate } from '../src/client/locales.ts'
import { createSseParser, parseCompareStreamEvent, parseStreamEvent, readSseStream } from '../src/client/sse.ts'
import { appendVersion, createChain, type VersionChain } from '../src/core/state/versions.ts'
import { createWorkbenchState } from '../src/core/state/workbench.ts'
import {
  CONFIG_DEFAULTS,
  DEFAULT_TEMPLATE_BY_MODE,
  ERROR_CODES,
  RPC_CHANNEL,
  RPC_ENDPOINT_CATALOG,
  COMPARE_STREAM_CLIENT_URL,
  STREAM_CLIENT_URL,
  type CompareStreamEvent,
  type StreamEvent,
} from '../src/shared/contract.ts'

const encoder = new TextEncoder()
const ignoreEvent = () => {}
const abortingFetch: typeof fetch = (_input, init) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
  })

function frame(event: string, payload: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`
}

function sseBody(chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
}

const tooLargeFetchStub: typeof fetch = async () =>
  new Response(JSON.stringify({ error: { code: 'PAYLOAD_TOO_LARGE' } }), { status: 413 })
const badFetchStub: typeof fetch = async () => new Response('<html>bad</html>', { status: 500 })

test('SSE 解析器跨分片缓冲，支持 CRLF、注释与多行 data', () => {
  const frames: Array<{ event: string; data: string }> = []
  const parser = createSseParser((item) => frames.push(item))
  parser.push(': keep-alive\n\nevent: delta\r\ndata: {"type":"delta",')
  parser.push('"text":"你好"}\r\n\r\n')
  parser.push('event: note\ndata: 第一行\ndata: 第二行\n\n')
  parser.push('data: 结尾无空行')
  parser.flush()
  assert.deepEqual(frames, [
    { event: 'delta', data: '{"type":"delta","text":"你好"}' },
    { event: 'note', data: '第一行\n第二行' },
    { event: 'message', data: '结尾无空行' },
  ])
})

test('流事件解码校验字段，畸形帧与未知错误码一律丢弃', () => {
  const valid: StreamEvent[] = [
    { type: 'meta', requestId: 'r', mode: 'system', templateId: 't', provider: 'p', model: 'm' },
    { type: 'reasoning', text: '想' },
    { type: 'delta', text: '正文' },
    { type: 'usage', usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 } },
    { type: 'done', finishReason: 'stop', stopped: true, usage: null, durationMs: 5, ttftMs: null },
    { type: 'error', code: 'PROVIDER_TIMEOUT' },
  ]
  for (const event of valid) {
    assert.deepEqual(parseStreamEvent({ event: event.type, data: JSON.stringify(event) }), event)
  }
  assert.equal(parseStreamEvent({ event: 'done', data: '[DONE]' }), null)
  assert.equal(parseStreamEvent({ event: 'delta', data: 'not-json' }), null)
  assert.equal(parseStreamEvent({ event: 'delta', data: '[]' }), null)
  assert.equal(parseStreamEvent({ event: 'delta', data: JSON.stringify({ type: 'delta', text: 1 }) }), null)
  assert.equal(parseStreamEvent({ event: 'delta', data: JSON.stringify({ type: 'unknown' }) }), null)
  assert.equal(
    parseStreamEvent({ event: 'error', data: JSON.stringify({ type: 'error', code: 'RAW_PROVIDER_TEXT' }) }),
    null,
  )
  assert.deepEqual(parseStreamEvent({ event: 'meta', data: JSON.stringify({ type: 'meta' }) }), {
    type: 'meta',
    requestId: '',
    mode: 'user',
    templateId: '',
    provider: '',
    model: '',
  })
  assert.deepEqual(parseStreamEvent({ event: 'done', data: JSON.stringify({ type: 'done' }) }), {
    type: 'done',
    finishReason: '',
    stopped: false,
    usage: null,
    durationMs: 0,
    ttftMs: null,
  })
})

test('readSseStream 从分块响应体按顺序产出事件并忽略无效帧', async () => {
  const body = sseBody([
    frame('meta', { type: 'meta', requestId: 'r', mode: 'user', templateId: 't', provider: 'p', model: 'm' }),
    'event: delta\ndata: 坏数据\n\n',
    frame('delta', { type: 'delta', text: '前半' }),
    frame('delta', { type: 'delta', text: '后半' }),
    frame('done', { type: 'done', finishReason: 'stop', stopped: false, usage: null, durationMs: 1, ttftMs: 1 }),
  ])
  const events: StreamEvent[] = []
  await readSseStream(body, (event) => events.push(event))
  assert.deepEqual(
    events.map((event) => event.type),
    ['meta', 'delta', 'delta', 'done'],
  )
  assert.equal(events[1]?.type === 'delta' ? events[1].text : '', '前半')
  assert.equal(events[2]?.type === 'delta' ? events[2].text : '', '后半')
})

test('parseCatalog 收敛不可信目录，非法字段回退安全默认', () => {
  assert.equal(parseCatalog(null), null)
  assert.equal(parseCatalog('text'), null)
  const catalog = parseCatalog({
    defaultSelection: { provider: 'p', model: 'm', reasoningEffort: 'high' },
    models: [
      { provider: 'p', model: 'm', name: 'Model', providerName: 'Provider', description: '说明' },
      { provider: 'p', model: 'm2', name: 'Model2' },
      { provider: '', model: 'bad', name: 'Bad' },
      { provider: 'p', model: 'bad-name', name: '' },
      null,
      'oops',
    ],
    maxInputChars: 1234,
    defaultMode: 'system',
    defaultTemplateId: 'builtin-optimize-system',
    templates: [],
  })
  assert.deepEqual(catalog, {
    defaultSelection: { provider: 'p', model: 'm', reasoningEffort: 'high' },
    models: [
      { provider: 'p', providerName: 'Provider', model: 'm', name: 'Model', description: '说明' },
      { provider: 'p', providerName: 'p', model: 'm2', name: 'Model2' },
    ],
    maxInputChars: 1234,
    defaultMode: 'system',
    defaultTemplateId: 'builtin-optimize-system',
    persistHistory: true,
    templates: [],
  })
  const fallback = parseCatalog({
    defaultSelection: { provider: 'p' },
    models: 'not-array',
    maxInputChars: -5,
    defaultMode: 'weird',
    defaultTemplateId: 'nope',
  })
  assert.deepEqual(fallback, {
    defaultSelection: null,
    models: [],
    maxInputChars: CONFIG_DEFAULTS.maxInputChars,
    defaultMode: CONFIG_DEFAULTS.defaultMode,
    defaultTemplateId: DEFAULT_TEMPLATE_BY_MODE[CONFIG_DEFAULTS.defaultMode],
    persistHistory: CONFIG_DEFAULTS.persistHistory,
    templates: [],
  })
  // 跨模式 defaultTemplateId 与低于下限/高于上限的 maxInputChars 均应校正回退
  const crossMode = parseCatalog({
    defaultMode: 'system',
    defaultTemplateId: 'builtin-optimize-user',
    maxInputChars: 50,
    models: [],
    defaultSelection: null,
  })
  assert.equal(crossMode?.defaultTemplateId, 'builtin-optimize-system')
  assert.equal(crossMode?.maxInputChars, CONFIG_DEFAULTS.maxInputChars)
  const overMax = parseCatalog({
    defaultMode: 'user',
    defaultTemplateId: 'builtin-optimize-user',
    maxInputChars: 200_001,
    models: [],
    defaultSelection: null,
  })
  assert.equal(overMax?.maxInputChars, CONFIG_DEFAULTS.maxInputChars)
})

test('parseCatalog 只保留结构完整的推理等级，坏等级整块丢弃', () => {
  const catalog = parseCatalog({
    defaultSelection: { provider: 'p', model: 'm' },
    models: [
      {
        provider: 'p',
        model: 'm',
        name: 'Model',
        reasoning: {
          efforts: [{ id: 'low', name: 'Low' }, { id: 'high' }, { name: 'missing id' }, null],
          defaultEffort: 'high',
        },
      },
      {
        provider: 'p',
        model: 'm2',
        name: 'Model2',
        reasoning: { efforts: [{ name: 'no id' }] },
      },
      {
        provider: 'p',
        model: 'm3',
        name: 'Model3',
        reasoning: { efforts: [{ id: 'x' }], defaultEffort: 'missing' },
      },
    ],
  })
  assert.deepEqual(catalog?.models[0]?.reasoning, {
    efforts: [
      { id: 'low', name: 'Low' },
      { id: 'high', name: 'high' },
    ],
    defaultEffort: 'high',
  })
  assert.equal(catalog?.models[1]?.reasoning, undefined)
  assert.deepEqual(catalog?.models[2]?.reasoning, { efforts: [{ id: 'x', name: 'x' }] })
})

test('loadCatalog 走宿主 RPC 并区分不可用、拒绝与畸形响应', async () => {
  await assert.rejects(
    () => loadCatalog(undefined),
    (error: unknown) => error instanceof ClientApiError && error.kind === 'connectionUnavailable',
  )
  const calls: unknown[][] = []
  const connection = {
    rpc: {
      async call(channel: string, endpoint: string, payload?: unknown, signal?: AbortSignal) {
        calls.push([channel, endpoint, payload, signal])
        return {
          ok: true as const,
          value: {
            models: [],
            maxInputChars: 100,
            defaultMode: 'user',
            defaultTemplateId: 'builtin-optimize-user',
            defaultSelection: null,
          },
        }
      },
    },
  }
  const signal = new AbortController().signal
  const catalog = await loadCatalog(connection, signal)
  assert.equal(catalog.maxInputChars, 100)
  assert.deepEqual(calls[0], [RPC_CHANNEL, RPC_ENDPOINT_CATALOG, null, signal])

  await assert.rejects(
    () => loadCatalog({ rpc: { call: async () => ({ ok: false, error: { code: 'prompt-studio/forbidden' } }) } }),
    (error: unknown) =>
      error instanceof ClientApiError && error.kind === 'rpcError' && error.code === 'prompt-studio/forbidden',
  )
  await assert.rejects(
    () => loadCatalog({ rpc: { call: async () => ({ ok: false }) } }),
    (error: unknown) =>
      error instanceof ClientApiError && error.kind === 'rpcError' && error.code === 'prompt-studio/catalog-failed',
  )
  await assert.rejects(
    () => loadCatalog({ rpc: { call: async () => ({ ok: true, value: null }) } }),
    (error: unknown) => error instanceof ClientApiError && error.kind === 'invalidPayload',
  )
  // 英文翻译下零中文残留
  const enT = createTranslate('en')
  for (const err of [
    new ClientApiError('connectionUnavailable'),
    new ClientApiError('rpcError', 'prompt-studio/catalog-failed'),
    new ClientApiError('invalidPayload'),
  ]) {
    const formatted = formatClientApiError(err, enT)
    assert.equal(/[\u4e00-\u9fff]/.test(formatted), false, `英文错误不应含中文: ${formatted}`)
  }
})

test('buildStreamRequest 只发送有效变量、聚焦说明与成对模型选择', () => {
  let state = createWorkbenchState()
  state = {
    ...state,
    input: '原稿',
    variables: { audience: '  研发  ', deadline: '   ', format: '' },
    focusBrief: '  更简洁  ',
    provider: 'deepseek',
    model: 'chat',
    reasoningEffort: 'high',
  }
  assert.deepEqual(buildStreamRequest(state, 'zh'), {
    language: 'zh',
    mode: 'user',
    templateId: 'builtin-optimize-user',
    input: '原稿',
    variables: { audience: '研发' },
    focusBrief: '  更简洁  ',
    provider: 'deepseek',
    model: 'chat',
    reasoningEffort: 'high',
  })
  const defaults = buildStreamRequest(
    { ...state, focusBrief: '   ', provider: 'deepseek', model: '', reasoningEffort: 'high' },
    'en',
  )
  assert.equal('focusBrief' in defaults, false)
  assert.equal('provider' in defaults, false)
  assert.equal('model' in defaults, false)
  assert.equal('reasoningEffort' in defaults, false)
  assert.deepEqual(defaults.variables, { audience: '研发' })
  const explicitDefaultEffort = buildStreamRequest({ ...state, reasoningEffort: null }, 'zh')
  assert.equal(explicitDefaultEffort.reasoningEffort, null)
})

test('runPromptStream 解析 SSE 并回传事件，成功结束返回 done', async () => {
  const events: StreamEvent[] = []
  const requests: Array<{ url: string; init: RequestInit }> = []
  const fetchImpl: typeof fetch = async (input, init) => {
    requests.push({ url: String(input), init: init ?? {} })
    return new Response(
      sseBody([
        frame('meta', { type: 'meta', requestId: 'r1', mode: 'user', templateId: 't', provider: 'p', model: 'm' }),
        frame('reasoning', { type: 'reasoning', text: '想' }),
        frame('delta', { type: 'delta', text: '正文' }),
        frame('usage', { type: 'usage', usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 } }),
        frame('done', { type: 'done', finishReason: 'stop', stopped: false, usage: null, durationMs: 9, ttftMs: 2 }),
      ]),
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    )
  }
  const signal = new AbortController().signal
  const outcome = await runPromptStream(
    { input: '优化', language: 'zh' },
    { signal, onEvent: (event) => events.push(event), fetchImpl },
  )
  assert.deepEqual(outcome, { status: 'done' })
  assert.deepEqual(
    events.map((event) => event.type),
    ['meta', 'reasoning', 'delta', 'usage', 'done'],
  )
  assert.equal(requests[0]?.url, STREAM_CLIENT_URL)
  assert.equal(requests[0]?.init.method, 'POST')
  assert.equal((requests[0]?.init.headers as Record<string, string> | undefined)?.accept, 'text/event-stream')
  assert.equal(requests[0]?.init.body, JSON.stringify({ input: '优化', language: 'zh' }))
  assert.equal(requests[0]?.init.signal, signal)
})

test('runPromptStream 将 stopped、错误码、非 JSON 错误体与断网收敛为结果状态', async () => {
  const signal = new AbortController().signal
  const run = (fetchImpl: typeof fetch, runSignal = signal) =>
    runPromptStream({ input: 'x' }, { signal: runSignal, onEvent: ignoreEvent, fetchImpl })

  const stopped = await run(
    async () =>
      new Response(
        sseBody([
          frame('delta', { type: 'delta', text: '部分' }),
          frame('done', {
            type: 'done',
            finishReason: 'aborted',
            stopped: true,
            usage: null,
            durationMs: 1,
            ttftMs: 1,
          }),
        ]),
        { status: 200 },
      ),
  )
  assert.deepEqual(stopped, { status: 'stopped' })

  const streamError = await run(
    async () => new Response(sseBody([frame('error', { type: 'error', code: 'PROVIDER_TIMEOUT' })]), { status: 200 }),
  )
  assert.deepEqual(streamError, { status: 'error', code: 'PROVIDER_TIMEOUT' })

  const badRequest = await run(
    async () => new Response(JSON.stringify({ error: { code: 'INPUT_TOO_LONG' } }), { status: 400 }),
  )
  assert.deepEqual(badRequest, { status: 'error', code: 'INPUT_TOO_LONG' })

  const tooLargeJson = await run(
    async () => new Response(JSON.stringify({ error: { code: 'PAYLOAD_TOO_LARGE' } }), { status: 413 }),
  )
  assert.deepEqual(tooLargeJson, { status: 'error', code: 'PAYLOAD_TOO_LARGE' })

  const tooLargeText = await run(async () => new Response('payload too large', { status: 413 }))
  assert.deepEqual(tooLargeText, { status: 'error', code: 'PAYLOAD_TOO_LARGE' })

  const rawError = await run(async () => new Response('upstream secret', { status: 500 }))
  assert.deepEqual(rawError, { status: 'error', code: 'INTERNAL_ERROR' })

  const unknownCode = await run(
    async () => new Response(JSON.stringify({ error: { code: 'SECRET_PROVIDER_ERROR' } }), { status: 500 }),
  )
  assert.deepEqual(unknownCode, { status: 'error', code: 'INTERNAL_ERROR' })

  const network = await run(async () => {
    throw new Error('offline')
  })
  assert.deepEqual(network, { status: 'error', code: 'INTERNAL_ERROR' })

  const abortedController = new AbortController()
  const pending = run(abortingFetch, abortedController.signal)
  abortedController.abort()
  assert.deepEqual(await pending, { status: 'stopped' })

  const noBody = await run(async () => new Response(null, { status: 200 }))
  assert.deepEqual(noBody, { status: 'error', code: 'INTERNAL_ERROR' })
})

test('runPromptStream 读取响应体中断且信号已中止时返回 stopped', async () => {
  const controller = new AbortController()
  const fetchImpl: typeof fetch = async () =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(streamController) {
          controller.signal.addEventListener('abort', () => streamController.error(new Error('aborted')))
        },
      }),
      { status: 200 },
    )
  const pending = runPromptStream({ input: 'x' }, { signal: controller.signal, onEvent: () => {}, fetchImpl })
  setTimeout(() => controller.abort(), 5)
  assert.deepEqual(await pending, { status: 'stopped' })
  assert.equal(ERROR_CODES.internalError, 'INTERNAL_ERROR')
})

test('copyText 处理成功、无剪贴板与写入失败', async () => {
  assert.equal(await copyText('正文', { writeText: async () => {} }), true)
  assert.equal(
    await copyText('正文', {
      writeText: async () => {
        throw new Error('denied')
      },
    }),
    false,
  )
  assert.equal(await copyText('正文', undefined), false)
})

function rpcConnection(handler: (endpoint: string, payload: unknown, signal?: AbortSignal) => Promise<RpcCallResult>) {
  const calls: { endpoint: string; payload: unknown }[] = []
  return {
    calls,
    connection: {
      rpc: {
        call: async (channel: string, endpoint: string, payload: unknown, signal?: AbortSignal) => {
          assert.equal(channel, RPC_CHANNEL)
          calls.push({ endpoint, payload })
          return handler(endpoint, payload, signal)
        },
      },
    },
  }
}

function sampleChain(): VersionChain {
  const empty = createChain({ id: 'chain-1', originalPrompt: '原始提示词', mode: 'user', now: 1000 })
  const appended = appendVersion(empty, {
    source: 'optimize',
    templateId: 'builtin-optimize-user',
    generatedContent: '优化结果',
    aborted: false,
    usage: null,
    durationMs: 10,
    ttftMs: 5,
    provider: 'p',
    model: 'm',
    createdAt: 1000,
  })
  assert.ok(appended)
  return appended.chain
}

test('parseHistorySnapshot 跳过坏记录并保留合法版本链与评估', () => {
  const validChain = sampleChain()
  const snapshot = parseHistorySnapshot({
    chains: [validChain, { id: 'bad', versions: 'oops' }, null],
    evaluations: [{ id: 'e1', chainId: 'chain-1', createdAt: 1500 }],
    skippedCorrupted: 2,
  })
  assert.equal(snapshot?.chains.length, 1)
  assert.equal(snapshot?.chains[0]?.id, 'chain-1')
  assert.equal(snapshot?.evaluations.length, 1)
  assert.equal(snapshot?.skippedCorrupted, 2)
  assert.equal(parseHistorySnapshot({ chains: [], evaluations: [] })?.skippedCorrupted, 0)
  assert.equal(parseHistorySnapshot({ chains: [], evaluations: [] })?.chains.length, 0)
  assert.equal(parseHistorySnapshot(null), null)
})

test('历史 RPC 客户端：读取、保存、删除、清空与错误映射', async () => {
  const { connection, calls } = rpcConnection(async (endpoint, payload) => {
    if (endpoint === 'history/list') return { ok: true, value: { chains: [], evaluations: [] } }
    if (endpoint === 'history/save') {
      const chain = (payload as { chain: VersionChain }).chain
      return { ok: true, value: { chain: { ...chain, updatedAt: 3000 } } }
    }
    if (endpoint === 'history/delete' || endpoint === 'history/clear') return { ok: true, value: {} }
    return { ok: false, error: { code: 'prompt-studio/history-unavailable' } }
  })
  const loaded = await loadHistory(connection)
  assert.equal(loaded.chains.length, 0)
  const chain = sampleChain()
  const saved = await saveHistoryChain(connection, chain)
  assert.equal(saved.updatedAt, 3000)
  await deleteHistoryChain(connection, 'chain-1')
  await clearHistory(connection)
  assert.deepEqual(
    calls.map((call) => call.endpoint),
    ['history/list', 'history/save', 'history/delete', 'history/clear'],
  )
  assert.deepEqual(calls[2]?.payload, { id: 'chain-1' })
  const failing = rpcConnection(async () => ({ ok: false, error: { code: 'prompt-studio/history-failed' } }))
  await assert.rejects(() => loadHistory(failing.connection), /prompt-studio\/history-failed/)
  await assert.rejects(() => saveHistoryChain(failing.connection, chain), /prompt-studio\/history-failed/)
})

test('updateConfig 写回配置补丁并收敛返回值为可信配置', async () => {
  const { connection, calls } = rpcConnection(async () => ({
    ok: true,
    value: {
      config: {
        defaultMode: 'system',
        defaultTemplateId: 'builtin-optimize-user',
        maxInputChars: 500,
        persistHistory: false,
      },
    },
  }))
  const result = await updateConfig(connection, { persistHistory: false, maxInputChars: 500 })
  assert.deepEqual(result, {
    defaultMode: 'system',
    defaultTemplateId: 'builtin-optimize-system',
    maxInputChars: 500,
    persistHistory: false,
  })
  assert.deepEqual(calls[0], {
    endpoint: 'config/update',
    payload: { persistHistory: false, maxInputChars: 500 },
  })
  const failing = rpcConnection(async () => ({ ok: false, error: { code: 'prompt-studio/config-invalid' } }))
  await assert.rejects(() => updateConfig(failing.connection, { maxInputChars: 1 }), /prompt-studio\/config-invalid/)
})

test('对比流事件解码校验字段，畸形帧、未知事件与非法错误码丢弃', () => {
  const valid: CompareStreamEvent[] = [
    {
      type: 'meta',
      requestId: 'r1',
      sides: { original: { provider: 'p', model: 'a' }, current: { provider: 'p', model: 'b' } },
    },
    { type: 'reasoning', side: 'original', text: '思考' },
    { type: 'delta', side: 'current', text: '正文' },
    { type: 'usage', side: 'current', usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 } },
    {
      type: 'done',
      side: 'original',
      finishReason: 'stop',
      stopped: true,
      usage: null,
      durationMs: 5,
      ttftMs: null,
    },
    { type: 'error', side: 'current', code: 'PROVIDER_TIMEOUT' },
  ]
  for (const event of valid) {
    const frameEvent = event.type
    const data = event.type === 'meta' ? JSON.stringify({ ...event }) : JSON.stringify(event)
    assert.deepEqual(parseCompareStreamEvent({ event: frameEvent, data }), event)
  }
  assert.equal(parseCompareStreamEvent({ event: 'done', data: '[DONE]' }), null)
  assert.equal(parseCompareStreamEvent({ event: 'delta', data: 'not-json' }), null)
  assert.equal(parseCompareStreamEvent({ event: 'delta', data: '[]' }), null)
  assert.equal(
    parseCompareStreamEvent({ event: 'delta', data: JSON.stringify({ type: 'delta', side: 'other', text: 'x' }) }),
    null,
  )
  assert.equal(
    parseCompareStreamEvent({ event: 'delta', data: JSON.stringify({ type: 'delta', side: 'original', text: 1 }) }),
    null,
  )
  assert.equal(parseCompareStreamEvent({ event: 'unknown', data: JSON.stringify({ type: 'unknown' }) }), null)
  assert.equal(
    parseCompareStreamEvent({
      event: 'error',
      data: JSON.stringify({ type: 'error', side: 'original', code: 'RAW_PROVIDER_TEXT' }),
    }),
    null,
  )
  assert.deepEqual(parseCompareStreamEvent({ event: 'meta', data: JSON.stringify({ type: 'meta' }) }), {
    type: 'meta',
    requestId: '',
    sides: { original: { provider: '', model: '' }, current: { provider: '', model: '' } },
  })
  assert.deepEqual(
    parseCompareStreamEvent({ event: 'done', data: JSON.stringify({ type: 'done', side: 'current' }) }),
    { type: 'done', side: 'current', finishReason: '', stopped: false, usage: null, durationMs: 0, ttftMs: null },
  )
})

test('runCompareStream 汇聚双侧事件并在两侧 done 后判定完成，中止与错误码正确收敛', async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = []
  const sseText = [
    frame('meta', {
      type: 'meta',
      requestId: 'r1',
      sides: { original: { provider: 'p', model: 'a' }, current: { provider: 'p', model: 'b' } },
    }),
    frame('delta', { type: 'delta', side: 'original', text: 'A' }),
    frame('delta', { type: 'delta', side: 'current', text: 'B' }),
    frame('done', {
      type: 'done',
      side: 'original',
      finishReason: 'stop',
      stopped: false,
      usage: null,
      durationMs: 1,
      ttftMs: 1,
    }),
    frame('done', {
      type: 'done',
      side: 'current',
      finishReason: 'stop',
      stopped: false,
      usage: null,
      durationMs: 2,
      ttftMs: 2,
    }),
  ].join('')
  const fetchImpl: typeof fetch = async (input, init) => {
    requests.push({ url: String(input), init })
    return new Response(sseBody([sseText.slice(0, 40), sseText.slice(40)]), {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    })
  }
  const events: CompareStreamEvent[] = []
  const controller = new AbortController()
  const outcome = await runCompareStream(
    buildCompareRequest({
      language: 'zh',
      testInput: '测试',
      originalPrompt: '原始',
      currentPrompt: '当前',
      variables: { topic: '主题' },
      left: { provider: 'p', model: 'a', reasoningEffort: null },
      right: { provider: 'p', model: 'b', reasoningEffort: null },
      rightOverride: true,
    }),
    { signal: controller.signal, onEvent: (event) => events.push(event), fetchImpl },
  )
  assert.deepEqual(outcome, { status: 'done' })
  assert.equal(requests[0]?.url, COMPARE_STREAM_CLIENT_URL)
  assert.deepEqual(
    events.map((event) => event.type),
    ['meta', 'delta', 'delta', 'done', 'done'],
  )
  const sent = JSON.parse(String(requests[0]?.init?.body)) as Record<string, unknown>
  assert.deepEqual(sent.left, { provider: 'p', model: 'a', reasoningEffort: null })
  assert.deepEqual(sent.right, { provider: 'p', model: 'b', reasoningEffort: null })
  assert.equal(sent.rightOverride, true)
  assert.deepEqual(sent.variables, { topic: '主题' })

  // 任一侧停止时结果记为 stopped
  const stoppedFetch: typeof fetch = async () => {
    const body = [
      frame('meta', {
        type: 'meta',
        requestId: 'r2',
        sides: { original: { provider: 'p', model: 'a' }, current: { provider: 'p', model: 'b' } },
      }),
      frame('done', { type: 'done', side: 'original', finishReason: 'stop', stopped: false }),
      frame('done', { type: 'done', side: 'current', finishReason: 'aborted', stopped: true }),
    ].join('')
    return new Response(sseBody([body]), { status: 200 })
  }
  assert.deepEqual(
    await runCompareStream(
      { language: 'zh', testInput: 't', originalPrompt: 'o', currentPrompt: 'c' },
      { signal: new AbortController().signal, onEvent: ignoreEvent, fetchImpl: stoppedFetch },
    ),
    { status: 'stopped' },
  )
  // 反向顺序：先 original 停止、后 current 正常结束，仍应判定为 stopped
  const stoppedReverseFetch: typeof fetch = async () => {
    const body = [
      frame('meta', {
        type: 'meta',
        requestId: 'r2b',
        sides: { original: { provider: 'p', model: 'a' }, current: { provider: 'p', model: 'b' } },
      }),
      frame('done', { type: 'done', side: 'original', finishReason: 'aborted', stopped: true }),
      frame('done', { type: 'done', side: 'current', finishReason: 'stop', stopped: false }),
    ].join('')
    return new Response(sseBody([body]), { status: 200 })
  }
  assert.deepEqual(
    await runCompareStream(
      { language: 'zh', testInput: 't', originalPrompt: 'o', currentPrompt: 'c' },
      { signal: new AbortController().signal, onEvent: ignoreEvent, fetchImpl: stoppedReverseFetch },
    ),
    { status: 'stopped' },
  )

  // 413 与错误码 JSON 收敛
  assert.deepEqual(
    await runCompareStream(
      { language: 'zh', testInput: 't', originalPrompt: 'o', currentPrompt: 'c' },
      { signal: new AbortController().signal, onEvent: ignoreEvent, fetchImpl: tooLargeFetchStub },
    ),
    { status: 'error', code: ERROR_CODES.payloadTooLarge },
  )
  assert.deepEqual(
    await runCompareStream(
      { language: 'zh', testInput: 't', originalPrompt: 'o', currentPrompt: 'c' },
      { signal: new AbortController().signal, onEvent: ignoreEvent, fetchImpl: badFetchStub },
    ),
    { status: 'error', code: ERROR_CODES.internalError },
  )
  const errorEventFetch: typeof fetch = async () => {
    const body = [
      frame('meta', {
        type: 'meta',
        requestId: 'r3',
        sides: { original: { provider: 'p', model: 'a' }, current: { provider: 'p', model: 'b' } },
      }),
      frame('error', { type: 'error', side: 'original', code: 'PROVIDER_TIMEOUT' }),
      frame('done', { type: 'done', side: 'current', finishReason: 'stop', stopped: false }),
    ].join('')
    return new Response(sseBody([body]), { status: 200 })
  }
  assert.deepEqual(
    await runCompareStream(
      { language: 'zh', testInput: 't', originalPrompt: 'o', currentPrompt: 'c' },
      { signal: new AbortController().signal, onEvent: ignoreEvent, fetchImpl: errorEventFetch },
    ),
    { status: 'error', code: ERROR_CODES.providerTimeout },
  )

  // error 先到、两侧随后都 done 时仍保留错误，不被 done 覆盖
  const errorThenDoneFetch: typeof fetch = async () => {
    const body = [
      frame('meta', {
        type: 'meta',
        requestId: 'r4',
        sides: { original: { provider: 'p', model: 'a' }, current: { provider: 'p', model: 'b' } },
      }),
      frame('error', { type: 'error', side: 'original', code: 'PROVIDER_TIMEOUT' }),
      frame('done', { type: 'done', side: 'original', finishReason: 'error', stopped: false }),
      frame('done', { type: 'done', side: 'current', finishReason: 'stop', stopped: false }),
    ].join('')
    return new Response(sseBody([body]), { status: 200 })
  }
  assert.deepEqual(
    await runCompareStream(
      { language: 'zh', testInput: 't', originalPrompt: 'o', currentPrompt: 'c' },
      { signal: new AbortController().signal, onEvent: ignoreEvent, fetchImpl: errorThenDoneFetch },
    ),
    { status: 'error', code: ERROR_CODES.providerTimeout },
  )

  // 中止请求收敛为 stopped
  const abortController = new AbortController()
  const abortOutcome = runCompareStream(
    { language: 'zh', testInput: 't', originalPrompt: 'o', currentPrompt: 'c' },
    { signal: abortController.signal, onEvent: ignoreEvent, fetchImpl: abortingFetch },
  )
  abortController.abort()
  assert.deepEqual(await abortOutcome, { status: 'stopped' })
})
