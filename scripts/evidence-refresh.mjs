/**
 * 统一刷新 docs/evidence 证据：构建产物 → AGPL 查重 → 真实宿主截图与证据。
 * 运行：pnpm evidence:refresh（需 DSH_PACKAGE_PATH）。代码改动须先提交，证据才能绑定干净代码树。
 */
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { runPnpmSteps } from './ci.mjs'
import { readGitState } from './lib/git-state.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const EVIDENCE_REFRESH_STEPS = [
  'build',
  'check:agpl',
  'capture:host',
  'capture:host:chain',
  'capture:eval',
  'capture:patch-rewrite',
  'capture:quick-entry',
  'verify:evidence',
]

export const EVIDENCE_SUITES = {
  host: ['capture:host'],
  chain: ['capture:host:chain'],
  eval: ['capture:eval'],
  patch: ['capture:patch-rewrite'],
  quick: ['capture:quick-entry'],
}

const SHARED_EVIDENCE_PATTERN = /(^|\/)(messages\.json|styles\.ts|styles\.css)$/
const EVIDENCE_CHANGE_PATTERNS = {
  host: [/Workbench|ComparePane|ResultPane|VersionChainBar/],
  chain: [/VersionChain|ComparePane/],
  eval: [/EvaluationPane|useEvaluation|(^|\/)evaluation|capture-eval/],
  patch: [/Patch|patch-rewrite|ResultPane/],
  quick: [/quick-entry|QuickEntry|controller\.ts|capture-quick-entry/],
}

/** 按 git diff 的文件列表推断需要重拍的证据套件；命中共享文案/样式或无法归类时回退全量。 */
export function selectSuitesForChanges(files) {
  if (files.length === 0) return undefined
  if (files.some((file) => SHARED_EVIDENCE_PATTERN.test(file))) return undefined
  const suites = new Set()
  for (const file of files) {
    for (const [suite, patterns] of Object.entries(EVIDENCE_CHANGE_PATTERNS)) {
      if (patterns.some((pattern) => pattern.test(file))) suites.add(suite)
    }
  }
  return suites.size > 0 ? [...suites] : undefined
}

/** 全量刷新默认跑全部步骤；--only=host,eval 只重拍指定套件，但仍构建、查重并校验证据。 */
export function selectEvidenceSteps(argv = [], changedFiles) {
  if (argv.includes('--changed')) {
    const suites = selectSuitesForChanges(changedFiles ?? [])
    if (!suites) return EVIDENCE_REFRESH_STEPS
    return selectEvidenceSteps(['--only=' + suites.join(',')])
  }
  const only = argv.find((item) => item.startsWith('--only='))
  if (!only) {
    if (argv.includes('--only')) throw new Error('--only 需要写成 --only=host,eval 形式')
    return EVIDENCE_REFRESH_STEPS
  }
  const names = only
    .slice('--only='.length)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  if (names.length === 0) throw new Error('--only 至少需要一个证据套件')
  const captures = new Set()
  for (const name of names) {
    const steps = EVIDENCE_SUITES[name]
    if (!steps) throw new Error(`未知证据套件: ${name}（可选: ${Object.keys(EVIDENCE_SUITES).join('、')}）`)
    for (const step of steps) captures.add(step)
  }
  const captureSteps = new Set(Object.values(EVIDENCE_SUITES).flat())
  return EVIDENCE_REFRESH_STEPS.filter((step) => !captureSteps.has(step) || captures.has(step))
}

function readChangedFiles() {
  const base = execFileSync('git', ['rev-parse', '--verify', 'HEAD^'], { cwd: root, encoding: 'utf8' }).trim()
  return execFileSync('git', ['diff', '--name-only', `${base}..HEAD`], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

export const EVIDENCE_REFRESH_NEXT_STEP =
  '证据已刷新并通过 verify:evidence 检查：先把 docs/evidence/ 的变更单独提交（git add docs/evidence && git commit -m "chore(evidence): 刷新证据"），再运行 pnpm check 完成全量门禁。'

function runRefresh() {
  const argv = process.argv.slice(2)
  if (argv.includes('--list')) {
    console.log(`证据套件: ${Object.keys(EVIDENCE_SUITES).join('、')}`)
    return
  }
  let steps
  let changedFiles
  try {
    changedFiles = argv.includes('--changed') ? readChangedFiles() : undefined
    steps = selectEvidenceSteps(argv, changedFiles)
  } catch (error) {
    console.error(`[evidence] ${error.message}`)
    process.exitCode = 1
    return
  }
  if (argv.includes('--dry-run')) {
    if (changedFiles) console.log(`[evidence] 变更文件: ${changedFiles.join(', ') || '(none)'}`)
    console.log(`[evidence] 将运行: ${steps.join(' → ')}`)
    return
  }
  const gitState = readGitState(root, { ignore: ['docs/evidence'] })
  if (gitState.worktreeDirty) {
    console.error('[evidence] 工作树有未提交改动（docs/evidence 除外），证据必须绑定已提交的代码树。')
    console.error('[evidence] 请先提交代码改动，再重新运行 pnpm evidence:refresh。')
    process.exitCode = 1
    return
  }
  const status = runPnpmSteps(steps, { onStep: (step) => console.log(`[evidence] pnpm run ${step}`) })
  if (status !== 0) {
    process.exitCode = status
    return
  }
  console.log(`[evidence] ${EVIDENCE_REFRESH_NEXT_STEP}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) runRefresh()
