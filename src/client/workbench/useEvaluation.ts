import { useCallback, useEffect, useRef, useState } from 'react'
import type { CatalogModel, PromptErrorCode } from '../../shared/contract.ts'
import type { EvaluatePromptPayload, EvaluationMode, EvaluationRecord } from '../../shared/evaluation.ts'
import { isEvaluationStale } from '../../core/evaluation/fingerprint.ts'
import {
  resolveEvaluationTarget,
  resolveEvaluationTargetForRecord,
  type ResolvedEvaluationTarget,
} from '../../core/evaluation/target.ts'
import type { WorkbenchState } from '../../core/state/workbench.ts'
import { ClientApiError, evaluatePrompt, formatClientApiError, loadHistory, type RpcConnection } from '../api.ts'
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

function pickLatestForChain(records: readonly EvaluationRecord[], chainId: string): EvaluationRecord | null {
  let latest: EvaluationRecord | null = null
  for (const record of records) {
    if (record.chainId !== chainId) continue
    if (latest === null || record.createdAt >= latest.createdAt) latest = record
  }
  return latest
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
}

export function useEvaluation({
  language,
  connection,
  state,
  models,
  t,
  notify,
  waitForPendingSaves,
}: UseEvaluationArgs) {
  const [tab, setTab] = useState<EvaluationTab>('optimize')
  const [evalMode, setEvalMode] = useState<EvaluationMode>('prompt-only')
  const [judge, setJudgeState] = useState<JudgePreference>(() => readJudgePreference())
  const [testInput, setTestInput] = useState('')
  const [modelOutput, setModelOutput] = useState('')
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
  const testInputRef = useRef(testInput)
  testInputRef.current = testInput
  const modelOutputRef = useRef(modelOutput)
  modelOutputRef.current = modelOutput
  const historyEvaluationsRef = useRef<EvaluationRecord[]>([])
  const lastChainIdRef = useRef<string | null>(state.chain?.id ?? null)

  const setJudge = useCallback((next: JudgePreference): void => {
    writeJudgePreference(next)
    setJudgeState(next)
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
    }
  }, [])

  // 读取宿主持久化的评估记录：恢复历史链时按链 id 回填最新一份报告。
  const refreshHistoryEvaluations = useCallback((): void => {
    if (!connection?.rpc?.call) return
    const controller = new AbortController()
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
  }, [connection])

  useEffect(() => {
    refreshHistoryEvaluations()
  }, [refreshHistoryEvaluations])

  // 切换到另一条版本链时同步对应评估报告；同一链内保持当前报告（微调后由 stale 提示过期）。
  useEffect(() => {
    const chainId = state.chain?.id ?? null
    if (chainId === lastChainIdRef.current) return
    lastChainIdRef.current = chainId
    setEvalError(null)
    if (!chainId) {
      setEvaluation(null)
      return
    }
    setEvaluation((current) => {
      if (current && current.chainId === chainId) return current
      return pickLatestForChain(historyEvaluationsRef.current, chainId)
    })
    refreshHistoryEvaluations()
  }, [state.chain?.id, refreshHistoryEvaluations])

  const stopEvaluation = useCallback((): void => {
    const controller = abortRef.current
    abortRef.current = null
    controller?.abort()
    setEvaluating(false)
  }, [])

  const runEvaluation = useCallback(
    async (options?: { mode?: EvaluationMode; switchTab?: boolean }): Promise<void> => {
      if (options?.switchTab) setTab('evaluate')
      if (abortRef.current) return
      const mode = options?.mode ?? evalModeRef.current
      if (options?.mode && options.mode !== evalModeRef.current) setEvalMode(options.mode)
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
      const preference = judgeRef.current
      const payload: EvaluatePromptPayload = {
        language: languageRef.current,
        mode,
        prompt: resolved.text,
        ...(resolved.target === 'input' ? {} : { target: resolved.target }),
        ...(resolved.chainId ? { chainId: resolved.chainId } : {}),
        ...(resolved.versionId ? { versionId: resolved.versionId } : {}),
        ...(mode === 'result' ? { testInput: test, modelOutput: output } : {}),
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

  const mainSelection = { provider: state.provider, model: state.model, reasoningEffort: state.reasoningEffort }

  return {
    tab,
    setTab,
    evalMode,
    setEvalMode,
    judge,
    setJudge,
    mainSelection,
    models,
    testInput,
    setTestInput,
    modelOutput,
    setModelOutput,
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
