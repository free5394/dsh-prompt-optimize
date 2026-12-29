import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const CI_STEPS = [
  'format',
  'lint',
  'typecheck',
  'build',
  'check:styles',
  'test',
  'check:host-deps',
  'check:locale',
  'verify:prototype',
]

/** 宿主可能注入 Git 目录变量；CI 的各步骤都应在当前仓库上下文运行。 */
export function ciEnvironment(source = process.env) {
  const environment = { ...source }
  delete environment.GIT_DIR
  delete environment.GIT_WORK_TREE
  return environment
}

function resolvePnpm() {
  const script = process.env.npm_execpath
  if (script && existsSync(script)) {
    return /\.[cm]?js$/i.test(script)
      ? { command: process.execPath, prefix: [script] }
      : { command: script, prefix: [] }
  }
  return { command: process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', prefix: [], shell: true }
}

function runCi() {
  const pnpm = resolvePnpm()
  const environment = ciEnvironment(process.env)
  for (const step of CI_STEPS) {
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
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) runCi()
