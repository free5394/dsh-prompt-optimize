import assert from 'node:assert/strict'
import { cp, mkdtemp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { AGENT_TOOL_NAMES, CONFIG_DEFAULTS, CONFIG_KEYS, SKILL_NAMES } from '../src/shared/contract.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const livingDocs = [
  'README.md',
  'DESIGN.md',
  'GLOSSARY.md',
  'docs/architecture.md',
  'docs/DETAIL.md',
  'docs/DETAIL.zh.md',
] as const
const adrDocs = ['docs/adr/0001-config-privacy-version.md', 'docs/adr/0002-dual-transport-streaming.md'] as const
const contractDocs = [...livingDocs, ...adrDocs]
const allowedDocs = new Set([
  'AGENTS.md',
  ...contractDocs,
  'docs/agents/domain.md',
  'docs/agents/issue-tracker.md',
  'docs/agents/plan-template.md',
  'docs/agents/review-checklist.md',
  'docs/agents/triage-labels.md',
])
const ignoredDirs = new Set(['node_modules', '.git', '.tmp', '.agents', '.idea', 'dist', 'coverage'])
const builtinCommands = new Set(['install', 'add', 'remove', 'exec', 'dlx', 'store', 'why', 'help'])

type Baseline = { dshVersion: string; themeVersion: string; tokens: { name: string; value: string; css: string }[] }
const code = (line: string) => [...line.matchAll(/`([^`\n]+)`/g)].flatMap((match) => (match[1] ? [match[1]] : []))
const same = (left: readonly string[], right: readonly string[]) => JSON.stringify(left) === JSON.stringify(right)
const lineWith = (text: string, marker: string) => text.split(/\r?\n/).find((line) => line.includes(marker))

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

async function markdownFiles(directory: string, base = directory): Promise<string[]> {
  const files: string[] = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!ignoredDirs.has(entry.name)) files.push(...(await markdownFiles(path.join(directory, entry.name), base)))
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(path.relative(base, path.join(directory, entry.name)).replaceAll('\\', '/'))
    }
  }
  return files
}

async function checkDocsSync(repository: string): Promise<string[]> {
  const errors: string[] = []
  const docs = new Map(
    await Promise.all(
      contractDocs.map(async (name) => [name, await readFile(path.join(repository, name), 'utf8')] as const),
    ),
  )
  const readme = docs.get('README.md') ?? ''
  const glossary = docs.get('GLOSSARY.md') ?? ''
  const design = docs.get('DESIGN.md') ?? ''
  const packageJson = JSON.parse(await readFile(path.join(repository, 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>
  }
  const configLine = lineWith(readme, '对外配置键（四个）：')
  if (!configLine) errors.push('README.md: 缺少对外配置键声明')
  else {
    const [keysPart = '', defaultsPart = ''] = configLine.split('；默认值依次为')
    if (!same(code(keysPart), CONFIG_KEYS))
      errors.push(`README.md: 配置键与导出常量不一致：${code(keysPart).join(', ')}`)
    if (!same(code(defaultsPart), Object.values(CONFIG_DEFAULTS).map(String)))
      errors.push('README.md: 配置默认值与导出常量不一致')
  }
  const toolLine = lineWith(readme, '预留 Agent 工具：')
  const skillLine = lineWith(readme, '预留 Skill：')
  if (!toolLine || !same(code(toolLine), AGENT_TOOL_NAMES)) errors.push('README.md: Agent 工具名与导出常量不一致')
  if (!skillLine || !same(code(skillLine), SKILL_NAMES)) errors.push('README.md: Skill 名与导出常量不一致')
  const glossaryLine = lineWith(glossary, '规划中的 Agent 工具名')
  if (!glossaryLine) errors.push('GLOSSARY.md: 缺少能力名称声明')
  else {
    const [toolsPart = '', skillsPart = ''] = glossaryLine.split('；Skill 名')
    if (!same(code(toolsPart), AGENT_TOOL_NAMES)) errors.push('GLOSSARY.md: Agent 工具名与导出常量不一致')
    if (!same(code(skillsPart), SKILL_NAMES)) errors.push('GLOSSARY.md: Skill 名与导出常量不一致')
  }

  for (const [document, text] of docs) {
    for (const match of text.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const href = match[1]
      if (!href || /^(?:https?:|mailto:|data:|#)/.test(href)) continue
      const clean = decodeURIComponent(href.split('#')[0]?.split('?')[0] ?? '')
      if (!(await exists(path.resolve(repository, path.dirname(document), clean))))
        errors.push(`${document}: 链接目标不存在 ${href}`)
    }
    for (const token of code(text)) {
      const command = /^pnpm(?:\s+run)?\s+([a-z][\w:-]*)(?:\s|$)/.exec(token)
      if (command?.[1]) {
        if (!builtinCommands.has(command[1]) && !packageJson.scripts?.[command[1]])
          errors.push(`${document}: package.json 缺少命令 ${command[1]}`)
        continue
      }
      const pathLike =
        /^(?:\.\/)?(?:docs|scripts|src|tests|locale|dist|\.github)\//.test(token) ||
        /^(?:README\.md|DESIGN\.md|GLOSSARY\.md|AGENTS\.md|package\.json|cordis\.patch\.yml|icon\.svg)$/.test(token)
      if (!pathLike || token.includes('*') || token.includes('${')) continue
      const clean = token.split('#')[0]?.split('?')[0] ?? token
      const found =
        (await exists(path.resolve(repository, clean))) ||
        (await exists(path.resolve(repository, path.dirname(document), clean)))
      if (!found) errors.push(`${document}: 引用路径不存在 ${token}`)
    }
  }

  const baseline = JSON.parse(
    await readFile(path.join(repository, 'docs/evidence/host-tokens.json'), 'utf8'),
  ) as Baseline
  if (
    !design.includes(
      `<!-- @deepseek-ai/dsh ${baseline.dshVersion} · @deepseek-ai/dsh-client-ui-theme ${baseline.themeVersion} -->`,
    )
  )
    errors.push('DESIGN.md: 令牌基线版本不一致')
  const block = design.match(/<!-- tokens:start -->([\s\S]*?)<!-- tokens:end -->/)?.[1] ?? ''
  const rows = [...block.matchAll(/^\|\s*`(--dsw-alias-[^`]+)`\s*\|\s*`([^`]*)`\s*\|\s*`([^`]+)`\s*\|$/gm)].map(
    (match) => ({
      name: match[1],
      value: match[2]?.replaceAll('\\|', '|'),
      css: match[3],
    }),
  )
  if (rows.length !== baseline.tokens.length)
    errors.push(`DESIGN.md: 令牌数量 ${rows.length} 与导出基线 ${baseline.tokens.length} 不一致`)
  for (const [index, token] of baseline.tokens.entries()) {
    const row = rows[index]
    if (!row || row.name !== token.name || row.value !== token.value || row.css !== token.css)
      errors.push(`DESIGN.md: 令牌 ${token.name} 与导出基线不一致`)
  }

  for (const file of await markdownFiles(repository)) {
    if (!allowedDocs.has(file) && !file.startsWith('docs/dev/'))
      errors.push(
        `发现白名单外野生说明文档：${file}（允许：${[...allowedDocs].join('、')}、docs/dev/**；临时稿放 .tmp/，见 AGENTS.md 文档同更与快照纪律）`,
      )
  }
  return errors
}

async function fixture(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'po-docs-'))
  for (const file of [...contractDocs, 'package.json']) {
    await mkdir(path.dirname(path.join(directory, file)), { recursive: true })
    await cp(path.join(root, file), path.join(directory, file))
  }
  await cp(path.join(root, 'docs/evidence'), path.join(directory, 'docs/evidence'), { recursive: true })
  await mkdir(path.join(directory, 'docs/dev'), { recursive: true })
  await mkdir(path.join(directory, 'src/client/primitives'), { recursive: true })
  await mkdir(path.join(directory, 'src/client/workbench'), { recursive: true })
  await mkdir(path.join(directory, 'scripts/lib'), { recursive: true })
  await cp(path.join(root, 'src/client/styles.ts'), path.join(directory, 'src/client/styles.ts'))
  await cp(
    path.join(root, 'src/client/workbench/extra-styles.css'),
    path.join(directory, 'src/client/workbench/extra-styles.css'),
  )
  await cp(path.join(root, 'scripts/build-styles.mjs'), path.join(directory, 'scripts/build-styles.mjs'))
  await cp(path.join(root, 'scripts/capture-eval.mjs'), path.join(directory, 'scripts/capture-eval.mjs'))
  await cp(
    path.join(root, 'scripts/lib/screenshot-manifest.mjs'),
    path.join(directory, 'scripts/lib/screenshot-manifest.mjs'),
  )
  await cp(path.join(root, 'scripts/agpl-allowlist.json'), path.join(directory, 'scripts/agpl-allowlist.json'))
  await cp(path.join(root, 'docs/preview.svg'), path.join(directory, 'docs/preview.svg'))
  await cp(path.join(root, 'locale'), path.join(directory, 'locale'), { recursive: true })
  await cp(path.join(root, 'cordis.patch.yml'), path.join(directory, 'cordis.patch.yml'))
  await cp(path.join(root, 'icon.svg'), path.join(directory, 'icon.svg'))
  return directory
}

test('活文档、ADR、命令、路径、契约与宿主令牌基线与仓库一致', async () => {
  assert.deepEqual(await checkDocsSync(root), [])
})

test('失效路径、伪造命令和野生说明文档会失败', async () => {
  const directory = await fixture()
  try {
    assert.deepEqual(await checkDocsSync(directory), [])
    const readmePath = path.join(directory, 'README.md')
    const readme = await readFile(readmePath, 'utf8')
    await writeFile(
      readmePath,
      `${readme}\n[失效链接](./docs/missing.md)\n\`pnpm not-a-script\`\n\`scripts/missing.mjs\`\n`,
    )
    const adrPath = path.join(directory, 'docs/adr/0002-dual-transport-streaming.md')
    const adr = await readFile(adrPath, 'utf8')
    await writeFile(adrPath, `${adr}\n[失效 ADR 链接](../missing.md)\n\`pnpm not-a-script\`\n`)
    await writeFile(path.join(directory, 'docs/wild.md'), '# 野生设计稿\n')
    await writeFile(path.join(directory, 'docs/adr/9999-wild.md'), '# 野生 ADR\n')
    const errors = await checkDocsSync(directory)
    assert.ok(errors.some((error) => error.includes('链接目标不存在 ./docs/missing.md')))
    assert.ok(errors.some((error) => error.includes('docs/adr/0002-dual-transport-streaming.md: 链接目标不存在')))
    assert.ok(
      errors.some((error) => error.includes('docs/adr/0002-dual-transport-streaming.md: package.json 缺少命令')),
    )
    assert.ok(errors.some((error) => error.includes('package.json 缺少命令 not-a-script')))
    assert.ok(errors.some((error) => error.includes('引用路径不存在 scripts/missing.mjs')))
    assert.ok(errors.some((error) => error.includes('野生说明文档：docs/wild.md')))
    assert.ok(errors.some((error) => error.includes('野生说明文档：docs/adr/9999-wild.md')))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('文档声明的配置、能力名或令牌漂移会失败', async () => {
  const directory = await fixture()
  try {
    const readmePath = path.join(directory, 'README.md')
    const readme = await readFile(readmePath, 'utf8')
    await writeFile(
      readmePath,
      readme.replace('`persistHistory`', '`persistHistoryX`').replace('`prompt_evaluate`', '`prompt_evaluate_v2`'),
    )
    const designPath = path.join(directory, 'DESIGN.md')
    const design = await readFile(designPath, 'utf8')
    await writeFile(designPath, design.replace('`var(--dsw-static-neutral-bluish-950)`', '`#000000`'))
    const errors = await checkDocsSync(directory)
    assert.ok(errors.some((error) => error.includes('配置键与导出常量不一致')))
    assert.ok(errors.some((error) => error.includes('Agent 工具名与导出常量不一致')))
    assert.ok(errors.some((error) => error.includes('导出基线不一致')))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
