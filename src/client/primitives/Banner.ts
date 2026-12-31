import { createElement as h, type ReactNode } from 'react'

export type BannerTone = 'warn' | 'info' | 'error' | 'neutral'

export type BannerProps = {
  tone: BannerTone
  role?: 'status' | 'alert' | 'note'
  className?: string
  testId?: string
  children?: ReactNode
}

/** 提示条原语：用于状态通知、目录降级与局部告警。 */
export function Banner({ tone, role = 'status', className, testId, children }: BannerProps): ReactNode {
  const classes = className ? `po-banner po-banner-${tone} ${className}` : `po-banner po-banner-${tone}`
  return h('div', { className: classes, role, 'data-testid': testId }, children)
}
