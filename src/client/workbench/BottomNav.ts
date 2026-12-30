import { createElement as h, type ReactNode } from 'react'
import type { Translate } from '../locales.ts'

/** 窄屏（≤760px）底部导航栏：工作台激活，历史与模板库置灰标后续版本。 */
export function BottomNav({ t }: { t: Translate }): ReactNode {
  return h(
    'nav',
    { className: 'po-bottomnav', 'aria-label': t('bottomNavAria') },
    h(
      'button',
      { type: 'button', className: 'po-is-active', 'aria-current': 'page' },
      h('b', null, '✦'),
      t('navWorkspace'),
    ),
    h(
      'button',
      { type: 'button', className: 'po-planned', disabled: true, title: t('plannedHint') },
      h('b', null, '◷'),
      t('navHistory'),
    ),
    h(
      'button',
      { type: 'button', className: 'po-planned', disabled: true, title: t('plannedHint') },
      h('b', null, '▤'),
      t('navTemplates'),
    ),
  )
}
