import { format, resolveConfig } from 'prettier'

/** 按仓库 Prettier 规则序列化证据 JSON，避免生成物写完就触发 format 门禁。 */
export async function formatEvidenceJson(value, filepath) {
  const config = (await resolveConfig(filepath, { editorconfig: true })) ?? {}
  return format(`${JSON.stringify(value, null, 2)}\n`, { ...config, filepath, parser: 'json' })
}
