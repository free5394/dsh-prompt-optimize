/** Layer 1 静态预检：纯确定性、无网络、无模型调用，输出结构问题、变量绑定与注入风险提示。 */
export type PrecheckIssueCode =
  | 'empty'
  | 'too_long'
  | 'unclosed_fence'
  | 'unclosed_placeholder'
  | 'unbound_variable'
  | 'injection_risk'
  | 'structure_weak'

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

/** 把预检问题压成纯文本摘要行（带严重级与详情键值），供对比证据与评估重写复用。 */
export function precheckLines(result: StaticCheckResult): string[] {
  return result.issues.map((issue) => {
    if (!issue.detail) return `${issue.severity}: ${issue.code}`
    const entries = Object.entries(issue.detail)
      .map(([key, value]) => `${key}=${String(value)}`)
      .join(', ')
    return `${issue.severity}: ${issue.code} (${entries})`
  })
}

/** 把硬约束差分丢失项压成纯文本摘要行，作为评估重写的静态检查证据。 */
export function constraintMissingLines(items: readonly { kind: string; text: string }[]): string[] {
  return items.map((item) => `constraint_missing: ${item.kind} — ${item.text}`)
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

/** 可识别的任务动词/目标词（中英文），用于保守判定输入是否给出了明确任务。 */
const TASK_GOAL_PATTERN =
  /撰写|编写|写|生成|改写|优化|润色|总结|概括|摘要|分析|翻译|列出|列举|解释|说明|评估|评审|审查|检查|修复|修正|转换|提取|整理|归类|分类|设计|实现|回答|对比|比较|创建|制定|规划|给出|判断|归纳|扩写|缩写|校对|描述|介绍|推荐|计算|推导|证明|命名|排序|去重|格式化|拆分|合并|补全|续写|模仿|\b(?:write|create|generate|rewrite|optimize|optimise|summari[sz]e|analy[sz]e|translate|list|explain|describe|review|evaluate|check|fix|convert|extract|organi[sz]e|design|implement|answer|compare|draft|plan|give|classify|improve|proofread|polish|refactor|debug|outline|propose|recommend|calculate|format|sort|merge|complete|continue)\b/i

/** 输出形式或约束指示（格式、长度、必须包含项等），用于保守判定输入是否给出产出要求。 */
const OUTPUT_CONSTRAINT_PATTERN =
  /输出|返回|格式|JSON|Markdown|表格|列表|要点|字段|字数|字以内|字内|不超过|最多|至少|必须|务必|包含|包括|标题|段落|步骤|示例|模板|代码块|编号|分点|分条|三条|两条|几条|英文|中文|简体|繁体|总分|评分|打分|控制在|长度|篇幅|语气|风格|角色|扮演|以.{1,8}形式|\b(?:output|return|format|json|markdown|table|list|bullets?|fields?|words?|characters?|chars?|max(?:imum)?|at most|at least|no more than|must|include|including|start with|end with|title|paragraph|steps?|example|template|code block|numbered|lines?|items?|english|chinese|tone|style|role|act as)\b/i

/**
 * 保守判定结构偏简略：长输入同时缺少任务动词与输出/约束指示，或短输入（去空白 <12 字符）
 * 未能同时给出任务与产出要求。仅作告警，不阻断优化与评估。
 */
function isStructureWeak(input: string): boolean {
  const trimmed = input.trim()
  if (trimmed.length === 0) return false
  const compactLength = trimmed.replace(/\s+/g, '').length
  const hasTask = TASK_GOAL_PATTERN.test(trimmed)
  const hasOutput = OUTPUT_CONSTRAINT_PATTERN.test(trimmed)
  if (!hasTask && !hasOutput) return true
  return compactLength < 12 && !(hasTask && hasOutput)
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
  const structureWeak = isStructureWeak(input)
  if (structureWeak) {
    issues.push({ code: 'structure_weak', severity: 'warn' })
  }

  const structureOk =
    trimmed.length > 0 && !overLimit && !unclosedFence && !unclosedPlaceholder && unbound.length === 0 && !structureWeak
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
