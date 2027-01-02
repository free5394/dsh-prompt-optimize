import { createElement as h, type ReactNode } from 'react'
import type { StaticCheckResult } from '../../core/static/precheck.ts'
import type { Translate } from '../locales.ts'
import { Badge } from '../primitives/index.ts'

export type PrecheckRowProps = {
  t: Translate
  precheck: StaticCheckResult
  className?: string
  testId?: string
}

/** Layer 1 静态预检徽标行：输入区与评估页共用，实时反映未绑定变量、超限、结构与注入风险。 */
export function PrecheckRow({ t, precheck, className, testId }: PrecheckRowProps): ReactNode {
  const badges: ReactNode[] = []
  if (precheck.chars === 0 || precheck.issues.some((issue) => issue.code === 'empty')) {
    badges.push(h(Badge, { key: 'idle', tone: 'ghost' }, t('precheckIdle')))
  } else {
    if (precheck.structure.unclosedFence) {
      badges.push(h(Badge, { key: 'fence', tone: 'err' }, t('precheckUnclosedFence')))
    } else if (precheck.structure.unclosedPlaceholder) {
      badges.push(h(Badge, { key: 'placeholder', tone: 'err' }, t('precheckUnclosedPlaceholder')))
    } else if (!precheck.overLimit && precheck.issues.some((issue) => issue.code === 'structure_weak')) {
      badges.push(h(Badge, { key: 'weak', tone: 'warn' }, t('precheckStructureWeak')))
    } else if (!precheck.overLimit) {
      badges.push(h(Badge, { key: 'structure', tone: 'ok' }, t('precheckStructureOk')))
    }
    if (precheck.overLimit) badges.push(h(Badge, { key: 'length', tone: 'err' }, t('precheckTooLong')))
    if (precheck.variables.unbound.length > 0) {
      badges.push(
        h(
          Badge,
          { key: 'unbound', tone: 'warn' },
          t('precheckUnbound', { names: precheck.variables.unbound.join(', ') }),
        ),
      )
    } else if (precheck.variables.used.length > 0) {
      badges.push(
        h(Badge, { key: 'vars', tone: 'info' }, t('precheckVariablesBound', { count: precheck.variables.used.length })),
      )
    }
    if (precheck.injectRisks.length > 0) {
      badges.push(
        h(Badge, { key: 'inject', tone: 'warn' }, t('precheckInjection', { count: precheck.injectRisks.length })),
      )
    }
  }

  return h(
    'div',
    { className: className ? `po-precheck ${className}` : 'po-precheck', 'aria-live': 'polite', 'data-testid': testId },
    h('span', { className: 'po-precheck-cap' }, t('precheckCap')),
    badges,
  )
}
