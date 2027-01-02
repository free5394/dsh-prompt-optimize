import { createElement as h, useEffect, useState, type ChangeEvent, type ReactNode } from 'react'
import type { CatalogModel } from '../../shared/contract.ts'
import {
  EVALUATION_TEMPLATE_IDS,
  type EvaluationDimensionRecord,
  type EvaluationLevel,
  type EvaluationMode,
  type EvaluationRecord,
  type PatchSuggestion,
  type RewriteEvaluationContext,
} from '../../shared/evaluation.ts'
import { buildDiagnosticSummary, EVALUATION_DIMENSIONS } from '../../core/evaluation/meta.ts'
import type { ResolvedEvaluationTarget } from '../../core/evaluation/target.ts'
import type { StaticCheckResult } from '../../core/static/precheck.ts'
import { constraintMissingLines, precheckLines } from '../../core/static/precheck.ts'
import type { ConstraintItem } from '../../core/static/constraint-diff.ts'
import { localize, type TemplateMeta } from '../../shared/template-meta.ts'
import { copyText } from '../api.ts'
import type { Translate } from '../locales.ts'
import { Badge, Banner, Button, Collapsible, SegmentedControl } from '../primitives/index.ts'
import { PrecheckRow } from './PrecheckRow.ts'
import { decodeModelKey, encodeModelKey } from '../../shared/model-key.ts'
import type { JudgePreference } from './useEvaluation.ts'
import {
  COMPARE_WINNER_KEYS,
  CompareDefectsSection,
  CompareVerdictCard,
  formatPartialItems,
} from './CompareSummaryBlocks.ts'
import { PatchPlanSection } from './PatchPlanSection.ts'

export type EvaluationPaneProps = {
  t: Translate
  language: 'zh' | 'en'
  evalMode: EvaluationMode
  onModeChange: (mode: EvaluationMode) => void
  /** 当前可用的评估模板：当前模式内置默认 + 自定义 evaluate 模板。 */
  evaluationTemplates?: readonly TemplateMeta[]
  evaluationTemplateId?: string
  onEvaluationTemplateChange?: (templateId: string) => void
  level: EvaluationLevel
  onLevelChange: (level: EvaluationLevel) => void
  /** compare 记录局部降级时重试失败项。 */
  onRetryCompare: () => void
  /** 内存中是否持有当次对比实测输入，可独立重跑对比评估。 */
  canRerunCompare?: boolean
  /** 按当前档位用内存中的对比实测输入重跑 compare 评估。 */
  onRerunCompare?: () => void
  judge: JudgePreference
  onJudgeChange: (preference: JudgePreference) => void
  mainSelection: { provider: string; model: string; reasoningEffort: string | null }
  models: readonly CatalogModel[]
  testInput: string
  onTestInputChange: (value: string) => void
  modelOutput: string
  onModelOutputChange: (value: string) => void
  evaluation: EvaluationRecord | null
  evaluating: boolean
  error: string | null
  stale: boolean
  target: ResolvedEvaluationTarget
  evaluationTarget: ResolvedEvaluationTarget | null
  precheck: StaticCheckResult
  onRun: () => void
  onStop: () => void
  onNotify: (message: string) => void
  /** 评估对象（当前生效文本）与对应版本 id；用于补丁精确锚定、预览与新建版本。 */
  targetText: string
  targetVersionId: string | null
  /** 若现在追加新版本，它的版本序号（无链时为 2）。 */
  nextVersionNumber: number
  /** 版本链是否已达上限（补丁与重写都不可再新建版本）。 */
  atCap: boolean
  /** 只读快照下不可新建版本。 */
  readonly: boolean
  /** 评估驱动重写是否正在运行。 */
  rewriting: boolean
  onApplyPatches: (versionId: string | null, text: string, patchIds: string[]) => void
  onRewrite: (context: RewriteEvaluationContext) => void
  /** 对比实测缺陷一键带入迭代反馈（compare 报告不提供评估重写入口）。 */
  onBringDefect?: (text: string) => void
  /** 有版本链时附加的「带入聚焦说明」动作。 */
  onBringDefectToFocus?: (text: string) => void
  /** 是否存在版本链：决定缺陷默认回流到定向迭代还是聚焦说明。 */
  hasChain?: boolean
  /** 当前版本相对原提示词丢失的硬约束，拼入评估重写的静态检查证据。 */
  constraintMissing?: readonly ConstraintItem[]
}

export type PatchSelection = { evalId: string | null; ids: string[]; previewOpen: boolean }

/** 以函数式方式切换单个补丁勾选：基线列表按上次记录的 evalId 判定，避免同帧连续切换互相覆盖。 */
export function togglePatchSelection(
  previous: PatchSelection,
  evaluationId: string | null,
  patchPlan: readonly PatchSuggestion[],
  id: string,
  checked: boolean,
): PatchSelection {
  const base: PatchSelection =
    previous.evalId === evaluationId
      ? previous
      : { evalId: evaluationId, ids: patchPlan.map((patch) => patch.id), previewOpen: false }
  return {
    ...base,
    ids: checked ? [...base.ids, id] : base.ids.filter((item) => item !== id),
  }
}

function modelLabel(item: CatalogModel): string {
  return `${item.name} · ${item.providerName}`
}

function judgeDisplay(
  judge: EvaluationRecord['judge'] | undefined,
  fallback: { provider: string; model: string },
  followLabel: string,
): string {
  if (judge && judge.model) return judge.model
  if (fallback.provider && fallback.model) return `${fallback.provider}/${fallback.model}`
  return followLabel
}

function refLabel(
  t: Translate,
  target: ResolvedEvaluationTarget,
  record: EvaluationRecord | null,
  recordTarget: ResolvedEvaluationTarget | null,
): string {
  const resolved = record && recordTarget ? recordTarget : target
  const ref = record?.target ?? resolved.target
  if (ref === 'version') {
    const label = resolved.versionNumber !== undefined ? `v${resolved.versionNumber}` : 'v'
    return t('evalRefVersion', { version: label })
  }
  if (ref === 'original') return t('evalRefOriginal')
  return t('evalRefInput')
}

function rubricDimName(language: 'zh' | 'en', mode: EvaluationMode, id: string): string {
  const dim = EVALUATION_DIMENSIONS[mode].find((item) => item.id === id)
  if (!dim) return id
  return dim.label[language]
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp)
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

/** 评估报告页（Tab 2）：裁判模型覆写、双模式、三态 Rubric 报告、过期与降级诊断。 */
export function EvaluationPane({
  t,
  language,
  evalMode,
  onModeChange,
  evaluationTemplates = [],
  evaluationTemplateId = EVALUATION_TEMPLATE_IDS['prompt-only'],
  onEvaluationTemplateChange,
  level,
  onLevelChange,
  onRetryCompare,
  canRerunCompare = false,
  onRerunCompare,
  judge,
  onJudgeChange,
  mainSelection,
  models,
  testInput,
  onTestInputChange,
  modelOutput,
  onModelOutputChange,
  evaluation,
  evaluating,
  error,
  stale,
  target,
  evaluationTarget,
  precheck,
  onRun,
  onStop,
  onNotify,
  targetText,
  targetVersionId,
  nextVersionNumber,
  atCap,
  readonly,
  rewriting,
  onApplyPatches,
  onRewrite,
  onBringDefect,
  onBringDefectToFocus,
  hasChain = true,
  constraintMissing = [],
}: EvaluationPaneProps): ReactNode {
  const [elapsedMs, setElapsedMs] = useState(0)
  const [selection, setSelection] = useState<PatchSelection>({ evalId: null, ids: [], previewOpen: false })

  useEffect(() => {
    if (!evaluating) {
      setElapsedMs(0)
      return
    }
    const startedAt = Date.now()
    setElapsedMs(0)
    const timer = window.setInterval(() => setElapsedMs(Date.now() - startedAt), 200)
    return () => window.clearInterval(timer)
  }, [evaluating])

  const recordMode: EvaluationMode = evaluation?.mode ?? evalMode
  const dimensionDefs = EVALUATION_DIMENSIONS[recordMode]
  const status = evaluation?.status ?? 'complete'
  const degraded = evaluation !== null && status !== 'complete'
  const partial = evaluation !== null && recordMode === 'compare' && status === 'partial'
  const score = typeof evaluation?.score === 'number' ? evaluation.score : null
  const dimensions = evaluation?.dimensions ?? []
  const advice = evaluation?.advice ?? []
  const patchPlan: PatchSuggestion[] = evaluation?.patchPlan ?? []
  const evaluationId = evaluation?.id ?? null
  // 评估记录切换时重置补丁勾选（默认全选）与预览开关，避免沿用上一份报告的勾选状态。
  const currentSelection: PatchSelection =
    selection.evalId === evaluationId
      ? selection
      : { evalId: evaluationId, ids: patchPlan.map((patch) => patch.id), previewOpen: false }
  const updateSelection = (patch: Partial<PatchSelection>): void => {
    setSelection({ ...currentSelection, ...patch })
  }
  const togglePatch = (id: string, checked: boolean): void => {
    setSelection((previous) => togglePatchSelection(previous, evaluationId, patchPlan, id, checked))
  }
  const selectedPatchIds = currentSelection.ids.filter((id) => patchPlan.some((patch) => patch.id === id))
  // 内联 Diff 预览打开时按 Escape 收起；有更高层弹窗（role=dialog）时不抢占。
  useEffect(() => {
    if (!currentSelection.previewOpen) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector('[role="dialog"]')) return
      setSelection((previous) =>
        previous.evalId === evaluationId && previous.previewOpen ? { ...previous, previewOpen: false } : previous,
      )
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [currentSelection.previewOpen, evaluationId])
  const busy = evaluating || rewriting || readonly
  const dimMap = new Map<string, EvaluationDimensionRecord>(dimensions.map((dim) => [dim.id, dim]))
  const judgeName = judgeDisplay(evaluation?.judge, mainSelection, t('evalFollowMain'))
  const compareLevelBadge =
    recordMode === 'compare'
      ? [
          ' ',
          h(
            Badge,
            { tone: 'ghost', key: 'level-badge' },
            (evaluation?.level ?? level) === 'strict' ? t('evalLevelMult') : t('evalJudgeStandard'),
          ),
        ]
      : null
  const selectedModelKey =
    judge.provider && judge.model
      ? encodeModelKey(judge.provider, judge.model)
      : mainSelection.provider && mainSelection.model
        ? encodeModelKey(mainSelection.provider, mainSelection.model)
        : ''

  const changeOverride = (override: boolean): void => {
    if (override) {
      const provider = judge.provider || mainSelection.provider || models[0]?.provider || ''
      const model = judge.model || mainSelection.model || models[0]?.model || ''
      onJudgeChange({
        override: true,
        provider,
        model,
        reasoningEffort: judge.reasoningEffort ?? mainSelection.reasoningEffort ?? null,
      })
    } else {
      onJudgeChange({ ...judge, override: false })
    }
  }

  const changeModel = (key: string): void => {
    const decoded = decodeModelKey(key)
    if (!decoded) return
    onJudgeChange({ override: true, provider: decoded.provider, model: decoded.model, reasoningEffort: null })
  }

  const copyDiagnostic = (): void => {
    if (!evaluation) return
    const text = buildDiagnosticSummary({
      mode: recordMode,
      modelName: evaluation.diagnostic?.modelName ?? judgeName,
      templateId: evaluation.templateId ?? EVALUATION_TEMPLATE_IDS[recordMode],
      failedLevel: evaluation.diagnostic?.failedLevel ?? 1,
      errorCode: evaluation.diagnostic?.errorCode ?? 'UNKNOWN',
      retryCount: evaluation.diagnostic?.retryCount ?? 0,
      language,
    })
    void copyText(text).then((ok) => onNotify(ok ? t('evalDiagCopied') : t('copyFailed')))
  }

  if (readonly) {
    if (!evaluation) {
      return h(
        'div',
        { className: 'po-pane po-evalpane', 'data-testid': 'eval-pane' },
        h(
          'div',
          { className: 'po-evalempty', 'data-testid': 'eval-readonly-empty' },
          h('p', { className: 'po-evalemptytitle' }, t('histEvalEmptyTitle')),
          h('p', { className: 'po-evalemptysub' }, t('histEvalEmptySub')),
        ),
      )
    }
    const ringStyle =
      score !== null
        ? {
            background: `conic-gradient(var(--dsw-alias-state-success-primary) 0 ${score}%, var(--dsw-alias-border-l2) ${score}% 100%)`,
          }
        : undefined
    return h(
      'div',
      { className: 'po-pane po-evalpane', 'data-testid': 'eval-pane' },
      h(
        'div',
        { className: 'po-scorecard', 'data-testid': 'eval-readonly-summary' },
        h(
          'div',
          { className: score === null ? 'po-score-ring po-is-partial' : 'po-score-ring', style: ringStyle },
          h('span', null, score === null ? '—' : score, h('small', null, '/100')),
        ),
        h(
          'div',
          null,
          h(
            'div',
            { className: 'po-scorelabel' },
            score === null ? t(partial ? 'evalScoreLabelPartial' : 'evalScoreLabelUnavailable') : t('evalScoreLabel'),
          ),
          h(
            'div',
            { className: 'po-scorestatus' },
            h(
              Badge,
              { tone: score === null ? 'warn' : 'ok' },
              t(partial ? 'evalBadgePartial' : score === null ? 'evalBadgeDegraded' : 'evalBadgeComplete'),
            ),
            ' ',
            h(Badge, { tone: 'ghost' }, judgeName),
          ),
          h(
            'div',
            { className: 'po-scoremeta' },
            t('evalScoreMeta', {
              template:
                recordMode === 'prompt-only'
                  ? t('evalModePromptOnly')
                  : recordMode === 'compare'
                    ? t('evalCompareResultTitle')
                    : t('evalModeResult'),
              duration: ((evaluation.durationMs ?? 0) / 1000).toFixed(2),
            }),
          ),
        ),
      ),
      h('p', { className: 'po-setnote', 'data-testid': 'eval-hist-note' }, t('histEvalNote')),
      h(
        'div',
        { className: 'po-panefoot', 'data-testid': 'eval-footer' },
        h(
          'span',
          null,
          t('evalFootLeft', {
            template:
              recordMode === 'prompt-only'
                ? t('evalModePromptOnly')
                : recordMode === 'compare'
                  ? t('evalCompareResultTitle')
                  : t('evalModeResult'),
            judge: judgeName,
          }),
        ),
        h(
          'span',
          null,
          t('evalFootRight', {
            ref: refLabel(t, target, evaluation, evaluationTarget),
            time: formatTime(evaluation.createdAt),
          }),
        ),
      ),
    )
  }

  const children: ReactNode[] = []

  const builtinEvaluationId = EVALUATION_TEMPLATE_IDS[recordMode]
  const visibleEvaluationTemplates = evaluationTemplates.filter(
    (template) => template.owner === 'custom' || template.id === builtinEvaluationId,
  )
  const selectedEvaluationTemplateId = visibleEvaluationTemplates.some(
    (template) => template.id === evaluationTemplateId,
  )
    ? evaluationTemplateId
    : builtinEvaluationId

  children.push(
    h(
      'div',
      { key: 'evalbar', className: 'po-evalbar' },
      h(
        'label',
        null,
        t('evalJudgeModel'),
        ' ',
        h(
          'select',
          {
            className: 'po-evalselect',
            'aria-label': t('evalJudgeModel'),
            'data-testid': 'eval-judge-override',
            value: judge.override ? 'override' : 'follow',
            onChange: (event: ChangeEvent<HTMLSelectElement>) =>
              changeOverride(event.currentTarget.value === 'override'),
          },
          h('option', { value: 'follow' }, t('evalFollowMain')),
          h('option', { value: 'override' }, t('evalOverrideModel')),
        ),
      ),
      judge.override
        ? h(
            'select',
            {
              className: 'po-evalselect',
              'aria-label': t('evalJudgeSelectAria'),
              'data-testid': 'eval-judge-model',
              value: selectedModelKey,
              onChange: (event: ChangeEvent<HTMLSelectElement>) => changeModel(event.currentTarget.value),
            },
            models.length === 0
              ? h('option', { value: selectedModelKey }, selectedModelKey || t('evalNoModels'))
              : models.map((item) =>
                  h(
                    'option',
                    {
                      key: encodeModelKey(item.provider, item.model),
                      value: encodeModelKey(item.provider, item.model),
                    },
                    modelLabel(item),
                  ),
                ),
          )
        : null,
      h(SegmentedControl, {
        label: t('evalModeAria'),
        value: evalMode,
        options: [
          { value: 'prompt-only' as const, label: t('evalModePromptOnly') },
          { value: 'result' as const, label: t('evalModeResult') },
        ],
        onChange: (value: string) => onModeChange(value as EvaluationMode),
        testId: 'eval-mode',
      }),
      visibleEvaluationTemplates.length > 0
        ? h(
            'label',
            null,
            t('evalTemplateLabel'),
            ' ',
            h(
              'select',
              {
                className: 'po-evalselect',
                'aria-label': t('evalTemplateLabel'),
                'data-testid': 'eval-template',
                value: selectedEvaluationTemplateId,
                onChange: (event: ChangeEvent<HTMLSelectElement>) =>
                  onEvaluationTemplateChange?.(event.currentTarget.value),
              },
              visibleEvaluationTemplates.map((template) =>
                h(
                  'option',
                  { key: template.id, value: template.id },
                  `${localize(template.name, language)}${template.owner === 'custom' ? ` · ${t('templateLabelCustom')}` : ''}`,
                ),
              ),
            ),
          )
        : null,
      recordMode === 'compare'
        ? h(SegmentedControl, {
            label: t('evalLevelAria'),
            value: level,
            options: [
              { value: 'standard' as const, label: t('evalLevelStandard') },
              {
                value: 'strict' as const,
                label: h(
                  'span',
                  null,
                  t('evalLevelStrict'),
                  level === 'strict' ? h('span', { className: 'po-mult' }, t('evalLevelMult')) : null,
                ),
              },
            ],
            onChange: (value: string) => onLevelChange(value as EvaluationLevel),
            testId: 'eval-level',
          })
        : null,
      recordMode === 'compare' && canRerunCompare && onRerunCompare
        ? h(
            Button,
            {
              variant: 'default',
              size: 'xs',
              testId: 'eval-compare-rerun',
              disabled: evaluating,
              onClick: onRerunCompare,
            },
            t('evalRerunCompare'),
          )
        : null,
      h(
        'span',
        { className: 'po-evalnote' },
        evalMode === 'prompt-only' ? t('evalModePromptOnlyNote') : t('evalModeResultNote'),
      ),
    ),
  )

  if (evalMode === 'result') {
    children.push(
      h(
        'div',
        { key: 'result-inputs', className: 'po-evalinputs', 'data-testid': 'eval-result-inputs' },
        h(
          'label',
          { className: 'po-evalfield' },
          h('span', null, t('evalTestInputLabel')),
          h('textarea', {
            'data-testid': 'eval-test-input',
            value: testInput,
            rows: 3,
            placeholder: t('evalTestInputPlaceholder'),
            onChange: (event: ChangeEvent<HTMLTextAreaElement>) => onTestInputChange(event.currentTarget.value),
          }),
        ),
        h(
          'label',
          { className: 'po-evalfield' },
          h('span', null, t('evalModelOutputLabel')),
          h('textarea', {
            'data-testid': 'eval-model-output',
            value: modelOutput,
            rows: 4,
            placeholder: t('evalModelOutputPlaceholder'),
            onChange: (event: ChangeEvent<HTMLTextAreaElement>) => onModelOutputChange(event.currentTarget.value),
          }),
        ),
      ),
    )
  }

  children.push(
    h(
      'div',
      { key: 'evalactions', className: 'po-evalactions', 'data-testid': 'eval-actions' },
      evaluating
        ? h(Button, { variant: 'danger', onClick: onStop, testId: 'eval-stop' }, t('evalStop'))
        : h(
            Button,
            {
              variant: evaluation ? 'default' : 'primary',
              onClick: onRun,
              disabled: target.text.trim().length === 0 || precheck.overLimit,
              testId: 'eval-run',
            },
            evaluation ? t('evalReRun') : t('runEvaluation'),
          ),
      h(
        'span',
        { className: 'po-evalnote' },
        t('evalTargetHint', {
          ref: refLabel(t, target, null, null),
          count: target.text.length.toLocaleString('en-US'),
        }),
      ),
    ),
  )

  if (stale) {
    children.push(
      h(
        Banner,
        { key: 'stale', tone: 'warn', role: 'status', className: 'po-evalbanner', testId: 'eval-stale-banner' },
        h('span', null, t('evalStaleBanner')),
        ' ',
        h(
          'button',
          {
            type: 'button',
            className: 'po-linkbtn',
            'data-testid': 'eval-stale-rerun',
            onClick: onRun,
            disabled: evaluating,
          },
          t('evalReRun'),
        ),
      ),
    )
  }

  if (partial && evaluation) {
    const failed = evaluation.failedItems ?? []
    const items = formatPartialItems(t, language, failed)
    children.push(
      h(
        'div',
        { key: 'partial' },
        h(
          Banner,
          {
            tone: 'warn',
            role: 'status',
            className: 'po-evalbanner',
            testId: 'eval-partial-banner',
          },
          h('span', null, t('evalPartialBanner', { count: failed.length, items })),
          ' ',
          h(
            'button',
            {
              type: 'button',
              className: 'po-linkbtn',
              'data-testid': 'eval-partial-retry',
              onClick: onRetryCompare,
              disabled: evaluating,
            },
            t('evalRetryCompare'),
          ),
        ),
      ),
    )
  } else if (degraded && evaluation) {
    children.push(
      h(
        Banner,
        {
          key: 'degraded',
          tone: 'warn',
          role: 'status',
          className: 'po-evalbanner',
          testId: 'eval-degraded-banner',
        },
        h(
          'span',
          null,
          t('evalDegradedBanner', {
            level: evaluation.diagnostic?.failedLevel ?? 1,
            code: evaluation.diagnostic?.errorCode ?? 'UNKNOWN',
          }),
        ),
        ' ',
        h(
          'button',
          {
            type: 'button',
            className: 'po-linkbtn',
            'data-testid': 'eval-degraded-retry',
            onClick: recordMode === 'compare' ? onRetryCompare : onRun,
            disabled: evaluating,
          },
          recordMode === 'compare' ? t('evalRetryCompare') : t('retry'),
        ),
      ),
    )
  }

  if (error) {
    children.push(h(Banner, { key: 'error', tone: 'error', role: 'alert', testId: 'eval-error-banner' }, error))
  }

  if (evaluating) {
    children.push(
      h(
        'div',
        { key: 'eval-running', className: 'po-runhead' },
        h('span', { className: 'po-spinner', 'aria-hidden': true }),
        h('strong', null, t('evalRunning')),
        h('span', { className: 'po-grow' }),
        h('span', { className: 'po-runelapsed' }, t('durationValue', { seconds: (elapsedMs / 1000).toFixed(1) })),
      ),
      h('div', { key: 'eval-progress', className: 'po-progressbar', role: 'progressbar' }, h('i')),
    )
  }

  if (!evaluation && !evaluating) {
    children.push(
      h(
        'div',
        { key: 'eval-empty', className: 'po-evalempty', 'data-testid': 'eval-empty' },
        h('p', { className: 'po-evalemptytitle' }, t('evalEmptyTitle')),
        h('p', { className: 'po-evalemptysub' }, t('evalEmptySub')),
      ),
    )
  }

  if (evaluation) {
    const ringStyle =
      score !== null
        ? {
            background: `conic-gradient(var(--dsw-alias-state-success-primary) 0 ${score}%, var(--dsw-alias-border-l2) ${score}% 100%)`,
          }
        : undefined
    children.push(
      h(
        'div',
        { key: 'scorecard', className: 'po-scorecard', 'data-testid': 'eval-scorecard' },
        h(
          'div',
          { className: score === null ? 'po-score-ring po-is-partial' : 'po-score-ring', style: ringStyle },
          h('span', null, score === null ? '—' : score, h('small', null, '/100')),
        ),
        h(
          'div',
          null,
          h(
            'div',
            { className: 'po-scorelabel' },
            score === null ? t(partial ? 'evalScoreLabelPartial' : 'evalScoreLabelUnavailable') : t('evalScoreLabel'),
          ),
          h(
            'div',
            { className: 'po-scorestatus' },
            score === null ? t(partial ? 'evalStatusPartial' : 'evalStatusDegraded') : t('evalStatusComplete'),
            ' ',
            h(
              Badge,
              { tone: score === null ? 'warn' : 'ok' },
              partial ? t('evalBadgePartial') : score === null ? t('evalBadgeDegraded') : t('evalBadgeComplete'),
            ),
            ' ',
            h(Badge, { tone: 'ghost' }, judgeName),
            compareLevelBadge,
          ),
          h(
            'div',
            { className: 'po-scoremeta' },
            t('evalScoreMeta', {
              template:
                recordMode === 'prompt-only'
                  ? t('evalModePromptOnly')
                  : recordMode === 'compare'
                    ? t('evalCompareResultTitle')
                    : t('evalModeResult'),
              duration: ((evaluation.durationMs ?? 0) / 1000).toFixed(2),
            }),
          ),
        ),
      ),
    )

    if (recordMode === 'compare') {
      const compareBlocks: ReactNode[] = []
      const verdict = evaluation.verdict
      if (verdict) {
        compareBlocks.push(
          h(CompareVerdictCard, {
            key: 'verdict',
            t,
            verdict,
            level: evaluation.level ?? 'standard',
            prefix: 'eval',
          }),
        )
      }
      const pairwise = evaluation.pairwise ?? []
      if (pairwise.length > 0) {
        compareBlocks.push(
          h(
            'div',
            { key: 'pairwise', className: 'po-pairwise', 'data-testid': 'eval-pairwise' },
            h('div', { className: 'po-pphead' }, t('evalPairwiseTitle', { count: pairwise.length })),
            h(
              'ul',
              { className: 'po-advicelist' },
              pairwise.map((record) =>
                h(
                  'li',
                  { key: record.order },
                  h(
                    'strong',
                    null,
                    t('evalPairwiseItem', {
                      order: record.order === 'ab' ? 'AB' : 'BA',
                      winner: t(COMPARE_WINNER_KEYS[record.winner]),
                    }),
                  ),
                  record.rationale ? h('p', { className: 'po-evidencerationale' }, record.rationale) : null,
                ),
              ),
            ),
          ),
        )
      }
      const staticCheckLines = evaluation.staticChecks ?? []
      if (staticCheckLines.length > 0) {
        compareBlocks.push(
          h(
            Collapsible,
            {
              key: 'static-checks',
              className: 'po-evalstaticchecks',
              summary: t('evalStaticChecksTitle'),
              meta: t('evalStaticChecksMeta', { count: staticCheckLines.length }),
              defaultOpen: true,
            },
            h(
              'ul',
              { className: 'po-advicelist' },
              staticCheckLines.map((line, index) => h('li', { key: index }, line)),
            ),
          ),
        )
      }
      if (evaluation.inflation) {
        const { originalChars, currentChars, ratio, penalty } = evaluation.inflation
        compareBlocks.push(
          h(
            'p',
            { key: 'inflation', className: 'po-evalnote', 'data-testid': 'eval-inflation' },
            t('evalInflationNote', {
              original: originalChars.toLocaleString('en-US'),
              current: currentChars.toLocaleString('en-US'),
              ratio: ratio.toFixed(2),
              penalty,
            }),
          ),
        )
      }
      if (compareBlocks.length > 0) {
        children.push(
          h(
            'div',
            { key: 'compare-report', className: 'po-compare-report', 'data-testid': 'eval-compare-report' },
            compareBlocks,
          ),
        )
      }
    }

    const dimRows = dimensionDefs.map((def) => {
      const dim = dimMap.get(def.id)
      const dimLevel = typeof dim?.level === 'number' ? dim.level : null
      const pending = dimLevel === null
      return h(
        'div',
        {
          key: def.id,
          className: pending ? 'po-dimrow po-is-pending' : 'po-dimrow',
          title: dim ? `${dim.quote}\n${dim.rationale}` : undefined,
        },
        h('span', { className: 'po-dimname' }, rubricDimName(language, recordMode, def.id)),
        h('div', { className: 'po-dimbar' }, h('i', { style: { width: pending ? '0%' : `${(dimLevel / 5) * 100}%` } })),
        h('span', { className: 'po-dimval' }, pending ? t('evalPending') : `${dimLevel}/5`),
      )
    })
    children.push(h('div', { key: 'dims', className: 'po-dims', 'data-testid': 'eval-dims' }, dimRows))

    if (dimensions.length > 0) {
      children.push(
        h(
          Collapsible,
          {
            key: 'evidence',
            className: 'po-evalevidence',
            summary: t('evalEvidenceTitle'),
            meta: t('evalEvidenceMeta', { count: dimensions.length }),
          },
          h(
            'ol',
            { className: 'po-evidencelist' },
            dimensionDefs.map((def) => {
              const dim = dimMap.get(def.id)
              if (!dim) return null
              return h(
                'li',
                { key: def.id },
                h('strong', null, `${rubricDimName(language, recordMode, def.id)} · ${dim.level ?? '—'}/5`),
                h('blockquote', { className: 'po-evidencequote' }, dim.quote),
                h('p', { className: 'po-evidencerationale' }, dim.rationale),
              )
            }),
          ),
        ),
      )
    }

    children.push(
      h(
        'div',
        { key: 'advice', className: 'po-advice', 'data-testid': 'eval-advice' },
        h('div', { className: 'po-advicehead' }, t('evalAdviceHead', { count: advice.length })),
        advice.length > 0
          ? h(
              'ol',
              { className: 'po-advicelist' },
              advice.map((item, index) => h('li', { key: index }, item)),
            )
          : h('p', { className: 'po-adviceempty' }, t('evalAdviceEmpty')),
      ),
    )

    // 对比实测报告：按 Q1 不提供「基于评估结果定向重写」，改为把实测缺陷一键带入迭代反馈。
    if (recordMode === 'compare' && advice.length > 0 && onBringDefect) {
      children.push(
        h(CompareDefectsSection, {
          key: 'compare-defects',
          t,
          prefix: 'eval',
          defects: advice,
          defectActions: {
            hasChain,
            atCap,
            busy,
            onBringDefect,
            onBringDefectToFocus,
          },
        }),
      )
    }

    if (degraded) {
      children.push(
        h(
          'p',
          { key: 'patch-partial', className: 'po-setnote', 'data-testid': 'eval-patch-partial' },
          t('evalPartialNote'),
        ),
      )
    } else {
      const selectedIds = selectedPatchIds
      const handleRewrite = (): void => {
        if (atCap || busy) return
        onRewrite({
          evaluationId: evaluation.id,
          mode: recordMode,
          score,
          dimensions: dimensions.map((dim) => ({ id: dim.id, level: dim.level ?? null, rationale: dim.rationale })),
          advice,
          staticChecks: [...precheckLines(precheck), ...constraintMissingLines(constraintMissing)],
        })
      }
      if (patchPlan.length > 0) {
        children.push(
          h(PatchPlanSection, {
            key: 'patch-plan-section',
            t,
            language,
            patchPlan,
            selectedIds,
            previewOpen: currentSelection.previewOpen,
            atCap,
            busy,
            targetText,
            targetVersionId,
            targetRefLabel: refLabel(t, target, null, null),
            nextVersionNumber,
            onTogglePreview: () => updateSelection({ previewOpen: !currentSelection.previewOpen }),
            onTogglePatch: togglePatch,
            onApplyPatches,
            onNotify,
          }),
        )
      }
      if (recordMode !== 'compare') {
        children.push(
          h(
            'div',
            { key: 'rewrite-action', className: 'po-rewritebar' },
            h(
              Button,
              {
                variant: 'default',
                onClick: handleRewrite,
                disabled: atCap || busy,
                testId: 'eval-rewrite',
              },
              t('evalRewriteBtn'),
            ),
          ),
        )
      }
    }

    if (degraded && evaluation.rawOutput) {
      children.push(
        h(
          Collapsible,
          {
            key: 'raw-output',
            className: 'po-evalraw',
            summary: t('evalRawOutputTitle'),
            meta: t('evalRawOutputMeta', { count: evaluation.rawOutput.length.toLocaleString('en-US') }),
          },
          h('pre', { className: 'po-evalrawpre' }, evaluation.rawOutput),
        ),
      )
    }

    if (degraded && evaluation.diagnostic) {
      children.push(
        h(
          'div',
          { key: 'diag-actions', className: 'po-evaldiagactions' },
          h(
            Button,
            { variant: 'default', size: 'xs', testId: 'eval-copy-diagnostic', onClick: copyDiagnostic },
            t('evalCopyDiagnostic'),
          ),
        ),
      )
    }

    const footMeta: string[] = []
    if (typeof evaluation.durationMs === 'number') {
      footMeta.push(t('durationValue', { seconds: (evaluation.durationMs / 1000).toFixed(1) }))
    }
    if (evaluation.usage && typeof evaluation.usage.totalTokens === 'number') {
      footMeta.push(t('tokensValue', { count: evaluation.usage.totalTokens }))
    }
    if (evaluation.level === 'strict') footMeta.push(t('evalLevelMult'))
    const footLeft =
      t('evalFootLeft', {
        template:
          recordMode === 'prompt-only'
            ? t('evalModePromptOnly')
            : recordMode === 'compare'
              ? t('evalCompareResultTitle')
              : t('evalModeResult'),
        judge: judgeName,
      }) + (footMeta.length > 0 ? ` · ${footMeta.join(' · ')}` : '')
    const footRight = stale
      ? t('evalFootStale', {
          ref: refLabel(t, target, evaluation, evaluationTarget),
          time: formatTime(evaluation.createdAt),
        })
      : t('evalFootRight', {
          ref: refLabel(t, target, evaluation, evaluationTarget),
          time: formatTime(evaluation.createdAt),
        })
    children.push(
      h(PrecheckRow, { key: 'precheck', t, precheck, className: 'po-precheck-eval', testId: 'eval-precheck' }),
    )
    children.push(
      h(
        'div',
        { key: 'evalfoot', className: 'po-panefoot', 'data-testid': 'eval-footer' },
        h('span', null, footLeft),
        h('span', null, footRight),
      ),
    )
  } else {
    children.push(
      h(PrecheckRow, { key: 'precheck', t, precheck, className: 'po-precheck-eval', testId: 'eval-precheck' }),
    )
  }

  return h('div', { className: 'po-pane po-evalpane', 'data-testid': 'eval-pane' }, children)
}
