import { effectiveContent, type VersionChain, type VersionNode } from '../../core/state/versions.ts'
import { localize, findTemplateMeta } from '../../shared/template-meta.ts'
import type { Translate } from '../locales.ts'

export const HISTORY_RANGES = ['all', 'today', 'yesterday', 'week'] as const
export type HistoryRange = (typeof HISTORY_RANGES)[number]

/** 模板名称按语言取本地化文本；未知模板回退为原始 ID，保证记录仍可读。 */
export function historyTemplateName(templateId: string, language: 'zh' | 'en'): string {
  const meta = findTemplateMeta(templateId)
  return meta ? localize(meta.name, language) : templateId
}

function localMidnight(timestamp: number): number {
  const date = new Date(timestamp)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export function isInHistoryRange(timestamp: number, range: HistoryRange, now: number): boolean {
  if (range === 'all') return true
  const today = localMidnight(now)
  const day = 24 * 60 * 60 * 1000
  if (range === 'today') return timestamp >= today && timestamp < today + day
  if (range === 'yesterday') return timestamp >= today - day && timestamp < today
  return timestamp >= today - 6 * day && timestamp < today + day
}

/** 搜索覆盖模板名、原文、各版本生效文本与迭代说明；大小写不敏感。 */
export function historyHaystack(chain: VersionChain): string {
  const parts: string[] = [chain.originalPrompt]
  for (const version of chain.versions) {
    const meta = findTemplateMeta(version.templateId)
    if (meta) parts.push(meta.name.zh, meta.name.en, meta.description.zh, meta.description.en)
    parts.push(effectiveContent(version))
    if (version.feedback) parts.push(version.feedback)
  }
  if (chain.mode === 'system') parts.push('系统提示词', 'system prompt')
  else parts.push('用户提示词', 'user prompt')
  return parts.join('\n').toLowerCase()
}

/** 按时间范围与关键词过滤版本链，保持宿主返回的最近活跃倒序。 */
export function filterHistoryChains(
  chains: readonly VersionChain[],
  options: { query: string; range: HistoryRange; now: number },
): VersionChain[] {
  const needle = options.query.trim().toLowerCase()
  return chains.filter((chain) => {
    if (!isInHistoryRange(chain.updatedAt, options.range, options.now)) return false
    if (needle.length === 0) return true
    return historyHaystack(chain).includes(needle)
  })
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** 时间戳格式化为紧凑本地时间：同年省略年份，保持列表扫描对齐。 */
export function formatHistoryTime(timestamp: number, now: number, options?: { includeSeconds?: boolean }): string {
  const date = new Date(timestamp)
  const current = new Date(now)
  const time = options?.includeSeconds
    ? `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    : `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const day = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  if (date.getFullYear() === current.getFullYear()) return `${day} ${time}`
  return `${date.getFullYear()}-${day} ${time}`
}

/** 版本来源徽标类别：模型生成 / 迭代 / 复制新链 / 补丁 / 评估重写。 */
export function historySourceKind(version: VersionNode): 'model' | 'iter' | 'copy' | 'patch' | 'rewrite' {
  if (version.source === 'iterate') return 'iter'
  if (version.source === 'copy') return 'copy'
  if (version.source === 'patch') return 'patch'
  if (version.source === 'rewrite') return 'rewrite'
  return 'model'
}

export function historySourceLabel(version: VersionNode, t: Translate): string {
  if (version.source === 'iterate') return t('histSrcIter')
  if (version.source === 'copy') return t('histSrcCopy', { n: version.copiedFrom?.version ?? '?' })
  if (version.source === 'patch') return t('histSrcPatch')
  if (version.source === 'rewrite') return t('histSrcRewrite')
  return t('histSrcModel')
}

export function historyLatestVersion(chain: VersionChain): VersionNode | undefined {
  return chain.versions[chain.versions.length - 1]
}

export function historyModeLabel(chain: VersionChain, t: Translate): string {
  return chain.mode === 'system' ? t('modeSystem') : t('modeUser')
}
