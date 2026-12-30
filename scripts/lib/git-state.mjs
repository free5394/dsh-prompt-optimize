import { execFileSync } from 'node:child_process'

/** 读取仓库提交、提交树与脏状态；清除宿主的 GIT_DIR/GIT_WORK_TREE 以免指错仓库。ignore 里的仓库相对路径不计入脏状态。 */
export function readGitState(repository, { ignore = [] } = {}) {
  const env = { ...process.env }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE']) delete env[name]
  const git = (...args) => execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8', env }).trim()
  const exclusions = ignore.map((item) => item.replaceAll('\\', '/')).filter(Boolean)
  const statusArgs =
    exclusions.length > 0
      ? ['status', '--porcelain', '--', '.', ...exclusions.map((item) => `:(exclude)${item}`)]
      : ['status', '--porcelain']
  return {
    commit: git('rev-parse', 'HEAD'),
    tree: git('rev-parse', 'HEAD^{tree}'),
    worktreeDirty: git(...statusArgs).length > 0,
  }
}
