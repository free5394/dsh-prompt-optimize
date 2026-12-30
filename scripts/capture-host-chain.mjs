/**
 * 真实宿主全链路视觉验收：在独立临时 DSH_HOME 的真实 Web 宿主中安装打包产物，
 * 用本地 mock SSE 后端驱动工作台，截取 结果 / 运行态 / 中断 / 微调 / Diff / v6 上限 / 复制新链
 * 的亮暗 × 1280/390 截图到 docs/evidence/，并写一份不含任何上游文本的验收证据 JSON。
 * 运行：pnpm run capture:host:chain（需 DSH_PACKAGE_PATH）。
 */
import { createServer } from 'node:http'
import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readGitState } from './lib/git-state.mjs'
import { sidebarEntryExpression, sleep, startIsolatedHost, waitForValue } from './lib/host-session.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(repository, 'docs', 'evidence')
const evidencePath = join(repository, 'docs', 'evidence', 'host-full-chain.json')
const STREAM_PATH = '/api/prompt-studio/stream'

const setNativeValue = (selector, value) => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)})
  if (!el) throw new Error('未找到 ${selector}')
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)})
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return true
})()`

const clickByText = (text, scope = 'document') => `(() => {
  const norm = (v) => (v ?? '').replace(/\\s+/g, ' ').trim()
  const hit = [...${scope}.querySelectorAll('button, [role="button"]')]
    .find((el) => norm(el.textContent).includes(${JSON.stringify(text)}))
  if (!hit) throw new Error('未找到按钮：${text}')
  hit.click()
  return true
})()`

const mockState = { mode: 'normal' }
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
    const isIteration = payload.templateId === 'builtin-iterate-targeted'
    const text = isIteration ? '迭代后的第二版结果' : '你好最终改写结果'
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
    if (mockState.mode === 'empty') return
    send('delta', { type: 'delta', text: isIteration ? text : '部分已生成正文' })
    if (mockState.mode === 'slow') return
    setTimeout(() => {
      if (isIteration) {
        // 迭代结果一次给全，便于版本链与 Diff 断言。
      } else {
        send('delta', { type: 'delta', text: '（续写完成）' })
      }
      send('usage', { type: 'usage', usage: { inputTokens: 32, outputTokens: 18, totalTokens: 50 } })
      send('done', {
        type: 'done',
        finishReason: 'stop',
        durationMs: 1680,
        ttftMs: 240,
        usage: { inputTokens: 32, outputTokens: 18, totalTokens: 50 },
      })
      res.end()
    }, 160)
  })
})
await new Promise((done) => mock.listen(0, '127.0.0.1', done))
const mockOrigin = `http://127.0.0.1:${mock.address().port}`

const shots = []
let session
let exitCode = 0
const errors = []

try {
  session = await startIsolatedHost({ repository, prefix: 'po-full-', buildFirst: false, captureConsole: true })
  await mkdir(outDir, { recursive: true })

  // 把插件发往宿主流路由的请求改写到本地 mock SSE 后端（保留方法、请求体与流式语义）。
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
  await waitForValue(
    () => session.evaluate('document.readyState'),
    (value) => value === 'complete',
    '页面加载',
  )
  await waitForValue(
    () => session.evaluate(sidebarEntryExpression()),
    (value) => value.found,
    '侧栏入口出现',
  )
  await session.evaluate(sidebarEntryExpression({ click: true }))
  await waitForValue(() => session.evaluate(`Boolean(document.querySelector('.po-root'))`), Boolean, '工作台挂载')

  const dismissDialogs = `(() => {
    const norm = (value) => (value ?? '').replace(/\\s+/g, ' ').trim()
    for (const dialog of [...document.querySelectorAll('[role="dialog"], dialog')]) {
      const buttons = [...dialog.querySelectorAll('button')]
      const action = buttons.find((b) => norm(b.textContent) === '继续')
        ?? buttons.find((b) => (b.getAttribute('aria-label') ?? '').includes('关闭'))
      if (action) action.click()
    }
    return true
  })()`
  const clearDialogs = async () => {
    for (let round = 0; round < 5; round += 1) {
      const visible = await session.evaluate(
        `[...document.querySelectorAll('[role="dialog"][aria-modal="true"], dialog[open]')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }).length`,
      )
      if (!visible) return
      await session.evaluate(dismissDialogs)
      await sleep(300)
    }
  }
  await clearDialogs()
  await sleep(1200)
  await clearDialogs()

  const evaluate = (expression) => session.evaluate(expression)
  const nodeCount = () => evaluate(`document.querySelectorAll('.po-verline .po-vnode').length`)
  const waitNodes = (count) => waitForValue(nodeCount, (value) => value === count, `版本节点数 ${count}`, 8000)

  const viewport = async (width, height) => {
    await session.cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 600,
    })
    await sleep(250)
  }
  const theme = async (dark) => {
    await evaluate(
      dark
        ? `document.body.setAttribute('data-ds-dark-theme', '')`
        : `document.body.removeAttribute('data-ds-dark-theme')`,
    )
    await sleep(250)
  }
  const capture = async (name, { dark = false, width = 1280, height = 900, fullPage = false } = {}) => {
    await viewport(width, height)
    await theme(dark)
    await clearDialogs()
    let params = { format: 'png', captureBeyondViewport: false }
    if (fullPage) {
      const fullHeight = await evaluate(`(() => {
        const scroll = document.querySelector('.po-scroll')
        const top = document.querySelector('.po-topbar')?.getBoundingClientRect().height ?? 44
        const bottom = document.querySelector('.po-bottomnav')?.getBoundingClientRect().height ?? 48
        return Math.max(${height}, Math.ceil(top + (scroll ? scroll.scrollHeight : 844) + bottom + 24))
      })()`)
      await session.cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height: fullHeight,
        deviceScaleFactor: 1,
        mobile: true,
      })
      await sleep(250)
      params = { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: fullHeight, scale: 1 } }
    }
    const { data } = await session.cdp.send('Page.captureScreenshot', params)
    const target = join(outDir, name)
    await writeFile(target, Buffer.from(data, 'base64'))
    await chmod(target, 0o644)
    const overflow = await evaluate(`document.documentElement.scrollWidth > ${width}`)
    shots.push({ name, width, height, dark, fullPage, horizontalOverflow: overflow })
    console.log(`saved ${name}${overflow && width < 600 ? '（横向溢出）' : ''}`)
  }
  const resetViewport = async () => {
    await viewport(1280, 900)
    await theme(false)
  }

  // 1. 结果态（亮 / 暗，1280）
  mockState.mode = 'normal'
  await evaluate(setNativeValue('#po-input', '帮我写周报，说明本周进展与下周计划'))
  await evaluate(clickByText('开始优化'))
  await waitForValue(() => evaluate(`Boolean(document.querySelector('.po-verline'))`), Boolean, '首次结果', 8000)
  await sleep(400)
  await capture('result-light-1280.png')
  await viewport(1280, 900)
  await theme(true)
  await capture('result-dark-1280.png', { dark: true })
  await resetViewport()

  // 2. 运行态与中断态（1280）
  mockState.mode = 'slow'
  await evaluate(clickByText('开始优化'))
  await waitForValue(
    () => evaluate(`(document.querySelector('.po-streamtext')?.textContent ?? '').includes('部分已生成正文')`),
    Boolean,
    '运行态首字',
    8000,
  )
  await capture('running-light-1280.png')
  await evaluate(clickByText('停止'))
  await waitForValue(() => evaluate(`document.body.innerText.includes('已中断')`), Boolean, '中断横幅', 8000)
  await capture('aborted-light-1280.png')
  await resetViewport()

  // 3. 重新开始优化（重置版本链）后做微调 + Diff（1280）
  mockState.mode = 'normal'
  await evaluate(setNativeValue('#po-input', '帮我写周报，说明本周进展与下周计划'))
  await evaluate(clickByText('开始优化'))
  await waitForValue(
    () => evaluate(`document.querySelectorAll('.po-verline .po-vnode').length === 2`),
    Boolean,
    '新结果',
    8000,
  )
  await sleep(400)
  await evaluate(`(() => {
    const el = document.querySelector('.po-resulttext')
    el.focus()
    const range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    document.execCommand('insertText', false, '（手工微调）')
    el.blur()
    return true
  })()`)
  await waitForValue(() => evaluate(`Boolean(document.querySelector('.po-editbanner'))`), Boolean, '微调横幅', 8000)
  await capture('edit-light-1280.png')
  await evaluate(clickByText('Diff'))
  await waitForValue(() => evaluate(`Boolean(document.querySelector('.po-diffpanel'))`), Boolean, 'Diff 面板', 8000)
  await capture('diff-light-1280.png')
  await evaluate(clickByText('Diff'))
  await resetViewport()

  // 4. 六版上限与复制新链（1280）
  for (let round = 2; round <= 6; round += 1) {
    await evaluate(setNativeValue('.po-iterinput', `第 ${round} 轮调整要点`))
    await evaluate(clickByText('继续优化'))
    await waitNodes(round + 1)
  }
  await waitForValue(() => evaluate(`Boolean(document.querySelector('.po-chainlimit'))`), Boolean, '上限提示', 8000)
  await capture('cap-light-1280.png')
  await evaluate(`document.querySelector('.po-chainlimit button').click()`)
  await waitForValue(() => evaluate(`Boolean(document.querySelector('.po-chaincopy'))`), Boolean, '复制新链提示', 8000)
  await capture('copychain-light-1280.png')

  // 5. 390 窄屏（结果态亮 / 暗，整页）
  await capture('result-light-390.png', { width: 390, height: 844, fullPage: true })
  await capture('result-dark-390.png', { width: 390, height: 844, dark: true, fullPage: true })

  const consoleErrors = session.consoleEvents.filter((event) => event.type === 'error')
  const gitState = readGitState(repository, { ignore: ['docs/evidence'] })
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    script: 'scripts/capture-host-chain.mjs',
    command: 'pnpm run capture:host:chain',
    commit: gitState.commit,
    tree: gitState.tree,
    worktreeDirty: gitState.worktreeDirty,
    hostVersion: session.dshVersion,
    runtime: 'Web（独立临时 DSH_HOME + 打包产物 + 本地 mock SSE 模型后端）',
    modelBackend: '本地 mock SSE（不发真实模型请求；驱动同一套客户端流式协议）',
    testedDesktop: false,
    desktopReason: '当前环境未安装 Desktop 宿主；只验证标准 Web profile。',
    screenshots: shots,
    horizontalOverflow390: shots.filter((item) => item.width === 390 && item.horizontalOverflow),
    consoleErrorCount: consoleErrors.length,
    consoleErrors,
    scriptErrors: errors,
  }
  await writeFile(evidencePath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  if (consoleErrors.length > 0 || shots.some((item) => item.width === 390 && item.horizontalOverflow)) exitCode = 1
  console.log(`consoleErrors=${consoleErrors.length} shots=${shots.length}`)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  exitCode = 1
} finally {
  if (session) await session.close().catch(() => undefined)
  await new Promise((done) => mock.close(done))
  process.exitCode = exitCode
}
