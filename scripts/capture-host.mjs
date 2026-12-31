/**
 * 真实宿主截图脚本：复用 host-session 在独立临时 DSH_HOME 中安装打包产物，
 * 打开提示词工坊工作台，按亮/暗与 1280/390 视口截取空态截图到 docs/evidence/。
 * 390px 视口启用整页截取，完整包含左栏输入区、右栏 Tab 1 与底部导航。
 */
import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { redact, sidebarEntryExpression, sleep, waitForValue, withIsolatedHost } from './lib/host-session.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(repository, 'docs', 'evidence')

let exitCode = 0

try {
  await withIsolatedHost(
    { repository, prefix: 'po-shot-', buildFirst: false, captureConsole: false },
    async (session) => {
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
        return label.includes('关闭') || label.toLowerCase().includes('close') || text === '×' || text === '✕' || text === 'Close'
      })
      if (close) { close.click(); clicked = true; continue }
      break
    }
    return clicked
  })()`
      const modalSelector = '[role="dialog"][aria-modal="true"], dialog[open]'
      const countVisibleModals = () =>
        session.evaluate(
          `[...document.querySelectorAll('${modalSelector}')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }).length`,
        )
      const clearDialogs = async (maxRounds = 6) => {
        for (let round = 0; round < maxRounds; round++) {
          const count = await countVisibleModals()
          if (count === 0) return
          await session.evaluate(dismissModals)
          await sleep(300)
        }
        const remaining = await countVisibleModals()
        if (remaining > 0) throw new Error(`宿主首启弹窗未能关闭（剩余 ${remaining} 个），停止截图以免产出被遮挡证据`)
      }
      await clearDialogs(6)
      const toastDeadline = Date.now() + 6000
      while (Date.now() < toastDeadline) {
        const toastVisible = await session.evaluate(`document.body.innerText.includes('无法创建默认工作区')`)
        if (!toastVisible) break
        await sleep(300)
      }
      // 等待异步 account.view 就绪后可能延迟挂载的「开始使用」登录弹窗。
      await sleep(1500)
      await clearDialogs(6)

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
        await clearDialogs(6)
        const { data } = await session.cdp.send('Page.captureScreenshot', params)
        const target = join(outDir, shot.name)
        await writeFile(target, Buffer.from(data, 'base64'))
        await chmod(target, 0o644)
        console.log(`saved ${shot.name}`)
      }
    },
  )
} catch (error) {
  console.error(redact(error instanceof Error ? error.message : String(error)))
  exitCode = 1
}
process.exitCode = exitCode
