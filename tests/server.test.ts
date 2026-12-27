import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Config } from '../src/server/index.ts'
import { CONFIG_DEFAULTS, CONFIG_KEYS } from '../src/shared/contract.ts'
import { createServerHost } from './fixtures/server-host.ts'

test('四项配置都是顶层 volatile，且默认值与共享契约一致', () => {
  const fields = Config.dict ?? {}
  assert.deepEqual(Object.keys(fields).toSorted(), [...CONFIG_KEYS].toSorted())
  for (const key of CONFIG_KEYS) assert.equal(fields[key]?.meta.volatile, true)
  assert.equal(fields.defaultMode?.meta.default, CONFIG_DEFAULTS.defaultMode)
  assert.equal(fields.defaultTemplateId?.meta.default, CONFIG_DEFAULTS.defaultTemplateId)
  assert.equal(fields.maxInputChars?.meta.default, CONFIG_DEFAULTS.maxInputChars)
  assert.equal(fields.persistHistory?.meta.default, CONFIG_DEFAULTS.persistHistory)

  const host = createServerHost()
  assert.equal(host.config.defaultMode.get(), CONFIG_DEFAULTS.defaultMode)
  assert.equal(host.config.defaultTemplateId.get(), CONFIG_DEFAULTS.defaultTemplateId)
  assert.equal(host.config.maxInputChars.get(), CONFIG_DEFAULTS.maxInputChars)
  assert.equal(host.config.persistHistory.get(), CONFIG_DEFAULTS.persistHistory)
})

test('配置 schema 拒绝非法枚举与越界数值', () => {
  assert.throws(() => Config({ defaultMode: 'invalid' as never }), /defaultMode/)
  assert.throws(() => Config({ maxInputChars: 0 }), /maxInputChars/)
  assert.throws(() => Config({ maxInputChars: 1.5 }), /maxInputChars/)
  assert.doesNotThrow(() => Config({ maxInputChars: 1 }))
})

test('服务端 apply 是宿主加载器接缝，可接收实时 volatile 配置', () => {
  const host = createServerHost({ maxInputChars: 42 })
  assert.doesNotThrow(() => host.load())
  assert.equal(host.applyCount, 1)
  assert.equal(host.config.maxInputChars.get(), 42)
  assert.equal(host.config.defaultMode.get(), CONFIG_DEFAULTS.defaultMode)
})

test('Config 产出的 Volatile 引用可经 updateVolatile 就地刷新，且不触发夹具销毁', () => {
  const host = createServerHost()
  host.load()
  const originalCtx = host.ctx
  const originalConfig = host.config
  let disposals = 0
  host.ctx.on('dispose', () => {
    disposals += 1
  })
  host.ctx.effect(() => () => {
    disposals += 1
  })

  // 当前 apply 为空壳：这里验证 Config 产出的 Volatile 引用可被就地刷新，不宣称宿主真实热更新行为。
  host.update({ maxInputChars: 43, defaultMode: 'system' })

  assert.equal(host.applyCount, 1)
  assert.equal(host.ctx, originalCtx)
  assert.equal(host.config, originalConfig)
  assert.equal(host.config.maxInputChars.get(), 43)
  assert.equal(host.config.defaultMode.get(), 'system')
  assert.equal(host.config.defaultTemplateId.get(), CONFIG_DEFAULTS.defaultTemplateId)
  assert.equal(disposals, 0)
  host.dispose()
  assert.equal(disposals, 2)
})

test('非法 volatile 更新被 Config 拒绝，不污染原快照', () => {
  const host = createServerHost()
  host.load()

  assert.throws(() => host.update({ defaultMode: 'system', maxInputChars: 0 }), /maxInputChars/)

  assert.equal(host.applyCount, 1)
  assert.equal(host.config.maxInputChars.get(), CONFIG_DEFAULTS.maxInputChars)
  assert.equal(host.config.defaultMode.get(), CONFIG_DEFAULTS.defaultMode)
})
