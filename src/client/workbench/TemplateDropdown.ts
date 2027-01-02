import {
  createElement as h,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import type { PromptMode } from '../../shared/contract.ts'
import { localize, type TemplateMeta } from '../../shared/template-meta.ts'
import type { Translate } from '../locales.ts'

export type TemplateDropdownProps = {
  t: Translate
  language: 'zh' | 'en'
  mode: PromptMode
  templates: readonly TemplateMeta[]
  selectedId: string
  selectedMeta: TemplateMeta | undefined
  onSelect: (templateId: string) => void
  /** 按钮文案前缀；省略时只显示模板名（优化模板选择器不显示“优化模板”字样）。 */
  label?: string
  /** 无可见前缀时的无障碍名称。 */
  ariaLabel?: string
  disabled?: boolean
}

/** 带搜索的模板下拉选择器：打开聚焦搜索框、选中/Esc 归还焦点、显示 ✓ 与空态。 */
export function TemplateDropdown({
  t,
  language,
  mode,
  templates,
  selectedId,
  selectedMeta,
  onSelect,
  label,
  ariaLabel,
  disabled = false,
}: TemplateDropdownProps): ReactNode {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [alignRight, setAlignRight] = useState(false)
  const anchorRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const dropRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const prevModeRef = useRef(mode)

  useEffect(() => {
    if (prevModeRef.current !== mode) {
      prevModeRef.current = mode
      setQuery('')
    }
  }, [mode])

  useEffect(() => {
    if (!open) {
      setAlignRight(false)
      return
    }
    const anchor = anchorRef.current
    const drop = dropRef.current
    const container = anchor?.closest('.po-root') ?? document.documentElement
    if (anchor && drop && container) {
      const containerRect = container.getBoundingClientRect()
      const dropRect = drop.getBoundingClientRect()
      if (dropRect.right > containerRect.right - 8) setAlignRight(true)
    }
    searchRef.current?.focus()
    const onPointerDown = (event: MouseEvent): void => {
      const currentAnchor = anchorRef.current
      if (currentAnchor && event.target instanceof Node && !currentAnchor.contains(event.target)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  const closeAndRestoreFocus = (): void => {
    setOpen(false)
    buttonRef.current?.focus()
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape' || !open) return
    event.stopPropagation()
    closeAndRestoreFocus()
  }

  const normalizedQuery = query.trim().toLowerCase()
  const visibleTemplates = normalizedQuery
    ? templates.filter((item) =>
        `${localize(item.name, 'zh')} ${localize(item.name, 'en')} ${localize(item.description, 'zh')} ${localize(item.description, 'en')}`
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : templates

  const handleSelect = (templateId: string): void => {
    onSelect(templateId)
    setQuery('')
    closeAndRestoreFocus()
  }

  const handleToggle = (): void => {
    if (disabled) return
    if (open) {
      setOpen(false)
    } else {
      setQuery('')
      setOpen(true)
    }
  }

  return h(
    'div',
    { className: 'po-template-anchor', ref: anchorRef, onKeyDown: handleKeyDown },
    h(
      'button',
      {
        type: 'button',
        ref: buttonRef,
        className: 'po-selectline po-opt-template-btn',
        disabled,
        'aria-haspopup': 'listbox',
        'aria-expanded': open,
        'aria-label': ariaLabel ?? label ?? t('templateLabel'),
        title: selectedMeta ? localize(selectedMeta.description, language) : undefined,
        onClick: handleToggle,
      },
      h(
        'span',
        { className: 'po-opt-template-text' },
        label
          ? t('templateSelected', {
              label,
              name: selectedMeta ? localize(selectedMeta.name, language) : selectedId,
            })
          : selectedMeta
            ? localize(selectedMeta.name, language)
            : selectedId,
      ),
      h('span', { 'aria-hidden': true }, '▾'),
    ),
    open
      ? h(
          'div',
          { ref: dropRef, className: alignRight ? 'po-tpldrop po-tpldrop-right' : 'po-tpldrop' },
          h(
            'div',
            { className: 'po-tpldropsearch' },
            h('input', {
              ref: searchRef,
              type: 'search',
              value: query,
              placeholder: t('templateSearch'),
              'aria-label': t('templateSearch'),
              onChange: (event: ChangeEvent<HTMLInputElement>) => setQuery(event.currentTarget.value),
            }),
          ),
          h(
            'div',
            { className: 'po-tpldroplist', role: 'listbox', 'aria-label': t('templateListAria') },
            visibleTemplates.length === 0
              ? h('p', { className: 'po-tpldropempty' }, t('templateSearchEmpty'))
              : visibleTemplates.map((item) => {
                  const isSelected = item.id === selectedId
                  return h(
                    'button',
                    {
                      key: item.id,
                      type: 'button',
                      role: 'option',
                      'aria-selected': isSelected,
                      className: isSelected ? 'po-tpldropitem po-is-on' : 'po-tpldropitem',
                      onClick: () => handleSelect(item.id),
                    },
                    h('span', { className: 'po-tpldropname' }, localize(item.name, language)),
                    h(
                      'span',
                      { className: 'po-tpldropmeta' },
                      isSelected
                        ? `${item.owner === 'custom' ? t('templateLabelCustom') : t('templateBuiltinTag')} ✓`
                        : item.owner === 'custom'
                          ? t('templateLabelCustom')
                          : t('templateBuiltinTag'),
                    ),
                  )
                }),
          ),
        )
      : null,
  )
}
