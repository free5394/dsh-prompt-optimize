import assert from 'node:assert/strict'
import type { ClientContext } from '../../src/client/index.ts'
import { en, NS, zh, type Translate } from '../../src/client/locales.ts'

export type SlotRegistration = {
  name?: string
  key?: string
  id?: string
  locale?: string
  label?: () => string
  [key: string]: unknown
}

/** 可复用的客户端宿主接缝：登记生命周期、语言包与槽位注册，按逆序释放。 */
export function createClientHost(translate: Translate = (key) => zh[key]) {
  const registrations: SlotRegistration[] = []
  const disposers: (() => void)[] = []
  const effectLabels: string[] = []
  let dictionaryCount = 0
  const ctx: ClientContext = {
    effect(callback, label) {
      const dispose = callback()
      if (dispose) disposers.push(dispose)
      effectLabels.push(label ?? '')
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
    },
    slots: {
      inject(name, factory) {
        assert.ok(['main', 'sidebar.panellist'].includes(name))
        return factory()
      },
      register(options) {
        const entry = options as SlotRegistration
        registrations.push(entry)
        return () => {
          registrations.splice(registrations.indexOf(entry), 1)
        }
      },
    },
  }
  return {
    ctx,
    registrations,
    effectLabels,
    get dictionaryCount() {
      return dictionaryCount
    },
    disposeOne(label: string) {
      const index = effectLabels.indexOf(label)
      assert.notEqual(index, -1)
      effectLabels.splice(index, 1)
      disposers.splice(index, 1)[0]?.()
    },
    dispose() {
      for (const dispose of disposers.splice(0).toReversed()) dispose()
    },
  }
}
