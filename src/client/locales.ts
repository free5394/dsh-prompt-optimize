import messages from './messages.json' with { type: 'json' }
import { LOCALE_NAMESPACE } from '../shared/contract.ts'

export const NS = LOCALE_NAMESPACE
export const en = messages.en
export const zh = messages.zh
export type MessageKey = keyof typeof en
export type MessageParams = Record<string, string | number>
export type Translate = (key: MessageKey, params?: MessageParams) => string

/** 把 `{name}` 占位替换为调用方提供的值；未知占位保持原样。 */
export function interpolate(template: string, params?: MessageParams): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (whole: string, name: string): string => {
    const value = params[name]
    return value === undefined ? whole : String(value)
  })
}

/** 独立渲染（非宿主环境）时按语言取字典并插值。 */
export function createTranslate(language: 'zh' | 'en'): Translate {
  const dictionary: Record<string, string> = language === 'en' ? en : zh
  return (key, params) => interpolate(dictionary[key] ?? en[key] ?? key, params)
}
