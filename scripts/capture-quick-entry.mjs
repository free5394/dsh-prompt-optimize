/**
 * 真实宿主快捷入口与安全回填视觉验收：在独立临时 DSH_HOME 的真实 Web 宿主中安装打包产物，
 * 用本地 mock SSE 后端驱动优化任务，走完「空草稿 / 非空冻结 / 运行中防打断 / 未入链防覆盖 /
 * 旧链留存历史 / 回填一致直写 / 回填冲突（草稿已变、会话已切）」全链路，
 * 截取 docs/evidence/quick-entry-*.png 并写一份可追溯的证据 JSON（docs/evidence/quick-entry.json）。
 * 运行：pnpm run capture:quick-entry（需 DSH_PACKAGE_PATH）。
 */
import { createServer } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCapture, setNativeValue } from './lib/capture.mjs'
import { mockProviderPatch, startMockOpenAi } from './lib/capture-mock.mjs'
import { readGitState } from './lib/git-state.mjs'
import {
  clickByPoint,
  clickSelector,
  clickSessionItem,
  dismissHostOverlays,
  focusComposerAndType,
  HOST_COMPOSER_SELECTOR,
  pressKey,
  readComposerText,
  seedWorkspace,
  sidebarEntryExpression,
  sleep,
  waitForValue,
  withIsolatedHost,
} from './lib/host-session.mjs'
import { assertScreenshotManifest } from './lib/screenshot-manifest.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(repository, 'docs', 'evidence')
const evidencePath = join(outDir, 'quick-entry.json')
const STREAM_PATH = '/api/prompt-studio/stream'
const waitUntil = (read, accept, label, timeout = 15000) => waitForValue(read, accept, label, timeout)

const DRAFT_A = '这是来源会话里的一段草稿，用来验证快捷入口。'
const DRAFT_B = '第二段草稿：用于触发工作台未入链草稿的防覆盖确认。'
const DRAFT_C = '第三段草稿：运行中从快捷入口触发，不应打断任务。'
const EXPECTED_RESULT = '部分已生成正文（续写完成）'

const mockState = { mode: 'normal' }
const mockRequests = []
const slowReleases = []
const mock = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }
  let body = ''
  req.on('data', (chunk) => (body += chunk))
  req.on('end', () => {
    let payload = {}
    try {
      payload = JSON.parse(body)
    } catch {
      payload = {}
    }
    mockRequests.push({ mode: payload.mode ?? null, templateId: payload.templateId ?? null })
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    })
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    send('meta', {
      type: 'meta',
      requestId: `mock-${Date.now()}`,
      mode: payload.mode === 'system' ? 'system' : 'user',
      templateId: payload.templateId ?? '',
      provider: payload.provider ?? 'deepseek',
      model: payload.model ?? 'chat',
    })
    send('reasoning', { type: 'reasoning', text: '模拟思考：先梳理要点，再改写措辞。' })
    const finish = () => {
      send('delta', { type: 'delta', text: '（续写完成）' })
      send('usage', { type: 'usage', usage: { inputTokens: 32, outputTokens: 18, totalTokens: 50 } })
      send('done', {
        type: 'done',
        finishReason: 'stop',
        durationMs: 1680,
        ttftMs: 240,
        usage: { inputTokens: 32, outputTokens: 18, totalTokens: 50 },
      })
      res.end()
    }
    send('delta', { type: 'delta', text: '部分已生成正文' })
    if (mockState.mode === 'slow') {
      slowReleases.push(finish)
      return
    }
    setTimeout(finish, 160)
  })
})
await new Promise((done) => mock.listen(0, '127.0.0.1', done))
const mockOrigin = `http://127.0.0.1:${mock.address().port}`
const releaseSlowStreams = () => {
  while (slowReleases.length > 0) {
    const release = slowReleases.shift()
    try {
      release()
    } catch {
      // 连接已关闭时忽略。
    }
  }
}

const shots = []
const checks = []
let exitCode = 0
const errors = []
const HOST_CHAT_REPLY = '已收到你的消息，会话已非空白。'
const hostMock = await startMockOpenAi({
  scriptErrors: errors,
  contentFor: () => HOST_CHAT_REPLY,
})
const hostProviderPatch = mockProviderPatch(hostMock.port)

const check = (name, passed, detail = '') => {
  checks.push({ name, passed: Boolean(passed), detail })
  if (!passed) throw new Error(`断言失败：${name}${detail ? `（${detail}）` : ''}`)
}
const equalCheck = (name, actual, expected) =>
  check(name, actual === expected, `期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`)

try {
  await withIsolatedHost(
    {
      repository,
      prefix: 'po-quick-',
      buildFirst: false,
      captureConsole: true,
      extraEnv: { MOCK_PROVIDER_KEY: 'mock-key' },
      configureProfile: async ({ home, patchPath }) => {
        await seedWorkspace(home, { path: repository })
        const existing = await readFile(patchPath, 'utf8')
        await writeFile(
          patchPath,
          `${existing.replace(/\[\]\s*$/, '')}${hostProviderPatch}- id: agent-default-model\n  name: '@deepseek-ai/dsh-agent-default-model'\n  config:\n    provider: mock\n    model: mock-judge\n`,
        )
      },
    },
    async (session) => {
      const { evaluate, capture } = await createCapture({
        session,
        outDir,
        screenshots: shots,
        beforeShot: () => dismissHostOverlays(session.evaluate),
      })
      const bodyHas = (needle) => evaluate(`document.body.innerText.includes(${JSON.stringify(needle)})`)
      const waitBodyHas = (needle, label, timeout = 15000) => waitUntil(() => bodyHas(needle), Boolean, label, timeout)
      const waitWorkbench = () =>
        waitUntil(() => evaluate(`Boolean(document.querySelector('.po-root'))`), Boolean, '工作台挂载')
      const waitConversation = () =>
        waitUntil(
          () =>
            evaluate(
              `Boolean(document.querySelector(${JSON.stringify(HOST_COMPOSER_SELECTOR)})) && !document.querySelector('.po-root')`,
            ),
          Boolean,
          '对话页挂载',
        )
      const inputValue = () => evaluate(`document.querySelector('#po-input')?.value ?? null`)
      const waitInputValue = (expected, label) =>
        waitUntil(
          () => inputValue(),
          (value) => value === expected,
          label,
          8000,
        )
      const composerValue = () => readComposerText(session)
      const waitComposerValue = (expected, label) =>
        waitUntil(
          () => composerValue(),
          (value) => (value ?? '').replace(/\s+/g, ' ').trim() === expected.replace(/\s+/g, ' ').trim(),
          label,
          8000,
        )
      const openWorkbenchEntry = async () => {
        await evaluate(sidebarEntryExpression({ click: true }))
        await waitWorkbench()
      }
      const openConversation = async () => {
        await clickSessionItem(session, '新会话')
        await waitConversation()
      }
      const clickQuickEntry = async () => {
        await clickSelector(session, '[data-testid="quick-entry-button"]', { label: '快捷入口按钮' })
      }
      const runOptimization = async () => {
        await clickSelector(session, '[data-testid="input-start"]', { label: '开始优化' })
      }
      const waitResultReady = async (label) => {
        await waitUntil(
          () => evaluate(`document.querySelectorAll('.po-verline .po-vnode').length >= 2`),
          Boolean,
          label,
          12000,
        )
        await waitUntil(
          () => evaluate(`Boolean(document.querySelector('[data-testid="result-refill"]:not([disabled])'))`),
          Boolean,
          `${label}（回填按钮可用）`,
          8000,
        )
      }

      // 拦截发往宿主 /api/prompt-studio/stream 的请求并改写到本地 mock SSE 后端。
      await session.cdp.send('Fetch.enable', {
        patterns: [{ urlPattern: `*${STREAM_PATH}*`, requestStage: 'Request' }],
      })
      session.cdp.on('Fetch.requestPaused', async (event) => {
        try {
          const target = new URL(event.request.url)
          await session.cdp.send('Fetch.continueRequest', {
            requestId: event.requestId,
            url: `${mockOrigin}${target.pathname}${target.search}`,
          })
        } catch (error) {
          errors.push(`continueRequest: ${error instanceof Error ? error.message : String(error)}`)
        }
      })

      await session.cdp.send('Page.navigate', { url: session.entry })
      await waitUntil(
        () => evaluate(`Boolean(document.querySelector(${JSON.stringify(HOST_COMPOSER_SELECTOR)}))`),
        Boolean,
        '对话输入框出现',
      )
      await sleep(600)
      await dismissHostOverlays(session.evaluate, { requireClear: false })
      await sleep(300)
      await dismissHostOverlays(session.evaluate, { requireClear: false })
      const sourceRowKey = await evaluate(
        `document.querySelector('[role="treeitem"][aria-selected="true"]')?.getAttribute('data-row-key') ?? null`,
      )
      check(
        '初始进入对话页且存在侧栏会话项',
        typeof sourceRowKey === 'string' && sourceRowKey.startsWith('session:'),
        String(sourceRowKey),
      )

      // A. 空草稿：点击快捷入口直接打开空白工作台，零模型请求。
      await focusComposerAndType(session, '')
      await clickQuickEntry()
      await waitWorkbench()
      equalCheck('空草稿带入后输入框为空', await inputValue(), '')
      check(
        '空草稿打开空白工作台（无来源提示/无恢复按钮/无运行态）',
        await evaluate(
          `!document.querySelector('[data-testid="draft-restore"]') && !document.querySelector('.po-panel-hint') && Boolean(document.querySelector('[data-testid="input-start"]')) && !document.querySelector('[data-testid="input-stop"]')`,
        ),
      )
      equalCheck('空草稿带入零模型调用', mockRequests.length, 0)
      await capture('quick-entry-empty-workbench-1280.png')

      // B. 非空草稿：冻结为快照带入，零模型调用；恢复按钮可回到冻结快照。
      await openConversation()
      await focusComposerAndType(session, DRAFT_A)
      await sleep(250)
      check(
        '对话输入框左侧出现快捷入口按钮',
        await evaluate(
          `Boolean(document.querySelector('[data-testid="quick-entry-button"]')) && (document.querySelector('[data-testid="quick-entry-button"]')?.innerText ?? '').trim().length > 0`,
        ),
      )
      await capture('quick-entry-conversation-1280.png')
      await capture('quick-entry-conversation-390.png', { width: 390, height: 844, fullPage: true })
      await clickQuickEntry()
      await waitWorkbench()
      await waitInputValue(DRAFT_A, '冻结草稿载入工作台')
      const frozenHint = await evaluate(`document.querySelector('.po-panel-hint')?.textContent ?? ''`)
      check('工作台显示冻结快照来源提示', frozenHint.includes('来源 · 会话草稿（已冻结快照）'), frozenHint)
      check(
        '工作台显示恢复快照按钮',
        await evaluate(`Boolean(document.querySelector('[data-testid="draft-restore"]'))`),
      )
      equalCheck('非空草稿带入零模型调用', mockRequests.length, 0)
      await capture('quick-entry-frozen-1280.png')
      await capture('quick-entry-frozen-dark-1280.png', { dark: true })
      await evaluate(setNativeValue('#po-input', '临时编辑：准备用恢复按钮回到冻结快照'))
      await clickSelector(session, '[data-testid="draft-restore"]', { label: '恢复快照按钮' })
      await waitInputValue(DRAFT_A, '恢复冻结快照')
      await waitBodyHas('已恢复为冻结的草稿快照', '恢复快照提示')
      check('恢复按钮把输入区还原为冻结草稿快照', true)

      // C. 工作台存在未入链草稿且带入内容不同：先弹防覆盖确认；Escape 取消；确认后冻结新快照。
      await openConversation()
      await waitComposerValue(DRAFT_A, '原会话草稿未变')
      await focusComposerAndType(session, DRAFT_B)
      await clickQuickEntry()
      await waitUntil(
        () => evaluate(`Boolean(document.querySelector('[data-testid="overwrite-dialog"]'))`),
        Boolean,
        '防覆盖确认弹窗',
        8000,
      )
      const overwriteInfo = await evaluate(`(() => {
        const dialog = document.querySelector('[data-testid="overwrite-dialog"]')
        return {
          title: dialog?.querySelector('.po-confirm-title')?.textContent ?? '',
          body: dialog?.querySelector('.po-confirm-body')?.textContent ?? '',
          focusInside: Boolean(dialog && dialog.contains(document.activeElement)),
          inputValue: document.querySelector('#po-input')?.value ?? null,
        }
      })()`)
      equalCheck('防覆盖弹窗标题', overwriteInfo.title, '把这份提示词带到工作台？')
      check(
        '防覆盖弹窗说明包含当前草稿字数',
        /未提交的草稿/.test(overwriteInfo.body) && /\d+\s*字/.test(overwriteInfo.body),
        overwriteInfo.body,
      )
      check('防覆盖弹窗打开后焦点落在弹窗内', overwriteInfo.focusInside)
      equalCheck('防覆盖弹窗打开时工作台输入未被替换', overwriteInfo.inputValue, DRAFT_A)
      await capture('quick-entry-overwrite-dialog-1280.png')
      await pressKey(session, { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await waitUntil(
        () => evaluate(`!document.querySelector('[data-testid="overwrite-dialog"]')`),
        Boolean,
        'Escape 关闭防覆盖弹窗',
        5000,
      )
      equalCheck('Escape 关闭弹窗后保留原工作台输入', await inputValue(), DRAFT_A)
      check(
        'Escape 关闭弹窗后冻结快照仍为原草稿',
        await evaluate(`Boolean(document.querySelector('[data-testid="draft-restore"]'))`),
      )
      await openConversation()
      await waitComposerValue(DRAFT_B, '原会话草稿为第二段')
      await clickQuickEntry()
      await waitUntil(
        () => evaluate(`Boolean(document.querySelector('[data-testid="overwrite-dialog"]'))`),
        Boolean,
        '防覆盖确认弹窗（再次）',
        8000,
      )
      await clickSelector(session, '[data-testid="overwrite-confirm"]', { label: '替换并冻结新快照' })
      await waitUntil(
        () => evaluate(`!document.querySelector('[data-testid="overwrite-dialog"]')`),
        Boolean,
        '确认后关闭防覆盖弹窗',
        5000,
      )
      await waitInputValue(DRAFT_B, '确认后载入新草稿')
      const confirmedHint = await evaluate(`document.querySelector('.po-panel-hint')?.textContent ?? ''`)
      check(
        '确认后冻结为新快照并保留恢复按钮',
        confirmedHint.includes('已冻结快照') &&
          (await evaluate(`Boolean(document.querySelector('[data-testid="draft-restore"]'))`)),
      )
      equalCheck('确认替换仍未触发模型调用', mockRequests.length, 0)

      // D. 运行中触发快捷入口：不打断任务、不替换输入，只切到工作台并提示等待。
      mockState.mode = 'slow'
      await runOptimization()
      await waitUntil(
        () => evaluate(`Boolean(document.querySelector('[data-testid="input-stop"]'))`),
        Boolean,
        '进入运行态',
        8000,
      )
      await waitUntil(
        () => evaluate(`(document.querySelector('.po-streamtext')?.textContent ?? '').includes('部分已生成正文')`),
        Boolean,
        '运行态首字',
        8000,
      )
      equalCheck('开始优化触发一次模型流请求', mockRequests.length, 1)
      await openConversation()
      await focusComposerAndType(session, DRAFT_C)
      await clickQuickEntry()
      await waitWorkbench()
      await waitBodyHas('工作台有任务正在运行', '运行中快捷入口提示')
      const runningInfo = await evaluate(`(() => ({
        inputValue: document.querySelector('#po-input')?.value ?? null,
        hasStop: Boolean(document.querySelector('[data-testid="input-stop"]')),
        hint: document.querySelector('.po-panel-hint')?.textContent ?? '',
      }))()`)
      check('运行中触发快捷入口保持运行态（未中止）', runningInfo.hasStop)
      equalCheck('运行中触发快捷入口不替换工作台输入', runningInfo.inputValue, DRAFT_B)
      check('运行中触发快捷入口保留原冻结快照提示', runningInfo.hint.includes('已冻结快照'), runningInfo.hint)
      await capture('quick-entry-running-notice-1280.png')
      mockState.mode = 'normal'
      releaseSlowStreams()
      await waitUntil(
        () =>
          evaluate(
            `!document.querySelector('[data-testid="input-stop"]') && document.querySelectorAll('.po-verline .po-vnode').length >= 2`,
          ),
        Boolean,
        '后台任务完成后结果入链',
        12000,
      )
      check('切换面板后后台流式任务继续并完成入链', true)

      // E. 已有版本链 + 新草稿：不弹确认，旧链自动留存历史，新草稿冻结载入。
      await openConversation()
      await waitComposerValue(DRAFT_C, '原会话草稿为第三段')
      await clickQuickEntry()
      await waitWorkbench()
      await waitInputValue(DRAFT_C, '新草稿无缝载入')
      const newChainInfo = await evaluate(`(() => ({
        hasDialog: Boolean(document.querySelector('[data-testid="overwrite-dialog"]')),
        vnodeCount: document.querySelectorAll('.po-verline .po-vnode').length,
        hasRestore: Boolean(document.querySelector('[data-testid="draft-restore"]')),
        hint: document.querySelector('.po-panel-hint')?.textContent ?? '',
      }))()`)
      check('已有版本链带入新草稿不弹防覆盖确认', !newChainInfo.hasDialog)
      check('新草稿载入后版本链重置为空', newChainInfo.vnodeCount === 0, String(newChainInfo.vnodeCount))
      check(
        '新草稿冻结为新快照',
        newChainInfo.hasRestore && newChainInfo.hint.includes('已冻结快照'),
        newChainInfo.hint,
      )
      equalCheck('已有版本链带入新草稿不新增模型调用', mockRequests.length, 1)
      await capture('quick-entry-new-chain-1280.png')
      await clickByPoint(
        session,
        `[...document.querySelectorAll('.po-navlink')].find((el) => (el.textContent ?? '').trim() === '历史')`,
        { label: '历史标签' },
      )
      await waitUntil(
        () => evaluate(`document.querySelectorAll('.po-histitem').length >= 1`),
        Boolean,
        '旧版本链出现在历史中',
        10000,
      )
      const historyText = await evaluate(`document.querySelector('.po-histlist')?.innerText ?? ''`)
      check('旧版本链自动留存到历史', historyText.includes('第二段草稿'), historyText.slice(0, 200))
      await capture('quick-entry-history-1280.png')
      await clickByPoint(
        session,
        `[...document.querySelectorAll('.po-navlink')].find((el) => (el.textContent ?? '').trim() === '工作台')`,
        { label: '工作台标签' },
      )
      await waitInputValue(DRAFT_C, '返回工作台后输入保持第三段')

      // F. 回填一致路径：源会话存在、当前会话未切换、源草稿严格等于冻结快照 → 直接回填并提示不可撤销。
      await runOptimization()
      await waitResultReady('第三段优化完成')
      equalCheck('第三段优化触发一次模型流请求', mockRequests.length, 2)
      await clickSelector(session, '[data-testid="result-refill"]', { label: '回填到对话' })
      await waitConversation()
      await waitComposerValue(EXPECTED_RESULT, '回填生效文本到原会话草稿')
      await waitBodyHas('已回填到原会话草稿', '回填成功提示')
      const happyNotice = await evaluate(`document.querySelector('[role="status"]')?.textContent ?? ''`)
      check(
        '回填成功提示说明不支持撤销与引用标签需重新添加',
        happyNotice.includes('不支持撤销') && happyNotice.includes('引用标签'),
        happyNotice,
      )
      await capture('quick-entry-refill-toast-1280.png')

      // G. 回填冲突（源草稿已变）：二次确认弹窗 + 仅复制文本分支不改原会话草稿。
      await openWorkbenchEntry()
      await waitInputValue(DRAFT_C, '工作台输入保持第三段')
      await clickSelector(session, '[data-testid="result-refill"]', { label: '回填到对话（草稿已变）' })
      await waitUntil(
        () => evaluate(`Boolean(document.querySelector('[data-testid="refill-conflict-dialog"]'))`),
        Boolean,
        '回填冲突弹窗（草稿已变）',
        8000,
      )
      const changedConflict = await evaluate(`(() => {
        const dialog = document.querySelector('[data-testid="refill-conflict-dialog"]')
        return {
          title: dialog?.querySelector('.po-confirm-title')?.textContent ?? '',
          body: dialog?.querySelector('.po-confirm-body')?.textContent ?? '',
          badges: dialog?.querySelectorAll('.po-refwarn .po-badge-warn').length ?? 0,
          focusInside: Boolean(dialog && dialog.contains(document.activeElement)),
          text: dialog?.innerText ?? '',
        }
      })()`)
      equalCheck('回填冲突弹窗标题（草稿已变）', changedConflict.title, '原草稿已经变了')
      check(
        '草稿已变冲突说明包含不可撤销与引用 chip',
        changedConflict.body.includes('不可撤销') && changedConflict.body.includes('引用 chip'),
        changedConflict.body,
      )
      check('回填冲突弹窗展示三个警示徽标', changedConflict.badges === 3, String(changedConflict.badges))
      check(
        '回填冲突弹窗展示当时快照与当前输入两栏',
        changedConflict.text.includes('当时快照') &&
          changedConflict.text.includes('当前输入框') &&
          changedConflict.text.includes(EXPECTED_RESULT),
      )
      check('回填冲突弹窗打开后焦点落在弹窗内', changedConflict.focusInside)
      await capture('quick-entry-refill-conflict-1280.png')
      await clickSelector(session, '[data-testid="refill-copy-only"]', { label: '仅复制文本' })
      await waitUntil(
        () => evaluate(`!document.querySelector('[data-testid="refill-conflict-dialog"]')`),
        Boolean,
        '仅复制文本后关闭弹窗',
        5000,
      )
      await waitBodyHas('已仅复制生效文本，未修改原会话草稿。', '仅复制文本提示')
      check('仅复制文本分支给出提示', true)
      await capture('quick-entry-refill-copied-1280.png')
      await openConversation()
      await waitComposerValue(EXPECTED_RESULT, '仅复制文本未修改原会话草稿')
      check('仅复制文本分支未改动原会话草稿', true)

      // H. 回填冲突（会话已切换）：先让原会话发出真实消息成为非空白会话，再新建第二个会话，
      //    触发回填时弹「当前会话已切换」，选择覆盖原会话草稿。
      await focusComposerAndType(session, '请回复一句确认。')
      await clickByPoint(session, `document.querySelector('button[aria-label="发送消息"]')`, {
        label: '发送消息',
      })
      await waitBodyHas(HOST_CHAT_REPLY, '原会话收到 mock 回复成为非空白会话')
      await waitUntil(
        () => evaluate(`!(document.querySelector(${JSON.stringify(HOST_COMPOSER_SELECTOR)})?.innerText ?? '').trim()`),
        Boolean,
        '发送后原会话输入框清空',
        5000,
      )
      await clickByPoint(
        session,
        `[...document.querySelectorAll('button[aria-label="新建会话"]')].find((el) => (el.innerText ?? '').trim() === '新会话')`,
        { label: '新建会话按钮' },
      )
      await waitUntil(
        () => evaluate(`document.querySelectorAll('[role="treeitem"][data-row-key^="session:"]').length >= 2`),
        Boolean,
        '新建第二个会话',
        10000,
      )
      await waitConversation()
      await sleep(500)
      await openWorkbenchEntry()
      await waitUntil(
        () => evaluate(`Boolean(document.querySelector('[data-testid="result-refill"]:not([disabled])'))`),
        Boolean,
        '切换会话后回填按钮仍可用',
        8000,
      )
      await clickSelector(session, '[data-testid="result-refill"]', { label: '回填到对话（会话已切）' })
      await waitUntil(
        () => evaluate(`Boolean(document.querySelector('[data-testid="refill-conflict-dialog"]'))`),
        Boolean,
        '回填冲突弹窗（会话已切）',
        8000,
      )
      const switchedConflict = await evaluate(`(() => {
        const dialog = document.querySelector('[data-testid="refill-conflict-dialog"]')
        const overwrite = dialog?.querySelector('[data-testid="refill-overwrite"]')
        return {
          body: dialog?.querySelector('.po-confirm-body')?.textContent ?? '',
          overwriteDisabled: overwrite?.disabled ?? true,
        }
      })()`)
      check(
        '会话已切换冲突说明正确',
        switchedConflict.body.includes('当前会话已切换') &&
          switchedConflict.body.includes('不可撤销') &&
          switchedConflict.body.includes('引用 chip'),
        switchedConflict.body,
      )
      check('会话已切换时仍允许覆盖原会话草稿', switchedConflict.overwriteDisabled === false)
      await capture('quick-entry-refill-switched-1280.png')
      await clickSelector(session, '[data-testid="refill-overwrite"]', { label: '覆盖原会话草稿' })
      await waitConversation()
      await waitComposerValue(EXPECTED_RESULT, '覆盖后切回原会话并写入生效文本')
      await waitBodyHas('已回填到原会话草稿', '覆盖回填成功提示')
      const selectedAfterOverwrite = await evaluate(
        `document.querySelector('[role="treeitem"][aria-selected="true"]')?.getAttribute('data-row-key') ?? null`,
      )
      equalCheck('覆盖回填后切回原会话', selectedAfterOverwrite, sourceRowKey)
      check('会话已切换冲突的覆盖分支回填成功', true)

      assertScreenshotManifest('quick-entry.json', shots)
      const consoleErrors = session.consoleEvents.filter((event) => event.type === 'error')
      const gitState = readGitState(repository, { ignore: ['docs/evidence'] })
      const report = {
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        script: 'scripts/capture-quick-entry.mjs',
        command: 'pnpm run capture:quick-entry',
        commit: gitState.commit,
        tree: gitState.tree,
        worktreeDirty: gitState.worktreeDirty,
        hostVersion: session.dshVersion,
        runtime: 'Web（独立临时 DSH_HOME + 打包产物 + 本地 mock SSE 模型后端）',
        modelBackend: '本地 mock SSE（工作台流与宿主对话均由本地 mock 响应；不发真实模型请求；记录模型流请求次数）',
        testedDesktop: false,
        desktopReason: '当前环境未安装 Desktop 宿主；只验证标准 Web profile。',
        screenshots: shots,
        horizontalOverflow390: shots.filter((item) => item.width === 390 && item.horizontalOverflow),
        consoleErrorCount: consoleErrors.length,
        consoleErrors,
        scriptErrors: errors,
        checks,
        modelStreamRequestCount: mockRequests.length,
        modelStreamRequests: mockRequests,
      }
      await writeFile(evidencePath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
      if (
        consoleErrors.length > 0 ||
        errors.length > 0 ||
        shots.some((item) => item.width === 390 && item.horizontalOverflow)
      ) {
        exitCode = 1
      }
      console.log(`consoleErrors=${consoleErrors.length} checks=${checks.length} shots=${shots.length}`)
    },
  )
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  exitCode = 1
} finally {
  mock.closeAllConnections?.()
  hostMock.closeAllConnections?.()
  await new Promise((done) => mock.close(done))
  await hostMock.close()
  process.exitCode = exitCode
}
