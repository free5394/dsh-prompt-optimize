import { createElement as h, useEffect, useState, type ChangeEvent, type ReactNode } from 'react'
import type { CatalogModel } from '../../shared/contract.ts'
import {
  EVALUATION_TEMPLATE_IDS,
  type EvaluationDimensionRecord,
  type EvaluationMode,
  type EvaluationRecord,
} from '../../shared/evaluation.ts'
import { buildDiagnosticSummary, EVALUATION_DIMENSIONS } from '../../core/evaluation/meta.ts'
import type { ResolvedEvaluationTarget } from '../../core/evaluation/target.ts'
import type { StaticCheckResult } from '../../core/static/precheck.ts'
import { copyText } from '../api.ts'
import type { Translate } from '../locales.ts'
import { Badge, Banner, Button, Collapsible, SegmentedControl } from '../primitives/index.ts'
import { PrecheckRow } from './PrecheckRow.ts'
import type { JudgePreference } from './useEvaluation.ts'

export type EvaluationPaneProps = {
  t: Translate
  language: 'zh' | 'en'
  evalMode: EvaluationMode
  onModeChange: (mode: EvaluationMode) => void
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
}: EvaluationPaneProps): ReactNode {
  const [elapsedMs, setElapsedMs] = useState(0)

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
  const score = typeof evaluation?.score === 'number' ? evaluation.score : null
  const dimensions = evaluation?.dimensions ?? []
  const advice = evaluation?.advice ?? []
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

  const children: ReactNode[] = []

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
              variant: 'primary',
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

  if (degraded && evaluation) {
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
            onClick: onRun,
            disabled: evaluating,
          },
          t('retry'),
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
            score === null ? t('evalScoreLabelUnavailable') : t('evalScoreLabel'),
          ),
          h(
            'div',
            { className: 'po-scorestatus' },
            score === null ? t('evalStatusDegraded') : t('evalStatusComplete'),
            ' ',
            h(
              Badge,
              { tone: score === null ? 'warn' : 'ok' },
              score === null ? t('evalBadgeDegraded') : t('evalBadgeComplete'),
            ),
            ' ',
            h(Badge, { tone: 'ghost' }, judgeName),
          ),
          h(
            'div',
            { className: 'po-scoremeta' },
            t('evalScoreMeta', {
              template: recordMode === 'prompt-only' ? t('evalModePromptOnly') : t('evalModeResult'),
              duration: ((evaluation.durationMs ?? 0) / 1000).toFixed(2),
            }),
          ),
        ),
      ),
    )

    const dimRows = dimensionDefs.map((def) => {
      const dim = dimMap.get(def.id)
      const level = typeof dim?.level === 'number' ? dim.level : null
      const pending = level === null
      return h(
        'div',
        {
          key: def.id,
          className: pending ? 'po-dimrow po-is-pending' : 'po-dimrow',
          title: dim ? `${dim.quote}\n${dim.rationale}` : undefined,
        },
        h('span', { className: 'po-dimname' }, rubricDimName(language, recordMode, def.id)),
        h('div', { className: 'po-dimbar' }, h('i', { style: { width: pending ? '0%' : `${(level / 5) * 100}%` } })),
        h('span', { className: 'po-dimval' }, pending ? t('evalPending') : `${level}/5`),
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

    const footLeft = t('evalFootLeft', {
      template: recordMode === 'prompt-only' ? t('evalModePromptOnly') : t('evalModeResult'),
      judge: judgeName,
    })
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
      h(
        'div',
        { key: 'evalfoot', className: 'po-panefoot', 'data-testid': 'eval-footer' },
        h('span', null, footLeft),
        h('span', null, footRight),
      ),
    )
  }

  children.push(
    h(PrecheckRow, { key: 'precheck', t, precheck, className: 'po-precheck-eval', testId: 'eval-precheck' }),
  )

  return h('div', { className: 'po-pane po-evalpane', 'data-testid': 'eval-pane' }, children)
}
