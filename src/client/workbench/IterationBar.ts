import { createElement as h, Fragment, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react'
import { INPUT_LIMITS, MAX_CHAIN_VERSIONS } from '../../shared/contract.ts'
import { isIterationFeedbackOverLimit, type WorkbenchState } from '../../core/state/workbench.ts'
import type { Translate } from '../locales.ts'
import { Button } from '../primitives/index.ts'

export type IterationBarProps = {
  t: Translate
  state: WorkbenchState
  atCap: boolean
  /** 当前查看的是「原文」：保留输入区与操作行布局，但禁用输入与「继续优化」。 */
  viewingOriginal: boolean
  canIterate: boolean
  onIterationFeedbackChange: (feedback: string) => void
  onIterate: () => void
}

/** 定向迭代输入与操作行：独占整行输入，按钮在下方；查看原文时保留布局并禁用。 */
export function IterationBar({
  t,
  state,
  atCap,
  viewingOriginal,
  canIterate,
  onIterationFeedbackChange,
  onIterate,
}: IterationBarProps): ReactNode {
  const feedbackOver = isIterationFeedbackOverLimit(state)
  const placeholder = atCap ? t('iterateCapPlaceholder', { max: MAX_CHAIN_VERSIONS }) : t('iteratePlaceholder')
  const disabledReason = viewingOriginal
    ? t('iterateDisabledHint')
    : atCap
      ? t('capTitle', { max: MAX_CHAIN_VERSIONS })
      : t('iterateDisabledHint')

  return h(
    Fragment,
    null,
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
        disabled: viewingOriginal || atCap,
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
    // 操作行：继续优化（默认按钮）+ 评估占位。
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
          planned: true,
          disabled: true,
          title: t('plannedHint'),
        },
        t('runEvaluation'),
      ),
      h('span', { key: 'sp', className: 'po-sp' }),
    ),
  )
}
