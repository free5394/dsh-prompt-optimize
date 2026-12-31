// 人工验收宿主：常驻隔离 DSH Web 实例（可选 mock LLM），供人工在浏览器里实测；无头门禁仍走 pnpm run verify:host。
// 用法：node scripts/manual-host.mjs start [--mock] [--replies <file>] [--no-build] [--host <lan-ip>]
//       node scripts/manual-host.mjs status
//       node scripts/manual-host.mjs stop
//       node scripts/manual-host.mjs smoke [--shot <file>]
import { spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { networkInterfaces, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { browserPath, sandboxArgs } from './lib/chromium.mjs'
import {
  Cdp,
  dismissHostOverlays,
  redact,
  requireDshPackagePath,
  resolvePnpm,
  run,
  sidebarEntryExpression,
  sleep,
  waitForValue,
} from './lib/host-session.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const statePath = join(repository, '.tmp', 'manual-host.json')
const mockScript = join(repository, 'scripts', 'lib', 'accept-mock.mjs')
const defaultReplies = join(repository, 'scripts', 'lib', 'accept-replies.json')
const defaultShot = join(repository, '.tmp', 'manual-host-smoke.png')
const entryPattern = /dsh web: (https?:\/\/\S+\?token=\S+)/

/** 默认绑定局域网 IPv4，方便人工从别的设备打开；无可用网卡时退回 127.0.0.1。 */
function detectLanHost() {
  const candidates = []
  for (const list of Object.values(networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family === 'IPv4' && !item.internal) candidates.push(item.address)
    }
  }
  return (
    candidates.find((address) => address.startsWith('192.168.')) ??
    candidates.find((address) => address.startsWith('10.')) ??
    candidates.find((address) => /^172\.(1[6-9]|2\d|3[01])\./.test(address)) ??
    candidates[0] ??
    '127.0.0.1'
  )
}

function parseFlags(argv) {
  const flags = new Set()
  const values = new Map()
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (!arg.startsWith('--')) continue
    const next = argv[index + 1]
    if (next !== undefined && !next.startsWith('--')) {
      values.set(arg, next)
      index += 1
    } else {
      flags.add(arg)
    }
  }
  return { has: (name) => flags.has(name), value: (name) => values.get(name) }
}

function readState() {
  if (!existsSync(statePath)) return undefined
  try {
    return JSON.parse(readFileSync(statePath, 'utf8'))
  } catch {
    return undefined
  }
}

function writeState(state) {
  mkdirSync(dirname(statePath), { recursive: true })
  writeFileSync(statePath, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 })
  writeFileSync(join(state.scratch, 'state.json'), JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 })
}

function alive(pid) {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function killTree(pid) {
  if (!alive(pid)) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
  else {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      // 进程可能已经退出。
    }
  }
}

// 新建 profile 的 cordis.patch.yml 默认只有注释和 []；--mock 时整体替换为 mock 模型配置。
function mockPatch(port) {
  return [
    '# 人工验收 mock 模型：由 scripts/manual-host.mjs start --mock 写入。',
    '- id: agent-default-model',
    '  config:',
    '    provider: mock',
    '    model: mock-chat',
    '- id: llm-pi-ai',
    '  config:',
    '    providers:',
    '      mock:',
    '        displayName: Mock Lab',
    '        apiKeyEnv: PO_MOCK_API_KEY',
    '        api: openai-completions',
    `        baseURL: http://127.0.0.1:${port}/v1`,
    '        models:',
    '          - id: mock-chat',
    '            name: Mock Chat',
    '            contextWindow: 128000',
    '            reasoningEfforts:',
    '              off:',
    '              low: low',
    '              medium: medium',
    '              high: high',
    '',
  ].join('\n')
}

async function start(flags) {
  const existing = readState()
  if (existing && alive(existing.pid)) {
    console.log(`已有运行中的人工验收宿主（pid ${existing.pid}），入口：${existing.entry}`)
    console.log('如需重启请先执行 node scripts/manual-host.mjs stop')
    process.exitCode = 1
    return
  }
  const useMock = flags.has('--mock')
  const replies = resolve(flags.value('--replies') ?? defaultReplies)
  const bindHost = flags.value('--host') ?? detectLanHost()
  const { binPath } = requireDshPackagePath()
  const pnpm = resolvePnpm()
  const scratch = mkdtempSync(join(tmpdir(), 'po-accept-'))
  try {
    chmodSync(scratch, 0o700)
  } catch {
    // Windows 上 chmod 可能无效，不影响使用。
  }
  const runtimeDir = join(scratch, 'runtime')
  mkdirSync(runtimeDir, { recursive: true })
  try {
    chmodSync(runtimeDir, 0o700)
  } catch {
    // Windows 上 chmod 可能无效，不影响使用。
  }
  const home = join(scratch, 'home')
  const tarball = join(scratch, 'dsh-prompt-optimize.tgz')
  const env = { ...process.env, DSH_HOME: home, XDG_RUNTIME_DIR: runtimeDir }
  env.pnpm_config_pm_on_fail ??= 'ignore'
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE']) delete env[name]
  if (useMock) env.PO_MOCK_API_KEY = 'po-mock-key'
  const runPnpm = (args) => run(pnpm.command, [...pnpm.prefix, ...args], { cwd: repository, env, shell: pnpm.shell })

  let mock
  let host
  const cleanup = () => {
    if (host?.pid) killTree(host.pid)
    if (mock?.pid) killTree(mock.pid)
  }
  try {
    let mockPort
    let mockReplies
    if (useMock) {
      const mockLog = openSync(join(scratch, 'mock.log'), 'a')
      mock = spawn(
        process.execPath,
        [
          mockScript,
          '--port',
          '0',
          '--replies',
          replies,
          '--log',
          join(scratch, 'mock-requests.jsonl'),
          '--port-file',
          join(scratch, 'mock-port.json'),
        ],
        { cwd: repository, detached: true, stdio: ['ignore', mockLog, mockLog], windowsHide: true },
      )
      closeSync(mockLog)
      mock.unref()
      const portFile = join(scratch, 'mock-port.json')
      const info = await waitForValue(
        () => (existsSync(portFile) ? JSON.parse(readFileSync(portFile, 'utf8')) : undefined),
        Boolean,
        'mock LLM 端口',
        15000,
      )
      mockPort = info.port
      mockReplies = info.replies
    }
    if (!flags.has('--no-build')) {
      const built = await runPnpm(['build'])
      if (built.status !== 0) throw new Error(`构建失败：${redact(built.stderr || built.stdout).slice(-500)}`)
    }
    const packed = await runPnpm(['pack', '--out', tarball])
    if (packed.status !== 0 || !existsSync(tarball)) {
      throw new Error(`打包失败：${redact(packed.stderr || packed.stdout).slice(-500)}`)
    }
    const profile = `poaccept${Date.now().toString(36)}`
    const init = await run(
      process.execPath,
      [binPath, '--profile', profile, '--from-default-profile', 'web', '--dump-config'],
      { cwd: repository, env },
    )
    if (init.status !== 0) throw new Error(`创建临时 profile 失败：${redact(init.stderr).slice(-500)}`)
    const add = await run(process.execPath, [binPath, 'plugin', '--profile', profile, 'add', tarball, '--offline'], {
      cwd: repository,
      env,
    })
    if (add.status !== 0) throw new Error(`安装临时插件失败：${redact(add.stderr).slice(-500)}`)
    if (useMock) writeFileSync(join(home, 'profiles', profile, 'cordis.patch.yml'), mockPatch(mockPort), 'utf8')

    const logFile = join(scratch, 'host.log')
    const logFd = openSync(logFile, 'a')
    host = spawn(process.execPath, [binPath, '--profile', profile, '--host', bindHost, '--port', '0', '--no-open'], {
      cwd: repository,
      env,
      detached: true,
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
    })
    closeSync(logFd)
    host.unref()
    let log = ''
    let entry
    const deadline = Date.now() + 60000
    while (!entry && Date.now() < deadline) {
      log = readFileSync(logFile, 'utf8')
      entry = log.match(entryPattern)?.[1]
      if (!entry) await sleep(300)
    }
    if (!entry) throw new Error(`等待入口 URL 超时，日志：${redact(log).slice(-800)}`)
    const state = {
      pid: host.pid,
      mockPid: mock?.pid ?? null,
      mockPort: mockPort ?? null,
      mockReplies: mockReplies ?? null,
      profile,
      origin: new URL(entry).origin,
      bindHost,
      entry,
      scratch,
      repository,
      startedAt: new Date().toISOString(),
    }
    writeState(state)
    writeFileSync(join(scratch, 'entry.txt'), entry, { encoding: 'utf8', mode: 0o600 })
    console.log(`入口: ${entry}`)
    console.log(`监听: ${bindHost}（局域网内可直接打开上面的入口）`)
    console.log(`宿主 pid: ${host.pid} · profile: ${profile}`)
    console.log(`scratch: ${scratch}`)
    if (useMock) console.log(`mock LLM: http://127.0.0.1:${mockPort}/v1（pid ${mock.pid}，回复 ${mockReplies} 条）`)
    console.log('下一步: node scripts/manual-host.mjs status | smoke | stop')
  } catch (error) {
    cleanup()
    console.error(redact(error?.message ?? error))
    process.exitCode = 1
  }
}

function status() {
  const state = readState()
  if (!state) {
    console.log('没有人工验收宿主记录（先运行 node scripts/manual-host.mjs start）')
    process.exitCode = 1
    return
  }
  const hostAlive = alive(state.pid)
  console.log(`宿主: ${hostAlive ? '运行中' : '未运行'}（pid ${state.pid}）`)
  console.log(`入口: ${state.entry}`)
  console.log(`profile: ${state.profile}`)
  console.log(`scratch: ${state.scratch}`)
  if (state.mockPid) {
    console.log(
      `mock LLM: http://127.0.0.1:${state.mockPort}/v1（${alive(state.mockPid) ? '运行中' : '未运行'}，pid ${state.mockPid}，回复 ${state.mockReplies ?? '?'} 条）`,
    )
  }
  if (!hostAlive) process.exitCode = 1
}

async function stop() {
  const state = readState()
  if (!state) {
    console.log('没有人工验收宿主记录')
    return
  }
  if (alive(state.pid)) killTree(state.pid)
  if (state.mockPid && alive(state.mockPid)) killTree(state.mockPid)
  await sleep(500)
  rmSync(statePath, { force: true })
  console.log(`已停止人工验收宿主（pid ${state.pid}${state.mockPid ? `，mock pid ${state.mockPid}` : ''}）`)
  console.log(`现场保留在 ${state.scratch}（host.log / mock.log / mock-requests.jsonl）`)
}

// 对运行中的人工验收宿主做一次无头浏览器冒烟：加载入口、点开侧栏条目、确认工作台挂载、截图。
async function smoke(flags) {
  const state = readState()
  if (!state || !alive(state.pid)) {
    console.error('没有运行中的人工验收宿主；先运行 node scripts/manual-host.mjs start')
    process.exitCode = 1
    return
  }
  const shotFile = resolve(flags.value('--shot') ?? defaultShot)
  mkdirSync(dirname(shotFile), { recursive: true })
  const profileDir = mkdtempSync(join(tmpdir(), 'po-smoke-browser-'))
  const browser = spawn(
    browserPath(),
    [
      '--headless=new',
      ...sandboxArgs(),
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-extensions',
      '--disable-sync',
      '--metrics-recording-only',
      '--mute-audio',
      '--lang=zh-CN',
      '--window-size=1440,1000',
      `--user-data-dir=${profileDir}`,
      '--remote-debugging-port=0',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
  )
  let stderr = ''
  const socketUrl = await new Promise((resolveSocket, rejectSocket) => {
    const timer = setTimeout(() => rejectSocket(new Error('等待浏览器调试端口超时')), 20000)
    browser.stderr.on('data', (chunk) => {
      stderr += chunk
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (match) {
        clearTimeout(timer)
        resolveSocket(match[1])
      }
    })
    browser.once('exit', () => rejectSocket(new Error('浏览器提前退出')))
  })
  const port = new URL(socketUrl).port
  const target = await waitForValue(
    async () => {
      try {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
        return targets.find((item) => item.type === 'page' && item.webSocketDebuggerUrl)
      } catch {
        return undefined
      }
    },
    Boolean,
    '页面 target',
  )
  const cdp = new Cdp()
  await cdp.connect(target.webSocketDebuggerUrl)
  const consoleEvents = []
  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type === 'error' || params.type === 'warning') {
      consoleEvents.push({ type: params.type, text: params.args.map((a) => a.value ?? a.description ?? '').join(' ') })
    }
  })
  cdp.on('Runtime.exceptionThrown', (params) => {
    consoleEvents.push({
      type: 'exception',
      text: params.exceptionDetails.exception?.description ?? params.exceptionDetails.text,
    })
  })
  await Promise.all([cdp.send('Page.enable'), cdp.send('Runtime.enable'), cdp.send('Log.enable')])
  const evaluate = async (expression) => {
    const response = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (response.exceptionDetails) {
      throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text)
    }
    return response.result.value
  }

  let ok = false
  try {
    await cdp.send('Page.navigate', { url: state.entry })
    await waitForValue(
      () => evaluate('document.readyState'),
      (value) => value === 'complete',
      '页面加载',
    )
    // 宿主首次运行会弹「预览版说明」；先自动关闭，避免遮罩拦截真实指针点击。
    await dismissHostOverlays(evaluate)
    const sidebar = await waitForValue(() => evaluate(sidebarEntryExpression()), Boolean, '侧栏条目')
    await evaluate(sidebarEntryExpression({ click: true }))
    const main = await waitForValue(
      () =>
        evaluate(`(() => {
          const root = document.querySelector('.po-root')
          if (!root) return null
          return { text: (root.innerText || '').slice(0, 160), wb: Boolean(document.querySelector('.po-wb-grid')), wbRight: Boolean(document.querySelector('.po-wb-right')) }
        })()`),
      Boolean,
      '工作台主面板',
    )
    await sleep(1500)
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(shotFile, Buffer.from(shot.data, 'base64'))
    console.log(
      JSON.stringify({ ok: true, sidebar: sidebar?.label ?? sidebar, main, shot: shotFile, consoleEvents }, null, 2),
    )
    ok = consoleEvents.every((event) => event.type !== 'error' && event.type !== 'exception')
    if (!ok) console.error('冒烟发现控制台错误或未捕获异常，详见 consoleEvents')
  } catch (error) {
    console.error('SMOKE FAILED:', error?.message ?? error)
    console.error('consoleEvents:', JSON.stringify(consoleEvents.slice(-8), null, 2))
  } finally {
    try {
      await cdp.send('Browser.close')
    } catch {
      // 浏览器可能已经退出。
    }
    cdp.close()
    await sleep(500)
    try {
      browser.kill()
    } catch {
      // 进程可能已经退出。
    }
    try {
      rmSync(profileDir, { recursive: true, force: true })
    } catch {
      // 临时浏览器目录删不掉不影响结果。
    }
  }
  process.exitCode = ok ? 0 : 1
}

const [command, ...rest] = process.argv.slice(2)
const flags = parseFlags(rest)
if (command === 'start') await start(flags)
else if (command === 'status') status()
else if (command === 'stop') await stop()
else if (command === 'smoke') await smoke(flags)
else {
  console.error(
    '用法: node scripts/manual-host.mjs <start [--mock] [--replies <file>] [--no-build] [--host <lan-ip>] | status | stop | smoke [--shot <file>]>',
  )
  process.exitCode = 1
}
