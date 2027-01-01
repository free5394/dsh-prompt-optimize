/**
 * 双层评估视觉与证据脚本：在独立临时 DSH_HOME 的真实 Web 宿主中安装打包产物，
 * 用本地 mock OpenAI 兼容端点驱动「评估报告」Tab 与「对比实测」Tab，截取空态、预检、完成、
 * 结果评估、降级态、双栏实测、右列覆写与严格档 partial 的亮暗 × 1280/390 截图到 docs/evidence/，
 * 并写一份不含任何上游文本的验收证据 JSON。
 * 运行：pnpm capture:eval（需 DSH_PACKAGE_PATH）。
 */
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCapture, openWorkbench, selectValue, setNativeValue } from './lib/capture.mjs'
import {
  createEvidenceWriter,
  DIAGNOSTIC_SELECTORS,
  mockProfileConfigurator,
  mockProviderPatch,
  selectMockMainModel,
  startMockOpenAi,
} from './lib/capture-mock.mjs'
import { domDiagnostics, redact, sleep, waitForValue as waitValue, withIsolatedHost } from './lib/host-session.mjs'
import { assertScreenshotManifest } from './lib/screenshot-manifest.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(repository, 'docs', 'evidence')
const evidencePath = join(outDir, 'eval-full.json')

const mockState = { mode: 'complete', compareCalls: 0, compareFail: false }
const scriptErrors = []

const COMPARE_IDS = [
  'goalAchievementRobustness',
  'outputQualityCeiling',
  'promptPatternQuality',
  'crossSnapshotRobustness',
  'migrationUsability',
]

function compareSummaryContent() {
  mockState.compareCalls += 1
  if (mockState.compareFail && mockState.compareCalls === 1) return 'not a json'
  return JSON.stringify({
    dimensions: COMPARE_IDS.map((id, index) => ({
      id,
      quote: `对比证据 ${index + 1}`,
      rationale: `第 ${index + 1} 维的对比说明`,
      level: 4,
    })),
    advice: ['输出缺少可测试的验收标准', '简洁度偏低，句子偏长'],
    verdict: {
      winner: 'B',
      summary: '当前版本在目标达成与输出质量上更稳健。',
      confidence: 'medium',
      conflictSignals: [],
      stopSignals: [],
    },
  })
}

function pairwiseContent() {
  mockState.compareCalls += 1
  // 严格档第二次成对评判（BA）与其纠错重试均返回畸形 JSON，使本次评估落为 partial。
  if (mockState.compareFail && (mockState.compareCalls === 2 || mockState.compareCalls === 3)) return 'not a json'
  return JSON.stringify({ winner: 'B', rationale: '依据匿名证据判断当前版本更贴合目标。' })
}

function mockContent(messagesText, payload) {
  if (messagesText.includes('goalAchievementRobustness')) return compareSummaryContent()
  if (messagesText.includes('Candidate A')) return pairwiseContent()
  const result = messagesText.includes('goalAchievement')
  if (result || messagesText.includes('goalClarity')) {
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
  if (messagesText.includes('<evidence>')) {
    return '优化后的提示词：请撰写本周周报，说明本周进展与下周计划，列出输出格式与字数限制。'
  }
  const alt = String(payload?.model ?? '').includes('mock-alt')
  return alt
    ? '（Mock Alt 右列）本周完成了评估模块开发，下周计划补齐测试与文档。'
    : '（Mock Judge 左列）本周完成了评估模块开发，下周计划补齐测试与文档。'
}

const mock = await startMockOpenAi({
  scriptErrors,
  contentFor: (messagesText, payload) =>
    mockState.mode === 'degraded'
      ? '评估结果：总分 100 分，结构混乱。\n- 建议一\n- 建议二'
      : mockContent(messagesText, payload),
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
      const waitForValue = (read, accept, label, timeout = 30000) =>
        waitValue(read, accept, label, timeout, () =>
          session.evaluate(domDiagnostics(DIAGNOSTIC_SELECTORS, String(read).slice(0, 400))),
        )
      await openWorkbench(session)
      const { capture: captureShot } = await createCapture({ session, outDir, screenshots })

      // 将主模型切到 Mock Judge，保证双栏实测（默认共模）也能走本地 mock 端点。
      await selectMockMainModel(session)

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
        // 异常预检徽标：未闭合代码围栏与未绑定变量同时出现。
        await session.evaluate(
          setNativeValue(
            '[data-testid="input-textarea"]',
            '帮我写周报，说明本周进展与下周计划：\n```\n未闭合代码块 {{topic}}',
          ),
        )
        await sleep(300)
        await captureShot('precheck-issues-1280.png', { width: 1280, height: 900, dark: false, fullPage: false })

        // 恢复正常输入并执行一次真实优化，生成后续评估与对比所用的 v1 版本链。
        await session.evaluate(setNativeValue('[data-testid="input-textarea"]', '帮我写周报，说明本周进展与下周计划'))
        await sleep(200)
        await session.evaluate(`document.querySelector('[data-testid="input-start"]').click()`)
        await waitForValue(
          () =>
            session.evaluate(
              `Boolean(document.querySelector('[data-testid="input-start"]') && !document.querySelector('[data-testid="input-stop"]') && (document.querySelector('.po-resulttext')?.textContent?.trim().length ?? 0) > 0)`,
            ),
          Boolean,
          '优化生成 v1 结果',
          15000,
        )
        await sleep(300)

        // 进入评估 Tab。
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
        const option = [...select.options].find((item) => item.value.includes('mock-judge'))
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

        // 微调当前版本 → 评估过期横幅；重置回生成原文后横幅消失。
        await session.evaluate(`document.querySelector('[data-testid="tab-optimize"]').click()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('.po-resulttext[contenteditable="true"]'))`),
          Boolean,
          '可编辑结果正文',
        )
        await session.evaluate(`(() => {
          const el = document.querySelector('.po-resulttext[contenteditable="true"]')
          el.focus()
          el.textContent = el.textContent + '（手工微调）'
          el.dispatchEvent(new Event('input', { bubbles: true }))
          el.blur()
        })()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('.po-editbanner'))`),
          Boolean,
          '微调横幅',
        )
        await session.evaluate(`document.querySelector('[data-testid="tab-evaluate"]').click()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-stale-banner"]'))`),
          Boolean,
          '评估过期横幅',
        )
        await sleep(300)
        await captureShot('eval-stale-1280.png', { width: 1280, height: 900, dark: false, fullPage: false })
        await session.evaluate(`document.querySelector('[data-testid="tab-optimize"]').click()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('.po-editbanner button'))`),
          Boolean,
          '重置按钮',
        )
        await session.evaluate(`document.querySelector('.po-editbanner button').click()`)
        await waitForValue(
          () => session.evaluate(`!document.querySelector('.po-editbanner')`),
          Boolean,
          '重置为生成原文',
        )
        await session.evaluate(`document.querySelector('[data-testid="tab-evaluate"]').click()`)
        await waitForValue(
          () => session.evaluate(`!document.querySelector('[data-testid="eval-stale-banner"]')`),
          Boolean,
          '过期横幅消失',
        )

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
        // 展开原始输出折叠，确保 fullPage 同时包含原始输出与复制诊断按钮。
        await session.evaluate(`(() => {
          const raw = document.querySelector('details.po-evalraw')
          if (raw) raw.open = true
        })()`)
        await sleep(500)
        await captureShot('eval-degraded-1280.png', { width: 1280, height: 900, dark: false, fullPage: true })

        // Tab 3 对比实测：同输入双栏流式实测 + 右列模型覆写。
        mockState.mode = 'complete'
        await session.evaluate(`document.querySelector('[data-testid="tab-compare"]').click()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('[data-testid="compare-pane"]'))`),
          Boolean,
          '对比实测面板挂载',
        )
        await session.evaluate(setNativeValue('[data-testid="cmp-input"]', '帮我写周报，说明本周进展与下周计划'))
        await sleep(300)
        await session.evaluate(`document.querySelector('[data-testid="cmp-run"]').click()`)
        await waitForValue(
          () =>
            session.evaluate(
              `Boolean(document.querySelector('[data-testid="cmp-send"]') && !document.querySelector('[data-testid="cmp-send"]').disabled)`,
            ),
          Boolean,
          '双栏实测完成',
          15000,
        )
        await sleep(400)
        await captureShot('compare-1280.png', { width: 1280, height: 900, dark: false, fullPage: false })
        await captureShot('compare-dark-1280.png', { width: 1280, height: 900, dark: true, fullPage: false })
        await captureShot('compare-light-390.png', { width: 390, height: 844, dark: false, fullPage: true })
        await captureShot('compare-dark-390.png', { width: 390, height: 844, dark: true, fullPage: true })

        // 右列覆盖模型：勾选后出现独立模型下拉。
        await session.evaluate(`document.querySelector('[data-testid="cmp-override-toggle"]').click()`)
        await waitForValue(
          () =>
            session.evaluate(
              `Boolean(document.querySelector('[data-testid="cmp-right-model"]') && !document.querySelector('[data-testid="cmp-right-model"]').disabled)`,
            ),
          Boolean,
          '右列模型覆写',
        )
        await session.evaluate(`(() => {
          const select = document.querySelector('[data-testid="cmp-right-model"]')
          const option = Array.from(select.options).find((item) => item.textContent.includes('Mock Alt'))
          if (!option) throw new Error('未找到 Mock Alt 右列模型选项')
          select.value = option.value
          select.dispatchEvent(new Event('change', { bubbles: true }))
        })()`)
        await waitForValue(
          () =>
            session.evaluate(
              `document.querySelector('[data-testid="cmp-right-model"]')?.selectedOptions[0]?.textContent === 'Mock Alt'`,
            ),
          Boolean,
          '右列选中第二模型',
        )
        // 选中第二模型后重跑双栏实测，使右列输出来自 Mock Alt。
        await session.evaluate(`document.querySelector('[data-testid="cmp-run"]').click()`)
        await waitForValue(
          () =>
            session.evaluate(
              `Boolean(document.querySelector('[data-testid="cmp-send"]') && !document.querySelector('[data-testid="cmp-send"]').disabled && document.querySelector('[data-testid="cmp-card-current"]')?.textContent?.includes('Mock Alt'))`,
            ),
          Boolean,
          '右列第二模型实测输出',
          15000,
        )
        await sleep(300)
        await captureShot('compare-override-1280.png', { width: 1280, height: 900, dark: false, fullPage: false })

        // 严格档对比评估 + 单子项失败：partial 保留可用结果与失败原因。
        await session.evaluate(`document.querySelector('[data-testid="cmp-level-strict"]').click()`)
        mockState.compareCalls = 0
        mockState.compareFail = true
        await session.evaluate(`document.querySelector('[data-testid="cmp-send"]').click()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-partial-banner"]'))`),
          Boolean,
          '对比评估 partial 横幅',
          15000,
        )
        await sleep(400)
        await captureShot('compare-partial-1280.png', { width: 1280, height: 900, dark: false, fullPage: false })
        await captureShot('compare-partial-dark-1280.png', { width: 1280, height: 900, dark: true, fullPage: false })
        await captureShot('compare-partial-light-390.png', { width: 390, height: 844, dark: false, fullPage: true })
        await captureShot('compare-partial-dark-390.png', { width: 390, height: 844, dark: true, fullPage: true })

        // 重试失败项恢复完整：严格档两次成对 + 一次汇总，产出五维报告与胜负结论。
        mockState.compareCalls = 0
        mockState.compareFail = false
        await session.evaluate(`document.querySelector('[data-testid="eval-partial-retry"]').click()`)
        await waitForValue(
          () =>
            session.evaluate(
              `Boolean(document.querySelector('[data-testid="eval-scorecard"]')) && !document.querySelector('[data-testid="eval-partial-banner"]') && !document.querySelector('[data-testid="eval-degraded-banner"]')`,
            ),
          Boolean,
          '对比评估恢复完整',
          15000,
        )
        await sleep(400)
        const compareScore = await session.evaluate(
          `document.querySelector('[data-testid="eval-scorecard"]')?.textContent`,
        )
        console.log('compare strict scorecard:', compareScore)
        // 重试失败项只补齐缺失的 BA 成对评判与汇总，共 2 次调用；AB 成对证据沿用原记录。
        if (mockState.compareCalls !== 2)
          throw new Error(`严格档重试失败项调用次数应为 2，实际 ${mockState.compareCalls}`)
        await captureShot('compare-strict-1280.png', { width: 1280, height: 900, dark: false, fullPage: false })

        // 回到对比实测页签，确认结论条与缺陷条目在完整对比评估后出现。
        await session.evaluate(`document.querySelector('[data-testid="tab-compare"]').click()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('[data-testid="cmp-verdict"]'))`),
          Boolean,
          '对比评估结论条',
        )
        await session.evaluate(
          `document.querySelector('[data-testid="cmp-verdict"]').scrollIntoView({ block: 'start' })`,
        )
        await sleep(300)
        await captureShot('compare-verdict-1280.png', { width: 1280, height: 900, dark: false, fullPage: false })

        assertScreenshotManifest('eval-full.json', screenshots)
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
