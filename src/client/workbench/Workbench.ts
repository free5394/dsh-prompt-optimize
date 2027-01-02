import { createElement as h, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CONFIG_DEFAULTS,
  DEFAULT_TEMPLATE_BY_MODE,
  ERROR_CODES,
  INPUT_LIMITS,
  type PromptErrorCode,
} from '../../shared/contract.ts'
import {
  evaluationTemplatesForCustom,
  findUnifiedTemplateMeta,
  iterationTemplatesForModeWithCustom,
  optimizeTemplatesForMode,
} from '../../shared/custom-templates.ts'
import { localize as localizeVariable, TEMPLATE_META } from '../../shared/template-meta.ts'
import {
  activeVersion,
  canStart,
  isChainAtCap,
  isFocusBriefOverLimit,
  isOverLimit,
  isRunning,
  currentEffectiveText,
} from '../../core/state/workbench.ts'
import { effectiveContent } from '../../core/state/versions.ts'
import { resolvePatchAnchor } from '../../core/evaluation/target.ts'
import { constraintDiff } from '../../core/static/constraint-diff.ts'
import { runStaticPrecheck } from '../../core/static/precheck.ts'
import type { RpcConnection, RuntimeConfig } from '../api.ts'
import type { MessageKey, Translate } from '../locales.ts'
import { Banner, Toast } from '../primitives/index.ts'
import { BottomNav, type WorkbenchPage } from './BottomNav.ts'
import { ControlBar } from './ControlBar.ts'
import { ConfirmDialog } from './ConfirmDialog.ts'
import { HistoryPage } from './HistoryPage.ts'
import { SettingsDialog } from './SettingsDialog.ts'
import { TemplatesPage } from './TemplatesPage.ts'
import { InputPane } from './InputPane.ts'
import { ResultPane } from './ResultPane.ts'
import { EvaluationPane } from './EvaluationPane.ts'
import { ComparePane } from './ComparePane.ts'
import { useEvaluation } from './useEvaluation.ts'
import { usePromptStream } from './usePromptStream.ts'
import type { PromptStudioController } from './controller.ts'

const ERROR_MESSAGE_KEYS: Record<PromptErrorCode, MessageKey> = {
  INVALID_REQUEST: 'errorInternal',
  PAYLOAD_TOO_LARGE: 'errorPayloadTooLarge',
  INPUT_EMPTY: 'errorEmpty',
  INPUT_TOO_LONG: 'errorTooLong',
  TEMPLATE_NOT_FOUND: 'errorTemplate',
  TEMPLATE_INVALID: 'errorTemplateInvalid',
  TEMPLATE_BUILTIN_READONLY: 'errorTemplateBuiltin',
  VARIABLE_INVALID: 'errorVariable',
  ITERATION_FEEDBACK_INVALID: 'errorIterationFeedback',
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

export type WorkbenchProps = {
  t: Translate
  language: 'zh' | 'en'
  connection?: RpcConnection
  /** 插件级长驻控制器：由 apply 创建并传入，切换面板后仍保留运行与冻结快照。 */
  controller?: PromptStudioController
}

/** 提示词工坊工作台容器：组合顶栏、控制条、双栏工作区与底部导航。 */
export function Workbench({ t, language, connection, controller }: WorkbenchProps): ReactNode {
  const {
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
    frozenDraft,
    pendingOverwrite,
    refillConflict,
    refillError,
    notice: controllerNotice,
    restoreFrozenDraft,
    confirmOverwrite,
    cancelOverwrite,
    requestRefill,
    confirmRefillOverwrite,
    copyRefillTextOnly,
    cancelRefill,
  } = usePromptStream(language, connection, t, controller)

  const [page, setPage] = useState<WorkbenchPage>('workbench')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [focusReveal, setFocusReveal] = useState(0)

  const customTemplates = catalog?.templates ?? []
  const templates = optimizeTemplatesForMode(state.mode, customTemplates)
  const iterationTemplates = iterationTemplatesForModeWithCustom(state.mode, customTemplates)
  const iterationMeta = findUnifiedTemplateMeta(state.iterationTemplateId, customTemplates) ?? iterationTemplates[0]
  const meta = findUnifiedTemplateMeta(state.templateId, customTemplates) ?? templates[0] ?? TEMPLATE_META[0]
  const variables = meta?.variables ?? []
  const running = isRunning(state)
  const overLimit = isOverLimit(state, maxInputChars)
  const focusTooLong = isFocusBriefOverLimit(state)
  const startable = canStart(state, maxInputChars)
  const errorCode = state.errorCode
  const errorMessage = !errorCode
    ? t('errorInternal')
    : errorCode === ERROR_CODES.invalidRequest && focusTooLong
      ? t('focusTooLong', { max: INPUT_LIMITS.maxFocusBriefChars })
      : errorCode === ERROR_CODES.iterationFeedbackInvalid
        ? t('errorIterationFeedback', { max: INPUT_LIMITS.maxIterationFeedbackChars })
        : t(ERROR_MESSAGE_KEYS[errorCode], errorCode === ERROR_CODES.inputTooLong ? { max: maxInputChars } : undefined)

  // 轻提示唯一出口：复制成功的系统提示与复制新链等动作反馈共用同一 Toast。
  const [notice, setNotice] = useState<string | null>(null)
  const noticeTimerRef = useRef<number | null>(null)
  const notify = (message: string): void => {
    setNotice(message)
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null
      setNotice(null)
    }, 3200)
  }
  useEffect(() => {
    if (copyState === 'copied') setNotice(null)
  }, [copyState])
  useEffect(
    () => () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    },
    [],
  )
  const toastMessage = notice ?? controllerNotice ?? (copyState === 'copied' ? t('copied') : null)

  const boundVariables = variables
    .filter((variable) => {
      const current = state.variables[variable.name]
      const value = current ?? localizeVariable(variable.defaultValue, language)
      return value.trim() !== ''
    })
    .map((variable) => variable.name)
  const compareOriginalPrompt = state.chain?.originalPrompt ?? state.input
  const compareCurrentPrompt = state.chain ? currentEffectiveText(state) : state.input
  const compareVariableDefaults: Record<string, string> = {}
  for (const variable of variables) {
    compareVariableDefaults[variable.name] =
      state.variables[variable.name] ?? localizeVariable(variable.defaultValue, language)
  }
  for (const [name, value] of Object.entries(state.variables)) {
    if (!(name in compareVariableDefaults)) compareVariableDefaults[name] = value
  }
  const inputPrecheck = runStaticPrecheck(state.input, { maxChars: maxInputChars, boundVariables })

  const evaluation = useEvaluation({
    language,
    connection,
    state,
    models,
    t,
    notify,
    waitForPendingSaves,
    customTemplates,
  })
  const evaluationTargetPrecheck = runStaticPrecheck(evaluation.target.text, {
    maxChars: maxInputChars,
    boundVariables,
  })
  // 补丁应用基准：当前查看对象的生效文本（版本含手工微调），而不是评估当时的快照或未微调原文。
  const patchAnchor = resolvePatchAnchor(state)
  const patchBaseText = patchAnchor.text
  const patchBaseVersionId = patchAnchor.versionId
  const nextVersionNumber = state.chain ? state.chain.versions.length + 1 : 1
  const evaluationAtCap = state.chain !== null && isChainAtCap(state)
  const rewriting = state.phase === 'running' && state.streamingKind === 'rewrite'
  const bringDefectToIteration = (text: string): void => {
    dispatch({ type: 'setIterationFeedback', feedback: text })
    evaluation.setTab('optimize')
  }
  const bringDefectToFocus = (text: string): void => {
    dispatch({ type: 'setFocusBrief', focusBrief: text })
    setFocusReveal((count) => count + 1)
    evaluation.setTab('optimize')
    notify(t('toastFocusBriefBring'))
  }
  const bringDefect = (text: string): void => {
    if (state.chain) bringDefectToIteration(text)
    else bringDefectToFocus(text)
  }
  const currentVersion = activeVersion(state)
  const constraintMissing =
    state.chain && currentVersion && !running
      ? constraintDiff(state.chain.originalPrompt, effectiveContent(currentVersion)).missing
      : []
  const refillTarget = activeVersion(state)
  const refillTargetEmpty = !refillTarget || effectiveContent(refillTarget).trim().length === 0
  const refillDisabled = frozenDraft === null || refillTargetEmpty
  const refillDisabledHint =
    frozenDraft === null ? t('refillNeedsQuickEntry') : refillTargetEmpty ? t('refillEmptyContent') : undefined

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

  const settingsConfig: RuntimeConfig = catalog
    ? {
        defaultMode: catalog.defaultMode,
        defaultTemplateId: catalog.defaultTemplateId,
        maxInputChars: catalog.maxInputChars,
        persistHistory: catalog.persistHistory,
      }
    : {
        defaultMode: CONFIG_DEFAULTS.defaultMode,
        defaultTemplateId: DEFAULT_TEMPLATE_BY_MODE[CONFIG_DEFAULTS.defaultMode],
        maxInputChars: CONFIG_DEFAULTS.maxInputChars,
        persistHistory: CONFIG_DEFAULTS.persistHistory,
      }

  const navigate = (nextPage: WorkbenchPage): void => {
    setPage(nextPage)
    refreshCatalog(false)
  }

  return h(
    'main',
    { className: 'po-root', lang: language === 'en' ? 'en-US' : 'zh-CN' },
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
          {
            type: 'button',
            className: page === 'workbench' ? 'po-navlink po-is-active' : 'po-navlink',
            'aria-current': page === 'workbench' ? 'page' : undefined,
            onClick: () => navigate('workbench'),
          },
          t('navWorkspace'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: page === 'history' ? 'po-navlink po-is-active' : 'po-navlink',
            'aria-current': page === 'history' ? 'page' : undefined,
            onClick: () => navigate('history'),
          },
          t('navHistory'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: page === 'templates' ? 'po-navlink po-is-active' : 'po-navlink',
            'aria-current': page === 'templates' ? 'page' : undefined,
            'data-testid': 'nav-templates',
            onClick: () => navigate('templates'),
          },
          t('navTemplates'),
        ),
      ),
      h(
        'div',
        { className: 'po-tb-right' },
        h(
          'button',
          {
            type: 'button',
            className: 'po-ghostsmall po-settings-trigger',
            disabled: !connection?.rpc?.call,
            'aria-label': t('settings'),
            title: t('settings'),
            onClick: () => {
              refreshCatalog(true)
              setSettingsOpen(true)
            },
          },
          '⚙ ',
          t('settings'),
        ),
        h(
          'button',
          { type: 'button', className: 'po-ghostsmall po-opt po-planned', disabled: true, title: t('plannedHint') },
          t('shortcuts'),
          ' ',
          h('kbd', null, '?'),
        ),
      ),
    ),
    page === 'templates'
      ? h(TemplatesPage, {
          t,
          language,
          connection,
          templates: customTemplates,
          selectedTemplateId: state.templateId,
          selectedIterationTemplateId: state.iterationTemplateId,
          onTemplatesChange: updateTemplates,
          onNotify: notify,
          onLeave: () => navigate('workbench'),
          blocked: settingsOpen,
        })
      : page === 'history'
        ? h(
            'div',
            { className: 'po-scroll' },
            h(
              'div',
              { className: 'po-scroll-body' },
              h(HistoryPage, {
                t,
                language,
                connection,
                persistHistory: catalog?.persistHistory ?? true,
                blocked: settingsOpen,
                onBeforeLoad: waitForPendingSaves,
                onLeave: () => navigate('workbench'),
                onRestore: (chain, versionId) => {
                  restoreHistoryChain(chain, versionId)
                  navigate('workbench')
                },
                onCopyVersion: (chain, versionId) => {
                  const ok = copyHistoryVersion(chain, versionId)
                  if (ok) navigate('workbench')
                  return ok
                },
                onNotify: notify,
              }),
            ),
          )
        : h(
            'div',
            { className: 'po-scroll' },
            h(
              'div',
              { className: 'po-scroll-body' },
              h('div', { className: 'po-wb-head' }, h('p', { className: 'po-eyebrow' }, t('eyebrow'))),
              h(ControlBar, {
                t,
                language,
                mode: state.mode,
                templates,
                selectedTemplateId: state.templateId,
                selectedTemplateMeta: meta,
                models,
                selectedModel: modelIndex >= 0 ? models[modelIndex] : undefined,
                reasoningEffort: state.reasoningEffort,
                onSelectMode: selectMode,
                onSelectTemplate: selectTemplate,
                onSelectModel: selectModel,
              }),
              catalogErrorReason
                ? h(
                    Banner,
                    { tone: 'warn', role: 'status' },
                    t('catalogErrorWithReason', { reason: catalogErrorReason }),
                    ' ',
                    h(
                      'button',
                      { type: 'button', className: 'po-linkbtn', onClick: () => refreshCatalog(true) },
                      t('retry'),
                    ),
                  )
                : null,
              historySaveError
                ? h(Banner, { tone: 'warn', role: 'status' }, t('histSaveError', { reason: historySaveError }))
                : null,
              h(
                'div',
                { className: 'po-pageinner' },
                h(
                  'div',
                  { className: 'po-wb-grid' },
                  h(InputPane, {
                    t,
                    language,
                    state,
                    variables,
                    maxInputChars,
                    running,
                    overLimit,
                    focusTooLong,
                    startable,
                    samplePills: renderSamplePills('po-sample-row', t('sampleCapLeft')),
                    precheck: inputPrecheck,
                    onInputChange: (input) => dispatch({ type: 'setInput', input }),
                    onVariableChange: (name, value) => {
                      markUserTouchedMode()
                      dispatch({ type: 'setVariable', name, value })
                    },
                    onFocusBriefChange: (focusBrief) => dispatch({ type: 'setFocusBrief', focusBrief }),
                    focusReveal,
                    onPaste: () => {
                      void pasteFromClipboard().then((status) => {
                        if (status === 'unavailable') {
                          notify(t('pasteUnavailable'))
                          // 把焦点交回输入框，用户可直接按 Ctrl/⌘+V 手动粘贴。
                          const input = document.getElementById('po-input')
                          if (input instanceof HTMLTextAreaElement) input.focus()
                        } else if (status === 'empty') {
                          notify(t('pasteEmpty'))
                        }
                      })
                    },
                    onClear: clearInputOnly,
                    onStart: startOptimization,
                    onStop: stopOptimization,
                    onEvaluateOnly: () => {
                      void evaluation.runEvaluation({ switchTab: true })
                    },
                    frozenDraft,
                    onRestoreDraft: restoreFrozenDraft,
                  }),
                  h(ResultPane, {
                    t,
                    language,
                    state,
                    running,
                    errorCode,
                    errorMessage,
                    copyState,
                    modalOpen: settingsOpen || pendingOverwrite !== null || refillConflict !== null,
                    samplePills: renderSamplePills('po-empty-pills', t('sampleCapRight')),
                    onRetry: retryLastRun,
                    onCopy: handleCopy,
                    onIterate: () => startIteration(),
                    onEvaluate: () => evaluation.setTab('evaluate'),
                    onRefill: () => requestRefill(),
                    refillDisabled,
                    refillDisabledHint,
                    onIterationFeedbackChange: (feedback) => dispatch({ type: 'setIterationFeedback', feedback }),
                    iterationTemplates,
                    iterationTemplateId: state.iterationTemplateId,
                    iterationTemplateMeta: iterationMeta,
                    onSelectIterationTemplate: selectIterationTemplate,
                    onSelectVersion: (versionId) => {
                      flushPendingSave()
                      dispatch({ type: 'selectVersion', versionId })
                    },
                    onSaveEdit: (versionId, text) => dispatch({ type: 'saveEdit', versionId, text, now: Date.now() }),
                    onResetEdit: (versionId) => dispatch({ type: 'resetEdit', versionId, now: Date.now() }),
                    onCopyChain: copyChainFromVersion,
                    onToggleDiff: (open) => dispatch({ type: 'toggleDiff', open }),
                    onDiffBaseChange: (base) => dispatch({ type: 'setDiffBase', base }),
                    onNotify: notify,
                    activeTab: evaluation.tab,
                    onSelectTab: evaluation.setTab,
                    constraintMissing,
                    evaluationPane: h(EvaluationPane, {
                      t,
                      language,
                      evalMode: evaluation.evalMode,
                      onModeChange: evaluation.setEvalMode,
                      evaluationTemplates: evaluationTemplatesForCustom(customTemplates),
                      evaluationTemplateId: evaluation.evaluationTemplateId,
                      onEvaluationTemplateChange: evaluation.setEvaluationTemplateId,
                      level: evaluation.level,
                      onLevelChange: evaluation.setLevel,
                      onRetryCompare: () => {
                        void evaluation.runEvaluation({ mode: 'compare', retryEvaluationId: evaluation.evaluation?.id })
                      },
                      judge: evaluation.judge,
                      onJudgeChange: evaluation.setJudge,
                      mainSelection: evaluation.mainSelection,
                      models: evaluation.models,
                      testInput: evaluation.testInput,
                      onTestInputChange: evaluation.setTestInput,
                      modelOutput: evaluation.modelOutput,
                      onModelOutputChange: evaluation.setModelOutput,
                      evaluation: evaluation.evaluation,
                      evaluating: evaluation.evaluating,
                      error: evaluation.evalError,
                      stale: evaluation.stale,
                      target: evaluation.target,
                      evaluationTarget: evaluation.evaluationTarget,
                      precheck: evaluationTargetPrecheck,
                      onRun: () => {
                        void evaluation.runEvaluation()
                      },
                      canRerunCompare: evaluation.canRerunCompare,
                      onRerunCompare: () => {
                        void evaluation.rerunCompare()
                      },
                      onStop: evaluation.stopEvaluation,
                      onNotify: notify,
                      targetText: patchBaseText,
                      targetVersionId: patchBaseVersionId,
                      nextVersionNumber,
                      atCap: evaluationAtCap,
                      readonly: state.readonlySnapshot,
                      rewriting,
                      onApplyPatches: (versionId, text, patchIds) => {
                        applyPatches(versionId, text, patchIds)
                        evaluation.setTab('optimize')
                      },
                      onRewrite: (context) => {
                        startRewrite(context)
                        evaluation.setTab('optimize')
                      },
                      onBringDefect: bringDefect,
                      onBringDefectToFocus: bringDefectToFocus,
                      hasChain: state.chain !== null,
                      constraintMissing,
                    }),
                    comparePane: h(ComparePane, {
                      t,
                      language,
                      level: evaluation.level,
                      onLevelChange: evaluation.setLevel,
                      models: evaluation.models,
                      mainSelection: evaluation.mainSelection,
                      readonly: state.readonlySnapshot,
                      chainAtCap: evaluationAtCap,
                      capCopyVersion: state.chain?.versions[state.chain.versions.length - 1],
                      onCopyChain: copyChainFromVersion,
                      nextVersionNumber,
                      currentRefLabel: currentVersion ? `v${currentVersion.version}` : t('versionOriginal'),
                      testInput: evaluation.compareTestInput,
                      onTestInputChange: evaluation.setCompareTestInput,
                      rightOverride: evaluation.rightOverride,
                      onRightOverrideChange: evaluation.setRightOverride,
                      rightSelection: evaluation.rightSelection,
                      onRightSelectionChange: evaluation.setRightSelection,
                      testSelection: evaluation.testSelection,
                      onTestSelectionChange: evaluation.setTestSelection,
                      originalPrompt: compareOriginalPrompt,
                      currentPrompt: compareCurrentPrompt,
                      variableDefaults: compareVariableDefaults,
                      compareVariables: evaluation.compareVariables,
                      onCompareVariableChange: evaluation.setCompareVariable,
                      compare: evaluation.compare,
                      error: evaluation.compareError,
                      evaluation: evaluation.evaluation,
                      onRun: () => {
                        void evaluation.runCompare()
                      },
                      onStop: evaluation.stopCompare,
                      onSend: () => {
                        void evaluation.sendCompare()
                      },
                      onRetryCompare: () => {
                        void evaluation.runEvaluation({ mode: 'compare', retryEvaluationId: evaluation.evaluation?.id })
                      },
                      onBringDefect: bringDefect,
                      onBringDefectToFocus: bringDefectToFocus,
                      hasChain: state.chain !== null,
                    }),
                  }),
                ),
                h('p', { className: 'po-emptyfoot po-privacy' }, t('privacyNote')),
              ),
            ),
          ),
    h(BottomNav, { t, page, onNavigate: navigate }),
    pendingOverwrite
      ? h(
          ConfirmDialog,
          {
            eyebrow: t('overwriteEyebrow'),
            title: t('overwriteTitle'),
            testId: 'overwrite-dialog',
            onClose: cancelOverwrite,
            actions: [
              {
                id: 'cancel',
                label: t('overwriteCancel'),
                onClick: cancelOverwrite,
                testId: 'overwrite-cancel',
              },
              {
                id: 'confirm',
                label: t('overwriteConfirm'),
                onClick: confirmOverwrite,
                variant: 'primary',
                testId: 'overwrite-confirm',
              },
            ],
          },
          h('p', { className: 'po-confirm-body' }, t('overwriteBody', { count: state.input.length })),
          h(
            'div',
            { className: 'po-cmpx' },
            h(
              'div',
              null,
              h('b', null, t('overwriteCurrentLabel')),
              state.input.length > 400 ? `${state.input.slice(0, 400)}…` : state.input,
            ),
            h(
              'div',
              { className: 'po-new' },
              h('b', null, t('overwriteIncomingLabel')),
              pendingOverwrite.initialDraftSnapshot.length > 400
                ? `${pendingOverwrite.initialDraftSnapshot.slice(0, 400)}…`
                : pendingOverwrite.initialDraftSnapshot,
            ),
          ),
        )
      : null,
    refillConflict
      ? h(
          ConfirmDialog,
          {
            eyebrow: t('refillConflictEyebrow'),
            title: t('refillConflictTitle'),
            testId: 'refill-conflict-dialog',
            onClose: cancelRefill,
            actions: [
              {
                id: 'cancel',
                label: t('refillCancel'),
                onClick: cancelRefill,
                testId: 'refill-cancel',
              },
              {
                id: 'copy-only',
                label: t('refillCopyOnly'),
                onClick: copyRefillTextOnly,
                testId: 'refill-copy-only',
              },
              {
                id: 'overwrite',
                label: t('refillOverwrite'),
                onClick: confirmRefillOverwrite,
                variant: 'danger',
                disabled: !refillConflict.sessionExists,
                testId: 'refill-overwrite',
              },
            ],
          },
          h(
            'p',
            { className: 'po-confirm-body' },
            t(
              refillConflict.reason === 'changed'
                ? 'refillConflictChanged'
                : refillConflict.reason === 'switched'
                  ? 'refillConflictSwitched'
                  : 'refillConflictMissing',
            ),
          ),
          h(
            'div',
            { className: 'po-refwarn' },
            h('span', { className: 'po-badge po-badge-warn' }, t('refillBadgeOverwrite')),
            h('span', { className: 'po-badge po-badge-warn' }, t('refillBadgeIrreversible')),
            h('span', { className: 'po-badge po-badge-warn' }, t('refillBadgeClearRefs')),
          ),
          h(
            'div',
            { className: 'po-cmpx' },
            h(
              'div',
              null,
              h('b', null, t('refillSnapshotLabel')),
              refillConflict.frozen.initialDraftSnapshot.length > 400
                ? `${refillConflict.frozen.initialDraftSnapshot.slice(0, 400)}…`
                : refillConflict.frozen.initialDraftSnapshot,
            ),
            h(
              'div',
              { className: 'po-new' },
              h('b', null, t('refillCurrentDraftLabel')),
              refillConflict.currentDraft === null
                ? t('refillCurrentDraftMissing')
                : refillConflict.currentDraft.length > 400
                  ? `${refillConflict.currentDraft.slice(0, 400)}…`
                  : refillConflict.currentDraft,
            ),
          ),
          refillError ? h('p', { className: 'po-refill-error', role: 'alert' }, refillError) : null,
        )
      : null,
    h(SettingsDialog, {
      t,
      language,
      open: settingsOpen,
      config: settingsConfig,
      catalogReady: catalog !== null,
      catalogLoading,
      catalogError: catalogErrorReason,
      onRetryCatalog: () => refreshCatalog(true),
      onClose: () => setSettingsOpen(false),
      onSave: saveConfig,
      onNotify: notify,
    }),
    h(Toast, { open: toastMessage !== null, message: toastMessage ?? '' }),
  )
}
