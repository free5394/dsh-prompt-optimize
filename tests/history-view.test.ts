import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appendVersion, createChain, editVersion, type VersionChain } from '../src/core/state/versions.ts'
import {
  filterHistoryChains,
  formatHistoryTime,
  historyLatestVersion,
  historyModeLabel,
  historySourceKind,
  historySourceLabel,
  historyTemplateName,
  isInHistoryRange,
} from '../src/client/workbench/history-view.ts'

const t = ((key: string, params?: Record<string, string | number>) => {
  const map: Record<string, string> = {
    modeSystem: '系统提示词',
    modeUser: '用户提示词',
    histSrcModel: '模型生成',
    histSrcIter: '迭代',
    histSrcCopy: `复制自原链 v${params?.n ?? '?'}`,
  }
  return map[key] ?? key
}) as never

function chainAt(
  id: string,
  at: number,
  input?: { original?: string; generated?: string; kind?: 'optimize' | 'iterate'; feedback?: string },
) {
  const empty = createChain({ id, originalPrompt: input?.original ?? `原文 ${id}`, mode: 'user', now: at })
  const base = input?.kind === 'iterate' ? { ...empty, mode: 'system' as const } : empty
  const first = appendVersion(base, {
    source: 'optimize',
    templateId: 'builtin-optimize-user',
    generatedContent: input?.generated ?? `结果 ${id}`,
    aborted: false,
    usage: null,
    durationMs: 10,
    ttftMs: 5,
    provider: 'p',
    model: 'm',
    createdAt: at,
    ...(input?.feedback ? { feedback: input.feedback } : {}),
  })
  assert.ok(first)
  if (input?.kind !== 'iterate') return first.chain
  const second = appendVersion(first.chain, {
    source: 'iterate',
    templateId: 'builtin-iterate-targeted',
    generatedContent: `迭代结果 ${id}`,
    aborted: false,
    usage: null,
    durationMs: 10,
    ttftMs: 5,
    provider: 'p',
    model: 'm',
    feedback: input?.feedback ?? '更正式',
    createdAt: at + 10,
  })
  assert.ok(second)
  return second.chain
}

test('时间范围按本地自然日划分：今天 / 昨天 / 近 7 天 / 全部', () => {
  const now = new Date(2026, 11, 31, 10, 0, 0).getTime()
  const today = new Date(2026, 11, 31, 0, 5).getTime()
  const yesterday = new Date(2026, 11, 30, 23, 55).getTime()
  const week = new Date(2026, 11, 25, 12, 0).getTime()
  const older = new Date(2026, 11, 24, 12, 0).getTime()
  assert.equal(isInHistoryRange(today, 'today', now), true)
  assert.equal(isInHistoryRange(yesterday, 'today', now), false)
  assert.equal(isInHistoryRange(yesterday, 'yesterday', now), true)
  assert.equal(isInHistoryRange(week, 'week', now), true)
  assert.equal(isInHistoryRange(older, 'week', now), false)
  assert.equal(isInHistoryRange(older, 'all', now), true)
})

test('筛选组合：关键词覆盖模板名、原文、微调生效文本与迭代说明，范围过滤保持倒序', () => {
  const now = new Date(2026, 11, 31, 10, 0, 0).getTime()
  const newer = chainAt('newer', new Date(2026, 11, 31, 9, 0).getTime(), {
    original: '写一封项目周报',
    kind: 'iterate',
    feedback: '语气更正式',
  })
  let edited = chainAt('edited', new Date(2026, 11, 30, 9, 0).getTime(), {
    original: '旧提示词',
    generated: '生成正文',
  })
  edited = editVersion(edited, edited.versions[0]?.id ?? '', '微调后的独特文本')
  const older = chainAt('older', new Date(2026, 11, 20, 9, 0).getTime(), { original: '古老提示词' })
  const chains = [newer, edited, older]

  const byTemplate = filterHistoryChains(chains, { query: '系统提示词', range: 'all', now })
  assert.deepEqual(
    byTemplate.map((chain) => chain.id),
    ['newer'],
  )
  const byEdit = filterHistoryChains(chains, { query: '独特文本', range: 'all', now })
  assert.deepEqual(
    byEdit.map((chain) => chain.id),
    ['edited'],
  )
  assert.equal(filterHistoryChains(chains, { query: '生成正文', range: 'all', now }).length, 0)
  const byFeedback = filterHistoryChains(chains, { query: '更正式', range: 'all', now })
  assert.deepEqual(
    byFeedback.map((chain) => chain.id),
    ['newer'],
  )
  const byQuote = filterHistoryChains(chains, { query: '周报', range: 'today', now })
  assert.deepEqual(
    byQuote.map((chain) => chain.id),
    ['newer'],
  )
  assert.equal(filterHistoryChains(chains, { query: '', range: 'yesterday', now }).length, 1)
  assert.equal(filterHistoryChains(chains, { query: '  ', range: 'all', now }).length, 3)
})

test('时间格式同年省略年份并补齐两位，跨年显示完整年份', () => {
  const now = new Date(2026, 11, 31, 10, 0, 0).getTime()
  const sameYear = new Date(2026, 11, 30, 9, 5).getTime()
  const otherYear = new Date(2025, 0, 2, 3, 4).getTime()
  assert.equal(formatHistoryTime(sameYear, now), '12-30 09:05')
  assert.equal(formatHistoryTime(sameYear, now, { includeSeconds: true }), '12-30 09:05:00')
  assert.equal(formatHistoryTime(otherYear, now), '2025-01-02 03:04')
})

test('来源与模板本地化标签：模型生成 / 迭代 / 复制新链与未知模板回退', () => {
  const chain = chainAt('c', 1000, { kind: 'iterate' })
  const [first, latest] = chain.versions
  assert.ok(first && latest)
  assert.equal(historySourceKind(first), 'model')
  assert.equal(historySourceKind(latest), 'iter')
  assert.equal(historySourceLabel(first, t), '模型生成')
  assert.equal(historySourceLabel(latest, t), '迭代')
  const copied = { ...latest, id: 'copy', source: 'copy' as const, copiedFrom: { chainId: 'c', version: 2 } }
  assert.equal(historySourceKind(copied), 'copy')
  assert.equal(historySourceLabel(copied, t), '复制自原链 v2')
  assert.equal(historyModeLabel(chain, t), '系统提示词')
  assert.equal(historyLatestVersion(chain)?.version, 2)
  assert.equal(historyTemplateName('builtin-optimize-user', 'zh'), '默认通用优化')
  assert.equal(historyTemplateName('unknown-template', 'zh'), 'unknown-template')
})

test('空链取最新版本返回 undefined 且不影响模板名回退', () => {
  const empty: VersionChain = createChain({ id: 'empty', originalPrompt: 'x', mode: 'user', now: 1 })
  assert.equal(historyLatestVersion(empty), undefined)
})
