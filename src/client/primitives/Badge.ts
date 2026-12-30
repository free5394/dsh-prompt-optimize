import { createElement as h, type ReactNode } from 'react'

export type BadgeTone = 'ok' | 'warn' | 'info' | 'ghost' | 'err'

export type BadgeProps = {
  tone: BadgeTone
  className?: string
  children?: ReactNode
}

/** 状态徽标原语。 */
export function Badge({ tone, className, children }: BadgeProps): ReactNode {
  const classes = className ? `po-badge po-badge-${tone} ${className}` : `po-badge po-badge-${tone}`
  return h('span', { className: classes }, children)
}
