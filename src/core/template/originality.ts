/** 模板原创性检查：与既有模板或同批条目连续重合达到窗口即判违规。 */
export type OriginalityEntry = { id: string; text: string }

export type OriginalityOverlap = {
  kind: 'cjk' | 'en'
  sample: string
  sourceId: string
}

export const CJK_WINDOW = 20
export const EN_WINDOW = 12

export class OriginalityError extends Error {
  readonly overlaps: OriginalityOverlap[]

  constructor(overlaps: OriginalityOverlap[]) {
    super(`Originality violation: ${overlaps.map((overlap) => `${overlap.kind}:${overlap.sample}`).join(', ')}`)
    this.name = 'OriginalityError'
    this.overlaps = overlaps
  }
}

function cjkWindows(text: string): Set<string> {
  const windows = new Set<string>()
  for (const run of text.match(/[\u4e00-\u9fff]+/g) ?? []) {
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
      overlaps.push({ kind: 'cjk', sample, sourceId: other.id })
      break
    }
  }
  const candidateEn = enWindows(candidate.text)
  const otherEn = enWindows(other.text)
  for (const sample of candidateEn) {
    if (otherEn.has(sample)) {
      overlaps.push({ kind: 'en', sample, sourceId: other.id })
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
    for (const peer of entries) {
      if (peer.id === entry.id) continue
      overlaps.push(...overlapsBetween(entry, peer))
    }
  }
  return overlaps
}

export function assertOriginal(entries: readonly OriginalityEntry[], corpus: readonly OriginalityEntry[] = []): void {
  const overlaps = findOriginalityViolations(entries, corpus)
  if (overlaps.length > 0) throw new OriginalityError(overlaps)
}
