import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { format as formatMarkdown, resolveConfig } from 'prettier'
import { readGitState } from './lib/git-state.mjs'

// 从实际安装的 DSH 包解析，而不是本次会话的工具检出目录。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const installation = process.env.DSH_PACKAGE_PATH && path.resolve(process.env.DSH_PACKAGE_PATH)
if (!installation) throw new Error('请将 DSH_PACKAGE_PATH 指向已安装的 @deepseek-ai/dsh 目录')
const {
  commit,
  tree,
  worktreeDirty: worktreeDirtyAtStart,
} = readGitState(root, {
  ignore: ['docs/evidence'],
})
const dshRequire = createRequire(path.join(installation, 'package.json'))
const dshManifest = dshRequire('@deepseek-ai/dsh/package.json')
const dshLibRequire = createRequire(path.join(installation, dshManifest.bin?.dsh ?? dshManifest.main ?? 'lib/bin.js'))
const requireFromDsh = createRequire(
  path.join(path.dirname(dshLibRequire.resolve('@deepseek-ai/dsh-web-app/package.json')), 'package.json'),
)
const themeManifest = requireFromDsh.resolve('@deepseek-ai/dsh-client-ui-theme/package.json')
const themeRoot = path.dirname(themeManifest)
const styles = path.join(themeRoot, 'src', 'styles')
const declarations = new Map()
for (const name of (await readdir(styles)).filter((entry) => entry.endsWith('.css')).toSorted()) {
  const css = await readFile(path.join(styles, name), 'utf8')
  for (const match of css.matchAll(/--(dsw-alias-[a-z0-9-]+)\s*:\s*([^;}]+);/g)) {
    declarations.set(match[1], { css: name, value: match[2].trim().replace(/\s+/g, ' ') })
  }
}
if (declarations.size === 0) throw new Error(`未在 ${styles} 找到 --dsw-alias-* 令牌声明`)
const lines = [
  '<!-- 以下内容由 pnpm run export:tokens 从实际 DSH 安装导出；禁止手改令牌表。 -->',
  `<!-- @deepseek-ai/dsh ${dshManifest.version} · @deepseek-ai/dsh-client-ui-theme ${requireFromDsh('@deepseek-ai/dsh-client-ui-theme/package.json').version} -->`,
  '| 令牌 | 源声明值 | 源表 |',
  '| --- | --- | --- |',
  ...[...declarations].map(
    ([name, { value, css }]) => `| \`--${name}\` | \`${value.replaceAll('|', '\\|')}\` | \`${css}\` |`,
  ),
  '',
]
const pathOut = path.join(root, 'DESIGN.md')
const document = await readFile(pathOut, 'utf8')
const start = '<!-- tokens:start -->'
const end = '<!-- tokens:end -->'
if (!document.includes(start) || !document.includes(end)) throw new Error('DESIGN.md 缺少令牌区边界')
const updated = document.replace(new RegExp(`${start}[\\s\\S]*?${end}`), `${start}\n${lines.join('\n')}${end}`)
const prettierConfig = await resolveConfig(pathOut, { editorconfig: true })
if (!prettierConfig) throw new Error('未找到 DESIGN.md 的 Prettier 配置')
await writeFile(pathOut, await formatMarkdown(updated, { ...prettierConfig, filepath: pathOut }), 'utf8')
const baselinePath = path.join(root, 'docs/evidence/host-tokens.json')
await mkdir(path.dirname(baselinePath), { recursive: true })
await writeFile(
  baselinePath,
  `${JSON.stringify(
    {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      script: 'scripts/export-design-tokens.mjs',
      command: 'pnpm export:tokens',
      dshVersion: dshManifest.version,
      themeVersion: requireFromDsh('@deepseek-ai/dsh-client-ui-theme/package.json').version,
      commit,
      tree,
      worktreeDirty: worktreeDirtyAtStart,
      tokens: [...declarations].map(([name, { value, css }]) => ({ name: `--${name}`, value, css })),
    },
    null,
    2,
  )}\n`,
  'utf8',
)
console.log(`导出 ${declarations.size} 项 --dsw-alias-* 声明（${dshManifest.version}）`)
