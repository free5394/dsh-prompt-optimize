import { createElement as h, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'

export type SwitchProps = {
  id?: string
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}

/** 开关原语：完整实现 role="switch"、aria-checked 与 Space/Enter 键盘切换。 */
export function Switch({ id, checked, onChange, label, disabled = false }: SwitchProps): ReactNode {
  const toggle = (): void => {
    if (disabled) return
    onChange(!checked)
  }
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      toggle()
    }
  }
  return h(
    'label',
    { className: 'po-switch' },
    h('button', {
      id,
      type: 'button',
      role: 'switch',
      className: 'po-switch-btn',
      'aria-checked': checked,
      'aria-label': label,
      disabled,
      onClick: toggle,
      onKeyDown: handleKeyDown,
    }),
    h('span', null, label),
  )
}
