import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PromptError } from '../src/core/errors.ts'
import {
  canStart,
  createWorkbenchState,
  isFocusBriefOverLimit,
  isOverLimit,
  isRunning,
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
  renderTemplate,
  resolveVariables,
  validateTemplateDefinition,
  type TemplateDefinition,
} from '../src/core/template/render.ts'
import { findTemplate, TEMPLATES } from '../src/server/templates.ts'
import { INPUT_LIMITS, TEMPLATE_IDS, type StreamEvent } from '../src/shared/contract.ts'
import { TEMPLATE_META } from '../src/shared/template-meta.ts'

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
    /未声明占位符/,
  )
  assert.throws(
    () =>
      validateTemplateDefinition(
        makeTemplate({
          variables: [{ name: 'input', defaultValue: { zh: 'x', en: 'x' } }],
          body: { zh: '{{input}}', en: '{{input}}' },
        }),
      ),
    /保留变量名/,
  )
  assert.throws(
    () => validateTemplateDefinition(makeTemplate({ body: { zh: '无占位符', en: '{{audience}}{{deadline}}' } })),
    /未使用的变量/,
  )
  assert.throws(
    () => validateTemplateDefinition(makeTemplate({ id: 'x', body: { zh: '', en: 'x' } })),
    /模板正文不能为空/,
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
})

test('原创查重门禁：连续 ≥20 汉字（剥离标点空格）或 ≥12 英文词判违规，同批互查不重复上报', () => {
  const cjkSource = '这是一段用于验证原创性门禁的中文提示词正文内容示例'
  assert.equal(CJK_WINDOW, 20)
  assert.equal(
    findOriginalityViolations([{ id: 'a', text: cjkSource.slice(0, CJK_WINDOW) }], [{ id: 'b', text: cjkSource }])
      .length,
    1,
  )
  // 含中文标点与空格的 20 汉字抄袭不得绕过查重
  const punctuated = '这是一段，用于验证 原创性门禁的。中文提示词；正文内容'
  const punctuatedHits = findOriginalityViolations([{ id: 'copy', text: punctuated }], [{ id: 'src', text: cjkSource }])
  assert.equal(punctuatedHits.length, 1)
  assert.equal(punctuatedHits[0]?.entryId, 'copy')
  assert.equal(punctuatedHits[0]?.sourceId, 'src')
  assert.equal(
    findOriginalityViolations([{ id: 'a', text: cjkSource.slice(0, CJK_WINDOW - 1) }], [{ id: 'b', text: cjkSource }])
      .length,
    0,
  )

  // 同批互查只上报单向一次，避免双向重复
  const peerHits = findOriginalityViolations([
    { id: 'first', text: cjkSource },
    { id: 'second', text: cjkSource },
  ])
  assert.equal(peerHits.length, 1)
  assert.equal(peerHits[0]?.entryId, 'first')
  assert.equal(peerHits[0]?.sourceId, 'second')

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
    (error: unknown) => error instanceof OriginalityError && /模板原创性校验未通过/.test(error.message),
  )
})

test('TEMPLATES 与 TEMPLATE_META 全字段一致且四条模板均包含 E3 防注水与禁捏造护栏', () => {
  assert.equal(TEMPLATES.length, TEMPLATE_META.length)
  for (const meta of TEMPLATE_META) {
    const template = findTemplate(meta.id)
    assert.ok(template, `缺少模板 ${meta.id}`)
    assert.equal(template.mode, meta.mode)
    assert.deepEqual(template.name, meta.name)
    assert.deepEqual(template.description, meta.description)
    assert.deepEqual(
      template.variables,
      meta.variables.map((variable) => ({ name: variable.name, defaultValue: variable.defaultValue })),
    )
    // E3 防注水：控篇幅 + 禁编造占位
    assert.match(template.body.zh, /体量|复杂度|篇幅|简短|轻量|从简/, `${meta.id} 中文缺控篇幅护栏`)
    assert.match(template.body.zh, /\[待补充：…\]/, `${meta.id} 中文缺占位符规则`)
    assert.match(
      template.body.en,
      /scale|size|complexity|compact|brief|concise|simple|short/i,
      `${meta.id} 英文缺控篇幅护栏`,
    )
    assert.match(template.body.en, /\[To fill: \.\.\.\]/, `${meta.id} 英文缺占位符规则`)
  }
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

  // 模式各自记忆模板，切换模板保留同名已填变量
  let modeState = createWorkbenchState()
  modeState = reduceWorkbench(modeState, { type: 'setVariable', name: 'audience', value: '架构师' })
  modeState = reduceWorkbench(modeState, { type: 'setVariable', name: 'deadline', value: '周五' })
  modeState = reduceWorkbench(modeState, { type: 'setTemplate', templateId: 'builtin-optimize-user-structured' })
  assert.equal(modeState.templateId, 'builtin-optimize-user-structured')
  assert.deepEqual(modeState.variables, { audience: '架构师' })
  modeState = reduceWorkbench(modeState, { type: 'setMode', mode: 'system' })
  assert.equal(modeState.mode, 'system')
  assert.equal(modeState.templateId, 'builtin-optimize-system')
  assert.deepEqual(modeState.variables, {})
  modeState = reduceWorkbench(modeState, { type: 'setTemplate', templateId: 'builtin-optimize-system-agent' })
  modeState = reduceWorkbench(modeState, { type: 'setMode', mode: 'user' })
  assert.equal(modeState.templateId, 'builtin-optimize-user-structured')
  modeState = reduceWorkbench(modeState, { type: 'setMode', mode: 'system' })
  assert.equal(modeState.templateId, 'builtin-optimize-system-agent')

  const cleared = reduceWorkbench(state, { type: 'setModel', provider: '', model: '' })
  assert.equal(cleared.reasoningEffort, null)
  state = reduceWorkbench(state, { type: 'setFocusBrief', focusBrief: 'x'.repeat(INPUT_LIMITS.maxFocusBriefChars + 1) })
  assert.equal(isFocusBriefOverLimit(state), true)
  assert.equal(canStart(state, 100), false)
})
