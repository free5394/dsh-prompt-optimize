import { createElement as h, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { INPUT_LIMITS } from '../../shared/contract.ts'
import { localize, type TemplateVariableMeta } from '../../shared/template-meta.ts'
import { activeVersion, type WorkbenchState } from '../../core/state/workbench.ts'
import { isEdited } from '../../core/state/versions.ts'
import type { StaticCheckResult } from '../../core/static/precheck.ts'
import type { Translate } from '../locales.ts'
import { Button, Collapsible, Panel, PanelHead } from '../primitives/index.ts'
import { PrecheckRow } from './PrecheckRow.ts'
import type { QuickEntryRequest } from './controller.ts'

export type InputPaneProps = {
  t: Translate
  language: 'zh' | 'en'
  state: WorkbenchState
  variables: readonly TemplateVariableMeta[]
  maxInputChars: number
  running: boolean
  overLimit: boolean
  focusTooLong: boolean
  startable: boolean
  samplePills: ReactNode
  precheck: StaticCheckResult
  onInputChange: (input: string) => void
  onVariableChange: (name: string, value: string) => void
  onFocusBriefChange: (focusBrief: string) => void
  /** 聚焦说明展开信号：每次递增都以展开态重挂折叠区，随后仍由用户手动控制。 */
  focusReveal?: number
  onPaste: () => void
  onClear: () => void
  onStart: () => void
  onStop: () => void
  onEvaluateOnly: () => void
  /** 从对话快捷入口带入并冻结的草稿快照；未带入时为 null（不显示来源提示与恢复）。 */
  frozenDraft?: QuickEntryRequest | null
  /** 左栏提示里的「恢复」：把输入区恢复为冻结快照。 */
  onRestoreDraft?: () => void
}

/** 左栏输入区：原始提示词、零 Token 示例、变量与聚焦说明折叠区及主操作行。 */
export function InputPane({
  t,
  language,
  state,
  variables,
  maxInputChars,
  running,
  overLimit,
  focusTooLong,
  startable,
  samplePills,
  precheck,
  onInputChange,
  onVariableChange,
  onFocusBriefChange,
  focusReveal = 0,
  onPaste,
  onClear,
  onStart,
  onStop,
  onEvaluateOnly,
  frozenDraft = null,
  onRestoreDraft,
}: InputPaneProps): ReactNode {
  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      onStart()
    }
  }

  const customizedCount = variables.reduce((count, variable) => {
    const current = state.variables[variable.name]
    const defaultValue = localize(variable.defaultValue, language)
    if (current !== undefined && current.trim() !== '' && current.trim() !== defaultValue) return count + 1
    return count
  }, 0)
  const variablesSummary =
    customizedCount > 0
      ? t('variablesCustomizedSummary', { count: variables.length, customized: customizedCount })
      : t('variablesSummary', { count: variables.length })
  const maxFormatted = maxInputChars.toLocaleString('en-US')
  const hasResult = (state.chain?.versions.length ?? 0) > 0
  const currentVersion = activeVersion(state)
  const runHint = running
    ? t('runningTitle')
    : state.phase === 'error'
      ? t('runHintError')
      : currentVersion && isEdited(currentVersion)
        ? t('runHintEdited')
        : currentVersion?.aborted
          ? t('runHintStopped')
          : hasResult
            ? t('runHintResult')
            : t('defaultPathHint')
  const focusMeta =
    state.focusBrief.trim().length > 0
      ? t('inputHint', {
          count: state.focusBrief.length.toLocaleString('en-US'),
          max: INPUT_LIMITS.maxFocusBriefChars.toLocaleString('en-US'),
        })
      : t('focusMeta')

  return h(
    'div',
    { className: 'po-wb-left' },
    h(
      Panel,
      { className: 'po-panel-input', labelledBy: 'po-input-label' },
      h(PanelHead, {
        stamp: '01',
        title: t('inputLabel'),
        titleId: 'po-input-label',
        hint: frozenDraft ? t('quickEntrySourceHint') : undefined,
        trailing: frozenDraft
          ? h(
              'button',
              {
                type: 'button',
                className: 'po-linkbtn',
                'data-testid': 'draft-restore',
                disabled: running,
                onClick: onRestoreDraft,
              },
              t('quickEntryRestore'),
            )
          : undefined,
      }),
      h(
        'div',
        { className: overLimit ? 'po-textarea-shell po-is-over' : 'po-textarea-shell' },
        h('textarea', {
          id: 'po-input',
          'data-testid': 'input-textarea',
          value: state.input,
          rows: 8,
          spellCheck: false,
          placeholder: t('inputPlaceholder', { max: maxFormatted }),
          'aria-invalid': overLimit ? true : undefined,
          'aria-describedby': 'po-input-hint',
          onChange: (event: ChangeEvent<HTMLTextAreaElement>) => onInputChange(event.currentTarget.value),
          onKeyDown: handleInputKeyDown,
        }),
        h(
          'div',
          { className: 'po-field-foot' },
          h(
            'span',
            { id: 'po-input-hint', className: overLimit ? 'po-counter po-over' : 'po-counter' },
            t('inputHint', {
              count: state.input.length.toLocaleString('en-US'),
              max: maxFormatted,
            }),
          ),
          overLimit
            ? h(
                'span',
                { className: 'po-overhint', role: 'alert' },
                t('inputOverHint', { over: (state.input.length - maxInputChars).toLocaleString('en-US') }),
              )
            : null,
          h(
            'span',
            { className: 'po-pushright' },
            h('button', { type: 'button', className: 'po-linkbtn', onClick: onPaste }, t('paste')),
            h('button', { type: 'button', className: 'po-linkbtn', onClick: onClear, disabled: running }, t('clear')),
          ),
        ),
      ),
      !hasResult && !running ? samplePills : null,
      h(
        Collapsible,
        {
          summary: [
            t('variablesTitle'),
            ' ',
            ...variables.map((variable) => h('code', { key: variable.name }, `{{${variable.name}}}`)),
          ],
          meta: variablesSummary,
        },
        variables.map((variable) => {
          const defaultValue = localize(variable.defaultValue, language)
          return h(
            'label',
            { key: variable.name, className: 'po-mini-field' },
            h('span', null, localize(variable.label, language)),
            h('input', {
              type: 'text',
              className: 'po-mini-input',
              value: state.variables[variable.name] ?? defaultValue,
              onChange: (event: ChangeEvent<HTMLInputElement>) =>
                onVariableChange(variable.name, event.currentTarget.value),
            }),
          )
        }),
      ),
      h(
        Collapsible,
        { key: `focus-${focusReveal}`, summary: t('focusLabel'), meta: focusMeta, defaultOpen: focusReveal > 0 },
        h('textarea', {
          value: state.focusBrief,
          placeholder: t('focusPlaceholder'),
          'aria-label': t('focusLabel'),
          'aria-invalid': focusTooLong ? true : undefined,
          onChange: (event: ChangeEvent<HTMLTextAreaElement>) => onFocusBriefChange(event.currentTarget.value),
        }),
        focusTooLong
          ? h(
              'span',
              { className: 'po-overhint', role: 'alert' },
              t('focusTooLong', { max: INPUT_LIMITS.maxFocusBriefChars }),
            )
          : null,
      ),
      h(PrecheckRow, { t, precheck, testId: 'input-precheck' }),
      h(
        'div',
        { className: 'po-actionrow' },
        h(
          Button,
          {
            // 原型 runBtn 仅空态用主色；出结果后退回默认轮廓，停止生成仍用危险色。
            variant: running ? 'danger' : hasResult ? 'default' : 'primary',
            size: running ? 'default' : 'lg',
            onClick: running ? onStop : onStart,
            disabled: !running && !startable,
            testId: running ? 'input-stop' : 'input-start',
          },
          running ? t('stop') : t('submit'),
          running ? null : h('span', { className: 'po-kbd' }, 'Ctrl ↵'),
        ),
        running
          ? null
          : h(
              Button,
              {
                variant: 'ghost',
                onClick: onEvaluateOnly,
                disabled: state.input.trim().length === 0 || overLimit,
                testId: 'input-evaluate',
              },
              t('evaluateOnly'),
            ),
        h('span', { className: 'po-hint' }, runHint),
      ),
    ),
  )
}
