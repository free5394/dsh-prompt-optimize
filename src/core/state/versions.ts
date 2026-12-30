import { MAX_CHAIN_VERSIONS, type PromptMode, type UsageSummary } from '../../shared/contract.ts'

/** 版本来源：首次优化、定向迭代，或从旧链复制的版本。 */
export type VersionSource = 'optimize' | 'iterate' | 'copy'

/** 不可变版本节点；generatedContent 一经写入不再修改，手工微调只写入 editedContent。 */
export type VersionNode = {
  id: string
  chainId: string
  /** 链内递增序号，从 1 开始。 */
  version: number
  /** 该版本的直接来源节点；首次优化为 null（来源即原文）。 */
  previousId: string | null
  source: VersionSource
  templateId: string
  mode: PromptMode
  provider: string
  model: string
  generatedContent: string
  /** 手工微调后的生效文本；未微调时不存在。 */
  editedContent?: string
  aborted: boolean
  createdAt: number
  usage: UsageSummary | null
  durationMs: number | null
  ttftMs: number | null
  /** 生成该版本时的思考过程；仅模型生成/迭代产出时存在，复制新链不继承。 */
  reasoning?: string
  /** 仅 source === 'copy' 时存在：记录从哪条链的哪个版本复制而来。 */
  copiedFrom?: { chainId: string; version: number }
  /** 仅 source === 'iterate' 时存在：触发本次迭代的用户修改意见。 */
  feedback?: string
}

export type VersionChain = {
  id: string
  originalPrompt: string
  mode: PromptMode
  versions: readonly VersionNode[]
  createdAt: number
  updatedAt: number
}

/** Diff 对比基准：上一版本（previousId 指向的节点或原文）、原文，或当前版本的生成原文。 */
export type DiffBase = 'previous' | 'original' | 'generated'

/** 下游动作统一读取的生效文本：微调过用 editedContent，否则用 generatedContent。 */
export function effectiveContent(version: VersionNode): string {
  return version.editedContent !== undefined ? version.editedContent : version.generatedContent
}

export function isEdited(version: VersionNode): boolean {
  return version.editedContent !== undefined
}

export function findVersion(chain: VersionChain | null | undefined, versionId: string): VersionNode | undefined {
  if (!chain) return undefined
  return chain.versions.find((version) => version.id === versionId)
}

export function createChain(input: {
  id: string
  originalPrompt: string
  mode: PromptMode
  now: number
}): VersionChain {
  return {
    id: input.id,
    originalPrompt: input.originalPrompt,
    mode: input.mode,
    versions: [],
    createdAt: input.now,
    updatedAt: input.now,
  }
}

export function canAppendVersion(chain: VersionChain | null | undefined): boolean {
  return !!chain && chain.versions.length < MAX_CHAIN_VERSIONS
}

export type AppendVersionInput = {
  source: Exclude<VersionSource, 'copy'>
  templateId: string
  generatedContent: string
  aborted: boolean
  usage: UsageSummary | null
  durationMs: number | null
  ttftMs: number | null
  /** 生成过程中的思考过程；为空时不写入节点。 */
  reasoning?: string
  /** 触发本次迭代的用户修改意见；为空或非迭代时不写入节点。 */
  feedback?: string
  provider: string
  model: string
  /** 不传时沿用链尾节点；显式传 null 表示来源为原文。 */
  previousId?: string | null
  createdAt?: number
}

/**
 * 追加一个不可变版本并返回新链；空内容（含纯空白）或已达单链上限时不追加，返回 null。
 * 原链对象不被修改，调用方拿到的是新对象。
 */
export function appendVersion(
  chain: VersionChain,
  input: AppendVersionInput,
): { chain: VersionChain; version: VersionNode } | null {
  if (input.generatedContent.trim().length === 0) return null
  if (!canAppendVersion(chain)) return null
  const versionNumber = chain.versions.length + 1
  const tail = chain.versions[chain.versions.length - 1]
  const createdAt = input.createdAt ?? Date.now()
  const version: VersionNode = {
    id: `${chain.id}:v${versionNumber}`,
    chainId: chain.id,
    version: versionNumber,
    previousId: input.previousId !== undefined ? input.previousId : tail ? tail.id : null,
    source: input.source,
    templateId: input.templateId,
    mode: chain.mode,
    provider: input.provider,
    model: input.model,
    generatedContent: input.generatedContent,
    aborted: input.aborted,
    createdAt,
    usage: input.usage,
    durationMs: input.durationMs,
    ttftMs: input.ttftMs,
    ...(input.reasoning ? { reasoning: input.reasoning } : {}),
    ...(input.feedback ? { feedback: input.feedback } : {}),
  }
  return {
    chain: { ...chain, versions: [...chain.versions, version], updatedAt: createdAt },
    version,
  }
}

/**
 * 保存当前版本的手工微调（不新增版本号）；空白文本或与生成原文相同都不改变链。
 * 传入文本与生成原文一致时视为清除微调标记。
 */
export function editVersion(chain: VersionChain, versionId: string, editedText: string, now?: number): VersionChain {
  const index = chain.versions.findIndex((version) => version.id === versionId)
  if (index < 0) return chain
  if (editedText.trim().length === 0) return chain
  const current = chain.versions[index]!
  const next: VersionNode = { ...current }
  if (editedText === current.generatedContent) delete next.editedContent
  else next.editedContent = editedText
  if ((next.editedContent ?? null) === (current.editedContent ?? null)) return chain
  const versions = chain.versions.slice()
  versions[index] = next
  return { ...chain, versions, updatedAt: now ?? chain.updatedAt }
}

/** 一键重置为生成原文：只移除当前版本的 editedContent，不改变版本号与生成原文。 */
export function resetVersionEdit(chain: VersionChain, versionId: string, now?: number): VersionChain {
  const index = chain.versions.findIndex((version) => version.id === versionId)
  if (index < 0) return chain
  const current = chain.versions[index]!
  if (current.editedContent === undefined) return chain
  const next: VersionNode = { ...current }
  delete next.editedContent
  const versions = chain.versions.slice()
  versions[index] = next
  return { ...chain, versions, updatedAt: now ?? chain.updatedAt }
}

/**
 * 以指定版本的生效文本为新链 v1 复制一条新链；来源徽标为「复制」并记录 copiedFrom。
 * 原链保持不变；版本不存在时返回 null。
 */
export function copyChainFromVersion(
  chain: VersionChain,
  versionId: string,
  input: { chainId: string; now: number },
): VersionChain | null {
  const source = findVersion(chain, versionId)
  if (!source) return null
  const copy: VersionNode = {
    id: `${input.chainId}:v1`,
    chainId: input.chainId,
    version: 1,
    previousId: null,
    source: 'copy',
    templateId: source.templateId,
    mode: chain.mode,
    provider: source.provider,
    model: source.model,
    generatedContent: effectiveContent(source),
    // 复制是显式的新起点：新链 v1 不继承源节点的「已中断」状态（与原型 verify.mjs 的断言一致）。
    aborted: false,
    createdAt: input.now,
    usage: null,
    durationMs: null,
    ttftMs: null,
    copiedFrom: { chainId: chain.id, version: source.version },
  }
  return {
    id: input.chainId,
    originalPrompt: chain.originalPrompt,
    mode: chain.mode,
    versions: [copy],
    createdAt: input.now,
    updatedAt: input.now,
  }
}

/** 实际生效的 Diff 基准：previous 在首版（没有上一节点）时回落为原文。 */
export type ResolvedDiffBase =
  { kind: 'original' } | { kind: 'generated' } | { kind: 'previous'; previous: VersionNode }

export function resolveDiffBase(chain: VersionChain, version: VersionNode, base: DiffBase): ResolvedDiffBase {
  if (base === 'generated') return { kind: 'generated' }
  if (base === 'original') return { kind: 'original' }
  const previous = version.previousId ? findVersion(chain, version.previousId) : undefined
  return previous ? { kind: 'previous', previous } : { kind: 'original' }
}

/** 取当前版本的 Diff 两侧文本；generated 基准只对已微调版本有意义（调用方保证）。 */
export function diffTextsFor(
  chain: VersionChain,
  version: VersionNode,
  base: DiffBase,
): { before: string; after: string } {
  const resolved = resolveDiffBase(chain, version, base)
  let before: string
  if (resolved.kind === 'original') before = chain.originalPrompt
  else if (resolved.kind === 'generated') before = version.generatedContent
  else before = effectiveContent(resolved.previous)
  return { before, after: effectiveContent(version) }
}
