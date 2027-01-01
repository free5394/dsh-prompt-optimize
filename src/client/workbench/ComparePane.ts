import { createElement as h, type ReactNode } from 'react'
import type { CatalogModel, CompareSideSelection } from '../../shared/contract.ts'
import type { CompareVerdict, EvaluationLevel, EvaluationRecord } from '../../shared/evaluation.ts'
import type { VersionNode } from '../../core/state/versions.ts'
import { VARIABLE_PATTERN } from '../../core/static/precheck.ts'
import { decodeModelKey, encodeModelKey } from '../../shared/model-key.ts'
import type { Translate } from '../locales.ts'
import { Banner, Button, Collapsible, SegmentedControl } from '../primitives/index.ts'
import { CompareDefectsSection, CompareVerdictCard, formatPartialItems } from './CompareSummaryBlocks.ts'
import type { CompareRunState } from './useEvaluation.ts'
import { ChainLimitBanner } from './VersionChainBar.ts'

export type ComparePaneProps = {
  t: Translate
  language: 'zh' | 'en'
  level: EvaluationLevel
  onLevelChange: (level: EvaluationLevel) => void
  models: readonly CatalogModel[]
  mainSelection: { provider: string; model: string; reasoningEffort: string | null }
  readonly: boolean
  chainAtCap: boolean
  /** 链尾版本：上限横幅里的复制新链入口目标。 */
  capCopyVersion?: Pick<VersionNode, 'id' | 'version'>
  /** 以指定版本复制新链。 */
  onCopyChain?: (versionId: string) => void
  nextVersionNumber: number
  /** 当前查看的真实版本标签：有链时为当前节点 vN，无链时为「原文」。 */
  currentRefLabel: string
  testInput: string
  onTestInputChange: (value: string) => void
  rightOverride: boolean
  onRightOverrideChange: (value: boolean) => void
  rightSelection: CompareSideSelection
  onRightSelectionChange: (selection: CompareSideSelection) => void
  testSelection: CompareSideSelection
  onTestSelectionChange: (selection: CompareSideSelection) => void
  originalPrompt: string
  currentPrompt: string
  variableDefaults: Readonly<Record<string, string>>
  compareVariables: Readonly<Record<string, string>>
  onCompareVariableChange: (name: string, value: string) => void
  compare: CompareRunState
  error: string | null
  evaluation: EvaluationRecord | null
  onRun: () => void
  onStop: () => void
  onSend: () => void
  onBringDefect: (text: string) => void
  /** 有版本链时附加的「带入聚焦说明」动作。 */
  onBringDefectToFocus?: (text: string) => void
  /** 是否存在版本链：决定缺陷默认回流到定向迭代还是聚焦说明。 */
  hasChain?: boolean
  /** 严格档局部降级后重试失败子项。 */
  onRetryCompare?: () => void
}

/** 提取双栏提示词中出现的 {{变量}} 名（保持首次出现顺序）。 */
function extractVariableNames(...prompts: string[]): string[] {
  const names: string[] = []
  const pattern = new RegExp(VARIABLE_PATTERN.source, 'g')
  for (const prompt of prompts) {
    for (const match of prompt.matchAll(pattern)) {
      const name = match[1]
      if (name && !names.includes(name)) names.push(name)
    }
  }
  return names
}

function ttftLabel(ttftMs: number | null): string {
  return ttftMs === null ? '—' : `${(ttftMs / 1000).toFixed(2)}s`
}

function sideLabel(stats: CompareRunState['stats']['original']): string {
  const seconds = (stats.durationMs / 1000).toFixed(1)
  const tokens = stats.usage ? `${stats.usage.totalTokens.toLocaleString('en-US')}` : '—'
  return `${seconds}s · ${tokens}`
}

/** 勾选右列覆写且尚未选模型时，默认取右列可选模型的第一项。 */
export function defaultRightSelection(rightOptions: readonly CatalogModel[]): CompareSideSelection | null {
  const first = rightOptions[0]
  if (!first) return null
  return {
    provider: first.provider,
    model: first.model,
    reasoningEffort: first.reasoning?.defaultEffort ?? null,
  }
}

function partialNotice(t: Translate, language: 'zh' | 'en', evaluation: EvaluationRecord | null): string | null {
  if (evaluation?.mode !== 'compare' || evaluation.status !== 'partial') return null
  const failed = evaluation.failedItems ?? []
  return t('evalPartialBannerCompare', {
    count: failed.length,
    items: formatPartialItems(t, language, failed),
  })
}

/** Tab 3：同输入双栏实测 + compare 评估报告（对齐冻结原型 compare / compare-override / evaluate-partial）。 */
export function ComparePane(props: ComparePaneProps): ReactNode {
  const { t, models, mainSelection, compare, evaluation } = props
  const running = compare.phase === 'running'
  const ran =
    compare.phase === 'done' ||
    compare.phase === 'stopped' ||
    compare.output.original.length > 0 ||
    compare.output.current.length > 0
  const hasBothOutputs = compare.output.original.trim().length > 0 && compare.output.current.trim().length > 0
  const verdict: CompareVerdict | null =
    evaluation?.mode === 'compare' && evaluation.verdict ? evaluation.verdict : null
  const partial = partialNotice(t, props.language, evaluation)
  const testModelKey =
    props.testSelection.provider && props.testSelection.model
      ? encodeModelKey(props.testSelection.provider, props.testSelection.model)
      : ''
  const leftModelKey = testModelKey || encodeModelKey(mainSelection.provider, mainSelection.model)
  const rightOptions = models.filter((model) => encodeModelKey(model.provider, model.model) !== leftModelKey)

  const children: ReactNode[] = []

  if (props.readonly) {
    children.push(
      h(
        'div',
        { key: 'cmp-empty-hist', className: 'po-evalempty', 'data-testid': 'cmp-empty' },
        h('p', { className: 'po-evalemptytitle' }, t('evalCompareEmptyTitle')),
        h('p', { className: 'po-evalemptysub' }, t('evalCompareEmptySub')),
      ),
    )
    return h('div', { className: 'po-pane po-evalpane', 'data-testid': 'compare-pane' }, children)
  }

  // 已达单链上限时与结果页同源提示，提供复制新链入口。
  if (props.chainAtCap) {
    const copyTarget = props.capCopyVersion
    children.push(
      h(ChainLimitBanner, {
        key: 'cmp-chainlimit',
        t,
        copyLabel: copyTarget ? t('copyChain', { version: `v${copyTarget.version}` }) : undefined,
        onCopy: copyTarget && props.onCopyChain ? () => props.onCopyChain?.(copyTarget.id) : undefined,
      }),
    )
  }

  // 顶部控制条：测试模型、右列覆写、档位、说明。
  children.push(
    h(
      'div',
      { key: 'cmpbar', className: 'po-cmpbar', 'data-testid': 'cmp-bar' },
      h('span', { className: 'po-evalfieldlabel' }, t('evalTestModel')),
      h(
        'select',
        {
          className: 'po-evalselect',
          'data-testid': 'cmp-test-model',
          'aria-label': t('evalTestModel'),
          value: testModelKey,
          onChange: (event: { target: { value: string } }) => {
            const decoded = decodeModelKey(event.target.value)
            const nextLeftKey = decoded
              ? encodeModelKey(decoded.provider, decoded.model)
              : encodeModelKey(mainSelection.provider, mainSelection.model)
            if (!decoded) {
              props.onTestSelectionChange({})
            } else {
              const picked = models.find((item) => item.provider === decoded.provider && item.model === decoded.model)
              props.onTestSelectionChange({
                provider: decoded.provider,
                model: decoded.model,
                reasoningEffort: picked?.reasoning?.defaultEffort ?? null,
              })
            }
            // 左列切到与右列覆写相同的模型时清空右列，避免下拉显示「同主模型」但实际仍传旧模型。
            if (
              props.rightSelection.provider &&
              props.rightSelection.model &&
              encodeModelKey(props.rightSelection.provider, props.rightSelection.model) === nextLeftKey
            ) {
              props.onRightSelectionChange({})
            }
          },
        },
        h('option', { value: '' }, t('evalInheritMain')),
        models.map((model) =>
          h(
            'option',
            { key: encodeModelKey(model.provider, model.model), value: encodeModelKey(model.provider, model.model) },
            model.name,
          ),
        ),
      ),
      h(
        'label',
        { className: 'po-cmptoggle' },
        h('input', {
          type: 'checkbox',
          checked: props.rightOverride,
          'data-testid': 'cmp-override-toggle',
          onChange: (event: { target: { checked: boolean } }) => {
            const checked = event.target.checked
            props.onRightOverrideChange(checked)
            if (checked && !(props.rightSelection.provider && props.rightSelection.model) && rightOptions[0]) {
              const selection = defaultRightSelection(rightOptions)
              if (selection) props.onRightSelectionChange(selection)
            }
          },
        }),
        t('evalOverrideRight'),
      ),
      h(
        'select',
        {
          className: 'po-evalselect',
          disabled: !props.rightOverride,
          'data-testid': 'cmp-right-model',
          'aria-label': t('evalRightModelAria'),
          value:
            props.rightOverride && props.rightSelection.provider && props.rightSelection.model
              ? encodeModelKey(props.rightSelection.provider, props.rightSelection.model)
              : '',
          onChange: (event: { target: { value: string } }) => {
            const decoded = decodeModelKey(event.target.value)
            if (!decoded) {
              props.onRightSelectionChange({})
              return
            }
            const picked = models.find((item) => item.provider === decoded.provider && item.model === decoded.model)
            props.onRightSelectionChange({
              provider: decoded.provider,
              model: decoded.model,
              reasoningEffort: picked?.reasoning?.defaultEffort ?? null,
            })
          },
        },
        h('option', { value: '' }, t('evalSameModel')),
        rightOptions.map((model) =>
          h(
            'option',
            { key: encodeModelKey(model.provider, model.model), value: encodeModelKey(model.provider, model.model) },
            model.name,
          ),
        ),
      ),
      h(SegmentedControl<EvaluationLevel>, {
        label: t('evalLevelAria'),
        value: props.level,
        testId: 'cmp-level',
        options: [
          { value: 'standard', label: t('evalLevelStandard') },
          {
            value: 'strict',
            label: h(
              'span',
              null,
              t('evalLevelStrict'),
              props.level === 'strict' ? h('span', { className: 'po-mult' }, t('evalLevelMult')) : null,
            ),
          },
        ],
        onChange: props.onLevelChange,
      }),
      h('span', { className: 'po-evalnote' }, t('evalCompareNote')),
    ),
  )

  // 同输入测试样本。
  children.push(
    h(
      'div',
      { key: 'cmpinput', className: 'po-cmpinput' },
      h('label', { className: 'po-evalfieldlabel', htmlFor: 'cmp-input' }, t('evalCompareSample')),
      h('textarea', {
        id: 'cmp-input',
        className: 'po-cmptextarea',
        'data-testid': 'cmp-input',
        'aria-label': t('evalCompareAria'),
        placeholder: t('evalComparePlaceholder'),
        value: props.testInput,
        rows: 3,
        onChange: (event: { target: { value: string } }) => props.onTestInputChange(event.target.value),
      }),
    ),
  )

  // 提示词中的模板变量：默认值来自左栏模板与已填变量，可在此按本次对比单独调整。
  const variableNames = extractVariableNames(props.originalPrompt, props.currentPrompt)
  if (variableNames.length > 0) {
    children.push(
      h(
        Collapsible,
        {
          key: 'cmpvars',
          summary: t('evalCompareVarsTitle'),
          meta: t('evalCompareVarsMeta', { count: variableNames.length }),
          className: 'po-fold po-cmpvars',
        },
        variableNames.map((name) =>
          h(
            'label',
            { key: name, className: 'po-mini-field' },
            h('span', null, `{{${name}}}`),
            h('input', {
              type: 'text',
              className: 'po-mini-input',
              'data-testid': `cmp-var-${name}`,
              value: props.compareVariables[name] ?? props.variableDefaults[name] ?? '',
              onChange: (event: { target: { value: string } }) =>
                props.onCompareVariableChange(name, event.target.value),
            }),
          ),
        ),
      ),
    )
  }

  // 双栏输出。
  const card = (side: 'original' | 'current'): ReactNode => {
    const winner = verdict?.winner === side
    const tag = side === 'original' ? t('evalCompareOrigTag') : props.currentRefLabel || t('versionOriginal')
    return h(
      'article',
      {
        key: `cmp-card-${side}`,
        className: winner ? 'po-cmpcard po-is-win' : 'po-cmpcard',
        'data-testid': `cmp-card-${side}`,
      },
      h(
        'h3',
        { className: 'po-cmpcardhead' },
        side === 'original' ? t('evalCompareOrigTitle') : t('evalCompareCurTitle'),
        h('span', { className: 'po-cmptag' }, winner ? `${tag} ✓` : tag),
      ),
      h(
        'p',
        { className: 'po-cmpcardbody' },
        compare.output[side].length > 0
          ? compare.output[side]
          : h('span', { className: 'po-cmpplaceholder' }, t('evalCompareOutputIdle')),
      ),
    )
  }

  children.push(
    h('div', { key: 'cmpgrid', className: 'po-cmpgrid', 'data-testid': 'cmp-grid' }, card('original'), card('current')),
  )

  // 操作行。
  children.push(
    h(
      'div',
      { key: 'cmpacts', className: 'po-cmpacts' },
      running
        ? h(Button, { variant: 'danger', testId: 'cmp-stop', onClick: props.onStop }, t('evalStopCompare'))
        : h(
            Button,
            {
              variant: 'primary',
              testId: 'cmp-run',
              disabled: props.testInput.trim().length === 0,
              onClick: props.onRun,
            },
            t('evalRunCompare'),
          ),
      h(
        Button,
        {
          variant: 'default',
          testId: 'cmp-send',
          disabled: running || !ran || !hasBothOutputs,
          onClick: props.onSend,
        },
        props.level === 'strict' ? t('evalSendCompareStrict') : t('evalSendCompareStd'),
      ),
    ),
  )

  if (props.error) {
    children.push(
      h('div', { key: 'cmp-error' }, h(Banner, { tone: 'error', role: 'alert', testId: 'cmp-error' }, props.error)),
    )
  }

  if (partial) {
    children.push(
      h(
        'div',
        { key: 'cmp-partial' },
        h(
          Banner,
          { tone: 'warn', role: 'status', testId: 'cmp-partial' },
          h('span', null, partial),
          props.onRetryCompare
            ? h(
                Button,
                {
                  variant: 'default',
                  size: 'xs',
                  testId: 'cmp-retry',
                  disabled: running,
                  onClick: props.onRetryCompare,
                },
                t('evalRetryCompare'),
              )
            : null,
        ),
      ),
    )
  }

  if (verdict) {
    children.push(
      h(CompareVerdictCard, {
        key: 'cmp-verdict',
        t,
        verdict,
        level: evaluation?.level ?? 'standard',
        prefix: 'cmp',
      }),
    )
  }

  // 实测缺陷：以评估建议作为可带入迭代的缺陷条目。
  const defects = evaluation?.mode === 'compare' ? (evaluation.advice ?? []) : []
  if (defects.length > 0) {
    children.push(
      h(CompareDefectsSection, {
        key: 'cmp-defects',
        t,
        prefix: 'cmp',
        defects,
        defectActions: {
          hasChain: props.hasChain,
          atCap: props.chainAtCap,
          busy: running,
          onBringDefect: props.onBringDefect,
          onBringDefectToFocus: props.onBringDefectToFocus,
        },
      }),
    )
  }

  // 页脚：并排展示两侧耗时与 Token，严格档旁注 3× Judge，覆写时标出右列模型。
  const rightModel =
    props.rightSelection.provider && props.rightSelection.model
      ? (models.find(
          (model) => model.provider === props.rightSelection.provider && model.model === props.rightSelection.model,
        )?.name ?? props.rightSelection.model)
      : t('evalSameModel')
  children.push(
    h(
      'div',
      { key: 'cmpfoot', className: 'po-panefoot', 'data-testid': 'cmp-footer' },
      h(
        'span',
        null,
        ran
          ? t(evaluation?.mode === 'compare' ? 'evalCmpFootRan' : 'evalCmpFootRanEstimate', {
              left: sideLabel(compare.stats.original),
              right: sideLabel(compare.stats.current),
              judge: props.level === 'strict' ? t('evalJudgeStrict') : t('evalJudgeStandard'),
            })
          : t('evalCmpFootIdle'),
      ),
      h(
        'span',
        null,
        compare.stats.original.ttftMs !== null || compare.stats.current.ttftMs !== null
          ? t('evalTtft', {
              left: ttftLabel(compare.stats.original.ttftMs),
              right: ttftLabel(compare.stats.current.ttftMs),
            })
          : '',
      ),
      props.rightOverride ? h('span', null, t('evalRightModelPrefix') + rightModel) : null,
    ),
  )

  return h('div', { className: 'po-pane po-evalpane', 'data-testid': 'compare-pane' }, children)
}
