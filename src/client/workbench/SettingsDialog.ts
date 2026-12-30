import { createElement as h, useEffect, useRef, useState, type ReactNode } from 'react'
import { DEFAULT_TEMPLATE_BY_MODE, MAX_INPUT_CEILING, MAX_INPUT_FLOOR, type PromptMode } from '../../shared/contract.ts'
import { findTemplateMeta, localize, resolveDefaultTemplateId, templatesForMode } from '../../shared/template-meta.ts'
import type { RuntimeConfig } from '../api.ts'
import type { Translate } from '../locales.ts'
import { Banner, Button, Switch } from '../primitives/index.ts'

export type SettingsDialogProps = {
  t: Translate
  language: 'zh' | 'en'
  open: boolean
  config: RuntimeConfig
  onClose: () => void
  onSave: (patch: RuntimeConfig) => Promise<{ ok: boolean; error?: string }>
  onNotify: (message: string) => void
}

type Draft = {
  defaultMode: PromptMode
  defaultTemplateId: string
  maxInputText: string
  persistHistory: boolean
}

function draftFrom(config: RuntimeConfig): Draft {
  return {
    defaultMode: config.defaultMode,
    defaultTemplateId: config.defaultTemplateId,
    maxInputText: String(config.maxInputChars),
    persistHistory: config.persistHistory,
  }
}

function parseMaxInput(text: string): number | null {
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  if (!Number.isInteger(value) || value < MAX_INPUT_FLOOR || value > MAX_INPUT_CEILING) return null
  return value
}

/**
 * 工作台设置对话框：编辑四项运行配置（默认类型、默认模板、输入上限、历史保留），
 * 打开时以当前配置为草稿，保存经宿主 configEditor 写回，失败保留草稿并就地提示。
 */
export function SettingsDialog({
  t,
  language,
  open,
  config,
  onClose,
  onSave,
  onNotify,
}: SettingsDialogProps): ReactNode {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(config))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const modeRef = useRef<HTMLSelectElement | null>(null)

  useEffect(() => {
    if (!open) return
    setDraft(draftFrom(config))
    setError(null)
    const previous = document.activeElement as HTMLElement | null
    const timer = window.setTimeout(() => modeRef.current?.focus(), 0)
    return () => {
      window.clearTimeout(timer)
      if (previous && typeof previous.focus === 'function' && previous.isConnected) previous.focus()
    }
    // 只在打开瞬间以当时的配置初始化草稿；保存中的实时配置变化不覆盖用户输入。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !saving) {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, saving, onClose])

  if (!open) return null

  const templateMeta = findTemplateMeta(draft.defaultTemplateId)
  const templateModeMatches = templateMeta?.purpose === 'optimize' && templateMeta.mode === draft.defaultMode
  const parsedMax = parseMaxInput(draft.maxInputText)
  const invalidMax = parsedMax === null
  const templates = templatesForMode(draft.defaultMode)

  const changeMode = (mode: PromptMode): void => {
    setDraft((current) => {
      if (current.defaultMode === mode) return current
      const currentMeta = findTemplateMeta(current.defaultTemplateId)
      const templateId =
        currentMeta && currentMeta.purpose === 'optimize' && currentMeta.mode === mode
          ? current.defaultTemplateId
          : DEFAULT_TEMPLATE_BY_MODE[mode]
      return { ...current, defaultMode: mode, defaultTemplateId: templateId }
    })
  }

  const submit = (): void => {
    if (saving || parsedMax === null) return
    const next: RuntimeConfig = {
      defaultMode: draft.defaultMode,
      defaultTemplateId: resolveDefaultTemplateId(draft.defaultMode, draft.defaultTemplateId),
      maxInputChars: parsedMax,
      persistHistory: draft.persistHistory,
    }
    setSaving(true)
    setError(null)
    void onSave(next)
      .then((result) => {
        if (result.ok) {
          onNotify(t('settingsSavedToast'))
          onClose()
        } else {
          setError(result.error ?? t('errorInternal'))
        }
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error && reason.message.trim() ? reason.message.trim() : t('errorInternal'))
      })
      .finally(() => setSaving(false))
  }

  return h(
    'div',
    {
      className: 'po-settings-overlay',
      onMouseDown: (event: { target: unknown; currentTarget: unknown }) => {
        if (event.target === event.currentTarget && !saving) onClose()
      },
    },
    h(
      'div',
      {
        className: 'po-settings-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'po-settings-title',
        ref: dialogRef,
        tabIndex: -1,
      },
      h(
        'header',
        { className: 'po-settings-head' },
        h('h2', { id: 'po-settings-title' }, t('settingsTitle')),
        h(
          'button',
          {
            type: 'button',
            className: 'po-settings-close',
            'aria-label': t('settingsClose'),
            disabled: saving,
            onClick: onClose,
          },
          '×',
        ),
      ),
      h('p', { className: 'po-settings-desc' }, t('settingsDesc')),
      error ? h(Banner, { tone: 'error', role: 'alert' }, t('settingsSaveError', { reason: error })) : null,
      h(
        'form',
        {
          className: 'po-settings-form',
          onSubmit: (event: { preventDefault(): void }) => {
            event.preventDefault()
            submit()
          },
        },
        h(
          'div',
          { className: 'po-setfield' },
          h('label', { className: 'po-setlabel', htmlFor: 'po-set-mode' }, t('settingsDefaultMode')),
          h(
            'select',
            {
              id: 'po-set-mode',
              ref: modeRef,
              value: draft.defaultMode,
              disabled: saving,
              onChange: (event: { currentTarget: { value: string } }) =>
                changeMode(event.currentTarget.value === 'system' ? 'system' : 'user'),
            },
            h('option', { value: 'user' }, t('modeUser')),
            h('option', { value: 'system' }, t('modeSystem')),
          ),
        ),
        h(
          'div',
          { className: 'po-setfield' },
          h('label', { className: 'po-setlabel', htmlFor: 'po-set-template' }, t('settingsDefaultTemplate')),
          h(
            'select',
            {
              id: 'po-set-template',
              value: templateModeMatches
                ? draft.defaultTemplateId
                : (templates[0]?.id ?? DEFAULT_TEMPLATE_BY_MODE[draft.defaultMode]),
              disabled: saving,
              onChange: (event: { currentTarget: { value: string } }) => {
                const value = event.currentTarget.value
                setDraft((current) => ({ ...current, defaultTemplateId: value }))
              },
            },
            ...templates.map((template) =>
              h('option', { key: template.id, value: template.id }, localize(template.name, language)),
            ),
          ),
        ),
        h(
          'div',
          { className: 'po-setfield' },
          h('label', { className: 'po-setlabel', htmlFor: 'po-set-max' }, t('settingsMaxInput')),
          h('input', {
            id: 'po-set-max',
            type: 'number',
            min: MAX_INPUT_FLOOR,
            max: MAX_INPUT_CEILING,
            step: 1,
            inputMode: 'numeric',
            value: draft.maxInputText,
            disabled: saving,
            'aria-invalid': invalidMax ? 'true' : undefined,
            'aria-describedby': 'po-set-max-hint',
            onChange: (event: { currentTarget: { value: string } }) => {
              const value = event.currentTarget.value
              setDraft((current) => ({ ...current, maxInputText: value }))
            },
          }),
          invalidMax
            ? h(
                'p',
                { className: 'po-seterror', id: 'po-set-max-hint', role: 'alert' },
                t('settingsMaxInputInvalid', { min: MAX_INPUT_FLOOR, max: MAX_INPUT_CEILING }),
              )
            : h(
                'p',
                { className: 'po-sethint', id: 'po-set-max-hint' },
                t('settingsMaxInputHint', { min: MAX_INPUT_FLOOR, max: MAX_INPUT_CEILING }),
              ),
        ),
        h(
          'div',
          { className: 'po-setfield' },
          h(
            'div',
            { className: 'po-setswitchrow' },
            h(Switch, {
              id: 'po-set-persist',
              checked: draft.persistHistory,
              disabled: saving,
              label: t('settingsPersist'),
              onChange: (next: boolean) => setDraft((current) => ({ ...current, persistHistory: next })),
            }),
            h(
              'span',
              { className: 'po-setstate' },
              draft.persistHistory ? t('settingsPersistOn') : t('settingsPersistOff'),
            ),
          ),
          h('p', { className: 'po-sethint' }, t('settingsPersistHint')),
        ),
        h(
          'footer',
          { className: 'po-settings-foot' },
          h(Button, { type: 'button', variant: 'default', disabled: saving, onClick: onClose }, t('settingsCancel')),
          h(
            Button,
            { type: 'submit', variant: 'primary', disabled: saving || invalidMax, 'aria-busy': saving || undefined },
            saving ? t('settingsSaving') : t('settingsSave'),
          ),
        ),
      ),
    ),
  )
}
