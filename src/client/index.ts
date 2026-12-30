import {
  Component,
  createElement as h,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type ComponentType,
  type ErrorInfo,
  type FunctionComponent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import {
  CONFIG_DEFAULTS,
  DEFAULT_TEMPLATE_BY_MODE,
  ERROR_CODES,
  INPUT_LIMITS,
  PANEL_ID,
  type CatalogResponse,
  type PromptErrorCode,
  type PromptMode,
} from '../shared/contract.ts'
import { TEMPLATE_META, findTemplateMeta, localize, templatesForMode } from '../shared/template-meta.ts'
import {
  canStart,
  createWorkbenchState,
  isOverLimit,
  isRunning,
  reduceWorkbench,
  type WorkbenchState,
} from '../core/state/workbench.ts'
import {
  buildStreamRequest,
  copyText,
  loadCatalog,
  runPromptStream,
  type LocaleSnapshotLike,
  type LocaleSource,
  type RpcConnection,
} from './api.ts'
import { en, interpolate, NS, zh, type MessageKey, type MessageParams, type Translate } from './locales.ts'
import { styles } from './styles.ts'

type Disposer = () => void

export type ClientContext = {
  effect(callback: () => Disposer | void, label?: string): void
  locale: {
    register(namespace: string, dictionaries: { en: typeof en; zh: typeof zh }): Disposer
    bind(namespace: string): Translate
    getLocale?(): LocaleSnapshotLike | undefined
    getSnapshot?(): LocaleSnapshotLike | undefined
    subscribe?(listener: () => void): Disposer
  }
  connection?: RpcConnection
  slots: {
    inject(name: string, factory: () => Disposer): Disposer
    register<P>(options: Record<string, unknown>, component: ComponentType<P>): Disposer
  }
}

type SlotProps = { t?: Translate }
type IconProps = { size?: number; active?: boolean }

export const inject = ['slots', 'locale', 'connection']

const STYLE_ID = 'prompt-studio-shell-style'

function injectStyles(): Disposer {
  if (typeof document === 'undefined') return () => {}
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  const fresh = style === null
  if (!style) {
    style = document.createElement('style')
    style.id = STYLE_ID
    document.head.append(style)
  }
  if (style.textContent !== styles) style.textContent = styles
  const installed = style
  return () => {
    if (fresh) installed.remove()
  }
}

function fallbackTranslate(key: MessageKey, params?: MessageParams): string {
  return interpolate(en[key] ?? key, params)
}

function readLanguage(source: LocaleSource | undefined, fallback: 'zh' | 'en' = 'zh'): 'zh' | 'en' {
  const snapshot = source?.getSnapshot?.() ?? source?.getLocale?.()
  const active = snapshot?.active
  if (typeof active !== 'string') return fallback
  if (active.startsWith('en')) return 'en'
  if (active.startsWith('zh')) return 'zh'
  return fallback
}

function useLanguage(source: LocaleSource | undefined, fallback: 'zh' | 'en'): 'zh' | 'en' {
  const subscribe = useCallback(
    (listener: () => void): (() => void) => source?.subscribe?.(listener) ?? (() => {}),
    [source],
  )
  const getSnapshot = useCallback((): 'zh' | 'en' => readLanguage(source, fallback), [source, fallback])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** 品牌标记：星芒落在实心方块里，颜色全部交给宿主别名令牌。 */
function Mark({ size = 14 }: { size?: number }): ReactNode {
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'M18 5.5c.9 6.4 3.6 9.1 10 10-6.4.9-9.1 3.6-10 10-.9-6.4-3.6-9.1-10-10 6.4-.9 9.1-3.6 10-10Z',
      fill: 'currentColor',
    }),
    h('path', {
      d: 'M9 6.5v4M7 8.5h4',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      opacity: 0.7,
    }),
  )
}

/** 空态纸面 + 星芒插画；与原型一致，不使用额外装饰。 */
function EmptyArt({ label }: { label: string }): ReactNode {
  return h(
    'svg',
    { className: 'po-emptyart', viewBox: '0 0 112 112', role: 'img', 'aria-label': label },
    h('rect', {
      x: 27,
      y: 17,
      width: 58,
      height: 76,
      rx: 10,
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
    }),
    h('path', {
      d: 'M41 39h30M41 50h30M41 61h18',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
    }),
    h('path', {
      d: 'M85 22l3.2 8.6L97 34l-8.8 3.4L85 46l-3.2-8.6L73 34l8.8-3.4z',
      fill: 'currentColor',
      opacity: 0.7,
    }),
  )
}

type BoundaryProps = { t: Translate; children?: ReactNode }
type BoundaryState = { failed: boolean }

/** 把渲染失败留在工作台内部，避免拖垮宿主外壳。 */
export class StudioErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false }

  static getDerivedStateFromError(_error: unknown): BoundaryState {
    return { failed: true }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // 兜底界面已是可见报告，宿主控制台不再额外输出边界噪音。
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return h(
      'main',
      { className: 'po-root' },
      h(
        'div',
        { className: 'po-pageinner' },
        h(
          'div',
          { className: 'po-errcard', role: 'alert' },
          h('h2', null, this.props.t('errorTitle')),
          h(
            'button',
            { type: 'button', className: 'po-btn po-btn-primary', onClick: () => window.location.reload() },
            this.props.t('retry'),
          ),
        ),
      ),
    )
  }
}

const ERROR_MESSAGE_KEYS: Record<PromptErrorCode, MessageKey> = {
  INVALID_REQUEST: 'errorInternal',
  PAYLOAD_TOO_LARGE: 'errorPayloadTooLarge',
  INPUT_EMPTY: 'errorEmpty',
  INPUT_TOO_LONG: 'errorTooLong',
  TEMPLATE_NOT_FOUND: 'errorTemplate',
  VARIABLE_INVALID: 'errorVariable',
  MODEL_UNAVAILABLE: 'errorModel',
  PROVIDER_TIMEOUT: 'errorTimeout',
  PROVIDER_ABORTED: 'errorAborted',
  PROVIDER_ERROR: 'errorProvider',
  INTERNAL_ERROR: 'errorInternal',
}

const SAMPLES: readonly { label: MessageKey; text: MessageKey }[] = [
  { label: 'sampleLabel1', text: 'sampleText1' },
  { label: 'sampleLabel2', text: 'sampleText2' },
  { label: 'sampleLabel3', text: 'sampleText3' },
]

function modelOptionLabel(providerName: string, name: string): string {
  return `${providerName} · ${name}`
}

type WorkbenchProps = { t: Translate; language: 'zh' | 'en'; connection?: RpcConnection }

function Workbench({ t, language, connection }: WorkbenchProps): ReactNode {
  const [state, dispatch] = useReducer(reduceWorkbench, undefined, () => createWorkbenchState())
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null)
  const [catalogFailed, setCatalogFailed] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [templateQuery, setTemplateQuery] = useState('')
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const abortRef = useRef<AbortController | null>(null)
  const startedAtRef = useRef(0)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const templateAnchorRef = useRef<HTMLDivElement | null>(null)
  const templateButtonRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!connection?.rpc?.call) return
    const controller = new AbortController()
    let alive = true
    loadCatalog(connection, controller.signal)
      .then((loaded) => {
        if (!alive) return
        setCatalog(loaded)
        setCatalogFailed(false)
        const defaultTemplateId =
          findTemplateMeta(loaded.defaultTemplateId)?.mode === loaded.defaultMode
            ? loaded.defaultTemplateId
            : DEFAULT_TEMPLATE_BY_MODE[loaded.defaultMode]
        dispatch({ type: 'setMode', mode: loaded.defaultMode, templateId: defaultTemplateId, variables: {} })
      })
      .catch(() => {
        if (alive) setCatalogFailed(true)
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

  useEffect(() => {
    if (!templateOpen) return
    const onPointerDown = (event: MouseEvent): void => {
      const anchor = templateAnchorRef.current
      if (anchor && event.target instanceof Node && !anchor.contains(event.target)) setTemplateOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [templateOpen])

  const maxInputChars = catalog?.maxInputChars ?? CONFIG_DEFAULTS.maxInputChars
  const templates = templatesForMode(state.mode)
  const meta = findTemplateMeta(state.templateId) ?? templates[0] ?? TEMPLATE_META[0]
  const variables = meta?.variables ?? []
  const models = catalog?.models ?? []
  const modelIndex =
    state.provider.length > 0 && state.model.length > 0
      ? models.findIndex((item) => item.provider === state.provider && item.model === state.model)
      : -1
  const modelValue = modelIndex >= 0 ? String(modelIndex) : ''
  const defaultModel = catalog?.defaultSelection ?? null
  const defaultModelEntry = defaultModel
    ? models.find((item) => item.provider === defaultModel.provider && item.model === defaultModel.model)
    : undefined
  const defaultModelLabel = defaultModel
    ? `${t('modelDefault')} · ${defaultModelEntry ? defaultModelEntry.name : defaultModel.model}`
    : t('modelDefault')
  const running = isRunning(state)
  const overLimit = isOverLimit(state, maxInputChars)
  const focusTooLong = state.focusBrief.length > INPUT_LIMITS.maxFocusBriefChars
  const startable = canStart(state, maxInputChars)
  const effectiveState: WorkbenchState =
    modelIndex >= 0 ? state : { ...state, provider: '', model: '', reasoningEffort: null }
  const errorCode = state.errorCode
  const errorMessage = errorCode
    ? t(ERROR_MESSAGE_KEYS[errorCode], errorCode === ERROR_CODES.inputTooLong ? { max: maxInputChars } : undefined)
    : t('errorInternal')

  const normalizedQuery = templateQuery.trim().toLowerCase()
  const visibleTemplates = normalizedQuery
    ? templates.filter((item) =>
        `${localize(item.name, language)} ${localize(item.description, language)}`
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : templates

  const stopOptimization = (): void => {
    abortRef.current?.abort()
  }

  const startOptimization = (): void => {
    if (isRunning(state)) return
    if (isOverLimit(state, maxInputChars)) {
      dispatch({ type: 'error', code: ERROR_CODES.inputTooLong })
      return
    }
    if (!canStart(state, maxInputChars)) {
      dispatch({
        type: 'error',
        code: state.input.trim().length === 0 ? ERROR_CODES.emptyInput : ERROR_CODES.variableInvalid,
      })
      return
    }
    const controller = new AbortController()
    abortRef.current = controller
    startedAtRef.current = Date.now()
    setCopyState('idle')
    const request = buildStreamRequest(effectiveState, language)
    dispatch({ type: 'start' })
    void runPromptStream(request, {
      signal: controller.signal,
      onEvent: (event) => dispatch({ type: 'stream', event }),
    }).then((outcome) => {
      const active = abortRef.current === controller
      if (active) abortRef.current = null
      if (!active) return
      if (outcome.status === 'stopped') {
        dispatch({
          type: 'stream',
          event: {
            type: 'done',
            finishReason: 'aborted',
            stopped: true,
            usage: null,
            durationMs: Date.now() - startedAtRef.current,
            ttftMs: null,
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

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      startOptimization()
    }
  }

  const handleRootKeyDown = (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Escape' || !templateOpen) return
    setTemplateOpen(false)
    templateButtonRef.current?.focus()
  }

  const selectMode = (mode: PromptMode): void => {
    if (state.mode === mode) return
    dispatch({ type: 'setMode', mode })
  }

  const selectTemplate = (templateId: string): void => {
    dispatch({ type: 'setTemplate', templateId, variables: {} })
    setTemplateOpen(false)
    setTemplateQuery('')
  }

  const handleModelChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    const value = event.currentTarget.value
    if (value === '') {
      dispatch({ type: 'setModel', provider: '', model: '', reasoningEffort: null })
      return
    }
    const selected = models[Number(value)]
    if (selected)
      dispatch({ type: 'setModel', provider: selected.provider, model: selected.model, reasoningEffort: null })
  }

  const showEmpty =
    state.phase === 'idle' && state.output.length === 0 && state.reasoning.length === 0 && state.errorCode === null

  const renderSamplePills = (className: string, caption: string): ReactNode =>
    h(
      'div',
      { className },
      h('p', { className: 'po-sample-cap' }, caption),
      SAMPLES.map((sample) =>
        h(
          'button',
          {
            key: sample.label,
            type: 'button',
            className: 'po-pill',
            onClick: () => dispatch({ type: 'setInput', input: t(sample.text) }),
          },
          t(sample.label),
        ),
      ),
    )

  let pane: ReactNode
  if (showEmpty) {
    pane = h(
      'div',
      { className: 'po-pane po-pane-empty' },
      h(EmptyArt, { label: t('emptyArtAria') }),
      h('h2', { className: 'po-empty-title' }, t('emptyTitle')),
      h('p', { className: 'po-empty-sub' }, t('emptySub')),
      renderSamplePills('po-empty-pills', t('sampleCapRight')),
      h('div', { className: 'po-emptyfoot' }, t('emptyFoot')),
    )
  } else {
    const children: ReactNode[] = []
    if (state.phase === 'error' && errorCode) {
      children.push(
        h(
          'div',
          { key: 'error', className: 'po-errcard', role: 'alert' },
          h('h2', null, t('errorTitle')),
          h('p', null, errorMessage),
          h(
            'p',
            { className: 'po-ernote' },
            t('errorCodeLabel', { code: errorCode }),
            state.requestId ? ` · ${t('errorRequestId', { id: state.requestId })}` : '',
          ),
          h(
            'div',
            { className: 'po-actionrow' },
            h('button', { type: 'button', className: 'po-btn po-btn-primary', onClick: startOptimization }, t('retry')),
          ),
        ),
      )
    }
    if (state.phase === 'stopped') {
      children.push(
        h('div', { key: 'stopped', className: 'po-banner po-banner-warn', role: 'status' }, t('stoppedBanner')),
      )
    }
    if (running && state.output.length === 0) {
      children.push(
        h(
          'div',
          { key: 'running', className: 'po-runhead' },
          h('span', { className: 'po-spinner', 'aria-hidden': true }),
          h('strong', null, t('runningTitle')),
          h('span', { className: 'po-grow' }),
        ),
        h(
          'div',
          {
            key: 'progress',
            className: 'po-progressbar',
            role: 'progressbar',
            'aria-valuenow': 48,
            'aria-valuemin': 0,
            'aria-valuemax': 100,
          },
          h('i'),
        ),
      )
    }
    if (state.reasoning.length > 0) {
      children.push(
        h(
          'details',
          { key: 'reasoning', className: 'po-think', open: running },
          h('summary', null, `${t('reasoningTitle')} · ${t('reasoningChars', { count: state.reasoning.length })}`),
          h('div', { className: 'po-thinkbody' }, state.reasoning),
        ),
      )
    }
    if (state.output.length > 0 || running) {
      children.push(
        h(
          'div',
          {
            key: 'output',
            className: 'po-resulttext',
            role: 'region',
            'aria-label': t('resultAria'),
            'aria-busy': running ? true : undefined,
            tabIndex: 0,
          },
          state.output,
          running ? h('span', { className: 'po-caret', 'aria-hidden': true }) : null,
        ),
      )
    }
    if (state.output.length > 0) {
      children.push(
        h(
          'div',
          { key: 'actions', className: 'po-result-actions' },
          h(
            'button',
            { type: 'button', className: 'po-btn po-btn-primary', onClick: handleCopy },
            copyState === 'copied' ? t('copied') : t('copy'),
          ),
          h('span', { className: 'po-sp' }),
          copyState === 'failed' ? h('span', { className: 'po-overhint', role: 'status' }, t('copyFailed')) : null,
        ),
      )
    }
    const foot: string[] = []
    if (state.durationMs !== null) foot.push(t('durationValue', { seconds: (state.durationMs / 1000).toFixed(2) }))
    if (state.usage) foot.push(t('tokensValue', { count: state.usage.totalTokens }))
    if (state.ttftMs !== null) foot.push(t('ttftValue', { seconds: (state.ttftMs / 1000).toFixed(2) }))
    if (state.usage?.reasoningTokens) foot.push(`${t('usageReasoning')} ${state.usage.reasoningTokens}`)
    if (foot.length > 0) {
      children.push(
        h(
          'div',
          {
            key: 'foot',
            className: 'po-panefoot',
            title: state.usage
              ? t('usageBreakdown', { input: state.usage.inputTokens, output: state.usage.outputTokens })
              : undefined,
          },
          h('span', null, foot.join(' · ')),
        ),
      )
    }
    pane = h('div', { className: 'po-pane' }, children)
  }

  const primaryClassName = running ? 'po-btn po-btn-lg po-btn-danger' : 'po-btn po-btn-lg po-btn-primary'

  const statusText = running ? t('runningTitle') : ''

  return h(
    'main',
    { className: 'po-root', lang: language === 'en' ? 'en-US' : 'zh-CN', onKeyDown: handleRootKeyDown },
    h(
      'header',
      { className: 'po-topbar' },
      h(
        'div',
        { className: 'po-tb-brand' },
        h('span', { className: 'po-brandmark' }, h(Mark)),
        h('span', { className: 'po-brandname' }, 'Prompt Studio'),
        h('span', { className: 'po-brandsub' }, t('brandSub')),
      ),
      h(
        'nav',
        { className: 'po-topnav', 'aria-label': t('mainNavAria') },
        h(
          'button',
          { type: 'button', className: 'po-navlink po-is-active', 'aria-current': 'page' },
          t('navWorkspace'),
        ),
        h(
          'button',
          { type: 'button', className: 'po-navlink po-planned', disabled: true, title: t('plannedHint') },
          t('navHistory'),
        ),
        h(
          'button',
          { type: 'button', className: 'po-navlink po-planned', disabled: true, title: t('plannedHint') },
          t('navTemplates'),
        ),
      ),
      h(
        'div',
        { className: 'po-tb-right' },
        h(
          'button',
          { type: 'button', className: 'po-ghostsmall po-planned', disabled: true, title: t('plannedHint') },
          t('shortcuts'),
          ' ',
          h('kbd', null, '?'),
        ),
      ),
    ),
    h(
      'div',
      { className: 'po-scroll' },
      h(
        'div',
        { className: 'po-scroll-body' },
        h('div', { className: 'po-wb-head' }, h('p', { className: 'po-eyebrow' }, t('eyebrow'))),
        h(
          'div',
          { className: 'po-controlbar' },
          h(
            'div',
            { className: 'po-seg', role: 'group', 'aria-label': t('modeLabel') },
            h(
              'button',
              {
                type: 'button',
                className: state.mode === 'user' ? 'po-is-on' : undefined,
                'aria-pressed': state.mode === 'user',
                onClick: () => selectMode('user'),
              },
              t('modeUser'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: state.mode === 'system' ? 'po-is-on' : undefined,
                'aria-pressed': state.mode === 'system',
                onClick: () => selectMode('system'),
              },
              t('modeSystem'),
            ),
          ),
          h(
            'div',
            { className: 'po-template-anchor', ref: templateAnchorRef },
            h(
              'button',
              {
                type: 'button',
                ref: templateButtonRef,
                className: 'po-selectline po-opt-template-btn',
                'aria-haspopup': 'listbox',
                'aria-expanded': templateOpen,
                title: meta ? localize(meta.description, language) : undefined,
                onClick: () => setTemplateOpen((open) => !open),
              },
              h(
                'span',
                { className: 'po-opt-template-text' },
                t('templateSelected', {
                  label: t('templateLabel'),
                  name: meta ? localize(meta.name, language) : state.templateId,
                }),
              ),
              h('span', { 'aria-hidden': true }, '▾'),
            ),
            templateOpen
              ? h(
                  'div',
                  { className: 'po-tpldrop' },
                  h(
                    'div',
                    { className: 'po-tpldropsearch' },
                    h('input', {
                      type: 'search',
                      value: templateQuery,
                      placeholder: t('templateSearch'),
                      'aria-label': t('templateSearch'),
                      onChange: (event: ChangeEvent<HTMLInputElement>) => setTemplateQuery(event.currentTarget.value),
                    }),
                  ),
                  h(
                    'div',
                    { className: 'po-tpldroplist', role: 'listbox', 'aria-label': t('templateListAria') },
                    visibleTemplates.map((item) =>
                      h(
                        'button',
                        {
                          key: item.id,
                          type: 'button',
                          role: 'option',
                          'aria-selected': item.id === state.templateId,
                          className: item.id === state.templateId ? 'po-tpldropitem po-is-on' : 'po-tpldropitem',
                          onClick: () => selectTemplate(item.id),
                        },
                        h('span', { className: 'po-tpldropname' }, localize(item.name, language)),
                      ),
                    ),
                  ),
                )
              : null,
          ),
          h('span', { className: 'po-spacer' }),
          h(
            'label',
            { className: 'po-selectline' },
            h('span', null, t('modelLabel')),
            h(
              'select',
              { className: 'po-modelselect', value: modelValue, onChange: handleModelChange },
              h('option', { value: '' }, defaultModelLabel),
              models.map((item, index) =>
                h(
                  'option',
                  { key: `${item.provider}:${item.model}`, value: String(index) },
                  modelOptionLabel(item.providerName, item.name),
                ),
              ),
            ),
          ),
        ),
        catalogFailed ? h('div', { className: 'po-banner po-banner-warn', role: 'status' }, t('catalogError')) : null,
        h(
          'div',
          { className: 'po-pageinner' },
          h(
            'div',
            { className: 'po-wb-grid' },
            h(
              'div',
              { className: 'po-wb-left' },
              h(
                'section',
                { className: 'po-panel po-panel-input', 'aria-labelledby': 'po-input-label' },
                h(
                  'div',
                  { className: 'po-panel-head' },
                  h('span', { className: 'po-stamp', 'aria-hidden': true }, '01'),
                  h('h2', { id: 'po-input-label', className: 'po-panel-title' }, t('inputLabel')),
                  h('span', { className: 'po-panel-hint' }, t('panelsource')),
                  h(
                    'span',
                    { className: 'po-pushright' },
                    h(
                      'button',
                      { type: 'button', className: 'po-linkbtn po-planned', disabled: true, title: t('plannedHint') },
                      t('restore'),
                    ),
                  ),
                ),
                h(
                  'div',
                  { className: overLimit ? 'po-textarea-shell po-is-over' : 'po-textarea-shell' },
                  h('textarea', {
                    id: 'po-input',
                    value: state.input,
                    rows: 8,
                    spellCheck: false,
                    placeholder: t('inputPlaceholder'),
                    'aria-invalid': overLimit ? true : undefined,
                    'aria-describedby': 'po-input-hint',
                    onChange: (event: ChangeEvent<HTMLTextAreaElement>) =>
                      dispatch({ type: 'setInput', input: event.currentTarget.value }),
                    onKeyDown: handleInputKeyDown,
                  }),
                  h(
                    'div',
                    { className: 'po-field-foot' },
                    h(
                      'span',
                      { id: 'po-input-hint', className: overLimit ? 'po-counter po-over' : 'po-counter' },
                      t('inputHint', {
                        count: state.input.length.toLocaleString('en-US'),
                        max: maxInputChars.toLocaleString('en-US'),
                      }),
                    ),
                    overLimit
                      ? h(
                          'span',
                          { className: 'po-overhint', role: 'alert' },
                          t('inputOverHint', { over: (state.input.length - maxInputChars).toLocaleString('en-US') }),
                        )
                      : null,
                    h(
                      'span',
                      { className: 'po-pushright' },
                      h('button', { type: 'button', className: 'po-linkbtn', onClick: pasteFromClipboard }, t('paste')),
                      h(
                        'button',
                        { type: 'button', className: 'po-linkbtn', onClick: clearAll, disabled: running },
                        t('clear'),
                      ),
                    ),
                  ),
                ),
                state.input.length === 0 ? renderSamplePills('po-sample-row', t('sampleCapLeft')) : null,
                h(
                  'details',
                  { className: 'po-fold' },
                  h(
                    'summary',
                    null,
                    t('variablesTitle'),
                    ' ',
                    variables.map((variable) => h('code', { key: variable.name }, `{{${variable.name}}}`)),
                    h('span', { className: 'po-fold-meta' }, t('variablesSummary', { count: variables.length })),
                  ),
                  h(
                    'div',
                    { className: 'po-fold-body' },
                    variables.map((variable) =>
                      h(
                        'label',
                        { key: variable.name, className: 'po-mini-field' },
                        h('span', null, localize(variable.label, language)),
                        h('input', {
                          type: 'text',
                          className: 'po-mini-input',
                          value: state.variables[variable.name] ?? '',
                          placeholder: t('variablePlaceholder', { value: localize(variable.defaultValue, language) }),
                          onChange: (event: ChangeEvent<HTMLInputElement>) =>
                            dispatch({ type: 'setVariable', name: variable.name, value: event.currentTarget.value }),
                        }),
                      ),
                    ),
                  ),
                ),
                h(
                  'details',
                  { className: 'po-fold' },
                  h('summary', null, t('focusLabel'), h('span', { className: 'po-fold-meta' }, t('focusMeta'))),
                  h(
                    'div',
                    { className: 'po-fold-body' },
                    h('textarea', {
                      value: state.focusBrief,
                      placeholder: t('focusPlaceholder'),
                      'aria-label': t('focusLabel'),
                      'aria-invalid': focusTooLong ? true : undefined,
                      onChange: (event: ChangeEvent<HTMLTextAreaElement>) =>
                        dispatch({ type: 'setFocusBrief', focusBrief: event.currentTarget.value }),
                    }),
                    focusTooLong
                      ? h(
                          'span',
                          { className: 'po-overhint', role: 'alert' },
                          t('focusTooLong', { max: INPUT_LIMITS.maxFocusBriefChars }),
                        )
                      : null,
                  ),
                ),
                h(
                  'div',
                  { className: 'po-precheck' },
                  h('span', { className: 'po-precheck-cap' }, t('precheckCap')),
                  h('span', { className: 'po-badge po-badge-ok' }, t('precheckOk')),
                  h('span', { className: 'po-badge po-badge-info' }, t('precheckVars', { count: variables.length })),
                ),
                h(
                  'div',
                  { className: 'po-actionrow' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: primaryClassName,
                      onClick: running ? stopOptimization : startOptimization,
                      disabled: !running && !startable,
                    },
                    running ? t('stop') : t('submit'),
                    running ? null : h('span', { className: 'po-kbd' }, 'Ctrl ↵'),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'po-btn po-btn-ghost po-planned',
                      disabled: true,
                      title: t('plannedHint'),
                    },
                    t('evaluateOnly'),
                  ),
                  h('span', { className: 'po-hint' }, statusText || t('defaultPathHint')),
                ),
              ),
            ),
            h(
              'div',
              { className: 'po-wb-right' },
              h(
                'div',
                { className: 'po-tabs', role: 'tablist', 'aria-label': t('tabsAria') },
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'tab',
                    'aria-selected': true,
                    'aria-controls': 'po-result-panel',
                    className: 'po-tab po-is-active',
                  },
                  h('span', { className: 'po-tabnum' }, '1'),
                  t('tabOptimize'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'tab',
                    'aria-selected': false,
                    disabled: true,
                    title: t('plannedHint'),
                    className: 'po-tab po-planned',
                  },
                  h('span', { className: 'po-tabnum' }, '2'),
                  t('tabEvaluate'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'tab',
                    'aria-selected': false,
                    disabled: true,
                    title: t('plannedHint'),
                    className: 'po-tab po-planned',
                  },
                  h('span', { className: 'po-tabnum' }, '3'),
                  t('tabCompare'),
                ),
              ),
              h('div', { id: 'po-result-panel', role: 'tabpanel', className: 'po-tabpanel' }, pane),
            ),
          ),
          h('p', { className: 'po-emptyfoot' }, t('privacyNote')),
        ),
      ),
    ),
    h(
      'div',
      { className: copyState === 'copied' ? 'po-toast po-show' : 'po-toast', role: 'status', 'aria-live': 'polite' },
      t('copied'),
    ),
  )
}

export type PromptStudioPageProps = {
  t?: Translate
  localeSource?: LocaleSource
  connection?: RpcConnection
  initialLanguage?: 'zh' | 'en'
}

export const PromptStudioPage: FunctionComponent<PromptStudioPageProps> = (props) => {
  const t = props.t ?? fallbackTranslate
  const language = useLanguage(props.localeSource, props.initialLanguage ?? 'zh')
  return h(StudioErrorBoundary, { t }, h(Workbench, { t, language, connection: props.connection }))
}

export function PromptStudioIcon({ size = 20 }: IconProps): ReactNode {
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true, focusable: false },
    h('rect', {
      x: 4.5,
      y: 4.5,
      width: 27,
      height: 27,
      rx: 8.5,
      stroke: 'currentColor',
      strokeWidth: 2.1,
      opacity: 0.38,
    }),
    h('path', {
      d: 'M17.5 8.5c.9 6 3.2 8.3 9.2 9.2-6 .9-8.3 3.2-9.2 9.2-.9-6-3.2-8.3-9.2-9.2 6-.9 8.3-3.2 9.2-9.2Z',
      fill: 'currentColor',
    }),
    h('path', {
      d: 'M25.2 23.8v3.4M23.5 25.5h3.4',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      opacity: 0.75,
    }),
  )
}

/** 读取宿主拥有的样式文本，供对比度检查使用，避免重复维护。 */
export function shellStyles(): string {
  return styles
}

function createStudioPage(bindings: {
  localeSource?: LocaleSource
  connection?: RpcConnection
  initialLanguage?: 'zh' | 'en'
}): ComponentType<SlotProps> {
  return function BoundPromptStudioPage(props: SlotProps): ReactNode {
    return h(PromptStudioPage, { ...props, ...bindings })
  }
}

/** 浏览器入口：注册实时双语字典、按 key 绑定的主视图及其侧栏入口。 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => injectStyles(), 'prompt-studio: styles')
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'prompt-studio: dictionaries')
  const t = ctx.locale.bind(NS)
  const bindings = {
    localeSource: ctx.locale,
    connection: ctx.connection,
    initialLanguage: readLanguage(ctx.locale),
  }
  ctx.effect(
    () =>
      ctx.slots.inject('main', () =>
        ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS }, createStudioPage(bindings)),
      ),
    'prompt-studio: main view',
  )
  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register(
          { name: 'sidebar.panellist', id: PANEL_ID, order: 20, locale: NS, label: () => t('panelTitle') },
          PromptStudioIcon,
        ),
      ),
    'prompt-studio: sidebar entry',
  )
}
