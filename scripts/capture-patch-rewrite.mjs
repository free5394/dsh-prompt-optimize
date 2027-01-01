/**
 * 精确补丁与评估驱动重写验收脚本：在独立临时 DSH_HOME 的真实 Web 宿主中安装打包产物，
 * 用本地 mock OpenAI 兼容端点驱动「评估报告 → 补丁计划 → Diff 预览/勾选子集/应用 → 评估驱动重写 →
 * 手工微调后未命中补丁记为跳过」全流程，截取 6 张截图到 docs/evidence/，并写一份不含任何上游文本的
 * 验收证据 JSON（patch-rewrite-full.json）。
 * 运行：pnpm capture:patch-rewrite（需 DSH_PACKAGE_PATH）。
 */
import { createServer } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCapture, openWorkbench, selectValue, setNativeValue } from './lib/capture.mjs'
import { readGitState } from './lib/git-state.mjs'
import { redact, sleep, waitForValue, withIsolatedHost } from './lib/host-session.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(repository, 'docs', 'evidence')
const evidencePath = join(outDir, 'patch-rewrite-full.json')

const PO_IDS = ['goalClarity', 'instructionCompleteness', 'structuralExecutability', 'ambiguityControl', 'robustness']
const REWRITE_OUTPUT =
  '帮我写周报，说明本周进展与下周计划。\n\n输出要求：\n1. 本周进展：列出 3 项关键进展，每项附数据与阻塞项。\n2. 下周计划：列出负责人、截止日期与验收标准。\n3. 语言：简体中文，控制在 300 字以内。'

function evalJson() {
  return JSON.stringify({
    dimensions: PO_IDS.map((id, index) => ({
      id,
      quote: `证据片段 ${index + 1}`,
      rationale: `第 ${index + 1} 维的表现说明`,
      level: [4, 3, 3, 2, 2][index] ?? 3,
    })),
    advice: ['补充验收标准与输出格式', '明确下周计划的负责人与截止日期'],
    patchPlan: [
      {
        id: 'p1',
        title: '补充下周计划的负责人与截止日期',
        description: '把下周计划落到可验收的执行项。',
        oldText: '下周计划',
        newText: '下周计划（含负责人与截止日期）',
        occurrence: 1,
      },
      {
        id: 'p2',
        title: '补充本周进展的数据与阻塞项',
        description: '让本周进展可量化、可追踪。',
        oldText: '本周进展',
        newText: '本周进展（含关键数据与阻塞项）',
        occurrence: 1,
      },
    ],
  })
}

function mockContent(messagesText) {
  if (messagesText.includes('提示词精修顾问') || messagesText.includes('prompt refinement consultant')) {
    return REWRITE_OUTPUT
  }
  if (messagesText.includes('goalClarity') || messagesText.includes('goalAchievement')) return evalJson()
  return '优化后的提示词：请输出结构化周报。'
}

const scriptErrors = []
const mock = createServer((req, res) => {
  req.on('error', (error) => scriptErrors.push(redact(`mock request: ${error.message}`)))
  res.on('error', (error) => scriptErrors.push(redact(`mock response: ${error.message}`)))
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
    const content = mockContent(messagesText)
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
const checks = []
const assert = (condition, message) => {
  if (!condition) throw new Error(`断言失败：${message}`)
  checks.push(message)
}
let exitCode = 0

try {
  await withIsolatedHost(
    {
      repository,
      prefix: 'po-patch-rewrite-',
      buildFirst: false,
      captureConsole: true,
      extraEnv: { MOCK_PROVIDER_KEY: 'mock-key' },
      configureProfile: async ({ patchPath }) => {
        const existing = await readFile(patchPath, 'utf8')
        await writeFile(patchPath, `${existing.replace(/\[\]\s*$/, '')}${providerPatch}`)
      },
    },
    async (session) => {
      const writeReport = async () => {
        const consoleErrors = session.consoleEvents
          .filter((event) => event.type === 'error')
          .map((event) => ({
            kind: event.kind,
            type: event.type,
            text: redact(event.text ?? '').slice(0, 1000),
          }))
        const gitState = readGitState(repository, { ignore: ['docs/evidence'] })
        const report = {
          schemaVersion: 1,
          generatedAt: new Date().toISOString(),
          script: 'scripts/capture-patch-rewrite.mjs',
          command: 'pnpm capture:patch-rewrite',
          commit: gitState.commit,
          tree: gitState.tree,
          worktreeDirty: gitState.worktreeDirty,
          hostVersion: session.dshVersion,
          runtime: 'Web（独立临时 DSH_HOME + 打包产物 + 本地 mock OpenAI 兼容端点）',
          modelBackend: '本地 mock SSE（OpenAI chat/completions；不发真实模型请求）',
          testedDesktop: false,
          desktopReason: '当前环境未安装 Desktop 宿主；只验证标准 Web profile。',
          checks,
          screenshots,
          horizontalOverflow390: screenshots.filter((item) => item.width === 390 && item.horizontalOverflow),
          consoleErrorCount: consoleErrors.length,
          consoleErrors,
          scriptErrors,
        }
        await writeFile(evidencePath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
        return report
      }

      try {
        await openWorkbench(session)
        const { capture: captureShot } = await createCapture({ session, outDir, screenshots })

        // 主模型切到 Mock Judge，保证优化/重写流式请求走本地 mock 端点。
        await session.evaluate(`document.querySelector('.po-modeltrigger').click()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('.po-modelmenu'))`),
          Boolean,
          '模型菜单',
        )
        await sleep(200)
        await session.evaluate(`document.querySelector('.po-modelrow').click()`)
        await waitForValue(
          () =>
            session.evaluate(
              `[...document.querySelectorAll('.po-modelitem')].some((el) => el.textContent.includes('Mock Judge'))`,
            ),
          Boolean,
          '模型列表',
        )
        await session.evaluate(`(() => {
          const item = [...document.querySelectorAll('.po-modelitem')].find((el) => el.textContent.includes('Mock Judge'))
          item.click()
        })()`)
        await sleep(300)
        const text = (selector) =>
          session.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`)

        // 输入原始提示词，切到评估 Tab 并选择 Mock Judge。
        await session.evaluate(setNativeValue('[data-testid="input-textarea"]', '帮我写周报，说明本周进展与下周计划。'))
        await session.evaluate(`document.querySelector('[data-testid="tab-evaluate"]').click()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-pane"]'))`),
          Boolean,
          '评估面板',
        )
        await sleep(300)
        await session.evaluate(selectValue('[data-testid="eval-judge-override"]', 'override'))
        await sleep(200)
        const modelValue = await session.evaluate(`(() => {
          const select = document.querySelector('[data-testid="eval-judge-model"]')
          const option = [...select.options].find((item) => item.textContent.includes('Mock Judge'))
          if (!option) throw new Error('模型列表无 Mock Judge')
          return option.value
        })()`)
        await session.evaluate(selectValue('[data-testid="eval-judge-model"]', modelValue))
        await sleep(200)

        // 1) 评估生成补丁计划。
        await session.evaluate(`document.querySelector('[data-testid="eval-run"]').click()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-patch-plan"]'))`),
          Boolean,
          '补丁计划面板',
          15000,
        )
        await sleep(400)
        const planText = await text('[data-testid="eval-patch-plan"]')
        assert(planText.includes('补充下周计划的负责人与截止日期'), '补丁计划渲染 p1 标题')
        assert(planText.includes('补充本周进展的数据与阻塞项'), '补丁计划渲染 p2 标题')
        await captureShot('patch-plan-1280.png', { width: 1280, height: 900 })
        await captureShot('patch-plan-dark-1280.png', { width: 1280, height: 900, dark: true })

        // 2) 逐条预览 Diff，并勾选子集（只保留 p1），再恢复全选。
        await session.evaluate(`document.querySelector('[data-testid="eval-patch-preview"]').click()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-patch-preview-panel"]'))`),
          Boolean,
          '补丁 Diff 预览',
        )
        await sleep(300)
        const previewText = await text('[data-testid="eval-patch-preview-panel"]')
        assert(previewText.includes('下周计划（含负责人与截止日期）'), 'Diff 预览显示 p1 替换后文本')
        await captureShot('patch-preview-1280.png', { width: 1280, height: 900, fullPage: true })
        await session.evaluate(`document.querySelector('[data-testid="eval-patch-p2"]').click()`)
        await sleep(200)
        const planTextAfterSelect = await text('[data-testid="eval-patch-plan"]')
        assert(
          planTextAfterSelect.includes('1 / 2'),
          `子集勾选后计数显示 1 / 2（实际：${planTextAfterSelect.slice(-80)}）`,
        )
        await session.evaluate(`document.querySelector('[data-testid="eval-patch-p2"]').click()`)
        await sleep(200)

        // 3) 评估驱动定向重写：从无链输入流式生成带 rewrite 徽标的 v1。
        const rewriteExists = await session.evaluate(`Boolean(document.querySelector('[data-testid="eval-rewrite"]'))`)
        assert(rewriteExists, '评估报告提供定向重写入口')
        await session.evaluate(`document.querySelector('[data-testid="eval-rewrite"]').click()`)
        await sleep(600)
        await session.evaluate(`document.querySelector('[data-testid="tab-optimize"]').click()`)
        await waitForValue(
          () => session.evaluate(`document.querySelector('.po-verchain')?.textContent.includes('重写')`),
          Boolean,
          '重写版本生成',
          15000,
        )
        await waitForValue(
          () => session.evaluate(`document.querySelector('.po-resulttext')?.innerText.includes('输出要求')`),
          Boolean,
          '重写结果展示',
          8000,
        )
        await sleep(400)
        const resultText2 = await session.evaluate(`document.querySelector('.po-resulttext')?.innerText ?? ''`)
        assert(resultText2.includes('2. 下周计划：列出负责人、截止日期与验收标准。'), '重写结果包含完整重写文本')
        const chainText2 = await text('.po-verchain')
        assert(chainText2.includes('v1') && chainText2.includes('重写'), '版本链出现 v1 重写徽标')
        await captureShot('rewrite-result-1280.png', { width: 1280, height: 900 })

        // 4) 对重写版本 v1 再评估，预览并只勾选 p1 应用 → 生成带 patch 徽标的 v2。
        await session.evaluate(`document.querySelector('[data-testid="tab-evaluate"]').click()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-run"]'))`),
          Boolean,
          '评估入口',
        )
        await sleep(300)
        await session.evaluate(`document.querySelector('[data-testid="eval-run"]').click()`)
        await waitForValue(
          () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-patch-plan"]'))`),
          Boolean,
          '重写版补丁计划',
          15000,
        )
        await sleep(400)
        const previewOpen2 = await session.evaluate(
          `Boolean(document.querySelector('[data-testid="eval-patch-preview-panel"]'))`,
        )
        if (!previewOpen2) {
          await session.evaluate(`document.querySelector('[data-testid="eval-patch-preview"]').click()`)
          await waitForValue(
            () => session.evaluate(`Boolean(document.querySelector('[data-testid="eval-patch-preview-panel"]'))`),
            Boolean,
            '重写版补丁预览',
          )
          await sleep(300)
        }
        const previewText2 = await text('[data-testid="eval-patch-preview-panel"]')
        assert(previewText2.includes('下周计划（含负责人与截止日期）'), '重写版 Diff 预览显示 p1 替换后文本')
        await session.evaluate(`document.querySelector('[data-testid="eval-patch-p2"]').click()`)
        await sleep(200)
        const planText2 = await text('[data-testid="eval-patch-plan"]')
        assert(planText2.includes('1 / 2'), '重写版勾选子集后计数显示 1 / 2')
        await session.evaluate(`document.querySelector('[data-testid="eval-patch-apply"]').click()`)
        await sleep(700)
        await session.evaluate(`document.querySelector('[data-testid="tab-optimize"]').click()`)
        await waitForValue(
          () =>
            session.evaluate(
              `document.querySelector('.po-resulttext')?.innerText.includes('下周计划（含负责人与截止日期）')`,
            ),
          Boolean,
          'v2 补丁结果',
          8000,
        )
        const chainText1 = await text('.po-verchain')
        const resultText1 = await session.evaluate(`document.querySelector('.po-resulttext')?.innerText ?? ''`)
        assert(chainText1.includes('v2') && chainText1.includes('补丁'), '版本链出现带补丁徽标的 v2')
        assert(resultText1.includes('下周计划（含负责人与截止日期）'), 'v2 生效 p1 替换')
        assert(!resultText1.includes('本周进展（含关键数据与阻塞项）'), '未勾选的 p2 未生效')
        await captureShot('patch-applied-1280.png', { width: 1280, height: 900 })

        // 5) 反例：手工微调 v2 删掉全部「下周计划」，重新勾选 p1+p2 应用 → p1 跳过并提示，p2 仍生效，生成 v3。
        const editedText =
          '帮我写周报，说明本周进展。\n\n输出要求：\n1. 本周进展：列出 3 项关键进展，每项附数据与阻塞项。\n3. 语言：简体中文，控制在 300 字以内。'
        await session.evaluate(`(() => {
          const el = document.querySelector('.po-resulttext')
          el.focus()
          document.execCommand('selectAll')
          document.execCommand('insertText', false, ${JSON.stringify(editedText)})
          el.blur()
        })()`)
        await sleep(500)
        const editedNow = await session.evaluate(`document.querySelector('.po-resulttext')?.innerText ?? ''`)
        assert(editedNow.includes('说明本周进展。'), '手工微调已写入当前版本生效文本')
        await session.evaluate(`document.querySelector('[data-testid="tab-evaluate"]').click()`)
        await sleep(500)
        const previewOpen3 = await session.evaluate(
          `Boolean(document.querySelector('[data-testid="eval-patch-preview-panel"]'))`,
        )
        if (!previewOpen3) {
          await session.evaluate(`document.querySelector('[data-testid="eval-patch-preview"]').click()`)
          await sleep(300)
        }
        const p2Checked = await session.evaluate(`document.querySelector('[data-testid="eval-patch-p2"]')?.checked`)
        if (!p2Checked) {
          await session.evaluate(`document.querySelector('[data-testid="eval-patch-p2"]').click()`)
          await sleep(200)
        }
        const previewText3 = await text('[data-testid="eval-patch-preview-panel"]')
        assert(previewText3.includes('下周计划（含负责人与截止日期）') === false, '手工微调后预览不再展示 p1 替换')
        assert(previewText3.includes('本周进展（含关键数据与阻塞项）'), '手工微调后预览仍可应用命中的 p2')
        await session.evaluate(`document.querySelector('[data-testid="eval-patch-apply"]').click()`)
        await sleep(700)
        await session.evaluate(`document.querySelector('[data-testid="tab-optimize"]').click()`)
        await waitForValue(
          () =>
            session.evaluate(
              `document.querySelector('.po-resulttext')?.innerText.includes('本周进展（含关键数据与阻塞项）')`,
            ),
          Boolean,
          '跳过 p1 后 p2 生效',
          8000,
        )
        const resultText3 = await session.evaluate(`document.querySelector('.po-resulttext')?.innerText ?? ''`)
        assert(!resultText3.includes('下周计划（含负责人与截止日期）'), '未命中的 p1 未被模糊替换')
        const chainText4 = await text('.po-verchain')
        assert(chainText4.includes('v3') && chainText4.includes('补丁'), '生成带补丁徽标的 v3')
        const toastText = await text('.po-toast')
        assert(
          toastText.includes('跳过 1 条') && toastText.includes('未找到锚点文本'),
          `部分跳过有明确提示（实际：${toastText}）`,
        )
        await captureShot('patch-skip-toast-1280.png', { width: 1280, height: 900 })

        const report = await writeReport()
        if (report.consoleErrorCount > 0 || report.horizontalOverflow390.length > 0 || scriptErrors.length > 0) {
          exitCode = 1
        }
        console.log(`checks=${checks.length} shots=${screenshots.length} consoleErrors=${report.consoleErrorCount}`)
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
  await new Promise((done) => mock.close(done))
  process.exitCode = exitCode
}
