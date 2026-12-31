import { createElement as h, useMemo, type ReactNode } from 'react'
import { diffTextByLines } from '../../core/diff/text-diff.ts'
import {
  diffTextsFor,
  findVersion,
  resolveDiffBase,
  type DiffBase,
  type VersionChain,
  type VersionNode,
} from '../../core/state/versions.ts'
import type { Translate } from '../locales.ts'
import { SegmentedControl } from '../primitives/index.ts'

export type DiffPanelProps = {
  t: Translate
  chain: VersionChain
  version: VersionNode
  edited: boolean
  diffBase: DiffBase
  onDiffBaseChange: (base: DiffBase) => void
}

/** 词/字级片段渲染：same 为纯文本，del 用 del.po-diffmark-del，add 用 ins.po-diffmark-add。 */
function renderLineSegments(line: ReturnType<typeof diffTextByLines>[number]): ReactNode {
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

/** Diff 面板：位于正文上方，按逻辑行展示整行淡底色与行首符号，行内精确高亮变动的词/字。 */
export function DiffPanel({ t, chain, version, edited, diffBase, onDiffBaseChange }: DiffPanelProps): ReactNode {
  // 按逻辑行分组；只在影响结果的输入（链、版本、基准）变化时重算，迭代输入框打字不会触发。
  const lines = useMemo(() => {
    const texts = diffTextsFor(chain, version, diffBase)
    return diffTextByLines(texts.before, texts.after)
  }, [chain, version, diffBase])

  const resolvedBase = resolveDiffBase(chain, version, diffBase)
  // 首版没有上一节点：不展示「上一版本」选项，避免两个基准解析为同一侧、点击看似无反应。
  const hasPrevious = !!version.previousId && !!findVersion(chain, version.previousId)
  const beforeLabel =
    resolvedBase.kind === 'original'
      ? t('versionOriginal')
      : resolvedBase.kind === 'generated'
        ? t('diffBaseGenerated')
        : `v${resolvedBase.previous.version}`
  const afterLabel = `v${version.version}${edited ? ` · ${t('badgeEdited')}` : ''}`
  // 只隐藏「形态上无实际增删」的行：纯插入行不显示空删行，纯删除行不显示空增行，
  // 避免一句追加改动被渲染成「整行删除 + 整行新增」的噪音。核心 diff 数据保持可还原原文，仅在展示层过滤。
  const visibleLines = lines.filter(
    (line) =>
      (line.type !== 'del' || line.segments.some((segment) => segment.type === 'del')) &&
      (line.type !== 'add' || line.segments.some((segment) => segment.type === 'add')),
  )
  const noDiff = visibleLines.every((line) => line.type === 'same')
  // 未微调的版本不存在「生成原文」基准；状态层已拒绝切入，这里再做一层展示兜底。
  const normalizedBase: DiffBase = !edited && diffBase === 'generated' ? 'previous' : diffBase
  const currentBase: DiffBase = !hasPrevious && normalizedBase === 'previous' ? 'original' : normalizedBase
  const options: { value: DiffBase; label: string }[] = []
  if (hasPrevious) options.push({ value: 'previous', label: t('diffBasePrevious') })
  options.push({ value: 'original', label: t('diffBaseOriginal') })
  if (edited) options.push({ value: 'generated', label: t('diffBaseGenerated') })

  return h(
    'div',
    { className: 'po-diffpanel' },
    h(
      'div',
      { className: 'po-diffhead' },
      h('strong', { className: 'po-difftitle' }, t('diffTitle', { before: beforeLabel, after: afterLabel })),
      h(SegmentedControl<DiffBase>, {
        label: t('diffBaseLabel'),
        value: currentBase,
        options,
        onChange: (value: DiffBase) => onDiffBaseChange(value),
      }),
    ),
    h(
      'div',
      { className: 'po-difflines', role: 'region', 'aria-label': t('diffAria') },
      noDiff
        ? h('p', { className: 'po-diffempty' }, t('diffEmpty'))
        : visibleLines.map((line, index) =>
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
    ),
  )
}
