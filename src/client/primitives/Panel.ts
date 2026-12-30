import { createElement as h, type ReactNode } from 'react'

export type PanelProps = {
  className?: string
  labelledBy?: string
  children?: ReactNode
}

export function Panel({ className, labelledBy, children }: PanelProps): ReactNode {
  const classes = className ? `po-panel ${className}` : 'po-panel'
  return h('section', { className: classes, 'aria-labelledby': labelledBy }, children)
}

export type PanelHeadProps = {
  stamp?: string
  title: string
  titleId?: string
  hint?: string
  trailing?: ReactNode
}

export function PanelHead({ stamp, title, titleId, hint, trailing }: PanelHeadProps): ReactNode {
  return h(
    'div',
    { className: 'po-panel-head' },
    stamp ? h('span', { className: 'po-stamp', 'aria-hidden': true }, stamp) : null,
    h('h2', { id: titleId, className: 'po-panel-title' }, title),
    hint ? h('span', { className: 'po-panel-hint' }, hint) : null,
    trailing ? h('span', { className: 'po-pushright' }, trailing) : null,
  )
}
