import { createElement as h, useEffect, useId, useRef, type ReactNode } from 'react'

export type ConfirmDialogAction = {
  id: string
  label: string
  onClick: () => void
  variant?: 'primary' | 'ghost' | 'danger'
  testId?: string
  disabled?: boolean
}

export type ConfirmDialogProps = {
  eyebrow: string
  title: string
  children?: ReactNode
  actions: readonly ConfirmDialogAction[]
  onClose: () => void
  role?: 'dialog' | 'alertdialog'
  testId: string
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * 轻量确认弹窗：与原型 overlay-center / dialog 一致，支持 Escape 关闭、遮罩点击关闭与
 * 打开/关闭时的焦点保存、循环与恢复；按钮顺序由调用方给出。
 */
export function ConfirmDialog({
  eyebrow,
  title,
  children,
  actions,
  onClose,
  role = 'alertdialog',
  testId,
}: ConfirmDialogProps): ReactNode {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const previousFocusRef = useRef<Element | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const actionsRef = useRef(actions)
  actionsRef.current = actions

  useEffect(() => {
    previousFocusRef.current = typeof document !== 'undefined' ? document.activeElement : null
    const timer = window.setTimeout(() => {
      const dialog = dialogRef.current
      if (!dialog) return
      const first = dialog.querySelector<HTMLElement>(FOCUSABLE)
      ;(first ?? dialog).focus()
    }, 0)
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const dialog = dialogRef.current
      if (!dialog) return
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (focusable.length === 0) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || active === dialog || !dialog.contains(active)) {
          event.preventDefault()
          last?.focus()
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault()
        first?.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', handleKeyDown)
      const previous = previousFocusRef.current
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])

  return h(
    'div',
    {
      className: 'po-confirm-overlay',
      'data-testid': `${testId}-overlay`,
      onMouseDown: (event: { target: EventTarget | null; currentTarget: EventTarget | null }) => {
        if (event.target === event.currentTarget) onClose()
      },
    },
    h(
      'div',
      {
        ref: dialogRef,
        className: 'po-confirm-dialog',
        role,
        'aria-modal': true,
        'aria-labelledby': titleId,
        'data-testid': testId,
        tabIndex: -1,
      },
      h('p', { className: 'po-confirm-eyebrow' }, eyebrow),
      h('h3', { id: titleId, className: 'po-confirm-title' }, title),
      children,
      h(
        'div',
        { className: 'po-confirm-actions' },
        actions.map((action) =>
          h(
            'button',
            {
              key: action.id,
              type: 'button',
              className:
                action.variant === 'primary'
                  ? 'po-btn po-btn-primary'
                  : action.variant === 'danger'
                    ? 'po-btn po-btn-danger'
                    : 'po-btn',
              'data-testid': action.testId ?? `${testId}-${action.id}`,
              disabled: action.disabled,
              onClick: action.onClick,
            },
            action.label,
          ),
        ),
      ),
    ),
  )
}
