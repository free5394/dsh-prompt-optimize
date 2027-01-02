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
import {
  isIterationTemplateAvailable,
  isOptimizeTemplateAvailable,
  retainedVariablesForTemplate,
  type CustomTemplate,
} from '../../shared/custom-templates.ts'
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

/** 从对话输入框快捷入口带入工作台的冻结快照：来源会话与带入时的草稿原文。 */
export type QuickEntryRequest = {
  sourceSessionId: string
  initialDraftSnapshot: string
}

/** 回填前校验不通过的原因：源草稿被改、当前会话已切换、源会话已不存在。 */
export type RefillConflictReason = 'changed' | 'switched' | 'missing'

export type RefillConflict = {
  /** 待回填的生效文本（editedContent ?? generatedContent）。 */
  targetText: string
  frozen: QuickEntryRequest
  reason: RefillConflictReason
  /** 源会话仍可读取时的实时草稿；读取不到时为 null。 */
  currentDraft: string | null
  sessionExists: boolean
}

/**
 * 快捷入口与工作台所需的宿主能力。真实宿主由 `createQuickEntryHost(ctx)` 适配；
 * 测试与独立页面可注入替身。
 */
export type QuickEntryHost = {
  /** 把主区域切到工作台面板（不改变当前主会话）。 */
  showWorkbench(): void
  hasSession(sessionId: string): boolean
  /** 当前主会话（mainView 保留的会话）；无则 undefined。 */
  currentMainSessionId(): string | undefined
  /** 读取会话输入框实时草稿；会话不存在或输入框不可用返回 undefined。 */
  readDraft(sessionId: string): string | undefined
  /** 切回源会话、写入草稿并弹出宿主提示；失败返回 false。 */
  fillDraft(sessionId: string, text: string, notice: string): boolean
}

export type PromptStudioSnapshot = {
  state: WorkbenchState
  catalog: CatalogResponse | null
  catalogLoading: boolean
  catalogErrorReason: string | null
  copyState: CopyState
  historySaveError: string | null
  /** 快捷入口带入并冻结的草稿快照；未从快捷入口带入时为 null。 */
  frozenDraft: QuickEntryRequest | null
  /** 待确认是否替换当前未入链编辑文本的快进入口载荷。 */
  pendingOverwrite: QuickEntryRequest | null
  /** 回填前校验不通过时的二次确认数据。 */
  refillConflict: RefillConflict | null
  refillError: string | null
  /** 工作台内轻量提示（已自动合并到 Toast）。 */
  notice: string | null
}

export type PromptStudioControllerOptions = {
  connection?: RpcConnection
  language?: 'zh' | 'en'
  translate?: Translate
  host?: QuickEntryHost
  initial?: Partial<Pick<WorkbenchState, 'mode' | 'templateId' | 'variables'>>
}

const EDIT_SAVE_DEBOUNCE_MS = 500
const FOCUS_REFRESH_THROTTLE_MS = 1500
const NOTICE_DURATION_MS = 3200
const COPY_STATE_DURATION_MS = 2000

function newChainId(): string {
  const uuid = globalThis.crypto?.randomUUID?.()
  if (uuid) return `chain-${uuid}`
  return `chain-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function fallbackTranslate(key: string): string {
  return key
}

/**
 * 提示词工作台的长驻控制器：持有工作台状态、流式运行与快捷入口联动。
 * 挂在插件生命周期上（而非 Workbench 组件挂载期）后，切到会话或其他面板不会中止正在进行的优化流。
 */
export class PromptStudioController {
  private snapshot: PromptStudioSnapshot
  private readonly listeners = new Set<() => void>()
  private connection: RpcConnection | undefined
  private language: 'zh' | 'en'
  private translate: Translate
  private readonly host: QuickEntryHost | undefined
  private started = false
  private disposed = false

  private abort: AbortController | null = null
  private startedAt = 0
  private firstTokenAt: number | null = null
  private copyTimer: ReturnType<typeof setTimeout> | null = null
  private noticeTimer: ReturnType<typeof setTimeout> | null = null
  private userTouchedMode = false
  private userTouchedModel = false
  private lastServerDefaults: { defaultMode: PromptMode; defaultTemplateId: string } | null = null
  private lastSavedChain: VersionChain | null = null
  private pendingRestoredChain: VersionChain | null = null
  private saveQueue: Promise<void> = Promise.resolve()
  private saveDebounce: ReturnType<typeof setTimeout> | null = null
  private pendingEditChain: VersionChain | null = null
  private lastCatalogRefresh = 0
  private catalogAbort: AbortController | null = null
  private lastRewriteContext: RewriteEvaluationContext | null = null
  private onWindowFocus: (() => void) | null = null

  constructor(options: PromptStudioControllerOptions = {}) {
    this.connection = options.connection
    this.language = options.language ?? 'zh'
    this.translate = options.translate ?? fallbackTranslate
    this.host = options.host
    this.snapshot = {
      state: createWorkbenchState(options.initial),
      catalog: null,
      catalogLoading: false,
      catalogErrorReason: null,
      copyState: 'idle',
      historySaveError: null,
      frozenDraft: null,
      pendingOverwrite: null,
      refillConflict: null,
      refillError: null,
      notice: null,
    }
  }

  // ---------------------------------------------------------------------------
  // 订阅与生命周期
  // ---------------------------------------------------------------------------

  getSnapshot = (): PromptStudioSnapshot => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private patch(update: Partial<PromptStudioSnapshot>): void {
    if (this.disposed) return
    this.snapshot = { ...this.snapshot, ...update }
    for (const listener of Array.from(this.listeners)) listener()
  }

  setConnection(connection: RpcConnection | undefined): void {
    this.connection = connection
  }

  setLanguage(language: 'zh' | 'en'): void {
    this.language = language
  }

  setTranslate(translate: Translate): void {
    this.translate = translate
  }

  /** 开始监听焦点刷新并拉取目录；可重复调用，只有首次生效。 */
  start(): void {
    if (this.started) return
    this.started = true
    this.refreshCatalog(true)
    if (typeof window !== 'undefined') {
      this.onWindowFocus = () => {
        this.refreshCatalog(false)
      }
      window.addEventListener('focus', this.onWindowFocus)
    }
  }

  /** 卸载：落盘待保存链、中止运行与后台请求，清理所有计时器。 */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.onWindowFocus && typeof window !== 'undefined') {
      window.removeEventListener('focus', this.onWindowFocus)
      this.onWindowFocus = null
    }
    this.catalogAbort?.abort()
    this.catalogAbort = null
    this.flushPendingSave()
    const active = this.abort
    this.abort = null
    active?.abort()
    if (this.copyTimer) clearTimeout(this.copyTimer)
    if (this.noticeTimer) clearTimeout(this.noticeTimer)
    if (this.saveDebounce) clearTimeout(this.saveDebounce)
    this.copyTimer = null
    this.noticeTimer = null
    this.saveDebounce = null
    this.listeners.clear()
  }

  // ---------------------------------------------------------------------------
  // 派生值
  // ---------------------------------------------------------------------------

  private get maxInputChars(): number {
    return this.snapshot.catalog?.maxInputChars ?? CONFIG_DEFAULTS.maxInputChars
  }

  private get models() {
    return this.snapshot.catalog?.models ?? []
  }

  private get modelIndex(): number {
    const state = this.snapshot.state
    if (state.provider.length === 0 || state.model.length === 0) return -1
    return this.models.findIndex((item) => item.provider === state.provider && item.model === state.model)
  }

  private get effectiveState(): WorkbenchState {
    const state = this.snapshot.state
    return this.modelIndex >= 0 ? state : { ...state, provider: '', model: '', reasoningEffort: null }
  }

  // ---------------------------------------------------------------------------
  // 状态与持久化
  // ---------------------------------------------------------------------------

  dispatch = (action: WorkbenchAction): void => {
    if (this.disposed) return
    const previous = this.snapshot.state
    const next = reduceWorkbench(previous, action)
    if (next === previous) return
    this.patch({ state: next })
    this.handleChainChange(previous, next)
    this.syncTemplateSelection()
  }

  /** 自定义模板被删除或类型与当前模式不符时，将对应槽位回退到内置默认模板。 */
  private syncTemplateSelection(): void {
    if (this.disposed) return
    const catalog = this.snapshot.catalog
    if (!catalog) return
    const custom = catalog.templates
    const state = this.snapshot.state
    if (!isOptimizeTemplateAvailable(state.templateId, state.mode, custom)) {
      const fallback = DEFAULT_TEMPLATE_BY_MODE[state.mode]
      this.dispatch({ type: 'setTemplate', templateId: fallback, variables: {} })
    }
    if (!isIterationTemplateAvailable(state.iterationTemplateId, state.mode, custom)) {
      this.dispatch({ type: 'setIterationTemplate', templateId: ITERATION_TEMPLATE_ID })
    }
  }

  private enqueueSave(chain: VersionChain): void {
    const call = this.connection?.rpc?.call
    if (!call) return
    this.lastSavedChain = chain
    this.saveQueue = this.saveQueue.then(async () => {
      try {
        await saveHistoryChain(this.connection!, chain)
        if (!this.disposed && this.lastSavedChain === chain) this.patch({ historySaveError: null })
      } catch (error: unknown) {
        if (this.lastSavedChain === chain) this.lastSavedChain = null
        if (!this.disposed) {
          this.patch({
            historySaveError: formatClientApiError(error, this.translate).slice(0, 120),
          })
        }
      }
    })
  }

  flushPendingSave = (): void => {
    if (this.saveDebounce) {
      clearTimeout(this.saveDebounce)
      this.saveDebounce = null
    }
    const pending = this.pendingEditChain
    this.pendingEditChain = null
    if (pending) this.enqueueSave(pending)
  }

  waitForPendingSaves = async (): Promise<void> => {
    this.flushPendingSave()
    await this.saveQueue
  }

  /** 版本链每次变化（优化完成、迭代、微调、复制）都按序保存到宿主；只读快照或恢复已有链不重复落库。 */
  private handleChainChange(previous: WorkbenchState, next: WorkbenchState): void {
    if (
      previous.chain === next.chain &&
      previous.phase === next.phase &&
      previous.readonlySnapshot === next.readonlySnapshot
    ) {
      return
    }
    const chain = next.chain
    if (!chain || chain.versions.length === 0 || next.phase === 'running' || next.readonlySnapshot) return
    if (this.pendingRestoredChain === chain) {
      this.pendingRestoredChain = null
      this.lastSavedChain = chain
      return
    }
    if (this.lastSavedChain === chain) return
    const saved = this.lastSavedChain
    // 同链同版本数变化属于手工微调/重置，做 500ms 防抖以免逐字高频写盘；其余（新链/新版本）立即落盘。
    const isInPlaceEdit = saved !== null && saved.id === chain.id && saved.versions.length === chain.versions.length
    if (isInPlaceEdit) {
      this.pendingEditChain = chain
      if (this.saveDebounce) clearTimeout(this.saveDebounce)
      this.saveDebounce = setTimeout(() => {
        this.saveDebounce = null
        const latest = this.pendingEditChain
        this.pendingEditChain = null
        if (latest) this.enqueueSave(latest)
      }, EDIT_SAVE_DEBOUNCE_MS)
      return
    }
    this.flushPendingSave()
    this.enqueueSave(chain)
  }

  refreshCatalog = (force = false): void => {
    if (this.disposed || !this.connection?.rpc?.call) return
    const now = Date.now()
    if (!force && now - this.lastCatalogRefresh < FOCUS_REFRESH_THROTTLE_MS) return
    this.lastCatalogRefresh = now
    this.catalogAbort?.abort()
    const controller = new AbortController()
    this.catalogAbort = controller
    this.patch({ catalogLoading: true })
    loadCatalog(this.connection, controller.signal)
      .then((loaded) => {
        if (this.disposed || this.catalogAbort !== controller) return
        this.patch({ catalog: loaded, catalogLoading: false, catalogErrorReason: null })
        this.syncTemplateSelection()
        if (!this.userTouchedModel && loaded.defaultSelection) {
          this.dispatch({
            type: 'setModel',
            provider: loaded.defaultSelection.provider,
            model: loaded.defaultSelection.model,
            reasoningEffort: loaded.defaultSelection.reasoningEffort ?? null,
          })
        }
        const defaultTemplateId = resolveDefaultTemplateId(loaded.defaultMode, loaded.defaultTemplateId)
        const previousDefaults = this.lastServerDefaults
        const defaultsChanged =
          previousDefaults === null ||
          previousDefaults.defaultMode !== loaded.defaultMode ||
          previousDefaults.defaultTemplateId !== defaultTemplateId
        this.lastServerDefaults = { defaultMode: loaded.defaultMode, defaultTemplateId }
        const currentState = this.snapshot.state
        const isBlank =
          (currentState.chain === null || currentState.chain.versions.length === 0) && currentState.phase !== 'running'
        if (defaultsChanged && isBlank && !this.userTouchedMode) {
          this.dispatch({ type: 'setMode', mode: loaded.defaultMode, templateId: defaultTemplateId })
        }
      })
      .catch((error: unknown) => {
        if (this.disposed || this.catalogAbort !== controller || controller.signal.aborted) return
        this.patch({
          catalogLoading: false,
          catalogErrorReason: formatClientApiError(error, this.translate).slice(0, 80),
        })
      })
  }

  // ---------------------------------------------------------------------------
  // 运行控制
  // ---------------------------------------------------------------------------

  stopOptimization = (): void => {
    this.abort?.abort()
  }

  /** 发起一次流式运行：先派发 start 建立运行态，再把流事件逐一交给 reducer。 */
  private runRequest(request: PromptStreamRequest, start: Extract<WorkbenchAction, { type: 'start' }>): void {
    const controller = new AbortController()
    this.abort = controller
    this.startedAt = start.now ?? Date.now()
    this.firstTokenAt = null
    let receivedTerminal = false
    this.patch({ copyState: 'idle' })
    this.dispatch(start)
    void runPromptStream(request, {
      signal: controller.signal,
      onEvent: (event) => {
        if (this.abort !== controller) return
        if ((event.type === 'delta' || event.type === 'reasoning') && this.firstTokenAt === null) {
          this.firstTokenAt = Date.now() - this.startedAt
        }
        if (event.type === 'done' || event.type === 'error') receivedTerminal = true
        this.dispatch({ type: 'stream', event })
      },
    }).then((outcome) => {
      const active = this.abort === controller
      if (active) this.abort = null
      if (!active || receivedTerminal) return
      if (outcome.status === 'stopped') {
        this.dispatch({
          type: 'stream',
          event: {
            type: 'done',
            finishReason: 'aborted',
            stopped: true,
            usage: null,
            durationMs: Date.now() - this.startedAt,
            ttftMs: this.firstTokenAt,
          },
        })
      } else if (outcome.status === 'error') {
        this.dispatch({ type: 'error', code: outcome.code })
      }
    })
  }

  startOptimization = (): void => {
    const state = this.snapshot.state
    if (isRunning(state)) return
    if (isOverLimit(state, this.maxInputChars)) {
      this.dispatch({ type: 'error', code: ERROR_CODES.inputTooLong })
      return
    }
    if (isFocusBriefOverLimit(state)) {
      this.dispatch({ type: 'error', code: ERROR_CODES.invalidRequest })
      return
    }
    if (state.input.trim().length === 0) {
      this.dispatch({ type: 'error', code: ERROR_CODES.emptyInput })
      return
    }
    if (!canStart(state, this.maxInputChars)) return
    this.flushPendingSave()
    const request = buildStreamRequest(this.effectiveState, this.language)
    this.runRequest(request, { type: 'start', kind: 'optimize', now: Date.now(), chainId: newChainId() })
  }

  /** 基于当前查看版本的生效文本与反馈，流式生成下一不可变版本。 */
  startIteration = (overrideBaseVersionId?: string): void => {
    const state = this.snapshot.state
    if (isRunning(state) || state.readonlySnapshot) return
    if (isIterationFeedbackOverLimit(state)) {
      this.dispatch({ type: 'error', code: ERROR_CODES.iterationFeedbackInvalid })
      return
    }
    const chain = state.chain
    const baseId = typeof overrideBaseVersionId === 'string' ? overrideBaseVersionId : undefined
    const base = baseId
      ? findVersion(chain, baseId)
      : (activeVersion(state) ?? findVersion(chain, state.streamingBaseVersionId ?? ''))
    if (!chain || !base || isChainAtCap(state)) return
    if (!isValidIterationFeedback(state.iterationFeedback)) {
      this.dispatch({ type: 'error', code: ERROR_CODES.iterationFeedbackInvalid })
      return
    }
    this.flushPendingSave()
    const feedback = state.iterationFeedback.trim()
    const request = buildStreamRequest(this.effectiveState, this.language, {
      mode: chain.mode,
      templateId: state.iterationTemplateId,
      input: effectiveContent(base),
      feedback,
    })
    this.runRequest(request, { type: 'start', kind: 'iterate', now: Date.now(), feedback, baseVersionId: base.id })
  }

  /** 错误卡片的重试：迭代失败只沿用当前版本与反馈重试，不回退为新建优化链；其余回到优化。 */
  retryLastRun = (): void => {
    const state = this.snapshot.state
    if (state.streamingKind === 'iterate') {
      this.startIteration(activeVersion(state)?.id ?? state.streamingBaseVersionId ?? undefined)
      return
    }
    if (state.streamingKind === 'rewrite' && this.lastRewriteContext) {
      this.startRewrite(this.lastRewriteContext)
      return
    }
    this.startOptimization()
  }

  /** 评估驱动定向重写：以当前生效文本为 input，携带评估结论上下文流式生成 rewrite 版本。 */
  startRewrite = (rewriteContext: RewriteEvaluationContext): void => {
    const state = this.snapshot.state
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
    this.flushPendingSave()
    this.lastRewriteContext = rewriteContext
    const request = buildStreamRequest(this.effectiveState, this.language, {
      mode: chain?.mode ?? state.mode,
      templateId: REWRITE_TEMPLATE_ID,
      input: baseText,
      rewriteContext,
    })
    this.runRequest(request, {
      type: 'start',
      kind: 'rewrite',
      now: Date.now(),
      chainId: newChainId(),
      baseVersionId: base?.id,
    })
  }

  /** 把评估补丁应用结果追加为 patch 来源的不可变新版本。 */
  applyPatches = (versionId: string | null, text: string, patchIds: string[]): void => {
    const state = this.snapshot.state
    if (isRunning(state) || state.readonlySnapshot) return
    if (text.trim().length === 0 || patchIds.length === 0) return
    this.flushPendingSave()
    this.dispatch({ type: 'applyPatches', versionId, text, patchIds, chainId: newChainId(), now: Date.now() })
  }

  /** 以指定版本的生效文本作为新链 v1 复制一条新链。 */
  copyChainFromVersion = (versionId: string): void => {
    if (isRunning(this.snapshot.state)) return
    this.flushPendingSave()
    this.dispatch({ type: 'copyChain', versionId, chainId: newChainId(), now: Date.now() })
  }

  /** 左栏底栏「清空」：仅清空输入文本，不销毁右侧已有版本链。 */
  clearInputOnly = (): void => {
    this.dispatch({ type: 'clearInput' })
  }

  /** 读取系统剪贴板；不支持或没有权限时返回 unavailable，交由调用方给出可操作提示。 */
  pasteFromClipboard = async (): Promise<'ok' | 'empty' | 'unavailable'> => {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
    if (!clipboard?.readText) return 'unavailable'
    try {
      const text = await clipboard.readText()
      if (!text) return 'empty'
      this.dispatch({ type: 'setInput', input: text })
      return 'ok'
    } catch {
      return 'unavailable'
    }
  }

  handleCopy = (): void => {
    const text = currentEffectiveText(this.snapshot.state)
    if (text.length === 0) return
    void copyText(text).then((ok) => {
      if (this.disposed) return
      this.patch({ copyState: ok ? 'copied' : 'failed', notice: null })
      if (this.copyTimer) clearTimeout(this.copyTimer)
      if (ok) {
        this.copyTimer = setTimeout(() => {
          this.copyTimer = null
          if (!this.disposed) this.patch({ copyState: 'idle' })
        }, COPY_STATE_DURATION_MS)
      }
    })
  }

  stopActiveRun = (): void => {
    const controller = this.abort
    this.abort = null
    controller?.abort()
    this.patch({ copyState: 'idle' })
  }

  /** 从历史记录恢复版本链到工作台（只读快照）；恢复本身不刷新记录的活跃时间。 */
  restoreHistoryChain = (chain: VersionChain, versionId?: string): boolean => {
    if (!chain || chain.versions.length === 0) return false
    this.flushPendingSave()
    this.stopActiveRun()
    this.userTouchedMode = true
    this.pendingRestoredChain = chain
    this.dispatch({ type: 'restoreChain', chain, versionId, readonly: true })
    return true
  }

  /** 以历史版本的生效文本新建一条复制链并载入工作台，后续改动按新链保存。 */
  copyHistoryVersion = (chain: VersionChain, versionId: string): boolean => {
    const copied = copyVersionToChain(chain, versionId, { chainId: newChainId(), now: Date.now() })
    if (!copied) return false
    this.flushPendingSave()
    this.stopActiveRun()
    this.userTouchedMode = true
    this.dispatch({ type: 'restoreChain', chain: copied, versionId: copied.versions[0]?.id, readonly: false })
    return true
  }

  /** 把配置补丁经宿主 configEditor 写回；成功后即时刷新界面使用的目录与隐私模式状态。 */
  saveConfig = async (patch: RuntimeConfigPatch): Promise<{ ok: boolean; error?: string }> => {
    try {
      const next = await updateConfig(this.connection, patch)
      this.lastServerDefaults = {
        defaultMode: next.defaultMode,
        defaultTemplateId: resolveDefaultTemplateId(next.defaultMode, next.defaultTemplateId),
      }
      if (this.snapshot.catalog === null) {
        this.refreshCatalog(true)
      } else {
        this.patch({ catalog: { ...this.snapshot.catalog!, ...next } })
        this.syncTemplateSelection()
      }
      // 空白且用户未手动切换过时，让新的默认类型与默认模板立即反映到工作台。
      const state = this.snapshot.state
      if (
        !this.userTouchedMode &&
        (state.chain === null || state.chain.versions.length === 0) &&
        state.phase !== 'running'
      ) {
        const defaultTemplateId = resolveDefaultTemplateId(next.defaultMode, next.defaultTemplateId)
        this.dispatch({ type: 'setMode', mode: next.defaultMode, templateId: defaultTemplateId, variables: {} })
      }
      return { ok: true }
    } catch (error: unknown) {
      return { ok: false, error: formatClientApiError(error, this.translate).slice(0, 120) }
    }
  }

  markUserTouchedMode = (): void => {
    this.userTouchedMode = true
  }

  selectMode = (mode: PromptMode): void => {
    this.userTouchedMode = true
    if (this.snapshot.state.mode === mode) return
    this.dispatch({ type: 'setMode', mode })
  }

  selectTemplate = (templateId: string): void => {
    this.userTouchedMode = true
    const custom = this.snapshot.catalog?.templates ?? []
    this.dispatch({
      type: 'setTemplate',
      templateId,
      variables: retainedVariablesForTemplate(templateId, this.snapshot.state.variables, custom),
    })
  }

  updateTemplates = (templates: CustomTemplate[]): void => {
    const catalog = this.snapshot.catalog
    if (!catalog) return
    this.patch({ catalog: { ...catalog, templates } })
    this.syncTemplateSelection()
  }

  selectIterationTemplate = (templateId: string): void => {
    this.dispatch({ type: 'setIterationTemplate', templateId })
  }

  selectModel = (selection: { provider: string; model: string; reasoningEffort: string | null }): void => {
    this.userTouchedModel = true
    this.dispatch({ type: 'setModel', ...selection })
  }

  // ---------------------------------------------------------------------------
  // 轻量提示
  // ---------------------------------------------------------------------------

  notify = (message: string): void => {
    if (this.disposed) return
    if (this.noticeTimer) clearTimeout(this.noticeTimer)
    this.patch({ notice: message })
    this.noticeTimer = setTimeout(() => {
      this.noticeTimer = null
      if (!this.disposed) this.patch({ notice: null })
    }, NOTICE_DURATION_MS)
  }

  clearNotice = (): void => {
    if (!this.snapshot.notice) return
    if (this.noticeTimer) clearTimeout(this.noticeTimer)
    this.noticeTimer = null
    this.patch({ notice: null })
  }

  // ---------------------------------------------------------------------------
  // 快捷入口、防覆盖与回填守卫
  // ---------------------------------------------------------------------------

  /** 工作台里存在尚未进入版本链的编辑文本（新输入或改动后的草稿）。 */
  private hasUnlinkedDraft(state: WorkbenchState): boolean {
    if (state.input.trim().length === 0) return false
    if (state.chain === null) return true
    return state.input !== state.chain.originalPrompt
  }

  /**
   * 对话输入框快捷入口的主入口：空草稿直接打开空白工作台；非空草稿冻结为快照带入；
   * 正在运行时只切到工作台并提示等待；已有未入链的新编辑且内容不同时先弹防覆盖确认。
   */
  requestQuickEntry(sourceSessionId: string, draft: string): void {
    if (this.disposed || !this.host) return
    const incoming: QuickEntryRequest = {
      sourceSessionId,
      initialDraftSnapshot: draft ?? '',
    }
    this.host.showWorkbench()
    const state = this.snapshot.state
    if (isRunning(state)) {
      this.patch({ pendingOverwrite: null })
      this.notify(this.translate('quickEntryRunningNotice'))
      return
    }
    if (incoming.initialDraftSnapshot.trim().length === 0) {
      // 空草稿直接打开空白工作台：先落盘旧链，再清空工作台与冻结快照。
      this.flushPendingSave()
      this.patch({
        frozenDraft: null,
        pendingOverwrite: null,
        refillConflict: null,
        refillError: null,
      })
      this.dispatch({ type: 'loadDraft', input: '' })
      return
    }
    if (this.hasUnlinkedDraft(state) && state.input !== incoming.initialDraftSnapshot) {
      this.patch({ pendingOverwrite: incoming })
      return
    }
    this.applyInflow(incoming)
  }

  private applyInflow(incoming: QuickEntryRequest): void {
    if (this.disposed || isRunning(this.snapshot.state)) return
    this.flushPendingSave()
    this.patch({
      frozenDraft: { ...incoming },
      pendingOverwrite: null,
      refillConflict: null,
      refillError: null,
    })
    this.dispatch({ type: 'loadDraft', input: incoming.initialDraftSnapshot })
  }

  /** 防覆盖确认弹窗：替换现有未入链文本并冻结新快照。 */
  confirmOverwrite = (): void => {
    const pending = this.snapshot.pendingOverwrite
    if (!pending || this.disposed) return
    this.applyInflow(pending)
  }

  /** 防覆盖确认弹窗：保留现有内容，不替换也不换快照。 */
  cancelOverwrite = (): void => {
    if (!this.snapshot.pendingOverwrite) return
    this.patch({ pendingOverwrite: null })
  }

  /** 左栏提示里的「恢复」：把输入区恢复为带入口时冻结的草稿快照。 */
  restoreFrozenDraft = (): void => {
    const frozen = this.snapshot.frozenDraft
    if (!frozen || this.disposed) return
    if (isRunning(this.snapshot.state)) return
    this.dispatch({ type: 'setInput', input: frozen.initialDraftSnapshot })
    this.notify(this.translate('draftRestored'))
  }

  /**
   * 结果区「回填到对话」：默认写入生效文本（editedContent ?? generatedContent）。
   * 回填前校验源会话仍在、当前会话未切换且源草稿严格等于冻结快照；否则弹二次确认。
   */
  requestRefill = (): void => {
    if (this.disposed) return
    const host = this.host
    const translate = this.translate
    if (!host) {
      this.notify(translate('refillHostUnavailable'))
      return
    }
    const state = this.snapshot.state
    if (isRunning(state)) return
    const frozen = this.snapshot.frozenDraft
    if (!frozen) {
      this.notify(translate('refillNeedsQuickEntry'))
      return
    }
    const version = activeVersion(state)
    if (!version) return
    const targetText = effectiveContent(version)
    if (targetText.trim().length === 0) {
      this.notify(translate('refillEmptyContent'))
      return
    }
    const exists = host.hasSession(frozen.sourceSessionId)
    const liveDraft = exists ? host.readDraft(frozen.sourceSessionId) : undefined
    const currentMain = host.currentMainSessionId()
    if (exists && currentMain === frozen.sourceSessionId && liveDraft === frozen.initialDraftSnapshot) {
      const ok = host.fillDraft(frozen.sourceSessionId, targetText, translate('refillToast'))
      if (!ok) this.notify(translate('refillToastFailed'))
      return
    }
    const reason: RefillConflictReason = !exists
      ? 'missing'
      : currentMain !== frozen.sourceSessionId
        ? 'switched'
        : 'changed'
    this.patch({
      refillConflict: {
        targetText,
        frozen: { ...frozen },
        reason,
        currentDraft: liveDraft ?? null,
        sessionExists: exists,
      },
      refillError: null,
    })
  }

  /** 回填冲突弹窗：仍要覆盖原会话草稿（不可撤销）。 */
  confirmRefillOverwrite = (): void => {
    const conflict = this.snapshot.refillConflict
    if (!conflict || this.disposed) return
    const translate = this.translate
    if (!conflict.sessionExists || !this.host) {
      this.patch({ refillError: translate('refillSessionMissing') })
      return
    }
    const ok = this.host.fillDraft(conflict.frozen.sourceSessionId, conflict.targetText, translate('refillToast'))
    if (!ok) {
      this.patch({ refillError: translate('refillToastFailed') })
      return
    }
    this.patch({ refillConflict: null, refillError: null })
  }

  /** 回填冲突弹窗：仅把生效文本复制到剪贴板，不动原会话草稿。 */
  copyRefillTextOnly = (): void => {
    const conflict = this.snapshot.refillConflict
    if (!conflict || this.disposed) return
    const translate = this.translate
    this.patch({ refillConflict: null, refillError: null })
    void copyText(conflict.targetText).then((ok) => {
      if (this.disposed) return
      this.notify(translate(ok ? 'refillCopied' : 'refillCopyFailed'))
    })
  }

  cancelRefill = (): void => {
    if (!this.snapshot.refillConflict) return
    this.patch({ refillConflict: null, refillError: null })
  }
}

export function createPromptStudioController(options: PromptStudioControllerOptions = {}): PromptStudioController {
  return new PromptStudioController(options)
}
