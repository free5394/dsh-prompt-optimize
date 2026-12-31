/**
 * 真实宿主截图脚本：复用 host-session 在独立临时 DSH_HOME 中安装打包产物，
 * 打开提示词工坊工作台，按亮/暗与 1280/390 视口截取空态截图到 docs/evidence/。
 * 390px 视口启用整页截取，完整包含左栏输入区、右栏 Tab 1 与底部导航。
 */
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCapture, openWorkbench } from './lib/capture.mjs'
import { redact, sleep, withIsolatedHost } from './lib/host-session.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(repository, 'docs', 'evidence')

let exitCode = 0

try {
  await withIsolatedHost(
    { repository, prefix: 'po-shot-', buildFirst: false, captureConsole: false },
    async (session) => {
      await openWorkbench(session, { dismissOverlays: false, settleMs: 0 })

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

      const { capture } = await createCapture({ session, outDir, beforeShot: () => clearDialogs(6) })
      const shots = [
        { name: 'workbench-light-1280.png', width: 1280, height: 900, dark: false, fullPage: false },
        { name: 'workbench-dark-1280.png', width: 1280, height: 900, dark: true, fullPage: false },
        { name: 'workbench-light-390.png', width: 390, height: 844, dark: false, fullPage: true },
        { name: 'workbench-dark-390.png', width: 390, height: 844, dark: true, fullPage: true },
      ]
      for (const shot of shots) {
        await capture(shot.name, shot)
      }
    },
  )
} catch (error) {
  console.error(redact(error instanceof Error ? error.message : String(error)))
  exitCode = 1
}
process.exitCode = exitCode
