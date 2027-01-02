/**
 * 统一刷新 docs/evidence 证据：构建产物 → AGPL 查重 → 真实宿主截图与证据。
 * 运行：pnpm evidence:refresh（`DSH_PACKAGE_PATH` 缺省时自动搜索全局安装）。代码改动须先提交，证据才能绑定干净代码树。
 */
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { runPnpmSteps } from './ci.mjs'
import { readGitState } from './lib/git-state.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const EVIDENCE_REFRESH_STEPS = [
  'export:tokens',
  'build',
  'check:agpl',
  'capture:host',
  'capture:host:chain',
  'capture:eval',
  'capture:patch-rewrite',
  'capture:quick-entry',
  'verify:host',
  'probe:transport',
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

/** 某步骤失败后可复制的下一步命令；capture 套件只重拍对应套件，其余步骤需全量刷新。 */
export function nextEvidenceCommand(step) {
  const suite = Object.entries(EVIDENCE_SUITES).find(([, steps]) => steps.includes(step))?.[0]
  return suite ? `pnpm evidence:refresh --only=${suite}` : 'pnpm evidence:refresh'
}

/**
 * 依次执行证据步骤：capture:* 失败重试一次，其余步骤失败即停；返回首个最终失败的退出码。
 * 与 retryStart 按异常判定不同，这里按子进程退出码判定失败，因此保留独立循环。
 */
export async function runEvidenceSteps(steps, { runStep = (step) => runPnpmSteps([step]), onRetry } = {}) {
  for (const step of steps) {
    const attempts = step.startsWith('capture:') ? 2 : 1
    let status = 1
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      status = await runStep(step, attempt)
      if (status === 0) break
      if (attempt < attempts) await onRetry?.({ step, attempt, attempts, status })
    }
    if (status !== 0) return status
  }
  return 0
}

async function runRefresh() {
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
    console.error('[evidence] 请先提交代码改动，再重新运行：pnpm evidence:refresh')
    process.exitCode = 1
    return
  }
  let currentStep = ''
  const status = await runEvidenceSteps(steps, {
    runStep: (step) => {
      currentStep = step
      console.log(`[evidence] pnpm run ${step}`)
      const stepStatus = runPnpmSteps([step])
      if (stepStatus === 0 && step === 'export:tokens') {
        const state = readGitState(root, { ignore: ['docs/evidence'] })
        if (state.worktreeDirty) {
          console.error(
            '[evidence] export:tokens 更新了 DESIGN.md 令牌表；请先提交 DESIGN.md，再重新运行：pnpm evidence:refresh',
          )
          return 1
        }
      }
      return stepStatus
    },
    onRetry: ({ step, attempt, attempts }) => {
      console.error(`[evidence] ${step} 失败（第 ${attempt}/${attempts} 次），重试一次`)
    },
  })
  if (status !== 0) {
    console.error(`[evidence] 步骤 ${currentStep} 失败；修复后重新运行：${nextEvidenceCommand(currentStep)}`)
    process.exitCode = status
    return
  }
  console.log(`[evidence] ${EVIDENCE_REFRESH_NEXT_STEP}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runRefresh().catch((error) => {
    console.error(`[evidence] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
