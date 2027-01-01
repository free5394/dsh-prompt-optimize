import { createElement as h, Fragment, type ReactNode } from 'react'
import { MAX_CHAIN_VERSIONS } from '../../shared/contract.ts'
import { isChainAtCap, ORIGINAL_VERSION_ID, type WorkbenchState } from '../../core/state/workbench.ts'
import { isEdited, type VersionChain, type VersionNode, type VersionSource } from '../../core/state/versions.ts'
import type { MessageKey, Translate } from '../locales.ts'
import { Badge, Banner, Button } from '../primitives/index.ts'
import type { CopyState } from './usePromptStream.ts'

export type VersionChainBarProps = {
  t: Translate
  state: WorkbenchState
  chain: VersionChain
  version: VersionNode | undefined
  copyState: CopyState
  onSelectVersion: (versionId: string) => void
  onCopy: () => void
  onCopyChain: (target: VersionNode) => void
  onToggleDiff: () => void
}

export type ChainLimitBannerProps = {
  t: Translate
  copyLabel?: string
  onCopy?: () => void
}

/** 单链达到上限时的提示条：说明已达 v6 并提供复制新链入口，结果页与对比页共用。 */
export function ChainLimitBanner({ t, copyLabel, onCopy }: ChainLimitBannerProps): ReactNode {
  return h(
    Banner,
    { key: 'chainlimit', tone: 'info', role: 'status', className: 'po-chainlimit' },
    h(
      'span',
      { className: 'po-chainlimit-text' },
      h('strong', null, t('capTitle', { max: MAX_CHAIN_VERSIONS })),
      ` · ${t('capBody', { max: MAX_CHAIN_VERSIONS, next: MAX_CHAIN_VERSIONS + 1 })}`,
    ),
    copyLabel && onCopy ? h(Button, { key: 'cap-copy', size: 'xs', onClick: onCopy }, copyLabel) : null,
  )
}

/** 版本来源单一映射表：节点后缀与来源徽标共用，不再按 source 重复分支。 */
const SOURCE_META: Record<VersionSource, { kind: MessageKey; label: MessageKey; copied?: boolean }> = {
  optimize: { kind: 'nodeOptimize', label: 'sourceOptimize' },
  iterate: { kind: 'nodeIterate', label: 'sourceIterate' },
  copy: { kind: 'nodeCopy', label: 'sourceCopy', copied: true },
  patch: { kind: 'nodePatch', label: 'sourcePatch' },
  rewrite: { kind: 'nodeRewrite', label: 'sourceRewrite' },
}

function nodeKindLabel(t: Translate, version: VersionNode): string {
  return t(SOURCE_META[version.source].kind)
}

/** 节点来源徽标：模型生成 / 迭代 / 复制自原链 vN。 */
function sourceLabel(t: Translate, version: VersionNode): string {
  const meta = SOURCE_META[version.source]
  return meta.copied ? t(meta.label, { version: `v${version.copiedFrom?.version ?? 1}` }) : t(meta.label)
}

/** 版本链条：节点、计数、右侧操作（复制新链 / 复制 / Diff）与上限、新链复制提示。 */
export function VersionChainBar({
  t,
  state,
  chain,
  version,
  copyState,
  onSelectVersion,
  onCopy,
  onCopyChain,
  onToggleDiff,
}: VersionChainBarProps): ReactNode {
  const versions = chain.versions
  const count = versions.length
  const atCap = isChainAtCap(state)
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
          onClick: () => onSelectVersion(item.id),
        },
        `v${item.version} · ${nodeKindLabel(t, item)}`,
      ),
      h('span', { key: `origin-${item.id}`, className: 'po-origin' }, sourceLabel(t, item)),
      item.aborted ? h(Badge, { key: `aborted-${item.id}`, tone: 'warn' }, t('badgeAborted')) : null,
    )
  }
  nodes.push(h('span', { key: 'varstate', className: 'po-varstate' }, countText))

  const children: ReactNode[] = [
    h(
      'div',
      { key: 'verline', className: 'po-verline' },
      h(
        'div',
        { className: 'po-verchain', role: 'group', 'aria-label': `${t('versionChainAria')} · ${countText}` },
        nodes,
      ),
      h(
        'span',
        { className: 'po-push' },
        h(
          Button,
          {
            key: 'copy-chain',
            size: 'xs',
            className: 'po-btn-copy-chain',
            disabled: !version,
            onClick: () => {
              if (version) onCopyChain(version)
            },
          },
          version ? t('copyChain', { version: `v${version.version}` }) : t('copyChainPlain'),
        ),
        h(Button, { key: 'copy', size: 'xs', onClick: onCopy }, copyState === 'copied' ? t('copied') : t('copy')),
        h(
          Button,
          {
            key: 'diff',
            size: 'xs',
            'aria-expanded': state.diffOpen,
            disabled: !version,
            onClick: () => onToggleDiff(),
          },
          t('diff'),
        ),
      ),
    ),
  ]

  if (copyState === 'failed') {
    children.push(h('span', { key: 'copyfail', className: 'po-overhint', role: 'status' }, t('copyFailed')))
  }

  // 上限横幅的复制按钮固定指向链尾 v{max}，回切旧版本时也不与右上角按钮重名。
  if (atCap) {
    const copyTarget = versions[versions.length - 1]
    children.push(
      h(ChainLimitBanner, {
        t,
        copyLabel: copyTarget ? t('copyChain', { version: `v${copyTarget.version}` }) : undefined,
        onCopy: copyTarget ? () => onCopyChain(copyTarget) : undefined,
      }),
    )
  } else {
    const firstVersion = versions[0]
    const copyOrigin = versions.length === 1 && firstVersion?.source === 'copy' ? firstVersion.copiedFrom : undefined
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

  return h(Fragment, null, ...children)
}
