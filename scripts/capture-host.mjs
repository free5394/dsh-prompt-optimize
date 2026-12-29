/**
 * 真实宿主截图脚本：在独立临时 DSH_HOME 中安装打包产物，
 * 打开提示词工坊工作台，按亮/暗与 1280/390 视口截取空态截图到 docs/evidence/。
 * 需要 DSH_PACKAGE_PATH 指向已安装的 @deepseek-ai/dsh 目录。
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { browserPath, sandboxArgs } from './lib/chromium.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const installed = resolve(process.env.DSH_PACKAGE_PATH ?? '')
if (!existsSync(join(installed, 'package.json'))) throw new Error('缺少 DSH_PACKAGE_PATH')
const dshBin = join(installed, 'lib', 'bin.js')
const browserExecutable = browserPath()
const outDir = join(repository, 'docs', 'evidence')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function resolvePnpm() {
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    if (!directory) continue
    const candidate = join(directory, 'pnpm')
    if (existsSync(candidate)) return candidate
  }
  throw new Error('未找到 pnpm')
}
const pnpm = resolvePnpm()

function run(command, args, env = process.env) {
  return new Promise((resolveRun) => {
    const child = spawn(command, args, { cwd: repository, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout = (stdout + chunk).slice(-20000)))
    child.stderr.on('data', (chunk) => (stderr = (stderr + chunk).slice(-20000)))
    child.on('close', (status) => resolveRun({ status: status ?? -1, stdout, stderr }))
  })
}

async function stop(child) {
  if (!child || child.exitCode !== null) return
  child.kill('SIGTERM')
  await Promise.race([new Promise((r) => child.once('exit', r)), sleep(3000)])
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
      this.#socket.addEventListener('error', () => rejectOpen(new Error('CDP 连接失败')), { once: true })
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
    if (!this.#socket || this.#socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('CDP 未就绪'))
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
  throw new Error(`等待超时：${label}；最后状态 ${JSON.stringify(value).slice(0, 400)}`)
}

const scratch = await mkdtemp(join(tmpdir(), 'po-shot-'))
const home = join(scratch, 'home')
const tarball = join(scratch, 'dsh-prompt-optimize.tgz')
const browserProfile = join(scratch, 'browser')
const runtimeDir = join(scratch, 'runtime')
await mkdir(runtimeDir, { recursive: true })
await chmod(runtimeDir, 0o700)
process.env.XDG_RUNTIME_DIR = runtimeDir
process.env.npm_config_manage_package_manager_versions ??= 'false'
const env = { ...process.env, DSH_HOME: home }
for (const name of ['GIT_DIR', 'GIT_WORK_TREE']) delete env[name]
let server
let browser
let cdp
let exitCode = 0

try {
  const packed = await run(pnpm, ['pack', '--out', tarball], env)
  if (packed.status !== 0 || !existsSync(tarball)) throw new Error(`打包失败：${packed.stderr.slice(-400)}`)
  const profile = `po-shot-${Date.now().toString(36)}`
  const init = await run(
    process.execPath,
    [dshBin, '--profile', profile, '--from-default-profile', 'web', '--dump-config'],
    env,
  )
  if (init.status !== 0) throw new Error(`创建临时 profile 失败：${init.stderr.slice(-400)}`)
  const add = await run(process.execPath, [dshBin, 'plugin', '--profile', profile, 'add', tarball, '--offline'], env)
  if (add.status !== 0) throw new Error(`安装临时插件失败：${add.stderr.slice(-400)}`)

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
    if (server.exitCode !== null) throw new Error(`宿主提前退出：${(serverStderr || serverStdout).slice(-400)}`)
    entry = serverStdout.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)/)?.[1]
    if (!entry) await sleep(150)
  }
  if (!entry) throw new Error('等待入口 URL 超时')

  browser = spawn(
    browserExecutable,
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
    '页面 target',
  )
  cdp = new Cdp()
  await cdp.connect(target.webSocketDebuggerUrl)
  await Promise.all([cdp.send('Page.enable'), cdp.send('Runtime.enable')])
  const evaluate = async (expression) => {
    const response = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (response.exceptionDetails) throw new Error(`页面求值失败：${response.exceptionDetails.text}`)
    return response.result.value
  }
  const clickSidebar = `(() => {
    const wanted = '提示词工坊'
    const norm = (value) => (value ?? '').replace(/\\s+/g, ' ').trim()
    const hit = [...document.querySelectorAll('button, a, [role="button"], [role="tab"]')].find((element) =>
      [norm(element.textContent), norm(element.getAttribute('aria-label')), norm(element.getAttribute('title'))].some((text) => text.includes(wanted)))
    if (!hit) return false
    hit.click()
    return true
  })()`

  await cdp.send('Page.navigate', { url: entry })
  await waitForValue(
    () => evaluate('document.readyState'),
    (value) => value === 'complete',
    '页面加载',
  )
  await waitForValue(() => evaluate(clickSidebar), Boolean, '侧栏入口出现')
  await waitForValue(() => evaluate(`Boolean(document.querySelector('.po-root'))`), Boolean, '工作台挂载')
  await sleep(700)
  // 关闭宿主首次运行的「预览版说明」「开始使用」等弹窗并等待工作区 Toast 自动消失，避免遮挡工作台。
  const dismissModals = `(() => {
    const norm = (value) => (value ?? '').replace(/\\s+/g, ' ').trim()
    const clickButton = (predicate) => {
      const hit = [...document.querySelectorAll('button, [role="button"]')].find(predicate)
      if (!hit) return false
      hit.click()
      return true
    }
    let clicked = false
    for (let i = 0; i < 6; i++) {
      const dialogs = [...document.querySelectorAll('[role="dialog"], dialog')]
      if (!dialogs.length) break
      if (clickButton((element) => norm(element.textContent) === '继续')) { clicked = true; continue }
      const close = dialogs.flatMap((dialog) => [...dialog.querySelectorAll('button')]).find((button) => {
        const label = button.getAttribute('aria-label') ?? ''
        const text = norm(button.textContent)
        return label.includes('关闭') || label.toLowerCase().includes('close') || text === '×' || text === '✕' || text === 'Close'
      })
      if (close) { close.click(); clicked = true; continue }
      break
    }
    return clicked
  })()`
  for (let round = 0; round < 4; round++) {
    await evaluate(dismissModals)
    await sleep(700)
  }
  const toastDeadline = Date.now() + 6000
  while (Date.now() < toastDeadline) {
    const toastVisible = await evaluate(`document.body.innerText.includes('无法创建默认工作区')`)
    if (!toastVisible) break
    await sleep(300)
  }
  await sleep(300)

  const shots = [
    { name: 'workbench-light-1280.png', width: 1280, height: 900, dark: false },
    { name: 'workbench-dark-1280.png', width: 1280, height: 900, dark: true },
    { name: 'workbench-light-390.png', width: 390, height: 844, dark: false },
    { name: 'workbench-dark-390.png', width: 390, height: 844, dark: true },
  ]
  for (const shot of shots) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: shot.width,
      height: shot.height,
      deviceScaleFactor: 1,
      mobile: shot.width < 600,
    })
    await evaluate(
      shot.dark
        ? `document.body.setAttribute('data-ds-dark-theme', '')`
        : `document.body.removeAttribute('data-ds-dark-theme')`,
    )
    await sleep(350)
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    await writeFile(join(outDir, shot.name), Buffer.from(data, 'base64'))
    await chmod(join(outDir, shot.name), 0o644)
    console.log(`saved ${shot.name}`)
  }
} catch (error) {
  console.error(error.message)
  exitCode = 1
} finally {
  try {
    await cdp?.send('Browser.close')
  } catch {}
  cdp?.close()
  await stop(browser)
  await stop(server)
  await rm(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 })
  process.exit(exitCode)
}
