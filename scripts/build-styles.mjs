/** 从 docs/dev/prototype-15 的锁定样式生成 src/client/styles.ts；--check 只比对不改文件。 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { format, resolveConfig } from 'prettier'
import { transform as minifyCss } from 'esbuild'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const from = (relative) => join(repository, relative)

const src = readFileSync(from('docs/dev/prototype-15/src/styles.css'), 'utf8').split(/\r?\n/)
const startIdx = src.findIndex((line) => line.includes('/* ============ 顶栏 ============ */'))
const endIdx = src.findIndex((line) => line.includes('/* 评估报告 */'))
if (startIdx === -1 || endIdx === -1 || startIdx >= endIdx) {
  throw new Error(`未在原型样式表中找到工作台区块锚点（start=${startIdx}, end=${endIdx}）`)
}
const rawWorkbench = src.slice(startIdx, endIdx)

// 裁剪当前未交付功能的死 CSS 规则，保持样式表紧凑。
// 版本链、来源徽标、内联微调、流式正文、迭代模板行与计数徽标已按冻结原型对齐，对应规则不再裁剪。
const deadSelectorPattern = /\.(?:fieldrow|fieldlabel|fieldhint|textbtn|microline)\b/
const workbench = rawWorkbench.filter((line) => {
  const idx = line.indexOf('{')
  if (idx === -1) return true
  const selector = line.slice(0, idx)
  return !deadSelectorPattern.test(selector)
})

function prefixSelector(sel) {
  let s = sel
  s = s.replace(/html\[lang="en-US"\]/g, '.po-root[lang="en-US"]')
  s = s.replace(/#optTemplateBtn/g, '.po-opt-template-btn')
  // prefix every class token
  s = s.replace(/\.(-?[a-zA-Z_][\w-]*)/g, (m, name) => (name.startsWith('po-') ? m : `.po-${name}`))
  return s
}

function transform(lines) {
  const out = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (
      !trimmed ||
      trimmed.startsWith('/*') ||
      trimmed.startsWith('@keyframes') ||
      trimmed === '}' ||
      trimmed.startsWith('@')
    ) {
      out.push(line)
      continue
    }
    const idx = line.indexOf('{')
    if (idx === -1) {
      out.push(line)
      continue
    }
    const sel = line.slice(0, idx)
    const rest = line.slice(idx)
    out.push(prefixSelector(sel) + rest)
  }
  return out
}

const base = `.po-root {
  --ps-font: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  --ps-mono: "SF Mono", "JetBrains Mono", "Fira Code", Consolas, monospace;
  --ps-space-1: 4px;
  --ps-space-2: 8px;
  --ps-space-3: 12px;
  --ps-space-4: 16px;
  --ps-space-5: 20px;
  --ps-space-6: 24px;
  --ps-space-8: 32px;
  --ps-space-10: 40px;
  --ps-space-12: 48px;
  --ps-text-xs: 11px;
  --ps-text-sm: 12px;
  --ps-text-base: 14px;
  --ps-text-md: 16px;
  --ps-text-lg: 20px;
  --ps-text-xl: 26px;
  --ps-text-2xl: 32px;
  --ps-leading-tight: 1.25;
  --ps-leading-normal: 1.55;
  --ps-control-h: 32px;
  --ps-control-h-lg: 40px;
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  container-type: inline-size;
  container-name: po-appframe;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-family: var(--ps-font);
  font-size: var(--ps-text-base);
  line-height: var(--ps-leading-normal);
}
.po-root *, .po-root *::before, .po-root *::after { box-sizing: border-box; }
.po-root [hidden] { display: none !important; }
.po-root :focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 2px; }
.po-root code, .po-root kbd { font-family: var(--ps-mono); }
.po-root button { cursor: pointer; }
:where(.po-root) :where(button, input, select, textarea) { font: inherit; color: inherit; }
.po-root a { color: inherit; }
.po-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; }
.po-scroll-body { min-height: 100%; }
.po-toast { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%) translateY(8px); z-index: 90; padding: 6px 12px; border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-toast-bg); color: var(--dsw-alias-toast-label); font-size: var(--ps-text-sm); opacity: 0; pointer-events: none; transition: opacity .15s, transform .15s; max-width: calc(100% - 24px); text-align: center; }
.po-toast.po-show { opacity: 1; transform: translateX(-50%) translateY(0); }
.po-opt-template-btn { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; }
.po-opt-template-btn .po-opt-template-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.po-spacer { flex: 1 1 24px; }
.po-template-anchor { position: relative; display: inline-flex; max-width: 100%; min-width: 0; }
.po-template-anchor .po-tpldrop { top: calc(100% + 4px); left: 0; min-width: 240px; width: max-content; max-width: min(340px, calc(100cqi - 24px)); }
.po-template-anchor .po-tpldrop.po-tpldrop-right { left: auto; right: 0; }
.po-controlbar .po-opt-template-btn { min-width: 136px; }
.po-root[lang="en-US"] .po-controlbar .po-opt-template-btn { min-width: 210px; }
.po-tpldropempty { margin: 4px 0 2px; padding: 6px 8px; font-size: var(--ps-text-xs); color: var(--dsw-alias-label-tertiary); }
.po-privacy { margin: 12px 0 0; }
.po-resulttext .po-caret { display: inline-block; width: 7px; height: 16px; vertical-align: -3px; background: var(--dsw-alias-state-business-primary); animation: po-blink 1s step-end infinite; }
.po-switch { display: inline-flex; align-items: center; gap: 8px; font-size: var(--ps-text-sm); color: var(--dsw-alias-label-primary); }
.po-switch-btn { position: relative; width: 34px; height: 20px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 99px; background: var(--dsw-alias-bg-layer-3); padding: 0; transition: background .15s, border-color .15s; flex: none; }
.po-switch-btn::after { content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--dsw-alias-label-secondary); transition: transform .15s, background .15s; }
.po-switch-btn[aria-checked="true"] { background: var(--dsw-alias-button-primary-fill); border-color: transparent; }
.po-switch-btn[aria-checked="true"]::after { transform: translateX(14px); background: var(--dsw-alias-label-primary-foreground); }
.po-switch-btn[disabled] { opacity: .42; cursor: not-allowed; }
.po-bottomnav { display: none; }
.po-planned { opacity: .55; cursor: not-allowed; }
.po-details { margin-top: 10px; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 8px; font-size: var(--ps-text-sm); color: var(--dsw-alias-label-secondary); }
.po-details pre { margin: 6px 0 0; white-space: pre-wrap; word-break: break-all; font-family: var(--ps-mono); font-size: 11px; }
.po-errorlist { margin: 0; padding-left: 18px; }`

const container = `@container po-appframe (max-width: 957px) {
  .po-wb-grid { grid-template-columns: 1fr; }
  .po-wb-head { padding: 12px 12px 4px; }
  .po-pageinner { padding: 14px 12px 22px; }
  .po-controlbar { padding: 8px 12px; }
}
@container po-appframe (max-width: 760px) {
  .po-topnav { display: none; }
  .po-bottomnav { display: flex; flex: none; border-top: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
  .po-bottomnav button { flex: 1; border: 0; background: transparent; padding: 7px 0 8px; font-size: 10px; color: var(--dsw-alias-label-secondary); }
  .po-bottomnav button.po-is-active { color: var(--dsw-alias-label-primary); font-weight: 700; }
  .po-bottomnav b { display: block; font-size: 15px; line-height: 1.4; }
  .po-topbar { min-height: max(44px, var(--dsh-frame-top-clearance, 0px)); height: auto; padding: 0 12px; padding-inline-start: max(12px, var(--dsh-frame-leading-clearance, 0px)); }
  .po-brandsub { display: none; }
  .po-ghostsmall.po-opt { display: none; }
  .po-panel-input { padding: 12px; }
  .po-pane { padding: 12px; }
  .po-pane-empty { min-height: 340px; }
  .po-resulttext { padding: 11px 12px; }
  .po-result-actions { flex-wrap: wrap; }
  .po-root .po-controlbar .po-opt-template-btn, .po-root[lang="en-US"] .po-controlbar .po-opt-template-btn { min-width: 0; }
  .po-tpldrop { max-width: calc(100cqi - 24px); }
  .po-topbar .po-ghostsmall { padding: 4px; }
}
@media (prefers-reduced-motion: reduce) {
  .po-root *, .po-root *::before, .po-root *::after { animation: none !important; transition: none !important; }
}`

// 原型 15 为冻结设计源；已交付但晚于原型的扩展样式集中在 extra-styles.css，一并生成到工作台样式表。
const extraPath = from('src/client/workbench/extra-styles.css')
if (!existsSync(extraPath)) {
  console.error(
    '缺少 src/client/workbench/extra-styles.css：工作台扩展样式不可缺失，请恢复该文件后重新运行 pnpm build:styles',
  )
  process.exit(1)
}
const extra = readFileSync(extraPath, 'utf8').trim()
let css = [base, ...transform(workbench), '', extra, '', container].join('\n')
css = css.replace(
  /\.po-topbar \{ display: flex; align-items: center; gap: 16px; padding: 0 20px 0 160px; height: 54px;/,
  '.po-topbar { display: flex; align-items: center; gap: 16px; padding: 0 20px; padding-inline-start: max(20px, var(--dsh-frame-leading-clearance, 0px)); min-height: max(54px, var(--dsh-frame-top-clearance, 0px));',
)
css = css.replace(/animation: spin 1s/g, 'animation: po-spin 1s').replace(/@keyframes spin/g, '@keyframes po-spin')
css = css.replace(/animation: blink 1s/g, 'animation: po-blink 1s').replace(/@keyframes blink/g, '@keyframes po-blink')
// 覆写原型中带前缀的桌面模板按钮最小宽度：去前缀后中文 136px、英文 210px 保持紧凑不抖动。
css = css.replace(
  /\.po-opt-template-btn \{ min-width: \d+px; \}/g,
  '.po-controlbar .po-opt-template-btn { min-width: 136px; }',
)
css = css.replace(
  /\.po-root\[lang="en-US"\] \.po-controlbar \.po-opt-template-btn \{ min-width: \d+px; \}/g,
  '.po-root[lang="en-US"] .po-controlbar .po-opt-template-btn { min-width: 210px; }',
)
// 评估面板样式进入产物后对整表做 CSS 压缩，控制生成物体积；生成物仍按仓库格式重新排版。
css = (await minifyCss(css, { loader: 'css', minify: true })).code
const ts = `/* GENERATED — 由 scripts/build-styles.mjs 从 docs/dev/prototype-15/src/styles.css 与 src/client/workbench/extra-styles.css 生成，请勿直接编辑。 */\n/** 工作台样式：仅使用宿主导出的 --dsw-alias-* 令牌与本地刻度；所有类名以 po- 前缀隔离。 */\nexport const styles = ${JSON.stringify(css)}\n`
const outFile = from('src/client/styles.ts')
// 生成物按仓库 prettier 规则排版：避免 build:styles 刚写完、format --check 就失败。
const prettierConfig = await resolveConfig(outFile)
const formatted = await format(ts, { ...prettierConfig, parser: 'typescript' })
if (process.argv.includes('--check')) {
  const current = existsSync(outFile) ? readFileSync(outFile, 'utf8') : undefined
  if (current !== formatted) {
    console.error(
      'src/client/styles.ts 与 docs/dev/prototype-15/src/styles.css 及 src/client/workbench/extra-styles.css 不一致，请运行 pnpm build:styles',
    )
    process.exitCode = 1
  } else console.log('styles.ts 与原型一致')
} else {
  writeFileSync(outFile, formatted)
  console.log('bytes', Buffer.byteLength(css))
}
