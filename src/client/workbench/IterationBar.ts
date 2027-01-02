import { createElement as h, Fragment, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react'
import { INPUT_LIMITS, MAX_CHAIN_VERSIONS } from '../../shared/contract.ts'
import {
  currentEffectiveText,
  isIterationFeedbackOverLimit,
  isRunning,
  type WorkbenchState,
} from '../../core/state/workbench.ts'
import type { Translate } from '../locales.ts'
import { Button } from '../primitives/index.ts'
import { TemplateDropdown } from './TemplateDropdown.ts'
import type { TemplateMeta } from '../../shared/template-meta.ts'

export type IterationBarProps = {
  t: Translate
  language: 'zh' | 'en'
  state: WorkbenchState
  atCap: boolean
  /** 当前查看的是「原文」：保留输入区与操作行布局，但禁用输入与「继续优化」。 */
  viewingOriginal: boolean
  /** 当前处于历史只读快照态：禁用输入与「继续优化」。 */
  readonlySnapshot?: boolean
  canIterate: boolean
  templates: readonly TemplateMeta[]
  selectedTemplateId: string
  selectedTemplateMeta: TemplateMeta | undefined
  onIterationFeedbackChange: (feedback: string) => void
  onSelectTemplate: (templateId: string) => void
  onIterate: () => void
  onEvaluate: () => void
  onRefill?: () => void
  refillDisabled?: boolean
  refillDisabledHint?: string
}

/** 定向迭代输入与操作行：独占整行输入，按钮在下方；查看原文时保留布局并禁用。 */
export function IterationBar({
  t,
  language,
  state,
  atCap,
  viewingOriginal,
  readonlySnapshot = false,
  canIterate,
  templates,
  selectedTemplateId,
  selectedTemplateMeta,
  onIterationFeedbackChange,
  onSelectTemplate,
  onIterate,
  onEvaluate,
  onRefill,
  refillDisabled = false,
  refillDisabledHint,
}: IterationBarProps): ReactNode {
  const feedbackOver = isIterationFeedbackOverLimit(state)
  const evaluateDisabled = isRunning(state) || currentEffectiveText(state).trim().length === 0
  const locked = viewingOriginal || atCap || readonlySnapshot
  const placeholder = readonlySnapshot
    ? t('iterateReadonlyPlaceholder')
    : viewingOriginal
      ? t('iterateOriginalPlaceholder')
      : atCap
        ? t('iterateCapPlaceholder', { max: MAX_CHAIN_VERSIONS })
        : t('iteratePlaceholder')
  const disabledReason = readonlySnapshot
    ? t('iterateReadonlyPlaceholder')
    : viewingOriginal
      ? t('iterateDisabledHint')
      : atCap
        ? t('capTitle', { max: MAX_CHAIN_VERSIONS })
        : t('iterateDisabledHint')

  return h(
    Fragment,
    null,
    // 迭代模板选择器：与原型一致，位于迭代输入框上方，运行中/查看原文时禁用。
    h(
      'div',
      { key: 'iter-tplrow', className: 'po-iter-tplrow' },
      h(TemplateDropdown, {
        t,
        language,
        mode: state.mode,
        templates,
        selectedId: selectedTemplateId,
        selectedMeta: selectedTemplateMeta,
        label: t('iterationTemplateLabel'),
        ariaLabel: t('iterationTemplateAria'),
        disabled: locked,
        onSelect: onSelectTemplate,
      }),
    ),
    h(
      'div',
      { key: 'iterate', className: 'po-iterline' },
      h('input', {
        type: 'text',
        className: 'po-iterinput',
        value: state.iterationFeedback,
        placeholder,
        'aria-label': t('iterateAria'),
        'aria-invalid': feedbackOver ? true : undefined,
        disabled: locked,
        onChange: (event: ChangeEvent<HTMLInputElement>) => onIterationFeedbackChange(event.currentTarget.value),
        onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && canIterate) {
            event.preventDefault()
            onIterate()
          }
        },
      }),
    ),
    feedbackOver
      ? h(
          'span',
          { key: 'iterhint', className: 'po-overhint', role: 'alert' },
          t('errorIterationFeedback', { max: INPUT_LIMITS.maxIterationFeedbackChars }),
        )
      : null,
    // 操作行：继续优化（默认按钮）+ 发起评估。
    h(
      'div',
      { key: 'actions', className: 'po-result-actions' },
      h(
        Button,
        {
          key: 'iterate-btn',
          disabled: !canIterate,
          title: !canIterate ? disabledReason : undefined,
          onClick: onIterate,
        },
        t('iterate'),
      ),
      h(
        Button,
        {
          key: 'evaluate',
          disabled: evaluateDisabled,
          title: evaluateDisabled ? t('evalErrorEmpty') : undefined,
          onClick: onEvaluate,
        },
        t('runEvaluation'),
      ),
      h('span', { key: 'sp', className: 'po-sp' }),
      h(
        Button,
        {
          key: 'refill',
          disabled: refillDisabled,
          variant: 'primary',
          title: refillDisabled ? refillDisabledHint : undefined,
          testId: 'result-refill',
          onClick: onRefill,
        },
        t('refillToChat'),
      ),
    ),
  )
}
