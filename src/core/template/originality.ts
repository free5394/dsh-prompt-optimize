/** 模板原创性检查：与既有模板或同批条目连续重合达到窗口即判违规。 */
export type OriginalityEntry = { id: string; text: string }

export type OriginalityOverlap = {
  kind: 'cjk' | 'en'
  sample: string
  entryId: string
  sourceId: string
}

export const CJK_WINDOW = 20
export const EN_WINDOW = 12

export class OriginalityError extends Error {
  readonly overlaps: OriginalityOverlap[]

  constructor(overlaps: OriginalityOverlap[]) {
    super(
      `模板原创性校验未通过：${overlaps
        .map((overlap) => `${overlap.entryId} 与 ${overlap.sourceId}（${overlap.kind}：${overlap.sample}）`)
        .join('；')}`,
    )
    this.name = 'OriginalityError'
    this.overlaps = overlaps
  }
}

function cjkWindows(text: string): Set<string> {
  const windows = new Set<string>()
  // 先剥离空白与标点/符号，再提取连续汉字滑窗，避免插入标点绕过查重门禁。
  const stripped = text.replace(/[\s\p{P}\p{S}]+/gu, '')
  for (const run of stripped.match(/[\u4e00-\u9fff]+/g) ?? []) {
    for (let index = 0; index + CJK_WINDOW <= run.length; index += 1) {
      windows.add(run.slice(index, index + CJK_WINDOW))
    }
  }
  return windows
}

function enWindows(text: string): Set<string> {
  const windows = new Set<string>()
  // 按句末标点与换行切分成英文词段，只在同一段内取窗口，避免跨句拼接造成误报。
  for (const run of text.toLowerCase().split(/[.!?;:\n\r]+/)) {
    const words = run.match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? []
    for (let index = 0; index + EN_WINDOW <= words.length; index += 1) {
      windows.add(words.slice(index, index + EN_WINDOW).join(' '))
    }
  }
  return windows
}

function overlapsBetween(candidate: OriginalityEntry, other: OriginalityEntry): OriginalityOverlap[] {
  const overlaps: OriginalityOverlap[] = []
  const candidateCjk = cjkWindows(candidate.text)
  const otherCjk = cjkWindows(other.text)
  for (const sample of candidateCjk) {
    if (otherCjk.has(sample)) {
      overlaps.push({ kind: 'cjk', sample, entryId: candidate.id, sourceId: other.id })
      break
    }
  }
  const candidateEn = enWindows(candidate.text)
  const otherEn = enWindows(other.text)
  for (const sample of candidateEn) {
    if (otherEn.has(sample)) {
      overlaps.push({ kind: 'en', sample, entryId: candidate.id, sourceId: other.id })
      break
    }
  }
  return overlaps
}

/** 检查候选条目与语料（以及候选之间）是否存在连续重合。 */
export function findOriginalityViolations(
  entries: readonly OriginalityEntry[],
  corpus: readonly OriginalityEntry[] = [],
): OriginalityOverlap[] {
  const overlaps: OriginalityOverlap[] = []
  for (const entry of entries) {
    for (const other of corpus) overlaps.push(...overlapsBetween(entry, other))
  }
  // 同批条目仅做单向 i < j 互查，避免同一对重合被重复上报两次。
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      overlaps.push(...overlapsBetween(entries[i]!, entries[j]!))
    }
  }
  return overlaps
}

export function assertOriginal(entries: readonly OriginalityEntry[], corpus: readonly OriginalityEntry[] = []): void {
  const overlaps = findOriginalityViolations(entries, corpus)
  if (overlaps.length > 0) throw new OriginalityError(overlaps)
}
