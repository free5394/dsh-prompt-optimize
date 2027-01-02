/**
 * 隔离真实 DSH Web 宿主与无头 Chromium 的共享会话工具。
 * 供 verify-host.mjs 与 capture-host.mjs 复用，统一凭据脱敏、跨平台 pnpm 与进程树清理。
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { browserPath, sandboxArgs } from './chromium.mjs'

export const redact = (value) =>
  String(value)
    .replace(/([?&]token=)[^\s&]+/g, '$1[redacted]')
    .replace(/Bearer\s+\S+/g, 'Bearer [redacted]')

export const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

/** 拼接并脱敏宿主日志尾部；用于启动超时与失败诊断，避免把令牌或长日志整段输出。 */
export function serverLogTail(stderr = '', stdout = '', maxChars = 1200) {
  const text = `${stderr ?? ''}\n${stdout ?? ''}`.trim()
  return text ? redact(text).slice(-maxChars) : ''
}

/** 执行可能瞬时失败的启动操作；失败时调用 onRetry 清理现场并重试，最终失败保留尝试次数。 */
export async function retryStart(operation, { attempts = 2, label = '启动', onRetry } = {}) {
  const total = Math.max(1, Math.floor(attempts))
  let lastError
  for (let attempt = 1; attempt <= total; attempt += 1) {
    try {
      return await operation(attempt)
    } catch (error) {
      lastError = error
      if (attempt < total) await onRetry?.({ attempt, total, error })
    }
  }
  const base = lastError instanceof Error ? lastError.message : String(lastError)
  throw new Error(`${label}失败（已尝试 ${total} 次）：${redact(base)}`, { cause: lastError })
}

function readCommandText(command, args, env) {
  try {
    const result = spawnSync(command, args, {
      encoding: 'utf8',
      env,
      timeout: 5000,
      shell: process.platform === 'win32',
    })
    return result.status === 0 ? String(result.stdout ?? '').trim() : ''
  } catch {
    return ''
  }
}

/** 列出可能安装全局 @deepseek-ai/dsh 的根目录：npm/pnpm 全局根与当前 Node 安装前缀。 */
export function dshGlobalRootCandidates(env = process.env) {
  const roots = new Set()
  const npmRoot = readCommandText(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['root', '-g'], env)
  if (npmRoot) roots.add(npmRoot)
  try {
    const pnpm = resolvePnpm(env)
    const pnpmRoot = readCommandText(pnpm.command, [...pnpm.prefix, 'root', '-g'], env)
    if (pnpmRoot) roots.add(pnpmRoot)
  } catch {
    // pnpm 不可用时只使用 npm 与 Node 前缀。
  }
  roots.add(resolve(dirname(process.execPath), '..', 'lib', 'node_modules'))
  return [...roots]
}

/**
 * 解析 @deepseek-ai/dsh 安装根目录：优先 DSH_PACKAGE_PATH，缺省自动搜索 npm/pnpm 全局根。
 * 先判空再校验 package.json 与 lib/bin.js 均存在，避免空环境变量解析到当前目录。
 */
export function requireDshPackagePath(env = process.env, { autoDetect = true, searchRoots = [] } = {}) {
  const raw = env.DSH_PACKAGE_PATH?.trim()
  const roots = autoDetect ? [...searchRoots, ...dshGlobalRootCandidates(env)] : searchRoots
  const candidates = raw ? [resolve(raw)] : roots.map((root) => resolve(root, '@deepseek-ai', 'dsh'))
  if (candidates.length === 0) {
    throw new Error(
      '缺少 DSH_PACKAGE_PATH；请将其指向已安装的 @deepseek-ai/dsh 目录，例如：\n' +
        '  export DSH_PACKAGE_PATH=$(npm root -g)/@deepseek-ai/dsh\n' +
        '然后重新运行刚才的命令。',
    )
  }
  let installed = ''
  let pkgPath = ''
  let binPath = ''
  for (const candidate of candidates) {
    const nextPkgPath = join(candidate, 'package.json')
    const nextBinPath = join(candidate, 'lib', 'bin.js')
    if (existsSync(nextPkgPath) && existsSync(nextBinPath)) {
      installed = candidate
      pkgPath = nextPkgPath
      binPath = nextBinPath
      break
    }
  }
  if (installed) return { installed, binPath, pkgPath }
  if (raw) {
    throw new Error(
      `DSH_PACKAGE_PATH 无效（缺少 package.json 或 lib/bin.js）：${resolve(raw)}\n` +
        '  请确认指向 @deepseek-ai/dsh 安装根目录。',
    )
  }
  throw new Error(
    '缺少 DSH_PACKAGE_PATH，且未能在 npm/pnpm 全局根中找到 @deepseek-ai/dsh；请显式指定，例如：\n' +
      `  export DSH_PACKAGE_PATH=$(npm root -g)/@deepseek-ai/dsh\n` +
      `  已尝试：${candidates.join('、')}`,
  )
}

/** 关闭宿主首次运行的「预览版说明」等弹窗；返回是否确有弹窗被关闭。 */
export async function dismissHostOverlays(evaluate, { maxRounds = 6, requireClear = false } = {}) {
  const visibleModals = () =>
    evaluate(
      `[...document.querySelectorAll('[role="dialog"][aria-modal="true"], dialog[open], [class*="_dialog"]')].filter((el) => { if (el.closest('.po-root')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }).length`,
    )
  let clicked = false
  for (let round = 0; round < maxRounds; round += 1) {
    if ((await visibleModals()) === 0) return clicked
    const didClick = await evaluate(dismissHostOverlaysExpression)
    if (!didClick) break
    clicked = true
    await sleep(300)
  }
  const remaining = await visibleModals()
  if (remaining > 0 && requireClear) {
    throw new Error(`宿主首启弹窗未能关闭（剩余 ${remaining} 个）`)
  }
  return clicked
}

/** 在页面内点击「继续」或弹窗关闭按钮；返回是否点击成功。 */
export const dismissHostOverlaysExpression = `(() => {
  const norm = (value) => (value ?? '').replace(/\\s+/g, ' ').trim()
  const isOurs = (el) => Boolean(el.closest('.po-root'))
  const clickIn = (roots, predicate) => {
    for (const root of roots) {
      const hit = [...root.querySelectorAll('button, [role="button"]')].find(predicate)
      if (hit) { hit.click(); return true }
    }
    return false
  }
  const isContinue = (el) => norm(el.textContent) === '继续'
  const isClose = (button) => {
    const label = button.getAttribute('aria-label') ?? ''
    const text = norm(button.textContent)
    return label.includes('关闭') || label.toLowerCase().includes('close') || text === '×' || text === '✕' || text === 'Close' || /^(知道了|我知道了|关闭|以后再说)$/.test(text)
  }
  let clicked = false
  for (let i = 0; i < 6; i++) {
    const dialogs = [...document.querySelectorAll('[role="dialog"], dialog, [class*="_dialog"]')].filter((el) => !isOurs(el))
    if (!dialogs.length) break
    if (clickIn(dialogs, isContinue)) { clicked = true; continue }
    if (clickIn(dialogs, isClose)) { clicked = true; continue }
    break
  }
  return clicked
})()`

export const HOST_COMPOSER_SELECTOR = '[data-composer-input]'
export const HOST_SESSION_ITEM_SELECTOR = '[role="treeitem"][data-row-key^="session:"]'

/**
 * 在隔离 profile 的 storages/workspace.json 预置一个工作区，避免首启自动创建工作区失败提示。
 */
export async function seedWorkspace(
  home,
  { path, title = 'testws', workspaceId = '11111111-1111-4111-8111-111111111111', now = new Date().toISOString() } = {},
) {
  const storages = join(home, 'storages')
  await mkdir(storages, { recursive: true })
  await writeFile(
    join(storages, 'workspace.json'),
    JSON.stringify({
      unit: { name: 'workspace', version: 2 },
      global: { initialized: true, workspaceIds: [workspaceId], archivedSessionIds: [] },
      tables: {
        workspaces: {
          [workspaceId]: { path, title, sessionIds: [], createdAt: now, updatedAt: now },
        },
      },
    }),
  )
  return workspaceId
}

/** 发送一次按键（支持修饰键，如 Ctrl+A 的 modifiers=2）。 */
export async function pressKey(session, { key, code = key, windowsVirtualKeyCode, modifiers = 0 }) {
  const base = { key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode, modifiers }
  await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base })
  await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
}

/** 在视口坐标处发送真实鼠标点击。 */
export async function clickAt(session, x, y) {
  await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  await session.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}

/**
 * 等待定位表达式返回的元素位于最顶层（未被宿主弹窗遮挡）后发送真实鼠标点击。
 * locateExpression 是返回 Element|null 的页面内表达式；被遮挡时自动尝试关闭宿主弹窗并重试。
 */
export async function clickByPoint(
  session,
  locateExpression,
  { label = '目标元素', attempts = 10, settleMs = 200 } = {},
) {
  let last = null
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const point = await session.evaluate(`(() => {
      const el = (${locateExpression})
      if (!el) return { ok: false, reason: 'missing' }
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return { ok: false, reason: 'hidden' }
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      const top = document.elementFromPoint(x, y)
      const hit = Boolean(top) && (top === el || el.contains(top))
      const topName = top
        ? top.tagName + '.' + (typeof top.className === 'string' ? top.className : (top.className?.baseVal ?? ''))
        : 'none'
      return { ok: hit, x, y, reason: hit ? 'ok' : 'covered:' + topName }
    })()`)
    if (point.ok) {
      await clickAt(session, point.x, point.y)
      await sleep(settleMs)
      return point
    }
    last = point
    if (String(point.reason).startsWith('covered')) await dismissHostOverlays(session.evaluate, { requireClear: false })
    await sleep(250)
  }
  throw new Error(`无法点击${label}：${last?.reason ?? '未知原因'}`)
}

/** 点击 CSS 选择器命中的第一个元素（自动处理宿主弹窗遮挡）。 */
export async function clickSelector(session, selector, options = {}) {
  return clickByPoint(session, `document.querySelector(${JSON.stringify(selector)})`, {
    label: options.label ?? selector,
    ...options,
  })
}

/** 点击侧栏会话列表中的指定标题会话项（不会触发顶部「新建会话」按钮）。 */
export async function clickSessionItem(session, title = '新会话', options = {}) {
  const normalized = JSON.stringify(title)
  return clickByPoint(
    session,
    `[...document.querySelectorAll(${JSON.stringify(HOST_SESSION_ITEM_SELECTOR)})].find((el) => !el.closest('.po-root') && (el.innerText ?? '').replace(/\\s+/g, ' ').trim() === ${normalized})`,
    { label: `侧栏会话「${title}」`, ...options },
  )
}

/** 读取对话输入框（contenteditable）当前文本。 */
export async function readComposerText(session, selector = HOST_COMPOSER_SELECTOR) {
  return session.evaluate(
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? (el.innerText ?? el.textContent ?? '') : null })()`,
  )
}

/**
 * 聚焦对话输入框并整段写入文本（先 Ctrl+A 全选，再 insertText 覆盖）。
 * 遇到宿主弹窗遮挡或未聚焦时自动关闭弹窗并重试；写入后校验文本一致，否则抛错。
 */
const normalizeComposerText = (value) =>
  (value ?? '')
    .replace(/\r/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export async function focusComposerAndType(
  session,
  text,
  { selector = HOST_COMPOSER_SELECTOR, label = '对话输入框', attempts = 4 } = {},
) {
  const expected = normalizeComposerText(text)
  let actual = null
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await dismissHostOverlays(session.evaluate, { requireClear: false })
    await clickSelector(session, selector, { label, settleMs: 300 })
    await sleep(150)
    const active = await session.evaluate(
      `document.activeElement === document.querySelector(${JSON.stringify(selector)})`,
    )
    if (!active) {
      await sleep(300)
      continue
    }
    await pressKey(session, { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 })
    if (text.length === 0) await pressKey(session, { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
    else await session.cdp.send('Input.insertText', { text })
    await sleep(350)
    actual = await readComposerText(session, selector)
    if (normalizeComposerText(actual) === expected) return actual
  }
  throw new Error(`无法向${label}写入文本（${selector}）：期望 ${JSON.stringify(text)}，实际 ${JSON.stringify(actual)}`)
}

/** 跨平台解析 pnpm：优先复用 npm_execpath，其次搜索 PATH（兼容 Windows pnpm.cmd/exe）。 */
export function resolvePnpm(env = process.env) {
  const script = env.npm_execpath
  if (script && existsSync(script)) {
    return /\.[cm]?js$/i.test(script)
      ? { command: process.execPath, prefix: [script], shell: false }
      : { command: script, prefix: [], shell: false }
  }
  const names = process.platform === 'win32' ? ['pnpm.exe', 'pnpm.cmd'] : ['pnpm']
  for (const directory of (env.PATH ?? '').split(delimiter)) {
    if (!directory) continue
    const bundled = join(directory, 'node_modules', 'pnpm')
    if (process.platform === 'win32' && existsSync(join(bundled, 'pnpm.exe'))) {
      return { command: join(bundled, 'pnpm.exe'), prefix: [], shell: false }
    }
    if (existsSync(join(bundled, 'bin', 'pnpm.mjs'))) {
      return { command: process.execPath, prefix: [join(bundled, 'bin', 'pnpm.mjs')], shell: false }
    }
    for (const name of names) {
      const candidate = join(directory, name)
      if (existsSync(candidate)) {
        return { command: candidate, prefix: [], shell: candidate.toLowerCase().endsWith('.cmd') }
      }
    }
  }
  if (process.platform === 'win32') return { command: 'pnpm.cmd', prefix: [], shell: true }
  throw new Error('未找到 pnpm 可执行文件；请先安装 packageManager 指定的 pnpm')
}

export function run(command, args, options = {}) {
  return new Promise((resolveRun) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      shell: options.shell ?? false,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout = (stdout + chunk).slice(-20000)))
    child.stderr.on('data', (chunk) => (stderr = (stderr + chunk).slice(-20000)))
    child.on('error', (error) => resolveRun({ status: -1, stdout, stderr: error.message }))
    child.on('close', (status) => resolveRun({ status: status ?? -1, stdout, stderr }))
  })
}

export async function stop(child) {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    child.kill('SIGTERM')
  }
  await Promise.race([new Promise((resolveExit) => child.once('exit', resolveExit)), sleep(3000)])
}

/** 生成页面诊断表达式：失败表达式、关键选择器命中数与页面状态摘要。 */
export function domDiagnostics(selectors = [], expression = '') {
  return `(() => {
    const text = (el) => (el?.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 120)
    const active = document.activeElement
    const counts = {}
    for (const selector of ${JSON.stringify(selectors)}) counts[selector] = document.querySelectorAll(selector).length
    return {
      expression: ${JSON.stringify(expression)},
      url: location.pathname + location.search,
      active: active
        ? { tag: active.tagName, testid: active.getAttribute('data-testid'), text: text(active) }
        : null,
      counts,
      body: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 300),
    }
  })()`
}

export async function waitForValue(read, accept, label, timeout = 30000, diagnose) {
  const deadline = Date.now() + timeout
  let value
  while (Date.now() < deadline) {
    value = await read()
    if (accept(value)) return value
    await sleep(200)
  }
  let detail = ''
  if (typeof diagnose === 'function') {
    try {
      const diagnosis = await diagnose(value)
      if (diagnosis !== undefined && diagnosis !== null && diagnosis !== '') {
        detail = `；诊断 ${redact(typeof diagnosis === 'string' ? diagnosis : JSON.stringify(diagnosis)).slice(0, 1500)}`
      }
    } catch (error) {
      detail = `；诊断失败 ${redact(error instanceof Error ? error.message : String(error)).slice(0, 300)}`
    }
  }
  throw new Error(`等待超时：${label}；最后状态 ${redact(JSON.stringify(value)).slice(0, 500)}${detail}`)
}

export class Cdp {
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

/**
 * 启动无头 Chromium 并建立 CDP 连接；供 startIsolatedHost 与 manual-host 冒烟共用。
 * 调试端口偶发启动超时时换一个独立 profile 目录重试一次，仍失败则保留原始浏览器输出。
 */
export async function launchHeadlessChromium(options = {}) {
  const { profileDir } = options
  return retryStart(
    async (attempt) => {
      const attemptProfile = attempt === 1 ? profileDir : `${profileDir}-attempt-${attempt}`
      await mkdir(attemptProfile, { recursive: true })
      return launchHeadlessChromiumOnce({ ...options, profileDir: attemptProfile })
    },
    {
      attempts: 2,
      label: '浏览器启动',
      onRetry: ({ attempt, error }) => {
        const base = error instanceof Error ? error.message : String(error)
        console.error(`[host] 浏览器启动失败（第 ${attempt} 次），重试：${redact(base)}`)
      },
    },
  )
}

async function launchHeadlessChromiumOnce({ executable, profileDir, windowSize = '1280,900', extraArgs = [] } = {}) {
  const browser = spawn(
    executable,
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
      `--window-size=${windowSize}`,
      `--user-data-dir=${profileDir}`,
      '--remote-debugging-port=0',
      ...extraArgs,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
  )
  let browserStderr = ''
  try {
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
    const cdp = new Cdp()
    await cdp.connect(target.webSocketDebuggerUrl)
    return { browser, cdp }
  } catch (error) {
    browser.kill('SIGKILL')
    await stop(browser)
    const tail = browserStderr.trim().split('\n').slice(-6).join(' | ')
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}${tail ? `（浏览器输出：${redact(tail)}）` : ''}`,
      { cause: error },
    )
  }
}

/** 生成侧栏入口定位表达式；click 为 true 时点击入口。 */
export const sidebarEntryExpression = ({ click = false } = {}) => `(() => {
  const wanted = '提示词工坊'
  const norm = (value) => (value ?? '').replace(/\\s+/g, ' ').trim()
  const matches = [...document.querySelectorAll('button, a, [role="button"], [role="tab"]')].filter((element) =>
    [norm(element.textContent), norm(element.getAttribute('aria-label')), norm(element.getAttribute('title'))].some((text) => text.includes(wanted)))
  const hit = matches[0]
  if (${click}) {
    if (!hit) throw new Error('侧栏入口未找到')
    hit.click()
    return null
  }
  return {
    found: Boolean(hit),
    text: hit ? norm(hit.textContent) : null,
    tag: hit?.tagName ?? null,
    ariaCurrent: hit?.getAttribute('aria-current') ?? null,
    matches: matches.length,
  }
})()`

/** 启动隔离临时 DSH Web 宿主与无头 Chromium；退出时务必调用 session.close()。 */
export async function startIsolatedHost({
  repository,
  prefix = 'po-host-',
  buildFirst = false,
  captureConsole = false,
  extraEnv = {},
  configureProfile,
}) {
  const { binPath, pkgPath } = requireDshPackagePath()
  const dshPackage = JSON.parse(await readFile(pkgPath, 'utf8'))
  const pnpm = resolvePnpm()
  const scratch = await mkdtemp(join(tmpdir(), prefix))
  const runtimeDir = join(scratch, 'runtime')
  await mkdir(runtimeDir, { recursive: true })
  await chmod(runtimeDir, 0o700)
  const home = join(scratch, 'home')
  const tarball = join(scratch, 'dsh-prompt-optimize.tgz')
  const browserProfile = join(scratch, 'browser')
  const env = { ...process.env, DSH_HOME: home, XDG_RUNTIME_DIR: runtimeDir, ...extraEnv }
  env.pnpm_config_pm_on_fail ??= 'ignore'
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE']) delete env[name]
  const runPnpm = (args) => run(pnpm.command, [...pnpm.prefix, ...args], { cwd: repository, env, shell: pnpm.shell })

  let server
  let browser
  let cdp
  let serverStdout = ''
  let serverStderr = ''
  const consoleEvents = []

  const close = async () => {
    try {
      await cdp?.send('Browser.close')
    } catch {
      // 浏览器可能已退出。
    }
    cdp?.close()
    await stop(browser)
    await stop(server)
    await rm(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 })
    return existsSync(scratch) ? 'failed: scratch remains' : 'processes stopped + scratch removed'
  }

  try {
    if (buildFirst) {
      const built = await runPnpm(['build'])
      if (built.status !== 0) throw new Error(`构建失败：${redact(built.stderr || built.stdout).slice(-500)}`)
    }
    const packed = await runPnpm(['pack', '--out', tarball])
    if (packed.status !== 0 || !existsSync(tarball)) {
      throw new Error(`打包失败：${redact(packed.stderr || packed.stdout).slice(-500)}`)
    }
    const profile = `${prefix.replace(/[^a-z0-9-]/gi, '')}${Date.now().toString(36)}`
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
    const profileDir = join(home, 'profiles', profile)
    if (configureProfile) {
      await configureProfile({ home, profile, profileDir, patchPath: join(profileDir, 'cordis.patch.yml') })
    }
    const profilePackage = JSON.parse(await readFile(join(profileDir, 'package.json'), 'utf8'))

    const launchServer = async () => {
      const child = spawn(process.execPath, [binPath, '--profile', profile, '--port', '0', '--no-open'], {
        cwd: repository,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
      server = child
      serverStdout = ''
      serverStderr = ''
      child.stdout.on('data', (chunk) => {
        if (server === child) serverStdout = (serverStdout + chunk).slice(-30000)
      })
      child.stderr.on('data', (chunk) => {
        if (server === child) serverStderr = (serverStderr + chunk).slice(-30000)
      })
      let entry
      const deadline = Date.now() + 45000
      while (!entry && Date.now() < deadline) {
        if (child.exitCode !== null) {
          throw new Error(`临时宿主提前退出：${redact(serverStderr || serverStdout).slice(-500)}`)
        }
        entry = serverStdout.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)/)?.[1]
        if (!entry) await sleep(150)
      }
      if (!entry) {
        const tail = serverLogTail(serverStderr, serverStdout)
        throw new Error(`等待临时宿主入口 URL 超时${tail ? `；宿主日志尾部：${tail}` : ''}`)
      }
      return entry
    }
    const entry = await retryStart(launchServer, {
      attempts: 2,
      label: '临时宿主启动',
      onRetry: async ({ attempt, error }) => {
        const base = error instanceof Error ? error.message : String(error)
        const tail = serverLogTail(serverStderr, serverStdout, 400)
        console.error(
          `[host] 临时宿主启动失败（第 ${attempt} 次），重试：${redact(base)}${tail ? `\n宿主日志尾部：\n${tail}` : ''}`,
        )
        await stop(server)
        server = undefined
      },
    })
    const origin = new URL(entry).origin

    const executable = browserPath()
    ;({ browser, cdp } = await launchHeadlessChromium({
      executable,
      profileDir: browserProfile,
      windowSize: '1280,900',
    }))
    if (captureConsole) {
      cdp.on('Runtime.consoleAPICalled', (params) => {
        consoleEvents.push({
          kind: 'console',
          type: params.type,
          text: redact(params.args.map((arg) => arg.value ?? arg.description ?? arg.type ?? '').join(' ')),
        })
      })
      cdp.on('Runtime.exceptionThrown', (params) => {
        const details = params.exceptionDetails
        consoleEvents.push({
          kind: 'exception',
          type: 'error',
          text: redact(details.exception?.description ?? details.text),
        })
      })
      cdp.on('Log.entryAdded', (params) => {
        consoleEvents.push({ kind: 'log', type: params.entry.level, text: redact(params.entry.text) })
      })
      await Promise.all([cdp.send('Page.enable'), cdp.send('Runtime.enable'), cdp.send('Log.enable')])
    } else {
      await Promise.all([cdp.send('Page.enable'), cdp.send('Runtime.enable')])
    }

    const evaluate = async (expression) => {
      const response = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (response.exceptionDetails) {
        throw new Error(
          redact(`页面求值失败：${response.exceptionDetails.exception?.description ?? response.exceptionDetails.text}`),
        )
      }
      return response.result.value
    }

    return {
      dshVersion: dshPackage.version,
      profilePackage,
      origin,
      entry,
      cdp,
      evaluate,
      consoleEvents,
      getServerLogs: () => ({ stdout: serverStdout, stderr: serverStderr }),
      close,
    }
  } catch (error) {
    await close().catch(() => undefined)
    if (error instanceof Error) {
      error.message = redact(error.message)
      throw error
    }
    throw new Error(redact(String(error)), { cause: error })
  }
}

/** 宿主入口 HTTP 健康检查：等待入口返回 2xx/3xx；失败时给出最后状态，便于区分启动失败与页面问题。 */
export async function checkHostHealth(session, { timeout = 10000 } = {}) {
  const deadline = Date.now() + timeout
  let lastStatus = null
  while (Date.now() < deadline) {
    try {
      const response = await fetch(session.entry, {
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.max(1000, Math.min(5000, timeout))),
      })
      lastStatus = response.status
      if (response.status >= 200 && response.status < 400) return response.status
    } catch (error) {
      lastStatus = error instanceof Error ? error.message : String(error)
    }
    await sleep(250)
  }
  throw new Error(`宿主健康检查失败：GET ${redact(session.entry)} 未就绪（最后状态 ${lastStatus}）`)
}

/**
 * 启动隔离宿主并在回调结束后自动关闭；健康检查失败或回调抛错时附带宿主日志尾部。
 * 回调返回对象时会把清理结果写到该对象的 cleanup 字段，供证据脚本记录。
 */
export async function withIsolatedHost(options, callback) {
  let session
  let result
  let failure
  try {
    session = await startIsolatedHost(options)
    await checkHostHealth(session)
    result = await callback(session)
  } catch (error) {
    const base = error instanceof Error ? error.message : String(error)
    const logs = session?.getServerLogs?.()
    const tail = serverLogTail(logs?.stderr, logs?.stdout)
    failure = new Error(tail ? `${base}\n宿主日志尾部：\n${tail}` : base, { cause: error })
  } finally {
    if (session) {
      let cleanup
      try {
        cleanup = await session.close()
      } catch (error) {
        cleanup = `failed: ${error instanceof Error ? error.name : 'unknown'}`
      }
      const cleanupFailed = typeof cleanup === 'string' && cleanup.startsWith('failed')
      if (result && typeof result === 'object') {
        result.cleanup = cleanup
      } else if (cleanupFailed && !failure) {
        failure = new Error(`宿主清理失败：${cleanup}`)
      }
      if (failure) {
        failure.cleanup = cleanup
        failure.message = `${failure.message}\n宿主清理：${cleanup}`
      }
    }
  }
  if (failure) throw failure
  return result
}
