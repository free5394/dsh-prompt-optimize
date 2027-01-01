/**
 * 双层评估视觉与证据脚本：在独立临时 DSH_HOME 的真实 Web 宿主中安装打包产物，
 * 用本地 mock OpenAI 兼容端点驱动「评估报告」Tab，截取空态、预检、完成、结果评估与降级态
 * 的亮暗 × 1280/390 截图到 docs/evidence/，并写一份不含任何上游文本的验收证据 JSON。
 * 运行：pnpm capture:eval（需 DSH_PACKAGE_PATH）。
 */
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCapture, openWorkbench, selectValue, setNativeValue } from './lib/capture.mjs'
import {
  createEvidenceWriter,
  mockProfileConfigurator,
  mockProviderPatch,
  startMockOpenAi,
} from './lib/capture-mock.mjs'
import { redact, sleep, waitForValue, withIsolatedHost } from './lib/host-session.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(repository, 'docs', 'evidence')
const evidencePath = join(outDir, 'eval-full.json')

const mockState = { mode: 'complete' }
const scriptErrors = []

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

const mock = await startMockOpenAi({
  scriptErrors,
  contentFor: (messagesText) =>
    mockState.mode === 'degraded' ? '评估结果：总分 100 分，结构混乱。\n- 建议一\n- 建议二' : mockContent(messagesText),
})
const providerPatch = mockProviderPatch(mock.port)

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
      configureProfile: mockProfileConfigurator(providerPatch),
    },
    async (session) => {
      await openWorkbench(session)
      const { capture: captureShot } = await createCapture({ session, outDir, screenshots })

      const writeReport = createEvidenceWriter({
        repository,
        session,
        evidencePath,
        script: 'scripts/capture-eval.mjs',
        command: 'pnpm capture:eval',
        screenshots,
        scriptErrors,
      })

      try {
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

        const report = await writeReport()
        if (report.consoleErrorCount > 0 || report.horizontalOverflow390.length > 0 || scriptErrors.length > 0) {
          exitCode = 1
        }
        console.log(`consoleErrors=${report.consoleErrorCount} shots=${screenshots.length}`)
      } catch (error) {
        scriptErrors.push(redact(error instanceof Error ? error.message : String(error)))
        await writeReport()
        throw error
      }
    },
  )
} catch (error) {
  console.error(redact(error instanceof Error ? error.message : String(error)))
  exitCode = 1
} finally {
  await mock.close()
  process.exitCode = exitCode
}
