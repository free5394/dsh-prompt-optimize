/**
 * 统一刷新 docs/evidence 证据：构建产物 → AGPL 查重 → 真实宿主截图与证据。
 * 运行：pnpm evidence:refresh（需 DSH_PACKAGE_PATH）。代码改动须先提交，证据才能绑定干净代码树。
 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ciEnvironment } from './ci.mjs'
import { readGitState } from './lib/git-state.mjs'
import { resolvePnpm } from './lib/host-session.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const EVIDENCE_REFRESH_STEPS = [
  'build',
  'check:agpl',
  'capture:host',
  'capture:host:chain',
  'capture:eval',
  'capture:patch-rewrite',
]

export const EVIDENCE_REFRESH_NEXT_STEP =
  '证据已刷新：运行 pnpm check 通过后，把 docs/evidence/ 的变更单独提交（git add docs/evidence && git commit -m "chore(evidence): 刷新证据"）。'

function runRefresh() {
  const gitState = readGitState(root, { ignore: ['docs/evidence'] })
  if (gitState.worktreeDirty) {
    console.error('[evidence] 工作树有未提交改动（docs/evidence 除外），证据必须绑定已提交的代码树。')
    console.error('[evidence] 请先提交代码改动，再重新运行 pnpm evidence:refresh。')
    process.exitCode = 1
    return
  }
  const pnpm = resolvePnpm()
  const environment = ciEnvironment(process.env)
  for (const step of EVIDENCE_REFRESH_STEPS) {
    console.log(`[evidence] pnpm run ${step}`)
    const result = spawnSync(pnpm.command, [...pnpm.prefix, 'run', step], {
      cwd: root,
      env: environment,
      stdio: 'inherit',
      shell: pnpm.shell ?? false,
    })
    if (result.error) throw result.error
    if (result.status !== 0) {
      process.exitCode = result.status ?? 1
      return
    }
  }
  console.log(`[evidence] ${EVIDENCE_REFRESH_NEXT_STEP}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) runRefresh()
