import { useEffect, useReducer, useRef, useState } from 'react'
import {
  CONFIG_DEFAULTS,
  ERROR_CODES,
  isValidIterationFeedback,
  type CatalogResponse,
  type PromptMode,
  type PromptStreamRequest,
} from '../../shared/contract.ts'
import { resolveDefaultTemplateId } from '../../shared/template-meta.ts'
import {
  activeVersion,
  canStart,
  createWorkbenchState,
  currentEffectiveText,
  isChainAtCap,
  isFocusBriefOverLimit,
  isIterationFeedbackOverLimit,
  isOverLimit,
  isRunning,
  reduceWorkbench,
  type WorkbenchAction,
  type WorkbenchState,
} from '../../core/state/workbench.ts'
import {
  copyChainFromVersion as copyVersionToChain,
  effectiveContent,
  type VersionChain,
} from '../../core/state/versions.ts'
import {
  buildStreamRequest,
  copyText,
  loadCatalog,
  runPromptStream,
  saveHistoryChain,
  updateConfig,
  type RpcConnection,
  type RuntimeConfigPatch,
} from '../api.ts'

export type CopyState = 'idle' | 'copied' | 'failed'

function newChainId(): string {
  const uuid = globalThis.crypto?.randomUUID?.()
  if (uuid) return `chain-${uuid}`
  return `chain-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function usePromptStream(language: 'zh' | 'en', connection: RpcConnection | undefined) {
  const [state, dispatch] = useReducer(reduceWorkbench, undefined, () => createWorkbenchState())
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null)
  const [catalogErrorReason, setCatalogErrorReason] = useState<string | null>(null)
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const abortRef = useRef<AbortController | null>(null)
  const startedAtRef = useRef(0)
  const firstTokenAtRef = useRef<number | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const userTouchedModeRef = useRef(false)
  const userTouchedModelRef = useRef(false)
  const lastSavedChainRef = useRef<VersionChain | null>(null)
  const pendingRestoredChainRef = useRef<VersionChain | null>(null)
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve())
  const [historySaveError, setHistorySaveError] = useState<string | null>(null)

  useEffect(() => {
    if (!connection?.rpc?.call) return
    const controller = new AbortController()
    let alive = true
    loadCatalog(connection, controller.signal)
      .then((loaded) => {
        if (!alive) return
        setCatalog(loaded)
        setCatalogErrorReason(null)
        if (!userTouchedModelRef.current && loaded.defaultSelection) {
          dispatch({
            type: 'setModel',
            provider: loaded.defaultSelection.provider,
            model: loaded.defaultSelection.model,
            reasoningEffort: loaded.defaultSelection.reasoningEffort ?? null,
          })
        }
        if (!userTouchedModeRef.current) {
          const defaultTemplateId = resolveDefaultTemplateId(loaded.defaultMode, loaded.defaultTemplateId)
          dispatch({ type: 'setMode', mode: loaded.defaultMode, templateId: defaultTemplateId, variables: {} })
        }
      })
      .catch((error: unknown) => {
        if (!alive) return
        const reason = error instanceof Error && error.message.trim() ? error.message.trim() : '目录请求失败'
        setCatalogErrorReason(reason.slice(0, 80))
      })
    return () => {
      alive = false
      controller.abort()
    }
  }, [connection])

  useEffect(
    () => () => {
      const controller = abortRef.current
      abortRef.current = null
      controller?.abort()
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    },
    [],
  )

  // 版本链每次变化（优化完成、迭代、微调、复制或恢复后的新链）都按序保存到宿主；恢复已有链不重复落库。
  useEffect(() => {
    const chain = state.chain
    if (!chain || chain.versions.length === 0 || state.phase === 'running') return
    if (pendingRestoredChainRef.current === chain) {
      pendingRestoredChainRef.current = null
      lastSavedChainRef.current = chain
      return
    }
    if (lastSavedChainRef.current === chain) return
    lastSavedChainRef.current = chain
    const call = connection?.rpc?.call
    if (!call) return
    const saved = chain
    saveQueueRef.current = saveQueueRef.current.then(async () => {
      try {
        await saveHistoryChain(connection, saved)
        if (lastSavedChainRef.current === saved) setHistorySaveError(null)
      } catch (error: unknown) {
        if (lastSavedChainRef.current === saved) lastSavedChainRef.current = null
        const reason = error instanceof Error && error.message.trim() ? error.message.trim() : '历史保存失败'
        setHistorySaveError(reason.slice(0, 120))
      }
    })
  }, [state.chain, state.phase, connection])

  const maxInputChars = catalog?.maxInputChars ?? CONFIG_DEFAULTS.maxInputChars
  const models = catalog?.models ?? []
  const modelIndex =
    state.provider.length > 0 && state.model.length > 0
      ? models.findIndex((item) => item.provider === state.provider && item.model === state.model)
      : -1
  const effectiveState: WorkbenchState =
    modelIndex >= 0 ? state : { ...state, provider: '', model: '', reasoningEffort: null }

  const stopOptimization = (): void => {
    abortRef.current?.abort()
  }

  /** 发起一次流式运行：先派发 start 建立运行态，再把流事件逐一交给 reducer。 */
  const runRequest = (request: PromptStreamRequest, start: Extract<WorkbenchAction, { type: 'start' }>): void => {
    const controller = new AbortController()
    abortRef.current = controller
    startedAtRef.current = start.now ?? Date.now()
    firstTokenAtRef.current = null
    let receivedTerminal = false
    setCopyState('idle')
    dispatch(start)
    void runPromptStream(request, {
      signal: controller.signal,
      onEvent: (event) => {
        if (abortRef.current !== controller) return
        if ((event.type === 'delta' || event.type === 'reasoning') && firstTokenAtRef.current === null) {
          firstTokenAtRef.current = Date.now() - startedAtRef.current
        }
        if (event.type === 'done' || event.type === 'error') receivedTerminal = true
        dispatch({ type: 'stream', event })
      },
    }).then((outcome) => {
      const active = abortRef.current === controller
      if (active) abortRef.current = null
      if (!active || receivedTerminal) return
      if (outcome.status === 'stopped') {
        dispatch({
          type: 'stream',
          event: {
            type: 'done',
            finishReason: 'aborted',
            stopped: true,
            usage: null,
            durationMs: Date.now() - startedAtRef.current,
            ttftMs: firstTokenAtRef.current,
          },
        })
      } else if (outcome.status === 'error') {
        dispatch({ type: 'error', code: outcome.code })
      }
    })
  }

  const startOptimization = (): void => {
    if (isRunning(state)) return
    if (isOverLimit(state, maxInputChars)) {
      dispatch({ type: 'error', code: ERROR_CODES.inputTooLong })
      return
    }
    if (isFocusBriefOverLimit(state)) {
      dispatch({ type: 'error', code: ERROR_CODES.invalidRequest })
      return
    }
    if (state.input.trim().length === 0) {
      dispatch({ type: 'error', code: ERROR_CODES.emptyInput })
      return
    }
    if (!canStart(state, maxInputChars)) return
    const request = buildStreamRequest(effectiveState, language)
    runRequest(request, { type: 'start', kind: 'optimize', now: Date.now(), chainId: newChainId() })
  }

  /** 基于当前查看版本的生效文本与反馈，流式生成下一不可变版本。 */
  const startIteration = (): void => {
    if (isRunning(state)) return
    if (isIterationFeedbackOverLimit(state)) {
      dispatch({ type: 'error', code: ERROR_CODES.iterationFeedbackInvalid })
      return
    }
    const chain = state.chain
    const base = activeVersion(state)
    if (!chain || !base || isChainAtCap(state)) return
    if (!isValidIterationFeedback(state.iterationFeedback)) {
      dispatch({ type: 'error', code: ERROR_CODES.iterationFeedbackInvalid })
      return
    }
    const feedback = state.iterationFeedback.trim()
    const request = buildStreamRequest(effectiveState, language, {
      mode: chain.mode,
      templateId: state.iterationTemplateId,
      input: effectiveContent(base),
      feedback,
    })
    runRequest(request, { type: 'start', kind: 'iterate', now: Date.now(), feedback })
  }

  /** 错误卡片的重试：迭代失败只沿用当前版本与反馈重试，不回退为新建优化链；其余回到优化。 */
  const retryLastRun = (): void => {
    if (state.streamingKind === 'iterate') {
      startIteration()
      return
    }
    startOptimization()
  }

  /** 以指定版本的生效文本作为新链 v1 复制一条新链。 */
  const copyChainFromVersion = (versionId: string): void => {
    if (isRunning(state)) return
    dispatch({ type: 'copyChain', versionId, chainId: newChainId(), now: Date.now() })
  }

  const clearAll = (): void => {
    const controller = abortRef.current
    abortRef.current = null
    controller?.abort()
    setCopyState('idle')
    dispatch({ type: 'reset' })
    dispatch({ type: 'setInput', input: '' })
    dispatch({ type: 'setFocusBrief', focusBrief: '' })
    dispatch({ type: 'setTemplate', templateId: state.templateId, variables: {} })
  }

  /** 读取系统剪贴板；不支持或没有权限时返回 unavailable，交由调用方给出可操作提示。 */
  const pasteFromClipboard = async (): Promise<'ok' | 'empty' | 'unavailable'> => {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
    if (!clipboard?.readText) return 'unavailable'
    try {
      const text = await clipboard.readText()
      if (!text) return 'empty'
      dispatch({ type: 'setInput', input: text })
      return 'ok'
    } catch {
      return 'unavailable'
    }
  }

  const handleCopy = (): void => {
    const text = currentEffectiveText(state)
    if (text.length === 0) return
    void copyText(text).then((ok) => {
      setCopyState(ok ? 'copied' : 'failed')
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      if (ok) copyTimerRef.current = setTimeout(() => setCopyState('idle'), 2000)
    })
  }

  const stopActiveRun = (): void => {
    const controller = abortRef.current
    abortRef.current = null
    controller?.abort()
    setCopyState('idle')
  }

  /** 从历史记录恢复版本链到工作台；恢复本身不刷新记录的活跃时间。 */
  const restoreHistoryChain = (chain: VersionChain, versionId?: string): void => {
    stopActiveRun()
    pendingRestoredChainRef.current = chain
    dispatch({ type: 'restoreChain', chain, versionId })
  }

  /** 以历史版本的生效文本新建一条复制链并载入工作台，后续改动按新链保存。 */
  const copyHistoryVersion = (chain: VersionChain, versionId: string): boolean => {
    const copied = copyVersionToChain(chain, versionId, { chainId: newChainId(), now: Date.now() })
    if (!copied) return false
    stopActiveRun()
    dispatch({ type: 'restoreChain', chain: copied, versionId: copied.versions[0]?.id })
    return true
  }

  /** 把配置补丁经宿主 configEditor 写回；成功后即时刷新界面使用的目录与隐私模式状态。 */
  const saveConfig = async (patch: RuntimeConfigPatch): Promise<{ ok: boolean; error?: string }> => {
    try {
      const next = await updateConfig(connection, patch)
      setCatalog((previous) => (previous ? { ...previous, ...next } : previous))
      // 空白且用户未手动切换过时，让新的默认类型与默认模板立即反映到工作台。
      if (
        !userTouchedModeRef.current &&
        (state.chain === null || state.chain.versions.length === 0) &&
        state.phase !== 'running'
      ) {
        const defaultTemplateId = resolveDefaultTemplateId(next.defaultMode, next.defaultTemplateId)
        dispatch({ type: 'setMode', mode: next.defaultMode, templateId: defaultTemplateId, variables: {} })
      }
      return { ok: true }
    } catch (error: unknown) {
      const reason = error instanceof Error && error.message.trim() ? error.message.trim() : '配置保存失败'
      return { ok: false, error: reason.slice(0, 120) }
    }
  }

  const selectMode = (mode: PromptMode): void => {
    userTouchedModeRef.current = true
    if (state.mode === mode) return
    dispatch({ type: 'setMode', mode })
  }

  const selectTemplate = (templateId: string): void => {
    userTouchedModeRef.current = true
    dispatch({ type: 'setTemplate', templateId })
  }

  const selectIterationTemplate = (templateId: string): void => {
    dispatch({ type: 'setIterationTemplate', templateId })
  }

  const selectModel = (selection: { provider: string; model: string; reasoningEffort: string | null }): void => {
    userTouchedModelRef.current = true
    dispatch({ type: 'setModel', ...selection })
  }

  return {
    state,
    dispatch,
    catalog,
    catalogErrorReason,
    copyState,
    maxInputChars,
    models,
    modelIndex,
    startOptimization,
    startIteration,
    retryLastRun,
    copyChainFromVersion,
    stopOptimization,
    clearAll,
    pasteFromClipboard,
    handleCopy,
    selectMode,
    selectTemplate,
    selectIterationTemplate,
    selectModel,
    restoreHistoryChain,
    copyHistoryVersion,
    saveConfig,
    historySaveError,
  }
}
