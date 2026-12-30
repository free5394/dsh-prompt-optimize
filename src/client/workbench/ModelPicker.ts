import {
  createElement as h,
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
  onActivate: () => void
}): ReactNode {
  return h(
    'button',
    {
      key: options.key,
      type: 'button',
      role: 'menuitemradio',
      'aria-checked': options.checked === true,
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
    if (event.key !== 'Escape' || !open) return
    event.stopPropagation()
    closeAndRestoreFocus()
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
        { type: 'button', role: 'menuitem', className: 'po-modelback', onClick: () => setView('root') },
        h('span', { 'aria-hidden': true }, '‹'),
        t('modelMenuBack'),
      ),
      models.map((model) =>
        menuItem({
          key: `${model.provider}:${model.model}`,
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
        { type: 'button', role: 'menuitem', className: 'po-modelback', onClick: () => setView('root') },
        h('span', { 'aria-hidden': true }, '‹'),
        t('modelMenuBack'),
      ),
      menuItem({
        key: 'default',
        label: t('modelMenuDefault'),
        checked: reasoningEffort === null,
        onActivate: () => chooseEffort(null),
      }),
      selected.reasoning.efforts.map((effort) =>
        h(
          'button',
          {
            key: effort.id,
            type: 'button',
            role: 'menuitemradio',
            'aria-checked': reasoningEffort === effort.id,
            className: reasoningEffort === effort.id ? 'po-modelitem po-is-on' : 'po-modelitem',
            onClick: () => chooseEffort(effort.id),
          },
          h(
            'span',
            { className: 'po-modelitemname' },
            effort.name,
            effort.description ? h('span', { className: 'po-modelitemdesc' }, effort.description) : null,
          ),
          reasoningEffort === effort.id
            ? h('span', { className: 'po-modelitemcheck', 'aria-hidden': true }, '✓')
            : null,
        ),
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
      h(
        'svg',
        { width: 15, height: 15, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true },
        h('path', {
          d: 'M18 5.5c.9 6.4 3.6 9.1 10 10-6.4.9-9.1 3.6-10 10-.9-6.4-3.6-9.1-10-10 6.4-.9 9.1-3.6 10-10Z',
          fill: 'currentColor',
        }),
        h('path', {
          d: 'M9 6.5v4M7 8.5h4',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          opacity: 0.7,
        }),
      ),
    ),
    open
      ? h(
          'div',
          { className: 'po-modelmenu', ref: menuRef, onKeyDown: handleKeyDown },
          view === 'models' ? renderModels() : view === 'efforts' ? renderEfforts() : renderRoot(),
        )
      : null,
  )
}
