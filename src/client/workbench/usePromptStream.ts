import { useEffect, useReducer, useRef, useState } from 'react'
import {
  CONFIG_DEFAULTS,
  DEFAULT_TEMPLATE_BY_MODE,
  ERROR_CODES,
  type CatalogResponse,
  type PromptMode,
} from '../../shared/contract.ts'
import { findTemplateMeta } from '../../shared/template-meta.ts'
import {
  canStart,
  createWorkbenchState,
  isFocusBriefOverLimit,
  isOverLimit,
  isRunning,
  reduceWorkbench,
  type WorkbenchState,
} from '../../core/state/workbench.ts'
import { buildStreamRequest, copyText, loadCatalog, runPromptStream, type RpcConnection } from '../api.ts'

export type CopyState = 'idle' | 'copied' | 'failed'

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

  useEffect(() => {
    if (!connection?.rpc?.call) return
    const controller = new AbortController()
    let alive = true
    loadCatalog(connection, controller.signal)
      .then((loaded) => {
        if (!alive) return
        setCatalog(loaded)
        setCatalogErrorReason(null)
        if (!userTouchedModeRef.current) {
          const defaultTemplateId =
            findTemplateMeta(loaded.defaultTemplateId)?.mode === loaded.defaultMode
              ? loaded.defaultTemplateId
              : DEFAULT_TEMPLATE_BY_MODE[loaded.defaultMode]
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

    const controller = new AbortController()
    abortRef.current = controller
    startedAtRef.current = Date.now()
    firstTokenAtRef.current = null
    let receivedTerminal = false
    setCopyState('idle')
    const request = buildStreamRequest(effectiveState, language)
    dispatch({ type: 'start' })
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

  const pasteFromClipboard = (): void => {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
    if (!clipboard?.readText) return
    void clipboard.readText().then(
      (text) => {
        if (text) dispatch({ type: 'setInput', input: text })
      },
      () => undefined,
    )
  }

  const handleCopy = (): void => {
    if (state.output.length === 0) return
    void copyText(state.output).then((ok) => {
      setCopyState(ok ? 'copied' : 'failed')
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      if (ok) copyTimerRef.current = setTimeout(() => setCopyState('idle'), 2000)
    })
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
    stopOptimization,
    clearAll,
    pasteFromClipboard,
    handleCopy,
    selectMode,
    selectTemplate,
  }
}
