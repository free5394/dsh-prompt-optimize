/**
 * 用真实 DSH 安装、临时 DSH_HOME 与打包后的 tarball 启动独立 Web profile，
 * 通过本机 Chromium 浏览器检查插件槽位、控制台与最小客户端依赖。
 * 不读取用户 profile、Cookie 或密钥；证据中的入口 URL 会移除 token。
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findExternalSpecifiers } from './lib/host-deps.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const installed = process.env.DSH_PACKAGE_PATH ? resolve(process.env.DSH_PACKAGE_PATH) : undefined
if (!installed || !existsSync(join(installed, 'package.json'))) {
  throw new Error('请将 DSH_PACKAGE_PATH 指向已安装的 @deepseek-ai/dsh 目录')
}
const outIndex = process.argv.indexOf('--out')
const outPath = resolve(repository, outIndex > -1 ? process.argv[outIndex + 1] : 'docs/evidence/host-mount-web.json')
function resolvePnpm() {
  const script = process.env.npm_execpath
  if (script && existsSync(script) && /\.[cm]?js$/.test(script)) {
    return { command: process.execPath, prefix: [script] }
  }
  const names = process.platform === 'win32' ? ['pnpm.exe'] : ['pnpm']
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    if (!directory) continue
    const bundled = join(directory, 'node_modules', 'pnpm')
    if (process.platform === 'win32' && existsSync(join(bundled, 'pnpm.exe'))) {
      return { command: join(bundled, 'pnpm.exe'), prefix: [] }
    }
    if (existsSync(join(bundled, 'bin', 'pnpm.mjs'))) {
      return { command: process.execPath, prefix: [join(bundled, 'bin', 'pnpm.mjs')] }
    }
    for (const name of names) {
      const candidate = join(directory, name)
      if (existsSync(candidate)) return { command: candidate, prefix: [] }
    }
  }
  throw new Error('未找到 pnpm 可执行文件；请先安装 packageManager 指定的 pnpm')
}
const pnpm = resolvePnpm()
const runPnpm = (args, options) => run(pnpm.command, [...pnpm.prefix, ...args], options)
const dshBin = join(installed, 'lib', 'bin.js')
const dshPackage = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'))
const artifactRoot = join(repository, 'dist')

const redact = (value) =>
  String(value)
    .replace(/([?&]token=)[^\s&]+/g, '$1[redacted]')
    .replace(/Bearer\s+\S+/g, 'Bearer [redacted]')
const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
const sha256 = (value) => createHash('sha256').update(value).digest('hex')

function run(command, args, options = {}) {
  return new Promise((resolveRun) => {
    const child = spawn(command, args, {
      cwd: repository,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout = (stdout + chunk).slice(-20000)))
    child.stderr.on('data', (chunk) => (stderr = (stderr + chunk).slice(-20000)))
    child.on('error', (error) => resolveRun({ status: -1, stdout, stderr: error.message }))
    child.on('close', (status) => resolveRun({ status: status ?? -1, stdout, stderr }))
  })
}

function browserPath() {
  if (process.env.DSH_VERIFY_BROWSER) return resolve(process.env.DSH_VERIFY_BROWSER)
  const candidates =
    process.platform === 'win32'
      ? [
          join(process.env['ProgramFiles(x86)'] ?? '', 'Microsoft/Edge/Application/msedge.exe'),
          join(process.env.ProgramFiles ?? '', 'Microsoft/Edge/Application/msedge.exe'),
          join(process.env.ProgramFiles ?? '', 'Google/Chrome/Application/chrome.exe'),
          join(process.env['ProgramFiles(x86)'] ?? '', 'Google/Chrome/Application/chrome.exe'),
        ]
      : process.platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          ]
        : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge']
  const found = candidates.find((candidate) => candidate && existsSync(candidate))
  if (!found) throw new Error('未找到 Chromium 浏览器；请用 DSH_VERIFY_BROWSER 指定可执行文件')
  return found
}

class Cdp {
  #next = 1
  #pending = new Map()
  #listeners = new Map()
  #socket

  async connect(url) {
    this.#socket = new WebSocket(url)
    await new Promise((resolveOpen, rejectOpen) => {
      this.#socket.addEventListener('open', resolveOpen, { once: true })
      this.#socket.addEventListener('error', () => rejectOpen(new Error('CDP WebSocket 连接失败')), { once: true })
    })
    this.#socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data))
      if (message.id) {
        const pending = this.#pending.get(message.id)
        this.#pending.delete(message.id)
        if (message.error) pending?.reject(new Error(`CDP ${pending.method}: ${message.error.message}`))
        else pending?.resolve(message.result)
        return
      }
      for (const listener of this.#listeners.get(message.method) ?? []) listener(message.params)
    })
    this.#socket.addEventListener('close', () => {
      for (const pending of this.#pending.values()) pending.reject(new Error('CDP 连接已关闭'))
      this.#pending.clear()
    })
  }

  on(method, listener) {
    this.#listeners.set(method, [...(this.#listeners.get(method) ?? []), listener])
  }

  send(method, params = {}) {
    const id = this.#next++
    if (!this.#socket || this.#socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP ${method}: 连接未就绪`))
    }
    return new Promise((resolveSend, rejectSend) => {
      this.#pending.set(id, { resolve: resolveSend, reject: rejectSend, method })
      this.#socket.send(JSON.stringify({ id, method, params }))
    })
  }

  close() {
    this.#socket?.close()
  }
}

async function waitForValue(read, accept, label, timeout = 30000) {
  const deadline = Date.now() + timeout
  let value
  while (Date.now() < deadline) {
    value = await read()
    if (accept(value)) return value
    await sleep(200)
  }
  throw new Error(`等待超时：${label}；最后状态 ${JSON.stringify(value).slice(0, 500)}`)
}

async function stop(child) {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    child.kill('SIGTERM')
  }
  await Promise.race([new Promise((resolveExit) => child.once('exit', resolveExit)), sleep(3000)])
}

const scratch = await mkdtemp(join(tmpdir(), 'po-host-'))
const home = join(scratch, 'home')
const tarball = join(scratch, 'dsh-prompt-optimize.tgz')
const browserProfile = join(scratch, 'browser')
const env = { ...process.env, DSH_HOME: home }
for (const name of ['GIT_DIR', 'GIT_WORK_TREE']) delete env[name]
let server
let browser
let cdp
let exitCode = 0
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  hostVersion: dshPackage.version,
  nodeVersion: process.version,
  commit: null,
  worktreeDirty: null,
  runtime: 'Web（独立临时 DSH_HOME + 打包产物）',
  testedDesktop: false,
  desktopReason: '当前环境未安装 Desktop 宿主；此脚本只验证标准 Web profile，不把 Web 结果当作 Desktop 实测。',
  install: {},
  artifact: {},
  checks: {},
  console: {},
  server: {},
  cleanup: 'pending',
}

try {
  const [commit, status] = await Promise.all([run('git', ['rev-parse', 'HEAD']), run('git', ['status', '--porcelain'])])
  report.commit = commit.status === 0 ? commit.stdout.trim() : null
  report.worktreeDirty = status.status === 0 ? status.stdout.trim().length > 0 : null

  const build = await runPnpm(['build'])
  if (build.status !== 0) throw new Error(`构建失败：${redact(build.stderr || build.stdout).slice(-500)}`)
  const [serverBundle, clientBundle, manifestText] = await Promise.all([
    readFile(join(artifactRoot, 'index.js')),
    readFile(join(artifactRoot, 'client.js')),
    readFile(join(repository, 'package.json'), 'utf8'),
  ])
  const manifest = JSON.parse(manifestText)
  const externalImports = findExternalSpecifiers(clientBundle.toString('utf8'))
  report.artifact = {
    bytes: { server: serverBundle.byteLength, client: clientBundle.byteLength },
    totalBytes: serverBundle.byteLength + clientBundle.byteLength,
    sha256: { server: sha256(serverBundle), client: sha256(clientBundle) },
    clientExternalImports: externalImports,
    clientInject: manifest.dsh.client.inject,
    productionDependencies: Object.keys(manifest.dependencies ?? {}).length,
  }

  const packed = await runPnpm(['pack', '--out', tarball])
  if (packed.status !== 0 || !existsSync(tarball)) {
    throw new Error(`打包失败：${redact(packed.stderr || packed.stdout).slice(-500)}`)
  }
  const profile = `po-verify-${Date.now().toString(36)}`
  const init = await run(
    process.execPath,
    [dshBin, '--profile', profile, '--from-default-profile', 'web', '--dump-config'],
    {
      env,
    },
  )
  if (init.status !== 0) throw new Error(`创建临时 profile 失败：${redact(init.stderr).slice(-500)}`)
  const add = await run(process.execPath, [dshBin, 'plugin', '--profile', profile, 'add', tarball, '--offline'], {
    env,
  })
  if (add.status !== 0) throw new Error(`安装临时插件失败：${redact(add.stderr).slice(-500)}`)
  const profilePackage = JSON.parse(await readFile(join(home, 'profiles', profile, 'package.json'), 'utf8'))
  report.install = {
    source: 'pnpm pack tarball',
    defaultProfile: 'web',
    dependencySpec: 'file:<scratch>/dsh-prompt-optimize.tgz',
    installedFromTarball:
      profilePackage.dependencies['@free5394/dsh-prompt-optimize']?.includes('dsh-prompt-optimize.tgz'),
    bundles: profilePackage.dsh.profile.bundles,
  }

  let serverStdout = ''
  let serverStderr = ''
  server = spawn(process.execPath, [dshBin, '--profile', profile, '--port', '0', '--no-open'], {
    cwd: repository,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  server.stdout.on('data', (chunk) => (serverStdout = (serverStdout + chunk).slice(-30000)))
  server.stderr.on('data', (chunk) => (serverStderr = (serverStderr + chunk).slice(-30000)))
  let entry
  const deadline = Date.now() + 45000
  while (!entry && Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`临时宿主提前退出：${redact(serverStderr || serverStdout).slice(-500)}`)
    }
    entry = serverStdout.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)/)?.[1]
    if (!entry) await sleep(150)
  }
  if (!entry) throw new Error('等待临时宿主入口 URL 超时')
  const origin = new URL(entry).origin

  const executable = browserPath()
  browser = spawn(
    executable,
    [
      '--headless=new',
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
      '--window-size=1280,900',
      `--user-data-dir=${browserProfile}`,
      '--remote-debugging-port=0',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
  )
  let browserStderr = ''
  const browserSocket = await new Promise((resolveSocket, rejectSocket) => {
    const timer = setTimeout(() => rejectSocket(new Error('等待浏览器调试端口超时')), 20000)
    browser.stderr.on('data', (chunk) => {
      browserStderr = (browserStderr + chunk).slice(-20000)
      const match = browserStderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (match) {
        clearTimeout(timer)
        resolveSocket(match[1])
      }
    })
    browser.once('exit', () => {
      clearTimeout(timer)
      rejectSocket(new Error('浏览器提前退出'))
    })
  })
  const debugPort = new URL(browserSocket).port
  const target = await waitForValue(
    async () => {
      try {
        const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
        return targets.find((item) => item.type === 'page' && item.webSocketDebuggerUrl)
      } catch {
        return undefined
      }
    },
    Boolean,
    '浏览器页面 target',
  )
  cdp = new Cdp()
  await cdp.connect(target.webSocketDebuggerUrl)
  const consoleEvents = []
  cdp.on('Runtime.consoleAPICalled', (params) => {
    consoleEvents.push({
      kind: 'console',
      type: params.type,
      text: params.args.map((arg) => arg.value ?? arg.description ?? arg.type ?? '').join(' '),
    })
  })
  cdp.on('Runtime.exceptionThrown', (params) => {
    const details = params.exceptionDetails
    consoleEvents.push({ kind: 'exception', type: 'error', text: details.exception?.description ?? details.text })
  })
  cdp.on('Log.entryAdded', (params) => {
    consoleEvents.push({ kind: 'log', type: params.entry.level, text: params.entry.text })
  })
  await Promise.all([cdp.send('Page.enable'), cdp.send('Runtime.enable'), cdp.send('Log.enable')])
  const evaluate = async (expression) => {
    const response = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (response.exceptionDetails) {
      throw new Error(
        `页面求值失败：${response.exceptionDetails.exception?.description ?? response.exceptionDetails.text}`,
      )
    }
    return response.result.value
  }

  await cdp.send('Page.navigate', { url: entry })
  await waitForValue(
    () => evaluate('document.readyState'),
    (value) => value === 'complete',
    '真实宿主页面加载',
  )
  const sidebarExpression = `(() => {
    const wanted = '提示词工坊'
    const norm = (value) => (value ?? '').replace(/\\s+/g, ' ').trim()
    const matches = [...document.querySelectorAll('button, a, [role="button"], [role="tab"]')].filter((element) =>
      [norm(element.textContent), norm(element.getAttribute('aria-label')), norm(element.getAttribute('title'))].some((text) => text.includes(wanted)))
    const hit = matches[0]
    return {
      found: Boolean(hit),
      text: hit ? norm(hit.textContent) : null,
      tag: hit?.tagName ?? null,
      ariaCurrent: hit?.getAttribute('aria-current') ?? null,
      matches: matches.length,
    }
  })()`
  const sidebar = await waitForValue(
    () => evaluate(sidebarExpression),
    (value) => value.found,
    'sidebar.panellist 入口出现',
  )
  await evaluate(`(() => {
    const label = '提示词工坊'
    const normalize = (value) => (value ?? '').replace(/\\s+/g, ' ').trim()
    const hit = [...document.querySelectorAll('button, a, [role="button"], [role="tab"]')].find((element) =>
      [normalize(element.textContent), normalize(element.getAttribute('aria-label')), normalize(element.getAttribute('title'))]
        .some((text) => text.includes(label)))
    if (!hit) throw new Error('侧栏入口未找到')
    hit.click()
  })()`)
  const main = await waitForValue(
    () =>
      evaluate(`(() => {
        const root = document.querySelector('.po-root')
        return {
          found: Boolean(root),
          heading: root?.querySelector('h1')?.textContent?.trim() ?? null,
          workspaceTitle: root?.querySelector('.po-wordmark')?.textContent?.trim() ?? null,
          privacyNote: root?.querySelector('.po-note')?.textContent?.trim() ?? null,
        }
      })()`),
    (value) => value.found,
    'main 面板挂载',
  )
  await sleep(600)
  const runtime = await evaluate(`({
    language: document.documentElement.lang,
    title: document.title,
    transportGlobal: typeof globalThis.__DSH_TRANSPORT__,
    promptResources: performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .filter((name) => /prompt-optimize|promptOptimize|free5394/i.test(name))
      .map((name) => new URL(name).pathname),
    moduleLoaderKeys: Object.keys(globalThis.__ModuleLoader__ ?? {}).sort(),
  })`)
  const sidebarAfter = await evaluate(sidebarExpression)

  const consoleText = consoleEvents.map((event) => event.text).join('\n')
  const serverText = `${serverStdout}\n${serverStderr}`
  const crashPattern = /slot entry crashed/i
  const versionPattern = /incompatible-version/i
  report.checks = {
    isolatedProfileLoadedPackedPlugin:
      report.install.installedFromTarball && report.install.bundles.includes('@free5394/dsh-prompt-optimize'),
    sidebarPanelEntryMounted: sidebar.found && sidebarAfter.found,
    mainPanelMountedAfterSidebarClick: main.found,
    zeroSlotEntryCrashed: !crashPattern.test(consoleText) && !crashPattern.test(serverText),
    zeroIncompatibleVersion: !versionPattern.test(consoleText) && !versionPattern.test(serverText),
    clientUsesOnlyReactExternal: externalImports.length === 1 && externalImports[0] === 'react',
  }
  report.slots = { sidebar, sidebarAfterClick: sidebarAfter, main }
  report.runtimeFacts = runtime
  report.console = {
    totalEvents: consoleEvents.length,
    errorEvents: consoleEvents.filter((event) => event.type === 'error' || event.kind === 'exception').length,
    slotEntryCrashed: consoleEvents.filter((event) => crashPattern.test(event.text)).length,
    incompatibleVersion: consoleEvents.filter((event) => versionPattern.test(event.text)).length,
    errors: consoleEvents
      .filter((event) => event.type === 'error' || event.kind === 'exception')
      .slice(0, 20)
      .map((event) => ({ kind: event.kind, type: event.type, text: redact(event.text).slice(0, 1000) })),
  }
  report.server = {
    origin,
    slotEntryCrashed: (serverText.match(crashPattern) ?? []).length,
    incompatibleVersion: (serverText.match(versionPattern) ?? []).length,
    stderrLines: serverStderr.split(/\r?\n/).filter(Boolean).length,
  }
  for (const [name, passed] of Object.entries(report.checks)) {
    if (!passed) {
      report.failedChecks = [...(report.failedChecks ?? []), name]
      exitCode = 1
    }
  }
} catch (error) {
  report.error = redact(error.message)
  if (process.env.PO_VERIFY_DEBUG) console.error(error)
  exitCode = 1
} finally {
  try {
    try {
      await cdp?.send('Browser.close')
    } catch {
      // 浏览器可能已退出。
    }
    cdp?.close()
    await stop(browser)
    await stop(server)
    await rm(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 })
    report.cleanup = existsSync(scratch) ? 'failed: scratch remains' : 'processes stopped + scratch removed'
  } catch (error) {
    report.cleanup = `failed: ${error.name}`
    exitCode = 1
  }
  await mkdir(dirname(outPath), { recursive: true })
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`)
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
process.exitCode = exitCode
