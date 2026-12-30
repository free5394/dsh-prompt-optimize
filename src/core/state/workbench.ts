import {
  DEFAULT_TEMPLATE_BY_MODE,
  INPUT_LIMITS,
  type PromptErrorCode,
  type PromptMode,
  type StreamEvent,
  type UsageSummary,
} from '../../shared/contract.ts'
import { findTemplateMeta } from '../../shared/template-meta.ts'

export type WorkbenchPhase = 'idle' | 'running' | 'done' | 'stopped' | 'error'

export type WorkbenchState = {
  mode: PromptMode
  templateId: string
  templatesByMode: Record<PromptMode, string>
  input: string
  variables: Record<string, string>
  focusBrief: string
  provider: string
  model: string
  reasoningEffort: string | null
  phase: WorkbenchPhase
  output: string
  reasoning: string
  usage: UsageSummary | null
  durationMs: number | null
  ttftMs: number | null
  errorCode: PromptErrorCode | null
  requestId: string | null
  finishReason: string | null
}

export type WorkbenchAction =
  | { type: 'setMode'; mode: PromptMode; templateId?: string; variables?: Record<string, string> }
  | { type: 'setTemplate'; templateId: string; variables?: Record<string, string> }
  | { type: 'setInput'; input: string }
  | { type: 'setVariable'; name: string; value: string }
  | { type: 'setFocusBrief'; focusBrief: string }
  | { type: 'setModel'; provider: string; model: string; reasoningEffort?: string | null }
  | { type: 'start' }
  | { type: 'stream'; event: StreamEvent }
  | { type: 'error'; code: PromptErrorCode }
  | { type: 'reset' }

function retainDeclaredVariables(templateId: string, current: Record<string, string>): Record<string, string> {
  const meta = findTemplateMeta(templateId)
  if (!meta) return {}
  const retained: Record<string, string> = {}
  for (const variable of meta.variables) {
    const existing = current[variable.name]
    if (existing !== undefined) retained[variable.name] = existing
  }
  return retained
}

export function createWorkbenchState(
  defaults?: Partial<Pick<WorkbenchState, 'mode' | 'templateId' | 'variables'>>,
): WorkbenchState {
  const mode = defaults?.mode ?? 'user'
  const templateId = defaults?.templateId ?? DEFAULT_TEMPLATE_BY_MODE[mode]
  const templatesByMode: Record<PromptMode, string> = {
    user: mode === 'user' ? templateId : DEFAULT_TEMPLATE_BY_MODE.user,
    system: mode === 'system' ? templateId : DEFAULT_TEMPLATE_BY_MODE.system,
  }
  return {
    mode,
    templateId,
    templatesByMode,
    input: '',
    variables: { ...defaults?.variables },
    focusBrief: '',
    provider: '',
    model: '',
    reasoningEffort: null,
    phase: 'idle',
    output: '',
    reasoning: '',
    usage: null,
    durationMs: null,
    ttftMs: null,
    errorCode: null,
    requestId: null,
    finishReason: null,
  }
}

/** 单步约简：不变量与状态迁移集中在这里，便于测试。 */
export function reduceWorkbench(state: WorkbenchState, action: WorkbenchAction): WorkbenchState {
  switch (action.type) {
    case 'setMode': {
      const templateId =
        action.templateId ?? state.templatesByMode[action.mode] ?? DEFAULT_TEMPLATE_BY_MODE[action.mode]
      return {
        ...state,
        mode: action.mode,
        templateId,
        templatesByMode: { ...state.templatesByMode, [action.mode]: templateId },
        variables: action.variables ?? retainDeclaredVariables(templateId, state.variables),
      }
    }
    case 'setTemplate':
      return {
        ...state,
        templateId: action.templateId,
        templatesByMode: { ...state.templatesByMode, [state.mode]: action.templateId },
        variables: action.variables ?? retainDeclaredVariables(action.templateId, state.variables),
      }
    case 'setInput':
      return { ...state, input: action.input }
    case 'setVariable':
      return { ...state, variables: { ...state.variables, [action.name]: action.value } }
    case 'setFocusBrief':
      return { ...state, focusBrief: action.focusBrief }
    case 'setModel':
      return {
        ...state,
        provider: action.provider,
        model: action.model,
        reasoningEffort: action.reasoningEffort ?? null,
      }
    case 'start':
      return {
        ...state,
        phase: 'running',
        output: '',
        reasoning: '',
        usage: null,
        durationMs: null,
        ttftMs: null,
        errorCode: null,
        requestId: null,
        finishReason: null,
      }
    case 'stream': {
      const event = action.event
      switch (event.type) {
        case 'meta':
          return { ...state, requestId: event.requestId }
        case 'reasoning':
          return { ...state, reasoning: state.reasoning + event.text }
        case 'delta':
          return { ...state, output: state.output + event.text }
        case 'usage':
          return { ...state, usage: event.usage }
        case 'done':
          return {
            ...state,
            phase: event.stopped ? 'stopped' : 'done',
            usage: event.usage ?? state.usage,
            durationMs: event.durationMs,
            ttftMs: event.ttftMs,
            finishReason: event.finishReason,
          }
        case 'error':
          return { ...state, phase: 'error', errorCode: event.code }
      }
    }
    case 'error':
      return { ...state, phase: 'error', errorCode: action.code }
    case 'reset':
      return {
        ...state,
        phase: 'idle',
        output: '',
        reasoning: '',
        usage: null,
        durationMs: null,
        ttftMs: null,
        errorCode: null,
        requestId: null,
        finishReason: null,
      }
  }
}

export function canStart(state: WorkbenchState, maxInputChars: number): boolean {
  if (state.phase === 'running') return false
  if (state.input.trim().length === 0) return false
  if (state.input.length > maxInputChars) return false
  if (state.focusBrief.length > INPUT_LIMITS.maxFocusBriefChars) return false
  return true
}

export function isOverLimit(state: WorkbenchState, maxInputChars: number): boolean {
  return state.input.length > maxInputChars
}

export function isFocusBriefOverLimit(state: WorkbenchState): boolean {
  return state.focusBrief.length > INPUT_LIMITS.maxFocusBriefChars
}

export function isRunning(state: WorkbenchState): boolean {
  return state.phase === 'running'
}
