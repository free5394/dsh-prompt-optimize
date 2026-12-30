import {
  createElement as h,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { INPUT_LIMITS, MAX_CHAIN_VERSIONS, type PromptErrorCode } from '../../shared/contract.ts'
import { findTemplateMeta, localize } from '../../shared/template-meta.ts'
import {
  activeVersion,
  canStartIteration,
  isChainAtCap,
  isIterationFeedbackOverLimit,
  ORIGINAL_VERSION_ID,
  type WorkbenchState,
} from '../../core/state/workbench.ts'
import {
  diffTextsFor,
  effectiveContent,
  isEdited,
  resolveDiffBase,
  type DiffBase,
  type VersionNode,
} from '../../core/state/versions.ts'
import { diffText } from '../../core/diff/text-diff.ts'
import type { Translate } from '../locales.ts'
import { Badge, Banner, Button, Collapsible, ErrorCard, SegmentedControl, Tabs, Toast } from '../primitives/index.ts'
import type { CopyState } from './usePromptStream.ts'

export type ResultPaneProps = {
  t: Translate
  language: 'zh' | 'en'
  state: WorkbenchState
  running: boolean
  errorCode: PromptErrorCode | null
  errorMessage: string
  copyState: CopyState
  samplePills: ReactNode
  onRetry: () => void
  onCopy: () => void
  onIterate: () => void
  onIterationFeedbackChange: (feedback: string) => void
  onSelectVersion: (versionId: string) => void
  onSaveEdit: (versionId: string, text: string) => void
  onResetEdit: (versionId: string) => void
  onCopyChain: (versionId: string) => void
  onToggleDiff: (open?: boolean) => void
  onDiffBaseChange: (base: DiffBase) => void
}

/** 空态纸面 + 星芒插画；与原型一致，不使用额外装饰。 */
function EmptyArt({ label }: { label: string }): ReactNode {
  return h(
    'svg',
    { className: 'po-emptyart', viewBox: '0 0 112 112', role: 'img', 'aria-label': label },
    h('rect', {
      x: 27,
      y: 17,
      width: 58,
      height: 76,
      rx: 10,
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
    }),
    h('path', {
      d: 'M41 39h30M41 50h30M41 61h18',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
    }),
    h('path', {
      d: 'M85 22l3.2 8.6L97 34l-8.8 3.4L85 46l-3.2-8.6L73 34l8.8-3.4z',
      fill: 'currentColor',
      opacity: 0.7,
    }),
  )
}

function originLabel(t: Translate, version: VersionNode): string {
  if (version.source === 'iterate') return t('originIterate')
  if (version.source === 'copy') return t('originCopy')
  return t('originOptimize')
}

/** 右栏结果区：页签、空态、运行态、思考折叠、错误卡、版本链、微调、定向迭代、Diff 与指标页脚。 */
export function ResultPane({
  t,
  language,
  state,
  running,
  errorCode,
  errorMessage,
  copyState,
  samplePills,
  onRetry,
  onCopy,
  onIterate,
  onIterationFeedbackChange,
  onSelectVersion,
  onSaveEdit,
  onResetEdit,
  onCopyChain,
  onToggleDiff,
  onDiffBaseChange,
}: ResultPaneProps): ReactNode {
  const [editing, setEditing] = useState<{ versionId: string; draft: string } | null>(null)
  const [editError, setEditError] = useState(false)
  const [chainNotice, setChainNotice] = useState<string | null>(null)
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const chain = state.chain
  const version = activeVersion(state)
  const versions = chain?.versions ?? []
  const showStrip = !!chain && versions.length > 0
  const atCap = isChainAtCap(state)
  const editingVersion = editing && version && editing.versionId === version.id ? editing : null

  // Diff 为 O(n*m) 级 LCS：只在开关、基准、版本或微调草稿变化时重算，避免迭代输入每敲一键重跑。
  const diffTexts = useMemo(
    () => (state.diffOpen && version && chain && !editingVersion ? diffTextsFor(chain, version, state.diffBase) : null),
    [state.diffOpen, chain, version, state.diffBase, editingVersion],
  )
  const diffSegments = useMemo(() => (diffTexts ? diffText(diffTexts.before, diffTexts.after) : []), [diffTexts])

  // 切换版本或开始新运行时退出微调态，避免把草稿保存到别的版本上。
  useEffect(() => {
    setEditing(null)
    setEditError(false)
  }, [state.activeVersionId, running])

  useEffect(
    () => () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    },
    [],
  )

  const showChainNotice = (message: string): void => {
    setChainNotice(message)
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => setChainNotice(null), 3200)
  }

  const showEmpty =
    state.phase === 'idle' && state.output.length === 0 && state.reasoning.length === 0 && state.errorCode === null

  let pane: ReactNode
  if (showEmpty) {
    pane = h(
      'div',
      { className: 'po-pane po-pane-empty' },
      h(EmptyArt, { label: t('emptyArtAria') }),
      h('h2', { className: 'po-empty-title' }, t('emptyTitle')),
      h('p', { className: 'po-empty-sub' }, t('emptySub')),
      samplePills,
      h('div', { className: 'po-emptyfoot' }, t('emptyFoot')),
    )
  } else {
    const children: ReactNode[] = []
    if (state.phase === 'error' && errorCode) {
      const codeText = `${t('errorCodeLabel', { code: errorCode })}${
        state.requestId ? ` · ${t('errorRequestId', { id: state.requestId })}` : ''
      }`
      children.push(
        h(ErrorCard, {
          key: 'error',
          title: t('errorTitle'),
          message: errorMessage,
          codeText,
          retryLabel: t('retry'),
          onRetry,
        }),
      )
    }
    if (state.phase === 'stopped') {
      children.push(
        h(
          Banner,
          { key: 'stopped', tone: 'warn', role: 'status' },
          state.emptyStop ? t('emptyStopBanner') : t('stoppedBanner'),
        ),
      )
    }
    if (running && state.output.length === 0) {
      children.push(
        h(
          'div',
          { key: 'running', className: 'po-runhead' },
          h('span', { className: 'po-spinner', 'aria-hidden': true }),
          h('strong', null, t('runningTitle')),
          h('span', { className: 'po-grow' }),
        ),
        // 不确定进度条不设置 aria-valuenow，避免屏幕阅读器误报固定百分比。
        h('div', { key: 'progress', className: 'po-progressbar', role: 'progressbar' }, h('i')),
      )
    }
    if (state.reasoning.length > 0) {
      children.push(
        h(
          Collapsible,
          {
            key: 'reasoning',
            className: 'po-think',
            bodyClassName: 'po-thinkbody',
            summary: `${t('reasoningTitle')} · ${t('reasoningChars', { count: state.reasoning.length })}`,
          },
          state.reasoning,
        ),
      )
    }

    // ---------- 版本链节点条 ----------
    if (showStrip && chain) {
      const nodes: ReactNode[] = [
        h(
          'button',
          {
            key: 'node-original',
            type: 'button',
            className: state.activeVersionId === ORIGINAL_VERSION_ID ? 'po-vnode po-is-on' : 'po-vnode',
            'aria-pressed': state.activeVersionId === ORIGINAL_VERSION_ID,
            disabled: running,
            onClick: () => onSelectVersion(ORIGINAL_VERSION_ID),
          },
          t('versionOriginal'),
        ),
      ]
      for (const item of versions) {
        const flags: string[] = [originLabel(t, item)]
        const nodeFlags: string[] = [originLabel(t, item)]
        if (item.aborted) {
          flags.push(t('badgeAborted'))
          nodeFlags.push(t('badgeAborted'))
        }
        if (isEdited(item)) flags.push(t('badgeEdited'))
        nodes.push(
          h('span', { key: `arrow-${item.id}`, className: 'po-varrow', 'aria-hidden': true }, '→'),
          h(
            'button',
            {
              key: `node-${item.id}`,
              type: 'button',
              className: item.id === state.activeVersionId ? 'po-vnode po-is-on' : 'po-vnode',
              'aria-pressed': item.id === state.activeVersionId,
              'aria-label': `v${item.version} · ${flags.join(' · ')}`,
              title: flags.join(' · '),
              disabled: running,
              onClick: () => onSelectVersion(item.id),
            },
            `v${item.version}`,
            isEdited(item)
              ? h('span', { key: 'edit-dot', className: 'po-vdot po-vdot-edit', 'aria-hidden': true })
              : null,
            item.aborted
              ? h('span', { key: 'abort-dot', className: 'po-vdot po-vdot-abort', 'aria-hidden': true })
              : null,
          ),
          // 每个节点内联展示来源徽标（模型生成 / 定向迭代 / 复制），不只在当前选中节点下方显示。
          h('span', { key: `origin-${item.id}`, className: 'po-vorigin' }, nodeFlags.join(' · ')),
        )
      }
      children.push(
        h(
          'div',
          { key: 'versions', className: 'po-verbar' },
          h('div', { className: 'po-verline', role: 'group', 'aria-label': t('versionChainAria') }, nodes),
          h(
            'span',
            { className: atCap ? 'po-vchainstate po-is-cap' : 'po-vchainstate' },
            atCap
              ? t('chainStateCap', { count: versions.length, max: MAX_CHAIN_VERSIONS })
              : t('chainState', { count: versions.length, max: MAX_CHAIN_VERSIONS }),
          ),
        ),
      )
      if (version && !running) {
        const details: string[] = []
        const meta = findTemplateMeta(version.templateId)
        if (meta) details.push(t('originTemplate', { name: localize(meta.name, language) }))
        if (version.model) details.push(t('originModel', { model: version.model }))
        if (version.copiedFrom) {
          details.push(t('originCopiedFrom', { version: `v${version.copiedFrom.version}` }))
        }
        children.push(
          h(
            'div',
            { key: 'origin', className: 'po-originline' },
            h(
              Badge,
              {
                tone: version.source === 'copy' ? 'ghost' : version.source === 'iterate' ? 'info' : 'ok',
              },
              originLabel(t, version),
            ),
            version.aborted ? h(Badge, { key: 'b-aborted', tone: 'warn' }, t('badgeAborted')) : null,
            isEdited(version) ? h(Badge, { key: 'b-edited', tone: 'info' }, t('badgeEdited')) : null,
            details.length > 0 ? h('span', { key: 'meta', className: 'po-originmeta' }, details.join(' · ')) : null,
          ),
        )
      }
    }

    // ---------- 已微调横幅 ----------
    if (version && isEdited(version) && !editingVersion && !running) {
      children.push(
        h(
          'div',
          { key: 'editbanner', className: 'po-editbanner', role: 'status' },
          h('span', { className: 'po-editbannertxt' }, t('editedBanner')),
          h(
            Button,
            {
              size: 'xs',
              variant: 'ghost',
              disabled: running,
              onClick: () => onResetEdit(version.id),
            },
            t('resetEdit'),
          ),
        ),
      )
    }

    // ---------- 正文 / 微调编辑区 / 流式缓冲 ----------
    const showText = running || !!version || versions.length > 0
    if (editingVersion && version) {
      children.push(
        h(
          'div',
          { key: 'edit', className: 'po-editshell' },
          h('textarea', {
            className: 'po-edittext',
            value: editingVersion.draft,
            'aria-label': t('editAria'),
            'aria-invalid': editError ? true : undefined,
            spellCheck: false,
            autoFocus: true,
            onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
              setEditing({ versionId: version.id, draft: event.currentTarget.value })
              setEditError(false)
            },
          }),
          editError ? h('span', { className: 'po-overhint', role: 'alert' }, t('editEmpty')) : null,
          h(
            'div',
            { className: 'po-editbar' },
            h('span', { className: 'po-hint' }, t('editHint')),
            h('span', { className: 'po-sp' }),
            h(
              Button,
              {
                size: 'xs',
                variant: 'ghost',
                onClick: () => {
                  setEditing(null)
                  setEditError(false)
                },
              },
              t('cancelEdit'),
            ),
            h(
              Button,
              {
                size: 'xs',
                variant: 'primary',
                onClick: () => {
                  if (editingVersion.draft.trim().length === 0) {
                    setEditError(true)
                    return
                  }
                  onSaveEdit(version.id, editingVersion.draft)
                  setEditing(null)
                  setEditError(false)
                },
              },
              t('saveEdit'),
            ),
          ),
        ),
      )
    } else if (showText) {
      children.push(
        h(
          'div',
          {
            key: 'output',
            className: 'po-resulttext',
            role: 'region',
            'aria-label': t('resultAria'),
            'aria-busy': running ? true : undefined,
            tabIndex: 0,
          },
          running ? state.output : version ? effectiveContent(version) : (chain?.originalPrompt ?? state.output),
          running ? h('span', { className: 'po-caret', 'aria-hidden': true }) : null,
        ),
      )
    }

    // ---------- 操作行：复制、Diff 开关、编辑微调 ----------
    if (!running && !editingVersion && showText) {
      const actions: ReactNode[] = [
        h(
          Button,
          { key: 'copy', variant: 'primary', onClick: onCopy },
          copyState === 'copied' ? t('copied') : t('copy'),
        ),
        h('span', { key: 'sp', className: 'po-sp' }),
      ]
      if (version) {
        actions.push(
          h(
            Button,
            {
              key: 'diff',
              size: 'xs',
              variant: 'ghost',
              'aria-pressed': state.diffOpen,
              onClick: () => onToggleDiff(),
            },
            t('diff'),
          ),
          h(
            Button,
            {
              key: 'edit',
              size: 'xs',
              variant: 'ghost',
              onClick: () => {
                setEditing({ versionId: version.id, draft: effectiveContent(version) })
                setEditError(false)
              },
            },
            t('edit'),
          ),
        )
      } else {
        actions.push(h('span', { key: 'readonly', className: 'po-originmeta' }, t('originalReadonly')))
      }
      if (copyState === 'failed') {
        actions.push(h('span', { key: 'copyfail', className: 'po-overhint', role: 'status' }, t('copyFailed')))
      }
      children.push(h('div', { key: 'actions', className: 'po-result-actions' }, actions))
    }

    // ---------- 定向迭代输入行 ----------
    if (version && !editingVersion) {
      const canIterate = canStartIteration(state)
      const feedbackOver = isIterationFeedbackOverLimit(state)
      const placeholder = atCap ? t('iterateCapPlaceholder') : t('iteratePlaceholder')
      children.push(
        h(
          'div',
          { key: 'iterate', className: 'po-iterwrap' },
          h(
            'div',
            { className: 'po-iterline' },
            h('input', {
              type: 'text',
              className: 'po-iterinput',
              value: state.iterationFeedback,
              placeholder,
              'aria-label': t('iterateAria'),
              'aria-invalid': feedbackOver ? true : undefined,
              disabled: running || atCap,
              onChange: (event: ChangeEvent<HTMLInputElement>) => onIterationFeedbackChange(event.currentTarget.value),
              onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && canIterate) {
                  event.preventDefault()
                  onIterate()
                }
              },
            }),
            h(
              Button,
              {
                variant: 'primary',
                disabled: !canIterate,
                title:
                  !canIterate && !running
                    ? atCap
                      ? t('capTitle', { max: MAX_CHAIN_VERSIONS })
                      : t('iterateDisabledHint')
                    : undefined,
                onClick: onIterate,
              },
              t('iterate'),
            ),
          ),
          feedbackOver
            ? h(
                'span',
                { className: 'po-overhint', role: 'alert' },
                t('errorIterationFeedback', { max: INPUT_LIMITS.maxIterationFeedbackChars }),
              )
            : null,
        ),
      )
    }

    // ---------- v6 上限提示 + 复制新链 ----------
    if (atCap && version && !editingVersion) {
      children.push(
        h(
          'div',
          { key: 'cap', className: 'po-capnote', role: 'status' },
          h(
            'div',
            { className: 'po-capbody' },
            h('strong', null, t('capTitle', { max: MAX_CHAIN_VERSIONS })),
            h('span', null, t('capBody', { max: MAX_CHAIN_VERSIONS, next: MAX_CHAIN_VERSIONS + 1 })),
          ),
          h(
            Button,
            {
              size: 'xs',
              variant: 'primary',
              disabled: running,
              onClick: () => {
                onCopyChain(version.id)
                showChainNotice(
                  t('copyChainToast', {
                    version: `v${version.version}`,
                    remaining: MAX_CHAIN_VERSIONS - 1,
                    max: MAX_CHAIN_VERSIONS,
                  }),
                )
              },
            },
            t('copyChain', { version: `v${version.version}` }),
          ),
        ),
      )
    }

    // ---------- Diff 面板 ----------
    if (state.diffOpen && version && chain && !editingVersion) {
      const resolvedBase = resolveDiffBase(chain, version, state.diffBase)
      const beforeLabel =
        resolvedBase.kind === 'original'
          ? t('versionOriginal')
          : resolvedBase.kind === 'generated'
            ? t('diffBaseGenerated')
            : `v${resolvedBase.previous.version}`
      const afterLabel = `v${version.version}${isEdited(version) ? ` · ${t('badgeEdited')}` : ''}`
      children.push(
        h(
          'div',
          { key: 'diff', className: 'po-diffpanel' },
          h(
            'div',
            { className: 'po-diffhead' },
            h('strong', { className: 'po-difftitle' }, t('diffTitle', { before: beforeLabel, after: afterLabel })),
            h(SegmentedControl<DiffBase>, {
              label: t('diffBaseLabel'),
              value: state.diffBase,
              options: [
                { value: 'previous', label: t('diffBasePrevious') },
                { value: 'original', label: t('diffBaseOriginal') },
                { value: 'generated', label: t('diffBaseGenerated') },
              ],
              onChange: (value: DiffBase) => onDiffBaseChange(value),
            }),
          ),
          h(
            'div',
            { className: 'po-difflines', role: 'region', 'aria-label': t('diffAria') },
            diffSegments.length === 0
              ? h('p', { className: 'po-diffempty' }, t('diffEmpty'))
              : diffSegments.map((segment, index) =>
                  h(
                    'div',
                    {
                      key: index,
                      className: `po-diffline po-diff-${segment.type}`,
                      'data-diff': segment.type,
                    },
                    h(
                      'span',
                      { className: 'po-diffsign', 'aria-hidden': true },
                      segment.type === 'add' ? '+' : segment.type === 'del' ? '−' : ' ',
                    ),
                    segment.type === 'same'
                      ? null
                      : h(
                          'span',
                          { className: 'po-sr' },
                          segment.type === 'add' ? t('diffAddedLabel') : t('diffRemovedLabel'),
                        ),
                    h('span', { className: 'po-difftext' }, segment.text),
                  ),
                ),
          ),
        ),
      )
    }

    const foot: string[] = []
    if (state.durationMs !== null) foot.push(t('durationValue', { seconds: (state.durationMs / 1000).toFixed(2) }))
    if (state.usage) foot.push(t('tokensValue', { count: state.usage.totalTokens }))
    if (state.ttftMs !== null) foot.push(t('ttftValue', { seconds: (state.ttftMs / 1000).toFixed(2) }))
    if (state.usage?.reasoningTokens) foot.push(`${t('usageReasoning')} ${state.usage.reasoningTokens}`)
    if (foot.length > 0) {
      children.push(
        h(
          'div',
          {
            key: 'foot',
            className: 'po-panefoot',
            title: state.usage
              ? t('usageBreakdown', { input: state.usage.inputTokens, output: state.usage.outputTokens })
              : undefined,
          },
          h('span', null, foot.join(' · ')),
        ),
      )
    }
    pane = h('div', { className: 'po-pane' }, children)
  }

  return h(
    'div',
    { className: 'po-wb-right' },
    h(Tabs, {
      label: t('tabsAria'),
      items: [
        {
          id: 'optimize',
          indexLabel: '1',
          label: t('tabOptimize'),
          selected: true,
          controls: 'po-result-panel',
        },
        {
          id: 'evaluate',
          indexLabel: '2',
          label: t('tabEvaluate'),
          selected: false,
          disabled: true,
          planned: true,
          title: t('plannedHint'),
        },
        {
          id: 'compare',
          indexLabel: '3',
          label: t('tabCompare'),
          selected: false,
          disabled: true,
          planned: true,
          title: t('plannedHint'),
        },
      ],
    }),
    h('div', { id: 'po-result-panel', role: 'tabpanel', className: 'po-tabpanel' }, pane),
    h(Toast, { open: chainNotice !== null, message: chainNotice ?? '' }),
  )
}
