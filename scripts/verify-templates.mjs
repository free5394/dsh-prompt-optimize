/**
 * 用真实 DSH 安装、临时 DSH_HOME 与打包后的 tarball 启动独立 Web profile，
 * 通过本机 Chromium 端到端验证模板库 CRUD、导入校验、评估模板选择与删除后槽位回退。
 * 不读取用户 profile、Cookie 或密钥；失败时只输出脱敏错误信息。
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { selectValue, setNativeValue } from './lib/capture.mjs'
import {
  dismissHostOverlays,
  redact,
  sidebarEntryExpression,
  sleep,
  waitForValue,
  withIsolatedHost,
} from './lib/host-session.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
let exitCode = 0
const checks = []
const check = (name, ok) => {
  checks.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`)
  if (!ok) exitCode = 1
}

try {
  await withIsolatedHost(
    { repository, prefix: 'po-tplui-', buildFirst: true, captureConsole: false },
    async (session) => {
      const ev = (expr) => session.evaluate(expr)
      const wait = (expr, label, timeout = 30000) => waitForValue(() => session.evaluate(expr), Boolean, label, timeout)
      const click = async (selector) => {
        await wait(
          `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true })()`,
          `click ${selector}`,
        )
        await sleep(120)
      }
      const textHas = (text) => ev(`document.body.innerText.includes(${JSON.stringify(text)})`)
      const fill = async (selector, value) => {
        await wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))`, `fill ${selector}`)
        await ev(setNativeValue(selector, value))
        await sleep(60)
      }
      const openLibrary = async () => {
        await click('[data-testid="nav-templates"]')
        await wait(`Boolean(document.querySelector('[data-testid="templates-page"]'))`, '模板库挂载')
      }
      const openWorkbenchTab = async () => {
        await click('.po-topnav .po-navlink')
        await wait(`Boolean(document.querySelector('.po-wb-head'))`, '工作台挂载')
      }
      const closeHostDialogs = async () => {
        for (let i = 0; i < 6; i++) {
          if ((await dismissHostOverlays(ev)) === false) break
          await sleep(250)
        }
      }

      const loadWorkbench = async () => {
        await session.cdp.send('Page.navigate', { url: session.entry })
        await wait(`document.readyState === 'interactive' || document.readyState === 'complete'`, '页面可交互')
        await waitForValue(
          () => session.evaluate(sidebarEntryExpression()),
          (value) => value.found,
          '侧栏入口出现',
        )
        await session.evaluate(sidebarEntryExpression({ click: true }))
        await wait(`Boolean(document.querySelector('.po-root'))`, '工作台挂载')
        await closeHostDialogs()
        await sleep(400)
        await closeHostDialogs()
      }

      await loadWorkbench()

      // 1. 进入模板库并确认原型筛选项/按钮存在
      await openLibrary()
      check('模板库顶栏入口可用', await ev(`Boolean(document.querySelector('[data-testid="templates-page"]'))`))
      check(
        '模板库展示内置卡片与只读禁用按钮',
        await ev(`Boolean(document.querySelector('[data-testid="template-edit-builtin-optimize-user"]')?.disabled)`),
      )
      check('模板库具有导入入口', await ev(`Boolean(document.querySelector('[data-testid="templates-import"]'))`))

      // 2. 新建自定义优化模板
      await click('[data-testid="templates-new"]')
      await wait(`Boolean(document.querySelector('[data-testid="templates-editor"]'))`, '模板编辑弹窗')
      await fill('[data-testid="template-editor-name"]', '端到端自定义模板')
      await fill('[data-testid="template-editor-description"]', '端到端验证使用')
      await fill('[data-testid="template-editor-body"]', '审查以下提示词，只返回可执行的改进建议。')
      await click('[data-testid="template-editor-save"]')
      await wait(`document.body.innerText.includes('端到端自定义模板')`, '保存后卡片出现')
      check('新建自定义模板保存后出现在模板库', await textHas('端到端自定义模板'))
      const customId = await ev(
        `(() => { const card = [...document.querySelectorAll('[data-testid^="template-card-"]')].find((el) => el.innerText.includes('端到端自定义模板')); return card?.getAttribute('data-testid')?.replace('template-card-', '') ?? '' })()`,
      )
      check(
        '自定义模板卡片带导出操作',
        await ev(`Boolean(document.querySelector('[data-testid="template-export-${customId}"]'))`),
      )

      // 3. 刷新页面确认持久化恢复
      await loadWorkbench()
      await openLibrary()
      await wait(`document.body.innerText.includes('端到端自定义模板')`, '重载后模板仍在', 15000)
      check('重载后自定义模板从 storageDomain 恢复', await textHas('端到端自定义模板'))

      // 4. 工作台选择自定义优化模板
      await openWorkbenchTab()
      await wait(`Boolean(document.querySelector('.po-opt-template-btn'))`, '模板选择器')
      await click('.po-opt-template-btn')
      await wait(`Boolean(document.querySelector('.po-tpldroplist'))`, '模板下拉展开')
      check(
        '工作台模板下拉列出自定义模板',
        await ev(
          `Boolean([...document.querySelectorAll('.po-tpldroplist button')].find((el) => el.innerText.includes('端到端自定义模板')))`,
        ),
      )
      await ev(
        `[...document.querySelectorAll('.po-tpldroplist button')].find((el) => el.innerText.includes('端到端自定义模板')).click()`,
      )
      await sleep(250)
      check(
        '选择自定义模板后按钮显示其名称',
        await ev(`document.querySelector('.po-opt-template-btn')?.innerText.includes('端到端自定义模板')`),
      )

      // 5. 新建自定义评估模板并验证评估面板下拉
      await openLibrary()
      await click('[data-testid="templates-new"]')
      await wait(`Boolean(document.querySelector('[data-testid="templates-editor"]'))`, '评估模板编辑弹窗')
      await fill('[data-testid="template-editor-name"]', '端到端评估模板')
      await fill('[data-testid="template-editor-description"]', '重点审查可执行性')
      await ev(selectValue('[data-testid="template-editor-type"]', 'evaluate'))
      await wait(`Boolean(document.querySelector('[data-testid="template-editor-body"]'))`, '评估正文编辑框')
      await fill('[data-testid="template-editor-body"]', '请重点审查提示词的约束是否可执行。')
      await click('[data-testid="template-editor-save"]')
      await wait(`document.body.innerText.includes('端到端评估模板')`, '评估模板保存')
      check('新建自定义评估模板出现在模板库', await textHas('端到端评估模板'))

      await openWorkbenchTab()
      await click('[data-testid="tab-evaluate"]')
      await wait(`Boolean(document.querySelector('[data-testid="eval-template"]'))`, '评估模板下拉')
      const evalOptions = await ev(
        `[...document.querySelectorAll('[data-testid="eval-template"] option')].map((o) => o.textContent ?? '')`,
      )
      check(
        '评估面板下拉含当前模式内置默认与自定义评估模板',
        evalOptions.length === 2 && evalOptions.some((x) => x.includes('端到端评估模板')),
      )
      const customEvalId = await ev(
        `(() => { const o = [...document.querySelectorAll('[data-testid="eval-template"] option')].find((o) => (o.textContent ?? '').includes('端到端评估模板')); return o?.value ?? '' })()`,
      )
      await ev(selectValue('[data-testid="eval-template"]', customEvalId))
      await sleep(150)
      check(
        '评估模板选择自定义项',
        await ev(`document.querySelector('[data-testid="eval-template"]')?.value === ${JSON.stringify(customEvalId)}`),
      )

      // 6. 导入安全反例：未知字段被拒并显示错误
      await openLibrary()
      await click('[data-testid="templates-import"]')
      await wait(`Boolean(document.querySelector('[data-testid="templates-import-dialog"]'))`, '导入弹窗')
      await fill(
        '[data-testid="template-import-json"]',
        JSON.stringify({
          name: '非法模板',
          description: 'x',
          templateType: 'optimize-user',
          body: 'ok',
          variables: [],
          extra: true,
        }),
      )
      await click('[data-testid="template-import-confirm"]')
      await wait(`document.body.innerText.includes('模板定义不符合要求')`, '未知字段错误提示')
      check('导入未知字段显示校验错误', await textHas('模板定义不符合要求'))
      await click('[data-testid="template-import-cancel"]')

      // 7. 删除当前选中的自定义优化模板并确认槽位回退内置默认
      await click(`[data-testid="template-delete-${customId}"]`)
      await wait(`Boolean(document.querySelector('[data-testid="templates-delete-dialog"]'))`, '删除确认弹窗')
      await click('[data-testid="template-delete-confirm"]')
      await wait(`!document.body.innerText.includes('端到端自定义模板')`, '删除后卡片移除')
      check('删除自定义模板后卡片消失', !(await textHas('端到端自定义模板')))

      await openWorkbenchTab()
      check(
        '删除已选模板后槽位回退内置模板',
        await ev(
          `Boolean(document.querySelector('.po-opt-template-btn')) && !document.querySelector('.po-opt-template-btn').innerText.includes('端到端自定义模板')`,
        ),
      )

      // 8. 清理评估模板
      await openLibrary()
      const evalCardId = await ev(
        `(() => { const card = [...document.querySelectorAll('[data-testid^="template-card-"]')].find((el) => el.innerText.includes('端到端评估模板')); return card?.getAttribute('data-testid')?.replace('template-card-', '') ?? '' })()`,
      )
      if (evalCardId) {
        await click(`[data-testid="template-delete-${evalCardId}"]`)
        await wait(`Boolean(document.querySelector('[data-testid="templates-delete-dialog"]'))`, '删除确认弹窗')
        await click('[data-testid="template-delete-confirm"]')
        await wait(`!document.body.innerText.includes('端到端评估模板')`, '评估模板删除')
        check('删除自定义评估模板', !(await textHas('端到端评估模板')))
      }
    },
  )
} catch (error) {
  console.error(`FAIL ${redact(error instanceof Error ? error.message : String(error))}`)
  exitCode = 1
}
console.log(JSON.stringify({ checks, exitCode }, null, 2))
process.exitCode = exitCode
