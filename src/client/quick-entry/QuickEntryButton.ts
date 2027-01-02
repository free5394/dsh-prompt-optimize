import { createElement as h, type ComponentType, type ReactNode } from 'react'
import { en, interpolate, type MessageKey, type MessageParams, type Translate } from '../locales.ts'
import type { PromptStudioController } from '../workbench/controller.ts'
import type { QuickEntryHost } from '../workbench/controller.ts'

export type QuickEntryButtonProps = {
  sessionId?: string
  t?: Translate
}

type SlotComponentProps = {
  sessionId?: string
  t?: Translate
}

const fallbackT: Translate = (key: MessageKey, params?: MessageParams): string => interpolate(en[key] ?? key, params)

/**
 * 对话输入框工具行左侧的快入口按钮：点击时读取当前会话草稿并交给工作台控制器，
 * 由控制器决定直接带入、防打断提示或防覆盖确认。
 */
export function createQuickEntryButton(
  controller: PromptStudioController,
  host: QuickEntryHost,
): ComponentType<SlotComponentProps> {
  return function QuickEntryButton(props: QuickEntryButtonProps): ReactNode {
    const t = props.t ?? fallbackT
    const sessionId = props.sessionId
    if (typeof sessionId !== 'string' || sessionId.length === 0) return null
    return h(
      'button',
      {
        type: 'button',
        className: 'po-quickentry-btn',
        'data-testid': 'quick-entry-button',
        title: t('quickEntryHint'),
        'aria-label': t('quickEntry'),
        onMouseDown: (event: { preventDefault(): void }) => {
          event.preventDefault()
        },
        onClick: () => {
          const draft = host.readDraft(sessionId) ?? ''
          controller.requestQuickEntry(sessionId, draft)
        },
      },
      h(
        'svg',
        {
          width: 14,
          height: 14,
          viewBox: '0 0 20 20',
          fill: 'none',
          'aria-hidden': true,
          focusable: false,
        },
        h('path', {
          d: 'M9.6 2.8c.8 5.3 2.9 7.4 8.2 8.2-5.3.8-7.4 2.9-8.2 8.2-.8-5.3-2.9-7.4-8.2-8.2 5.3-.8 7.4-2.9 8.2-8.2Z',
          fill: 'currentColor',
        }),
      ),
      h('span', { className: 'po-quickentry-label' }, t('quickEntry')),
    )
  }
}
