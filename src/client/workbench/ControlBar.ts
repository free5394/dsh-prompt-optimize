import { createElement as h, type ReactNode } from 'react'
import type { CatalogModel, PromptMode } from '../../shared/contract.ts'
import type { TemplateMeta } from '../../shared/template-meta.ts'
import type { Translate } from '../locales.ts'
import { SegmentedControl } from '../primitives/index.ts'
import { ModelPicker } from './ModelPicker.ts'
import { TemplateDropdown } from './TemplateDropdown.ts'

export type ControlBarProps = {
  t: Translate
  language: 'zh' | 'en'
  mode: PromptMode
  templates: readonly TemplateMeta[]
  selectedTemplateId: string
  selectedTemplateMeta: TemplateMeta | undefined
  models: readonly CatalogModel[]
  selectedModel: CatalogModel | undefined
  reasoningEffort: string | null
  onSelectMode: (mode: PromptMode) => void
  onSelectTemplate: (templateId: string) => void
  onSelectModel: (selection: { provider: string; model: string; reasoningEffort: string | null }) => void
}

/** 工作台控制条：提示词类型、优化模板下拉与主模型图标入口。 */
export function ControlBar({
  t,
  language,
  mode,
  templates,
  selectedTemplateId,
  selectedTemplateMeta,
  models,
  selectedModel,
  reasoningEffort,
  onSelectMode,
  onSelectTemplate,
  onSelectModel,
}: ControlBarProps): ReactNode {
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
    h(ModelPicker, {
      t,
      models,
      selected: selectedModel,
      reasoningEffort,
      disabled: models.length === 0,
      onSelect: onSelectModel,
    }),
  )
}
