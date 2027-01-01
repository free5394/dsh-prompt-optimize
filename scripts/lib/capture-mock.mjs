/**
 * 截图脚本共用的本地 mock OpenAI 兼容端点、宿主 profile 配置与证据 JSON 骨架。
 * capture-eval 与 capture-patch-rewrite 复用同一套 SSE 响应、provider 配置与报告字段，避免两处漂移。
 */
import { createServer } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { readGitState } from './git-state.mjs'
import { domDiagnostics, redact, sleep, waitForValue } from './host-session.mjs'

/** 截图脚本共用的模型选择器诊断选择器。 */
export const DIAGNOSTIC_SELECTORS = [
  '[data-testid="model-trigger"]',
  '[data-testid="model-menu"]',
  '[data-testid="model-row-models"]',
  '[data-testid="model-item"]',
  '.po-modeltrigger',
  '.po-modelmenu',
  '.po-modelitem',
]

/** 把主模型切到本地 mock 端点提供的 Mock Judge（mock:mock-judge）。 */
export async function selectMockMainModel(session) {
  const wait = (read, accept, label) =>
    waitForValue(read, accept, label, 30000, () =>
      session.evaluate(domDiagnostics(DIAGNOSTIC_SELECTORS, 'selectMockMainModel')),
    )
  await session.evaluate(`document.querySelector('[data-testid="model-trigger"]').click()`)
  await wait(
    () => session.evaluate(`Boolean(document.querySelector('[data-testid="model-menu"]'))`),
    Boolean,
    '模型菜单展开',
  )
  await session.evaluate(`document.querySelector('[data-testid="model-row-models"]').click()`)
  await wait(
    () =>
      session.evaluate(
        `Boolean(document.querySelector('[data-testid="model-item"][data-model-key="mock:mock-judge"]'))`,
      ),
    Boolean,
    '模型列表出现 Mock Judge',
  )
  await session.evaluate(
    `document.querySelector('[data-testid="model-item"][data-model-key="mock:mock-judge"]').click()`,
  )
  await sleep(300)
}

/** 启动本地 mock OpenAI 兼容端点；contentFor(messagesText, payload) 返回本次流式内容。 */
export async function startMockOpenAi({ contentFor, scriptErrors = [] }) {
  const server = createServer((req, res) => {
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
      const content = contentFor(messagesText, payload)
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
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return {
    port: server.address().port,
    close: () => new Promise((done) => server.close(done)),
  }
}

/** 生成把 Mock Judge provider 写入宿主 profile 的 patch 片段。 */
export function mockProviderPatch(port) {
  return `- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      mock:
        displayName: Mock Judge
        apiKeyEnv: MOCK_PROVIDER_KEY
        api: openai-completions
        baseURL: http://127.0.0.1:${port}/v1
        models:
          - id: mock-judge
            name: Mock Judge
            contextWindow: 128000
            input: [text]
          - id: mock-alt
            name: Mock Alt
            contextWindow: 128000
            input: [text]
`
}

/** 返回 withIsolatedHost 的 configureProfile 回调，把 mock provider 追加进 profile patch。 */
export function mockProfileConfigurator(providerPatch) {
  return async ({ patchPath }) => {
    const existing = await readFile(patchPath, 'utf8')
    await writeFile(patchPath, `${existing.replace(/\[\]\s*$/, '')}${providerPatch}`)
  }
}

/** 生成写证据 JSON 的函数：统一控制台错误、git 状态、截图与桌面端边界字段。 */
export function createEvidenceWriter({
  repository,
  session,
  evidencePath,
  script,
  command,
  screenshots,
  scriptErrors,
  checks,
}) {
  return async () => {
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
      script,
      command,
      commit: gitState.commit,
      tree: gitState.tree,
      worktreeDirty: gitState.worktreeDirty,
      hostVersion: session.dshVersion,
      runtime: 'Web（独立临时 DSH_HOME + 打包产物 + 本地 mock OpenAI 兼容端点）',
      modelBackend: '本地 mock SSE（OpenAI chat/completions；不发真实模型请求）',
      testedDesktop: false,
      desktopReason: '当前环境未安装 Desktop 宿主；只验证标准 Web profile。',
      ...(checks ? { checks } : {}),
      screenshots,
      horizontalOverflow390: screenshots.filter((item) => item.width === 390 && item.horizontalOverflow),
      consoleErrorCount: consoleErrors.length,
      consoleErrors,
      scriptErrors,
    }
    await writeFile(evidencePath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    return report
  }
}
