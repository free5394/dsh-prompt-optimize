/**
 * 统一刷新 docs/evidence 证据：构建产物 → AGPL 查重 → 真实宿主截图与证据。
 * 运行：pnpm evidence:refresh（需 DSH_PACKAGE_PATH）。代码改动须先提交，证据才能绑定干净代码树。
 */
import path from 'node:path'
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
  'verify:evidence',
]

export const EVIDENCE_REFRESH_NEXT_STEP =
  '证据已刷新并通过 verify:evidence 检查：先把 docs/evidence/ 的变更单独提交（git add docs/evidence && git commit -m "chore(evidence): 刷新证据"），再运行 pnpm check 完成全量门禁。'

function runRefresh() {
  const gitState = readGitState(root, { ignore: ['docs/evidence'] })
  if (gitState.worktreeDirty) {
    console.error('[evidence] 工作树有未提交改动（docs/evidence 除外），证据必须绑定已提交的代码树。')
    console.error('[evidence] 请先提交代码改动，再重新运行 pnpm evidence:refresh。')
    process.exitCode = 1
    return
  }
  const status = runPnpmSteps(EVIDENCE_REFRESH_STEPS, { onStep: (step) => console.log(`[evidence] pnpm run ${step}`) })
  if (status !== 0) {
    process.exitCode = status
    return
  }
  console.log(`[evidence] ${EVIDENCE_REFRESH_NEXT_STEP}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) runRefresh()
