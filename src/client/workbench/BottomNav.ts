import { createElement as h, type ReactNode } from 'react'
import type { Translate } from '../locales.ts'

export type WorkbenchPage = 'workbench' | 'history'

export type BottomNavProps = {
  t: Translate
  page: WorkbenchPage
  onNavigate: (page: WorkbenchPage) => void
}

/** 窄屏（≤760px）底部导航栏：工作台与历史可切换，模板库置灰标后续版本。 */
export function BottomNav({ t, page, onNavigate }: BottomNavProps): ReactNode {
  const item = (target: WorkbenchPage, icon: string, label: string): ReactNode =>
    h(
      'button',
      {
        type: 'button',
        className: page === target ? 'po-is-active' : undefined,
        'aria-current': page === target ? 'page' : undefined,
        onClick: () => onNavigate(target),
      },
      h('b', null, icon),
      label,
    )
  return h(
    'nav',
    { className: 'po-bottomnav', 'aria-label': t('bottomNavAria') },
    item('workbench', '✦', t('navWorkspace')),
    item('history', '◷', t('navHistory')),
    h(
      'button',
      { type: 'button', className: 'po-planned', disabled: true, title: t('plannedHint') },
      h('b', null, '▤'),
      t('navTemplates'),
    ),
  )
}
