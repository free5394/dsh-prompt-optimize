import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { apply, PromptStudioIcon, PromptStudioPage, shellStyles, StudioErrorBoundary } from '../src/client/index.ts'
import { en, NS, zh, type Translate } from '../src/client/locales.ts'
import { PANEL_ID } from '../src/shared/contract.ts'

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
  type Registered = { name?: string; key?: string; id?: string; locale?: string; label?: () => string }
  const registrations: Registered[] = []
  const scrapped: (() => void)[] = []
  let dictionaryCount = 0
  type Disposer = () => void
  const ctx = {
    effect(callback: () => Disposer | void) {
      const dispose = callback()
      if (dispose) scrapped.push(dispose)
    },
    locale: {
      register(namespace: string, dictionaries: { en: object; zh: object }): Disposer {
        assert.equal(namespace, NS)
        assert.equal(dictionaries.en, en)
        assert.equal(dictionaries.zh, zh)
        dictionaryCount += 1
        return () => {
          dictionaryCount -= 1
        }
      },
      bind(namespace: string): Translate {
        assert.equal(namespace, NS)
        return translateZh
      },
    },
    slots: {
      inject(name: string, factory: () => Disposer): Disposer {
        assert.ok(['main', 'sidebar.panellist'].includes(name))
        return factory()
      },
      register(options: Registered): Disposer {
        registrations.push(options)
        return () => {
          registrations.splice(registrations.indexOf(options), 1)
        }
      },
    },
  }
  apply(ctx)
  assert.equal(dictionaryCount, 1)
  assert.equal(registrations.length, 2)
  assert.equal(registrations[0].name, 'main')
  assert.equal(registrations[0].key, PANEL_ID)
  assert.equal(registrations[1].name, 'sidebar.panellist')
  assert.equal(registrations[1].id, PANEL_ID)
  assert.equal(registrations[1].label?.(), zh.panelTitle)
  assert.equal(registrations[0]?.locale, NS)
  for (const dispose of scrapped.toReversed()) dispose()
  assert.equal(dictionaryCount, 0)
  assert.equal(registrations.length, 0)
})

test('渲染内容保持语义化章节和装饰隐藏', () => {
  const html = renderToStaticMarkup(React.createElement(PromptStudioPage, { t: translateZh }))
  assert.match(html, /<header class="po-masthead">/)
  assert.match(html, /<section class="po-hero" aria-labelledby="po-title">/)
  assert.match(html, /<h1 id="po-title">/)
  assert.match(html, /<footer class="po-note">/)
  for (const tag of html.match(/<svg[^>]*>/g) ?? []) assert.match(tag, /aria-hidden="true"/)
})
