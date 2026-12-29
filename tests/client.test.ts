import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { apply, PromptStudioIcon, PromptStudioPage, shellStyles, StudioErrorBoundary } from '../src/client/index.ts'
import { createTranslate, en, NS, zh, type Translate } from '../src/client/locales.ts'
import { PANEL_ID } from '../src/shared/contract.ts'
import { createClientHost } from './fixtures/client-host.ts'

const translateZh = createTranslate('zh')
const translateEn = createTranslate('en')

test('工作台初始态按原型呈现完整表单，未交付能力标为后续版本', () => {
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
  assert.match(markup, /<textarea id="po-input"/)
  assert.match(markup, /class="po-seg" role="group"/)
  assert.match(markup, /aria-pressed="true"/)
  assert.match(markup, /0 \/ 20,000 字/)
  assert.match(markup, /class="po-btn po-btn-lg po-btn-primary" disabled="">开始优化/)
  assert.match(markup, /<button type="button" role="tab" aria-selected="false" disabled="" title="后续版本提供"/)
})

test('空态提供 2–3 个零 Token 一键示例胶囊与纸面插画', () => {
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

test('文案和主题色调由宿主决定，不写死颜色', () => {
  const html = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh }))
  assert.ok(!/#[0-9a-f]{3,8}\b|\brgba?\(/i.test(html))
  const css = shellStyles()
  const { tokens } = JSON.parse(
    readFileSync(new URL('../docs/evidence/host-tokens.json', import.meta.url), 'utf8'),
  ) as { tokens: { name: string }[] }
  const exported = new Set(tokens.map((token) => token.name))
  const referenced = new Set(
    [...css.matchAll(/var\((--dsw-alias-[\w-]+)\)/g)].flatMap((match) => (match[1] ? [match[1]] : [])),
  )
  assert.ok(referenced.size > 0)
  for (const token of referenced) assert.ok(exported.has(token), `styles.ts 引用了宿主未导出令牌 ${token}`)
  const brandmark = css.match(/\.po-brandmark\s*\{[^}]*\}/)?.[0] ?? ''
  assert.ok(brandmark.includes('var(--dsw-alias-label-on-color)'))
  assert.ok(brandmark.includes('linear-gradient(135deg, var(--dsw-alias-state-business-primary)'))
  const errcard = css.match(/\.po-errcard\s*\{[^}]*\}/)?.[0] ?? ''
  assert.ok(errcard.includes('var(--dsw-alias-state-error-primary)'))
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

test('渲染错误保留壳内兜底，正常内容可提取', () => {
  const rescued = new Error('实验渲染失败')
  assert.deepEqual(StudioErrorBoundary.getDerivedStateFromError(rescued), { failed: true })
  const boundary = new StudioErrorBoundary({ t: translateEn, children: null })
  assert.equal(boundary.render(), null)
  boundary.state = StudioErrorBoundary.getDerivedStateFromError(rescued)
  const fallback = renderToStaticMarkup(React.createElement(() => boundary.render()))
  assert.ok(fallback.includes(en.errorTitle))
  assert.ok(fallback.includes(en.retry))
  assert.match(fallback, /role="alert"/)
})

test('主面板与侧栏同键注册，生命周期可分离释放', () => {
  const host = createClientHost(translateZh)
  apply(host.ctx)
  assert.equal(host.dictionaryCount, 1)
  assert.equal(host.registrations.length, 2)
  assert.equal(host.registrations[0]?.name, 'main')
  assert.equal(host.registrations[0]?.key, PANEL_ID)
  assert.equal(host.registrations[1]?.name, 'sidebar.panellist')
  assert.equal(host.registrations[1]?.id, PANEL_ID)
  assert.equal(host.registrations[1]?.label?.(), zh.panelTitle)
  assert.equal(host.registrations[0]?.locale, NS)
  assert.deepEqual(host.effectLabels, [
    'prompt-studio: styles',
    'prompt-studio: dictionaries',
    'prompt-studio: main view',
    'prompt-studio: sidebar entry',
  ])
  host.disposeOne('prompt-studio: main view')
  assert.equal(host.registrations.length, 1)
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
  assert.equal(host.registrations.length, 1)
  assert.equal(remaining?.name, 'sidebar.panellist')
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
