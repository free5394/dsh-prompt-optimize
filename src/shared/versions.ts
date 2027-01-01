import type { PromptMode, UsageSummary } from './contract.ts'

/** 版本来源：首次优化、定向迭代、应用精确补丁、评估驱动重写，或从旧链复制的版本。 */
export type VersionSource = 'optimize' | 'iterate' | 'copy' | 'patch' | 'rewrite'

/** 不可变版本节点；generatedContent 一经写入不再修改，手工微调只写入 editedContent。 */
export type VersionNode = {
  id: string
  chainId: string
  /** 链内递增序号，从 1 开始。 */
  version: number
  /** 该版本的直接来源节点；首次优化为 null（来源即原文）。 */
  previousId: string | null
  source: VersionSource
  templateId: string
  mode: PromptMode
  provider: string
  model: string
  generatedContent: string
  /** 手工微调后的生效文本；未微调时不存在。 */
  editedContent?: string
  aborted: boolean
  createdAt: number
  usage: UsageSummary | null
  durationMs: number | null
  ttftMs: number | null
  /** 生成该版本时的思考过程；仅模型生成/迭代产出时存在，复制新链不继承。 */
  reasoning?: string
  /** 仅 source === 'copy' 时存在：记录从哪条链的哪个版本复制而来。 */
  copiedFrom?: { chainId: string; version: number }
  /** 仅 source === 'iterate' 时存在：触发本次迭代的用户修改意见。 */
  feedback?: string
  /** 仅 source === 'patch' 时存在：本次精确命中的补丁 ID 列表。 */
  patchIds?: string[]
}

export type VersionChain = {
  id: string
  originalPrompt: string
  mode: PromptMode
  versions: readonly VersionNode[]
  createdAt: number
  updatedAt: number
}

/** Diff 对比基准：上一版本（previousId 指向的节点或原文）、原文，或当前版本的生成原文。 */
export type DiffBase = 'previous' | 'original' | 'generated'
