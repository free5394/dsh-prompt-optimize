import { createElement as h, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { effectiveContent, isEdited, primaryOptimizeTemplateId, type VersionChain } from '../../core/state/versions.ts'
import { MAX_CHAIN_VERSIONS } from '../../shared/contract.ts'
import type { HistorySnapshot } from '../../shared/history.ts'
import { clearHistory, deleteHistoryChain, formatClientApiError, loadHistory, type RpcConnection } from '../api.ts'
import type { Translate } from '../locales.ts'
import { Badge, Banner, Button } from '../primitives/index.ts'
import {
  HISTORY_RANGES,
  filterHistoryChains,
  formatHistoryTime,
  historyLatestVersion,
  historyModeLabel,
  historySourceKind,
  historySourceLabel,
  historyTemplateName,
  type HistoryRange,
} from './history-view.ts'

export type HistoryPageProps = {
  t: Translate
  language: 'zh' | 'en'
  connection?: RpcConnection
  persistHistory: boolean
  /** 外部弹窗打开时阻断 Escape 穿透。 */
  blocked?: boolean
  /** 首次拉取前等待在途写盘队列完成。 */
  onBeforeLoad?: () => Promise<void>
  /** 未打开详情时按 Escape 返回工作台。 */
  onLeave?: () => void
  onRestore: (chain: VersionChain, versionId?: string) => void
  onCopyVersion: (chain: VersionChain, versionId: string) => boolean
  onNotify: (message: string) => void
}

/** 历史页小图标：归档盒轮廓（空态与详情占位共用）。 */
function ArchiveIcon(): ReactNode {
  return h(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: 20,
      height: 20,
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    h('path', { d: 'M4 7.5 5.4 4.5h13.2L20 7.5' }),
    h('rect', { x: 4, y: 7.5, width: 16, height: 12, rx: 2 }),
    h('path', { d: 'M9.5 12h5' }),
  )
}

function emptyState(title: string, sub: string): ReactNode {
  return h(
    'div',
    { className: 'po-histempty', role: 'status' },
    h('div', { className: 'po-histemptyicon', 'aria-hidden': true }, h(ArchiveIcon)),
    h('div', { className: 'po-histemptytitle' }, title),
    h('p', { className: 'po-histemptysub' }, sub),
  )
}

/**
 * 历史记录页：左侧版本链列表（搜索 + 时间范围）、右侧详情与版本卡；
 * 支持恢复版本到工作台、复制为新链、单条删除与一键清空，Escape 关闭详情并把焦点还给列表。
 */
export function HistoryPage({
  t,
  language,
  connection,
  persistHistory,
  blocked = false,
  onBeforeLoad,
  onLeave,
  onRestore,
  onCopyVersion,
  onNotify,
}: HistoryPageProps): ReactNode {
  const [snapshot, setSnapshot] = useState<HistorySnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [range, setRange] = useState<HistoryRange>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const cardRefs = useRef(new Map<string, HTMLButtonElement>())
  const listRef = useRef<HTMLDivElement | null>(null)
  const detailRef = useRef<HTMLElement | null>(null)
  const detailBodyRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const returnFocusRef = useRef<string | null>(null)
  const focusListRef = useRef(false)
  const loadAbortRef = useRef<AbortController | null>(null)
  const tRef = useRef(t)
  tRef.current = t
  const onBeforeLoadRef = useRef(onBeforeLoad)
  onBeforeLoadRef.current = onBeforeLoad

  const reload = useCallback(() => {
    loadAbortRef.current?.abort()
    const controller = new AbortController()
    loadAbortRef.current = controller
    setLoading(true)
    setError(null)
    void (async () => {
      try {
        await onBeforeLoadRef.current?.()
        if (controller.signal.aborted) return
        const loaded = await loadHistory(connection, controller.signal)
        if (controller.signal.aborted || loadAbortRef.current !== controller) return
        setSnapshot(loaded)
        setLoading(false)
      } catch (reason: unknown) {
        if (controller.signal.aborted || loadAbortRef.current !== controller) return
        setError(formatClientApiError(reason, tRef.current).slice(0, 120))
        setLoading(false)
      }
    })()
    return () => {
      if (loadAbortRef.current === controller) loadAbortRef.current = null
      controller.abort()
    }
  }, [connection])

  useEffect(() => {
    setSelectedId(null)
    setSnapshot(null)
    setActionError(null)
    return reload()
  }, [reload, persistHistory])

  const closeDetail = useCallback(() => {
    setSelectedId((current) => {
      if (current !== null) returnFocusRef.current = current
      return null
    })
  }, [])

  useEffect(() => {
    if (selectedId !== null) {
      if (detailBodyRef.current) detailBodyRef.current.scrollTop = 0
      detailRef.current?.focus()
      return
    }
    if (returnFocusRef.current !== null) {
      const target = returnFocusRef.current
      returnFocusRef.current = null
      const element = cardRefs.current.get(target) ?? listRef.current
      element?.focus()
      return
    }
    if (focusListRef.current) {
      focusListRef.current = false
      listRef.current?.focus()
    }
  }, [selectedId])

  useEffect(() => {
    if (blocked) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (selectedId !== null) {
        event.preventDefault()
        closeDetail()
      } else if (onLeave) {
        event.preventDefault()
        onLeave()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [blocked, selectedId, closeDetail, onLeave])

  const chains = snapshot?.chains ?? []
  const filtered = useMemo(() => filterHistoryChains(chains, { query, range, now: Date.now() }), [chains, query, range])
  const selected = selectedId !== null ? (chains.find((chain) => chain.id === selectedId) ?? null) : null
  const evaluations = snapshot?.evaluations ?? []

  useEffect(() => {
    if (selectedId !== null && snapshot && !snapshot.chains.some((chain) => chain.id === selectedId)) {
      setSelectedId(null)
    }
  }, [selectedId, snapshot])

  const evalRefText = (chain: VersionChain, record: (typeof evaluations)[number]): string => {
    if (record.target === 'original') return t('evalRefOriginal')
    if (record.target === 'input') return t('evalRefInput')
    const version = record.versionId ? chain.versions.find((item) => item.id === record.versionId) : undefined
    if (version) return t('evalRefVersion', { version: `v${version.version}` })
    if (record.versionId) return t('evalRefVersion', { version: 'v' })
    return t('evalRefInput')
  }
  const evalSummary = (chain: VersionChain): { text: string; none: boolean } => {
    const chainEvaluations = evaluations
      .filter((item) => item.chainId === chain.id)
      .toSorted((left, right) => right.createdAt - left.createdAt)
    const latestComplete = chainEvaluations.find(
      (item) => (item.status ?? 'complete') === 'complete' && typeof item.score === 'number',
    )
    const latestScore = latestComplete?.score
    if (latestComplete && typeof latestScore === 'number') {
      return {
        text: t('histEvalScore', {
          score: latestScore,
          ref: evalRefText(chain, latestComplete),
        }),
        none: false,
      }
    }
    const latestAny = chainEvaluations[0]
    if (latestAny) {
      return {
        text: latestAny.status === 'partial' ? t('evalStatusPartial') : t('evalStatusDegraded'),
        none: false,
      }
    }
    return { text: t('histEvalNone'), none: true }
  }
  const versionEvalScore = (chain: VersionChain, versionId: string): number | null => {
    const matched = evaluations
      .filter(
        (item) =>
          item.chainId === chain.id &&
          item.target === 'version' &&
          item.versionId === versionId &&
          (item.status ?? 'complete') === 'complete' &&
          typeof item.score === 'number',
      )
      .toSorted((left, right) => right.createdAt - left.createdAt)[0]
    return matched ? (matched.score as number) : null
  }

  const removeChain = (id: string): void => {
    if (busy) return
    setBusy(true)
    setActionError(null)
    void deleteHistoryChain(connection, id)
      .then(() => {
        setSnapshot((previous) =>
          previous
            ? {
                chains: previous.chains.filter((chain) => chain.id !== id),
                evaluations: previous.evaluations.filter((item) => item.chainId !== id),
                skippedCorrupted: previous.skippedCorrupted,
              }
            : previous,
        )
        if (selectedId === id) {
          const index = filtered.findIndex((chain) => chain.id === id)
          const next = index >= 0 ? (filtered[index + 1] ?? filtered[index - 1]) : undefined
          if (next) returnFocusRef.current = next.id
          else focusListRef.current = true
          setSelectedId(null)
        }
        onNotify(t('histDeletedToast'))
      })
      .catch((reason: unknown) => setActionError(formatClientApiError(reason, tRef.current).slice(0, 120)))
      .finally(() => setBusy(false))
  }

  const clearAllHistory = (): void => {
    if (busy || chains.length === 0) return
    setBusy(true)
    setActionError(null)
    void clearHistory(connection)
      .then(() => {
        setSnapshot({ chains: [], evaluations: [], skippedCorrupted: 0 })
        focusListRef.current = true
        setSelectedId(null)
        listRef.current?.focus()
        onNotify(t('histClearedToast'))
      })
      .catch((reason: unknown) => setActionError(formatClientApiError(reason, tRef.current).slice(0, 120)))
      .finally(() => setBusy(false))
  }

  const restoreVersion = (chain: VersionChain, versionId: string): void => {
    onRestore(chain, versionId)
    onNotify(t('histLoadedToast'))
  }

  const copyVersion = (chain: VersionChain, versionId: string): void => {
    const target = chain.versions.find((item) => item.id === versionId)
    if (onCopyVersion(chain, versionId)) {
      onNotify(
        t('copyChainToast', {
          version: `v${target?.version ?? 1}`,
          remaining: MAX_CHAIN_VERSIONS - 1,
          max: MAX_CHAIN_VERSIONS,
        }),
      )
    }
  }

  const renderList = (): ReactNode => {
    if (loading && !snapshot) {
      return h('p', { className: 'po-histloading', role: 'status' }, t('histLoading'))
    }
    if (error && !snapshot) {
      return h(
        'div',
        { className: 'po-histfail' },
        h(Banner, { tone: 'error', role: 'alert' }, t('histLoadError', { reason: error })),
        h(Button, { variant: 'default', size: 'xs', onClick: () => void reload() }, t('retry')),
      )
    }
    if (chains.length === 0) return emptyState(t('histEmptyTitle'), t('histEmptySub'))
    if (filtered.length === 0) return emptyState(t('histNoMatchTitle'), t('histNoMatchSub'))
    return h(
      'ul',
      { className: 'po-histlist', 'aria-label': t('histListAria') },
      filtered.map((chain) => {
        const latest = historyLatestVersion(chain)
        const templateName = historyTemplateName(primaryOptimizeTemplateId(chain), language)
        const summary = evalSummary(chain)
        const selectedNow = selectedId === chain.id
        return h(
          'li',
          { key: chain.id, className: 'po-histitem' },
          h(
            'button',
            {
              type: 'button',
              id: `po-hist-card-${chain.id}`,
              className: selectedNow ? 'po-histcard po-is-selected' : 'po-histcard',
              'aria-pressed': selectedNow,
              'aria-current': selectedNow ? 'true' : undefined,
              ref: (element: HTMLButtonElement | null) => {
                if (element) cardRefs.current.set(chain.id, element)
                else cardRefs.current.delete(chain.id)
              },
              onClick: () => {
                returnFocusRef.current = null
                setSelectedId(chain.id)
                onNotify(t('histOpenedToast'))
              },
            },
            h(
              'span',
              { className: 'po-histtop' },
              h('span', { className: 'po-histtag' }, `${templateName} · ${historyModeLabel(chain, t)}`),
              h(
                'time',
                { className: 'po-histtime', dateTime: new Date(chain.updatedAt).toISOString() },
                formatHistoryTime(chain.updatedAt, Date.now()),
              ),
            ),
            h('span', { className: 'po-histpreview' }, chain.originalPrompt.replace(/\s+/g, ' ').trim()),
            h(
              'span',
              { className: 'po-histmeta' },
              latest ? h('span', { className: 'po-histver' }, `v${latest.version}`) : null,
              h(
                'span',
                { className: 'po-histmetatext' },
                latest ? `${summary.text} · ${t('histSourcePrefix')}${historySourceLabel(latest, t)}` : summary.text,
              ),
            ),
          ),
        )
      }),
    )
  }

  const renderDetail = (chain: VersionChain): ReactNode => {
    const templateName = historyTemplateName(primaryOptimizeTemplateId(chain), language)
    const summary = evalSummary(chain)
    const versions = chain.versions.toReversed()
    return h(
      'aside',
      {
        className: 'po-histdetail',
        'aria-label': t('histDetailAria'),
        tabIndex: -1,
        ref: (element: HTMLElement | null) => {
          detailRef.current = element
        },
      },
      h(
        'header',
        { className: 'po-histdhead' },
        h(
          'div',
          { className: 'po-histdmain' },
          h(
            'div',
            { className: 'po-histdbadges' },
            h(Badge, { tone: 'ghost', className: 'po-badge-dim' }, templateName),
            h(Badge, { tone: 'info' }, historyModeLabel(chain, t)),
          ),
          h(
            'div',
            { className: 'po-histdmeta' },
            h('span', null, `${t('histCreatedPrefix')}${formatHistoryTime(chain.createdAt, Date.now())}`),
            h('span', { className: 'po-histdot' }, '·'),
            h('span', { className: summary.none ? 'po-histevalsum po-is-none' : 'po-histevalsum' }, summary.text),
          ),
        ),
        h(
          'div',
          { className: 'po-histdacts' },
          h(
            Button,
            {
              variant: 'ghost',
              size: 'xs',
              className: 'po-btn-danger-text po-histdelete',
              disabled: busy,
              onClick: () => removeChain(chain.id),
            },
            t('histDelete'),
          ),
          h(
            Button,
            { variant: 'ghost', size: 'xs', className: 'po-histclose', onClick: closeDetail },
            h('span', { 'aria-hidden': true }, '×'),
            t('histClose'),
          ),
        ),
      ),
      h(
        'div',
        {
          className: 'po-histdbody',
          ref: (element: HTMLDivElement | null) => {
            detailBodyRef.current = element
          },
        },
        h(
          'article',
          { className: 'po-historig' },
          h('div', { className: 'po-histlabel' }, t('histOrigLabel')),
          h('div', { className: 'po-histfulltext' }, chain.originalPrompt),
        ),
        h(
          'div',
          { className: 'po-histversions' },
          versions.map((version) =>
            h(
              'article',
              { key: version.id, className: 'po-histvcard' },
              h(
                'header',
                { className: 'po-histvhead' },
                h(
                  'div',
                  { className: 'po-histvleft' },
                  h('span', { className: 'po-histver' }, `v${version.version}`),
                  h(
                    'span',
                    { className: `po-histsrc po-histsrc-${historySourceKind(version)}` },
                    historySourceLabel(version, t),
                  ),
                  isEdited(version) ? h(Badge, { tone: 'info' }, t('badgeEdited')) : null,
                  version.aborted ? h(Badge, { tone: 'warn' }, t('badgeAborted')) : null,
                  h(
                    'time',
                    { className: 'po-histvtime', dateTime: new Date(version.createdAt).toISOString() },
                    formatHistoryTime(version.createdAt, Date.now(), { includeSeconds: true }),
                  ),
                  (() => {
                    const versionScore = versionEvalScore(chain, version.id)
                    return versionScore !== null
                      ? h(
                          'span',
                          {
                            className: 'po-histveval',
                            'data-testid': `hist-version-eval-${version.version}`,
                          },
                          t('histVerEval', { score: versionScore }),
                        )
                      : null
                  })(),
                ),
                h(
                  'span',
                  { className: 'po-histvacts' },
                  h(
                    Button,
                    {
                      variant: 'default',
                      size: 'xs',
                      className: 'po-histcopy',
                      onClick: () => copyVersion(chain, version.id),
                    },
                    t('histCopyNewChain'),
                  ),
                  h(
                    Button,
                    {
                      variant: 'soft',
                      size: 'xs',
                      className: 'po-histuse',
                      onClick: () => restoreVersion(chain, version.id),
                    },
                    t('histUse'),
                  ),
                ),
              ),
              version.feedback
                ? h(
                    'div',
                    { className: 'po-histnote' },
                    h('div', { className: 'po-histlabel' }, t('histNoteLabel')),
                    h('div', { className: 'po-histnotetext' }, version.feedback),
                  )
                : null,
              h('div', { className: 'po-histlabel' }, t('histOutLabel')),
              h('div', { className: 'po-histfulltext' }, effectiveContent(version)),
            ),
          ),
        ),
      ),
    )
  }

  const total = chains.length
  return h(
    'div',
    { className: 'po-page po-histpage' },
    h('p', { className: 'po-eyebrow' }, t('historyEyebrow')),
    h(
      'h1',
      { className: 'po-pagetitle' },
      t('historyTitle'),
      ' ',
      h('span', { className: 'po-countpill' }, String(total)),
    ),
    persistHistory
      ? null
      : h(Banner, { tone: 'info', role: 'status' }, t('settingsPersistOff'), ' · ', t('settingsPersistHint')),
    h(
      'div',
      { className: 'po-histtools' },
      h(
        'div',
        { className: 'po-histsearch' },
        h(
          'svg',
          {
            viewBox: '0 0 24 24',
            width: 15,
            height: 15,
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            'aria-hidden': true,
          },
          h('circle', { cx: 11, cy: 11, r: 6.5 }),
          h('path', { d: 'm16 16 4.5 4.5' }),
        ),
        h('input', {
          ref: searchRef,
          type: 'search',
          value: query,
          placeholder: t('historySearchPlaceholder'),
          'aria-label': t('historySearchAria'),
          onChange: (event: { currentTarget: { value: string } }) => setQuery(event.currentTarget.value),
        }),
      ),
      h(
        'select',
        {
          value: range,
          'aria-label': t('historyRangeAria'),
          onChange: (event: { currentTarget: { value: string } }) =>
            setRange(event.currentTarget.value as HistoryRange),
        },
        ...HISTORY_RANGES.map((item) =>
          h(
            'option',
            { key: item, value: item },
            t(
              item === 'all'
                ? 'histRangeAll'
                : item === 'today'
                  ? 'histRangeToday'
                  : item === 'yesterday'
                    ? 'histRangeYesterday'
                    : 'histRangeWeek',
            ),
          ),
        ),
      ),
    ),
    actionError ? h(Banner, { tone: 'warn', role: 'alert' }, t('histActionError', { reason: actionError })) : null,
    (snapshot?.skippedCorrupted ?? 0) > 0
      ? h(Banner, { tone: 'warn', role: 'status' }, t('histCorruptedBanner', { count: snapshot!.skippedCorrupted }))
      : null,
    h(
      'div',
      { className: selected ? 'po-histlayout po-is-open' : 'po-histlayout' },
      h('div', { className: 'po-histcol', ref: listRef, tabIndex: -1, 'aria-label': t('histListAria') }, renderList()),
      selected ? renderDetail(selected) : null,
    ),
    h(
      'p',
      { className: 'po-histfoot' },
      h('span', null, t(total === 1 ? 'histFootOne' : 'histFoot', { n: total })),
      h(
        'button',
        {
          type: 'button',
          className: 'po-linkbtn',
          disabled: busy || total === 0,
          onClick: clearAllHistory,
        },
        t('histClear'),
      ),
    ),
  )
}
