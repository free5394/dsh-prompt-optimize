#!/usr/bin/env node
// 从已安装的 DSH 主题包导出原型所需的令牌，幂等重写 docs/dev/prototype-15/src/styles.css 的 tokens 区。
// 之后运行 tools/build.mjs 把 src/ 生成单文件 index.html。
// 不读写 DESIGN.md 与 docs/evidence/host-tokens.json。
import { readFile, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const prototypeDir = path.resolve(here, '..')
const stylesPath = path.join(prototypeDir, 'src', 'styles.css')
const args = process.argv.slice(2)
const checkOnly = args.includes('--check')
const argValue = (name) => {
  const prefix = `${name}=`
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith(prefix)) {
      const val = args[i].slice(prefix.length)
      if (!val) throw new Error(`参数 ${name} 缺少路径值`)
      return val
    }
    if (args[i] === name) {
      const val = args[i + 1]
      if (!val || val.startsWith('-')) throw new Error(`参数 ${name} 缺少路径值`)
      return val
    }
  }
  return undefined
}

async function resolveStylesDir() {
  const explicit = argValue('--css-dir') || process.env.DSH_THEME_STYLES_DIR
  if (explicit) return path.resolve(explicit)
  const installation = process.env.DSH_PACKAGE_PATH && path.resolve(process.env.DSH_PACKAGE_PATH)
  if (!installation) {
    throw new Error(
      '请用 --css-dir 指向 @deepseek-ai/dsh-client-ui-theme 的 src/styles，或设置 DSH_THEME_STYLES_DIR / DSH_PACKAGE_PATH',
    )
  }
  // 与 scripts/export-design-tokens.mjs 相同：从实际安装的 DSH 包解析主题包。
  const dshRequire = createRequire(path.join(installation, 'package.json'))
  const dshManifest = dshRequire('@deepseek-ai/dsh/package.json')
  const dshLibRequire = createRequire(path.join(installation, dshManifest.bin?.dsh ?? dshManifest.main ?? 'lib/bin.js'))
  const requireFromDsh = createRequire(
    path.join(path.dirname(dshLibRequire.resolve('@deepseek-ai/dsh-web-app/package.json')), 'package.json'),
  )
  const themeManifest = requireFromDsh.resolve('@deepseek-ai/dsh-client-ui-theme/package.json')
  return path.join(path.dirname(themeManifest), 'src', 'styles')
}

function parseDecls(block) {
  const out = {}
  for (const match of block.matchAll(/(--dsw-[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[match[1]] = match[2].trim()
  return out
}

function buildTokens(designCss, baseCss) {
  const blocks = [...designCss.matchAll(/(?:^|\n)[ \t]*([^{\n]+?)[ \t]*\{([^{}]*)\}/g)].map((match) => ({
    sel: match[1].trim(),
    decls: parseDecls(match[2]),
  }))
  const bodies = blocks.filter((block) => block.sel === 'body')
  if (bodies.length === 0) throw new Error('design-platform.css 缺少 body{} 声明块')
  const statics = {}
  for (const block of bodies) {
    for (const [key, value] of Object.entries(block.decls)) if (key.startsWith('--dsw-static-')) statics[key] = value
  }
  // 亮色令牌取 --dsw-alias-* 声明最多的 body{}，不假定宿主一定把它放在第二个声明块。
  const lightAlias =
    bodies
      .map((block) =>
        Object.fromEntries(Object.entries(block.decls).filter(([key]) => key.startsWith('--dsw-alias-'))),
      )
      .sort((a, b) => Object.keys(b).length - Object.keys(a).length)[0] ?? {}
  const darkBlock = blocks.find(
    (block) =>
      block.sel === 'body[data-ds-dark-theme]' &&
      Object.keys(block.decls).some((key) => key.startsWith('--dsw-alias-')),
  )
  if (!darkBlock) throw new Error('design-platform.css 缺少 body[data-ds-dark-theme] 的 --dsw-alias-* 声明')
  const darkAlias = Object.fromEntries(
    Object.entries(darkBlock.decls).filter(([key]) => key.startsWith('--dsw-alias-')),
  )
  const radii = [...baseCss.matchAll(/(--dsw-radius-[a-z]+)\s*:\s*([^;]+);/g)].map((match) => [
    match[1],
    match[2].trim(),
  ])
  if (Object.keys(statics).length === 0 || Object.keys(lightAlias).length === 0 || Object.keys(darkAlias).length === 0) {
    throw new Error('未从宿主主题 CSS 解析到完整令牌集')
  }

  const out = []
  out.push(
    '/* tokens:start — 由 docs/dev/prototype-15/tools/export-tokens.mjs 从已安装的 @deepseek-ai/dsh-client-ui-theme（design-platform.css + base.css）生成；不要手改 */',
  )
  out.push('/* --dsw-static-*：design-platform.css 的 body{} 声明原样照录 */')
  out.push(':root {')
  for (const [key, value] of Object.entries(statics)) out.push(`  ${key}: ${value};`)
  for (const [key, value] of radii) out.push(`  ${key}: ${value};`)
  out.push('}')
  out.push(
    `/* 亮色：design-platform.css 中 --dsw-alias-* 声明最多的 body{} 的 ${Object.keys(lightAlias).length} 个声明原样照录 */`,
  )
  out.push('html[data-theme="light"] {')
  for (const [key, value] of Object.entries(lightAlias)) out.push(`  ${key}: ${value};`)
  out.push('}')
  out.push(`/* 暗色：design-platform.css body[data-ds-dark-theme]{} 的 ${Object.keys(darkAlias).length} 个 --dsw-alias-* 声明原样照录 */`)
  out.push('html[data-theme="dark"] {')
  for (const [key, value] of Object.entries(darkAlias)) out.push(`  ${key}: ${value};`)
  out.push('}')
  out.push('/* tokens:end */')
  return {
    text: out.join('\n'),
    counts: { statics: Object.keys(statics).length, lightAlias: Object.keys(lightAlias).length, darkAlias: Object.keys(darkAlias).length, radii: radii.length },
  }
}

const stylesDir = await resolveStylesDir()
const designCss = await readFile(path.join(stylesDir, 'design-platform.css'), 'utf8')
const baseCss = await readFile(path.join(stylesDir, 'base.css'), 'utf8')
const { text, counts } = buildTokens(designCss, baseCss)
const css = await readFile(stylesPath, 'utf8')
const region = /\/\* tokens:start\b[\s\S]*?\/\* tokens:end \*\//
if (!region.test(css)) throw new Error('src/styles.css 缺少 /* tokens:start */ … /* tokens:end */ 标记')
const next = css.replace(region, () => text)
const upToDate = next === css
if (checkOnly) {
  if (!upToDate) {
    console.error('src/styles.css 的 tokens 区与宿主不一致：请运行 node docs/dev/prototype-15/tools/export-tokens.mjs 重新导出')
    process.exitCode = 1
  } else {
    console.log(`tokens 区已与宿主一致：static ${counts.statics} / light alias ${counts.lightAlias} / dark alias ${counts.darkAlias} / radius ${counts.radii}`)
  }
} else {
  if (!upToDate) await writeFile(stylesPath, next, 'utf8')
  console.log(`${upToDate ? '无需改动' : '已重写'} src/styles.css tokens 区：static ${counts.statics} / light alias ${counts.lightAlias} / dark alias ${counts.darkAlias} / radius ${counts.radii}`)
  const built = spawnSync(process.execPath, [path.join(here, 'build.mjs')], { stdio: 'inherit' })
  if (built.error) throw built.error
  if (built.status !== 0) process.exitCode = built.status || 1
}
