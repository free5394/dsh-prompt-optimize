import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import {
  CONFIG_DEFAULTS,
  DEFAULT_TEMPLATE_BY_MODE,
  ERROR_CODES,
  ITERATION_TEMPLATE_ID,
  isValidIterationFeedback,
  REWRITE_TEMPLATE_ID,
  type CatalogResponse,
  type PromptMode,
  type PromptStreamRequest,
  type RewriteEvaluationContext,
} from '../../shared/contract.ts'
import { resolveDefaultTemplateId } from '../../shared/template-meta.ts'
import {
  isIterationTemplateAvailable,
  isOptimizeTemplateAvailable,
  retainedVariablesForTemplate,
  type CustomTemplate,
} from '../../shared/custom-templates.ts'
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
  findVersion,
  type VersionChain,
} from '../../core/state/versions.ts'
import {
  buildStreamRequest,
  copyText,
  formatClientApiError,
  loadCatalog,
  runPromptStream,
  saveHistoryChain,
  updateConfig,
  type RpcConnection,
  type RuntimeConfigPatch,
} from '../api.ts'
import type { Translate } from '../locales.ts'

export type CopyState = 'idle' | 'copied' | 'failed'

function newChainId(): string {
  const uuid = globalThis.crypto?.randomUUID?.()
  if (uuid) return `chain-${uuid}`
  return `chain-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

const EDIT_SAVE_DEBOUNCE_MS = 500
const FOCUS_REFRESH_THROTTLE_MS = 1500

export function usePromptStream(language: 'zh' | 'en', connection: RpcConnection | undefined, t: Translate) {
  const [state, dispatch] = useReducer(reduceWorkbench, undefined, () => createWorkbenchState())
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null)
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogErrorReason, setCatalogErrorReason] = useState<string | null>(null)
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const abortRef = useRef<AbortController | null>(null)
  const startedAtRef = useRef(0)
  const firstTokenAtRef = useRef<number | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const userTouchedModeRef = useRef(false)
  const userTouchedModelRef = useRef(false)
  const lastServerDefaultsRef = useRef<{ defaultMode: PromptMode; defaultTemplateId: string } | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const lastSavedChainRef = useRef<VersionChain | null>(null)
  const pendingRestoredChainRef = useRef<VersionChain | null>(null)
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve())
  const saveDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingEditChainRef = useRef<VersionChain | null>(null)
  const mountedRef = useRef(true)
  const lastCatalogRefreshRef = useRef(0)
  const catalogAbortRef = useRef<AbortController | null>(null)
  const tRef = useRef(t)
  tRef.current = t
  const lastRewriteContextRef = useRef<RewriteEvaluationContext | null>(null)
  const [historySaveError, setHistorySaveError] = useState<string | null>(null)

  const enqueueSave = useCallback(
    (chain: VersionChain): void => {
      const call = connection?.rpc?.call
      if (!call) return
      lastSavedChainRef.current = chain
      saveQueueRef.current = saveQueueRef.current.then(async () => {
        try {
          await saveHistoryChain(connection, chain)
          if (mountedRef.current && lastSavedChainRef.current === chain) setHistorySaveError(null)
        } catch (error: unknown) {
          if (lastSavedChainRef.current === chain) lastSavedChainRef.current = null
          if (mountedRef.current) {
            setHistorySaveError(formatClientApiError(error, tRef.current).slice(0, 120))
          }
        }
      })
    },
    [connection],
  )

  const flushPendingSave = useCallback((): void => {
    if (saveDebounceRef.current) {
      clearTimeout(saveDebounceRef.current)
      saveDebounceRef.current = null
    }
    const pending = pendingEditChainRef.current
    pendingEditChainRef.current = null
    if (pending) enqueueSave(pending)
  }, [enqueueSave])
  const flushPendingSaveRef = useRef(flushPendingSave)
  flushPendingSaveRef.current = flushPendingSave

  const waitForPendingSaves = useCallback(async (): Promise<void> => {
    flushPendingSave()
    await saveQueueRef.current
  }, [flushPendingSave])

  const refreshCatalog = useCallback(
    (force = false): void => {
      if (!connection?.rpc?.call) return
      const now = Date.now()
      if (!force && now - lastCatalogRefreshRef.current < FOCUS_REFRESH_THROTTLE_MS) return
      lastCatalogRefreshRef.current = now
      catalogAbortRef.current?.abort()
      const controller = new AbortController()
      catalogAbortRef.current = controller
      setCatalogLoading(true)
      loadCatalog(connection, controller.signal)
        .then((loaded) => {
          if (!mountedRef.current || catalogAbortRef.current !== controller) return
          setCatalog(loaded)
          setCatalogLoading(false)
          setCatalogErrorReason(null)
          if (!userTouchedModelRef.current && loaded.defaultSelection) {
            dispatch({
              type: 'setModel',
              provider: loaded.defaultSelection.provider,
              model: loaded.defaultSelection.model,
              reasoningEffort: loaded.defaultSelection.reasoningEffort ?? null,
            })
          }
          const defaultTemplateId = resolveDefaultTemplateId(loaded.defaultMode, loaded.defaultTemplateId)
          const previousDefaults = lastServerDefaultsRef.current
          const defaultsChanged =
            previousDefaults === null ||
            previousDefaults.defaultMode !== loaded.defaultMode ||
            previousDefaults.defaultTemplateId !== defaultTemplateId
          lastServerDefaultsRef.current = { defaultMode: loaded.defaultMode, defaultTemplateId }
          const currentState = stateRef.current
          const isBlank =
            (currentState.chain === null || currentState.chain.versions.length === 0) &&
            currentState.phase !== 'running'
          if (defaultsChanged && isBlank && !userTouchedModeRef.current) {
            dispatch({ type: 'setMode', mode: loaded.defaultMode, templateId: defaultTemplateId })
          }
        })
        .catch((error: unknown) => {
          if (!mountedRef.current || catalogAbortRef.current !== controller || controller.signal.aborted) return
          setCatalogLoading(false)
          setCatalogErrorReason(formatClientApiError(error, tRef.current).slice(0, 80))
        })
    },
    [connection],
  )

  useEffect(() => {
    mountedRef.current = true
    refreshCatalog(true)
    const onFocus = (): void => {
      refreshCatalog(false)
    }
    if (typeof window !== 'undefined') window.addEventListener('focus', onFocus)
    return () => {
      mountedRef.current = false
      catalogAbortRef.current?.abort()
      if (typeof window !== 'undefined') window.removeEventListener('focus', onFocus)
    }
  }, [refreshCatalog])

  useEffect(
    () => () => {
      flushPendingSaveRef.current()
      const controller = abortRef.current
      abortRef.current = null
      controller?.abort()
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    },
    [],
  )

  // 版本链每次变化（优化完成、迭代、微调、复制）都按序保存到宿主；只读快照或恢复已有链不重复落库。
  useEffect(() => {
    const chain = state.chain
    if (!chain || chain.versions.length === 0 || state.phase === 'running' || state.readonlySnapshot) return
    if (pendingRestoredChainRef.current === chain) {
      pendingRestoredChainRef.current = null
      lastSavedChainRef.current = chain
      return
    }
    if (lastSavedChainRef.current === chain) return
    const previous = lastSavedChainRef.current
    // 同链同版本数变化属于手工微调/重置，做 500ms 防抖以免逐字高频写盘；其余（新链/新版本）立即落盘。
    const isInPlaceEdit =
      previous !== null && previous.id === chain.id && previous.versions.length === chain.versions.length
    if (isInPlaceEdit) {
      pendingEditChainRef.current = chain
      if (saveDebounceRef.current) clearTimeout(saveDebounceRef.current)
      saveDebounceRef.current = setTimeout(() => {
        saveDebounceRef.current = null
        const latest = pendingEditChainRef.current
        pendingEditChainRef.current = null
        if (latest) enqueueSave(latest)
      }, EDIT_SAVE_DEBOUNCE_MS)
      return
    }
    flushPendingSave()
    enqueueSave(chain)
  }, [state.chain, state.phase, state.readonlySnapshot, enqueueSave, flushPendingSave])

  // 自定义模板被删除或类型与当前模式不符时，将对应槽位回退到内置默认模板。
  useEffect(() => {
    if (!catalog) return
    const custom = catalog.templates
    if (!isOptimizeTemplateAvailable(state.templateId, state.mode, custom)) {
      const fallback = DEFAULT_TEMPLATE_BY_MODE[state.mode]
      dispatch({ type: 'setTemplate', templateId: fallback, variables: {} })
    }
    if (!isIterationTemplateAvailable(state.iterationTemplateId, state.mode, custom)) {
      dispatch({ type: 'setIterationTemplate', templateId: ITERATION_TEMPLATE_ID })
    }
  }, [catalog, state.templateId, state.iterationTemplateId, state.mode])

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
    flushPendingSave()
    const request = buildStreamRequest(effectiveState, language)
    runRequest(request, { type: 'start', kind: 'optimize', now: Date.now(), chainId: newChainId() })
  }

  /** 基于当前查看版本的生效文本与反馈，流式生成下一不可变版本。 */
  const startIteration = (overrideBaseVersionId?: string): void => {
    if (isRunning(state) || state.readonlySnapshot) return
    if (isIterationFeedbackOverLimit(state)) {
      dispatch({ type: 'error', code: ERROR_CODES.iterationFeedbackInvalid })
      return
    }
    const chain = state.chain
    const baseId = typeof overrideBaseVersionId === 'string' ? overrideBaseVersionId : undefined
    const base = baseId
      ? findVersion(chain, baseId)
      : (activeVersion(state) ?? findVersion(chain, state.streamingBaseVersionId ?? ''))
    if (!chain || !base || isChainAtCap(state)) return
    if (!isValidIterationFeedback(state.iterationFeedback)) {
      dispatch({ type: 'error', code: ERROR_CODES.iterationFeedbackInvalid })
      return
    }
    flushPendingSave()
    const feedback = state.iterationFeedback.trim()
    const request = buildStreamRequest(effectiveState, language, {
      mode: chain.mode,
      templateId: state.iterationTemplateId,
      input: effectiveContent(base),
      feedback,
    })
    runRequest(request, { type: 'start', kind: 'iterate', now: Date.now(), feedback, baseVersionId: base.id })
  }

  /** 错误卡片的重试：迭代失败只沿用当前版本与反馈重试，不回退为新建优化链；其余回到优化。 */
  const retryLastRun = (): void => {
    if (state.streamingKind === 'iterate') {
      startIteration(activeVersion(state)?.id ?? state.streamingBaseVersionId ?? undefined)
      return
    }
    if (state.streamingKind === 'rewrite' && lastRewriteContextRef.current) {
      startRewrite(lastRewriteContextRef.current)
      return
    }
    startOptimization()
  }

  /** 评估驱动定向重写：以当前生效文本为 input，携带评估结论上下文流式生成 rewrite 版本。 */
  const startRewrite = (rewriteContext: RewriteEvaluationContext): void => {
    if (isRunning(state) || state.readonlySnapshot) return
    const chain = state.chain
    const base = activeVersion(state) ?? findVersion(chain, state.streamingBaseVersionId ?? '')
    if (chain) {
      if (isChainAtCap(state)) return
    } else if (state.input.trim().length === 0) {
      return
    }
    // 查看「原文」时以原始提示词为底稿，重写结果作为新版本追加到链尾。
    const baseText = chain ? (base ? effectiveContent(base) : chain.originalPrompt) : state.input
    flushPendingSave()
    lastRewriteContextRef.current = rewriteContext
    const request = buildStreamRequest(effectiveState, language, {
      mode: chain?.mode ?? state.mode,
      templateId: REWRITE_TEMPLATE_ID,
      input: baseText,
      rewriteContext,
    })
    runRequest(request, {
      type: 'start',
      kind: 'rewrite',
      now: Date.now(),
      chainId: newChainId(),
      baseVersionId: base?.id,
    })
  }

  /** 把评估补丁应用结果追加为 patch 来源的不可变新版本。 */
  const applyPatches = (versionId: string | null, text: string, patchIds: string[]): void => {
    if (isRunning(state) || state.readonlySnapshot) return
    if (text.trim().length === 0 || patchIds.length === 0) return
    flushPendingSave()
    dispatch({ type: 'applyPatches', versionId, text, patchIds, chainId: newChainId(), now: Date.now() })
  }

  /** 以指定版本的生效文本作为新链 v1 复制一条新链。 */
  const copyChainFromVersion = (versionId: string): void => {
    if (isRunning(state)) return
    flushPendingSave()
    dispatch({ type: 'copyChain', versionId, chainId: newChainId(), now: Date.now() })
  }

  /** 左栏底栏「清空」：仅清空输入文本，不销毁右侧已有版本链。 */
  const clearInputOnly = (): void => {
    dispatch({ type: 'clearInput' })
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

  /** 从历史记录恢复版本链到工作台（只读快照）；恢复本身不刷新记录的活跃时间。 */
  const restoreHistoryChain = (chain: VersionChain, versionId?: string): boolean => {
    if (!chain || chain.versions.length === 0) return false
    flushPendingSave()
    stopActiveRun()
    userTouchedModeRef.current = true
    pendingRestoredChainRef.current = chain
    dispatch({ type: 'restoreChain', chain, versionId, readonly: true })
    return true
  }

  /** 以历史版本的生效文本新建一条复制链并载入工作台，后续改动按新链保存。 */
  const copyHistoryVersion = (chain: VersionChain, versionId: string): boolean => {
    const copied = copyVersionToChain(chain, versionId, { chainId: newChainId(), now: Date.now() })
    if (!copied) return false
    flushPendingSave()
    stopActiveRun()
    userTouchedModeRef.current = true
    dispatch({ type: 'restoreChain', chain: copied, versionId: copied.versions[0]?.id, readonly: false })
    return true
  }

  /** 把配置补丁经宿主 configEditor 写回；成功后即时刷新界面使用的目录与隐私模式状态。 */
  const saveConfig = async (patch: RuntimeConfigPatch): Promise<{ ok: boolean; error?: string }> => {
    try {
      const next = await updateConfig(connection, patch)
      lastServerDefaultsRef.current = {
        defaultMode: next.defaultMode,
        defaultTemplateId: resolveDefaultTemplateId(next.defaultMode, next.defaultTemplateId),
      }
      if (catalog === null) {
        refreshCatalog(true)
      } else {
        setCatalog((previous) => (previous ? { ...previous, ...next } : previous))
      }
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
      return { ok: false, error: formatClientApiError(error, tRef.current).slice(0, 120) }
    }
  }

  const markUserTouchedMode = (): void => {
    userTouchedModeRef.current = true
  }

  const selectMode = (mode: PromptMode): void => {
    userTouchedModeRef.current = true
    if (state.mode === mode) return
    dispatch({ type: 'setMode', mode })
  }

  const selectTemplate = (templateId: string): void => {
    userTouchedModeRef.current = true
    const custom = catalog?.templates ?? []
    dispatch({
      type: 'setTemplate',
      templateId,
      variables: retainedVariablesForTemplate(templateId, stateRef.current.variables, custom),
    })
  }

  const updateTemplates = (templates: CustomTemplate[]): void => {
    setCatalog((previous) => (previous ? { ...previous, templates } : previous))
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
    catalogLoading,
    catalogErrorReason,
    copyState,
    maxInputChars,
    models,
    modelIndex,
    startOptimization,
    startIteration,
    startRewrite,
    applyPatches,
    retryLastRun,
    copyChainFromVersion,
    stopOptimization,
    clearInputOnly,
    pasteFromClipboard,
    handleCopy,
    selectMode,
    selectTemplate,
    selectIterationTemplate,
    updateTemplates,
    selectModel,
    markUserTouchedMode,
    restoreHistoryChain,
    copyHistoryVersion,
    saveConfig,
    refreshCatalog,
    flushPendingSave,
    waitForPendingSaves,
    historySaveError,
  }
}
