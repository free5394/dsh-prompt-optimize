import { createElement as h, type ReactNode } from 'react'

export type ToastProps = {
  open: boolean
  message: string
}

/** 轻提示原语：仅在可见态渲染文本，避免隐藏态被屏幕阅读器误读。 */
export function Toast({ open, message }: ToastProps): ReactNode {
  return h(
    'div',
    { className: open ? 'po-toast po-show' : 'po-toast', role: 'status', 'aria-live': 'polite' },
    open ? message : null,
  )
}
