import { createElement as h, type ButtonHTMLAttributes, type ReactNode, type Ref } from 'react'

export type ButtonVariant = 'default' | 'primary' | 'soft' | 'ghost' | 'danger'
export type ButtonSize = 'default' | 'lg' | 'xs'

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & {
  type?: 'button' | 'submit' | 'reset'
  variant?: ButtonVariant
  size?: ButtonSize
  planned?: boolean
  testId?: string
  ref?: Ref<HTMLButtonElement>
  children?: ReactNode
}

/** 统一按钮原语：样式全部引用 --dsw-alias-* 与本地尺寸刻度。 */
export function Button({
  type = 'button',
  variant = 'default',
  size = 'default',
  planned = false,
  testId,
  className,
  children,
  ...rest
}: ButtonProps): ReactNode {
  const classes = ['po-btn']
  if (size !== 'default') classes.push(`po-btn-${size}`)
  if (variant !== 'default') classes.push(`po-btn-${variant}`)
  if (planned) classes.push('po-planned')
  if (className) classes.push(className)
  return h('button', { type, className: classes.join(' '), 'data-testid': testId, ...rest }, children)
}
