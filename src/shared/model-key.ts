/** 模型选择键的编解码：用 NUL 连接提供方与模型 ID，避免与常见分隔符冲突。 */
export function encodeModelKey(provider: string, model: string): string {
  return `${provider}\u0000${model}`
}

/** 解析模型选择键；缺少提供方或模型时返回 null。 */
export function decodeModelKey(key: string): { provider: string; model: string } | null {
  const separator = key.indexOf('\u0000')
  if (separator <= 0 || separator === key.length - 1) return null
  return { provider: key.slice(0, separator), model: key.slice(separator + 1) }
}
