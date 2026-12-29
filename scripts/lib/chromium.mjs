/** 浏览器可执行文件发现：先看 DSH_VERIFY_BROWSER，再看系统路径与 Playwright 缓存。 */
import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

function playwrightCandidates() {
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    process.env.HOME ? join(process.env.HOME, '.cache', 'ms-playwright') : undefined,
    process.platform === 'win32' && process.env.LOCALAPPDATA
      ? join(process.env.LOCALAPPDATA, 'ms-playwright')
      : undefined,
  ].filter(Boolean)
  const candidates = []
  for (const root of roots) {
    if (!existsSync(root)) continue
    for (const entry of readdirSync(root).toSorted()) {
      if (!entry.startsWith('chromium')) continue
      for (const relative of [
        'chrome-linux64/chrome',
        'chrome-linux/chrome',
        'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
        'chrome-win/chrome.exe',
        'chrome-headless-shell-linux64/chrome-headless-shell',
        'chrome-headless-shell-mac/headless_shell',
        'chrome-headless-shell-win/chrome-headless-shell.exe',
      ]) {
        const candidate = join(root, entry, relative)
        if (existsSync(candidate)) candidates.push(candidate)
      }
    }
  }
  return candidates
}

/** 返回可用浏览器可执行文件；找不到时给出可操作的提示。 */
export function browserPath() {
  if (process.env.DSH_VERIFY_BROWSER) return resolve(process.env.DSH_VERIFY_BROWSER)
  const candidates = [
    ...(process.platform === 'win32'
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
        : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge']),
    ...playwrightCandidates(),
  ]
  const found = candidates.find((candidate) => candidate && existsSync(candidate))
  if (!found)
    throw new Error(
      '未找到 Chromium 浏览器；请用 DSH_VERIFY_BROWSER 指定可执行文件（已探测系统路径与 Playwright 缓存：~/.cache/ms-playwright）',
    )
  return found
}

/** root 用户下 Chromium 必须加 --no-sandbox 才能启动。 */
export function sandboxArgs() {
  return typeof process.getuid === 'function' && process.getuid() === 0 ? ['--no-sandbox'] : []
}
