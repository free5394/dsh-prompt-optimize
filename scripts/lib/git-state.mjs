import { execFileSync } from 'node:child_process'

/** 读取仓库提交与脏状态；清除宿主的 GIT_DIR/GIT_WORK_TREE 以免指错仓库。 */
export function readGitState(repository) {
  const env = { ...process.env }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE']) delete env[name]
  const git = (...args) => execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8', env }).trim()
  return { commit: git('rev-parse', 'HEAD'), worktreeDirty: git('status', '--porcelain').length > 0 }
}
