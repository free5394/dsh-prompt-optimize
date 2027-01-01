import { createElement as h, type ReactNode } from 'react'

export type SegmentedOption<T extends string> = {
  value: T
  label: ReactNode
  testId?: string
}

export type SegmentedControlProps<T extends string> = {
  label: string
  value: T
  options: readonly SegmentedOption<T>[]
  onChange: (value: T) => void
  className?: string
  testId?: string
}

/** 分段控件原语：通过 role="group" 与 aria-pressed 表达当前选中项。 */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
  testId,
}: SegmentedControlProps<T>): ReactNode {
  const classes = className ? `po-seg ${className}` : 'po-seg'
  return h(
    'div',
    { className: classes, role: 'group', 'aria-label': label, 'data-testid': testId },
    options.map((option) =>
      h(
        'button',
        {
          key: option.value,
          type: 'button',
          className: option.value === value ? 'po-is-on' : undefined,
          'aria-pressed': option.value === value,
          'data-testid': option.testId ?? (testId ? `${testId}-${option.value}` : undefined),
          onClick: () => onChange(option.value),
        },
        option.label,
      ),
    ),
  )
}
