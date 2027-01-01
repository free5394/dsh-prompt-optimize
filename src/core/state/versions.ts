import {
  DEFAULT_TEMPLATE_BY_MODE,
  MAX_CHAIN_VERSIONS,
  type PromptMode,
  type UsageSummary,
} from '../../shared/contract.ts'
import { findTemplateMeta } from '../../shared/template-meta.ts'
import type { DiffBase, VersionChain, VersionNode, VersionSource } from '../../shared/versions.ts'

export type { DiffBase, VersionChain, VersionNode, VersionSource }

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
  /** 应用精确补丁时命中的补丁 ID 列表；为空时不写入节点。 */
  patchIds?: string[]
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
    ...(input.patchIds && input.patchIds.length > 0 ? { patchIds: [...input.patchIds] } : {}),
  }
  return {
    chain: { ...chain, versions: [...chain.versions, version], updatedAt: Math.max(chain.updatedAt, createdAt) },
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
  return { ...chain, versions, updatedAt: now !== undefined ? Math.max(chain.updatedAt, now) : chain.updatedAt }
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
  return { ...chain, versions, updatedAt: now !== undefined ? Math.max(chain.updatedAt, now) : chain.updatedAt }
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

/** 查找版本链的主优化模板：倒序匹配 purpose === 'optimize' 且 mode 一致的节点，否则回退默认模板。 */
export function primaryOptimizeTemplateId(chain: VersionChain): string {
  for (let index = chain.versions.length - 1; index >= 0; index -= 1) {
    const templateId = chain.versions[index]!.templateId
    const meta = findTemplateMeta(templateId)
    if (meta && meta.purpose === 'optimize' && meta.mode === chain.mode) return meta.id
  }
  return DEFAULT_TEMPLATE_BY_MODE[chain.mode]
}
