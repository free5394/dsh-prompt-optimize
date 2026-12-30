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
}

/** 可复用的客户端宿主接缝：登记生命周期、语言包、语言快照与槽位注册，按逆序释放。 */
export function createClientHost(translate: Translate = (key) => zh[key], config: ClientHostOptions = {}) {
  const registrations: SlotRegistration[] = []
  const effects: EffectRecord[] = []
  const listeners = new Set<() => void>()
  let dictionaryCount = 0
  let active: 'zh' | 'en' = config.language ?? 'zh'
  let revision = 1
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
    slots: {
      inject(name, factory) {
        assert.ok(['main', 'sidebar.panellist'].includes(name))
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
