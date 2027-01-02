import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createTranslate } from '../src/client/locales.ts'
import { TemplatesPage } from '../src/client/workbench/TemplatesPage.ts'
import type { CustomTemplate } from '../src/shared/custom-templates.ts'
import { TEMPLATE_META } from '../src/shared/template-meta.ts'

const t = createTranslate('zh')

const custom: CustomTemplate = {
  id: 'custom-review',
  name: '我的评审模板',
  description: '关注验收标准',
  templateType: 'evaluate',
  body: '你是严格评审。',
  variables: [],
  createdAt: 1000,
  updatedAt: 1000,
}

test('模板库页：内置只读禁用编辑删除，自定义提供克隆/编辑/删除/导出，工具栏提供新建与导入', () => {
  const html = renderToStaticMarkup(
    React.createElement(TemplatesPage, {
      t,
      language: 'zh',
      templates: [custom],
      selectedTemplateId: TEMPLATE_META[0]!.id,
      selectedIterationTemplateId: 'builtin-iterate-targeted',
      onTemplatesChange: () => {},
      onNotify: () => {},
    }),
  )
  assert.ok(html.includes('data-testid="templates-page"'))
  assert.ok(html.includes('data-testid="templates-new"'))
  assert.ok(html.includes('data-testid="templates-import"'))
  assert.ok(html.includes('data-testid="template-card-custom-review"'))
  assert.ok(html.includes('data-testid="template-card-builtin-optimize-user"'))
  assert.equal(html.includes('data-testid="template-delete-custom-review"'), true)
  assert.equal(html.includes('data-testid="template-export-builtin-optimize-user"'), true)
  const builtinDelete = html.match(/<button[^>]*data-testid="template-delete-builtin-optimize-user"[^>]*>/)?.[0] ?? ''
  const builtinEdit = html.match(/<button[^>]*data-testid="template-edit-builtin-optimize-user"[^>]*>/)?.[0] ?? ''
  assert.ok(builtinDelete.includes('disabled'))
  assert.ok(builtinEdit.includes('disabled'))
  assert.ok(html.includes('我的评审模板'))
})
