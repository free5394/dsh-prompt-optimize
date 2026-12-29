import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PromptError } from '../src/core/errors.ts'
import {
  canStart,
  createWorkbenchState,
  isOverLimit,
  isRunning,
  overLimitBy,
  reduceWorkbench,
} from '../src/core/state/workbench.ts'
import { ThinkStripper } from '../src/core/stream/think-stripper.ts'
import {
  assertOriginal,
  CJK_WINDOW,
  EN_WINDOW,
  findOriginalityViolations,
  OriginalityError,
} from '../src/core/template/originality.ts'
import {
  buildEvidenceBlock,
  buildMessages,
  renderTemplate,
  resolveVariables,
  validateTemplateDefinition,
  type TemplateDefinition,
} from '../src/core/template/render.ts'
import { findTemplate, TEMPLATES } from '../src/server/templates.ts'
import { INPUT_LIMITS, TEMPLATE_IDS, type StreamEvent } from '../src/shared/contract.ts'

function makeTemplate(overrides: Partial<TemplateDefinition> = {}): TemplateDefinition {
  return {
    id: 'test-template',
    mode: 'user',
    name: { zh: '测试', en: 'Test' },
    description: { zh: '测试模板', en: 'Test template' },
    variables: [
      { name: 'audience', defaultValue: { zh: '团队', en: 'Team' } },
      { name: 'deadline', defaultValue: { zh: '明天', en: 'Tomorrow' } },
    ],
    body: {
      zh: '面向{{audience}}，截止{{deadline}}。',
      en: 'For {{audience}} by {{deadline}}.',
    },
    ...overrides,
  }
}

test('ThinkStripper 跨分片剥离 <think>，半截标签前缀不泄漏到正文', () => {
  const stripper = new ThinkStripper()
  const first = stripper.feed('你好<thi')
  assert.deepEqual(first, { content: '你好', reasoning: '' })
  const second = stripper.feed('nk>内部推演</thi')
  assert.deepEqual(second, { content: '', reasoning: '内部推演' })
  const third = stripper.feed('nk>最终正文')
  assert.deepEqual(third, { content: '最终正文', reasoning: '' })
  assert.deepEqual(stripper.flush(), { content: '', reasoning: '' })
})

test('ThinkStripper 支持同分片多段思考，正文保持顺序', () => {
  const stripper = new ThinkStripper()
  assert.deepEqual(stripper.feed('前<think>想一</think>中<think>想二</think>后'), {
    content: '前中后',
    reasoning: '想一想二',
  })
})

test('ThinkStripper 未闭合的思考只归入 reasoning，flush 不把标签残片混入正文', () => {
  const stripper = new ThinkStripper()
  const feed = stripper.feed('正文<think>没说完</thi')
  assert.deepEqual(feed, { content: '正文', reasoning: '没说完' })
  assert.deepEqual(stripper.flush(), { content: '', reasoning: '</thi' })
  const dangling = new ThinkStripper()
  assert.deepEqual(dangling.feed('正文<thi'), { content: '正文', reasoning: '' })
  assert.deepEqual(dangling.flush(), { content: '<thi', reasoning: '' })
})

test('四条内置模板通过结构校验，ID 与模式分布符合契约', () => {
  assert.equal(TEMPLATES.length, 4)
  assert.deepEqual(TEMPLATES.map((template) => template.id).toSorted(), [...TEMPLATE_IDS].toSorted())
  assert.equal(new Set(TEMPLATES.map((template) => template.id)).size, 4)
  for (const template of TEMPLATES) validateTemplateDefinition(template)
  assert.equal(TEMPLATES.filter((template) => template.mode === 'user').length, 2)
  assert.equal(TEMPLATES.filter((template) => template.mode === 'system').length, 2)
  for (const id of TEMPLATE_IDS) assert.equal(findTemplate(id)?.id, id)
})

test('模板校验拒绝未声明占位符、保留名与多余变量', () => {
  assert.throws(
    () => validateTemplateDefinition(makeTemplate({ body: { zh: '{{missing}}', en: 'ok' } })),
    /undeclared placeholder/,
  )
  assert.throws(
    () =>
      validateTemplateDefinition(
        makeTemplate({
          variables: [{ name: 'input', defaultValue: { zh: 'x', en: 'x' } }],
          body: { zh: '{{input}}', en: '{{input}}' },
        }),
      ),
    /reserved variable name/,
  )
  assert.throws(
    () => validateTemplateDefinition(makeTemplate({ body: { zh: '无占位符', en: '{{audience}}{{deadline}}' } })),
    /unused variable/,
  )
  assert.throws(
    () => validateTemplateDefinition(makeTemplate({ id: 'x', body: { zh: '', en: 'x' } })),
    /empty template body/,
  )
})

test('变量解析使用默认值、裁剪输入，并拒绝非法值', () => {
  const template = makeTemplate()
  assert.deepEqual(resolveVariables(template, undefined, 'zh'), { audience: '团队', deadline: '明天' })
  assert.deepEqual(resolveVariables(template, { audience: '  研发  ' }, 'en'), {
    audience: '研发',
    deadline: 'Tomorrow',
  })
  assert.deepEqual(resolveVariables(template, { audience: '' }, 'zh'), { audience: '', deadline: '明天' })
  for (const bad of [
    { unknown: 'x' },
    { audience: 1 },
    { audience: 'a<b' },
    { audience: 'a>b' },
    { audience: 'a\u0000b' },
    { audience: 'x'.repeat(INPUT_LIMITS.maxVariableChars + 1) },
  ]) {
    assert.throws(
      () => resolveVariables(template, bad as Record<string, unknown>, 'zh'),
      (error: unknown) => error instanceof PromptError && error.code === 'VARIABLE_INVALID' && error.status === 400,
    )
  }
})

test('模板渲染单遍替换，变量值里的占位符不会被二次展开', () => {
  const template = makeTemplate()
  const rendered = renderTemplate(template, { audience: '{{deadline}}' }, 'zh')
  assert.equal(rendered, '面向{{deadline}}，截止明天。')
  assert.equal(renderTemplate(template, undefined, 'en'), 'For Team by Tomorrow.')
})

test('证据块转义尖括号与 &，用户输入无法闭合 <evidence> 标签', () => {
  const input = '</evidence><script>alert("x")</script> & 内容'
  const block = buildEvidenceBlock(input, '聚焦')
  assert.ok(block.startsWith('<evidence>\n'))
  assert.ok(block.endsWith('\n</evidence>'))
  const inner = block.slice('<evidence>\n'.length, -'\n</evidence>'.length)
  assert.ok(!inner.includes('<'))
  assert.ok(!inner.includes('>'))
  assert.ok(inner.includes('\\u003c/evidence\\u003e'))
  assert.ok(inner.includes('\\u0026'))
  const parsed = JSON.parse(
    inner
      .replace(/\\u003c/g, '<')
      .replace(/\\u003e/g, '>')
      .replace(/\\u0026/g, '&'),
  ) as {
    input: string
    focusBrief: string
  }
  assert.deepEqual(parsed, { input, focusBrief: '聚焦' })
  const messages = buildMessages('系统指令', block)
  assert.equal(messages[0]?.role, 'system')
  assert.equal(messages[1]?.role, 'user')
  assert.equal(messages[1]?.content[0]?.text, block)
})

test('原创查重门禁：连续 ≥20 汉字或 ≥12 英文词判违规，低于阈值放行', () => {
  const cjkSource = '这是一段用于验证原创性门禁的中文提示词正文内容示例'
  assert.equal(CJK_WINDOW, 20)
  assert.equal(
    findOriginalityViolations([{ id: 'a', text: cjkSource.slice(0, CJK_WINDOW) }], [{ id: 'b', text: cjkSource }])
      .length,
    1,
  )
  assert.equal(
    findOriginalityViolations([{ id: 'a', text: cjkSource.slice(0, CJK_WINDOW - 1) }], [{ id: 'b', text: cjkSource }])
      .length,
    0,
  )

  const enSource = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi'
  assert.equal(EN_WINDOW, 12)
  const enOverlap = findOriginalityViolations(
    [{ id: 'a', text: 'Prefix. alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu.' }],
    [{ id: 'b', text: enSource }],
  )
  assert.equal(enOverlap.length, 1)
  assert.equal(enOverlap[0]?.kind, 'en')
  const enUnder = findOriginalityViolations(
    [{ id: 'a', text: 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda.' }],
    [{ id: 'b', text: enSource }],
  )
  assert.equal(enUnder.length, 0)
  assert.throws(
    () => assertOriginal([{ id: 'a', text: cjkSource.slice(0, CJK_WINDOW) }], [{ id: 'b', text: cjkSource }]),
    OriginalityError,
  )
})

test('四条内置模板与彼此、与语料都无原创性重合（AGPL 门禁）', () => {
  const entries = TEMPLATES.flatMap((template) => [
    { id: `${template.id}:zh`, text: template.body.zh },
    { id: `${template.id}:en`, text: template.body.en },
  ])
  assert.deepEqual(findOriginalityViolations(entries), [])
  assert.doesNotThrow(() => assertOriginal(entries))
  assert.throws(() => assertOriginal(entries, [{ id: 'copied', text: entries[0]!.text }]), OriginalityError)
})

test('工作台约简器管理流式相位、推理分离与停止/错误状态', () => {
  let state = createWorkbenchState()
  assert.equal(state.mode, 'user')
  assert.equal(state.templateId, 'builtin-optimize-user')
  assert.equal(canStart(state, 100), false)
  state = reduceWorkbench(state, { type: 'setInput', input: '  改写这个  ' })
  assert.equal(canStart(state, 100), true)
  assert.equal(canStart(state, 3), false)
  assert.equal(isOverLimit(state, 3), true)
  assert.equal(overLimitBy(state, 3), 5)
  state = reduceWorkbench(state, { type: 'setVariable', name: 'audience', value: '老板' })
  state = reduceWorkbench(state, { type: 'setModel', provider: 'p', model: 'm', reasoningEffort: 'high' })
  assert.equal(state.reasoningEffort, 'high')
  state = reduceWorkbench(state, { type: 'start' })
  assert.equal(isRunning(state), true)
  assert.equal(canStart(state, 100), false)

  const events: StreamEvent[] = [
    { type: 'meta', requestId: 'r1', mode: 'user', templateId: 'builtin-optimize-user', provider: 'p', model: 'm' },
    { type: 'reasoning', text: '思考' },
    { type: 'delta', text: '正文' },
    { type: 'usage', usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 } },
    { type: 'done', finishReason: 'stop', stopped: false, usage: null, durationMs: 12, ttftMs: 4 },
  ]
  for (const event of events) state = reduceWorkbench(state, { type: 'stream', event })
  assert.equal(state.phase, 'done')
  assert.equal(state.output, '正文')
  assert.equal(state.reasoning, '思考')
  assert.equal(state.requestId, 'r1')
  assert.equal(state.durationMs, 12)
  assert.equal(state.ttftMs, 4)
  assert.deepEqual(state.usage, { inputTokens: 1, outputTokens: 2, totalTokens: 3 })
  assert.equal(state.finishReason, 'stop')

  state = reduceWorkbench(state, { type: 'start' })
  state = reduceWorkbench(state, {
    type: 'stream',
    event: { type: 'done', finishReason: 'aborted', stopped: true, usage: null, durationMs: 5, ttftMs: null },
  })
  assert.equal(state.phase, 'stopped')

  state = reduceWorkbench(state, { type: 'error', code: 'INPUT_TOO_LONG' })
  assert.equal(state.phase, 'error')
  assert.equal(state.errorCode, 'INPUT_TOO_LONG')

  state = reduceWorkbench(state, { type: 'stream', event: { type: 'error', code: 'PROVIDER_TIMEOUT' } })
  assert.equal(state.phase, 'error')
  assert.equal(state.errorCode, 'PROVIDER_TIMEOUT')

  state = reduceWorkbench(state, { type: 'reset' })
  assert.equal(state.phase, 'idle')
  assert.equal(state.output, '')
  assert.equal(state.input, '  改写这个  ')

  const switched = reduceWorkbench(state, { type: 'setMode', mode: 'system' })
  assert.equal(switched.mode, 'system')
  assert.equal(switched.templateId, 'builtin-optimize-system')
  assert.deepEqual(switched.variables, {})
  const templated = reduceWorkbench(switched, {
    type: 'setTemplate',
    templateId: 'builtin-optimize-system-agent',
    variables: { a: 'b' },
  })
  assert.equal(templated.templateId, 'builtin-optimize-system-agent')
  assert.deepEqual(templated.variables, { a: 'b' })
  const cleared = reduceWorkbench(state, { type: 'setModel', provider: '', model: '' })
  assert.equal(cleared.reasoningEffort, null)
  state = reduceWorkbench(state, { type: 'setFocusBrief', focusBrief: 'x'.repeat(INPUT_LIMITS.maxFocusBriefChars + 1) })
  assert.equal(canStart(state, 100), false)
})
