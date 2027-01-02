import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  CatalogModel,
  CompareSideSelection,
  CompareStreamEvent,
  PromptErrorCode,
  UsageSummary,
} from '../../shared/contract.ts'
import {
  EVALUATION_TEMPLATE_IDS,
  type EvaluatePromptPayload,
  type EvaluationLevel,
  type EvaluationMode,
  type EvaluationRecord,
} from '../../shared/evaluation.ts'
import { isEvaluationStale } from '../../core/evaluation/fingerprint.ts'
import {
  resolveEvaluationTarget,
  resolveEvaluationTargetForRecord,
  type ResolvedEvaluationTarget,
} from '../../core/evaluation/target.ts'
import { currentEffectiveText, type WorkbenchState } from '../../core/state/workbench.ts'
import type { CustomTemplate } from '../../shared/custom-templates.ts'
import {
  findTemplateMeta,
  localize as localizeVariable,
  type TemplateVariableMeta,
} from '../../shared/template-meta.ts'
import {
  buildCompareRequest,
  ClientApiError,
  evaluatePrompt,
  formatClientApiError,
  loadHistory,
  runCompareStream,
  type RpcConnection,
} from '../api.ts'
import type { Translate } from '../locales.ts'

export type EvaluationTab = 'optimize' | 'evaluate' | 'compare'

/** 裁判模型偏好：默认跟随工作台主模型；覆写只记在当前浏览器会话，不进全局设置页。 */
export type JudgePreference = {
  override: boolean
  provider: string
  model: string
  reasoningEffort: string | null
}

const JUDGE_STORAGE_KEY = 'prompt-studio.judge-preference'

function readJudgePreference(): JudgePreference {
  const fallback: JudgePreference = { override: false, provider: '', model: '', reasoningEffort: null }
  try {
    const raw = globalThis.sessionStorage?.getItem(JUDGE_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return {
      override: parsed.override === true,
      provider: typeof parsed.provider === 'string' ? parsed.provider : '',
      model: typeof parsed.model === 'string' ? parsed.model : '',
      reasoningEffort: typeof parsed.reasoningEffort === 'string' ? parsed.reasoningEffort : null,
    }
  } catch {
    return fallback
  }
}

function writeJudgePreference(preference: JudgePreference): void {
  try {
    globalThis.sessionStorage?.setItem(JUDGE_STORAGE_KEY, JSON.stringify(preference))
  } catch {
    // 会话存储不可用时仅保留内存态，不影响评估本身。
  }
}

/** 对比实测偏好：测试模型、右列覆写与对比档位只记在当前浏览器会话，不进全局设置页。 */
export type ComparePreference = {
  testSelection: CompareSideSelection
  rightOverride: boolean
  rightSelection: CompareSideSelection
  level: EvaluationLevel
}

const COMPARE_STORAGE_KEY = 'prompt-studio.compare-preference'

function sanitizeCompareSelection(value: unknown): CompareSideSelection {
  if (typeof value !== 'object' || value === null) return {}
  const raw = value as Record<string, unknown>
  const selection: CompareSideSelection = {}
  if (typeof raw.provider === 'string' && raw.provider) selection.provider = raw.provider
  if (typeof raw.model === 'string' && raw.model) selection.model = raw.model
  if (typeof raw.reasoningEffort === 'string') selection.reasoningEffort = raw.reasoningEffort
  else if (raw.reasoningEffort === null) selection.reasoningEffort = null
  return selection
}

export function readComparePreference(): ComparePreference {
  const fallback: ComparePreference = {
    testSelection: {},
    rightOverride: false,
    rightSelection: {},
    level: 'standard',
  }
  try {
    const raw = globalThis.sessionStorage?.getItem(COMPARE_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return {
      testSelection: sanitizeCompareSelection(parsed.testSelection),
      rightOverride: parsed.rightOverride === true,
      rightSelection: sanitizeCompareSelection(parsed.rightSelection),
      level: parsed.level === 'strict' ? 'strict' : 'standard',
    }
  } catch {
    return fallback
  }
}

export function writeComparePreference(preference: ComparePreference): void {
  try {
    globalThis.sessionStorage?.setItem(COMPARE_STORAGE_KEY, JSON.stringify(preference))
  } catch {
    // 会话存储不可用时仅保留内存态，不影响双栏实测。
  }
}

export type CompareSideSelections = {
  left: CompareSideSelection | undefined
  right: CompareSideSelection | undefined
  rightOverride: boolean
}

/** 解析双栏实测两侧选型：测试模型（未选时继承主模型）作为左列；右列覆写开启时走覆写选型，否则跟随左列。 */
export function resolveCompareSideSelections(
  preference: ComparePreference,
  mainSelection: { provider: string; model: string; reasoningEffort: string | null },
): CompareSideSelections {
  const test = preference.testSelection
  const left: CompareSideSelection | undefined =
    test.provider && test.model
      ? { provider: test.provider, model: test.model, reasoningEffort: test.reasoningEffort ?? null }
      : mainSelection.provider && mainSelection.model
        ? {
            provider: mainSelection.provider,
            model: mainSelection.model,
            reasoningEffort: mainSelection.reasoningEffort,
          }
        : undefined
  return {
    left,
    right: preference.rightOverride ? preference.rightSelection : undefined,
    rightOverride: preference.rightOverride,
  }
}

/** 合并双栏实测变量：模板默认值 < 左栏已填变量 < 对比页变量输入（留空表示不提供，交由服务端报 VARIABLE_INVALID）。 */
export function mergeCompareVariables(
  templateVariables: readonly TemplateVariableMeta[],
  stateVariables: Readonly<Record<string, string>>,
  compareVariables: Readonly<Record<string, string>>,
  language: 'zh' | 'en',
): Record<string, string> {
  const merged: Record<string, string> = {}
  for (const variable of templateVariables) {
    const value = localizeVariable(variable.defaultValue, language)
    if (value.trim() !== '') merged[variable.name] = value
  }
  for (const [name, value] of Object.entries(stateVariables)) {
    if (value.trim() !== '') merged[name] = value
    else delete merged[name]
  }
  for (const [name, value] of Object.entries(compareVariables)) {
    if (value.trim() !== '') merged[name] = value
    else delete merged[name]
  }
  return merged
}

/** 从历史评估记录中取该链最新一份报告（含 compare 报告）。 */
export function pickLatestForChain(records: readonly EvaluationRecord[], chainId: string): EvaluationRecord | null {
  let latest: EvaluationRecord | null = null
  for (const record of records) {
    if (record.chainId !== chainId) continue
    if (latest === null || record.createdAt >= latest.createdAt) latest = record
  }
  return latest
}

/** 对比评估前置校验：四段输入任一为空白都视为未就绪。 */
export function isCompareInputIncomplete(
  compareInput:
    { originalPrompt: string; originalOutput: string; currentOutput: string; testInput: string } | undefined,
): boolean {
  return (
    !compareInput ||
    [compareInput.originalPrompt, compareInput.testInput, compareInput.originalOutput, compareInput.currentOutput].some(
      (value) => !value.trim(),
    )
  )
}

export type ComparePhase = 'idle' | 'running' | 'done' | 'error' | 'stopped'

export type CompareSidePhase = 'idle' | 'running' | 'done' | 'error' | 'stopped'

export type CompareSideStats = {
  durationMs: number
  ttftMs: number | null
  usage: UsageSummary | null
}

export type CompareRunState = {
  phase: ComparePhase
  sidePhase: { original: CompareSidePhase; current: CompareSidePhase }
  output: { original: string; current: string }
  reasoning: { original: string; current: string }
  stats: { original: CompareSideStats; current: CompareSideStats }
}

const EMPTY_COMPARE_STATS: CompareSideStats = { durationMs: 0, ttftMs: null, usage: null }

export function emptyCompareState(): CompareRunState {
  return {
    phase: 'idle',
    sidePhase: { original: 'idle', current: 'idle' },
    output: { original: '', current: '' },
    reasoning: { original: '', current: '' },
    stats: { original: { ...EMPTY_COMPARE_STATS }, current: { ...EMPTY_COMPARE_STATS } },
  }
}

export function isCompareSideTerminal(phase: CompareSidePhase): boolean {
  return phase === 'done' || phase === 'error' || phase === 'stopped'
}

function overallComparePhase(sidePhase: CompareRunState['sidePhase']): ComparePhase {
  if (sidePhase.original === 'error' || sidePhase.current === 'error') return 'error'
  if (sidePhase.original === 'stopped' || sidePhase.current === 'stopped') return 'stopped'
  return 'done'
}

/** 外层流结束或中止时收尾：把仍未到达终态的一侧标为 fallback，并在两侧均终态后退出 running。 */
export function finalizeCompareState(prev: CompareRunState, fallback: CompareSidePhase): CompareRunState {
  const sidePhase = {
    original: isCompareSideTerminal(prev.sidePhase.original) ? prev.sidePhase.original : fallback,
    current: isCompareSideTerminal(prev.sidePhase.current) ? prev.sidePhase.current : fallback,
  }
  if (
    prev.phase !== 'running' &&
    isCompareSideTerminal(prev.sidePhase.original) &&
    isCompareSideTerminal(prev.sidePhase.current)
  ) {
    return { ...prev, sidePhase }
  }
  return { ...prev, sidePhase, phase: overallComparePhase(sidePhase) }
}

/** 应用单个双栏流事件：单侧 done/error 只更新该侧终态，两侧都终态后才切换整体 phase。 */
export function applyCompareEvent(prev: CompareRunState, event: CompareStreamEvent): CompareRunState {
  switch (event.type) {
    case 'delta':
      return { ...prev, output: { ...prev.output, [event.side]: prev.output[event.side] + event.text } }
    case 'reasoning':
      return { ...prev, reasoning: { ...prev.reasoning, [event.side]: prev.reasoning[event.side] + event.text } }
    case 'usage':
      return { ...prev, stats: { ...prev.stats, [event.side]: { ...prev.stats[event.side], usage: event.usage } } }
    case 'done': {
      const sidePhase = {
        ...prev.sidePhase,
        [event.side]: event.stopped ? ('stopped' as const) : ('done' as const),
      }
      const bothTerminal = isCompareSideTerminal(sidePhase.original) && isCompareSideTerminal(sidePhase.current)
      return {
        ...prev,
        sidePhase,
        phase: bothTerminal ? overallComparePhase(sidePhase) : prev.phase,
        stats: {
          ...prev.stats,
          [event.side]: {
            durationMs: event.durationMs,
            ttftMs: event.ttftMs,
            usage: event.usage ?? prev.stats[event.side].usage,
          },
        },
      }
    }
    case 'error': {
      const sidePhase = { ...prev.sidePhase, [event.side]: 'error' as const }
      const bothTerminal = isCompareSideTerminal(sidePhase.original) && isCompareSideTerminal(sidePhase.current)
      return { ...prev, sidePhase, phase: bothTerminal ? overallComparePhase(sidePhase) : prev.phase }
    }
    default:
      return prev
  }
}

const ERROR_KEYS: Partial<Record<PromptErrorCode, string>> = {
  INPUT_EMPTY: 'evalErrorEmpty',
  INPUT_TOO_LONG: 'evalErrorTooLong',
  MODEL_UNAVAILABLE: 'evalErrorModel',
  PROVIDER_TIMEOUT: 'evalErrorTimeout',
  PROVIDER_ABORTED: 'evalErrorAborted',
  PROVIDER_ERROR: 'evalErrorProvider',
  INVALID_REQUEST: 'evalErrorInvalid',
  TEMPLATE_NOT_FOUND: 'evalErrorTemplate',
}

export type UseEvaluationArgs = {
  language: 'zh' | 'en'
  connection: RpcConnection | undefined
  state: WorkbenchState
  models: readonly CatalogModel[]
  t: Translate
  notify: (message: string) => void
  waitForPendingSaves: () => Promise<void>
  customTemplates: readonly CustomTemplate[]
}

export function useEvaluation({
  language,
  connection,
  state,
  models,
  t,
  notify,
  waitForPendingSaves,
  customTemplates,
}: UseEvaluationArgs) {
  const [tab, setTab] = useState<EvaluationTab>('optimize')
  const [evalMode, setEvalModeState] = useState<'prompt-only' | 'result'>('prompt-only')
  const [evaluationTemplateId, setEvaluationTemplateIdState] = useState<string>(
    () => EVALUATION_TEMPLATE_IDS['prompt-only'],
  )
  const evaluationTemplateIdRef = useRef(evaluationTemplateId)
  evaluationTemplateIdRef.current = evaluationTemplateId
  const customTemplatesRef = useRef(customTemplates)
  customTemplatesRef.current = customTemplates
  const setEvaluationTemplateId = useCallback((templateId: string): void => {
    setEvaluationTemplateIdState(templateId)
  }, [])
  const setEvalMode = useCallback((mode: EvaluationMode): void => {
    // Tab 2 的模式选择器只保留 prompt-only / result；compare 报告按记录自身 mode 区分。
    if (mode !== 'prompt-only' && mode !== 'result') return
    setEvalModeState(mode)
    setEvaluationTemplateIdState((previous) => {
      const builtinIds = Object.values(EVALUATION_TEMPLATE_IDS)
      if (builtinIds.includes(previous as (typeof builtinIds)[number])) return EVALUATION_TEMPLATE_IDS[mode]
      const stillExists = customTemplatesRef.current.some((item) => item.id === previous)
      return stillExists ? previous : EVALUATION_TEMPLATE_IDS[mode]
    })
  }, [])
  const [comparePreference, setComparePreferenceState] = useState<ComparePreference>(() => readComparePreference())
  const [judge, setJudgeState] = useState<JudgePreference>(() => readJudgePreference())
  const [testInput, setTestInput] = useState('')
  const [modelOutput, setModelOutput] = useState('')
  const [compareTestInput, setCompareTestInput] = useState('')
  const [compareVariables, setCompareVariables] = useState<Record<string, string>>({})
  const comparePreferenceRef = useRef(comparePreference)
  comparePreferenceRef.current = comparePreference
  const level = comparePreference.level
  const rightOverride = comparePreference.rightOverride
  const rightSelection = comparePreference.rightSelection
  const testSelection = comparePreference.testSelection
  const [compare, setCompare] = useState<CompareRunState>(() => emptyCompareState())
  const [compareError, setCompareError] = useState<string | null>(null)
  const lastCompareInputRef = useRef<{
    originalPrompt: string
    originalOutput: string
    currentOutput: string
    testInput: string
  } | null>(null)
  const [hasCompareInput, setHasCompareInput] = useState(false)
  const historyAbortRef = useRef<AbortController | null>(null)
  const [evaluation, setEvaluation] = useState<EvaluationRecord | null>(null)
  const [evaluating, setEvaluating] = useState(false)
  const [evalError, setEvalError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const stateRef = useRef(state)
  stateRef.current = state
  const languageRef = useRef(language)
  languageRef.current = language
  const tRef = useRef(t)
  tRef.current = t
  const judgeRef = useRef(judge)
  judgeRef.current = judge
  const evalModeRef = useRef(evalMode)
  evalModeRef.current = evalMode
  const levelRef = useRef(level)
  levelRef.current = level
  const compareTestInputRef = useRef(compareTestInput)
  compareTestInputRef.current = compareTestInput
  const compareAbortRef = useRef<AbortController | null>(null)
  const testInputRef = useRef(testInput)
  testInputRef.current = testInput
  const compareVariablesRef = useRef(compareVariables)
  compareVariablesRef.current = compareVariables
  const modelOutputRef = useRef(modelOutput)
  modelOutputRef.current = modelOutput
  const historyEvaluationsRef = useRef<EvaluationRecord[]>([])
  const lastChainIdRef = useRef<string | null>(state.chain?.id ?? null)

  const setJudge = useCallback((next: JudgePreference): void => {
    writeJudgePreference(next)
    setJudgeState(next)
  }, [])

  const updateComparePreference = useCallback((patch: Partial<ComparePreference>): void => {
    const next = { ...comparePreferenceRef.current, ...patch }
    comparePreferenceRef.current = next
    writeComparePreference(next)
    setComparePreferenceState(next)
  }, [])

  const setLevel = useCallback(
    (next: EvaluationLevel): void => updateComparePreference({ level: next }),
    [updateComparePreference],
  )

  const setRightOverride = useCallback(
    (next: boolean): void => {
      updateComparePreference({ rightOverride: next })
    },
    [updateComparePreference],
  )

  const setRightSelection = useCallback(
    (next: CompareSideSelection): void => {
      updateComparePreference({ rightSelection: next })
    },
    [updateComparePreference],
  )

  const setTestSelection = useCallback(
    (next: CompareSideSelection): void => {
      updateComparePreference({ testSelection: next })
    },
    [updateComparePreference],
  )

  const setCompareVariable = useCallback((name: string, value: string): void => {
    setCompareVariables((prev) => ({ ...prev, [name]: value }))
  }, [])

  const target: ResolvedEvaluationTarget = resolveEvaluationTarget(state)
  const evaluationTarget: ResolvedEvaluationTarget | null =
    evaluation !== null ? resolveEvaluationTargetForRecord(evaluation, state) : null
  const sameTarget =
    evaluationTarget !== null &&
    evaluationTarget.target === target.target &&
    (evaluationTarget.versionId ?? null) === (target.versionId ?? null) &&
    (evaluationTarget.chainId ?? null) === (target.chainId ?? null)
  const stale = evaluation !== null && sameTarget && isEvaluationStale(evaluation, target.text)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      abortRef.current?.abort()
      abortRef.current = null
      compareAbortRef.current?.abort()
      compareAbortRef.current = null
      historyAbortRef.current?.abort()
      historyAbortRef.current = null
    }
  }, [])

  // 读取宿主持久化的评估记录：恢复历史链时按链 id 回填最新一份报告。
  const refreshHistoryEvaluations = useCallback((): void => {
    if (!connection?.rpc?.call) return
    // 连续刷新时中止上一次在途请求，避免慢响应覆盖较新的历史结果。
    historyAbortRef.current?.abort()
    const controller = new AbortController()
    historyAbortRef.current = controller
    loadHistory(connection, controller.signal)
      .then((snapshot) => {
        if (!mountedRef.current || controller.signal.aborted) return
        historyEvaluationsRef.current = snapshot.evaluations
        const chainId = stateRef.current.chain?.id
        if (!chainId) return
        setEvaluation((current) => {
          if (current && current.chainId === chainId) return current
          return pickLatestForChain(snapshot.evaluations, chainId)
        })
      })
      .catch(() => {
        // 历史读取失败不影响当前评估，历史页会给出独立错误提示。
      })
      .finally(() => {
        if (historyAbortRef.current === controller) historyAbortRef.current = null
      })
  }, [connection])

  useEffect(() => {
    refreshHistoryEvaluations()
  }, [refreshHistoryEvaluations])

  // 切换到另一条版本链时同步对应评估报告；同一链内保持当前报告（微调后由 stale 提示过期）。
  useEffect(() => {
    const chainId = state.chain?.id ?? null
    const chainChanged = chainId !== lastChainIdRef.current
    if (chainChanged) {
      lastChainIdRef.current = chainId
      // 对比实测输入只在当前链内存有效，切链后不得拿旧链输入重跑 compare。
      lastCompareInputRef.current = null
      setHasCompareInput(false)
      setEvalError(null)
      if (!chainId) {
        setEvaluation(null)
        return
      }
      setEvaluation((current) => {
        if (current && current.chainId === chainId) return current
        return pickLatestForChain(historyEvaluationsRef.current, chainId)
      })
    }
    // 恢复同一链的历史快照时 chain id 不变，但只读态切换仍需回读宿主最新评估。
    if (chainChanged || state.readonlySnapshot) refreshHistoryEvaluations()
  }, [state.chain?.id, state.readonlySnapshot, refreshHistoryEvaluations])

  const stopEvaluation = useCallback((): void => {
    const controller = abortRef.current
    abortRef.current = null
    controller?.abort()
    setEvaluating(false)
  }, [])

  const stopCompare = useCallback((): void => {
    const controller = compareAbortRef.current
    compareAbortRef.current = null
    controller?.abort()
    setCompare((current) => ({
      ...current,
      phase: 'stopped',
      sidePhase: {
        original: isCompareSideTerminal(current.sidePhase.original) ? current.sidePhase.original : 'stopped',
        current: isCompareSideTerminal(current.sidePhase.current) ? current.sidePhase.current : 'stopped',
      },
    }))
  }, [])

  const runCompare = useCallback(async (): Promise<void> => {
    if (compareAbortRef.current) return
    const current = stateRef.current
    const test = compareTestInputRef.current
    setCompareError(null)
    if (test.trim().length === 0) {
      setCompareError(tRef.current('evalErrorNeedCompareInput'))
      return
    }
    const originalPrompt = current.chain?.originalPrompt ?? current.input
    const currentPrompt = current.chain ? currentEffectiveText(current) : current.input
    if (originalPrompt.trim().length === 0 || currentPrompt.trim().length === 0) {
      setCompareError(tRef.current('evalErrorEmpty'))
      return
    }
    const selection = resolveCompareSideSelections(comparePreferenceRef.current, {
      provider: current.provider,
      model: current.model,
      reasoningEffort: current.reasoningEffort,
    })
    const variables = mergeCompareVariables(
      findTemplateMeta(current.templateId)?.variables ?? [],
      current.variables,
      compareVariablesRef.current,
      languageRef.current,
    )
    const request = buildCompareRequest({
      language: languageRef.current,
      testInput: test,
      originalPrompt,
      currentPrompt,
      variables,
      left: selection.left,
      right: selection.right,
      rightOverride: selection.rightOverride,
    })
    const controller = new AbortController()
    compareAbortRef.current = controller
    setCompare({
      ...emptyCompareState(),
      phase: 'running',
      sidePhase: { original: 'running', current: 'running' },
    })
    try {
      const outcome = await runCompareStream(request, {
        signal: controller.signal,
        onEvent: (event) => {
          if (!mountedRef.current || compareAbortRef.current !== controller) return
          setCompare((prev) => applyCompareEvent(prev, event))
          if (event.type === 'error') {
            setCompareError(tRef.current((ERROR_KEYS[event.code] ?? 'evalErrorProvider') as Parameters<Translate>[0]))
          }
        },
      })
      if (!mountedRef.current || compareAbortRef.current !== controller) return
      if (outcome.status === 'error') {
        setCompare((prev) => ({ ...finalizeCompareState(prev, 'error'), phase: 'error' }))
        setCompareError(tRef.current((ERROR_KEYS[outcome.code] ?? 'evalErrorProvider') as Parameters<Translate>[0]))
      } else if (outcome.status === 'stopped') {
        setCompare((prev) => ({ ...finalizeCompareState(prev, 'stopped'), phase: 'stopped' }))
      }
    } finally {
      if (compareAbortRef.current === controller) compareAbortRef.current = null
      if (mountedRef.current) {
        setCompare((prev) => (prev.phase === 'running' ? finalizeCompareState(prev, 'done') : prev))
      }
    }
  }, [])

  useEffect(() => {
    const selected = evaluationTemplateIdRef.current
    const builtinIds = Object.values(EVALUATION_TEMPLATE_IDS) as string[]
    if (builtinIds.includes(selected)) {
      const expected = EVALUATION_TEMPLATE_IDS[evalModeRef.current]
      if (selected !== expected) setEvaluationTemplateIdState(expected)
      return
    }
    if (!customTemplates.some((item) => item.id === selected && item.templateType === 'evaluate')) {
      setEvaluationTemplateIdState(EVALUATION_TEMPLATE_IDS[evalModeRef.current])
    }
  }, [customTemplates])

  const runEvaluation = useCallback(
    async (options?: {
      mode?: EvaluationMode
      switchTab?: boolean
      retryEvaluationId?: string
      compare?: { originalPrompt: string; originalOutput: string; currentOutput: string; testInput: string }
    }): Promise<void> => {
      if (options?.switchTab) setTab('evaluate')
      if (abortRef.current) return
      const mode = options?.mode ?? evalModeRef.current
      const current = stateRef.current
      const resolved = resolveEvaluationTarget(current)
      setEvalError(null)
      if (resolved.text.trim().length === 0) {
        setEvalError(tRef.current('evalErrorEmpty'))
        return
      }
      const test = testInputRef.current
      const output = modelOutputRef.current
      if (mode === 'result' && (test.trim().length === 0 || output.trim().length === 0)) {
        setEvalError(tRef.current('evalErrorNeedResult'))
        return
      }
      const compareInput =
        options?.compare ?? (mode === 'compare' ? (lastCompareInputRef.current ?? undefined) : undefined)
      if (compareInput) {
        lastCompareInputRef.current = compareInput
        setHasCompareInput(true)
      }
      if (mode === 'compare' && isCompareInputIncomplete(compareInput)) {
        setEvalError(tRef.current('evalErrorNeedCompare'))
        return
      }
      const preference = judgeRef.current
      const payload: EvaluatePromptPayload = {
        language: languageRef.current,
        mode,
        prompt: resolved.text,
        level: levelRef.current,
        ...(options?.retryEvaluationId
          ? { retryEvaluationId: options.retryEvaluationId }
          : {
              templateId: customTemplatesRef.current.some(
                (item) => item.id === evaluationTemplateIdRef.current && item.templateType === 'evaluate',
              )
                ? evaluationTemplateIdRef.current
                : EVALUATION_TEMPLATE_IDS[mode],
            }),
        ...(resolved.target === 'input' ? {} : { target: resolved.target }),
        ...(resolved.chainId ? { chainId: resolved.chainId } : {}),
        ...(resolved.versionId ? { versionId: resolved.versionId } : {}),
        ...(mode === 'result' ? { testInput: test, modelOutput: output } : {}),
        ...(mode === 'compare' && compareInput
          ? {
              originalPrompt: compareInput.originalPrompt,
              originalOutput: compareInput.originalOutput,
              modelOutput: compareInput.currentOutput,
              testInput: compareInput.testInput,
            }
          : {}),
      }
      const mainProvider = current.provider
      const mainModel = current.model
      if (preference.override && preference.provider && preference.model) {
        payload.provider = preference.provider
        payload.model = preference.model
        payload.reasoningEffort = preference.reasoningEffort
      } else if (mainProvider && mainModel) {
        payload.provider = mainProvider
        payload.model = mainModel
        payload.reasoningEffort = current.reasoningEffort
      }
      const controller = new AbortController()
      abortRef.current = controller
      setEvaluating(true)
      try {
        await waitForPendingSaves()
        const result = await evaluatePrompt(connection, payload, controller.signal)
        if (!mountedRef.current || abortRef.current !== controller) return
        setEvaluation(result.evaluation)
        if (result.evaluation.chainId) {
          const others = historyEvaluationsRef.current.filter((item) => item.id !== result.evaluation.id)
          historyEvaluationsRef.current = [...others, result.evaluation]
        }
        if (result.retryCount > 0) notify(tRef.current('evalRetriedToast'))
        if (result.evaluation.status === 'degraded') notify(tRef.current('evalDegradedToast'))
      } catch (error: unknown) {
        if (!mountedRef.current || abortRef.current !== controller) return
        if (controller.signal.aborted) {
          setEvaluating(false)
          return
        }
        if (error instanceof ClientApiError && error.kind === 'rpcError' && error.code) {
          const key = ERROR_KEYS[error.code as PromptErrorCode]
          if (key) {
            setEvalError(tRef.current(key as Parameters<Translate>[0]))
            setEvaluating(false)
            return
          }
        }
        setEvalError(formatClientApiError(error, tRef.current).slice(0, 160))
      } finally {
        if (abortRef.current === controller) abortRef.current = null
        if (mountedRef.current) setEvaluating(false)
      }
    },
    [connection, notify, waitForPendingSaves],
  )

  const rerunCompare = useCallback(async (): Promise<void> => {
    await runEvaluation({ mode: 'compare' })
  }, [runEvaluation])

  const sendCompare = useCallback(async (): Promise<void> => {
    const current = stateRef.current
    const originalPrompt = current.chain?.originalPrompt ?? current.input
    setCompareError(null)
    await runEvaluation({
      mode: 'compare',
      switchTab: true,
      compare: {
        originalPrompt,
        originalOutput: compare.output.original,
        currentOutput: compare.output.current,
        testInput: compareTestInputRef.current,
      },
    })
  }, [runEvaluation, compare.output.original, compare.output.current])

  const mainSelection = { provider: state.provider, model: state.model, reasoningEffort: state.reasoningEffort }
  const canRerunCompare = hasCompareInput && !state.readonlySnapshot

  return {
    tab,
    setTab,
    evalMode,
    setEvalMode,
    evaluationTemplateId,
    setEvaluationTemplateId,
    level,
    setLevel,
    judge,
    setJudge,
    mainSelection,
    models,
    testInput,
    setTestInput,
    modelOutput,
    setModelOutput,
    compareTestInput,
    setCompareTestInput,
    rightOverride,
    setRightOverride,
    rightSelection,
    setRightSelection,
    testSelection,
    setTestSelection,
    compareVariables,
    setCompareVariable,
    compare,
    compareError,
    runCompare,
    stopCompare,
    sendCompare,
    canRerunCompare,
    rerunCompare,
    evaluation,
    evaluationTarget,
    evaluating,
    evalError,
    stale,
    target,
    runEvaluation,
    stopEvaluation,
  }
}
