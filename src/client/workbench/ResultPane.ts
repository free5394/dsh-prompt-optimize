import {
  createElement as h,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { INPUT_LIMITS, MAX_CHAIN_VERSIONS, type PromptErrorCode } from '../../shared/contract.ts'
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
import { Banner, Button, Collapsible, ErrorCard, SegmentedControl, Tabs, Toast } from '../primitives/index.ts'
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

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * 标出微调相对生成原文的改动段：取公共前后缀，把中间改动包进 span.po-rtedit（与原型 highlightEdits 一致）。
 * 返回值是可直接写入 contenteditable 的 HTML 字符串，所有文本均已转义。
 */
function highlightEdits(base: string, edited: string): string {
  let p = 0
  const maxP = Math.min(base.length, edited.length)
  while (p < maxP && base.charAt(p) === edited.charAt(p)) p += 1
  let s = 0
  const maxS = Math.min(base.length - p, edited.length - p)
  while (s < maxS && base.charAt(base.length - 1 - s) === edited.charAt(edited.length - 1 - s)) s += 1
  const mid = edited.slice(p, edited.length - s)
  if (!mid) return escapeHtml(edited)
  return `${escapeHtml(edited.slice(0, p))}<span class="po-rtedit">${escapeHtml(mid)}</span>${escapeHtml(edited.slice(edited.length - s))}`
}

/** 版本节点后缀：优化 / 迭代 / 复制。 */
function nodeKindLabel(t: Translate, version: VersionNode): string {
  if (version.source === 'iterate') return t('nodeIterate')
  if (version.source === 'copy') return t('nodeCopy')
  return t('nodeOptimize')
}

/** 节点来源徽标：来源 · 模型生成 / 来源 · 迭代 / 来源 · 复制自原链 vN。 */
function sourceLabel(t: Translate, version: VersionNode): string {
  if (version.source === 'iterate') return t('sourceIterate')
  if (version.source === 'copy') return t('sourceCopy', { version: `v${version.copiedFrom?.version ?? 1}` })
  return t('sourceOptimize')
}

/** 右栏结果区：页签、空态、运行态、版本链、思考折叠、错误卡、内联微调、定向迭代、Diff 与指标页脚。 */
export function ResultPane({
  t,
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
  const [chainNotice, setChainNotice] = useState<string | null>(null)
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 正文聚焦期间冻结 innerHTML：输入触发的状态更新不会重写 DOM，光标与输入法组合态因此保持稳定。
  const [frozenHtml, setFrozenHtml] = useState<string | null>(null)
  const textRef = useRef<HTMLDivElement | null>(null)

  const chain = state.chain
  const version = activeVersion(state)
  const versions = chain?.versions ?? []
  const showStrip = !!chain && versions.length > 0
  const atCap = isChainAtCap(state)
  const viewKey = running ? 'running' : version ? version.id : ORIGINAL_VERSION_ID
  const editable = !running && !!version
  const edited = !!version && isEdited(version)
  const versionContent = version ? effectiveContent(version) : ''
  const versionRaw = version ? version.generatedContent : ''

  // Diff 为 O(n*m) 级 LCS：只按「会影响对比结果的文本值」重算；迭代输入框每敲一键不会触发。
  const diffKey =
    state.diffOpen && version && chain
      ? [version.id, state.diffBase, versionContent, versionRaw, chain.originalPrompt, chain.versions.length].join(
          '\u0000',
        )
      : ''
  const diffTexts = useMemo(
    () => (state.diffOpen && version && chain ? diffTextsFor(chain, version, state.diffBase) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- diffKey 已覆盖全部影响结果的输入
    [diffKey],
  )
  const diffSegments = useMemo(() => (diffTexts ? diffText(diffTexts.before, diffTexts.after) : []), [diffTexts])

  // 微调版本默认展示改动高亮；仅在版本内容变化或切换版本时重算（不依赖整个 state）。
  const externalHtml = useMemo(() => {
    if (running) return ''
    if (version && edited) return highlightEdits(versionRaw, versionContent)
    return escapeHtml(version ? versionContent : (chain?.originalPrompt ?? state.output))
  }, [running, version, edited, versionRaw, versionContent, chain, state.output])

  // 切换版本或开始新运行时丢弃聚焦冻结，避免把旧节点的 HTML 留在新节点上。
  useEffect(() => {
    setFrozenHtml(null)
  }, [viewKey, running])

  useEffect(
    () => () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    },
    [],
  )

  // 非编辑态按 Ctrl/Cmd+Z：把当前已微调版本重置回生成原文（原型 reset-v1 的键盘等价物）。
  useEffect(() => {
    if (!version || running || !isEdited(version)) return
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return
      if (event.key.toLowerCase() !== 'z') return
      const active = document.activeElement as HTMLElement | null
      const tag = active?.tagName ?? ''
      if (active?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      event.preventDefault()
      onResetEdit(version.id)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [version, running, onResetEdit])

  const showChainNotice = (message: string): void => {
    setChainNotice(message)
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => setChainNotice(null), 3200)
  }

  const copyChainFromActive = (): void => {
    if (!version) return
    onCopyChain(version.id)
    showChainNotice(
      t('copyChainToast', {
        version: `v${version.version}`,
        remaining: MAX_CHAIN_VERSIONS - 1,
        max: MAX_CHAIN_VERSIONS,
      }),
    )
  }

  // 正文内联微调：每次输入即写入当前版本；空白文本不保存（失焦后回落到上一份有效内容）。
  const handleTextInput = (event: FormEvent<HTMLDivElement>): void => {
    if (!version) return
    const text = (event.currentTarget.innerText ?? '').replace(/\r\n/g, '\n')
    if (text.trim().length === 0) return
    if (text === effectiveContent(version)) return
    onSaveEdit(version.id, text)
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

    // ---------- 版本链：节点条 + 计数 + 右侧操作（复制新链 / 复制 / Diff） ----------
    if (showStrip && chain) {
      const count = versions.length
      const countText = atCap
        ? t('versionChainCountCap', { count, max: MAX_CHAIN_VERSIONS })
        : t(count === 1 ? 'versionChainCountOne' : 'versionChainCount', {
            count,
            remaining: MAX_CHAIN_VERSIONS - count,
          })
      const nodes: ReactNode[] = [
        h(
          'button',
          {
            key: 'node-original',
            type: 'button',
            className: state.activeVersionId === ORIGINAL_VERSION_ID ? 'po-vnode po-is-active' : 'po-vnode',
            'aria-pressed': state.activeVersionId === ORIGINAL_VERSION_ID,
            'aria-current': state.activeVersionId === ORIGINAL_VERSION_ID ? 'true' : undefined,
            disabled: running,
            onClick: () => onSelectVersion(ORIGINAL_VERSION_ID),
          },
          t('versionOriginal'),
        ),
      ]
      for (const item of versions) {
        const active = item.id === state.activeVersionId
        const flags: string[] = [nodeKindLabel(t, item)]
        if (isEdited(item)) flags.push(t('badgeEdited'))
        if (item.aborted) flags.push(t('badgeAborted'))
        nodes.push(
          h('span', { key: `arrow-${item.id}`, className: 'po-varrow', 'aria-hidden': true }, '→'),
          h(
            'button',
            {
              key: `node-${item.id}`,
              type: 'button',
              className: active ? 'po-vnode po-is-active' : 'po-vnode',
              'aria-pressed': active,
              'aria-current': active ? 'true' : undefined,
              'aria-label': `v${item.version} · ${flags.join(' · ')}`,
              title: `v${item.version} · ${flags.join(' · ')}`,
              disabled: running,
              onClick: () => onSelectVersion(item.id),
            },
            `v${item.version} · ${nodeKindLabel(t, item)}`,
          ),
          h('span', { key: `origin-${item.id}`, className: 'po-origin' }, sourceLabel(t, item)),
          item.aborted
            ? h('span', { key: `aborted-${item.id}`, className: 'po-histaborted' }, t('badgeAborted'))
            : null,
        )
      }
      nodes.push(h('span', { key: 'varstate', className: atCap ? 'po-varstate po-is-cap' : 'po-varstate' }, countText))
      const diffDisabled = running || !version
      children.push(
        h(
          'div',
          { key: 'versions', className: 'po-verline' },
          h('div', { className: 'po-verchain', role: 'group', 'aria-label': countText }, nodes),
          h(
            'span',
            { className: 'po-push' },
            h(
              Button,
              {
                key: 'copy-chain',
                size: 'xs',
                className: 'po-btn-copy-chain',
                disabled: running || !version,
                onClick: copyChainFromActive,
              },
              version ? t('copyChain', { version: `v${version.version}` }) : t('copyChainPlain'),
            ),
            h(
              Button,
              {
                key: 'copy',
                size: 'xs',
                onClick: onCopy,
              },
              copyState === 'copied' ? t('copied') : t('copy'),
            ),
            h(
              Button,
              {
                key: 'diff',
                size: 'xs',
                'aria-expanded': state.diffOpen,
                disabled: diffDisabled,
                onClick: () => onToggleDiff(),
              },
              t('diff'),
            ),
          ),
        ),
      )
      if (copyState === 'failed') {
        children.push(h('span', { key: 'copyfail', className: 'po-overhint', role: 'status' }, t('copyFailed')))
      }

      // ---------- 版本链提示：单链上限（附复制新链）或新链复制说明 ----------
      if (atCap) {
        const copyTarget = version ?? versions[versions.length - 1]
        children.push(
          h(
            Banner,
            { key: 'chainlimit', tone: 'info', role: 'status', className: 'po-chainlimit' },
            h(
              'span',
              { className: 'po-chainlimit-text' },
              h('strong', null, t('capTitle', { max: MAX_CHAIN_VERSIONS })),
              ` · ${t('capBody', { max: MAX_CHAIN_VERSIONS, next: MAX_CHAIN_VERSIONS + 1 })}`,
            ),
            copyTarget
              ? h(
                  Button,
                  {
                    key: 'cap-copy',
                    size: 'xs',
                    disabled: running,
                    onClick: () => {
                      onCopyChain(copyTarget.id)
                      showChainNotice(
                        t('copyChainToast', {
                          version: `v${copyTarget.version}`,
                          remaining: MAX_CHAIN_VERSIONS - 1,
                          max: MAX_CHAIN_VERSIONS,
                        }),
                      )
                    },
                  },
                  t('copyChain', { version: `v${copyTarget.version}` }),
                )
              : null,
          ),
        )
      } else {
        const firstVersion = versions[0]
        const copyOrigin =
          versions.length === 1 && firstVersion?.source === 'copy' ? firstVersion.copiedFrom : undefined
        if (copyOrigin) {
          children.push(
            h(
              Banner,
              { key: 'chaincopy', tone: 'info', role: 'note', className: 'po-chaincopy' },
              t('copyNote', {
                from: copyOrigin.version,
                remaining: MAX_CHAIN_VERSIONS - 1,
                max: MAX_CHAIN_VERSIONS,
              }),
            ),
          )
        }
      }
    }

    // ---------- 思考折叠（流式展开，不混入正文） ----------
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

    // ---------- 已微调横幅：只提示当前版本，可一键重置回生成原文 ----------
    if (version && edited && !running) {
      children.push(
        h(
          'div',
          { key: 'editbanner', className: 'po-editbanner', role: 'status' },
          h('span', null, t('editedBanner')),
          h(
            'button',
            {
              key: 'reset',
              type: 'button',
              className: 'po-linkbtn',
              onClick: () => onResetEdit(version.id),
            },
            t('resetEdit'),
          ),
        ),
      )
    }

    // ---------- 停止提示：只在当前查看的正是被中断的那个版本时出现 ----------
    if (state.phase === 'stopped') {
      if (state.emptyStop) {
        children.push(h(Banner, { key: 'stopped', tone: 'warn', role: 'status' }, t('emptyStopBanner')))
      } else if (version && version.aborted) {
        children.push(
          h(
            Banner,
            { key: 'stopped', tone: 'warn', role: 'status' },
            t('stoppedBanner', { version: `v${version.version}` }),
          ),
        )
      }
    }

    // ---------- Diff 面板：位于正文上方，便于对照后再继续迭代 ----------
    if (state.diffOpen && version && chain) {
      const resolvedBase = resolveDiffBase(chain, version, state.diffBase)
      const beforeLabel =
        resolvedBase.kind === 'original'
          ? t('versionOriginal')
          : resolvedBase.kind === 'generated'
            ? t('diffBaseGenerated')
            : `v${resolvedBase.previous.version}`
      const afterLabel = `v${version.version}${edited ? ` · ${t('badgeEdited')}` : ''}`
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

    // ---------- 正文：生成中为流式缓冲；其余为可直接编辑的版本正文（原文只读） ----------
    const showText = running || !!version || versions.length > 0
    if (showText) {
      const html = frozenHtml ?? externalHtml
      children.push(
        h('div', {
          key: 'output',
          ref: textRef,
          className: 'po-resulttext',
          role: 'textbox',
          'aria-multiline': true,
          'aria-label': t('resultAria'),
          'aria-readonly': !editable,
          'aria-busy': running ? true : undefined,
          contentEditable: editable,
          spellCheck: false,
          suppressContentEditableWarning: true,
          onFocus: editable
            ? () => {
                setFrozenHtml(html)
              }
            : undefined,
          onBlur: editable
            ? () => {
                // 失焦时把正文还原为状态中的生效文本：空白输入未保存、或被拒绝的编辑不能留在 DOM 里。
                // React 只比较 dangerouslySetInnerHTML 的字符串，冻结期间字符串未变就不会重写，所以这里手动还原。
                const el = textRef.current
                if (el && el.innerHTML !== externalHtml) el.innerHTML = externalHtml
                setFrozenHtml(null)
              }
            : undefined,
          onInput: editable ? handleTextInput : undefined,
          ...(running
            ? { children: [state.output, h('span', { key: 'caret', className: 'po-caret', 'aria-hidden': true })] }
            : { dangerouslySetInnerHTML: { __html: html } }),
        }),
      )
    }

    // ---------- 定向迭代输入：独占整行，按钮在下方操作行 ----------
    const canIterate = canStartIteration(state)
    const feedbackOver = isIterationFeedbackOverLimit(state)
    if (version) {
      const placeholder = atCap ? t('iterateCapPlaceholder', { max: MAX_CHAIN_VERSIONS }) : t('iteratePlaceholder')
      children.push(
        h(
          'div',
          { key: 'iterate', className: 'po-iterline' },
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
        ),
      )
      if (feedbackOver) {
        children.push(
          h(
            'span',
            { key: 'iterhint', className: 'po-overhint', role: 'alert' },
            t('errorIterationFeedback', { max: INPUT_LIMITS.maxIterationFeedbackChars }),
          ),
        )
      }
      // ---------- 操作行：继续优化（默认按钮）+ 评估占位 ----------
      children.push(
        h(
          'div',
          { key: 'actions', className: 'po-result-actions' },
          h(
            Button,
            {
              key: 'iterate-btn',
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
          h(
            Button,
            {
              key: 'evaluate',
              planned: true,
              disabled: true,
              title: t('plannedHint'),
            },
            t('runEvaluation'),
          ),
          h('span', { key: 'sp', className: 'po-sp' }),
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
