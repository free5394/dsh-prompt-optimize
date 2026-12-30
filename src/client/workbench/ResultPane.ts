import { createElement as h, type ReactNode } from 'react'
import type { PromptErrorCode } from '../../shared/contract.ts'
import type { WorkbenchState } from '../../core/state/workbench.ts'
import type { Translate } from '../locales.ts'
import { Banner, Button, Collapsible, ErrorCard, Tabs } from '../primitives/index.ts'
import type { CopyState } from './usePromptStream.ts'

export type ResultPaneProps = {
  t: Translate
  state: WorkbenchState
  running: boolean
  errorCode: PromptErrorCode | null
  errorMessage: string
  copyState: CopyState
  samplePills: ReactNode
  onRetry: () => void
  onCopy: () => void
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

/** 右栏结果区：页签、空态、运行态、思考折叠、错误卡、复制与指标页脚。 */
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
}: ResultPaneProps): ReactNode {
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
      children.push(h(Banner, { key: 'stopped', tone: 'warn', role: 'status' }, t('stoppedBanner')))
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
    if (state.output.length > 0 || running) {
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
          state.output,
          running ? h('span', { className: 'po-caret', 'aria-hidden': true }) : null,
        ),
      )
    }
    if (state.output.length > 0) {
      children.push(
        h(
          'div',
          { key: 'actions', className: 'po-result-actions' },
          h(Button, { variant: 'primary', onClick: onCopy }, copyState === 'copied' ? t('copied') : t('copy')),
          h('span', { className: 'po-sp' }),
          copyState === 'failed' ? h('span', { className: 'po-overhint', role: 'status' }, t('copyFailed')) : null,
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
  )
}
