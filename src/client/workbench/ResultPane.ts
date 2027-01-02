import { createElement as h, useEffect, useState, type ReactNode } from 'react'
import { MAX_CHAIN_VERSIONS, type PromptErrorCode } from '../../shared/contract.ts'
import type { TemplateMeta } from '../../shared/template-meta.ts'
import { activeVersion, canStartIteration, isChainAtCap, type WorkbenchState } from '../../core/state/workbench.ts'
import { effectiveContent, isEdited, type DiffBase, type VersionNode } from '../../core/state/versions.ts'
import type { ConstraintItem } from '../../core/static/constraint-diff.ts'
import type { Translate } from '../locales.ts'
import { Banner, Collapsible, ErrorCard, Tabs } from '../primitives/index.ts'
import { DiffPanel } from './DiffPanel.ts'
import { IterationBar } from './IterationBar.ts'
import { ResultText } from './ResultText.ts'
import { VersionChainBar } from './VersionChainBar.ts'
import type { CopyState } from './usePromptStream.ts'
import type { EvaluationTab } from './useEvaluation.ts'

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
  onEvaluate: () => void
  /** 回填到对话：把当前查看版本的生效文本写回源会话草稿。 */
  onRefill?: () => void
  /** 回填按钮禁用（未从快捷入口带入冻结快照，或当前没有可回填的生效文本）。 */
  refillDisabled?: boolean
  refillDisabledHint?: string
  onIterationFeedbackChange: (feedback: string) => void
  iterationTemplates: readonly TemplateMeta[]
  iterationTemplateId: string
  iterationTemplateMeta: TemplateMeta | undefined
  onSelectIterationTemplate: (templateId: string) => void
  onSelectVersion: (versionId: string) => void
  onSaveEdit: (versionId: string, text: string) => void
  onResetEdit: (versionId: string) => void
  onCopyChain: (versionId: string) => void
  onToggleDiff: (open?: boolean) => void
  onDiffBaseChange: (base: DiffBase) => void
  /** 向 Workbench 唯一的轻提示区发送消息（复制新链等短反馈）。 */
  onNotify: (message: string) => void
  /** 外部弹窗打开时阻断 Ctrl/Cmd+Z 穿透。 */
  modalOpen?: boolean
  activeTab: EvaluationTab
  onSelectTab: (tab: EvaluationTab) => void
  evaluationPane: ReactNode
  comparePane: ReactNode
  constraintMissing: readonly ConstraintItem[]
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

/** 右栏结果区：页签、空态、运行态、版本链、思考折叠、错误卡、内联微调、定向迭代、Diff 与指标页脚。 */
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
  onEvaluate,
  onRefill,
  refillDisabled = false,
  refillDisabledHint,
  onIterationFeedbackChange,
  iterationTemplates,
  iterationTemplateId,
  iterationTemplateMeta,
  onSelectIterationTemplate,
  onSelectVersion,
  onSaveEdit,
  onResetEdit,
  onCopyChain,
  onToggleDiff,
  onDiffBaseChange,
  onNotify,
  modalOpen = false,
  activeTab,
  onSelectTab,
  evaluationPane,
  comparePane,
  constraintMissing,
}: ResultPaneProps): ReactNode {
  const chain = state.chain
  const version = activeVersion(state)
  const versions = chain?.versions ?? []
  const showStrip = !!chain && versions.length > 0
  const atCap = isChainAtCap(state)
  const edited = !!version && isEdited(version)
  const readonlySnapshot = state.readonlySnapshot
  const [elapsedMs, setElapsedMs] = useState(0)

  // 运行态轻量计时器：200ms 刷新一次已耗时显示。
  useEffect(() => {
    if (!running || state.startedAt === null) {
      setElapsedMs(0)
      return
    }
    const startedAt = state.startedAt
    setElapsedMs(Math.max(0, Date.now() - startedAt))
    const timer = window.setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - startedAt))
    }, 200)
    return () => window.clearInterval(timer)
  }, [running, state.startedAt])

  // 非编辑态按 Ctrl/Cmd+Z：把当前已微调版本重置回生成原文（原型 reset-v1 的键盘等价物）。
  useEffect(() => {
    if (!version || running || readonlySnapshot || modalOpen || !isEdited(version)) return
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
  }, [version, running, readonlySnapshot, modalOpen, onResetEdit])

  // 右上角「复制 vN 为新链」与上限横幅「复制 v6 为新链」共用同一回调与提示。
  const copyChain = (target: VersionNode): void => {
    onCopyChain(target.id)
    onNotify(
      t('copyChainToast', {
        version: `v${target.version}`,
        remaining: MAX_CHAIN_VERSIONS - 1,
        max: MAX_CHAIN_VERSIONS,
      }),
    )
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

    // ---------- 运行态：全程展示运行头（含目标版本号与已耗时）与不确定进度条 ----------
    if (running) {
      const targetVersion =
        state.streamingKind === 'iterate' || state.streamingKind === 'rewrite' ? versions.length + 1 : 1
      children.push(
        h(
          'div',
          { key: 'running', className: 'po-runhead' },
          h('span', { className: 'po-spinner', 'aria-hidden': true }),
          h('strong', null, t('runningTitleFor', { version: 'v' + targetVersion })),
          h('span', { className: 'po-grow' }),
          h('span', { className: 'po-runelapsed' }, t('durationValue', { seconds: (elapsedMs / 1000).toFixed(1) })),
        ),
        // 不确定进度条不设置 aria-valuenow，避免屏幕阅读器误报固定百分比。
        h('div', { key: 'progress', className: 'po-progressbar', role: 'progressbar' }, h('i')),
      )
    }

    // ---------- 版本链：仅非运行态展示；运行中不保留旧链高亮与可点击操作 ----------
    if (showStrip && chain && !running) {
      children.push(
        h(VersionChainBar, {
          key: 'versions',
          t,
          state,
          chain,
          version,
          copyState,
          onSelectVersion,
          onCopy,
          onCopyChain: copyChain,
          onToggleDiff: () => onToggleDiff(),
        }),
      )
    }

    // ---------- 思考折叠：运行中读本次流，非运行态只读当前版本；查看原文不展示 ----------
    const reasoning = running ? state.reasoning : (version?.reasoning ?? '')
    if (reasoning.length > 0) {
      children.push(
        h(
          Collapsible,
          {
            key: 'reasoning',
            className: 'po-think',
            bodyClassName: 'po-thinkbody',
            defaultOpen: running,
            summary: `${t('reasoningTitle')} · ${t('reasoningChars', { count: reasoning.length })} · ${t('reasoningNote')}`,
          },
          reasoning,
        ),
      )
    }

    // ---------- 历史只读快照提示：禁用原地编辑与迭代 ----------
    if (readonlySnapshot && !running) {
      children.push(h(Banner, { key: 'readonly', tone: 'info', role: 'status' }, t('readonlySnapshotBanner')))
    }

    // ---------- 已微调横幅：只提示当前版本，非只读态可一键重置回生成原文 ----------
    if (version && edited && !running) {
      children.push(
        h(
          Banner,
          { key: 'editbanner', tone: 'info', role: 'status', className: 'po-editbanner' },
          h('span', null, t('editedBanner')),
          readonlySnapshot ? null : h('span', { key: 'sep', className: 'po-editsep', 'aria-hidden': true }, ' · '),
          readonlySnapshot
            ? null
            : h(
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

    // ---------- 停止提示：空中断只按空态标记；有内容的中断始终跟随被中断的那个版本 ----------
    if (state.phase === 'stopped' && state.emptyStop) {
      children.push(h(Banner, { key: 'stopped', tone: 'warn', role: 'status' }, t('emptyStopBanner')))
    }
    if (!running && version?.aborted) {
      children.push(
        h(
          Banner,
          { key: 'aborted', tone: 'warn', role: 'status' },
          t('stoppedBanner', { version: `v${version.version}` }),
        ),
      )
    }

    // ---------- 约束差分预警：零 Token 检出当前生效文本丢失原提示词的变量/格式/限制/禁止项 ----------
    if (version && !running && constraintMissing.length > 0) {
      children.push(
        h(
          Banner,
          { key: 'constraint', tone: 'error', role: 'alert', className: 'po-constraintbanner' },
          h('span', { className: 'po-constrainthead' }, t('constraintWarnHead', { count: constraintMissing.length })),
          h(
            'ul',
            { className: 'po-constraintlist' },
            constraintMissing.map((item) =>
              h(
                'li',
                { key: `${item.kind}:${item.probe}` },
                h(
                  'span',
                  { className: 'po-constraintkind' },
                  t(`constraintKind_${item.kind}` as Parameters<Translate>[0]),
                ),
                ' ',
                h('code', null, item.text),
              ),
            ),
          ),
        ),
      )
    }

    // ---------- Diff 面板：位于正文上方，便于对照后再继续迭代 ----------
    if (state.diffOpen && version && chain && !running) {
      children.push(
        h(DiffPanel, {
          key: 'diff',
          t,
          chain,
          version,
          edited,
          diffBase: state.diffBase,
          onDiffBaseChange,
        }),
      )
    }

    // ---------- 正文：运行中为纯流式节点；非运行态为可内联微调的版本正文；查看原文为只读原文 ----------
    if (running) {
      children.push(
        h(
          'div',
          {
            key: 'stream-output',
            className: 'po-streamtext',
            role: 'textbox',
            'aria-multiline': true,
            'aria-label': t('resultAria'),
            'aria-readonly': true,
            'aria-busy': true,
          },
          state.output,
          h('span', { key: 'caret', className: 'po-caret', 'aria-hidden': true }),
        ),
      )
    } else if (version && readonlySnapshot) {
      children.push(
        h(
          'div',
          {
            key: `output-readonly-${version.id}`,
            className: 'po-resulttext po-resulttext-readonly',
            role: 'textbox',
            'aria-multiline': true,
            'aria-label': t('resultAria'),
            'aria-readonly': true,
          },
          effectiveContent(version),
        ),
      )
    } else if (version) {
      children.push(h(ResultText, { key: `output-${version.id}`, t, version, onSaveEdit }))
    } else if (chain && versions.length > 0) {
      children.push(
        h(
          'div',
          {
            key: 'output-original',
            className: readonlySnapshot ? 'po-resulttext po-resulttext-readonly' : 'po-resulttext',
            role: 'textbox',
            'aria-multiline': true,
            'aria-label': t('resultAria'),
            'aria-readonly': true,
          },
          chain.originalPrompt,
        ),
      )
    }

    // ---------- 定向迭代与操作行：有结果且非运行态即保留布局，查看原文或只读快照时禁用 ----------
    if (showStrip && chain && !running) {
      children.push(
        h(IterationBar, {
          key: 'iterate-bar',
          t,
          language,
          state,
          atCap,
          viewingOriginal: !version,
          readonlySnapshot,
          canIterate: canStartIteration(state),
          templates: iterationTemplates,
          selectedTemplateId: iterationTemplateId,
          selectedTemplateMeta: iterationTemplateMeta,
          onIterationFeedbackChange,
          onSelectTemplate: onSelectIterationTemplate,
          onIterate,
          onEvaluate,
          onRefill,
          refillDisabled,
          refillDisabledHint,
        }),
      )
    }

    // ---------- 指标页脚：运行态/只读快照/常规版本各自显示 ----------
    if (running) {
      children.push(h('div', { key: 'foot-running', className: 'po-panefoot' }, h('span', null, t('runningFoot'))))
    } else if (readonlySnapshot) {
      children.push(
        h(
          'div',
          { key: 'foot-readonly', className: 'po-panefoot' },
          h(
            'span',
            null,
            version ? t('readonlySnapshotFoot', { version: `v${version.version}` }) : t('readonlySnapshotOriginalFoot'),
          ),
        ),
      )
    } else {
      const footUsage = version?.usage ?? null
      const footDuration = version?.durationMs ?? null
      const footTtft = version?.ttftMs ?? null
      const foot: string[] = []
      if (footDuration !== null) foot.push(t('durationValue', { seconds: (footDuration / 1000).toFixed(2) }))
      if (footUsage) foot.push(t('tokensValue', { count: footUsage.totalTokens.toLocaleString('en-US') }))
      if (footTtft !== null) foot.push(t('ttftValue', { seconds: (footTtft / 1000).toFixed(2) }))
      if (footUsage?.reasoningTokens) {
        foot.push(`${t('usageReasoning')} ${footUsage.reasoningTokens.toLocaleString('en-US')}`)
      }
      if (foot.length > 0) {
        children.push(
          h(
            'div',
            {
              key: 'foot',
              className: 'po-panefoot',
              title: footUsage
                ? t('usageBreakdown', {
                    input: footUsage.inputTokens.toLocaleString('en-US'),
                    output: footUsage.outputTokens.toLocaleString('en-US'),
                  })
                : undefined,
            },
            h('span', null, foot.join(' · ')),
          ),
        )
      }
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
          selected: activeTab === 'optimize',
          controls: 'po-result-panel',
          testId: 'tab-optimize',
          onSelect: () => onSelectTab('optimize'),
        },
        {
          id: 'evaluate',
          indexLabel: '2',
          label: t('tabEvaluate'),
          selected: activeTab === 'evaluate',
          controls: 'po-result-panel',
          testId: 'tab-evaluate',
          onSelect: () => onSelectTab('evaluate'),
        },
        {
          id: 'compare',
          indexLabel: '3',
          label: t('tabCompare'),
          selected: activeTab === 'compare',
          controls: 'po-result-panel',
          testId: 'tab-compare',
          onSelect: () => onSelectTab('compare'),
        },
      ],
    }),
    h(
      'div',
      { id: 'po-result-panel', role: 'tabpanel', className: 'po-tabpanel' },
      activeTab === 'evaluate' ? evaluationPane : activeTab === 'compare' ? comparePane : pane,
    ),
  )
}
