import { createElement as h, type ChangeEvent, type ReactNode } from 'react'
import type { CatalogModel, ModelSelection, PromptMode } from '../../shared/contract.ts'
import type { TemplateMeta } from '../../shared/template-meta.ts'
import type { Translate } from '../locales.ts'
import { SegmentedControl } from '../primitives/index.ts'
import { TemplateDropdown } from './TemplateDropdown.ts'

export type ControlBarProps = {
  t: Translate
  language: 'zh' | 'en'
  mode: PromptMode
  templates: readonly TemplateMeta[]
  selectedTemplateId: string
  selectedTemplateMeta: TemplateMeta | undefined
  models: readonly CatalogModel[]
  modelIndex: number
  defaultModel: ModelSelection | null
  onSelectMode: (mode: PromptMode) => void
  onSelectTemplate: (templateId: string) => void
  onModelChange: (model: CatalogModel | null) => void
}

function modelOptionLabel(providerName: string, name: string): string {
  return `${providerName} · ${name}`
}

/** 工作台控制条：提示词类型、优化模板下拉与宿主模型选择器。 */
export function ControlBar({
  t,
  language,
  mode,
  templates,
  selectedTemplateId,
  selectedTemplateMeta,
  models,
  modelIndex,
  defaultModel,
  onSelectMode,
  onSelectTemplate,
  onModelChange,
}: ControlBarProps): ReactNode {
  const modelValue = modelIndex >= 0 ? String(modelIndex) : ''
  const defaultModelEntry = defaultModel
    ? models.find((item) => item.provider === defaultModel.provider && item.model === defaultModel.model)
    : undefined
  const defaultModelLabel = defaultModel
    ? `${t('modelDefault')} · ${defaultModelEntry ? defaultModelEntry.name : defaultModel.model}`
    : t('modelDefault')

  const handleModelChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    const value = event.currentTarget.value
    if (value === '') {
      onModelChange(null)
      return
    }
    const selected = models[Number(value)]
    if (selected) onModelChange(selected)
  }

  return h(
    'div',
    { className: 'po-controlbar' },
    h(SegmentedControl<PromptMode>, {
      label: t('modeLabel'),
      value: mode,
      options: [
        { value: 'user', label: t('modeUser') },
        { value: 'system', label: t('modeSystem') },
      ],
      onChange: onSelectMode,
    }),
    h(TemplateDropdown, {
      t,
      language,
      mode,
      templates,
      selectedId: selectedTemplateId,
      selectedMeta: selectedTemplateMeta,
      onSelect: onSelectTemplate,
    }),
    h('span', { className: 'po-spacer' }),
    h(
      'label',
      { className: 'po-selectline' },
      h('span', null, t('modelLabel')),
      h(
        'select',
        { className: 'po-modelselect', value: modelValue, onChange: handleModelChange },
        h('option', { value: '' }, defaultModelLabel),
        models.map((item, index) =>
          h(
            'option',
            { key: `${item.provider}:${item.model}`, value: String(index) },
            modelOptionLabel(item.providerName, item.name),
          ),
        ),
      ),
    ),
  )
}
