import { createElement as h, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  CUSTOM_TEMPLATE_TYPES,
  TEMPLATE_MESSAGE_ROLES,
  builtinEvaluationTemplateMetas,
  type CustomTemplate,
  type CustomTemplateInput,
  type CustomTemplateMessage,
  type CustomTemplateType,
  type TemplateMessageRole,
} from '../../shared/custom-templates.ts'
import { localize, TEMPLATE_META } from '../../shared/template-meta.ts'
import {
  ClientApiError,
  cloneCustomTemplate,
  copyText,
  deleteCustomTemplate,
  exportCustomTemplate,
  formatClientApiError,
  importCustomTemplate,
  saveCustomTemplate,
  type RpcConnection,
} from '../api.ts'
import type { Translate } from '../locales.ts'
import { Banner, Button } from '../primitives/index.ts'

type PromptFilter = 'all' | 'user' | 'system'
type PurposeFilter = 'all' | 'optimize' | 'iterate' | 'evaluate'

export type TemplatesPageProps = {
  t: Translate
  language: 'zh' | 'en'
  connection?: RpcConnection
  templates: readonly CustomTemplate[]
  selectedTemplateId: string
  selectedIterationTemplateId: string
  onTemplatesChange: (templates: CustomTemplate[]) => void
  onNotify: (message: string) => void
  /** 无弹窗时按 Escape 返回进入前的页面。 */
  onLeave?: () => void
  /** 外部弹窗打开时阻断 Escape 返回。 */
  blocked?: boolean
}

type TemplateCard = {
  id: string
  name: string
  description: string
  templateType: CustomTemplateType | 'rewrite'
  owner: 'builtin' | 'custom'
  custom?: CustomTemplate
}

type EditorDraft = {
  name: string
  description: string
  templateType: CustomTemplateType
  bodyMode: 'text' | 'messages'
  bodyText: string
  messages: CustomTemplateMessage[]
  variables: Array<{ name: string; defaultValue: string }>
}

function templateTypePurpose(type: CustomTemplateType | 'rewrite'): PurposeFilter {
  if (type === 'optimize-user' || type === 'optimize-system') return 'optimize'
  if (type === 'iterate') return 'iterate'
  if (type === 'evaluate') return 'evaluate'
  return 'all'
}

function templateTypePrompt(type: CustomTemplateType | 'rewrite'): PromptFilter {
  if (type === 'optimize-user') return 'user'
  if (type === 'optimize-system') return 'system'
  return 'all'
}

function templateTypeKey(t: Translate, type: CustomTemplateType): string {
  if (type === 'optimize-user') return t('templateEditorTypeOptimizeUser')
  if (type === 'optimize-system') return t('templateEditorTypeOptimizeSystem')
  if (type === 'iterate') return t('templateEditorTypeIterate')
  return t('templateEditorTypeEvaluate')
}

function purposeKey(t: Translate, purpose: PurposeFilter): string {
  if (purpose === 'optimize') return t('templatePurposeOptimize')
  if (purpose === 'iterate') return t('templatePurposeIterate')
  if (purpose === 'evaluate') return t('templatePurposeEvaluate')
  return t('templateFilterAll')
}

function promptTypeLabel(t: Translate, type: CustomTemplateType | 'rewrite'): string {
  const prompt = templateTypePrompt(type)
  if (prompt === 'user') return t('modeUser')
  if (prompt === 'system') return t('modeSystem')
  return t('templateModeAny')
}

function cardsFor(language: 'zh' | 'en', custom: readonly CustomTemplate[]): TemplateCard[] {
  const builtin: TemplateCard[] = [
    ...TEMPLATE_META.filter((meta) => meta.purpose !== 'rewrite'),
    ...builtinEvaluationTemplateMetas(),
  ].map((meta) => {
    return {
      id: meta.id,
      name: localize(meta.name, language),
      description: localize(meta.description, language),
      templateType:
        meta.purpose === 'optimize'
          ? meta.mode === 'system'
            ? 'optimize-system'
            : 'optimize-user'
          : meta.purpose === 'iterate'
            ? 'iterate'
            : 'evaluate',
      owner: 'builtin',
    }
  })
  const mine: TemplateCard[] = custom.map((template) => ({
    id: template.id,
    name: template.name,
    description: template.description,
    templateType: template.templateType,
    owner: 'custom',
    custom: template,
  }))
  return [...builtin, ...mine]
}

function emptyDraft(): EditorDraft {
  return {
    name: '',
    description: '',
    templateType: 'optimize-user',
    bodyMode: 'text',
    bodyText: '',
    messages: [],
    variables: [],
  }
}

function draftFrom(template: CustomTemplate): EditorDraft {
  if (typeof template.body === 'string') {
    return {
      name: template.name,
      description: template.description,
      templateType: template.templateType,
      bodyMode: 'text',
      bodyText: template.body,
      messages: [],
      variables: template.variables.map((variable) => ({ ...variable })),
    }
  }
  return {
    name: template.name,
    description: template.description,
    templateType: template.templateType,
    bodyMode: 'messages',
    bodyText: '',
    messages: template.body.map((message) => ({ ...message })),
    variables: template.variables.map((variable) => ({ ...variable })),
  }
}

function inputFromDraft(draft: EditorDraft, id?: string): CustomTemplateInput {
  const body =
    draft.templateType === 'evaluate'
      ? draft.bodyText
      : draft.bodyMode === 'text'
        ? draft.bodyText
        : draft.messages.map((message) => ({ ...message }))
  const variables =
    draft.templateType === 'evaluate'
      ? []
      : draft.variables
          .map((variable) => ({ name: variable.name.trim(), defaultValue: variable.defaultValue }))
          .filter((variable) => variable.name.length > 0 || variable.defaultValue.trim().length > 0)
  return {
    ...(id ? { id } : {}),
    name: draft.name,
    description: draft.description,
    templateType: draft.templateType,
    body,
    variables,
  }
}

function errorText(t: Translate, error: unknown): string {
  if (error instanceof ClientApiError && error.kind === 'rpcError' && error.code) {
    if (error.code === 'TEMPLATE_INVALID') return t('errorTemplateInvalid')
    if (error.code === 'TEMPLATE_BUILTIN_READONLY') return t('errorTemplateBuiltin')
    if (error.code === 'TEMPLATE_NOT_FOUND') return t('errorTemplate')
  }
  return formatClientApiError(error, t)
}

function Icon({ children }: { children: ReactNode }): ReactNode {
  return h(
    'svg',
    { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'aria-hidden': true },
    children,
  )
}

function SearchIcon(): ReactNode {
  return h(
    Icon,
    null,
    h('circle', { cx: 11, cy: 11, r: 6.5, strokeWidth: 1.7 }),
    h('path', { d: 'm16 16 4.5 4.5', strokeWidth: 1.7, strokeLinecap: 'round' }),
  )
}

/** 通用模态：Escape 关闭、Tab 焦点陷阱、初始聚焦与关闭后恢复焦点。 */
function Modal({
  t,
  title,
  onClose,
  busy,
  testId,
  children,
}: {
  t: Translate
  title: string
  onClose: () => void
  busy: boolean
  testId: string
  children?: ReactNode
}): ReactNode {
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const busyRef = useRef(busy)
  busyRef.current = busy

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const timer = window.setTimeout(() => {
      const root = dialogRef.current
      if (!root) return
      const target =
        root.querySelector<HTMLElement>('[data-autofocus]') ??
        root.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled])')
      target?.focus()
    }, 0)
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !busyRef.current) {
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      )
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (!first || !last) return
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onKeyDown, true)
      if (previous && previous.isConnected) previous.focus()
    }
  }, [])

  return h(
    'div',
    {
      className: 'po-settings-overlay po-tpl-overlay',
      onMouseDown: (event: { target: EventTarget; currentTarget: EventTarget }) => {
        if (event.target === event.currentTarget && !busyRef.current) onCloseRef.current()
      },
    },
    h(
      'div',
      {
        ref: dialogRef,
        role: 'dialog',
        'aria-modal': true,
        'aria-label': title,
        tabIndex: -1,
        className: 'po-settings-dialog po-tpl-dialog',
        'data-testid': testId,
      },
      h(
        'div',
        { className: 'po-settings-head' },
        h('h2', null, title),
        h(
          'button',
          {
            type: 'button',
            className: 'po-settings-close',
            disabled: busy,
            'aria-label': t('templateCloseDialog'),
            onClick: onClose,
          },
          '×',
        ),
      ),
      children,
    ),
  )
}

/** 模板库页：搜索/筛选/新建/克隆/编辑/删除/导入/导出与评估模板统一管理。 */
export function TemplatesPage({
  t,
  language,
  connection,
  templates,
  selectedTemplateId,
  selectedIterationTemplateId,
  onTemplatesChange,
  onNotify,
  onLeave,
  blocked = false,
}: TemplatesPageProps): ReactNode {
  const [query, setQuery] = useState('')
  const [promptFilter, setPromptFilter] = useState<PromptFilter>('all')
  const [purposeFilter, setPurposeFilter] = useState<PurposeFilter>('all')
  const [editor, setEditor] = useState<{ mode: 'create' | 'edit'; template?: CustomTemplate } | null>(null)
  const [draft, setDraft] = useState<EditorDraft>(() => emptyDraft())
  const [editorError, setEditorError] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<CustomTemplate | null>(null)
  const [pageError, setPageError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const allCards = useMemo(() => cardsFor(language, templates), [language, templates])
  const normalizedQuery = query.trim().toLowerCase()
  const visibleCards = allCards.filter((card) => {
    if (
      promptFilter !== 'all' &&
      templateTypePrompt(card.templateType) !== 'all' &&
      templateTypePrompt(card.templateType) !== promptFilter
    ) {
      return false
    }
    if (purposeFilter !== 'all' && templateTypePurpose(card.templateType) !== purposeFilter) return false
    if (normalizedQuery.length > 0) {
      const typeText = `${templateTypeKey(t, card.templateType as CustomTemplateType)} ${purposeKey(t, templateTypePurpose(card.templateType))}`
      const ownerText = card.owner === 'custom' ? t('templateLabelCustom') : t('templateBuiltinTag')
      const haystack = `${card.name} ${card.description} ${typeText} ${ownerText}`.toLowerCase()
      if (!haystack.includes(normalizedQuery)) return false
    }
    return true
  })

  const openCreate = (): void => {
    const presetType: CustomTemplateType =
      purposeFilter === 'evaluate'
        ? 'evaluate'
        : purposeFilter === 'iterate'
          ? 'iterate'
          : promptFilter === 'system'
            ? 'optimize-system'
            : 'optimize-user'
    setEditor({ mode: 'create' })
    setDraft({ ...emptyDraft(), templateType: presetType })
    setEditorError(null)
  }

  const openEdit = (template: CustomTemplate): void => {
    setEditor({ mode: 'edit', template })
    setDraft(draftFrom(template))
    setEditorError(null)
  }

  const closeEditor = (): void => {
    if (busy) return
    setEditor(null)
    setEditorError(null)
  }

  const closeImport = (): void => {
    if (busy) return
    setImportOpen(false)
    setImportError(null)
  }

  const closeDelete = (): void => {
    if (busy) return
    setDeleteTarget(null)
  }

  const runAction = async (action: () => Promise<void>, onError: (message: string) => void): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      await action()
    } catch (error: unknown) {
      onError(errorText(t, error))
    } finally {
      setBusy(false)
    }
  }

  const handleClone = (card: TemplateCard): void => {
    if (!connection?.rpc?.call) return
    setPageError(null)
    void runAction(async () => {
      const result = await cloneCustomTemplate(connection, card.id, language)
      onTemplatesChange(result.templates)
      onNotify(t('templateCloneToast', { name: result.template.name }))
    }, setPageError)
  }

  const handleExport = (card: TemplateCard): void => {
    if (!connection?.rpc?.call) return
    setPageError(null)
    void runAction(async () => {
      const json = await exportCustomTemplate(connection, card.id, language)
      const filename = `${card.id}.json`
      const canDownload =
        typeof document !== 'undefined' &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function' &&
        typeof Blob !== 'undefined'
      if (canDownload) {
        const blob = new Blob([json], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = filename
        link.rel = 'noopener'
        document.body.appendChild(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
        onNotify(t('templateExportedToast', { name: card.name }))
      } else if (await copyText(json)) {
        onNotify(t('templateExportedToast', { name: card.name }))
      } else {
        setPageError(t('templateImportFileError'))
      }
    }, setPageError)
  }

  const handleDeleteConfirm = (): void => {
    if (!connection?.rpc?.call || !deleteTarget) return
    const target = deleteTarget
    void runAction(async () => {
      const next = await deleteCustomTemplate(connection, target.id)
      onTemplatesChange(next)
      setDeleteTarget(null)
      onNotify(t('templateDeletedToast', { name: target.name }))
    }, setPageError)
  }

  const handleSave = (event?: { preventDefault: () => void }): void => {
    event?.preventDefault()
    if (!connection?.rpc?.call || !editor) return
    if (draft.name.trim().length === 0) {
      setEditorError(t('templateEditorNameRequired'))
      return
    }
    const input = inputFromDraft(draft, editor.template?.id)
    setEditorError(null)
    void runAction(async () => {
      const result = await saveCustomTemplate(connection, input)
      onTemplatesChange(result.templates)
      setEditor(null)
      onNotify(t('templateSavedToast'))
    }, setEditorError)
  }

  const handleImport = (event?: { preventDefault: () => void }): void => {
    event?.preventDefault()
    if (!connection?.rpc?.call) return
    if (importText.trim().length === 0) {
      setImportError(t('templateImportEmpty'))
      return
    }
    setImportError(null)
    void runAction(async () => {
      const result = await importCustomTemplate(connection, importText, language)
      onTemplatesChange(result.templates)
      setImportOpen(false)
      setImportText('')
      onNotify(t('templateImportedToast', { name: result.template.name }))
    }, setImportError)
  }

  const handleImportFile = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.currentTarget.files?.[0]
    if (!file) return
    setImportError(null)
    void file
      .text()
      .then((text) => setImportText(text))
      .catch(() => setImportError(t('templateImportFileError')))
    event.currentTarget.value = ''
  }

  const selectedCardIds = new Set([selectedTemplateId, selectedIterationTemplateId])

  const modalOpen = editor !== null || importOpen || deleteTarget !== null
  useEffect(() => {
    if (!onLeave || modalOpen || blocked) return
    const onPageKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      onLeave()
    }
    document.addEventListener('keydown', onPageKeyDown)
    return () => document.removeEventListener('keydown', onPageKeyDown)
  }, [blocked, modalOpen, onLeave])

  const promptFilterOptions: Array<{ value: PromptFilter; label: string }> = [
    { value: 'all', label: t('templateFilterAll') },
    { value: 'system', label: t('modeSystem') },
    { value: 'user', label: t('modeUser') },
  ]
  const purposeFilterOptions: Array<{ value: PurposeFilter; label: string }> = [
    { value: 'all', label: t('templateFilterAll') },
    { value: 'optimize', label: t('templatePurposeOptimize') },
    { value: 'iterate', label: t('templatePurposeIterate') },
    { value: 'evaluate', label: t('templatePurposeEvaluate') },
  ]

  const cardNodes = visibleCards.map((card) => {
    const custom = card.custom
    const locked = card.owner === 'builtin'
    const selected = selectedCardIds.has(card.id)
    return h(
      'article',
      {
        key: card.id,
        className: selected ? 'po-tmcard po-is-on' : 'po-tmcard',
        'data-testid': `template-card-${card.id}`,
        'data-selected': selected ? 'true' : undefined,
      },
      h(
        'div',
        { className: 'po-tmtags' },
        h('span', { className: 'po-badge po-badge-dim' }, promptTypeLabel(t, card.templateType)),
        h('span', { className: 'po-badge po-badge-info' }, purposeKey(t, templateTypePurpose(card.templateType))),
        h(
          'span',
          { className: 'po-badge po-badge-ghost' },
          card.owner === 'custom' ? t('templateLabelCustom') : t('templateBuiltinTag'),
        ),
      ),
      h('h3', { className: 'po-tmname' }, card.name),
      h('p', { className: 'po-tmdesc' }, card.description),
      h(
        'div',
        { className: 'po-tmfoot' },
        h(
          Button,
          {
            size: 'xs',
            testId: `template-clone-${card.id}`,
            disabled: busy || !connection?.rpc?.call,
            onClick: () => handleClone(card),
          },
          t('templateClone'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'po-linkbtn',
            'data-testid': `template-edit-${card.id}`,
            disabled: busy || locked || !connection?.rpc?.call,
            title: locked ? t('templateLocked') : undefined,
            onClick: () => custom && openEdit(custom),
          },
          t('templateEdit'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'po-linkbtn po-btn-danger-text',
            'data-testid': `template-delete-${card.id}`,
            disabled: busy || locked || !connection?.rpc?.call,
            title: locked ? t('templateLocked') : undefined,
            onClick: () => custom && setDeleteTarget(custom),
          },
          t('templateDelete'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'po-linkbtn',
            'data-testid': `template-export-${card.id}`,
            disabled: busy || !connection?.rpc?.call,
            onClick: () => handleExport(card),
          },
          t('templateExport'),
        ),
      ),
    )
  })

  const editorModal = editor
    ? h(
        Modal,
        {
          t,
          title: editor.mode === 'create' ? t('templateEditorCreateTitle') : t('templateEditorEditTitle'),
          onClose: closeEditor,
          busy,
          testId: 'templates-editor',
        },
        h(
          'form',
          { className: 'po-settings-form po-tpl-form', onSubmit: handleSave },
          editorError ? h(Banner, { tone: 'error' }, editorError) : null,
          h(
            'label',
            { className: 'po-setfield' },
            h('span', { className: 'po-setlabel' }, t('templateEditorName')),
            h('input', {
              value: draft.name,
              maxLength: 120,
              'data-autofocus': true,
              'data-testid': 'template-editor-name',
              onChange: (event: ChangeEvent<HTMLInputElement>) => {
                const value = event.currentTarget.value
                setDraft((current) => ({ ...current, name: value }))
              },
            }),
          ),
          h(
            'label',
            { className: 'po-setfield' },
            h('span', { className: 'po-setlabel' }, t('templateEditorDescription')),
            h('textarea', {
              value: draft.description,
              rows: 2,
              maxLength: 1000,
              'data-testid': 'template-editor-description',
              onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
                const value = event.currentTarget.value
                setDraft((current) => ({ ...current, description: value }))
              },
            }),
          ),
          h(
            'label',
            { className: 'po-setfield' },
            h('span', { className: 'po-setlabel' }, t('templateEditorType')),
            h(
              'select',
              {
                value: draft.templateType,
                'data-testid': 'template-editor-type',
                onChange: (event: ChangeEvent<HTMLSelectElement>) => {
                  const value = event.currentTarget.value as CustomTemplateType
                  setDraft((current) => ({ ...current, templateType: value }))
                },
              },
              CUSTOM_TEMPLATE_TYPES.map((type) => h('option', { key: type, value: type }, templateTypeKey(t, type))),
            ),
          ),
          draft.templateType === 'evaluate'
            ? h(
                'label',
                { className: 'po-setfield' },
                h('span', { className: 'po-setlabel' }, t('templateEditorEvaluateBody')),
                h('textarea', {
                  value: draft.bodyText,
                  rows: 4,
                  'data-testid': 'template-editor-body',
                  onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
                    const value = event.currentTarget.value
                    setDraft((current) => ({ ...current, bodyText: value }))
                  },
                }),
                h('p', { className: 'po-sethint' }, t('templateEditorEvaluateHint')),
              )
            : h(
                'div',
                { className: 'po-setfield' },
                h(
                  'div',
                  { className: 'po-tpl-bodymode' },
                  h('span', { className: 'po-setlabel' }, t('templateEditorBodyMode')),
                  h(
                    'div',
                    { className: 'po-seg', role: 'group', 'aria-label': t('templateEditorBodyMode') },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: draft.bodyMode === 'text' ? 'po-is-on' : undefined,
                        'aria-pressed': draft.bodyMode === 'text',
                        'data-testid': 'template-editor-body-text',
                        onClick: () => setDraft((current) => ({ ...current, bodyMode: 'text' })),
                      },
                      t('templateEditorBodyText'),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: draft.bodyMode === 'messages' ? 'po-is-on' : undefined,
                        'aria-pressed': draft.bodyMode === 'messages',
                        'data-testid': 'template-editor-body-messages',
                        onClick: () => setDraft((current) => ({ ...current, bodyMode: 'messages' })),
                      },
                      t('templateEditorBodyMessages'),
                    ),
                  ),
                ),
                draft.bodyMode === 'text'
                  ? h('textarea', {
                      value: draft.bodyText,
                      rows: 5,
                      'data-testid': 'template-editor-body',
                      'aria-label': t('templateEditorBody'),
                      onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
                        const value = event.currentTarget.value
                        setDraft((current) => ({ ...current, bodyText: value }))
                      },
                    })
                  : h(
                      'div',
                      { className: 'po-tpl-messages' },
                      draft.messages.length === 0 ? h('p', { className: 'po-sethint' }, t('templateEditorBody')) : null,
                      draft.messages.map((message, index) =>
                        h(
                          'div',
                          { className: 'po-tpl-msgrow', key: index },
                          h(
                            'select',
                            {
                              value: message.role,
                              'aria-label': t('templateEditorRole'),
                              'data-testid': `template-editor-message-role-${index}`,
                              onChange: (event: ChangeEvent<HTMLSelectElement>) => {
                                const value = event.currentTarget.value as TemplateMessageRole
                                setDraft((current) => ({
                                  ...current,
                                  messages: current.messages.map((item, itemIndex) =>
                                    itemIndex === index ? { ...item, role: value } : item,
                                  ),
                                }))
                              },
                            },
                            TEMPLATE_MESSAGE_ROLES.map((role) => h('option', { key: role, value: role }, role)),
                          ),
                          h('textarea', {
                            value: message.content,
                            rows: 2,
                            'aria-label': t('templateEditorMessageContent'),
                            'data-testid': `template-editor-message-content-${index}`,
                            onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
                              const value = event.currentTarget.value
                              setDraft((current) => ({
                                ...current,
                                messages: current.messages.map((item, itemIndex) =>
                                  itemIndex === index ? { ...item, content: value } : item,
                                ),
                              }))
                            },
                          }),
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'po-linkbtn po-btn-danger-text',
                              'aria-label': t('templateEditorRemoveMessage'),
                              'data-testid': `template-editor-message-remove-${index}`,
                              onClick: () =>
                                setDraft((current) => ({
                                  ...current,
                                  messages: current.messages.filter((_, itemIndex) => itemIndex !== index),
                                })),
                            },
                            '×',
                          ),
                        ),
                      ),
                      h(
                        Button,
                        {
                          size: 'xs',
                          variant: 'ghost',
                          testId: 'template-editor-add-message',
                          onClick: () =>
                            setDraft((current) => ({
                              ...current,
                              messages: [...current.messages, { role: 'system', content: '' }],
                            })),
                        },
                        t('templateEditorAddMessage'),
                      ),
                    ),
                h('p', { className: 'po-sethint' }, t('templateEditorBodyHint')),
              ),
          draft.templateType === 'evaluate'
            ? null
            : h(
                'div',
                { className: 'po-setfield' },
                h('span', { className: 'po-setlabel' }, t('templateEditorVariables')),
                draft.variables.map((variable, index) =>
                  h(
                    'div',
                    { className: 'po-tpl-varrow', key: index },
                    h('input', {
                      value: variable.name,
                      placeholder: t('templateEditorVariableName'),
                      'aria-label': t('templateEditorVariableName'),
                      'data-testid': `template-editor-variable-name-${index}`,
                      onChange: (event: ChangeEvent<HTMLInputElement>) => {
                        const value = event.currentTarget.value
                        setDraft((current) => ({
                          ...current,
                          variables: current.variables.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, name: value } : item,
                          ),
                        }))
                      },
                    }),
                    h('input', {
                      value: variable.defaultValue,
                      placeholder: t('templateEditorVariableDefault'),
                      'aria-label': t('templateEditorVariableDefault'),
                      'data-testid': `template-editor-variable-default-${index}`,
                      onChange: (event: ChangeEvent<HTMLInputElement>) => {
                        const value = event.currentTarget.value
                        setDraft((current) => ({
                          ...current,
                          variables: current.variables.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, defaultValue: value } : item,
                          ),
                        }))
                      },
                    }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'po-linkbtn po-btn-danger-text',
                        'aria-label': t('templateEditorRemoveVariable'),
                        'data-testid': `template-editor-variable-remove-${index}`,
                        onClick: () =>
                          setDraft((current) => ({
                            ...current,
                            variables: current.variables.filter((_, itemIndex) => itemIndex !== index),
                          })),
                      },
                      '×',
                    ),
                  ),
                ),
                h(
                  Button,
                  {
                    size: 'xs',
                    variant: 'ghost',
                    testId: 'template-editor-add-variable',
                    onClick: () =>
                      setDraft((current) => ({
                        ...current,
                        variables: [...current.variables, { name: '', defaultValue: '' }],
                      })),
                  },
                  t('templateEditorAddVariable'),
                ),
              ),
          h(
            'div',
            { className: 'po-settings-foot' },
            h(
              Button,
              { testId: 'template-editor-cancel', disabled: busy, onClick: closeEditor },
              t('templateEditorCancel'),
            ),
            h(
              Button,
              { type: 'submit', variant: 'primary', testId: 'template-editor-save', disabled: busy },
              busy ? t('templateEditorSaving') : t('templateEditorSave'),
            ),
          ),
        ),
      )
    : null

  const importModal = importOpen
    ? h(
        Modal,
        { t, title: t('templateImportTitle'), onClose: closeImport, busy, testId: 'templates-import-dialog' },
        h(
          'form',
          { className: 'po-settings-form po-tpl-form', onSubmit: handleImport },
          h('p', { className: 'po-settings-desc' }, t('templateImportDesc')),
          importError ? h(Banner, { tone: 'error' }, importError) : null,
          h(
            'label',
            { className: 'po-setfield' },
            h('span', { className: 'po-setlabel' }, t('templateImportJsonLabel')),
            h('textarea', {
              value: importText,
              rows: 8,
              className: 'po-tpl-json',
              'data-autofocus': true,
              'data-testid': 'template-import-json',
              onChange: (event: ChangeEvent<HTMLTextAreaElement>) => setImportText(event.currentTarget.value),
            }),
          ),
          h(
            'div',
            { className: 'po-tpl-filerow' },
            h('input', {
              ref: fileInputRef,
              type: 'file',
              accept: '.json,application/json',
              'aria-label': t('templateImportReadFile'),
              'data-testid': 'template-import-file',
              onChange: handleImportFile,
            }),
            h(
              Button,
              {
                size: 'xs',
                testId: 'template-import-file-button',
                onClick: () => fileInputRef.current?.click(),
              },
              t('templateImportFileLabel'),
            ),
          ),
          h(
            'div',
            { className: 'po-settings-foot' },
            h(
              Button,
              { testId: 'template-import-cancel', disabled: busy, onClick: closeImport },
              t('templateEditorCancel'),
            ),
            h(
              Button,
              { type: 'submit', variant: 'primary', testId: 'template-import-confirm', disabled: busy },
              busy ? t('templateImporting') : t('templateImportConfirm'),
            ),
          ),
        ),
      )
    : null

  const deleteModal = deleteTarget
    ? h(
        Modal,
        {
          t,
          title: t('templateDeleteConfirmTitle'),
          onClose: closeDelete,
          busy,
          testId: 'templates-delete-dialog',
        },
        h(
          'div',
          { className: 'po-settings-form' },
          h('p', { className: 'po-settings-desc' }, t('templateDeleteConfirmDesc')),
          h('p', { className: 'po-tpl-deletename' }, deleteTarget.name),
          h(
            'div',
            { className: 'po-settings-foot' },
            h(
              Button,
              { testId: 'template-delete-cancel', disabled: busy, onClick: closeDelete },
              t('templateEditorCancel'),
            ),
            h(
              Button,
              {
                variant: 'danger',
                testId: 'template-delete-confirm',
                disabled: busy,
                onClick: handleDeleteConfirm,
              },
              t('templateDeleteConfirm'),
            ),
          ),
        ),
      )
    : null

  return h(
    'div',
    { className: 'po-scroll' },
    h(
      'div',
      { className: 'po-scroll-body' },
      h(
        'div',
        { className: 'po-page po-tplpage', 'data-testid': 'templates-page' },
        h('p', { className: 'po-eyebrow' }, t('templateLibraryEyebrow')),
        h('h1', { className: 'po-pagetitle' }, t('navTemplates')),
        h(
          'div',
          { className: 'po-tpltoolbar' },
          h(
            'label',
            { className: 'po-histsearch po-tplsearch' },
            h(SearchIcon),
            h('input', {
              type: 'search',
              value: query,
              placeholder: t('templateSearch'),
              'aria-label': t('templateSearch'),
              'data-testid': 'template-library-search',
              onChange: (event: ChangeEvent<HTMLInputElement>) => setQuery(event.currentTarget.value),
            }),
          ),
          h(
            Button,
            {
              variant: 'primary',
              testId: 'templates-new',
              disabled: busy || !connection?.rpc?.call,
              onClick: openCreate,
            },
            t('templateNewButton'),
          ),
          h(
            Button,
            {
              testId: 'templates-import',
              disabled: busy || !connection?.rpc?.call,
              onClick: () => {
                setImportOpen(true)
                setImportError(null)
              },
            },
            t('templateImportButton'),
          ),
        ),
        pageError ? h(Banner, { tone: 'error' }, pageError) : null,
        h(
          'div',
          { className: 'po-tplfilters' },
          h(
            'div',
            { className: 'po-tplfilterrow', role: 'group', 'aria-label': t('templateFilterPromptType') },
            h('span', { className: 'po-tplfilterlabel' }, t('templateFilterPromptType')),
            promptFilterOptions.map((option) =>
              h(
                'button',
                {
                  key: option.value,
                  type: 'button',
                  className: promptFilter === option.value ? 'po-chip po-is-on' : 'po-chip',
                  'aria-pressed': promptFilter === option.value,
                  'data-testid': `template-filter-prompt-${option.value}`,
                  onClick: () => setPromptFilter(option.value),
                },
                option.label,
              ),
            ),
          ),
          h(
            'div',
            { className: 'po-tplfilterrow', role: 'group', 'aria-label': t('templateFilterPurpose') },
            h('span', { className: 'po-tplfilterlabel' }, t('templateFilterPurpose')),
            purposeFilterOptions.map((option) =>
              h(
                'button',
                {
                  key: option.value,
                  type: 'button',
                  className: purposeFilter === option.value ? 'po-chip po-is-on' : 'po-chip',
                  'aria-pressed': purposeFilter === option.value,
                  'data-testid': `template-filter-purpose-${option.value}`,
                  onClick: () => setPurposeFilter(option.value),
                },
                option.label,
              ),
            ),
          ),
        ),
        cardNodes.length > 0
          ? h('div', { className: 'po-tmgrid' }, cardNodes)
          : h(
              'div',
              { className: 'po-histempty po-tplempty' },
              h('p', { className: 'po-histemptysub' }, t('templateEmpty')),
            ),
        h('p', { className: 'po-tplfoot' }, t('templateLibraryFoot')),
      ),
    ),
    editorModal,
    importModal,
    deleteModal,
  )
}
