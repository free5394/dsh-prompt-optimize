import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolvePnpm } from './lib/host-session.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 快速反馈回路：只跑格式化、静态检查、类型检查与不含证据门禁的单元测试，未提交改动也能通过。 */
export const CI_FAST_STEPS = ['format', 'lint', 'typecheck', 'test:fast']

/** 完整门禁中快速阶段之后的步骤：依赖构建产物或证据，只在快速阶段全部通过后执行。 */
export const CI_REMAINING_STEPS = [
  'build',
  'check:styles',
  'check:host-deps',
  'check:locale',
  'verify:prototype',
  'verify:agpl',
  'verify:evidence',
]

export const CI_STEPS = [...CI_FAST_STEPS, ...CI_REMAINING_STEPS]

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

/** 默认执行器：以继承 stdio 的方式运行单个 package.json 脚本并返回退出码。 */
export function defaultRunStep(step) {
  const pnpm = resolvePnpm()
  const environment = ciEnvironment(process.env)
  const result = spawnSync(pnpm.command, [...pnpm.prefix, 'run', step], {
    cwd: root,
    env: environment,
    stdio: 'inherit',
    shell: pnpm.shell ?? false,
  })
  if (result.error) throw result.error
  return result.status ?? 1
}

/** 按顺序执行 package.json 脚本，遇到首个失败即停止；返回该失败退出码，全部成功返回 0。 */
export function runPnpmSteps(steps, { onStep, runStep = defaultRunStep } = {}) {
  for (const step of steps) {
    onStep?.(step)
    const status = runStep(step)
    if (status !== 0) return status
  }
  return 0
}

/** 批量执行全部步骤并收集失败项，不因单个失败跳过后续步骤；status 为首个失败退出码。 */
export function runPnpmStepsBatch(steps, { onStep, runStep = defaultRunStep } = {}) {
  const failed = []
  for (const step of steps) {
    onStep?.(step)
    const status = runStep(step)
    if (status !== 0) failed.push({ step, status })
  }
  return { status: failed[0]?.status ?? 0, failed }
}

/**
 * 门禁执行计划：先批量跑快速阶段，任一项失败就汇总全部失败项并退出，不进入其余慢检查；
 * 快速阶段全部通过后，完整模式继续按顺序跑其余门禁（遇到首个失败即停）。
 */
export function runCheck({ fast = false, onStep, runStep = defaultRunStep, log = console.log } = {}) {
  const quick = runPnpmStepsBatch(CI_FAST_STEPS, { onStep, runStep })
  if (quick.failed.length > 0) {
    log(`[ci] 快速检查有 ${quick.failed.length} 项失败（共 ${CI_FAST_STEPS.length} 项）：`)
    for (const { step, status } of quick.failed) log(`  - ${step}（退出码 ${status}）`)
    return quick.status
  }
  if (fast) return 0
  return runPnpmSteps(CI_REMAINING_STEPS, { onStep, runStep })
}

function runCi(argv = process.argv.slice(2)) {
  const fast = argv.includes('--fast')
  const toolBin = findToolBin(root)
  const hasPrettier =
    toolBin && ['prettier', 'prettier.cmd', 'prettier.exe'].some((name) => existsSync(path.join(toolBin, name)))
  if (!hasPrettier) {
    console.error(`[ci] 找不到 prettier：从 ${root} 向上都没有 node_modules/.bin/prettier。`)
    console.error('请在主仓库根执行 pnpm install；worktree 会自动复用祖先目录的 node_modules/.bin，无需单独安装。')
    process.exitCode = 1
    return
  }
  const status = runCheck({ fast })
  if (status !== 0) process.exitCode = status
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) runCi()
