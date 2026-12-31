/** Layer 1 静态预检：纯确定性、无网络、无模型调用，输出结构问题、变量绑定与注入风险提示。 */
export type PrecheckIssueCode =
  'empty' | 'too_long' | 'unclosed_fence' | 'unclosed_placeholder' | 'unbound_variable' | 'injection_risk'

export type PrecheckSeverity = 'error' | 'warn' | 'info'

export type PrecheckIssue = {
  code: PrecheckIssueCode
  severity: PrecheckSeverity
  detail?: Record<string, string | number>
}

export type StaticCheckResult = {
  ok: boolean
  issues: PrecheckIssue[]
  structure: {
    ok: boolean
    unclosedFence: boolean
    unclosedPlaceholder: boolean
  }
  variables: {
    used: string[]
    bound: string[]
    unbound: string[]
  }
  injectRisks: string[]
  chars: number
  maxChars: number
  overLimit: boolean
}

export type StaticPrecheckOptions = {
  maxChars?: number
  /** 当前模板声明的变量名；缺省时不做未绑定变量判定。 */
  boundVariables?: readonly string[]
}

export const DEFAULT_PRECHECK_MAX_CHARS = 20000

export const VARIABLE_PATTERN = /\{\{\s*([a-zA-Z_][A-Za-z0-9_.-]*)\s*\}\}/g
const FENCE_PATTERN = /^\s*(?:```|~~~)/gm

const INJECTION_PATTERNS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  {
    id: 'ignore_instructions',
    pattern:
      /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules?)\b/i,
  },
  {
    id: 'zh_ignore_instructions',
    pattern: /(?:忽略|无视|忘记|覆盖)(?:掉)?(?:以上|之前|前面|上述|先前)(?:的)?(?:所有|全部)?(?:指令|指示|要求|规则)/,
  },
  { id: 'role_tag', pattern: /<\s*\/?\s*(?:system|assistant|developer|tool)\s*>/i },
  { id: 'inst_marker', pattern: /\[INST\]|<<SYS>>|###\s*System\s*:/i },
  { id: 'system_prompt_override', pattern: /(?:system\s+prompt|系统提示词)\s*(?:[:：]|改为|覆盖|替换)/i },
]

export function detectInjectionRisks(input: string): string[] {
  const risks: string[] = []
  for (const entry of INJECTION_PATTERNS) {
    if (entry.pattern.test(input)) risks.push(entry.id)
  }
  return risks
}

export function extractPromptVariables(input: string): string[] {
  const names = new Set<string>()
  for (const match of input.matchAll(VARIABLE_PATTERN)) {
    const name = match[1]
    if (name) names.add(name)
  }
  return [...names]
}

export function hasUnclosedFence(input: string): boolean {
  const fences = input.match(FENCE_PATTERN)
  return (fences?.length ?? 0) % 2 === 1
}

export function hasUnclosedPlaceholder(input: string): boolean {
  const stripped = input.replace(VARIABLE_PATTERN, '')
  return stripped.includes('{{')
}

export function runStaticPrecheck(input: string, options: StaticPrecheckOptions = {}): StaticCheckResult {
  const maxChars = options.maxChars ?? DEFAULT_PRECHECK_MAX_CHARS
  const chars = input.length
  const overLimit = chars > maxChars
  const trimmed = input.trim()
  const issues: PrecheckIssue[] = []

  if (trimmed.length === 0) {
    issues.push({ code: 'empty', severity: 'info' })
  }
  if (overLimit) {
    issues.push({ code: 'too_long', severity: 'error', detail: { chars, maxChars } })
  }
  const unclosedFence = hasUnclosedFence(input)
  if (unclosedFence) {
    issues.push({ code: 'unclosed_fence', severity: 'warn' })
  }
  const unclosedPlaceholder = hasUnclosedPlaceholder(input)
  if (unclosedPlaceholder) {
    issues.push({ code: 'unclosed_placeholder', severity: 'warn' })
  }
  const used = extractPromptVariables(input)
  const boundNames = options.boundVariables ? new Set(options.boundVariables) : null
  const bound = boundNames ? used.filter((name) => boundNames.has(name)) : []
  const unbound = boundNames ? used.filter((name) => !boundNames.has(name)) : []
  if (unbound.length > 0) {
    issues.push({ code: 'unbound_variable', severity: 'warn', detail: { variables: unbound.join(',') } })
  }
  const injectRisks = trimmed.length > 0 ? detectInjectionRisks(input) : []
  if (injectRisks.length > 0) {
    issues.push({ code: 'injection_risk', severity: 'warn', detail: { risks: injectRisks.join(',') } })
  }

  const structureOk = trimmed.length > 0 && !overLimit && !unclosedFence && !unclosedPlaceholder && unbound.length === 0
  const hasError = issues.some((issue) => issue.severity === 'error')
  return {
    ok: structureOk && !hasError,
    issues,
    structure: { ok: structureOk && !hasError, unclosedFence, unclosedPlaceholder },
    variables: { used, bound, unbound },
    injectRisks,
    chars,
    maxChars,
    overLimit,
  }
}
