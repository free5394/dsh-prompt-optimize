import { createElement as h, type ReactNode } from 'react'
import { Button } from './Button.ts'

export type ErrorCardProps = {
  title: string
  message?: string
  codeText?: string
  retryLabel: string
  onRetry: () => void
  detailsLabel?: string
  details?: string
}

/** 统一错误卡原语：等宽错误码 + 主按钮重试 + 可选折叠详情。 */
export function ErrorCard({
  title,
  message,
  codeText,
  retryLabel,
  onRetry,
  detailsLabel,
  details,
}: ErrorCardProps): ReactNode {
  return h(
    'div',
    { className: 'po-errcard', role: 'alert' },
    h('h2', null, title),
    message ? h('p', null, message) : null,
    codeText ? h('p', { className: 'po-ernote' }, codeText) : null,
    h('div', { className: 'po-actionrow' }, h(Button, { variant: 'primary', onClick: onRetry }, retryLabel)),
    details && detailsLabel
      ? h('details', { className: 'po-details' }, h('summary', null, detailsLabel), h('pre', null, details))
      : null,
  )
}
