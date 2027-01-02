import {
  HISTORY_DOMAIN_LAYOUT,
  HISTORY_DOMAIN_NAME,
  HISTORY_DOMAIN_VERSION,
  HISTORY_MAX_CHAINS,
  HISTORY_TABLE_CHAINS,
  HISTORY_TABLE_EVALUATIONS,
  HISTORY_TABLE_TEMPLATES,
  RecordValidationError,
  chainRecordSchema,
  evaluationBelongsToChain,
  evaluationRecordSchema,
  isValidHistoryKey,
  templateRecordSchema,
  type EvaluationRecord,
  type HistorySnapshot,
  type RecordSchema,
  type TemplateRecord,
} from '../shared/history.ts'
import type { VersionChain } from '../shared/versions.ts'

/** 宿主存储表接口（storage-domain 的 KvTable 子集）。 */
export type HostStorageTable<T = unknown> = {
  get(key: string): T | undefined
  entries(): IterableIterator<[string, T]>
  put(key: string, value: T): Promise<void>
  delete(key: string): Promise<boolean>
  deleteMany?(keys: readonly string[]): Promise<number>
}

/** 宿主存储域句柄（storage-domain 的 Domain 子集）。 */
export type HostStorageDomain = {
  table(name: string): HostStorageTable
  close?(): Promise<void> | void
}

/** 宿主存储域服务（storage-domain 的 DomainFacility 子集）。 */
export type HostStorageDomainService = {
  open(spec: HistoryDomainSpec): Promise<HostStorageDomain>
}

/** 传给宿主 storageDomain.open 的领域声明；形状对齐 domain spec（per-record + 记录级 schema）。 */
export type HistoryDomainSpec = {
  name: string
  version: number
  layout: typeof HISTORY_DOMAIN_LAYOUT
  invalidRecords: 'backup-and-skip'
  tables: {
    [HISTORY_TABLE_TEMPLATES]: { valueSchema: RecordSchema<TemplateRecord> }
    [HISTORY_TABLE_CHAINS]: { valueSchema: RecordSchema<VersionChain> }
    [HISTORY_TABLE_EVALUATIONS]: { valueSchema: RecordSchema<EvaluationRecord> }
  }
}

export const HISTORY_DOMAIN_SPEC: HistoryDomainSpec = {
  name: HISTORY_DOMAIN_NAME,
  version: HISTORY_DOMAIN_VERSION,
  layout: HISTORY_DOMAIN_LAYOUT,
  /** 损坏记录在打开时备份并跳过，不让单条坏记录阻断整个领域。 */
  invalidRecords: 'backup-and-skip',
  tables: {
    [HISTORY_TABLE_TEMPLATES]: { valueSchema: templateRecordSchema },
    [HISTORY_TABLE_CHAINS]: { valueSchema: chainRecordSchema },
    [HISTORY_TABLE_EVALUATIONS]: { valueSchema: evaluationRecordSchema },
  },
}

export type HistoryErrorKind = 'invalid' | 'unavailable' | 'failed'

/** 历史服务错误：kind 供 RPC 映射稳定错误码，message 为面向用户的中文说明。 */
export class HistoryError extends Error {
  readonly kind: HistoryErrorKind

  constructor(kind: HistoryErrorKind, message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.kind = kind
  }
}

export type HistoryLogger = {
  warn?(...args: unknown[]): void
}

export type HistoryServiceOptions = {
  /** 按需读取宿主 storageDomain 服务；缺失时历史接口返回不可用。 */
  getStorage?: () => HostStorageDomainService | undefined
  /** 每次写入前读取实时 persistHistory 配置。 */
  isPersistEnabled: () => boolean
  logger?: HistoryLogger
  maxChains?: number
}

type OpenTables = {
  domain: HostStorageDomain
  chains: HostStorageTable<VersionChain>
  evaluations: HostStorageTable<EvaluationRecord>
  templates: HostStorageTable<TemplateRecord>
}

/**
 * 版本链历史服务：持久模式写宿主存储域，隐私模式只写内存态且绝不自动销毁既有持久化数据。
 * 所有读写经进程内串行队列执行，保证「写入 + 100 条活跃淘汰 + 清理关联评估」互斥。
 */
export class HistoryService {
  private readonly options: HistoryServiceOptions
  private readonly maxChains: number
  private readonly memoryChains = new Map<string, VersionChain>()
  private readonly memoryEvaluations = new Map<string, EvaluationRecord>()
  private queueTail: Promise<unknown> = Promise.resolve()
  private openPromise: Promise<OpenTables> | null = null
  private tables: OpenTables | null = null
  private disposed = false
  private closing: Promise<void> | null = null

  constructor(options: HistoryServiceOptions) {
    this.options = options
    this.maxChains = Math.max(1, Math.floor(options.maxChains ?? HISTORY_MAX_CHAINS))
  }

  /** 宿主存储域服务是否可用；隐私模式下缺失存储也不影响内存态读写。 */
  private hasStorage(): boolean {
    return this.options.getStorage?.() !== undefined
  }

  /** 读取可见历史：隐私模式仅返回隔离内存态，持久模式仅返回持久化域（并清理遗留隐私内存）。 */
  list(): Promise<HistorySnapshot> {
    return this.run(async () => {
      if (!this.options.isPersistEnabled()) {
        return this.memorySnapshot()
      }
      if (!this.hasStorage()) throw new HistoryError('unavailable', '历史存储暂不可用。')
      const tables = await this.ensureOpen()
      if (this.memoryChains.size > 0) this.memoryChains.clear()
      if (this.memoryEvaluations.size > 0) this.memoryEvaluations.clear()
      return this.readSnapshot(tables)
    })
  }

  /** 保存版本链；校验失败返回 invalid 错误，持久模式写入成功后立即执行 100 条活跃淘汰。 */
  async saveChain(input: unknown): Promise<VersionChain> {
    let chain: VersionChain
    try {
      chain = chainRecordSchema.parse(input)
    } catch (error) {
      throw new HistoryError('invalid', messageOf(error, '版本链记录格式无效。'), { cause: error })
    }
    return this.run(async () => {
      if (!this.options.isPersistEnabled()) {
        this.memoryChains.delete(chain.id)
        this.memoryChains.set(chain.id, chain)
        this.pruneMemory()
        return chain
      }
      const tables = await this.ensureOpen()
      // 先持久化成功再清空遗留隐私内存，防止未先调 list() 即切回隐私态时旧记录残留。
      await tables.chains.put(chain.id, chain)
      this.memoryChains.clear()
      this.memoryEvaluations.clear()
      await this.prunePersisted(tables)
      return chain
    })
  }

  /**
   * 保存评估记录：隐私模式只写内存，持久模式要求所属版本链已存在；
   * 记录校验失败或版本链缺失时返回 invalid 错误，由调用方降级为不持久化。
   */
  async saveEvaluation(input: unknown): Promise<EvaluationRecord> {
    let record: EvaluationRecord
    try {
      record = evaluationRecordSchema.parse(input)
    } catch (error) {
      throw new HistoryError('invalid', messageOf(error, '评估记录格式无效。'), { cause: error })
    }
    return this.run(async () => {
      if (!this.options.isPersistEnabled()) {
        this.memoryEvaluations.delete(record.id)
        this.memoryEvaluations.set(record.id, record)
        this.pruneMemory()
        return record
      }
      const tables = await this.ensureOpen()
      if (tables.chains.get(record.chainId) === undefined) {
        throw new HistoryError('invalid', '评估记录所属版本链不存在。')
      }
      await tables.evaluations.put(record.id, record)
      this.memoryEvaluations.clear()
      return record
    })
  }

  /** 按标识读取单条评估记录；隐私模式读内存，持久模式读存储；缺失或损坏返回 null。 */
  async getEvaluation(id: unknown): Promise<EvaluationRecord | null> {
    if (typeof id !== 'string' || id.length === 0 || id.length > 128) return null
    return this.run(async () => {
      if (!this.options.isPersistEnabled()) {
        return this.memoryEvaluations.get(id) ?? null
      }
      const tables = await this.ensureOpen()
      const raw: unknown = tables.evaluations.get(id)
      if (raw === undefined) return null
      const parsed = evaluationRecordSchema.safeParse(raw)
      return parsed.success ? parsed.data : null
    })
  }

  /**
   * 列出全部自定义模板；模板不属于隐私历史，统一持久化到 storageDomain 的 templates 表。
   * 存储不可用或记录损坏时降级为空列表/跳过该条，避免目录加载被单条坏记录阻断。
   */
  async listTemplates(): Promise<TemplateRecord[]> {
    try {
      return await this.run(async () => {
        const tables = await this.ensureOpen()
        const templates: TemplateRecord[] = []
        for (const [key, raw] of this.entries(tables.templates)) {
          const parsed = templateRecordSchema.safeParse(raw)
          if (!parsed.success) {
            this.warn(`跳过损坏的模板记录（${key}）：${parsed.error.message}`)
            continue
          }
          if (parsed.data.id !== key) {
            this.warn(`跳过键与记录不一致的模板记录（${key}）。`)
            continue
          }
          templates.push(parsed.data)
        }
        return templates
      })
    } catch (error) {
      this.warn('读取自定义模板失败，已按空模板库处理。', error)
      return []
    }
  }

  /** 读取单条自定义模板；缺失、损坏或存储不可用返回 null。 */
  async getTemplate(id: string): Promise<TemplateRecord | null> {
    try {
      return await this.run(async () => {
        const tables = await this.ensureOpen()
        const raw: unknown = tables.templates.get(id)
        if (raw === undefined) return null
        const parsed = templateRecordSchema.safeParse(raw)
        if (!parsed.success || parsed.data.id !== id) return null
        return parsed.data
      })
    } catch (error) {
      this.warn('读取自定义模板失败。', error)
      return null
    }
  }

  /** 保存（新建或覆盖）单条自定义模板；持久化到 storageDomain。 */
  async saveTemplate(template: TemplateRecord): Promise<TemplateRecord> {
    return this.run(async () => {
      const tables = await this.ensureOpen()
      await tables.templates.put(template.id, template)
      return template
    })
  }

  /** 删除单条自定义模板；返回是否确实删除了已有记录。 */
  async deleteTemplate(id: string): Promise<boolean> {
    return this.run(async () => {
      const tables = await this.ensureOpen()
      const existed = tables.templates.get(id) !== undefined
      if (existed) await tables.templates.delete(id)
      return existed
    })
  }

  /** 删除单条版本链及其关联评估；隐私模式仅删内存，持久模式仅操作持久化域。 */
  async deleteChain(id: unknown): Promise<boolean> {
    if (typeof id !== 'string' || !isValidHistoryKey(id)) {
      throw new HistoryError('invalid', '版本链标识无效。')
    }
    return this.run(async () => {
      if (!this.options.isPersistEnabled()) {
        const existed = this.memoryChains.delete(id)
        for (const [key, evaluation] of this.memoryEvaluations) {
          if (evaluation.chainId === id) this.memoryEvaluations.delete(key)
        }
        return existed
      }
      const tables = await this.ensureOpen()
      const existed = tables.chains.get(id) !== undefined
      if (existed) await tables.chains.delete(id)
      await this.deleteEvaluationsForChain(tables, id)
      this.memoryChains.clear()
      return existed
    })
  }

  /** 清空版本链与评估；隐私模式仅清内存，持久模式仅操作持久化域。 */
  clear(): Promise<number> {
    return this.run(async () => {
      if (!this.options.isPersistEnabled()) {
        const count = this.memoryChains.size
        this.memoryChains.clear()
        this.memoryEvaluations.clear()
        return count
      }
      const tables = await this.ensureOpen()
      const chainKeys = this.entries(tables.chains).map(([key]) => key)
      await this.deleteKeys(tables.chains, chainKeys)
      const evaluationKeys = this.entries(tables.evaluations).map(([key]) => key)
      await this.deleteKeys(tables.evaluations, evaluationKeys)
      this.memoryChains.clear()
      this.memoryEvaluations.clear()
      return chainKeys.length
    })
  }

  /** 停止服务：等待队列中已提交的操作完成，再关闭宿主存储域（幂等）。 */
  dispose(): Promise<void> {
    if (this.closing) return this.closing
    this.disposed = true
    this.closing = (async () => {
      await this.queueTail
      const tables = this.tables
      this.tables = null
      this.openPromise = null
      if (tables?.domain.close) {
        try {
          await tables.domain.close()
        } catch (error) {
          this.warn('关闭历史存储域失败。', error)
        }
      }
    })()
    return this.closing
  }

  private get active(): boolean {
    return !this.disposed
  }

  private warn(...args: unknown[]): void {
    this.options.logger?.warn?.(...args)
  }

  private async run<T>(job: () => Promise<T>): Promise<T> {
    if (!this.active) throw new HistoryError('unavailable', '历史存储已关闭。')
    const result = this.queueTail.then(async () => {
      if (!this.active) throw new HistoryError('unavailable', '历史存储已关闭。')
      try {
        return await job()
      } catch (error) {
        if (error instanceof HistoryError) throw error
        this.warn('历史记录读写失败。', error)
        throw new HistoryError('failed', '历史记录读写失败。', { cause: error })
      }
    })
    this.queueTail = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  private async ensureOpen(): Promise<OpenTables> {
    if (this.tables) return this.tables
    if (!this.openPromise) {
      const service = this.options.getStorage?.()
      if (!service) throw new HistoryError('unavailable', '历史存储暂不可用。')
      this.openPromise = Promise.resolve()
        .then(() => service.open(HISTORY_DOMAIN_SPEC))
        .then((domain) => {
          const tables: OpenTables = {
            domain,
            chains: domain.table(HISTORY_TABLE_CHAINS) as HostStorageTable<VersionChain>,
            evaluations: domain.table(HISTORY_TABLE_EVALUATIONS) as HostStorageTable<EvaluationRecord>,
            templates: domain.table(HISTORY_TABLE_TEMPLATES) as HostStorageTable<TemplateRecord>,
          }
          this.tables = tables
          return tables
        })
        .catch((error) => {
          this.openPromise = null
          this.warn('打开历史存储域失败。', error)
          if (error instanceof HistoryError) throw error
          throw new HistoryError('failed', '无法打开历史存储。', { cause: error })
        })
    }
    return this.openPromise
  }

  private entries<T>(table: HostStorageTable<T>): Array<[string, T]> {
    return [...table.entries()]
  }

  private async deleteKeys(table: HostStorageTable, keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return
    if (typeof table.deleteMany === 'function') {
      await table.deleteMany(keys)
      return
    }
    for (const key of keys) await table.delete(key)
  }

  private memorySnapshot(): HistorySnapshot {
    const chains = [...this.memoryChains.values()].toSorted(
      (left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id),
    )
    const visibleChainIds = new Set(chains.map((chain) => chain.id))
    const evaluations = [...this.memoryEvaluations.values()]
      .filter((evaluation) => visibleChainIds.has(evaluation.chainId))
      .toSorted((left, right) => right.createdAt - left.createdAt || left.id.localeCompare(right.id))
    return { chains, evaluations, skippedCorrupted: 0 }
  }

  private readSnapshot(tables: OpenTables): HistorySnapshot {
    const chains = new Map<string, VersionChain>()
    let skippedCorrupted = 0
    for (const [key, raw] of this.entries(tables.chains)) {
      const parsed = chainRecordSchema.safeParse(raw)
      if (!parsed.success) {
        skippedCorrupted += 1
        this.warn(`跳过损坏的版本链记录（${key}）：${parsed.error.message}`)
        continue
      }
      if (parsed.data.id !== key) {
        skippedCorrupted += 1
        this.warn(`跳过键与记录不一致的版本链记录（${key}）。`)
        continue
      }
      chains.set(parsed.data.id, parsed.data)
    }
    const evaluations: EvaluationRecord[] = []
    for (const [key, raw] of this.entries(tables.evaluations)) {
      const parsed = evaluationRecordSchema.safeParse(raw)
      if (!parsed.success) {
        skippedCorrupted += 1
        this.warn(`跳过损坏的评估记录（${key}）：${parsed.error.message}`)
        continue
      }
      if (parsed.data.id !== key) {
        skippedCorrupted += 1
        this.warn(`跳过键与记录不一致的评估记录（${key}）。`)
        continue
      }
      evaluations.push(parsed.data)
    }
    const sortedChains = [...chains.values()].toSorted(
      (left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id),
    )
    const visibleChainIds = new Set(sortedChains.map((chain) => chain.id))
    const sortedEvaluations = evaluations
      .filter((evaluation) => visibleChainIds.has(evaluation.chainId))
      .toSorted((left, right) => right.createdAt - left.createdAt || left.id.localeCompare(right.id))
    return { chains: sortedChains, evaluations: sortedEvaluations, skippedCorrupted }
  }

  private pruneMemory(): void {
    if (this.memoryChains.size <= this.maxChains) return
    const ordered = [...this.memoryChains.values()].toSorted(
      (left, right) => left.updatedAt - right.updatedAt || left.id.localeCompare(right.id),
    )
    const excess = ordered.length - this.maxChains
    for (let index = 0; index < excess; index += 1) {
      const chain = ordered[index]
      if (!chain) continue
      this.memoryChains.delete(chain.id)
      for (const [key, evaluation] of this.memoryEvaluations) {
        if (evaluation.chainId === chain.id) this.memoryEvaluations.delete(key)
      }
      this.warn(`隐私模式内存历史超过上限 ${this.maxChains}，已淘汰最久未活跃记录 ${chain.id}。`)
    }
  }

  private async prunePersisted(tables: OpenTables): Promise<void> {
    const parsedChains: Array<[string, VersionChain]> = []
    for (const [key, raw] of this.entries(tables.chains)) {
      const parsed = chainRecordSchema.safeParse(raw)
      if (!parsed.success) continue
      if (parsed.data.id !== key) {
        this.warn(`淘汰扫描跳过键与记录不一致的版本链记录（${key}）。`)
        continue
      }
      parsedChains.push([key, parsed.data])
    }
    const excess = parsedChains.length - this.maxChains
    if (excess <= 0) return
    parsedChains.sort((left, right) => left[1].updatedAt - right[1].updatedAt || left[0].localeCompare(right[0]))
    for (let index = 0; index < excess; index += 1) {
      const entry = parsedChains[index]
      if (!entry) continue
      const [key, chain] = entry
      await tables.chains.delete(key)
      await this.deleteEvaluationsForChain(tables, chain.id)
      this.warn(`历史版本链超过上限 ${this.maxChains}，已淘汰最久未活跃记录 ${chain.id}。`)
    }
  }

  private async deleteEvaluationsForChain(tables: OpenTables, chainId: string): Promise<void> {
    const keys: string[] = []
    for (const [key, raw] of this.entries(tables.evaluations)) {
      const parsed = evaluationRecordSchema.safeParse(raw)
      if (!parsed.success) {
        this.warn(`跳过损坏的评估记录（${key}）：${parsed.error.message}`)
        continue
      }
      if (parsed.data.id !== key) continue
      if (evaluationBelongsToChain(parsed.data, chainId)) keys.push(key)
    }
    await this.deleteKeys(tables.evaluations, keys)
  }
}

function messageOf(error: unknown, fallback: string): string {
  if (error instanceof RecordValidationError && error.message.length > 0) return error.message
  return fallback
}
