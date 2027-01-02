import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { HIT_KIND_FIELDS } from '../../scripts/check-agpl.mjs'
import { screenshotManifestErrors } from '../../scripts/lib/screenshot-manifest.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const builtinCommands = new Set(['install', 'add', 'remove', 'exec', 'dlx', 'store', 'why', 'help'])
const HOST_RUN_REPORTS = new Set([
  'host-full-chain.json',
  'eval-full.json',
  'patch-rewrite-full.json',
  'host-mount-web.json',
  'transport-web.json',
])
const HOST_SCREENSHOT_LABELS: Record<string, string> = {
  'host-full-chain.json': '全链路',
  'eval-full.json': '评估',
  'patch-rewrite-full.json': '补丁与重写',
}

type JsonObject = Record<string, unknown>

const asObject = (value: unknown): JsonObject | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonObject) : null
const isString = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const isPositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0

const statOrNull = async (file: string) => {
  try {
    return await stat(file)
  } catch {
    return null
  }
}

const git = (repository: string, args: string[]): string | null => {
  try {
    return execFileSync('git', ['-C', repository, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return null
  }
}

const runGit = (repository: string, args: string[]) => {
  execFileSync('git', ['-C', repository, ...args], { stdio: 'ignore' })
}

// 只有运行时代码与静态资源会改变构建产物；脚本、测试、文档与包清单不使截图证据失效。
const PRODUCT_PATHS = ['src', 'locale', 'cordis.patch.yml', 'icon.svg']

const productTreeEntries = (repository: string, tree: string): Map<string, string> | null => {
  const output = git(repository, ['ls-tree', '-r', '--full-tree', tree, '--', ...PRODUCT_PATHS])
  if (output === null) return null
  const entries = new Map<string, string>()
  for (const line of output.split('\n')) {
    if (!line) continue
    const tab = line.indexOf('\t')
    if (tab < 0) continue
    entries.set(line.slice(tab + 1), line.slice(0, tab))
  }
  return entries
}

/**
 * 确定性证据门禁：docs/evidence 下每份 JSON 必须可追溯到生成命令/脚本/提交与提交树，
 * 截图为非空 PNG，全链路记录的浏览器错误与 390px 横向溢出为空，AGPL 结论带完整离线溯源字段。
 * `useGit: false` 供临时副本的变异测试使用（只跳过提交与树对象查询）。
 */
export async function checkEvidence(repository: string, { useGit = true } = {}): Promise<string[]> {
  const errors: string[] = []
  const shallow = useGit && git(repository, ['rev-parse', '--is-shallow-repository']) === 'true'
  const evidenceDir = path.join(repository, 'docs', 'evidence')
  const manifest = JSON.parse(await readFile(path.join(repository, 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>
  }
  const files = (await readdir(evidenceDir)).filter((name) => name.endsWith('.json')).toSorted()
  if (files.length === 0) errors.push('docs/evidence: 没有任何 JSON 证据')

  for (const file of files) {
    const relative = `docs/evidence/${file}`
    let parsed: unknown
    try {
      parsed = JSON.parse(await readFile(path.join(evidenceDir, file), 'utf8'))
    } catch (error) {
      errors.push(`${relative}: 不是合法 JSON（${error instanceof Error ? error.message : String(error)}）`)
      continue
    }
    const report = asObject(parsed)
    if (!report) {
      errors.push(`${relative}: 顶层必须是对象`)
      continue
    }
    if (report.schemaVersion !== 1) errors.push(`${relative}: schemaVersion 必须为 1`)
    if (!isString(report.generatedAt) || Number.isNaN(Date.parse(report.generatedAt))) {
      errors.push(`${relative}: 缺少合法的 generatedAt`)
    }

    if (!isString(report.script)) errors.push(`${relative}: 缺少生成脚本 script`)
    else {
      const scriptPath = path.resolve(repository, report.script)
      const inside =
        !path.relative(repository, scriptPath).startsWith('..') &&
        !path.isAbsolute(path.relative(repository, scriptPath))
      const scriptStat = await statOrNull(scriptPath)
      if (!inside || !scriptStat?.isFile()) errors.push(`${relative}: 生成脚本不存在（${report.script}）`)
    }

    if (!isString(report.command)) errors.push(`${relative}: 缺少生成命令 command`)
    else {
      const command = /^pnpm\s+(?:run\s+)?([a-z][\w:-]*)/.exec(report.command)
      const name = command?.[1]
      if (!name) errors.push(`${relative}: command 不是可复核的 pnpm 命令（${report.command}）`)
      else if (!builtinCommands.has(name) && !manifest.scripts?.[name]) {
        errors.push(`${relative}: command 引用了 package.json 中不存在的脚本 ${name}`)
      }
    }

    const commitOk = isString(report.commit) && /^[0-9a-f]{40,64}$/.test(report.commit)
    const treeOk = isString(report.tree) && /^[0-9a-f]{40,64}$/.test(report.tree)
    if (!commitOk) errors.push(`${relative}: 缺少合法的 commit`)
    if (!treeOk) errors.push(`${relative}: 缺少合法的 tree`)
    if (report.worktreeDirty !== false)
      errors.push(
        `${relative}: worktreeDirty 必须为 false，证据应来自已提交的代码树；请先提交代码，再运行 pnpm evidence:refresh 刷新证据`,
      )
    if (commitOk && treeOk && useGit) {
      const commit = String(report.commit)
      const tree = String(report.tree)
      const commitTree = git(repository, ['rev-parse', '--verify', '--quiet', `${commit}^{tree}`])
      let recordedTree: string | null = null
      if (commitTree !== null) {
        if (commitTree !== tree) errors.push(`${relative}: tree 与 commit ${commit} 的实际树对象不一致`)
        else recordedTree = tree
      } else {
        const treeType = git(repository, ['cat-file', '-t', tree])
        if (treeType === 'tree') recordedTree = tree
        else {
          if (shallow) {
            errors.push(
              `${relative}: 浅克隆缺少 commit ${commit} 或 tree ${tree} 对象，请以完整历史检出（fetch-depth: 0）后再校验证据`,
            )
          } else if (treeType !== null) {
            errors.push(`${relative}: tree ${tree} 不是树对象`)
          }
          // 完整仓库中 commit 与 tree 都可能已被压缩合并丢弃，此时保留记录、不误报。
        }
      }
      const headTree = git(repository, ['rev-parse', '--verify', '--quiet', 'HEAD^{tree}'])
      if (recordedTree !== null && headTree !== null) {
        const recordedEntries = productTreeEntries(repository, recordedTree)
        const currentEntries = productTreeEntries(repository, headTree)
        if (recordedEntries && currentEntries) {
          const changed: string[] = []
          const paths = new Set([...recordedEntries.keys(), ...currentEntries.keys()])
          for (const filePath of paths) {
            if (recordedEntries.get(filePath) !== currentEntries.get(filePath)) changed.push(filePath)
          }
          if (changed.length > 0) {
            const sorted = changed.toSorted()
            const preview = sorted.slice(0, 5).join('、')
            const more = sorted.length > 5 ? ` 等 ${sorted.length} 个文件` : ''
            errors.push(
              `${relative}: 产品路径与当前 HEAD 不一致（${preview}${more}）；请先提交代码，再运行 pnpm evidence:refresh 刷新证据`,
            )
          }
        }
      }
    }

    // 只有真实宿主/运行时证据需要声明桌面端验证边界；静态查重与纯令牌导出不运行界面。
    if (HOST_RUN_REPORTS.has(file)) {
      if (typeof report.testedDesktop !== 'boolean') errors.push(`${relative}: 缺少 testedDesktop 声明`)
      else if (report.testedDesktop === false && !isString(report.desktopReason)) {
        errors.push(`${relative}: testedDesktop 为 false 时必须写明 desktopReason`)
      }
    } else if (report.testedDesktop !== undefined && typeof report.testedDesktop !== 'boolean') {
      errors.push(`${relative}: testedDesktop 必须是布尔值`)
    }

    const screenshots = report.screenshots
    const screenshotLabel = HOST_SCREENSHOT_LABELS[file]
    if (screenshotLabel) {
      const manifestErrors = screenshotManifestErrors(file, Array.isArray(screenshots) ? screenshots : [])
      for (const error of manifestErrors) {
        errors.push(`${relative}: ${screenshotLabel}截图清单不一致（${error}）`)
      }
      if (report.consoleErrorCount !== 0) errors.push(`${relative}: consoleErrorCount 必须为 0`)
      if (!Array.isArray(report.consoleErrors) || report.consoleErrors.length !== 0) {
        errors.push(`${relative}: consoleErrors 必须为空`)
      }
      if (!Array.isArray(report.scriptErrors) || report.scriptErrors.length !== 0) {
        errors.push(`${relative}: scriptErrors 必须为空`)
      }
      if (!Array.isArray(report.horizontalOverflow390) || report.horizontalOverflow390.length !== 0) {
        errors.push(`${relative}: horizontalOverflow390 必须为空`)
      }
    }
    if (Array.isArray(screenshots)) {
      for (const entry of screenshots) {
        const shot = asObject(entry)
        const name = shot?.name
        if (!shot || !isString(name) || !/^[A-Za-z0-9._-]+\.png$/.test(name)) {
          errors.push(`${relative}: 截图条目缺少合法文件名`)
          continue
        }
        if (!isPositiveInteger(shot.width) || !isPositiveInteger(shot.height)) {
          errors.push(`${relative}: 截图 ${name} 缺少合法的 width/height`)
        }
        const bytes = await readFile(path.join(evidenceDir, name)).catch(() => null)
        if (
          !bytes ||
          bytes.length <= PNG_SIGNATURE.length ||
          !bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
        ) {
          errors.push(`${relative}: 截图 ${name} 不存在或不是非空 PNG`)
        }
      }
    }

    if (file === 'agpl-dedup.json') {
      for (const field of ['reproduce', 'comparisonTarget', 'conclusion']) {
        if (!isString(report[field])) errors.push(`${relative}: 缺少 AGPL 溯源字段 ${field}`)
      }
      if (!isPositiveInteger(report.upstreamFilesScanned)) {
        errors.push(`${relative}: upstreamFilesScanned 必须为正整数`)
      }
      if (!isPositiveInteger(report.ownSourceFilesScanned)) {
        errors.push(`${relative}: ownSourceFilesScanned 必须为正整数`)
      }
      if (!isPositiveInteger(report.ownStringLiteralsChecked)) {
        errors.push(`${relative}: ownStringLiteralsChecked 必须为正整数`)
      }
      const upstream = asObject(report.upstream)
      if (!upstream) errors.push(`${relative}: 缺少 upstream 来源对象`)
      else {
        for (const field of ['sourceUrl', 'revision', 'commit', 'tarballSha256']) {
          if (!isString(upstream[field])) errors.push(`${relative}: upstream.${field} 必须为非空字符串`)
        }
        if (isString(upstream.tarballSha256) && !/^[0-9a-f]{64}$/.test(upstream.tarballSha256)) {
          errors.push(`${relative}: upstream.tarballSha256 应为小写 SHA-256`)
        }
        if (!isPositiveInteger(upstream.tarballBytes)) {
          errors.push(`${relative}: upstream.tarballBytes 必须为正整数`)
        }
      }
      if (!Array.isArray(report.verbatimHits) || !Array.isArray(report.proseHits)) {
        errors.push(`${relative}: verbatimHits 与 proseHits 必须为数组`)
      } else if (report.proseHits.length !== 0) {
        errors.push(`${relative}: proseHits 非空，存在非单 token 的逐字命中，需人工复核`)
      }
      if (Array.isArray(report.verbatimHits)) {
        const hits = report.verbatimHits
        const countKind = (kind: string) => hits.filter((hit) => asObject(hit)?.kind === kind).length
        for (const [kind, field] of Object.entries(HIT_KIND_FIELDS)) {
          if (report[field] !== countKind(kind)) {
            errors.push(`${relative}: ${field} 应等于 verbatimHits 中 kind=${kind} 的数量`)
          }
        }
      }
    }
  }
  return errors
}

test('证据门禁：截图、脚本、命令、提交树与 AGPL 溯源均可回溯', async () => {
  assert.deepEqual(await checkEvidence(root), [])
})

test('证据门禁：缺截图、缺脚本、出现控制台错误或缺 AGPL 溯源字段都会报错', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'po-evidence-'))
  try {
    await cp(path.join(root, 'scripts'), path.join(directory, 'scripts'), { recursive: true })
    await cp(path.join(root, 'package.json'), path.join(directory, 'package.json'))
    await cp(path.join(root, 'docs', 'evidence'), path.join(directory, 'docs', 'evidence'), { recursive: true })
    assert.deepEqual(await checkEvidence(directory, { useGit: false }), [])

    await rm(path.join(directory, 'docs', 'evidence', 'result-light-390.png'))
    const missingPng = await checkEvidence(directory, { useGit: false })
    assert.ok(
      missingPng.some((error) => error.includes('截图 result-light-390.png 不存在或不是非空 PNG')),
      missingPng.join('\n'),
    )

    await rm(path.join(directory, 'scripts', 'capture-host-chain.mjs'))
    const missingScript = await checkEvidence(directory, { useGit: false })
    assert.ok(
      missingScript.some((error) => error.includes('生成脚本不存在（scripts/capture-host-chain.mjs）')),
      missingScript.join('\n'),
    )

    const chainPath = path.join(directory, 'docs', 'evidence', 'host-full-chain.json')
    const chain = JSON.parse(await readFile(chainPath, 'utf8')) as JsonObject
    await writeFile(chainPath, `${JSON.stringify({ ...chain, consoleErrorCount: 1, worktreeDirty: true }, null, 2)}\n`)
    const polluted = await checkEvidence(directory, { useGit: false })
    assert.ok(
      polluted.some((error) => error.includes('consoleErrorCount 必须为 0')),
      polluted.join('\n'),
    )
    assert.ok(
      polluted.some((error) => error.includes('worktreeDirty 必须为 false') && error.includes('pnpm evidence:refresh')),
      polluted.join('\n'),
    )

    const evalPath = path.join(directory, 'docs', 'evidence', 'eval-full.json')
    const evalReport = JSON.parse(await readFile(evalPath, 'utf8')) as JsonObject
    const evalShots = Array.isArray(evalReport.screenshots) ? evalReport.screenshots : []
    await writeFile(
      evalPath,
      `${JSON.stringify(
        { ...evalReport, screenshots: evalShots.filter((shot) => asObject(shot)?.name !== 'compare-verdict-1280.png') },
        null,
        2,
      )}\n`,
    )
    const missingShotEntry = await checkEvidence(directory, { useGit: false })
    assert.ok(
      missingShotEntry.some(
        (error) => error.includes('评估截图清单不一致') && error.includes('缺少截图：compare-verdict-1280.png'),
      ),
      missingShotEntry.join('\n'),
    )

    const agplPath = path.join(directory, 'docs', 'evidence', 'agpl-dedup.json')
    const agpl = JSON.parse(await readFile(agplPath, 'utf8')) as JsonObject
    const upstream = { ...(agpl.upstream as JsonObject) }
    delete upstream.tarballSha256
    agpl.upstream = upstream
    await writeFile(agplPath, `${JSON.stringify(agpl, null, 2)}\n`)
    const missingProvenance = await checkEvidence(directory, { useGit: false })
    assert.ok(
      missingProvenance.some((error) => error.includes('upstream.tarballSha256')),
      missingProvenance.join('\n'),
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

const writeEvidenceFixture = (directory: string, commit: string, tree: string) =>
  writeFile(
    path.join(directory, 'docs', 'evidence', 'sample.json'),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        generatedAt: '2026-12-30T00:00:00.000Z',
        script: 'scripts/evidence.mjs',
        command: 'pnpm run evidence',
        commit,
        tree,
        worktreeDirty: false,
      },
      null,
      2,
    )}\n`,
  )

test('证据门禁：提交不是 HEAD 祖先但 tree 一致时通过，tree 不一致或浅克隆缺对象时报错', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'po-evidence-git-'))
  const clone = await mkdtemp(path.join(tmpdir(), 'po-evidence-shallow-'))
  try {
    await mkdir(path.join(directory, 'scripts'), { recursive: true })
    await mkdir(path.join(directory, 'docs', 'evidence'), { recursive: true })
    await writeFile(
      path.join(directory, 'package.json'),
      JSON.stringify({ scripts: { evidence: 'node scripts/evidence.mjs' } }),
    )
    await writeFile(path.join(directory, 'scripts', 'evidence.mjs'), '// 测试夹具\n')
    runGit(directory, ['init', '-q', '-b', 'main'])
    runGit(directory, ['config', 'user.email', 'evidence@example.com'])
    runGit(directory, ['config', 'user.name', 'Evidence Test'])
    runGit(directory, ['add', '.'])
    runGit(directory, ['commit', '-q', '-m', 'initial'])
    const baseCommit = String(git(directory, ['rev-parse', 'HEAD']))
    const baseTree = String(git(directory, ['rev-parse', 'HEAD^{tree}']))
    await writeEvidenceFixture(directory, baseCommit, baseTree)
    runGit(directory, ['add', '.'])
    runGit(directory, ['commit', '-q', '-m', 'evidence'])
    assert.deepEqual(await checkEvidence(directory), [])

    runGit(directory, ['checkout', '-q', '--orphan', 'side'])
    await writeFile(path.join(directory, 'side.txt'), 'side\n')
    runGit(directory, ['add', '.'])
    runGit(directory, ['commit', '-q', '-m', 'side'])
    const sideCommit = String(git(directory, ['rev-parse', 'HEAD']))
    const sideTree = String(git(directory, ['rev-parse', 'HEAD^{tree}']))
    runGit(directory, ['checkout', '-q', 'main'])

    await writeEvidenceFixture(directory, sideCommit, sideTree)
    assert.deepEqual(await checkEvidence(directory), [], '非祖先提交只要 tree 一致就应通过')

    await writeEvidenceFixture(directory, sideCommit, baseTree)
    const mismatch = await checkEvidence(directory)
    assert.ok(
      mismatch.some((error) => error.includes(`tree 与 commit ${sideCommit} 的实际树对象不一致`)),
      mismatch.join('\n'),
    )

    await writeEvidenceFixture(directory, baseCommit, baseTree)
    execFileSync('git', ['clone', '-q', '--depth', '1', pathToFileURL(directory).href, clone], { stdio: 'ignore' })
    const shallow = await checkEvidence(clone)
    assert.ok(
      shallow.some((error) => error.includes('浅克隆') && error.includes('fetch-depth: 0')),
      shallow.join('\n'),
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
    await rm(clone, { recursive: true, force: true })
  }
})

test('证据门禁：产品代码变化后旧证据报错，只改文档、脚本与包清单时通过', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'po-evidence-fresh-'))
  try {
    await mkdir(path.join(directory, 'src'), { recursive: true })
    await mkdir(path.join(directory, 'scripts'), { recursive: true })
    await mkdir(path.join(directory, 'docs', 'evidence'), { recursive: true })
    await writeFile(
      path.join(directory, 'package.json'),
      JSON.stringify({ scripts: { evidence: 'node scripts/evidence.mjs' } }),
    )
    await writeFile(path.join(directory, 'scripts', 'evidence.mjs'), '// 测试夹具\n')
    await writeFile(path.join(directory, 'src', 'app.ts'), 'export const value = 1\n')
    runGit(directory, ['init', '-q', '-b', 'main'])
    runGit(directory, ['config', 'user.email', 'evidence@example.com'])
    runGit(directory, ['config', 'user.name', 'Evidence Test'])
    runGit(directory, ['add', '.'])
    runGit(directory, ['commit', '-q', '-m', 'initial'])
    const baseCommit = String(git(directory, ['rev-parse', 'HEAD']))
    const baseTree = String(git(directory, ['rev-parse', 'HEAD^{tree}']))
    await writeEvidenceFixture(directory, baseCommit, baseTree)
    runGit(directory, ['add', '.'])
    runGit(directory, ['commit', '-q', '-m', 'evidence'])
    assert.deepEqual(await checkEvidence(directory), [])

    await writeFile(path.join(directory, 'docs', 'README.md'), '# 文档\n')
    await writeFile(path.join(directory, 'scripts', 'evidence.mjs'), '// 测试夹具更新\n')
    await writeFile(
      path.join(directory, 'package.json'),
      JSON.stringify({ scripts: { evidence: 'node scripts/evidence.mjs', other: 'node -v' } }),
    )
    runGit(directory, ['add', '.'])
    runGit(directory, ['commit', '-q', '-m', 'docs-scripts'])
    assert.deepEqual(await checkEvidence(directory), [], '只改文档、脚本与包清单不应使证据失效')

    await writeFile(path.join(directory, 'src', 'app.ts'), 'export const value = 2\n')
    runGit(directory, ['add', '.'])
    runGit(directory, ['commit', '-q', '-m', 'change-product'])
    const stale = await checkEvidence(directory)
    assert.ok(
      stale.some(
        (error) =>
          error.includes('产品路径与当前 HEAD 不一致') &&
          error.includes('src/app.ts') &&
          error.includes('pnpm evidence:refresh'),
      ),
      stale.join('\n'),
    )

    const headCommit = String(git(directory, ['rev-parse', 'HEAD']))
    const headTree = String(git(directory, ['rev-parse', 'HEAD^{tree}']))
    await writeEvidenceFixture(directory, headCommit, headTree)
    runGit(directory, ['add', '.'])
    runGit(directory, ['commit', '-q', '-m', 'refresh-evidence'])
    assert.deepEqual(await checkEvidence(directory), [])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
