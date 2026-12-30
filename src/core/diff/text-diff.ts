/** 词/字级纯文本差异：CJK 按单字、拉丁词与数字按词、空白按连续段、其余标点按单字符切分。 */
export type DiffSegmentType = 'same' | 'add' | 'del'
export type DiffSegment = { type: DiffSegmentType; text: string }

const TOKEN_PATTERN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]|[A-Za-z0-9_]+|\s+|[^\s]/gu
/** 单段 LCS 的规模上限（n*m 格）；超过时改用唯一锚点分段，避免二次方内存拖垮界面。 */
const LCS_CELL_LIMIT = 4_000_000
/** 大区间无唯一锚点时 Myers 精确差分的编辑距离预算；超出预算才退化为整段替换。 */
const MYERS_MAX_D = 1000

export function tokenizeText(text: string): string[] {
  return text.match(TOKEN_PATTERN) ?? []
}

function pushSegment(segments: DiffSegment[], type: DiffSegmentType, text: string): void {
  if (text.length === 0) return
  const last = segments[segments.length - 1]
  if (last && last.type === type) last.text += text
  else segments.push({ type, text })
}

function diffByLcs(before: readonly string[], after: readonly string[]): DiffSegment[] {
  const n = before.length
  const m = after.length
  const width = m + 1
  const table = new Uint32Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        before[i] === after[j]
          ? table[(i + 1) * width + j + 1]! + 1
          : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!)
    }
  }
  const segments: DiffSegment[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      pushSegment(segments, 'same', before[i]!)
      i += 1
      j += 1
    } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) {
      pushSegment(segments, 'del', before[i]!)
      i += 1
    } else {
      pushSegment(segments, 'add', after[j]!)
      j += 1
    }
  }
  while (i < n) pushSegment(segments, 'del', before[i++]!)
  while (j < m) pushSegment(segments, 'add', after[j++]!)
  return segments
}

type Anchor = { a: number; b: number }
type DiffOp = { type: DiffSegmentType; token: string }

/**
 * Myers O(ND) 最短编辑脚本（正向贪心 + 回溯表）；编辑距离超过 maxD 时返回 null。
 * 只用于「乘积超限且没有唯一锚点」的区间：重复 token 为主的大文本里，少量增删仍能得到精确的未变片段。
 */
function diffByMyers(a: readonly string[], b: readonly string[], maxD: number): DiffSegment[] | null {
  const n = a.length
  const m = b.length
  const limit = Math.min(n + m, maxD)
  const offset = limit + 1
  const v = new Int32Array(2 * offset + 1).fill(-1)
  v[offset + 1] = 0
  const trace: Int32Array[] = []
  let foundD = -1
  for (let d = 0; d <= limit && foundD < 0; d += 1) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x: number
      if (k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)) x = v[offset + k + 1]!
      else x = v[offset + k - 1]! + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) {
        x += 1
        y += 1
      }
      v[offset + k] = x
      if (x >= n && y >= m) {
        foundD = d
        break
      }
    }
  }
  if (foundD < 0) return null
  const ops: DiffOp[] = []
  let x = n
  let y = m
  for (let d = foundD; d > 0; d -= 1) {
    const previous = trace[d]!
    const k = x - y
    let prevK: number
    if (k === -d || (k !== d && previous[offset + k - 1]! < previous[offset + k + 1]!)) prevK = k + 1
    else prevK = k - 1
    const prevX = previous[offset + prevK]!
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      ops.push({ type: 'same', token: a[x - 1]! })
      x -= 1
      y -= 1
    }
    if (x === prevX) {
      ops.push({ type: 'add', token: b[y - 1]! })
      y -= 1
    } else {
      ops.push({ type: 'del', token: a[x - 1]! })
      x -= 1
    }
  }
  while (x > 0 && y > 0) {
    ops.push({ type: 'same', token: a[x - 1]! })
    x -= 1
    y -= 1
  }
  while (x > 0) {
    ops.push({ type: 'del', token: a[x - 1]! })
    x -= 1
  }
  while (y > 0) {
    ops.push({ type: 'add', token: b[y - 1]! })
    y -= 1
  }
  const segments: DiffSegment[] = []
  for (let index = ops.length - 1; index >= 0; index -= 1) {
    const op = ops[index]!
    pushSegment(segments, op.type, op.token)
  }
  return segments
}

/**
 * 在 [aLo, aHi) 与 [bLo, bHi) 中找「两侧都只出现一次」的 token 作为锚点，取 b 下标的最长递增子序列。
 * 唯一 token 不会被错配到重复片段里，因此锚点之间的未变内容能被完整保留。
 */
function uniqueAnchors(
  a: readonly string[],
  aLo: number,
  aHi: number,
  b: readonly string[],
  bLo: number,
  bHi: number,
): Anchor[] {
  const inA = new Map<string, number>()
  for (let i = aLo; i < aHi; i += 1) {
    const token = a[i]!
    inA.set(token, inA.has(token) ? -1 : i)
  }
  const inB = new Map<string, number>()
  for (let j = bLo; j < bHi; j += 1) {
    const token = b[j]!
    if (!inA.has(token)) continue
    inB.set(token, inB.has(token) ? -1 : j)
  }
  const pairs: Anchor[] = []
  for (let i = aLo; i < aHi; i += 1) {
    const token = a[i]!
    if (inA.get(token) !== i) continue
    const j = inB.get(token)
    if (j !== undefined && j >= 0) pairs.push({ a: i, b: j })
  }
  // 对 b 下标做 O(k log k) 的最长递增子序列，保证锚点顺序在两侧一致。
  const tails: number[] = []
  const prev: number[] = []
  for (let k = 0; k < pairs.length; k += 1) {
    const target = pairs[k]!.b
    let lo = 0
    let hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (pairs[tails[mid]!]!.b < target) lo = mid + 1
      else hi = mid
    }
    prev[k] = lo > 0 ? tails[lo - 1]! : -1
    tails[lo] = k
  }
  const chain: Anchor[] = []
  let k = tails.length > 0 ? tails[tails.length - 1]! : -1
  while (k >= 0) {
    chain.push(pairs[k]!)
    k = prev[k]!
  }
  return chain.toReversed()
}

function diffMiddle(
  a: readonly string[],
  aLo: number,
  aHi: number,
  b: readonly string[],
  bLo: number,
  bHi: number,
  out: DiffSegment[],
): void {
  const an = aHi - aLo
  const bn = bHi - bLo
  if (an === 0) {
    if (bn > 0) pushSegment(out, 'add', b.slice(bLo, bHi).join(''))
    return
  }
  if (bn === 0) {
    pushSegment(out, 'del', a.slice(aLo, aHi).join(''))
    return
  }
  if (an * bn <= LCS_CELL_LIMIT) {
    for (const segment of diffByLcs(a.slice(aLo, aHi), b.slice(bLo, bHi))) {
      pushSegment(out, segment.type, segment.text)
    }
    return
  }
  const anchors = uniqueAnchors(a, aLo, aHi, b, bLo, bHi)
  if (anchors.length === 0) {
    // 没有可用的唯一锚点：先用 Myers 求精确最短编辑脚本；编辑距离也超预算时才整段替换。
    const myers = diffByMyers(a.slice(aLo, aHi), b.slice(bLo, bHi), MYERS_MAX_D)
    if (myers) {
      for (const segment of myers) pushSegment(out, segment.type, segment.text)
      return
    }
    pushSegment(out, 'del', a.slice(aLo, aHi).join(''))
    pushSegment(out, 'add', b.slice(bLo, bHi).join(''))
    return
  }
  let ai = aLo
  let bi = bLo
  for (const anchor of anchors) {
    diffRange(a, ai, anchor.a, b, bi, anchor.b, out)
    pushSegment(out, 'same', a[anchor.a]!)
    ai = anchor.a + 1
    bi = anchor.b + 1
  }
  diffRange(a, ai, aHi, b, bi, bHi, out)
}

function diffRange(
  a: readonly string[],
  aLo: number,
  aHi: number,
  b: readonly string[],
  bLo: number,
  bHi: number,
  out: DiffSegment[],
): void {
  const shortest = Math.min(aHi - aLo, bHi - bLo)
  let prefix = 0
  while (prefix < shortest && a[aLo + prefix] === b[bLo + prefix]) prefix += 1
  let suffix = 0
  while (suffix < shortest - prefix && a[aHi - 1 - suffix] === b[bHi - 1 - suffix]) suffix += 1
  pushSegment(out, 'same', a.slice(aLo, aLo + prefix).join(''))
  diffMiddle(a, aLo + prefix, aHi - suffix, b, bLo + prefix, bHi - suffix, out)
  pushSegment(out, 'same', a.slice(aHi - suffix, aHi).join(''))
}

/**
 * 计算 before → after 的词/字级差异片段，相邻同类型片段已合并。
 * 小文本走精确 LCS；大文本先剥公共前后缀，再用唯一 token 锚点分段，段内仍走 LCS，
 * 没有锚点的超限区间再交给 Myers 精确差分；只有编辑距离也超出预算时才整段替换，
 * 因此长文本中间的未变内容不会被误标为增删。
 */
export function diffText(before: string, after: string): DiffSegment[] {
  if (before === after) return before.length === 0 ? [] : [{ type: 'same', text: before }]
  const a = tokenizeText(before)
  const b = tokenizeText(after)
  const segments: DiffSegment[] = []
  diffRange(a, 0, a.length, b, 0, b.length, segments)
  return segments.filter((segment) => segment.text.length > 0)
}
