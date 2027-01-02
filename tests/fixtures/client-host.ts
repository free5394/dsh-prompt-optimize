import assert from 'node:assert/strict'
import type { ClientContext } from '../../src/client/index.ts'
import type { LocaleSnapshotLike, RpcCallResult } from '../../src/client/api.ts'
import { en, NS, zh, type Translate } from '../../src/client/locales.ts'

export type SlotRegistration = {
  name?: string
  key?: string
  id?: string
  locale?: string
  label?: () => string
  [key: string]: unknown
}

type EffectRecord = { label: string; dispose: (() => void) | undefined }

export type ClientHostOptions = {
  /** 模拟宿主 connection.rpc.call；默认返回空目录。 */
  rpcCall?: (channel: string, endpoint: string, payload: unknown, signal?: AbortSignal) => Promise<RpcCallResult>
  language?: 'zh' | 'en'
  /** 初始会话与草稿；默认一个保留主视图的空草稿会话。 */
  sessions?: Record<string, { draft?: string; mainView?: boolean }>
}

/** 可复用的客户端宿主接缝：登记生命周期、语言包、语言快照与槽位注册，按逆序释放。 */
export function createClientHost(translate: Translate = (key) => zh[key], config: ClientHostOptions = {}) {
  const registrations: SlotRegistration[] = []
  const effects: EffectRecord[] = []
  const listeners = new Set<() => void>()
  let dictionaryCount = 0
  let active: 'zh' | 'en' = config.language ?? 'zh'
  let revision = 1
  type HostSession = { draft: string; mainView: boolean }
  const sessions = new Map<string, HostSession>()
  for (const [id, seed] of Object.entries(config.sessions ?? { 'session-1': { draft: '', mainView: true } })) {
    sessions.set(id, { draft: seed.draft ?? '', mainView: seed.mainView ?? false })
  }
  const notices: { sessionId: string; level: 'info' | 'error'; text: string }[] = []
  const openSessionCalls: string[] = []
  const setDraftCalls: { sessionId: string; text: string }[] = []
  let panel: string | null = null
  type ScopeToken = { sessionId: string }
  const sessionListState = () => ({
    ids: [...sessions.keys()],
    byId: Object.fromEntries(
      [...sessions.entries()].map(([id, session]) => [id, { id, retainedBy: { mainView: session.mainView ? 1 : 0 } }]),
    ),
  })
  const snapshot = (): LocaleSnapshotLike => ({ active, revision })
  const rpcCall =
    config.rpcCall ??
    (async (): Promise<RpcCallResult> => ({
      ok: true,
      value: {
        defaultSelection: null,
        models: [],
        maxInputChars: 20000,
        defaultMode: 'user',
        defaultTemplateId: 'builtin-optimize-user',
      },
    }))
  const ctx: ClientContext = {
    effect(callback, label) {
      const dispose = callback()
      effects.push({ label: label ?? '', dispose: dispose ?? undefined })
    },
    locale: {
      register(namespace, dictionaries) {
        assert.equal(namespace, NS)
        assert.equal(dictionaries.en, en)
        assert.equal(dictionaries.zh, zh)
        dictionaryCount += 1
        return () => {
          dictionaryCount -= 1
        }
      },
      bind(namespace) {
        assert.equal(namespace, NS)
        return translate
      },
      getLocale() {
        return snapshot()
      },
      getSnapshot() {
        return snapshot()
      },
      subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
    },
    connection: {
      rpc: { call: rpcCall },
    },
    sessions: {
      list: { getSnapshot: sessionListState },
      scope(sessionId: string) {
        if (!sessions.has(sessionId)) return undefined
        return { sessionId } satisfies ScopeToken
      },
    },
    conversation: {
      input: {
        for(scope: never) {
          const { sessionId } = scope as ScopeToken
          const session = sessions.get(sessionId)
          if (!session) throw new Error('会话作用域已失效')
          return {
            state: {
              getSnapshot: () => ({ draft: session.draft }),
            },
            setDraft(text: string) {
              session.draft = text
              setDraftCalls.push({ sessionId, text })
            },
            notify(level: 'info' | 'error', text: string) {
              notices.push({ sessionId, level, text })
            },
          }
        },
      },
    },
    layout: {
      selectPanel(next: string | null) {
        panel = next
      },
    },
    uiWorkspace: {
      openSession(sessionId: string) {
        openSessionCalls.push(sessionId)
        for (const [id, session] of sessions) session.mainView = id === sessionId
        panel = null
      },
    },
    slots: {
      inject(name, factory) {
        assert.ok(['main', 'sidebar.panellist', 'conversation.input.left'].includes(name))
        return factory()
      },
      register(options) {
        const entry = options as SlotRegistration
        registrations.push(entry)
        let disposed = false
        return () => {
          if (disposed) return
          disposed = true
          const index = registrations.indexOf(entry)
          if (index !== -1) registrations.splice(index, 1)
        }
      },
    },
  }
  return {
    ctx,
    registrations,
    get effectLabels() {
      return effects.map((effect) => effect.label)
    },
    get dictionaryCount() {
      return dictionaryCount
    },
    get language() {
      return active
    },
    get panel() {
      return panel
    },
    get notices() {
      return notices
    },
    get openSessionCalls() {
      return openSessionCalls
    },
    get setDraftCalls() {
      return setDraftCalls
    },
    getMainSessionId(): string | undefined {
      for (const [id, session] of sessions) if (session.mainView) return id
      return undefined
    },
    getDraft(sessionId: string): string | undefined {
      return sessions.get(sessionId)?.draft
    },
    /** 模拟用户在源会话里编辑草稿。 */
    editDraft(sessionId: string, draft: string) {
      const session = sessions.get(sessionId)
      assert.ok(session, `unknown session ${sessionId}`)
      session.draft = draft
    },
    /** 模拟宿主切换当前主会话（不调用我们的 openSession）。 */
    switchMainSession(sessionId: string) {
      for (const [id, session] of sessions) session.mainView = id === sessionId
    },
    removeSession(sessionId: string) {
      sessions.delete(sessionId)
    },
    setLanguage(next: 'zh' | 'en') {
      active = next
      revision += 1
      for (const listener of listeners) listener()
    },
    disposeOne(label: string) {
      const index = effects.findIndex((effect) => effect.label === label)
      assert.notEqual(index, -1)
      const dispose = effects.splice(index, 1)[0]?.dispose
      dispose?.()
      return dispose
    },
    dispose() {
      for (const effect of effects.splice(0).toReversed()) effect.dispose?.()
    },
  }
}
