/**
 * 离线 AGPL 查重：把本仓库 src 目录的 .ts、src/client/messages.json 与 locale 目录的 .json 中的长字符串字面量
 * 与 prompt-optimizer@v2.19.4 全量文本做逐字比对。
 * 运行：pnpm run check:agpl -- --archive <上游 tar.gz>（先校验 SHA-256）或 --upstream <已解压目录>；
 * 不传参数时依次取环境变量 PO_AGPL_ARCHIVE / PO_AGPL_UPSTREAM 与默认缓存 ~/.cache/po-agpl/prompt-optimizer-2.19.4.tar.gz。
 * `--check` 只扫描不写 docs/evidence/agpl-dedup.json，供 pnpm check 门禁使用。
 * 全程不联网；上游归档来源与校验和记录在证据 JSON 中，供他人重新下载同一份归档复核。
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readGitState } from './lib/git-state.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export const UPSTREAM = {
  repository: 'linshenkx/prompt-optimizer',
  revision: 'v2.19.4',
  ref: 'refs/tags/v2.19.4',
  commit: 'd8f8d6242be8f90c110f5d954a8dba522730a38f',
  sourceUrl: 'https://github.com/linshenkx/prompt-optimizer/archive/refs/tags/v2.19.4.tar.gz',
  tarballSha256: '9f1a535b53bd2e21318e33910704aeb8e10dc7dac9c1f5b131ec5bf4030a936e',
  tarballBytes: 46556856,
}

export const DEFAULT_ARCHIVE = join(homedir(), '.cache', 'po-agpl', 'prompt-optimizer-2.19.4.tar.gz')
const ALLOWLIST_PATH = join(root, 'scripts', 'agpl-allowlist.json')

const exts = new Set(['.ts', '.tsx', '.js', '.mjs', '.vue', '.json', '.md', '.txt', '.yml', '.yaml', '.html', '.css'])
const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    let st
    try {
      st = statSync(full)
    } catch {
      continue
    }
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === '.git') continue
      walk(full, out)
    } else if (exts.has(name.slice(name.lastIndexOf('.')))) out.push(full)
  }
  return out
}
const norm = (value) =>
  value
    .replace(/\$\{[^}]*\}/g, '\u0000')
    .replace(/\s+/g, ' ')
    .trim()
const toPosix = (file) => relative(root, file).split(sep).join('/')
// 单 token 通用标识符（HTTP 头、ARIA 属性、i18n key 片段、字段名、错误码）以及带参数的 MIME 类型声明不算文案。
const isGenericToken = (value) =>
  /^[A-Za-z0-9_./:@{}()#%+\-=<>[\]'"]+$/.test(value) || /^[a-z]+\/[a-z0-9.+-]+;\s*[a-z-]+=[a-z0-9-]+$/i.test(value)

// 模板字符串里被误当成文案的代码片段（例如 `const close =`、`) const open =`），不属于自然语言文案。
const isCodeFragment = (value) => /^(?:[)\]};,]|const\b|let\b|var\b|function\b|return\b)/.test(value)

export function loadAllowlist(path = ALLOWLIST_PATH) {
  const parsed = JSON.parse(readFileSync(path, 'utf8'))
  if (!Array.isArray(parsed.values) || !parsed.values.every((value) => typeof value === 'string')) {
    throw new Error(`AGPL 白名单格式无效：${path} 需要字符串数组 values`)
  }
  return new Set(parsed.values)
}

export function classifyHit(value, allowlist = new Set()) {
  if (allowlist.has(value)) return 'allowlisted'
  if (isGenericToken(value)) return 'generic-token'
  if (isCodeFragment(value)) return 'code-fragment'
  return 'prose'
}

export function tarExtractArgs(archive, scratch, tarVersion) {
  // Windows 自带 bsdtar 需显式按 UTF-8 解析非 ASCII 文件名，否则含中文的路径会解压失败；
  // GNU tar 不识别 --options，且在当前 locale 下直接解压即可。
  return /bsdtar/i.test(tarVersion)
    ? ['--options', 'hdrcharset=UTF-8', '-xzf', archive, '-C', scratch]
    : ['-xzf', archive, '-C', scratch]
}

export function scanAgpl(upstreamDir, { allowlist = loadAllowlist() } = {}) {
  const gitState = readGitState(root, { ignore: ['docs/evidence'] })
  const upstreamFiles = walk(upstreamDir)
  const corpus = upstreamFiles.map((file) => {
    try {
      return norm(readFileSync(file, 'utf8'))
    } catch {
      return ''
    }
  })
  const corpusAll = corpus.join('\n\u0001\n')
  const sources = [
    ...walk(join(root, 'src')).filter((file) => file.endsWith('.ts') || file.endsWith('messages.json')),
    ...(existsSync(join(root, 'locale')) ? walk(join(root, 'locale')).filter((file) => file.endsWith('.json')) : []),
  ]
  const literals = []
  for (const file of sources) {
    const text = readFileSync(file, 'utf8')
    const re = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g
    let match
    while ((match = re.exec(text))) {
      const raw = match[1] ?? match[2] ?? match[3] ?? ''
      if (raw.includes('\u0000') || raw.length < 12) continue
      const value = norm(raw.replace(/\\n/g, ' ').replace(/\\'/g, "'").replace(/\\"/g, '"'))
      if (value.length < 12) continue
      literals.push({ file: toPosix(file), value })
    }
  }
  const unique = new Map()
  for (const item of literals) if (!unique.has(item.value)) unique.set(item.value, item.file)
  const checked = [...unique.entries()].filter(([value]) => value.split('\u0000').join('').trim().length >= 12)
  const hits = []
  for (const [value, file] of checked) {
    if (corpusAll.includes(value)) hits.push({ file, value, kind: classifyHit(value, allowlist) })
  }
  const proseHits = hits.filter((hit) => hit.kind === 'prose')
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    script: 'scripts/check-agpl.mjs',
    command: 'pnpm run check:agpl -- --archive <prompt-optimizer-2.19.4.tar.gz>',
    commit: gitState.commit,
    tree: gitState.tree,
    worktreeDirty: gitState.worktreeDirty,
    reproduce: `curl -L -o prompt-optimizer-2.19.4.tar.gz ${UPSTREAM.sourceUrl} && pnpm run check:agpl -- --archive prompt-optimizer-2.19.4.tar.gz`,
    comparisonTarget: `prompt-optimizer@${UPSTREAM.revision}（${UPSTREAM.repository} 源码归档，本地离线解包）`,
    upstream: UPSTREAM,
    upstreamFilesScanned: upstreamFiles.length,
    ownSourceFilesScanned: sources.length,
    ownStringLiteralsChecked: checked.length,
    verbatimHits: hits,
    genericTokenHits: hits.filter((hit) => hit.kind === 'generic-token').length,
    codeFragmentHits: hits.filter((hit) => hit.kind === 'code-fragment').length,
    allowlistedHits: hits.filter((hit) => hit.kind === 'allowlisted').length,
    proseHits,
    conclusion:
      proseHits.length === 0
        ? '未发现任何自然语言文案/提示词片段与上游 v2.19.4 逐字相同；命中的为通用技术标识符（HTTP 头、ARIA 属性、i18n key 片段、错误码、字段名、MIME 类型声明）、代码片段与白名单通用 UI 短标签，不构成 AGPL 文案复制。'
        : '存在非单 token 的文案片段逐字相同，需人工复核。',
    limits:
      '仅逐字比对字符串字面量；不覆盖改名后的算法结构相似性；通用技术词（如 JSON 字段名）若命中会在 verbatimHits 中列出供人工判断。',
  }
}

async function extractArchive(archive) {
  const bytes = await readFile(archive)
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (digest !== UPSTREAM.tarballSha256) {
    throw new Error(
      `上游归档 SHA-256 不匹配：期望 ${UPSTREAM.tarballSha256}，实际 ${digest}（${archive}，${bytes.byteLength} 字节）`,
    )
  }
  const scratch = await mkdtemp(join(tmpdir(), 'po-agpl-'))
  const version = spawnSync('tar', ['--version'], { encoding: 'utf8' })
  if (version.error) throw version.error
  const tarVersion = `${version.stdout ?? ''}\n${version.stderr ?? ''}`
  const result = spawnSync('tar', tarExtractArgs(archive, scratch, tarVersion), {
    encoding: 'utf8',
    env: { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'C.UTF-8' },
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`解压上游归档失败：${result.stderr || result.status}`)
  const entries = await readdir(scratch, { withFileTypes: true })
  const extracted = entries.find((entry) => entry.isDirectory())
  if (!extracted) throw new Error(`上游归档解压后没有目录：${archive}`)
  return { upstreamDir: join(scratch, extracted.name), cleanup: () => rm(scratch, { recursive: true, force: true }) }
}

function parseArgs(argv) {
  const options = {
    upstreamDir: null,
    archive: null,
    out: join(root, 'docs/evidence/agpl-dedup.json'),
    check: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--check') {
      options.check = true
      continue
    }
    const value = argv[index + 1]
    if (argv[index] === '--upstream') options.upstreamDir = resolve(String(value))
    else if (argv[index] === '--archive') options.archive = resolve(String(value))
    else if (argv[index] === '--out') options.out = resolve(String(value))
    else continue
    index += 1
  }
  return options
}

function resolveInput(options, environment = process.env) {
  if (options.upstreamDir || options.archive) return options
  if (environment.PO_AGPL_UPSTREAM) return { ...options, upstreamDir: resolve(environment.PO_AGPL_UPSTREAM) }
  if (environment.PO_AGPL_ARCHIVE) return { ...options, archive: resolve(environment.PO_AGPL_ARCHIVE) }
  if (existsSync(DEFAULT_ARCHIVE)) return { ...options, archive: DEFAULT_ARCHIVE }
  throw new Error(
    `未找到上游归档：请传入 --archive <tar.gz> 或 --upstream <已解压目录>，或把归档放到 ${DEFAULT_ARCHIVE}（下载：curl -fL -o ${DEFAULT_ARCHIVE} ${UPSTREAM.sourceUrl}）`,
  )
}

async function main() {
  const options = resolveInput(parseArgs(process.argv.slice(2)))
  if (options.upstreamDir && options.archive) throw new Error('--archive 与 --upstream 只能二选一')
  let cleanup = null
  try {
    let upstreamDir = options.upstreamDir
    if (options.archive) {
      const extracted = await extractArchive(options.archive)
      upstreamDir = extracted.upstreamDir
      cleanup = extracted.cleanup
    }
    const report = scanAgpl(upstreamDir)
    if (!options.check) {
      await mkdir(dirname(options.out), { recursive: true })
      await writeFile(options.out, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    }
    console.log(
      JSON.stringify({
        upstreamFiles: report.upstreamFilesScanned,
        literals: report.ownStringLiteralsChecked,
        hits: report.verbatimHits.length,
        genericTokenHits: report.genericTokenHits,
        codeFragmentHits: report.codeFragmentHits,
        allowlistedHits: report.allowlistedHits,
        proseHits: report.proseHits.length,
        checkOnly: options.check,
      }),
    )
    if (report.proseHits.length > 0) {
      for (const hit of report.proseHits.slice(0, 20)) console.log('HIT', hit.file, '=>', hit.value.slice(0, 80))
      process.exitCode = 1
    }
  } finally {
    if (cleanup) await cleanup()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
