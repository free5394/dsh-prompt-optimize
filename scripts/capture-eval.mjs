/**
 * 双层评估视觉与证据脚本：在独立临时 DSH_HOME 的真实 Web 宿主中安装打包产物，
 * 用本地 mock OpenAI 兼容端点驱动「评估报告」Tab，截取空态、预检、完成、结果评估与降级态
 * 的亮暗 × 1280/390 截图到 docs/evidence/，并写一份不含任何上游文本的验收证据 JSON。
 * 运行：pnpm capture:eval（需 DSH_PACKAGE_PATH）。
 */
import { createServer } from 'node:http'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readGitState } from './lib/git-state.mjs'
import {
  dismissHostOverlays,
  redact,
  sidebarEntryExpression,
  sleep,
  waitForValue,
  withIsolatedHost,
} from './lib/host-session.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(repository, 'docs', 'evidence')
const evidencePath = join(outDir, 'eval-full.json')

const mockState = { mode: 'complete' }

function mockContent(messagesText) {
  const result = messagesText.includes('goalAchievement')
  const ids = result
    ? ['goalAchievement', 'outputQuality', 'constraintAdherence', 'promptEffectiveness']
    : ['goalClarity', 'instructionCompleteness', 'structuralExecutability', 'ambiguityControl', 'robustness']
  const dimensions = ids.map((id, index) => ({
    id,
    quote: `证据片段 ${index + 1}`,
    rationale: `第 ${index + 1} 维的表现说明`,
    level: index === ids.length - 1 ? 4 : 5,
  }))
  return JSON.stringify({
    dimensions,
    advice: ['补充验收标准与输出格式', '明确失败时的兜底策略', '精简重复的背景描述'],
  })
}

const mock = createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => (body += chunk))
  req.on('end', () => {
    if (req.method !== 'POST' || !req.url.includes('chat/completions')) {
      res.writeHead(404).end()
      return
    }
    let payload = {}
    try {
      payload = JSON.parse(body || '{}')
    } catch {
      payload = {}
    }
    const messagesText = JSON.stringify(payload.messages ?? [])
    const content =
      mockState.mode === 'degraded'
        ? '评估结果：总分 100 分，结构混乱。\n- 建议一\n- 建议二'
        : mockContent(messagesText)
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' })
    const base = {
      id: 'mock-1',
      object: 'chat.completion.chunk',
      created: Math.floor(Date.now() / 1000),
      model: payload.model ?? 'mock-judge',
    }
    res.write(
      `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] })}\n\n`,
    )
    const chunkSize = 120
    for (let index = 0; index < content.length; index += chunkSize) {
      res.write(
        `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { content: content.slice(index, index + chunkSize) }, finish_reason: null }] })}\n\n`,
      )
    }
    res.write(
      `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 } })}\n\n`,
    )
    res.write('data: [DONE]\n\n')
    res.end()
  })
})
await new Promise((done) => mock.listen(0, '127.0.0.1', done))
const mockPort = mock.address().port

const setNativeValue = (selector, value) => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)})
  if (!el) throw new Error('未找到 ' + ${JSON.stringify(selector)})
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)})
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return true
})()`

const selectValue = (selector, value) => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)})
  if (!el) throw new Error('未找到 ' + ${JSON.stringify(selector)})
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
  setter.call(el, ${JSON.stringify(value)})
  el.dispatchEvent(new Event('change', { bubbles: true }))
  return true
})()`

const providerPatch = `- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      mock:
        displayName: Mock Judge
        apiKeyEnv: MOCK_PROVIDER_KEY
        api: openai-completions
        baseURL: http://127.0.0.1:${mockPort}/v1
        models:
          - id: mock-judge
            name: Mock Judge
            contextWindow: 128000
            input: [text]
`

const screenshots = []
let exitCode = 0

try {
  await withIsolatedHost(
    {
      repository,
      prefix: 'po-eval-',
      buildFirst: false,
      captureConsole: true,
      extraEnv: { MOCK_PROVIDER_KEY: 'mock-key' },
      configureProfile: async ({ patchPath }) => {
        const existing = await readFile(patchPath, 'utf8')
        await writeFile(patchPath, `${existing.replace(/\[\]\s*$/, '')}${providerPatch}`)
      },
    },
    async (session) => {
      await mkdir(outDir, { recursive: true })
      await session.cdp.send('Page.navigate', { url: session.entry })
      await waitForValue(
        () => session.evaluate('document.readyState'),
        (value) => value === 'complete',
        '页面加载',
      )
      await waitForValue(
        () => session.evaluate(sidebarEntryExpression()),
        (value) => value.found,
        '侧栏入口',
      )
      await session.evaluate(sidebarEntryExpression({ click: true }))
      await waitForValue(() => session.evaluate(`Boolean(document.querySelector('.po-root'))`), Boolean, '工作台挂载')
      await dismissHostOverlays((expression) => session.evaluate(expression))
      await sleep(1200)
      await dismissHostOverlays((expression) => session.evaluate(expression))

      const captureShot = async (name, { width, height, dark, fullPage }) => {
        await session.cdp.send('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: width < 600,
        })
        await session.evaluate(
          dark
            ? `document.body.setAttribute('data-ds-dark-theme', '')`
            : `document.body.removeAttribute('data-ds-dark-theme')`,
        )
        await sleep(350)
        let params = { format: 'png', captureBeyondViewport: false }
        let horizontalOverflow = false
        let finalHeight = height
        if (fullPage) {
          horizontalOverflow = await session.evaluate(`document.documentElement.scrollWidth > ${width}`)
          if (horizontalOverflow) console.warn(`警告：${name} 存在横向溢出`)
          const fullHeight = await session.evaluate(`(() => {
            const topbar = document.querySelector('.po-topbar')?.getBoundingClientRect().height ?? 44
            const scroll = document.querySelector('.po-scroll')
            const scrollH = scroll ? scroll.scrollHeight : 844
            const bottom = document.querySelector('.po-bottomnav')?.getBoundingClientRect().height ?? 48
            const rootRect = document.querySelector('.po-root')?.getBoundingClientRect()
            const hostChrome = rootRect ? Math.max(0, window.innerHeight - rootRect.height) : 0
            return Math.max(844, document.documentElement.scrollHeight, Math.ceil(topbar + scrollH + bottom + hostChrome + 16))
          })()`)
          finalHeight = fullHeight
          await session.cdp.send('Emulation.setDeviceMetricsOverride', {
            width,
            height: fullHeight,
            deviceScaleFactor: 1,
            mobile: true,
          })
          await sleep(350)
          params = {
            format: 'png',
            captureBeyondViewport: true,
            clip: { x: 0, y: 0, width, height: fullHeight, scale: 1 },
          }
        }
        const { data } = await session.cdp.send('Page.captureScreenshot', params)
        const target = join(outDir, name)
        await writeFile(target, Buffer.from(data, 'base64'))
        await chmod(target, 0o644)
        screenshots.push({ name, width, height: finalHeight, dark, fullPage, horizontalOverflow })
        console.log('saved', name)
        await session.cdp.send('Emulation.setDeviceMetricsOverride', {
          width: 1280,
          height: 900,
          deviceScaleFactor: 1,
          mobile: false,
        })
        await session.evaluate(`document.body.removeAttribute('data-ds-dark-theme')`)
        await sleep(250)
      }

      // 填写输入并进入评估 Tab。
      await session.evaluate(setNativeValue('[data-testid="input-textarea"]', '帮我写周报，说明本周进展与下周计划'))
      await session.evaluate(`document.querySelector('[data-testid="tab-evaluate"]').click()`)
      await waitForValue(
        () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-pane"]'))`),
        Boolean,
        '评估面板挂载',
      )
      await sleep(500)
      await captureShot('eval-empty-1280.png', { width: 1280, height: 900, dark: false, fullPage: false })
      await captureShot('precheck-dark-1280.png', { width: 1280, height: 900, dark: true, fullPage: false })
      await captureShot('precheck-light-390.png', { width: 390, height: 844, dark: false, fullPage: true })
      await captureShot('precheck-dark-390.png', { width: 390, height: 844, dark: true, fullPage: true })

      // 选择裁判模型为 Mock Judge。
      await session.evaluate(selectValue('[data-testid="eval-judge-override"]', 'override'))
      await sleep(300)
      const modelValue = await session.evaluate(`(() => {
        const select = document.querySelector('[data-testid="eval-judge-model"]')
        if (!select) throw new Error('未找到模型下拉')
        const option = [...select.options].find((item) => item.textContent.includes('Mock Judge'))
        if (!option) throw new Error('模型列表无 Mock Judge：' + [...select.options].map((item) => item.textContent).join('|'))
        return option.value
      })()`)
      await session.evaluate(selectValue('[data-testid="eval-judge-model"]', modelValue))
      await sleep(300)

      // prompt-only 评估。
      mockState.mode = 'complete'
      await session.evaluate(`document.querySelector('[data-testid="eval-run"]').click()`)
      await waitForValue(
        () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-scorecard"]'))`),
        Boolean,
        '评估报告',
        15000,
      )
      await sleep(500)
      await captureShot('eval-complete-1280.png', { width: 1280, height: 900, dark: false, fullPage: false })
      await captureShot('eval-complete-dark-1280.png', { width: 1280, height: 900, dark: true, fullPage: false })
      await captureShot('eval-complete-light-390.png', { width: 390, height: 844, dark: false, fullPage: true })
      await captureShot('eval-complete-dark-390.png', { width: 390, height: 844, dark: true, fullPage: true })

      // 切到 result 模式，填写测试输入与模型输出。
      await session.evaluate(`document.querySelector('[data-testid="eval-mode-result"]').click()`)
      await waitForValue(
        () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-test-input"]'))`),
        Boolean,
        '结果模式输入框',
      )
      await session.evaluate(setNativeValue('[data-testid="eval-test-input"]', '帮我写周报，说明本周进展与下周计划'))
      await session.evaluate(
        setNativeValue('[data-testid="eval-model-output"]', '本周完成了评估模块开发，下周计划补齐测试与文档。'),
      )
      await sleep(300)
      await session.evaluate(`document.querySelector('[data-testid="eval-run"]').click()`)
      await waitForValue(
        () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-scorecard"]'))`),
        Boolean,
        '结果模式评估报告',
        15000,
      )
      await sleep(500)
      console.log(
        'result scorecard:',
        await session.evaluate(`document.querySelector('[data-testid="eval-scorecard"]')?.textContent`),
      )
      await captureShot('eval-result-1280.png', { width: 1280, height: 900, dark: false, fullPage: false })

      // 降级态。
      mockState.mode = 'degraded'
      await session.evaluate(`document.querySelector('[data-testid="eval-run"]').click()`)
      await waitForValue(
        () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-degraded-banner"]'))`),
        Boolean,
        '降级横幅',
        15000,
      )
      await sleep(500)
      await captureShot('eval-degraded-1280.png', { width: 1280, height: 900, dark: false, fullPage: false })

      const consoleErrors = session.consoleEvents.filter((event) => event.type === 'error')
      const gitState = readGitState(repository, { ignore: ['docs/evidence'] })
      const report = {
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        script: 'scripts/capture-eval.mjs',
        command: 'pnpm capture:eval',
        commit: gitState.commit,
        tree: gitState.tree,
        worktreeDirty: gitState.worktreeDirty,
        hostVersion: session.dshVersion,
        runtime: 'Web（独立临时 DSH_HOME + 打包产物 + 本地 mock OpenAI 兼容端点）',
        modelBackend: '本地 mock SSE（OpenAI chat/completions；不发真实模型请求）',
        testedDesktop: false,
        desktopReason: '当前环境未安装 Desktop 宿主；只验证标准 Web profile。',
        screenshots,
        horizontalOverflow390: screenshots.filter((item) => item.width === 390 && item.horizontalOverflow),
        consoleErrorCount: consoleErrors.length,
        consoleErrors,
        scriptErrors: [],
      }
      await writeFile(evidencePath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
      if (consoleErrors.length > 0 || report.horizontalOverflow390.length > 0) exitCode = 1
      console.log(`consoleErrors=${consoleErrors.length} shots=${screenshots.length}`)
    },
  )
} catch (error) {
  console.error(redact(error instanceof Error ? error.message : String(error)))
  exitCode = 1
} finally {
  await new Promise((done) => mock.close(done))
  process.exitCode = exitCode
}
