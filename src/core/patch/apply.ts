import type { PatchSuggestion } from '../../shared/evaluation.ts'

/** 补丁未能精确命中的原因；任何未命中都只记 skipped，绝不回退到模糊匹配。 */
export type PatchSkipReason = 'oldTextNotFound' | 'occurrenceOutOfRange' | 'noChange' | 'duplicateId'

export type PatchOutcome = {
  id: string
  status: 'applied' | 'skipped'
  reason?: PatchSkipReason
  /** 命中时实际替换的是第几次出现（1 起始）。 */
  occurrence?: number
  /** 未命中时的补充数据：文本实际出现次数。 */
  actualOccurrences?: number
}

export type ApplyPatchPlanResult = {
  /** 应用全部已选且精确命中的补丁后的文本；未命中的补丁不改变文本。 */
  text: string
  applied: PatchOutcome[]
  skipped: PatchOutcome[]
  /** 是否至少有一条补丁被应用且产生变化。 */
  changed: boolean
}

export type PatchMatch =
  { ok: true; index: number; occurrence: number } | { ok: false; reason: PatchSkipReason; actualOccurrences: number }

/** 找出 oldText 在当前文本中的全部非重叠出现位置（精确字符匹配，不做空白或大小写归一）。 */
export function findPatchOccurrences(text: string, oldText: string): number[] {
  if (oldText.length === 0) return []
  const positions: number[] = []
  let from = 0
  for (;;) {
    const index = text.indexOf(oldText, from)
    if (index === -1) break
    positions.push(index)
    from = index + oldText.length
  }
  return positions
}

/** 在给定文本上检查一条补丁能否按 oldText + occurrence 精确命中。 */
export function checkPatchMatch(text: string, patch: PatchSuggestion): PatchMatch {
  const positions = findPatchOccurrences(text, patch.oldText)
  if (positions.length === 0) return { ok: false, reason: 'oldTextNotFound', actualOccurrences: 0 }
  const occurrence = patch.occurrence
  if (!Number.isInteger(occurrence) || occurrence < 1 || occurrence > positions.length) {
    return { ok: false, reason: 'occurrenceOutOfRange', actualOccurrences: positions.length }
  }
  if (patch.newText === patch.oldText) {
    return { ok: false, reason: 'noChange', actualOccurrences: positions.length }
  }
  return { ok: true, index: positions[occurrence - 1]!, occurrence }
}

/**
 * 依次应用补丁计划：每条补丁基于上一条应用后的文本重新精确锚定，
 * 未命中的补丁记为 skipped 并附原因，不参与后续文本，也不做任何模糊替换。
 */
export function applyPatchPlan(
  text: string,
  patches: readonly PatchSuggestion[],
  selectedIds?: readonly string[],
): ApplyPatchPlanResult {
  const selected = selectedIds ? new Set(selectedIds) : null
  const seen = new Set<string>()
  let current = text
  const applied: PatchOutcome[] = []
  const skipped: PatchOutcome[] = []

  for (const patch of patches) {
    if (selected && !selected.has(patch.id)) continue
    if (seen.has(patch.id)) {
      skipped.push({ id: patch.id, status: 'skipped', reason: 'duplicateId' })
      continue
    }
    seen.add(patch.id)
    const match = checkPatchMatch(current, patch)
    if (!match.ok) {
      skipped.push({
        id: patch.id,
        status: 'skipped',
        reason: match.reason,
        actualOccurrences: match.actualOccurrences,
      })
      continue
    }
    current = `${current.slice(0, match.index)}${patch.newText}${current.slice(match.index + patch.oldText.length)}`
    applied.push({ id: patch.id, status: 'applied', occurrence: match.occurrence })
  }

  return { text: current, applied, skipped, changed: applied.length > 0 }
}
