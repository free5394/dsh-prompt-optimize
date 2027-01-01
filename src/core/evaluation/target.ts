import { activeVersion, type WorkbenchState } from '../state/workbench.ts'
import { effectiveContent } from '../state/versions.ts'
import type { EvaluationTarget } from '../../shared/evaluation.ts'

export type ResolvedEvaluationTarget = {
  /** 当前生效文本：版本用 editedContent ?? generatedContent，原文用 originalPrompt，无链时用输入框。 */
  text: string
  target: EvaluationTarget
  chainId?: string
  versionId?: string
  /** 界面引用标签：v1 / 原文 / 输入。 */
  refLabel: string
  versionNumber?: number
}

/**
 * 解析当前评估对象：有版本链时优先当前查看版本，其次原文；无链时评估输入框。
 * 评估对象与历史链 id 绑定，便于评估记录随链持久化并在恢复历史时回填。
 */
export function resolveEvaluationTarget(state: WorkbenchState): ResolvedEvaluationTarget {
  const chain = state.chain
  if (chain && chain.versions.length > 0) {
    const version = activeVersion(state)
    if (version) {
      return {
        text: effectiveContent(version),
        target: 'version',
        chainId: chain.id,
        versionId: version.id,
        refLabel: `v${version.version}`,
        versionNumber: version.version,
      }
    }
    return { text: chain.originalPrompt, target: 'original', chainId: chain.id, refLabel: 'original' }
  }
  return { text: state.input, target: 'input', refLabel: 'input' }
}

/**
 * 补丁应用基准：始终锚定当前查看对象的生效文本（版本取 editedContent ?? generatedContent），
 * 而不是评估当时的快照或未微调原文；版本 id 用于把新版本挂到当前版本之后。
 */
export function resolvePatchAnchor(state: WorkbenchState): { text: string; versionId: string | null } {
  const resolved = resolveEvaluationTarget(state)
  return {
    text: resolved.text,
    versionId: resolved.target === 'version' ? (resolved.versionId ?? null) : null,
  }
}

/** 解析某条评估记录当时所评的对象，用于过期判定与报告页脚引用标签。 */
export function resolveEvaluationTargetForRecord(
  record: { target?: EvaluationTarget; chainId?: string; versionId?: string },
  state: WorkbenchState,
): ResolvedEvaluationTarget {
  const target = record.target ?? 'input'
  if (target === 'original') {
    return { text: '', target: 'original', chainId: record.chainId, refLabel: 'original' }
  }
  if (target === 'version') {
    const version = record.versionId ? state.chain?.versions.find((item) => item.id === record.versionId) : undefined
    if (version) {
      return {
        text: effectiveContent(version),
        target: 'version',
        chainId: record.chainId,
        versionId: version.id,
        refLabel: `v${version.version}`,
        versionNumber: version.version,
      }
    }
    return { text: '', target: 'version', chainId: record.chainId, versionId: record.versionId, refLabel: 'v' }
  }
  return { text: '', target: 'input', refLabel: 'input' }
}
