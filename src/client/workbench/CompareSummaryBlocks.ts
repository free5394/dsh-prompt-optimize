import { createElement as h, type ReactNode } from 'react'
import type { CompareVerdict, EvaluationRecord } from '../../shared/evaluation.ts'
import type { Translate } from '../locales.ts'
import { Badge, Button } from '../primitives/index.ts'

/** 将对比评估局部失败子项格式化为可读列表（Tab 2 与 Tab 3 共用）。 */
export function formatPartialItems(
  t: Translate,
  language: 'zh' | 'en',
  failed: EvaluationRecord['failedItems'],
): string {
  return (failed ?? [])
    .map((item) =>
      t('evalPartialItem', {
        name: t(('compareItem-' + item.item) as Parameters<Translate>[0]),
        code: item.reason,
      }),
    )
    .join(language === 'zh' ? '、' : ', ')
}

export type CompareVerdictCardProps = {
  t: Translate
  verdict: CompareVerdict
  /** 记录自身的评估档位，而非当前界面选中的档位。 */
  level: EvaluationRecord['level']
  /** 结论条 data-testid；信号徽标按 prefix 生成 `${prefix}-conflict-count` / `${prefix}-stop-count`。 */
  prefix: 'cmp' | 'eval'
}

/** 对比结论条：按记录档位渲染严格档翻转说明，并统一展示冲突/停止信号数量。 */
export function CompareVerdictCard({ t, verdict, level, prefix }: CompareVerdictCardProps): ReactNode {
  const recommendation = t(('evalRecommendation-' + verdict.stopRecommendation) as Parameters<Translate>[0])
  const confidence = t(('evalConfidence-' + verdict.confidence) as Parameters<Translate>[0])
  const tail =
    level === 'strict'
      ? t('evalVerdictTailStrict', {
          flip: verdict.conflictSignals.some((signal) => signal.id === 'order-flip')
            ? t('evalVerdictFlipYes')
            : t('evalVerdictFlipNo'),
          confidence,
          recommendation,
        })
      : t('evalVerdictTailStd', { confidence, recommendation })
  const verdictClass =
    verdict.winner === 'current' && verdict.conflictSignals.length === 0 && verdict.stopRecommendation !== 'review'
      ? 'po-verdict po-verdict-ok'
      : verdict.conflictSignals.length > 0 || verdict.stopRecommendation === 'review'
        ? 'po-verdict po-verdict-warn'
        : 'po-verdict'
  return h(
    'div',
    {
      className: verdictClass,
      'data-testid': prefix === 'cmp' ? 'cmp-verdict' : 'eval-compare-verdict',
    },
    h('strong', null, t(('evalVerdict-' + verdict.winner) as Parameters<Translate>[0])),
    h('span', null, tail),
    h('p', { className: 'po-verdictsummary' }, verdict.summary),
    h(
      'div',
      { className: 'po-verdictsignals' },
      h(
        'span',
        { 'data-testid': `${prefix}-conflict-count` },
        h(
          Badge,
          { tone: verdict.conflictSignals.length > 0 ? 'warn' : 'ghost' },
          t('evalConflictCount', { count: verdict.conflictSignals.length }),
        ),
      ),
      h(
        'span',
        { 'data-testid': `${prefix}-stop-count` },
        h(
          Badge,
          { tone: verdict.stopSignals.length > 0 ? 'warn' : 'ghost' },
          t('evalStopCount', { count: verdict.stopSignals.length }),
        ),
      ),
    ),
  )
}

export type CompareDefectActions = {
  /** 是否存在版本链：决定缺陷默认回流到定向迭代还是聚焦说明。 */
  hasChain?: boolean
  atCap: boolean
  busy?: boolean
  onBringDefect: (text: string) => void
  onBringDefectToFocus?: (text: string) => void
}

export type CompareDefectsSectionProps = {
  t: Translate
  prefix: 'cmp' | 'eval'
  defects: readonly string[]
  defectActions: CompareDefectActions
}

/** 对比实测缺陷回流区：Tab 2 与 Tab 3 共用同一结构与 `.po-linkbtn` 链接按钮样式。 */
export function CompareDefectsSection({ t, prefix, defects, defectActions }: CompareDefectsSectionProps): ReactNode {
  if (defects.length === 0) return null
  const hasChain = defectActions.hasChain !== false
  const disabled = defectActions.atCap || defectActions.busy === true
  const showFocus = hasChain && defectActions.onBringDefectToFocus !== undefined
  return h(
    'div',
    {
      className: 'po-defects',
      'data-testid': prefix === 'cmp' ? 'cmp-defects' : 'eval-compare-defects',
    },
    h(
      'div',
      { className: 'po-defectshead' },
      t('evalDefectsHead', { count: defects.length }),
      h(
        Button,
        {
          variant: 'ghost',
          size: 'xs',
          className: 'po-linkbtn',
          testId: `${prefix}-bring-all`,
          disabled,
          onClick: () => defectActions.onBringDefect(defects.join('\n')),
        },
        t(hasChain ? 'evalBringAll' : 'evalBringFocusAll'),
      ),
      showFocus
        ? h(
            Button,
            {
              variant: 'ghost',
              size: 'xs',
              className: 'po-linkbtn',
              testId: `${prefix}-bring-focus-all`,
              disabled: defectActions.busy === true,
              onClick: () => defectActions.onBringDefectToFocus?.(defects.join('\n')),
            },
            t('evalBringFocusAll'),
          )
        : null,
    ),
    h(
      'ul',
      { className: 'po-advicelist' },
      defects.map((defect, index) =>
        h(
          'li',
          { key: `defect-${index}` },
          defect,
          ' — ',
          h(
            Button,
            {
              variant: 'ghost',
              size: 'xs',
              className: 'po-linkbtn',
              testId: `${prefix}-bring-defect-${index}`,
              disabled,
              onClick: () => defectActions.onBringDefect(defect),
            },
            t(hasChain ? 'evalBringOne' : 'evalBringFocusOne'),
          ),
          showFocus
            ? [
                ' — ',
                h(
                  Button,
                  {
                    key: 'focus',
                    variant: 'ghost',
                    size: 'xs',
                    className: 'po-linkbtn',
                    testId: `${prefix}-bring-focus-${index}`,
                    disabled: defectActions.busy === true,
                    onClick: () => defectActions.onBringDefectToFocus?.(defect),
                  },
                  t('evalBringFocusOne'),
                ),
              ]
            : null,
        ),
      ),
    ),
  )
}
