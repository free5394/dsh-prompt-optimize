import {
  DEFAULT_TEMPLATE_BY_MODE,
  INPUT_LIMITS,
  ITERATION_TEMPLATE_ID,
  MAX_CHAIN_VERSIONS,
  REWRITE_TEMPLATE_ID,
  isValidIterationFeedback,
  type PromptErrorCode,
  type PromptMode,
  type StreamEvent,
  type UsageSummary,
} from '../../shared/contract.ts'
import { findTemplateMeta } from '../../shared/template-meta.ts'
import {
  appendVersion,
  canAppendVersion,
  copyChainFromVersion,
  createChain,
  editVersion,
  effectiveContent,
  findVersion,
  isEdited,
  primaryOptimizeTemplateId,
  resetVersionEdit,
  type DiffBase,
  type VersionChain,
  type VersionNode,
} from './versions.ts'

export type WorkbenchPhase = 'idle' | 'running' | 'done' | 'stopped' | 'error'
export type RunKind = 'optimize' | 'iterate' | 'rewrite'

export const ORIGINAL_VERSION_ID = 'original'

export type WorkbenchState = {
  mode: PromptMode
  templateId: string
  templatesByMode: Record<PromptMode, string>
  /** 定向迭代使用的模板 id；与优化模板分开记忆，默认内置定向迭代模板。 */
  iterationTemplateId: string
  /** 按提示词模式分槽记忆的迭代模板 id。 */
  iterationTemplatesByMode: Record<PromptMode, string>
  /** 从历史记录恢复的只读快照态：禁用原地微调与迭代，需复制为新链后继续编辑。 */
  readonlySnapshot: boolean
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
  /** 当前版本链；首次优化开始时创建，清空后回到 null。 */
  chain: VersionChain | null
  /** 正在查看的节点：'original' 或某个版本 id。 */
  activeVersionId: string
  /** 最近一次运行的种类（optimize / iterate），用于重试与流式提交。 */
  streamingKind: RunKind | null
  /** 最近一次定向迭代所基于的版本 id。 */
  streamingBaseVersionId: string | null
  /** 当前（或最近一次）运行开始的时间戳，用作新版本的 createdAt。 */
  startedAt: number | null
  /** 流式 meta 事件回传的实际 provider / model。 */
  runProvider: string
  runModel: string
  /** 结果区定向迭代输入框内容。 */
  iterationFeedback: string
  /** 停止时没有非空正文，未创建版本。 */
  emptyStop: boolean
  diffOpen: boolean
  diffBase: DiffBase
}

export type WorkbenchAction =
  | { type: 'setMode'; mode: PromptMode; templateId?: string; variables?: Record<string, string> }
  | { type: 'setTemplate'; templateId: string; variables?: Record<string, string> }
  | { type: 'setIterationTemplate'; templateId: string }
  | { type: 'setInput'; input: string }
  /** 从对话输入框快捷入口带入草稿：清空上一份输入与版本链，进入干净的未运行状态。 */
  | { type: 'loadDraft'; input: string }
  | { type: 'setVariable'; name: string; value: string }
  | { type: 'setFocusBrief'; focusBrief: string }
  | { type: 'setModel'; provider: string; model: string; reasoningEffort?: string | null }
  | { type: 'start'; kind?: RunKind; now?: number; chainId?: string; feedback?: string; baseVersionId?: string }
  | { type: 'stream'; event: StreamEvent }
  | { type: 'error'; code: PromptErrorCode }
  | { type: 'selectVersion'; versionId: string }
  | { type: 'saveEdit'; versionId: string; text: string; now?: number }
  | { type: 'resetEdit'; versionId: string; now?: number }
  | { type: 'copyChain'; versionId: string; chainId: string; now: number }
  | {
      type: 'applyPatches'
      versionId: string | null
      text: string
      patchIds: string[]
      chainId?: string
      now?: number
    }
  | { type: 'restoreChain'; chain: VersionChain; versionId?: string; readonly?: boolean }
  | { type: 'setIterationFeedback'; feedback: string }
  | { type: 'toggleDiff'; open?: boolean }
  | { type: 'setDiffBase'; base: DiffBase }
  | { type: 'clearInput' }
  | { type: 'reset' }

/** 一次运行独占的字段；取消/复制新链/重置时统一回到这份初值，避免 16 个字段在多处重复书写。 */
const IDLE_RUN_STATE = {
  output: '',
  reasoning: '',
  usage: null,
  durationMs: null,
  ttftMs: null,
  errorCode: null,
  requestId: null,
  finishReason: null,
  streamingKind: null,
  streamingBaseVersionId: null,
  startedAt: null,
  runProvider: '',
  runModel: '',
  iterationFeedback: '',
  emptyStop: false,
  diffOpen: false,
} satisfies Pick<
  WorkbenchState,
  | 'output'
  | 'reasoning'
  | 'usage'
  | 'durationMs'
  | 'ttftMs'
  | 'errorCode'
  | 'requestId'
  | 'finishReason'
  | 'streamingKind'
  | 'streamingBaseVersionId'
  | 'startedAt'
  | 'runProvider'
  | 'runModel'
  | 'iterationFeedback'
  | 'emptyStop'
  | 'diffOpen'
>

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
    iterationTemplateId: ITERATION_TEMPLATE_ID,
    iterationTemplatesByMode: {
      user: ITERATION_TEMPLATE_ID,
      system: ITERATION_TEMPLATE_ID,
    },
    readonlySnapshot: false,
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
    chain: null,
    activeVersionId: ORIGINAL_VERSION_ID,
    streamingKind: null,
    streamingBaseVersionId: null,
    startedAt: null,
    runProvider: '',
    runModel: '',
    iterationFeedback: '',
    emptyStop: false,
    diffOpen: false,
    diffBase: 'previous',
  }
}

function startRun(state: WorkbenchState, action: Extract<WorkbenchAction, { type: 'start' }>): WorkbenchState {
  const kind: RunKind = action.kind ?? 'optimize'
  const now = action.now ?? Date.now()
  if (kind === 'iterate') {
    if (state.readonlySnapshot) return state
    const chain = state.chain
    const baseId =
      action.baseVersionId ?? (state.activeVersionId !== ORIGINAL_VERSION_ID ? state.activeVersionId : undefined)
    const base = chain && baseId ? findVersion(chain, baseId) : undefined
    const feedback = (action.feedback ?? state.iterationFeedback).trim()
    if (!chain || !base || !canAppendVersion(chain)) return state
    if (!isValidIterationFeedback(feedback)) return state
    return beginRun(state, now, {
      chain: state.chain,
      streamingKind: 'iterate',
      streamingBaseVersionId: base.id,
      iterationFeedback: feedback,
    })
  }
  if (kind === 'rewrite') {
    if (state.readonlySnapshot) return state
    const baseId =
      action.baseVersionId ?? (state.activeVersionId !== ORIGINAL_VERSION_ID ? state.activeVersionId : undefined)
    let chain = state.chain
    let base: VersionNode | undefined
    if (chain) {
      if (!canAppendVersion(chain)) return state
      if (baseId) {
        base = findVersion(chain, baseId)
        if (!base) return state
      }
    } else {
      if (state.input.trim().length === 0) return state
      chain = createChain({
        id: action.chainId ?? 'chain',
        originalPrompt: state.input,
        mode: state.mode,
        now,
      })
    }
    return beginRun(state, now, {
      chain,
      streamingKind: 'rewrite',
      streamingBaseVersionId: base ? base.id : null,
      iterationFeedback: '',
      diffBase: 'previous',
    })
  }
  const chain = createChain({
    id: action.chainId ?? 'chain',
    originalPrompt: state.input,
    mode: state.mode,
    now,
  })
  return beginRun(state, now, {
    chain,
    activeVersionId: ORIGINAL_VERSION_ID,
    streamingKind: 'optimize',
    streamingBaseVersionId: null,
    iterationFeedback: '',
    diffBase: 'previous',
  })
}

/** 开始一轮运行：清空上一轮的输出、用量、错误与流式标记，再写入本次运行的专属字段。 */
function beginRun(
  state: WorkbenchState,
  now: number,
  run: Partial<
    Pick<
      WorkbenchState,
      'chain' | 'activeVersionId' | 'streamingKind' | 'streamingBaseVersionId' | 'iterationFeedback' | 'diffBase'
    >
  >,
): WorkbenchState {
  return {
    ...state,
    phase: 'running',
    readonlySnapshot: false,
    output: '',
    reasoning: '',
    usage: null,
    durationMs: null,
    ttftMs: null,
    errorCode: null,
    requestId: null,
    finishReason: null,
    startedAt: now,
    runProvider: '',
    runModel: '',
    emptyStop: false,
    diffOpen: false,
    ...run,
  }
}

/**
 * Diff 基准随当前查看节点联动：
 * - 进入一个已微调的版本时，若仍是默认的「上一版本」基准，则切到「生成原文 → 已微调文本」；
 * - 当前节点未微调时，「生成原文」基准没有意义，回落到「上一版本」；
 * - 用户在编辑过程中显式切换过的基准（entering=false）保持不变。
 */
function normalizeDiffBase(state: WorkbenchState, target: VersionNode | undefined, entering = false): DiffBase {
  const edited = !!target && isEdited(target)
  if (entering && edited && state.diffBase === 'previous') return 'generated'
  if (!edited && state.diffBase === 'generated') return 'previous'
  return state.diffBase
}

/** 流结束时提交版本：仅非空正文落位；停止且无非空正文时不产生碎片版本。 */
function finishRun(state: WorkbenchState, event: Extract<StreamEvent, { type: 'done' }>): WorkbenchState {
  const kind = state.streamingKind
  const chain = state.chain
  let nextChain = chain
  let activeVersionId = state.activeVersionId
  let iterationFeedback = state.iterationFeedback
  let emptyStop = false
  if (kind !== null && chain && state.output.trim().length > 0) {
    const base =
      kind !== 'optimize' && state.streamingBaseVersionId ? findVersion(chain, state.streamingBaseVersionId) : undefined
    const templateId =
      kind === 'iterate' ? state.iterationTemplateId : kind === 'rewrite' ? REWRITE_TEMPLATE_ID : state.templateId
    const appended = appendVersion(chain, {
      source: kind,
      templateId,
      generatedContent: state.output,
      aborted: event.stopped,
      usage: event.usage ?? state.usage,
      durationMs: event.durationMs,
      ttftMs: event.ttftMs,
      provider: state.runProvider || state.provider,
      model: state.runModel || state.model,
      previousId: kind === 'optimize' ? null : base ? base.id : null,
      createdAt: state.startedAt ?? undefined,
      reasoning: state.reasoning,
      feedback: kind === 'iterate' ? state.iterationFeedback : undefined,
    })
    if (appended) {
      nextChain = appended.chain
      activeVersionId = appended.version.id
      if (kind === 'iterate') iterationFeedback = ''
    } else if (event.stopped) {
      emptyStop = true
    }
  } else if (event.stopped) {
    emptyStop = true
  }
  return {
    ...state,
    phase: event.stopped ? 'stopped' : 'done',
    usage: event.usage ?? state.usage,
    durationMs: event.durationMs,
    ttftMs: event.ttftMs,
    finishReason: event.finishReason,
    chain: nextChain,
    activeVersionId,
    iterationFeedback,
    emptyStop,
  }
}

/** 单步约简：不变量与状态迁移集中在这里，便于测试。 */
export function reduceWorkbench(state: WorkbenchState, action: WorkbenchAction): WorkbenchState {
  switch (action.type) {
    case 'setMode': {
      const templateId =
        action.templateId ?? state.templatesByMode[action.mode] ?? DEFAULT_TEMPLATE_BY_MODE[action.mode]
      const iterationTemplateId = state.iterationTemplatesByMode[action.mode] ?? ITERATION_TEMPLATE_ID
      return {
        ...state,
        mode: action.mode,
        templateId,
        templatesByMode: { ...state.templatesByMode, [action.mode]: templateId },
        iterationTemplateId,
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
    case 'setIterationTemplate':
      return {
        ...state,
        iterationTemplateId: action.templateId,
        iterationTemplatesByMode: { ...state.iterationTemplatesByMode, [state.mode]: action.templateId },
      }
    case 'setInput':
      return { ...state, input: action.input }
    case 'loadDraft': {
      if (state.phase === 'running') return state
      return {
        ...state,
        ...IDLE_RUN_STATE,
        phase: 'idle',
        readonlySnapshot: false,
        chain: null,
        activeVersionId: ORIGINAL_VERSION_ID,
        input: action.input,
        diffBase: 'previous',
      }
    }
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
      return startRun(state, action)
    case 'stream': {
      const event = action.event
      switch (event.type) {
        case 'meta':
          return { ...state, requestId: event.requestId, runProvider: event.provider, runModel: event.model }
        case 'reasoning':
          return { ...state, reasoning: state.reasoning + event.text }
        case 'delta':
          return { ...state, output: state.output + event.text }
        case 'usage':
          return { ...state, usage: event.usage }
        case 'done':
          return finishRun(state, event)
        case 'error':
          return { ...state, phase: 'error', errorCode: event.code, emptyStop: false }
      }
    }
    case 'error':
      return { ...state, phase: 'error', errorCode: action.code, emptyStop: false }
    case 'selectVersion': {
      if (state.phase === 'running' || !state.chain) return state
      let target: VersionNode | undefined
      if (action.versionId !== ORIGINAL_VERSION_ID) {
        target = findVersion(state.chain, action.versionId)
        if (!target) return state
      }
      return {
        ...state,
        phase: state.phase === 'error' ? 'done' : state.phase,
        errorCode: state.phase === 'error' ? null : state.errorCode,
        activeVersionId: target ? target.id : ORIGINAL_VERSION_ID,
        emptyStop: false,
        diffBase: normalizeDiffBase(state, target, true),
      }
    }
    case 'saveEdit': {
      if (state.phase === 'running' || state.readonlySnapshot || !state.chain) return state
      const before = findVersion(state.chain, state.activeVersionId)
      const chain = editVersion(state.chain, action.versionId, action.text, action.now)
      if (chain === state.chain) return state
      return {
        ...state,
        chain,
        diffBase: normalizeDiffBase(state, findVersion(chain, state.activeVersionId), !before || !isEdited(before)),
      }
    }
    case 'resetEdit': {
      if (state.phase === 'running' || state.readonlySnapshot || !state.chain) return state
      const chain = resetVersionEdit(state.chain, action.versionId, action.now)
      if (chain === state.chain) return state
      return { ...state, chain, diffBase: normalizeDiffBase(state, findVersion(chain, state.activeVersionId)) }
    }
    case 'copyChain': {
      if (state.phase === 'running' || !state.chain) return state
      const chain = copyChainFromVersion(state.chain, action.versionId, { chainId: action.chainId, now: action.now })
      if (!chain) return state
      const first = chain.versions[0]!
      return {
        ...state,
        ...IDLE_RUN_STATE,
        phase: 'done',
        readonlySnapshot: false,
        chain,
        activeVersionId: first.id,
        diffBase: 'previous',
      }
    }
    case 'applyPatches': {
      if (state.phase === 'running' || state.readonlySnapshot) return state
      if (action.text.trim().length === 0 || action.patchIds.length === 0) return state
      const now = action.now ?? Date.now()
      let chain = state.chain
      if (!chain) {
        if (state.input.trim().length === 0) return state
        chain = createChain({
          id: action.chainId ?? 'chain',
          originalPrompt: state.input,
          mode: state.mode,
          now,
        })
      }
      const base = action.versionId ? findVersion(chain, action.versionId) : undefined
      if (action.versionId !== null && !base) return state
      const appended = appendVersion(chain, {
        source: 'patch',
        templateId: base?.templateId ?? primaryOptimizeTemplateId(chain),
        generatedContent: action.text,
        aborted: false,
        usage: null,
        durationMs: null,
        ttftMs: null,
        provider: base?.provider ?? state.provider,
        model: base?.model ?? state.model,
        previousId: base ? base.id : null,
        createdAt: now,
        patchIds: action.patchIds,
      })
      if (!appended) return state
      return {
        ...state,
        ...IDLE_RUN_STATE,
        phase: 'done',
        readonlySnapshot: false,
        chain: appended.chain,
        activeVersionId: appended.version.id,
        diffBase: 'previous',
      }
    }
    case 'restoreChain': {
      if (!action.chain || action.chain.versions.length === 0) return state
      const chain = action.chain
      const target =
        action.versionId !== undefined
          ? (chain.versions.find((version) => version.id === action.versionId) ??
            chain.versions[chain.versions.length - 1]!)
          : chain.versions[chain.versions.length - 1]!
      const templateId = primaryOptimizeTemplateId(chain)
      return {
        ...state,
        ...IDLE_RUN_STATE,
        mode: chain.mode,
        templateId,
        templatesByMode: { ...state.templatesByMode, [chain.mode]: templateId },
        iterationTemplateId: state.iterationTemplatesByMode[chain.mode] ?? ITERATION_TEMPLATE_ID,
        variables: {},
        input: chain.originalPrompt,
        phase: 'done',
        readonlySnapshot: action.readonly !== false,
        chain,
        activeVersionId: target.id,
        diffBase: normalizeDiffBase({ ...state, diffBase: 'previous' }, target, true),
      }
    }
    case 'setIterationFeedback':
      return { ...state, iterationFeedback: action.feedback }
    case 'toggleDiff':
      return { ...state, diffOpen: action.open ?? !state.diffOpen }
    case 'setDiffBase': {
      if (action.base === 'generated') {
        const current = activeVersion(state)
        // 「生成原文」基准只对已微调版本有意义；未微调版本拒绝切入，仅展开 Diff 面板。
        if (!current || !isEdited(current)) return { ...state, diffOpen: true }
      }
      return { ...state, diffBase: action.base, diffOpen: true }
    }
    case 'clearInput':
      return { ...state, input: '' }
    case 'reset':
      return {
        ...state,
        ...IDLE_RUN_STATE,
        phase: 'idle',
        readonlySnapshot: false,
        chain: null,
        activeVersionId: ORIGINAL_VERSION_ID,
        diffBase: 'previous',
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

export function isIterationFeedbackOverLimit(state: WorkbenchState): boolean {
  return state.iterationFeedback.trim().length > INPUT_LIMITS.maxIterationFeedbackChars
}

export function isRunning(state: WorkbenchState): boolean {
  return state.phase === 'running'
}

/** 当前正在查看的版本节点；查看原文时为 undefined。 */
export function activeVersion(state: WorkbenchState): VersionNode | undefined {
  if (!state.chain || state.activeVersionId === ORIGINAL_VERSION_ID) return undefined
  return findVersion(state.chain, state.activeVersionId)
}

/** 当前生效文本：有链时取当前查看节点（原文或版本生效文本），无链时退回流式缓冲。 */
export function currentEffectiveText(state: WorkbenchState): string {
  if (!state.chain) return state.output
  if (state.activeVersionId === ORIGINAL_VERSION_ID) return state.chain.originalPrompt
  const version = findVersion(state.chain, state.activeVersionId)
  return version ? effectiveContent(version) : ''
}

export function isChainAtCap(state: WorkbenchState): boolean {
  return !!state.chain && state.chain.versions.length >= MAX_CHAIN_VERSIONS
}

/** 是否可发起定向迭代：非运行中、当前查看的是某个版本、未达单链上限、反馈非空且未超长。 */
export function canStartIteration(state: WorkbenchState): boolean {
  if (state.phase === 'running' || state.readonlySnapshot) return false
  if (!state.chain || !activeVersion(state)) return false
  if (!canAppendVersion(state.chain)) return false
  return isValidIterationFeedback(state.iterationFeedback)
}
