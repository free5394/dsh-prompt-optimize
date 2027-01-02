import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { Readable } from 'node:stream'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium, type Browser } from 'playwright-core'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { apply, PromptStudioIcon, PromptStudioPage, shellStyles, StudioErrorBoundary } from '../src/client/index.ts'
import { createTranslate, en, NS, zh, type Translate } from '../src/client/locales.ts'
import { Switch } from '../src/client/primitives/index.ts'
import { EvaluationPane, togglePatchSelection } from '../src/client/workbench/EvaluationPane.ts'
import { ComparePane, defaultRightSelection } from '../src/client/workbench/ComparePane.ts'
import { InputPane } from '../src/client/workbench/InputPane.ts'
import { IterationBar } from '../src/client/workbench/IterationBar.ts'
import { createWorkbenchState } from '../src/core/state/workbench.ts'
import {
  applyCompareEvent,
  emptyCompareState,
  finalizeCompareState,
  isCompareInputIncomplete,
  mergeCompareVariables,
  pickLatestForChain,
  readComparePreference,
  resolveCompareSideSelections,
  writeComparePreference,
} from '../src/client/workbench/useEvaluation.ts'
import { EVALUATION_TEMPLATE_IDS, type EvaluationRecord } from '../src/shared/evaluation.ts'
import { createCompareStreamHandler, createStreamHandler } from '../src/server/routes.ts'
import type { GatewayDeps } from '../src/server/gateway.ts'
import { COMPARE_STREAM_ROUTE_PATH, PANEL_ID, STREAM_ROUTE_PATH } from '../src/shared/contract.ts'
import { browserPath, sandboxArgs } from '../scripts/lib/chromium.mjs'
import { createClientHost } from './fixtures/client-host.ts'
import { createQuickEntryButton } from '../src/client/quick-entry/QuickEntryButton.ts'
import { createQuickEntryHost } from '../src/client/quick-entry/host.ts'
import { PromptStudioController, type QuickEntryHost } from '../src/client/workbench/controller.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const translateZh = createTranslate('zh')
const translateEn = createTranslate('en')
const noop = (): void => {}

test('工作台初始态按原型呈现完整表单，静态预检为真实空态且评估页签可切换', () => {
  const markup = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh }))
  assert.match(markup, /<main class="po-root" lang="zh-CN">/)
  assert.ok(markup.includes(zh.panelTitle))
  assert.ok(markup.includes(zh.eyebrow))
  assert.ok(markup.includes(zh.emptyTitle))
  assert.ok(markup.includes(zh.submit))
  assert.ok(markup.includes(zh.modeUser))
  assert.ok(markup.includes(zh.templateLabel))
  assert.ok(markup.includes(zh.modelLabel))
  assert.ok(markup.includes(zh.inputLabel))
  assert.ok(!markup.includes('{count}'))
  assert.ok(!markup.includes('{max}'))
  assert.ok(markup.includes('Layer 1 · 静态预检'))
  assert.ok(markup.includes(zh.precheckIdle))
  assert.ok(!markup.includes(zh.precheckStructureOk))
  assert.ok(!markup.includes('已冻结快照'))
  assert.ok(!markup.includes('>恢复<'))
  assert.match(markup, /<textarea id="po-input" data-testid="input-textarea"/)
  assert.match(markup, /data-testid="input-precheck"/)
  assert.match(markup, /data-testid="input-evaluate"/)
  assert.match(markup, /class="po-seg" role="group"/)
  assert.match(markup, /aria-pressed="true"/)
  assert.match(markup, /0 \/ 20,000 字/)
  assert.match(markup, /最多 20,000 字/)
  assert.match(markup, /class="po-btn po-btn-lg po-btn-primary" data-testid="input-start" disabled="">开始优化/)
  assert.match(
    markup,
    /<button type="button" role="tab" aria-selected="false" aria-controls="po-result-panel" class="po-tab" data-testid="tab-evaluate"><span class="po-tabnum">2<\/span>评估报告/,
  )
  assert.match(
    markup,
    /<button type="button" role="tab" aria-selected="false" aria-controls="po-result-panel" class="po-tab" data-testid="tab-compare"><span class="po-tabnum">3<\/span>对比实测/,
  )
  assert.match(markup, /<nav class="po-bottomnav" aria-label="底部导航">/)
  // 隐藏态 Toast 不得常驻「已复制」文本，避免屏幕阅读器误读
  assert.match(markup, /<div class="po-toast" role="status" aria-live="polite"><\/div>/)
})

test('空态提供 3 个零 Token 一键示例胶囊与纸面插画', () => {
  const markup = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh }))
  const pills = markup.match(/class="po-pill"/g) ?? []
  assert.equal(pills.length, 6)
  assert.ok(markup.includes(zh.sampleLabel1))
  assert.ok(markup.includes(zh.sampleLabel2))
  assert.ok(markup.includes(zh.sampleLabel3))
  assert.ok(markup.includes(zh.emptyFoot))
  assert.ok(markup.includes(zh.emptySub))
  assert.match(markup, /class="po-emptyart"/)
})

test('文案和主题色调由宿主决定，styles.ts 零硬编码色值且包含安全区与光标规则', () => {
  const html = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh }))
  assert.ok(!/#[0-9a-f]{3,8}\b|\brgba?\(/i.test(html))
  const css = shellStyles()
  // 严禁硬编码十六进制色、rgba/rgb 函数与 --dsw-static-* 静态令牌
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(css), false, 'styles.ts 不得包含硬编码 hex 色值')
  assert.equal(/\brgba?\(/i.test(css), false, 'styles.ts 不得包含硬编码 rgb/rgba 色值')
  assert.equal(/--dsw-static-/.test(css), false, 'styles.ts 不得引用 --dsw-static-* 令牌')
  const { tokens } = JSON.parse(
    readFileSync(new URL('../docs/evidence/host-tokens.json', import.meta.url), 'utf8'),
  ) as { tokens: { name: string }[] }
  const exported = new Set(tokens.map((token) => token.name))
  const referenced = new Set(
    [...css.matchAll(/var\((--dsw-alias-[\w-]+)\)/g)].flatMap((match) => (match[1] ? [match[1]] : [])),
  )
  assert.ok(referenced.size > 0)
  for (const token of referenced) assert.ok(exported.has(token), `styles.ts 引用了宿主未导出令牌 ${token}`)
  // 安全区、光标与底栏导航必须存在，且不得保留低对比禁用主按钮覆写
  assert.ok(css.includes('--dsh-frame-leading-clearance'))
  assert.ok(css.includes('--dsh-frame-top-clearance'))
  assert.ok(css.includes('.po-resulttext .po-caret'))
  assert.ok(css.includes('.po-bottomnav'))
  assert.equal(css.includes('.po-btn-primary[disabled]'), false)
})

test('桌面双栏 42/58，窄屏单列，焦点环可见', () => {
  const css = shellStyles()
  assert.match(css, /\.po-wb-grid\s*\{[^}]*grid-template-columns:\s*42fr\s+58fr/)
  assert.match(css, /@container po-appframe \(max-width: 957px\)\s*\{[\s\S]*?\.po-wb-grid\s*\{[^}]*1fr/)
  assert.match(css, /:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--dsw-alias-border-selected\)/)
  assert.match(css, /@container po-appframe \(max-width: 760px\)/)
  assert.match(css, /prefers-reduced-motion/)
})

test('入口图标是 currentColor 绘制的 20px SVG', () => {
  const html = renderToStaticMarkup(React.createElement(PromptStudioIcon))
  assert.match(html, /viewBox="0 0 36 36"/)
  assert.match(html, /width="20"/)
  assert.match(html, /fill="currentColor"/)
  assert.match(html, /aria-hidden="true"/)
})

test('中英字典的键集合一致且没有空项', () => {
  assert.deepEqual(Object.keys(zh).toSorted(), Object.keys(en).toSorted())
  for (const value of Object.values(zh)) assert.ok(value.length > 0)
  for (const value of Object.values(en)) assert.ok(value.length > 0)
})

test('Switch 原语具备 role="switch" 与 aria-checked 无障碍语义', () => {
  const html = renderToStaticMarkup(
    React.createElement(Switch, { checked: true, onChange: () => {}, label: '保留历史', disabled: false }),
  )
  assert.match(html, /role="switch"/)
  assert.match(html, /aria-checked="true"/)
  assert.match(html, /aria-label="保留历史"/)
})

test('实时双语：宿主语言快照为英文时渲染英文文案', () => {
  const localeSource = {
    getSnapshot: () => ({ active: 'en', revision: 1 }),
    subscribe: () => () => {},
  }
  const html = renderToStaticMarkup(
    React.createElement(PromptStudioPage, { t: translateEn, localeSource, initialLanguage: 'zh' }),
  )
  assert.match(html, /<main class="po-root" lang="en-US">/)
  assert.ok(html.includes(en.submit))
  assert.ok(html.includes(en.emptyTitle))
  assert.ok(html.includes(en.emptySub))
  assert.ok(!html.includes(zh.emptySub))
})

test('渲染错误保留壳内兜底，重试只复位边界状态不刷新宿主页', () => {
  const rescued = new Error('实验渲染失败')
  assert.deepEqual(StudioErrorBoundary.getDerivedStateFromError(rescued), { failed: true })
  const boundary = new StudioErrorBoundary({ t: translateEn, children: null })
  let nextState: { failed: boolean } | undefined
  boundary.setState = (partial) => {
    nextState = partial as { failed: boolean }
  }
  assert.equal(boundary.render(), null)
  boundary.state = StudioErrorBoundary.getDerivedStateFromError(rescued)
  const fallback = boundary.render() as React.ReactElement<{
    children: React.ReactElement<{ children: { props: { onRetry: () => void } } }>
  }>
  const markup = renderToStaticMarkup(React.createElement(() => fallback))
  assert.ok(markup.includes(en.errorTitle))
  assert.ok(markup.includes(en.retry))
  assert.match(markup, /role="alert"/)
  fallback.props.children.props.children.props.onRetry()
  assert.deepEqual(nextState, { failed: false })
})

test('主面板与侧栏同键注册，生命周期可分离释放', () => {
  const host = createClientHost(translateZh)
  apply(host.ctx)
  assert.equal(host.dictionaryCount, 1)
  assert.equal(host.registrations.length, 3)
  assert.equal(host.registrations[0]?.name, 'main')
  assert.equal(host.registrations[0]?.key, PANEL_ID)
  assert.equal(host.registrations[1]?.name, 'conversation.input.left')
  assert.equal(host.registrations[1]?.id, 'prompt-studio-quick-entry')
  assert.equal(host.registrations[2]?.name, 'sidebar.panellist')
  assert.equal(host.registrations[2]?.id, PANEL_ID)
  assert.equal(host.registrations[2]?.label?.(), zh.panelTitle)
  assert.equal(host.registrations[0]?.locale, NS)
  assert.deepEqual(host.effectLabels, [
    'prompt-studio: styles',
    'prompt-studio: dictionaries',
    'prompt-studio: controller',
    'prompt-studio: main view',
    'prompt-studio: quick entry',
    'prompt-studio: sidebar entry',
  ])
  host.disposeOne('prompt-studio: main view')
  assert.equal(host.registrations.length, 2)
  assert.equal(host.dictionaryCount, 1)
  host.dispose()
  assert.equal(host.dictionaryCount, 0)
  assert.equal(host.registrations.length, 0)
})

test('槽位 disposer 可重复调用，不会误删相邻注册', () => {
  const host = createClientHost(translateZh)
  apply(host.ctx)
  const disposeMain = host.disposeOne('prompt-studio: main view')
  disposeMain?.()
  const remaining = host.registrations[0]
  assert.equal(host.registrations.length, 2)
  assert.equal(remaining?.name, 'conversation.input.left')
  const disposeQuickEntry = host.disposeOne('prompt-studio: quick entry')
  disposeQuickEntry?.()
  assert.equal(host.registrations.length, 1)
  assert.equal(host.registrations[0]?.name, 'sidebar.panellist')
  const disposeSidebar = host.disposeOne('prompt-studio: sidebar entry')
  disposeSidebar?.()
  assert.equal(host.registrations.length, 0)
})

test('渲染内容保持原型语义结构，装饰元素可访问', () => {
  const html = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh }))
  assert.match(html, /<header class="po-topbar">/)
  assert.match(html, /<nav class="po-topnav" aria-label="主导航">/)
  assert.match(html, /<section class="po-panel po-panel-input" aria-labelledby="po-input-label">/)
  assert.match(html, /<div class="po-wb-right">/)
  assert.match(html, /role="tablist"/)
  assert.match(html, /role="tabpanel"/)
  assert.match(html, /class="po-pane po-pane-empty"/)
  for (const tag of html.match(/<svg[^>]*>/g) ?? []) {
    assert.ok(/aria-hidden="true"/.test(tag) || /role="img"/.test(tag))
  }
})

const weird: Translate = (key, params) => {
  if (key === 'inputHint') return `${params?.count}/${params?.max}`
  return zh[key] ?? ''
}

test('未知或畸形文案键不会让界面渲染出 undefined', () => {
  const html = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: weird }))
  assert.ok(html.includes('0/20,000'))
  assert.ok(!html.includes('undefined'))
})

// ==================== React 19 浏览器端到端交互测试 ====================

let e2eBrowser: Browser | undefined
let e2eServer: Server | undefined
let e2eOrigin = ''
let e2eBundle = ''
let streamCalls = 0
let lastStreamBody: Record<string, unknown> | null = null
let streamMode: 'normal' | 'slow-abortable' | 'slow-empty' = 'normal'
let lastUpstreamAborted = false
let releaseSlowStream: (() => void) | null = null

function testConfig() {
  return {
    defaultMode: 'user' as const,
    defaultTemplateId: 'builtin-optimize-user',
    maxInputChars: 120,
    persistHistory: true,
  }
}

async function ensureE2eEnv(): Promise<{ browser: Browser; origin: string }> {
  if (e2eBrowser && e2eServer) return { browser: e2eBrowser, origin: e2eOrigin }

  const harnessEntry = `
    import React, { useState } from 'react'
    import { createRoot } from 'react-dom/client'
    import { PromptStudioPage, shellStyles } from './src/client/index.ts'
    import { PromptStudioController } from './src/client/workbench/controller.ts'
    import { createTranslate } from './src/client/locales.ts'
    import { Switch } from './src/client/primitives/index.ts'

    const styleEl = document.createElement('style')
    styleEl.textContent = shellStyles()
    document.head.append(styleEl)

    function App() {
      const params = new URLSearchParams(location.search)
      const scenario = params.get('scenario') || 'normal'
      const lang = params.get('lang') === 'en' ? 'en' : 'zh'
      const [checked, setChecked] = useState(false)
      const [disabledChecked, setDisabledChecked] = useState(false)
      const t = createTranslate(lang)
      const runtime = {
        defaultMode: 'user',
        defaultTemplateId: 'builtin-optimize-user',
        maxInputChars: scenario === 'tiny-limit' ? 120 : 20000,
        persistHistory: true,
      }
      const historyStore: any[] = []
      const historyEvaluations: any[] = []
      const calls = []
      const historyAbortProbe = { calls: 0, signals: [] as any[], slowResolved: false }
      let releaseSlowHistoryList: (() => void) | null = null
      const quick = {
        hostState: {
          sessions: { 'session-a': '来源草稿' } as Record<string, string>,
          main: 'session-a' as string | null,
          filled: [] as any[],
          notified: [] as string[],
          showCount: 0,
          opened: [] as string[],
        },
        controller: null as any,
      }
      ;(window as any).studioProbe = {
        historyStore,
        historyEvaluations,
        calls,
        runtime,
        historyAbort: historyAbortProbe,
        quick,
      }
      const historyEvalRecord = (id: string, score: number, createdAt: number) => {
        const chain = historyStore[0]
        return {
          id,
          chainId: chain?.id,
          createdAt,
          mode: 'compare',
          target: 'version',
          versionId: chain?.versions?.[0]?.id,
          status: 'complete',
          score,
          dimensions: [],
          advice: [],
          rawOutput: '',
          judge: { provider: 'deepseek', model: 'chat' },
        }
      }
      const connection = {
        rpc: {
          call: async (_channel: string, endpoint: string, payload: any, signal?: AbortSignal) => {
            calls.push({ endpoint, payload })
            if (endpoint === 'evaluate') {
              if (scenario === 'patch-eval') {
                return {
                  ok: true,
                  value: {
                    evaluation: {
                      id: 'eval-patch-1',
                      chainId: 'chain-patch',
                      createdAt: Date.now(),
                      mode: 'result',
                      status: 'complete',
                      score: 80,
                      dimensions: [{ id: 'clarity', quote: '', rationale: '结构清楚', level: 4 }],
                      advice: ['补充结尾'],
                      patchPlan: [
                        {
                          id: 'p1',
                          title: '替换结尾',
                          oldText: '最终改写结果',
                          newText: '最终改写结果（已修订）',
                          occurrence: 1,
                        },
                      ],
                      rawOutput: '',
                      judge: { provider: 'deepseek', model: 'chat' },
                    },
                    retryCount: 0,
                    persisted: false,
                  },
                }
              }
              return {
                ok: true,
                value: {
                  evaluation: {
                    id: 'eval-e2e-1',
                    chainId: 'chain-e2e',
                    createdAt: Date.now(),
                    mode: 'compare',
                    status: 'complete',
                    score: 78,
                    dimensions: [],
                    advice: ['缺陷甲：结论缺依据', '缺陷乙：未给下一步'],
                    rawOutput: '',
                    judge: { provider: 'deepseek', model: 'chat' },
                    level: 'standard',
                    verdict: {
                      winner: 'tie',
                      summary: '双方各有得失。',
                      stopRecommendation: 'continue',
                      confidence: 'medium',
                      conflictSignals: [],
                      stopSignals: [],
                    },
                  },
                  retryCount: 0,
                  persisted: false,
                },
              }
            }
            if (endpoint === 'config/update') {
              if (scenario === 'config-error') {
                return { ok: false, error: { code: 'prompt-studio/config-failed' } }
              }
              Object.assign(runtime, payload)
              return { ok: true, value: { config: { ...runtime } } }
            }
            if (endpoint === 'history/save') {
              const chain = payload.chain
              const index = historyStore.findIndex((item: any) => item.id === chain.id)
              if (index === -1) historyStore.push(chain)
              else historyStore[index] = chain
              if (scenario === 'history-evals' && historyEvaluations.length === 0 && chain.versions?.[0]) {
                const versionId = chain.versions[0].id
                historyEvaluations.push(
                  {
                    id: 'hist-eval-1',
                    chainId: chain.id,
                    createdAt: Date.now() - 2000,
                    mode: 'compare',
                    target: 'version',
                    versionId,
                    status: 'complete',
                    score: 80,
                    dimensions: [],
                    advice: [],
                    rawOutput: '',
                    judge: { provider: 'deepseek', model: 'chat' },
                  },
                  {
                    id: 'hist-eval-2',
                    chainId: chain.id,
                    createdAt: Date.now() - 1000,
                    mode: 'compare',
                    target: 'version',
                    versionId,
                    status: 'complete',
                    score: 95,
                    dimensions: [],
                    advice: [],
                    rawOutput: '',
                    judge: { provider: 'deepseek', model: 'chat' },
                  },
                )
              }
              return { ok: true, value: { chain } }
            }
            if (endpoint === 'history/list') {
              if (scenario === 'history-evals') {
                let waited = 0
                while (historyEvaluations.length === 0 && waited < 1000) {
                  await new Promise((resolve) => setTimeout(resolve, 10))
                  waited += 10
                }
              }
              if (scenario === 'history-abort') {
                historyAbortProbe.calls += 1
                historyAbortProbe.signals.push(signal)
                const listIndex = historyAbortProbe.calls
                if (listIndex === 1) {
                  await new Promise<void>((resolve) => {
                    releaseSlowHistoryList = resolve
                    setTimeout(resolve, 5000)
                  })
                  historyAbortProbe.slowResolved = true
                  return {
                    ok: true,
                    value: {
                      chains: [...historyStore],
                      evaluations: historyStore[0] ? [historyEvalRecord('eval-slow', 11, Date.now() + 1000)] : [],
                    },
                  }
                }
                if (listIndex === 2) {
                  let waited = 0
                  while (!historyStore[0] && waited < 1000) {
                    await new Promise((resolve) => setTimeout(resolve, 10))
                    waited += 10
                  }
                  const fastEvaluations = historyStore[0] ? [historyEvalRecord('eval-fast', 22, Date.now())] : []
                  setTimeout(() => releaseSlowHistoryList?.(), 80)
                  return { ok: true, value: { chains: [...historyStore], evaluations: fastEvaluations } }
                }
              }
              return { ok: true, value: { chains: [...historyStore], evaluations: [...historyEvaluations] } }
            }
            if (endpoint === 'history/delete') {
              const index = historyStore.findIndex((item: any) => item.id === payload.id)
              if (index !== -1) historyStore.splice(index, 1)
              return { ok: true, value: { deleted: index !== -1 } }
            }
            if (endpoint === 'history/clear') {
              historyStore.length = 0
              return { ok: true, value: { cleared: 0 } }
            }
            if (scenario === 'catalog-error') {
              return { ok: false, error: { code: 'prompt-studio/catalog-failed' } }
            }
            if (scenario === 'slow-catalog') {
              await new Promise((r) => setTimeout(r, 250))
            }
            return {
              ok: true,
              value: {
                defaultSelection: { provider: 'deepseek', model: 'chat', reasoningEffort: 'high' },
                models: [
                  {
                    provider: 'deepseek',
                    providerName: 'DeepSeek',
                    model: 'chat',
                    name: 'Chat',
                    reasoning: {
                      efforts: [
                        { id: 'low', name: 'Low' },
                        { id: 'high', name: 'High' },
                      ],
                      defaultEffort: 'high',
                    },
                  },
                  {
                    provider: 'deepseek',
                    providerName: 'DeepSeek',
                    model: 'reasoner',
                    name: 'Reasoner',
                    reasoning: {
                      efforts: [
                        { id: 'low', name: 'Low' },
                        { id: 'medium', name: 'Medium' },
                        { id: 'high', name: 'High' },
                      ],
                      defaultEffort: 'medium',
                    },
                  },
                  ...(scenario === 'no-effort-model'
                    ? [{ provider: 'deepseek', providerName: 'DeepSeek', model: 'plain', name: 'Plain' }]
                    : []),
                ],
                ...runtime,
              },
            }
          },
        },
      }
      if (scenario === 'switch') {
        return React.createElement(
          'div',
          { className: 'po-root', style: { padding: 20 } },
          React.createElement(Switch, { id: 'sw1', checked, onChange: setChecked, label: '保留历史' }),
          React.createElement(Switch, { id: 'sw2', checked: disabledChecked, onChange: setDisabledChecked, label: '已禁用', disabled: true }),
        )
      }
      if (scenario === 'quick-entry') {
        const [controller] = React.useState(() => {
          const host = {
            hasSession: (id: string) => Object.prototype.hasOwnProperty.call(quick.hostState.sessions, id),
            currentMainSessionId: () => quick.hostState.main,
            readDraft: (id: string) => quick.hostState.sessions[id],
            showWorkbench: () => {
              quick.hostState.showCount += 1
            },
            openSession: (id: string) => {
              quick.hostState.opened.push(id)
            },
            fillDraft: (id: string, text: string, notice: string) => {
              quick.hostState.filled.push({ id, text, notice })
              quick.hostState.sessions[id] = text
              quick.hostState.notified.push(notice)
              return true
            },
          }
          const created = new PromptStudioController({ connection, language: lang, translate: t, host })
          quick.controller = created
          return created
        })
        return React.createElement(PromptStudioPage, { t, connection, initialLanguage: lang, controller })
      }
      return React.createElement(PromptStudioPage, { t, connection, initialLanguage: lang })
    }

    createRoot(document.getElementById('root')).render(React.createElement(App))
  `
  const built = await build({
    absWorkingDir: root,
    stdin: { contents: harnessEntry, resolveDir: root, loader: 'ts' },
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  })
  e2eBundle = built.outputFiles[0]!.text

  const gatewayDeps: GatewayDeps = {
    llm: {
      listProviders: () => [{ id: 'deepseek', name: 'DeepSeek' }],
      listModels: async () => [
        { id: 'chat', name: 'Chat' },
        { id: 'reasoner', name: 'Reasoner' },
      ],
      stream(options) {
        streamCalls += 1
        lastUpstreamAborted = false
        const signal = options.signal as AbortSignal
        signal.addEventListener(
          'abort',
          () => {
            lastUpstreamAborted = true
            releaseSlowStream?.()
          },
          { once: true },
        )
        if (streamMode === 'slow-abortable') {
          return {
            async *[Symbol.asyncIterator]() {
              yield { type: 'text-delta', text: '部分已生成正文' }
              await new Promise<void>((resolve) => {
                releaseSlowStream = resolve
                setTimeout(resolve, 5000)
              })
            },
          }
        }
        // 空中断：先挂起、不产出任何正文，用于验证停止后不产生碎片版本。
        if (streamMode === 'slow-empty') {
          return {
            async *[Symbol.asyncIterator]() {
              await new Promise<void>((resolve) => {
                releaseSlowStream = resolve
                setTimeout(resolve, 5000)
              })
              yield* []
            },
          }
        }
        // 定向迭代请求返回不同的正文，便于端到端断言版本内容与 Diff。
        if (lastStreamBody?.templateId === 'builtin-iterate-targeted') {
          return {
            async *[Symbol.asyncIterator]() {
              yield { type: 'reasoning-delta', text: '迭代思考。' }
              yield { type: 'text-delta', text: '迭代后的第二版结果' }
              yield { type: 'usage', usage: { inputTokens: 30, outputTokens: 10, totalTokens: 40 } }
              yield { type: 'finish', reason: { kind: 'stop' } }
            },
          }
        }
        return {
          async *[Symbol.asyncIterator]() {
            yield { type: 'reasoning-delta', text: '原生思考。' }
            yield { type: 'text-delta', text: '你好<thi' }
            await new Promise((r) => setTimeout(r, 15))
            yield { type: 'text-delta', text: 'nk>标签思考</thi' }
            yield { type: 'text-delta', text: 'nk>最终改写结果' }
            yield { type: 'usage', usage: { inputTokens: 12, outputTokens: 8, totalTokens: 20 } }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      },
    },
    defaultModel: { currentSelection: () => ({ provider: 'deepseek', model: 'chat' }) },
  }
  const streamHandler = createStreamHandler(gatewayDeps, testConfig)
  const compareHandler = createCompareStreamHandler(gatewayDeps, testConfig)

  e2eServer = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/bundle.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' })
      res.end(e2eBundle)
      return
    }
    if ((url.pathname === STREAM_ROUTE_PATH || url.pathname === COMPARE_STREAM_ROUTE_PATH) && req.method === 'POST') {
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(chunk as Buffer)
      const raw = Buffer.concat(chunks)
      try {
        lastStreamBody = JSON.parse(raw.toString('utf8')) as Record<string, unknown>
      } catch {
        lastStreamBody = null
      }
      const abortController = new AbortController()
      res.on('close', () => {
        if (!res.writableEnded) abortController.abort()
      })
      const request = new Request(`http://127.0.0.1${url.pathname}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: raw,
        signal: abortController.signal,
      })
      const response = await (url.pathname === COMPARE_STREAM_ROUTE_PATH ? compareHandler : streamHandler)(request)
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()))
      if (response.body) {
        const nodeStream = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream<Uint8Array>)
        nodeStream.pipe(res)
      } else {
        res.end()
      }
      return
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html><head><meta charset="utf-8"><style>html,body,#root{margin:0;height:100%;}</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>',
    )
  })
  await new Promise<void>((resolve) => e2eServer!.listen(0, '127.0.0.1', resolve))
  const address = e2eServer.address() as AddressInfo
  e2eOrigin = `http://127.0.0.1:${address.port}`
  e2eBrowser = await chromium.launch({ executablePath: browserPath(), args: sandboxArgs(), headless: true })
  return { browser: e2eBrowser, origin: e2eOrigin }
}

/** 轮询等待浏览器到测试服务端的异步信号（如断开连接）到达，避免同步断言竞态。 */
async function waitUntil(predicate: () => boolean, timeoutMs = 2000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return true
}

after(async () => {
  await e2eBrowser?.close()
  if (e2eServer) await new Promise<void>((resolve) => e2eServer!.close(() => resolve()))
})

test('E2E: Switch 原语点击与 Space/Enter 键盘切换，禁用态不响应', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage()
  try {
    await page.goto(`${origin}/?scenario=switch`)
    const sw1 = page.locator('#sw1')
    const sw2 = page.locator('#sw2')
    assert.equal(await sw1.getAttribute('aria-checked'), 'false')
    await sw1.click()
    assert.equal(await sw1.getAttribute('aria-checked'), 'true')
    await sw1.focus()
    await page.keyboard.press('Space')
    assert.equal(await sw1.getAttribute('aria-checked'), 'false')
    await page.keyboard.press('Enter')
    assert.equal(await sw1.getAttribute('aria-checked'), 'true')
    await sw2.click({ force: true })
    assert.equal(await sw2.getAttribute('aria-checked'), 'false')
  } finally {
    await page.close()
  }
})

test('E2E: 模板下拉搜索聚焦、空态、✓ 归还焦点、模式记忆与变量保留及摘要', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage()
  try {
    await page.goto(`${origin}/?scenario=normal`)
    const trigger = page.locator('.po-opt-template-btn')
    await trigger.click()
    const search = page.locator('.po-tpldropsearch input')
    assert.equal(await search.evaluate((el) => document.activeElement === el), true)
    assert.ok((await page.locator('.po-tpldropitem.po-is-on').textContent())?.includes('✓'))
    await search.fill('绝对不存在的模板')
    assert.ok((await page.locator('.po-tpldropempty').textContent())?.includes('没有匹配的模板'))
    await page.keyboard.press('Escape')
    assert.equal(await trigger.evaluate((el) => document.activeElement === el), true)

    // 预填默认值并修改变量 -> 摘要更新为已自定义 1 项
    const varSummary = page.locator('details.po-fold').first().locator('summary')
    await varSummary.click()
    const audienceInput = page.locator('.po-mini-input').first()
    assert.equal(await audienceInput.inputValue(), '团队负责人')
    await audienceInput.fill('架构委员会')
    assert.ok((await varSummary.textContent())?.includes('已自定义 1 项'))

    // 切换同模式另一模板：保留同名变量 audience
    await trigger.click()
    await page.locator('.po-tpldropitem', { hasText: '结构化任务规格' }).click()
    assert.equal(await trigger.evaluate((el) => document.activeElement === el), true)
    assert.equal(await audienceInput.inputValue(), '架构委员会')

    // 切换 system 模式再切回 user：记住 user 模式选中的「结构化任务规格」
    await page.getByRole('button', { name: '系统提示词' }).click()
    assert.ok((await trigger.textContent())?.includes('通用系统提示词'))
    await page.getByRole('button', { name: '用户提示词' }).click()
    assert.ok((await trigger.textContent())?.includes('结构化任务规格'))
  } finally {
    await page.close()
  }
})

test('E2E: 优化模板不显示前缀、结果区可选迭代模板、首版 Diff 不出现重复的上一版本、剪贴板不可用时提示', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { readText: () => Promise.reject(new Error('denied')) },
      })
    })
    await page.goto(`${origin}/?scenario=normal`)
    // 优化模板按钮只显示模板名，不再带“优化模板”前缀
    const templateButtonText = (await page.locator('.po-controlbar .po-opt-template-btn').textContent())?.trim() ?? ''
    assert.ok(templateButtonText.startsWith('默认通用优化'))
    assert.equal(templateButtonText.includes('优化模板'), false)

    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    // 继续优化区提供迭代模板选择器
    assert.ok(
      (await page.locator('.po-iter-tplrow .po-opt-template-btn').textContent())?.includes('迭代模板：定向迭代修订'),
    )

    // 首版没有上一节点：Diff 只保留“原文”一个基准，不出现点了没反应的“上一版本”
    await page.getByRole('button', { name: 'Diff', exact: true }).click()
    await page.waitForSelector('.po-diffpanel')
    assert.equal(await page.locator('.po-diffpanel .po-seg button').count(), 1)
    assert.equal((await page.locator('.po-diffpanel .po-seg button').first().textContent())?.trim(), '原文')

    // 剪贴板不可用：点击“粘贴”给出可操作提示，而不是静默无反应
    await page.getByRole('button', { name: '粘贴', exact: true }).click()
    await page.waitForSelector('.po-toast.po-show')
    assert.ok((await page.locator('.po-toast').textContent())?.includes('Ctrl/⌘+V'))
  } finally {
    await page.close()
  }
})

test('E2E: 完整流式闭环（思考折叠不被复制强行合上）、超限硬拦截、停止保留指标、目录失败与 390px 底栏', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    // 1. 正常流式闭环
    streamMode = 'normal'
    streamCalls = 0
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
    await page.goto(`${origin}/?scenario=tiny-limit`)
    await page.locator('#po-input').fill('把需求写清楚')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForFunction(
      () =>
        Boolean(document.querySelector('.po-verline')) &&
        (document.querySelector('.po-panefoot')?.textContent ?? '').includes('Token'),
    )
    const output = await page.locator('.po-resulttext').textContent()
    assert.equal(output?.trim(), '你好最终改写结果')
    assert.equal(lastStreamBody?.input, '把需求写清楚')
    const thinkDetails = page.locator('details.po-think')
    await thinkDetails.locator('summary').click()
    assert.equal(await thinkDetails.evaluate((el) => (el as HTMLDetailsElement).open), true)
    await page.getByRole('button', { name: '复制', exact: true }).click()
    await page.waitForSelector('.po-toast.po-show')
    // 复制触发重渲染后，用户展开的思考折叠仍保持展开
    assert.equal(await thinkDetails.evaluate((el) => (el as HTMLDetailsElement).open), true)
    assert.match((await page.locator('.po-panefoot').textContent()) ?? '', /20 Token/)

    // 2. 超限硬拦截（Ctrl+Enter 不发出请求）
    streamCalls = 0
    await page.locator('#po-input').fill('x'.repeat(121))
    assert.equal(await page.getByRole('button', { name: /开始优化/ }).isDisabled(), true)
    await page.locator('#po-input').press('Control+Enter')
    await page.waitForTimeout(80)
    assert.equal(streamCalls, 0)

    // 3. focusBrief 超 4000 字独立校验（右栏错误卡显示聚焦说明超限，不误报内部错误或 VARIABLE_INVALID）
    await page.locator('#po-input').fill('正常输入')
    await page.locator('details.po-fold').nth(1).locator('summary').click()
    await page.locator('details.po-fold').nth(1).locator('textarea').fill('y'.repeat(4001))
    assert.ok((await page.locator('details.po-fold').nth(1).textContent())?.includes('4000 字上限'))
    await page.locator('#po-input').press('Control+Enter')
    await page.waitForSelector('.po-errcard')
    const errCardText = (await page.locator('.po-errcard').textContent()) ?? ''
    assert.ok(errCardText.includes('聚焦说明超过了 4000 字上限'))
    assert.equal(errCardText.includes('出了点问题'), false)

    // 4. 停止流：中止上游且保留已收正文与真实首字耗时
    streamMode = 'slow-abortable'
    await page.goto(`${origin}/?scenario=normal`)
    await page.locator('#po-input').fill('长流测试')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-streamtext')
    await page.waitForFunction(() =>
      (document.querySelector('.po-streamtext')?.textContent ?? '').includes('部分已生成正文'),
    )
    // 运行中只展示运行头（含目标版本号）、进度条、思考折叠与流式正文；旧版本链与迭代区隐藏
    assert.ok((await page.locator('.po-runhead').textContent())?.includes('正在生成 v1'))
    assert.equal(await page.locator('.po-progressbar').count(), 1)
    assert.equal(await page.locator('.po-verline').count(), 0)
    assert.equal(await page.locator('.po-iterinput').count(), 0)
    await page.getByRole('button', { name: '停止' }).click()
    await page.waitForSelector('.po-banner-warn')
    await page.waitForFunction(() => (document.querySelector('.po-panefoot')?.textContent ?? '').includes('首字'))
    assert.equal(await waitUntil(() => lastUpstreamAborted), true, '停止后服务端应中止上游请求')
    assert.ok((await page.locator('.po-resulttext').textContent())?.includes('部分已生成正文'))
    assert.ok((await page.locator('.po-banner-warn').textContent())?.includes('该版本已保留'))
    assert.equal(await page.locator('.po-verline').count(), 1)

    // 5. 目录失败展示脱敏原因横幅，但不阻断优化
    streamMode = 'normal'
    await page.goto(`${origin}/?scenario=catalog-error`)
    const banner = await page.locator('.po-banner-warn').textContent()
    assert.ok(banner?.includes('模型目录加载失败'))
    assert.ok(banner?.includes('prompt-studio/catalog-failed'))
    await page.locator('#po-input').fill('降级仍可优化')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForFunction(
      () =>
        Boolean(document.querySelector('.po-verline')) &&
        (document.querySelector('.po-resulttext')?.textContent ?? '').includes('最终改写结果'),
    )
    assert.ok((await page.locator('.po-resulttext').textContent())?.includes('最终改写结果'))

    // 6. 晚到目录加载不覆盖用户已手动切换的提示词类型
    await page.goto(`${origin}/?scenario=slow-catalog`)
    await page.getByRole('button', { name: '系统提示词', exact: true }).click()
    await page.waitForTimeout(350)
    assert.equal(
      await page.getByRole('button', { name: '系统提示词', exact: true }).getAttribute('aria-pressed'),
      'true',
    )

    // 7. 390px 窄屏底部导航可见且零横向溢出
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(100)
    assert.equal(await page.locator('.po-bottomnav').isVisible(), true)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 390), true)
  } finally {
    await page.close()
  }
})

test('E2E: 定向迭代生成 v2、版本回切、手工微调、Diff、v6 上限与复制新链', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  const nodes = page.locator('.po-verline .po-vnode')
  try {
    streamMode = 'normal'
    streamCalls = 0
    await page.goto(`${origin}/?scenario=normal`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    assert.equal((await page.locator('.po-resulttext').textContent())?.trim(), '你好最终改写结果')
    assert.equal(await nodes.count(), 2)
    assert.equal((await page.locator('.po-varstate').textContent())?.trim(), '版本链 · 1 个版本 · 还可追加 5 个')

    // 1. 定向迭代：空反馈禁用按钮；填写后 Enter 发送，基准为当前生效文本
    const iterInput = page.locator('.po-iterinput')
    const iterBtn = page.getByRole('button', { name: '继续优化', exact: true })
    assert.equal(await iterBtn.isDisabled(), true)
    await iterInput.fill('语气更正式，保留全部要点')
    assert.equal(await iterBtn.isDisabled(), false)
    await iterInput.press('Enter')
    await page.waitForFunction(() => document.querySelectorAll('.po-verline .po-vnode').length === 3)
    assert.equal((await page.locator('.po-resulttext').textContent())?.trim(), '迭代后的第二版结果')
    assert.equal(lastStreamBody?.templateId, 'builtin-iterate-targeted')
    assert.equal(lastStreamBody?.input, '你好最终改写结果')
    assert.equal(lastStreamBody?.feedback, '语气更正式，保留全部要点')
    assert.equal(await iterInput.inputValue(), '')
    assert.equal(await nodes.nth(2).getAttribute('aria-label'), 'v2 · 迭代')
    assert.equal((await nodes.nth(2).textContent())?.trim(), 'v2 · 迭代')
    assert.equal((await nodes.nth(1).textContent())?.trim(), 'v1 · 优化')
    assert.ok((await page.locator('.po-origin').first().textContent())?.includes('来源 · 模型生成'))
    assert.ok((await page.locator('.po-origin').nth(1).textContent())?.includes('来源 · 迭代'))

    // 2. 版本回切：v1 显示生成原文，切回 v2 恢复迭代结果，不新增版本
    await nodes.nth(1).click()
    assert.equal((await page.locator('.po-resulttext').textContent())?.trim(), '你好最终改写结果')
    assert.equal(await nodes.nth(1).getAttribute('aria-pressed'), 'true')
    assert.equal(await nodes.nth(2).getAttribute('aria-pressed'), 'false')
    await nodes.nth(2).click()
    assert.equal((await page.locator('.po-resulttext').textContent())?.trim(), '迭代后的第二版结果')
    assert.equal(await nodes.count(), 3)

    // 3. Diff 面板：默认以上一版本为基准；可切换基准为原文
    await page.getByRole('button', { name: 'Diff' }).click()
    await page.waitForSelector('.po-diffpanel')
    assert.ok((await page.locator('.po-difftitle').textContent())?.includes('Diff · v1 → v2'))
    const delText = (await page.locator('.po-diffline[data-diff="del"] .po-difftext').allTextContents()).join('')
    const addText = (await page.locator('.po-diffline[data-diff="add"] .po-difftext').allTextContents()).join('')
    assert.ok(delText.includes('你好最终改写'))
    assert.ok(addText.includes('迭代后的第二版'))
    await page.locator('.po-diffpanel').getByRole('button', { name: '原文', exact: true }).click()
    assert.ok((await page.locator('.po-difftitle').textContent())?.includes('Diff · 原文 → v2'))
    const delFromOriginal = (await page.locator('.po-diffline[data-diff="del"] .po-difftext').allTextContents()).join(
      '',
    )
    const addFromOriginal = (await page.locator('.po-diffline[data-diff="add"] .po-difftext').allTextContents()).join(
      '',
    )
    assert.ok(delFromOriginal.includes('帮我写周报'))
    assert.ok(addFromOriginal.includes('迭代后的第二版结果'))
    // 切回默认的「上一版本」基准，关闭后进入微调：首次微调会把默认基准自动切到「生成原文」
    await page.locator('.po-diffpanel').getByRole('button', { name: '上一版本', exact: true }).click()
    assert.ok((await page.locator('.po-difftitle').textContent())?.includes('Diff · v1 → v2'))
    await page.getByRole('button', { name: 'Diff' }).click()
    assert.equal(await page.locator('.po-diffpanel').count(), 0)

    // 4. 内联微调：正文可直接编辑；空白文本不保存；修改即时生效、不新增版本号，Diff 基准自动切到生成原文
    const editArea = page.locator('.po-resulttext')
    assert.equal(await editArea.getAttribute('contenteditable'), 'true')
    await editArea.fill('   ')
    assert.equal(await page.locator('.po-editbanner').count(), 0)
    await editArea.blur()
    assert.equal((await editArea.textContent())?.trim(), '迭代后的第二版结果')
    await editArea.fill('迭代后的第二版结果（手工微调）')
    await page.waitForSelector('.po-editbanner')
    assert.ok((await page.locator('.po-editbanner').textContent())?.includes('已微调'))
    assert.ok((await page.locator('.po-editbanner').textContent())?.includes('仅更新当前版本'))
    await editArea.blur()
    assert.equal((await editArea.textContent())?.trim(), '迭代后的第二版结果（手工微调）')
    assert.equal((await page.locator('.po-resulttext .po-rtedit').textContent())?.trim(), '（手工微调）')
    assert.equal(await nodes.count(), 3)
    assert.equal(await nodes.nth(2).getAttribute('aria-label'), 'v2 · 迭代 · 已微调')
    // 原型冻结：节点标签只显示来源类型，已微调由编辑条与无障碍标签表达
    assert.equal((await nodes.nth(2).textContent())?.trim(), 'v2 · 迭代')
    await page.getByRole('button', { name: 'Diff' }).click()
    assert.ok((await page.locator('.po-difftitle').textContent())?.includes('Diff · 生成原文 → v2 · 已微调'))
    const editAdd = (await page.locator('.po-diffline[data-diff="add"] .po-difftext').allTextContents()).join('')
    // 纯追加微调：不出现删行，未变正文与新增字合并在同一条增行内，只高亮变动的字。
    assert.equal(await page.locator('.po-diffline[data-diff="del"]').count(), 0)
    assert.ok(editAdd.includes('迭代后的第二版结果'))
    assert.ok(editAdd.includes('手工微调'))
    assert.equal(await page.locator('.po-diffline[data-diff="add"] .po-diffmark-add').textContent(), '（手工微调）')
    // 显式切到「原文」：用户选择的基准不被微调覆盖，对比原文与已微调文本
    await page.locator('.po-diffpanel').getByRole('button', { name: '原文', exact: true }).click()
    assert.ok((await page.locator('.po-difftitle').textContent())?.includes('Diff · 原文 → v2 · 已微调'))
    const editDelFromOriginal = (
      await page.locator('.po-diffline[data-diff="del"] .po-difftext').allTextContents()
    ).join('')
    const editAddFromOriginal = (
      await page.locator('.po-diffline[data-diff="add"] .po-difftext').allTextContents()
    ).join('')
    assert.ok(editDelFromOriginal.includes('帮我写周报'))
    assert.ok(editAddFromOriginal.includes('手工微调'))
    await page.getByRole('button', { name: 'Diff' }).click()
    await page.getByRole('button', { name: '重置为生成原文' }).click()
    assert.equal(await page.locator('.po-editbanner').count(), 0)
    assert.equal((await page.locator('.po-resulttext').textContent())?.trim(), '迭代后的第二版结果')
    assert.equal(await nodes.nth(2).getAttribute('aria-label'), 'v2 · 迭代')

    // 5. 连续迭代到 v6：上限提示出现、输入与按钮禁用、不能越过 6 版
    for (let round = 3; round <= 6; round += 1) {
      await iterInput.fill(`第 ${round} 轮调整`)
      await iterBtn.click()
      await page.waitForFunction(
        (count) => document.querySelectorAll('.po-verline .po-vnode').length === count,
        round + 1,
      )
    }
    assert.equal(await nodes.count(), 7)
    assert.equal((await page.locator('.po-varstate').textContent())?.trim(), '版本链 · 6 个版本 · 已达上限 v6')
    assert.equal(await iterInput.isDisabled(), true)
    assert.equal(await iterBtn.isDisabled(), true)
    await page.waitForSelector('.po-chainlimit')
    assert.ok((await page.locator('.po-chainlimit').textContent())?.includes('已达单链上限 v6'))
    assert.ok((await page.locator('.po-chainlimit').textContent())?.includes('复制任一版本为新链后可继续'))

    // 6. 复制 v6 为新链：新链以生效文本为 v1、只含 1 个版本、保留原提示词为原文、可继续迭代
    await page.locator('.po-chainlimit button').click()
    await page.waitForSelector('.po-toast.po-show')
    assert.ok((await page.locator('.po-toast.po-show').textContent())?.includes('已复制 v6 为新链 v1'))
    assert.equal(await nodes.count(), 2)
    assert.equal(await nodes.nth(1).getAttribute('aria-label'), 'v1 · 复制')
    assert.equal((await nodes.nth(1).textContent())?.trim(), 'v1 · 复制')
    assert.ok((await page.locator('.po-origin').textContent())?.includes('来源 · 复制自原链 v6'))
    assert.equal((await page.locator('.po-varstate').textContent())?.trim(), '版本链 · 1 个版本 · 还可追加 5 个')
    await page.waitForSelector('.po-chaincopy')
    const chainCopyText = (await page.locator('.po-chaincopy').textContent()) ?? ''
    assert.ok(
      chainCopyText.includes('新链 v1 · 复制自原链 v6 · 还可追加 5 个版本至 v6'),
      `chaincopy 实际文本: ${chainCopyText}`,
    )
    assert.equal(await iterInput.isDisabled(), false)
    await nodes.first().click()
    assert.equal((await page.locator('.po-resulttext').textContent())?.trim(), '帮我写周报')
    await nodes.nth(1).click()
    assert.equal((await page.locator('.po-resulttext').textContent())?.trim(), '迭代后的第二版结果')
    await iterInput.fill('新链上的继续迭代')
    await iterBtn.click()
    await page.waitForFunction(() => document.querySelectorAll('.po-verline .po-vnode').length === 3)
    assert.equal(await nodes.nth(2).getAttribute('aria-label'), 'v2 · 迭代')
  } finally {
    await page.close()
  }
})

test('E2E: 空中断不产生碎片版本，有内容中断保留 aborted 版本并可继续迭代', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    // 1. 空中断：尚未产出任何正文即停止，不创建版本，只留空态提示。
    streamMode = 'slow-empty'
    await page.goto(`${origin}/?scenario=normal`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-streamtext')
    await page.getByRole('button', { name: '停止' }).click()
    await page.waitForFunction(() => document.body.innerText.includes('未产生内容，未创建版本'))
    assert.equal(await page.locator('.po-vnode').count(), 0)
    assert.equal(await page.locator('.po-verline').count(), 0)
    assert.equal(await page.getByRole('button', { name: /开始优化/ }).isEnabled(), true)

    // 2. 有内容中断：保留 aborted 版本并标注中断，回切后横幅随版本展示，仍可继续迭代。
    streamMode = 'slow-abortable'
    await page.goto(`${origin}/?scenario=normal`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForFunction(() => document.querySelector('.po-streamtext')?.textContent?.includes('部分已生成正文'))
    await page.getByRole('button', { name: '停止' }).click()
    await page.waitForSelector('.po-verline')
    const nodes = page.locator('.po-verline .po-vnode')
    assert.equal(await nodes.count(), 2)
    assert.ok((await nodes.nth(1).getAttribute('aria-label'))?.includes('已中断'))
    await page.waitForFunction(() => document.body.innerText.includes('已中断'))
    assert.ok((await page.locator('.po-resulttext').textContent())?.includes('部分已生成正文'))
    // 有内容的中断可继续迭代：以中断正文为基准生成 v2，中断横幅随旧版本离开而消失。
    streamMode = 'normal'
    await page.locator('.po-iterinput').fill('在此基础上继续完善')
    await page.getByRole('button', { name: '继续优化', exact: true }).click()
    await page.waitForFunction(() => document.querySelectorAll('.po-verline .po-vnode').length === 3)
    assert.equal((await page.locator('.po-resulttext').textContent())?.trim(), '迭代后的第二版结果')
    assert.equal(lastStreamBody?.input, '部分已生成正文')
    // 回切到中断版本，横幅重新出现。
    await nodes.nth(1).click()
    await page.waitForFunction(() => document.body.innerText.includes('已中断'))
  } finally {
    streamMode = 'normal'
    await page.close()
  }
})

test('E2E: 微调后直接迭代以生效文本为基准，Ctrl+Z 撤销微调，富文本粘贴净化为纯文本', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    streamMode = 'normal'
    await page.goto(`${origin}/?scenario=normal`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    const nodes = page.locator('.po-verline .po-vnode')
    const editArea = page.locator('.po-resulttext')

    // 1. 微调后不重置，直接迭代：请求以微调后的生效文本为 input（AC3）。
    await editArea.fill('你好最终改写结果（微调版）')
    await editArea.blur()
    await page.waitForSelector('.po-editbanner')
    await page.locator('.po-iterinput').fill('沿用微调后的写法')
    await page.getByRole('button', { name: '继续优化', exact: true }).click()
    await page.waitForFunction(() => document.querySelectorAll('.po-verline .po-vnode').length === 3)
    assert.equal(lastStreamBody?.input, '你好最终改写结果（微调版）')
    assert.equal((await page.locator('.po-resulttext').textContent())?.trim(), '迭代后的第二版结果')

    // 2. 非编辑态 Ctrl+Z：把已微调版本重置回生成原文（原型 reset-v1 的键盘等价）。
    await editArea.fill('迭代后的第二版结果（微调后撤销）')
    await editArea.blur()
    await page.waitForSelector('.po-editbanner')
    await page.locator('.po-varstate').click()
    await page.keyboard.press('Control+z')
    await page.waitForFunction(() => !document.querySelector('.po-editbanner'))
    assert.equal((await page.locator('.po-resulttext').textContent())?.trim(), '迭代后的第二版结果')
    assert.equal(await nodes.nth(2).getAttribute('aria-label'), 'v2 · 迭代')

    // 3. 富文本粘贴：只取 text/plain，插入纯文本，不生成任何标记（AC5）。
    await editArea.focus()
    await page.evaluate(() => {
      const el = document.querySelector('.po-resulttext') as HTMLElement
      const data = new DataTransfer()
      data.setData('text/plain', '纯文本粘贴')
      data.setData('text/html', '<b>粗体注入</b>')
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    await page.waitForFunction(() =>
      (document.querySelector('.po-resulttext')?.textContent ?? '').includes('纯文本粘贴'),
    )
    assert.equal(await page.locator('.po-resulttext b').count(), 0)
    assert.equal(
      await page
        .locator('.po-resulttext')
        .innerText()
        .then((t) => t.includes('粗体注入')),
      false,
    )
    await editArea.blur()
    await page.waitForSelector('.po-editbanner')
    assert.equal(await nodes.count(), 3)
  } finally {
    await page.close()
  }
})

test('src/client 全量源码零 dangerouslySetInnerHTML / innerHTML（微调高亮只构建文本节点）', () => {
  const dir = path.join(root, 'src/client')
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(ts|tsx)$/.test(file))
  assert.ok(files.length > 0, 'src/client 下应存在源码文件')
  for (const file of files) {
    const source = readFileSync(path.join(dir, file), 'utf8')
    assert.equal(/dangerouslySetInnerHTML/.test(source), false, `${file} 不得使用 dangerouslySetInnerHTML`)
    assert.equal(/\.innerHTML\b/.test(source), false, `${file} 不得写入 innerHTML`)
  }
})

test('E2E: 版本链自动保存进历史，历史页可搜索、查看详情、恢复、复制新链、删除与清空', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    streamMode = 'normal'
    await page.goto(`${origin}/?scenario=normal`)
    await page.locator('#po-input').fill('帮我把周报需求写给团队')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.waitForFunction(() => ((window as any).studioProbe?.historyStore?.length ?? 0) === 1)
    const saved = await page.evaluate(() => (window as any).studioProbe.historyStore[0])
    assert.equal(saved.originalPrompt, '帮我把周报需求写给团队')
    assert.equal(saved.versions.length, 1)

    // 进入历史页：列表卡片展示模板、类型、时间、原文摘要与版本数
    await page.locator('.po-topnav .po-navlink').nth(1).click()
    await page.waitForSelector('.po-histpage')
    assert.equal((await page.locator('.po-countpill').textContent())?.trim(), '1')
    const card = page.locator('.po-histcard').first()
    assert.ok((await card.textContent())?.includes('帮我把周报需求写给团队'))
    assert.ok((await card.textContent())?.includes('v1'))
    assert.ok((await card.textContent())?.includes('未评估'))

    // 点击卡片打开详情，焦点进入详情；Escape 关闭并把焦点还给卡片
    await card.click()
    await page.waitForSelector('.po-histdetail')
    assert.equal(await page.locator('.po-histdetail').evaluate((el) => document.activeElement === el), true)
    assert.ok((await page.locator('.po-historig').textContent())?.includes('帮我把周报需求写给团队'))
    assert.ok((await page.locator('.po-histvcard').textContent())?.includes('最终改写结果'))
    // 详情头操作区固定在头部右上角：桌面与窄屏都不得掉到标题下方或溢出头部。
    const readHeaderGeometry = () =>
      page.evaluate(() => {
        const head = document.querySelector('.po-histdhead')?.getBoundingClientRect()
        const acts = document.querySelector('.po-histdacts')?.getBoundingClientRect()
        if (!head || !acts) throw new Error('历史详情头或操作区缺失')
        return {
          headTop: head.top,
          headBottom: head.bottom,
          headLeft: head.left,
          headRight: head.right,
          actsTop: acts.top,
          actsBottom: acts.bottom,
          actsLeft: acts.left,
          actsRight: acts.right,
        }
      })
    const assertHeaderActions = (geometry: Awaited<ReturnType<typeof readHeaderGeometry>>, label: string) => {
      assert.ok(geometry.actsTop >= geometry.headTop - 1, `${label}: 操作区不得高于头部`)
      assert.ok(geometry.actsBottom <= geometry.headBottom + 1, `${label}: 操作区不得低于头部`)
      assert.ok(geometry.actsRight <= geometry.headRight + 1, `${label}: 操作区不得溢出头部右侧`)
      assert.ok(geometry.actsLeft >= geometry.headLeft - 1, `${label}: 操作区不得溢出头部左侧`)
    }
    assertHeaderActions(await readHeaderGeometry(), '1280px')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assertHeaderActions(await readHeaderGeometry(), '390px')
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('.po-histdetail') === null)
    assert.equal(await card.evaluate((el) => document.activeElement === el), true)

    // 搜索无结果空态，清空关键词恢复列表
    const search = page.locator('.po-histsearch input')
    await search.fill('绝对不存在的关键词')
    assert.ok((await page.locator('.po-histempty').textContent())?.includes('没有匹配的历史'))
    await search.fill('')
    await page.waitForSelector('.po-histcard')

    // 使用该版本：回到工作台并恢复为只读快照
    await page.locator('.po-histcard').first().click()
    assert.equal(
      await page
        .locator('.po-histcard')
        .first()
        .evaluate((el) => el.classList.contains('po-is-selected')),
      true,
    )
    await page.locator('.po-histuse').click()
    await page.waitForSelector('#po-input')
    assert.equal(await page.locator('#po-input').inputValue(), '帮我把周报需求写给团队')
    assert.ok((await page.locator('.po-resulttext').textContent())?.includes('最终改写结果'))
    assert.equal(await page.locator('.po-resulttext-readonly').count(), 1)
    assert.equal(await page.locator('.po-iterinput').isDisabled(), true)
    assert.ok((await page.locator('.po-toast').textContent())?.includes('已载入工作台'))

    // 复制为新链：切回工作台并生成第二条历史记录（可编辑，退出只读快照）
    await page.locator('.po-topnav .po-navlink').nth(1).click()
    await page.waitForSelector('.po-histcard')
    await page.locator('.po-histcard').first().click()
    await page.locator('.po-histcopy').click()
    await page.waitForFunction(() => ((window as any).studioProbe?.historyStore?.length ?? 0) === 2)
    await page.waitForSelector('#po-input')
    assert.equal(await page.locator('.po-resulttext-readonly').count(), 0)
    assert.equal(await page.locator('.po-iterinput').isDisabled(), false)
    assert.ok((await page.locator('.po-toast').textContent())?.includes('新链 v1'))

    // 历史页两段 Escape：先关详情回焦列表卡，再按 Escape 返回工作台
    await page.locator('.po-topnav .po-navlink').nth(1).click()
    await page.waitForSelector('.po-histcard')
    await page.locator('.po-histcard').first().click()
    await page.waitForSelector('.po-histdetail')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('.po-histdetail') === null)
    await page.keyboard.press('Escape')
    await page.waitForSelector('#po-input')

    // 历史列表中两条链可分别删除与一键清空
    await page.locator('.po-topnav .po-navlink').nth(1).click()
    await page.waitForFunction(() => document.querySelectorAll('.po-histcard').length === 2)
    await page.locator('.po-histcard').first().click()
    await page.locator('.po-histdelete').click()
    await page.waitForFunction(() => document.querySelectorAll('.po-histcard').length === 1)
    assert.equal(await page.evaluate(() => (window as any).studioProbe.historyStore.length), 1)
    // 删除当前详情后焦点落在剩余卡片，不回到搜索框
    assert.equal(
      await page
        .locator('.po-histcard')
        .first()
        .evaluate((el) => document.activeElement === el),
      true,
    )
    await page.locator('.po-histfoot .po-linkbtn').click()
    await page.waitForSelector('.po-histempty')
    assert.equal(await page.evaluate(() => (window as any).studioProbe.historyStore.length), 0)
    assert.ok((await page.locator('.po-histempty').textContent())?.includes('暂无历史记录'))
  } finally {
    await page.close()
  }
})

test('E2E: 删除最后一条历史后焦点回到历史列表容器，不落回搜索框', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    streamMode = 'normal'
    await page.goto(`${origin}/?scenario=normal`)
    await page.locator('#po-input').fill('删除最后一条历史后的焦点')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.waitForFunction(() => ((window as any).studioProbe?.historyStore?.length ?? 0) === 1)
    await page.locator('.po-topnav .po-navlink').nth(1).click()
    await page.waitForSelector('.po-histcard')
    await page.locator('.po-histcard').first().click()
    await page.locator('.po-histdelete').click()
    await page.waitForSelector('.po-histempty')
    const focus = await page.evaluate(() => ({
      list: document.activeElement?.classList.contains('po-histcol') ?? false,
      search: document.activeElement?.closest('.po-histsearch') !== null,
      tag: document.activeElement?.tagName ?? null,
      className: document.activeElement?.className ?? null,
    }))
    assert.equal(focus.list, true, `焦点应在 .po-histcol，实际 ${JSON.stringify(focus)}`)
    assert.equal(focus.search, false, '焦点不得落在搜索框')
    assert.ok((await page.locator('.po-histempty').textContent())?.includes('暂无历史记录'))
  } finally {
    await page.close()
  }
})

test('E2E: 主模型入口只显示图标，两级菜单可切换模型与推理等级', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    await page.goto(`${origin}/?scenario=normal`)
    const trigger = page.locator('.po-modeltrigger')
    await page.waitForFunction(
      () => !(document.querySelector('.po-modeltrigger') as HTMLButtonElement | null)?.disabled,
    )
    assert.equal((await trigger.textContent())?.trim(), '')
    const label = await trigger.getAttribute('aria-label')
    assert.ok(label?.includes('DeepSeek') && label.includes('Chat') && label.includes('High'))

    // 根菜单：模型 / 推理等级两行
    await trigger.click()
    await page.waitForSelector('.po-modelmenu')
    assert.ok((await page.locator('.po-modelrow').first().textContent())?.includes('模型'))
    assert.ok((await page.locator('.po-modelrow').nth(1).textContent())?.includes('推理等级'))

    // 选择另一模型后默认落到它的 defaultEffort
    await page.locator('.po-modelrow').first().click()
    await page.locator('.po-modelitem', { hasText: 'Reasoner' }).click()
    await page.waitForFunction(() => document.querySelector('.po-modelmenu') === null)
    const reasonerLabel = await trigger.getAttribute('aria-label')
    assert.ok(reasonerLabel?.includes('Reasoner') && reasonerLabel.includes('Medium'))

    // 选择推理等级后立即生效
    await trigger.click()
    await page.locator('.po-modelrow', { hasText: '推理等级' }).click()
    await page.locator('.po-modelitem', { hasText: 'Low' }).click()
    await page.waitForFunction(() => document.querySelector('.po-modelmenu') === null)
    const lowLabel = await trigger.getAttribute('aria-label')
    assert.ok(lowLabel?.includes('Reasoner') && lowLabel.includes('Low'))
  } finally {
    await page.close()
  }
})

test('E2E: 设置弹窗读写配置、校验输入上限、隐私模式提示与保存失败保留草稿', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    await page.goto(`${origin}/?scenario=normal`)
    const trigger = page.locator('.po-settings-trigger')
    await page.waitForFunction(
      () => !(document.querySelector('.po-settings-trigger') as HTMLButtonElement | null)?.disabled,
    )
    await trigger.click()
    await page.waitForSelector('.po-settings-dialog')
    const modeSelect = page.locator('#po-set-mode')
    await page.waitForFunction(() => document.activeElement?.id === 'po-set-mode')
    assert.equal(await modeSelect.inputValue(), 'user')

    // 切到系统提示词：默认模板自动切换为系统模板
    await modeSelect.selectOption('system')
    assert.equal(await page.locator('#po-set-template').inputValue(), 'builtin-optimize-system')
    await page.locator('#po-set-max').fill('150')
    await page.locator('#po-set-persist').click()
    assert.equal(await page.locator('#po-set-persist').getAttribute('aria-checked'), 'false')
    assert.ok((await page.locator('.po-setstate').textContent())?.includes('隐私模式'))
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('.po-settings-dialog') === null)
    assert.ok((await page.locator('.po-toast').textContent())?.includes('设置已保存'))
    const runtime = await page.evaluate(() => (window as any).studioProbe.runtime)
    assert.deepEqual(runtime, {
      defaultMode: 'system',
      defaultTemplateId: 'builtin-optimize-system',
      maxInputChars: 150,
      persistHistory: false,
    })
    assert.equal(
      await page.getByRole('button', { name: '系统提示词', exact: true }).getAttribute('aria-pressed'),
      'true',
    )

    // 隐私模式在历史页展示模式提示
    await page.locator('.po-topnav .po-navlink').nth(1).click()
    await page.waitForSelector('.po-histpage')
    assert.ok((await page.locator('.po-banner-info').textContent())?.includes('隐私模式'))

    // 再次打开显示已保存值；非法上限禁用保存并提示范围；Escape 关闭归还焦点
    await page.locator('.po-topnav .po-navlink').nth(0).click()
    await trigger.click()
    await page.waitForSelector('.po-settings-dialog')
    assert.equal(await page.locator('#po-set-mode').inputValue(), 'system')
    assert.equal(await page.locator('#po-set-max').inputValue(), '150')
    assert.equal(await page.locator('#po-set-persist').getAttribute('aria-checked'), 'false')
    await page.locator('#po-set-max').fill('50')
    assert.ok((await page.locator('.po-seterror').textContent())?.includes('100'))
    assert.equal(await page.getByRole('button', { name: '保存', exact: true }).isDisabled(), true)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('.po-settings-dialog') === null)
    assert.equal(await trigger.evaluate((el) => document.activeElement === el), true)
    assert.equal(await page.evaluate(() => (window as any).studioProbe.runtime.maxInputChars), 150)

    // 保存失败：弹窗保留草稿并显示原因，宿主配置不变
    await page.goto(`${origin}/?scenario=config-error`)
    await page.waitForFunction(
      () => !(document.querySelector('.po-settings-trigger') as HTMLButtonElement | null)?.disabled,
    )
    await page.locator('.po-settings-trigger').click()
    await page.waitForSelector('.po-settings-dialog')
    await page.locator('#po-set-persist').click()
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await page.waitForSelector('.po-settings-dialog .po-banner-error')
    assert.ok(
      (await page.locator('.po-settings-dialog .po-banner-error').textContent())?.includes(
        'prompt-studio/config-failed',
      ),
    )
    assert.equal(await page.locator('.po-settings-dialog').isVisible(), true)
    assert.equal(await page.locator('#po-set-persist').getAttribute('aria-checked'), 'false')
    assert.equal(await page.evaluate(() => (window as any).studioProbe.runtime.persistHistory), true)
    await page.locator('.po-settings-close').click()
    await page.waitForFunction(() => document.querySelector('.po-settings-dialog') === null)
  } finally {
    await page.close()
  }
})

test('E2E: 清空保留版本链、设置弹窗目录失败保护与 Tab 焦点陷阱、英文报错零中文', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    // 1. 左栏「清空」仅清输入文本，不销毁右侧已有版本链
    await page.goto(`${origin}/?scenario=normal`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.locator('.po-panel-input').getByRole('button', { name: '清空', exact: true }).click()
    assert.equal(await page.locator('#po-input').inputValue(), '')
    assert.equal(await page.locator('.po-verline').count(), 1)

    // 2. 设置弹窗 Tab/Shift+Tab 焦点陷阱留在对话框内
    await page.locator('.po-settings-trigger').click()
    await page.waitForSelector('.po-settings-dialog')
    await page.waitForFunction(() => document.activeElement?.id === 'po-set-mode')
    await page.keyboard.press('Shift+Tab')
    assert.equal(
      await page.evaluate(() =>
        Boolean(document.querySelector('.po-settings-dialog')?.contains(document.activeElement)),
      ),
      true,
    )
    // 无改动直接点保存：直接关闭弹窗
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('.po-settings-dialog') === null)

    // 3. 目录加载失败时打开设置弹窗：禁止拿默认配置盲写回，展示重试按钮
    await page.goto(`${origin}/?scenario=catalog-error`)
    await page.waitForSelector('.po-banner-warn')
    await page.locator('.po-settings-trigger').click()
    await page.waitForSelector('.po-settings-dialog')
    assert.equal(await page.locator('#po-set-mode').count(), 0)
    assert.equal(await page.locator('.po-settings-dialog').getByRole('button', { name: '重试' }).count(), 1)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('.po-settings-dialog') === null)

    // 4. 英文视图报错提示零中文残留
    await page.goto(`${origin}/?scenario=catalog-error&lang=en`)
    await page.waitForSelector('.po-banner-warn')
    const enBanner = (await page.locator('.po-banner-warn').textContent()) ?? ''
    assert.equal(/[\u4e00-\u9fff]/.test(enBanner), false, `英文目录报错不应含中文: ${enBanner}`)
  } finally {
    await page.close()
  }
})

test('评估面板：rawOutput 为空但存在诊断摘要时仍渲染复制诊断按钮', () => {
  const evaluation: EvaluationRecord = {
    id: 'eval-1',
    chainId: 'eval-1',
    createdAt: 1000,
    mode: 'result',
    status: 'degraded',
    score: null,
    dimensions: [],
    advice: [],
    rawOutput: '',
    judge: { provider: 'deepseek', model: 'chat' },
    diagnostic: {
      failedLevel: 2,
      errorCode: 'JSON_SCANNER_MISS',
      retryCount: 1,
      modelName: 'deepseek/chat',
      templateId: EVALUATION_TEMPLATE_IDS.result,
    },
  }
  const precheck = {
    ok: true,
    issues: [],
    structure: { ok: true, unclosedFence: false, unclosedPlaceholder: false },
    variables: { used: [], bound: [], unbound: [] },
    injectRisks: [],
    chars: 0,
    maxChars: 20000,
    overLimit: false,
  }
  const target = { text: '', target: 'input' as const, refLabel: 'input' }
  const html = renderToStaticMarkup(
    React.createElement(EvaluationPane, {
      t: translateZh,
      language: 'zh',
      evalMode: 'result',
      onModeChange: noop,
      level: 'standard',
      onLevelChange: noop,
      onRetryCompare: noop,
      judge: { override: false, provider: '', model: '', reasoningEffort: null },
      onJudgeChange: noop,
      mainSelection: { provider: 'deepseek', model: 'chat', reasoningEffort: null },
      models: [],
      testInput: '',
      onTestInputChange: noop,
      modelOutput: '',
      onModelOutputChange: noop,
      evaluation,
      evaluating: false,
      error: null,
      stale: false,
      target,
      evaluationTarget: target,
      precheck,
      onRun: noop,
      onStop: noop,
      onNotify: noop,
      targetText: '',
      targetVersionId: null,
      nextVersionNumber: 2,
      atCap: false,
      readonly: false,
      rewriting: false,
      onApplyPatches: noop,
      onRewrite: noop,
    }),
  )
  assert.ok(html.includes('data-testid="eval-copy-diagnostic"'))
  assert.ok(!html.includes('po-evalrawpre'))
  assert.ok(html.includes('JSON_SCANNER_MISS'))
})

test('评估面板：compare 报告隐藏 eval-rewrite 并展示缺陷一键带入迭代，其他模式保留 eval-rewrite', () => {
  const precheck = {
    ok: true,
    issues: [],
    structure: { ok: true, unclosedFence: false, unclosedPlaceholder: false },
    variables: { used: [], bound: [], unbound: [] },
    injectRisks: [],
    chars: 0,
    maxChars: 20000,
    overLimit: false,
  }
  const target = { text: '', target: 'input' as const, refLabel: 'input' }
  const renderPane = (mode: 'result' | 'compare'): string => {
    const evaluation: EvaluationRecord = {
      id: 'eval-1',
      chainId: 'eval-1',
      createdAt: 1000,
      mode,
      status: 'complete',
      score: 80,
      dimensions: [],
      advice: ['缺陷一', '缺陷二'],
      rawOutput: '',
      judge: { provider: 'deepseek', model: 'chat' },
    }
    return renderToStaticMarkup(
      React.createElement(EvaluationPane, {
        t: translateZh,
        language: 'zh',
        evalMode: mode,
        onModeChange: noop,
        level: 'standard',
        onLevelChange: noop,
        onRetryCompare: noop,
        judge: { override: false, provider: '', model: '', reasoningEffort: null },
        onJudgeChange: noop,
        mainSelection: { provider: 'deepseek', model: 'chat', reasoningEffort: null },
        models: [],
        testInput: '',
        onTestInputChange: noop,
        modelOutput: '',
        onModelOutputChange: noop,
        evaluation,
        evaluating: false,
        error: null,
        stale: false,
        target,
        evaluationTarget: target,
        precheck,
        onRun: noop,
        onStop: noop,
        onNotify: noop,
        targetText: '',
        targetVersionId: null,
        nextVersionNumber: 2,
        atCap: false,
        readonly: false,
        rewriting: false,
        onApplyPatches: noop,
        onRewrite: noop,
        onBringDefect: noop,
      }),
    )
  }
  const compareHtml = renderPane('compare')
  assert.ok(!compareHtml.includes('data-testid="eval-rewrite"'))
  assert.ok(compareHtml.includes('data-testid="eval-compare-defects"'))
  assert.ok(compareHtml.includes('data-testid="eval-bring-all"'))
  assert.ok(compareHtml.includes('data-testid="eval-bring-defect-0"'))
  assert.ok(compareHtml.includes('data-testid="eval-bring-defect-1"'))
  assert.ok(compareHtml.includes('缺陷一'))
  const resultHtml = renderPane('result')
  assert.ok(resultHtml.includes('data-testid="eval-rewrite"'))
  assert.ok(!resultHtml.includes('data-testid="eval-compare-defects"'))
})

test('只读模式与超限输入：评估面板不展示任何可写触发按钮，输入区禁止发起评估', () => {
  const precheck = {
    ok: true,
    issues: [],
    structure: { ok: true, unclosedFence: false, unclosedPlaceholder: false },
    variables: { used: [], bound: [], unbound: [] },
    injectRisks: [],
    chars: 0,
    maxChars: 20000,
    overLimit: false,
  }
  const target = { text: '', target: 'input' as const, refLabel: 'input' }
  const renderReadonly = (mode: 'result' | 'compare'): string => {
    const evaluation: EvaluationRecord = {
      id: 'eval-ro',
      chainId: 'eval-ro',
      createdAt: 1000,
      mode,
      status: 'complete',
      score: 80,
      dimensions: [],
      advice: ['建议A'],
      rawOutput: '',
      judge: { provider: 'deepseek', model: 'chat' },
      failedItems: [{ item: 'pairwise-ab', reason: 'TIMEOUT' }],
      suggestedOutput: '改写后的内容',
    } as EvaluationRecord
    return renderToStaticMarkup(
      React.createElement(EvaluationPane, {
        t: translateZh,
        language: 'zh',
        evalMode: mode,
        onModeChange: noop,
        level: 'standard',
        onLevelChange: noop,
        onRetryCompare: noop,
        judge: { override: false, provider: '', model: '', reasoningEffort: null },
        onJudgeChange: noop,
        mainSelection: { provider: 'deepseek', model: 'chat', reasoningEffort: null },
        models: [],
        testInput: '',
        onTestInputChange: noop,
        modelOutput: '',
        onModelOutputChange: noop,
        evaluation,
        evaluating: false,
        error: null,
        stale: true,
        target,
        evaluationTarget: target,
        precheck,
        onRun: noop,
        onStop: noop,
        onNotify: noop,
        targetText: '',
        targetVersionId: null,
        nextVersionNumber: 2,
        atCap: false,
        readonly: true,
        rewriting: false,
        onApplyPatches: noop,
        onRewrite: noop,
        onBringDefect: noop,
      }),
    )
  }
  for (const mode of ['result', 'compare'] as const) {
    const html = renderReadonly(mode)
    assert.ok(!html.includes('data-testid="eval-run"'))
    assert.ok(!html.includes('data-testid="eval-stop"'))
    assert.ok(!html.includes('data-testid="eval-stale-rerun"'))
    assert.ok(!html.includes('data-testid="eval-partial-retry"'))
    assert.ok(!html.includes('data-testid="eval-patch-apply"'))
    assert.ok(!html.includes('data-testid="eval-rewrite"'))
    assert.ok(!html.includes('data-testid="eval-bring-all"'))
    assert.ok(!html.includes('role="tab"'))
  }
  const makeInput = (input: string, overLimit: boolean): string =>
    renderToStaticMarkup(
      React.createElement(InputPane, {
        t: translateZh,
        language: 'zh',
        state: { ...createWorkbenchState(), input },
        variables: [],
        maxInputChars: 20000,
        running: false,
        overLimit,
        focusTooLong: false,
        startable: !overLimit && input.trim().length > 0,
        samplePills: null,
        precheck,
        onInputChange: noop,
        onVariableChange: noop,
        onFocusBriefChange: noop,
        onPaste: noop,
        onClear: noop,
        onStart: noop,
        onStop: noop,
        onEvaluateOnly: noop,
      }),
    )
  const overHtml = makeInput('写一份周报', true)
  assert.match(overHtml, /data-testid="input-evaluate"[^>]*disabled=""/)
  const okHtml = makeInput('写一份周报', false)
  assert.ok(/data-testid="input-evaluate"(?![^>]*disabled)/.test(okHtml))
  const emptyHtml = makeInput('', false)
  assert.match(emptyHtml, /data-testid="input-evaluate"[^>]*disabled=""/)
})

test('评估面板：仅展示 compare 报告时显示档位控件，页脚与得分元信息标为对比评估', () => {
  const precheck = {
    ok: true,
    issues: [],
    structure: { ok: true, unclosedFence: false, unclosedPlaceholder: false },
    variables: { used: [], bound: [], unbound: [] },
    injectRisks: [],
    chars: 0,
    maxChars: 20000,
    overLimit: false,
  }
  const target = { text: '', target: 'input' as const, refLabel: 'input' }
  const renderPane = (mode: 'result' | 'compare'): string => {
    const evaluation: EvaluationRecord = {
      id: 'eval-1',
      chainId: 'eval-1',
      createdAt: 1000,
      mode,
      status: 'complete',
      score: 80,
      dimensions: [],
      advice: [],
      rawOutput: '',
      judge: { provider: 'deepseek', model: 'chat' },
    }
    return renderToStaticMarkup(
      React.createElement(EvaluationPane, {
        t: translateZh,
        language: 'zh',
        evalMode: 'result',
        onModeChange: noop,
        level: 'standard',
        onLevelChange: noop,
        onRetryCompare: noop,
        judge: { override: false, provider: '', model: '', reasoningEffort: null },
        onJudgeChange: noop,
        mainSelection: { provider: 'deepseek', model: 'chat', reasoningEffort: null },
        models: [],
        testInput: '',
        onTestInputChange: noop,
        modelOutput: '',
        onModelOutputChange: noop,
        evaluation,
        evaluating: false,
        error: null,
        stale: false,
        target,
        evaluationTarget: target,
        precheck,
        onRun: noop,
        onStop: noop,
        onNotify: noop,
        targetText: '',
        targetVersionId: null,
        nextVersionNumber: 2,
        atCap: false,
        readonly: false,
        rewriting: false,
        onApplyPatches: noop,
        onRewrite: noop,
      }),
    )
  }
  const compareHtml = renderPane('compare')
  assert.ok(compareHtml.includes('data-testid="eval-level"'))
  assert.ok(compareHtml.includes('对比评估'))
  assert.ok(compareHtml.includes('模板 对比评估 · 五维报告 · 裁判'))
  const resultHtml = renderPane('result')
  assert.ok(!resultHtml.includes('data-testid="eval-level"'))
})

test('评估面板：compare 报告展示裁决、成对证据、静态检查与膨胀比，partial 与降级态区分展示', () => {
  const precheck = {
    ok: true,
    issues: [],
    structure: { ok: true, unclosedFence: false, unclosedPlaceholder: false },
    variables: { used: [], bound: [], unbound: [] },
    injectRisks: [],
    chars: 0,
    maxChars: 20000,
    overLimit: false,
  }
  const target = { text: '', target: 'input' as const, refLabel: 'input' }
  const renderComparePane = (evaluation: EvaluationRecord): string =>
    renderToStaticMarkup(
      React.createElement(EvaluationPane, {
        t: translateZh,
        language: 'zh',
        evalMode: 'compare',
        onModeChange: noop,
        level: 'strict',
        onLevelChange: noop,
        onRetryCompare: noop,
        judge: { override: false, provider: '', model: '', reasoningEffort: null },
        onJudgeChange: noop,
        mainSelection: { provider: 'deepseek', model: 'chat', reasoningEffort: null },
        models: [],
        testInput: '',
        onTestInputChange: noop,
        modelOutput: '',
        onModelOutputChange: noop,
        evaluation,
        evaluating: false,
        error: null,
        stale: false,
        target,
        evaluationTarget: target,
        precheck,
        onRun: noop,
        onStop: noop,
        onNotify: noop,
        targetText: '',
        targetVersionId: null,
        nextVersionNumber: 2,
        atCap: false,
        readonly: false,
        rewriting: false,
        onApplyPatches: noop,
        onRewrite: noop,
      }),
    )
  const complete: EvaluationRecord = {
    id: 'eval-compare-1',
    chainId: 'eval-compare-1',
    createdAt: 1000,
    mode: 'compare',
    level: 'strict',
    status: 'complete',
    score: 82,
    dimensions: [],
    advice: [],
    rawOutput: '',
    judge: { provider: 'deepseek', model: 'chat' },
    verdict: {
      winner: 'current',
      summary: '当前版本结构更清晰',
      stopRecommendation: 'continue',
      confidence: 'high',
      conflictSignals: [],
      stopSignals: [{ id: 'flat-score', description: '两版差距较小' }],
    },
    pairwise: [
      { order: 'ab', winner: 'current', rawWinner: 'B', rationale: '当前版本更完整' },
      { order: 'ba', winner: 'current', rawWinner: 'A', rationale: '顺序对调后仍胜出' },
    ],
    staticChecks: ['original: warn: structure_weak', 'constraint_missing: format — JSON'],
    inflation: { originalChars: 100, currentChars: 150, ratio: 1.5, penalty: 4, note: '说明' },
  }
  const completeHtml = renderComparePane(complete)
  assert.ok(completeHtml.includes('data-testid="eval-compare-report"'))
  assert.ok(completeHtml.includes('data-testid="eval-compare-verdict"'))
  assert.ok(completeHtml.includes(translateZh('evalVerdict-current')))
  assert.ok(completeHtml.includes('当前版本结构更清晰'))
  assert.ok(completeHtml.includes(translateZh('evalConfidence-high')))
  assert.ok(completeHtml.includes(translateZh('evalRecommendation-continue')))
  assert.ok(completeHtml.includes(translateZh('evalConflictCount').replace('{count}', '0')))
  assert.ok(completeHtml.includes(translateZh('evalStopCount').replace('{count}', '1')))
  assert.ok(completeHtml.includes('data-testid="eval-pairwise"'))
  assert.ok(completeHtml.includes('当前版本更完整'))
  assert.ok(completeHtml.includes('original: warn: structure_weak'))
  assert.ok(completeHtml.includes('constraint_missing: format — JSON'))
  assert.ok(completeHtml.includes('篇幅膨胀 1.50×'))
  const partial: EvaluationRecord = {
    ...complete,
    status: 'partial',
    score: null,
    dimensions: [],
    verdict: {
      ...complete.verdict!,
      stopRecommendation: 'review',
      confidence: 'low',
    },
    failedItems: [{ item: 'pairwise-ba', reason: 'TIMEOUT' }],
  }
  const partialHtml = renderComparePane(partial)
  assert.ok(partialHtml.includes('data-testid="eval-partial-banner"'))
  assert.ok(partialHtml.includes('data-testid="eval-partial-retry"'))
  assert.ok(partialHtml.includes(translateZh('evalScoreLabelPartial')))
  assert.ok(partialHtml.includes(translateZh('evalBadgePartial')))
  assert.ok(partialHtml.includes('BA 成对评判'))
  assert.ok(partialHtml.includes('TIMEOUT'))
  assert.ok(partialHtml.includes(translateZh('evalRecommendation-review')))
  assert.ok(!partialHtml.includes('data-testid="eval-degraded-banner"'))
  const degradedResult: EvaluationRecord = {
    ...complete,
    mode: 'result',
    level: undefined,
    status: 'degraded',
    score: null,
    failedItems: undefined,
    rawOutput: 'raw',
    diagnostic: {
      failedLevel: 2,
      errorCode: 'JSON_SCANNER_MISS',
      retryCount: 0,
      modelName: 'deepseek/chat',
      templateId: EVALUATION_TEMPLATE_IDS.result,
    },
  }
  const degradedHtml = renderComparePane(degradedResult)
  assert.ok(degradedHtml.includes('data-testid="eval-degraded-banner"'))
  assert.ok(!degradedHtml.includes('data-testid="eval-partial-banner"'))
})

test('二轮评审回归：CSS 折列顺序、超限禁用、档位尾注、TTFT 缺失占位、缺陷链接按钮与只读摘要状态', () => {
  const css = shellStyles()
  const baseIdx = css.indexOf('.po-cmpgrid{display:grid')
  const foldIdx = css.lastIndexOf('.po-cmpgrid{grid-template-columns:1fr}')
  assert.ok(baseIdx !== -1 && foldIdx > baseIdx)

  const precheck = {
    ok: true,
    issues: [],
    structure: { ok: true, unclosedFence: false, unclosedPlaceholder: false },
    variables: { used: [], bound: [], unbound: [] },
    injectRisks: [],
    chars: 6,
    maxChars: 20,
    overLimit: false,
  }
  const target = { text: '帮我写周报', target: 'input' as const, refLabel: 'input' }
  const compareEval: EvaluationRecord = {
    id: 'eval-r2-1',
    chainId: 'chain-r2',
    createdAt: 1000,
    mode: 'compare',
    level: 'standard',
    status: 'complete',
    score: 78,
    dimensions: [],
    advice: ['缺陷甲：结论缺依据'],
    rawOutput: '',
    judge: { provider: 'deepseek', model: 'chat' },
    verdict: {
      winner: 'tie',
      summary: '各有得失',
      stopRecommendation: 'continue',
      confidence: 'high',
      conflictSignals: [],
      stopSignals: [],
    },
  }
  const evalProps = {
    t: translateZh,
    language: 'zh' as const,
    evalMode: 'compare' as const,
    onModeChange: noop,
    level: 'standard' as const,
    onLevelChange: noop,
    onRetryCompare: noop,
    judge: { override: false, provider: '', model: '', reasoningEffort: null },
    onJudgeChange: noop,
    mainSelection: { provider: 'deepseek', model: 'chat', reasoningEffort: null },
    models: [],
    testInput: '',
    onTestInputChange: noop,
    modelOutput: '',
    onModelOutputChange: noop,
    evaluation: compareEval,
    evaluating: false,
    error: null,
    stale: false,
    target,
    evaluationTarget: target,
    precheck,
    onRun: noop,
    onStop: noop,
    onNotify: noop,
    targetText: '帮我写周报',
    targetVersionId: null,
    nextVersionNumber: 2,
    atCap: false,
    readonly: false,
    rewriting: false,
    onApplyPatches: noop,
    onRewrite: noop,
    hasChain: true,
    onBringDefect: noop,
    onBringDefectToFocus: noop,
  }
  const renderEval = (overrides: Record<string, unknown>): string =>
    renderToStaticMarkup(React.createElement(EvaluationPane, { ...evalProps, ...overrides }))

  const overHtml = renderEval({ precheck: { ...precheck, overLimit: true, chars: 21 } })
  const runTag = overHtml.match(/<button[^>]*data-testid="eval-run"[^>]*>/)?.[0] ?? ''
  assert.ok(runTag.includes('disabled'))

  const noRerunHtml = renderEval({})
  assert.ok(!noRerunHtml.includes('data-testid="eval-compare-rerun"'))
  assert.ok(noRerunHtml.includes('data-testid="eval-run"'))
  const evalBringAll = noRerunHtml.match(/<button[^>]*data-testid="eval-bring-all"[^>]*>/)?.[0] ?? ''
  assert.ok(evalBringAll.includes('po-linkbtn'))
  const evalBringOne = noRerunHtml.match(/<button[^>]*data-testid="eval-bring-defect-0"[^>]*>/)?.[0] ?? ''
  assert.ok(evalBringOne.includes('po-linkbtn'))
  assert.ok(noRerunHtml.includes('缺陷甲：结论缺依据'))
  assert.ok(noRerunHtml.includes(' — '))

  const readonlyPartial = renderEval({
    readonly: true,
    evaluation: {
      ...compareEval,
      status: 'partial',
      score: null,
      failedItems: [{ item: 'pairwise-ba', reason: 'TIMEOUT' }],
    },
  })
  assert.ok(readonlyPartial.includes(translateZh('evalScoreLabelPartial')))
  assert.ok(readonlyPartial.includes(translateZh('evalBadgePartial')))
  const readonlyDegraded = renderEval({
    readonly: true,
    evalMode: 'result',
    evaluation: {
      ...compareEval,
      mode: 'result',
      level: undefined,
      status: 'degraded',
      score: null,
    },
  })
  assert.ok(readonlyDegraded.includes(translateZh('evalScoreLabelUnavailable')))
  assert.ok(readonlyDegraded.includes(translateZh('evalBadgeDegraded')))

  const compareProps = {
    t: translateZh,
    language: 'zh' as const,
    level: 'strict' as const,
    onLevelChange: noop,
    models: [],
    mainSelection: { provider: 'deepseek', model: 'chat', reasoningEffort: 'high' },
    readonly: false,
    chainAtCap: false,
    nextVersionNumber: 2,
    currentRefLabel: 'v2',
    testInput: '',
    onTestInputChange: noop,
    rightOverride: false,
    onRightOverrideChange: noop,
    rightSelection: {},
    onRightSelectionChange: noop,
    testSelection: {},
    onTestSelectionChange: noop,
    originalPrompt: '原始',
    currentPrompt: '当前',
    variableDefaults: {},
    compareVariables: {},
    onCompareVariableChange: noop,
    compare: {
      phase: 'done' as const,
      sidePhase: { original: 'done' as const, current: 'done' as const },
      output: { original: '原版输出', current: '当前输出' },
      reasoning: { original: '', current: '' },
      stats: {
        original: { durationMs: 1000, ttftMs: 250, usage: null },
        current: { durationMs: 1000, ttftMs: null, usage: null },
      },
    },
    evaluation: compareEval,
    error: null,
    onRun: noop,
    onStop: noop,
    onSend: noop,
    onBringDefect: noop,
    hasChain: true,
    onBringDefectToFocus: noop,
  }
  const renderCompare = (overrides: Record<string, unknown> = {}): string =>
    renderToStaticMarkup(React.createElement(ComparePane, { ...compareProps, ...overrides }))
  const compareHtml = renderCompare()
  const verdictBlock = compareHtml.match(/data-testid="cmp-verdict"[\s\S]*?<\/p>/)?.[0] ?? ''
  assert.ok(verdictBlock.includes('1 次综合 Judge'))
  assert.ok(!verdictBlock.includes('3× Judge'))
  assert.ok(compareHtml.includes('TTFT 0.25s / —'))
  assert.ok(!compareHtml.includes('—s'))
  const nullTtftHtml = renderCompare({
    compare: {
      ...compareProps.compare,
      stats: {
        original: { durationMs: 1000, ttftMs: null, usage: null },
        current: { durationMs: 1000, ttftMs: 250, usage: null },
      },
    },
  })
  assert.ok(nullTtftHtml.includes('TTFT — / 0.25s'))
  const cmpBringAll = compareHtml.match(/<button[^>]*data-testid="cmp-bring-all"[^>]*>/)?.[0] ?? ''
  assert.ok(cmpBringAll.includes('po-linkbtn'))
  const cmpBringOne = compareHtml.match(/<button[^>]*data-testid="cmp-bring-defect-0"[^>]*>/)?.[0] ?? ''
  assert.ok(cmpBringOne.includes('po-linkbtn'))
  assert.ok(compareHtml.includes(' — '))

  // 三轮评审修复：compare 档位徽标、只读历史摘要说明、上限横幅、页脚预计文案与停止按钮危险样式。
  assert.ok(renderEval({}).includes(translateZh('evalJudgeStandard')))
  const readonlyHtml = renderEval({ readonly: true })
  assert.ok(readonlyHtml.includes('data-testid="eval-hist-note"'))
  assert.ok(readonlyHtml.includes(translateZh('histEvalNote')))
  assert.ok(readonlyHtml.indexOf('data-testid="eval-hist-note"') < readonlyHtml.indexOf('data-testid="eval-footer"'))
  const capHtml = renderCompare({
    chainAtCap: true,
    capCopyVersion: { id: 'v6', version: 6 },
    onCopyChain: noop,
  })
  assert.ok(capHtml.includes('po-chainlimit'))
  assert.ok(capHtml.includes('data-testid="cmp-footer"'))
  assert.ok(capHtml.indexOf('po-chainlimit') < capHtml.indexOf('data-testid="cmp-footer"'))
  assert.ok(capHtml.includes('复制 v6 为新链'))
  const estimatedHtml = renderCompare({ evaluation: null })
  assert.ok(estimatedHtml.includes('对比评估预计 3× Judge'))
  assert.ok(!estimatedHtml.includes('双栏实测 1.0s / 1.0s · 3× Judge'))
  const runningHtml = renderCompare({
    compare: { ...compareProps.compare, phase: 'running' as const },
  })
  const stopTag = runningHtml.match(/<button[^>]*data-testid="cmp-stop"[^>]*>/)?.[0] ?? ''
  assert.ok(stopTag.includes('po-btn-danger'))
})

test('三轮评审修复：右列覆写默认选中首个候选', () => {
  const models = [
    { provider: 'p', providerName: 'P', model: 'a', name: 'A', reasoning: { efforts: [], defaultEffort: 'high' } },
    { provider: 'p', providerName: 'P', model: 'b', name: 'B' },
  ]
  assert.deepEqual(defaultRightSelection(models), { provider: 'p', model: 'a', reasoningEffort: 'high' })
  assert.deepEqual(defaultRightSelection(models.slice(1)), { provider: 'p', model: 'b', reasoningEffort: null })
  assert.equal(defaultRightSelection([]), null)
})

test('三轮评审修复：对比输入缺项拦截与补丁勾选函数式更新', () => {
  const complete = {
    originalPrompt: '原文',
    testInput: '测试输入',
    originalOutput: '原版输出',
    currentOutput: '当前输出',
  }
  assert.equal(isCompareInputIncomplete(complete), false)
  assert.equal(isCompareInputIncomplete({ ...complete, testInput: '  ' }), true)
  assert.equal(isCompareInputIncomplete({ ...complete, currentOutput: '' }), true)
  assert.equal(isCompareInputIncomplete({ ...complete, originalOutput: '\n' }), true)
  assert.equal(isCompareInputIncomplete({ ...complete, originalPrompt: ' ' }), true)

  const plan = ['p1', 'p2'].map((id) => ({
    id,
    title: id,
    oldText: '旧',
    newText: '新',
    occurrence: 1,
  }))
  const initial = { evalId: 'eval-1', ids: ['p1', 'p2'], previewOpen: false }
  const first = togglePatchSelection(initial, 'eval-1', plan, 'p1', false)
  const second = togglePatchSelection(first, 'eval-1', plan, 'p2', false)
  assert.deepEqual(second.ids, [])
  const reset = togglePatchSelection({ evalId: null, ids: [], previewOpen: false }, 'eval-1', plan, 'p2', false)
  assert.deepEqual(reset.ids, ['p1'])
})

test('历史评估恢复：pickLatestForChain 不再跳过 compare 记录', () => {
  const records: EvaluationRecord[] = [
    { id: 'e1', chainId: 'c1', createdAt: 1000, mode: 'result' },
    { id: 'e2', chainId: 'c1', createdAt: 2000, mode: 'compare' },
    { id: 'e3', chainId: 'c2', createdAt: 3000, mode: 'compare' },
  ]
  assert.equal(pickLatestForChain(records, 'c1')?.id, 'e2')
  assert.equal(pickLatestForChain(records, 'c2')?.id, 'e3')
  assert.equal(pickLatestForChain(records, 'missing'), null)
})

test('对比实测偏好：会话级持久化并恢复测试模型、右列覆写与档位', () => {
  const store = new Map<string, string>()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    },
  })
  try {
    const fallback = { testSelection: {}, rightOverride: false, rightSelection: {}, level: 'standard' as const }
    assert.deepEqual(readComparePreference(), fallback)
    // 写入后模拟组件重新挂载：初始化重新读取 sessionStorage 得到同一份偏好。
    const saved = {
      testSelection: { provider: 'p', model: 'alt', reasoningEffort: null },
      rightOverride: true,
      rightSelection: { provider: 'p', model: 'other', reasoningEffort: 'high' },
      level: 'strict' as const,
    }
    writeComparePreference(saved)
    assert.deepEqual(readComparePreference(), saved)
    store.set('prompt-studio.compare-preference', '{bad')
    assert.deepEqual(readComparePreference(), fallback)
  } finally {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete (globalThis as { sessionStorage?: unknown }).sessionStorage
  }
})

test('对比实测选型：测试模型作为左列，右列覆写时走覆写模型', () => {
  const main = { provider: 'p', model: 'main', reasoningEffort: null }
  const inherit = { testSelection: {}, rightOverride: false, rightSelection: {}, level: 'standard' as const }
  assert.deepEqual(resolveCompareSideSelections(inherit, main), {
    left: main,
    right: undefined,
    rightOverride: false,
  })
  const testSelection = { provider: 'p', model: 'alt', reasoningEffort: null }
  const withTest = { ...inherit, testSelection }
  assert.deepEqual(resolveCompareSideSelections(withTest, main), {
    left: testSelection,
    right: undefined,
    rightOverride: false,
  })
  const rightSelection = { provider: 'p', model: 'other', reasoningEffort: 'high' }
  assert.deepEqual(resolveCompareSideSelections({ ...withTest, rightOverride: true, rightSelection }, main), {
    left: testSelection,
    right: rightSelection,
    rightOverride: true,
  })
})

test('双栏变量合并：模板默认值 < 左栏已填变量 < 对比页变量输入，留空视为不提供', () => {
  const templateVariables = [
    {
      name: 'audience',
      label: { zh: '受众', en: 'Audience' },
      defaultValue: { zh: '普通读者', en: 'general readers' },
    },
    { name: 'tone', label: { zh: '语气', en: 'Tone' }, defaultValue: { zh: '正式', en: 'formal' } },
  ]
  assert.deepEqual(mergeCompareVariables(templateVariables, {}, {}, 'zh'), { audience: '普通读者', tone: '正式' })
  assert.deepEqual(mergeCompareVariables(templateVariables, {}, {}, 'en'), {
    audience: 'general readers',
    tone: 'formal',
  })
  assert.deepEqual(
    mergeCompareVariables(templateVariables, { audience: '工程师', tone: '  ' }, { topic: '缓存' }, 'zh'),
    { audience: '工程师', topic: '缓存' },
  )
  assert.deepEqual(
    mergeCompareVariables(templateVariables, { audience: '工程师' }, { audience: '产品经理', topic: '   ' }, 'zh'),
    { audience: '产品经理', tone: '正式' },
  )
  assert.deepEqual(mergeCompareVariables(templateVariables, { audience: '工程师' }, { tone: '' }, 'zh'), {
    audience: '工程师',
  })
})

test('对比实测面板：测试模型选择器解除禁用并渲染继承项与目录全部模型', () => {
  const models = [
    { provider: 'p', providerName: 'P', model: 'main', name: 'Main Model' },
    { provider: 'p', providerName: 'P', model: 'alt', name: 'Alt Model' },
  ]
  const emptyStats = { durationMs: 0, ttftMs: null, usage: null }
  const html = renderToStaticMarkup(
    React.createElement(ComparePane, {
      t: translateZh,
      language: 'zh',
      level: 'standard',
      onLevelChange: noop,
      models,
      mainSelection: { provider: 'p', model: 'main', reasoningEffort: null },
      readonly: false,
      chainAtCap: false,
      nextVersionNumber: 1,
      currentRefLabel: 'v1',
      testInput: '',
      onTestInputChange: noop,
      rightOverride: false,
      onRightOverrideChange: noop,
      rightSelection: {},
      onRightSelectionChange: noop,
      testSelection: {},
      onTestSelectionChange: noop,
      originalPrompt: '',
      currentPrompt: '',
      variableDefaults: {},
      compareVariables: {},
      onCompareVariableChange: noop,
      compare: {
        phase: 'idle',
        sidePhase: { original: 'idle', current: 'idle' },
        output: { original: '', current: '' },
        reasoning: { original: '', current: '' },
        stats: { original: { ...emptyStats }, current: { ...emptyStats } },
      },
      error: null,
      evaluation: null,
      onRun: noop,
      onStop: noop,
      onSend: noop,
      onBringDefect: noop,
    }),
  )
  const testSelect = html.match(/<select[^>]*data-testid="cmp-test-model"[^>]*>[\s\S]*?<\/select>/)?.[0] ?? ''
  assert.ok(testSelect.length > 0)
  assert.ok(!testSelect.includes('disabled'))
  assert.ok(testSelect.includes(translateZh('evalInheritMain')))
  assert.ok(testSelect.includes('Main Model'))
  assert.ok(testSelect.includes('Alt Model'))
})

test('对比实测面板：缺陷回流按是否成链切换默认动作，成链时附带入聚焦说明', () => {
  const emptyStats = { durationMs: 0, ttftMs: null, usage: null }
  const evaluation: EvaluationRecord = {
    id: 'eval-compare',
    chainId: 'chain-compare',
    createdAt: 1000,
    mode: 'compare',
    status: 'complete',
    score: 80,
    dimensions: [],
    advice: ['缺陷一'],
    rawOutput: '',
    judge: { provider: 'p', model: 'main' },
    level: 'standard',
    verdict: {
      winner: 'tie',
      summary: '',
      stopRecommendation: 'continue',
      confidence: 'medium',
      conflictSignals: [],
      stopSignals: [],
    },
  }
  const renderCompare = (hasChain: boolean): string =>
    renderToStaticMarkup(
      React.createElement(ComparePane, {
        t: translateZh,
        language: 'zh',
        level: 'standard',
        onLevelChange: noop,
        models: [{ provider: 'p', providerName: 'P', model: 'main', name: 'Main Model' }],
        mainSelection: { provider: 'p', model: 'main', reasoningEffort: null },
        readonly: false,
        chainAtCap: false,
        nextVersionNumber: 1,
        currentRefLabel: 'v1',
        testInput: '',
        onTestInputChange: noop,
        rightOverride: false,
        onRightOverrideChange: noop,
        rightSelection: {},
        onRightSelectionChange: noop,
        testSelection: {},
        onTestSelectionChange: noop,
        originalPrompt: '',
        currentPrompt: '',
        variableDefaults: {},
        compareVariables: {},
        onCompareVariableChange: noop,
        compare: {
          phase: 'idle',
          sidePhase: { original: 'idle', current: 'idle' },
          output: { original: '', current: '' },
          reasoning: { original: '', current: '' },
          stats: { original: { ...emptyStats }, current: { ...emptyStats } },
        },
        error: null,
        evaluation,
        onRun: noop,
        onStop: noop,
        onSend: noop,
        onBringDefect: noop,
        onBringDefectToFocus: noop,
        hasChain,
      }),
    )
  const chainHtml = renderCompare(true)
  assert.ok(chainHtml.includes('data-testid="cmp-bring-all"'))
  assert.ok(chainHtml.includes('data-testid="cmp-bring-focus-all"'))
  assert.ok(chainHtml.includes('data-testid="cmp-bring-focus-0"'))
  assert.ok(chainHtml.includes(translateZh('evalBringAll')))
  assert.ok(chainHtml.includes(translateZh('evalBringFocusOne')))
  const emptyHtml = renderCompare(false)
  assert.ok(emptyHtml.includes(translateZh('evalBringFocusAll')))
  assert.ok(emptyHtml.includes(translateZh('evalBringFocusOne')))
  assert.ok(!emptyHtml.includes('data-testid="cmp-bring-focus-all"'))
  assert.ok(!emptyHtml.includes(translateZh('evalBringAll')))
})

test('对比实测面板：partial 横幅列出失败子项错误码并内嵌重试失败项按钮', () => {
  const emptyStats = { durationMs: 0, ttftMs: null, usage: null }
  const evaluation: EvaluationRecord = {
    id: 'eval-compare-partial',
    chainId: 'chain-compare',
    createdAt: 1000,
    mode: 'compare',
    level: 'strict',
    status: 'partial',
    score: null,
    dimensions: [],
    advice: [],
    rawOutput: 'raw',
    judge: { provider: 'p', model: 'main' },
    verdict: {
      winner: 'tie',
      summary: '',
      stopRecommendation: 'review',
      confidence: 'low',
      conflictSignals: [],
      stopSignals: [],
    },
    failedItems: [{ item: 'pairwise-ba', reason: 'TIMEOUT' }],
  }
  const html = renderToStaticMarkup(
    React.createElement(ComparePane, {
      t: translateZh,
      language: 'zh',
      level: 'strict',
      onLevelChange: noop,
      models: [{ provider: 'p', providerName: 'P', model: 'main', name: 'Main Model' }],
      mainSelection: { provider: 'p', model: 'main', reasoningEffort: null },
      readonly: false,
      chainAtCap: false,
      nextVersionNumber: 1,
      currentRefLabel: 'v1',
      testInput: '',
      onTestInputChange: noop,
      rightOverride: false,
      onRightOverrideChange: noop,
      rightSelection: {},
      onRightSelectionChange: noop,
      testSelection: {},
      onTestSelectionChange: noop,
      originalPrompt: '',
      currentPrompt: '',
      variableDefaults: {},
      compareVariables: {},
      onCompareVariableChange: noop,
      compare: {
        phase: 'idle',
        sidePhase: { original: 'idle', current: 'idle' },
        output: { original: '', current: '' },
        reasoning: { original: '', current: '' },
        stats: { original: { ...emptyStats }, current: { ...emptyStats } },
      },
      error: null,
      evaluation,
      onRun: noop,
      onStop: noop,
      onSend: noop,
      onRetryCompare: noop,
      onBringDefect: noop,
    }),
  )
  assert.ok(html.includes('data-testid="cmp-partial"'))
  assert.ok(html.includes('BA 成对评判（TIMEOUT）'))
  assert.ok(html.includes('data-testid="cmp-retry"'))
  assert.ok(html.includes(translateZh('evalRetryCompare')))
  assert.ok(html.includes(translateZh('evalRecommendation-review')))
})

test('对比实测面板：提示词含变量时渲染折叠变量输入区并预填默认值/当前值', () => {
  const models = [{ provider: 'p', providerName: 'P', model: 'main', name: 'Main Model' }]
  const emptyStats = { durationMs: 0, ttftMs: null, usage: null }
  const html = renderToStaticMarkup(
    React.createElement(ComparePane, {
      t: translateZh,
      language: 'zh',
      level: 'standard',
      onLevelChange: noop,
      models,
      mainSelection: { provider: 'p', model: 'main', reasoningEffort: null },
      readonly: false,
      chainAtCap: false,
      nextVersionNumber: 1,
      currentRefLabel: 'v1',
      testInput: '',
      onTestInputChange: noop,
      rightOverride: false,
      onRightOverrideChange: noop,
      rightSelection: {},
      onRightSelectionChange: noop,
      testSelection: {},
      onTestSelectionChange: noop,
      originalPrompt: '为 {{audience}} 写 {{topic}}，格式 {{user.format}}',
      currentPrompt: '为 {{audience}} 写 {{topic}}，格式 {{user.format}}',
      variableDefaults: { audience: '普通读者' },
      compareVariables: { topic: '缓存' },
      onCompareVariableChange: noop,
      compare: {
        phase: 'idle',
        sidePhase: { original: 'idle', current: 'idle' },
        output: { original: '', current: '' },
        reasoning: { original: '', current: '' },
        stats: { original: { ...emptyStats }, current: { ...emptyStats } },
      },
      error: null,
      evaluation: null,
      onRun: noop,
      onStop: noop,
      onSend: noop,
      onBringDefect: noop,
    }),
  )
  assert.ok(html.includes(translateZh('evalCompareVarsTitle')))
  assert.ok(html.includes('{{audience}}'))
  assert.ok(html.includes('{{topic}}'))
  assert.ok(html.includes('{{user.format}}'))
  const audienceInput = html.match(/<input[^>]*data-testid="cmp-var-audience"[^>]*>/)?.[0] ?? ''
  assert.ok(audienceInput.includes('value="普通读者"'))
  const topicInput = html.match(/<input[^>]*data-testid="cmp-var-topic"[^>]*>/)?.[0] ?? ''
  assert.ok(topicInput.includes('value="缓存"'))
  const formatInput = html.match(/<input[^>]*data-testid="cmp-var-user.format"[^>]*>/)?.[0] ?? ''
  assert.ok(formatInput.includes('value=""'))
})

test('双栏实测单侧先终态不提前结束：左侧 done 后整体保持 running，两侧均终态后才 done', () => {
  const running = {
    ...emptyCompareState(),
    phase: 'running' as const,
    sidePhase: { original: 'running' as const, current: 'running' as const },
  }
  const leftDone = applyCompareEvent(running, {
    type: 'done',
    side: 'original',
    finishReason: 'stop',
    stopped: false,
    usage: null,
    durationMs: 120,
    ttftMs: 30,
  })
  assert.equal(leftDone.phase, 'running')
  assert.deepEqual(leftDone.sidePhase, { original: 'done', current: 'running' })
  assert.equal(leftDone.stats.original.durationMs, 120)
  assert.equal(leftDone.stats.current.durationMs, 0)

  const bothDone = applyCompareEvent(leftDone, {
    type: 'done',
    side: 'current',
    finishReason: 'stop',
    stopped: false,
    usage: null,
    durationMs: 200,
    ttftMs: 40,
  })
  assert.equal(bothDone.phase, 'done')
  assert.deepEqual(bothDone.sidePhase, { original: 'done', current: 'done' })
  assert.equal(bothDone.stats.current.durationMs, 200)
})

test('双栏实测单侧报错或停止：另一侧未终态时仍为 running，外层结束才收尾', () => {
  const running = {
    ...emptyCompareState(),
    phase: 'running' as const,
    sidePhase: { original: 'running' as const, current: 'running' as const },
  }
  const leftError = applyCompareEvent(running, {
    type: 'error',
    side: 'original',
    code: 'PROVIDER_ERROR',
  })
  assert.equal(leftError.phase, 'running')
  assert.deepEqual(leftError.sidePhase, { original: 'error', current: 'running' })
  const rightDone = applyCompareEvent(leftError, {
    type: 'done',
    side: 'current',
    finishReason: 'stop',
    stopped: false,
    usage: null,
    durationMs: 100,
    ttftMs: 10,
  })
  assert.equal(rightDone.phase, 'error')
  assert.deepEqual(rightDone.sidePhase, { original: 'error', current: 'done' })

  const leftStopped = applyCompareEvent(running, {
    type: 'done',
    side: 'original',
    finishReason: 'aborted',
    stopped: true,
    usage: null,
    durationMs: 50,
    ttftMs: 10,
  })
  assert.equal(leftStopped.phase, 'running')
  assert.deepEqual(leftStopped.sidePhase, { original: 'stopped', current: 'running' })
  const finalized = finalizeCompareState(leftStopped, 'done')
  assert.equal(finalized.phase, 'stopped')
  assert.deepEqual(finalized.sidePhase, { original: 'stopped', current: 'done' })
})

test('对比实测面板：左侧先 done 仍展示停止按钮并禁用送评，两侧完成后才可送评', () => {
  const models = [{ provider: 'p', providerName: 'P', model: 'main', name: 'Main Model' }]
  const emptyStats = { durationMs: 0, ttftMs: null, usage: null }
  const baseProps = {
    t: translateZh,
    language: 'zh' as const,
    level: 'standard' as const,
    onLevelChange: noop,
    models,
    mainSelection: { provider: 'p', model: 'main', reasoningEffort: null },
    readonly: false,
    chainAtCap: false,
    nextVersionNumber: 1,
    currentRefLabel: 'v1',
    testInput: '测试',
    onTestInputChange: noop,
    rightOverride: false,
    onRightOverrideChange: noop,
    rightSelection: {},
    onRightSelectionChange: noop,
    testSelection: {},
    onTestSelectionChange: noop,
    originalPrompt: '',
    currentPrompt: '',
    variableDefaults: {},
    compareVariables: {},
    onCompareVariableChange: noop,
    error: null,
    evaluation: null,
    onRun: noop,
    onStop: noop,
    onSend: noop,
    onBringDefect: noop,
  }
  const runningHtml = renderToStaticMarkup(
    React.createElement(ComparePane, {
      ...baseProps,
      compare: {
        phase: 'running',
        sidePhase: { original: 'done', current: 'running' },
        output: { original: '完整输出', current: '部分' },
        reasoning: { original: '', current: '' },
        stats: {
          original: { ...emptyStats, durationMs: 120, ttftMs: 30 },
          current: { ...emptyStats },
        },
      },
    }),
  )
  assert.ok(runningHtml.includes('data-testid="cmp-stop"'))
  assert.ok(!runningHtml.includes('data-testid="cmp-run"'))
  const runningSend = runningHtml.match(/<button[^>]*data-testid="cmp-send"[^>]*>/)?.[0] ?? ''
  assert.ok(runningSend.includes('disabled'))

  const doneHtml = renderToStaticMarkup(
    React.createElement(ComparePane, {
      ...baseProps,
      compare: {
        phase: 'done',
        sidePhase: { original: 'done', current: 'done' },
        output: { original: '完整输出', current: '完整输出' },
        reasoning: { original: '', current: '' },
        stats: {
          original: { ...emptyStats, durationMs: 120, ttftMs: 30 },
          current: { ...emptyStats, durationMs: 200, ttftMs: 40 },
        },
      },
    }),
  )
  assert.ok(doneHtml.includes('data-testid="cmp-run"'))
  assert.ok(!doneHtml.includes('data-testid="cmp-stop"'))
  const doneSend = doneHtml.match(/<button[^>]*data-testid="cmp-send"[^>]*>/)?.[0] ?? ''
  assert.ok(!doneSend.includes('disabled'))
})

const renderIterationBar = (output: string, running: boolean): string =>
  renderToStaticMarkup(
    React.createElement(IterationBar, {
      t: translateZh,
      language: 'zh',
      state: { ...createWorkbenchState(), output, phase: running ? 'running' : 'done' },
      atCap: false,
      viewingOriginal: false,
      canIterate: true,
      templates: [],
      selectedTemplateId: 'default-optimize',
      selectedTemplateMeta: undefined,
      onIterationFeedbackChange: noop,
      onSelectTemplate: noop,
      onIterate: noop,
      onEvaluate: noop,
    }),
  )

test('结果区「发起评估」按钮：有内容且非运行中可点击，空内容或运行中禁用', () => {
  const renderBar = renderIterationBar
  const readyHtml = renderBar('生成的提示词内容', false)
  const readyButton = readyHtml.match(/<button[^>]*>[\s\S]*?发起评估[\s\S]*?<\/button>/)?.[0] ?? ''
  assert.ok(readyButton.length > 0)
  assert.ok(!readyButton.includes('disabled'))
  const emptyButton = renderBar('', false).match(/<button[^>]*>[\s\S]*?发起评估[\s\S]*?<\/button>/)?.[0] ?? ''
  assert.ok(emptyButton.includes('disabled'))
  const runningButton =
    renderBar('生成的提示词内容', true).match(/<button[^>]*>[\s\S]*?发起评估[\s\S]*?<\/button>/)?.[0] ?? ''
  assert.ok(runningButton.includes('disabled'))
})

test('E2E: 生成版本后 Tab 1「发起评估」可点击并切换到 Tab 2 评估报告', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    await page.goto(`${origin}/?scenario=normal`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    const evaluateButton = page
      .locator('.po-result-actions')
      .getByRole('button', { name: translateZh('runEvaluation') })
    assert.equal(await evaluateButton.isDisabled(), false)
    await evaluateButton.click()
    await page.waitForSelector('[data-testid="eval-pane"]')
    assert.equal(await page.locator('[data-testid="tab-evaluate"]').getAttribute('aria-selected'), 'true')
  } finally {
    await page.close()
  }
})

test('E2E: 空链时对比缺陷默认带入聚焦说明，展开折叠区并提示，不写入迭代输入框', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    await page.goto(`${origin}/?scenario=normal`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.locator('[data-testid="tab-evaluate"]').click()
    await page.locator('[data-testid="eval-run"]').click()
    await page.waitForSelector('[data-testid="eval-compare-defects"]')
    const bringAll = page.locator('[data-testid="eval-bring-all"]')
    assert.ok((await bringAll.textContent())?.includes('带入聚焦说明'))
    assert.equal(await page.locator('[data-testid="eval-bring-focus-all"]').count(), 0)
    await bringAll.click()
    await page.waitForSelector('.po-toast.po-show')
    assert.ok((await page.locator('.po-toast.po-show').textContent())?.includes('已带入聚焦说明'))
    assert.equal(await page.locator('[data-testid="tab-optimize"]').getAttribute('aria-selected'), 'true')
    const focusDetails = page.locator('details.po-fold:has(textarea[aria-label="聚焦说明（可选）"])')
    assert.equal(await focusDetails.getAttribute('open'), '')
    assert.equal(
      await page.locator('textarea[aria-label="聚焦说明（可选）"]').inputValue(),
      '缺陷甲：结论缺依据\n缺陷乙：未给下一步',
    )
  } finally {
    await page.close()
  }
})

test('E2E: 有版本链时对比缺陷默认带入定向迭代，并可选择带入聚焦说明', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    await page.goto(`${origin}/?scenario=normal`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.locator('[data-testid="tab-evaluate"]').click()
    await page.locator('[data-testid="eval-run"]').click()
    await page.waitForSelector('[data-testid="eval-compare-defects"]')
    assert.equal(await page.locator('[data-testid="eval-bring-focus-all"]').count(), 1)
    assert.equal(await page.locator('[data-testid="eval-bring-focus-0"]').count(), 1)
    await page.locator('[data-testid="eval-bring-defect-0"]').click()
    assert.equal(await page.locator('[data-testid="tab-optimize"]').getAttribute('aria-selected'), 'true')
    assert.equal(await page.locator('.po-iterinput').inputValue(), '缺陷甲：结论缺依据')
    await page.locator('[data-testid="tab-evaluate"]').click()
    await page.locator('[data-testid="eval-bring-focus-1"]').click()
    await page.waitForSelector('.po-toast.po-show')
    assert.ok((await page.locator('.po-toast.po-show').textContent())?.includes('已带入聚焦说明'))
    assert.equal(await page.locator('textarea[aria-label="聚焦说明（可选）"]').inputValue(), '缺陷乙：未给下一步')
  } finally {
    await page.close()
  }
})

test('E2E: 应用补丁与启动评估驱动重写都会切回优化页签', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    await page.goto(`${origin}/?scenario=patch-eval`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.locator('[data-testid="tab-evaluate"]').click()
    await page.locator('[data-testid="eval-run"]').click()
    await page.waitForSelector('[data-testid="eval-patch-apply"]')
    await page.locator('[data-testid="eval-patch-apply"]').click()
    await page.waitForFunction(
      () => document.querySelector('[data-testid="tab-optimize"]')?.getAttribute('aria-selected') === 'true',
    )
    await page.waitForFunction(() => document.querySelectorAll('.po-vnode').length === 3)

    await page.locator('[data-testid="tab-evaluate"]').click()
    await page.waitForSelector('[data-testid="eval-rewrite"]')
    await page.locator('[data-testid="eval-rewrite"]').click()
    await page.waitForFunction(
      () => document.querySelector('[data-testid="tab-optimize"]')?.getAttribute('aria-selected') === 'true',
    )
    await page.waitForFunction(() => document.querySelectorAll('.po-vnode').length === 4)
  } finally {
    await page.close()
  }
})

test('对比与评估面板：容器样式、胜出配色、严格档标识与页脚信息', () => {
  const css = shellStyles()
  assert.match(css, /\.po-dimname\s*\{[^}]*min-width:\s*112px/)
  assert.match(css, /\.po-dimname\s*\{[^}]*flex:\s*0 0 116px/)
  assert.doesNotMatch(css, /@media \(max-width: 520px\)/)
  assert.doesNotMatch(css, /max-width: 640px/)
  assert.match(css, /@container po-appframe \(max-width: 760px\)\s*\{[\s\S]*?\.po-cmpgrid\s*\{[^}]*1fr/)
  assert.match(css, /\.po-verdict-ok\s*\{[^}]*state-success-primary/)
  assert.match(css, /\.po-verdict-warn\s*\{[^}]*state-warn-primary/)
  assert.match(css, /\.po-seg \.po-mult\s*\{[^}]*10px/)

  const models = [
    { provider: 'p', providerName: 'P', model: 'main', name: 'Main Model' },
    { provider: 'p', providerName: 'P', model: 'alt', name: 'Alt Model' },
  ]
  const emptyStats = { durationMs: 0, ttftMs: null, usage: null }
  const baseEvaluation: EvaluationRecord = {
    id: 'eval-ui-1',
    chainId: 'eval-ui-1',
    createdAt: 1000,
    mode: 'compare',
    level: 'strict',
    status: 'complete',
    score: 82,
    dimensions: [],
    advice: ['缺陷一：结论缺依据'],
    rawOutput: '',
    judge: { provider: 'deepseek', model: 'chat' },
    verdict: {
      winner: 'current',
      summary: '当前版本更清晰',
      stopRecommendation: 'continue',
      confidence: 'high',
      conflictSignals: [],
      stopSignals: [],
    },
  }
  const comparePaneProps = {
    t: translateZh,
    language: 'zh' as const,
    level: 'strict' as const,
    onLevelChange: noop,
    models,
    mainSelection: { provider: 'p', model: 'main', reasoningEffort: null },
    readonly: false,
    chainAtCap: false,
    nextVersionNumber: 1,
    currentRefLabel: 'v3',
    testInput: '测试',
    onTestInputChange: noop,
    rightOverride: false,
    onRightOverrideChange: noop,
    rightSelection: {},
    onRightSelectionChange: noop,
    testSelection: {},
    onTestSelectionChange: noop,
    originalPrompt: '原始',
    currentPrompt: '当前',
    variableDefaults: {},
    compareVariables: {},
    onCompareVariableChange: noop,
    compare: {
      phase: 'done' as const,
      sidePhase: { original: 'done' as const, current: 'done' as const },
      output: { original: '原版输出', current: '当前输出' },
      reasoning: { original: '', current: '' },
      stats: {
        original: { ...emptyStats, durationMs: 2000, ttftMs: 200 },
        current: { ...emptyStats, durationMs: 3000, ttftMs: 300 },
      },
    },
    evaluation: baseEvaluation,
    evaluating: false,
    error: null,
    onRun: noop,
    onStop: noop,
    onSend: noop,
    onBringDefect: noop,
  }
  const okHtml = renderToStaticMarkup(React.createElement(ComparePane, comparePaneProps))
  assert.ok(okHtml.includes('class="po-pane po-evalpane" data-testid="compare-pane"'))
  assert.ok(okHtml.includes('po-cmpcard po-is-win'))
  assert.ok(okHtml.includes('v3 ✓'))
  assert.match(okHtml, /class="po-verdict po-verdict-ok"/)
  assert.ok(okHtml.includes('3× Judge'))
  assert.ok(okHtml.includes('po-linkbtn'))
  assert.match(okHtml, /class="po-btn" data-testid="cmp-send"/)
  assert.ok(!okHtml.includes('右列：'))

  const overrideHtml = renderToStaticMarkup(
    React.createElement(ComparePane, {
      ...comparePaneProps,
      rightOverride: true,
      rightSelection: { provider: 'p', model: 'alt' },
    }),
  )
  assert.ok(overrideHtml.includes('右列：Alt Model'))

  const warnHtml = renderToStaticMarkup(
    React.createElement(ComparePane, {
      ...comparePaneProps,
      evaluation: {
        ...baseEvaluation,
        verdict: {
          winner: 'tie',
          summary: '两版各有得失',
          stopRecommendation: 'stop',
          confidence: 'low',
          conflictSignals: [{ id: 'score-gap', description: '分差较小' }],
          stopSignals: [],
        },
      },
    }),
  )
  assert.match(warnHtml, /class="po-verdict po-verdict-warn"/)
  assert.ok(!warnHtml.includes('po-cmpcard po-is-win'))
  assert.ok(!warnHtml.includes('✓'))

  const resultEval: EvaluationRecord = {
    id: 'eval-result-1',
    chainId: 'eval-result-1',
    createdAt: 1000,
    mode: 'result',
    level: 'strict',
    status: 'complete',
    score: 77,
    dimensions: [{ id: 'clarity', level: 4, quote: '', rationale: '结构清楚' }],
    advice: [],
    patchPlan: [],
    rawOutput: '',
    judge: { provider: 'deepseek', model: 'chat' },
    durationMs: 2400,
    usage: { inputTokens: 10, outputTokens: 20, totalTokens: 1234 },
  }
  const evaluationProps = {
    t: translateZh,
    language: 'zh' as const,
    evalMode: 'result' as const,
    onModeChange: noop,
    level: 'strict' as const,
    onLevelChange: noop,
    onRetryCompare: noop,
    judge: { override: false, provider: '', model: '', reasoningEffort: null },
    onJudgeChange: noop,
    mainSelection: { provider: 'deepseek', model: 'chat', reasoningEffort: null },
    models,
    testInput: '',
    onTestInputChange: noop,
    modelOutput: '结果输出',
    onModelOutputChange: noop,
    evaluation: resultEval,
    evaluating: false,
    error: null,
    stale: false,
    target: { text: '帮我写周报', target: 'input' as const, refLabel: 'input' },
    evaluationTarget: { text: '帮我写周报', target: 'input' as const, refLabel: 'input' },
    precheck: {
      ok: false,
      issues: [{ code: 'unbound_variable' as const, severity: 'warn' as const, detail: { name: 'x' } }],
      structure: { ok: true, unclosedFence: false, unclosedPlaceholder: false },
      variables: { used: ['x'], bound: [], unbound: ['x'] },
      injectRisks: [],
      chars: 6,
      maxChars: 20000,
      overLimit: false,
    },
    onRun: noop,
    onStop: noop,
    onNotify: noop,
    targetText: '帮我写周报',
    targetVersionId: null,
    nextVersionNumber: 1,
    atCap: false,
    readonly: false,
    rewriting: false,
    onApplyPatches: noop,
    onRewrite: noop,
  }
  const resultHtml = renderToStaticMarkup(React.createElement(EvaluationPane, evaluationProps))
  assert.ok(resultHtml.includes('耗时 2.4s'))
  assert.ok(resultHtml.includes('1234 Token'))
  assert.ok(resultHtml.includes('3× Judge'))
  assert.ok(resultHtml.includes('po-dimname'))
  assert.ok(resultHtml.indexOf('data-testid="eval-precheck"') < resultHtml.indexOf('data-testid="eval-footer"'))

  const readonlyHtml = renderToStaticMarkup(React.createElement(EvaluationPane, { ...evaluationProps, readonly: true }))
  assert.ok(readonlyHtml.includes('data-testid="eval-readonly-summary"'))
  assert.ok(readonlyHtml.includes('77'))
  assert.ok(!readonlyHtml.includes('data-testid="eval-run"'))
  assert.ok(!readonlyHtml.includes('data-testid="eval-patch-apply"'))
  assert.ok(!readonlyHtml.includes('data-testid="eval-scorecard"'))
  const readonlyEmptyHtml = renderToStaticMarkup(
    React.createElement(EvaluationPane, { ...evaluationProps, readonly: true, evaluation: null }),
  )
  assert.ok(readonlyEmptyHtml.includes('data-testid="eval-readonly-empty"'))
  assert.ok(readonlyEmptyHtml.includes('尚未评估这条历史记录'))
  assert.ok(!readonlyEmptyHtml.includes('data-testid="eval-empty"'))
})

test('E2E: 补丁预览支持 Escape 收起且不误关对话框', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    await page.goto(`${origin}/?scenario=patch-eval`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.locator('[data-testid="tab-evaluate"]').click()
    await page.locator('[data-testid="eval-run"]').click()
    await page.waitForSelector('[data-testid="eval-patch-preview"]')
    await page.locator('[data-testid="eval-patch-preview"]').click()
    await page.waitForSelector('[data-testid="eval-patch-preview-panel"]')
    await page.keyboard.press('Escape')
    await page.waitForFunction(
      () => document.querySelector('[data-testid="eval-patch-preview-panel"]') === null,
      undefined,
      { timeout: 2000 },
    )
    assert.equal(await page.locator('[data-testid="eval-patch-preview"]').getAttribute('aria-expanded'), 'false')
  } finally {
    await page.close()
  }
})

test('E2E: 历史页卡片与详情按最新完整评估展示分数与引用版本', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    streamMode = 'normal'
    await page.goto(`${origin}/?scenario=history-evals`)
    await page.locator('#po-input').fill('帮我把周报需求写给团队')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.waitForFunction(() => ((window as any).studioProbe?.historyStore?.length ?? 0) === 1)
    await page.locator('.po-topnav .po-navlink').nth(1).click()
    await page.waitForSelector('.po-histcard')
    const card = page.locator('.po-histcard').first()
    assert.ok((await card.textContent())?.includes('评估 95（引用 v1）'))
    await card.click()
    await page.waitForSelector('.po-histdetail')
    assert.ok((await page.locator('.po-histdhead').textContent())?.includes('评估 95（引用 v1）'))
    assert.ok((await page.locator('.po-histvcard').textContent())?.includes('评估 95'))
  } finally {
    await page.close()
  }
})

test('E2E: 对比评估重跑沿用 compare 档位，切 prompt-only 后发起评估按 prompt-only 发送', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(5000)
  try {
    await page.goto(`${origin}/?scenario=normal`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.locator('[data-testid="tab-compare"]').click()
    await page.locator('[data-testid="cmp-input"]').fill('测试输入')
    await page.locator('[data-testid="cmp-run"]').click()
    await page.waitForFunction(
      () => document.querySelector('[data-testid="cmp-send"]')?.hasAttribute('disabled') === false,
    )
    await page.locator('[data-testid="cmp-send"]').click()
    await page.waitForSelector('[data-testid="eval-compare-verdict"]')
    assert.equal(await page.locator('[data-testid="tab-evaluate"]').getAttribute('aria-selected'), 'true')
    const evalCalls = (): Promise<Array<{ payload: { mode?: string; level?: string } }>> =>
      page.evaluate(() => (window as any).studioProbe.calls.filter((call: any) => call.endpoint === 'evaluate'))
    const first = await evalCalls()
    assert.equal(first.length, 1)
    assert.equal(first[0]?.payload.mode, 'compare')
    assert.equal(first[0]?.payload.level, 'standard')
    assert.equal(await page.locator('[data-testid="eval-compare-rerun"]').count(), 1)

    await page.locator('[data-testid="eval-level-strict"]').click()
    await page.locator('[data-testid="eval-compare-rerun"]').click()
    await page.waitForFunction(
      () => (window as any).studioProbe.calls.filter((call: any) => call.endpoint === 'evaluate').length === 2,
    )
    const second = await evalCalls()
    assert.equal(second[1]?.payload.mode, 'compare')
    assert.equal(second[1]?.payload.level, 'strict')

    await page.locator('[data-testid="eval-mode-prompt-only"]').click()
    await page.locator('[data-testid="eval-run"]').click()
    await page.waitForFunction(
      () => (window as any).studioProbe.calls.filter((call: any) => call.endpoint === 'evaluate').length === 3,
    )
    const third = await evalCalls()
    assert.equal(third[2]?.payload.mode, 'prompt-only')
  } finally {
    await page.close()
  }
})

test('E2E: 历史恢复的 compare 报告不显示重跑按钮', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(5000)
  try {
    streamMode = 'normal'
    await page.goto(`${origin}/?scenario=history-evals`)
    await page.locator('#po-input').fill('帮我把周报需求写给团队')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.waitForFunction(() => ((window as any).studioProbe?.historyStore?.length ?? 0) === 1)
    await page.locator('.po-topnav .po-navlink').nth(1).click()
    await page.waitForSelector('.po-histcard')
    await page.locator('.po-histcard').first().click()
    await page.waitForSelector('.po-histdetail')
    await page.locator('.po-histuse').first().click()
    await page.waitForSelector('[data-testid="tab-evaluate"]')
    await page.locator('[data-testid="tab-evaluate"]').click()
    await page.waitForSelector('[data-testid="eval-readonly-summary"]')
    assert.ok((await page.locator('[data-testid="eval-readonly-summary"]').textContent())?.includes('95'))
    assert.equal(await page.locator('[data-testid="eval-compare-rerun"]').count(), 0)
    assert.equal(await page.locator('[data-testid="eval-run"]').count(), 0)

    // 复制为新链后不携带任何内存对比输入，点 eval-run 按当前 Tab 模式发起评估且不报错
    await page.locator('.po-topnav .po-navlink').nth(1).click()
    await page.waitForSelector('.po-histcard')
    await page.locator('.po-histcard').first().click()
    await page.waitForSelector('.po-histdetail')
    await page.locator('.po-histcopy').first().click()
    await page.waitForSelector('[data-testid="tab-evaluate"]')
    await page.locator('[data-testid="tab-evaluate"]').click()
    await page.locator('[data-testid="eval-run"]').click()
    await page.waitForFunction(
      () => (window as any).studioProbe.calls.filter((call: any) => call.endpoint === 'evaluate').length >= 1,
    )
    const payload = await page.evaluate(
      () => (window as any).studioProbe.calls.filter((call: any) => call.endpoint === 'evaluate')[0]?.payload,
    )
    assert.equal(payload?.mode, 'prompt-only')
    assert.equal(await page.locator('[data-testid="eval-compare-rerun"]').count(), 0)
  } finally {
    await page.close()
  }
})

test('E2E: 可写历史链恢复 compare 报告后不显示重跑按钮且可直接发起评估', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(5000)
  try {
    await page.goto(`${origin}/?scenario=history-evals`)
    await page.locator('#po-input').fill('帮我把周报需求写给团队')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.waitForFunction(() => ((window as any).studioProbe?.historyStore?.length ?? 0) === 1)
    await page.locator('[data-testid="tab-evaluate"]').click()
    await page.waitForSelector('[data-testid="eval-scorecard"]')
    assert.equal(await page.locator('[data-testid="eval-compare-rerun"]').count(), 0)
    await page.locator('[data-testid="eval-run"]').click()
    await page.waitForFunction(
      () => (window as any).studioProbe.calls.filter((call: any) => call.endpoint === 'evaluate').length >= 1,
    )
    const payload = await page.evaluate(
      () => (window as any).studioProbe.calls.filter((call: any) => call.endpoint === 'evaluate')[0]?.payload,
    )
    assert.equal(payload?.mode, 'prompt-only')
  } finally {
    await page.close()
  }
})

test('E2E: 连续历史刷新中止首次请求且慢响应不覆盖最新结果', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(6000)
  try {
    await page.goto(`${origin}/?scenario=history-abort`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.waitForFunction(() => {
      const probe = (window as any).studioProbe
      return probe?.historyAbort?.calls >= 2 && probe.historyAbort.slowResolved === true
    })
    const aborted = await page.evaluate(() => (window as any).studioProbe.historyAbort.signals[0]?.aborted === true)
    assert.equal(aborted, true)
    await page.locator('[data-testid="tab-evaluate"]').click()
    await page.waitForSelector('[data-testid="eval-scorecard"]')
    const scoreText = await page.locator('[data-testid="eval-scorecard"]').textContent()
    assert.ok(scoreText?.includes('22'))
    assert.ok(!scoreText?.includes('11'))
  } finally {
    await page.close()
  }
})

test('E2E: 双栏实测右列选型联动清空、清空覆写与默认推理强度', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(5000)
  try {
    await page.goto(`${origin}/?scenario=no-effort-model`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.locator('[data-testid="tab-compare"]').click()
    const right = page.locator('[data-testid="cmp-right-model"]')
    await page.locator('[data-testid="cmp-override-toggle"]').check()
    // P-2：勾选覆写后默认选中右列首个候选，不再停留在「同主模型」占位。
    assert.notEqual(await right.inputValue(), '')
    const left = page.locator('[data-testid="cmp-test-model"]')
    await right.selectOption('deepseek\u0000reasoner')
    assert.equal(await right.inputValue(), 'deepseek\u0000reasoner')
    await left.selectOption('deepseek\u0000reasoner')
    assert.equal(await right.inputValue(), '')
    await right.selectOption('deepseek\u0000chat')
    assert.equal(await right.inputValue(), 'deepseek\u0000chat')
    await right.selectOption('')
    assert.equal(await right.inputValue(), '')
    // 左列回到主模型后右列才可重新选择 reasoner，用于校验默认推理强度。
    await left.selectOption('')
    await right.selectOption('deepseek\u0000reasoner')
    await page.locator('[data-testid="cmp-input"]').fill('测试输入')
    await page.locator('[data-testid="cmp-run"]').click()
    await page.waitForFunction(
      () => document.querySelector('[data-testid="cmp-send"]')?.hasAttribute('disabled') === false,
    )
    const body = lastStreamBody as {
      right?: { provider?: string; model?: string; reasoningEffort?: string | null }
      rightOverride?: boolean
    }
    assert.equal(body?.rightOverride, true)
    assert.equal(body?.right?.provider, 'deepseek')
    assert.equal(body?.right?.model, 'reasoner')
    assert.equal(body?.right?.reasoningEffort, 'medium')
    await left.selectOption('deepseek\u0000reasoner')
    assert.equal(await right.inputValue(), '')
    // 主模型推理强度为 high 时，右列选择无默认推理强度的模型不得继承主模型强度。
    await right.selectOption('deepseek\u0000plain')
    const before = lastStreamBody
    await page.locator('[data-testid="cmp-run"]').click()
    let settled = false
    for (let i = 0; i < 100 && !settled; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10))
      settled = lastStreamBody !== before
    }
    assert.equal((lastStreamBody as any)?.right?.model, 'plain')
    assert.equal((lastStreamBody as any)?.right?.reasoningEffort, null)
  } finally {
    await page.close()
  }
})

test('E2E: 补丁预览面板语义与设置弹窗打开时 Escape 不误关预览', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    await page.goto(`${origin}/?scenario=patch-eval`)
    await page.locator('#po-input').fill('帮我写周报')
    await page.getByRole('button', { name: /开始优化/ }).click()
    await page.waitForSelector('.po-verline')
    await page.locator('[data-testid="tab-evaluate"]').click()
    await page.locator('[data-testid="eval-run"]').click()
    await page.waitForSelector('[data-testid="eval-patch-preview"]')
    await page.locator('[data-testid="eval-patch-preview"]').click()
    const panel = page.locator('[data-testid="eval-patch-preview-panel"]')
    await panel.waitFor()
    const region = panel.locator('[role="region"]')
    assert.equal(await region.count(), 1)
    const label = await region.first().getAttribute('aria-label')
    assert.ok(label && label.trim().length > 0)

    await page.locator('.po-settings-trigger').click()
    await page.waitForSelector('.po-settings-dialog')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('.po-settings-dialog') === null)
    assert.equal(await panel.count(), 1)
    await page.keyboard.press('Escape')
    await page.waitForFunction(
      () => document.querySelector('[data-testid="eval-patch-preview-panel"]') === null,
      undefined,
      {
        timeout: 2000,
      },
    )
  } finally {
    await page.close()
  }
})

// ---------------------------------------------------------------------------
// Issue #10：对话输入框快捷入口、防覆盖与回填安全守卫
// ---------------------------------------------------------------------------

type FakeQuickEntryHost = {
  host: QuickEntryHost
  drafts: Map<string, string>
  fills: { sessionId: string; text: string; notice: string }[]
  panel: string | null
  mainSession: string | undefined
  setMain(sessionId: string): void
  editDraft(sessionId: string, draft: string): void
  removeSession(sessionId: string): void
}

function createFakeQuickEntryHost(initial: Record<string, string>, main: string): FakeQuickEntryHost {
  const drafts = new Map(Object.entries(initial))
  const fills: { sessionId: string; text: string; notice: string }[] = []
  const fake: FakeQuickEntryHost = {
    drafts,
    fills,
    panel: null,
    mainSession: main,
    setMain(sessionId) {
      fake.mainSession = sessionId
    },
    editDraft(sessionId, draft) {
      drafts.set(sessionId, draft)
    },
    removeSession(sessionId) {
      drafts.delete(sessionId)
    },
    host: {
      showWorkbench() {
        fake.panel = PANEL_ID
      },
      hasSession(sessionId) {
        return drafts.has(sessionId)
      },
      currentMainSessionId() {
        return fake.mainSession
      },
      readDraft(sessionId) {
        return drafts.get(sessionId)
      },
      fillDraft(sessionId, text, notice) {
        if (!drafts.has(sessionId)) return false
        fills.push({ sessionId, text, notice })
        drafts.set(sessionId, text)
        fake.mainSession = sessionId
        return true
      },
    },
  }
  return fake
}

function createQuickEntryController(host: FakeQuickEntryHost) {
  return new PromptStudioController({
    translate: translateZh,
    language: 'zh',
    host: host.host,
  })
}

/** 用纯 reducer 派发构造一条已完成的优化版本链（不触网）。 */
function seedDoneChain(controller: PromptStudioController, input: string, output: string): void {
  controller.dispatch({ type: 'setInput', input })
  controller.dispatch({ type: 'start', kind: 'optimize', now: 1000, chainId: 'chain-quick-entry' })
  controller.dispatch({
    type: 'stream',
    event: {
      type: 'meta',
      requestId: 'req-1',
      mode: 'user',
      templateId: 'builtin-optimize-user',
      provider: 'p',
      model: 'm',
    },
  })
  controller.dispatch({ type: 'stream', event: { type: 'delta', text: output } })
  controller.dispatch({
    type: 'stream',
    event: { type: 'done', finishReason: 'stop', stopped: false, usage: null, durationMs: 12, ttftMs: 3 },
  })
}

test('快捷入口：非空草稿打开工作台并冻结快照，空草稿打开空白工作台，零模型调用', () => {
  const fake = createFakeQuickEntryHost({ s1: '请帮我优化这段草稿' }, 's1')
  const controller = createQuickEntryController(fake)
  try {
    controller.requestQuickEntry('s1', '请帮我优化这段草稿')
    assert.equal(fake.panel, PANEL_ID)
    assert.deepEqual(controller.getSnapshot().frozenDraft, {
      sourceSessionId: 's1',
      initialDraftSnapshot: '请帮我优化这段草稿',
    })
    assert.equal(controller.getSnapshot().state.input, '请帮我优化这段草稿')
    assert.equal(controller.getSnapshot().state.phase, 'idle')
    assert.equal(controller.getSnapshot().state.chain, null)

    // 已有输入与版本链时，空草稿直接打开空白工作台并清掉冻结快照
    seedDoneChain(controller, '旧提示词', '优化后的旧提示词')
    assert.ok(controller.getSnapshot().state.chain)
    controller.requestQuickEntry('s1', '   ')
    assert.equal(controller.getSnapshot().state.input, '')
    assert.equal(controller.getSnapshot().state.chain, null)
    assert.equal(controller.getSnapshot().frozenDraft, null)
    assert.equal(controller.getSnapshot().pendingOverwrite, null)
    controller.dispose()
  } finally {
    controller.dispose()
  }
})

test('快捷入口 S5：运行中不打断，仅切到工作台并提示等待完成或手动停止', () => {
  const fake = createFakeQuickEntryHost({ s1: '旧草稿' }, 's1')
  const controller = createQuickEntryController(fake)
  try {
    controller.dispatch({ type: 'start', kind: 'optimize', now: 2000, chainId: 'chain-running' })
    assert.equal(controller.getSnapshot().state.phase, 'running')
    fake.panel = null
    controller.requestQuickEntry('s1', '新草稿')
    assert.equal(fake.panel, PANEL_ID)
    assert.equal(controller.getSnapshot().state.phase, 'running')
    assert.equal(controller.getSnapshot().frozenDraft, null)
    assert.equal(controller.getSnapshot().pendingOverwrite, null)
    assert.equal(controller.getSnapshot().notice, zh.quickEntryRunningNotice)
    controller.dispose()
  } finally {
    controller.dispose()
  }
})

test('快捷入口 S5：未入链编辑文本与带入草稿不同时先确认，替换/保留两分支准确', () => {
  const fake = createFakeQuickEntryHost({ s1: '带入草稿' }, 's1')
  const controller = createQuickEntryController(fake)
  try {
    controller.dispatch({ type: 'setInput', input: '手写未入链的内容' })
    controller.requestQuickEntry('s1', '带入草稿')
    assert.equal(controller.getSnapshot().pendingOverwrite?.initialDraftSnapshot, '带入草稿')
    assert.equal(controller.getSnapshot().state.input, '手写未入链的内容')
    assert.equal(controller.getSnapshot().frozenDraft, null)

    // 保留现有内容
    controller.cancelOverwrite()
    assert.equal(controller.getSnapshot().pendingOverwrite, null)
    assert.equal(controller.getSnapshot().state.input, '手写未入链的内容')
    assert.equal(controller.getSnapshot().frozenDraft, null)

    // 替换并冻结新快照
    controller.requestQuickEntry('s1', '带入草稿')
    controller.confirmOverwrite()
    assert.equal(controller.getSnapshot().pendingOverwrite, null)
    assert.equal(controller.getSnapshot().state.input, '带入草稿')
    assert.deepEqual(controller.getSnapshot().frozenDraft, {
      sourceSessionId: 's1',
      initialDraftSnapshot: '带入草稿',
    })
    controller.dispose()
  } finally {
    controller.dispose()
  }
})

test('快捷入口 S5：已有版本链且输入区就是原草稿时无缝载入新草稿，旧链已留存历史', async () => {
  const saved: unknown[] = []
  const fake = createFakeQuickEntryHost({ s1: '新草稿' }, 's1')
  const controller = new PromptStudioController({
    translate: translateZh,
    language: 'zh',
    host: fake.host,
    connection: {
      rpc: {
        call: async (_channel, endpoint, payload) => {
          if (endpoint === 'history/save') {
            saved.push(payload)
            return { ok: true, value: (payload as { chain: unknown }).chain }
          }
          return { ok: true, value: {} }
        },
      },
    },
  })
  try {
    seedDoneChain(controller, '旧提示词', '优化后的提示词')
    await controller.waitForPendingSaves()
    assert.equal(saved.length, 1)
    assert.equal(controller.getSnapshot().state.input, '旧提示词')
    controller.requestQuickEntry('s1', '新草稿')
    assert.equal(controller.getSnapshot().pendingOverwrite, null)
    assert.equal(controller.getSnapshot().state.input, '新草稿')
    assert.equal(controller.getSnapshot().state.chain, null)
    await controller.waitForPendingSaves()
    assert.deepEqual(saved[0] && (saved[0] as { chain: { originalPrompt: string } }).chain.originalPrompt, '旧提示词')
    controller.dispose()
  } finally {
    controller.dispose()
  }
})

test('回填 Q5：草稿未变且未切会话时直接写入生效文本（含手工微调）并提示不可撤销与引用标签', () => {
  const fake = createFakeQuickEntryHost({ s1: '原始草稿' }, 's1')
  const controller = createQuickEntryController(fake)
  try {
    controller.requestQuickEntry('s1', '原始草稿')
    seedDoneChain(controller, '原始草稿', '生成结果')
    controller.requestRefill()
    assert.equal(fake.fills.length, 1)
    assert.equal(fake.fills[0]?.sessionId, 's1')
    assert.equal(fake.fills[0]?.text, '生成结果')
    assert.equal(fake.fills[0]?.notice, zh.refillToast)
    assert.match(zh.refillToast, /不支持撤销/)
    assert.match(zh.refillToast, /引用标签/)
    assert.equal(fake.drafts.get('s1'), '生成结果')
    assert.equal(controller.getSnapshot().refillConflict, null)

    // 手工微调后回填生效文本 editedContent ?? generatedContent
    const versionId = controller.getSnapshot().state.activeVersionId
    controller.dispatch({ type: 'saveEdit', versionId, text: '手工改过的结果', now: 5000 })
    fake.editDraft('s1', '原始草稿')
    controller.requestRefill()
    assert.equal(fake.fills.length, 2)
    assert.equal(fake.fills[1]?.text, '手工改过的结果')
    controller.dispose()
  } finally {
    controller.dispose()
  }
})

test('回填 Q5 反例：源草稿改动、当前会话切换、源会话消失分别弹二次确认并保留两分支', async () => {
  const fake = createFakeQuickEntryHost({ s1: '原始草稿', s2: '其它会话' }, 's1')
  const controller = createQuickEntryController(fake)
  const clipboardCalls: string[] = []
  const originalClipboard = Object.getOwnPropertyDescriptor(globalThis.navigator, 'clipboard')
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        clipboardCalls.push(text)
      },
    },
  })
  try {
    controller.requestQuickEntry('s1', '原始草稿')
    seedDoneChain(controller, '原始草稿', '生成的生效文本')

    // 1) 源草稿已变
    fake.editDraft('s1', '原始草稿 + 用户继续编辑')
    controller.requestRefill()
    let conflict = controller.getSnapshot().refillConflict
    assert.equal(conflict?.reason, 'changed')
    assert.equal(conflict?.sessionExists, true)
    assert.equal(conflict?.currentDraft, '原始草稿 + 用户继续编辑')
    assert.equal(conflict?.targetText, '生成的生效文本')
    assert.equal(fake.fills.length, 0)

    // 仅复制文本：不改源草稿
    controller.copyRefillTextOnly()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual(clipboardCalls, ['生成的生效文本'])
    assert.equal(fake.drafts.get('s1'), '原始草稿 + 用户继续编辑')
    assert.equal(controller.getSnapshot().refillConflict, null)
    assert.equal(controller.getSnapshot().notice, zh.refillCopied)

    // 覆盖原会话草稿：写入并关闭确认
    controller.requestRefill()
    controller.confirmRefillOverwrite()
    assert.equal(fake.fills.length, 1)
    assert.equal(fake.fills[0]?.text, '生成的生效文本')
    assert.equal(fake.drafts.get('s1'), '生成的生效文本')
    assert.equal(controller.getSnapshot().refillConflict, null)

    // 2) 当前主会话已切到 s2
    fake.editDraft('s1', '原始草稿')
    fake.setMain('s2')
    controller.requestRefill()
    conflict = controller.getSnapshot().refillConflict
    assert.equal(conflict?.reason, 'switched')
    assert.equal(conflict?.sessionExists, true)
    assert.equal(fake.fills.length, 1)

    // 取消：不写入、不改主会话
    controller.cancelRefill()
    assert.equal(controller.getSnapshot().refillConflict, null)
    assert.equal(fake.fills.length, 1)
    assert.equal(fake.mainSession, 's2')

    // 3) 源会话已不存在：复制文本可用，覆盖按钮禁用并报错
    fake.removeSession('s1')
    controller.requestRefill()
    conflict = controller.getSnapshot().refillConflict
    assert.equal(conflict?.reason, 'missing')
    assert.equal(conflict?.sessionExists, false)
    controller.confirmRefillOverwrite()
    assert.equal(controller.getSnapshot().refillError, zh.refillSessionMissing)
    assert.equal(fake.fills.length, 1)
    controller.cancelRefill()
    assert.equal(controller.getSnapshot().refillError, null)
    controller.dispose()
  } finally {
    if (originalClipboard) Object.defineProperty(globalThis.navigator, 'clipboard', originalClipboard)
    else Reflect.deleteProperty(globalThis.navigator, 'clipboard')
    controller.dispose()
  }
})

test('回填按钮：无冻结快照或生效文本为空时禁用并给出原因', () => {
  const fake = createFakeQuickEntryHost({ s1: '' }, 's1')
  const controller = createQuickEntryController(fake)
  try {
    const html = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh, controller }))
    assert.ok(!html.includes('data-testid="result-refill"'))
    // 直接构造结果态（无冻结快照）验证按钮禁用
    seedDoneChain(controller, '提示词', '结果文本')
    const htmlWithResult = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh, controller }))
    assert.match(htmlWithResult, /data-testid="result-refill" disabled=""/)
    assert.ok(htmlWithResult.includes(zh.refillToChat))
    controller.dispose()
  } finally {
    controller.dispose()
  }
})

test('快捷入口来源提示与恢复：冻结快照后左栏显示来源与恢复，恢复把输入区还原为快照', () => {
  const fake = createFakeQuickEntryHost({ s1: '冻结时的草稿' }, 's1')
  const controller = createQuickEntryController(fake)
  try {
    controller.requestQuickEntry('s1', '冻结时的草稿')
    controller.dispatch({ type: 'setInput', input: '后来又改的' })
    const html = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh, controller }))
    assert.ok(html.includes(zh.quickEntrySourceHint))
    assert.match(html, /data-testid="draft-restore"/)
    controller.restoreFrozenDraft()
    assert.equal(controller.getSnapshot().state.input, '冻结时的草稿')
    assert.equal(controller.getSnapshot().notice, zh.draftRestored)
    controller.dispose()
  } finally {
    controller.dispose()
  }
})

test('快捷入口按钮：仅会话作用域渲染，点击读取实时草稿交给控制器（非空带入、空草稿打开空白）', () => {
  const fake = createFakeQuickEntryHost({ s1: '会话草稿' }, 's1')
  const controller = createQuickEntryController(fake)
  try {
    const Button = createQuickEntryButton(controller, fake.host)
    const noSession = renderToStaticMarkup(React.createElement(Button, {}))
    assert.equal(noSession, '')
    const markup = renderToStaticMarkup(React.createElement(Button, { sessionId: 's1', t: translateZh }))
    assert.match(markup, /data-testid="quick-entry-button"/)
    assert.ok(markup.includes(zh.quickEntry))
    assert.match(markup, /aria-label="带入工作台"/)
    controller.dispose()
  } finally {
    controller.dispose()
  }
})

test('回填/防覆盖弹窗静态语义：Escape 可关闭且呈 alertdialog 语义', () => {
  const fake = createFakeQuickEntryHost({ s1: '新带入' }, 's1')
  const controller = createQuickEntryController(fake)
  try {
    controller.dispatch({ type: 'setInput', input: '现有未入链文本' })
    controller.requestQuickEntry('s1', '新带入')
    const html = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh, controller }))
    assert.match(html, /role="alertdialog"/)
    assert.match(html, /aria-modal="true"/)
    assert.ok(html.includes(zh.overwriteTitle))
    assert.ok(html.includes(zh.overwriteCurrentLabel))
    assert.ok(html.includes(zh.overwriteIncomingLabel))
    assert.match(html, /data-testid="overwrite-cancel"/)
    assert.match(html, /data-testid="overwrite-confirm"/)
    controller.dispose()
  } finally {
    controller.dispose()
  }
})

test('真实宿主适配器：setDraft 同时切回源会话、清空 panel 并弹通知；缺服务安全降级', () => {
  const host = createClientHost(translateZh, {
    sessions: { 'session-1': { draft: '当前草稿', mainView: true }, 'session-2': { draft: '' } },
  })
  apply(host.ctx)
  const adapter = createQuickEntryHost(host.ctx)
  try {
    assert.equal(adapter.hasSession('session-2'), true)
    assert.equal(adapter.hasSession('session-missing'), false)
    assert.equal(adapter.currentMainSessionId(), 'session-1')
    assert.equal(adapter.readDraft('session-1'), '当前草稿')
    adapter.showWorkbench()
    assert.equal(host.panel, PANEL_ID)
    const ok = adapter.fillDraft('session-1', '回填文本', '已回填')
    assert.equal(ok, true)
    assert.equal(host.getDraft('session-1'), '回填文本')
    assert.deepEqual(host.notices.at(-1), { sessionId: 'session-1', level: 'info', text: '已回填' })
    assert.deepEqual(host.openSessionCalls, ['session-1'])
    assert.equal(adapter.fillDraft('session-missing', 'x', 'y'), false)
  } finally {
    host.dispose()
  }
})

test('E2E: 快捷入口回填守卫、冲突确认弹窗两分支、Escape 与焦点归还', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    streamMode = 'normal'
    streamCalls = 0
    await page.addInitScript(() => {
      ;(window as any).poCopiedCapture = []
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            ;(window as any).poCopiedCapture.push(text)
          },
        },
      })
    })
    await page.goto(`${origin}/?scenario=quick-entry`)
    await page.waitForSelector('[data-testid="input-start"]')
    await page.evaluate(() => (window as any).studioProbe.quick.controller.requestQuickEntry('session-a', '来源草稿'))
    await page.waitForFunction(
      () =>
        (document.querySelector('[data-testid="input-textarea"]') as HTMLTextAreaElement | null)?.value === '来源草稿',
    )
    assert.equal(await page.locator('[data-testid="draft-restore"]').isVisible(), true)
    // 零模型调用：带入冻结快照后尚未发起优化
    assert.equal(streamCalls, 0)

    // 生成一版，让回填按钮可用
    await page.locator('[data-testid="input-start"]').click()
    await page.waitForSelector('.po-verline')
    await page.waitForFunction(() =>
      document.querySelector('.po-resulttext')?.textContent?.includes('你好最终改写结果'),
    )
    const refill = page.locator('[data-testid="result-refill"]')
    assert.equal(await refill.isDisabled(), false)

    // 草稿未变且未切会话：直接回填生效文本并提示不可撤销/引用标签
    await refill.click()
    const direct = await page.evaluate(() => (window as any).studioProbe.quick.hostState)
    assert.equal(direct.filled.length, 1)
    assert.equal(direct.filled[0].id, 'session-a')
    assert.equal(direct.filled[0].text, '你好最终改写结果')
    assert.equal(direct.filled[0].notice, zh.refillToast)
    assert.equal(await page.locator('[data-testid="refill-conflict-dialog"]').count(), 0)

    // 源草稿已被修改：弹二次确认，Escape 关闭并把焦点还给回填按钮
    await page.evaluate(() => {
      ;(window as any).studioProbe.quick.hostState.sessions['session-a'] = '被改过的草稿'
    })
    await refill.focus()
    await refill.click()
    const dialog = page.locator('[data-testid="refill-conflict-dialog"]')
    await dialog.waitFor()
    assert.equal(await dialog.getAttribute('role'), 'alertdialog')
    assert.equal(await dialog.getAttribute('aria-modal'), 'true')
    assert.ok((await dialog.textContent())?.includes(zh.refillConflictChanged))
    assert.ok((await dialog.textContent())?.includes('被改过的草稿'))
    assert.ok((await dialog.textContent())?.includes(zh.refillSnapshotLabel))
    assert.equal(await page.evaluate(() => (window as any).studioProbe.quick.hostState.filled.length), 1)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'result-refill')

    // 仅复制文本：不改原草稿
    await refill.click()
    await dialog.waitFor()
    await page.locator('[data-testid="refill-copy-only"]').click()
    await dialog.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => (window as any).studioProbe.quick.hostState.filled.length), 1)
    assert.equal(
      await page.evaluate(() => (window as any).studioProbe.quick.hostState.sessions['session-a']),
      '被改过的草稿',
    )
    assert.deepEqual(await page.evaluate(() => (window as any).poCopiedCapture), ['你好最终改写结果'])
    assert.ok((await page.locator('.po-toast').textContent())?.includes(zh.refillCopied))

    // 仍然覆盖：写入生效文本
    await refill.click()
    await dialog.waitFor()
    await page.locator('[data-testid="refill-overwrite"]').click()
    await dialog.waitFor({ state: 'detached' })
    const afterOverwrite = await page.evaluate(() => (window as any).studioProbe.quick.hostState)
    assert.equal(afterOverwrite.filled.length, 2)
    assert.equal(afterOverwrite.sessions['session-a'], '你好最终改写结果')

    // 当前会话已切换：弹 switched 文案
    await page.evaluate(() => {
      const q = (window as any).studioProbe.quick
      q.hostState.sessions['session-a'] = '来源草稿'
      q.hostState.sessions['session-b'] = ''
      q.hostState.main = 'session-b'
    })
    await refill.click()
    await dialog.waitFor()
    assert.ok((await dialog.textContent())?.includes(zh.refillConflictSwitched))
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })

    // 源会话已不存在：覆盖按钮禁用
    await page.evaluate(() => {
      const q = (window as any).studioProbe.quick
      q.hostState.main = 'session-a'
      delete q.hostState.sessions['session-a']
    })
    await refill.click()
    await dialog.waitFor()
    assert.equal(await page.locator('[data-testid="refill-overwrite"]').isDisabled(), true)
    assert.ok((await dialog.textContent())?.includes(zh.refillConflictMissing))
  } finally {
    await page.close()
  }
})

test('E2E: 快捷入口防覆盖确认弹窗（取消/替换分支、Escape 与焦点恢复）', async () => {
  const { browser, origin } = await ensureE2eEnv()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(4000)
  try {
    await page.goto(`${origin}/?scenario=quick-entry`)
    await page.waitForSelector('[data-testid="input-start"]')
    await page.evaluate(() =>
      (window as any).studioProbe.quick.controller.requestQuickEntry('session-a', '第一版快捷草稿'),
    )
    await page.waitForFunction(
      () =>
        (document.querySelector('[data-testid="input-textarea"]') as HTMLTextAreaElement | null)?.value ===
        '第一版快捷草稿',
    )
    const textarea = page.locator('[data-testid="input-textarea"]')
    await textarea.fill('工作台里的未入链编辑')
    await textarea.focus()

    // 未入链编辑与带入草稿不同：弹防覆盖确认，焦点移入弹窗（首个按钮=取消）
    await page.evaluate(() =>
      (window as any).studioProbe.quick.controller.requestQuickEntry('session-a', '第二版快捷草稿'),
    )
    const dialog = page.locator('[data-testid="overwrite-dialog"]')
    await dialog.waitFor()
    assert.equal(await dialog.getAttribute('role'), 'alertdialog')
    assert.equal(await dialog.getAttribute('aria-modal'), 'true')
    const text = (await dialog.textContent()) ?? ''
    assert.ok(text.includes(zh.overwriteTitle))
    assert.ok(text.includes('工作台里的未入链编辑'))
    assert.ok(text.includes('第二版快捷草稿'))
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'overwrite-cancel')
    // Escape 关闭并归还焦点到触发前元素，工作台输入保持不变
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'input-textarea')
    assert.equal(await textarea.inputValue(), '工作台里的未入链编辑')

    // 取消：保留现有内容
    await page.evaluate(() =>
      (window as any).studioProbe.quick.controller.requestQuickEntry('session-a', '第二版快捷草稿'),
    )
    await dialog.waitFor()
    await page.locator('[data-testid="overwrite-cancel"]').click()
    await dialog.waitFor({ state: 'detached' })
    assert.equal(await textarea.inputValue(), '工作台里的未入链编辑')

    // 确认替换：冻结新快照并清空旧链
    await page.evaluate(() =>
      (window as any).studioProbe.quick.controller.requestQuickEntry('session-a', '第二版快捷草稿'),
    )
    await dialog.waitFor()
    await page.locator('[data-testid="overwrite-confirm"]').click()
    await dialog.waitFor({ state: 'detached' })
    assert.equal(await textarea.inputValue(), '第二版快捷草稿')
    assert.equal(await page.locator('[data-testid="draft-restore"]').isVisible(), true)
    assert.equal(await page.locator('[data-testid="result-refill"]').count(), 0)
  } finally {
    await page.close()
  }
})
