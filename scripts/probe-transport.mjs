/**
 * 在独立临时 Web 宿主中复测 RPC、连接层 SSE 与原始 WebServer SSE。
 * 不读取用户登录态或环境密钥；凭据仅在进程内交换 Cookie。
 * 当前环境未安装 Desktop，脚本不冒充 Desktop 载体探针。
 */
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { formatEvidenceJson } from './lib/evidence-json.mjs'
import { readGitState } from './lib/git-state.mjs'
import { requireDshPackagePath } from './lib/host-session.mjs'
import { makeProbe, PROBE } from './lib/probe-host.mjs'

// 清除当前进程的 Git 钩子环境变量，防止同进程加载的宿主服务受其干扰。
for (const name of ['GIT_DIR', 'GIT_WORK_TREE']) delete process.env[name]

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outIndex = process.argv.indexOf('--out')
if (outIndex > -1 && (!process.argv[outIndex + 1] || process.argv[outIndex + 1].startsWith('--'))) {
  throw new Error('--out 需要文件路径或 -（标准输出）')
}
const outArg = outIndex > -1 ? process.argv[outIndex + 1] : 'docs/evidence/transport-web.json'
// `--out -` 把完整证据 JSON 写到 stdout，供提交后再落盘重签。
const stdoutMode = outArg === '-'
const outPath = stdoutMode ? null : resolve(repository, outArg)
const {
  commit: sourceCommit,
  tree: sourceTree,
  worktreeDirty,
} = readGitState(repository, {
  ignore: ['docs/evidence'],
})
const { installed } = requireDshPackagePath()
const rootRequire = createRequire(join(installed, 'package.json'))
const hostRequire = createRequire(rootRequire.resolve('@deepseek-ai/dsh/package.json'))
const load = async (name) => import(pathToFileURL(hostRequire.resolve(name)).href)
const { Context } = await load('@deepseek-ai/cordis')
const { version, default: WebServer } = await load('@deepseek-ai/dsh-host-webserver')
const Connection = await load('@deepseek-ai/dsh-client-connection')
const Tokens = await load('@deepseek-ai/dsh-host-authentication-token')
const { default: LocalCredentials } = await load('@deepseek-ai/dsh-credentials-local')
const rpcBody = (value) =>
  JSON.stringify({ type: 'client-request', rpcId: 'po-probe', method: PROBE.rpcEndpoint, payload: { value } })

// 独立目录避免受用户 DSH_HOME 影响；退出后销毁临时凭据。
const scratch = await mkdtemp(join(tmpdir(), 'po-probe-'))
process.env.DSH_HOME = scratch
const ctx = new Context()
const close = async () => {
  try {
    await ctx.fiber.dispose()
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}
const dshVersion = JSON.parse(readFileSync(rootRequire.resolve('@deepseek-ai/dsh/package.json'), 'utf8')).version
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  script: 'scripts/probe-transport.mjs',
  command: 'pnpm probe:transport',
  commit: sourceCommit,
  tree: sourceTree,
  worktreeDirty,
  hostVersion: dshVersion,
  webServerVersion: version,
  nodeVersion: process.version,
  runtime: 'Node.js 进程内 fetch 直连真实 DSH WebServer/Connection 服务（非浏览器页面载体）',
  testedDesktop: false,
  desktopReason: '未安装 DSH Desktop，未启动 shell 持有的 Desktop 载体；此处只记录 Web 实测。',
  streamBaseUrlFinding:
    '宿主文档与前端源码表明 streamBaseUrl 只供 WebSocket 解析 Host origin；Web 页面无 __DSH_TRANSPORT__ 全局，HTTP/SSE 不读取它。Desktop 实机行为未验。',
  checks: [],
  cleanup: 'pending',
}
let exitCode = 0
try {
  const credPath = join(scratch, '.credentials.yaml')
  await writeFile(credPath, '{}\n', { flag: 'wx', mode: 0o600 })
  await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0, compression: 'none' })
  await ctx.plugin(LocalCredentials, { path: credPath, watch: false })
  await ctx.plugin(Connection, { trustedHosts: [], maxRequestBodyBytes: 131072 })
  await ctx.plugin(Tokens, { cookieMaxAgeDays: 1, browserLogout: 'none' })
  // 仅发布临时入口事件，不启动真实产品服务器或浏览器。
  const origin = ctx.webServer.getOrigin()
  if (!origin.startsWith('http://127.0.0.1:')) throw new Error('探针未监听回环 HTTP')
  const entries = []
  ctx.emit('webserver/entry-url', origin, entries)
  const entry = entries.find((item) => item.open)?.url
  if (!entry) throw new Error('临时宿主未发布入口 URL')
  for (const transport of ['rpc', 'sse', 'raw']) {
    console.error(`已运行 ${transport} 探针；仅发送固定的无敏感内容 payload。`)
    const fiber = ctx.plugin(
      makeProbe(transport, (event) => {
        report.events = [...(report.events ?? []), event]
      }),
    )
    await fiber
    const signal = AbortSignal.timeout(5000)
    const exchange = await fetch(entry, { redirect: 'manual', signal })
    report.exchanges ??= []
    report.exchanges.push({
      for: transport,
      status: exchange.status,
      redirect: exchange.headers.has('location'),
      cookies: exchange.headers.getSetCookie().length,
    })
    const cookie = exchange.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .filter((value) => /^[^=\s]+=[^;\s]+$/.test(value))
      .join('; ')
    if (exchange.status !== 303 || !cookie) throw new Error('真实 Token 接入失败（状态或不透明 Cookie）')
    const send = (path, body, signed = true, method = 'POST') =>
      fetch(new URL(path, origin), {
        method,
        redirect: 'manual',
        signal,
        headers: { 'content-type': 'application/json', origin, ...(signed ? { cookie } : {}) },
        ...(body === undefined ? {} : { body }),
      })
    const check = async (name, path, body, verify) => {
      try {
        const response = await send(path, body)
        const text = await response.text()
        const ok = verify(response.status, response.headers.get('content-type'), text)
        report.checks.push({
          transport,
          name,
          status: response.status,
          contentType: response.headers.get('content-type'),
          ok,
          text: ok ? text : text.slice(0, 120),
        })
      } catch (error) {
        report.checks.push({ transport, name, ok: false, error: error.message })
      }
    }
    if (transport === 'rpc') {
      const path = PROBE.routes.rpc
      await check(
        'authenticated',
        path,
        rpcBody(PROBE.value),
        (status, _type, text) => status === 200 && JSON.parse(text).result?.value?.transport === 'rpc',
      )
      await check(
        'bad-value',
        path,
        rpcBody('other'),
        (status, _type, text) => status === 200 && JSON.parse(text).result?.ok === false,
      )
      const denied = await send(path, rpcBody(PROBE.value), false)
      report.checks.push({ transport, name: 'unauthenticated', status: denied.status, ok: denied.status === 401 })
      const wrongMethod = await send(path, undefined, true, 'GET')
      report.checks.push({
        transport,
        name: 'wrong-method',
        status: wrongMethod.status,
        ok: wrongMethod.status === 404,
      })
      const mismatch = JSON.stringify({
        type: 'client-request',
        rpcId: 'po-probe',
        method: 'other',
        payload: { value: PROBE.value },
      })
      await check(
        'endpoint-mismatch',
        path,
        mismatch,
        (status, _type, text) => status === 200 && JSON.parse(text).result?.error?.code === 'gateway/bad-request',
      )
      const invalidEnvelope = await send(path, '{}')
      const invalidBody = await invalidEnvelope.json()
      report.checks.push({
        transport,
        name: 'invalid-envelope',
        status: invalidEnvelope.status,
        ok: invalidEnvelope.status === 200 && invalidBody.result?.error?.code === 'gateway/bad-request',
      })
    } else {
      const path = PROBE.routes[transport]
      await check(
        'authenticated-sse',
        path,
        JSON.stringify({ value: PROBE.value }),
        (status, type, text) =>
          status === 200 &&
          type?.startsWith('text/event-stream') &&
          text.includes('event: chunk') &&
          text.includes('event: done') &&
          text.includes('data: [DONE]'),
      )
      await check('bad-value', path, JSON.stringify({ value: 'other' }), (status) => status === 400)
      await check('bad-json', path, '{', (status) => status === 400)
      await check('over-route-cap', path, JSON.stringify({ value: 'x'.repeat(70000) }), (status) => status === 413)
      const denied = await send(path, JSON.stringify({ value: PROBE.value }), false)
      report.checks.push({ transport, name: 'unauthenticated', status: denied.status, ok: denied.status === 401 })
      const foreign = await fetch(new URL(path, origin), {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie, origin: 'http://foreign.invalid' },
        body: JSON.stringify({ value: PROBE.value }),
        signal,
      })
      report.checks.push({ transport, name: 'foreign-origin', status: foreign.status, ok: foreign.status === 403 })
      const tampered = await fetch(new URL(path, origin), {
        method: 'POST',
        headers: {
          cookie: cookie.slice(0, -1) + (cookie.endsWith('A') ? 'B' : 'A'),
          'content-type': 'application/json',
          origin,
        },
        body: JSON.stringify({ value: PROBE.value }),
        signal,
      })
      report.checks.push({ transport, name: 'tampered-cookie', status: tampered.status, ok: tampered.status === 401 })
    }
    await fiber.dispose()
    if (transport === 'rpc') {
      const after = await send(PROBE.routes.rpc, rpcBody(PROBE.value))
      report.checks.push({ transport, name: 'after-dispose', status: after.status, ok: after.status === 404 })
    } else {
      const after = await send(PROBE.routes[transport], JSON.stringify({ value: PROBE.value }))
      report.checks.push({ transport, name: 'after-dispose', status: after.status, ok: after.status === 404 })
    }
    if (report.checks.some((item) => item.transport === transport && !item.ok)) exitCode = 1
  }
} catch (error) {
  report.error = error.message
  if (process.env.PO_PROBE_DEBUG) console.error(error)
  exitCode = 1
} finally {
  try {
    await close()
    report.cleanup = existsSync(scratch) ? 'failed: scratch remains' : 'disposed + scratch removed'
  } catch (error) {
    report.cleanup = `failed: ${error.name}`
    exitCode = 1
  }
  if (stdoutMode) {
    process.stdout.write(await formatEvidenceJson(report, resolve(repository, 'docs/evidence/transport-web.json')))
  } else {
    await mkdir(dirname(outPath), { recursive: true })
    await writeFile(outPath, await formatEvidenceJson(report, outPath), 'utf8')
    console.log(
      JSON.stringify(
        {
          out: outPath,
          ok: exitCode === 0,
          checks: report.checks,
          error: report.error,
          cleanup: report.cleanup,
        },
        null,
        2,
      ),
    )
  }
}
process.exitCode = exitCode
