/**
 * 截图脚本共用原语：打开工作台、填值表达式与统一截图（含 390px 整页高度计算）。
 * 被 capture-host / capture-host-chain / capture-eval 复用，避免三处各写一套。
 */
import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dismissHostOverlays, sidebarEntryExpression, sleep, waitForValue } from './host-session.mjs'

export const setNativeValue = (selector, value) => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)})
  if (!el) throw new Error('未找到 ' + ${JSON.stringify(selector)})
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)})
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return true
})()`

export const selectValue = (selector, value) => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)})
  if (!el) throw new Error('未找到 ' + ${JSON.stringify(selector)})
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
  setter.call(el, ${JSON.stringify(value)})
  el.dispatchEvent(new Event('change', { bubbles: true }))
  return true
})()`

/** 打开侧栏工作台并等待挂载；默认关闭宿主首启弹窗。 */
export async function openWorkbench(session, { dismissOverlays = true, settleMs = 1200 } = {}) {
  const attempts = 3
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await session.cdp.send('Page.navigate', { url: session.entry })
      await waitForValue(
        () => session.evaluate('document.readyState'),
        (value) => value === 'complete' || value === 'interactive',
        '页面可交互',
        15000,
      )
      await waitForValue(
        () => session.evaluate(sidebarEntryExpression()),
        (value) => value.found,
        '侧栏入口出现',
        20000,
      )
      await session.evaluate(sidebarEntryExpression({ click: true }))
      await waitForValue(
        () => session.evaluate(`Boolean(document.querySelector('.po-root'))`),
        Boolean,
        '工作台挂载',
        15000,
      )
      if (!dismissOverlays) return
      const evaluate = (expression) => session.evaluate(expression)
      await dismissHostOverlays(evaluate)
      await sleep(settleMs)
      await dismissHostOverlays(evaluate)
      return
    } catch (error) {
      lastError = error
      if (attempt < attempts) await sleep(1000)
    }
  }
  throw lastError
}

/**
 * 创建截图助手：统一视口/主题切换、整页高度计算、写文件与记录。
 * beforeShot 可注入截图前的弹窗清理等前置动作。
 */
export async function createCapture({ session, outDir, screenshots = [], beforeShot } = {}) {
  await mkdir(outDir, { recursive: true })
  const evaluate = (expression) => session.evaluate(expression)
  const viewport = async (width, height) => {
    await session.cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 600,
    })
    await sleep(250)
  }
  const theme = async (dark) => {
    await evaluate(
      dark
        ? `document.body.setAttribute('data-ds-dark-theme', '')`
        : `document.body.removeAttribute('data-ds-dark-theme')`,
    )
    await sleep(250)
  }
  const capture = async (name, { width = 1280, height = 900, dark = false, fullPage = false } = {}) => {
    await viewport(width, height)
    await theme(dark)
    if (beforeShot) await beforeShot()
    let params = { format: 'png', captureBeyondViewport: false }
    let horizontalOverflow = false
    let finalHeight = height
    if (fullPage) {
      horizontalOverflow = await evaluate(`document.documentElement.scrollWidth > ${width}`)
      if (horizontalOverflow) console.warn(`警告：${name} 存在横向溢出`)
      const fullHeight = await evaluate(`(() => {
        const topbar = document.querySelector('.po-topbar')?.getBoundingClientRect().height ?? 44
        const scroll = document.querySelector('.po-scroll')
        const scrollH = scroll ? scroll.scrollHeight : 844
        const bottom = document.querySelector('.po-bottomnav')?.getBoundingClientRect().height ?? 48
        const rootRect = document.querySelector('.po-root')?.getBoundingClientRect()
        const hostChrome = rootRect ? Math.max(0, window.innerHeight - rootRect.height) : 0
        return Math.max(844, document.documentElement.scrollHeight, Math.ceil(topbar + scrollH + bottom + hostChrome + 16))
      })()`)
      finalHeight = fullHeight
      await session.cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height: fullHeight,
        deviceScaleFactor: 1,
        mobile: true,
      })
      await sleep(350)
      params = {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height: fullHeight, scale: 1 },
      }
    }
    const { data } = await session.cdp.send('Page.captureScreenshot', params)
    const target = join(outDir, name)
    await writeFile(target, Buffer.from(data, 'base64'))
    await chmod(target, 0o644)
    const shot = { name, width, height: finalHeight, dark, fullPage, horizontalOverflow }
    screenshots.push(shot)
    console.log(`saved ${name}${horizontalOverflow && width < 600 ? '（横向溢出）' : ''}`)
    await viewport(1280, 900)
    await theme(false)
    return shot
  }
  const resetViewport = async () => {
    await viewport(1280, 900)
    await theme(false)
  }
  return { evaluate, viewport, theme, capture, resetViewport, screenshots }
}
