import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { apply, PromptStudioIcon, PromptStudioPage, shellStyles, StudioErrorBoundary } from '../src/client/index.ts'
import { en, NS, zh, type Translate } from '../src/client/locales.ts'
import { PANEL_ID } from '../src/shared/contract.ts'
import { createClientHost } from './fixtures/client-host.ts'

const translateZh: Translate = (key) => zh[key]
const translateEn: Translate = (key) => en[key]

test('初始壳以宿主文案呈现，不伪造尚未交付的控件', () => {
  const markup = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh }))
  assert.match(markup, /<main class="po-root">/)
  assert.ok(markup.includes(zh.emptyTitle))
  assert.ok(markup.includes(zh.workspaceTitle))
  assert.ok(!markup.includes('panelTitle'))
  assert.ok(!/<(button|input|textarea|form|a)\b/.test(markup))
})

test('文案和主题色调由宿主决定', () => {
  const html = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh }))
  assert.ok(!/lang=|#[0-9a-f]{3,8}\b|\brgba?\(/i.test(html))
  const css = shellStyles()
  for (const token of ['brand-primary', 'bg-base', 'bg-layer-1', 'label-primary', 'border-l1', 'card-fill']) {
    assert.ok(css.includes(`var(--dsw-alias-${token})`) || html.includes(`var(--dsw-alias-${token})`))
  }
  const brandmark = css.match(/\.po-brandmark\s*\{[^}]*\}/)?.[0] ?? ''
  assert.ok(brandmark.includes('var(--dsw-alias-button-contrast-fill)'))
  assert.ok(brandmark.includes('var(--dsw-alias-label-primary-inverted)'))
  const retry = css.match(/\.po-error button\s*\{[^}]*\}/)?.[0] ?? ''
  assert.ok(retry.includes('var(--dsw-alias-button-contrast-fill)'))
  assert.ok(retry.includes('var(--dsw-alias-label-primary-inverted)'))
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

test('渲染内容保持语义化章节和装饰隐藏', () => {
  const html = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh }))
  assert.match(html, /<header class="po-masthead">/)
  assert.match(html, /<section class="po-hero" aria-labelledby="po-title">/)
  assert.match(html, /<h1 id="po-title">/)
  assert.match(html, /<footer class="po-note">/)
  for (const tag of html.match(/<svg[^>]*>/g) ?? []) assert.match(tag, /aria-hidden="true"/)
})
