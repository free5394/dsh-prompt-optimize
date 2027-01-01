import {
  createElement as h,
  Fragment,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import type { CatalogModel } from '../../shared/contract.ts'
import type { Translate } from '../locales.ts'

export type ModelPickerProps = {
  t: Translate
  models: readonly CatalogModel[]
  selected: CatalogModel | undefined
  reasoningEffort: string | null
  disabled?: boolean
  onSelect: (selection: { provider: string; model: string; reasoningEffort: string | null }) => void
}

type MenuView = 'root' | 'models' | 'efforts'

function menuItem(options: {
  key: string
  label: ReactNode
  checked?: boolean
  disabled?: boolean
  testId?: string
  modelKey?: string
  onActivate: () => void
}): ReactNode {
  return h(
    'button',
    {
      key: options.key,
      type: 'button',
      role: 'menuitemradio',
      'aria-checked': options.checked === true,
      'data-testid': options.testId,
      'data-model-key': options.modelKey,
      className: options.checked === true ? 'po-modelitem po-is-on' : 'po-modelitem',
      disabled: options.disabled === true,
      onClick: options.onActivate,
    },
    h('span', { className: 'po-modelitemname' }, options.label),
    options.checked === true ? h('span', { className: 'po-modelitemcheck', 'aria-hidden': true }, '✓') : null,
  )
}

/** 模型入口只显示图标；点开是“模型 / 推理等级”两级菜单，与会话输入框一致。 */
export function ModelPicker({
  t,
  models,
  selected,
  reasoningEffort,
  disabled = false,
  onSelect,
}: ModelPickerProps): ReactNode {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<MenuView>('root')
  const anchorRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const previousSelectionRef = useRef<string>('')

  const selectionKey = selected ? `${selected.provider}:${selected.model}` : ''
  useEffect(() => {
    if (previousSelectionRef.current !== selectionKey) {
      previousSelectionRef.current = selectionKey
      setOpen(false)
      setView('root')
    }
  }, [selectionKey])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent): void => {
      const anchor = anchorRef.current
      if (anchor && event.target instanceof Node && !anchor.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  useEffect(() => {
    if (!open) return
    const first = menuRef.current?.querySelector<HTMLElement>('[role="menuitem"], [role="menuitemradio"]')
    first?.focus()
  }, [open, view])

  const closeAndRestoreFocus = (): void => {
    setOpen(false)
    setView('root')
    buttonRef.current?.focus()
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (!open) return
    if (event.key === 'Escape') {
      event.stopPropagation()
      closeAndRestoreFocus()
      return
    }
    const items = [
      ...(menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])',
      ) ?? []),
    ]
    if (items.length === 0) return
    const index = items.indexOf(document.activeElement as HTMLElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[(index + 1) % items.length]!.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[index <= 0 ? items.length - 1 : index - 1]!.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0]!.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      items[items.length - 1]!.focus()
    }
  }

  const effortLabel = (() => {
    if (!selected?.reasoning) return ''
    if (!reasoningEffort) return t('modelMenuDefault')
    return selected.reasoning.efforts.find((effort) => effort.id === reasoningEffort)?.name ?? reasoningEffort
  })()

  const triggerLabel = selected
    ? [selected.providerName, selected.name, effortLabel].filter(Boolean).join(' · ')
    : t('modelLabel')

  const chooseModel = (model: CatalogModel): void => {
    onSelect({
      provider: model.provider,
      model: model.model,
      reasoningEffort: model.reasoning?.defaultEffort ?? null,
    })
    closeAndRestoreFocus()
  }

  const chooseEffort = (effort: string | null): void => {
    if (!selected) return
    onSelect({ provider: selected.provider, model: selected.model, reasoningEffort: effort })
    closeAndRestoreFocus()
  }

  const renderRoot = (): ReactNode =>
    h(
      'div',
      { className: 'po-modelview', role: 'menu' },
      h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          'data-testid': 'model-row-models',
          className: 'po-modelrow',
          onClick: () => setView('models'),
        },
        h('span', { className: 'po-modelrowlabel' }, t('modelMenuModel')),
        h('span', { className: 'po-modelrowvalue' }, selected?.name ?? ''),
        h('span', { className: 'po-modelchevron', 'aria-hidden': true }, '›'),
      ),
      selected?.reasoning
        ? h(
            'button',
            {
              type: 'button',
              role: 'menuitem',
              'data-testid': 'model-row-efforts',
              className: 'po-modelrow',
              onClick: () => setView('efforts'),
            },
            h('span', { className: 'po-modelrowlabel' }, t('modelMenuEffort')),
            h('span', { className: 'po-modelrowvalue' }, effortLabel),
            h('span', { className: 'po-modelchevron', 'aria-hidden': true }, '›'),
          )
        : null,
    )

  const renderModels = (): ReactNode =>
    h(
      'div',
      { className: 'po-modelview', role: 'menu' },
      h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          'data-testid': 'model-back',
          className: 'po-modelback',
          onClick: () => setView('root'),
        },
        h('span', { 'aria-hidden': true }, '‹'),
        t('modelMenuBack'),
      ),
      models.length === 0
        ? h('p', { className: 'po-modelitemdesc' }, t('modelListEmpty'))
        : models.map((model) =>
            menuItem({
              key: `${model.provider}:${model.model}`,
              testId: 'model-item',
              modelKey: `${model.provider}:${model.model}`,
              label: h(
                'span',
                { className: 'po-modeloption' },
                h('span', { className: 'po-modeloptionname' }, model.name),
                h('span', { className: 'po-modeloptionprovider' }, model.providerName),
              ),
              checked: model.provider === selected?.provider && model.model === selected?.model,
              onActivate: () => chooseModel(model),
            }),
          ),
    )

  const renderEfforts = (): ReactNode => {
    if (!selected?.reasoning) return null
    return h(
      'div',
      { className: 'po-modelview', role: 'menu' },
      h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          'data-testid': 'model-back',
          className: 'po-modelback',
          onClick: () => setView('root'),
        },
        h('span', { 'aria-hidden': true }, '‹'),
        t('modelMenuBack'),
      ),
      menuItem({
        key: 'default',
        testId: 'model-effort',
        modelKey: 'default',
        label: t('modelMenuDefault'),
        checked: reasoningEffort === null,
        onActivate: () => chooseEffort(null),
      }),
      selected.reasoning.efforts.map((effort) =>
        menuItem({
          key: effort.id,
          testId: 'model-effort',
          modelKey: effort.id,
          label: h(
            Fragment,
            null,
            effort.name,
            effort.description ? h('span', { className: 'po-modelitemdesc' }, effort.description) : null,
          ),
          checked: reasoningEffort === effort.id,
          onActivate: () => chooseEffort(effort.id),
        }),
      ),
    )
  }

  return h(
    'div',
    { className: 'po-modelanchor', ref: anchorRef },
    h(
      'button',
      {
        ref: buttonRef,
        type: 'button',
        'data-testid': 'model-trigger',
        className: 'po-modeltrigger',
        'aria-label': triggerLabel,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        title: triggerLabel,
        disabled,
        onClick: () => {
          if (open) closeAndRestoreFocus()
          else {
            setView('root')
            setOpen(true)
          }
        },
      },
      // 独立滑块/调参图标，避免与品牌星芒 Mark 混淆。
      h(
        'svg',
        {
          width: 15,
          height: 15,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('line', { x1: 4, y1: 7, x2: 20, y2: 7 }),
        h('circle', { cx: 9, cy: 7, r: 2.2, fill: 'var(--dsw-alias-bg-layer-1)' }),
        h('line', { x1: 4, y1: 12, x2: 20, y2: 12 }),
        h('circle', { cx: 15, cy: 12, r: 2.2, fill: 'var(--dsw-alias-bg-layer-1)' }),
        h('line', { x1: 4, y1: 17, x2: 20, y2: 17 }),
        h('circle', { cx: 11, cy: 17, r: 2.2, fill: 'var(--dsw-alias-bg-layer-1)' }),
      ),
    ),
    open
      ? h(
          'div',
          {
            className: 'po-modelmenu',
            'data-testid': 'model-menu',
            ref: menuRef,
            onKeyDown: handleKeyDown,
          },
          view === 'models' ? renderModels() : view === 'efforts' ? renderEfforts() : renderRoot(),
        )
      : null,
  )
}
