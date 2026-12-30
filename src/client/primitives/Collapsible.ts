import { createElement as h, type ReactNode } from 'react'

export type CollapsibleProps = {
  summary: ReactNode
  meta?: ReactNode
  className?: string
  bodyClassName?: string
  /** 仅作为原生 details 的非受控初始展开态，避免父重渲染强行覆盖用户操作。 */
  defaultOpen?: boolean
  children?: ReactNode
}

/** 非受控折叠原语：由浏览器原生管理展开/收起状态。 */
export function Collapsible({
  summary,
  meta,
  className = 'po-fold',
  bodyClassName = 'po-fold-body',
  defaultOpen,
  children,
}: CollapsibleProps): ReactNode {
  return h(
    'details',
    { className, open: defaultOpen ? true : undefined },
    h('summary', null, summary, meta !== undefined ? h('span', { className: 'po-fold-meta' }, meta) : null),
    bodyClassName ? h('div', { className: bodyClassName }, children) : children,
  )
}
