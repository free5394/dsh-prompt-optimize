import { createElement as h, type ReactNode } from 'react'

export type TabItem = {
  id: string
  indexLabel?: string
  label: string
  selected: boolean
  controls?: string
  disabled?: boolean
  planned?: boolean
  title?: string
  testId?: string
  onSelect?: () => void
}

export type TabsProps = {
  label: string
  items: readonly TabItem[]
  className?: string
}

/** 页签栏原语：支持激活态与后续版本禁用占位态。 */
export function Tabs({ label, items, className }: TabsProps): ReactNode {
  const classes = className ? `po-tabs ${className}` : 'po-tabs'
  return h(
    'div',
    { className: classes, role: 'tablist', 'aria-label': label },
    items.map((item) => {
      const tabClasses = ['po-tab']
      if (item.selected) tabClasses.push('po-is-active')
      if (item.planned) tabClasses.push('po-planned')
      return h(
        'button',
        {
          key: item.id,
          type: 'button',
          role: 'tab',
          'aria-selected': item.selected,
          'aria-controls': item.controls,
          disabled: item.disabled,
          title: item.title,
          className: tabClasses.join(' '),
          'data-testid': item.testId,
          onClick: item.onSelect,
        },
        item.indexLabel ? h('span', { className: 'po-tabnum' }, item.indexLabel) : null,
        item.label,
      )
    }),
  )
}
