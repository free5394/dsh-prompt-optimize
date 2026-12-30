/**
 * 真实宿主截图脚本：复用 host-session 在独立临时 DSH_HOME 中安装打包产物，
 * 打开提示词工坊工作台，按亮/暗与 1280/390 视口截取空态截图到 docs/evidence/。
 * 390px 视口启用整页截取，完整包含左栏输入区、右栏 Tab 1 与底部导航。
 */
import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { redact, sidebarEntryExpression, sleep, startIsolatedHost, waitForValue } from './lib/host-session.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(repository, 'docs', 'evidence')

let session
let exitCode = 0

try {
  session = await startIsolatedHost({ repository, prefix: 'po-shot-', buildFirst: false, captureConsole: false })
  await mkdir(outDir, { recursive: true })

  await session.cdp.send('Page.navigate', { url: session.entry })
  await waitForValue(
    () => session.evaluate('document.readyState'),
    (value) => value === 'complete',
    '页面加载',
  )
  await waitForValue(
    () => session.evaluate(sidebarEntryExpression()),
    (value) => value.found,
    '侧栏入口出现',
  )
  await session.evaluate(sidebarEntryExpression({ click: true }))
  await waitForValue(() => session.evaluate(`Boolean(document.querySelector('.po-root'))`), Boolean, '工作台挂载')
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
        return (
          label.includes('关闭') ||
          label.toLowerCase().includes('close') ||
          text === '×' ||
          text === '✕' ||
          text === 'Close' ||
          (!text && Boolean(button.querySelector('svg')))
        )
      })
      if (close) { close.click(); clicked = true; continue }
      break
    }
    // 兜底：若「开始使用」弹窗未使用 role="dialog"，按文案定位容器并点击纯图标关闭按钮。
    if (!clicked && document.body.innerText.includes('添加 API Key')) {
      const host = [...document.querySelectorAll('div, section')].find(
        (el) => el.innerText?.includes('开始使用') && el.innerText?.includes('添加 API Key') && el.querySelectorAll('button').length >= 2,
      )
      const iconClose = host
        ? [...host.querySelectorAll('button')].find((button) => !norm(button.textContent) && Boolean(button.querySelector('svg')))
        : undefined
      if (iconClose) {
        iconClose.click()
        clicked = true
      }
    }
    return clicked
  })()`
  for (let round = 0; round < 8; round++) {
    await session.evaluate(dismissModals)
    await session.cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Escape',
      code: 'Escape',
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    })
    await session.cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Escape',
      code: 'Escape',
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    })
    await sleep(600)
    const blocked = await session.evaluate(
      `document.querySelectorAll('[role="dialog"], dialog').length > 0 || document.body.innerText.includes('添加 API Key')`,
    )
    if (!blocked && round >= 2) break
  }
  const stillBlocked = await session.evaluate(
    `document.querySelectorAll('[role="dialog"], dialog').length > 0 || document.body.innerText.includes('添加 API Key')`,
  )
  if (stillBlocked) throw new Error('宿主首启弹窗未能关闭，停止截图以免产出被遮挡的证据')
  const toastDeadline = Date.now() + 6000
  while (Date.now() < toastDeadline) {
    const toastVisible = await session.evaluate(`document.body.innerText.includes('无法创建默认工作区')`)
    if (!toastVisible) break
    await sleep(300)
  }
  await sleep(300)

  const shots = [
    { name: 'workbench-light-1280.png', width: 1280, height: 900, dark: false, fullPage: false },
    { name: 'workbench-dark-1280.png', width: 1280, height: 900, dark: true, fullPage: false },
    { name: 'workbench-light-390.png', width: 390, height: 844, dark: false, fullPage: true },
    { name: 'workbench-dark-390.png', width: 390, height: 844, dark: true, fullPage: true },
  ]
  for (const shot of shots) {
    await session.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: shot.width,
      height: shot.height,
      deviceScaleFactor: 1,
      mobile: shot.width < 600,
    })
    await session.evaluate(
      shot.dark
        ? `document.body.setAttribute('data-ds-dark-theme', '')`
        : `document.body.removeAttribute('data-ds-dark-theme')`,
    )
    await sleep(350)
    let params = { format: 'png', captureBeyondViewport: false }
    if (shot.fullPage) {
      const overflow = await session.evaluate(`document.documentElement.scrollWidth > ${shot.width}`)
      if (overflow) console.warn(`警告：${shot.name} 存在横向溢出`)
      const fullHeight = await session.evaluate(`(() => {
        const topbar = document.querySelector('.po-topbar')?.getBoundingClientRect().height ?? 44
        const scroll = document.querySelector('.po-scroll')
        const scrollH = scroll ? scroll.scrollHeight : 844
        const bottom = document.querySelector('.po-bottomnav')?.getBoundingClientRect().height ?? 48
        const rootRect = document.querySelector('.po-root')?.getBoundingClientRect()
        const hostChrome = rootRect ? Math.max(0, window.innerHeight - rootRect.height) : 0
        return Math.max(844, Math.ceil(topbar + scrollH + bottom + hostChrome + 16))
      })()`)
      await session.cdp.send('Emulation.setDeviceMetricsOverride', {
        width: shot.width,
        height: fullHeight,
        deviceScaleFactor: 1,
        mobile: true,
      })
      await sleep(350)
      params = {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: shot.width, height: fullHeight, scale: 1 },
      }
    }
    const { data } = await session.cdp.send('Page.captureScreenshot', params)
    const target = join(outDir, shot.name)
    await writeFile(target, Buffer.from(data, 'base64'))
    await chmod(target, 0o644)
    console.log(`saved ${shot.name}`)
  }
} catch (error) {
  console.error(redact(error instanceof Error ? error.message : String(error)))
  exitCode = 1
} finally {
  if (session) {
    await session.close().catch(() => undefined)
  }
  process.exitCode = exitCode
}
