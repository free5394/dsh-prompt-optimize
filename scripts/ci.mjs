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

/** 从起始目录向上找到可复用的 node_modules/.bin；git worktree 通常没有自己的依赖目录。 */
export function findToolBin(start = root) {
  let current = path.resolve(start)
  for (;;) {
    const candidate = path.join(current, 'node_modules', '.bin')
    if (existsSync(candidate)) return candidate
    const parent = path.dirname(current)
    if (parent === current) return null
    current = parent
  }
}

/** 宿主可能注入 Git 目录变量；CI 的各步骤都应在当前仓库上下文运行，并优先使用已安装的开发工具。 */
export function ciEnvironment(source = process.env, start = root) {
  const environment = { ...source }
  delete environment.GIT_DIR
  delete environment.GIT_WORK_TREE
  const toolBin = findToolBin(start)
  if (toolBin) {
    const pathKey = Object.keys(environment).find((name) => name.toLowerCase() === 'path') ?? 'PATH'
    environment[pathKey] = environment[pathKey] ? `${toolBin}${path.delimiter}${environment[pathKey]}` : toolBin
  }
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
  const toolBin = findToolBin(root)
  const hasPrettier =
    toolBin && ['prettier', 'prettier.cmd', 'prettier.exe'].some((name) => existsSync(path.join(toolBin, name)))
  if (!hasPrettier) {
    console.error(`[ci] 找不到 prettier：从 ${root} 向上都没有 node_modules/.bin/prettier。`)
    console.error('请在主仓库根执行 pnpm install；worktree 会自动复用祖先目录的 node_modules/.bin，无需单独安装。')
    process.exitCode = 1
    return
  }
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
