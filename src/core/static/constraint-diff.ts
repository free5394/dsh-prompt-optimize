import { VARIABLE_PATTERN } from './precheck.ts'

/** Layer 1 约束 Diff：从原提示词提取变量、格式、数量限制与禁止项，检查候选提示词是否保留。 */
export type ConstraintKind = 'variable' | 'format' | 'limit' | 'prohibition'

export type ConstraintItem = {
  kind: ConstraintKind
  /** 原始约束所在子句或占位符，用于展示。 */
  text: string
  /** 归一化判定探针：变量名 / 关键词 / 数值 / 禁止项核心。 */
  probe: string
  /** 禁止项核心 token（CJK 双字与英文词），用于容忍改写。 */
  tokens?: string[]
}

export type ConstraintDiffResult = {
  ok: boolean
  checked: number
  missing: ConstraintItem[]
  preserved: ConstraintItem[]
}

const CLAUSE_SPLIT = /[\n。！？!?；;]+/

const LIMIT_FORWARD =
  /(?:不超过|最多|至多|少于|不多于|以内|under|max(?:imum)?|at most|no more than|≤|<=)\s*(\d+)\s*(?:字|词|words?|chars?|characters?|条|项|个|句|段)?/gi
const LIMIT_BACKWARD = /(\d+)\s*(?:字|词|words?|chars?|characters?|条|项|个|句|段)\s*(?:以内|以下|左右)/gi
const FORMAT_KEYWORDS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  { id: 'JSON', pattern: /\bJSON\b/i },
  { id: 'JSONL', pattern: /\bJSONL\b/i },
  { id: 'XML', pattern: /\bXML\b/i },
  { id: 'YAML', pattern: /\bYAML\b/i },
  { id: 'CSV', pattern: /\bCSV\b/i },
  { id: 'Markdown', pattern: /\bMarkdown\b/i },
  { id: 'HTML', pattern: /\bHTML\b/i },
  { id: 'SQL', pattern: /\bSQL\b/i },
  { id: '表格', pattern: /表格/ },
  { id: '列表', pattern: /列表/ },
  { id: '分点', pattern: /分点/ },
  { id: '编号', pattern: /编号/ },
  { id: '要点', pattern: /要点/ },
  { id: '标题', pattern: /标题/ },
  { id: '代码块', pattern: /代码块/ },
  { id: '字段', pattern: /字段/ },
  { id: '格式', pattern: /格式/ },
  { id: 'schema', pattern: /\bschema\b/i },
  { id: 'bullet', pattern: /\bbullets?\b/i },
  { id: 'table', pattern: /\btable\b/i },
  { id: 'format', pattern: /\bformat\b/i },
]

const PROHIBITION_MARKER = /禁止|不要|不得|严禁|不可|避免|不能|must\s+not|do\s+not|don'?t|never|avoid|forbid(?:den)?/i

const NEGATION_MARKER = new RegExp(`${PROHIBITION_MARKER.source}|no\\s+longer`, 'i')

function normalize(text: string): string {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
}

function coreTokens(text: string): string[] {
  const tokens = new Set<string>()
  for (const run of text.match(/[\u4e00-\u9fff]+/g) ?? []) {
    if (run.length === 1) continue
    for (let index = 0; index + 1 < run.length; index += 1) tokens.add(run.slice(index, index + 2))
  }
  for (const word of text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []) tokens.add(word)
  return [...tokens]
}

/** 从原提示词提取确定性约束清单；同一探针去重，保持首次出现顺序。 */
export function extractConstraints(text: string): ConstraintItem[] {
  const items: ConstraintItem[] = []
  const seen = new Set<string>()
  const push = (item: ConstraintItem): void => {
    const key = `${item.kind}:${item.probe}`
    if (seen.has(key)) return
    seen.add(key)
    items.push(item)
  }
  for (const match of text.matchAll(VARIABLE_PATTERN)) {
    const name = match[1]
    if (name) push({ kind: 'variable', text: `{{${name}}}`, probe: name })
  }
  for (const rawClause of text.split(CLAUSE_SPLIT)) {
    const clause = rawClause.trim()
    if (clause.length < 2) continue
    const limits = new Set<string>()
    for (const pattern of [LIMIT_FORWARD, LIMIT_BACKWARD]) {
      pattern.lastIndex = 0
      for (const match of clause.matchAll(pattern)) {
        const amount = match[1]
        if (amount) limits.add(amount)
      }
    }
    for (const amount of limits) {
      push({ kind: 'limit', text: clause, probe: amount })
    }
    for (const keyword of FORMAT_KEYWORDS) {
      if (keyword.pattern.test(clause)) {
        push({ kind: 'format', text: clause, probe: keyword.id })
      }
    }
    const marker = PROHIBITION_MARKER.exec(clause)
    if (marker) {
      const core = clause.slice(marker.index + marker[0].length).trim()
      if (core.length >= 2) {
        push({ kind: 'prohibition', text: clause, probe: core, tokens: coreTokens(core) })
      }
    }
  }
  return items
}

function variablePresent(candidate: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const open = '\\{\\{'
  const close = '\\}\\}'
  return new RegExp(`${open}\\s*${escaped}\\s*${close}`).test(candidate)
}

function formatPresent(candidate: string, keyword: string): boolean {
  const ascii = /^[A-Za-z0-9]+$/.test(keyword)
  if (ascii) return new RegExp(`\\b${keyword}\\b`, 'i').test(candidate)
  return candidate.toLowerCase().includes(keyword.toLowerCase())
}

function limitPresent(candidate: string, amount: string): boolean {
  const escaped = amount.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const unit = '(?:字|词|words?|chars?|characters?|条|项|个|句|段)?'
  const forward = `(?:不超过|最多|至多|少于|不多于|以内|under|max(?:imum)?|at most|no more than|≤|<=)\\s*${escaped}\\s*${unit}`
  const backward = `${escaped}\\s*(?:字|词|words?|chars?|characters?|条|项|个|句|段)\\s*(?:以内|以下|左右)`
  return new RegExp(forward, 'i').test(candidate) || new RegExp(backward, 'i').test(candidate)
}

function prohibitionPresent(candidate: string, item: ConstraintItem): boolean {
  const candidateNorm = normalize(candidate)
  if (candidateNorm.includes(normalize(item.text))) return true
  if (!NEGATION_MARKER.test(candidate)) return false
  const tokens = item.tokens ?? coreTokens(item.probe)
  if (tokens.length === 0) return candidateNorm.includes(normalize(item.probe))
  let matched = 0
  for (const token of tokens) {
    if (candidateNorm.includes(token)) matched += 1
  }
  return matched / tokens.length >= 0.6
}

/** 对照原提示词与候选提示词，列出未保留的约束；原提示词无约束时视为通过。 */
export function constraintDiff(original: string, candidate: string): ConstraintDiffResult {
  const items = extractConstraints(original)
  const missing: ConstraintItem[] = []
  const preserved: ConstraintItem[] = []
  for (const item of items) {
    let present = false
    if (item.kind === 'variable') present = variablePresent(candidate, item.probe)
    else if (item.kind === 'format') present = formatPresent(candidate, item.probe)
    else if (item.kind === 'limit') present = limitPresent(candidate, item.probe)
    else present = prohibitionPresent(candidate, item)
    if (present) preserved.push(item)
    else missing.push(item)
  }
  return { ok: missing.length === 0, checked: items.length, missing, preserved }
}
