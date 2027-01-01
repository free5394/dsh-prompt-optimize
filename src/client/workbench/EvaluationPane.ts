import { createElement as h, useEffect, useState, type ChangeEvent, type ReactNode } from 'react'
import { MAX_CHAIN_VERSIONS, type CatalogModel } from '../../shared/contract.ts'
import {
  EVALUATION_TEMPLATE_IDS,
  type EvaluationDimensionRecord,
  type EvaluationLevel,
  type EvaluationMode,
  type EvaluationRecord,
  type PatchSuggestion,
  type RewriteEvaluationContext,
} from '../../shared/evaluation.ts'
import { applyPatchPlan, type PatchSkipReason } from '../../core/patch/apply.ts'
import { diffTextByLines } from '../../core/diff/text-diff.ts'
import { buildDiagnosticSummary, EVALUATION_DIMENSIONS } from '../../core/evaluation/meta.ts'
import type { ResolvedEvaluationTarget } from '../../core/evaluation/target.ts'
import type { StaticCheckResult } from '../../core/static/precheck.ts'
import { constraintMissingLines, precheckLines } from '../../core/static/precheck.ts'
import type { ConstraintItem } from '../../core/static/constraint-diff.ts'
import { copyText } from '../api.ts'
import type { MessageKey, Translate } from '../locales.ts'
import { Badge, Banner, Button, Collapsible, SegmentedControl } from '../primitives/index.ts'
import { PrecheckRow } from './PrecheckRow.ts'
import type { JudgePreference } from './useEvaluation.ts'

export type EvaluationPaneProps = {
  t: Translate
  language: 'zh' | 'en'
  evalMode: EvaluationMode
  onModeChange: (mode: EvaluationMode) => void
  level: EvaluationLevel
  onLevelChange: (level: EvaluationLevel) => void
  /** compare 记录局部降级时重试失败项。 */
  onRetryCompare: () => void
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

const SKIP_REASON_KEYS: Record<PatchSkipReason, MessageKey> = {
  oldTextNotFound: 'patchSkipOldTextNotFound',
  occurrenceOutOfRange: 'patchSkipOccurrenceOutOfRange',
  noChange: 'patchSkipNoChange',
  duplicateId: 'patchSkipDuplicateId',
}

type PatchSelection = { evalId: string | null; ids: string[]; previewOpen: boolean }

function patchReasonLabel(t: Translate, reason: PatchSkipReason): string {
  return t(SKIP_REASON_KEYS[reason])
}

function modelKey(provider: string, model: string): string {
  return `${provider}\u0000${model}`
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
  level,
  onLevelChange,
  onRetryCompare,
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
  const selectedModelKey =
    judge.provider && judge.model
      ? modelKey(judge.provider, judge.model)
      : mainSelection.provider && mainSelection.model
        ? modelKey(mainSelection.provider, mainSelection.model)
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
    const [provider, model] = key.split('\u0000')
    if (!provider || !model) return
    onJudgeChange({ override: true, provider, model, reasoningEffort: null })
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
            score === null ? t('evalScoreLabelUnavailable') : t('evalScoreLabel'),
          ),
          h(
            'div',
            { className: 'po-scorestatus' },
            h(
              Badge,
              { tone: score === null ? 'warn' : 'ok' },
              t(score === null ? 'evalBadgeDegraded' : 'evalBadgeComplete'),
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

  if (!readonly) {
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
                      { key: modelKey(item.provider, item.model), value: modelKey(item.provider, item.model) },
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
        h(
          'span',
          { className: 'po-evalnote' },
          evalMode === 'prompt-only' ? t('evalModePromptOnlyNote') : t('evalModeResultNote'),
        ),
      ),
    )
  }

  if (!readonly && evalMode === 'result') {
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

  if (!readonly) {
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
                disabled: target.text.trim().length === 0,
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
  }

  if (stale) {
    children.push(
      h(
        Banner,
        { key: 'stale', tone: 'warn', role: 'status', className: 'po-evalbanner', testId: 'eval-stale-banner' },
        h('span', null, t('evalStaleBanner')),
        readonly
          ? null
          : [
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
            ],
      ),
    )
  }

  if (partial && evaluation) {
    const failed = evaluation.failedItems ?? []
    const items = failed
      .map((item) =>
        t('evalPartialItem', {
          name: t(('compareItem-' + item.item) as Parameters<Translate>[0]),
          code: item.reason,
        }),
      )
      .join(language === 'zh' ? '、' : ', ')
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
          readonly
            ? null
            : [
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
              ],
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
        readonly
          ? null
          : [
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
            ],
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
        const recommendation = t(('evalRecommendation-' + verdict.stopRecommendation) as Parameters<Translate>[0])
        const confidence = t(('evalConfidence-' + verdict.confidence) as Parameters<Translate>[0])
        const tail =
          evaluation.level === 'strict'
            ? t('evalVerdictTailStrict', {
                flip: verdict.conflictSignals.some((signal) => signal.id === 'order-flip')
                  ? t('evalVerdictFlipYes')
                  : t('evalVerdictFlipNo'),
                confidence,
                recommendation,
              })
            : t('evalVerdictTailStd', { confidence, recommendation })
        const verdictClass =
          verdict.winner === 'current' &&
          verdict.conflictSignals.length === 0 &&
          verdict.stopRecommendation !== 'review'
            ? 'po-verdict po-verdict-ok'
            : verdict.conflictSignals.length > 0 || verdict.stopRecommendation === 'review'
              ? 'po-verdict po-verdict-warn'
              : 'po-verdict'
        compareBlocks.push(
          h(
            'div',
            { key: 'verdict', className: verdictClass, 'data-testid': 'eval-compare-verdict' },
            h('strong', null, t(('evalVerdict-' + verdict.winner) as Parameters<Translate>[0])),
            h('span', null, tail),
            h('p', { className: 'po-verdictsummary' }, verdict.summary),
            h(
              'div',
              { className: 'po-verdictsignals' },
              h(
                'span',
                { 'data-testid': 'eval-conflict-count' },
                h(
                  Badge,
                  { tone: verdict.conflictSignals.length > 0 ? 'warn' : 'ghost' },
                  t('evalConflictCount', { count: verdict.conflictSignals.length }),
                ),
              ),
              h(
                'span',
                { 'data-testid': 'eval-stop-count' },
                h(
                  Badge,
                  { tone: verdict.stopSignals.length > 0 ? 'warn' : 'ghost' },
                  t('evalStopCount', { count: verdict.stopSignals.length }),
                ),
              ),
            ),
          ),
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
                      winner: t(('evalVerdict-' + record.winner) as Parameters<Translate>[0]),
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
    if (recordMode === 'compare' && advice.length > 0 && onBringDefect && !readonly) {
      children.push(
        h(
          'div',
          { key: 'compare-defects', className: 'po-defects', 'data-testid': 'eval-compare-defects' },
          h(
            'div',
            { className: 'po-defectshead' },
            t('evalDefectsHead', { count: advice.length }),
            Button({
              variant: 'soft',
              size: 'xs',
              testId: 'eval-bring-all',
              disabled: atCap || busy,
              onClick: () => onBringDefect(advice.join('\n')),
              children: t(hasChain ? 'evalBringAll' : 'evalBringFocusAll'),
            }),
            hasChain && onBringDefectToFocus
              ? Button({
                  variant: 'soft',
                  size: 'xs',
                  testId: 'eval-bring-focus-all',
                  disabled: busy,
                  onClick: () => onBringDefectToFocus(advice.join('\n')),
                  children: t('evalBringFocusAll'),
                })
              : null,
          ),
          h(
            'ul',
            { className: 'po-advicelist' },
            advice.map((defect, index) =>
              h(
                'li',
                { key: `defect-${index}` },
                defect,
                Button({
                  variant: 'ghost',
                  size: 'xs',
                  testId: `eval-bring-defect-${index}`,
                  disabled: atCap || busy,
                  onClick: () => onBringDefect(defect),
                  children: t(hasChain ? 'evalBringOne' : 'evalBringFocusOne'),
                }),
                hasChain && onBringDefectToFocus
                  ? Button({
                      variant: 'ghost',
                      size: 'xs',
                      testId: `eval-bring-focus-${index}`,
                      disabled: busy,
                      onClick: () => onBringDefectToFocus(defect),
                      children: t('evalBringFocusOne'),
                    })
                  : null,
              ),
            ),
          ),
        ),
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
      const result = applyPatchPlan(targetText, patchPlan, selectedIds)
      const targetRef = refLabel(t, target, null, null)
      const previewCaption = atCap
        ? t('evalPatchPreviewCapLimit', { from: targetRef })
        : t('evalPatchPreviewCap', { from: targetRef, target: nextVersionNumber })
      const togglePatch = (id: string, checked: boolean): void => {
        updateSelection({
          ids: checked ? [...selectedIds, id] : selectedIds.filter((item) => item !== id),
        })
      }
      const handleApply = (): void => {
        if (selectedIds.length === 0 || atCap || busy) return
        const applied = applyPatchPlan(targetText, patchPlan, selectedIds)
        if (!applied.changed) {
          onNotify(t('evalPatchAllSkipped'))
          return
        }
        const titles = new Map(patchPlan.map((patch) => [patch.id, patch.title]))
        const open = language === 'zh' ? '（' : ' ('
        const close = language === 'zh' ? '）' : ')'
        const skippedDetail = applied.skipped
          .map(
            (outcome) =>
              `${titles.get(outcome.id) ?? outcome.id}${open}${patchReasonLabel(t, outcome.reason ?? 'oldTextNotFound')}${close}`,
          )
          .join(language === 'zh' ? '、' : ', ')
        const summary = t('evalPatchApplied', {
          applied: applied.applied.length,
          skipped: applied.skipped.length,
        })
        onNotify(skippedDetail ? `${summary}${open}${skippedDetail}${close}` : summary)
        onApplyPatches(
          targetVersionId,
          applied.text,
          applied.applied.map((outcome) => outcome.id),
        )
      }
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
        const preview = !currentSelection.previewOpen
          ? null
          : h(
              'div',
              {
                key: 'patch-preview',
                className: 'po-pppreview',
                'data-testid': 'eval-patch-preview-panel',
              },
              selectedIds.length === 0
                ? h('div', { className: 'po-diffempty' }, t('evalPatchPreviewEmpty'))
                : [
                    h('div', { key: 'cap', className: 'po-ppcap' }, previewCaption),
                    h(
                      'div',
                      { key: 'lines', className: 'po-difflines' },
                      diffTextByLines(targetText, result.text).map((line, index) =>
                        h(
                          'div',
                          { key: index, className: `po-diffline po-diff-${line.type}` },
                          h(
                            'span',
                            { className: 'po-diffsign' },
                            line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' ',
                          ),
                          h(
                            'span',
                            { className: 'po-difftext' },
                            line.segments.map((segment, segIndex) =>
                              segment.type === 'same'
                                ? segment.text
                                : h(
                                    'mark',
                                    {
                                      key: segIndex,
                                      className: segment.type === 'add' ? 'po-diffmark-add' : 'po-diffmark-del',
                                    },
                                    segment.text,
                                  ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
            )
        children.push(
          h(
            'div',
            { key: 'patch-plan', className: 'po-pp', 'data-testid': 'eval-patch-plan' },
            h(
              'div',
              { className: 'po-pphead' },
              h('span', null, t('evalPatchHead', { count: patchPlan.length })),
              h(
                'button',
                {
                  type: 'button',
                  className: 'po-linkbtn po-push',
                  'data-testid': 'eval-patch-preview',
                  'aria-expanded': currentSelection.previewOpen,
                  onClick: () => updateSelection({ previewOpen: !currentSelection.previewOpen }),
                },
                currentSelection.previewOpen ? t('evalPatchPreviewHide') : t('evalPatchPreviewShow'),
              ),
            ),
            patchPlan.map((patch) =>
              h(
                'label',
                { key: patch.id, className: 'po-ppitem', 'data-testid': `eval-patch-item-${patch.id}` },
                h('input', {
                  type: 'checkbox',
                  'data-testid': `eval-patch-${patch.id}`,
                  checked: selectedIds.includes(patch.id),
                  disabled: readonly,
                  onChange: (event: ChangeEvent<HTMLInputElement>) =>
                    togglePatch(patch.id, event.currentTarget.checked),
                }),
                h(
                  'span',
                  { className: 'po-pptext' },
                  h('strong', null, patch.title),
                  patch.description ? h('p', null, patch.description) : null,
                ),
              ),
            ),
            preview,
            readonly
              ? null
              : h(
                  'div',
                  { className: 'po-ppfoot' },
                  h(
                    Button,
                    {
                      variant: 'primary',
                      onClick: handleApply,
                      disabled: selectedIds.length === 0 || atCap || busy,
                      testId: 'eval-patch-apply',
                    },
                    t('evalPatchApply'),
                  ),
                  h(
                    'span',
                    { className: 'po-dim' },
                    atCap
                      ? t('evalPatchCap', { max: MAX_CHAIN_VERSIONS })
                      : t('evalPatchSelected', {
                          selected: selectedIds.length,
                          total: patchPlan.length,
                          target: nextVersionNumber,
                        }),
                  ),
                ),
          ),
        )
      }
      if (recordMode !== 'compare' && !readonly) {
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
