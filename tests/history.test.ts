import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appendVersion, createChain, type VersionChain } from '../src/core/state/versions.ts'
import { HistoryError, HistoryService, type HostStorageDomain, type HostStorageTable } from '../src/server/history.ts'
import type { HostRpcResult } from '../src/server/index.ts'
import {
  HISTORY_DOMAIN_LAYOUT,
  HISTORY_DOMAIN_NAME,
  HISTORY_TABLE_CHAINS,
  HISTORY_TABLE_EVALUATIONS,
} from '../src/shared/history.ts'
import {
  RPC_CHANNEL,
  RPC_ENDPOINT_CONFIG_UPDATE,
  RPC_ENDPOINT_HISTORY_CLEAR,
  RPC_ENDPOINT_HISTORY_DELETE,
  RPC_ENDPOINT_HISTORY_LIST,
  RPC_ENDPOINT_HISTORY_SAVE,
} from '../src/shared/contract.ts'
import { createServerHost } from './fixtures/server-host.ts'

type MemoryTables = Map<string, Map<string, unknown>>

/** 内存版宿主存储域：只实现历史服务使用的表子集，并记录打开时的领域声明。 */
function fakeStorage() {
  const tables: MemoryTables = new Map()
  const opened: unknown[] = []
  const service = {
    async open(spec: unknown): Promise<HostStorageDomain> {
      opened.push(spec)
      return {
        table(name: string): HostStorageTable {
          let map = tables.get(name)
          if (!map) {
            map = new Map()
            tables.set(name, map)
          }
          const table = map
          return {
            get: (key) => table.get(key) as never,
            entries: () => table.entries() as never,
            put: async (key, value) => {
              table.set(key, value)
            },
            delete: async (key) => table.delete(key),
            deleteMany: async (keys) => {
              let count = 0
              for (const key of keys) if (table.delete(key)) count += 1
              return count
            },
          }
        },
        close: () => undefined,
      }
    },
  }
  return { service, tables, opened }
}

function makeChain(id: string, createdAt: number, prompt = `提示词 ${id}`): VersionChain {
  const empty = createChain({ id, originalPrompt: prompt, mode: 'user', now: createdAt })
  const appended = appendVersion(empty, {
    source: 'optimize',
    templateId: 'builtin-optimize-user',
    generatedContent: `结果 ${id}`,
    aborted: false,
    usage: null,
    durationMs: 12,
    ttftMs: 6,
    provider: 'p',
    model: 'm',
    createdAt,
  })
  assert.ok(appended)
  return appended.chain
}

function evaluationRecord(id: string, chainId: string, createdAt: number) {
  return {
    id,
    chainId,
    templateId: 'builtin-optimize-user',
    provider: 'p',
    model: 'm',
    status: 'complete',
    createdAt,
    durationMs: 10,
    ttftMs: 5,
    usage: null,
    outputPreview: '预览',
  }
}

test('HistoryService 持久模式落库、按活跃时间倒序、删除连带清理评估与清空', async () => {
  const storage = fakeStorage()
  let persist = true
  const warnings: unknown[] = []
  const service = new HistoryService({
    getStorage: () => storage.service,
    isPersistEnabled: () => persist,
    logger: { warn: (...args) => warnings.push(args) },
  })
  assert.equal(storage.opened.length, 0)
  await service.saveChain(makeChain('chain-a', 1000))
  await service.saveChain(makeChain('chain-b', 2000))
  const domainSpec = storage.opened[0] as { name: string; layout: string; invalidRecords: string }
  assert.equal(domainSpec.name, HISTORY_DOMAIN_NAME)
  assert.equal(domainSpec.layout, HISTORY_DOMAIN_LAYOUT)
  assert.equal(domainSpec.invalidRecords, 'backup-and-skip')

  const listed = await service.list()
  assert.deepEqual(
    listed.chains.map((chain) => chain.id),
    ['chain-b', 'chain-a'],
  )
  storage.tables.get(HISTORY_TABLE_EVALUATIONS)?.set('e-1', evaluationRecord('e-1', 'chain-a', 1500))
  storage.tables.get(HISTORY_TABLE_EVALUATIONS)?.set('e-2', evaluationRecord('e-2', 'chain-b', 2500))
  assert.equal((await service.list()).evaluations.length, 2)

  assert.equal(await service.deleteChain('chain-a'), true)
  assert.equal(storage.tables.get(HISTORY_TABLE_CHAINS)?.has('chain-a'), false)
  const afterDelete = await service.list()
  assert.deepEqual(
    afterDelete.evaluations.map((item) => item.id),
    ['e-2'],
  )
  await assert.rejects(
    () => service.deleteChain('bad id!'),
    (error: unknown) => error instanceof HistoryError && error.kind === 'invalid',
  )

  assert.equal(await service.clear(), 1)
  assert.equal(storage.tables.get(HISTORY_TABLE_CHAINS)?.size, 0)
  assert.equal(storage.tables.get(HISTORY_TABLE_EVALUATIONS)?.size, 0)
  assert.equal(warnings.length, 0)
  await service.dispose()
})

test('HistoryService 隐私模式只写内存且不销毁既有持久化数据，切回后合并可见', async () => {
  const storage = fakeStorage()
  let persist = true
  const service = new HistoryService({
    getStorage: () => storage.service,
    isPersistEnabled: () => persist,
  })
  await service.saveChain(makeChain('persisted', 1000))
  persist = false
  await service.saveChain(makeChain('memory', 2000))
  assert.equal(storage.tables.get(HISTORY_TABLE_CHAINS)?.has('persisted'), true)
  assert.equal(storage.tables.get(HISTORY_TABLE_CHAINS)?.has('memory'), false)
  const inPrivacy = await service.list()
  assert.deepEqual(
    inPrivacy.chains.map((chain) => chain.id),
    ['memory', 'persisted'],
  )
  // 隐私模式显式删除仍同时作用于内存与持久化。
  assert.equal(await service.deleteChain('persisted'), true)
  assert.equal(storage.tables.get(HISTORY_TABLE_CHAINS)?.has('persisted'), false)
  await service.clear()
  assert.equal((await service.list()).chains.length, 0)
  await service.dispose()
})

test('HistoryService 拒绝坏记录、超限淘汰最久未活跃链，缺存储时按模式降级', async () => {
  const storage = fakeStorage()
  let persist = true
  const service = new HistoryService({
    getStorage: () => storage.service,
    isPersistEnabled: () => persist,
    maxChains: 2,
  })
  await assert.rejects(
    () => service.saveChain({ id: 'bad', versions: 'oops' }),
    (error: unknown) => error instanceof HistoryError && error.kind === 'invalid',
  )
  await service.saveChain(makeChain('old', 1000))
  await service.saveChain(makeChain('mid', 2000))
  await service.saveChain(makeChain('new', 3000))
  assert.deepEqual(
    (await service.list()).chains.map((chain) => chain.id),
    ['new', 'mid'],
  )

  const noStorage = new HistoryService({ isPersistEnabled: () => persist })
  await assert.rejects(
    () => noStorage.list(),
    (error: unknown) => error instanceof HistoryError && error.kind === 'unavailable',
  )
  persist = false
  await noStorage.saveChain(makeChain('offline', 5000))
  assert.deepEqual(
    (await noStorage.list()).chains.map((chain) => chain.id),
    ['offline'],
  )
  await noStorage.dispose()
  await service.dispose()
  await assert.rejects(
    () => service.list(),
    (error: unknown) => error instanceof HistoryError && error.kind === 'unavailable',
  )
})

function invokeRpc(
  host: ReturnType<typeof createServerHost>,
  endpoint: string,
  payload: unknown,
): Promise<HostRpcResult> {
  const registered = host.rpcHandlers.find((entry) => entry.channel === RPC_CHANNEL)
  assert.ok(registered)
  return registered.handler(endpoint, payload, new AbortController().signal, { principal: { kind: 'owner' } } as never)
}

test('服务端 RPC 接入历史存储域并支持列表、保存、删除、清空与错误码', async () => {
  const storage = fakeStorage()
  const host = createServerHost({ persistHistory: true }, { services: { storageDomain: storage.service } })
  host.load()
  const saved = await invokeRpc(host, RPC_ENDPOINT_HISTORY_SAVE, { chain: makeChain('chain-rpc', 1000) })
  assert.equal(saved.ok, true)
  const listed = await invokeRpc(host, RPC_ENDPOINT_HISTORY_LIST, null)
  assert.equal(listed.ok, true)
  assert.equal(listed.ok ? (listed.value as { chains: VersionChain[] }).chains.length : 0, 1)
  const invalid = await invokeRpc(host, RPC_ENDPOINT_HISTORY_SAVE, { chain: { id: 'x' } })
  assert.equal(invalid.ok, false)
  assert.equal(!invalid.ok ? invalid.error?.code : '', 'prompt-studio/history-invalid')
  const deleted = await invokeRpc(host, RPC_ENDPOINT_HISTORY_DELETE, { id: 'chain-rpc' })
  assert.equal(deleted.ok, true)
  const cleared = await invokeRpc(host, RPC_ENDPOINT_HISTORY_CLEAR, null)
  assert.equal(cleared.ok, true)
  host.dispose()

  const noStorageHost = createServerHost({ persistHistory: true })
  noStorageHost.load()
  const unavailable = await invokeRpc(noStorageHost, RPC_ENDPOINT_HISTORY_LIST, null)
  assert.equal(unavailable.ok, false)
  assert.equal(!unavailable.ok ? unavailable.error?.code : '', 'prompt-studio/history-unavailable')
  noStorageHost.dispose()
})

test('配置写回经宿主 configEditor：合法补丁落到插件条目、返回合并配置，非法补丁不改动', async () => {
  const edits: unknown[] = []
  const entry = { options: { id: 'prompt-optimize' } }
  const host = createServerHost(
    {},
    {
      entry,
      services: {
        configEditor: {
          entries: () => [entry],
          edit: async (target: unknown, change: (current: Record<string, unknown>) => Record<string, unknown>) => {
            const next = change({ defaultMode: host.config.defaultMode.get() })
            edits.push({ target, next })
            const mode = next.defaultMode === 'system' ? 'system' : 'user'
            const template =
              typeof next.defaultTemplateId === 'string' ? next.defaultTemplateId : host.config.defaultTemplateId.get()
            host.update({
              defaultMode: mode,
              defaultTemplateId: template as never,
              maxInputChars:
                typeof next.maxInputChars === 'number' ? next.maxInputChars : host.config.maxInputChars.get(),
              persistHistory:
                typeof next.persistHistory === 'boolean' ? next.persistHistory : host.config.persistHistory.get(),
            })
          },
        },
      },
    },
  )
  host.load()
  const updated = await invokeRpc(host, RPC_ENDPOINT_CONFIG_UPDATE, {
    defaultMode: 'system',
    defaultTemplateId: 'builtin-optimize-system',
    maxInputChars: 500,
    persistHistory: false,
  })
  assert.equal(updated.ok, true)
  const config = updated.ok ? (updated.value as { config: Record<string, unknown> }).config : null
  assert.deepEqual(config, {
    defaultMode: 'system',
    defaultTemplateId: 'builtin-optimize-system',
    maxInputChars: 500,
    persistHistory: false,
  })
  assert.equal(edits.length, 1)
  assert.equal(host.config.maxInputChars.get(), 500)
  assert.equal(host.config.persistHistory.get(), false)

  const invalidRange = await invokeRpc(host, RPC_ENDPOINT_CONFIG_UPDATE, { maxInputChars: 1 })
  assert.equal(invalidRange.ok, false)
  assert.equal(!invalidRange.ok ? invalidRange.error?.code : '', 'prompt-studio/config-invalid')
  const invalidTemplate = await invokeRpc(host, RPC_ENDPOINT_CONFIG_UPDATE, {
    defaultMode: 'system',
    defaultTemplateId: 'builtin-optimize-user',
  })
  assert.equal(invalidTemplate.ok, false)
  const unknownKey = await invokeRpc(host, RPC_ENDPOINT_CONFIG_UPDATE, { defaultMode: 'user', hacked: true })
  assert.equal(unknownKey.ok, false)
  assert.equal(edits.length, 1)
  host.dispose()
})

test('配置写回在缺少 configEditor 或条目时返回 config-unavailable', async () => {
  const host = createServerHost()
  host.load()
  const result = await invokeRpc(host, RPC_ENDPOINT_CONFIG_UPDATE, { persistHistory: false })
  assert.equal(result.ok, false)
  assert.equal(!result.ok ? result.error?.code : '', 'prompt-studio/config-unavailable')
  host.dispose()
})
