import { createElement as h, type ReactNode } from 'react'
import type { diffTextByLines } from '../../core/diff/text-diff.ts'
import type { Translate } from '../locales.ts'

type DiffLine = ReturnType<typeof diffTextByLines>[number]

/** 词/字级片段渲染：same 为纯文本，del 用 del.po-diffmark-del，add 用 ins.po-diffmark-add。 */
function renderLineSegments(line: DiffLine): ReactNode {
  if (line.type === 'same') return line.text
  return line.segments.map((segment, index) =>
    segment.type === 'same'
      ? h('span', { key: index }, segment.text)
      : h(
          segment.type === 'add' ? 'ins' : 'del',
          { key: index, className: segment.type === 'add' ? 'po-diffmark-add' : 'po-diffmark-del' },
          segment.text,
        ),
  )
}

export type DiffLinesProps = {
  t: Translate
  lines: readonly DiffLine[]
  ariaLabel?: string
  /** 调用方已用 filterVisibleDiffLines 过滤过时传入 true，避免重复过滤。 */
  filtered?: boolean
}

/** 共享语义化差异行：整行淡底色 + 行首符号 + ins/del 词级高亮 + 屏幕阅读器增删提示。 */
/**
 * 只隐藏「形态上无实际增删」的行：纯插入行不显示空删行，纯删除行不显示空增行，
 * 避免一句追加改动被渲染成「整行删除 + 整行新增」的噪音。核心 diff 数据保持可还原原文，仅在展示层过滤。
 */
export function filterVisibleDiffLines(lines: readonly DiffLine[]): DiffLine[] {
  return lines.filter(
    (line) =>
      (line.type !== 'del' || line.segments.some((segment) => segment.type === 'del')) &&
      (line.type !== 'add' || line.segments.some((segment) => segment.type === 'add')),
  )
}

export function DiffLines({ t, lines, ariaLabel, filtered }: DiffLinesProps): ReactNode {
  const visibleLines = filtered ? lines : filterVisibleDiffLines(lines)
  if (visibleLines.length === 0) return null
  return h(
    'div',
    { className: 'po-difflines', role: ariaLabel ? 'region' : undefined, 'aria-label': ariaLabel },
    visibleLines.map((line, index) =>
      h(
        'div',
        {
          key: index,
          className: `po-diffline po-diff-${line.type}`,
          'data-diff': line.type,
        },
        h(
          'span',
          { className: 'po-diffsign', 'aria-hidden': true },
          line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' ',
        ),
        line.type === 'same'
          ? null
          : h('span', { className: 'po-sr' }, line.type === 'add' ? t('diffAddedLabel') : t('diffRemovedLabel')),
        h('span', { className: 'po-difftext' }, renderLineSegments(line)),
      ),
    ),
  )
}
