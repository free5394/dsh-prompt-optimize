import { createElement as h, type ChangeEvent, type ReactNode } from 'react'
import { MAX_CHAIN_VERSIONS } from '../../shared/contract.ts'
import { applyPatchPlan, type PatchSkipReason } from '../../core/patch/apply.ts'
import { diffTextByLines } from '../../core/diff/text-diff.ts'
import type { PatchSuggestion } from '../../shared/evaluation.ts'
import type { MessageKey, Translate } from '../locales.ts'
import { Button } from '../primitives/index.ts'
import { DiffLines } from './DiffLines.ts'

const SKIP_REASON_KEYS: Record<PatchSkipReason, MessageKey> = {
  oldTextNotFound: 'patchSkipOldTextNotFound',
  occurrenceOutOfRange: 'patchSkipOccurrenceOutOfRange',
  noChange: 'patchSkipNoChange',
  duplicateId: 'patchSkipDuplicateId',
}

function patchReasonLabel(t: Translate, reason: PatchSkipReason): string {
  return t(SKIP_REASON_KEYS[reason])
}

export type PatchPlanSectionProps = {
  t: Translate
  language: 'zh' | 'en'
  patchPlan: readonly PatchSuggestion[]
  selectedIds: readonly string[]
  previewOpen: boolean
  readonly: boolean
  atCap: boolean
  busy: boolean
  targetText: string
  targetVersionId: string | null
  targetRefLabel: string
  nextVersionNumber: number
  onTogglePreview: () => void
  onTogglePatch: (id: string, checked: boolean) => void
  onApplyPatches: (versionId: string | null, text: string, appliedIds: string[]) => void
  onNotify: (message: string) => void
}

/** 评估补丁计划：勾选补丁、内联差异预览与一键应用为新版本。 */
export function PatchPlanSection({
  t,
  language,
  patchPlan,
  selectedIds,
  previewOpen,
  readonly,
  atCap,
  busy,
  targetText,
  targetVersionId,
  targetRefLabel,
  nextVersionNumber,
  onTogglePreview,
  onTogglePatch,
  onApplyPatches,
  onNotify,
}: PatchPlanSectionProps): ReactNode {
  const result = applyPatchPlan(targetText, patchPlan, [...selectedIds])
  const previewCaption = atCap
    ? t('evalPatchPreviewCapLimit', { from: targetRefLabel })
    : t('evalPatchPreviewCap', { from: targetRefLabel, target: nextVersionNumber })
  const handleApply = (): void => {
    if (selectedIds.length === 0 || atCap || busy) return
    const applied = applyPatchPlan(targetText, patchPlan, [...selectedIds])
    if (!applied.changed) {
      onNotify(t('evalPatchAllSkipped'))
      return
    }
    const titles = new Map(patchPlan.map((patch) => [patch.id, patch.title]))
    const open = language === 'zh' ? '（' : ' ('
    const close = language === 'zh' ? '）' : ')'
    const skippedDetail = applied.skipped
      .map(
        (outcome) =>
          `${titles.get(outcome.id) ?? outcome.id}${open}${patchReasonLabel(t, outcome.reason ?? 'oldTextNotFound')}${close}`,
      )
      .join(language === 'zh' ? '、' : ', ')
    const summary = t('evalPatchApplied', {
      applied: applied.applied.length,
      skipped: applied.skipped.length,
    })
    onNotify(skippedDetail ? `${summary}${open}${skippedDetail}${close}` : summary)
    onApplyPatches(
      targetVersionId,
      applied.text,
      applied.applied.map((outcome) => outcome.id),
    )
  }
  const preview = !previewOpen
    ? null
    : h(
        'div',
        {
          key: 'patch-preview',
          className: 'po-pppreview',
          'data-testid': 'eval-patch-preview-panel',
        },
        selectedIds.length === 0
          ? h('div', { className: 'po-diffempty' }, t('evalPatchPreviewEmpty'))
          : [
              h('div', { key: 'cap', className: 'po-ppcap' }, previewCaption),
              h(DiffLines, {
                key: 'lines',
                t,
                lines: diffTextByLines(targetText, result.text),
              }),
            ],
      )
  return h(
    'div',
    { key: 'patch-plan', className: 'po-pp', 'data-testid': 'eval-patch-plan' },
    h(
      'div',
      { className: 'po-pphead' },
      h('span', null, t('evalPatchHead', { count: patchPlan.length })),
      h(
        'button',
        {
          type: 'button',
          className: 'po-linkbtn po-push',
          'data-testid': 'eval-patch-preview',
          'aria-expanded': previewOpen,
          onClick: onTogglePreview,
        },
        previewOpen ? t('evalPatchPreviewHide') : t('evalPatchPreviewShow'),
      ),
    ),
    patchPlan.map((patch) =>
      h(
        'label',
        { key: patch.id, className: 'po-ppitem', 'data-testid': `eval-patch-item-${patch.id}` },
        h('input', {
          type: 'checkbox',
          'data-testid': `eval-patch-${patch.id}`,
          checked: selectedIds.includes(patch.id),
          disabled: readonly,
          onChange: (event: ChangeEvent<HTMLInputElement>) => onTogglePatch(patch.id, event.currentTarget.checked),
        }),
        h(
          'span',
          { className: 'po-pptext' },
          h('strong', null, patch.title),
          patch.description ? h('p', null, patch.description) : null,
        ),
      ),
    ),
    preview,
    readonly
      ? null
      : h(
          'div',
          { className: 'po-ppfoot' },
          h(
            Button,
            {
              variant: 'primary',
              onClick: handleApply,
              disabled: selectedIds.length === 0 || atCap || busy,
              testId: 'eval-patch-apply',
            },
            t('evalPatchApply'),
          ),
          h(
            'span',
            { className: 'po-dim' },
            atCap
              ? t('evalPatchCap', { max: MAX_CHAIN_VERSIONS })
              : t('evalPatchSelected', {
                  selected: selectedIds.length,
                  total: patchPlan.length,
                  target: nextVersionNumber,
                }),
          ),
        ),
  )
}
