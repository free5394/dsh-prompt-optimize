/** 浏览器可执行文件发现：先看 DSH_VERIFY_BROWSER，再看系统路径与 Playwright 缓存。 */
import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

function playwrightRoots(env, platform) {
  return [
    env.PLAYWRIGHT_BROWSERS_PATH,
    env.HOME ? join(env.HOME, '.cache', 'ms-playwright') : undefined,
    platform === 'win32' && env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'ms-playwright') : undefined,
  ].filter(Boolean)
}

function playwrightCandidates(roots) {
  const candidates = []
  for (const root of roots) {
    if (!existsSync(root)) continue
    for (const entry of readdirSync(root).toSorted()) {
      if (!entry.startsWith('chromium')) continue
      for (const relative of [
        'chrome-linux64/chrome',
        'chrome-linux/chrome',
        'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
        'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
        'chrome-win64/chrome.exe',
        'chrome-win/chrome.exe',
        'chrome-headless-shell-linux64/chrome-headless-shell',
        'chrome-headless-shell-mac/headless_shell',
        'chrome-headless-shell-win64/chrome-headless-shell.exe',
        'chrome-headless-shell-win/chrome-headless-shell.exe',
      ]) {
        candidates.push(join(root, entry, relative))
      }
    }
  }
  return candidates
}

/** 返回可用浏览器可执行文件；找不到时列出已探测的系统路径与 Playwright 缓存目录。 */
export function browserPath({ env = process.env, platform = process.platform } = {}) {
  if (env.DSH_VERIFY_BROWSER) return resolve(env.DSH_VERIFY_BROWSER)
  const systemCandidates =
    platform === 'win32'
      ? [
          env['ProgramFiles(x86)'] ? join(env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe') : '',
          env.ProgramFiles ? join(env.ProgramFiles, 'Microsoft/Edge/Application/msedge.exe') : '',
          env.ProgramFiles ? join(env.ProgramFiles, 'Google/Chrome/Application/chrome.exe') : '',
          env['ProgramFiles(x86)'] ? join(env['ProgramFiles(x86)'], 'Google/Chrome/Application/chrome.exe') : '',
        ].filter(Boolean)
      : platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          ]
        : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge']
  const roots = playwrightRoots(env, platform)
  const candidates = [...systemCandidates, ...playwrightCandidates(roots)]
  const found = candidates.find((candidate) => candidate && existsSync(candidate))
  if (!found) {
    const probed = [...systemCandidates, ...roots]
    throw new Error(
      `未找到 Chromium 浏览器；请用 DSH_VERIFY_BROWSER 指定可执行文件。已探测路径：${probed.length ? probed.join('、') : '（无可用默认路径）'}`,
    )
  }
  return found
}

/** root 用户下 Chromium 必须加 --no-sandbox 才能启动。 */
export function sandboxArgs() {
  return typeof process.getuid === 'function' && process.getuid() === 0 ? ['--no-sandbox'] : []
}
