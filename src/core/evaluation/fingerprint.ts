/** 内容指纹：用于判断已保存评估是否仍对应当前生效文本（确定性、无依赖、同步）。 */
function fnv1a(text: string, offset: number): number {
  let hash = offset >>> 0
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

export function contentFingerprint(text: string): string {
  const first = fnv1a(text, 0x811c9dc5)
  const second = fnv1a(text, 0x9e3779b9)
  return `${text.length}-${first.toString(16).padStart(8, '0')}${second.toString(16).padStart(8, '0')}`
}

export type FingerprintCarrier = {
  contentFingerprint?: string
}

/** 记录带指纹且与当前文本不一致即判过期；无指纹的旧记录不推断过期。 */
export function isEvaluationStale(record: FingerprintCarrier | null | undefined, currentText: string): boolean {
  if (!record || typeof record.contentFingerprint !== 'string' || record.contentFingerprint.length === 0) {
    return false
  }
  return record.contentFingerprint !== contentFingerprint(currentText)
}
