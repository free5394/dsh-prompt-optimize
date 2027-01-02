import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  aggregateCompareResult,
  buildCompareEvidence,
  buildCompareSummaryEvidence,
  computeLengthInflation,
  mapWinnerToIdentity,
} from '../src/core/evaluation/compare.ts'
import { EVALUATION_DIMENSIONS, computeWeightedScore } from '../src/core/evaluation/meta.ts'
import { parsePairwiseOutput } from '../src/core/evaluation/rubric.ts'
import { evaluatePrompt } from '../src/server/evaluation.ts'
import {
  EVALUATION_TEMPLATE_IDS,
  type ComparePairwiseRecord,
  type EvaluatePromptResult,
} from '../src/shared/evaluation.ts'
import type { HostLlmService, HostStreamChunk } from '../src/server/gateway.ts'
import type { HostRpcResult } from '../src/server/index.ts'
import {
  RPC_CHANNEL,
  RPC_ENDPOINT_EVALUATE,
  RPC_ENDPOINT_HISTORY_CLEAR,
  RPC_ENDPOINT_HISTORY_SAVE,
} from '../src/shared/contract.ts'
import { evaluationRecordSchema } from '../src/shared/history.ts'
import { appendVersion, createChain } from '../src/core/state/versions.ts'
import { createServerHost, type ServerHost } from './fixtures/server-host.ts'

const COMPARE_IDS = EVALUATION_DIMENSIONS.compare.map((dimension) => dimension.id)

function parseEvidence(raw: string): Record<string, unknown> {
  const json = raw.replace(/^<evidence>\s*/, '').replace(/\s*<\/evidence>$/, '')
  return JSON.parse(json) as Record<string, unknown>
}

function compareSummary(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    dimensions: COMPARE_IDS.map((id, index) => ({
      id,
      quote: `证据 ${index + 1}`,
      rationale: `诊断 ${index + 1}`,
      level: [4, 4, 4, 4, 4][index],
    })),
    advice: ['补充验收标准'],
    verdict: {
      winner: 'B',
      summary: '当前版本整体更稳健。',
      confidence: 'high',
      conflictSignals: [],
      stopSignals: [],
    },
    ...overrides,
  })
}

/** 有序返回：AB 成对、BA 成对、汇总裁判；成对结果按调用顺序分配给 AB/BA。 */
function createCompareLlm(options: {
  mode?: 'standard' | 'strict'
  pairwise?: Array<'A' | 'B' | 'tie' | 'uncertain' | 'bad'>
  summary?: string
  delayMs?: number
}): HostLlmService & { calls: Record<string, unknown>[]; peak: () => number } {
  const calls: Record<string, unknown>[] = []
  let index = 0
  let active = 0
  let peak = 0
  return {
    calls,
    peak: () => peak,
    listProviders: () => [{ id: 'deepseek', name: 'DeepSeek' }],
    listModels: async () => [{ id: 'chat', name: 'Chat' }],
    stream(streamOptions: Record<string, unknown>) {
      const position = index
      index += 1
      calls.push(streamOptions)
      const strict = options.mode === 'strict'
      const pairwise = options.pairwise ?? ['B', 'B']
      let content: string
      if (strict && position < 2) {
        const value = pairwise[position] ?? 'B'
        content = value === 'bad' ? 'not a json' : JSON.stringify({ winner: value, rationale: '依据证据判断' })
      } else {
        content = options.summary ?? compareSummary()
      }
      const delay = options.delayMs ?? 0
      return (async function* (): AsyncGenerator<HostStreamChunk> {
        active += 1
        peak = Math.max(peak, active)
        try {
          if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
          const chunks: HostStreamChunk[] = [
            { type: 'text-delta', text: content },
            { type: 'usage', usage: { inputTokens: 100, outputTokens: 50 } },
            { type: 'finish', reason: { kind: 'stop' } },
          ]
          for (const chunk of chunks) yield chunk
        } finally {
          active -= 1
        }
      })()
    },
  }
}

function defaultModel(provider: string, model: string) {
  return { currentSelection: () => ({ provider, model }) }
}

async function invokeRpc(host: ServerHost, endpoint: string, payload: unknown): Promise<HostRpcResult> {
  const registered = host.rpcHandlers.find((entry) => entry.channel === RPC_CHANNEL)
  assert.ok(registered)
  return registered.handler(endpoint, payload, new AbortController().signal, { principal: { kind: 'owner' } } as never)
}

function comparePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    mode: 'compare',
    prompt: '请写一份测试报告，并列出验收标准',
    originalPrompt: '请写一份测试报告',
    testInput: '请写一份测试报告',
    originalOutput: '原始输出内容',
    modelOutput: '优化后输出内容，更具体',
    level: 'standard',
    ...overrides,
  }
}

test('compare 核心：篇幅膨胀比与简洁度惩罚按阈值单调递增', () => {
  const same = computeLengthInflation('abcd', 'abcd')
  assert.equal(same.ratio, 1)
  assert.equal(same.penalty, 0)
  const mild = computeLengthInflation('a'.repeat(100), 'a'.repeat(150))
  assert.ok(mild.ratio >= 1.4 && mild.ratio <= 1.5)
  const mid = computeLengthInflation('a'.repeat(100), 'a'.repeat(200))
  assert.ok(mid.penalty > 0 && mid.penalty <= 10)
  const heavy = computeLengthInflation('a'.repeat(100), 'a'.repeat(400))
  assert.ok(heavy.penalty > mid.penalty)
  assert.ok(heavy.penalty <= 20)
  const massive = computeLengthInflation('a'.repeat(100), 'a'.repeat(2000))
  assert.ok(massive.penalty >= heavy.penalty)
})

test('compare 核心：匿名化证据不泄露原始/优化身份且 AB/BA 候选标签与顺序对齐', () => {
  const input = {
    testInput: '测试输入样本',
    originalPrompt: '提示词甲',
    currentPrompt: '优化提示词乙',
    originalOutput: '原始输出',
    currentOutput: '当前输出',
  }
  const ab = parseEvidence(buildCompareEvidence(input, 'ab'))
  const ba = parseEvidence(buildCompareEvidence(input, 'ba'))
  const rawAb = buildCompareEvidence(input, 'ab')
  assert.ok(rawAb.includes('Candidate A'))
  assert.ok(rawAb.includes('Candidate B'))
  assert.ok(!rawAb.includes('original prompt') && !rawAb.includes('原始提示词甲"'))
  assert.ok(!rawAb.includes('X-Original') && !rawAb.includes('X-Current'))
  assert.equal(JSON.stringify(ab).includes('"label":"Candidate A"'), true)
  assert.equal(JSON.stringify(ab).includes('"label":"Candidate B"'), true)
  const abCandidates = ab.candidates as Array<{ label: string; prompt: string }>
  const baCandidates = ba.candidates as Array<{ label: string; prompt: string }>
  assert.equal(abCandidates[0]?.label, 'Candidate A')
  assert.equal(abCandidates[0]?.prompt, '提示词甲')
  assert.equal(abCandidates[1]?.label, 'Candidate B')
  assert.equal(abCandidates[1]?.prompt, '优化提示词乙')
  assert.equal(baCandidates[0]?.label, 'Candidate A')
  assert.equal(baCandidates[0]?.prompt, '优化提示词乙')
  assert.equal(baCandidates[1]?.label, 'Candidate B')
  assert.equal(baCandidates[1]?.prompt, '提示词甲')
  const abIssues = (ab.candidates as Array<{ staticIssues: string[] }>).map((candidate) => candidate.staticIssues)
  assert.ok(abIssues.every((issues) => Array.isArray(issues)))
  assert.equal('inflation' in ab, false)
  assert.equal('constraintMissing' in ab, false)
})

test('compare 核心：证据块不泄露身份键名、原始/优化字样与字符数', () => {
  const input = {
    testInput: '测试输入样本',
    originalPrompt: '提示词甲',
    currentPrompt: '提示词乙',
    originalOutput: '输出一',
    currentOutput: '输出二',
  }
  for (const order of ['ab', 'ba'] as const) {
    const raw = buildCompareEvidence(input, order)
    for (const forbidden of ['originalChars', 'currentChars', '"original"', '"current"', '原始', '优化后']) {
      assert.equal(raw.includes(forbidden), false, `${order} 证据不应包含 ${forbidden}`)
    }
  }
  const summaryRaw = buildCompareSummaryEvidence(input, [])
  for (const forbidden of ['originalChars', 'currentChars', '"original"', '"current"', '原始', '优化后']) {
    assert.equal(summaryRaw.includes(forbidden), false, `汇总证据不应包含 ${forbidden}`)
  }
})

test('compare 核心：成对证据去偏移除单向约束与膨胀信息，汇总证据仍保留', () => {
  const input = {
    testInput: '测试输入样本',
    originalPrompt: '请以 JSON 输出测试报告，不要编造数据',
    currentPrompt: '请输出测试报告',
    originalOutput: '原始输出',
    currentOutput: '当前输出',
  }
  for (const order of ['ab', 'ba'] as const) {
    const pairwise = parseEvidence(buildCompareEvidence(input, order))
    assert.equal('constraintMissing' in pairwise, false)
    assert.equal('inflation' in pairwise, false)
    const candidates = pairwise.candidates as Array<{ staticIssues: string[] }>
    assert.ok(candidates.every((candidate) => Array.isArray(candidate.staticIssues)))
  }
  const summary = parseEvidence(buildCompareSummaryEvidence(input, []))
  assert.ok(Array.isArray(summary.constraintMissing))
  assert.ok((summary.constraintMissing as unknown[]).length > 0)
  assert.ok(typeof (summary.inflation as { ratio?: number }).ratio === 'number')
})

test('compare 核心：真实裁判在 ab 选 B、ba 选 A 时无 order-flip', () => {
  const input = {
    testInput: '测试输入样本',
    originalPrompt: '提示词甲',
    currentPrompt: '提示词乙',
    originalOutput: '输出一',
    currentOutput: '输出二',
  }
  const ba = parseEvidence(buildCompareEvidence(input, 'ba'))
  const baCandidates = ba.candidates as Array<{ label: string; prompt: string }>
  assert.equal(baCandidates[0]?.label, 'Candidate A')
  assert.equal(baCandidates[0]?.prompt, '提示词乙')
  const pairwise: ComparePairwiseRecord[] = [
    { order: 'ab', rawWinner: 'B', winner: mapWinnerToIdentity('B', 'ab'), rationale: 'ab 判断' },
    { order: 'ba', rawWinner: 'A', winner: mapWinnerToIdentity('A', 'ba'), rationale: 'ba 判断' },
  ]
  assert.equal(pairwise[0]?.winner, 'current')
  assert.equal(pairwise[1]?.winner, 'current')
  const verdict = aggregateCompareResult({
    level: 'strict',
    partial: false,
    pairwise,
    summary: { winner: 'current', summary: 's', confidence: 'high', conflictSignals: [], stopSignals: [] },
    constraintMissingCount: 0,
    inflation: computeLengthInflation('提示词甲', '提示词乙'),
    language: 'zh',
  })
  assert.equal(
    verdict.conflictSignals.some((signal) => signal.id === 'order-flip'),
    false,
  )
  assert.equal(verdict.stopRecommendation, 'stop')
})

test('compare 核心：成对胜负映射与解析', () => {
  assert.equal(mapWinnerToIdentity('A', 'ab'), 'original')
  assert.equal(mapWinnerToIdentity('B', 'ab'), 'current')
  assert.equal(mapWinnerToIdentity('A', 'ba'), 'current')
  assert.equal(mapWinnerToIdentity('B', 'ba'), 'original')
  assert.equal(mapWinnerToIdentity('tie', 'ba'), 'tie')
  assert.equal(parsePairwiseOutput('{"winner":"A","rationale":"更贴合目标"}').status, 'complete')
  assert.equal(parsePairwiseOutput('{"winner":"C","rationale":"x"}').status, 'degraded')
  assert.equal(parsePairwiseOutput('hello').status, 'degraded')
})

test('compare 核心：AB/BA 翻转必出 order-flip 且停推 review；膨胀与约束缺失进入 stopSignals', () => {
  const pairwise: ComparePairwiseRecord[] = [
    { order: 'ab', winner: 'original', rawWinner: 'A', rationale: 'AB' },
    { order: 'ba', winner: 'current', rawWinner: 'A', rationale: 'BA' },
  ]
  const verdict = aggregateCompareResult({
    level: 'strict',
    partial: false,
    pairwise,
    summary: { winner: 'current', summary: 's', confidence: 'high', conflictSignals: [], stopSignals: [] },
    constraintMissingCount: 0,
    inflation: computeLengthInflation('a'.repeat(100), 'a'.repeat(120)),
    language: 'zh',
  })
  assert.ok(verdict.conflictSignals.some((signal) => signal.id === 'order-flip'))
  assert.equal(verdict.stopRecommendation, 'review')
  assert.equal(verdict.confidence, 'low')

  const heavy = aggregateCompareResult({
    level: 'strict',
    partial: false,
    pairwise: [
      { order: 'ab', winner: 'current', rawWinner: 'B', rationale: 'AB' },
      { order: 'ba', winner: 'current', rawWinner: 'A', rationale: 'BA' },
    ],
    summary: { winner: 'current', summary: 's', confidence: 'high', conflictSignals: [], stopSignals: [] },
    constraintMissingCount: 1,
    inflation: computeLengthInflation('a'.repeat(100), 'a'.repeat(500)),
    language: 'zh',
  })
  assert.ok(heavy.stopSignals.some((signal) => signal.id === 'length-inflation'))
  assert.ok(heavy.stopSignals.some((signal) => signal.id === 'constraint-loss'))
  assert.equal(heavy.stopRecommendation, 'review')

  const partial = aggregateCompareResult({
    level: 'strict',
    partial: true,
    pairwise: [{ order: 'ab', winner: 'current', rawWinner: 'B', rationale: 'AB' }],
    summary: undefined,
    constraintMissingCount: 0,
    inflation: computeLengthInflation('a'.repeat(100), 'a'.repeat(100)),
    language: 'zh',
  })
  assert.equal(partial.stopRecommendation, 'review')
  assert.equal(partial.confidence, 'low')
})

test('compare 核心：汇总裁判与成对结果不一致时记录 summary-disagreement', () => {
  const verdict = aggregateCompareResult({
    level: 'strict',
    partial: false,
    pairwise: [
      { order: 'ab', winner: 'original', rawWinner: 'A', rationale: 'AB' },
      { order: 'ba', winner: 'original', rawWinner: 'B', rationale: 'BA' },
    ],
    summary: { winner: 'current', summary: 's', confidence: 'medium', conflictSignals: [], stopSignals: [] },
    constraintMissingCount: 0,
    inflation: computeLengthInflation('a'.repeat(100), 'a'.repeat(100)),
    language: 'en',
  })
  assert.ok(verdict.conflictSignals.some((signal) => signal.id === 'summary-disagreement'))
  assert.equal(verdict.stopRecommendation, 'review')
})

test('compare 服务：标准档单次汇总给出五维与总分，判决映射回真实身份', async () => {
  const llm = createCompareLlm({
    summary: compareSummary({
      verdict: { winner: 'A', summary: '原始更好', confidence: 'medium', conflictSignals: [], stopSignals: [] },
    }),
  })
  const host = createServerHost(
    {},
    { llm: llm as never, services: { agentDefaultModel: defaultModel('deepseek', 'chat') } },
  )
  host.load()
  const result = await invokeRpc(host, RPC_ENDPOINT_EVALUATE, comparePayload())
  assert.equal(result.ok, true)
  if (!result.ok) return
  const value = result.value as EvaluatePromptResult
  assert.equal(value.evaluation.mode, 'compare')
  assert.equal(value.evaluation.status, 'complete')
  assert.equal(value.evaluation.level, 'standard')
  assert.equal(value.evaluation.templateId, EVALUATION_TEMPLATE_IDS.compare)
  assert.equal(value.evaluation.dimensions?.length, 5)
  assert.equal(value.evaluation.verdict?.winner, 'original')
  assert.equal(value.evaluation.verdict?.stopRecommendation, 'continue')
  assert.equal(
    value.evaluation.score,
    computeWeightedScore('compare', Object.fromEntries(COMPARE_IDS.map((id) => [id, 4]))) -
      (value.evaluation.inflation?.penalty ?? 0),
  )
  assert.equal(llm.calls.length, 1)
  host.dispose()
})

test('compare 服务：严格档 3 次裁判、并发不超过 2，一致结果映射为当前版本胜', async () => {
  const llm = createCompareLlm({ mode: 'strict', pairwise: ['B', 'A'], delayMs: 5 })
  const host = createServerHost(
    {},
    { llm: llm as never, services: { agentDefaultModel: defaultModel('deepseek', 'chat') } },
  )
  host.load()
  const result = await invokeRpc(host, RPC_ENDPOINT_EVALUATE, comparePayload({ level: 'strict' }))
  assert.equal(result.ok, true)
  if (!result.ok) return
  const value = result.value as EvaluatePromptResult
  assert.equal(value.evaluation.status, 'complete')
  assert.equal(value.evaluation.level, 'strict')
  assert.equal(llm.calls.length, 3)
  assert.ok(llm.peak() <= 2, `peak concurrency ${llm.peak()}`)
  assert.equal(value.evaluation.pairwise?.length, 2)
  const byOrder = Object.fromEntries((value.evaluation.pairwise ?? []).map((item) => [item.order, item.winner]))
  assert.equal(byOrder.ab, 'current')
  assert.equal(byOrder.ba, 'current')
  assert.equal(value.evaluation.verdict?.winner, 'current')
  assert.equal(
    value.evaluation.verdict?.conflictSignals.some((signal) => signal.id === 'order-flip'),
    false,
  )
  host.dispose()
})

test('compare 服务：对比记录保存 staticChecks 摘要（静态问题与丢失约束）', async () => {
  const llm = createCompareLlm({})
  const host = createServerHost(
    {},
    { llm: llm as never, services: { agentDefaultModel: defaultModel('deepseek', 'chat') } },
  )
  host.load()
  const result = await invokeRpc(
    host,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({
      originalPrompt: '请以JSON输出测试报告，不要编造数据\n```json\n',
      prompt: '请输出测试报告',
      testInput: '请写一份测试报告',
    }),
  )
  assert.equal(result.ok, true)
  if (!result.ok) return
  const record = (result.value as EvaluatePromptResult).evaluation
  const staticChecks = record.staticChecks ?? []
  assert.ok(staticChecks.length > 0)
  assert.ok(staticChecks.some((line) => line.startsWith('original: ') && line.includes('unclosed_fence')))
  assert.ok(staticChecks.some((line) => line.startsWith('constraint_missing: format') && line.includes('JSON')))
  assert.ok(staticChecks.some((line) => line.startsWith('constraint_missing: prohibition')))
  host.dispose()
})

test('compare 服务：超长约束与大量变量生成的静态检查摘要按上限截断且可持久化', async () => {
  const longProhibition = `不要写${'非常冗长的禁用内容'.repeat(60)}`
  const variables = Array.from({ length: 45 }, (_, index) => `{{var_${index}}}`).join(' ')
  const originalPrompt = `${longProhibition}\n${variables}`
  const storage = createSharedStorage()
  const llm = createCompareLlm({})
  const host = createServerHost(
    { persistHistory: true },
    {
      llm: llm as never,
      services: { storageDomain: storage, agentDefaultModel: defaultModel('deepseek', 'chat') },
    },
  )
  host.load()
  const chain = appendVersion(createChain({ id: 'chain-static-checks', originalPrompt, mode: 'user', now: 1000 }), {
    source: 'optimize',
    templateId: 'builtin-optimize-user',
    generatedContent: originalPrompt,
    aborted: false,
    usage: null,
    durationMs: 10,
    ttftMs: 5,
    provider: 'deepseek',
    model: 'chat',
    createdAt: 1001,
  })?.chain
  assert.ok(chain)
  assert.equal((await invokeRpc(host, RPC_ENDPOINT_HISTORY_SAVE, { chain })).ok, true)
  const result = await invokeRpc(
    host,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({
      originalPrompt,
      prompt: `请输出一份测试报告 ${variables}`,
      testInput: '请写一份测试报告',
      chainId: 'chain-static-checks',
    }),
  )
  assert.equal(result.ok, true)
  if (!result.ok) return
  const value = result.value as EvaluatePromptResult
  const record = value.evaluation
  const staticChecks = record.staticChecks ?? []
  assert.ok(staticChecks.length > 0)
  assert.ok(staticChecks.length <= 40)
  assert.ok(staticChecks.every((line) => line.length <= 300))
  assert.ok(staticChecks.some((line) => line.endsWith('…')))
  assert.equal(evaluationRecordSchema.safeParse(record).success, true)
  assert.equal(value.persisted, true)
  assert.equal(record.persisted, true)
  host.dispose()
})

test('compare 服务：严格档单子项失败 → partial 保留证据与失败原因，重试后恢复完整', async () => {
  const sharedTables = new Map<string, Map<string, unknown>>()
  const storageService = {
    async open() {
      const tables = sharedTables
      return {
        table(name: string) {
          let map = tables.get(name)
          if (!map) {
            map = new Map()
            tables.set(name, map)
          }
          const table = map
          return {
            get: (key: string) => table.get(key) as never,
            entries: () => table.entries() as never,
            put: async (key: string, value: unknown) => {
              table.set(key, value)
            },
            delete: async (key: string) => table.delete(key),
            deleteMany: async (keys: string[]) => {
              let count = 0
              for (const key of keys) if (table.delete(key)) count += 1
              return count
            },
          }
        },
        close: () => undefined,
      }
    },
  }
  const failing = createCompareLlm({ mode: 'strict', pairwise: ['B', 'bad'] })
  const host = createServerHost(
    { persistHistory: true },
    {
      llm: failing as never,
      services: { storageDomain: storageService, agentDefaultModel: defaultModel('deepseek', 'chat') },
    },
  )
  host.load()
  const emptyChain = createChain({ id: 'chain-compare-1', originalPrompt: '请写一份测试报告', mode: 'user', now: 1000 })
  const chain = appendVersion(emptyChain, {
    source: 'optimize',
    templateId: 'builtin-optimize-user',
    generatedContent: '请写一份测试报告，并列出验收标准',
    aborted: false,
    usage: null,
    durationMs: 10,
    ttftMs: 5,
    provider: 'deepseek',
    model: 'chat',
    createdAt: 1001,
  })?.chain
  assert.ok(chain)
  const savedChain = await invokeRpc(host, RPC_ENDPOINT_HISTORY_SAVE, { chain })
  assert.equal(savedChain.ok, true)
  const partialRes = await invokeRpc(
    host,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({ level: 'strict', chainId: 'chain-compare-1' }),
  )
  assert.equal(partialRes.ok, true)
  if (!partialRes.ok) return
  const partial = (partialRes.value as EvaluatePromptResult).evaluation
  assert.equal(partial.status, 'partial')
  assert.equal(partial.score, null)
  assert.equal(partial.verdict?.stopRecommendation, 'review')
  assert.equal(partial.failedItems?.length, 1)
  assert.equal(partial.failedItems?.[0]?.item, 'pairwise-ba')
  assert.ok(partial.failedItems?.[0]?.reason)
  assert.equal(partial.pairwise?.length, 1)
  assert.ok(partial.diagnostic)

  // 用修复后的模型重试同一失败评估：按 retryEvaluationId 继承档位与链并恢复完整。
  const recovered = createCompareLlm({ mode: 'strict', pairwise: ['B', 'A'] })
  const host2 = createServerHost(
    { persistHistory: true },
    {
      llm: recovered as never,
      services: { storageDomain: storageService, agentDefaultModel: defaultModel('deepseek', 'chat') },
    },
  )
  host2.load()
  const retryRes = await invokeRpc(
    host2,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({
      retryEvaluationId: partial.id,
      originalPrompt: '请写一份测试报告',
      testInput: '请写一份测试报告',
    }),
  )
  assert.equal(retryRes.ok, true)
  if (!retryRes.ok) return
  const retried = (retryRes.value as EvaluatePromptResult).evaluation
  assert.equal(retried.status, 'complete')
  assert.equal(retried.level, 'strict')
  assert.equal(retried.chainId, 'chain-compare-1')
  assert.equal(retried.verdict?.winner, 'current')
  host.dispose()
  host2.dispose()
})

test('compare 服务：单子项硬超时按 partial 处理而非整体报错', async () => {
  let calls = 0
  const hangingLlm: HostLlmService = {
    listProviders: () => [{ id: 'deepseek' }],
    listModels: async () => [{ id: 'chat' }],
    stream(options: Record<string, unknown>) {
      calls += 1
      const call = calls
      const signal = options.signal as AbortSignal | undefined
      return (async function* (): AsyncGenerator<HostStreamChunk> {
        if (call === 2) {
          // 第二路成对评判挂起，直到外部硬超时中止。
          await new Promise<void>((_, reject) => {
            if (signal?.aborted) {
              reject(new Error('aborted'))
              return
            }
            signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
          })
        }
        const content =
          call === 1 ? JSON.stringify({ winner: 'B', rationale: 'ok' }) : call === 2 ? '' : compareSummary()
        yield { type: 'text-delta', text: content }
        yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
  const result = await evaluatePrompt(
    {
      gateway: { llm: hangingLlm, defaultModel: defaultModel('deepseek', 'chat') },
      history: { listTemplates: async () => [] } as never,
      compareItemTimeoutMs: 30,
    },
    comparePayload({ level: 'strict' }),
  )
  assert.equal(result.evaluation.status, 'partial')
  assert.equal(result.evaluation.failedItems?.[0]?.reason, 'PROVIDER_TIMEOUT')
  assert.equal(result.evaluation.verdict?.stopRecommendation, 'review')
  assert.equal(calls, 2)
})

test('compare 服务：缺少必填对比输入时拒绝请求', async () => {
  const llm = createCompareLlm({})
  const host = createServerHost(
    {},
    { llm: llm as never, services: { agentDefaultModel: defaultModel('deepseek', 'chat') } },
  )
  host.load()
  for (const missing of ['originalPrompt', 'testInput', 'originalOutput', 'modelOutput']) {
    const payload = comparePayload()
    delete payload[missing]
    const res = await invokeRpc(host, RPC_ENDPOINT_EVALUATE, payload)
    assert.equal(res.ok, false, `missing ${missing}`)
    if (!res.ok) assert.equal(res.error.code, 'INVALID_REQUEST')
  }
  assert.equal(llm.calls.length, 0)
  host.dispose()
})

function createSharedStorage() {
  const tables = new Map<string, Map<string, unknown>>()
  return {
    async open() {
      return {
        table(name: string) {
          let map = tables.get(name)
          if (!map) {
            map = new Map()
            tables.set(name, map)
          }
          const table = map
          return {
            get: (key: string) => table.get(key) as never,
            entries: () => table.entries() as never,
            put: async (key: string, value: unknown) => {
              table.set(key, value)
            },
            delete: async (key: string) => table.delete(key),
            deleteMany: async (keys: string[]) => {
              let count = 0
              for (const key of keys) if (table.delete(key)) count += 1
              return count
            },
          }
        },
        close: () => undefined,
      }
    },
  }
}

/** 按调用顺序返回脚本内容，并记录每次调用参数，用于精确断言重试次数与证据复用。 */
function scriptedCompareLlm(contents: string[]): HostLlmService & { calls: Record<string, unknown>[] } {
  const calls: Record<string, unknown>[] = []
  let index = 0
  return {
    calls,
    listProviders: () => [{ id: 'deepseek', name: 'DeepSeek' }],
    listModels: async () => [{ id: 'chat', name: 'Chat' }],
    stream(streamOptions: Record<string, unknown>) {
      const content = contents[index] ?? contents[contents.length - 1] ?? ''
      index += 1
      calls.push(streamOptions)
      return (async function* (): AsyncGenerator<HostStreamChunk> {
        yield { type: 'text-delta', text: content }
        yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
}

const pairwiseOk = (winner: 'A' | 'B'): string => JSON.stringify({ winner, rationale: '依据证据判断' })
const MALFORMED_PAIRWISE = 'not a json'

function messageTexts(call: Record<string, unknown>): string[] {
  const messages = (call.messages ?? []) as Array<{ content: Array<{ text?: string }> }>
  return messages.map((message) => message.content.map((part) => part.text ?? '').join(''))
}

async function saveCompareChain(host: ReturnType<typeof createServerHost>, id: string): Promise<string> {
  const emptyChain = createChain({ id, originalPrompt: '请写一份测试报告', mode: 'user', now: 1000 })
  const chain = appendVersion(emptyChain, {
    source: 'optimize',
    templateId: 'builtin-optimize-user',
    generatedContent: '请写一份测试报告，并列出验收标准',
    aborted: false,
    usage: null,
    durationMs: 10,
    ttftMs: 5,
    provider: 'deepseek',
    model: 'chat',
    createdAt: 1001,
  })?.chain
  assert.ok(chain)
  assert.equal((await invokeRpc(host, RPC_ENDPOINT_HISTORY_SAVE, { chain })).ok, true)
  return id
}

test('compare 服务：严格档重试失败项仅补齐缺失成对评判与汇总，并保留原成对证据', async () => {
  const storage = createSharedStorage()
  const firstLlm = scriptedCompareLlm([pairwiseOk('B'), MALFORMED_PAIRWISE, MALFORMED_PAIRWISE])
  const host = createServerHost(
    { persistHistory: true },
    {
      llm: firstLlm as never,
      services: { storageDomain: storage, agentDefaultModel: defaultModel('deepseek', 'chat') },
    },
  )
  host.load()
  const emptyChain = createChain({
    id: 'chain-compare-retry',
    originalPrompt: '请写一份测试报告',
    mode: 'user',
    now: 1000,
  })
  const chain = appendVersion(emptyChain, {
    source: 'optimize',
    templateId: 'builtin-optimize-user',
    generatedContent: '请写一份测试报告，并列出验收标准',
    aborted: false,
    usage: null,
    durationMs: 10,
    ttftMs: 5,
    provider: 'deepseek',
    model: 'chat',
    createdAt: 1001,
  })?.chain
  assert.ok(chain)
  assert.equal((await invokeRpc(host, RPC_ENDPOINT_HISTORY_SAVE, { chain })).ok, true)

  const partialRes = await invokeRpc(
    host,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({ level: 'strict', chainId: 'chain-compare-retry' }),
  )
  assert.equal(partialRes.ok, true)
  if (!partialRes.ok) return
  const partialValue = partialRes.value as EvaluatePromptResult
  const partial = partialValue.evaluation
  assert.equal(partial.status, 'partial')
  assert.equal(partial.failedItems?.[0]?.item, 'pairwise-ba')
  assert.equal(partial.pairwise?.length, 1)
  assert.equal(partial.pairwise?.[0]?.order, 'ab')
  assert.equal(firstLlm.calls.length, 3)
  assert.equal(partialValue.retryCount, 1)
  assert.deepEqual(partial.usage, { inputTokens: 30, outputTokens: 15, totalTokens: 45 })
  assert.equal(partial.diagnostic?.retryCount, 1)
  assert.equal(partial.diagnostic?.errorCode, 'JSON_SCANNER_MISS')

  const retryLlm = scriptedCompareLlm([pairwiseOk('A'), compareSummary()])
  const retryHost = createServerHost(
    { persistHistory: true },
    {
      llm: retryLlm as never,
      services: { storageDomain: storage, agentDefaultModel: defaultModel('deepseek', 'chat') },
    },
  )
  retryHost.load()
  const retryRes = await invokeRpc(
    retryHost,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({ retryEvaluationId: partial.id, chainId: undefined, level: undefined }),
  )
  assert.equal(retryRes.ok, true)
  if (!retryRes.ok) return
  const retriedValue = retryRes.value as EvaluatePromptResult
  const retried = retriedValue.evaluation
  assert.equal(retried.status, 'complete')
  assert.equal(retried.level, 'strict')
  assert.equal(retried.chainId, 'chain-compare-retry')
  assert.equal(retriedValue.retryCount, 0)
  // 仅补齐失败的 BA 成对评判与汇总，共 2 次调用；原 AB 成对证据原样保留。
  assert.equal(retryLlm.calls.length, 2)
  assert.equal(retried.pairwise?.length, 2)
  assert.deepEqual(retried.pairwise?.[0], partial.pairwise?.[0])
  assert.deepEqual(retried.usage, { inputTokens: 20, outputTokens: 10, totalTokens: 30 })
  const firstEvidence = parseEvidence(messageTexts(retryLlm.calls[0]!)[0]!)
  const firstCandidates = firstEvidence.candidates as Array<{ prompt: string }>
  assert.equal(firstCandidates[0]?.prompt, '请写一份测试报告，并列出验收标准')
  const summaryEvidence = parseEvidence(messageTexts(retryLlm.calls[1]!)[0]!)
  assert.equal((summaryEvidence.pairwiseJudgments as unknown[]).length, 2)
  host.dispose()
  retryHost.dispose()
})

test('compare 服务：仅汇总裁判失败的重试只发起 1 次调用', async () => {
  const storage = createSharedStorage()
  const llm = scriptedCompareLlm([
    pairwiseOk('B'),
    pairwiseOk('A'),
    MALFORMED_PAIRWISE,
    MALFORMED_PAIRWISE,
    compareSummary(),
  ])
  const host = createServerHost(
    { persistHistory: true },
    {
      llm: llm as never,
      services: { storageDomain: storage, agentDefaultModel: defaultModel('deepseek', 'chat') },
    },
  )
  host.load()
  const partialRes = await invokeRpc(host, RPC_ENDPOINT_EVALUATE, comparePayload({ level: 'strict' }))
  assert.equal(partialRes.ok, true)
  if (!partialRes.ok) return
  const partial = (partialRes.value as EvaluatePromptResult).evaluation
  assert.equal(partial.status, 'partial')
  assert.equal(partial.failedItems?.[0]?.item, 'summary')
  assert.equal(partial.pairwise?.length, 2)
  assert.equal(llm.calls.length, 4)

  const retryRes = await invokeRpc(
    host,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({ retryEvaluationId: partial.id, level: undefined }),
  )
  assert.equal(retryRes.ok, true)
  if (!retryRes.ok) return
  const retried = (retryRes.value as EvaluatePromptResult).evaluation
  assert.equal(retried.status, 'complete')
  assert.equal(llm.calls.length, 5)
  assert.deepEqual(retried.pairwise, partial.pairwise)
  const summaryEvidence = parseEvidence(messageTexts(llm.calls[4]!)[0]!)
  assert.equal((summaryEvidence.pairwiseJudgments as unknown[]).length, 2)
  host.dispose()
})

test('compare 服务：持久化 partial 重试提示词变化时拒绝复用旧成对评判并重跑完整子项', async () => {
  const storage = createSharedStorage()
  const firstLlm = scriptedCompareLlm([pairwiseOk('B'), MALFORMED_PAIRWISE, MALFORMED_PAIRWISE])
  const host = createServerHost(
    { persistHistory: true },
    {
      llm: firstLlm as never,
      services: { storageDomain: storage, agentDefaultModel: defaultModel('deepseek', 'chat') },
    },
  )
  host.load()
  const chainId = await saveCompareChain(host, 'chain-compare-persisted-prompt')
  const partialRes = await invokeRpc(host, RPC_ENDPOINT_EVALUATE, comparePayload({ level: 'strict', chainId }))
  assert.equal(partialRes.ok, true)
  if (!partialRes.ok) return
  const partial = (partialRes.value as EvaluatePromptResult).evaluation
  assert.equal(partial.status, 'partial')
  assert.equal(partial.persisted, true)
  assert.equal(partial.pairwise?.length, 1)

  const retryLlm = scriptedCompareLlm([pairwiseOk('A'), pairwiseOk('B'), compareSummary()])
  const retryHost = createServerHost(
    { persistHistory: true },
    {
      llm: retryLlm as never,
      services: { storageDomain: storage, agentDefaultModel: defaultModel('deepseek', 'chat') },
    },
  )
  retryHost.load()
  const retryRes = await invokeRpc(
    retryHost,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({
      retryEvaluationId: partial.id,
      chainId,
      level: undefined,
      prompt: '请写一份不同主题的测试报告，并列出验收标准',
    }),
  )
  assert.equal(retryRes.ok, true)
  if (!retryRes.ok) return
  const retried = (retryRes.value as EvaluatePromptResult).evaluation
  assert.equal(retried.status, 'complete')
  assert.equal(retryLlm.calls.length, 3)
  assert.equal(retried.pairwise?.length, 2)
  assert.notDeepEqual(retried.pairwise?.[0], partial.pairwise?.[0])
  host.dispose()
  retryHost.dispose()
})

test('compare 服务：持久化 partial 重试裁判模型变化时拒绝复用旧成对评判并重跑完整子项', async () => {
  const storage = createSharedStorage()
  const firstLlm = scriptedCompareLlm([pairwiseOk('B'), MALFORMED_PAIRWISE, MALFORMED_PAIRWISE])
  const host = createServerHost(
    { persistHistory: true },
    {
      llm: firstLlm as never,
      services: { storageDomain: storage, agentDefaultModel: defaultModel('deepseek', 'chat') },
    },
  )
  host.load()
  const chainId = await saveCompareChain(host, 'chain-compare-persisted-judge')
  const partialRes = await invokeRpc(host, RPC_ENDPOINT_EVALUATE, comparePayload({ level: 'strict', chainId }))
  assert.equal(partialRes.ok, true)
  if (!partialRes.ok) return
  const partial = (partialRes.value as EvaluatePromptResult).evaluation
  assert.equal(partial.status, 'partial')

  const retryLlm = scriptedCompareLlm([pairwiseOk('A'), pairwiseOk('B'), compareSummary()])
  retryLlm.listModels = async () => [
    { id: 'chat', name: 'Chat' },
    { id: 'chat-2', name: 'Chat 2' },
  ]
  const retryHost = createServerHost(
    { persistHistory: true },
    {
      llm: retryLlm as never,
      services: { storageDomain: storage, agentDefaultModel: defaultModel('deepseek', 'chat') },
    },
  )
  retryHost.load()
  const retryRes = await invokeRpc(
    retryHost,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({
      retryEvaluationId: partial.id,
      chainId,
      level: undefined,
      provider: 'deepseek',
      model: 'chat-2',
    }),
  )
  assert.equal(retryRes.ok, true)
  if (!retryRes.ok) return
  const retried = (retryRes.value as EvaluatePromptResult).evaluation
  assert.equal(retried.status, 'complete')
  assert.equal(retried.judge?.model, 'chat-2')
  assert.equal(retryLlm.calls.length, 3)
  assert.equal(retried.pairwise?.length, 2)
  assert.notDeepEqual(retried.pairwise?.[0], partial.pairwise?.[0])
  host.dispose()
  retryHost.dispose()
})

test('compare 服务：无 chainId 的严格档 partial 在实例缓存内按失败项局部重试且不回填旧 chainId', async () => {
  const storage = createSharedStorage()
  const llm = scriptedCompareLlm([
    pairwiseOk('B'),
    MALFORMED_PAIRWISE,
    MALFORMED_PAIRWISE,
    pairwiseOk('A'),
    compareSummary(),
  ])
  const host = createServerHost(
    { persistHistory: true },
    {
      llm: llm as never,
      services: { storageDomain: storage, agentDefaultModel: defaultModel('deepseek', 'chat') },
    },
  )
  host.load()
  const partialRes = await invokeRpc(host, RPC_ENDPOINT_EVALUATE, comparePayload({ level: 'strict' }))
  assert.equal(partialRes.ok, true)
  if (!partialRes.ok) return
  const partial = (partialRes.value as EvaluatePromptResult).evaluation
  assert.equal(partial.status, 'partial')
  assert.equal(partial.persisted, false)
  assert.equal(partial.pairwise?.length, 1)

  const retryRes = await invokeRpc(
    host,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({ retryEvaluationId: partial.id, level: undefined }),
  )
  assert.equal(retryRes.ok, true)
  if (!retryRes.ok) return
  const retriedValue = retryRes.value as EvaluatePromptResult
  const retried = retriedValue.evaluation
  assert.equal(retried.status, 'complete')
  assert.equal(retryRes.ok && llm.calls.length, 5)
  assert.deepEqual(retried.pairwise?.[0], partial.pairwise?.[0])
  assert.notEqual(retried.chainId, partial.chainId)
  assert.equal(retriedValue.persisted, false)
  host.dispose()
})

test('compare 服务：重试输入指纹变化时拒绝复用旧成对评判并重跑完整子项', async () => {
  const llm = scriptedCompareLlm([
    pairwiseOk('B'),
    MALFORMED_PAIRWISE,
    MALFORMED_PAIRWISE,
    pairwiseOk('A'),
    pairwiseOk('B'),
    compareSummary(),
  ])
  const host = createServerHost(
    { persistHistory: false },
    { llm: llm as never, services: { agentDefaultModel: defaultModel('deepseek', 'chat') } },
  )
  host.load()
  const partialRes = await invokeRpc(host, RPC_ENDPOINT_EVALUATE, comparePayload({ level: 'strict' }))
  assert.equal(partialRes.ok, true)
  if (!partialRes.ok) return
  const partial = (partialRes.value as EvaluatePromptResult).evaluation
  assert.equal(partial.status, 'partial')

  const retryRes = await invokeRpc(
    host,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({
      retryEvaluationId: partial.id,
      level: undefined,
      prompt: '请写一份不同主题的测试报告，并列出验收标准',
    }),
  )
  assert.equal(retryRes.ok, true)
  if (!retryRes.ok) return
  const retried = (retryRes.value as EvaluatePromptResult).evaluation
  assert.equal(retried.status, 'complete')
  assert.equal(llm.calls.length, 6)
  assert.equal(retried.pairwise?.length, 2)
  host.dispose()
})

test('compare 服务：携带已 complete 的 retryEvaluationId 不复用跳过而重跑完整子项', async () => {
  const storage = createSharedStorage()
  const llm = scriptedCompareLlm([
    pairwiseOk('B'),
    pairwiseOk('A'),
    compareSummary(),
    pairwiseOk('B'),
    pairwiseOk('A'),
    compareSummary(),
  ])
  const host = createServerHost(
    { persistHistory: true },
    {
      llm: llm as never,
      services: { storageDomain: storage, agentDefaultModel: defaultModel('deepseek', 'chat') },
    },
  )
  host.load()
  const emptyChain = createChain({
    id: 'chain-complete-rerun',
    originalPrompt: '请写一份测试报告',
    mode: 'user',
    now: 1000,
  })
  const chain = appendVersion(emptyChain, {
    source: 'optimize',
    templateId: 'builtin-optimize-user',
    generatedContent: '请写一份测试报告，并列出验收标准',
    aborted: false,
    usage: null,
    durationMs: 10,
    ttftMs: 5,
    provider: 'deepseek',
    model: 'chat',
    createdAt: 1001,
  })?.chain
  assert.ok(chain)
  assert.equal((await invokeRpc(host, RPC_ENDPOINT_HISTORY_SAVE, { chain })).ok, true)
  const firstRes = await invokeRpc(
    host,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({ level: 'strict', chainId: 'chain-complete-rerun' }),
  )
  assert.equal(firstRes.ok, true)
  if (!firstRes.ok) return
  const complete = (firstRes.value as EvaluatePromptResult).evaluation
  assert.equal(complete.status, 'complete')
  assert.equal(llm.calls.length, 3)

  const retryRes = await invokeRpc(
    host,
    RPC_ENDPOINT_EVALUATE,
    comparePayload({ retryEvaluationId: complete.id, level: undefined }),
  )
  assert.equal(retryRes.ok, true)
  if (!retryRes.ok) return
  const retried = (retryRes.value as EvaluatePromptResult).evaluation
  assert.equal(retried.status, 'complete')
  assert.equal(llm.calls.length, 6)
  assert.equal(retried.pairwise?.length, 2)
  host.dispose()
})

test('compare 服务：清空历史或切换隐私模式后实例缓存失效并重跑完整子项', async () => {
  for (const invalidate of ['clear', 'privacy'] as const) {
    const llm = scriptedCompareLlm([
      pairwiseOk('B'),
      MALFORMED_PAIRWISE,
      MALFORMED_PAIRWISE,
      pairwiseOk('B'),
      pairwiseOk('A'),
      compareSummary(),
    ])
    const storage = createSharedStorage()
    const host = createServerHost(
      { persistHistory: true },
      {
        llm: llm as never,
        services: { storageDomain: storage, agentDefaultModel: defaultModel('deepseek', 'chat') },
      },
    )
    host.load()
    const partialRes = await invokeRpc(host, RPC_ENDPOINT_EVALUATE, comparePayload({ level: 'strict' }))
    assert.equal(partialRes.ok, true)
    if (!partialRes.ok) return
    const partial = (partialRes.value as EvaluatePromptResult).evaluation
    assert.equal(partial.status, 'partial')
    if (invalidate === 'clear') {
      const cleared = await invokeRpc(host, RPC_ENDPOINT_HISTORY_CLEAR, null)
      assert.equal(cleared.ok, true)
    } else {
      host.update({ persistHistory: false })
    }
    const retryRes = await invokeRpc(
      host,
      RPC_ENDPOINT_EVALUATE,
      comparePayload({ retryEvaluationId: partial.id, level: 'strict' }),
    )
    assert.equal(retryRes.ok, true)
    if (!retryRes.ok) return
    const retried = (retryRes.value as EvaluatePromptResult).evaluation
    assert.equal(retried.status, 'complete')
    assert.equal(llm.calls.length, 6)
    assert.equal(retried.pairwise?.length, 2)
    host.dispose()
  }
})

test('compare 服务：AB/BA 双双失败时诊断层级与原始输出对齐首个失败项', async () => {
  const llm = scriptedCompareLlm([MALFORMED_PAIRWISE, MALFORMED_PAIRWISE, MALFORMED_PAIRWISE, MALFORMED_PAIRWISE])
  const host = createServerHost(
    {},
    { llm: llm as never, services: { agentDefaultModel: defaultModel('deepseek', 'chat') } },
  )
  host.load()
  const result = await invokeRpc(host, RPC_ENDPOINT_EVALUATE, comparePayload({ level: 'strict' }))
  assert.equal(result.ok, true)
  if (!result.ok) return
  const record = (result.value as EvaluatePromptResult).evaluation
  assert.equal(record.status, 'partial')
  assert.equal(record.failedItems?.length, 2)
  assert.equal(record.failedItems?.[0]?.item, 'pairwise-ab')
  assert.equal(record.failedItems?.[1]?.item, 'pairwise-ba')
  assert.equal(record.diagnostic?.failedLevel, 2)
  assert.equal(record.diagnostic?.errorCode, record.failedItems?.[0]?.reason)
  assert.equal(record.rawOutput, MALFORMED_PAIRWISE)
  assert.equal(llm.calls.length, 4)
  host.dispose()
})

test('compare 服务：成对评判首次畸形 JSON 触发 1 次纠错重试并恢复成功，聚合真实用量与 retryCount', async () => {
  const llm = scriptedCompareLlm([pairwiseOk('B'), MALFORMED_PAIRWISE, pairwiseOk('A'), compareSummary()])
  const host = createServerHost(
    {},
    { llm: llm as never, services: { agentDefaultModel: defaultModel('deepseek', 'chat') } },
  )
  host.load()
  const result = await invokeRpc(host, RPC_ENDPOINT_EVALUATE, comparePayload({ level: 'strict' }))
  assert.equal(result.ok, true)
  if (!result.ok) return
  const value = result.value as EvaluatePromptResult
  const record = value.evaluation
  assert.equal(record.status, 'complete')
  assert.equal(llm.calls.length, 4)
  assert.equal(value.retryCount, 1)
  assert.deepEqual(record.usage, { inputTokens: 40, outputTokens: 20, totalTokens: 60 })
  assert.equal(record.diagnostic, undefined)
  assert.equal(record.rawOutput, undefined)
  const ab = record.pairwise?.find((item) => item.order === 'ab')
  const ba = record.pairwise?.find((item) => item.order === 'ba')
  assert.deepEqual(ab?.usage, { inputTokens: 10, outputTokens: 5, totalTokens: 15 })
  assert.deepEqual(ba?.usage, { inputTokens: 20, outputTokens: 10, totalTokens: 30 })
  const correctionCall = llm.calls[2]!
  const correctionTexts = messageTexts(correctionCall)
  assert.equal(correctionTexts.length, 3)
  assert.ok(correctionTexts[2]?.includes('结构校验'))
  assert.ok(correctionTexts[2]?.includes('JSON_SCANNER_MISS'))
  host.dispose()
})

test('compare 服务：标准档唯一调用失败标记 degraded 并保留 rawOutput、failedLevel 与真实用量', async () => {
  const llm = scriptedCompareLlm([MALFORMED_PAIRWISE, MALFORMED_PAIRWISE])
  const host = createServerHost(
    {},
    { llm: llm as never, services: { agentDefaultModel: defaultModel('deepseek', 'chat') } },
  )
  host.load()
  const result = await invokeRpc(host, RPC_ENDPOINT_EVALUATE, comparePayload())
  assert.equal(result.ok, true)
  if (!result.ok) return
  const value = result.value as EvaluatePromptResult
  const record = value.evaluation
  assert.equal(record.status, 'degraded')
  assert.equal(record.level, 'standard')
  assert.equal(record.failedItems?.[0]?.item, 'standard')
  assert.equal(record.rawOutput, MALFORMED_PAIRWISE)
  assert.equal(record.diagnostic?.failedLevel, 2)
  assert.equal(record.diagnostic?.errorCode, 'JSON_SCANNER_MISS')
  assert.equal(record.diagnostic?.retryCount, 1)
  assert.equal(value.retryCount, 1)
  assert.deepEqual(record.usage, { inputTokens: 20, outputTokens: 10, totalTokens: 30 })
  host.dispose()
})
